// ── The program: the rows of the database, joined with the plan ──────────────
// The rows (training_days, training_exercises) hold what the log points at and
// what the owner earned: ids, names, sets, the weight now. The plan holds the
// rest: how the exercises are grouped into blocks, the format of each block, the
// warm up, how each exercise goes up, the goal and the rest rules. joinPlan puts
// what belongs to a row on that row, so no screen has to know the plan.
//
// An exercise that no block claims still renders, in a trailing "עוד" block, so
// a movement can never disappear from the screen.

import type { Area, Plan, PlanBlock, PlanWorkout, Progress } from "./plan.ts";
import type { DayGap, DayRow, ExerciseRow, Goal, TrainingDay, TrainingExercise } from "./training.ts";

export type BlockClock =
  | { kind: "emom"; minutes: number; stations: string[] } // exercise keys, one per minute, rotating
  | { kind: "rest"; seconds: number[] }; // quick rest buttons

export type ProgramBlock = {
  title: string;
  minutes: number;
  format: string;
  keys: string[];
  clock: BlockClock;
  // How a rest block flows in workout mode, in seconds. "between" = after an
  // exercise when the round goes on (0 = straight to the next exercise),
  // "after" = when the round is over. It is the written `format` as numbers.
  rest?: { between: number; after: number };
  // Done for time: every round is a split, and the whole block races its past.
  forTime: boolean;
};

export type WarmupStep = { name: string; seconds: number; detail: string };

export type DayPlan = {
  minutes: number;
  tags: string[];
  blocks: ProgramBlock[];
  warmup: WarmupStep[];
};

export type Program = {
  owner: string;
  title: string;
  weekTarget: number;
  days: TrainingDay[];
  exercises: TrainingExercise[];
};

// More heavy sessions of the goal lift than this in one week is not a plan.
const GOAL_MAX_PER_WEEK = 2;

const blockOf = (b: PlanBlock): ProgramBlock => ({
  title: b.title,
  minutes: b.minutes,
  format: b.format,
  keys: b.exercises,
  clock: b.clock,
  ...(b.rest ? { rest: b.rest } : {}),
  forTime: b.for_time,
});

export function dayPlanOf(w: PlanWorkout): DayPlan {
  return { minutes: w.minutes, tags: w.tags, blocks: w.blocks.map(blockOf), warmup: w.warmup };
}

const NO_PROGRESS: Progress = { kind: "none" };

export function joinPlan(plan: Plan, dayRows: DayRow[], exerciseRows: ExerciseRow[]): Program {
  const workoutOf = new Map(plan.days.map((d) => [d.key, d]));
  const goal = goalOf(plan);
  const keyOfDay = new Map(dayRows.map((d) => [d.id, d.key]));

  const exercises = exerciseRows.map((row): TrainingExercise => {
    const dayKey = keyOfDay.get(row.day_id) ?? "";
    const file = row.active ? workoutOf.get(dayKey)?.exercises.find((e) => e.key === row.key) : undefined;
    return {
      ...row,
      area: (file?.area ?? row.area ?? null) as Area | null,
      tags: file?.tags ?? row.tags ?? [],
      needs: file?.needs ?? row.needs ?? [],
      progress: file?.progress ?? NO_PROGRESS,
      goal: file && goal && goal.dayKey === dayKey && goal.key === row.key ? goal.goal : null,
    };
  });

  const days = dayRows.map((row): TrainingDay => {
    const file = row.active ? workoutOf.get(row.key) : undefined;
    // An archived workout keeps its tags too: yesterday's heavy day counts also
    // when the plan changed this morning.
    const tags = new Set(exercises.filter((e) => e.day_id === row.id && (e.active || !row.active)).flatMap((e) => e.tags));
    const gaps = plan.gap_rules
      .filter((r) => tags.has(r.tag))
      .map((r): DayGap => ({ tag: r.tag, hours: r.hours }));
    return { ...row, plan: file ? dayPlanOf(file) : null, gaps };
  });
  return { owner: plan.owner, title: plan.title, weekTarget: plan.week_target, days, exercises };
}

function goalOf(plan: Plan): { dayKey: string; key: string; goal: Goal } | null {
  const g = plan.goal;
  if (!g) return null;
  const [dayKey, key] = g.exercise.split("/");
  const lift = plan.days.find((d) => d.key === dayKey)?.exercises.find((e) => e.key === key);
  if (!lift) return null;
  return {
    dayKey,
    key,
    goal: {
      kg: g.goal_kg,
      by: g.by,
      stepKg: g.step_kg,
      clean: g.clean_sessions,
      startKg: lift.weight_kg ?? 0,
      maxPerWeek: Math.max(1, Math.min(GOAL_MAX_PER_WEEK, plan.week_target)),
    },
  };
}

export function warmupSeconds(steps: WarmupStep[]): number {
  return steps.reduce((n, s) => n + s.seconds, 0);
}

// "מתח ממושקל (דקות אי-זוגיות)" -> "מתח ממושקל" for the clock's big label.
export function stationName(exerciseName: string): string {
  return exerciseName.replace(/\s*\([^)]*\)\s*$/, "").trim() || exerciseName;
}
