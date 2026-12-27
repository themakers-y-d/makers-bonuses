import type { TrainingExercise, TrainingSession } from "@/lib/training";
import type { SetRow } from "@/lib/progress";
import { type PrintData, printData } from "../rooms";
import type { RaceTime } from "./history-data";

// ── The print of every workout that is loaded (pure) ─────────────────────────
// Only stored rows go in, see rooms/print-data.ts.

function byKey<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const list = out.get(key(row));
    if (list) list.push(row);
    else out.set(key(row), [row]);
  }
  return out;
}

export function printsOf(
  sessions: TrainingSession[],
  sets: SetRow[],
  exercises: TrainingExercise[],
  times: RaceTime[],
): Map<string, PrintData> {
  const setsOf = byKey(sets, (s) => s.session_id);
  const timesOf = byKey(times, (t) => t.session_id);
  return new Map(
    sessions.map((s) => [s.id, printData({ shape: s.shape, sets: setsOf.get(s.id) ?? [], exercises, times: timesOf.get(s.id) })]),
  );
}
