// ── The week with Tamir: what was done, and what comes next ──────────────────
// Pure and deterministic, no model behind it. Every line it says rests on a
// number from the log or on a rule of the plan, and carries which one (basis).
// Rules, not opinions: to change what it says, change plan.json.
//
// What it must never do: say that something was skipped. A set that is not
// marked is often just not marked, so the words are "לא סומן".

import {
  type TrainingDaily,
  type TrainingDay,
  type TrainingExercise,
  type TrainingSession,
  type TrainingSet,
  type TrainingTime,
  CHECKIN_FIELDS,
  addDays,
  cycleDays,
  dayLabel,
  exercisesOf,
  fmtKg,
  formatDayLong,
  formatDayShort,
  goalExerciseOf,
  nextGoalKg,
  weekStart,
} from "./training.ts";
import type { Area } from "./plan.ts";
import { stationName } from "./program.ts";
import { type ApprovedRaise, type Clash, type Suggestion, type Trained, AT_MAX, clashOf, cleanRow, exerciseMemory, overMax, perWeek, tagName, trainedSessions } from "./coach.ts";
import { LOW_COUNT, lowAnswers, lowDays } from "./light-day.ts";
import { raceKey } from "./race.ts";
import { type Road, roadOf } from "./road.ts";

// ── The rules, in words, made from the plan ──────────────────────────────────
const RULE_IDS = ["week", "gap", "goal", "reps", "clean", "road", "order", "body"] as const;
export type RuleId = (typeof RULE_IDS)[number];
export function isRule(v: unknown): v is RuleId {
  return RULE_IDS.includes(v as RuleId);
}

const PLAN = "מהתוכנית שלך";
export function ruleText(id: RuleId, days: TrainingDay[], exercises: TrainingExercise[], weekTarget: number): { text: string; source: string } {
  const lift = goalExerciseOf(exercises);
  const at = days.find((d) => d.id === lift?.day_id);
  switch (id) {
    case "week":
      return { text: perWeek(weekTarget).replace(/^-/, ""), source: PLAN };
    case "gap": {
      const rules = new Map(cycleDays(days).flatMap((d) => d.gaps).map((g) => [g.tag, g]));
      return { text: Array.from(rules.values(), (g) => `לפחות ${g.hours} שעות בין שני אימונים עם ${tagName(g.tag)}`).join(". "), source: PLAN };
    }
    case "goal":
      return {
        text: lift?.goal && at ? `${cleanRow(lift.goal.clean)} של ${dayLabel(at)} ${lift.goal.clean === 1 ? "פותח" : "פותחים"} עוד ${fmtKg(lift.goal.stepKg)} ק״ג` : "",
        source: PLAN,
      };
    case "road":
      return { text: lift?.goal && at ? `היעד הוא ${goalText(lift)}, והוא מתקדם רק ב${dayLabel(at)}` : "", source: PLAN };
    case "reps":
      return { text: "קודם עוד חזרה, ורק אחר כך עוד משקל", source: PLAN };
    case "clean":
      return { text: "אחרי כמה אימונים נקיים ברצף עולים במשקל, לכל תרגיל המספר שלו", source: PLAN };
    case "order":
      return { text: "האימונים באים לפי הסבב", source: PLAN };
    case "body":
      return { text: "שתי תשובות נמוכות ומטה: מורידים, לא מבטלים", source: "בדיקת הגוף" };
  }
}
function goalText(lift: TrainingExercise): string {
  return `${fmtKg(lift.goal!.kg)} ק״ג ב${stationName(lift.name)} עד ${dayMonthYear(lift.goal!.by)}`;
}
function dayMonthYear(key: string): string {
  return `${formatDayLong(key).split(", ")[1]} ${key.slice(0, 4)}`;
}
export type PlanLine = { text: string; basis: "log" | RuleId };

