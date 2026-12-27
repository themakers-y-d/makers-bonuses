// Checks a training plan against the person it was built for.
//   node scripts/plan-check.mjs --profile <profile.json> [--plan plan/plan.json]
//   node scripts/plan-check.mjs --library          (our own check of library.json)
// Exit 0 = every check passed · 1 = something is wrong, one line each · 2 = could not check.
// It checks what a machine can: equipment, weights the owner has, what hurts, time, balance.
// It does not know if the program is good. That is the coach's job, and pain is a doctor's.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkFit, checkLibrary, checkProfile } from "../plan/fit.mjs";
import { checkShape } from "../plan/shape.mjs";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");

function readJson(path, what) {
  if (!existsSync(path)) return { error: `${what} is missing: ${path}` };
  try {
    return { value: JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, "")) };
  } catch (e) {
    return { error: `${what} is not valid JSON: ${e.message}` };
  }
}

function main(argv) {
  const arg = (name) => { const i = argv.indexOf(name); return i < 0 ? null : argv[i + 1] ?? null; };
  const stop = (line) => { console.log(`NOT CHECKED: ${line}`); return 2; };
  const lib = readJson(join(APP, "plan", "library.json"), "the library");
  if (lib.error) return stop(lib.error);
  if (argv.includes("--library")) {
    const bad = checkLibrary(lib.value);
    bad.forEach((l) => console.log(`FIX: ${l}`));
    console.log(bad.length ? `LIBRARY: ${bad.length} to fix` : `LIBRARY OK: ${lib.value.workouts.length} workouts, ${Object.keys(lib.value.exercises).length} exercises`);
    return bad.length ? 1 : 0;
  }
  if (!arg("--profile")) return stop("--profile <profile.json> is missing. A plan is only checked against the person it is for");
  const plan = readJson(arg("--plan") ?? join(APP, "plan", "plan.json"), "the plan");
  if (plan.error) return stop(plan.error);
  const profile = readJson(arg("--profile"), "the profile");
  if (profile.error) return stop(profile.error);

  const first = [...checkShape(plan.value), ...checkProfile(profile.value)];
  const fit = first.length ? null : checkFit(plan.value, profile.value, lib.value);
  const bad = fit ? fit.problems : first;
  bad.forEach((l) => console.log(`FIX: ${l}`));
  fit?.notes.forEach((l) => console.log(`NOTE: ${l}`));
  if (bad.length) {
    console.log(`PLAN NOT READY: ${bad.length} to fix${fit ? "" : ". The fit to the owner was not checked yet"}`);
    return 1;
  }
  const p = plan.value;
  console.log(`checked: ${p.days.length} workouts, ${p.days.reduce((n, d) => n + d.exercises.length, 0)} exercises, against equipment, weights at home, what hurts, ${profile.value.minutes} minutes, level ${profile.value.level}`);
  console.log(`sets a week: legs ${fit.weekly.legs}, push ${fit.weekly.push}, pull ${fit.weekly.pull}, core ${fit.weekly.core}`);
  console.log("PLAN OK");
  return 0;
}

process.exitCode = main(process.argv.slice(2));
