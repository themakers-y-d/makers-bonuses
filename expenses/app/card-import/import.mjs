// card-import/import.mjs — Isracard charges into the hotzaot app.
//
//   node import.mjs --months 2               dry run: prints per card, writes last-run.json, sends nothing
//   node import.mjs --months 2 --post        the same, then writes the rows to the app's database
//   node import.mjs --months 2 --show-browser  watch the login, for debugging
//   node import.mjs --undo-fx <snapshot>      lists the rows a correction run changed that it would put back
//   node import.mjs --undo-fx <snapshot> --post  puts them back (only rows still as the correction left them)
//   node import.mjs --months 2 --post --fix-history --approve <code>  also makes the in-place corrections of
//                                            rows already in the app, ONLY after the owner saw the list a run
//                                            printed and said yes; <code> is the list code printed with it, and
//                                            a list that changed since is refused (exit 1). No run rewrites a
//                                            row without it. The owner says no to a row with a "skip" ack.
//
// Always dry-run first and compare with the Isracard website.
// Exit codes: 0 ok · 1 setup missing · 2 login or scrape failed (NOT retried)
//             3 zero lines · 4 sign convention changed · 5 writing to the database failed
//             6 the rest was written, but foreign-billed charges are held: no usable Bank of
//               Israel rate, an implausible or unverifiable amount, or a charge the app may hold
//               twice, this run or an earlier one (the pending file, lib.mjs fxStatePaths); or an
//               older row could not be corrected, or cannot be fixed by the importer (unproven, a
//               rate near 1, billed in a third currency) until it is acked in fx-ack.json; or a
//               "book" ack was refused; or a row is locked in a package sent to the accountant
//               (red the run it is first listed); or rows already in the app wait for the owner's yes
//               to be corrected in place (fx-history-awaiting-isracard.json, then --fix-history).
//               --undo-fx: some rows were not put back.
//             A dry run exits 6 on the same findings and writes nothing (not the pending file).
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { deriveRows, last4, normalizeVendor, redact as redactSecrets, rateNeeds, loadBoiRates, applyFxCorrections, israelDate, fxStatePaths, parsePending, parseAcks, withPending, nextPending, redPending, undoFxCorrections, parseSnapshot, parseUndone, awaitingFile, attentionEntry, mergeAttention, parseDecided, mergeDecided } from "./lib.mjs";
import { readSecret } from "./secrets.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const months = Number(argv[argv.indexOf("--months") + 1]) || 2;
const POST = flag("--post");
const UNDO = argv.includes("--undo-fx") ? (argv[argv.indexOf("--undo-fx") + 1] ?? "") : null;
const FIX = flag("--fix-history");
const APPROVE = argv.includes("--approve") ? (argv[argv.indexOf("--approve") + 1] ?? "") : null;

// Every secret value read below, so no error message can print one (the scraper
// has echoed login details into its errors before), not to the screen, not to the log.
const SECRETS = [];
const redact = (text) => redactSecrets(text, SECRETS);

function fail(code, msg) {
  console.error(`\n✗ ${redact(msg)}`);
  process.exit(code);
}

// ── secrets: the Mac Keychain or a Windows DPAPI file (secrets.mjs), never a plain file ──
function keychain(service) {
  if (process.platform !== "darwin" && process.platform !== "win32") fail(1, "This importer runs on a Mac or on Windows.");
  const setup = process.platform === "win32" ? "setup-windows.ps1" : "setup-keychain.sh";
  let raw;
  try { raw = readSecret(service); } catch (e) { fail(1, `Reading the secret "${service}" failed: ${String(e.message).slice(0, 200)}`); }
  if (raw == null) fail(1, `No stored secret "${service}". Run ${setup} first.`);
  let parsed;
  try { parsed = JSON.parse(raw); } catch { fail(1, `The secret "${service}" is not the expected JSON. Run ${setup} again.`); }
  for (const v of Object.values(parsed ?? {})) if (typeof v === "string" && v.length >= 4) SECRETS.push(v);
  return parsed;
}

// ── the app's address and public key, from the app's own .env.local ──────────
function appEnv() {
  const p = join(HERE, "..", ".env.local");
  if (!existsSync(p)) fail(1, "../.env.local is missing. The importer reads the app's Supabase address and public key from it. If the app runs on Vercel, run in the app folder: npx vercel env pull .env.local --environment=production --yes");
  const env = {};
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) fail(1, "../.env.local has no NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  return env;
}