export type PlanDay = {
  date: string;
  dayId: string;
  why: string;
  basis: "log" | RuleId;
  // The owner put it there, on this day. It stays there (no rest
  // rule moves it), and only a workout from this day on counts as doing it.
  since?: string;
};
export type PlanRaise = {
  exerciseId: string;
  dayId: string;
  name: string;
  from: number;
  to: number;
  why: string;
  basis: RuleId;
  // Written by the server only. true = this approval moved the target. false =
  // decided that it does not. Missing = not known yet, so undo looks at it too.
  applied?: boolean;
};
// What is stored in training_weeks.plan.
export type WeekPlan = { v: 1; from: string; approvedOn: string; days: PlanDay[]; raises: PlanRaise[] };
export type TrainingWeek = { week_start: string; plan: WeekPlan; accepted_at: string | null };

export type Proposal = {
  weekStart: string;
  from: string; // the first day that is still ahead
  did: PlanLine[];
  days: PlanDay[];
  raises: PlanRaise[];
  // For the lines that depend on what the owner moves or removes.
  facts: {
    trainedDays7: number;
    lowDays7: number;
    doneThisWeek: number;
    weekTarget: number;
    lastDone: Trained | null;
    // The workout of the goal comes every week and not once in a rotation, and why.
    forward: { dayId: string; label: string; goal: string; left: number; weeks: number } | null;
    neglected: { area: string; since: string; dayIds: string[] }[];
    reps: { dayId: string; text: string }[];
  };
};

export type PlanInput = {
  days: TrainingDay[];
  exercises: TrainingExercise[];
  sessions: TrainingSession[];
  sets: TrainingSet[];
  daily: TrainingDaily[];
  times: TrainingTime[];
  today: string;
  weekTarget: number;
};

// ── Small words ──────────────────────────────────────────────────────────────
export function weekday(key: string): string {
  return formatDayLong(key).split(",")[0];
}
export function onDay(key: string): string {
  const d = weekday(key);
  return d === "שבת" ? "בשבת" : `ביום ${d}`;
}
const daysWord = (n: number) => (n === 1 ? "יום אחד" : `${n} ימים`);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
export function gapDays(a: string, b: string): number {
  const [x, y] = [a, b].map((k) => {
    const [yy, m, d] = k.split("-").map(Number);
    return Date.UTC(yy, m - 1, d);
  });
  return Math.round((y - x) / 86400000);
}

// ── Which week is on the table ───────────────────────────────────────────────
// This one, and from Saturday evening the next one.
export const EVENING_HOUR = 18;
export function offeredWeek(today: string, hour: number): string {
  const start = weekStart(today);
  return today === addDays(start, 6) && hour >= EVENING_HOUR ? addDays(start, 7) : start;
}

// The parts of the body, as the plan names them on every exercise.
export const AREA_NAMES: Record<Area, string> = {
  legs: "רגליים",
  hinge: "ירך אחורית",
  push: "דחיפה",
  pull: "משיכה",
  shoulders: "כתפיים",
  arms: "ידיים",
  core: "בטן",
  carry: "נשיאה",
  mobility: "תנועתיות",
  full: "כל הגוף",
};

// How many days in a row fit a week of this many workouts: up to 4 there is a
// day of rest after every one, 5 is two and a rest, 6 is three and a rest.
function daysInARow(weekTarget: number): number {
  return weekTarget <= 4 ? 1 : weekTarget === 5 ? 2 : 3;
}

