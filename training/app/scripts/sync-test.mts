// The plan file enters the database: docs/PLAN-CONTRACT.md, "How it reaches the
// database". Against a database in memory.

import { NOTICES, type SyncWrite, loadProgram, planHash } from "../src/lib/plan-sync.ts";
import { MemoryStore, check, lift, plan, readJson, same, workout } from "./test-kit.mts";

const quiet = console.error;
const hush = async <T,>(run: () => Promise<T>): Promise<T> => {
  console.error = () => {};
  try {
    return await run();
  } finally {
    console.error = quiet;
  }
};

const first = plan([workout("a", [lift("squat"), lift("row", { weight_kg: 20 })]), workout("b")]);

// new
const db = new MemoryStore();
const one = await loadProgram(first, db);
check("a fresh database takes the whole plan", one.synced && one.notice === null && db.days.length === 2 && db.exercises.length === 3);
same("a new exercise starts at the weight of the file", [db.row("a", "squat").target_weight_kg, db.row("a", "squat").plan_weight_kg], [16, 16]);
same("the workouts keep the order of the file", one.program?.days.map((d) => [d.key, d.sort_order]), [["a", 1], ["b", 2]]);

// nothing changed
const applies = db.applies;
const two = await loadProgram(structuredClone(first), db);
check("the same file again writes nothing", !two.synced && db.applies === applies && two.program?.days.length === 2);

// earned weight, and a change that is not about weight
const squatId = db.row("a", "squat").id;
db.row("a", "squat").target_weight_kg = 24;
const reworded = structuredClone(first);
reworded.days[0].exercises[0].name = "סקוואט עם פעמון";
reworded.days[0].exercises[0].sets = 4;
await loadProgram(reworded, db);
same("a changed exercise is updated in place", [db.row("a", "squat").id === squatId, db.row("a", "squat").name, db.row("a", "squat").sets_count], [true, "סקוואט עם פעמון", 4]);
same("an earned weight survives a plan that did not touch the weight", db.row("a", "squat").target_weight_kg, 24);

const heavier = structuredClone(reworded);
heavier.days[0].exercises[0].weight_kg = 20;
await loadProgram(heavier, db);
same("the weight follows the file when the file's own weight changed", [db.row("a", "squat").target_weight_kg, db.row("a", "squat").plan_weight_kg], [20, 20]);
check("and the day it changed is kept", db.row("a", "squat").weight_set_on !== null && db.row("a", "row").weight_set_on === null);

const third = structuredClone(first);
third.days[0].exercises[0].weight_kg = 16.333333;
const db3 = new MemoryStore();
await loadProgram(third, db3);
db3.row("a", "squat").target_weight_kg = 24;
third.title = "שם אחר";
await loadProgram(third, db3);
same("a weight longer than the column does not look like a change", db3.row("a", "squat").target_weight_kg, 24);

// archive
const smaller = plan([workout("b"), workout("c")]);
const rowId = db.row("a", "row").id;
const gone = await loadProgram(smaller, db);
same("a workout that left is archived with its rows", [db.days.find((d) => d.key === "a")?.active, db.row("a", "row").active, db.row("a", "row").id === rowId], [false, false, true]);
check("history still finds the archived workout by name", gone.program?.days.some((d) => d.key === "a" && !d.active && d.name === "אימון של a") === true);
const noRow = plan([workout("a", [lift("squat")]), workout("b"), workout("c")]);
await loadProgram(noRow, db);
same("a workout that came back is the same row, and only its exercise that left stays archived", [db.days.filter((d) => d.key === "a").length, db.row("a", "squat").active, db.row("a", "row").active], [1, true, false]);

// two workouts may share an exercise key
const shared = new MemoryStore();
await loadProgram(plan([workout("a"), workout("b")]), shared);
shared.row("a", "squat").target_weight_kg = 28;
await loadProgram(plan([workout("a"), workout("b", [lift("squat", { weight_kg: 18 })])]), shared);
same("the same key in two workouts is two exercises", [shared.row("a", "squat").target_weight_kg, shared.row("b", "squat").target_weight_kg], [28, 18]);

// broken file
const broken = { ...structuredClone(noRow), week_target: 9 };
const before = JSON.stringify([db.hash, db.days, db.exercises]);
const bad = await hush(() => loadProgram(broken, db));
check("a broken file is never synced", JSON.stringify([db.hash, db.days, db.exercises]) === before && !bad.synced);
check("the last good program is shown with one sentence", bad.notice === NOTICES.broken && bad.program?.weekTarget === 3 && bad.program.days.filter((d) => d.active).length === 3);
const nothing = await hush(() => loadProgram(null, new MemoryStore()));
check("a broken file on an empty database shows no program", nothing.program === null && nothing.notice === NOTICES.brokenFirst);
for (const junk of [[], "text", 5, {}, { ...first, days: [null] }, { ...first, days: [{ ...first.days[0], exercises: "x", blocks: [{}] }] }]) {
  const r = await hush(() => loadProgram(junk, new MemoryStore()));
  check(`junk is refused quietly: ${JSON.stringify(junk).slice(0, 24)}`, r.program === null && r.notice === NOTICES.brokenFirst);
}

// two tabs
const tabs = new MemoryStore();
await loadProgram(first, tabs);
await Promise.all([loadProgram(smaller, tabs), loadProgram(smaller, tabs), loadProgram(smaller, tabs)]);
same("three tabs at once make no doubles and no half archive", [tabs.days.map((d) => `${d.key}${d.active}`).sort(), tabs.exercises.length], [["afalse", "btrue", "ctrue"], 4]);

// another plan entered between the read and the write
class Racing extends MemoryStore {
  raced = false;
  async apply(w: SyncWrite) {
    if (!this.raced) {
      this.raced = true;
      const other = plan([workout("a", [lift("squat", { weight_kg: 32 })])]);
      const hash = await planHash(other);
      await super.apply({ ...w, hash, plan: other, days: w.days.slice(0, 1), exercises: w.exercises.slice(0, 1).map((e) => ({ ...e, plan_weight_kg: 32 })) });
    }
    return super.apply(w);
  }
}
const racing = new Racing();
const after = await loadProgram(first, racing);
same("a plan that moved under us is read again and then written", [after.notice, after.synced, racing.row("a", "squat").target_weight_kg, racing.days.length], [null, true, 16, 2]);

// the database refuses
class Refusing extends MemoryStore {
  async apply(): Promise<"applied"> {
    throw new Error("permission denied");
  }
}
const refused = await hush(() => loadProgram(first, new Refusing()));
check("a refused write on an empty database says what to check", refused.program === null && refused.notice === NOTICES.waitingFirst);
const holding = new Refusing();
Object.assign(holding, { hash: db.hash, plan: db.plan, days: db.days, exercises: db.exercises });
const kept = await hush(() => loadProgram(first, holding));
check("a refused write keeps the last program on the screen", kept.notice === NOTICES.waiting && kept.program !== null);
let threw = false;
class Silent extends MemoryStore {
  async read(): Promise<never> {
    throw new Error("no answer");
  }
}
await loadProgram(first, new Silent()).catch(() => (threw = true));
check("a database that does not answer is an error and not an empty program", threw);

// fingerprint
check("the fingerprint is stable and notices one digit", (await planHash(first)) === (await planHash(structuredClone(first))) && (await planHash(first)) !== (await planHash(heavier)));

// the files in the folder
const shipped = await loadProgram(readJson("../plan/plan.json"), new MemoryStore());
check("plan/plan.json itself enters", shipped.synced && shipped.notice === null && (shipped.program?.days.length ?? 0) > 0);
