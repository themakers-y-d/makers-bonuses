// ── Coach: what the log says about the next workout and the next set ─────────
// Pure (no I/O): the board, the workout mode and the preview share
// it. Only a DONE set counts as training. A session row without one (minutes, a
// note, or a tap that was undone) is not a workout.

import { wasLight } from "./light-day.ts";
import {
  type AccentKey,
  type TrainingDay,
  type TrainingExercise,
  type TrainingSession,
  type TrainingSet,
  addDays,
  cycleDays,
  dayLabel,
  fmtKg,
  weekStart,
} from "./training.ts";

const STREAK_NOTE_FROM = 6;

// Ready for a ל in front of it: "ל-3 אימונים בשבוע", "לאימון אחד בשבוע".
export function perWeek(n: number): string {
  return n === 1 ? "אימון אחד בשבוע" : `-${n} אימונים בשבוע`;
}
export function cleanRow(n: number): string {
  return n === 1 ? "אימון נקי אחד" : `${n} אימונים נקיים ברצף`;
}

function num(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// ── Trained days ─────────────────────────────────────────────────────────────
export type Trained = { date: string; dayId: string | null; done: number };

export function trainedSessions(sessions: TrainingSession[], sets: TrainingSet[], today: string): Trained[] {
  const done = new Map<string, number>();
  for (const s of sets) if (s.done) done.set(s.session_id, (done.get(s.session_id) ?? 0) + 1);
  return sessions
    .filter((s) => s.session_date <= today && (done.get(s.id) ?? 0) > 0)
    .map((s) => ({ date: s.session_date, dayId: s.day_id, done: done.get(s.id) ?? 0 }))
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.done - a.done));
}

// ── Workouts that need rest between them ─────────────────────────────────────
// From gap_rules in the plan: two workouts that carry the same tag never sit
// closer than its hours. The log knows dates and not hours, so 48 hours is two
// days apart: yesterday is too close, the day before is fine.
export type Clash = { date: string; tag: string; hours: number };
type Gapped = Pick<TrainingDay, "id" | "gaps">;

const apart = (hours: number) => Math.ceil(hours / 24);

function daysApart(a: string, b: string): number {
  return Math.abs(Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000));
}

// The rule that two workouts on these two dates break, or null.
export function clashOf(a: Gapped | undefined, aDate: string, b: Gapped | undefined, bDate: string): Omit<Clash, "date"> | null {
  if (!a || !b) return null;
  const far = daysApart(aDate, bDate);
  const broken = a.gaps.filter((g) => b.gaps.some((x) => x.tag === g.tag) && far < apart(g.hours));
  return broken.sort((x, y) => y.hours - x.hours)[0] ?? null;
}

// The workout already done that stands too close to doing this one on `date`.
export function restBefore(day: Gapped, days: Gapped[], trained: Trained[], date: string): Clash | null {
  for (const t of trained) {
    if (t.date > date || (t.date === date && t.dayId === day.id)) continue;
    const clash = clashOf(day, date, days.find((d) => d.id === t.dayId), t.date);
    if (clash) return { ...clash, date: t.date };
  }
  return null;
}

// What a tag is called on the screen, as in plan/library.json. A tag nobody
// named stays general.
const TAGS: Record<string, string> = {
  ballistic: "תנועה נפיצה",
  "deep-knee": "כיפוף ברך עמוק",
  floor: "ירידה לרצפה וקימה",
  grip: "אחיזה חזקה",
  hang: "תלייה",
  "heavy-pull": "מתח עם משקל",
  jump: "קפיצה",
  neck: "תנועה סביב הצוואר",
  overhead: "ידיים מעל הראש",
  "shoulder-end-range": "כתף בקצה הטווח",
  "single-leg": "עבודה על רגל אחת",
  "spine-flexion": "כיפוף גב בעומס",
  "spine-load": "עומס על הגב התחתון",
  "wrist-load": "משקל על שורש כף היד",
};
export function tagName(tag: string): string {
  return TAGS[tag] ?? "אותו סוג עומס";
}

// ── Which workout comes next ─────────────────────────────────────────────────
export type Suggestion = { day: TrainingDay; reason: string | null };

