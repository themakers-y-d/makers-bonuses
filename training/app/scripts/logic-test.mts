// The rest of the pure logic: blocks and clocks, the race, the picture of an old
// workout, youtube links, technique clips, dates, and the made up history of
// /preview. Also the library, when it is there: every workout must open.

import { existsSync } from "node:fs";
import { type Clip, clipBefore, clipMime } from "../src/lib/clips.ts";
import { doseOf, newHeaviest, setVolume, streakNote, streakOf } from "../src/lib/coach.ts";
import type { Plan, PlanWorkout } from "../src/lib/plan.ts";
import { readPlan } from "../src/lib/plan.ts";
import { dayPlanOf, joinPlan } from "../src/lib/program.ts";
import { RACE_KEY, endRound, raceDelta, raceElapsed, raceKey, raceOver, rivals, startRace, togglePause, undoRound } from "../src/lib/race.ts";
import { sampleLog, sampleProgram } from "../src/lib/sample.ts";
import { plannedSets, readShape, shapeOf } from "../src/lib/session-shape.ts";
import { emomSlot, groupBlocks, stagesOf } from "../src/lib/stages.ts";
import { addDays, exercisesOf, weekStart, youtubeVideo } from "../src/lib/training.ts";
import { doubleTap } from "../src/lib/double-tap.ts";
import { check, did, emptyLog, lift, plan, programOf, readJson, same, workout } from "./test-kit.mts";

// ── Blocks, supersets, EMOM ──────────────────────────────────────────────────
{
  const d = workout("a", [lift("x", { sets: 3 }), lift("y", { sets: 2 }), lift("s", { sets: 4 }), lift("t", { sets: 4 })]);
  d.blocks = [
    { ...d.blocks[0], exercises: ["x", "y"] },
    { title: "EMOM", minutes: 8, format: "כל דקה", exercises: ["s", "t"], clock: { kind: "emom", minutes: 8, stations: ["s", "t"] }, for_time: false },
  ];
  const p = programOf(plan([d]));
  const list = exercisesOf(p.days[0].id, p.exercises);
  const stages = stagesOf(p.days[0].plan, groupBlocks(p.days[0].plan, list));
  same("warm up, every block, finish", stages.map((s) => s.kind), ["warmup", "sets", "emom", "finish"]);
  const sets = stages[1];
  same("a superset goes round by round", sets.kind === "sets" && sets.slots.map((s) => `${s.exercise.key}${s.set}${s.rest}`), ["x1between", "y1after", "x2between", "y2after", "x3null"]);
  const e = stages[2];
  same("an EMOM gives every minute its own set", e.kind === "emom" && [1, 2, 3, 8].map((m) => { const s = emomSlot(e.emom, m); return `${s.exercise.key}${s.set}`; }), ["s1", "t1", "s2", "t4"]);
  const extra = groupBlocks({ ...dayPlanOf(d), blocks: dayPlanOf(d).blocks.slice(0, 1) }, list);
  same("an exercise no block claims is still shown", extra.at(-1)?.exercises.map((x) => x.key), ["s", "t"]);
}

// ── The race ─────────────────────────────────────────────────────────────────
{
  const d = workout("a", [lift("swing"), lift("press")]);
  d.blocks[0].for_time = true;
  const p = programOf(plan([d]));
  const key = raceKey("a", groupBlocks(p.days[0].plan, p.exercises)[0]);
  check("the key of a race is the workout and its exercises", key === "a:swing+press" && RACE_KEY.test(key));
  check("a block that is not for time is not a race", raceKey("a", { block: { ...dayPlanOf(d).blocks[0], forTime: false } }) === "");
  let r = startRace(key, 2, 0);
  r = togglePause(r, 10_000);
  r = togglePause(r, 40_000);
  same("a pause is not race time", raceElapsed(r, 50_000), 20);
  r = endRound(r, 50_000);
  same("a second tap right after is the same tap", endRound(r, 51_000).splits, [20]);
  r = endRound(r, 80_000);
  check("two rounds and it is over", raceOver(r) && raceElapsed(r, 999_000) === 50);
  same("undo goes on from where it stood", raceElapsed(undoRound(r, 200_000), 210_000), 60);
  const time = (date: string, seconds: number, n = 2) => ({ session_id: date, session_date: date, block_key: key, seconds, splits: Array.from({ length: n }, (_, i) => (seconds / n) * (i + 1)) });
  const past = rivals([time("2026-01-01", 60), time("2026-01-05", 80), time("2026-01-06", 30, 3), time("2026-01-10", 10)], key, 2, "2026-01-10");
  same("against the last and the best, same rounds, before today", [past?.last.seconds, past?.best.seconds], [80, 60]);
  same("ahead is minus, behind is plus", [raceDelta([20], 25, { splits: [30, 60] }), raceDelta([40], 45, { splits: [30, 60] }), raceDelta([], 10, { splits: [30, 60] })], [-10, 10, null]);
}

// ── Pictures of old workouts ─────────────────────────────────────────────────
{
  const p = programOf(plan([workout("a", [lift("x"), lift("y", { sets: 2 })])]));
  const shape = shapeOf(p.days[0], p.exercises)!;
  same("the picture holds what was planned", [plannedSets(shape), shape.blocks[0].seats.map((s) => [s.sets, s.reps, s.kg])], [5, [[3, 8, 16], [2, 8, 16]]]);
  check("it survives the database and refuses junk", readShape(JSON.parse(JSON.stringify(shape))) !== null && [null, {}, "x", { v: 1, blocks: [] }, { v: 1, blocks: [{ seats: [{ id: 5 }] }] }].every((x) => readShape(x) === null));
}

