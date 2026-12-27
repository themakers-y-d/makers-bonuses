// Turns the coach's short recipe into the full plan the app shows. The coach
// decides what, how much and in what order. The texts, the demo links, the
// movement tags and the way up come from the bank, so nobody retypes them.
// Pure, no files. The command is scripts/build-plan.mjs. Shape: docs/PLAN-CONTRACT.md.

import { stepWhyNot, topKg } from "./fit.mjs";

const list = (v) => (Array.isArray(v) ? v : []);
const side = (dose) => (/לכל (יד|צד|רגל|כיוון)/.exec(dose ?? "") ?? [""])[0];
const TIER = { beginner: "light", returning: "light", trained: "medium" };

/** Why this exercise is not for this person. "" = it is fine. */
export function whyNot(e, profile) {
  const missing = e.needs.find((n) => !profile.equipment.includes(n));
  if (missing) return `needs ${missing}`;
  for (const p of profile.pain) for (const t of p.avoid) if (e.tags.includes(t)) return `${t}, kept out because of ${p.where}`;
  if (list(profile.refuse).includes(e.key)) return "the owner asked not to get it";
  if (profile.level !== "trained" && (e.tags.includes("ballistic") || e.tags.includes("heavy-pull")) && !list(profile.knows).includes(e.key)) return "fast or heavy, and they did not say they know it";
  const owned = ownedFor(e, profile);
  if (owned && !owned.length) return "no two bells of the same weight";
  const top = topKg(e, profile);
  if (owned && top !== null && owned[0] > top) return `the lightest at home is ${owned[0]} kg, over ${top}, the most to start with`;
  return "";
}

/** The weights at home this exercise can use, light to heavy. null = not a fixed set of weights. */
function ownedFor(e, profile) {
  const kind = e.needs.includes("kettlebell") || e.needs.includes("kettlebell-pair") ? "kettlebell" : e.needs.includes("dumbbells") ? "dumbbells" : null;
  if (!kind) return null;
  const all = list(profile.weights_kg?.[kind]);
  const pair = e.needs.includes("kettlebell-pair");
  return [...new Set(all)].filter((w) => !pair || all.filter((x) => x === w).length > 1).sort((a, b) => a - b);
}

/** The first easier version that fits, or null. */
export function swapFor(key, profile, library) {
  const seen = new Set();
  for (let k = library.exercises[key]?.easier; k && !seen.has(k); k = library.exercises[k]?.easier) {
    seen.add(k);
    if (!whyNot(library.exercises[k], profile)) return k;
  }
  return null;
}

function exercise(item, usedKeys, profile, library, notes, at) {
  if (item.custom) return { ...item.custom };
  const bank = library.exercises[item.key];
  if (!bank) throw new Error(`${at}: ${item.key} is not in the bank. Pick a key from plan/library.json, exercises, or write the whole exercise under custom`);
  let key = item.key;
  while (usedKeys.has(key)) key += "-b";
  const { start_kg, easier, harder, dose, ...base } = structuredClone(bank);
  const sets = item.sets;
  const reps = item.reps ?? null;
  const e = { ...base, key, dose: item.dose ?? `${sets} סטים של ${reps ?? ""} ${side(dose)}`.trim(), sets, reps, weight_kg: null };
  if (reps === null && !item.dose) throw new Error(`${at}, ${base.name}: a hold or a walk needs its own dose, for example "3 החזקות של 20 שניות"`);
  if (key !== item.key) e.name = `${base.name}, סיבוב שני`;
  if (item.cue) e.cue = item.cue;

  const owned = ownedFor(bank, profile);
  if (start_kg) {
    if (typeof item.weight_kg === "number") e.weight_kg = item.weight_kg;
    else {
      const aim = start_kg[TIER[profile.level] ?? "light"];
      e.weight_kg = owned ? (owned.filter((w) => w <= aim).at(-1) ?? owned[0] ?? aim) : aim;
      notes.push(`${at}, ${e.name}: ${e.weight_kg} kg by default, the coach did not choose`);
    }
  } else if (typeof item.weight_kg === "number") notes.push(`${at}, ${e.name}: body weight, so the ${item.weight_kg} kg was dropped`);

  let p = item.progress ?? base.progress;
  if (!item.progress && owned && e.weight_kg !== null && (p.kind === "kg" || p.kind === "reps_then_kg")) {
    const next = owned.find((w) => w > e.weight_kg);
    if (next !== undefined) p = { ...p, step_kg: next - e.weight_kg, max_kg: owned.at(-1) };
    else p = reps === null ? { kind: "none" } : { kind: "reps", clean: 3, cap: Math.max(p.cap ?? 0, reps + 4) };
  }
  if (p.cap !== undefined && reps !== null && p.cap < reps) p = { ...p, cap: reps };
  if (reps === null && p.kind !== "none" && p.kind !== "kg") p = { kind: "none" };
  e.progress = p;
  return e;
}

function warmup(want, profile, library, notes, at) {
  if (Array.isArray(want)) return want;
  const name = want ?? "body";
  const w = library.warmups[name];
  if (!w) throw new Error(`${at}: there is no warm up named ${name}. There is: ${Object.keys(library.warmups).join(", ")}`);
  const kept = [];
  for (const step of w.steps) {
    const why = stepWhyNot(step, profile);
    if (why) notes.push(`${at}: the warm up step ${step.name} is out (${why})`);
    else kept.push(plain(step));
  }
  if (kept.reduce((n, s) => n + s.seconds, 0) >= 240) return kept;
  if (name !== "body") notes.push(`${at}: not enough of the warm up ${name} fits, the one without equipment is in`);
  return library.warmups.body.steps.map(plain);
}
const plain = ({ name, seconds, detail }) => ({ name, seconds, detail });

