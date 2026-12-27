// ── Progress — pure history math (no I/O) ─────────────────────────────────────
// Everything here reads rows the pages already fetched; nothing writes. Only
// DONE sets count as training: a prefilled or undone slot is not a lift.

import { plannedSets, readShape } from "./session-shape.ts";
import { addDays, dayLabel, weekStart } from "./training.ts";
import type { TrainingDay, TrainingExercise, TrainingPr, TrainingSession, TrainingSet } from "./training.ts";

export type SetRow = Pick<TrainingSet, "session_id" | "exercise_id" | "set_index" | "reps" | "weight_kg" | "done">;

function num(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// ── The last workout ─────────────────────────────────────────────────────────
// The most recent session (on or before today) with at least one done set. A
// session row with no done set (a check in only, or every tap undone) is not
// a workout. `excludeSessionId` keeps the session being logged right now out,
// so the card answers "what did I do last time", not "what am I doing now".
export type LastWorkout = {
  session: TrainingSession;
  day: TrainingDay | null;
  done: number;
  planned: number;
};

export function lastWorkout(
  sessions: TrainingSession[],
  sets: SetRow[],
  days: TrainingDay[],
  exercises: TrainingExercise[],
  today: string,
  excludeSessionId: string | null,
): LastWorkout | null {
  const doneBySession = new Map<string, number>();
  for (const s of sets) {
    if (!s.done) continue;
    doneBySession.set(s.session_id, (doneBySession.get(s.session_id) ?? 0) + 1);
  }
  const candidate = sessions
    .filter((s) => s.id !== excludeSessionId && s.session_date <= today && (doneBySession.get(s.id) ?? 0) > 0)
    .sort((a, b) => (a.session_date < b.session_date ? 1 : a.session_date > b.session_date ? -1 : 0))[0];
  if (!candidate) return null;
  const day = candidate.day_id ? (days.find((d) => d.id === candidate.day_id) ?? null) : null;
  const planned = plannedIn(candidate, exercises);
  const done = doneBySession.get(candidate.id) ?? 0;
  return { session: candidate, day, done, planned: Math.max(planned, done) };
}

// How many sets the workout asked for: as it stood when it was done, or for a
// session without its shape, what the program asks for now.
function plannedIn(session: TrainingSession, exercises: TrainingExercise[]): number {
  const shape = readShape(session.shape);
  if (shape) return plannedSets(shape);
  return exercises.filter((e) => e.active && e.day_id === session.day_id).reduce((n, e) => n + e.sets_count, 0);
}

// ── One session, exercise by exercise ────────────────────────────────────────
export type LoggedSet = { set_index: number; reps: number | null; weight_kg: number | null };
export type ExerciseLog = { exerciseId: string; name: string; sets: LoggedSet[] };
export type SessionLog = {
  session: TrainingSession;
  day: TrainingDay | null;
  done: number;
  planned: number;
  exercises: ExerciseLog[];
};

export function sessionLogs(
  sessions: TrainingSession[],
  sets: SetRow[],
  days: TrainingDay[],
  exercises: TrainingExercise[],
): SessionLog[] {
  const dayById = new Map(days.map((d) => [d.id, d]));
  const exById = new Map(exercises.map((e) => [e.id, e]));

  const doneBySession = new Map<string, SetRow[]>();
  for (const s of sets) {
    if (!s.done) continue;
    const arr = doneBySession.get(s.session_id) ?? [];
    arr.push(s);
    doneBySession.set(s.session_id, arr);
  }

  return [...sessions]
    .sort((a, b) => (a.session_date < b.session_date ? 1 : a.session_date > b.session_date ? -1 : 0))
    .map((session) => {
      const day = session.day_id ? (dayById.get(session.day_id) ?? null) : null;
      const rows = doneBySession.get(session.id) ?? [];
      const byEx = new Map<string, LoggedSet[]>();
      for (const r of rows) {
        const arr = byEx.get(r.exercise_id) ?? [];
        arr.push({ set_index: r.set_index, reps: num(r.reps), weight_kg: num(r.weight_kg) });
        byEx.set(r.exercise_id, arr);
      }
      const list: ExerciseLog[] = Array.from(byEx.entries())
        .map(([exerciseId, s]) => ({
          exerciseId,
          name: exById.get(exerciseId)?.name ?? "תרגיל שנמחק",
          sets: s.sort((a, b) => a.set_index - b.set_index),
        }))
        .sort((a, b) => (exById.get(a.exerciseId)?.sort_order ?? 99) - (exById.get(b.exerciseId)?.sort_order ?? 99));
      const planned = plannedIn(session, exercises);
      return { session, day, done: rows.length, planned: Math.max(planned, rows.length), exercises: list };
    });
}

// ── The week: consistency ─────────────────────────────────────────────────────
// The unit is a TRAINED DAY: a calendar day with at least one done set. Two
// workouts marked on one day are one day, and an opened session with nothing
// marked is none. How much of the workout was done never matters here.
// The goal of a week is week_target in the plan.
export type Consistency = {
  thisWeek: number;
  streak: number; // consecutive weeks with the week's goal or more
  bestStreak: number;
  streakOpenEnded: boolean; // runs back to the first loaded week, which may be cut in half
  workouts: number;
  firstDate: string | null;
};

export function trainedDays(logs: SessionLog[]): Map<string, SessionLog[]> {
  const out = new Map<string, SessionLog[]>();
  for (const l of logs) {
    if (l.done === 0) continue;
    const arr = out.get(l.session.session_date) ?? [];
    arr.push(l);
    out.set(l.session.session_date, arr);
  }
  return out;
}

export function consistency(logs: SessionLog[], today: string, weekTarget: number): Consistency {
  const dates = Array.from(trainedDays(logs).keys()).filter((d) => d <= today).sort();
  const perWeek = new Map<string, number>();
  for (const d of dates) perWeek.set(weekStart(d), (perWeek.get(weekStart(d)) ?? 0) + 1);

  const current = weekStart(today);
  const closed = (w: string) => (perWeek.get(w) ?? 0) >= weekTarget;

  // The week still running can add to the streak but can never break it.
  let streak = closed(current) ? 1 : 0;
  let w = addDays(current, -7);
  while (closed(w)) {
    streak += 1;
    w = addDays(w, -7);
  }
  const firstWeek = dates.length > 0 ? weekStart(dates[0]) : null;

  let bestStreak = 0;
  let run = 0;
  if (firstWeek) {
    for (let k = firstWeek; k <= current; k = addDays(k, 7)) {
      run = closed(k) ? run + 1 : 0;
      if (run > bestStreak) bestStreak = run;
    }
  }
  return {
    thisWeek: perWeek.get(current) ?? 0,
    streak,
    bestStreak,
    streakOpenEnded: streak > 0 && firstWeek !== null && w <= firstWeek,
    workouts: logs.filter((l) => l.done > 0 && l.session.session_date <= today).length,
    firstDate: dates[0] ?? null,
  };
}

// ── Weekly volume ────────────────────────────────────────────────────────────
// Counted in done sets, not in kg moved: the log has no way to say "per hand",
// "two bells" or "body weight plus", so a kg total would be invented. Empty
// weeks inside the window are kept as zero, a gap is part of the picture.
export type WeekVolume = { week: string; sets: number; days: number };
export const VOLUME_MIN_WEEKS = 4;

export function weeklyVolume(logs: SessionLog[], today: string, maxWeeks = 12): WeekVolume[] {
  const trained = trainedDays(logs);
  const byWeek = new Map<string, WeekVolume>();
  for (const [date, list] of trained) {
    if (date > today) continue;
    const week = weekStart(date);
    const v = byWeek.get(week) ?? { week, sets: 0, days: 0 };
    v.days += 1;
    v.sets += list.reduce((n, l) => n + l.done, 0);
    byWeek.set(week, v);
  }
  const current = weekStart(today);
  const first = Array.from(byWeek.keys()).sort()[0];
  if (!first) return [];
  const out: WeekVolume[] = [];
  for (let i = maxWeeks - 1; i >= 0; i -= 1) {
    const week = addDays(current, -7 * i);
    if (week < first) continue;
    out.push(byWeek.get(week) ?? { week, sets: 0, days: 0 });
  }
  return out;
}

// ── One movement, several workouts ───────────────────────────────────────────
// The same lift is written slightly differently in each workout. Only two
// differences are certain enough to group: a scheduling note in brackets
// ("(דקות זוגיות)", "(דקה 3)") and the volume dose suffix (", נפח"). Anything else ("מרפקים צמודים", "נפיצות", "איטי") names
// a different movement and stays apart. Every point keeps its source workout.
const SCHEDULE_NOTE = /\s*\((?:דקה|דקות)[^()]*\)\s*$/;
const VOLUME_DOSE = /\s*,\s*נפח\s*$/;

export function movementName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().replace(SCHEDULE_NOTE, "").replace(VOLUME_DOSE, "").trim();
}

