"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { storedProgram } from "@/lib/plan-store";
import { requireOwner } from "@/lib/auth";
import {
  CHECKIN_FIELDS,
  type CheckinKey,
  nextGoalKg,
  weekStart,
  type TrainingDaily,
  type TrainingExercise,
  type TrainingSession,
  type TrainingSet,
  type TrainingTime,
} from "@/lib/training";
import { overMax } from "@/lib/coach";
import type { Program } from "@/lib/program";
import { RACE_KEY } from "@/lib/race";
import { roadOf } from "@/lib/road";
import { shapeOf } from "@/lib/session-shape";
import { type PlanDay, type PlanRaise, type RuleId, type TrainingWeek, type WeekPlan, dueRaises, isRule, samePlan, sameRaises } from "@/lib/week-plan";

// ── Training server actions ──────────────────────────────────────────────────
// The gates of every write:
//   1) requireOwner() first (throws on any other account),
//   2) the owner's own session, so the database rules decide again,
//   3) every input is validated here before it touches the database.
type Db = Awaited<ReturnType<typeof createClient>>;

async function writeTraining<T>(
  fn: (db: Db) => Promise<T>,
): Promise<T> {
  await requireOwner();
  return fn(await createClient());
}

// The writes behind the phone's queue say how they ended instead of throwing,
// because a thrown error reaches the browser masked. "refused" is only what can
// never succeed: a value that fails the checks below, another account, or a
// value the DB itself rejects (22 = bad data, 23 = constraint). Everything else,
// a DB that is down included, is "retry", and the set waits on the phone.
// Nothing is written without requireOwner(): "login" is its "unauthorized".
export type WriteResult = "ok" | "retry" | "login" | "refused";

async function writeQueued(fn: (db: Db) => Promise<void>): Promise<WriteResult> {
  try {
    await writeTraining(fn);
    return "ok";
  } catch (e) {
    const err = (e ?? {}) as { code?: unknown; message?: unknown };
    const code = String(err.code ?? "");
    const message = String(err.message ?? "");
    if (message === "unauthorized") return "login";
    if (/^(forbidden|out_of_range|invalid_[a-z]+)$/.test(message) || /^2[23]/.test(code)) return "refused";
    console.error("training write failed, the phone will retry", code, message);
    return "retry";
  }
}

// Every id in this schema is a uuid. Accepting any non-empty string let a
// malformed id travel all the way to Postgres as a cast error instead of being
// rejected at the boundary.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function asId(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!UUID_RE.test(s)) throw new Error("invalid_id");
  return s;
}

function asText(v: unknown, max: number): string | null {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, max) : null;
}

// A plain local calendar day 'YYYY-MM-DD', validated for shape AND realness
// (rejects e.g. 2026-13-40). The client sends its own local today.
function asDateKey(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error("invalid_date");
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    throw new Error("invalid_date");
  }
  return s;
}

function asIntInRange(v: unknown, lo: number, hi: number): number {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < lo || n > hi) throw new Error("out_of_range");
  return n;
}

function asOptionalInt(v: unknown, lo: number, hi: number): number | null {
  if (v === null || v === undefined || v === "") return null;
  return asIntInRange(v, lo, hi);
}

// Two decimals, like the column: any weight a plan can hold is written as it is.
function asOptionalWeight(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1000) throw new Error("out_of_range");
  return Math.round(n * 100) / 100;
}

// ── The session row for one local day + program day ──────────────────────────
// Every write below funnels through here, so a set can be logged before any
// explicit "start session" click: the row is created on the first tap. With it
// goes the workout as it stands now, so a new plan never redraws an old workout.
async function ensureSession(
  db: Db,
  dateKey: string,
  dayId: string,
): Promise<string> {
  const find = async () => {
    const { data, error } = await db.from("training_sessions").select("id").eq("session_date", dateKey).eq("day_id", dayId).maybeSingle();
    if (error) throw error;
    return (data as { id: string } | null)?.id;
  };
  const held = await find();
  if (held) return held;
  const program = await storedProgram(db);
  const day = program?.days.find((d) => d.id === dayId);
  const shape = program && day ? shapeOf(day, program.exercises) : null;
  // Two first taps at once: one row wins, and both write into it.
  const { error } = await db
    .from("training_sessions")
    .upsert({ session_date: dateKey, day_id: dayId, shape }, { onConflict: "session_date,day_id", ignoreDuplicates: true });
  if (error) throw error;
  const id = await find();
  if (!id) throw new Error("session_not_taken");
  return id;
}

