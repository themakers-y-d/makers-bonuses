"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { World } from "@/lib/kinds";
import { type RoomModel, Words } from "./rooms";

// ── A section of the workout, closed: one line in the colour of its room ─────
// The same line on the board, on a day ahead, and in the map of the workout. It
// fills from the right with what was marked, like everything else here.
export function SectionLine({
  id,
  world,
  n,
  unit,
  title,
  sub,
  side,
  share = 0,
  now = false,
  open,
  onTap,
}: {
  id?: string;
  world: World;
  n: string;
  unit: string; // what the number counts
  title: string;
  sub: string;
  side?: string; // minutes, or how much was marked
  share?: number; // 0 to 1
  now?: boolean; // the owner is here
  open?: boolean; // set = the line opens in place
  onTap?: () => void;
}) {
  const face: ReactNode = (
    <>
      <span className="sc-n">
        <b className="rx-n" data-len={n.length}>
          {n}
        </b>
        {unit && <small>{unit}</small>}
      </span>
      <span className="sc-text">
        <span className="rx-cas">
          <Words>{title}</Words>
        </span>
        <small>{sub}</small>
      </span>
      {side && <small>{side}</small>}
      {open !== undefined && <ChevronDown size={22} strokeWidth={2.4} aria-hidden />}
    </>
  );
  const inside = (
    <>
      <span className="sc-face">{face}</span>
      {share > 0 && (
        <span className="sc-face" data-full="" aria-hidden="true" style={{ clipPath: `inset(0 0 0 ${100 - share * 100}%)` }}>
          {face}
        </span>
      )}
    </>
  );
  const common = { id, className: "sc", "data-rw": world, "data-now": now ? "" : undefined };
  return onTap ? (
    <button type="button" {...common} aria-expanded={open} aria-current={now ? "step" : undefined} onClick={onTap}>
      {inside}
    </button>
  ) : (
    <div {...common}>{inside}</div>
  );
}

// What the line of a room says.
export function lineOf({ group, world, sign, lifts, done, total }: RoomModel) {
  const minutes = group.block?.minutes;
  const skipped = total === 0 && lifts.some((l) => l.off);
  return {
    world,
    n: sign.n,
    unit: sign.unit,
    title: sign.title,
    sub: lifts.map((l) => l.name).join(", "),
    side: skipped ? "דילגת" : done > 0 ? `${done}/${total}` : minutes ? `${minutes} ד׳` : undefined,
    share: total ? done / total : 0,
  };
}
