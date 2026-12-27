"use client";

import { memo, useEffect, useLayoutEffect, useRef } from "react";
import type { Ink, Kind } from "@/lib/kinds";
import { SHAPES } from "./shapes";
import { levelY, pourLevel, stopLevel, thud } from "./motion";

const Drawing = memo(function Drawing({ kind, kg }: { kind: Kind; kg: number | null }) {
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true">
      {SHAPES[kind](kg)}
    </svg>
  );
});

// A small one for lists. No number and no level.
export function Glyph({ kind, kg, ink }: { kind: Kind; kg: number | null; ink?: Ink }) {
  return (
    <span className="rx-glyph" data-ri={ink} aria-hidden="true">
      <Drawing kind={kind} kg={kg} />
    </span>
  );
}

// The object of one exercise. The colour inside it is the share of sets done,
// and it answers a tap by its own kg. Give onTap and it is a button.
export function Equipment({
  kind,
  kg,
  ink,
  level,
  label,
  hero,
  id,
  onTap,
}: {
  kind: Kind;
  kg: number | null;
  ink: Ink;
  level: number; // 0..1
  label?: string;
  hero?: boolean; // the one that flies between the board and the workout
  id?: string; // whose object, so the way back finds it
  onTap?: () => void;
}) {
  const box = useRef<HTMLElement | null>(null);
  const win = useRef<HTMLSpanElement>(null);
  const y = levelY(level);
  const shown = useRef(y);

  useLayoutEffect(() => {
    const from = shown.current;
    if (from === y) return;
    shown.current = y;
    pourLevel(win.current, from, y, kg);
    if (y < from) thud(box.current, kg);
  }, [y, kg]);
  useEffect(() => {
    const el = win.current;
    return () => stopLevel(el);
  }, []);

  const inside = (
    <>
      <span className="rx-under">
        <Drawing kind={kind} kg={kg} />
      </span>
      <span ref={win} className="rx-win" style={{ transform: `translateY(${y}%)` }}>
        <span className="rx-in" style={{ transform: `translateY(${-y}%)` }}>
          <Drawing kind={kind} kg={kg} />
        </span>
      </span>
    </>
  );
  const set = (el: HTMLElement | null) => {
    box.current = el;
  };
  if (!onTap) {
    return (
      <div ref={set} className="rx-obj" data-ri={ink} data-hero={hero ? "" : undefined} data-ex={id} aria-hidden="true">
        {inside}
      </div>
    );
  }
  return (
    <button
      ref={set}
      type="button"
      className="rx-obj"
      data-ri={ink}
      data-hero={hero ? "" : undefined}
      data-ex={id}
      aria-label={label}
      onClick={() => {
        if (level >= 1) thud(box.current, kg); // nothing left to mark, still answers
        onTap();
      }}
    >
      {inside}
    </button>
  );
}