// ── ONE SET ──────────────────────────────────────────────────────────────────
// Upsert on (session_id, exercise_id, set_index) so a double tap never errors
// and never duplicates.
export async function saveSet(
  dateKey: string,
  dayId: string,
  exerciseId: string,
  setIndex: number,
  patch: { reps?: number | null; weightKg?: number | null; rpe?: number | null; done?: boolean },
): Promise<WriteResult> {
  return writeQueued(async (db) => {
    const sessionId = await ensureSession(db, asDateKey(dateKey), asId(dayId));

    const row: Record<string, unknown> = {
      session_id: sessionId,
      exercise_id: asId(exerciseId),
      set_index: asIntInRange(setIndex, 1, 20),
    };
    if (patch.reps !== undefined) row.reps = asOptionalInt(patch.reps, 0, 500);
    if (patch.weightKg !== undefined) row.weight_kg = asOptionalWeight(patch.weightKg);
    if (patch.rpe !== undefined) row.rpe = asOptionalInt(patch.rpe, 1, 10);
    if (patch.done !== undefined) row.done = Boolean(patch.done);

    const { error } = await db
      .from("training_sets")
      .upsert(row, { onConflict: "session_id,exercise_id,set_index" });
    if (error) throw error;
    revalidatePath("/");
  });
}

// ── CLEAR ONE SET ────────────────────────────────────────────────────────────
// Undo of an accidental tap: the slot goes back to "never logged". Looks the
// session up without creating one, so clearing on an untrained day writes
// nothing at all. Deletes exactly one row, by the same unique key saveSet uses.
export async function clearSet(
  dateKey: string,
  dayId: string,
  exerciseId: string,
  setIndex: number,
): Promise<WriteResult> {
  return writeQueued(async (db) => {
    const { data: session, error: sErr } = await db
      .from("training_sessions")
      .select("id")
      .eq("session_date", asDateKey(dateKey))
      .eq("day_id", asId(dayId))
      .maybeSingle();
    if (sErr) throw sErr;
    if (!session) return;
    const { error } = await db
      .from("training_sets")
      .delete()
      .eq("session_id", (session as { id: string }).id)
      .eq("exercise_id", asId(exerciseId))
      .eq("set_index", asIntInRange(setIndex, 1, 20));
    if (error) throw error;
    revalidatePath("/");
  });
}

// ── MINUTES AND NOTE of one workout ──────────────────────────────────────────
export async function saveMeta(
  dateKey: string,
  dayId: string,
  patch: { durationMin?: number | null; notes?: string },
): Promise<WriteResult> {
  return writeQueued(async (db) => {
    const update: Record<string, unknown> = {};
    if (patch.durationMin !== undefined) update.duration_min = asOptionalInt(patch.durationMin, 0, 600);
    if (patch.notes !== undefined) update.notes = asText(patch.notes, 2000);
    if (Object.keys(update).length === 0) return;

    const sessionId = await ensureSession(db, asDateKey(dateKey), asId(dayId));
    const { error } = await db.from("training_sessions").update(update).eq("id", sessionId);
    if (error) throw error;
    revalidatePath("/");
  });
}

// ── HOW THE BODY IS TODAY ────────────────────────────────────────────────────
// One row per local day, whatever the owner trains and also if the owner does not. Only the
// answers that were sent are touched, so two answers never erase each other.
export async function saveBody(
  dateKey: string,
  patch: Partial<Record<CheckinKey, number | null>>,
): Promise<WriteResult> {
  return writeQueued(async (db) => {
    const row: Record<string, unknown> = {};
    for (const { key } of CHECKIN_FIELDS) {
      if (patch[key] !== undefined) row[key] = asOptionalInt(patch[key], 1, 5);
    }
    if (Object.keys(row).length === 0) return;
    const { error } = await db
      .from("training_daily")
      .upsert({ log_date: asDateKey(dateKey), ...row }, { onConflict: "log_date" });
    if (error) throw error;
    revalidatePath("/");
  });
}

