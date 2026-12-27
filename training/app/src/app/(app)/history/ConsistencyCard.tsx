"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type SessionLog, consistency, trainedDays } from "@/lib/progress";
import { addDays, formatDayLong, weekStart } from "@/lib/training";
import { stripes } from "../rooms";
import { dayMonth, workoutsCount } from "./format";
import { type HistoryData, WorkoutRow } from "./WorkoutRow";

// ── Am I showing up? ─────────────────────────────────────────────────────────
// The week against its goal, the streak of full weeks, and five weeks of days.
// A tapped day opens its workout right here; until one is tapped, the slot
// under the calendar answers "what was the last workout I did".

const WEEKS = 5;
const DAY_LETTERS = ["א", "ב", "ג", "ד", "ה", "ו", "ש"];

// The plan's own number of workouts makes a week full, and puts it in the streak.
const daysText = (n: number) => (n === 1 ? "יום אחד" : n === 2 ? "יומיים" : `${n} ימים`);
function weekLine(n: number, target: number): string {
  if (n > target) return "שבוע מלא, ועוד קצת";
  if (n === target) return "שבוע מלא";
  if (n === 0) return `שבוע חדש. ${daysText(target)} של אימון והוא מלא`;
  return `עוד ${daysText(target - n)} והשבוע מלא`;
}

export function ConsistencyCard({
  weekTarget,
  logs,
  today,
  since,
  onLift,
  fix,
}: {
  weekTarget: number;
  logs: SessionLog[];
  today: string;
  since: string | null; // set while older years are not loaded: totals start here
  onLift: (name: string) => void;
  fix: HistoryData;
}) {
  const c = useMemo(() => consistency(logs, today, weekTarget), [logs, today, weekTarget]);
  const trained = useMemo(() => trainedDays(logs), [logs]);
  const lastDate = useMemo(() => Array.from(trained.keys()).sort().pop() ?? null, [trained]);
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const lastWeek = addDays(weekStart(today), -7 * WEEKS * page);
  const from = addDays(lastWeek, -7 * (WEEKS - 1));
  const cells = Array.from({ length: WEEKS * 7 }, (_, i) => addDays(from, i));
  const canGoBack = c.firstDate !== null && from > c.firstDate;

  const shown = picked ?? lastDate;
  // An open workout stays here also when a correction took its last mark off.
  const shownLogs = logs.filter((l) => l.session.session_date === shown && (l.done > 0 || l.session.id === openId));

  function pick(date: string) {
    setPicked(date);
    const list = trained.get(date) ?? [];
    setOpenId(list.length === 1 ? list[0].session.id : null);
  }

  return (
    <section className="hx-sec">
      <div className="hx-week">
        <div className="rx-n hx-hero">{c.thisWeek}</div>
        <div>
          <h2 className="hx-h rx-cas">ימי אימון השבוע</h2>
          <p className="hx-text">{weekLine(c.thisWeek, weekTarget)}</p>
        </div>
      </div>
      <div className="hx-pips" role="img" aria-label={`${c.thisWeek} מתוך ${weekTarget} ימים`}>
        {Array.from({ length: weekTarget }, (_, i) => (
          <span key={i} className={i < c.thisWeek ? "on" : ""} />
        ))}
      </div>

      <div className="hx-pair">
        <div>
          <div className="rx-n hx-num">
            {c.streak}
            {c.streakOpenEnded && since ? "+" : ""}
          </div>
          <div className="hx-small">{c.streak === 1 ? "שבוע" : "שבועות"} ברצף עם {daysText(weekTarget)} ומעלה</div>
          {c.bestStreak > c.streak && <div className="hx-small">הכי ארוך{since ? ` מאז ${dayMonth(since, today)}` : ""}: {c.bestStreak}</div>}
        </div>
        <div>
          <div className="rx-n hx-num">{c.workouts}</div>
          <div className="hx-small">
            {c.workouts === 1 ? "אימון" : "אימונים"} {since || c.firstDate ? `מאז ${dayMonth(since ?? c.firstDate ?? today, today)}` : "עד היום"}
          </div>
        </div>
      </div>

      <div className="hx-cal-head">
        <span className="hx-strong">
          {dayMonth(from, today)} עד {dayMonth(addDays(lastWeek, 6), today)}
        </span>
        {(canGoBack || page > 0) && (
          <span className="hx-cal-nav">
            <button type="button" aria-label="חמישה שבועות אחורה" disabled={!canGoBack} onClick={() => setPage((p) => p + 1)}>
              <ChevronRight size={24} />
            </button>
            <button type="button" aria-label="חמישה שבועות קדימה" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft size={24} />
            </button>
          </span>
        )}
      </div>
      {/* Five weeks as a quilt: a trained day is the print of its workout seen
          from far away, so its colours are what was trained. */}
      <div className="hx-cal">
        {DAY_LETTERS.map((l) => (
          <span key={l} className="hx-cal-letter" aria-hidden="true">
            {l}
          </span>
        ))}
        {cells.map((date) => {
          const list = trained.get(date);
          const n = Number(date.slice(8));
          const cls = `hx-day${date === today ? " today" : ""}${date > today ? " future" : ""}`;
          if (!list) {
            return (
              <span key={date} className={cls}>
                <b>{n}</b>
              </span>
            );
          }
          return (
            <button
              key={date}
              type="button"
              className={`${cls} trained${date === shown ? " picked" : ""}`}
              aria-pressed={date === shown}
              aria-label={`${formatDayLong(date)}, ${list.map((l) => l.day?.name ?? "אימון חופשי").join(" וגם ")}`}
              onClick={() => pick(date)}
            >
              {list.map((l) => (
                <i key={l.session.id} style={{ backgroundImage: stripes(fix.prints.get(l.session.id)!, "done") }} />
              ))}
              <b>{n}</b>
            </button>
          );
        })}
      </div>

      {shownLogs.length > 0 && (
        <div className="hx-list">
          <h3 className="hx-kicker">
            {shown === lastDate ? "האימון האחרון" : "האימון של אותו יום"}
            {shownLogs.length > 1 ? ` · ${workoutsCount(shownLogs.length)}` : ""}
          </h3>
          {shownLogs.map((l) => (
            <WorkoutRow
              key={l.session.id}
              log={l}
              relativeTo={today}
              open={openId === l.session.id}
              onToggle={() => {
                setPicked(shown);
                setOpenId(openId === l.session.id ? null : l.session.id);
              }}
              onLift={onLift}
              fix={fix}
            />
          ))}
        </div>
      )}
    </section>
  );
}
