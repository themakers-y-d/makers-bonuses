"use client";

import { useMemo } from "react";
import type { TrainingExercise, TrainingTime } from "@/lib/training";
import { type RaceRun, endRound, raceKey, raceLeft, raceOver, rivals, startRace, togglePause, undoRound } from "@/lib/race";
import type { Group } from "@/lib/stages";
import type { WorkoutClockApi } from "./WorkoutClock";
import type { SetLog } from "./useSetLog";
import type { Workout } from "./useWorkout";
import { enqueueTime, takeBackTime, timeToday } from "./set-store";
import { getWorkout, patchWorkout, touchWorkout } from "./workout-store";

// ── The race of one block ────────────────────────────────────────────────────
// The run lives in the workout store (wall clock), the sets are marked in the
// same log as everywhere, the rest is the usual rest clock with its gong, and it
// runs inside the race: the plan counts the whole block.
export function useRace({
  wk,
  log,
  clock,
  times,
  today,
  dayKey,
  group,
  rounds,
  exercises,
}: {
  wk: Workout;
  log: SetLog;
  clock: WorkoutClockApi;
  times: TrainingTime[];
  today: string;
  dayKey: string;
  group: Group;
  rounds: number;
  exercises: TrainingExercise[];
}) {
  const blockKey = raceKey(dayKey, group);
  const held = wk.state?.race;
  const run = held?.blockKey === blockKey && held.rounds === rounds ? held : null;
  const against = useMemo(() => rivals(times, blockKey, rounds, today), [times, blockKey, rounds, today]);

  const now = () => getWorkout()?.race ?? null;
  const put = (race: RaceRun | null) => patchWorkout({ race });
  const resting = wk.clockOf?.kind === "rest" && !clock.finished;

  return {
    run,
    against,
    resting,
    over: !!run && raceOver(run),
    left: (at: number) => !!run && raceLeft(run, at),
    start() {
      wk.stopClock();
      clock.arm(); // the tap that lets its minute gongs sound, see useWorkout
      put(startRace(blockKey, rounds, Date.now()));
      touchWorkout();
    },
    endRound() {
      const before = now();
      if (!before) return;
      const next = endRound(before, Date.now());
      if (next === before) return;
      const n = next.splits.length;
      for (const e of exercises) if (!log.off(e)) log.mark(e, n);
      if (!raceOver(next)) {
        put(next);
        touchWorkout();
        wk.restAfterRound(n);
        return;
      }
      // One time a day is kept, the better one.
      const { date, dayId } = wk.state!;
      const row = times.find((t) => t.session_date === date && t.block_key === blockKey)?.splits;
      const held = timeToday(date, dayId, blockKey, row ?? null);
      const beat = held?.length === rounds ? held : null;
      const kept = !beat || next.splits[rounds - 1] < beat[rounds - 1];
      put({ ...next, kept, beat });
      touchWorkout();
      wk.stopClock();
      if (kept) enqueueTime(date, dayId, blockKey, next.splits);
    },
    // The last round again, also after the end: its set opens too.
    undo() {
      const before = now();
      if (!before || before.splits.length === 0) return;
      const n = before.splits.length;
      takeBackTime(wk.state!.date, wk.state!.dayId, before);
      for (const e of exercises) if (log.value(e, n).done) log.toggle(e, n);
      if (wk.clockOf?.kind === "rest") wk.stopClock();
      put(undoRound(before, Date.now()));
    },
    togglePause() {
      const before = now();
      if (!before) return;
      const next = togglePause(before, Date.now());
      put(next);
      clock.arm();
      if (resting && clock.paused !== (next.pausedAt !== null)) clock.togglePause();
    },
    endRest: wk.stopClock,
    clear() {
      wk.stopClock();
      put(null);
    },
  };
}

export type RaceApi = ReturnType<typeof useRace>;
