import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { israelToday, planStore, readAll } from "@/lib/plan-store";
import { loadProgram } from "@/lib/plan-sync";
import { type TrainingDaily, type TrainingSession, type TrainingSet, type TrainingTime, addDays } from "@/lib/training";
import type { TrainingWeek } from "@/lib/week-plan";
import { readClips } from "./history/clips-data";
import { TrainingBoard } from "./TrainingBoard";
import { PlanNotice } from "./PlanNotice";
import planFile from "../../../plan/plan.json";

// ── / : today's workout ──────────────────────────────────────────────────────
// Owner gated server component. A new plan.json enters the database here, on the
// first load after a deploy (lib/plan-sync.ts). The window is 90 days: enough
// for what earns a step and for the week, small enough that the page stays cheap.

const WINDOW_DAYS = 90;
const SESSIONS_PER_CHUNK = 20;

type TimeRow = Omit<TrainingTime, "session_date"> & { training_sessions: { session_date: string } };

async function load() {
  const db = await createClient();
  const since = addDays(israelToday(), -WINDOW_DAYS);
  const [plan, sessions, daily, timeRows, weeks, clips] = await Promise.all([
    loadProgram(planFile, planStore(db)),
    readAll<TrainingSession>((a, b) =>
      db.from("training_sessions").select("*").gte("session_date", since).order("session_date", { ascending: false }).order("id").range(a, b),
    ),
    readAll<TrainingDaily>((a, b) => db.from("training_daily").select("*").gte("log_date", since).order("log_date", { ascending: false }).range(a, b)),
    // Not windowed: the best time ever is the one to beat. A handful of rows.
    readAll<TimeRow>((a, b) =>
      db
        .from("training_times")
        .select("session_id, block_key, seconds, splits, training_sessions!inner(session_date)")
        .order("created_at", { ascending: false })
        .order("id")
        .range(a, b)
        .overrideTypes<TimeRow[], { merge: false }>(),
    ),
    readAll<TrainingWeek>((a, b) =>
      db.from("training_weeks").select("week_start, plan, accepted_at").gte("week_start", since).order("week_start", { ascending: false }).range(a, b),
    ),
    readClips(db),
  ]);
  const times = timeRows.map(({ training_sessions: s, ...t }): TrainingTime => ({ ...t, session_date: s.session_date }));

  // In chunks of sessions and paged: an answer that was cut at 1000 rows would
  // silently lose sets.
  const chunks: string[][] = [];
  for (let i = 0; i < sessions.length; i += SESSIONS_PER_CHUNK) chunks.push(sessions.slice(i, i + SESSIONS_PER_CHUNK).map((s) => s.id));
  const sets = await Promise.all(
    chunks.map((ids) => readAll<TrainingSet>((a, b) => db.from("training_sets").select("*").in("session_id", ids).order("id").range(a, b))),
  );
  return { plan, sessions, sets: sets.flat(), daily, times, weeks, clips };
}

export default async function TodayPage() {
  await requireOwner();
  let data: Awaited<ReturnType<typeof load>>;
  try {
    data = await load();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("today: read failed", message);
    return (
      <div className="content">
        <div className="bd rx-page">
          <div className="bd-error rx-alert" role="alert">
            <h2 className="rx-cas">האימונים לא נטענו</h2>
            <p>לא הצלחתי לקרוא מבסיס הנתונים. מה שכבר נשמר, שמור. לרענן את הדף, ואם זה חוזר להעביר לתמיר את השורה הבאה:</p>
            <p dir="ltr">{message}</p>
          </div>
        </div>
      </div>
    );
  }
  const { plan, ...log } = data;
  const { program, notice } = plan;
  return (
    <div className="content">
      {notice && <PlanNotice text={notice} />}
      {program && <TrainingBoard {...program} {...log} />}
    </div>
  );
}
