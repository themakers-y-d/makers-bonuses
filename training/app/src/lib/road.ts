// ── The road to the goal: the goal lift as a forecast (pure, no I/O) ─────────
// Where the owner stands, how many clean sessions are left, the pace the date
// asks for and the pace there really is. The goal comes from plan.json and sits
// on the exercise; a plan without one has no road. What a clean session IS lives
// in one place only: goalGate in lib/training. Here it is asked, session by
// session.

import { addDays, goalGate } from "./training.ts";
import type { Goal, TrainingExercise, TrainingSession, TrainingSet } from "./training.ts";
import type { SetRow } from "./progress.ts";

// The pace is read over the last eight weeks, or since the first session of the
// lift when that is closer. Less than this and there is no forecast.
export const ROAD_WINDOW_DAYS = 56;
export const ROAD_MIN_CLEAN = 3;
export const ROAD_MIN_DAYS = 14;
export type RoadStatus =
  | "arrived" // the goal was lifted while it was the working weight
  | "open" // the goal is the working weight, not lifted yet
  | "thin" // not enough sessions for a forecast
  | "ahead" // their pace gets there by the date
  | "behind" // their pace gets there after it
  | "impossible" // no sane pace gets there by the date
  | "late"; // the date has passed

export type RoadStep = { kg: number; state: "done" | "now" | "ahead"; clean: number };

export type Road = {
  goal: Goal;
  status: RoadStatus;
  kg: number; // the working weight now
  clean: number; // clean sessions in a row at it, 0..goal.clean
  ready: boolean; // the next step is earned
  steps: RoadStep[];
  left: number; // clean sessions left until the goal opens
  goalDate: string;
  daysLeft: number; // 0 or less once the date passed
  needPerWeek: number | null; // from today to the date
  paceFrom: string | null; // first day the pace is measured from
  paceFull: boolean; // the whole window, not "since the first session"
  perWeek: number | null; // their pace, only once it can be trusted
  missingClean: number; // clean sessions still needed for a forecast
  forecastFrom: string | null; // enough sessions, too few days: the day it can be read
  arrival: string | null; // at their pace
  earliest: string | null; // at goal.maxPerWeek, the soonest that makes sense
};

const DAY_MS = 86400000;
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

// From the weight in the plan up to the goal, step by step. The last step is
// whatever is left.
export function ladderOf(goal: Goal): number[] {
  const out: number[] = [];
  for (let i = 0; goal.startKg + i * goal.stepKg < goal.kg - 1e-9; i += 1) out.push(goal.startKg + i * goal.stepKg);
  return [...out, goal.kg];
}