export function suggestNext(
  days: TrainingDay[],
  sessions: TrainingSession[],
  sets: TrainingSet[],
  today: string,
): Suggestion | null {
  const cycle = cycleDays(days);
  if (cycle.length === 0) return null;
  const inCycle = new Set(cycle.map((d) => d.id));
  const trained = trainedSessions(sessions, sets, today);

  // Already training today: that is the workout on screen. Minutes written for a
  // workout count too. An empty row (a tap that was undone) does not.
  const now = trained.filter((t) => t.date === today && t.dayId);
  const chosen = sessions.find(
    (s) => s.session_date === today && s.day_id && s.duration_min !== null,
  );
  const todayId = now.find((t) => inCycle.has(t.dayId!))?.dayId ?? chosen?.day_id;
  const todayDay = todayId ? cycle.find((d) => d.id === todayId) : null;
  if (todayDay) return { day: todayDay, reason: null };

  const last = trained.find((t) => t.dayId && inCycle.has(t.dayId));
  const start = last ? (cycle.findIndex((d) => d.id === last.dayId) + 1) % cycle.length : 0;
  const waits = restBefore(cycle[start], days, trained, today);
  for (let k = 0; k < cycle.length; k += 1) {
    const day = cycle[(start + k) % cycle.length];
    if (restBefore(day, days, trained, today)) continue;
    return {
      day,
      reason: k === 0 || !waits ? null : `${dayLabel(cycle[start])} מחכה: יש בו ${tagName(waits.tag)}, ועברו פחות מ-${waits.hours} שעות מהקודם.`,
    };
  }
  return { day: cycle[start], reason: null };
}

// ── The week and the streak ──────────────────────────────────────────────────
export type WeekDay = { key: string; letter: string; accent: AccentKey | null; trained: boolean; isToday: boolean };
const LETTERS = ["א", "ב", "ג", "ד", "ה", "ו", "ש"];

export function weekDays(trained: Trained[], days: TrainingDay[], today: string): WeekDay[] {
  const start = weekStart(today);
  return LETTERS.map((letter, i) => {
    const key = addDays(start, i);
    const hit = trained.find((t) => t.date === key);
    const accent = hit ? (days.find((d) => d.id === hit.dayId)?.accent ?? "umbra") : null;
    return { key, letter, accent, trained: !!hit, isToday: key === today };
  });
}

// Days in a row that ended today or yesterday.
export function streakOf(trained: Trained[], today: string): number {
  const dates = new Set(trained.map((t) => t.date));
  let key = dates.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (dates.has(key)) {
    n += 1;
    key = addDays(key, -1);
  }
  return n;
}

export function streakNote(n: number, weekTarget: number): string | null {
  return n >= Math.max(STREAK_NOTE_FROM, weekTarget + 1) ? `${n} ימי אימון ברצף. התוכנית בנויה ל${perWeek(weekTarget)}.` : null;
}

// ── How one set reads and weighs ─────────────────────────────────────────────
// "5 סטים של 5 לכל יד" -> suffix "לכל יד". A set with no rep target (a carry, a
// hold) has only text: "40 מטר לכל יד".
export function doseOf(e: Pick<TrainingExercise, "dose" | "target_reps">): { suffix: string; text: string } {
  const tail = e.dose.match(/של\s+(.+)$/)?.[1]?.trim() ?? "";
  if (e.target_reps == null) return { suffix: "", text: tail || e.dose };
  const m = tail.match(/^\d+\s*(.*)$/);
  return { suffix: m ? m[1] : (e.dose.match(/,\s*(אחד לכל .+)$/)?.[1] ?? ""), text: "" };
}

// The kg one set moved. Reps written "לכל יד / רגל / צד" are done twice, and a
// double lift holds two bells of the logged weight. Body weight is not counted.
export function setVolume(
  e: Pick<TrainingExercise, "name" | "dose" | "target_reps" | "needs">,
  reps: number | null,
  kg: number | null,
): number {
  if (!reps || !kg) return 0;
  const sides = /^לכל (יד|רגל|צד|כיוון)/.test(doseOf(e).suffix) ? 2 : 1;
  const bells = e.needs.includes("kettlebell-pair") || /כפול/.test(e.name) ? 2 : 1;
  return reps * kg * sides * bells;
}

export function loadText(reps: string, kg: string): string {
  if (reps && kg) return `${reps} × ${kg} ק״ג`;
  if (kg) return `${kg} ק״ג`;
  return reps ? `${reps} חזרות` : "";
}

