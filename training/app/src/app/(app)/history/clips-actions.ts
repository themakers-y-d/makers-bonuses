"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CLIP_EXT, CLIP_MAX_BYTES, type Clip } from "@/lib/clips";
import { movementName } from "@/lib/progress";
import { CLIP_COLUMNS } from "./clips-data";

// ── Technique clip actions ───────────────────────────────────────────────────
// The video never passes through here. The server names the file and signs one
// upload to it, the phone sends the bytes straight to storage, and the row is
// written only after the server has seen the file there. requireOwner() first in
// every action, and the bucket lets in only the owner's own session.
// Answers are plain values: a thrown error reaches the browser masked.

const BUCKET = "training-clips";
const PATH_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(mp4|mov|webm)$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLAY_SECONDS = 15 * 60;
const ORPHAN_AFTER_MS = 3 * 60 * 60 * 1000; // a signed upload lives two hours

type Db = Awaited<ReturnType<typeof createClient>>;
const say = (what: string, e: unknown) =>
  console.error(`clips: ${what}`, e instanceof Error ? e.message : ((e as { message?: string } | null)?.message ?? e));

export async function startClipUpload(input: { mime: string; size: number }): Promise<{ path: string; url: string } | null> {
  await requireOwner();
  const mime = String(input?.mime ?? "");
  const ext = Object.hasOwn(CLIP_EXT, mime) ? CLIP_EXT[mime] : null;
  const size = Number(input?.size);
  if (!ext || !Number.isFinite(size) || size <= 0 || size > CLIP_MAX_BYTES) return null;
  try {
    const db = await createClient();
    await sweepOrphans(db);
    const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(`${randomUUID()}.${ext}`);
    if (error) throw error;
    return { path: data.path, url: data.signedUrl };
  } catch (e) {
    say("could not sign an upload", e);
    return null;
  }
}

export type ClipInput = {
  path: string;
  exerciseId: string;
  date: string;
  reps: number | null;
  weightKg: number | null;
  note: string | null;
};

export async function saveClip(input: ClipInput): Promise<Clip | null> {
  await requireOwner();
  const path = String(input?.path ?? "");
  if (!PATH_RE.test(path)) return null;
  const db = await createClient();
  try {
    const exerciseId = String(input.exerciseId ?? "");
    if (!UUID_RE.test(exerciseId)) throw new Error("invalid_exercise");
    const date = realDate(input.date);
    const reps = inRange(input.reps, 500);
    const kg = inRange(input.weightKg, 1000);
    const note = String(input.note ?? "").trim().slice(0, 500) || null;

    const { data: file, error: fileError } = await db.storage.from(BUCKET).info(path);
    if (fileError || !file) throw fileError ?? new Error("file_missing");
    if (file.size === 0 || (file.size ?? 0) > CLIP_MAX_BYTES) throw new Error("file_size");

    // The movement's name comes from the program, never from the phone.
    const { data: ex, error: exError } = await db.from("training_exercises").select("name").eq("id", exerciseId).single();
    if (exError) throw exError;

    const { data, error } = await db
      .from("training_clips")
      .insert({
        exercise_id: exerciseId, movement: movementName(String(ex.name)), clip_date: date, path,
        reps: reps === null ? null : Math.round(reps), weight_kg: kg === null ? null : Math.round(kg * 100) / 100, note,
      })
      .select(CLIP_COLUMNS)
      .single();
    if (error) throw error;
    revalidatePath("/history");
    return data as Clip;
  } catch (e) {
    say("could not save the row", e);
    // The answer to the insert may be what got lost, so look for the row. The
    // file is never removed here: a retry may be saving it right now, and the
    // next upload sweeps whatever stayed without a row.
    return (await rowAt(db, path)) ?? null;
  }
}

// The phone gave up after signing: cancelled, failed half way, or lost the line.
export async function discardClipUpload(path: string): Promise<void> {
  await requireOwner();
  if (typeof path !== "string" || !PATH_RE.test(path)) return;
  const db = await createClient();
  if ((await rowAt(db, path)) === null) await removeFile(db, path);
}

