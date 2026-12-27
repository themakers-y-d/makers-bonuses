"use client";

import { monthShort } from "./format";
import { useWidth } from "./client-hooks";

// ── The progress graph ───────────────────────────────────────────────────────
// Drawn by hand in SVG: a real time axis (a month off looks like a month), a
// dot for every trained day, and a step line for the best up to that day. The
// line only ever moves on a day something was lifted, so it invents nothing.
// When the scale starts at zero the best stands like the level inside an object;
// over a cut scale an area would lie about the size.

// value null: trained, but with nothing to plot. best null: no value so far.
export type ChartPoint = { date: string; value: number | null; best: number | null };

const HEIGHT = 248;
const TOP = 28;
const BOTTOM = 30;
const LEFT = 34;
const RIGHT = 0;
const MIN_SPAN_DAYS = 14;

export function dayNumber(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

export function valueTicks(values: number[], goal: number | null): number[] {
  let lo = Math.min(...values);
  let hi = Math.max(...values, goal ?? -Infinity);
  const pad = Math.max((hi - lo) * 0.12, hi === lo ? Math.max(1, hi * 0.15) : 0);
  lo = Math.max(0, lo - pad);
  if (goal === null) hi += pad / 2;
  const steps = goal !== null ? [2.5, 5, 10, 20, 50] : [1, 2, 4, 5, 10, 20, 25, 50, 100, 200, 500];
  const step = steps.find((s) => Math.ceil(hi / s) - Math.floor(lo / s) <= 4) ?? 1000;
  const out: number[] = [];
  for (let i = Math.floor(lo / step); i <= Math.ceil(hi / step); i += 1) out.push(i * step);
  return out;
}

function timeTicks(d0: number, d1: number): { day: number; label: string }[] {
  const span = d1 - d0;
  const utc = (day: number) => new Date(day * 86400000);
  if (span <= 62) {
    const every = Math.max(1, Math.ceil(span / 4));
    const out = [];
    for (let d = d1; d >= d0; d -= every) {
      out.unshift({ day: d, label: `${utc(d).getUTCDate()}.${utc(d).getUTCMonth() + 1}` });
    }
    return out;
  }
  const every = [1, 2, 3, 6, 12].find((n) => span / 30.4 / n <= 5.5) ?? 24;
  const out = [];
  const start = utc(d0);
  for (let i = 0; ; i += 1) {
    const dt = new Date(Date.UTC(start.getUTCFullYear(), i, 1));
    const day = Math.round(dt.getTime() / 86400000);
    if (day > d1) break;
    if (day < d0 || i % every !== 0) continue;
    const m = dt.getUTCMonth() + 1;
    out.push({ day, label: every >= 6 || m === 1 ? `${m}.${String(dt.getUTCFullYear()).slice(2)}` : monthShort(m) });
  }
  return out;
}

export function ProgressChart({
  points,
  startBest,
  from,
  today,
  goal,
  goalLabel,
  selected,
  onSelect,
  label,
}: {
  points: ChartPoint[]; // inside the range, oldest first, never empty
  startBest: number | null; // the best before the range began
  from: string;
  today: string;
  goal: number | null;
  goalLabel: string;
  selected: number;
  onSelect: (i: number) => void;
  label: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();

  const last = dayNumber(points[points.length - 1].date);
  const d1 = Math.max(dayNumber(today), last);
  const d0 = Math.min(dayNumber(from), d1 - MIN_SPAN_DAYS);
  const plotW = Math.max(1, width - LEFT - RIGHT - 12);
  const x = (day: number) => LEFT + 6 + ((day - d0) / (d1 - d0)) * plotW;
  const values = [startBest, ...points.flatMap((p) => [p.value, p.best])].filter((v): v is number => v !== null);
  const ticks = valueTicks(values.length > 0 ? values : [0], goal);
  const [vMin, vMax] = [ticks[0], ticks[ticks.length - 1]];
  const y = (v: number) => TOP + (1 - (v - vMin) / (vMax - vMin || 1)) * (HEIGHT - TOP - BOTTOM);

  let path = startBest !== null ? `M${x(d0)},${y(startBest)}` : "";
  for (const p of points) {
    if (p.best === null) continue;
    const px = x(dayNumber(p.date));
    path += path ? `H${px}V${y(p.best)}` : `M${px},${y(p.best)}`;
  }
  if (path) path += `H${x(d1)}`;
  const startX = startBest !== null ? x(d0) : x(dayNumber(points.find((p) => p.best !== null)?.date ?? today));
  const cy = (p: ChartPoint) => (p.value === null ? HEIGHT - BOTTOM : y(p.value));

  const gap = points.length > 1 ? (x(last) - x(dayNumber(points[0].date))) / (points.length - 1) : 99;
  const dense = gap < 6;
  const r = gap >= 11 ? 6 : dense ? 2.5 : 4.5;

  function pickAt(clientX: number, el: Element) {
    const px = clientX - el.getBoundingClientRect().left;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(dayNumber(p.date)) - px) <= Math.abs(x(dayNumber(points[best].date)) - px)) best = i;
    });
    onSelect(best);
  }

  const sel = points[selected];
  return (
    <div
      ref={ref}
      className={dense ? "hx-chart dense" : "hx-chart"}
      style={{ height: HEIGHT }}
      role="group"
      tabIndex={0}
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") onSelect(Math.min(points.length - 1, selected + 1));
        else if (e.key === "ArrowLeft") onSelect(Math.max(0, selected - 1));
        else return;
        e.preventDefault();
      }}
    >
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          aria-hidden="true"
          onPointerDown={(e) => pickAt(e.clientX, e.currentTarget)}
          onPointerMove={(e) => {
            if (e.pointerType === "mouse" || e.buttons > 0) pickAt(e.clientX, e.currentTarget);
          }}
        >
          {path && vMin === 0 && <path d={`${path}V${HEIGHT - BOTTOM}H${startX}Z`} className="level" />}
          {ticks.map((t) => (
            <text key={t} x={LEFT - 8} y={y(t) + 5} textAnchor="end" className="axis">
              {Number(t.toFixed(1))}
            </text>
          ))}
          {timeTicks(d0, d1).map((t) => (
            <text
              key={t.day}
              x={Math.min(width - RIGHT, Math.max(LEFT + 6, x(t.day)))}
              y={HEIGHT - 6}
              textAnchor={x(t.day) > width - RIGHT - 18 ? "end" : "middle"}
              className="axis"
            >
              {t.label}
            </text>
          ))}
          {goal !== null && (
            <g>
              <line x1={LEFT} x2={width - RIGHT} y1={y(goal)} y2={y(goal)} className="goal" />
              <text x={width - RIGHT} y={y(goal) - 9} textAnchor="end" className="goal-label">
                {goalLabel}
              </text>
            </g>
          )}
          <line x1={x(dayNumber(sel.date))} x2={x(dayNumber(sel.date))} y1={cy(sel)} y2={HEIGHT - BOTTOM} className="cursor" />
          <path d={path} className="best" />
          {points.map((p, i) => (
            <circle
              key={p.date}
              cx={x(dayNumber(p.date))}
              cy={cy(p)}
              r={i === selected ? Math.max(r + 3, 8) : r}
              className={`dot${p.value === null ? " unknown" : p.value === p.best ? " at-best" : ""}${i === selected ? " sel" : ""}`}
            />
          ))}
        </svg>
      )}
    </div>
  );
}
