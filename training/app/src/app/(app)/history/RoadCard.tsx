"use client";

import "../../rooms.css";
import "../../road.css";
import { type TrainingExercise, fmtKg, nextGoalKg } from "@/lib/training";
import { AT_MAX, cleanRow, overMax } from "@/lib/coach";
import { lookOf } from "@/lib/kinds";
import { stationName } from "@/lib/program";
import { ROAD_MIN_DAYS, ROAD_WINDOW_DAYS, type Road } from "@/lib/road";
import { Road as Rings, Words } from "../rooms";
import { count, dayMonth } from "./format";

// ── The road to the goal ─────────────────────────────────────────────────────
// A view of roadOf() and nothing else: the weight now, and a ring for every step
// still to earn. Also on the board, so it brings its own styles.

const MOST_STEPS = 7; // more rings than this cannot be read

const cleanCount = (n: number) => count(n, "אימון נקי אחד", "אימונים נקיים");
const perWeekText = (n: number) => (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, "");

export function RoadCard({ road, exercise, today }: { road: Road; exercise: TrainingExercise; today: string }) {
  const { status, kg, left, goal } = road;
  const next = nextGoalKg(goal, kg);
  const walking = status !== "arrived" && status !== "open";
  const ladder = road.steps.map((s) => s.kg);
  return (
    <section className="rd rx-deep" data-rw={lookOf(exercise).world} aria-labelledby="road-title">
      <h2 className="rd-h rx-cas" id="road-title"><Words>{`${stationName(exercise.name)}, הדרך ל-${fmtKg(goal.kg)} ק״ג`}</Words></h2>

      {ladder.length <= MOST_STEPS ? (
        <div className="rd-rings">
          <Rings kg={kg} clean={road.clean} need={goal.clean} ladder={ladder} hangs={exercise.needs.includes("weight-belt")} arrived={status === "arrived"} />
        </div>
      ) : (
        <div className="rd-num rx-n">
          {fmtKg(kg)}
          <span>ק״ג</span>
        </div>
      )}

      <p className="rd-left rx-cas">
        <Words>
          {status === "arrived" ? "הגעתם." : status === "open" ? "המשקל פתוח. נשאר להרים אותו." : `עוד ${cleanCount(left)} עד ${fmtKg(goal.kg)}`}
        </Words>
      </p>

      {walking && (
        <>
          <p className="rd-text">
            {!road.ready
              ? `${cleanRow(goal.clean)} ${goal.clean === 1 ? "מעלה" : "מעלים"} ${fmtKg(next - kg)} ק״ג. נקי: ${exercise.sets_count === 1 ? "הסט" : `כל ${exercise.sets_count} הסטים`} ב-${fmtKg(kg)} ק״ג או יותר.`
              : overMax(exercise, next)
                ? `${AT_MAX}.`
                : `${cleanRow(goal.clean)}. באימון הבא עולים ל-${fmtKg(next)} ק״ג.`}
          </p>

          {(road.needPerWeek !== null || road.perWeek !== null) && (
            <div className="rd-paces">
              {road.needPerWeek !== null && (
                <div>
                  <div className="rd-pace">
                    <span className="rx-n">{perWeekText(road.needPerWeek)}</span> בשבוע
                  </div>
                  <p className="rd-text">אימונים נקיים שצריך, עד {dayMonth(road.goalDate, today)}</p>
                </div>
              )}
              {road.perWeek !== null && (
                <div>
                  <div className="rd-pace">
                    <span className="rx-n">{perWeekText(road.perWeek)}</span> בשבוע
                  </div>
                  <p className="rd-text">
                    הקצב שלך, {road.paceFull || !road.paceFrom ? `${ROAD_WINDOW_DAYS / 7} השבועות האחרונים` : `מאז ${dayMonth(road.paceFrom, today)}`}
                  </p>
                </div>
              )}
            </div>
          )}
          <p className="rd-say">{verdict(road, today)}</p>
        </>
      )}
    </section>
  );
}

// One thing to know about the date, and nothing invented when it is not known.
function verdict(r: Road, today: string): string {
  const goal = dayMonth(r.goalDate, today);
  const arrival = r.arrival ? dayMonth(r.arrival, today) : null;
  if (r.status === "ahead") return `בקצב הזה מגיעים ב-${arrival}, לפני המועד.`;
  if (r.status === "behind") return `בקצב הזה מגיעים ב-${arrival}. כדי להגיע עד ${goal} צריך אימון נקי ${everyDays(r)}.`;
  if (r.status === "impossible") {
    return arrival
      ? `עד ${goal} כבר לא נספיק. בקצב שלך התאריך הריאלי הוא ${arrival}.`
      : `עד ${goal} כבר לא נספיק. גם עם ${count(r.goal.maxPerWeek, "אימון נקי אחד", "אימונים נקיים")} בשבוע, התאריך הריאלי הוא ${r.earliest ? dayMonth(r.earliest, today) : goal} לכל המוקדם.`;
  }
  const late = r.status === "late" ? "המועד עבר, היעד נשאר. " : "";
  if (arrival) return `${late}בקצב הזה מגיעים ב-${arrival}.`;
  if (r.missingClean > 0) {
    return `${late}${r.missingClean === 1 ? "אחרי עוד אימון נקי אחד" : `אחרי עוד ${r.missingClean} אימונים נקיים`} אפשר יהיה לחשב מתי מגיעים.`;
  }
  return `${late}צריך ${ROAD_MIN_DAYS} ימים של אימונים כדי לחשב מתי מגיעים.${r.forecastFrom ? ` התאריך יופיע כאן ב-${dayMonth(r.forecastFrom, today)}.` : ""}`;
}

function everyDays(r: Road): string {
  const days = r.left > 0 ? Math.floor(r.daysLeft / r.left) : 0;
  return days <= 1 ? "כל יום" : `כל ${days} ימים`;
}
