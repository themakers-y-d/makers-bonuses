import type { ReactNode } from "react";
import type { Kind } from "@/lib/kinds";

// ── The equipment, drawn ─────────────────────────────────────────────────────
// Every object lives in a 200 by 200 box and has one colour (currentColor).
// .rx-dim is the trace of the movement, .rx-gap and .rx-cut are holes in the
// colour of the room, .rx-kg is the number painted on the iron.
// The prints reuse Bell and Plate: changing those two changes old prints too.

const line = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;

const Limb = ({ d, w = 20, c }: { d: string; w?: number; c?: string }) => <path className={c} d={d} strokeWidth={w} {...line} />;
const Cut = ({ d, w }: { d: string; w: number }) => <path className="rx-cut" d={d} strokeWidth={w} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
const Head = ({ x, y, r = 15 }: { x: number; y: number; r?: number }) => <circle cx={x} cy={y} r={r} fill="currentColor" />;
const Slab = ({ x, y, w, h, r = h / 2, c }: { x: number; y: number; w: number; h: number; r?: number; c?: string }) => (
  <rect className={c} x={x} y={y} width={w} height={h} rx={r} fill="currentColor" />
);
const Bar = ({ y }: { y: number }) => <Slab x={6} y={y} w={188} h={14} />;
const Floor = ({ y = 176 }: { y?: number }) => <Slab x={6} y={y} w={188} h={12} />;
const DipBars = ({ y }: { y: number }) => (
  <>
    <Slab x={6} y={y} w={52} h={17} />
    <Slab x={142} y={y} w={52} h={17} />
    <Limb d={`M26 ${y + 8} V192`} w={13} />
    <Limb d={`M174 ${y + 8} V192`} w={13} />
  </>
);

export function kgText(kg: number): string {
  return String(Math.round(kg * 100) / 100);
}
const Kg = ({ x, y, size, kg }: { x: number; y: number; size: number; kg: number }) => (
  <text className="rx-kg" x={x} y={y} fontSize={size} textAnchor="middle">
    {kgText(kg)}
  </text>
);

// The bell grows with its kg, more than it really does: 8 and 24 have to differ
// from two metres away.
const BELL: Record<number, number> = { 4: 0.5, 8: 0.6, 12: 0.71, 16: 0.81, 20: 0.91, 24: 1, 28: 1.08, 32: 1.15 };
export function bellSize(kg: number | null): number {
  return kg === null ? 0.81 : (BELL[kg] ?? Math.min(1.2, 0.5 + kg * 0.021));
}
const r2 = (n: number) => Math.round(n * 100) / 100;

const BODY = "M0,-52 C34,-52 53,-27 53,2 C53,24 43,40 30,48 L-30,48 C-43,40 -53,24 -53,2 C-53,-27 -34,-52 0,-52Z";
const HANDLE = "M-31,-34 C-41,-62 -40,-91 -19,-93 L19,-93 C40,-91 41,-62 31,-34";

type BellProps = { x: number; y: number; s: number; rot?: number; kg?: number | null; dy?: number; c?: string; cut?: boolean };
// The origin is the middle of the body. s = 1 is 148 tall.
export function Bell({ x, y, s, rot = 0, kg = null, dy = 0, c, cut }: BellProps) {
  const size = kg === null ? 0 : (kgText(kg).length > 2 ? 44 : 60) * s;
  return (
    <>
      <g className={c} transform={`translate(${x} ${y}) rotate(${rot}) scale(${r2(s)})`}>
        {cut && (
          <>
            <path className="rx-cut" d={BODY} strokeWidth={16} fill="none" />
            <path className="rx-cut" d={HANDLE} strokeWidth={31} fill="none" />
          </>
        )}
        <path d={BODY} fill="currentColor" />
        <path d={HANDLE} fill="none" stroke="currentColor" strokeWidth={15} strokeLinejoin="round" />
      </g>
      {kg !== null && <Kg x={x} y={r2(y + size * 0.36 + dy)} size={r2(size)} kg={kg} />}
    </>
  );
}

