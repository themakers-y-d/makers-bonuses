"use server";

import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { type HistoryWindow, newestBefore, readWindow } from "./history-data";

// One more year of history, on demand. Read only. `before` is the first day the
// client already holds; the answer ends right before it. An empty stretch (a
// year off) is skipped, so one tap always brings something when it exists.
export async function loadOlderHistory(before: string): Promise<HistoryWindow | null> {
  await requireOwner();
  if (typeof before !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(before)) return null;
  try {
    const db = await createClient();
    const newest = await newestBefore(db, before);
    if (newest === null) return { sessions: [], sets: [], daily: [], times: [], since: before, hasOlder: false };
    return await readWindow(db, newest, true);
  } catch (e) {
    console.error("history: older window failed", e instanceof Error ? e.message : e);
    return null; // the client says it out loud and offers another try
  }
}
