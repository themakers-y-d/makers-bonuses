"use client";

import { type TrainingDay, type TrainingExercise, dayLabel, daysAgoLabel } from "@/lib/training";
import { type Scheduled, onDay } from "@/lib/week-plan";
import { bandsOf } from "./room-view";
import { Sheet } from "./parts";
import { Words, bands } from "./rooms";

// ── Which workout: one list, one tap ─────────────────────────────────────────
export function DayPicker({
  title,
  cycle,
  exercises,
  activeId,
  suggestedId,
  list,
  lastByDay,
  today,
  onPick,
  onClose,
}: {
  title: string;
  cycle: TrainingDay[];
  exercises: TrainingExercise[];
  activeId: string | null;
  suggestedId: string | null;
  list: Scheduled[]; // where each one stands this week
  lastByDay: Map<string, string>;
  today: string;
  onPick: (day: TrainingDay) => void;
  onClose: () => void;
}) {
  return (
    <Sheet title={title} onClose={onClose}>
      <ol className="pk">
        {cycle.map((d) => {
          const plan = d.plan;
          const last = lastByDay.get(d.id);
          const on = list.find((s) => s.dayId === d.id && s.on && !s.doneOn)?.on;
          const tag = d.id === activeId ? "נבחר" : on ? (on === today ? "היום" : onDay(on)) : d.id === suggestedId ? "הבא בתור" : "";
          return (
            <li key={d.id}>
              <button type="button" aria-pressed={d.id === activeId} onClick={() => onPick(d)}>
                <i style={{ backgroundImage: bands(bandsOf(d, exercises)) }} aria-hidden="true" />
                <span>
                  <small>
                    <b>{dayLabel(d)}</b>
                    {plan ? `, ${plan.minutes} דקות` : ""}
                    {tag && <em>{tag}</em>}
                  </small>
                  <span className="rx-cas">
                    <Words>{d.name}</Words>
                  </span>
                  <small>{last ? `נעשה ${daysAgoLabel(last, today)}` : "עוד לא נעשה"}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </Sheet>
  );
}