// ── The proposal ─────────────────────────────────────────────────────────────
export function proposeWeek(input: PlanInput, start: string): Proposal | null {
  const { days, exercises, sessions, sets, daily, today, weekTarget } = input;
  const cycle = cycleDays(days);
  if (cycle.length === 0) return null;
  const trained = trainedSessions(sessions, sets, today);
  const dates = new Set(trained.map((t) => t.date));
  const end = addDays(start, 6);
  const from = start > today ? start : dates.has(today) ? addDays(today, 1) : today;
  if (from > end) return null;

  const since = addDays(start, -7);
  const byId = new Map(days.map((d) => [d.id, d]));
  const inRange = (key: string, a: string, b: string) => key >= a && key <= b;
  const trainedDays7 = Array.from(dates).filter((d) => inRange(d, addDays(today, -6), today)).length;
  const lowDays7 = daily.filter((d) => inRange(d.log_date, addDays(today, -6), today) && lowAnswers(d) >= LOW_COUNT).length;
  const doneThisWeek = Array.from(dates).filter((d) => inRange(d, start, today)).length;

  // What was not marked at all since the week before. Said only when something
  // was marked, otherwise it is a list of everything.
  const recent = new Set(sessions.filter((s) => inRange(s.session_date, since, today)).map((s) => s.id));
  const marked = new Set(sets.filter((s) => s.done && recent.has(s.session_id)).map((s) => s.exercise_id));
  const cycleIds = new Set(cycle.map((d) => d.id));
  const inPlan = exercises.filter((e) => e.active && cycleIds.has(e.day_id));
  const neglected =
    marked.size === 0
      ? []
      : (Object.keys(AREA_NAMES) as Area[])
          .filter((area) => !exercises.some((e) => marked.has(e.id) && e.area === area))
          .map((area) => ({
            area: AREA_NAMES[area],
            since,
            dayIds: Array.from(new Set(inPlan.filter((e) => e.area === area).map((e) => e.day_id))),
          }))
          .filter((n) => n.dayIds.length > 0);

  // How many: the week's number, and one less after a week above it or a tired one.
  const target = trainedDays7 > weekTarget || lowDays7 >= 2 ? Math.max(1, weekTarget - 1) : weekTarget;
  const room = Math.max(0, target - doneThisWeek);

  // Which: the rotation goes on from the last workout, in order. Only the workout
  // of the goal leaves its place: while the date asks for more of it than the
  // rotation gives, it comes once a week, first. A plan with fewer workouts than
  // the week repeats them, each as evenly as it can. A workout that cannot stand
  // on its day (a rest rule) waits for the next one.
  const lastOf = new Map<string, string>();
  for (const t of trained) if (t.dayId && !lastOf.has(t.dayId)) lastOf.set(t.dayId, t.date);
  const lift = goalExerciseOf(exercises);
  const road = roadOf(lift, sessions, sets, today);
  const rotationGives = weekTarget / cycle.length;
  const forward =
    lift && road && road.left > 0 && road.needPerWeek !== null && road.needPerWeek > rotationGives
      ? {
          dayId: lift.day_id,
          label: dayLabel(byId.get(lift.day_id)!),
          goal: goalText(lift),
          left: road.left,
          weeks: Math.max(1, Math.floor(road.daysLeft / 7)),
        }
      : null;
  const mostOfOne = Math.ceil(weekTarget / cycle.length);
  const doneOf = (id: string) => new Set(trained.filter((t) => t.dayId === id && t.date >= start).map((t) => t.date)).size;
  const fill = (inARow: number): PlanDay[] => {
    const plan: PlanDay[] = [];
    const countOf = (id: string) => doneOf(id) + plan.filter((p) => p.dayId === id).length;
    const isOn = (date: string) => dates.has(date) || plan.some((p) => p.date === date);
    const rests = (d: TrainingDay, date: string) =>
      trained.every((t) => !clashOf(d, date, byId.get(t.dayId ?? ""), t.date)) && plan.every((p) => !clashOf(d, date, byId.get(p.dayId), p.date));
    let lastInOrder = trained.find((t) => t.dayId && t.dayId !== forward?.dayId && cycleIds.has(t.dayId))?.dayId ?? null;

    for (let date = from; date <= end && plan.length < room; date = addDays(date, 1)) {
      let row = 0;
      while (row < inARow && isOn(addDays(date, -1 - row))) row += 1;
      if (row >= inARow) continue;
      const at = cycle.findIndex((d) => d.id === lastInOrder) + 1;
      const free = [...cycle.slice(at), ...cycle.slice(0, at)].filter((d) => countOf(d.id) < mostOfOne && rests(d, date));
      const least = Math.min(...free.map((d) => countOf(d.id)));
      const day = free.find((d) => d.id === forward?.dayId && countOf(d.id) === 0) ?? free.find((d) => countOf(d.id) === least);
      if (!day) continue;
      const was = lastOf.get(day.id);
      const reason: Pick<PlanDay, "why" | "basis"> =
        day.id === forward?.dayId
          ? { why: "היעד מתקדם רק באימון הזה", basis: "road" }
          : { why: `הבא בסבב, ${was ? `סומן לאחרונה ב-${formatDayShort(was)}` : "עוד לא סומן ב-90 הימים האחרונים"}`, basis: "order" };
      plan.push({ date, dayId: day.id, ...reason });
      if (day.id !== forward?.dayId) lastInOrder = day.id;
    }
    return plan;
  };

  // Four a week with a day of rest after each do not fit every week: a Saturday
  // workout takes the Sunday after it. So a week that is all ahead may put two
  // days together rather than lose a workout. A week that already began is never
  // squeezed: what was missed is missed.
  let plan = fill(daysInARow(weekTarget));
  for (let k = daysInARow(weekTarget) + 1; from === start && plan.length < room && k < 7; k += 1) {
    const tighter = fill(k);
    if (tighter.length > plan.length) plan = tighter;
  }

  const { raises, reps } = raisesFor(input, plan.map((p) => p.dayId));
  return {
    weekStart: start,
    from,
    did: whatWasDone(input, trained, since, road),
    days: plan,
    raises,
    facts: { trainedDays7, lowDays7, doneThisWeek, weekTarget, lastDone: trained[0] ?? null, forward, neglected, reps },
  };
}