// Which cards are business: the owner's answer, saved once in config.json.
function config() {
  const p = join(HERE, "config.json");
  if (!existsSync(p)) return { businessCards: [] };
  try { return JSON.parse(readFileSync(p, "utf8")); } catch { fail(1, "config.json is not valid JSON."); }
}

const cfg = config();

// The state of this computer (lib.mjs fxStatePaths): held charges, the owner's acks, rows put back.
const FXS = fxStatePaths("isracard");
const readIf = (f) => { try { return readFileSync(f, "utf8"); } catch (e) { if (e?.code === "ENOENT") return null; throw e; } };
if (FIX && !POST) { console.error("\n✗ --fix-history writes: run it with --post, after the owner saw the list and said yes."); process.exit(1); }
if (FIX && (!APPROVE || APPROVE.startsWith("--"))) { console.error("\n✗ --fix-history needs --approve <code>: the list code printed with the list the owner said yes to."); process.exit(1); }
const undoneRead = parseUndone(readIf(FXS.undone));
if (undoneRead.error) fail(1, `${FXS.undone} cannot be read (${undoneRead.error}). It lists the rows you put back with --undo-fx, so without it a run could correct them again. Fix it by hand.`);
// The rows the owner decided on through the key of their charge (lib.mjs parseDecided). Without it a
// "no" would come back once the charge left the fetch window.
const decidedRead = parseDecided(readIf(FXS.decided));
if (decidedRead.error) fail(1, `${FXS.decided} cannot be read (${decidedRead.error}). It lists the rows the owner already decided on, so without it a run would ask again about them. Fix it by hand.`);
const saveUndone = (ids, snapshotFile) => {
  const rowsU = { ...undoneRead.rows };
  for (const id of ids) rowsU[id] = { restored_at: new Date().toISOString(), snapshot: snapshotFile };
  mkdirSync(FXS.dir, { recursive: true });
  writeFileSync(`${FXS.undone}.tmp`, JSON.stringify({ version: 1, rows: rowsU }, null, 2));
  renameSync(`${FXS.undone}.tmp`, FXS.undone);
};
// Signed in as the owner, so every database rule stays in force. No service key. Also on a dry run,
// where it only READS: the merchant memory, and the card rows the correction preview needs.
async function signIn() {
  const env = appEnv();
  const app = keychain("hotzaot-app");
  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email: app.email, password: app.password });
  if (error) fail(5, `Signing in to the app failed: ${error.message}. Run the setup again with the right app email and password.`);
  return client;
}

// --undo-fx: the rows a correction run changed go back as its snapshot holds them, ONLY where a row
// still holds exactly what the correction wrote. They are listed in fx-undone.json, so no later run
// corrects them again. Any card company's snapshot; no card login is needed.
if (UNDO !== null) {
  if (!UNDO || UNDO.startsWith("--")) fail(1, "--undo-fx needs the snapshot file a correction run printed (fx-history-before-<date>.json, in " + FXS.dir + ").");
  let text;
  try { text = readFileSync(UNDO, "utf8"); } catch (e) { fail(1, `Reading ${UNDO} failed: ${e instanceof Error ? e.message : String(e)}`); }
  const ps = parseSnapshot(text);
  if (ps.error) fail(1, `${UNDO} is ${ps.error}.`);
  const udb = await signIn();
  console.log(`Undo from ${UNDO}: ${ps.snapshot.rows.length} rows${POST ? "" : " (preview, nothing is written; add --post to put them back)"}`);
  let u;
  try {
    u = await undoFxCorrections(udb, ps.snapshot, { dryRun: true, log: POST ? () => {} : console.log });
    if (POST) {
      // Listed BEFORE they are put back: a run that stops in between must not correct them again.
      if (u.restored.length) saveUndone(u.restored, UNDO);
      u = await undoFxCorrections(udb, ps.snapshot, { dryRun: false });
    }
  } catch (e) {
    fail(5, e instanceof Error ? e.message : String(e));
  }
  await udb.auth.signOut();
  if (POST && u.restored.length) console.log(`${u.restored.length} rows put back. ${FXS.undone} lists them, so no later run corrects them again.`);
  const notBack = u.changed.length + u.locked.length + u.failed.length;
  if (notBack) fail(6, `${notBack} rows ${POST ? "were not put back" : "would not be put back"} (listed above): changed since the correction, in a package sent to the accountant, or refused.`);
  console.log(`${POST ? "Put back" : "Would put back"}: ${u.restored.length}${u.already.length ? `, ${u.already.length} already back` : ""}${u.gone.length ? ` (${u.gone.length} rows are gone)` : ""}.`);
  process.exit(0);
}
const isracard = keychain("hotzaot-isracard");
for (const k of ["id", "card6", "password"]) if (!isracard[k]) fail(1, `The stored Isracard login is missing "${k}". Run the setup again (setup-keychain.sh on a Mac, setup-windows.ps1 on Windows).`);
if (!/^\d{6}$/.test(String(isracard.card6))) fail(1, "card6 must be exactly the 6 digits the Isracard website asks for.");