export function roadOf(
  exercise: TrainingExercise | null,
  sessions: TrainingSession[],
  sets: SetRow[],
  today: string,
): Road | null {
  const kg = exercise?.target_weight_kg == null ? null : Number(exercise.target_weight_kg);
  if (!exercise?.goal || kg === null || !Number.isFinite(kg)) return null;
  const { goal } = exercise;

  const mine: TrainingSet[] = sets
    .filter((s) => s.done && s.exercise_id === exercise.id)
    .map((s) => ({ ...s, id: `${s.session_id}:${s.set_index}`, rpe: null }));
  const setsOf = new Map<string, TrainingSet[]>();
  for (const s of mine) setsOf.set(s.session_id, [...(setsOf.get(s.session_id) ?? []), s]);
  const cleanAt = (s: TrainingSession, target: number) =>
    goalGate({ ...exercise, target_weight_kg: target, weight_set_on: null }, [s], setsOf.get(s.id) ?? [], s.session_date).clean === 1;

  // Today's session counts the moment it is clean. Until then it is a workout
  // in progress, not a failed one, and must not wipe the road mid set.
  const past = sessions
    .filter((s) => setsOf.has(s.id) && s.session_date <= today && (s.session_date < today || cleanAt(s, kg)))
    .sort((a, b) => (a.session_date < b.session_date ? -1 : a.session_date > b.session_date ? 1 : 0));

  const gate = goalGate(exercise, past, mine, today);
  const stepsLeft = Math.max(0, Math.ceil((goal.kg - kg) / goal.stepKg - 1e-9));
  const left = Math.max(0, stepsLeft * goal.clean - gate.clean);

  // The rungs behind come from the plan, the ones ahead from the weight now: it
  // may have gone down by a few percent and stand between two rungs.
  const behind = ladderOf(goal).filter((s) => s < kg);
  const ahead = Array.from({ length: Math.max(0, stepsLeft) }, (_, i) => kg + i * goal.stepKg).filter((s) => s < goal.kg);
  const steps: RoadStep[] = [...new Set([...behind, kg, ...ahead, ...(stepsLeft > 0 ? [goal.kg] : [])])]
    .sort((a, b) => a - b)
    .map((step) => ({
      kg: step,
      state: step < kg ? "done" : step === kg ? "now" : "ahead",
      clean: step < kg ? goal.clean : step === kg ? gate.clean : 0,
    }));

  // The clean sessions that moved them along: at most goal.clean per step, and a run
  // that was broken before it was whole does not count, because it was started
  // over. At the working weight it is exactly what the gate counts now.
  const ladder = steps.map((s) => s.kg).filter((s) => s <= kg).reverse();
  const moved: string[] = [];
  let at = -Infinity;
  let run: string[] = [];
  for (const s of past) {
    const step = ladder.find((w) => cleanAt(s, w)) ?? null;
    if (step !== null && step > at) {
      moved.push(...run);
      at = step;
      run = [s.session_date];
    } else if (step === at) {
      if (run.length < goal.clean) run.push(s.session_date);
    } else if (run.length < goal.clean) {
      run = [];
    }
  }
  if (at === kg) run = gate.clean > 0 ? past.slice(-gate.clean).map((s) => s.session_date) : [];
  moved.push(...run);

  // The first session of the lift ever opens the clock. It is where the counting
  // starts, so it is not itself progress made since then.
  const windowFrom = addDays(today, -ROAD_WINDOW_DAYS);
  const first = past[0]?.session_date ?? null;
  const paceFull = first !== null && first <= windowFrom;
  const paceFrom = first === null ? null : paceFull ? windowFrom : first;
  const inWindow = paceFrom === null ? [] : moved.filter((d) => d >= paceFrom);
  const days = paceFrom === null ? 0 : daysBetween(paceFrom, today);
  const missingClean = Math.max(0, ROAD_MIN_CLEAN - inWindow.length);
  const enough = missingClean === 0 && days >= ROAD_MIN_DAYS;
  const perWeek = enough && paceFrom ? (inWindow.filter((d) => d > paceFrom).length * 7) / days : null;

  const daysLeft = daysBetween(today, goal.by);
  const needPerWeek = daysLeft > 0 ? (left * 7) / daysLeft : null;
  const arrival = perWeek ? addDays(today, Math.ceil((left * 7) / perWeek)) : null;

  let status: RoadStatus;
  if (stepsLeft === 0) {
    const ids = new Set(sessions.filter((s) => s.session_date <= today).map((s) => s.id));
    status = mine.some((s) => ids.has(s.session_id) && Number(s.weight_kg ?? 0) >= goal.kg) ? "arrived" : "open";
  } else if (needPerWeek === null) status = "late";
  else if (arrival !== null && arrival <= goal.by) status = "ahead";
  else if (needPerWeek > goal.maxPerWeek) status = "impossible";
  else status = arrival === null ? "thin" : "behind";

  return {
    status, kg, clean: gate.clean, ready: gate.ready, steps, left,
    goal, goalDate: goal.by, daysLeft, needPerWeek,
    paceFrom, paceFull, perWeek, missingClean,
    forecastFrom: missingClean === 0 && !enough && paceFrom ? addDays(paceFrom, ROAD_MIN_DAYS) : null,
    arrival, earliest: left > 0 ? addDays(today, Math.ceil((left * 7) / goal.maxPerWeek)) : null,
  };
}
