// How each exercise goes up: the four kinds of `progress`, the heaviest weight
// at home, the goal, a lighter day and a weight that a new plan changed.

import { AT_MAX, exerciseMemory, overMax } from "../src/lib/coach.ts";
import { lighterExercises, lowDays } from "../src/lib/light-day.ts";
import type { Plan, Progress } from "../src/lib/plan.ts";
import type { Program } from "../src/lib/program.ts";
import { roadOf, ladderOf } from "../src/lib/road.ts";
import { goalGate, nextGoalKg } from "../src/lib/training.ts";
import { dueRaises, planNotes, proposeWeek } from "../src/lib/week-plan.ts";
import { type Log, check, did, emptyLog, lift, plan, programOf, same, withProgress, workout } from "./test-kit.mts";

const DAYS = ["2026-01-05", "2026-01-07", "2026-01-09", "2026-01-12", "2026-01-14"];
const TODAY = "2026-01-16";

function history(p: Program, rows: { reps?: number | null; kg?: number | null; sets?: number }[]): Log {
  const log = emptyLog();
  rows.forEach((r, i) => did(log, p, "a", DAYS[i], { squat: r }));
  return log;
}
const memoryOf = (p: Program, log: Log) => exerciseMemory(p.exercises, log.sessions, log.sets, TODAY, [], lowDays(log.daily)).get(p.exercises[0].id)!;
const raisesOf = (p: Program, log: Log) => dueRaises({ days: p.days, exercises: p.exercises, ...log, times: [], today: TODAY, weekTarget: p.weekTarget }, [p.days[0].id]).map((r) => [r.from, r.to]);
const notesOf = (p: Program, log: Log) => {
  const x = proposeWeek({ days: p.days, exercises: p.exercises, ...log, times: [], today: TODAY, weekTarget: p.weekTarget }, "2026-01-18")!;
  return planNotes(x, x.days, p.days).map((l) => l.text).join("\n");
};
const clean = { reps: 8, kg: 16 };

// ── kg ───────────────────────────────────────────────────────────────────────
{
  const p = withProgress({ kind: "kg", clean: 3, step_kg: 4 });
  const three = history(p, [clean, clean, clean]);
  same("kg: three clean workouts earn the step", [memoryOf(p, three).stepUp?.weight, raisesOf(p, three)], ["20", [[16, 20]]]);
  const two = history(p, [clean, clean]);
  same("kg: two are not enough", [memoryOf(p, two).stepUp, raisesOf(p, two)], [null, []]);
  same("kg: a missing set in the last workout stops it", raisesOf(p, history(p, [clean, clean, { ...clean, sets: 2 }])), []);
  same("kg: fewer reps than the plan stop it", raisesOf(p, history(p, [clean, clean, { ...clean, reps: 6 }])), []);
  same("kg: a change of weight on the way starts the count again", raisesOf(p, history(p, [{ ...clean, kg: 12 }, clean, clean])), []);
  same("kg: before any workout the target is what is shown", memoryOf(p, emptyLog()).prefill, { reps: "8", weight: "16" });
  const one = withProgress({ kind: "kg", clean: 1, step_kg: 2.5 });
  same("kg: clean 1 and half kilos", raisesOf(one, history(one, [clean])), [[16, 18.5]]);
}

// ── max_kg ───────────────────────────────────────────────────────────────────
{
  const p = withProgress({ kind: "kg", clean: 3, step_kg: 4, max_kg: 16 });
  const log = history(p, [clean, clean, clean]);
  const m = memoryOf(p, log);
  same("max_kg: at the heaviest one at home nothing goes up", [m.stepUp, m.atMax, m.prefill.weight, raisesOf(p, log)], [null, true, "16", []]);
  check("max_kg: and the sentence is said in the week", notesOf(p, log).includes(AT_MAX));
  same("max_kg: not before the step is earned", memoryOf(p, history(p, [clean])).atMax, false);
  const exact = withProgress({ kind: "kg", clean: 3, step_kg: 4, max_kg: 20 });
  same("max_kg: a step that lands exactly on it is allowed", raisesOf(exact, history(exact, [clean, clean, clean])), [[16, 20]]);
  const between = withProgress({ kind: "kg", clean: 3, step_kg: 4, max_kg: 18 });
  same("max_kg: a step over it is not cut to fit", raisesOf(between, history(between, [clean, clean, clean])), []);
  const climb = withProgress({ kind: "reps_then_kg", clean: 2, cap: 9, step_kg: 4, max_kg: 16 });
  same("max_kg: reps still go up", memoryOf(climb, history(climb, [clean, clean])).stepUp?.reps, "9");
  const top = history(climb, [{ reps: 9, kg: 16 }, { reps: 9, kg: 16 }]);
  same("max_kg: and stop at the cap", [memoryOf(climb, top).stepUp, memoryOf(climb, top).atMax], [null, true]);
  check("max_kg: a kind without a weight has none", !overMax({ progress: { kind: "reps", clean: 3, cap: 9 } }, 999) && !overMax({ progress: { kind: "kg", clean: 3, step_kg: 4 } }, 999));
}

