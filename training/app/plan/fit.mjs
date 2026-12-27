// The plan against the person it was built for: equipment, the weights at home,
// what hurts, time, and balance over the week. Pure, no files. The command that
// runs it is scripts/plan-check.mjs. Contract: docs/PLAN-CONTRACT.md.
import { EQUIPMENT, checkWorkout } from "./shape.mjs";

const LEVELS = ["beginner", "returning", "trained"];
const GROUPS = {
  legs: ["legs", "hinge", "full"],
  push: ["push", "shoulders", "full"],
  pull: ["pull"],
  core: ["core", "carry", "full"],
};
// The most hard sets a week. Lower on purpose for the first weeks: legs count squats and hinges together.
const TOP = { fresh: { legs: 18, push: 14, pull: 14, core: 18 }, trained: { legs: 30, push: 30, pull: 30, core: 30 } };
const REP_SECONDS = 2.5;
const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
// Something that already happened. A day of slack, because the owner's clock may be ahead of UTC.
const isPast = (v) => isDate(v) && Date.parse(v) <= Date.now() + 864e5;
const list = (v) => (Array.isArray(v) ? v : []);
const bankKey = (key) => String(key).replace(/(-b)+$/, "");
const twoSides = (dose) => /לכל (יד|צד|רגל|כיוון)/.test(dose ?? "");

/** The heaviest first weight that makes sense for this level. null = nothing to say. */
export function topKg(e, profile) {
  const said = profile.lifts?.[bankKey(e.key)];
  if (typeof said === "number") return said;
  if (!e.start_kg) return null;
  if (profile.level === "trained") return e.start_kg.strong * 2;
  // A beginner under a barbell starts lower. One bell at home is one bell: there the strong start is the ceiling.
  return profile.level === "beginner" && list(e.needs).includes("barbell") ? e.start_kg.medium : e.start_kg.strong;
}

// Words that give away what a hand written warm up step loads.
const WARM_WORDS = [
  [/סווינג|הנפ[הו]|swing/i, ["ballistic", "spine-load", "swing"]], [/קפיצ|ג׳אמפ|דלגית|jump/i, ["jump", "ballistic"]], [/סקוואט|כפיפ(ת|ות) ברכי|squat/i, ["deep-knee"]], [/לאנג|מכרע|lunge/i, ["deep-knee", "single-leg"]],
  [/תלייה|תלוי|מתח(?![א-ת])|\bhangs?\b|pull.?up/i, ["hang", "overhead"]], [/מקבילים|\bdips?\b/i, ["shoulder-end-range"]], [/מעל הראש|לחיצת כתפ|גט.?אפ|overhead/i, ["overhead"]],
  [/דדליפט|deadlift/i, ["spine-load"]], [/שכיבות סמיכה|פלאנק|על שש|הליכות ידיים|plank/i, ["wrist-load", "floor"]], [/הלו|halo/i, ["neck"]],
];

/** Tags and equipment of one written warm up step: from the bank when it is ours, from its words when it is not. */
function stepLoad(step, library) {
  for (const w of Object.values(library.warmups)) {
    const ours = w.steps.find((s) => s.name === step.name && s.detail === step.detail);
    if (ours) return ours;
  }
  const text = `${step.name} ${step.detail ?? ""}`;
  // "על קיר" is the easy version of a push up, and "מכיסא" of a squat
  const tags = WARM_WORDS.flatMap(([re, t]) => (re.test(text) ? t : []));
  return { tags: /קיר/.test(text) ? tags.filter((t) => t !== "floor" && t !== "wrist-load") : tags, needs: [], guessed: true };
}