// Short lived links to play the asked clips, by id.
export async function clipUrls(ids: string[]): Promise<Record<string, string> | null> {
  await requireOwner();
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 2 || !ids.every((id) => typeof id === "string" && UUID_RE.test(id))) return null;
  try {
    const db = await createClient();
    const { data: rows, error } = await db.from("training_clips").select("id, path").in("id", ids);
    if (error) throw error;
    const out: Record<string, string> = {};
    for (const row of rows as { id: string; path: string }[]) {
      const { data, error: signError } = await db.storage.from(BUCKET).createSignedUrl(row.path, PLAY_SECONDS);
      if (signError) throw signError;
      out[row.id] = data.signedUrl;
    }
    return ids.every((id) => out[id]) ? out : null;
  } catch (e) {
    say("could not sign playback", e);
    return null;
  }
}

// The file goes first. If the row then fails to go, the clip is still listed and
// a second try finishes the job; the other way round would leave a private
// video in storage that nothing points at.
export async function deleteClip(id: string): Promise<boolean> {
  await requireOwner();
  if (typeof id !== "string" || !UUID_RE.test(id)) return false;
  try {
    const db = await createClient();
    const { data, error } = await db.from("training_clips").select("path").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!data) return true; // already gone
    const { error: fileError } = await db.storage.from(BUCKET).remove([String(data.path)]);
    if (fileError) throw fileError;
    const { error: rowError } = await db.from("training_clips").delete().eq("id", id);
    if (rowError) throw rowError;
    revalidatePath("/history");
    return true;
  } catch (e) {
    say("could not delete", e);
    return false;
  }
}

// ── Helpers (not exported: an export here would be a public endpoint) ─────────

// The row that owns this file. Null = there is none, undefined = could not tell.
async function rowAt(db: Db, path: string): Promise<Clip | null | undefined> {
  try {
    const { data, error } = await db.from("training_clips").select(CLIP_COLUMNS).eq("path", path).maybeSingle();
    return error ? undefined : (data as Clip | null);
  } catch {
    return undefined;
  }
}

async function removeFile(db: Db, path: string) {
  try {
    const { error } = await db.storage.from(BUCKET).remove([path]);
    if (error) throw error;
  } catch (e) {
    say("an orphan file stayed, the next upload sweeps it", e);
  }
}

// Files whose upload finished and whose row never came (the phone died between
// the two). Only names this app gives, older than any upload still allowed to
// run, and only when the rows could be read.
async function sweepOrphans(db: Db) {
  try {
    const { data: files, error } = await db.storage.from(BUCKET).list("", { limit: 1000, sortBy: { column: "created_at", order: "asc" } });
    if (error) throw error;
    const old = (files ?? [])
      .filter((f) => PATH_RE.test(f.name) && f.created_at && Date.now() - Date.parse(f.created_at) > ORPHAN_AFTER_MS)
      .map((f) => f.name);
    if (old.length === 0) return;
    const { data: rows, error: rowsError } = await db.from("training_clips").select("path").in("path", old);
    if (rowsError || !rows) throw rowsError ?? new Error("rows_unread");
    const owned = new Set(rows.map((r) => String(r.path)));
    const orphans = old.filter((p) => !owned.has(p));
    if (orphans.length > 0) await db.storage.from(BUCKET).remove(orphans);
  } catch (e) {
    say("sweep skipped", e); // never in the way of a new upload
  }
}

function realDate(v: unknown): string {
  const s = String(v ?? "");
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(`${s}T00:00:00Z`) : NaN;
  // +1 day: a phone east of UTC is already on tomorrow
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s || t > Date.now() + 86400000) throw new Error("invalid_date");
  return s;
}

function inRange(v: unknown, max: number): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new Error("out_of_range");
  return n;
}