const start = new Date();
start.setMonth(start.getMonth() - months, 1);
console.log(`Isracard, from ${start.toISOString().slice(0, 10)}${POST ? "" : " (dry run, nothing is written)"}`);

const { createScraper, CompanyTypes } = await import("israeli-bank-scrapers");
const scraper = createScraper({
  companyId: CompanyTypes.isracard,
  startDate: start,
  // Each monthly installment is its own line, which is what the card billed.
  combineInstallments: false,
  showBrowser: flag("--show-browser"),
});

let result;
try {
  result = await scraper.scrape({ id: String(isracard.id), card6Digits: String(isracard.card6), password: String(isracard.password) });
} catch (e) {
  fail(2, `The scraper threw: ${e instanceof Error ? e.message : String(e)}`);
}
// ONE attempt. A few failed logins lock the owner out of the Isracard website.
if (!result?.success) {
  fail(2, `Login or scrape failed: ${result?.errorType ?? "unknown"}\n  ${result?.errorMessage ?? ""}\n  Not retrying: repeated failed logins lock the Isracard website.`);
}
const lines = (result.accounts ?? []).reduce((n, a) => n + (a.txns?.length ?? 0), 0);
// A success with nothing in it is treated as a failure, not as a quiet month.
if (lines === 0) fail(3, "Isracard answered with zero lines. Treated as a failure, not an empty month.");

// Known merchants keep the owner's past decision.
const db = await signIn();
const { data: mem, error: memErr } = await db.from("vendor_memory").select("vendor,scope,category,recognized_pct");
if (memErr) fail(5, `Reading vendor_memory failed: ${memErr.message}`);
const memory = new Map((mem ?? []).map((m) => [normalizeVendor(m.vendor), m]));

// Foreign charges held on earlier runs (no usable bank rate, an implausible amount, a
// charge the app may hold twice) are checked again on every run, however old
// (lib.mjs, the pending file). The owner's acknowledgements live next to it.
const pendingRead = parsePending(readIf(FXS.pending));
const pendingCorrupt = pendingRead.error ?? null; // never overwritten, and the run reds
const pendingPrev = pendingCorrupt ? {} : pendingRead.lines;
if (pendingCorrupt) console.log(`✗ ${FXS.pending} cannot be read (${pendingCorrupt}). It is left as it is; fix it by hand.`);
const acks = parseAcks(readIf(FXS.ack));
for (const e of acks.errors) console.log(`✗ ${FXS.ack}: ${e}.`);
if (acks.errors.length) console.log(`  None of the acks in ${FXS.ack} is used until it is fixed (the importer never rewrites it).`);
const merged = withPending(result.accounts, pendingPrev, "isracard");
if (merged.added) console.log(`${merged.added} held foreign charges from earlier runs are checked again.`);
const savePending = (lines) => {
  if (pendingCorrupt) return;
  mkdirSync(FXS.dir, { recursive: true });
  writeFileSync(`${FXS.pending}.tmp`, JSON.stringify({ version: 1, updated: new Date().toISOString(), lines }, null, 2));
  renameSync(`${FXS.pending}.tmp`, FXS.pending);
};

