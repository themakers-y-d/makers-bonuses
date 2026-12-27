// The coach's one command.
//   node scripts/build-plan.mjs --profile <profile.json> --recipe <recipe.json>
//        builds plan/plan.json, and writes it only when every check passed. A bad one leaves the old plan as it was
//   node scripts/build-plan.mjs --profile <profile.json> --library
//        which of the ready workouts fit this person, and what has to change in the others
//   node scripts/build-plan.mjs --profile <profile.json> --bank
//        every exercise that fits this person, by area, with the key to write in the recipe
// Exit 0 = done · 1 = something to fix, one line each · 2 = could not run.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { adapt, buildPlan, whyNot } from "../plan/build.mjs";
import { checkFit, checkProfile, stepWhyNot } from "../plan/fit.mjs";
import { checkShape } from "../plan/shape.mjs";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(APP, "plan", "plan.json");
const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i < 0 ? null : argv[i + 1] ?? null; };
const read = (path, what) => {
  if (!path) throw new Error(`${what}: the path is missing`);
  if (!existsSync(path)) throw new Error(`${what} is missing: ${path}`);
  try { return JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, "")); } catch (e) { throw new Error(`${what} is not valid JSON: ${e.message}`); }
};
const fail = (lines) => { lines.forEach((l) => console.log(`FIX: ${l}`)); return 1; };

function main() {
  const library = read(join(APP, "plan", "library.json"), "the library");
  const profile = read(arg("--profile"), "the profile");
  const bad = checkProfile(profile);
  if (bad.length) return fail(bad);

  if (argv.includes("--bank")) {
    const out = new Map();
    for (const e of Object.values(library.exercises)) {
      const why = whyNot(e, profile);
      if (why) out.set(why, [...(out.get(why) ?? []), e.key]);
      else console.log(`${e.area} | ${e.key} | ${e.name} | ${e.dose}${e.start_kg ? ` | start ${e.start_kg.light}, ${e.start_kg.medium}, ${e.start_kg.strong} kg` : ""}${e.easier ? ` | easier ${e.easier}` : ""}${e.harder ? ` | harder ${e.harder}` : ""}`);
    }
    for (const [why, keys] of out) console.log(`OUT (${why}): ${keys.join(", ")}`);
    for (const [k, w] of Object.entries(library.warmups)) {
      const out = w.steps.filter((x) => stepWhyNot(x, profile)).length;
      console.log(`warm up ${k} | ${w.for} | ${out ? `${w.steps.length - out} of ${w.steps.length} steps fit, the builder takes the others out` : "fits"}`);
    }
    return 0;
  }

  if (argv.includes("--library")) {
    const rows = library.workouts.map((w) => {
      const a = adapt(w, profile, library);
      const n = Object.keys(a.swaps).length;
      const word = w.level === "strong" && profile.level !== "trained" ? "LATER" : n + a.drops.length === 0 ? "FITS" : a.kept === 0 || a.drops.length * 2 >= w.exercises.length ? "NOT FOR THEM" : "FITS AFTER CHANGES";
      return { w, a, word };
    });
    for (const want of ["FITS", "FITS AFTER CHANGES"]) {
      for (const { w, a, word } of rows) {
        if (word !== want) continue;
        console.log(`${word}: ${w.id} | ${w.name} | ${w.focus} | ${w.minutes} minutes${a.longer ? `, ${a.longer} more than they have: shorten it or leave out a block` : ""} | for: ${w.who}`);
        for (const [k, s] of Object.entries(a.swaps)) console.log(`   swap ${k} -> ${s.to} (${s.why})`);
        for (const d of a.drops) console.log(`   drop ${d.key} (${d.why})`);
      }
    }
    for (const word of ["LATER", "NOT FOR THEM"]) {
      const some = rows.filter((r) => r.word === word).map((r) => r.w.id);
      if (some.length) console.log(`${word}: ${some.join(", ")}`);
    }
    return 0;
  }

  let built;
  try { built = buildPlan(read(arg("--recipe"), "the recipe"), profile, library); } catch (e) { return fail([e.message]); }
  const { plan, notes } = built;
  const shape = checkShape(plan);
  const fit = shape.length ? { problems: shape, notes: [], weekly: null } : checkFit(plan, profile, library);
  [...notes, ...fit.notes].forEach((l) => console.log(`NOTE: ${l}`));
  if (fit.problems.length) {
    fail(fit.problems);
    console.log(`NOT WRITTEN: ${fit.problems.length} to fix. plan/plan.json is as it was`);
    return 1;
  }
  writeFileSync(`${OUT}.new`, `${JSON.stringify(plan, null, 1)}\n`, "utf8");
  renameSync(`${OUT}.new`, OUT);
  for (const d of plan.days) {
    console.log(`${d.key} | ${d.name} | ${d.minutes} minutes`);
    for (const e of d.exercises) console.log(`   ${e.name} | ${e.dose}${e.weight_kg === null ? "" : ` | ${e.weight_kg} kg`}`);
  }
  console.log(`sets a week: legs ${fit.weekly.legs}, push ${fit.weekly.push}, pull ${fit.weekly.pull}, core ${fit.weekly.core}`);
  console.log(`PLAN OK: ${plan.days.length} workouts, ${plan.week_target} a week, checked against equipment, weights at home, what hurts and ${profile.minutes} minutes`);
  return 0;
}

try { process.exitCode = main(); } catch (e) { console.log(`NOT CHECKED: ${e.message}`); process.exitCode = 2; }