// ── What the log says ────────────────────────────────────────────────────────
function whatWasDone(input: PlanInput, trained: Trained[], since: string, road: Road | null): PlanLine[] {
  const { days, exercises, daily, today } = input;
  const out: PlanLine[] = [];
  const rows = trained.filter((t) => t.date >= since);
  const span = `מ-${formatDayShort(since)} עד היום`;
  if (rows.length === 0) {
    out.push({ text: `${span} לא סומן אף אימון.`, basis: "log" });
  } else {
    const nDays = new Set(rows.map((t) => t.date)).size;
    out.push({
      text: `${span}: ${rows.length === 1 ? "סומן אימון אחד" : `סומנו ${rows.length} אימונים`}, ב-${nDays} מתוך ${gapDays(since, today) + 1} ימים.`,
      basis: "log",
    });
    const done = rows.reduce((n, t) => n + t.done, 0);
    const planned = (id: string | null) => exercisesOf(id, exercises).reduce((k, e) => k + e.sets_count, 0);
    const missing = rows.reduce((n, t) => n + Math.max(0, planned(t.dayId) - t.done), 0);
    out.push({
      text: `${done} סטים סומנו${missing > 0 ? `, ${missing} באותם אימונים לא סומנו` : ", כל מה שתוכנן באותם אימונים"}.`,
      basis: "log",
    });
  }
  const lift = goalExerciseOf(exercises);
  if (road && lift) {
    const kg = fmtKg(road.kg);
    const name = stationName(lift.name);
    out.push({
      text: road.ready
        ? `${name}: ${cleanRow(road.goal.clean)} ב-${kg} ק״ג. אפשר לעלות.`
        : `${name}: ${road.clean} מתוך ${road.goal.clean} אימונים נקיים ב-${kg} ק״ג.`,
      basis: "log",
    });
  }
  for (const [key, [last, before]] of finishedRuns(input)) {
    const title = blockTitle(days, key);
    if (last.session_date < since || title === null) continue;
    const d = before ? last.seconds - before.seconds : null;
    const against =
      d === null
        ? ", הזמן הראשון"
        : d === 0
          ? ", כמו בפעם הקודמת"
          : `, ${Math.abs(d)} שניות ${d < 0 ? "מהר" : "לאט"} יותר מהפעם הקודמת`;
    out.push({ text: `${title}: ${clock(last.seconds)}${against}.`, basis: "log" });
  }
  const answered = daily.filter((d) => d.log_date >= since && d.log_date <= today && CHECKIN_FIELDS.some((f) => d[f.key] != null));
  const low = answered.filter((d) => lowAnswers(d) >= LOW_COUNT).length;
  if (low > 0) {
    out.push({
      text: `איך הגוף: ענית ב-${daysWord(answered.length)}, וב-${low === answered.length ? "כולם" : low} היו שתי תשובות נמוכות או יותר.`,
      basis: "log",
    });
  }
  return out;
}

