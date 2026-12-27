import type { TrainingExercise, TrainingSet } from "@/lib/training";
import { type Ink, type Kind, type World, lookOf, roomInks } from "@/lib/kinds";
import { type SessionShape, readShape } from "@/lib/session-shape";

// ── From a stored workout to its print ───────────────────────────────────────
// Pure, and only from what was kept on the day: the shape of the workout, the
// rows of the sets and the splits of a timed block. Today's plan, today's
// targets and the clock are not read, so a new plan never redraws the past.

export type PrintPlace = { kind: Kind; ink: Ink; kg: number | null; reps: number | null; done: boolean };
export type PrintStrip = { world: World; min: number; places: PrintPlace[]; widths: number[] | null };
export type PrintData = { strips: PrintStrip[]; done: number; total: number; kg: number | null };

export type PrintExercise = Pick<TrainingExercise, "id" | "name" | "area" | "needs" | "target_weight_kg" | "sort_order">;
export type StoredWorkout = {
  shape: SessionShape | null | undefined; // of this session
  sets: Pick<TrainingSet, "exercise_id" | "set_index" | "reps" | "weight_kg" | "done">[]; // of this session
  exercises: PrintExercise[]; // any that its sets may point at
  times?: { block_key: string; splits: number[] }[]; // of this session, see raceKey()
};

type Seat = { id: string; places: number; times: number };
type Section = { min: number; race: string | null; seats: Seat[] };

export function printData({ shape: raw, sets, exercises, times = [] }: StoredWorkout): PrintData {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const rows = new Map<string, StoredWorkout["sets"][number]>();
  const most = new Map<string, number>(); // the highest set logged, when it is over the shape
  for (const s of sets) {
    rows.set(`${s.exercise_id}|${s.set_index}`, s);
    if (s.done) most.set(s.exercise_id, Math.max(most.get(s.exercise_id) ?? 0, s.set_index));
  }

  const shape = readShape(raw);
  const sections: Section[] = (shape?.blocks ?? []).map((b) => ({
    min: b.min,
    race: b.race,
    seats: b.seats.map((x) => ({ id: x.id, places: x.sets, times: x.times || 1 })),
  }));
  // What was done outside the shape, or a workout kept without one: a strip for
  // every exercise, as tall as its sets.
  const seated = new Set(sections.flatMap((s) => s.seats.map((x) => x.id)));
  const loose = [...most.keys()]
    .filter((id) => !seated.has(id))
    .sort((a, b) => (byId.get(a)?.sort_order ?? 0) - (byId.get(b)?.sort_order ?? 0) || (a < b ? -1 : 1));
  for (const id of loose) sections.push({ min: 4 + most.get(id)!, race: null, seats: [{ id, places: most.get(id)!, times: 1 }] });

  let done = 0;
  let total = 0;
  let kg = 0;
  const strips = sections.map(({ min, race, seats }): PrintStrip => {
    const looks = seats.map((x) => {
      const e = byId.get(x.id);
      return e ? lookOf(e) : ({ kind: "generic", world: "neutral" } as const);
    });
    const inks = roomInks(looks.map((l) => l.world));
    const count = seats.map((x) => Math.max(x.places, most.get(x.id) ?? 0));
    const places: PrintPlace[] = [];
    // The order it was done in: round by round, the exercises in turn.
    for (let set = 1; set <= Math.max(...count); set += 1) {
      seats.forEach((x, k) => {
        if (set > count[k]) return;
        const row = rows.get(`${x.id}|${set}`);
        const ok = row?.done ?? false;
        places.push({ kind: looks[k].kind, ink: inks[k], kg: row?.weight_kg ?? null, reps: row?.reps ?? null, done: ok });
        total += 1;
        if (!ok) return;
        done += 1;
        kg += (row?.reps ?? 0) * (row?.weight_kg ?? 0) * x.times;
      });
    }
    // A race: every round is as wide as the time it took. A round of several
    // exercises splits its width between them.
    const splits = race ? times.find((t) => t.block_key === race)?.splits : undefined;
    const per = seats.length;
    const whole = splits && splits.length > 0 && splits.length * per === places.length;
    const widths = whole ? places.map((_, i) => (splits[Math.floor(i / per)] - (splits[Math.floor(i / per) - 1] ?? 0)) / per) : null;
    return { world: looks[0].world, min, places, widths };
  });
  return { strips, done, total, kg: shape && kg > 0 ? Math.round(kg) : null };
}

export const MIN_MINUTES = 7; // a shorter section is still a strip

// Sections as bands of their colours, tall as their minutes: a CSS background.
export function bands(list: { world: World; min: number }[]): string {
  const all = list.reduce((n, s) => n + Math.max(s.min, MIN_MINUTES), 0);
  if (all === 0) return "none";
  const stops = list.map((s, i) => {
    const before = list.slice(0, i).reduce((n, b) => n + Math.max(b.min, MIN_MINUTES), 0);
    const to = before + Math.max(s.min, MIN_MINUTES);
    return `var(--rx-deep-${s.world}) ${((before / all) * 100).toFixed(1)}% ${((to / all) * 100).toFixed(1)}%`;
  });
  return `linear-gradient(${stops.join(", ")})`;
}

// The print from very far away: only its colours. With `done` a section nobody
// touched is left out, because colour says trained.
export function stripes({ strips }: PrintData, only: "all" | "done" = "all"): string {
  return bands(only === "all" ? strips : strips.filter((s) => s.places.some((p) => p.done)));
}
