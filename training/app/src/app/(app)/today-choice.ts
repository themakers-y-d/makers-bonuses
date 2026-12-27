"use client";

import { useSyncExternalStore } from "react";

// ── What the owner chose for today only ─────────────────────────────────────────────
// The workout the owner picked, the lighter day, "not now" to the body check, and the
// exercises the owner is done with before their last set. Kept on the phone with the
// date, so tomorrow starts clean without anybody clearing it.

export type TodayChoice = { date: string; lighter: boolean; skipped: boolean; dayId: string | null; off: string[] };
const KEY = "tb-today-v1";
const NONE: TodayChoice = { date: "", lighter: false, skipped: false, dayId: null, off: [] };

let state = NONE;
let loaded = false;
const listeners = new Set<() => void>();

function get(): TodayChoice {
  if (!loaded && typeof window !== "undefined") {
    loaded = true;
    try {
      const v = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as TodayChoice | null;
      if (v && typeof v.date === "string") {
        state = {
          date: v.date,
          lighter: v.lighter === true,
          skipped: v.skipped === true,
          dayId: typeof v.dayId === "string" ? v.dayId : null,
          off: Array.isArray(v.off) ? v.off.filter((id) => typeof id === "string") : [],
        };
      }
    } catch {
      /* private mode, or a broken value */
    }
  }
  return state;
}
function subscribe(f: () => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

export function chooseToday(date: string, patch: Partial<Omit<TodayChoice, "date">>) {
  const cur = get();
  state = { ...(cur.date === date ? cur : NONE), ...patch, date };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* private mode: lives as long as the tab */
  }
  listeners.forEach((f) => f());
}

// Done with these exercises for today, or back to them.
export function setOff(date: string, ids: string[], off: boolean) {
  const cur = get();
  const was = cur.date === date ? cur.off : [];
  chooseToday(date, { off: off ? Array.from(new Set([...was, ...ids])) : was.filter((id) => !ids.includes(id)) });
}

export function useTodayChoice(today: string | null): TodayChoice {
  const v = useSyncExternalStore(subscribe, get, () => NONE);
  return v.date === today ? v : NONE;
}
