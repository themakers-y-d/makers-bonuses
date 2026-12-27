// ── The owner's plan file, typed ─────────────────────────────────────────────
// plan/plan.json is the whole program (docs/PLAN-CONTRACT.md). The coach writes
// it, plan/shape.mjs checks it, and nothing about a workout lives in the code.
// Pure: whoever needs the file itself imports the JSON and passes it here.

import { checkShape } from "../../plan/shape.mjs";
import type { AccentKey } from "./training.ts";

export type Area = "legs" | "hinge" | "push" | "pull" | "shoulders" | "arms" | "core" | "carry" | "mobility" | "full";

export type Progress =
  | { kind: "kg"; clean: number; step_kg: number; max_kg?: number } // max_kg = the heaviest one the owner has
  | { kind: "reps_then_kg"; clean: number; cap: number; step_kg: number; max_kg?: number } // a rep first, up to cap, then the weight and back to reps
  | { kind: "reps"; clean: number; cap: number } // body weight. A suggestion on the screen, it moves nothing
  | { kind: "none" };

export type PlanExercise = {
  key: string;
  name: string;
  area: Area;
  dose: string;
  sets: number;
  reps: number | null;
  weight_kg: number | null;
  needs: string[];
  tags: string[];
  cue: string;
  cues: string[];
  mistakes: string[];
  video: { url: string; title: string; channel: string } | null;
  progress: Progress;
};

export type PlanBlock = {
  title: string;
  minutes: number;
  format: string;
  exercises: string[];
  clock: { kind: "rest"; seconds: number[] } | { kind: "emom"; minutes: number; stations: string[] };
  rest?: { between: number; after: number };
  for_time: boolean;
};

export type PlanWorkout = {
  key: string;
  name: string;
  focus: string;
  accent: AccentKey;
  minutes: number;
  tags: string[];
  source: string;
  warmup: { name: string; seconds: number; detail: string }[];
  exercises: PlanExercise[];
  blocks: PlanBlock[];
};

export type GapRule = { tag: string; hours: number };
export type PlanGoal = { exercise: string; goal_kg: number; by: string; step_kg: number; clean_sessions: number };

export type Plan = {
  v: 1;
  owner: string;
  title: string;
  made_on: string;
  week_target: number;
  gap_rules: GapRule[];
  goal: PlanGoal | null;
  days: PlanWorkout[];
};

// The plan, or null with every problem the check found. A check that itself
// falls over a very broken file is a broken file too.
export function readPlan(raw: unknown): { plan: Plan; problems: [] } | { plan: null; problems: string[] } {
  let problems: string[];
  try {
    problems = checkShape(raw);
  } catch (e) {
    problems = [`the check could not read the file: ${e instanceof Error ? e.message : String(e)}`];
  }
  return problems.length === 0 ? { plan: raw as Plan, problems: [] } : { plan: null, problems };
}
