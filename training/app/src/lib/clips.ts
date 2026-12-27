// ── Technique clips — rules shared by the server and the phone (pure) ────────
// Once a month one set of a main lift is filmed, and shown beside the one from
// about two months before. The file sits in the private bucket training-clips,
// the row in training_clips.

import { addDays, cycleDays } from "./training.ts";
import type { TrainingDay, TrainingExercise, TrainingSession } from "./training.ts";
import { type SetRow, movementName } from "./progress.ts";

export type Clip = {
  id: string;
  exercise_id: string | null;
  movement: string;
  clip_date: string; // 'YYYY-MM-DD'
  reps: number | null;
  weight_kg: number | null;
  note: string | null;
};

export const CLIP_MAX_BYTES = 50 * 1024 * 1024; // the bucket's own limit
export const CLIP_EXT: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };
export const COMPARE_GAP_DAYS = 60;
export const FILM_EVERY_DAYS = 30;

// The bucket takes exactly three types, bare. A recorder adds ";codecs=…", and
// some pickers give no type at all, only a file name.
export function clipMime(file: { type: string; name: string }): string | null {
  const type = file.type.split(";")[0].trim().toLowerCase();
  if (type in CLIP_EXT) return type;
  if (type === "video/x-m4v") return "video/mp4";
  if (type !== "") return null;
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext === "mov") return "video/quicktime";
  if (ext === "mp4" || ext === "m4v") return "video/mp4";
  return ext === "webm" ? "video/webm" : null;
}

export function newestFirst(clips: Clip[]): Clip[] {
  return [...clips].sort((a, b) => (a.clip_date < b.clip_date ? 1 : a.clip_date > b.clip_date ? -1 : 0));
}

const dayNo = (key: string) => Date.parse(`${key}T00:00:00Z`) / 86400000;

// The clip to show beside `after`: the one closest to two months before it.
// Two clips of one day are not a before and an after.
export function clipBefore(after: Clip, clips: Clip[]): Clip | null {
  const want = dayNo(after.clip_date) - COMPARE_GAP_DAYS;
  return clips
    .filter((c) => c.movement === after.movement && c.clip_date < after.clip_date)
    .reduce<Clip | null>((m, c) => (!m || Math.abs(dayNo(c.clip_date) - want) < Math.abs(dayNo(m.clip_date) - want) ? c : m), null);
}

// ── What the log says about a day ────────────────────────────────────────────
// Every movement done that day with its heaviest set (then the most reps), the
// one most likely to be the set the owner filmed.
export type LoggedLift = { exerciseId: string; movement: string; reps: number | null; kg: number | null };

export function liftsOn(date: string, sessions: TrainingSession[], sets: SetRow[], exercises: TrainingExercise[]): LoggedLift[] {
  const ids = new Set(sessions.filter((s) => s.session_date === date).map((s) => s.id));
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const out = new Map<string, LoggedLift>();
  for (const s of sets) {
    const ex = byId.get(s.exercise_id);
    if (!s.done || !ex || !ids.has(s.session_id)) continue;
    const movement = movementName(ex.name);
    const kg = s.weight_kg ? Number(s.weight_kg) : null;
    const best = out.get(movement);
    if (!best || (kg ?? 0) > (best.kg ?? 0) || ((kg ?? 0) === (best.kg ?? 0) && (s.reps ?? 0) > (best.reps ?? 0))) {
      out.set(movement, { exerciseId: ex.id, movement, reps: s.reps, kg });
    }
  }
  return [...out.values()];
}

// Movements of the current program, once each, loaded lifts first.
export type FilmOption = { exerciseId: string; movement: string; main: boolean; goal: boolean };

export function filmOptions(days: TrainingDay[], exercises: TrainingExercise[]): FilmOption[] {
  const order = new Map(cycleDays(days).map((d, i) => [d.id, i]));
  const out = new Map<string, FilmOption>();
  for (const e of exercises.filter((x) => x.active && order.has(x.day_id)).sort((a, b) => order.get(a.day_id)! - order.get(b.day_id)! || a.sort_order - b.sort_order)) {
    const movement = movementName(e.name);
    const was = out.get(movement);
    const main = Number(e.target_weight_kg ?? 0) > 0;
    out.set(movement, {
      exerciseId: was?.exerciseId ?? e.id, movement,
      main: main || !!was?.main, goal: e.goal !== null || !!was?.goal,
    });
  }
  return [...out.values()].sort((a, b) => Number(b.goal) - Number(a.goal) || Number(b.main) - Number(a.main));
}

// ── Once a month ─────────────────────────────────────────────────────────────
// The movement most worth filming now, or null while any clip is under a month
// old. Only a loaded lift the owner really trained this month. One that already has a
// clip comes first, because filming it completes a comparison.
export function filmNext(
  clips: Clip[],
  days: TrainingDay[],
  exercises: TrainingExercise[],
  sessions: TrainingSession[],
  sets: SetRow[],
  today: string,
): FilmOption | null {
  const monthAgo = addDays(today, -FILM_EVERY_DAYS);
  if (clips.some((c) => c.clip_date > monthAgo)) return null;
  const recent = new Set(sessions.filter((s) => s.session_date > monthAgo && s.session_date <= today).map((s) => s.id));
  const nameOf = new Map(exercises.map((e) => [e.id, movementName(e.name)]));
  const done = new Map<string, number>();
  for (const s of sets) {
    const name = nameOf.get(s.exercise_id);
    if (s.done && name && recent.has(s.session_id)) done.set(name, (done.get(name) ?? 0) + 1);
  }
  const filmed = new Set(clips.map((c) => c.movement));
  const score = (o: FilmOption) => (filmed.has(o.movement) ? 1e6 : 0) + (o.goal ? 1e5 : 0) + (done.get(o.movement) ?? 0);
  return filmOptions(days, exercises)
    .filter((o) => o.main && done.has(o.movement))
    .reduce<FilmOption | null>((m, o) => (!m || score(o) > score(m) ? o : m), null);
}
