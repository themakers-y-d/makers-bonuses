// ── Race yourself: a block done for time ─────────────────────────────────────
// Pure. A run is a start on the wall clock plus the seconds at the
// end of every round, so a reload, a locked phone or a tab iOS put to sleep
// change nothing. A pause is taken out of the time.

import type { Group } from "./stages.ts";
import type { TrainingTime } from "./training.ts";

export type RaceRun = {
  blockKey: string; // see raceKey()
  rounds: number;
  startedAt: number; // ms
  pausedTotal: number; // ms
  pausedAt: number | null;
  splits: number[]; // seconds from the start, at the end of every round
  // Written when it ends. kept = false: a run from earlier today was as fast or
  // faster, and it stays the time of the day. beat = the slower one it replaced.
  kept?: boolean;
  beat?: number[] | null;
};

// Which race this is: the workout and the exercises of the block, by their keys.
// Not the place of the block in the plan: a plan that moves the block keeps its
// times, and a block with other exercises is another race. "" = not a race.
export function raceKey(dayKey: string, group: Pick<Group, "block"> | null | undefined): string {
  return group?.block?.forTime ? `${dayKey}:${group.block.keys.join("+")}` : "";
}
export const RACE_KEY = /^[a-z0-9-]{1,40}:[a-z0-9-]{1,40}(\+[a-z0-9-]{1,40}){0,9}$/;

export function startRace(blockKey: string, rounds: number, now: number): RaceRun {
  return { blockKey, rounds, startedAt: now, pausedTotal: 0, pausedAt: null, splits: [] };
}
export function raceOver(r: RaceRun): boolean {
  return r.splits.length >= r.rounds;
}
const lastSplit = (r: RaceRun) => r.splits[r.splits.length - 1] ?? 0;

// Seconds. A finished run stands at its last split.
export function raceElapsed(r: RaceRun, now: number): number {
  if (raceOver(r)) return lastSplit(r);
  const ms = (r.pausedAt ?? now) - r.startedAt - r.pausedTotal;
  return Math.max(lastSplit(r), Math.floor(ms / 1000));
}
export function togglePause(r: RaceRun, now: number): RaceRun {
  if (raceOver(r)) return r;
  if (r.pausedAt === null) return { ...r, pausedAt: now };
  return { ...r, pausedAt: null, pausedTotal: r.pausedTotal + Math.max(0, now - r.pausedAt) };
}

// The end of a round. A second tap right after the first is the same tap.
const DOUBLE_TAP_S = 3;
export function endRound(r: RaceRun, now: number): RaceRun {
  const at = raceElapsed(r, now);
  if (raceOver(r) || r.pausedAt !== null || at - lastSplit(r) < DOUBLE_TAP_S) return r;
  return { ...r, splits: [...r.splits, at] };
}
// After the end the clock stood, so it goes on from where it stood: the minutes
// the owner looked at the result are not race time.
export function undoRound(r: RaceRun, now: number): RaceRun {
  const pausedTotal = raceOver(r) ? Math.max(r.pausedTotal, now - r.startedAt - lastSplit(r) * 1000) : r.pausedTotal;
  return { ...r, pausedTotal, splits: r.splits.slice(0, -1), kept: undefined, beat: undefined };
}

// Nobody rests 20 minutes inside a race. The phone was put away, and the time
// says nothing about them any more.
const LEFT_S = 20 * 60;
// Seconds from the start until it counts as left, if no round ends before.
export function raceLeftAt(r: RaceRun): number {
  return lastSplit(r) + LEFT_S;
}
export function raceLeft(r: RaceRun, now: number): boolean {
  return !raceOver(r) && r.pausedAt === null && raceElapsed(r, now) - lastSplit(r) > LEFT_S;
}

// ── Against whom ─────────────────────────────────────────────────────────────
export type PastRun = { date: string; seconds: number; splits: number[] };
export type Rivals = { last: PastRun; best: PastRun };

// Only finished runs of this very block, before today. A run with another
// number of rounds is another block.
export function rivals(times: TrainingTime[], blockKey: string, rounds: number, today: string): Rivals | null {
  const runs = times
    .filter(
      (t) =>
        t.block_key === blockKey &&
        t.session_date < today &&
        Array.isArray(t.splits) &&
        t.splits.length === rounds &&
        t.splits[rounds - 1] === t.seconds,
    )
    .sort((a, b) => (a.session_date < b.session_date ? 1 : -1))
    .map((t): PastRun => ({ date: t.session_date, seconds: t.seconds, splits: t.splits }));
  if (runs.length === 0) return null;
  return { last: runs[0], best: runs.reduce((b, r) => (r.seconds < b.seconds ? r : b)) };
}

// Seconds against one past run at the same round: minus is ahead of it, plus is
// behind. Between rounds it stands at the last round, until the owner passes the moment
// the other run ended this one: from there the owner is behind by at least that much.
// null = nothing to say yet.
export function raceDelta(splits: number[], elapsed: number, past: Pick<PastRun, "splits">): number | null {
  const n = splits.length;
  const atRound = n > 0 ? splits[n - 1] - past.splits[n - 1] : null;
  if (n >= past.splits.length) return atRound;
  const over = elapsed - past.splits[n];
  if (atRound === null) return over > 0 ? over : null;
  return Math.max(atRound, over);
}

export function secondsText(n: number): string {
  if (n < 60) return n === 1 ? "שנייה אחת" : `${n} שניות`;
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")} דקות`;
}
export function deltaText(d: number): string {
  return d === 0 ? "בדיוק אותו זמן" : `${secondsText(Math.abs(d))} ${d < 0 ? "לפני" : "אחרי"}`;
}