/** Why a warm up step is not for this person. "" = it is fine. */
export function stepWhyNot(load, profile) {
  const missing = load.needs.find((n) => !profile.equipment.includes(n) && !(n === "kettlebell" && profile.equipment.includes("kettlebell-pair")));
  if (missing) return `needs ${missing}`;
  for (const p of profile.pain) for (const t of p.avoid) if (load.tags.includes(t)) return `${t}, kept out because of ${p.where}`;
  const knows = list(profile.knows);
  if (profile.level !== "trained" && load.tags.includes("swing") && !knows.includes("swing") && !knows.includes("swing-1")) return "a swing, and they did not say they know it";
  if (profile.level !== "trained" && load.tags.includes("heavy-pull") && !knows.includes("pullup-weighted")) return "a weighted pull up, and they did not say they know it";
  if (profile.level !== "trained" && load.tags.includes("jump") && !knows.includes("jump")) return "a jump, and they did not say they know it";
  return "";
}

function workSeconds(e) {
  const sides = twoSides(e.dose) ? 2 : 1;
  if (e.reps !== null) return e.reps * REP_SECONDS * sides;
  const said = /(\d+) שניות/.exec(e.dose ?? "");
  return (said ? Number(said[1]) : 30) * sides;
}

/** Is there enough time for what is written? @returns {string[]} */
export function checkTime(day) {
  const out = [];
  const byKey = new Map(day.exercises.map((e) => [e.key, e]));
  for (const b of day.blocks) {
    const ex = b.exercises.map((k) => byKey.get(k)).filter(Boolean);
    if (b.clock.kind === "emom") {
      for (const e of ex) if (workSeconds(e) > 52) out.push(`${day.name}, ${e.name}: about ${Math.round(workSeconds(e))} seconds of work inside one minute. Fewer reps`);
      continue;
    }
    const rounds = Math.max(...ex.map((e) => e.sets));
    const need = ex.reduce((n, e) => n + e.sets * workSeconds(e), 0) + rounds * (ex.length - 1) * b.rest.between + (rounds - 1) * b.rest.after;
    if (need > b.minutes * 60 * 1.15) out.push(`${day.name}, ${b.title}: written as ${b.minutes} minutes, takes about ${Math.ceil(need / 60)}`);
  }
  const total = Math.round(day.warmup.reduce((n, s) => n + s.seconds, 0) / 60) + day.blocks.reduce((n, b) => n + b.minutes, 0);
  if (total > day.minutes) out.push(`${day.name}: the parts add up to ${total} minutes, the workout says ${day.minutes}`);
  return out;
}

/** @returns {string[]} */
export function checkProfile(p) {
  const out = [];
  const say = (l) => out.push(`profile: ${l}`);
  if (typeof p !== "object" || p === null || Array.isArray(p)) return ["profile: not an object"];
  if (p.v !== 1) say("v must be 1");
  if (!LEVELS.includes(p.level)) say(`level must be one of ${LEVELS.join(", ")}`);
  if (!Number.isInteger(p.minutes) || p.minutes < 10 || p.minutes > 120) say("minutes must be 10..120");
  if (!Number.isInteger(p.days_week) || p.days_week < 1 || p.days_week > 6) say("days_week must be 1..6");
  if (!Array.isArray(p.equipment) || p.equipment.some((e) => !EQUIPMENT.includes(e))) say(`equipment must be a list from: ${EQUIPMENT.join(", ")}`);
  for (const kind of ["kettlebell", "dumbbells"]) {
    const w = p.weights_kg?.[kind];
    if (list(p.equipment).includes(kind) && (!Array.isArray(w) || !w.length || w.some((n) => typeof n !== "number" || !(n > 0)))) say(`weights_kg.${kind} must list the weights the owner has, a pair twice: [16, 16]`);
  }
  if (typeof p.doctor?.flag !== "boolean") say("doctor.flag must be true or false, from the safety questions");
  if (p.doctor?.cleared_on !== undefined && p.doctor.cleared_on !== null && !isPast(p.doctor.cleared_on)) say("doctor.cleared_on must be the date the doctor said yes, 2026-12-27, and not a day that has not come. Anything else is not an approval");
  if (p.lifts !== undefined && (typeof p.lifts !== "object" || p.lifts === null || Object.values(p.lifts).some((n) => typeof n !== "number" || !(n > 0)))) say('lifts must be exercise keys with the kg they really lift, { "back-squat": 80 }');
  if (!Array.isArray(p.pain)) say("pain must be a list, [] when nothing hurts");
  for (const x of list(p.pain)) {
    if (!x?.where || !Number.isInteger(x.score) || x.score < 0 || x.score > 10) say("every pain needs where and a score 0..10");
    else if (!Array.isArray(x.avoid) || (!x.avoid.length && !String(x.why_none ?? "").trim())) say(`${x.where}: avoid must list the movement tags to keep out, or why_none must say why nothing is kept out`);
  }
  if (!isPast(p.confirmed_on)) say("confirmed_on is missing: the owner has not said yes to the summary");
  return out;
}

