import type { createClient } from "@/lib/supabase/server";
import type { TrainingDaily, TrainingSession, TrainingTime } from "@/lib/training";
import type { SetRow } from "@/lib/progress";
import { addDays } from "@/lib/training";
import { readAll } from "@/lib/plan-store";

// ── History reads ────────────────────────────────────────────────────────────
// Read only, training_* tables only, and always AFTER requireOwner() in the
// caller. One window is a year of sessions with their sets, also the unmarked
// ones: they can hold numbers that were typed, which correcting a workout starts
// from. Every read is paged (PostgREST answers with 1000 rows at most, silently) and any failure
// throws: a history with a missing workout must never look like a full one.

export const WINDOW_DAYS = 365;
const SESSIONS_PER_CHUNK = 20;

type Db = Awaited<ReturnType<typeof createClient>>;

export type RaceTime = Pick<TrainingTime, "session_id" | "block_key" | "splits">;
export type HistoryWindow = {
  sessions: TrainingSession[];
  sets: SetRow[];
  daily: TrainingDaily[]; // how the body was, per day
  times: RaceTime[]; // the splits of a timed block. Only the prints read them
  since: string; // first day this window covers
  hasOlder: boolean;
};

// The year ending at `until`. `inclusive` keeps the `until` day itself.
export async function readWindow(db: Db, until: string, inclusive: boolean): Promise<HistoryWindow> {
  const since = addDays(until, -WINDOW_DAYS);
  const sessions = await readAll<TrainingSession>((from, to) => {
    const q = db.from("training_sessions").select("*").gte("session_date", since);
    return (inclusive ? q.lte("session_date", until) : q.lt("session_date", until))
      .order("session_date", { ascending: false })
      .order("id")
      .range(from, to);
  });

  const chunks: string[][] = [];
  for (let i = 0; i < sessions.length; i += SESSIONS_PER_CHUNK) {
    chunks.push(sessions.slice(i, i + SESSIONS_PER_CHUNK).map((s) => s.id));
  }
  const [older, daily, times, ...setPages] = await Promise.all([
    newestBefore(db, since),
    readAll<TrainingDaily>((from, to) => {
      const q = db.from("training_daily").select("*").gte("log_date", since);
      return (inclusive ? q.lte("log_date", until) : q.lt("log_date", until)).order("log_date").range(from, to);
    }),
    Promise.all(
      chunks.map((ids) =>
        readAll<RaceTime>((from, to) =>
          db.from("training_times").select("session_id, block_key, splits").in("session_id", ids).order("session_id").order("block_key").range(from, to),
        ),
      ),
    ),
    ...chunks.map((ids) =>
      readAll<SetRow>((from, to) =>
        db
          .from("training_sets")
          .select("session_id, exercise_id, set_index, reps, weight_kg, done")
          .in("session_id", ids)
          .order("id")
          .range(from, to),
      ),
    ),
  ]);
  return { sessions, sets: setPages.flat(), daily, times: times.flat(), since, hasOlder: older !== null };
}

export async function newestBefore(db: Db, before: string): Promise<string | null> {
  const { data, error } = await db
    .from("training_sessions")
    .select("session_date")
    .lt("session_date", before)
    .order("session_date", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  return (data?.[0] as { session_date: string } | undefined)?.session_date ?? null;
}