// Only a block that is still in the plan has a name to be told by.
function blockTitle(days: TrainingDay[], key: string): string | null {
  for (const d of days) for (const block of d.plan?.blocks ?? []) if (raceKey(d.key, { block }) === key) return block.title;
  return null;
}

// Newest first, per block.
function finishedRuns({ times, today }: PlanInput): Map<string, TrainingTime[]> {
  const out = new Map<string, TrainingTime[]>();
  for (const t of [...times].filter((x) => x.session_date <= today).sort((a, b) => (a.session_date < b.session_date ? 1 : -1))) {
    out.set(t.block_key, [...(out.get(t.block_key) ?? []), t]);
  }
  return out;
}

// ── Where to go up ───────────────────────────────────────────────────────────
// The raises the log has earned. The server asks this again before an approval
// moves anything, so what the phone sent is never taken on its word.
export function dueRaises(input: PlanInput, dayIds: string[]): PlanRaise[] {
  return raisesFor(input, dayIds).raises;
}

// Every exercise by its own `progress` in the plan, and the goal lift by the goal.
function raisesFor(input: PlanInput, dayIds: string[]): { raises: PlanRaise[]; reps: { dayId: string; text: string }[] } {
  const { exercises, sessions, sets, daily, today } = input;
  const raises: PlanRaise[] = [];
  const reps: { dayId: string; text: string }[] = [];
  // Tomorrow as "today", so this morning's workout counts too.
  const memory = exerciseMemory(exercises, sessions, sets, addDays(today, 1), [], lowDays(daily));
  for (const dayId of new Set(dayIds)) {
    for (const e of exercisesOf(dayId, exercises)) {
      const name = stationName(e.name);
      const from = e.target_weight_kg === null ? null : Number(e.target_weight_kg);
      const add = (to: number, why: string, basis: RuleId) => {
        if (from !== null && to > from) raises.push({ exerciseId: e.id, dayId, name, from, to, why, basis });
      };
      if (e.goal) {
        if (from === null || !roadOf(e, sessions, sets, today)?.ready) continue;
        const to = nextGoalKg(e.goal, from);
        if (overMax(e, to)) reps.push({ dayId, text: `${name}, ${fmtKg(from)} ק״ג: ${AT_MAX}.` });
        else add(to, `${cleanRow(e.goal.clean)} ב-${fmtKg(from)} ק״ג`, "goal");
        continue;
      }
      const mem = memory.get(e.id);
      if (mem?.atMax) reps.push({ dayId, text: `${name}, ${mem.prefill.weight} ק״ג: ${AT_MAX}.` });
      if (!mem?.stepUp || e.progress.kind === "none") continue;
      const { stepUp: up, prefill: was } = mem;
      const clean = cleanRow(e.progress.clean);
      if (Number(up.weight) > Number(was.weight)) add(Number(up.weight), `${clean} ב-${was.weight} ק״ג`, "clean");
      else if (e.progress.kind === "reps") reps.push({ dayId, text: `${name}: ${clean} ב-${was.reps} חזרות. אפשר לנסות ${up.reps}.` });
      else reps.push({ dayId, text: `${name}: ${clean} ב-${was.reps} חזרות. עכשיו ${up.reps}, באותו משקל.` });
    }
  }
  return { raises, reps };
}

