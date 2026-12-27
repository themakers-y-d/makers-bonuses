// ── Made up history for /preview ─────────────────────────────────────────────
// Pure, and always the same for the same plan and day. The plan is the owner's
// real plan.json: the rows are built the way the sync builds them, only the ids
// and the log are invented.

import type { Plan } from "./plan.ts";
import { planWrite } from "./plan-sync.ts";
import { type Program, joinPlan } from "./program.ts";
import { raceKey } from "./race.ts";
import { shapeOf } from "./session-shape.ts";
import { groupBlocks } from "./stages.ts";
import {
  type DayRow,
  type ExerciseRow,
  type TrainingDaily,
  type TrainingSession,
  type TrainingSet,
  type TrainingTime,
  addDays,
  exercisesOf,
  weekStart,
} from "./training.ts";

export type SampleLog = { sessions: TrainingSession[]; sets: TrainingSet[]; daily: TrainingDaily[]; times: TrainingTime[] };

const WEEKS = 5;
const NOTES = ["הלך טוב", "קצת עייפות בסוף"];

export function sampleProgram(plan: Plan): Program {
  const write = planWrite(plan, "preview", { hash: "", plan: null, days: [], exercises: [] });
  const days: DayRow[] = write.days.map((d) => ({ ...d, id: `day-${d.key}`, active: true }));
  const exercises: ExerciseRow[] = write.exercises.map((e) => ({
    id: `ex-${e.day_key}-${e.key}`,
    day_id: `day-${e.day_key}`,
    key: e.key,
    name: e.name,
    dose: e.dose,
    sets_count: e.sets_count,
    target_reps: e.target_reps,
    target_weight_kg: e.plan_weight_kg,
    plan_weight_kg: e.plan_weight_kg,
    weight_set_on: null,
    cue: e.cue,
    sort_order: e.sort_order,
    active: true,
    area: e.area,
    tags: e.tags,
    needs: e.needs,
    video_url: e.video_url,
    video_title: e.video_title,
    video_channel: e.video_channel,
    cues: e.cues,
    mistakes: e.mistakes,
  }));
  return joinPlan(plan, days, exercises);
}

// Older weeks were a step or two lighter, so the graphs have something to say.
function weightThen(e: { target_weight_kg: number | null; progress: Plan["days"][number]["exercises"][number]["progress"] }, weeksAgo: number): number | null {
  const kg = e.target_weight_kg;
  if (!kg || (e.progress.kind !== "kg" && e.progress.kind !== "reps_then_kg")) return kg;
  const then = kg - Math.floor(weeksAgo / 2) * e.progress.step_kg;
  return then > 0 ? then : kg;
}

export function sampleLog(program: Program, today: string): SampleLog {
  const log: SampleLog = { sessions: [], sets: [], daily: [], times: [] };
  const dates: string[] = [];
  for (let w = WEEKS; w >= 0; w -= 1) {
    const from = addDays(weekStart(today), -7 * w);
    for (let i = 0; i < program.weekTarget; i += 1) dates.push(addDays(from, Math.floor((i * 7) / program.weekTarget)));
  }
  dates
    .filter((d) => d < today)
    .forEach((date, n) => {
      const day = program.days[n % program.days.length];
      const list = exercisesOf(day.id, program.exercises);
      const weeksAgo = Math.floor((Date.parse(weekStart(today)) - Date.parse(weekStart(date))) / (7 * 86400000));
      const then = list.map((e) => ({ ...e, target_weight_kg: weightThen(e, weeksAgo) }));
      const id = `session-${date}`;
      log.sessions.push({
        id,
        session_date: date,
        day_id: day.id,
        duration_min: (day.plan?.minutes ?? 30) + (n % 4) - 1,
        notes: n % 4 === 1 ? NOTES[n % 8 === 1 ? 0 : 1] : null,
        shape: shapeOf(day, then),
      });
      then.forEach((e, k) => {
        for (let set = 1; set <= e.sets_count; set += 1) {
          // Every few workouts one exercise is left a set short.
          if (n % 3 === 0 && k === then.length - 1 && set === e.sets_count && set > 1) continue;
          log.sets.push({ id: `${id}-${e.key}-${set}`, session_id: id, exercise_id: e.id, set_index: set, reps: e.target_reps, weight_kg: e.target_weight_kg, rpe: null, done: true });
        }
      });
      for (const g of groupBlocks(day.plan, then)) {
        if (!g.block?.forTime) continue;
        const rounds = Math.max(...g.exercises.map((e) => e.sets_count));
        const lap = Math.round((g.block.minutes * 60) / rounds) - n;
        const splits = Array.from({ length: rounds }, (_, i) => Math.max(20, lap) * (i + 1));
        log.times.push({ session_id: id, session_date: date, block_key: raceKey(day.key, g), seconds: splits[rounds - 1], splits });
      }
      log.daily.push({ log_date: date, sleep: 3 + (n % 3), soreness: 4 - (n % 2), stress: 3, motivation: 4 + (n % 2) });
    });
  log.sessions.reverse();
  return log;
}

