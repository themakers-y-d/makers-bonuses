import { type TrainingDay, type TrainingExercise, type TrainingSession, exercisesOf, fmtKg } from "@/lib/training";
import { readShape } from "@/lib/session-shape";
import type { SetRow } from "@/lib/progress";
import type { SetValue, StoreState } from "../set-store";

// ── Correcting the marks of a past workout (pure) ────────────────────────────

// Every write of a set goes through the phone's queue. What is still in it, and
// what the server took since the page loaded, is laid over the loaded rows, so
// the row, the road, the graph and the totals all move with the tap itself.
type Writes = Pick<StoreState, "entries" | "confirmed">;

function writesOf(s: Writes): Map<string, SetValue | null> {
  const out = new Map(Object.entries(s.confirmed));
  for (const [key, e] of Object.entries(s.entries)) if (e.kind === "set") out.set(key, e.value);
  return out;
}
const numberOrNull = (t: string) => (t === "" || !Number.isFinite(Number(t)) ? null : Number(t));

export function withWrites(sessions: TrainingSession[], sets: SetRow[], store: Writes): SetRow[] {
  const writes = writesOf(store);
  if (writes.size === 0) return sets;
  const idOf = new Map(sessions.map((s) => [`${s.session_date}|${s.day_id}`, s.id]));
  const patch = new Map<string, SetRow | null>();
  for (const [key, v] of writes) {
    const [date, dayId, exerciseId, set] = key.split("|");
    const id = idOf.get(`${date}|${dayId}`);
    if (!id) continue;
    patch.set(`${id}|${exerciseId}|${set}`, v && {
      session_id: id, exercise_id: exerciseId, set_index: Number(set),
      reps: numberOrNull(v.reps), weight_kg: numberOrNull(v.weight), done: v.done,
    });
  }
  if (patch.size === 0) return sets;
  return [
    ...sets.filter((s) => !patch.has(`${s.session_id}|${s.exercise_id}|${s.set_index}`)),
    ...[...patch.values()].filter((s): s is SetRow => s !== null),
  ];
}

// "date|day" of every workout a set was written to in this page's life. Its row
// stays in the list even when the last mark was taken off.
export function touchedWorkouts(store: Writes): Set<string> {
  return new Set([...writesOf(store).keys()].map((k) => k.split("|").slice(0, 2).join("|")));
}

// ── What can be marked in one workout ────────────────────────────────────────
// `planned` 0 = the exercise is not in the program any more, or not in this
// workout: what was marked can be taken off, and nothing new is offered.
export type FixExercise = { id: string; name: string; planned: number; target: TrainingExercise | null; rows: SetRow[] };

export function fixExercises(
  session: TrainingSession,
  days: TrainingDay[],
  exercises: TrainingExercise[],
  sets: SetRow[],
): FixExercise[] {
  const mine = sets.filter((s) => s.session_id === session.id);
  const inProgram = days.some((d) => d.active && d.id === session.day_id);
  const plan = inProgram ? exercisesOf(session.day_id, exercises) : [];
  // What was planned that day, not what the plan says now.
  const asked = new Map(readShape(session.shape)?.blocks.flatMap((b) => b.seats.map((x) => [x.id, x.sets] as const)) ?? []);
  const planIds = new Set(plan.map((e) => e.id));
  const others = [...new Set(mine.filter((s) => s.done && !planIds.has(s.exercise_id)).map((s) => s.exercise_id))];
  return [
    ...plan.map((e) => ({ id: e.id, name: e.name, planned: asked.get(e.id) ?? e.sets_count, target: e, rows: mine.filter((s) => s.exercise_id === e.id) })),
    ...others.map((id) => ({
      id, name: exercises.find((e) => e.id === id)?.name ?? "תרגיל שנמחק", planned: 0, target: null,
      rows: mine.filter((s) => s.exercise_id === id && s.done),
    })),
  ];
}

