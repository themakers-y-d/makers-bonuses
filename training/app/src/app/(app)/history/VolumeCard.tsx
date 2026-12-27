"use client";

import { useMemo, useState } from "react";
import { type SessionLog, VOLUME_MIN_WEEKS, type WeekVolume } from "@/lib/progress";
import { type World, lookOf } from "@/lib/kinds";
import { type TrainingExercise, weekStart } from "@/lib/training";
import { WORLD_NAME, count, dayMonth, setsCount } from "./format";

// ── Weekly volume, in sets ───────────────────────────────────────────────────
// Appears once four different weeks have training in them. Before that a bar
// next to nothing says nothing. Inside a bar the colours are what was trained.
const ORDER = Object.keys(WORLD_NAME) as World[];

export function VolumeCard({ exercises, weeks, logs, today }: { exercises: TrainingExercise[]; weeks: WeekVolume[]; logs: SessionLog[]; today: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const parts = useMemo(() => {
    const out = new Map<string, Partial<Record<World, number>>>();
    const worldOf = new Map(exercises.map((e) => [e.id, lookOf(e).world]));
    for (const l of logs) {
      if (l.done === 0 || l.session.session_date > today) continue;
      const week = weekStart(l.session.session_date);
      const mix = out.get(week) ?? {};
      for (const ex of l.exercises) {
        const w = worldOf.get(ex.exerciseId) ?? "neutral";
        mix[w] = (mix[w] ?? 0) + ex.sets.length;
      }
      out.set(week, mix);
    }
    return out;
  }, [exercises, logs, today]);
  if (weeks.filter((w) => w.sets > 0).length < VOLUME_MIN_WEEKS) return null;

  const max = Math.max(...weeks.map((w) => w.sets));
  const current = weeks[weeks.length - 1];
  const sel = weeks.find((w) => w.week === picked) ?? current;
  const mixOf = (week: string) => ORDER.flatMap((world) => ((parts.get(week)?.[world] ?? 0) > 0 ? [{ world, sets: parts.get(week)![world]! }] : []));

  return (
    <section className="hx-sec">
      <h2 className="hx-h rx-cas">סטים בשבוע</h2>
      <div className="hx-vol-read" aria-live="polite">
        <span className="rx-n hx-best">{sel.sets}</span>
        <span className="hx-text">
          {sel === current ? "השבוע, עד עכשיו" : `השבוע של ${dayMonth(sel.week, today)}`}
          {sel.days > 0 ? ` · ${count(sel.days, "יום אימון אחד", "ימי אימון")}` : ""}
        </span>
      </div>
      <div className="hx-bars">
        {weeks.map((w) => (
          <button
            key={w.week}
            type="button"
            aria-pressed={w === sel}
            aria-label={`השבוע של ${dayMonth(w.week, today)}, ${setsCount(w.sets)}`}
            onClick={() => setPicked(w.week)}
          >
            <span style={{ height: w.sets === 0 ? 3 : `${Math.max(6, (w.sets / max) * 100)}%` }}>
              {mixOf(w.week).map((m) => (
                <i key={m.world} data-rw={m.world} style={{ flexGrow: m.sets }} />
              ))}
            </span>
          </button>
        ))}
      </div>
      <div className="hx-bars-axis hx-small">
        <span dir="rtl">{dayMonth(weeks[0].week, today)}</span>
        <span>השבוע</span>
      </div>
      <ul className="hx-mix">
        {mixOf(sel.week).map((m) => (
          <li key={m.world} data-rw={m.world}>
            <i aria-hidden="true" />
            {WORLD_NAME[m.world]} <b>{m.sets}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}
