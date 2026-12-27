// The checker itself: a good plan passes, and every way to get it wrong is caught by its own line.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkFit, checkLibrary, checkProfile } from "../plan/fit.mjs";
import { adapt, buildPlan } from "../plan/build.mjs";
import { checkShape } from "../plan/shape.mjs";

const library = JSON.parse(readFileSync(new URL("../plan/library.json", import.meta.url), "utf8"));
const profile = {
  v: 1, name: "דן", goal: "לחזור להיות חזק", level: "returning", minutes: 30, days_week: 3,
  equipment: ["kettlebell", "mat", "floor-space"], weights_kg: { kettlebell: [16] },
  doctor: { flag: false },
  pain: [{ where: "גב תחתון", score: 3, avoid: ["spine-load", "spine-flexion"] }, { where: "כתף ימין", score: 2, avoid: ["overhead", "shoulder-end-range"] }],
  knows: [], refuse: ["march"], confirmed_on: "2026-12-27",
};
const pick = (key, sets, reps, over = {}) => {
  const { start_kg, easier, harder, ...e } = structuredClone(library.exercises[key]);
  const progress = e.weight_kg === undefined && start_kg ? { kind: "reps", clean: 3, cap: 15 } : e.progress;
  return { ...e, sets, reps, weight_kg: start_kg ? 16 : null, progress, ...over };
};
const day = (key, name, a, b) => ({
  key, name, focus: "כל הגוף", accent: "moss", minutes: 30, tags: ["כל הגוף"], source: "custom",
  warmup: [{ name: "תנועה", seconds: 300, detail: "לאט" }], exercises: [...a, ...b],
  blocks: [a, b].map((x, i) => ({ title: `חלק ${i + 1}`, minutes: 12, format: "3 סבבים", exercises: x.map((e) => e.key), clock: { kind: "rest", seconds: [45, 60] }, rest: { between: 30, after: 45 }, for_time: false })),
});
const plan = {
  v: 1, owner: "דן", title: "חזרה לכוח", made_on: "2026-12-27", week_target: 3, gap_rules: [], goal: null,
  days: [
    day("a", "ראשון", [pick("goblet-box", 3, 8), pick("row-chair", 3, 8)], [pick("pushup", 3, 6), pick("dead-bug", 3, 6)]),
    day("b", "שני", [pick("split-squat", 3, 8), pick("row-chair", 3, 8)], [pick("floor-press-kb", 3, 8), pick("suitcase", 3, null, { dose: "3 הליכות של 30 שניות לכל יד" })]),
  ],
};
const run = (change) => {
  const p = structuredClone(plan), o = structuredClone(profile);
  change?.(p, o);
  const first = [...checkShape(p), ...checkProfile(o)];
  return first.length ? first : checkFit(p, o, library).problems;
};
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log(`ok ${name}`); };
const caught = (name, re, change) => ok(name, () => { const got = run(change); assert.ok(got.some((l) => re.test(l)), `${name}: got ${JSON.stringify(got)}`); });