// ── Memory of one exercise ───────────────────────────────────────────────────
export type ExerciseMemory = {
  last: { date: string; text: string } | null;
  // What an open set shows before anything was typed.
  prefill: { reps: string; weight: string };
  // Enough full sessions at the same numbers in a row: the next step, by the
  // exercise's own `progress`.
  stepUp: { reps: string; weight: string; label: string } | null;
  // The step is earned and there is no heavier one at home (progress.max_kg).
  atMax: boolean;
};

type Row = { reps: number | null; kg: number | null };

function summary(rows: Row[]): string {
  const groups: { load: string; n: number }[] = [];
  for (const r of rows) {
    const load = loadText(r.reps ? String(r.reps) : "", r.kg ? fmtKg(r.kg) : "");
    const g = groups.find((x) => x.load === load);
    if (g) g.n += 1;
    else groups.push({ load, n: 1 });
  }
  const sets = (n: number) => (n === 1 ? "סט אחד" : `${n} סטים`);
  if (groups.length > 2) {
    const top = [...rows].sort((a, b) => (b.kg ?? 0) - (a.kg ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0];
    return `עד ${loadText(top.reps ? String(top.reps) : "", top.kg ? fmtKg(top.kg) : "")}, ${sets(rows.length)}`;
  }
  return groups.map((g) => (g.load ? `${g.load}, ${sets(g.n)}` : sets(g.n))).join(" ועוד ");
}

// The weight most of the sets were done at, the heavier one on a tie.
function mainKg(rows: Row[]): number | null {
  const count = new Map<number, number>();
  for (const r of rows) if (r.kg) count.set(r.kg, (count.get(r.kg) ?? 0) + 1);
  let best: number | null = null;
  for (const [kg, n] of count) {
    const b = best === null ? 0 : (count.get(best) ?? 0);
    if (n > b || (n === b && kg > (best ?? 0))) best = kg;
  }
  return best;
}

// A weight approved in the weekly plan, and the day it was approved. Until the
// first workout after it, it wins over last time's kg.
export type ApprovedRaise = { exerciseId: string; to: number; on: string };

export function exerciseMemory(
  exercises: TrainingExercise[],
  sessions: TrainingSession[],
  sets: TrainingSet[],
  today: string,
  raises: ApprovedRaise[] = [],
  low: ReadonlySet<string> = new Set(), // days of low body answers, see lowDays()
): Map<string, ExerciseMemory> {
  const dateOf = new Map(sessions.filter((s) => s.session_date < today).map((s) => [s.id, s.session_date]));
  const byEx = new Map<string, Map<string, TrainingSet[]>>(); // exercise -> date -> done rows
  for (const s of sets) {
    const date = s.done ? dateOf.get(s.session_id) : undefined;
    if (!date) continue;
    const m = byEx.get(s.exercise_id) ?? new Map<string, TrainingSet[]>();
    m.set(date, [...(m.get(date) ?? []), s]);
    byEx.set(s.exercise_id, m);
  }

  const out = new Map<string, ExerciseMemory>();
  for (const e of exercises) {
    const past = Array.from(byEx.get(e.id) ?? [])
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([date, rows]) => ({
        date,
        rows: rows
          .sort((a, b) => a.set_index - b.set_index)
          .map((r): Row => ({ reps: num(r.reps), kg: num(r.weight_kg) })),
      }));
    const targetKg = num(e.target_weight_kg);
    const lastKg = past[0] ? mainKg(past[0].rows) : null;
    // The goal lift is prefilled only from its own target: the gate counts
    // sets at the target weight, and only the gate moves it.
    // A new plan that changed the weight wins over everything logged before it.
    const planned = e.weight_set_on !== null && (!past[0] || past[0].date <= e.weight_set_on);
    const raised = raises.find(
      (r) => r.exerciseId === e.id && (!past[0] || past[0].date <= r.on) && r.to > (lastKg ?? 0) && !(planned && r.on <= e.weight_set_on!),
    );
    const kg = e.goal ? targetKg : (raised?.to ?? (planned ? targetKg : (lastKg ?? targetKg)));
    // A lift that goes up in reps keeps the reps it already earned.
    const climbs = e.progress.kind === "reps" || e.progress.kind === "reps_then_kg";
    const lastReps = !e.goal && climbs && past[0] && !raised && !planned ? Math.min(...past[0].rows.map((r) => r.reps ?? 0)) : 0;
    const reps = e.target_reps != null ? Math.max(e.target_reps, lastReps) : null;
    const next = e.goal || raised || planned ? NO_STEP : stepOf(e, past.filter((p) => !wasLight(e, p.date, p.rows.length, low)).map((p) => p.rows));
    out.set(e.id, {
      last: past[0] ? { date: past[0].date, text: summary(past[0].rows) } : null,
      prefill: { reps: reps != null ? String(reps) : "", weight: kg != null ? fmtKg(kg) : "" },
      ...next,
    });
  }
  return out;
}