// ── A TIMED BLOCK ────────────────────────────────────────────────────────────
// Written once, when the last round ends. null takes it back. One time a day,
// the better one: a slower run only replaces a run the owner took back (gone).
export async function saveTime(
  dateKey: string,
  dayId: string,
  blockKey: string,
  splits: number[] | null,
  gone: number[] = [],
): Promise<WriteResult> {
  return writeQueued(async (db) => {
    const block = String(blockKey);
    if (!RACE_KEY.test(block)) throw new Error("invalid_block");
    const date = asDateKey(dateKey);
    const day = asId(dayId);
    if (!Array.isArray(gone) || gone.length > 50) throw new Error("invalid_splits");
    const back = gone.map((s) => asIntInRange(s, 1, 14400));
    const { data: session, error: sErr } = await db
      .from("training_sessions")
      .select("id")
      .eq("session_date", date)
      .eq("day_id", day)
      .maybeSingle();
    if (sErr) throw sErr;
    let held: Pick<TrainingTime, "seconds" | "splits"> | null = null;
    if (session) {
      const { data, error } = await db
        .from("training_times")
        .select("seconds, splits")
        .eq("session_id", (session as { id: string }).id)
        .eq("block_key", block)
        .maybeSingle();
      if (error) throw error;
      held = data as Pick<TrainingTime, "seconds" | "splits"> | null;
    }
    if (splits === null) {
      if (!session || !held || (back.length > 0 && !back.includes(held.seconds))) return;
      const { error } = await db
        .from("training_times")
        .delete()
        .eq("session_id", (session as { id: string }).id)
        .eq("block_key", block);
      if (error) throw error;
    } else {
      if (!Array.isArray(splits) || splits.length < 1 || splits.length > 50) throw new Error("invalid_splits");
      const clean = splits.map((s) => asIntInRange(s, 1, 14400));
      if (clean.some((s, i) => i > 0 && s <= clean[i - 1])) throw new Error("invalid_splits");
      const seconds = clean[clean.length - 1];
      if (held && !back.includes(held.seconds) && held.splits?.length === clean.length && held.seconds <= seconds) return;
      const sessionId = await ensureSession(db, date, day);
      const { error } = await db
        .from("training_times")
        .upsert(
          { session_id: sessionId, block_key: block, seconds, splits: clean },
          { onConflict: "session_id,block_key" },
        );
      if (error) throw error;
    }
    revalidatePath("/");
  });
}

// ── TARGET WEIGHT ────────────────────────────────────────────────────────────
// Moving a target is the one write that changes the program itself, so it is
// always a tap of the owner: here for the goal lift, or as part of a week that
// was approved. The file moves it only when the coach changed the file.
// Absolute, never "plus 4", and only from the weight it was meant to leave: a
// second run finds another weight there and changes nothing.
async function moveTarget(
  db: Db,
  id: string,
  w: number,
  today: string,
  onlyFrom?: number,
  program?: Program | null,
): Promise<boolean> {
  const { data: ex, error: exErr } = await db
    .from("training_exercises")
    .select("target_weight_kg")
    .eq("id", id)
    .single();
  if (exErr) throw exErr;
  if (!ex) throw new Error("unknown_exercise");

  const current = Number(ex.target_weight_kg ?? 0);
  if (current === w) return true;
  if (onlyFrom !== undefined && current !== onlyFrom) return false;

  // The goal lift only goes UP through the gate. The button is disabled until
  // the gate is ready, but the client is not the authority: the gate is counted
  // again here, or a stale tab could push the weight past what the log earned.
  const exercise = (program ?? (await storedProgram(db)))?.exercises.find((e) => e.id === id);
  if (exercise?.goal && w > current) {
    if (Math.abs(w - nextGoalKg(exercise.goal, current)) > 1e-9 || overMax(exercise, w)) {
      throw new Error("invalid_step");
    }
    const [{ data: sessions, error: e1 }, { data: sets, error: e2 }] = await Promise.all([
      db.from("training_sessions").select("*").lte("session_date", today).order("session_date", { ascending: false }),
      db.from("training_sets").select("*").eq("exercise_id", id).order("created_at", { ascending: false }),
    ]);
    if (e1 || e2) throw e1 ?? e2;
    // The same count the board shows: today's workout, while it is half done,
    // does not close a gate that the workouts before it opened.
    const road = roadOf({ ...exercise, target_weight_kg: current }, (sessions ?? []) as TrainingSession[], (sets ?? []) as TrainingSet[], today);
    if (!road?.ready) throw new Error("gate_not_ready");
  }

  let write = db.from("training_exercises").update({ target_weight_kg: w }).eq("id", id);
  if (onlyFrom !== undefined) write = write.eq("target_weight_kg", onlyFrom);
  const { data: moved, error } = await write.select("id");
  if (error) throw error;
  // Somebody else was faster between the read and the write: look again.
  if (onlyFrom !== undefined && (moved ?? []).length === 0) return moveTarget(db, id, w, today, onlyFrom, program);
  return true;
}

export async function setExerciseTargetWeight(
  exerciseId: string,
  weightKg: number,
  todayKey: string,
): Promise<void> {
  return writeTraining(async (db) => {
    const w = asOptionalWeight(weightKg);
    if (w === null) throw new Error("invalid_weight");
    await moveTarget(db, asId(exerciseId), w, asDateKey(todayKey));
    revalidatePath("/");
  });
}

