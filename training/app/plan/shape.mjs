// The shape check of plan.json and of every workout in library.json.
// One file for both sides: the app runs it before it syncs a plan, and
// scripts/plan-check.mjs runs it first and then adds the checks that need the
// owner's profile. Pure, no imports. Contract: docs/PLAN-CONTRACT.md.

export const AREAS = ["legs", "hinge", "push", "pull", "shoulders", "arms", "core", "carry", "mobility", "full"];
export const EQUIPMENT = ["kettlebell", "kettlebell-pair", "dumbbells", "barbell", "bench", "pullup-bar", "dip-bars", "rings", "bands", "weight-belt", "cable", "machines", "box", "mat", "floor-space"];
export const ACCENTS = ["umbra", "tide", "moss", "clay", "fathom", "pulse"];
const KEY = /^[a-z0-9-]{1,40}$/;
const VIDEO = /^https:\/\/(www\.)?youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isNum = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const isText = (v, max, empty = false) => typeof v === "string" && v.length <= max && (empty || v.trim().length > 0);
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);

function checkProgress(p, at, say) {
  if (!isObj(p)) return say(`${at}: progress is missing`);
  if (p.kind === "none") return;
  if (!["kg", "reps_then_kg", "reps"].includes(p.kind)) return say(`${at}: unknown progress.kind`);
  if (!isInt(p.clean, 1, 10)) say(`${at}: progress.clean must be 1..10`);
  if (p.kind !== "reps" && !isNum(p.step_kg, 0.25, 20)) say(`${at}: progress.step_kg must be 0.25..20`);
  if (p.max_kg !== undefined && (p.kind === "reps" || !isNum(p.max_kg, 0.25, 500))) say(`${at}: progress.max_kg must be 0.25..500, and only where the weight moves`);
  if (p.kind !== "kg" && !isInt(p.cap, 1, 200)) say(`${at}: progress.cap must be 1..200`);
}

/** @param {any} day @param {string} at @param {(line: string) => void} say */
function checkDay(day, at, say) {
  if (!isObj(day)) return say(`${at}: not an object`);
  if (!KEY.test(day.key ?? "")) say(`${at}: bad key`);
  if (!isText(day.name, 60)) say(`${at}: name is empty or longer than 60`);
  if (!isText(day.focus, 80, true)) say(`${at}: focus is not text`);
  if (!ACCENTS.includes(day.accent)) say(`${at}: unknown accent`);
  if (!isInt(day.minutes, 5, 120)) say(`${at}: minutes must be 5..120`);
  if (!isText(day.source, 60)) say(`${at}: source is missing`);
  if (!Array.isArray(day.tags) || day.tags.some((t) => !isText(t, 30))) say(`${at}: tags must be a list of short texts`);

  const steps = list(day.warmup);
  if (steps.length < 1 || steps.length > 12) say(`${at}: warmup needs 1..12 steps`);
  steps.forEach((s, i) => {
    if (!isObj(s) || !isText(s.name, 60) || !isInt(s.seconds, 10, 600) || !isText(s.detail, 240, true)) say(`${at}: warmup step ${i + 1} is broken`);
  });
  const warm = steps.reduce((n, s) => n + (Number(s?.seconds) || 0), 0);
  if (warm < 180 || warm > 720) say(`${at}: the warm up is ${warm} seconds, it must be 180..720`);

  const exercises = list(day.exercises);
  if (exercises.length < 1 || exercises.length > 10) say(`${at}: needs 1..10 exercises`);
  const byKey = new Map();
  exercises.forEach((e, i) => {
    const here = `${at}, exercise ${isText(e?.name, 200) ? e.name : i + 1}`;
    if (!isObj(e)) return say(`${here}: not an object`);
    if (!KEY.test(e.key ?? "")) say(`${here}: bad key`);
    if (byKey.has(e.key)) say(`${here}: the key ${e.key} appears twice`);
    byKey.set(e.key, e);
    if (!isText(e.name, 80)) say(`${here}: name is empty or longer than 80`);
    if (exercises.some((o, j) => j < i && o?.name === e.name)) say(`${here}: the name appears twice in the same workout`);
    if (!AREAS.includes(e.area)) say(`${here}: unknown area`);
    if (!isText(e.dose, 80)) say(`${here}: dose is missing`);
    if (!isInt(e.sets, 1, 20)) say(`${here}: sets must be 1..20`);
    if (e.reps !== null && !isInt(e.reps, 1, 200)) say(`${here}: reps must be 1..200 or null`);
    if (e.weight_kg !== null && !isNum(e.weight_kg, 0.25, 500)) say(`${here}: weight_kg must be 0.25..500 or null`);
    if (!Array.isArray(e.needs) || e.needs.some((n) => !EQUIPMENT.includes(n))) say(`${here}: needs holds an unknown equipment id`);
    if (!Array.isArray(e.tags) || e.tags.some((t) => !KEY.test(t))) say(`${here}: tags are broken`);
    if (!isText(e.cue, 160)) say(`${here}: cue is missing or longer than 160`);
    for (const k of ["cues", "mistakes"]) {
      if (!Array.isArray(e[k]) || e[k].length > 5 || e[k].some((c) => !isText(c, 240))) say(`${here}: ${k} must be up to 5 texts`);
    }
    if (e.video !== null && (!isObj(e.video) || !VIDEO.test(e.video.url ?? "") || !isText(e.video.title, 200) || !isText(e.video.channel, 100))) say(`${here}: video is not a youtube watch link with a title and a channel`);
    checkProgress(e.progress, here, say);
    if (e.weight_kg === null && ["kg", "reps_then_kg"].includes(e.progress?.kind)) say(`${here}: no weight, so it cannot progress in kg`);
  });

  const used = [];
  const blocks = list(day.blocks);
  if (blocks.length < 1 || blocks.length > 8) say(`${at}: needs 1..8 blocks`);
  blocks.forEach((b, i) => {
    const here = `${at}, block ${isText(b?.title, 200) ? b.title : i + 1}`;
    if (!isObj(b)) return say(`${here}: not an object`);
    if (!isText(b.title, 40)) say(`${here}: title is empty or longer than 40`);
    if (!isInt(b.minutes, 1, 90)) say(`${here}: minutes must be 1..90`);
    if (!isText(b.format, 160)) say(`${here}: format is missing`);
    if (typeof b.for_time !== "boolean") say(`${here}: for_time must be true or false`);
    const keys = list(b.exercises);
    if (keys.length < 1) say(`${here}: no exercises`);
    for (const k of keys) {
      if (!byKey.has(k)) say(`${here}: ${k} is not an exercise of this workout`);
      if (used.includes(k)) say(`${here}: ${k} sits in two blocks`);
      used.push(k);
    }
    if (b.clock?.kind === "emom") {
      const st = list(b.clock.stations);
      if (!isInt(b.clock.minutes, 1, 60)) say(`${here}: emom minutes must be 1..60`);
      if (st.length < 1 || st.some((k) => !keys.includes(k)) || keys.some((k) => !st.includes(k)) || new Set(st).size !== st.length) say(`${here}: the stations must be the exercises of the block, each once`);
      else if (b.clock.minutes % st.length !== 0) say(`${here}: ${b.clock.minutes} minutes do not divide into ${st.length} stations`);
      else for (const k of st) if (byKey.get(k)?.sets !== b.clock.minutes / st.length) say(`${here}: ${k} needs ${b.clock.minutes / st.length} sets, one for every round`);
      if (b.clock.minutes > b.minutes) say(`${here}: the emom is longer than the block`);
    } else if (b.clock?.kind === "rest") {
      const s = list(b.clock.seconds);
      if (s.length < 1 || s.length > 4 || s.some((n) => !isInt(n, 5, 600))) say(`${here}: rest buttons must be 1..4 numbers of seconds`);
      if (!isObj(b.rest) || !isInt(b.rest.between, 0, 600) || !isInt(b.rest.after, 0, 600)) say(`${here}: rest.between and rest.after are missing`);
    } else say(`${here}: clock must be emom or rest`);
  });
  for (const k of byKey.keys()) if (!used.includes(k)) say(`${at}: ${k} is in no block, so nobody will ever do it`);
}