export const AT_MAX = "זה המשקל הכי כבד שיש לכם. תגידו לתמיר, והוא ייתן את הצעד הבא";

// Past the heaviest one the owner has, the weight is never raised.
export function overMax(e: Pick<TrainingExercise, "progress">, kg: number): boolean {
  const p = e.progress;
  return (p.kind === "kg" || p.kind === "reps_then_kg") && p.max_kg !== undefined && kg > p.max_kg;
}

type Step = Pick<ExerciseMemory, "stepUp" | "atMax">;
const NO_STEP: Step = { stepUp: null, atMax: false };

// past = newest first. "reps" is only said: it has no kg to move.
function stepOf(e: TrainingExercise, past: Row[][]): Step {
  const p = e.progress;
  if (p.kind === "none") return NO_STEP;
  const last = past.slice(0, p.clean);
  if (last.length < p.clean) return NO_STEP;
  const kg = last[0][0]?.kg ?? null;
  const reps = last[0][0]?.reps ?? null;
  if (p.kind !== "reps" && !kg) return NO_STEP;
  if (e.target_reps != null && (reps ?? 0) < e.target_reps) return NO_STEP;
  const clean = last.every((rows) => rows.length >= e.sets_count && rows.every((r) => r.kg === kg && r.reps === reps));
  if (!clean) return NO_STEP;
  if (p.kind !== "kg" && reps !== null && reps < p.cap) {
    const label = p.kind === "reps" ? `${cleanRow(p.clean)}. אפשר לנסות ${reps + 1} חזרות` : `${cleanRow(p.clean)}. לעלות ל-${reps + 1} חזרות`;
    return { stepUp: { reps: String(reps + 1), weight: kg === null ? "" : fmtKg(kg), label }, atMax: false };
  }
  if (p.kind === "reps" || !kg) return NO_STEP; // at the cap: what comes next is for the coach
  const to = kg + p.step_kg;
  if (overMax(e, to)) return { stepUp: null, atMax: true };
  return {
    stepUp: { reps: e.target_reps != null ? String(e.target_reps) : "", weight: fmtKg(to), label: `${cleanRow(p.clean)}. לעלות ל-${fmtKg(to)} ק״ג` },
    atMax: false,
  };
}

// ── Heavier than anything in the window ──────────────────────────────────────
// By movement, not by row: the same lift lives in more than one workout.
function liftName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, "").replace(/, נפח$/, "").trim();
}

export type Heaviest = { name: string; kg: number; before: number };

export function newHeaviest(
  todays: { exercise: TrainingExercise; kg: number }[],
  exercises: TrainingExercise[],
  sessions: TrainingSession[],
  sets: TrainingSet[],
  today: string,
): Heaviest[] {
  const past = new Set(sessions.filter((s) => s.session_date < today).map((s) => s.id));
  const nameOf = new Map(exercises.map((e) => [e.id, liftName(e.name)]));
  const before = new Map<string, number>();
  for (const s of sets) {
    const name = s.done && past.has(s.session_id) ? nameOf.get(s.exercise_id) : undefined;
    const kg = num(s.weight_kg);
    if (name && kg) before.set(name, Math.max(before.get(name) ?? 0, kg));
  }
  const top = new Map<string, number>();
  for (const t of todays) {
    const name = liftName(t.exercise.name);
    if (t.kg > 0) top.set(name, Math.max(top.get(name) ?? 0, t.kg));
  }
  return Array.from(top)
    .filter(([name, kg]) => before.has(name) && kg > before.get(name)!)
    .map(([name, kg]) => ({ name, kg, before: before.get(name)! }));
}