// ── THE WEEK HE APPROVED ─────────────────────────────────────────────────────
// training_weeks holds the plan and, per raise, whether it really moved the
// target. What may move is decided first and written with the approval itself:
// a raise the log did not earn, or a weight that is no longer where the plan
// found it (the owner moved it themselves), is false from the start. The rest have no flag
// until they moved, and undo looks at everything that is not a plain false. A
// retry finds the week approved, takes the raises from the row and not from the
// phone, and only finishes the ones not done yet.
function asWeek(v: unknown): string {
  const key = asDateKey(v);
  if (weekStart(key) !== key) throw new Error("invalid_week");
  return key;
}

function asPlan(v: unknown, start: string): WeekPlan {
  const p = (v ?? {}) as Partial<WeekPlan>;
  if (!Array.isArray(p.days) || !Array.isArray(p.raises)) throw new Error("invalid_plan");
  if (p.days.length > 7 || p.raises.length > 30) throw new Error("invalid_plan");
  const basis = (b: unknown): PlanDay["basis"] => (isRule(b) ? b : "log");
  const days = p.days.map((d) => {
    const date = asDateKey(d.date);
    if (weekStart(date) !== start) throw new Error("invalid_plan");
    return {
      date,
      dayId: asId(d.dayId),
      why: asText(d.why, 200) ?? "",
      basis: basis(d.basis),
      ...(d.since === undefined ? {} : { since: asDateKey(d.since) }),
    };
  });
  if (new Set(days.map((d) => d.date)).size !== days.length) throw new Error("invalid_plan");
  const raises = p.raises.map((r) => {
    const from = asOptionalWeight(r.from);
    const to = asOptionalWeight(r.to);
    if (from === null || to === null || to <= from) throw new Error("invalid_plan");
    return {
      exerciseId: asId(r.exerciseId),
      dayId: asId(r.dayId),
      name: asText(r.name, 80) ?? "",
      from,
      to,
      why: asText(r.why, 200) ?? "",
      basis: basis(r.basis) as RuleId,
    };
  });
  if (new Set(raises.map((r) => r.exerciseId)).size !== raises.length) throw new Error("invalid_plan");
  return { v: 1, from: asDateKey(p.from), approvedOn: asDateKey(p.approvedOn), days, raises };
}

// Which of the raises stand at the weight they mean to leave, and are what the
// log earned on the day the owner approved: the same rules the proposal came from.
async function decideRaises(db: Db, plan: WeekPlan): Promise<PlanRaise[]> {
  if (plan.raises.length === 0) return [];
  const until = plan.approvedOn;
  const wanted = new Set(plan.raises.map((r) => r.exerciseId));
  const [program, sessions, daily, times, ...sets] = await Promise.all([
    storedProgram(db),
    db.from("training_sessions").select("*").lte("session_date", until).order("session_date", { ascending: false }),
    db.from("training_daily").select("*").lte("log_date", until).order("log_date", { ascending: false }),
    db.from("training_times").select("session_id, block_key, seconds, splits"),
    // One request per lift, newest first: a shared one could pass the row cap.
    ...plan.raises.map((r) =>
      db.from("training_sets").select("*").eq("exercise_id", r.exerciseId).order("created_at", { ascending: false }),
    ),
  ]);
  for (const { error } of [sessions, daily, times, ...sets]) if (error) throw error;
  const exercises: TrainingExercise[] = (program?.exercises ?? []).filter((e) => wanted.has(e.id));
  const dateOf = new Map(((sessions.data ?? []) as TrainingSession[]).map((s) => [s.id, s.session_date]));
  const due = dueRaises(
    {
      days: program?.days ?? [],
      weekTarget: program?.weekTarget ?? 1,
      exercises,
      sessions: (sessions.data ?? []) as TrainingSession[],
      sets: sets.flatMap((r) => (r.data ?? []) as TrainingSet[]).filter((s) => dateOf.has(s.session_id)),
      daily: (daily.data ?? []) as TrainingDaily[],
      times: ((times.data ?? []) as Omit<TrainingTime, "session_date">[]).flatMap((t) => {
        const session_date = dateOf.get(t.session_id);
        return session_date ? [{ ...t, session_date }] : [];
      }),
      today: until,
    },
    Array.from(new Set(exercises.map((e) => e.day_id))),
  );
  return plan.raises.map((r) => {
    const earned = due.some((d) => d.exerciseId === r.exerciseId && d.from === r.from && d.to === r.to);
    return earned ? r : { ...r, applied: false };
  });
}