// One disc up to 20 kg, and a ring on top of it for every 2.5 after that, up to
// four: past 30 kg only the number tells.
const MOST_RINGS = 4;
export function plateR(kg: number): number {
  return kg <= 20 ? 34 + kg * 1.15 : 57 + Math.min(MOST_RINGS, (kg - 20) / 2.5) * 7;
}
export function Plate({ x, y, kg, number = true }: { x: number; y: number; kg: number; number?: boolean }) {
  const rings = Math.max(0, Math.min(MOST_RINGS, Math.round((kg - 20) / 2.5)));
  const text = kgText(kg);
  return (
    <>
      {Array.from({ length: rings }, (_, k) => rings - k).map((i) => (
        <g key={i}>
          <circle cx={x} cy={y} r={57 + i * 7} fill="currentColor" />
          <circle className="rx-gap" cx={x} cy={y} r={57 + (i - 1) * 7 + 1.6} />
        </g>
      ))}
      <circle cx={x} cy={y} r={r2(plateR(Math.min(kg, 20)))} fill="currentColor" />
      {number && <Kg x={x} y={y + (rings || text.length < 3 ? 21 : 17)} size={text.length > 4 ? 34 : text.length > 2 ? 46 : 60} kg={kg} />}
    </>
  );
}

type Draw = (kg: number | null) => ReactNode;