ok("the library is clean", () => assert.deepEqual(checkLibrary(library), []));
ok("a plan that fits passes", () => assert.deepEqual(run(), []));
caught("equipment the owner does not have", /needs pullup-bar/, (p) => { p.days[0].exercises[1] = pick("pullup", 3, 5, { key: "row-chair" }); });
caught("a bell the owner does not have", /12 kg, the owner has 16/, (p) => { p.days[0].exercises[0].weight_kg = 12; });
caught("a pair needs two of the same", /two of 16/, (p, o) => { o.level = "trained"; o.pain = []; o.equipment.push("kettlebell-pair"); p.days[0].exercises[0] = pick("front-squat-2", 3, 5); p.days[0].blocks[0].exercises[0] = "front-squat-2"; });
caught("what hurts stays out", /kept out because of כתף ימין/, (p) => { p.days[0].exercises[0] = pick("press", 3, 5); p.days[0].blocks[0].exercises[0] = "press"; });
caught("dropping the tag does not help", /kept out because of גב תחתון/, (p) => { p.days[0].exercises[0] = pick("kb-deadlift", 3, 8, { tags: [] }); p.days[0].blocks[0].exercises[0] = "kb-deadlift"; });
caught("fast work nobody taught", /did not say they know it/, (p, o) => { o.pain = []; p.days[0].exercises[0] = pick("swing", 3, 10); p.days[0].blocks[0].exercises[0] = "swing"; });
caught("raising to a bell that is not there", /heaviest they have/, (p) => { p.days[0].exercises[0].progress = { kind: "kg", clean: 3, step_kg: 4 }; });
caught("a step that skips the next bell", /step_kg is 8/, (p, o) => { o.weights_kg.kettlebell = [16, 24]; p.days[0].exercises[0].progress = { kind: "kg", clean: 3, step_kg: 4, max_kg: 24 }; });
caught("longer than the time they have", /the owner has 25/, (_, o) => { o.minutes = 25; });
caught("a block that lies about its time", /takes about/, (p) => { p.days[0].blocks[0].minutes = 5; });
caught("more days than they said", /the owner said 2/, (_, o) => { o.days_week = 2; });
caught("a week with no pull", /pull 0 sets|nothing trains it/, (p) => { for (const d of p.days) { d.exercises = d.exercises.filter((e) => e.area !== "pull"); d.blocks[0].exercises = d.blocks[0].exercises.filter((k) => k !== "row-chair"); } });
caught("no program over a doctor's flag", /doctor's OK/, (_, o) => { o.doctor.flag = true; });
caught("strong pain is not for training", /professional first/, (_, o) => { o.pain[0].score = 8; });
caught("a pain with nothing kept out", /avoid must list/, (_, o) => { o.pain[0].avoid = []; });
caught("a made-up tag", /not a movement tag/, (_, o) => { o.pain[0].avoid = ["back-stuff"]; });
caught("what they refused", /asked not to get it/, (_, o) => { o.refuse = ["pushup"]; });
caught("nobody confirmed the summary", /has not said yes/, (_, o) => { delete o.confirmed_on; });
ok("what they chose to skip is respected", () => assert.deepEqual(run((p, o) => { o.skip_groups = { core: "עושה פילאטיס פעמיים בשבוע" }; for (const d of p.days) { d.exercises.pop(); d.blocks[1].exercises.pop(); } }), []));

// The builder: a short recipe in, a full plan that passes the same checks out.
const recipe = {
  owner: "דן", title: "חזרה לכוח", made_on: "2026-12-27", week_target: 3,
  days: [
    { key: "a", name: "ראשון", focus: "כל הגוף", blocks: [
      { title: "כוח", minutes: 12, rest: { between: 30, after: 45 }, items: [{ key: "goblet-box", sets: 3, reps: 8, weight_kg: 16 }, { key: "row-chair", sets: 3, reps: 8, weight_kg: 16 }] },
      { title: "דחיפה ובטן", minutes: 10, rest: { between: 30, after: 45 }, items: [{ key: "pushup", sets: 3, reps: 6 }, { key: "dead-bug", sets: 3, reps: 6 }] }] },
    { key: "b", name: "שני", focus: "כל הגוף", blocks: [
      { title: "סבב", clock: "emom", items: [{ key: "split-squat", sets: 4, reps: 6 }, { key: "row-chair", sets: 4, reps: 6, weight_kg: 16 }, { key: "floor-press-kb", sets: 4, reps: 6, weight_kg: 16 }] },
      { title: "בטן", minutes: 6, items: [{ key: "side-plank", sets: 2, dose: "2 החזקות של 20 שניות לכל צד" }] }] },
  ],
};
const made = (r, o = profile) => { const { plan: p } = buildPlan(r, o, library); return { p, bad: [...checkShape(p), ...(checkShape(p).length ? [] : checkFit(p, o, library).problems)] }; };
ok("a recipe becomes a plan that passes", () => assert.deepEqual(made(recipe).bad, []));
ok("texts come from the bank and coach-only fields stay out", () => { const e = made(recipe).p.days[0].exercises[0]; assert.ok(e.cues.length); assert.equal(e.start_kg, undefined); assert.equal(e.easier, undefined); });
ok("one bell at home goes up in reps", () => assert.equal(made(recipe).p.days[0].exercises[0].progress.kind, "reps"));
ok("two bells at home go up to the next one", () => { const o = structuredClone(profile); o.weights_kg.kettlebell = [16, 24]; const g = made(recipe, o); assert.deepEqual(g.bad, []); const p = g.p.days[0].exercises[0].progress; assert.equal(p.step_kg, 8); assert.equal(p.max_kg, 24); });
ok("the same exercise twice in a workout gets its own row", () => { const r = structuredClone(recipe); r.days[0].blocks[1].items.push({ key: "row-chair", sets: 2, reps: 8, weight_kg: 16 }); r.days[0].blocks[1].minutes = 13; const g = made(r); assert.equal(g.p.days[0].exercises.at(-1).key, "row-chair-b"); assert.deepEqual(checkShape(g.p), []); });
ok("a key that is not in the bank says so", () => { const r = structuredClone(recipe); r.days[0].blocks[0].items[0].key = "nope"; assert.throws(() => made(r), /not in the bank/); });
const strong = { ...structuredClone(profile), level: "trained", minutes: 60, pain: [], refuse: [], equipment: ["kettlebell", "kettlebell-pair", "pullup-bar", "dip-bars", "weight-belt", "floor-space", "mat"], weights_kg: { kettlebell: [8, 12, 12, 16, 16, 20, 20, 24] } };
for (const w of library.workouts) {
  ok(`ready workout ${w.id} goes in as it is for someone with everything`, () => {
    const a = adapt(w, strong, library);
    assert.deepEqual([a.swaps, a.drops], [{}, []]);
    const { p } = made({ ...recipe, week_target: 1, days: [{ library: w.id }] }, strong);
    assert.deepEqual(checkShape(p), []);
    assert.deepEqual(checkFit(p, strong, library).problems.filter((l) => !/sets a week|against push/.test(l)), []);
  });
  ok(`ready workout ${w.id}, with its swaps, has a good shape for someone with one bell and a sore back`, () => {
    const a = adapt(w, profile, library);
    if (a.drops.length === w.exercises.length) return;
    const swaps = Object.fromEntries(Object.entries(a.swaps).map(([k, s]) => [k, s.to]));
    const { p } = made({ ...recipe, days: [{ library: w.id, swaps, drop: a.drops.map((d) => d.key) }] });
    assert.deepEqual(checkShape(p), []);
    assert.deepEqual(checkFit(p, profile, library).problems.filter((l) => /needs |kept out|does not have it|the owner has 16$/.test(l)), []);
  });
}
// ── Romi's findings of 27.12.2026, each by the way it got through ──
const lib = (k) => library.warmups[k].steps.map(({ name, seconds, detail }) => ({ name, seconds, detail }));
caught("a swing in the warm up of a sore back", /warm up, סווינג קל: .*גב תחתון/, (p) => { p.days[0].warmup = lib("shoulder_flow"); });
caught("a squat in the warm up of a sore knee", /warm up, סקוואט איטי: deep-knee.*ברך/, (p, o) => { o.pain = [{ where: "ברך", score: 3, avoid: ["deep-knee"] }]; p.days[0].warmup = lib("short"); });
caught("a swing in the warm up of someone never taught", /a swing, and they did not say/, (p, o) => { o.pain = []; p.days[0].warmup = lib("shoulder_flow"); });
caught("a swing in a warm up written by hand", /warm up, הכנה: .*גב תחתון/, (p) => { p.days[0].warmup = [{ name: "הכנה", seconds: 300, detail: "20 סווינגים קלים" }]; });
ok("plain words are not a pull up", () => assert.deepEqual(run((p, o) => { o.pain = [{ where: "כתף", score: 3, avoid: ["hang", "overhead"] }]; p.days[0].warmup = [{ name: "מתחילים לאט", seconds: 300, detail: "מתחלפים בין הצדדים, מתיחה קלה מתחת לברך" }]; }), []));
for (const w of library.workouts) ok(`the warm up of ${w.id} keeps out what hurts`, () => {
  for (const [where, avoid] of [["גב", ["spine-load", "spine-flexion", "ballistic"]], ["ברך", ["deep-knee", "single-leg", "jump"]], ["כתף", ["overhead", "shoulder-end-range", "hang"]]]) {
    const who = { ...profile, level: "beginner", pain: [{ where, score: 3, avoid }] };
    const { plan: made } = buildPlan({ title: "x", made_on: "2026-12-27", week_target: 1, days: [{ library: w.id, key: "a" }] }, { ...who, equipment: ["kettlebell", "kettlebell-pair", "pullup-bar", "dip-bars", "weight-belt", "floor-space", "mat"], weights_kg: { kettlebell: [8, 8, 16, 16] } }, library);
    assert.ok(made.days[0].warmup.reduce((s, x) => s + x.seconds, 0) >= 180);
    const got = checkFit(made, { ...who, equipment: ["kettlebell", "kettlebell-pair", "pullup-bar", "dip-bars", "weight-belt", "floor-space", "mat"], weights_kg: { kettlebell: [8, 8, 16, 16] } }, library).problems.filter((l) => /warm up/.test(l));
    assert.deepEqual(got, []);
  }
});
caught("two hundred kilos for a beginner", /200 kg is over 40/, (p, o) => { o.level = "beginner"; o.pain = []; o.equipment.push("barbell"); p.days[0].exercises[0] = pick("back-squat", 3, 5, { weight_kg: 200 }); p.days[0].blocks[0].exercises[0] = "back-squat"; });
ok("what they really lift opens the weight", () => assert.ok(!run((p, o) => { o.pain = []; o.equipment.push("barbell"); o.lifts = { "back-squat": 90 }; p.days[0].exercises[0] = pick("back-squat", 3, 5, { weight_kg: 90 }); p.days[0].blocks[0].exercises[0] = "back-squat"; }).some((l) => /is over/.test(l))));
const morning = (over) => (p) => { p.days[0].exercises[0] = pick("goblet-box", 3, 8, { key: "good-morning", name: "גוד מורנינג", needs: [], tags: [], weight_kg: 100, progress: { kind: "none" }, ...over }); p.days[0].blocks[0].exercises[0] = "good-morning"; };
caught("an exercise from outside, no tags, with pain", /has no movement tags, and something hurts/, morning());
caught("an exercise from outside with a weight nobody asked about", /not from our bank and has a weight/, morning());
caught("a doctor's OK that is not a date", /cleared_on must be the date/, (p, o) => { o.doctor = { flag: true, cleared_on: "לא" }; });
caught("a doctor's OK from the future", /cleared_on must be the date/, (p, o) => { o.doctor = { flag: true, cleared_on: "2099-01-01" }; });
caught("a yes from the future", /confirmed_on/, (p, o) => { o.confirmed_on = "2099-01-01"; });
caught("sixty kilos on the back of a beginner", /60 kg is over/, (p, o) => { o.level = "beginner"; o.pain = []; o.equipment.push("barbell"); p.days[0].exercises[0] = pick("back-squat", 3, 5, { weight_kg: 60 }); p.days[0].blocks[0].exercises[0] = "back-squat"; });
caught("deep knee bends by hand with a sore knee", /warm up, הכנה: .*ברך/, (p, o) => { o.pain = [{ where: "ברך", score: 3, avoid: ["deep-knee"] }]; p.days[0].warmup = [{ name: "הכנה", seconds: 300, detail: "כפיפות ברכיים עמוקות" }]; });
caught("a swing in other words", /warm up, הכנה: .*גב תחתון/, (p) => { p.days[0].warmup = [{ name: "הכנה", seconds: 300, detail: "הנפות קטלבל קלות" }]; });
caught("a date that does not exist", /confirmed_on/, (p, o) => { o.confirmed_on = "2026-02-31"; });
for (const [key, tag] of [["windmill", "spine-load"], ["knee-raise", "overhead"], ["wall-sit", "deep-knee"], ["reverse-lunge", "deep-knee"], ["curl-db", "elbow-load"]]) ok(`${key} says ${tag}`, () => assert.ok(library.exercises[key].tags.includes(tag)));

console.log(`${n} passed`);
