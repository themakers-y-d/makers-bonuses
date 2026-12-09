// card-import/import.mjs — Isracard charges into the hotzaot app.
//
//   node import.mjs --months 2               dry run: prints per card, writes last-run.json, sends nothing
//   node import.mjs --months 2 --post        the same, then writes the rows to the app's database
//   node import.mjs --months 2 --show-browser  watch the login, for debugging
//
// Always dry-run first and compare with the Isracard website.
// Exit codes: 0 ok · 1 setup missing · 2 login or scrape failed (NOT retried)
//             3 zero lines · 4 sign convention changed · 5 writing to the database failed
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { deriveRows, last4, normalizeVendor, redact as redactSecrets } from "./lib.mjs";
import { readSecret } from "./secrets.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const months = Number(argv[argv.indexOf("--months") + 1]) || 2;
const POST = flag("--post");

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
const env = POST ? appEnv() : null;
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

// Known merchants keep the owner's past decision. Read only when posting,
// because only then are we signed in.
let memory = new Map();
let db = null;
if (POST) {
  const { createClient } = await import("@supabase/supabase-js");
  const app = keychain("hotzaot-app");
  db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  // Signed in as the owner, so every database rule stays in force. No service key.
  const { error: authErr } = await db.auth.signInWithPassword({ email: app.email, password: app.password });
  if (authErr) fail(5, `Signing in to the app failed: ${authErr.message}. Run the setup again with the right app email and password.`);
  const { data: mem, error: memErr } = await db.from("vendor_memory").select("vendor,scope,category,recognized_pct");
  if (memErr) fail(5, `Reading vendor_memory failed: ${memErr.message}`);
  memory = new Map((mem ?? []).map((m) => [normalizeVendor(m.vendor), m]));
}

const { rows, perCard, skipped, signProblem } = deriveRows(result.accounts, { businessCards: cfg.businessCards, memory });
if (signProblem) fail(4, "No completed line has a negative amount. Either the statement is all refunds (check by eye) or Isracard changed its sign convention, and this tool must be fixed.");

console.log("\nPer card:");
for (const [l4, c] of Object.entries(perCard)) {
  console.log(`  card ...${l4}: ${c.rows} charges, ₪${(c.totalAgorot / 100).toFixed(2)} (${c.scope === "business" ? "business" : "personal"})`);
}
console.log(`Skipped: ${skipped.pending} not yet posted, ${skipped.refund} refunds, ${skipped.zero} zero, ${skipped.undated} without a date, ${skipped.badAmount} unreadable amounts`);
// The first and last day of the charges, like connect.mjs prints for the other cards: CONNECT.md reads it.
const isrDays = rows.map((r) => r.occurred_at).filter(Boolean).sort();
if (isrDays.length) console.log(`Dates: ${isrDays[0]} to ${isrDays[isrDays.length - 1]}`);
if (!cfg.businessCards?.length && Object.keys(perCard).length > 1) {
  console.log("\nMore than one card came back. If one of them is a business card, put its last 4 digits in config.json:");
  console.log('  {"businessCards": ["' + Object.keys(perCard)[0] + '"]}');
}
writeFileSync(join(HERE, "last-run.json"), JSON.stringify({ at: new Date().toISOString(), perCard, skipped, rows }, null, 2));
console.log(`\n${rows.length} charges ready. The full list: last-run.json`);

if (!POST) process.exit(0);

// Same day, same card, same amount, same merchant = the same row, so pulling the
// same two months every morning only adds what is new.
const { data: added, error: upErr } = await db
  .from("transactions")
  .upsert(rows, { onConflict: "content_fingerprint", ignoreDuplicates: true })
  .select("id");
if (upErr) fail(5, `Writing failed, nothing was written: ${upErr.message}`);
console.log(`Written: ${added?.length ?? 0} new charges (the rest were already there).`);
await db.auth.signOut();