// edit = the owner moved the days of a week that is already approved. Only the days
// change: the weights of an approval move by it or by its undo, never here.
export async function approveWeek(weekKey: string, input: WeekPlan, edit = false): Promise<WriteResult> {
  return writeQueued(async (db) => {
    const start = asWeek(weekKey);
    const fresh = asPlan(input, start);
    const read = async () => {
      const { data, error } = await db.from("training_weeks").select("*").eq("week_start", start).maybeSingle();
      if (error) throw error;
      return data as TrainingWeek | null;
    };
    let held = await read();
    if (!held?.accepted_at) {
      const row = { plan: { ...fresh, raises: await decideRaises(db, fresh) }, accepted_at: new Date().toISOString() };
      // Only one approval can take the week, also when two arrive together.
      const { error } = held
        ? await db.from("training_weeks").update(row).eq("week_start", start).is("accepted_at", null)
        : await db.from("training_weeks").upsert({ week_start: start, ...row }, { onConflict: "week_start", ignoreDuplicates: true });
      if (error) throw error;
      held = await read();
    }
    if (!held?.accepted_at) throw new Error("week_not_taken"); // undone meanwhile: the phone tries again
    if (edit === true && sameRaises(held.plan, fresh)) {
      held = { ...held, plan: { ...held.plan, days: fresh.days } }; // written below
    } else if (!samePlan(held.plan, fresh)) {
      // Another plan is approved for this week. Never "ok" over it: the page
      // gets the one that stands, and the owner undoes it first if the owner wants this one.
      revalidatePath("/");
      throw new Error("invalid_week");
    }

    const raises = held.plan.raises.map((r) => ({ ...r }));
    let failed: unknown = null;
    for (const r of raises) {
      if (r.applied !== undefined) continue;
      try {
        r.applied = await moveTarget(db, r.exerciseId, r.to, held.plan.approvedOn, r.from);
      } catch (e) {
        // The gate says no: the week stands, this one weight stays where it is.
        // Anything else leaves it open, for the retry or for an undo.
        if (e instanceof Error && /^(gate_not_ready|invalid_step|unknown_exercise)$/.test(e.message)) r.applied = false;
        else {
          failed = e;
          break;
        }
      }
    }
    // Always, also after a failure: what already moved must be on the record.
    const { error } = await db
      .from("training_weeks")
      .update({ plan: { ...held.plan, raises } })
      .eq("week_start", start)
      .eq("accepted_at", held.accepted_at);
    revalidatePath("/");
    if (failed ?? error) throw failed ?? error;
  });
}

// Back to before: every weight this approval moved or may have moved, and only
// if it still stands where the approval put it. The plan stays in the row, not approved.
export async function undoWeek(weekKey: string): Promise<WriteResult> {
  return writeQueued(async (db) => {
    const start = asWeek(weekKey);
    const { data: row, error: rErr } = await db.from("training_weeks").select("*").eq("week_start", start).maybeSingle();
    if (rErr) throw rErr;
    const held = row as TrainingWeek | null;
    if (!held?.accepted_at) return;
    for (const r of held.plan.raises) {
      if (r.applied !== false) await moveTarget(db, r.exerciseId, r.from, held.plan.approvedOn, r.to);
    }
    const plan = { ...held.plan, raises: held.plan.raises.map((r) => ({ ...r, applied: false })) };
    const { error } = await db.from("training_weeks").update({ plan, accepted_at: null }).eq("week_start", start);
    if (error) throw error;
    revalidatePath("/");
  });
}

// ── PERSONAL RECORDS ─────────────────────────────────────────────────────────
export async function addPr(
  lift: string,
  weightKg: number,
  reps: number,
  dateKey: string,
  notes?: string,
): Promise<void> {
  return writeTraining(async (db) => {
    const name = asText(lift, 80);
    if (!name) throw new Error("invalid_lift");
    const w = asOptionalWeight(weightKg);
    if (w === null) throw new Error("invalid_weight");

    const { error } = await db.from("training_prs").insert({
      lift: name,
      weight_kg: w,
      reps: asIntInRange(reps, 1, 500),
      pr_date: asDateKey(dateKey),
      notes: asText(notes, 300),
    });
    if (error) throw error;
    revalidatePath("/history");
    revalidatePath("/");
  });
}

export async function deletePr(id: string): Promise<void> {
  return writeTraining(async (db) => {
    const { error } = await db.from("training_prs").delete().eq("id", asId(id));
    if (error) throw error;
    revalidatePath("/history");
  });
}
