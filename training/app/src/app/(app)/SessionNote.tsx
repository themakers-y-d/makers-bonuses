"use client";

import { useState } from "react";
import { enqueueMeta } from "./set-store";

// ── Minutes and a note, of the workout on screen ─────────────────────────────
// null = not touched here, so a field follows what the workout mode saved.
// Leaving a field is not intent: only one that changed is sent, and by itself.
export function SessionNote({
  date,
  dayId,
  minutes,
  notes,
  status,
}: {
  date: string;
  dayId: string;
  minutes: number | null;
  notes: string;
  status: "none" | "saving" | "waiting" | "saved";
}) {
  const [typedMinutes, setMinutes] = useState<string | null>(null);
  const [typedNotes, setNotes] = useState<string | null>(null);
  const saved = String(minutes ?? "");

  return (
    <div className="pt-note">
      <div>
        <input
          className="rx-input"
          value={typedMinutes ?? saved}
          onChange={(e) => setMinutes(e.target.value.replace(/[^\d]/g, "").slice(0, 3))}
          onBlur={() => {
            if (typedMinutes !== null && typedMinutes !== saved && Number(typedMinutes) <= 600) {
              enqueueMeta(date, dayId, { durationMin: typedMinutes === "" ? null : Number(typedMinutes) });
            }
            setMinutes(null);
          }}
          inputMode="numeric"
          placeholder="דקות"
          aria-label="משך האימון בדקות"
        />
        <input
          className="rx-input"
          value={typedNotes ?? notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => {
            if (typedNotes !== null && typedNotes !== notes) enqueueMeta(date, dayId, { notes: typedNotes });
            setNotes(null);
          }}
          maxLength={2000}
          placeholder="הערה על האימון, רשות"
          aria-label="הערה על האימון"
        />
      </div>
      {status !== "none" && (
        <p role="status">
          {status === "saved" ? "נשמר" : status === "waiting" ? "ממתין לקליטה, שמור בטלפון" : "שומר"}
        </p>
      )}
    </div>
  );
}