const roundsText = (names, rounds, emom) =>
  emom ? `${names.map((n, i) => (names.length > 1 ? `דקה ${i + 1} ${n}` : n)).join(", ")}. ${rounds} סבבים` : `${rounds} סבבים: ${names.join(", ")}`;

/** A library workout for this person: what stays, what is swapped, what leaves. */
export function adapt(workout, profile, library) {
  const swaps = {};
  const drops = [];
  for (const e of workout.exercises) {
    const key = library.exercises[e.key] ? e.key : e.key.replace(/(-b)+$/, "");
    const why = whyNot(library.exercises[key], profile);
    if (!why) continue;
    const to = swapFor(key, profile, library);
    if (to && !workout.exercises.some((x) => x.key === to) && !Object.values(swaps).some((s) => s.to === to)) swaps[e.key] = { to, why };
    else drops.push({ key: e.key, why });
  }
  return { swaps, drops, longer: Math.max(0, workout.minutes - profile.minutes), kept: workout.exercises.length - Object.keys(swaps).length - drops.length };
}

function fromLibrary(d, library, at) {
  const w = library.workouts.find((x) => x.id === d.library);
  if (!w) throw new Error(`${at}: there is no library workout ${d.library}. There is: ${library.workouts.map((x) => x.id).join(", ")}`);
  const swaps = d.swaps ?? {};
  const out = new Set(list(d.drop));
  const known = new Set(w.exercises.map((e) => e.key));
  for (const k of [...Object.keys(swaps), ...out]) if (!known.has(k)) throw new Error(`${at}: ${k} is not in ${w.id}`);
  const blocks = [];
  w.blocks.forEach((b, i) => {
    if (list(d.drop_blocks).includes(i + 1)) return;
    const keys = b.exercises.filter((k) => !out.has(k));
    if (!keys.length) return;
    const changed = keys.length !== b.exercises.length || keys.some((k) => swaps[k]);
    const items = keys.map((k) => {
      const e = w.exercises.find((x) => x.key === k);
      const s = swaps[k];
      const weight_kg = d.weights?.[k];
      if (!s) return { key: k.replace(/(-b)+$/, ""), sets: e.sets, reps: e.reps, dose: e.dose, cue: e.cue, weight_kg };
      const to = typeof s === "string" ? { key: s } : s;
      const bank = library.exercises[to.key];
      const hold = bank && !/של \d+( לכל (יד|צד|רגל|כיוון))?$/.test(bank.dose);
      return { sets: e.sets, reps: hold ? null : e.reps ?? 8, ...(hold ? { dose: bank.dose } : {}), weight_kg, ...to };
    });
    const emom = b.clock.kind === "emom";
    const minutes = emom ? items[0].sets * items.length : b.minutes;
    const names = items.map((x) => library.exercises[x.key]?.name ?? x.key);
    blocks.push({ ...b, items, minutes: emom ? minutes : b.minutes, clock: emom ? "emom" : b.clock.seconds, format: changed ? roundsText(names, items[0].sets, emom) : b.format, title: changed && emom ? `${minutes} דקות` : b.title });
  });
  return { key: d.key ?? w.id, name: d.name ?? w.name, focus: d.focus ?? w.focus, accent: d.accent ?? w.accent, tags: d.tags ?? w.tags, source: w.source, warmup: d.warmup ?? w.warmup_name, blocks };
}

/** @returns {{ plan: any, notes: string[] }} Throws one clear sentence when the recipe cannot be read. */
export function buildPlan(recipe, profile, library) {
  const notes = [];
  const days = list(recipe.days).map((raw, i) => {
    const at = raw.name ?? raw.library ?? `workout ${i + 1}`;
    const d = raw.library ? fromLibrary(raw, library, at) : raw;
    const used = new Set();
    const exercises = [];
    const blocks = list(d.blocks).map((b) => {
      const mine = list(b.items).map((item) => {
        const e = exercise(item, used, profile, library, notes, at);
        used.add(e.key);
        exercises.push(e);
        return e;
      });
      const emom = b.clock === "emom";
      const rounds = mine[0]?.sets ?? 1;
      const minutes = b.minutes ?? (emom ? rounds * mine.length : undefined);
      return {
        title: b.title, minutes, format: b.format ?? roundsText(mine.map((e) => e.name), rounds, emom), exercises: mine.map((e) => e.key),
        clock: emom ? { kind: "emom", minutes: rounds * mine.length, stations: mine.map((e) => e.key) } : { kind: "rest", seconds: Array.isArray(b.clock) ? b.clock : [30, 60, 90] },
        rest: emom ? null : (b.rest ?? { between: 30, after: 60 }), for_time: b.for_time ?? false,
      };
    });
    const warm = warmup(d.warmup, profile, library, notes, at);
    const minutes = Math.round(warm.reduce((n, s) => n + s.seconds, 0) / 60) + blocks.reduce((n, b) => n + (b.minutes ?? 0), 0);
    return { key: d.key, name: d.name, focus: d.focus ?? "", accent: d.accent ?? ["umbra", "tide", "moss", "clay", "fathom", "pulse"][i % 6], minutes, tags: d.tags ?? [], source: d.source ?? "custom", warmup: warm, exercises, blocks };
  });
  return {
    plan: { v: 1, owner: recipe.owner ?? "", title: recipe.title, made_on: recipe.made_on, week_target: recipe.week_target, gap_rules: recipe.gap_rules ?? [], goal: recipe.goal ?? null, days },
    notes,
  };
}