// Charges billed in a foreign currency are turned into shekels at the Bank of
// Israel rate (lib.mjs): one request per currency, sending only a currency code
// and dates. A failed request writes none of that currency's charges. The
// purchase currencies are fetched too, for the 15% plausibility check.
const billing = rateNeeds(merged.accounts);
const needs = rateNeeds(merged.accounts, { withPurchase: true });
const rates = needs.size ? await loadBoiRates(needs, fetch) : new Map();
for (const [cur, r] of rates) {
  if (!r.error) continue;
  console.log(billing.has(cur)
    ? `✗ The Bank of Israel rate for ${cur} did not load (${r.error}). Charges billed in ${cur} are not written this run.`
    : `  The Bank of Israel rate for ${cur} did not load (${r.error}). Charges bought in ${cur} and billed in shekels are held, since they cannot be checked; billed in a foreign currency, they are written without the check (both listed below).`);
}
const d = deriveRows(merged.accounts, { businessCards: cfg.businessCards, memory, rates, acks: acks.byKey });
const { rows, perCard, skipped, signProblem, fxProblems, converted } = d;
// Amber: written, but worth a look (a "book" amount that could not be checked, or past 15% by
// override_reason). Printed at the end of every run, never red.
const amber = [...d.amber];
process.on("exit", () => { if (amber.length) { console.log(`\nAmber, written but worth a look (${amber.length}):`); for (const a of amber) console.log(`  ${a}`); } });
let pendingNow = nextPending(pendingPrev, d.outcomes, new Date().toISOString());
if (signProblem) fail(4, "No completed line has a negative amount. Either the statement is all refunds (check by eye) or Isracard changed its sign convention, and this tool must be fixed.");

console.log("\nPer card:");
for (const [l4, c] of Object.entries(perCard)) {
  console.log(`  card ...${l4}: ${c.rows} charges, ₪${(c.totalAgorot / 100).toFixed(2)} (${c.scope === "business" ? "business" : "personal"})`);
}
console.log(`Skipped: ${skipped.pending} not yet posted, ${skipped.refund} refunds, ${skipped.zero} zero, ${skipped.undated} without a date, ${skipped.badAmount} unreadable amounts, ${skipped.fxWaiting} foreign charges waiting for their bank rate (next run), ${skipped.fx} foreign charges held (no usable bank rate, or an amount that is implausible or cannot be checked), ${skipped.fxAcked} acknowledged by the owner, ${skipped.fxBooked} written at the amount of your "book" ack`);
for (const p of fxProblems) console.log(`  held, not written: ${p.date} ${p.vendor} ${p.amount} ${p.currency ?? ""} [key ${p.key}]${p.fromPending ? " (from an earlier run)" : ""}: ${p.reason}, ${p.detail}`);
for (const p of d.plausibilitySkipped) console.log(`  plausibility NOT checked: ${p.date} ${p.vendor}: ${p.why}`);
for (const m of d.ackMisuse) console.log(`  ✗ ack refused [key ${m.key}]: ${m.date} ${m.vendor}: ${m.why}`);
for (const a of d.acked) console.log(`  acknowledged, not written: ${a.date} ${a.vendor} [key ${a.key}]: ${a.reason} (ack: ${a.ack})`);
// Why the run is red beyond this run's own lines: the pending file, a bad pending or ack file.
const stateProblems = () => {
  const out = [];
  const red = redPending(pendingNow);
  if (red.length) {
    out.push(`${red.length} foreign charges in ${FXS.pending} are still not written:`);
    for (const e of red) out.push(`    ${e.occurred_at} key ${e.key}: ${e.reason}${e.detail ? `, ${e.detail}` : ""} (since ${e.first_seen})`);
    out.push(`  Each leaves once it is written or fixed, or when you list it in ${FXS.ack} by its key exactly as printed: {"key": "…", "action": "skip", "reason": "…"}. An older row listed as row:<id> is acked by that row:<id> key only, never by its transaction number (the parts of an installment share one). For a charge held as fx_implausible / fx_unverified and an older row, "action": "book" with "amount_shekel", the amount on the statement.`);
  }
  if (pendingCorrupt) out.push(`${FXS.pending} cannot be read, so earlier held charges were not checked.`);
  if (acks.errors.length) out.push(`${FXS.ack} has ${acks.errors.length} bad entries, so none of its acks was used.`);
  return out;
};
// The first and last day of the charges, like connect.mjs prints for the other cards: CONNECT.md reads it.
const isrDays = rows.map((r) => r.occurred_at).filter(Boolean).sort();
if (isrDays.length) console.log(`Dates: ${isrDays[0]} to ${isrDays[isrDays.length - 1]}`);
if (!cfg.businessCards?.length && Object.keys(perCard).length > 1) {
  console.log("\nMore than one card came back. If one of them is a business card, put its last 4 digits in config.json:");
  console.log('  {"businessCards": ["' + Object.keys(perCard)[0] + '"]}');
}
writeFileSync(join(HERE, "last-run.json"), JSON.stringify({ at: new Date().toISOString(), perCard, skipped, fxProblems, rows }, null, 2));
console.log(`\n${rows.length} charges ready. The full list: last-run.json`);

