// ── The road to the goal as plates ─────────────────────────────────────────────────
// Every ring is one step of the ladder, cut in as many arcs as it takes clean
// workouts to close it. `clean` is goalGate(...).clean and `need` is how
// many of them earn a step. The last ring closes
// only when that weight was lifted.
const CX = 195;
const CY = 300;
const CORE = 86;
const f = (n: number) => n.toFixed(2);

function arc(r: number, from: number, to: number): string {
  const at = (a: number) => `${f(CX + r * Math.sin(a))} ${f(CY - r * Math.cos(a))}`;
  return `M${at(from)} A${r} ${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${at(to)}`;
}

export function Road({
  kg,
  clean,
  need,
  ladder,
  hangs = false,
  arrived = false,
}: {
  kg: number;
  clean: number;
  need: number;
  ladder: readonly number[]; // from the lowest step to the goal
  hangs?: boolean; // the weight hangs from a belt, under a bar
  arrived?: boolean;
}) {
  const steps = ladder.slice(1);
  const goal = ladder[ladder.length - 1];
  const ring = Math.min(24, 96 / Math.max(1, steps.length));
  const outer = (step: number) => CORE + step * ring;
  const have = steps.filter((s) => s <= kg && (s < goal || arrived)).length;
  const top = CY - outer(steps.length);
  const slice = (2 * Math.PI) / need;
  const said = kg >= goal ? "" : `, ${clean} מתוך ${need} אימונים נקיים`;
  return (
    <svg className="rx-road" viewBox={hangs ? "0 0 390 490" : `0 ${f(top - 14)} 390 ${f(504 - top)}`} role="img" aria-label={`${kg} ק״ג מתוך ${goal}${said}`}>
      {hangs && (
        <>
          <rect className="rx-road-key" x={-400} y={18} width={1200} height={20} />
          <path className="rx-road-strap" d={`M118 28 L172 ${top + 8} M272 28 L218 ${top + 8}`} />
        </>
      )}
      {steps.map((step, k) => {
        const r = outer(k + 1) - ring / 2 + 1.5;
        const width = ring - 4;
        if (k !== have || kg >= goal) {
          return (
            <circle key={step} className="rx-road-ring" data-on={k < have ? "" : undefined} data-next={k === have ? "" : undefined} cx={CX} cy={CY} r={r} strokeWidth={width} />
          );
        }
        return Array.from({ length: need }, (_, a) => (
          <path
            key={`${step}-${a}`}
            className="rx-road-ring"
            data-next=""
            data-on={a < clean ? "" : undefined}
            strokeWidth={width}
            d={arc(r, a * slice + 0.05, (a + 1) * slice - 0.05)}
          />
        ));
      })}
      <circle className="rx-road-key" cx={CX} cy={CY} r={CORE - 2} />
      <text className="rx-road-kg" x={CX} y={CY + 34} fontSize={kg % 1 ? 72 : 100}>
        {kg}
      </text>
      {steps.map((step, k) => {
        // The label sits at the bottom of the ring, half way round.
        const onColour = k < have || (k === have && kg < goal && clean > (need - 1) / 2);
        const size = Math.min(17, ring * 0.72);
        return (
          <text key={step} className="rx-road-step" data-on={onColour ? "" : undefined} x={CX} y={CY + outer(k + 1) - ring / 2 + 1.5 + size * 0.35} fontSize={size}>
            {step}
          </text>
        );
      })}
    </svg>
  );
}
