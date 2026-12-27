"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";
import type { Ink, World } from "@/lib/kinds";
import { drain, keepTime, rise } from "./motion";

// The room itself, another room, or the whole screen flooded with the ink of one
// exercise.
export type Tone = "room" | { world: World } | { flood: Ink };

export function Face({ tone, children }: { tone: Tone; children: ReactNode }) {
  return tone === "room" || "world" in tone ? (
    <div className="rx-face rx-deep" data-rw={tone === "room" ? undefined : tone.world}>
      {children}
    </div>
  ) : (
    <div className="rx-face rx-flood" data-flood={tone.flood}>
      {children}
    </div>
  );
}

// Time as water. The same content stands in two tones, one behind the other,
// and the front one drains until the back one is all there is. `left` comes from
// the clock that already runs (useWorkoutClock: remaining, whole seconds); the
// motion is linear between the ticks and is only corrected when it drifts.
export function Water({
  left,
  total,
  paused = false,
  wet,
  dry,
  rising = false,
  children,
}: {
  left: number; // seconds
  total: number; // seconds. A new `key` starts a new pour
  paused?: boolean;
  wet: Tone; // now
  dry: Tone; // what comes next
  rising?: boolean; // comes up from below when it mounts
  children: ReactNode;
}) {
  const front = useRef<HTMLDivElement>(null);
  const run = useRef<Animation[]>([]);
  const rises = useRef(rising);

  useLayoutEffect(() => {
    if (!front.current) return;
    const pour = drain(front.current, Math.max(1, total));
    run.current = pour;
    if (rises.current) rise(front.current);
    rises.current = false;
    return () => {
      run.current = [];
      pour.forEach((a) => a.cancel());
    };
  }, [total]);

  useLayoutEffect(() => {
    keepTime(run.current, Math.max(0, total - left) * 1000, paused);
  }, [left, total, paused]);

  return (
    <>
      <Face tone={dry}>{children}</Face>
      <div ref={front} className="rx-wet" aria-hidden="true" inert>
        <div className="rx-wet-in">
          <Face tone={wet}>{children}</Face>
        </div>
      </div>
    </>
  );
}
