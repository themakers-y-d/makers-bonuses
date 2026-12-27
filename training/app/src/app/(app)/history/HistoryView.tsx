"use client";

import "../../rooms.css";
import "../../history.css";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { type TrainingDay, type TrainingExercise, type TrainingPr, goalExerciseOf } from "@/lib/training";
import { exerciseSeries, liftRecords, movementName, sessionLogs, weeklyVolume } from "@/lib/progress";
import { lookBook } from "@/lib/kinds";
import { roadOf } from "@/lib/road";
import { coachReport } from "@/lib/report";
import type { Clip } from "@/lib/clips";
import { flush, getServerState, getState, onReject, subscribe } from "../set-store";
import { touchedWorkouts, withWrites } from "./set-fix";
import { printsOf } from "./history-prints";
import type { HistoryWindow } from "./history-data";
import type { ClipActions } from "./clip-upload";
import { useStored, useToday } from "./client-hooks";
import { ClipsCard } from "./ClipsCard";
import { CoachExport } from "./CoachExport";
import { ConsistencyCard } from "./ConsistencyCard";
import { ProgressCard } from "./ProgressCard";
import { RoadCard } from "./RoadCard";
import { RecordsCard } from "./RecordsCard";
import { VolumeCard } from "./VolumeCard";
import { WorkoutsCard } from "./WorkoutsCard";

// ── /history body ────────────────────────────────────────────────────────────
// Am I showing up, the road to the goal, is the weight moving, what are my bests, how
// does it look on video, how much work, and the full log. A view over the rows
// the server read, the older years asked for on demand, and the sets still on
// their way from this phone. Shared with the dev harness at /preview?view=history.

const LIFT_KEY = "training-lift";
const MAX_YEARS = 30;

