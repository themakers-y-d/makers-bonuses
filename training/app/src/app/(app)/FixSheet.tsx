"use client";

import "../history.css";
import { type TrainingSession, dayLabel, formatDayLong } from "@/lib/training";
import { type FixData, FixSets } from "./history/FixSets";
import { Sheet } from "./parts";

// ── Correcting a past workout without leaving the board ──────────────────────
// The very same correction as in the history.
export function FixSheet({ session, data, onClose }: { session: TrainingSession; data: FixData; onClose: () => void }) {
  const day = data.days.find((d) => d.id === session.day_id);
  return (
    <Sheet world={data.prints.get(session.id)?.strips[0]?.world ?? "neutral"} title={`${day ? `${dayLabel(day)}, ` : ""}${formatDayLong(session.session_date).split(",")[0]}`} onClose={onClose}>
      <div className="hx">
        <FixSets session={session} data={data} onClose={onClose} />
      </div>
    </Sheet>
  );
}
