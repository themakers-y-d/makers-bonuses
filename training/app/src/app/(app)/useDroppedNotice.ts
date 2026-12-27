"use client";

import { useEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { type TrainingDay, dayLabel, formatDayShort } from "@/lib/training";
import { type Entry, clearDropped, getDropped, getServerState, getState, subscribe } from "./set-store";

// ── Writes that never reached the server ─────────────────────────────────────
// After 30 days on the phone a write is given up. That is work of theirs that is
// not in the log, so it is said by workout and date, and stays on the screen
// until the owner answers, also after a reload.
function whatOf(e: Entry, days: TrainingDay[]): string {
  if (e.kind === "body") return `איך הגוף ב-${formatDayShort(e.date)}`;
  if (e.kind === "week") return `התוכנית של השבוע של ${formatDayShort(e.date)}`;
  const day = days.find((d) => d.id === e.dayId);
  return `${day ? `${dayLabel(day)}, ${day.name}` : "אימון שכבר לא בתוכנית"}, ${formatDayShort(e.date)}`;
}

export function droppedText(entries: Entry[], days: TrainingDay[]): string {
  const sets = new Map<string, number>();
  for (const e of [...entries].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const what = whatOf(e, days);
    sets.set(what, (sets.get(what) ?? 0) + (e.kind === "set" ? 1 : 0));
  }
  const list = Array.from(sets, ([what, n]) => (n === 0 ? what : `${what} (${n === 1 ? "סט אחד" : `${n} סטים`})`));
  return `חיכו 30 יום לקליטה ולא נשמרו: ${list.join(". ")}. אפשר לסמן שוב בהיסטוריה.`;
}

export function useDroppedNotice(days: TrainingDay[]) {
  const { entries } = useSyncExternalStore(subscribe, getState, getServerState);
  useEffect(() => {
    const lost = getDropped();
    if (lost.length === 0) return;
    toast.error(droppedText(lost, days), {
      id: "dropped",
      duration: Infinity,
      action: { label: "הבנתי", onClick: clearDropped },
      onDismiss: clearDropped,
    });
  }, [entries, days]);
}
