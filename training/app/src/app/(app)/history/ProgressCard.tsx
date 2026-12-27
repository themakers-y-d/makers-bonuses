"use client";

import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { type ExerciseSeries, type Metric, type ProgressPoint, pointValue } from "@/lib/progress";
import { addDays, fmtKg } from "@/lib/training";
import type { Look } from "@/lib/kinds";
import { Glyph } from "../rooms";
import { count, dayLong, dayMonth, setsCount, unitOf } from "./format";
import { type ChartPoint, ProgressChart, dayNumber } from "./ProgressChart";

// ── Progress, one lift at a time ─────────────────────────────────────────────

const RECENT_CHIPS = 5;
const DAYS_STEP = 20;

const DOT_MEANS: Record<Metric, string> = {
  kg: "הסט הכבד של אותו יום",
  reps: "סך החזרות באותו יום",
  sets: "מספר הסטים באותו יום",
};

type RangeKey = "quarter" | "year" | "all";
const RANGES: { key: RangeKey; label: string; days: number; inWords: string }[] = [
  { key: "quarter", label: "3 חודשים", days: 91, inWords: "בשלושת החודשים האחרונים" },
  { key: "year", label: "שנה", days: 365, inWords: "בשנה האחרונה" },
  { key: "all", label: "הכול", days: Infinity, inWords: "בכל מה שנטען" },
];

export function ProgressCard({
  look,
  goalKg,
  series,
  current,
  onPick,
  today,
  since,
  loading,
  failed,
  onLoadAll,
  cardRef,
}: {
  look: (name: string) => Look;
  goalKg: number | null; // null = the plan has no goal
  series: ExerciseSeries[];
  current: ExerciseSeries;
  onPick: (name: string) => void;
  today: string;
  since: string | null; // set while older years are not loaded: totals start here
  loading: boolean;
  failed: boolean;
  onLoadAll: () => void;
  cardRef: RefObject<HTMLElement | null>;
}) {
  const [allOpen, setAllOpen] = useState(false);
  const [range, setRange] = useState<RangeKey>("quarter");

  // Bring the chosen chip into its own strip's view, without moving the page.
  const stripRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const strip = stripRef.current;
    const chip = strip?.querySelector('[aria-pressed="true"]');
    if (!strip || !chip) return;
    const a = strip.getBoundingClientRect();
    const b = chip.getBoundingClientRect();
    if (b.left < a.left || b.right > a.right) strip.scrollLeft += (b.left + b.right - a.left - a.right) / 2;
  }, [current.name]);

  // The first few stay in place whatever is chosen, so a chip is always where
  // it was. A lift picked from the full list joins right after the first one.
  const chips = series.slice(0, RECENT_CHIPS + 1);
  if (!chips.includes(current)) chips.splice(1, 0, current);

  // The card wears the colour of the lift on it.
  const world = look(current.name).world;
  return (
    <section className="hx-sec hx-prog rx-flood" data-rw={world} data-flood={world} ref={cardRef}>
      <h2 className="hx-h rx-cas">ההתקדמות שלי</h2>
      <div className="rx-chips" ref={stripRef} role="group" aria-label="בחירת תרגיל">
        {chips.map((s) => (
          <button key={s.name} type="button" className="rx-chip" aria-pressed={s === current} onClick={() => onPick(s.name)}>
            <Glyph kind={look(s.name).kind} kg={null} />
            {s.name}
          </button>
        ))}
      </div>
      {series.length > chips.length && (
        <button type="button" className="hx-more" aria-expanded={allOpen} onClick={() => setAllOpen((o) => !o)}>
          כל {series.length} התרגילים
          <ChevronDown size={18} className={allOpen ? "hx-chev open" : "hx-chev"} />
        </button>
      )}
      {allOpen && (
        <div className="hx-lifts">
          {series.map((s) => (
            <button
              key={s.name}
              type="button"
              aria-pressed={s === current}
              onClick={() => {
                onPick(s.name);
                setAllOpen(false);
              }}
            >
              <Glyph kind={look(s.name).kind} kg={null} />
              <span className="hx-grow">{s.name}</span>
              <span className="hx-small">{s.lastDate ? dayMonth(s.lastDate, today) : "עוד לא"}</span>
              {s === current && <Check size={18} />}
            </button>
          ))}
        </div>
      )}

      {/* keyed: a new lift starts with its last day selected and its list folded */}
      <Lift
        key={current.name}
        look={look}
        goalKg={goalKg}
        series={current}
        today={today}
        range={range}
        onRange={(r) => {
          setRange(r);
          if (r === "all" && since) onLoadAll();
        }}
        since={since}
        loading={loading}
      />
      {failed && range === "all" && <OlderFailed onRetry={onLoadAll} />}
    </section>
  );
}

