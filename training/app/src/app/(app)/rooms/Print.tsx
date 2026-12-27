import { type ReactNode, memo, useId } from "react";
import type { Kind } from "@/lib/kinds";
import { Bell, Plate, SHAPES, bellSize } from "./shapes";
import { MIN_MINUTES, type PrintData, type PrintPlace } from "./print-data";

// ── The print ────────────────────────────────────────────────────────────────
// A stroboscopic photograph of the workout. A strip is a section and its height
// is its minutes. A stamp is a set, right to left in the order it was done, its
// size is the kg, and its exposures run along the path the equipment really
// travels. A set that was not done leaves its place empty.
// Same data in, same print out: a change here redraws every old workout.

const n2 = (n: number) => n.toFixed(2);
const up = (h: number) => (t: number) => `translate(0 ${n2((1 - t) * h)})`;
const turn = (deg: number, x: number, y: number) => (t: number) => `rotate(${n2((1 - t) * deg)} ${x} ${y})`;
const round = (x: number, y: number) => (t: number) => `rotate(${n2(t * 360)} ${x} ${y})`;

// t runs from 0 (the first rep) to 1 (the last one), in the 200 by 200 box.
const PATHS: Record<Kind, (t: number) => string> = {
  swing: turn(-104, 100, -30),
  swing1: turn(-104, 100, -30),
  beltpull: up(92),
  pullup: up(84),
  row: (t) => `translate(${n2((1 - t) * -26)} ${n2((1 - t) * 70)})`,
  beltdip: up(64),
  dips: up(64),
  press: up(96),
  press2: up(96),
  bottomsup: turn(46, 100, 210),
  pushup: turn(22, 20, 176),
  pushupfly: turn(30, 20, 176),
  pushuptight: turn(18, 20, 176),
  squat2: up(74),
  goblet: up(74),
  curl: turn(70, 100, 190),
  conc: turn(-62, 44, 138),
  helicopter: round(100, 104),
  halo: round(100, 92),
  flow300: round(100, 100),
  legraise: turn(58, 66, 60),
  toestobar: turn(74, 50, 20),
  pullover: turn(92, 98, 172),
  getup: turn(78, 60, 178),
  lsit: (t) => `translate(${n2((1 - t) * -30)} 0)`,
  suitcase: (t) => `translate(${n2((1 - t) * 110)} 0)`,
  weight: up(60),
  generic: up(60),
};
const SPINS: readonly Kind[] = ["helicopter", "halo", "flow300"];

// What moves is the iron, or the body. Never the bar it hangs from.
function at(x: number, y: number, s: number, rot = 0) {
  return function Iron(kg: number | null) {
    return <Bell x={x} y={y} s={bellSize(kg) * s} rot={rot} />;
  };
}
const one = (s: number, rot = 0) => at(100, 104, s, rot);
const pair = (kg: number | null) => (
  <>
    <Bell x={54} y={104} s={bellSize(kg) * 0.94} />
    <Bell x={146} y={104} s={bellSize(kg) * 0.94} />
  </>
);
const STAMPS: Partial<Record<Kind, (kg: number | null) => ReactNode>> = {
  swing: one(1.1),
  swing1: one(1.1),
  beltpull: (kg) => <Plate x={100} y={100} kg={kg ?? 10} number={false} />,
  beltdip: one(1.1),
  press: one(1.1),
  press2: pair,
  squat2: pair,
  bottomsup: one(1.1, 180),
  goblet: one(1.15),
  row: one(1.1),
  conc: one(1.05),
  curl: at(100, 84, 1.1, 180),
  helicopter: at(100, 150, 0.8),
  halo: at(100, 146, 0.8, 180),
  flow300: at(100, 150, 0.86),
  pullover: at(98, 72, 0.9, 180),
  getup: at(96, 62, 0.86),
  suitcase: one(1),
  weight: (kg) => <Plate x={100} y={100} kg={kg ?? 10} number={false} />,
  generic: (kg) => (kg === null ? SHAPES.generic(null) : <Bell x={100} y={104} s={bellSize(kg) * 1.1} />),
};

// The more sets in a row, the fewer exposures in each, so a busy strip still
// reads as a composition when the print is the size of a stamp.
function exposures(p: PrintPlace, inRow: number): number {
  const most = inRow <= 3 ? 10 : inRow <= 5 ? 7 : inRow <= 8 ? 4 : 3;
  const reps = p.reps ?? 6; // a hold, a carry, a minute of work
  return Math.max(1, Math.min(reps, SPINS.includes(p.kind) ? most + 1 : most));
}