export function HistoryView({
  owner,
  title,
  weekTarget,
  days,
  exercises,
  prs,
  first,
  serverToday,
  loadOlder,
  clips,
  clipActions,
}: {
  owner: string; // the first name from the plan, "" when it was not given
  title: string; // the name of the program
  weekTarget: number; // workouts a week, from the plan
  days: TrainingDay[];
  exercises: TrainingExercise[];
  prs: TrainingPr[];
  first: HistoryWindow;
  serverToday: string;
  loadOlder: (before: string) => Promise<HistoryWindow | null>;
  clips: Clip[] | null; // null = could not be read
  clipActions: ClipActions;
}) {
  const today = useToday(serverToday);

  // Older windows continue exactly where `first` starts. If the page refreshes
  // onto a new day that seam moves, so they are dropped rather than left with a
  // hole between them.
  const [older, setOlder] = useState<{ seam: string; windows: HistoryWindow[] }>({ seam: first.since, windows: [] });
  const [load, setLoad] = useState<"idle" | "loading" | "failed">("idle");
  const windows = useMemo(() => [first, ...(older.seam === first.since ? older.windows : [])], [first, older]);
  // While older years are not loaded, every total on the page counts from this
  // day and has to say so. Null once everything is here.
  const oldest = windows[windows.length - 1];
  const since = oldest.hasOlder ? oldest.since : null;

  async function bring(years: number) {
    if (load === "loading") return;
    setLoad("loading");
    const got = windows.slice(1);
    let last = windows[windows.length - 1];
    try {
      for (let i = 0; i < years && last.hasOlder; i += 1) {
        const next = await loadOlder(last.since);
        if (!next) throw new Error("older_failed");
        got.push(next);
        last = next;
        setOlder({ seam: first.since, windows: [...got] });
      }
      setLoad("idle");
    } catch {
      setLoad("failed");
    }
  }

  const sessions = useMemo(() => windows.flatMap((w) => w.sessions), [windows]);
  // Loaded rows with the phone's own writes over them. Only marked sets count
  // anywhere on this page; the unmarked are for correcting a workout.
  const store = useSyncExternalStore(subscribe, getState, getServerState);
  const { entries, confirmed } = store;
  const allSets = useMemo(() => withWrites(sessions, windows.flatMap((w) => w.sets), { entries, confirmed }), [sessions, windows, entries, confirmed]);
  const sets = useMemo(() => allSets.filter((s) => s.done), [allSets]);
  useEffect(() => {
    void flush();
    return onReject((e) => {
      if (e.kind === "set") toast.error("השרת לא קיבל את השינוי, הסט חזר למה שהיה.", { id: "set-refused" });
    });
  }, []);
  const lift = useMemo(() => goalExerciseOf(exercises), [exercises]);
  const goalName = lift ? movementName(lift.name) : null;
  const look = useMemo(() => lookBook(exercises, movementName), [exercises]);
  const road = useMemo(() => roadOf(lift, sessions, sets, today), [lift, sessions, sets, today]);

  // A session that was opened and left with nothing in it is not history.
  const logs = useMemo(() => {
    const touched = touchedWorkouts({ entries, confirmed });
    return sessionLogs(sessions, sets, days, exercises)
      .filter((l) => l.done > 0 || !!l.session.notes || touched.has(`${l.session.session_date}|${l.session.day_id}`));
  }, [sessions, sets, days, exercises, entries, confirmed]);
  // A print is what a workout looks like here, from the calendar to the full log.
  const prints = useMemo(
    () => printsOf(sessions, allSets, exercises, windows.flatMap((w) => w.times)),
    [sessions, allSets, exercises, windows],
  );
  const daily = useMemo(() => new Map(windows.flatMap((w) => w.daily).map((d) => [d.log_date, d])), [windows]);
  const fix = useMemo(() => ({ days, exercises, sessions, sets: allSets, prints, look, daily, today }), [days, exercises, sessions, allSets, prints, look, daily, today]);
  const series = useMemo(
    () => exerciseSeries(sessions, sets, exercises, days, prs, goalName),
    [sessions, sets, exercises, days, prs, goalName],
  );
  const records = useMemo(
    () => liftRecords(sessions, sets, exercises, days, prs, goalName),
    [sessions, sets, exercises, days, prs, goalName],
  );
  const weeks = useMemo(() => weeklyVolume(logs, today), [logs, today]);
  const graphed = useMemo(() => new Set(series.filter((s) => s.points.length > 0).map((s) => s.name)), [series]);

  const [stored, setStored] = useStored(LIFT_KEY);
  const current = series.find((s) => s.name === stored) ?? series.find((s) => s.points.length > 0) ?? series[0] ?? null;
  const progressRef = useRef<HTMLElement | null>(null);

  function openLift(name: string) {
    if (!graphed.has(name)) return;
    setStored(name);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    progressRef.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  }

  return (
    <div className="hx rx-page">
      <ConsistencyCard weekTarget={weekTarget} logs={logs} today={today} since={since} onLift={openLift} fix={fix} />
      <CoachExport
        text={() =>
          coachReport({
            owner, title, weekTarget, days, exercises, sessions, sets, today,
            daily: windows.flatMap((w) => w.daily),
            times: windows.flatMap((w) => w.times),
          })
        }
      />
      {lift && road && <RoadCard road={road} exercise={lift} today={today} />}
      {current && (
        <ProgressCard
          look={look}
          goalKg={lift?.goal?.kg ?? null}
          series={series}
          current={current}
          onPick={setStored}
          today={today}
          since={since}
          loading={load === "loading"}
          failed={load === "failed"}
          onLoadAll={() => bring(MAX_YEARS)}
          cardRef={progressRef}
        />
      )}
      <RecordsCard look={look} records={records} prs={prs} graphed={graphed} today={today} since={since} onLift={openLift} />
      <ClipsCard look={look} clips={clips} days={days} exercises={exercises} sessions={sessions} sets={sets} today={today} actions={clipActions} />
      <VolumeCard exercises={exercises} weeks={weeks} logs={logs} today={today} />
      <WorkoutsCard
        logs={logs}
        since={since}
        today={today}
        loading={load === "loading"}
        failed={load === "failed"}
        onLoadOlder={() => bring(1)}
        onLift={openLift}
        fix={fix}
      />
    </div>
  );
}

// Shown instead of the whole history when any part of it could not be read.
export function HistoryError() {
  return (
    <div className="hx rx-page">
      <section className="hx-sec hx-error rx-deep" data-rw="neutral" role="alert">
        <h2 className="hx-h rx-cas">ההיסטוריה לא נטענה</h2>
        <p className="hx-text">הקריאה נכשלה, אז לא מוצגת כאן רשימה שאולי חסרים בה אימונים. מה שסימנת שמור, צריך רק לטעון שוב.</p>
        <button type="button" className="rx-btn" data-main="" onClick={() => window.location.reload()}>
          לנסות שוב
        </button>
      </section>
    </div>
  );
}
