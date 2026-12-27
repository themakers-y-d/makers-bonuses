// The weekly planner and the next workout: rotation, week_target, gap_rules, the
// goal. Dates in January 2026: Sunday is the 4th, the 11th, the 18th.

import { restBefore, suggestNext, trainedSessions } from "../src/lib/coach.ts";
import type { Plan } from "../src/lib/plan.ts";
import type { Program } from "../src/lib/program.ts";
import { addDays, dayLabel } from "../src/lib/training.ts";
import { type PlanInput, type Proposal, type WeekPlan, gapDays, isRule, planNotes, proposeWeek, putDay, ruleText, schedule, suggestPlanned } from "../src/lib/week-plan.ts";
import { type Log, check, did, emptyLog, lift, plan, programOf, readJson, same, workout } from "./test-kit.mts";

const SUN = "2026-01-04";
const input = (p: Program, log: Log, today: string): PlanInput => ({ days: p.days, exercises: p.exercises, ...log, times: [], today, weekTarget: p.weekTarget });
const keyOf = (p: Program, id: string) => p.days.find((d) => d.id === id)!.key;
const keys = (p: Program, x: Proposal | null) => x?.days.map((d) => keyOf(p, d.dayId)).join("") ?? null;
const letters = "abcdefghijkl".split("");

// ── Every size of plan, every size of week, eight weeks each ─────────────────
let wrong: string[] = [];
let texts = "";
for (let n = 1; n <= 12; n += 1) {
  for (let target = 1; target <= 6; target += 1) {
    const at = `${n} workouts, ${target} a week`;
    const p = programOf(plan(letters.slice(0, n).map((k) => workout(k)), { week_target: target }));
    const log = emptyLog();
    const order: string[] = [];
    for (let w = 0; w < 8; w += 1) {
      const today = addDays(SUN, 7 * w);
      const x = proposeWeek(input(p, log, today), today);
      if (!x || x.days.length !== target) wrong.push(`${at}: week ${w} has ${x?.days.length}`);
      if (JSON.stringify(x) !== JSON.stringify(proposeWeek(input(p, structuredClone(log), today), today))) wrong.push(`${at}: not the same twice`);
      const dates = x!.days.map((d) => d.date);
      if (new Set(dates).size !== dates.length || dates.some((d) => d < today || d > addDays(today, 6))) wrong.push(`${at}: dates ${dates}`);
      if (target <= 3 && dates.some((d, i) => i > 0 && gapDays(dates[i - 1], d) < 2)) wrong.push(`${at}: no rest between ${dates}`);
      texts += [...x!.did, ...planNotes(x!, x!.days, p.days)].map((l) => l.text).join("\n") + x!.days.map((d) => d.why).join("\n");
      for (const d of x!.days) {
        order.push(keyOf(p, d.dayId));
        did(log, p, keyOf(p, d.dayId), d.date);
      }
    }
    // In order, all the way round. A workout is never two ahead of another.
    const count = letters.slice(0, n).map((k) => order.filter((o) => o === k).length);
    if (Math.max(...count) - Math.min(...count) > 1) wrong.push(`${at}: uneven ${count}`);
    if (n >= target && order.some((k, i) => k !== letters[i % n])) wrong.push(`${at}: order ${order.join("")}`);
  }
}
check("1 to 12 workouts, 1 to 6 a week: the right number, in the week, rested, even, in order, repeatable", wrong.length === 0, wrong.slice(0, 5));

{
  const four = programOf(plan([workout("a"), workout("b")], { week_target: 4 }));
  same("a week that began late is not squeezed", proposeWeek(input(four, emptyLog(), "2026-01-07"), SUN)?.days.map((d) => d.date), ["2026-01-07", "2026-01-09"]);
}

// ── The middle of a week ─────────────────────────────────────────────────────
const abc = programOf(plan([workout("a"), workout("b"), workout("c")]));
{
  const log = emptyLog();
  did(log, abc, "a", "2026-01-05");
  const x = proposeWeek(input(abc, log, "2026-01-06"), SUN);
  same("what was done counts, and the rotation goes on after it", [keys(abc, x), x?.days[0].date], ["bc", "2026-01-07"]);
  did(log, abc, "b", "2026-01-06");
  same("after training today the week starts tomorrow", proposeWeek(input(abc, log, "2026-01-06"), SUN)?.from, "2026-01-07");
  same("on the last evening of a trained Saturday there is no week left", (() => { const l = emptyLog(); did(l, abc, "a", "2026-01-10"); return proposeWeek(input(abc, l, "2026-01-10"), SUN); })(), null);
}
{
  const log = emptyLog();
  log.daily.push({ log_date: "2026-01-03", sleep: 1, soreness: 2 }, { log_date: "2026-01-02", stress: 1, motivation: 1 });
  same("two days of a low body take one workout off", proposeWeek(input(abc, log, SUN), SUN)?.days.length, 2);
  const single = programOf(plan([workout("a")], { week_target: 1 }));
  same("but never down to nothing", proposeWeek(input(single, log, SUN), SUN)?.days.length, 1);
}
check("no workouts, no week", proposeWeek({ ...input(abc, emptyLog(), SUN), days: [] }, SUN) === null);

