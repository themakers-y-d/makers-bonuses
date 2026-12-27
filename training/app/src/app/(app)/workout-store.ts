"use client";

import type { RaceRun } from "@/lib/race";
import type { RestKind } from "@/lib/stages";
import { type RunState, elapsedOf } from "./WorkoutClock";

// ── The workout in progress, kept on the phone ───────────────────────────────
// Which workout, which stage, since when, and the clock that is running, so a
// reload (iOS drops a tab in the background whenever it likes) lands on the
// same screen at the same second. The sets themselves live in set-store.

// The clock of a stage. handled = the steps of the run already looked at, so a
// minute is logged once, and a set the owner undid is never marked again by it.
export type StageClock = {
  kind: "warmup" | "emom" | "rest";
  key: string; // the stage it belongs to
  from: number; // emom: the minute its first step is. rest: seconds rested before this run
  rest?: RestKind; // which rest of the block this is
  handled: number[];
  run: RunState;
};

export type WorkoutState = {
  date: string;
  dayId: string;
  startedAt: number;
  lastAt: number; // last sign of life, long absences are not workout time
  stage: number;
  open: boolean; // the full screen mode is showing
  cursor: Record<string, number>; // stage key -> place in its order of sets
  clock: StageClock | null;
  // The last set the owner finished in a block: where, when, and the rest it was given.
  // A skip can turn a short rest between two exercises into the one after a round.
  lastSet?: { key: string; slot: number; at: number; rest: RestKind } | null;
  // What was just saved. set 0 = the exercise itself, just skipped.
  saved: { exerciseId: string; set: number; count: number; skipped: boolean } | null;
  endedAt: number | null; // reached the finish stage
  finishedMin: number | null; // closed, with this duration
  before?: number | null; // the stage the owner went to the finish from, the way back
  guess?: number | null; // sets were marked before any start: at least the length the plan says
  asking?: boolean; // the body check, before the first stage
  race?: RaceRun | null; // the block done for time, see lib/race.ts
};

const KEY = "tb-workout-v1";
const REST_KEY = "tb-rest-v1";
const AWAY_MS = 20 * 60000;

let state: WorkoutState | null = null;
let loaded = false;
const listeners = new Set<() => void>();

export function getWorkout(): WorkoutState | null {
  if (!loaded && typeof window !== "undefined") {
    loaded = true;
    try {
      const v = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as WorkoutState | null;
      if (v && typeof v.date === "string" && typeof v.startedAt === "number" && v.cursor) state = v;
    } catch {
      /* private mode, or a broken value */
    }
  }
  return state;
}
export function getNoWorkout(): null {
  return null;
}

export function setWorkout(next: WorkoutState | null) {
  state = next;
  try {
    if (next) window.localStorage.setItem(KEY, JSON.stringify(next));
    else window.localStorage.removeItem(KEY);
  } catch {
    /* private mode: lives as long as the tab */
  }
  listeners.forEach((f) => f());
}

export function patchWorkout(p: Partial<WorkoutState>) {
  const cur = getWorkout();
  if (cur) setWorkout({ ...cur, ...p });
}

export function subscribeWorkout(f: () => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

export function runSeconds(r: RunState): number {
  return r.steps.reduce((n, s) => n + s.seconds, 0);
}

// A sign of life. More than 20 minutes without one, and with no clock running
// through them, were not the workout: they are taken out of its length.
export function touchWorkout(now = Date.now()) {
  const w = getWorkout();
  if (!w || w.finishedMin !== null) return;
  // On the finish screen the length is already set: time there changes nothing.
  if (w.endedAt !== null) {
    patchWorkout({ lastAt: now });
    return;
  }
  let alive = w.lastAt;
  const r = w.clock?.run;
  if (r && !r.pausedAt) {
    const left = runSeconds(r) - elapsedOf(r, w.lastAt);
    if (left > 0) alive = Math.min(now, w.lastAt + left * 1000);
  }
  const away = now - alive;
  patchWorkout({ lastAt: now, ...(away > AWAY_MS ? { startedAt: w.startedAt + away } : {}) });
}

// Back from the finish screen to the workout. A long stay there was not workout.
export function startAfterFinish(w: WorkoutState, now: number): number {
  const away = w.endedAt === null ? 0 : now - w.endedAt;
  return away > AWAY_MS ? w.startedAt + away : w.startedAt;
}

// An EMOM the owner walked away from. A phone locked for a few minutes, or up to 10
// minutes past the end, still counts as done. Later than that nobody knows, so
// the clock goes back to the last sign of them, or to the end of the last minute
// already logged. Returns that moment, or null when there is nothing to hold.
const LEFT_MS = 10 * 60000;
export function leftAt(w: WorkoutState, now: number): number | null {
  const c = w.clock;
  if (!c || c.kind !== "emom" || c.run.pausedAt) return null;
  const start = c.run.startedAt + c.run.pausedTotal;
  const end = start + runSeconds(c.run) * 1000;
  if (now - end <= LEFT_MS) return null;
  const logged = c.run.steps.reduce((n, s, k) => (c.handled.includes(k) ? n + s.seconds : n), 0);
  const at = Math.max(w.lastAt, start + logged * 1000);
  return at < end ? at : null;
}

// ── Their rest, remembered per block ───────────────────────────────────────────
export function savedRest(key: string): number | null {
  try {
    const v = (JSON.parse(window.localStorage.getItem(REST_KEY) ?? "{}") as Record<string, unknown>)[key];
    return typeof v === "number" && v >= 0 && v <= 1200 ? v : null;
  } catch {
    return null;
  }
}
export function rememberRest(key: string, seconds: number) {
  try {
    const all = JSON.parse(window.localStorage.getItem(REST_KEY) ?? "{}") as Record<string, number>;
    window.localStorage.setItem(REST_KEY, JSON.stringify({ ...all, [key]: seconds }));
  } catch {
    /* private mode */
  }
}