// ── The lines that follow their changes ────────────────────────────────────────
export function planNotes(p: Proposal, chosen: PlanDay[], allDays: TrainingDay[]): PlanLine[] {
  const out: PlanLine[] = [];
  const { trainedDays7, lowDays7, doneThisWeek, weekTarget, lastDone, forward, neglected, reps } = p.facts;
  const list = [...chosen].sort((a, b) => (a.date < b.date ? -1 : 1));
  const spaced = list.every((d, i) => i === 0 || gapDays(list[i - 1].date, d.date) >= 2);

  const load = trainedDays7 > weekTarget ? `היו ${trainedDays7} ימי אימון בשבעת הימים האחרונים. ` : "";
  const already = doneThisWeek > 0 ? `השבוע כבר ${doneThisWeek === 1 ? "היה יום אימון אחד" : `היו ${doneThisWeek} ימי אימון`}. ` : "";
  const so =
    list.length === 0
      ? ", אז מכאן מנוחה עד סוף השבוע"
      : list.length > 1 && spaced
        ? ", אז יש יום מנוחה בין אימון לאימון"
        : "";
  out.push({ text: `${load}${already}התוכנית בנויה ל${perWeek(weekTarget)}${so}.`, basis: "week" });
  const rest = Array.from({ length: 7 }, (_, i) => addDays(p.weekStart, i)).filter(
    (d) => d >= p.from && !list.some((x) => x.date === d),
  );
  if (list.length > 0 && rest.length > 0) {
    out.push({ text: `${rest.length === 1 ? "יום מנוחה" : "ימי מנוחה"}: ${rest.map(weekday).join(", ")}.`, basis: "week" });
  }
  if (forward && list.some((d) => d.dayId === forward.dayId)) {
    const sessionsLeft = forward.left === 1 ? "נשאר אימון נקי אחד" : `נשארו ${forward.left} אימונים נקיים`;
    const weeksLeft = forward.weeks === 1 ? "שבוע אחד" : `${forward.weeks} שבועות`;
    out.push({
      text: `${forward.label} נכנס כל שבוע ולא מחכה לתורו, כי היעד מתקדם רק בו. היעד: ${forward.goal}. ${sessionsLeft}, ו${weeksLeft}.`,
      basis: "road",
    });
  }
  if (lowDays7 >= 2) {
    out.push({ text: `ב-${lowDays7} מהימים האחרונים הגוף היה נמוך, אז השבוע${weekTarget > 1 ? " אימון אחד פחות" : " לאט יותר"}.`, basis: "body" });
  }
  const byId = new Map(allDays.map((d) => [d.id, d]));
  const all = [...(lastDone ? [{ date: lastDone.date, dayId: lastDone.dayId }] : []), ...list];
  const tight = all.flatMap((b, i) => all.slice(0, i).flatMap((a) => {
    const clash = clashOf(byId.get(a.dayId ?? ""), a.date, byId.get(b.dayId ?? ""), b.date);
    return clash ? [{ a, b, clash }] : [];
  }))[0];
  if (tight) {
    out.push({
      text: `${tagName(tight.clash.tag)} ${onDay(tight.a.date)} וגם ${onDay(tight.b.date)}. צריך ${tight.clash.hours} שעות ביניהם, כדאי להזיז אחד.`,
      basis: "gap",
    });
  }
  const label = (id: string) => {
    const d = allDays.find((x) => x.id === id);
    return d ? dayLabel(d) : "";
  };
  for (const n of neglected) {
    const by = list.find((d) => n.dayIds.includes(d.dayId));
    out.push({
      text: `${n.area}: לא סומן אף סט מ-${formatDayShort(n.since)}. ${by ? `נכנס ב${label(by.dayId)}, ${onDay(by.date)}.` : "לא נכנס השבוע."}`,
      basis: "log",
    });
  }
  for (const r of reps) if (list.some((d) => d.dayId === r.dayId)) out.push({ text: r.text, basis: "log" });
  return out;
}