/** The plan against the person. Both already have a good shape. */
export function checkFit(plan, profile, library) {
  const out = [];
  const notes = [];
  const have = new Set(profile.equipment);
  const avoid = new Map();
  for (const x of profile.pain) for (const t of x.avoid) avoid.set(t, x.where);
  for (const t of avoid.keys()) if (!library.tags[t]) out.push(`profile: ${t} is not a movement tag. The list is in plan/library.json, tags`);
  const refuse = new Set(list(profile.refuse));
  const knows = new Set(list(profile.knows));
  const fresh = profile.level !== "trained";

  if (profile.doctor.flag && !profile.doctor.cleared_on) out.push("a safety question got a yes and there is no doctor's OK (doctor.cleared_on). No program until there is");
  for (const x of profile.pain) if (x.score >= 7) out.push(`${x.where}: pain ${x.score} of 10 is not for a training program. A professional first`);
  if (plan.week_target > profile.days_week) out.push(`the plan asks for ${plan.week_target} workouts a week, the owner said ${profile.days_week}`);

  const weekly = { legs: 0, push: 0, pull: 0, core: 0 };
  for (const day of plan.days) {
    if (day.minutes > profile.minutes) out.push(`${day.name}: ${day.minutes} minutes, the owner has ${profile.minutes}`);
    out.push(...checkTime(day));
    if (fresh && day.exercises.length > 6) out.push(`${day.name}: ${day.exercises.length} exercises. Up to 6 for someone who is starting or coming back`);
    for (const step of day.warmup) {
      const load = stepLoad(step, library);
      const why = stepWhyNot(load, profile);
      if (why) out.push(`${day.name}, warm up, ${step.name}: ${why}`);
      else if (load.guessed) notes.push(`${day.name}, warm up, ${step.name}: written by hand, checked only by its words`);
    }
    for (const e of day.exercises) {
      const at = `${day.name}, ${e.name}`;
      const known = library.exercises[bankKey(e.key)];
      const needs = new Set([...e.needs, ...(known?.needs ?? [])]);
      const tags = new Set([...e.tags, ...(known?.tags ?? [])]);
      if (!known) notes.push(`${at}: not from our bank, so its equipment and tags are only what the coach wrote`);
      if (!known && !tags.size && profile.pain.length && !String(profile.custom_ok?.[e.key] ?? "").trim()) out.push(`${at}: not from our bank, has no movement tags, and something hurts. Write its real tags, or in the profile custom_ok.${e.key}: why none of them fits`);
      const top_kg = topKg({ key: e.key, needs: known?.needs, start_kg: known?.start_kg }, profile);
      if (top_kg !== null && e.weight_kg !== null && e.weight_kg > top_kg) out.push(`${at}: ${e.weight_kg} kg is over ${top_kg}, the most to start with at this level. Lighter or another exercise, unless they really lift it: then write it in lifts.${bankKey(e.key)}`);
      if (!known && e.weight_kg !== null && !(profile.lifts?.[e.key] >= e.weight_kg)) out.push(`${at}: not from our bank and has a weight. Ask what they lift in it now and write it in lifts.${e.key}`);
      for (const n of needs) if (!have.has(n)) out.push(`${at}: needs ${n}, the owner does not have it`);
      for (const t of tags) if (avoid.has(t)) out.push(`${at}: ${library.tags[t] ?? t} (${t}) is kept out because of ${avoid.get(t)}`);
      if (refuse.has(bankKey(e.key))) out.push(`${at}: the owner asked not to get it`);
      if (fresh && (tags.has("ballistic") || tags.has("heavy-pull")) && !knows.has(bankKey(e.key))) out.push(`${at}: fast or heavy, and the owner did not say they know it (knows). Start with ${known?.easier ?? "an easier one"}`);

      const kind = needs.has("kettlebell") || needs.has("kettlebell-pair") ? "kettlebell" : needs.has("dumbbells") ? "dumbbells" : null;
      if (kind && have.has(kind)) {
        const owned = list(profile.weights_kg?.[kind]);
        const pair = needs.has("kettlebell-pair");
        if (e.weight_kg === null) out.push(`${at}: no weight written`);
        else {
          const count = owned.filter((w) => w === e.weight_kg).length;
          if (count < (pair ? 2 : 1)) out.push(`${at}: ${pair ? "two of " : ""}${e.weight_kg} kg, the owner has ${owned.join(", ")}`);
          if (["kg", "reps_then_kg"].includes(e.progress.kind)) {
            const usable = [...new Set(owned)].filter((w) => !pair || owned.filter((x) => x === w).length > 1).sort((a, b) => a - b);
            const next = usable.find((w) => w > e.weight_kg);
            const top = usable.at(-1);
            if (next === undefined) out.push(`${at}: ${e.weight_kg} kg is the heaviest they have, so progress cannot be in kg. Use reps with a cap`);
            else if (e.progress.step_kg !== next - e.weight_kg) out.push(`${at}: the next one they have is ${next} kg, so step_kg is ${next - e.weight_kg}`);
            else if (e.progress.max_kg !== top) out.push(`${at}: progress.max_kg must be ${top}, the heaviest they have`);
          }
        }
      }
      const share = (e.sets * plan.week_target) / plan.days.length;
      for (const [g, areas] of Object.entries(GROUPS)) if (areas.includes(e.area)) weekly[g] += share;
    }
  }

  const skip = new Set(Object.keys(profile.skip_groups ?? {}));
  const round = (n) => Math.round(n * 10) / 10;
  const top = fresh ? TOP.fresh : TOP.trained;
  for (const [g, n] of Object.entries(weekly)) {
    if (n > top[g]) out.push(`${g}: ${round(n)} sets a week, up to ${top[g]} for this level. Fewer sets, or fewer rounds in the emom`);
    if (n < 2 && !skip.has(g)) out.push(`${g}: ${round(n)} sets a week, nothing trains it. If the owner chose that, write why in skip_groups.${g}`);
  }
  if (!skip.has("pull") && weekly.pull < weekly.push / 2) out.push(`pull ${round(weekly.pull)} sets against push ${round(weekly.push)}: at least half`);
  return { problems: out, notes, weekly: Object.fromEntries(Object.entries(weekly).map(([k, v]) => [k, round(v)])) };
}

export function checkLibrary(library) {
  const out = [];
  for (const w of library.workouts) out.push(...checkWorkout(w), ...checkTime(w));
  for (const [name, w] of Object.entries(library.warmups)) for (const s of w.steps) for (const t of s.tags) if (t !== "swing" && !library.tags[t]) out.push(`warm up ${name}, ${s.name}: unknown tag ${t}`);
  for (const w of library.workouts) for (const s of w.warmup) if (stepLoad(s, library).guessed) out.push(`${w.id}: the warm up step ${s.name} is not in warmups, so nobody checks it`);
  for (const e of Object.values(library.exercises)) {
    for (const t of e.tags) if (!library.tags[t]) out.push(`${e.key}: unknown tag ${t}`);
    for (const k of [e.easier, e.harder]) if (k && !library.exercises[k]) out.push(`${e.key}: points at ${k}, which does not exist`);
  }
  return out;
}