// Saved before anything is written: a run that dies below must not lose them.
if (POST) savePending(pendingNow);

// Same day, same card, same amount, same merchant = the same row, so pulling the
// same two months every morning only adds what is new.
// A charge an older kit wrote at the foreign number ($100 as ₪100) would come
// back with another amount and another key, and be counted twice. It is
// corrected in place instead, and its fixed twin is not inserted; the same charge
// already in the app at another amount (fixed by hand) is kept as it is (lib.mjs
// applyFxCorrections). Older rows with the same bug, of any age, are corrected at
// the rate of their own day. A dry run lists every correction it would make; a real
// run first writes the rows as they were to a snapshot file (--undo-fx).
// No row already in the app is rewritten without the owner's yes: a run lists those corrections with
// a list code (and --post saves them to fx-history-awaiting-isracard.json) and stays red;
// --fix-history --approve <code> makes them only while the list is still the one with that code.
let fixes;
try {
  const labels = Object.keys(perCard).map((l4) => `isracard-${l4}`);
  fixes = await applyFxCorrections(db, {
    rows, converted, txnPrefix: "isracard-", labels, fetcher: fetch, dryRun: !POST,
    acks: acks.byKey, pendingLines: pendingNow, undone: undoneRead.ids, snapshotDir: FXS.dir, provider: "isracard",
    held: fxProblems, fixHistory: FIX, approveCode: APPROVE, ackedLines: d.acked, decidedRows: decidedRead.map,
  });
} catch (e) {
  fail(5, `${e instanceof Error ? e.message : String(e)}. Nothing new was written.`);
}
const saveAwaiting = () => {
  mkdirSync(FXS.dir, { recursive: true });
  if (!fixes.awaiting.length) { if (existsSync(FXS.awaiting)) unlinkSync(FXS.awaiting); return; }
  writeFileSync(`${FXS.awaiting}.tmp`, JSON.stringify(awaitingFile("isracard", fixes.awaiting, new Date().toISOString(), fixes.code), null, 2));
  renameSync(`${FXS.awaiting}.tmp`, FXS.awaiting);
};
// What waits for the owner, for the agent's health check (CONNECT.md / CLAUDE.md): every --post run.
const saveAttention = () => {
  try {
    mkdirSync(FXS.dir, { recursive: true });
    const next = mergeAttention(readIf(FXS.attention), "isracard", attentionEntry(pendingNow, fixes.awaiting.length, new Date().toISOString()));
    writeFileSync(`${FXS.attention}.tmp`, JSON.stringify(next, null, 2));
    renameSync(`${FXS.attention}.tmp`, FXS.attention);
  } catch (e) { console.log(`  (${FXS.attention} could not be written: ${e instanceof Error ? e.message : String(e)})`); }
};
// A decision recorded here is never rewritten; fx-ack.json is never touched.
const saveDecided = () => {
  if (!fixes.decided.length) return;
  mkdirSync(FXS.dir, { recursive: true });
  writeFileSync(`${FXS.decided}.tmp`, JSON.stringify(mergeDecided(decidedRead.rows, fixes.decided), null, 2));
  renameSync(`${FXS.decided}.tmp`, FXS.decided);
};
if (POST) saveAwaiting();
if (POST && !fixes.refused) saveDecided();
if (fixes.refused) fail(1, `--approve ${fixes.refused.given} is not the code of the list now (${fixes.refused.code}): it changed since the owner saw it. Nothing was corrected or written. Show him the list above; only after his yes: node import.mjs --months 2 --post --fix-history --approve ${fixes.refused.code}`);
amber.push(...fixes.history.amber);
pendingNow = nextPending(pendingNow, fixes.rowOutcomes, new Date().toISOString());
// What keeps the run red, beyond the pending file (stateProblems).
const notDone = () => {
  const h = fixes.history;
  const out = [];
  if (skipped.fx) out.push(`${skipped.fx} foreign charges held this run (every run checks them again)`);
  if (fixes.failed.length + h.failed.length) out.push(`${fixes.failed.length + h.failed.length} rows that could not be corrected`);
  if (fixes.conflicts.length + h.conflicts.length) out.push(`${fixes.conflicts.length + h.conflicts.length} charges the app may hold twice`);
  if (h.problems.length) out.push(`${h.problems.length} older rows the importer cannot fix by itself (each needs a "skip" or "book" ack)`);
  if (h.misuse.length + d.ackMisuse.length) out.push(`${h.misuse.length + d.ackMisuse.length} "book" acks refused`);
  if (fixes.newLocked.length) out.push(`${fixes.newLocked.length} rows locked in a package already sent to the accountant (for the accountant; listed this once)`);
  if (fixes.disagree.length) out.push(`${fixes.disagree.length} "book" acks the app's row disagrees with by more than 15% (booked_row_disagrees: fix the row by hand, or "skip")`);
  if (fixes.awaiting.length) out.push(`${fixes.awaiting.length} rows already in the app would be corrected in place and wait for the owner's yes (listed above, list code ${fixes.code}${POST ? `, saved in ${FXS.awaiting}` : ""}). Show him that list. Only after his yes: node import.mjs --months 2 --post --fix-history --approve ${fixes.code}. A row he says no to: the "skip" ack printed next to it, with its row:<id> key`);
  return out;
};
if (!POST) {
  await db.auth.signOut();
  const probs = stateProblems();
  const nd = notDone();
  if (nd.length || probs.length) fail(6, `Dry run: nothing was written, and the pending file was not changed. ${nd.join("; ")}. All are listed above.\n  ${probs.join("\n  ")}`);
  process.exit(0);
}
if (fixes.corrected + fixes.history.corrected + fixes.history.booked) console.log(`Corrected in place: ${fixes.corrected + fixes.history.corrected + fixes.history.booked} charges an earlier version booked at the foreign figure.`);
const toWrite = fixes.toWrite;

