// ── The workout as it stood on the day it was done ───────────────────────────
// Pure. Kept on the session row when its first set is logged. A picture of an
// old workout and "planned against done" read from here and not from today's
// plan, so a new plan never redraws the past. A session without one (logged
// while the row could not be read) is drawn from its sets alone.

import { setVolume } from "./coach.ts";
import { raceKey } from "./race.ts";
import { groupBlocks } from "./stages.ts";
import { type TrainingDay, type TrainingExercise, exercisesOf } from "./training.ts";

export type ShapeSeat = {
  id: string; // exercise id
  sets: number;
  reps: number | null;
  kg: number | null;
  times: number; // how many times the kg of one rep counts: each side, or a pair
};
export type ShapeBlock = { min: number; race: string | null; seats: ShapeSeat[] };
export type SessionShape = { v: 1; blocks: ShapeBlock[] };

export function shapeOf(day: TrainingDay, exercises: TrainingExercise[]): SessionShape | null {
  const list = exercisesOf(day.id, exercises);
  if (!day.plan || list.length === 0) return null;
  return {
    v: 1,
    blocks: groupBlocks(day.plan, list).map((g) => ({
      min: g.block?.minutes ?? 4 + g.exercises.length * 2,
      race: g.block?.forTime ? raceKey(day.key, g) : null,
      seats: g.exercises.map((e) => ({
        id: e.id,
        sets: e.sets_count,
        reps: e.target_reps,
        kg: e.target_weight_kg === null ? null : Number(e.target_weight_kg),
        times: setVolume(e, 1, 1),
      })),
    })),
  };
}

// A row from the database is data, not a type: anything odd is "no shape".
export function readShape(v: unknown): SessionShape | null {
  const s = v as SessionShape | null | undefined;
  if (!s || s.v !== 1 || !Array.isArray(s.blocks) || s.blocks.length === 0) return null;
  const ok = s.blocks.every(
    (b) => Array.isArray(b?.seats) && b.seats.length > 0 && b.seats.every((x) => typeof x?.id === "string" && Number.isInteger(x.sets) && x.sets > 0 && x.sets <= 20),
  );
  return ok ? s : null;
}

export function plannedSets(s: SessionShape): number {
  return s.blocks.reduce((n, b) => n + b.seats.reduce((k, x) => k + x.sets, 0), 0);
}