/** Every problem in one workout. [] = good. @param {any} day @returns {string[]} */
export function checkWorkout(day) {
  /** @type {string[]} */ const out = [];
  checkDay(day, isText(day?.name, 200) ? day.name : "workout", (l) => out.push(l));
  return out;
}

/** Every problem in the plan. [] = good. @param {any} plan @returns {string[]} */
export function checkShape(plan) {
  /** @type {string[]} */ const out = [];
  const say = (/** @type {string} */ l) => out.push(l);
  if (!isObj(plan)) return ["the plan is not an object"];
  if (plan.v !== 1) say("v must be 1");
  if (!isText(plan.owner, 40, true)) say("owner must be text");
  if (!isText(plan.title, 60)) say("title is missing");
  if (!DATE.test(plan.made_on ?? "")) say("made_on must be YYYY-MM-DD");
  if (!isInt(plan.week_target, 1, 6)) say("week_target must be 1..6");
  if (!Array.isArray(plan.gap_rules) || plan.gap_rules.some((/** @type {any} */ r) => !isObj(r) || !KEY.test(r.tag ?? "") || !isInt(r.hours, 24, 168))) say("gap_rules are broken");
  const days = list(plan.days);
  if (days.length < 1 || days.length > 12) say("needs 1..12 workouts");
  const seen = new Set();
  days.forEach((d, i) => {
    checkDay(d, isText(d?.name, 200) ? d.name : `workout ${i + 1}`, say);
    if (seen.has(d?.key)) say(`the workout key ${d?.key} appears twice`);
    seen.add(d?.key);
  });
  if (plan.goal !== null) {
    const g = plan.goal;
    if (!isObj(g)) say("goal must be an object or null");
    else {
      const [dk, ek] = String(g.exercise ?? "").split("/");
      const ex = days.find((d) => d?.key === dk)?.exercises?.find?.((/** @type {any} */ e) => e.key === ek);
      if (!ex) say("goal.exercise does not point at an exercise of the plan");
      else if (ex.weight_kg === null) say("the goal exercise has no weight");
      else if (!(g.goal_kg > ex.weight_kg)) say("goal_kg must be above the weight today");
      if (!isNum(g.goal_kg, 0.25, 500) || !isNum(g.step_kg, 0.25, 20) || !isInt(g.clean_sessions, 1, 10)) say("goal numbers are broken");
      if (!DATE.test(g.by ?? "")) say("goal.by must be YYYY-MM-DD");
    }
  }
  return out;
}
