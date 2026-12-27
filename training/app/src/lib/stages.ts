// ── The stages of one workout ────────────────────────────────────────────────
// Pure: the day's exercises grouped by the plan's blocks, and from the same
// groups the stages the workout mode walks through (warm up, each block, finish).

import type { TrainingExercise } from "./training.ts";
import type { DayPlan, ProgramBlock } from "./program.ts";

// Anything the plan does not claim (a workout without a plan, or a row the plan
// does not know) still gets a group, so a movement is never hidden.
export type Group = { key: string; title: string; block: ProgramBlock | null; exercises: TrainingExercise[] };

export function groupBlocks(plan: DayPlan | null, exercises: TrainingExercise[]): Group[] {
  if (!plan) return exercises.length > 0 ? [{ key: "all", title: "התרגילים", block: null, exercises }] : [];
  const claimed = new Set<string>();
  const out: Group[] = plan.blocks.map((block, i) => {
    const list = block.keys
      .map((k) => exercises.find((e) => e.key === k))
      .filter((e): e is TrainingExercise => !!e);
    list.forEach((e) => claimed.add(e.id));
    return { key: `b${i}`, title: block.title, block, exercises: list };
  });
  const rest = exercises.filter((e) => !claimed.has(e.id));
  if (rest.length > 0) out.push({ key: "rest", title: "עוד", block: null, exercises: rest });
  return out.filter((g) => g.exercises.length > 0);
}

export type Stage =
  | { kind: "warmup"; key: "warm"; title: string; minutes: number }
  | { kind: "emom"; key: string; title: string; minutes: number; group: Group; emom: Emom }
  | { kind: "sets"; key: string; title: string; minutes: number; group: Group; slots: Slot[]; race: number | null } // race = rounds, for a block done for time
  | { kind: "finish"; key: "end"; title: string; minutes: number };

// ── EMOM: which set belongs to which minute ──────────────────────────────────
// Fixed by the minute, not "the first open set": a skipped or undone set keeps
// its own place and is never filled by a later minute.
export type Emom = { minutes: number; stations: TrainingExercise[] };

export function emomSlot(e: Emom, minute: number): { exercise: TrainingExercise; set: number } {
  const n = e.stations.length;
  return { exercise: e.stations[(minute - 1) % n], set: Math.floor((minute - 1) / n) + 1 };
}

// ── Sets with rest: the order they are done in ───────────────────────────────
// A superset alternates its exercises round by round. Without a plan
// each exercise is finished before the next one.
export type RestKind = "between" | "after";
export type Slot = { exercise: TrainingExercise; set: number; rest: RestKind | null }; // null = the last one

type Planned = (e: TrainingExercise) => number;

function slotsOf(g: Group, planned: Planned): Slot[] {
  const out: Slot[] = [];
  if (!g.block) {
    for (const exercise of g.exercises) {
      for (let set = 1; set <= planned(exercise); set += 1) out.push({ exercise, set, rest: "after" });
    }
  } else {
    const rounds = Math.max(...g.exercises.map(planned));
    for (let set = 1; set <= rounds; set += 1) {
      const round = g.exercises.filter((e) => planned(e) >= set);
      round.forEach((exercise, k) => out.push({ exercise, set, rest: k < round.length - 1 ? "between" : "after" }));
    }
  }
  if (out.length > 0) out[out.length - 1] = { ...out[out.length - 1], rest: null };
  return out;
}

const NO_PLAN_REST = 90;

export function restSeconds(g: Group, kind: RestKind): number {
  const r = g.block?.rest;
  if (r) return r[kind];
  if (g.block?.clock?.kind === "rest") return kind === "after" ? g.block.clock.seconds[0] : 0;
  return NO_PLAN_REST;
}

export function restOptions(g: Group): number[] {
  return g.block?.clock?.kind === "rest" ? g.block.clock.seconds : [60, 90, 120];
}

// lighter = the exercises that go one set down today (see light-day.ts). An EMOM
// gets shorter by one full round, so the minutes keep their places.
export function stagesOf(plan: DayPlan | null, groups: Group[], lighter?: ReadonlySet<string>): Stage[] {
  const planned: Planned = (e) => e.sets_count - (lighter?.has(e.id) ? 1 : 0);
  const out: Stage[] = [];
  if (plan) {
    const seconds = plan.warmup.reduce((n, s) => n + s.seconds, 0);
    out.push({ kind: "warmup", key: "warm", title: "חימום", minutes: Math.round(seconds / 60) });
  }
  for (const group of groups) {
    const { key, title, block } = group;
    const minutes = block?.minutes ?? 10;
    const c = block?.clock;
    const stations =
      c?.kind === "emom"
        ? c.stations
            .map((k) => group.exercises.find((e) => e.key === k))
            .filter((e): e is TrainingExercise => !!e)
        : [];
    // A station missing from the DB would shift every minute after it, so such a
    // block falls back to plain sets.
    if (c?.kind === "emom" && stations.length === c.stations.length) {
      out.push({
        kind: "emom", key, title, minutes, group,
        emom: { minutes: c.minutes - (stations.every((e) => lighter?.has(e.id)) ? stations.length : 0), stations },
      });
    } else {
      out.push({ kind: "sets", key, title, minutes, group, slots: slotsOf(group, planned), race: block?.forTime ? Math.max(...group.exercises.map((e) => e.sets_count)) : null });
    }
  }
  out.push({ kind: "finish", key: "end", title: "סיום", minutes: 1 });
  return out;
}
