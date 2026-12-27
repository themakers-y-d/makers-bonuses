"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronLeft, Play, Plus } from "lucide-react";
import { toast } from "sonner";
import { type Goal, type TrainingDay, type TrainingExercise, dayLabel, daysAgoLabel, fmtKg, nextGoalKg } from "@/lib/training";
import { AT_MAX, overMax } from "@/lib/coach";
import { stationName } from "@/lib/program";
import type { LastWorkout } from "@/lib/progress";
import type { Road } from "@/lib/road";
import { usePaths } from "@/components/paths";
import { PREVIEW_ONLY, isPreview } from "@/lib/preview-mode";
import { setExerciseTargetWeight } from "./training-actions";
import { mmss } from "./WorkoutClock";
import { BodyQuestions, LighterDay } from "./BodyCheck";
import type { BodyCheckApi } from "./useBodyCheck";
import { RoadCard } from "./history/RoadCard";
import { Fold } from "./parts";
import { type PrintData, Thumb, Words } from "./rooms";

// ── After the last room: what is not used in every workout, one tap away ─────

// The way back into a workout that is going on, from anywhere on the board.
// here = the hero on screen is this very workout.
export function Resume({
  startedAt,
  here,
  soundLost,
  onOpen,
}: {
  startedAt: number;
  here: boolean;
  soundLost: boolean;
  onOpen: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  // The hero has the same button: one of them on the screen is enough.
  const [heroSeen, setHeroSeen] = useState(here);
  useEffect(() => {
    const cta = here ? document.querySelector(".bd-cta") : null;
    if (!cta || !("IntersectionObserver" in window)) return;
    const watch = new IntersectionObserver(([e]) => setHeroSeen(e.isIntersecting));
    watch.observe(cta);
    return () => watch.disconnect();
  }, [here]);
  return (
    <>
      <div className="bd-bar-space" aria-hidden />
      {(soundLost || !(here && heroSeen)) && (
        <button type="button" className="bd-resume" onClick={onOpen}>
          <Play size={20} fill="currentColor" aria-hidden />
          <span className={soundLost ? undefined : "rx-cas"}>{soundLost ? "הצליל נעצר. נגיעה במסך מחזירה אותו" : "חזרה לאימון"}</span>
          <b>{mmss(Math.max(0, Math.floor((now - startedAt) / 1000)))}</b>
        </button>
      )}
    </>
  );
}

// The last workout, and the way to all of them.
export function Last({ last, print, today }: { last: LastWorkout | null; print: PrintData | null; today: string }) {
  const { history } = usePaths();
  return (
    <Link href={history} className="bd-last">
      {last && <Thumb data={print} />}
      <span>
        <small>{last ? `האימון האחרון, ${daysAgoLabel(last.session.session_date, today)}` : "האימון האחרון"}</small>
        <b className="rx-cas">
          <Words>{last ? (last.day ? last.day.name : "אימון חופשי") : "עוד לא נרשם אימון ב-90 הימים האחרונים"}</Words>
        </b>
        {last && (
          <small>
            {last.done} מתוך {last.planned} סטים
          </small>
        )}
      </span>
      <span>
        היסטוריה <ChevronLeft size={18} strokeWidth={2.4} aria-hidden />
      </span>
    </Link>
  );
}

export function BodyFold({ body }: { body: BodyCheckApi }) {
  const said = body.answers.filter((a) => a.value !== null);
  return (
    <Fold
      title="איך הגוף היום"
      meta={said.length === 0 ? "ארבע שאלות" : said.map((a) => `${a.label} ${a.value}`).join(", ")}
      open={body.low || body.lighter}
    >
      <BodyQuestions body={body} />
      <LighterDay body={body} />
    </Fold>
  );
}

// ── The goal: the one lift the plan aims at a number ─────────────────────────
// Only for a plan that has a goal.
export function GoalFold({ exercise, goal, day, road, today }: {
  exercise: TrainingExercise;
  goal: Goal;
  day: TrainingDay | undefined; // the workout it is counted in
  road: Road;
  today: string;
}) {
  const [pending, startTransition] = useTransition();
  const current = Number(exercise.target_weight_kg ?? 0);
  const next = nextGoalKg(goal, current);
  const top = overMax(exercise, next);
  const name = stationName(exercise.name);

  function move(to: number) {
    if (isPreview()) return void toast(PREVIEW_ONLY);
    startTransition(async () => {
      try {
        await setExerciseTargetWeight(exercise.id, to, today);
        toast.success(`המשקל עודכן ל-${fmtKg(to)} ק״ג.`);
      } catch {
        toast.error("לא הצלחתי לעדכן את המשקל.");
      }
    });
  }

  return (
    <Fold title="היעד" meta={`${name}, ${fmtKg(current)} ק״ג, ${road.clean} מתוך ${goal.clean} נקיים`} open={road.ready}>
      <div className="bd-road">
        <RoadCard road={road} exercise={exercise} today={today} />
      </div>
      <div className="pt-row">
        {next > current && !top && (
          <button type="button" className="rx-btn" data-main="" disabled={pending || !road.ready} onClick={() => move(next)}>
            <Plus size={20} strokeWidth={2.4} aria-hidden />
            <span>
              לעלות ל-<span className="rx-lat">{fmtKg(next)}</span> ק״ג
            </span>
          </button>
        )}
        <button type="button" className="rx-btn" disabled={pending} onClick={() => move(Math.max(0, Math.round(current * 0.95 * 4) / 4))}>
          נתקעתי פעמיים, להוריד חמישה אחוז
        </button>
      </div>
      {road.ready && top && <p>{AT_MAX}.</p>}
      <p>
        אימון נקי הוא אימון שבו כל הסטים של {name}{day ? ` ב${dayLabel(day)}` : ""} סומנו כבוצעו במשקל הנוכחי או מעליו. אחרי כל
        העלאה המונה מתאפס מעצמו.
      </p>
    </Fold>
  );
}