export function usedRules(lines: { basis: "log" | RuleId }[]): RuleId[] {
  return Array.from(new Set(lines.map((l) => l.basis))).filter((b): b is RuleId => b !== "log");
}

// ── Following an approved plan ───────────────────────────────────────────────
// Dates are where the owner meant to train; the order is what counts. A workout that
// was not marked on its day moves to the next day that is possible and pushes
// the ones after it, and what no longer fits this week is left out.
export type Scheduled = PlanDay & { doneOn: string | null; on: string | null };

export function schedule(
  plan: WeekPlan,
  start: string,
  trained: Trained[],
  days: TrainingDay[],
  today: string,
): Scheduled[] {
  const end = addDays(start, 6);
  const byId = new Map(days.map((d) => [d.id, d]));
  // A workout that left the program is off the week too, unless it was done.
  const list = [...plan.days].sort((a, b) => (a.date < b.date ? -1 : 1));
  const lastAny = trained[0]?.date ?? null;
  const used = new Set<Trained>(); // the same workout twice in a week is done twice
  const placed = trained.map((t) => ({ date: t.date, dayId: t.dayId }));
  let cursor = lastAny === today ? addDays(today, 1) : today;
  return list.flatMap((d, i): Scheduled[] => {
    const first = d.since && d.since > plan.from ? d.since : plan.from;
    const did = trained.filter((t) => t.dayId === d.dayId && !used.has(t) && t.date >= first && t.date <= end).pop();
    if (did) {
      used.add(did);
      return [{ ...d, doneOn: did.date, on: did.date }];
    }
    const day = byId.get(d.dayId);
    if (!day?.active) return [];
    // Moved: it also keeps the day of rest that was planned after the last workout.
    const gap = (k: number) => (list[k + 1] ? Math.min(2, Math.max(1, gapDays(list[k].date, list[k + 1].date))) : 1);
    let on = d.date;
    if (on < cursor) {
      on = cursor;
      const keep = i > 0 ? gap(i - 1) : Math.min(2, gap(i));
      if (lastAny && gapDays(lastAny, on) < keep) on = addDays(lastAny, keep);
    }
    while (!d.since && on <= end && placed.some((p) => clashOf(day, on, byId.get(p.dayId ?? ""), p.date))) on = addDays(on, 1);
    if (on > end) return [{ ...d, doneOn: null, on: null }];
    cursor = addDays(on, gap(i));
    placed.push({ date: on, dayId: d.dayId });
    return [{ ...d, doneOn: null, on }];
  });
}

// The board's next workout. Training already today, or no plan: as before.
export function suggestPlanned(
  base: Suggestion | null,
  days: TrainingDay[],
  list: Scheduled[],
  trained: Trained[],
  today: string,
): Suggestion | null {
  if (list.length === 0 || trained.some((t) => t.date === today)) return base;
  const next = list.filter((d) => !d.doneOn && d.on).sort((a, b) => (a.on! < b.on! ? -1 : 1))[0];
  const day = next && days.find((d) => d.id === next.dayId);
  if (!next || !day) {
    return base && list.every((d) => d.doneOn) ? { ...base, reason: "כל האימונים של השבוע נעשו. זה הבא בתור, אם בא לך." } : base;
  }
  if (next.on! > today) return { day, reason: `לפי התוכנית של השבוע היום מנוחה. האימון הבא ${onDay(next.on!)}.` };
  return {
    day,
    reason: next.on === next.date ? "לפי התוכנית של השבוע." : `לפי התוכנית של השבוע. היה מתוכנן ${onDay(next.date)}.`,
  };
}