// ── The numbers a new mark would write, and where they come from ─────────────
export type Numbers = { reps: string; weight: string };
export type Source =
  | { kind: "day" } // sets marked that day
  | { kind: "unmarked" } // numbers written that day on a set that was not marked
  | { kind: "earlier"; date: string }
  | { kind: "target" }
  | { kind: "none" }; // no weight anywhere, and none expected

export const textOf = (s: Pick<SetRow, "reps" | "weight_kg">): Numbers => ({
  reps: s.reps == null ? "" : String(s.reps),
  weight: s.weight_kg == null ? "" : fmtKg(Number(s.weight_kg)),
});

// The numbers most of the sets were done at, the heavier on a tie.
function mostly(rows: SetRow[]): SetRow | null {
  const count = new Map<string, number>();
  const key = (r: SetRow) => `${r.reps}|${r.weight_kg}`;
  for (const r of rows) count.set(key(r), (count.get(key(r)) ?? 0) + 1);
  return rows.reduce<SetRow | null>((m, r) => {
    if (!m) return r;
    const by = count.get(key(r))! - count.get(key(m))!;
    return by > 0 || (by === 0 && Number(r.weight_kg ?? 0) > Number(m.weight_kg ?? 0)) ? r : m;
  }, null);
}

export function startNumbers(
  ex: FixExercise,
  session: TrainingSession,
  sessions: TrainingSession[],
  sets: SetRow[],
): Numbers & { source: Source } {
  const target = ex.target;
  const targetReps = target?.target_reps == null ? "" : String(target.target_reps);
  const marked = mostly(ex.rows.filter((r) => r.done));
  const written = mostly(ex.rows.filter((r) => !r.done && r.weight_kg != null));
  const day = marked ?? written;
  const reps = (day && textOf(day).reps) || targetReps;
  const wantsKg = target?.target_weight_kg != null;
  if (day && (day.weight_kg != null || !wantsKg)) {
    return { reps, weight: textOf(day).weight, source: { kind: marked ? "day" : "unmarked" } };
  }
  const dateOf = new Map(sessions.map((s) => [s.id, s.session_date]));
  let from = "";
  let rows: SetRow[] = [];
  for (const s of sets) {
    const date = dateOf.get(s.session_id);
    if (!s.done || s.exercise_id !== ex.id || !s.weight_kg || !date || date >= session.session_date || date < from) continue;
    if (date > from) rows = [];
    from = date;
    rows.push(s);
  }
  const before = mostly(rows);
  if (before) return { reps: reps || textOf(before).reps, weight: textOf(before).weight, source: { kind: "earlier", date: from } };
  if (wantsKg) return { reps, weight: fmtKg(Number(target.target_weight_kg)), source: { kind: "target" } };
  return { reps, weight: "", source: { kind: "none" } };
}

// What the server would keep of a typed pair, or null when it would refuse it:
// whole reps, and weight with two decimals at most.
export function cleanNumbers(n: Numbers): Numbers | null {
  const reps = n.reps.trim();
  const weight = n.weight.trim().replace(",", ".");
  const r = Number(reps);
  const w = Number(weight);
  if (reps !== "" && (!Number.isInteger(r) || r < 0 || r > 500)) return null;
  if (weight !== "" && (!Number.isFinite(w) || w < 0 || w > 1000)) return null;
  return { reps: reps === "" ? "" : String(r), weight: weight === "" ? "" : fmtKg(Math.round(w * 100) / 100) };
}

// What a tap writes. Numbers typed in this correction win. A set that holds its
// own numbers keeps them, marked or not, and only what it lacks is filled in.
export type OldSet = Numbers & { done: boolean };
export function markNumbers(old: OldSet | undefined, typed: boolean, clean: Numbers | null): Numbers | null {
  if (typed || !old) return clean;
  if (old.done) return { reps: old.reps, weight: old.weight };
  if (old.reps === "" && old.weight === "") return clean;
  return { reps: old.reps || (clean?.reps ?? ""), weight: old.weight || (clean?.weight ?? "") };
}

// What taking a mark off leaves behind: the unmarked row that was there before,
// with the numbers written on it, or nothing.
export function unmarkValue(old: OldSet | undefined): SetValue | null {
  return old && !old.done ? old : null;
}