export const SHAPES: Record<Kind, Draw> = {
  // pull
  beltpull: (kg) => {
    const k = kg ?? 10;
    const y = 196 - Math.max(plateR(k), 57) + (k < 20 ? (57 - plateR(k)) * 0.2 : 0);
    return (
      <>
        <Bar y={10} />
        <Limb d="M58 18 L88 74 M142 18 L112 74" w={11} />
        <Limb d="M88 74 L100 92 L112 74" w={11} />
        {k < 20 && <Limb d="M100 88 V104" w={11} />}
        <Plate x={100} y={r2(y)} kg={k} number={kg !== null} />
      </>
    );
  },
  pullup: () => (
    <>
      <Bar y={42} />
      <Head x={100} y={20} r={17} />
      <Limb d="M60 50 L46 92 L80 82" w={17} />
      <Limb d="M140 50 L154 92 L120 82" w={17} />
      <Limb d="M100 86 L100 120" w={44} />
      <Limb d="M88 130 L90 188" w={18} />
      <Limb d="M112 130 L110 188" w={18} />
    </>
  ),
  row: (kg) => (
    <>
      <Limb d="M176 52 L142 14 L100 52" />
      <Bell x={100} y={140} s={1.02 * bellSize(kg)} kg={kg} />
    </>
  ),
  // push
  beltdip: (kg) => (
    <>
      <DipBars y={20} />
      <Limb d="M40 32 C52 84 148 84 160 32" w={11} />
      <Bell x={100} y={140} s={1.02 * bellSize(kg)} kg={kg} />
    </>
  ),
  dips: () => (
    <>
      <DipBars y={104} />
      <Head x={100} y={24} r={17} />
      <Limb d="M72 62 L34 74 L40 100" w={17} />
      <Limb d="M128 62 L166 74 L160 100" w={17} />
      <Limb d="M100 72 L100 112" w={46} />
      <Limb d="M88 122 L84 166 L98 186" w={18} />
      <Limb d="M112 122 L116 166 L130 186" w={18} />
    </>
  ),
  press: (kg) => (
    <>
      <Limb d="M100 196 V60" w={24} />
      <Bell x={100} y={102} s={1.05 * bellSize(kg)} kg={kg} />
    </>
  ),
  press2: (kg) => (
    <>
      <Limb d="M52 196 V80 M148 196 V80" w={19} />
      <Bell x={52} y={96} s={0.86 * bellSize(kg)} kg={kg} />
      <Bell x={148} y={96} s={0.86 * bellSize(kg)} kg={kg} />
    </>
  ),
  bottomsup: (kg) => (
    <>
      <Bell x={100} y={58} s={1.05 * bellSize(kg)} rot={180} kg={kg} />
      <Limb d="M100 134 V196" w={26} />
    </>
  ),
  pushup: () => (
    <>
      <Head x={174} y={84} r={17} />
      <Limb d="M26 150 L146 104" w={28} />
      <Limb d="M146 108 L152 160" w={18} />
      <Floor />
    </>
  ),
  pushupfly: () => (
    <>
      <Head x={172} y={46} r={17} />
      <Limb d="M26 140 L144 72" w={28} />
      <Limb d="M144 76 L156 126" w={18} />
      <Floor />
      <Slab x={128} y={150} w={52} h={10} c="rx-dim" />
      <Slab x={8} y={156} w={34} h={8} c="rx-dim" />
    </>
  ),
  pushuptight: () => (
    <>
      <Head x={178} y={110} r={17} />
      <Limb d="M26 156 L150 126" w={28} />
      <Limb d="M148 128 L112 104 L128 160" w={16} />
      <Floor />
    </>
  ),
  // swing
  swing: (kg) => (
    <>
      <Bell x={38} y={98} s={0.72 * bellSize(kg)} rot={52} c="rx-dim d1" />
      <Bell x={66} y={122} s={0.82 * bellSize(kg)} rot={28} c="rx-dim d2" />
      <Bell x={126} y={116} s={1.02 * bellSize(kg)} rot={-16} kg={kg} dy={2} />
    </>
  ),
  swing1: (kg) => (
    <>
      <Bell x={38} y={112} s={0.74 * bellSize(kg)} rot={46} c="rx-dim d2" />
      <Limb d="M60 10 L108 58" />
      <Bell x={128} y={126} s={1.02 * bellSize(kg)} rot={-22} kg={kg} dy={2} />
    </>
  ),
  // legs
  squat2: (kg) => (
    <>
      <Bell x={53} y={86} s={0.96 * bellSize(kg)} kg={kg} />
      <Bell x={147} y={86} s={0.96 * bellSize(kg)} kg={kg} />
      <Limb d="M100 166 L34 156 L40 192 M100 166 L166 156 L160 192" w={18} />
    </>
  ),
  goblet: (kg) => (
    <>
      <Bell x={100} y={94} s={bellSize(kg)} kg={kg} />
      <Limb d="M100 168 L30 154 L38 191 M100 168 L170 154 L162 191" w={19} />
    </>
  ),
  // arms, flow
  curl: (kg) => (
    <>
      <Limb d="M22 92 L30 184 L82 134" w={19} />
      <Limb d="M178 92 L170 184 L118 134" w={19} />
      <Bell x={100} y={62} s={1.1 * bellSize(kg)} rot={180} kg={kg} />
    </>
  ),
  // Seated and bent over, the elbow on the inside of the thigh.
  conc: (kg) => (
    <>
      <Slab x={2} y={134} w={62} h={12} />
      <Limb d="M16 146 V190 M50 146 V190" w={10} />
      <Head x={112} y={26} r={18} />
      <Limb d="M36 112 L74 58" w={34} />
      <Limb d="M40 118 L104 122 L104 186" w={21} />
      <Cut d="M80 54 L112 106 L146 74" w={29} />
      <Limb d="M80 54 L112 106 L146 74" w={16} />
      <Bell x={150} y={136} s={0.92 * bellSize(kg)} kg={kg} cut />
    </>
  ),
  helicopter: (kg) => (
    <>
      <ellipse className="rx-dim" cx={100} cy={104} rx={84} ry={34} fill="none" stroke="currentColor" strokeWidth={16} />
      <Head x={100} y={26} r={19} />
      <Bell x={100} y={134} s={0.98 * bellSize(kg)} kg={kg} />
    </>
  ),
  flow300: (kg) => (
    <>
      <circle className="rx-dim" cx={100} cy={100} r={82} fill="none" stroke="currentColor" strokeWidth={18} />
      <Bell x={100} y={118} s={1.05 * bellSize(kg)} kg={kg} />
    </>
  ),
  // abs
  // On the way up: one hand on the floor, one knee up, the bell straight above.
  getup: (kg) => (
    <>
      <Floor y={188} />
      <Limb d="M108 134 V70" w={16} />
      <Limb d="M106 134 L70 164" w={30} />
      <Limb d="M110 134 L156 178" w={15} />
      <Limb d="M72 170 H14" w={16} />
      <Cut d="M70 162 L44 112 L38 176" w={27} />
      <Limb d="M70 162 L44 112 L38 176" w={17} />
      <Head x={142} y={120} r={16} />
      <Bell x={108} y={52} s={0.76 * bellSize(kg)} kg={kg} />
    </>
  ),
  legraise: () => (
    <>
      <Bar y={8} />
      <Limb d="M58 18 L62 72" w={16} />
      <Head x={86} y={52} r={16} />
      <Limb d="M64 84 L68 134" w={30} />
      <Limb d="M72 138 L180 120" w={21} />
    </>
  ),
  toestobar: () => (
    <>
      <Bar y={8} />
      <Limb d="M44 18 L48 88" w={16} />
      <Head x={78} y={74} r={16} />
      <Limb d="M52 96 L84 156" w={30} />
      <Limb d="M88 156 L150 30" w={21} />
    </>
  ),
  pullover: (kg) => (
    <>
      <path className="rx-dim" d="M176 172 A 78 78 0 0 0 98 94" fill="none" stroke="currentColor" strokeWidth={16} strokeLinecap="round" />
      <Bell x={98} y={68} s={0.9 * bellSize(kg)} rot={180} kg={kg} />
      <Limb d="M98 120 V158" w={17} />
      <Head x={128} y={168} />
      <Limb d="M34 172 L96 172" w={26} />
      <Slab x={4} y={188} w={192} h={8} />
    </>
  ),
  lsit: () => (
    <>
      <Head x={56} y={32} r={17} />
      <Limb d="M54 66 L54 126" w={32} />
      <Limb d="M56 68 L44 136" w={15} />
      <Limb d="M62 132 L182 132" w={22} />
      <Slab x={14} y={144} w={72} h={13} />
      <Limb d="M28 152 V190 M72 152 V190" w={11} />
    </>
  ),
  suitcase: (kg) => (
    <>
      <Head x={64} y={22} r={17} />
      <Limb d="M66 58 L66 104" w={36} />
      <Limb d="M58 118 L34 188" w={19} />
      <Limb d="M74 118 L92 152 L88 188" w={19} />
      <Limb d="M50 58 L34 96" w={14} />
      <Limb d="M82 56 L132 88" w={15} />
      <Bell x={140} y={146} s={0.84 * bellSize(kg)} kg={kg} />
    </>
  ),
  halo: (kg) => (
    <>
      <circle className="rx-dim" cx={100} cy={92} r={70} fill="none" stroke="currentColor" strokeWidth={16} />
      <Head x={100} y={56} r={22} />
      <Bell x={100} y={130} s={0.96 * bellSize(kg)} rot={180} kg={kg} />
    </>
  ),
  // A dumbbell, a barbell, a machine: the weight itself, on the floor.
  weight: (kg) => {
    const k = kg ?? 10;
    return (
      <>
        <Plate x={100} y={r2(182 - plateR(k))} kg={k} number={kg !== null} />
        <Floor y={184} />
      </>
    );
  },
  // A name nobody mapped: a person, or a bell on the floor. Says nothing about
  // the movement, because nothing is known about it.
  generic: (kg) =>
    kg === null ? (
      <>
        <Head x={100} y={26} r={20} />
        <Limb d="M100 72 V106" w={46} />
        <Limb d="M72 64 L52 122 M128 64 L148 122" w={16} />
        <Limb d="M88 122 L82 188 M112 122 L118 188" w={20} />
      </>
    ) : (
      <>
        <Bell x={100} y={122} s={1.05 * bellSize(kg)} kg={kg} />
        <Floor y={184} />
      </>
    ),
};
