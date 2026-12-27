import { type TrainingDay, type TrainingExercise, exercisesOf } from "@/lib/training";
import type { ExerciseMemory } from "@/lib/coach";
import { type World, lookOf, roomWorld } from "@/lib/kinds";
import { type Group, type Stage, groupBlocks } from "@/lib/stages";
import type { SetLog } from "./useSetLog";
import { lastText } from "./ExerciseSheet";
import { stepUpFor } from "./parts";
import { type RoomModel, roomOf } from "./rooms";

// ── From the log to a room ───────────────────────────────────────────────────
// The same model for the board and for the workout. A lighter day asks for less,
// so the number on the wall is what the stage really has.
export function roomView(
  group: Group,
  stage: Stage | undefined,
  log: SetLog,
  memory: Map<string, ExerciseMemory>,
  today: string,
): RoomModel {
  const room = roomOf(
    group,
    log,
    (e) => lastText(memory.get(e.id), today),
    (e, lead) => stepUpFor(memory.get(e.id), lead),
  );
  const { sign } = room;
  if (stage?.kind === "emom") return { ...room, sign: { ...sign, n: String(stage.emom.minutes) } };
  if (sign.unit === "סבבים" || sign.unit === "סטים") {
    return { ...room, sign: { ...sign, n: String(Math.max(...group.exercises.map(log.asked))) } };
  }
  return room;
}

const worldOfGroup = (g: Group): World => roomWorld(g.exercises.map((e) => lookOf(e).world));

// The room of a stage. The warm up belongs to nobody yet, the finish to the last.
export function worldAt(stages: Stage[], at: number): World {
  const own = stages[at];
  if (own && "group" in own) return worldOfGroup(own.group);
  if (own?.kind === "warmup") return "neutral";
  const last = [...stages].reverse().find((s) => "group" in s);
  return last && "group" in last ? worldOfGroup(last.group) : "neutral";
}

// ── A workout as bands of colour ─────────────────────────────────────────────
// With `only`, just the sections that were touched: colour says trained. A
// workout without a plan has no sections, so every exercise is one.
export type Band = { world: World; min: number };

export function bandsOf(day: TrainingDay, exercises: TrainingExercise[], only?: (e: TrainingExercise) => boolean): Band[] {
  const list = day.active ? exercisesOf(day.id, exercises) : exercises.filter((e) => e.day_id === day.id).sort((a, b) => a.sort_order - b.sort_order);
  if (!day.plan) return list.filter((e) => only?.(e) ?? true).map((e) => ({ world: lookOf(e).world, min: 4 + e.sets_count }));
  return groupBlocks(day.plan, list)
    .filter((g) => !only || g.exercises.some(only))
    .map((g) => ({ world: worldOfGroup(g), min: g.block?.minutes ?? 7 }));
}