// ── Kilos ────────────────────────────────────────────────────────────────────
{
  const base = { name: "לחיצה", target_reps: 5, needs: ["kettlebell"] };
  same("each side counts twice, and so does a pair", [setVolume({ ...base, dose: "3 סטים של 5" }, 5, 10), setVolume({ ...base, dose: "3 סטים של 5 לכל יד" }, 5, 10), setVolume({ ...base, dose: "3 סטים של 5 לכל צד" }, 5, 10), setVolume({ ...base, dose: "3 סטים של 5", needs: ["kettlebell-pair"] }, 5, 10)], [50, 100, 100, 100]);
  same("a hold is only text", doseOf({ dose: "3 סטים של 30 שניות", target_reps: null }).text, "30 שניות");
  const p = programOf(plan([workout("a", [lift("x")])]));
  const log = emptyLog();
  did(log, p, "a", "2026-01-05");
  same("heavier than ever", newHeaviest([{ exercise: p.exercises[0], kg: 20 }], p.exercises, log.sessions, log.sets, "2026-01-07"), [{ name: "תרגיל x", kg: 20, before: 16 }]);
  same("a first time is not a record", newHeaviest([{ exercise: p.exercises[0], kg: 20 }], p.exercises, [], [], "2026-01-07"), []);
  const row = [0, 1, 2, 3, 4, 5].map((i) => ({ date: addDays("2026-01-10", -i), dayId: null, done: 1 }));
  check("a long row of days is mentioned, by the week of this plan", streakOf(row, "2026-01-10") === 6 && streakNote(6, 3) !== null && streakNote(6, 6) === null);
}

// ── Links, clips, dates ──────────────────────────────────────────────────────
{
  const id = "dQw4w9WgXcQ";
  check("youtube: the forms that are taken", [`https://www.youtube.com/watch?v=${id}&t=3`, `https://youtu.be/${id}`, `https://m.youtube.com/shorts/${id}/`].every((u) => youtubeVideo(u)?.id === id));
  check("youtube: the ones that are not", [null, "", "x", `http://youtube.com/watch?v=${id}`, `https://youtube.com.evil.io/watch?v=${id}`, `https://a@youtube.com/watch?v=${id}`, "https://youtube.com/watch?v=short", `javascript:alert(1)//${id}`].every((u) => youtubeVideo(u) === null));
  same("clips: the type of a file", [clipMime({ type: "video/webm;codecs=vp9", name: "" }), clipMime({ type: "", name: "a.MOV" }), clipMime({ type: "image/png", name: "a.mp4" }), clipMime({ type: "", name: "a" })], ["video/webm", "video/quicktime", null, null]);
  const clip = (clip_date: string, movement = "x"): Clip => ({ id: clip_date, exercise_id: null, movement, clip_date, reps: null, weight_kg: null, note: null });
  same("clips: beside the one from about two months before", clipBefore(clip("2026-03-10"), [clip("2025-10-01"), clip("2026-01-05"), clip("2026-03-01"), clip("2026-01-09", "y"), clip("2026-03-10")])?.id, "2026-01-05");
  same("the week opens on Sunday", [weekStart("2026-01-10"), weekStart("2026-01-11"), addDays("2026-02-28", 1), addDays("2026-03-27", 1)], ["2026-01-04", "2026-01-11", "2026-03-01", "2026-03-28"]);
}

// ── A row the plan does not know ─────────────────────────────────────────────
{
  const p = programOf(plan([workout("a", [lift("x")])]));
  const joined = joinPlan(plan([workout("a", [lift("other")])]), p.days, p.exercises);
  check("is still on the screen, with nothing to climb", joined.exercises[0].progress.kind === "none" && joined.exercises[0].name === "תרגיל x");
}

// ── The files in plan/ ───────────────────────────────────────────────────────
{
  const file = readJson("../plan/plan.json");
  const read = readPlan(file);
  same("plan/plan.json passes the shape check", read.problems, []);
  const p = sampleProgram(file as Plan);
  const log = sampleLog(p, "2026-01-14");
  check("the made up history is always the same, in the past, and on this plan", JSON.stringify(log) === JSON.stringify(sampleLog(p, "2026-01-14")) && log.sessions.length > 3 && log.sessions.every((s) => s.session_date < "2026-01-14") && log.sets.every((s) => p.exercises.some((e) => e.id === s.exercise_id)));
}
if (existsSync(new URL("../plan/library.json", import.meta.url))) {
  const { workouts } = readJson("../plan/library.json") as { workouts: PlanWorkout[] };
  const broken: string[] = [];
  for (const w of workouts) {
    const { plan: ok, problems } = readPlan(plan([w], { week_target: 1 }));
    if (!ok) {
      broken.push(`${w.key}: ${problems[0]}`);
      continue;
    }
    const p = programOf(ok);
    const stages = stagesOf(p.days[0].plan, groupBlocks(p.days[0].plan, p.exercises));
    if (stages.length !== w.blocks.length + 2 || w.blocks.filter((b) => b.clock.kind === "emom").length !== stages.filter((s) => s.kind === "emom").length) broken.push(`${w.key}: its blocks do not open`);
    if (stages.some((s) => s.kind === "sets" && s.race !== null && !RACE_KEY.test(raceKey(w.key, s.group)))) broken.push(`${w.key}: its race has no legal key`);
  }
  check(`all ${workouts.length} workouts of the library open in the app`, workouts.length > 0 && broken.length === 0, broken);
}

// ── Two taps ─────────────────────────────────────────────────────────────────
same("a second tap on the same button is ignored, another button is another set", [doubleTap("a", 1000), doubleTap("a", 1300), doubleTap("b", 1400), doubleTap("a", 1500), doubleTap("a", 2100)], [false, true, false, false, false]);
