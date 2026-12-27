"use client";

import { useSyncExternalStore } from "react";
import type { WeekPlan } from "@/lib/week-plan";

// ── A week the owner changed and did not approve yet ────────────────────────────────
// On the phone only, and only for the week it was made for. An approval of that
// week wins over it.

type Draft = { start: string; plan: WeekPlan };
const KEY = "tb-week-draft-v1";

let state: Draft | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function get(): Draft | null {
  if (!loaded && typeof window !== "undefined") {
    loaded = true;
    try {
      const v = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Draft | null;
      if (v && typeof v.start === "string" && Array.isArray(v.plan?.days) && Array.isArray(v.plan.raises)) state = v;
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

export function saveDraft(start: string, plan: WeekPlan | null) {
  get();
  state = plan && { start, plan };
  try {
    if (state) window.localStorage.setItem(KEY, JSON.stringify(state));
    else window.localStorage.removeItem(KEY);
  } catch {
    /* private mode: lives as long as the tab */
  }
  listeners.forEach((f) => f());
}

export function useWeekDraft(start: string): WeekPlan | null {
  const v = useSyncExternalStore(subscribe, get, () => null);
  return v && v.start === start ? v.plan : null;
}