// The same approval, whatever the server wrote on it since.
export function samePlan(a: WeekPlan, b: WeekPlan): boolean {
  const key = (p: WeekPlan) => JSON.stringify(p.days.map((d) => `${d.date}|${d.dayId}`).sort());
  return key(a) === key(b) && sameRaises(a, b);
}
export function sameRaises(a: WeekPlan, b: WeekPlan): boolean {
  const key = (p: WeekPlan) => JSON.stringify(p.raises.map((r) => `${r.exerciseId}|${Number(r.from)}|${Number(r.to)}`).sort());
  return key(a) === key(b);
}

// ── Changing a week, approved or not ─────────────────────────────────────────
// Always from what stands on the strip: a workout that moved by itself is where
// it moved to, and one that no longer fits is gone.
export function standing(list: Scheduled[]): PlanDay[] {
  const out: PlanDay[] = [];
  for (const { doneOn, on, ...d } of list) {
    const date = doneOn ?? on;
    if (date && !out.some((x) => x.date === date)) out.push({ ...d, date });
  }
  return out;
}
const byDate = (a: PlanDay, b: PlanDay) => (a.date < b.date ? -1 : 1);

// A workout onto a day. If it stood on another day ahead it moves, and whoever
// stood here takes that place. If it did not, it replaces whoever stood here.
// The other days stay where the owner sees them: without `since` a rest rule could push
// one of them off the week behind their back.
// repeats = the plan has fewer workouts than the week, so the same one may stand
// on two days: a pick for an empty day adds it and does not move the other.
export function putDay(list: Scheduled[], day: Pick<TrainingDay, "id">, date: string, since: string, repeats = false): PlanDay[] {
  const open = new Set(list.filter((d) => !d.doneOn && d.on).map((d) => d.on));
  const now = standing(list);
  const here = now.find((d) => d.date === date);
  if (here?.dayId === day.id) return now;
  const from = repeats && !here ? undefined : now.find((d) => d.dayId === day.id && open.has(d.date))?.date;
  const mine = { why: "בחרת בעצמך", basis: "log" as const, since };
  const rest = now.filter((d) => d.date !== date && d.date !== from);
  return [
    ...rest.map((d) => (open.has(d.date) ? { ...d, since: d.since ?? since } : d)),
    { ...mine, date, dayId: day.id },
    ...(from && here ? [{ ...here, ...mine, date: from }] : []),
  ].sort(byDate);
}
export function dropDay(list: Scheduled[], date: string): PlanDay[] {
  return standing(list).filter((d) => d.date !== date);
}

// Another workout that stands too close to this one by a rest rule. The choice
// stays, and this is only said.
export function clashNear(list: Scheduled[], date: string, trained: Trained[], days: TrainingDay[]): Clash | null {
  const byId = new Map(days.map((d) => [d.id, d]));
  const day = byId.get(list.find((d) => d.on === date && !d.doneOn)?.dayId ?? "");
  const others = [
    ...list.filter((d) => d.on && d.on !== date).map((d) => ({ date: d.on!, dayId: d.dayId })),
    ...trained.map((t) => ({ date: t.date, dayId: t.dayId ?? "" })),
  ];
  for (const o of others) {
    const clash = clashOf(day, date, byId.get(o.dayId), o.date);
    if (clash) return { ...clash, date: o.date };
  }
  return null;
}

// Weights that went up with an approved plan. The next set starts from them and
// not from last time's kg.
export function approvedRaises(plans: WeekPlan[]): ApprovedRaise[] {
  return plans.flatMap((p) => p.raises.filter((r) => r.applied !== false).map((r) => ({ exerciseId: r.exerciseId, to: r.to, on: p.approvedOn })));
}
