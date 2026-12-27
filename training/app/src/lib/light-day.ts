// ── A lighter day: one set off every exercise ────────────────────────────────
// Two low answers in the body check (1 or 2) and the owner may take it, for
// today only. The last planned set becomes optional: still there to mark, not
// waited for.
//
// Left whole on purpose: the goal lift, because its gate counts full sessions
// and a light one would reset the count without anybody noticing, and a block
// done for time, because a race with fewer rounds is another race.

import { type TrainingDaily, type TrainingDay, type TrainingExercise, CHECKIN_FIELDS } from "./training.ts";

export const LOW_ANSWER = 2;
export const LOW_COUNT = 2;

export function lowAnswers(d: TrainingDaily): number {
  return CHECKIN_FIELDS.filter((f) => (d[f.key] ?? 5) <= LOW_ANSWER).length;
}

// The days a lighter workout was on offer. Whether it was taken is not stored,
// so a lift is read as light when it is one set short on such a day: then the
// day says nothing about it, neither clean nor a break.
export function lowDays(daily: TrainingDaily[]): Set<string> {
  return new Set(daily.filter((d) => lowAnswers(d) >= LOW_COUNT).map((d) => d.log_date));
}
export function wasLight(e: Pick<TrainingExercise, "goal" | "sets_count">, date: string, doneSets: number, low: ReadonlySet<string>): boolean {
  return low.has(date) && !e.goal && e.sets_count > 1 && doneSets === e.sets_count - 1;
}

export function lighterExercises(days: TrainingDay[], exercises: TrainingExercise[]): Set<string> {
  const timed = new Set<string>();
  for (const day of days) {
    for (const b of day.plan?.blocks ?? []) if (b.forTime) b.keys.forEach((k) => timed.add(`${day.id}|${k}`));
  }
  return new Set(
    exercises.filter((e) => e.active && !e.goal && e.sets_count > 1 && !timed.has(`${e.day_id}|${e.key}`)).map((e) => e.id),
  );
}
