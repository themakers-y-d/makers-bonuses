// ── What an exercise looks like, and which colour it wears ───────────────────
// One rule everywhere (board, workout mode, picker, prints): the colour says
// what is being trained, from `area` in the plan. The room takes the colour of
// its first exercise, every exercise takes its own ink. The colours themselves
// are in app/rooms.css under the same names. The drawing comes from the name,
// and only when the equipment in the plan fits it: a dumbbell never gets a
// kettlebell drawn on it.

import type { Area } from "./plan.ts";

export type Train = "pull" | "push" | "swing" | "legs" | "arms" | "abs";
export type World = Train | "neutral"; // neutral = nothing is known about it
export type Ink = World | "plain"; // plain = the same train again inside one room

const WORLD_OF: Record<Area, World> = {
  legs: "legs",
  hinge: "swing",
  push: "push",
  shoulders: "push",
  pull: "pull",
  arms: "arms",
  core: "abs",
  carry: "abs",
  full: "swing",
  mobility: "neutral",
};

export const ALL_KINDS = [
  "beltpull", "pullup", "row", "beltdip", "dips", "press", "press2", "bottomsup", "pushup", "pushupfly", "pushuptight",
  "swing", "swing1", "squat2", "goblet", "curl", "conc", "helicopter", "flow300", "getup", "legraise", "toestobar",
  "pullover", "lsit", "suitcase", "halo", "weight", "generic",
] as const;
export type Kind = (typeof ALL_KINDS)[number];

const BELL = ["kettlebell", "kettlebell-pair"];
// Name to drawing. The first match wins, so the order is part of the rule. A
// drawing with `bell` has a kettlebell in it.
const NAMES: { re: RegExp; kind: Kind; bell: boolean }[] = [
  { re: /זרימת 300/, kind: "flow300", bell: true },
  { re: /^הלו ופולאובר/, kind: "halo", bell: true },
  { re: /^(סווינג, )?קלין/, kind: "press2", bell: true },
  { re: /^מתח (ממושקל|עם משקל)/, kind: "beltpull", bell: false },
  { re: /^(מתח|תלייה$|ירידות ממתח)/, kind: "pullup", bell: false },
  { re: /^מקבילים (ממושקלים|עם משקל)/, kind: "beltdip", bell: false },
  { re: /^החזקת L/, kind: "lsit", bell: false },
  { re: /^מקבילים/, kind: "dips", bell: false },
  { re: /^שכיבות.*נפיצות/, kind: "pushupfly", bell: false },
  { re: /^שכיבות.*צמודים/, kind: "pushuptight", bell: false },
  { re: /^שכיבות סמיכה/, kind: "pushup", bell: false },
  { re: /^סווינג ביד אחת/, kind: "swing1", bell: true },
  { re: /^סווינג/, kind: "swing", bell: true },
  { re: /^לחיצה הפוכה/, kind: "bottomsup", bell: true },
  { re: /^לחיצה כפולה/, kind: "press2", bell: true },
  { re: /^לחיצה (ביד אחת|בחצי כריעה)/, kind: "press", bell: true },
  { re: /^חתירה/, kind: "row", bell: true },
  { re: /^סקוואט קדמי כפול/, kind: "squat2", bell: true },
  { re: /^גובלט/, kind: "goblet", bell: true },
  { re: /פעמון הפוך/, kind: "curl", bell: true },
  { re: /^כפיפת ריכוז/, kind: "conc", bell: true },
  { re: /^הליקופטר/, kind: "helicopter", bell: true },
  { re: /^הלו(?![א-ת])/, kind: "halo", bell: true },
  { re: /^הליכת מזוודה/, kind: "suitcase", bell: true },
  { re: /^גט-אפ/, kind: "getup", bell: true },
  { re: /^הרמות (רגליים|ברכיים) בתלייה/, kind: "legraise", bell: false },
  { re: /^בהונות למוט/, kind: "toestobar", bell: false },
  { re: /^פולאובר/, kind: "pullover", bell: true },
];

export type Look = { kind: Kind; world: World };
export type Looks = { name: string; area: Area | null; needs: string[]; target_weight_kg: number | null };

// Not mapped: a person for body weight, a bell on the floor for a kettlebell,
// and a plate with its number for anything else that has a weight.
export function lookOf(e: Looks): Look {
  const bell = e.needs.some((n) => BELL.includes(n));
  const named = NAMES.find((n) => n.re.test(e.name) && (!n.bell || bell));
  const kind = named?.kind ?? (bell || e.target_weight_kg === null ? "generic" : "weight");
  return { kind, world: e.area ? WORLD_OF[e.area] : "neutral" };
}

const UNKNOWN: Look = { kind: "generic", world: "neutral" };

// For the cards that hold a movement by its name. The program's own row wins
// over an archived one with the same name.
export function lookBook(exercises: (Looks & { active: boolean })[], nameOf: (name: string) => string): (name: string) => Look {
  const book = new Map<string, Look>();
  for (const e of [...exercises].sort((a, b) => Number(a.active) - Number(b.active))) {
    book.set(e.name, lookOf(e));
    book.set(nameOf(e.name), lookOf(e));
  }
  return (name) => book.get(name) ?? UNKNOWN;
}

// The first exercise with a colour decides.
export function roomWorld(worlds: World[]): World {
  return worlds.find((w) => w !== "neutral") ?? "neutral";
}

// One ink per exercise of a room, in order.
export function roomInks(worlds: World[]): Ink[] {
  const used = new Set<World>();
  return worlds.map((w) => {
    if (used.has(w)) return "plain";
    used.add(w);
    return w;
  });
}
