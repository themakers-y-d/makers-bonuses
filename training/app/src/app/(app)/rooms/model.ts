// ── From the app's data to what a room shows ─────────────────────────────────
// Pure. The log, the memory and the clocks stay in their hooks; a room gets one
// Lift per exercise and draws it.

import type { TrainingExercise } from "@/lib/training";
import { type Group, restSeconds } from "@/lib/stages";
import { stationName } from "@/lib/program";
import { doseOf } from "@/lib/coach";
import { type Ink, type Kind, type World, lookOf, roomInks, roomWorld } from "@/lib/kinds";
import type { SetValue } from "../set-store";

// The part of useSetLog a room reads.
export type LogView = {
  all: (ex: TrainingExercise) => SetValue[];
  optional?: (ex: TrainingExercise, set: number) => boolean; // a lighter day: there, and not asked for
  off?: (ex: TrainingExercise) => boolean; // the rest of it is skipped today
};

export type Dose = { n: string; unit: string };
export type Lift = {
  exercise: TrainingExercise;
  name: string;
  kind: Kind;
  ink: Ink;
  values: SetValue[]; // log.all(exercise)
  optional: number | null; // the set that is not asked for today
  off: boolean; // the rest of it is skipped today
  done: number;
  next: number; // the first open set that is asked for, 0 = none
  kg: number | null; // of the next set, or of the last one
  dose: Dose;
  last: string; // "לפני 6 ימים: 3 × 20 ק״ג, 5 סטים"
  up: StepUp | null; // earned: the next step is one tap away
};
export type StepUp = { reps: string; weight: string; label: string };

export type Sign = { n: string; unit: string; title: string; note: string };
export type Layout = "twins" | "zip" | "stack" | "rows";
export type RoomModel = {
  group: Group;
  world: World;
  layout: Layout;
  sign: Sign;
  lifts: Lift[];
  between: number; // seconds between the two of a superset
  done: number;
  total: number;
};

const FIRST_TIME = "פעם ראשונה";
const COUNT = /^\d+$/;

function numberOf(text: string): number | null {
  const n = Number.parseFloat(text);
  return Number.isFinite(n) ? n : null;
}

export function doseParts(ex: Pick<TrainingExercise, "dose" | "target_reps">, value: SetValue): Dose {
  const { suffix, text } = doseOf(ex);
  const n = value.reps || (ex.target_reps === null ? "" : String(ex.target_reps));
  if (n) return { n, unit: /^אחד/.test(suffix) ? `חזרות, ${suffix}` : suffix || "חזרות" };
  const m = text.match(/^(\d+)\s*(.*)$/); // a hold or a carry: "40 מטר לכל יד"
  return m ? { n: m[1], unit: m[2] } : { n: "", unit: text };
}

function liftOf(
  exercise: TrainingExercise,
  ink: Ink,
  log: LogView,
  last: string | null,
  upOf: (ex: TrainingExercise, lead: SetValue) => StepUp | null,
): Lift {
  const values = log.all(exercise);
  const optional = values.findIndex((_, k) => log.optional?.(exercise, k + 1) ?? false) + 1 || null;
  const off = log.off?.(exercise) ?? false;
  const done = values.filter((v) => v.done).length;
  const next = off ? 0 : values.findIndex((v, k) => !v.done && k + 1 !== optional) + 1;
  const lead = values[(next || values.length) - 1] ?? { reps: "", weight: "", done: false };
  return {
    exercise,
    name: stationName(exercise.name).replace(/, נפח$/, ""),
    kind: lookOf(exercise).kind,
    ink,
    values,
    optional,
    off,
    done,
    next,
    kg: numberOf(lead.weight),
    dose: doseParts(exercise, lead),
    last: off ? (done > 0 ? `היום רק ${done} מתוך ${values.length} סטים` : "דילגת היום") : (last ?? FIRST_TIME),
    up: next ? upOf(exercise, lead) : null,
  };
}

export function askedFor(l: Lift): number {
  return l.off ? l.done : l.values.length - (l.optional ? 1 : 0);
}

// An EMOM whose stations are all in the DB. Otherwise it is plain sets, the same
// way stagesOf() falls back.
function stationsOf({ block, exercises }: Group): TrainingExercise[] | null {
  if (block?.clock?.kind !== "emom") return null;
  const list = block.clock.stations.map((k) => exercises.find((e) => e.key === k));
  return list.every((e): e is TrainingExercise => !!e) ? list : null;
}

function signOf(group: Group, stations: TrainingExercise[] | null, names: string[]): Sign {
  const { block, title, exercises } = group;
  const minutes = block ? `${block.minutes} דקות` : "";
  if (stations && block?.clock?.kind === "emom") {
    const rest = title.replace(/,?\s*EMOM \d+,?\s*/, "");
    return {
      n: String(block.clock.minutes),
      unit: "דקות",
      title: rest || [...new Set(names.map((n) => (n.startsWith("החזקת L") ? "החזקת L" : n.split(" ")[0])))].join(" ו"),
      note: "בכל דקה מתחיל סט חדש",
    };
  }
  if (!block) {
    if (exercises.length === 1) return { n: String(exercises[0].sets_count), unit: "סטים", title, note: "" };
    return { n: String(exercises.length), unit: "תרגילים", title: group.key === "all" ? "לפי הסדר" : title, note: "" };
  }
  const after = restSeconds(group, "after");
  const race = block.forTime;
  const each = race ? "בין סבבים" : exercises.length > 1 ? "אחרי סבב" : "אחרי סט";
  const note = [race && !COUNT.test(title) ? "על זמן" : "", minutes, after ? `${after} ש׳ ${each}` : ""].filter(Boolean).join(", ");
  // A block that is named by its reps ("300") says that number.
  if (race && COUNT.test(title)) return { n: title, unit: "חזרות", title: "על זמן", note };
  const rounds = Math.max(...exercises.map((e) => e.sets_count));
  return { n: String(rounds), unit: exercises.length > 1 ? "סבבים" : "סטים", title, note };
}

export function roomOf(
  group: Group,
  log: LogView,
  lastOf: (ex: TrainingExercise) => string | null = () => null,
  upOf: (ex: TrainingExercise, lead: SetValue) => StepUp | null = () => null,
): RoomModel {
  const stations = stationsOf(group);
  const list = stations ?? group.exercises;
  const inks = roomInks(list.map((e) => lookOf(e).world));
  const lifts = list.map((e, k) => liftOf(e, inks[k], log, lastOf(e), upOf));
  const layout: Layout = stations
    ? stations.length === 2 && lifts[0].values.length === lifts[1].values.length
      ? "zip"
      : "stack"
    : group.block && list.length === 2
      ? "twins"
      : "rows";
  return {
    group,
    world: roomWorld(list.map((e) => lookOf(e).world)),
    layout,
    sign: signOf(group, stations, lifts.map((l) => l.name)),
    lifts,
    between: group.block ? restSeconds(group, "between") : 0,
    done: lifts.reduce((n, l) => n + l.done, 0),
    total: lifts.reduce((n, l) => n + Math.max(askedFor(l), l.done), 0),
  };
}