const Stamp = memo(function Stamp({ id, place, inRow }: { id: string; place: PrintPlace; inRow: number }) {
  const { kind, kg, ink } = place;
  const e = exposures(place, inRow);
  const spins = SPINS.includes(kind);
  return (
    <g data-ri={ink} className="rx-stamp">
      <defs>
        <g id={id}>{(STAMPS[kind] ?? SHAPES[kind])(kg)}</g>
      </defs>
      {Array.from({ length: e }, (_, k) => {
        const t = spins ? k / e : e === 1 ? 1 : k / (e - 1);
        const solid = spins ? k === 0 : k === e - 1;
        const opacity = solid ? 1 : spins ? 0.16 + 0.4 * t : 0.1 + 0.26 * t * t;
        return <use key={k} href={`#${id}`} transform={PATHS[kind](t)} opacity={n2(opacity)} />;
      })}
    </g>
  );
});

const PAPER = { w: 300, h: 400 };
const ART = { x: 14, y: 14, w: 272, h: 318 };

// Drawn again only when what is on it changed, not when the log was read again.
const samePrint = (a: PrintProps, b: PrintProps) =>
  a.title === b.title && a.date === b.date && a.number === b.number && a.crop === b.crop &&
  (a.data === b.data || JSON.stringify(a.data) === JSON.stringify(b.data));

type PrintProps = {
  data: PrintData;
  title: string; // the workout's name
  date: string; // as it is written on the print
  number?: number; // the how many-th workout
  crop?: "art"; // without the paper and the caption
};

export const Print = memo(function Print({
  data,
  title,
  date,
  number,
  crop,
}: PrintProps) {
  const uid = useId().replace(/[^\w-]/g, "");
  const all = data.strips.reduce((n, s) => n + Math.max(s.min, MIN_MINUTES), 0) || 1;
  const heights = data.strips.map((s) => (ART.h * Math.max(s.min, MIN_MINUTES)) / all);
  const caption = [date, `${data.done} סטים`, data.kg ? `${data.kg.toLocaleString("en-US")} ק״ג` : null].filter(Boolean).join(", ");
  return (
    <svg
      className="rx-print"
      viewBox={crop ? `${ART.x} ${ART.y} ${ART.w} ${ART.h}` : `0 0 ${PAPER.w} ${PAPER.h}`}
      role="img"
      aria-label={`הדפס: ${title}, ${date}, ${data.done} מתוך ${data.total} סטים`}
    >
      {!crop && <rect className="rx-print-paper" width={PAPER.w} height={PAPER.h} />}
      {data.strips.map((strip, i) => {
        const h = heights[i];
        const y = ART.y + heights.slice(0, i).reduce((a, b) => a + b, 0);
        const N = strip.places.length;
        const rowCount = h > 180 && N > 20 ? 3 : h > 118 && N > 9 ? 2 : 1;
        const per = Math.ceil(N / rowCount);
        const rowH = h / rowCount;
        const seconds = strip.widths?.reduce((a, b) => a + b, 0);
        const clip = `${uid}c${i}`;
        return (
          <g key={i} data-rw={strip.world} clipPath={`url(#${clip})`}>
            <clipPath id={clip}>
              <rect x={ART.x} y={n2(y)} width={ART.w} height={n2(h + 0.4)} />
            </clipPath>
            <rect className="rx-print-field" x={ART.x} y={n2(y)} width={ART.w} height={n2(h + 0.4)} />
            {strip.places.map((p, k) => {
              if (!p.done) return null;
              const col = k % per;
              const even = ART.w / per;
              const timed = strip.widths && seconds && rowCount === 1 ? strip.widths.map((s) => (s / seconds) * ART.w) : null;
              const w = timed ? timed[k] : even;
              const from = timed ? timed.slice(0, k).reduce((a, b) => a + b, 0) : col * even;
              const size = Math.min(rowH * 1.02, Math.max(w * 2.4, per > 6 ? 66 : 84));
              const x = ART.x + ART.w - from - w / 2 - size / 2;
              const top = y + (Math.floor(k / per) + 0.5) * rowH - size / 2;
              return (
                <g key={k} transform={`translate(${n2(x)} ${n2(top)}) scale(${(size / 200).toFixed(3)})`}>
                  <Stamp id={`${uid}s${i}-${k}`} place={p} inRow={per} />
                </g>
              );
            })}
          </g>
        );
      })}
      {!crop && (
        <g className="rx-print-ink">
          <text className="rx-print-title" x={286} y={360} fontSize={title.length > 22 ? 17 : 21} direction="rtl">
            {title}
          </text>
          <text x={286} y={381} fontSize={12.5} direction="rtl">
            {caption}
          </text>
          {number !== undefined && (
            <text className="rx-print-no" x={14} y={379} fontSize={34} direction="ltr">
              {number}
            </text>
          )}
        </g>
      )}
    </svg>
  );
}, samePrint);