// ── Per movement over time (the progress graph) ──────────────────────────────
// One point per calendar day: the heaviest done set that day (its reps and its
// workout alongside) plus the day's total reps. A movement never logged with a
// weight is graphed by total reps, and one logged without reps either (a hold,
// a carry) by its number of sets.
export type Metric = "kg" | "reps" | "sets";
export type ProgressPoint = {
  date: string;
  topKg: number | null;
  topReps: number | null; // reps of the heaviest set
  totalReps: number;
  sets: number;
  sources: string[]; // workouts it was done in that day; the heaviest set's first
  manual: boolean; // a record typed by hand on a day with nothing logged
};
export type ExerciseSeries = {
  name: string;
  metric: Metric;
  isGoal: boolean;
  points: ProgressPoint[]; // oldest first
  sources: string[];
  lastDate: string; // "" when never trained
};

export function exerciseSeries(
  sessions: TrainingSession[],
  sets: SetRow[],
  exercises: TrainingExercise[],
  days: TrainingDay[],
  prs: TrainingPr[],
  goalName: string | null,
): ExerciseSeries[] {
  const dateBySession = new Map(sessions.map((s) => [s.id, s.session_date]));
  const dayById = new Map(days.map((d) => [d.id, d]));
  const exById = new Map(
    exercises.map((e) => {
      const day = dayById.get(e.day_id);
      return [e.id, { name: movementName(e.name), source: day ? dayLabel(day) : "" }];
    }),
  );
  const byName = new Map<string, Map<string, ProgressPoint>>();
  const blank = (date: string): ProgressPoint => ({
    date, topKg: null, topReps: null, totalReps: 0, sets: 0, sources: [], manual: false,
  });

  for (const r of sets) {
    if (!r.done) continue;
    const date = dateBySession.get(r.session_id);
    const ex = exById.get(r.exercise_id);
    if (!date || !ex) continue;
    const points = byName.get(ex.name) ?? new Map<string, ProgressPoint>();
    const p = points.get(date) ?? blank(date);
    const kg = num(r.weight_kg);
    const reps = num(r.reps);
    p.sets += 1;
    p.totalReps += reps ?? 0;
    const heavier = isBetter(kg, reps, p.topKg, p.topReps);
    if (ex.source && (heavier || !p.sources.includes(ex.source))) {
      const rest = p.sources.filter((s) => s !== ex.source);
      p.sources = heavier ? [ex.source, ...rest] : [...rest, ex.source];
    }
    if (heavier) {
      p.topKg = kg;
      p.topReps = reps;
    }
    points.set(date, p);
    byName.set(ex.name, points);
  }

  // A hand written record is a real dated lift, so it belongs on the same line.
  // It joins only a movement logged with weights, and only when it beats that day.
  for (const pr of prs) {
    const points = byName.get(movementName(pr.lift));
    const kg = num(pr.weight_kg);
    if (!points || !kg || !Array.from(points.values()).some((p) => p.topKg !== null)) continue;
    const p = points.get(pr.pr_date) ?? blank(pr.pr_date);
    if (!isBetter(kg, pr.reps, p.topKg, p.topReps)) continue;
    p.topKg = kg;
    p.topReps = pr.reps;
    p.manual = true;
    points.set(pr.pr_date, p);
  }

  const out: ExerciseSeries[] = [];
  for (const [name, map] of byName) {
    const points = Array.from(map.values()).sort((a, b) => (a.date < b.date ? -1 : 1));
    const logged = points.filter((p) => p.sets > 0);
    const metric: Metric = points.some((p) => p.topKg !== null)
      ? "kg"
      : points.some((p) => p.totalReps > 0)
        ? "reps"
        : "sets";
    const sources = Array.from(new Set(logged.flatMap((p) => p.sources))).sort((a, b) =>
      a.localeCompare(b, "he", { numeric: true }),
    );
    out.push({
      name, metric, points, sources,
      isGoal: name === goalName,
      lastDate: logged[logged.length - 1].date,
    });
  }
  if (goalName && !out.some((s) => s.isGoal)) {
    out.push({ name: goalName, metric: "kg", points: [], sources: [], isGoal: true, lastDate: "" });
  }
  // The goal lift is pinned, then the most recently trained, then the one with
  // the longest history.
  return out.sort((a, b) => {
    if (a.isGoal !== b.isGoal) return a.isGoal ? -1 : 1;
    if (a.lastDate !== b.lastDate) return a.lastDate < b.lastDate ? 1 : -1;
    return b.points.length - a.points.length || a.name.localeCompare(b.name, "he");
  });
}