const { data: added, error: upErr } = await db
  .from("transactions")
  .upsert(toWrite, { onConflict: "content_fingerprint", ignoreDuplicates: true })
  .select("id");
if (upErr) fail(5, `Writing the new charges failed, none of them was written${fixes.corrected ? ` (the ${fixes.corrected} corrections above were)` : ""}: ${upErr.message}`);
console.log(`Written: ${added?.length ?? 0} new charges (the rest were already there).`);
await db.auth.signOut();
// Written (or already there) = settled, and out of the pending file. A charge left out because the
// app may hold it twice stays in it until the owner sorts it out.
const conflictFps = new Set(fixes.conflicts.map((c) => c.content_fingerprint));
const settled = new Map();
for (const b of d.booked) {
  // Not settled: a book ack the app's row disagrees with, or a row waiting for the owner's yes.
  const un = fixes.unsettled.get(b.content_fingerprint);
  settled.set(b.key, un
    ? { kind: "failed", reason: un.reason, detail: un.detail, line: b.line, last4: b.last4, occurredAt: b.occurredAt }
    : conflictFps.has(b.content_fingerprint)
      ? { kind: "failed", reason: "fx_conflict", detail: "the app may already hold this charge at the foreign figure (listed above)", line: b.line, last4: b.last4, occurredAt: b.occurredAt }
      : { kind: "booked" });
}
pendingNow = nextPending(pendingNow, settled, new Date().toISOString());
savePending(pendingNow);
saveAttention();
const probs = stateProblems();
const nd = notDone();
if (nd.length || probs.length) fail(6, `The rest was written. Not done: ${nd.join("; ")}. All are listed above.\n  ${probs.join("\n  ")}`);
