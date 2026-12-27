"use client";

import type { CSSProperties } from "react";
import type { Ink } from "@/lib/kinds";
import type { SetValue } from "../set-store";

// One tap, one set. The tap area is the whole cell and the painted tile sits
// inside it. When all the sets are done the gaps close and it is one bar.
export function SetCells({
  name,
  values,
  ink,
  optional = null,
  off = false,
  current,
  minuteOf,
  perRow,
  side,
  onToggle,
}: {
  name: string;
  values: SetValue[]; // log.all(exercise)
  ink: Ink;
  optional?: number | null; // the set a lighter day does not ask for
  off?: boolean; // skipped: what is open is not waiting for them
  current?: number; // the set on screen. By default the first open one
  minuteOf?: (set: number) => number; // in an EMOM a cell is its minute
  perRow?: number; // default: one row up to 4, then rows of 3 or 4
  side?: "a" | "b"; // the two sides of a zip
  onToggle: (set: number) => void; // log.toggle(exercise, set)
}) {
  const n = values.length;
  const per = perRow ?? (n <= 4 ? n : n <= 6 ? 3 : 4);
  const now = current ?? values.findIndex((v, k) => !v.done && k + 1 !== optional) + 1;
  const asked = values.filter((_, k) => k + 1 !== optional);
  // Sets that are not all alike say their own numbers.
  const mixed = values.some((v) => v.reps !== values[0].reps || v.weight !== values[0].weight);
  return (
    <div
      className="rx-cells"
      role="group"
      aria-label={`הסטים של ${name}`}
      data-ri={ink}
      data-side={side}
      data-off={off ? "" : undefined}
      data-full={asked.every((v) => v.done) ? "" : undefined}
      style={{ "--rx-cw": `${100 / per}%` } as CSSProperties}
    >
      {values.map((v, k) => {
        const set = k + 1;
        const label = minuteOf ? minuteOf(set) : set;
        const load = `${v.reps ? `, ${v.reps} חזרות` : ""}${v.weight ? `, ${v.weight} ק״ג` : ""}`;
        const said = `${minuteOf ? `דקה ${label}, ` : ""}סט ${set}${load}${set === optional ? ", רשות" : ""}`;
        const small = set === optional && !v.done ? "רשות" : mixed ? [v.reps, v.weight].filter(Boolean).join("×") : "";
        const face = small ? (
          <>
            {label}
            <small>{small}</small>
          </>
        ) : (
          label
        );
        return (
          <button
            key={set}
            type="button"
            className="rx-cell"
            data-next={!off && set === now && !v.done ? "" : undefined}
            data-optional={set === optional ? "" : undefined}
            aria-pressed={v.done}
            aria-label={said}
            onClick={() => onToggle(set)}
          >
            <span>{face}</span>
            <b aria-hidden="true">{face}</b>
          </button>
        );
      })}
    </div>
  );
}
