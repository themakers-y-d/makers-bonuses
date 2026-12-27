// ── Training: types and pure date and program math ───────────────────────────
// Pure (no I/O), so the server page and the client board share ONE definition of
// "today", "which days are in the program" and "is the next step open". All dates
// are LOCAL calendar days as 'YYYY-MM-DD' strings, never Date objects across the
// wire, to dodge timezone drift.

import type { Area, Progress } from "./plan.ts";
import type { DayPlan } from "./program.ts";
import type { SessionShape } from "./session-shape.ts";

export type AccentKey = "umbra" | "tide" | "moss" | "clay" | "fathom" | "pulse";

// A row of training_days. `key` is the workout's name in plan.json and never
// changes; active = false is a workout that left the plan and keeps its history.
export type DayRow = {
  id: string;
  key: string;
  name: string;
  focus: string;
  accent: AccentKey;
  sort_order: number; // 1.. in rotation order
  active: boolean;
};

// Two workouts that carry the same tag keep this many hours between them.
export type DayGap = { tag: string; hours: number };

export type TrainingDay = DayRow & {
  plan: DayPlan | null; // null = archived
  gaps: DayGap[];
};

export type ExerciseRow = {
  id: string;
  day_id: string;
  key: string;
  name: string;
  dose: string;
  sets_count: number;
  target_reps: number | null;
  target_weight_kg: number | null; // the weight now. It moves when a raise is earned
  plan_weight_kg: number | null; // the weight plan.json had at the last sync
  weight_set_on: string | null; // the day a new plan changed the weight. The log before it no longer sets it
  cue: string | null;
  sort_order: number;
  active: boolean;
  area: string | null;
  tags: string[] | null;
  needs: string[] | null;
  video_url: string | null;
  video_title: string | null;
  video_channel: string | null;
  cues: string[] | null;
  mistakes: string[] | null;
};

// The one lift the plan aims at a number and a date. On the exercise itself, so
// a plan without a goal has no trace of it anywhere.
export type Goal = {
  kg: number;
  by: string; // 'YYYY-MM-DD'
  stepKg: number;
  clean: number; // clean workouts in a row that earn a step
  startKg: number; // the foot of the ladder: the weight in the plan
  maxPerWeek: number;
};

export type TrainingExercise = Omit<ExerciseRow, "area" | "tags" | "needs"> & {
  area: Area | null;
  tags: string[];
  needs: string[];
  progress: Progress;
  goal: Goal | null;
};

// A video_url never becomes a link or a frame src as is. The DB constraint
// already restricts it to an https youtube watch URL, but the UI re-checks
// rather than trusting a row: the only thing taken from it is an 11 character
// video id, and the embed URL is rebuilt from that id alone (youtubeEmbedUrl).
// Accepted forms: youtube.com/watch?v=ID, youtube.com/shorts/ID, youtu.be/ID
// (https only, www./m. allowed, extra query params like &t= or ?si= ignored).
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(["www.youtube.com", "youtube.com", "m.youtube.com"]);

export type YoutubeVideo = { id: string; vertical: boolean };

export function youtubeVideo(url: string | null | undefined): YoutubeVideo | null {
  if (!url || url.length > 300) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  let id: string | null = null;
  let vertical = false;
  if (u.hostname === "youtu.be") {
    id = u.pathname.slice(1);
  } else if (YOUTUBE_HOSTS.has(u.hostname)) {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else if (u.pathname.startsWith("/shorts/")) {
      id = u.pathname.slice("/shorts/".length).replace(/\/$/, "");
      vertical = true;
    }
  }
  return id && YOUTUBE_ID_RE.test(id) ? { id, vertical } : null;
}

// The in-app player (privacy-enhanced nocookie host, inline on iPhone). The
// only dynamic part is a validated id, so nothing from the DB reaches the src.
export function youtubeEmbedUrl(v: YoutubeVideo): string {
  return `https://www.youtube-nocookie.com/embed/${v.id}?playsinline=1&rel=0&modestbranding=1&autoplay=1`;
}

export type TrainingSession = {
  id: string;
  session_date: string; // 'YYYY-MM-DD'
  day_id: string | null;
  duration_min: number | null;
  notes: string | null;
  // The workout as it stood when it was first logged, see lib/session-shape.ts.
  shape?: SessionShape | null;
};

export type TrainingSet = {
  id: string;
  session_id: string;
  exercise_id: string;
  set_index: number;
  reps: number | null;
  weight_kg: number | null;
  rpe: number | null;
  done: boolean;
};

export type TrainingPr = {
  id: string;
  lift: string;
  weight_kg: number;
  reps: number;
  pr_date: string;
  notes: string | null;
};

// One row per local day: how the body is today. Every answer is optional.
export type TrainingDaily = { log_date: string } & Partial<Record<CheckinKey, number | null>>;

// A finished timed block. splits = seconds from the start of
// the block at the end of every round. session_date comes from the join.
export type TrainingTime = {
  session_id: string;
  session_date: string;
  block_key: string; // see raceKey() in lib/race.ts
  seconds: number;
  splits: number[];
};

// The check in that opens a training day (sleep / soreness /
// stress / motivation, 1..5). Low answers mean one set off every exercise, not
// a cancelled session.
export type CheckinKey = "sleep" | "soreness" | "stress" | "motivation";

export const CHECKIN_FIELDS: { key: CheckinKey; label: string; hint: string }[] = [
  { key: "sleep", label: "שינה", hint: "1 גרועה, 5 מצוינת" },
  { key: "soreness", label: "כאב שרירים", hint: "1 כואב מאוד, 5 נקי" },
  { key: "stress", label: "סטרס", hint: "1 גבוה מאוד, 5 רגוע" },
  { key: "motivation", label: "מוטיבציה", hint: "1 אפס, 5 בוער" },
];

