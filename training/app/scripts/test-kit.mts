// Shared by the tests in this folder: the PASS/FAIL lines, small plans, a log
// and a database that lives in memory. No network, no files written.

import { readFileSync } from "node:fs";
import type { Plan, PlanExercise, PlanWorkout, Progress } from "../src/lib/plan.ts";
import type { Held, PlanStore, SyncWrite } from "../src/lib/plan-sync.ts";
import type { Program } from "../src/lib/program.ts";
import { sampleProgram } from "../src/lib/sample.ts";
import type { DayRow, ExerciseRow, TrainingDaily, TrainingSession, TrainingSet } from "../src/lib/training.ts";

export function check(name: string, ok: boolean, saw?: unknown): void {
  if (!ok) process.exitCode = 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || saw === undefined ? "" : `  (saw: ${JSON.stringify(saw)})`}`);
}
export function same(name: string, got: unknown, want: unknown): void {
  check(name, JSON.stringify(got) === JSON.stringify(want), got);
}

export const readJson = (path: string): unknown => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

// ── Plans ────────────────────────────────────────────────────────────────────
export function lift(key: string, over: Partial<PlanExercise> = {}): PlanExercise {
  return {
    key, name: `תרגיל ${key}`, area: "legs", dose: "3 סטים של 8", sets: 3, reps: 8, weight_kg: 16, needs: [], tags: [],
    cue: "לאט", cues: [], mistakes: [], video: null, progress: { kind: "kg", clean: 3, step_kg: 4 }, ...over,
  };
}
export function workout(key: string, exercises: PlanExercise[] = [lift("squat")], over: Partial<PlanWorkout> = {}): PlanWorkout {
  return {
    key, name: `אימון של ${key}`, focus: "", accent: "tide", minutes: 30, tags: [], source: "custom",
    warmup: [{ name: "הליכה", seconds: 200, detail: "" }],
    exercises,
    blocks: [{
      title: "כוח", minutes: 15, format: "סבבים", exercises: exercises.map((e) => e.key),
      clock: { kind: "rest", seconds: [60, 90] }, rest: { between: 0, after: 60 }, for_time: false,
    }],
    ...over,
  };
}
export function plan(days: PlanWorkout[], over: Partial<Plan> = {}): Plan {
  return { v: 1, owner: "דנה", title: "בדיקה", made_on: "2026-01-01", week_target: 3, gap_rules: [], goal: null, days, ...over };
}

// ── A log ────────────────────────────────────────────────────────────────────
export type Log = { sessions: TrainingSession[]; sets: TrainingSet[]; daily: TrainingDaily[] };
export const emptyLog = (): Log => ({ sessions: [], sets: [], daily: [] });

// One workout, every set marked as the plan asks. over: [reps, kg, sets] by key.
export function did(log: Log, program: Program, dayKey: string, date: string, over: Record<string, { reps?: number | null; kg?: number | null; sets?: number }> = {}): void {
  const day = program.days.find((d) => d.key === dayKey);
  if (!day) throw new Error(`no workout ${dayKey}`);
  const id = `s-${dayKey}-${date}`;
  log.sessions.push({ id, session_date: date, day_id: day.id, duration_min: 30, notes: null });
  for (const e of program.exercises.filter((x) => x.day_id === day.id && x.active)) {
    const o = over[e.key] ?? {};
    for (let i = 1; i <= (o.sets ?? e.sets_count); i += 1) {
      log.sets.push({
        id: `${id}-${e.key}-${i}`, session_id: id, exercise_id: e.id, set_index: i,
        reps: o.reps === undefined ? e.target_reps : o.reps, weight_kg: o.kg === undefined ? e.target_weight_kg : o.kg, rpe: null, done: true,
      });
    }
  }
}
export const programOf = (p: Plan): Program => sampleProgram(p);
export const withProgress = (progress: Progress, over: Partial<PlanExercise> = {}) => programOf(plan([workout("a", [lift("squat", { progress, ...over })])]));

// ── The database in memory ───────────────────────────────────────────────────
// Does what training_apply_plan in the migration does, in one step.
export class MemoryStore implements PlanStore {
  hash = "";
  plan: unknown = null;
  days: DayRow[] = [];
  exercises: ExerciseRow[] = [];
  applies = 0;
  reads = 0;
  private n = 0;

  async read(): Promise<Held> {
    this.reads += 1;
    return structuredClone({ hash: this.hash, plan: this.plan, days: this.days, exercises: this.exercises });
  }
  async apply(w: SyncWrite): Promise<"applied" | "already" | "moved"> {
    this.applies += 1;
    if (this.hash === w.hash) return "already";
    if (this.hash !== w.from) return "moved";
    for (const d of w.days) {
      const was = this.days.find((x) => x.key === d.key);
      if (was) Object.assign(was, d, { active: true });
      else this.days.push({ ...d, id: `d${(this.n += 1)}`, active: true });
    }
    for (const { day_key, set_weight, ...e } of w.exercises) {
      const day = this.days.find((x) => x.key === day_key)!;
      const was = this.exercises.find((x) => x.day_id === day.id && x.key === e.key);
      if (was) Object.assign(was, e, { active: true }, set_weight ? { target_weight_kg: e.plan_weight_kg, weight_set_on: "2026-01-20" } : {});
      else this.exercises.push({ ...e, id: `e${(this.n += 1)}`, day_id: day.id, target_weight_kg: e.plan_weight_kg, weight_set_on: null, active: true });
    }
    for (const d of this.days) d.active = w.days.some((x) => x.key === d.key);
    for (const e of this.exercises) {
      const key = this.days.find((d) => d.id === e.day_id)!.key;
      e.active = w.exercises.some((x) => x.day_key === key && x.key === e.key);
    }
    this.hash = w.hash;
    this.plan = structuredClone(w.plan);
    return "applied";
  }
  row(dayKey: string, key: string): ExerciseRow {
    const day = this.days.find((d) => d.key === dayKey);
    const e = this.exercises.find((x) => x.day_id === day?.id && x.key === key);
    if (!e) throw new Error(`no row ${dayKey}/${key}`);
    return e;
  }
}