// ── gap_rules ────────────────────────────────────────────────────────────────
const pull = (kg = 16) => lift("pull", { name: "מתח עם משקל", tags: ["heavy-pull"], weight_kg: kg });
const tagged = (hours: number, target: number, over: Partial<Plan> = {}) =>
  programOf(plan([workout("a", [pull()]), workout("b", [pull()]), workout("c"), workout("d")], { gap_rules: [{ tag: "heavy-pull", hours }], week_target: target, ...over }));
wrong = [];
for (const hours of [24, 48, 72, 96, 168]) {
  for (let target = 1; target <= 6; target += 1) {
    const p = tagged(hours, target);
    const log = emptyLog();
    const heavy: string[] = [];
    for (let w = 0; w < 6; w += 1) {
      const today = addDays(SUN, 7 * w);
      for (const d of proposeWeek(input(p, log, today), today)!.days) {
        did(log, p, keyOf(p, d.dayId), d.date);
        if ("ab".includes(keyOf(p, d.dayId))) heavy.push(d.date);
      }
    }
    heavy.sort().forEach((d, i) => {
      if (i > 0 && gapDays(heavy[i - 1], d) * 24 < hours) wrong.push(`${hours}h, ${target} a week: ${heavy[i - 1]} ${d}`);
    });
    if (heavy.length < 2) wrong.push(`${hours}h, ${target}: the tagged workouts were starved`);
  }
}
check("two workouts with the same tag never stand closer than the rule, 24 to 168 hours", wrong.length === 0, wrong.slice(0, 5));
{
  const p = tagged(48, 5);
  const log = emptyLog();
  did(log, p, "a", "2026-01-04");
  const next = suggestNext(p.days, log.sessions, log.sets, "2026-01-05")!;
  check("the next workout skips the one that has to wait, and says why", next.day.key === "c" && !!next.reason?.includes("מתח עם משקל") && next.reason.includes("48"), next.reason);
  same("two days later it is its turn", suggestNext(p.days, log.sessions, log.sets, "2026-01-06")?.day.key, "b");
  same("restBefore names the rule", restBefore(p.days[1], p.days, trainedSessions(log.sessions, log.sets, "2026-01-05"), "2026-01-05"), { tag: "heavy-pull", hours: 48, date: "2026-01-04" });
}
{
  const free = tagged(48, 5, { gap_rules: [] });
  const log = emptyLog();
  did(log, free, "a", "2026-01-04");
  same("without gap_rules the tag means nothing", suggestNext(free.days, log.sessions, log.sets, "2026-01-05")?.day.key, "b");
  check("a rule on a tag no workout carries is harmless", proposeWeek(input(tagged(48, 3, { gap_rules: [{ tag: "neck", hours: 72 }] }), emptyLog(), SUN), SUN)?.days.length === 3);
}
{
  const only = programOf(plan([workout("a", [pull()])], { gap_rules: [{ tag: "heavy-pull", hours: 72 }], week_target: 6 }));
  const x = proposeWeek(input(only, emptyLog(), SUN), SUN)!;
  same("one tagged workout and six a week: as many as the rule lets, and it does not hang", x.days.map((d) => d.date), ["2026-01-04", "2026-01-07", "2026-01-10"]);
}

// ── The goal ─────────────────────────────────────────────────────────────────
const goal = { exercise: "c/pull", goal_kg: 40, by: "2026-03-15", step_kg: 4, clean_sessions: 3 };
const five = letters.slice(0, 5).map((k) => workout(k, k === "c" ? [pull()] : [lift("squat")]));
{
  const p = programOf(plan(five, { goal, week_target: 3 }));
  const x = proposeWeek(input(p, emptyLog(), SUN), SUN)!;
  check("a goal that needs more than the rotation gives comes first, every week", keyOf(p, x.days[0].dayId) === "c" && x.facts.forward !== null);
  check("and the reason is the goal", x.days[0].basis === "road" && planNotes(x, x.days, p.days).some((l) => l.basis === "road" && l.text.includes("40 ק״ג")));
  const q = programOf(plan(five, { week_target: 3 }));
  const y = proposeWeek(input(q, emptyLog(), SUN), SUN)!;
  const said = JSON.stringify([y, planNotes(y, y.days, q.days)]);
  check("goal null: plain rotation, no word about a goal", keys(q, y) === "abc" && y.facts.forward === null && !/יעד|road/.test(said.replace(/"forward":null/, "")), said);
  check("goal null: the goal rules have no text", ruleText("goal", q.days, q.exercises, 3).text === "" && ruleText("road", q.days, q.exercises, 3).text === "");
  const far = programOf(plan(five, { goal: { ...goal, by: "2029-01-01" }, week_target: 3 }));
  same("a goal with plenty of time waits for its turn", keys(far, proposeWeek(input(far, emptyLog(), SUN), SUN)), "abc");
  const late = programOf(plan(five, { goal: { ...goal, by: "2025-12-01" }, week_target: 3 }));
  check("a goal whose date passed does not break the week", proposeWeek(input(late, emptyLog(), SUN), SUN)?.days.length === 3);
}