function Lift({
  look,
  goalKg,
  series,
  today,
  range,
  onRange,
  since,
  loading,
}: {
  look: (name: string) => Look;
  goalKg: number | null;
  series: ExerciseSeries;
  today: string;
  range: RangeKey;
  onRange: (r: RangeKey) => void;
  since: string | null; // set while older years are not loaded: totals start here
  loading: boolean;
}) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [rows, setRows] = useState(0);

  // Every trained day, each with the best up to and including it. A day whose
  // weight was not written stays in: it happened, it just has no height.
  const all = useMemo(() => {
    const out: (ChartPoint & { point: ProgressPoint })[] = [];
    for (const point of series.points) {
      const value = pointValue(series, point);
      const prev = out[out.length - 1]?.best ?? null;
      out.push({ date: point.date, value, best: value === null ? prev : Math.max(value, prev ?? value), point });
    }
    return out;
  }, [series]);

  const goal = series.isGoal && series.metric === "kg" ? goalKg : null;
  const best = all[all.length - 1]?.best ?? null;

  if (all.length === 0) {
    return (
      <>
        <p className="hx-text">
          {since ? `לא סומן סט של ${series.name} מאז ${dayMonth(since, today)}.` : `עוד לא סומן סט של ${series.name}.`} מהסט הראשון שיסומן באימון, הגרף מתחיל כאן.
        </p>
      </>
    );
  }

  const firstDate = all[0].date;
  // A range that would show the same days as a shorter one is not offered.
  const age = dayNumber(today) - dayNumber(firstDate);
  const ranges = RANGES.filter((r, i) => i === 0 || since !== null || age > RANGES[i - 1].days);
  const active = ranges.find((r) => r.key === range) ?? ranges[ranges.length - 1];
  const start = active.days === Infinity ? firstDate : addDays(today, -active.days);
  const inRange = all.filter((p) => p.date >= start);
  const before = all.filter((p) => p.date < start);
  const startBest = before[before.length - 1]?.best ?? null;

  const unit = unitOf(series.metric);
  const kg = series.metric === "kg";
  const foundIdx = inRange.findIndex((p) => p.date === selectedDate);
  const selected = foundIdx >= 0 ? foundIdx : inRange.length - 1;
  const sel = inRange[selected] ?? all[all.length - 1];
  // At the best weight, the day with the most reps, and the first such day:
  // the same rule the records list follows.
  const bestPoint = all
    .filter((p) => p.value === best)
    .reduce<(typeof all)[number] | null>((m, p) => (!m || (kg && (p.point.topReps ?? 0) > (m.point.topReps ?? 0)) ? p : m), null);
  const listed = [...inRange].reverse();
  const unweighed = inRange.filter((p) => p.value === null).length;
  const lastDay = [...all].reverse().find((p) => p.point.sets > 0);
  // Older years not loaded: the best is the best since that day, and says so.
  const bestLabel = !since ? "השיא שלך" : bestPoint && bestPoint.date < since ? "שיא שנרשם ידנית" : `השיא מאז ${dayMonth(since, today)}`;

  return (
    <>
      <div className="hx-read" data-ri={look(series.name).world}>
        <Glyph kind={look(series.name).kind} kg={kg ? best : null} />
        <div className="hx-grow">
          <div className="rx-n hx-best">{fmtKg(best)}</div>
          <div className="hx-strong">
            {unit}
            {kg && bestPoint?.point.topReps ? ` × ${bestPoint.point.topReps}` : ""}
          </div>
          <div className="hx-small">{bestPoint ? `${dayMonth(bestPoint.date, today)} · ` : ""}
            {bestLabel}</div>
        </div>
      </div>

      {ranges.length > 1 && (
        <div className="hx-seg" role="group" aria-label="טווח הגרף">
          {ranges.map((r) => (
            <button key={r.key} type="button" aria-pressed={r === active} disabled={loading} onClick={() => onRange(r.key)}>
              {r.key === "all" && loading ? "טוען" : r.label}
            </button>
          ))}
        </div>
      )}
      {inRange.length > 0 ? (
        <ProgressChart
          points={inRange}
          startBest={startBest}
          from={inRange[0].date}
          today={today}
          goal={goal}
          goalLabel={goal === null ? "" : `היעד ${fmtKg(goal)} ק״ג`}
          selected={selected}
          onSelect={(i) => setSelectedDate(inRange[i].date)}
          label={`${series.name}, ${count(inRange.length, "יום אימון אחד", "ימי אימון")}, השיא ${fmtKg(best)} ${unit}`}
        />
      ) : (
        <p className="hx-text">{series.name} לא סומן {active.inWords}. הנה הפעם האחרונה שכן.</p>
      )}

      <div className="hx-day-row hx-sel" aria-live="polite">
        <span className="hx-grow">
          <span className="hx-strong">
            {dayLong(sel.date, today)}
            {sel === lastDay ? ", הפעם האחרונה" : ""}
          </span>
          <span className="hx-small">{pointSource(series, sel.point)}</span>
        </span>
        <span className="hx-value">
          {dayValue(series, sel.point)}
        </span>
      </div>

      {inRange.length > 0 && (
        <p className="hx-small">
          כל נקודה היא {DOT_MEANS[series.metric]}. הקו הוא השיא {since ? `מאז ${dayMonth(since, today)} ועד אז` : "עד אז"}.
          {unweighed > 0
            ? ` ${unweighed === 1 ? "יום אחד סומן" : `${unweighed} ימים סומנו`} בלי ${kg ? "משקל" : "מספר חזרות"}, ולכן ${unweighed === 1 ? "הוא עיגול מקווקו" : "הם עיגולים מקווקווים"} בתחתית.`
            : ""}
          {series.sources.length > 1 ? ` נאסף מתוך ${series.sources.join(", ")}.` : ""}
        </p>
      )}

      {listed.length > 1 && (
        <div className="hx-days">
          {listed.slice(0, rows).map((p) => (
            <div key={p.date} className="hx-day-row">
              <span className="hx-grow">
                <span className="hx-strong">{dayMonth(p.date, today)}</span>
                <span className="hx-small">{pointSource(series, p.point)}</span>
              </span>
              <span className="hx-value">
                {dayValue(series, p.point)}
              </span>
            </div>
          ))}
          {listed.length > rows && (
            <button type="button" className="hx-more" onClick={() => setRows((n) => n + DAYS_STEP)}>
              {rows === 0 ? `כל הימים · ${listed.length}` : `עוד ${count(listed.length - rows, "יום אחד", "ימים")}`}
              <ChevronDown size={18} className="hx-chev" />
            </button>
          )}
        </div>
      )}
    </>
  );
}

// Said wherever older years were asked for and did not arrive.
export function OlderFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="rx-alert" role="alert">
      <p>לא הצלחתי להביא את השנים הקודמות, אז הן חסרות כאן.</p>
      <button type="button" className="rx-btn" onClick={onRetry}>
        לנסות שוב
      </button>
    </div>
  );
}

// What was done that day: the graphed value, or what was written instead of it.
function dayValue(series: ExerciseSeries, p: ProgressPoint): string {
  const value = pointValue(series, p);
  if (value === null) return p.totalReps > 0 ? `${p.totalReps} חזרות` : setsCount(p.sets);
  const reps = series.metric === "kg" && p.topReps ? ` × ${p.topReps}` : "";
  return `${fmtKg(value)} ${unitOf(series.metric)}${reps}`;
}

function pointSource(series: ExerciseSeries, p: ProgressPoint): string {
  if (p.manual) return p.sets > 0 ? `שיא שנרשם ידנית, ובאימון ${setsCount(p.sets)}` : "שיא שנרשם ידנית";
  const missing = pointValue(series, p) === null && series.metric === "kg" ? "בלי משקל" : "";
  return [p.sources.join(" וגם "), setsCount(p.sets), missing].filter(Boolean).join(" · ");
}