// Heavier wins; at the same weight, more reps win. No weight never counts.
function isBetter(kg: number | null, reps: number | null, bestKg: number | null, bestReps: number | null): boolean {
  if (kg === null || kg <= 0) return false;
  if (bestKg === null) return true;
  return kg > bestKg || (kg === bestKg && (reps ?? 0) > (bestReps ?? 0));
}

// The value a point plots for its series. Null = trained that day, but the thing
// being graphed was not written down (a weighted lift marked without its kg).
export function pointValue(s: Pick<ExerciseSeries, "metric">, p: ProgressPoint): number | null {
  if (s.metric === "kg") return p.topKg;
  return s.metric === "reps" ? p.totalReps || null : p.sets;
}

// ── Records ──────────────────────────────────────────────────────────────────
// Read from the log: the heaviest set of each movement, the most reps done at
// that weight, and the first day it happened. A movement without weight keeps
// its longest single set. Manual records are merged in and win only when they
// are better, or when the log has never seen the lift.
export type LiftRecord = {
  name: string;
  kg: number | null;
  reps: number | null;
  date: string;
  source: string; // the workout, or "" for a manual record
  manual: boolean;
  isGoal: boolean;
};

export function liftRecords(
  sessions: TrainingSession[],
  sets: SetRow[],
  exercises: TrainingExercise[],
  days: TrainingDay[],
  prs: TrainingPr[],
  goalName: string | null,
): LiftRecord[] {
  const dateBySession = new Map(sessions.map((s) => [s.id, s.session_date]));
  const dayById = new Map(days.map((d) => [d.id, d]));
  const exById = new Map(exercises.map((e) => [e.id, e]));
  const best = new Map<string, LiftRecord>();

  const offer = (r: LiftRecord) => {
    const cur = best.get(r.name);
    if (!cur) {
      best.set(r.name, r);
      return;
    }
    const tie = (cur.kg ?? 0) === (r.kg ?? 0) && (cur.reps ?? 0) === (r.reps ?? 0);
    const better = (r.kg ?? 0) !== (cur.kg ?? 0) ? (r.kg ?? 0) > (cur.kg ?? 0) : (r.reps ?? 0) > (cur.reps ?? 0);
    if (better || (tie && r.date < cur.date)) best.set(r.name, r);
  };

  for (const s of sets) {
    if (!s.done) continue;
    const date = dateBySession.get(s.session_id);
    const ex = exById.get(s.exercise_id);
    if (!date || !ex) continue;
    const kg = num(s.weight_kg);
    const reps = num(s.reps);
    if (!kg && !reps) continue; // a hold with nothing written has no record
    const name = movementName(ex.name);
    const day = dayById.get(ex.day_id);
    offer({ name, kg: kg || null, reps, date, source: day ? dayLabel(day) : "", manual: false, isGoal: name === goalName });
  }
  for (const p of prs) {
    const name = movementName(p.lift);
    offer({ name, kg: num(p.weight_kg) || null, reps: num(p.reps), date: p.pr_date, source: "", manual: true, isGoal: name === goalName });
  }

  return Array.from(best.values()).sort((a, b) => {
    if (a.isGoal !== b.isGoal) return a.isGoal ? -1 : 1;
    if ((a.kg === null) !== (b.kg === null)) return a.kg === null ? 1 : -1;
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return a.name.localeCompare(b.name, "he");
  });
}
