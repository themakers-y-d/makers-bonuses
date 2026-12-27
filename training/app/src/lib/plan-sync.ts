// ── The plan file enters the database ────────────────────────────────────────
// Rows are matched by `key` (docs/PLAN-CONTRACT.md). What changes is decided
// here, pure, and written in one transaction by the store (training_apply_plan
// in the migration). The fingerprint of the file makes the usual page load one
// comparison. A file that fails the shape check never gets this far: the last
// plan that entered stays, and the owner reads one sentence about it.

import { type Plan, readPlan } from "./plan.ts";
import { type Program, joinPlan } from "./program.ts";
import type { DayRow, ExerciseRow } from "./training.ts";

export type SyncDay = Pick<DayRow, "key" | "name" | "focus" | "accent" | "sort_order">;
export type SyncExercise = Pick<
  ExerciseRow,
  "key" | "name" | "dose" | "sets_count" | "target_reps" | "plan_weight_kg" | "area" | "tags" | "needs" | "cue" | "cues" | "mistakes" | "video_url" | "video_title" | "video_channel" | "sort_order"
> & {
  day_key: string;
  // Only for an exercise that is already there: the file's own weight changed,
  // so the weight now becomes the file's. Otherwise the earned one stays.
  set_weight: boolean;
};
export type SyncWrite = { from: string; hash: string; plan: Plan; days: SyncDay[]; exercises: SyncExercise[] };

export type Held = { hash: string; plan: unknown; days: DayRow[]; exercises: ExerciseRow[] };
export type PlanStore = {
  read: () => Promise<Held>;
  // "moved" = another plan entered since the read. Nothing was written.
  apply: (write: SyncWrite) => Promise<"applied" | "already" | "moved">;
};

// The column holds two decimals.
const kg2 = (v: number | null) => (v === null ? null : Math.round(Number(v) * 100) / 100);

export function planWrite(plan: Plan, hash: string, held: Held): SyncWrite {
  const dayId = new Map(held.days.map((d) => [d.key, d.id]));
  const known = new Map(held.exercises.map((e) => [`${e.day_id}/${e.key}`, e]));
  return {
    from: held.hash,
    hash,
    plan,
    days: plan.days.map((d, i) => ({ key: d.key, name: d.name, focus: d.focus, accent: d.accent, sort_order: i + 1 })),
    exercises: plan.days.flatMap((d) =>
      d.exercises.map((e, i): SyncExercise => {
        const was = known.get(`${dayId.get(d.key)}/${e.key}`);
        const weight = kg2(e.weight_kg);
        return {
          day_key: d.key,
          key: e.key,
          name: e.name,
          dose: e.dose,
          sets_count: e.sets,
          target_reps: e.reps,
          plan_weight_kg: weight,
          set_weight: was !== undefined && kg2(was.plan_weight_kg) !== weight,
          area: e.area,
          tags: e.tags,
          needs: e.needs,
          cue: e.cue,
          cues: e.cues,
          mistakes: e.mistakes,
          video_url: e.video?.url ?? null,
          video_title: e.video?.title ?? null,
          video_channel: e.video?.channel ?? null,
          sort_order: i + 1,
        };
      }),
    ),
  };
}

export async function planHash(raw: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(raw)));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const NOTICES = {
  // the file fails the shape check
  broken: "יש טעות בקובץ של התוכנית החדשה, אז מוצגת כאן התוכנית הקודמת. תגידו לתמיר, והוא יתקן.",
  brokenFirst: "יש טעות בקובץ של התוכנית, אז היא עוד לא מוצגת כאן. תגידו לתמיר, והוא יתקן.",
  // the file is fine and the database did not take it
  waiting: "התוכנית החדשה עוד לא נכנסה, אז מוצגת כאן הקודמת. ננסה שוב בפתיחה הבאה.",
  waitingFirst: "התוכנית עוד לא נכנסה לבסיס הנתונים. תגידו לתמיר לבדוק ששני קבצי ה-SQL רצו, עם המייל שאיתו נכנסתם.",
} as const;

export type Loaded = { program: Program | null; notice: string | null; synced: boolean };

const TRIES = 3;

// program null = there is nothing good to show yet. A failed read throws: that
// is a database that does not answer, not a plan problem.
export async function loadProgram(raw: unknown, store: PlanStore): Promise<Loaded> {
  const { plan, problems } = readPlan(raw);
  let held = await store.read();
  if (plan) {
    const hash = await planHash(raw);
    let synced = false;
    try {
      for (let i = 0; i < TRIES && held.hash !== hash; i += 1) {
        const said = await store.apply(planWrite(plan, hash, held));
        synced = synced || said === "applied";
        held = await store.read();
      }
    } catch (e) {
      console.error("plan: the sync failed, the last plan stays", e instanceof Error ? e.message : e);
    }
    if (held.hash === hash) return { program: joinPlan(plan, held.days, held.exercises), notice: null, synced };
  } else {
    console.error(`plan: plan.json is broken, it was not synced:\n${problems.join("\n")}`);
  }
  const last = readPlan(held.plan).plan;
  const program = last ? joinPlan(last, held.days, held.exercises) : null;
  return { program, notice: plan ? (program ? NOTICES.waiting : NOTICES.waitingFirst) : program ? NOTICES.broken : NOTICES.brokenFirst, synced: false };
}