// Design tokens only. Never a raw hex here: the palette is vendored from the
// landing repo and a token change must not require a code change.
export const ACCENT_VAR: Record<AccentKey, string> = {
  umbra: "var(--umbra)",
  tide: "var(--tide)",
  moss: "var(--moss)",
  clay: "var(--clay)",
  fathom: "var(--fathom)",
  pulse: "var(--pulse)",
};

// ── Date math ────────────────────────────────────────────────────────────────

// Local 'YYYY-MM-DD' for a Date (NOT toISOString, which shifts to UTC and can
// roll a late evening entry onto the wrong day).
export function localDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + n);
  return localDateKey(dt);
}

// Sunday start week (Israeli week).
export function weekStart(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return addDays(key, -dt.getDay());
}

const HEB_MONTHS = [
  "ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני",
  "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר",
];
const HEB_WEEKDAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

// "רביעי, 3 בספטמבר" — plain everyday Hebrew, no punctuation tricks.
export function formatDayLong(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return `${HEB_WEEKDAYS[dt.getDay()]}, ${d} ב${HEB_MONTHS[m - 1]}`;
}

export function formatDayShort(key: string): string {
  const [, m, d] = key.split("-").map(Number);
  return `${d}.${m}`;
}

// ── The program and the archive ──────────────────────────────────────────────
// A workout that left plan.json is archived, never deleted: sessions and sets
// still point at it. It is not suggested any more, and lives on in the history.

// "אימון 2" for the program. An archived one has no number of its own.
export function dayLabel(d: Pick<TrainingDay, "active" | "sort_order">): string {
  return d.active ? `אימון ${d.sort_order}` : "מתוכנית קודמת";
}

// The days that make up the rotation, in order.
export function cycleDays(days: TrainingDay[]): TrainingDay[] {
  return days.filter((d) => d.active).sort((a, b) => a.sort_order - b.sort_order);
}

// What one workout of the program has in it today, in order.
export function exercisesOf<T extends Pick<TrainingExercise, "day_id" | "active" | "sort_order">>(dayId: string | null | undefined, exercises: T[]): T[] {
  return exercises.filter((e) => e.active && e.day_id === dayId).sort((a, b) => a.sort_order - b.sort_order);
}

// The lift of the goal, or null for a plan without one.
export function goalExerciseOf(exercises: TrainingExercise[]): TrainingExercise | null {
  return exercises.find((e) => e.active && e.goal !== null) ?? null;
}

// The next weight of the goal lift. The last step stops at the goal.
export function nextGoalKg(goal: Goal, kg: number): number {
  return kg >= goal.kg ? kg : Math.min(goal.kg, kg + goal.stepKg);
}

// "היום", "אתמול", "לפני 4 ימים".
export function daysAgoLabel(from: string, today: string): string {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = today.split("-").map(Number);
  const n = Math.round(
    (new Date(y2, m2 - 1, d2).getTime() - new Date(y1, m1 - 1, d1).getTime()) / 86400000,
  );
  if (n <= 0) return "היום";
  if (n === 1) return "אתמול";
  return `לפני ${n} ימים`;
}

// ── The progression gate ─────────────────────────────────────────────────────
// A session of the goal lift counts as clean when every set logged for it
// is marked done and carried at least the current target weight. The walk runs
// backwards from the most recent session and stops at the first session that
// is not clean, so a weight bump resets the counter by itself (the older
// sessions were lighter and stop qualifying).
export type GoalGate = {
  clean: number; // 0..goal.clean
  ready: boolean;
  lastSessionDate: string | null;
};

export function goalGate(
  exercise: TrainingExercise | null,
  sessions: TrainingSession[],
  sets: TrainingSet[],
  today: string,
): GoalGate {
  if (!exercise?.goal) return { clean: 0, ready: false, lastSessionDate: null };
  const need = exercise.goal.clean;
  const target = exercise.target_weight_kg ?? 0;

  const bySession = new Map<string, TrainingSet[]>();
  for (const s of sets) {
    // Rows that were only typed and never marked say nothing, clean or not: a
    // session with no done set of this lift is not a session of it.
    if (s.exercise_id !== exercise.id || !s.done) continue;
    const arr = bySession.get(s.session_id) ?? [];
    arr.push(s);
    bySession.set(s.session_id, arr);
  }

  const relevant = sessions
    .filter((s) => s.session_date <= today && s.session_date >= (exercise.weight_set_on ?? "") && bySession.has(s.id))
    .sort((a, b) => (a.session_date < b.session_date ? 1 : -1));

  let clean = 0;
  const lastSessionDate: string | null = relevant[0]?.session_date ?? null;
  for (const s of relevant) {
    const rows = bySession.get(s.id) ?? [];
    // A session counts as clean only when EVERY planned set was done at or
    // above target — not merely "the rows that exist are all good". Without the
    // sets_count floor, a single logged set mid-workout reads as a whole clean
    // session and can open the next step before the session is finished.
    const qualifying = rows.filter(
      (r) => r.done && (r.weight_kg ?? 0) >= target,
    ).length;
    const isClean = qualifying >= exercise.sets_count;
    if (!isClean) break;
    clean += 1;
    if (clean >= need) break;
  }

  return { clean, ready: clean >= need, lastSessionDate };
}

// A weight for display: 22.5 stays 22.5, 60 stays 60 (never 60.00).
export function fmtKg(v: number | null | undefined): string {
  if (v === null || v === undefined) return "";
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2)));
}