// ── An approved week that life moved ─────────────────────────────────────────
{
  const x = proposeWeek(input(abc, emptyLog(), SUN), SUN)!;
  const approved: WeekPlan = { v: 1, from: x.from, approvedOn: SUN, days: x.days, raises: [] };
  const log = emptyLog();
  const on = (today: string) => schedule(approved, SUN, trainedSessions(log.sessions, log.sets, today), abc.days, today);
  same("the approved days", x.days.map((d) => d.date), ["2026-01-04", "2026-01-06", "2026-01-08"]);
  same("a missed day pushes the ones after it and keeps the rest between them", on("2026-01-05").map((d) => d.on), ["2026-01-05", "2026-01-07", "2026-01-09"]);
  same("what no longer fits is left out of the week", on("2026-01-10").map((d) => d.on), ["2026-01-10", null, null]);
  did(log, abc, "a", "2026-01-05");
  same("done on another day is done", on("2026-01-06").map((d) => d.doneOn), ["2026-01-05", null, null]);
  const board = (today: string) => suggestPlanned(null, abc.days, on(today), trainedSessions(log.sessions, log.sets, today), today);
  same("the board follows the plan", [board("2026-01-06")?.day.key, board("2026-01-06")?.reason], ["b", "לפי התוכנית של השבוע."]);
  const resting = structuredClone(log);
  did(resting, abc, "b", "2026-01-06");
  const seventh = trainedSessions(resting.sessions, resting.sets, "2026-01-07");
  const next = suggestPlanned(null, abc.days, schedule(approved, SUN, seventh, abc.days, "2026-01-07"), seventh, "2026-01-07");
  check("and says when today is rest", next?.day.key === "c" && next.reason!.includes("מנוחה"), next?.reason);
  const without = abc.days.map((d) => (d.key === "c" ? { ...d, active: false, plan: null } : d));
  same("a workout that left the program leaves the week", schedule(approved, SUN, [], without, SUN).map((d) => d.dayId), x.days.slice(0, 2).map((d) => d.dayId));
  const put = putDay(on("2026-01-06"), abc.days[2], "2026-01-06", "2026-01-06");
  same("a workout put on another day changes places with it", put.map((d) => [d.date, keyOf(abc, d.dayId)]), [["2026-01-05", "a"], ["2026-01-06", "c"], [on("2026-01-06")[2].on, "b"]]);
}

// ── Words ────────────────────────────────────────────────────────────────────
{
  const p = programOf(plan([workout("a", [pull()]), ...five.slice(1)], { goal, gap_rules: [{ tag: "heavy-pull", hours: 48 }, { tag: "my-own-tag", hours: 24 }], week_target: 1 }));
  const rules = (["week", "gap", "goal", "reps", "clean", "road", "order", "body"] as const).map((id) => {
    const r = ruleText(id, p.days, p.exercises, p.weekTarget);
    return `${r.text} | ${r.source}`;
  });
  check("the rules read the plan: numbers of this owner and no name of anybody", rules[0].startsWith("אימון אחד בשבוע") && rules[2].startsWith("3 אימונים נקיים") && rules[1].includes("48 שעות") && !/[A-Za-z]/.test(rules.join()), rules);
  check("isRule knows them", isRule("gap") && !isRule("log"));
  check("no line of eight weeks holds undefined, NaN or null", !/undefined|NaN|null/.test(texts));
  check("the label of a workout is its place in the rotation", dayLabel(p.days[1]) === "אימון 2" && dayLabel({ active: false, sort_order: 2 }) === "מתוכנית קודמת");
}
{
  const p = programOf(readJson("../plan/plan.json") as Plan);
  check("plan/plan.json itself gets a week", proposeWeek(input(p, emptyLog(), SUN), SUN)?.days.length === p.weekTarget);
}