// ── reps_then_kg ─────────────────────────────────────────────────────────────
{
  const p = withProgress({ kind: "reps_then_kg", clean: 2, cap: 10, step_kg: 4 });
  const up = memoryOf(p, history(p, [clean, clean])).stepUp;
  same("reps_then_kg: a rep first, same weight", [up?.reps, up?.weight], ["9", "16"]);
  same("reps_then_kg: no weight is raised for that", raisesOf(p, history(p, [clean, clean])), []);
  same("reps_then_kg: the earned rep stays the next time", memoryOf(p, history(p, [clean, clean, { reps: 9, kg: 16 }])).prefill, { reps: "9", weight: "16" });
  const top = history(p, [{ reps: 10, kg: 16 }, { reps: 10, kg: 16 }]);
  same("reps_then_kg: at the cap the weight goes up and the reps go back", [memoryOf(p, top).stepUp?.reps, memoryOf(p, top).stepUp?.weight, raisesOf(p, top)], ["8", "20", [[16, 20]]]);
}

// ── reps ─────────────────────────────────────────────────────────────────────
{
  const p = withProgress({ kind: "reps", clean: 3, cap: 10 }, { weight_kg: null });
  const body = { reps: 8, kg: null };
  const log = history(p, [body, body, body]);
  same("reps: a suggestion of one more, and nothing moves", [memoryOf(p, log).stepUp?.reps, memoryOf(p, log).stepUp?.weight, raisesOf(p, log)], ["9", "", []]);
  check("reps: it is said as something to try", notesOf(p, log).includes("אפשר לנסות 9"));
  const top = { reps: 10, kg: null };
  same("reps: at the cap it is quiet", memoryOf(p, history(p, [top, top, top])).stepUp, null);
}

// ── none, holds ──────────────────────────────────────────────────────────────
{
  const p = withProgress({ kind: "none" });
  same("none: never", [memoryOf(p, history(p, [clean, clean, clean, clean])).stepUp, raisesOf(p, history(p, [clean, clean, clean]))], [null, []]);
  const hold = withProgress({ kind: "kg", clean: 2, step_kg: 4 }, { reps: null, dose: "3 סטים של 40 מטר" });
  same("a carry without a number of reps goes up in kg", raisesOf(hold, history(hold, [{ reps: null, kg: 16 }, { reps: null, kg: 16 }])), [[16, 20]]);
}

// ── A lighter day ────────────────────────────────────────────────────────────
{
  const p = withProgress({ kind: "kg", clean: 3, step_kg: 4 });
  const log = history(p, [clean, clean, { ...clean, sets: 2 }, clean]);
  same("one set short breaks the row", raisesOf(p, log), []);
  log.daily.push({ log_date: DAYS[2], sleep: 1, stress: 2 });
  same("unless the body was low that day", raisesOf(p, log), [[16, 20]]);
}

// ── A new plan changed the weight ────────────────────────────────────────────
{
  const p = withProgress({ kind: "kg", clean: 3, step_kg: 4 });
  const log = history(p, [clean, clean, clean]);
  const changed: Program = { ...p, exercises: p.exercises.map((e) => ({ ...e, target_weight_kg: 12, weight_set_on: "2026-01-15" })) };
  same("a new weight in the plan wins over the log before it", [memoryOf(changed, log).prefill.weight, memoryOf(changed, log).stepUp], ["12", null]);
}

// ── The goal ─────────────────────────────────────────────────────────────────
const progress: Progress = { kind: "kg", clean: 3, step_kg: 4 };
const withGoal = (over: Partial<NonNullable<Plan["goal"]>> = {}, kg = 16, p2: Progress = progress) =>
  programOf(plan([workout("a", [lift("squat", { weight_kg: kg, progress: p2 })])], { goal: { exercise: "a/squat", goal_kg: 21, by: "2026-06-01", step_kg: 2.5, clean_sessions: 2, ...over } }));
{
  const p = withGoal();
  const e = p.exercises[0];
  same("goal: the ladder ends exactly at the goal", ladderOf(e.goal!), [16, 18.5, 21]);
  same("goal: the last step is what is left", [nextGoalKg(e.goal!, 18.5), nextGoalKg(e.goal!, 20), nextGoalKg(e.goal!, 21)], [21, 21, 21]);
  const two = history(p, [clean, clean]);
  same("goal: its own count and step, not the one of the exercise", [goalGate(e, two.sessions, two.sets, TODAY).ready, raisesOf(p, two)], [true, [[16, 18.5]]]);
  same("goal: one clean workout is not two", raisesOf(p, history(p, [clean])), []);
  const road = roadOf(e, two.sessions, two.sets, TODAY)!;
  same("goal: the road counts what is left", [road.left, road.clean, road.steps.map((s) => s.state)], [2, 2, ["now", "ahead", "ahead"]]);
  const wall = withGoal({}, 16, { ...progress, max_kg: 17 });
  const log = history(wall, [clean, clean]);
  same("goal: max_kg holds there too", raisesOf(wall, log), []);
  check("goal: and says so", notesOf(wall, log).includes(AT_MAX));
  const none = withProgress(progress);
  same("goal null: no road and no gate", [roadOf(none.exercises[0], [], [], TODAY), goalGate(none.exercises[0], [], [], TODAY).ready], [null, false]);
}

// ── The lighter day leaves the goal and the race whole ───────────────────────
{
  const race = workout("b", [lift("swing"), lift("press")]);
  race.blocks[0].for_time = true;
  const p = programOf(plan([workout("a", [lift("squat"), lift("row"), lift("once", { sets: 1 })]), race], { goal: { exercise: "a/squat", goal_kg: 21, by: "2026-06-01", step_kg: 2.5, clean_sessions: 2 } }));
  const light = lighterExercises(p.days, p.exercises);
  same("a lighter day takes a set only where it may", p.exercises.filter((e) => light.has(e.id)).map((e) => e.key), ["row"]);
}
