// card-import/bank.mjs — Bank Hapoalim account lines into the hotzaot app.
//
//   node bank.mjs --months 2                  dry run: prints per account, writes bank-last-run.json, sends nothing
//   node bank.mjs --months 2 --post           the same, then writes the rows to the app's database
//   node bank.mjs --months 2 --show-browser   a visible window, to type an SMS code if the bank asks
//
// Read only on the bank side: the library logs in and reads accounts, balance
// and transactions; nothing here can move money. ONE login attempt, never a
// retry: a few failed logins lock the online account.
// After a failed login a HOLD file is written, and the morning run (no window)
// does not try again until a run with --show-browser succeeds: a wrong password
// must not be tried every morning, or the bank locks the online account.
// Exit codes: 0 ok · 1 setup missing · 2 login or scrape failed (NOT retried)
//             3 zero lines · 5 writing to the database failed · 6 on hold
// Dates are Israeli bank dates read as local midnight: run on Israel time,
// whatever zone the computer is in, or a shifted date books the window twice.
process.env.TZ = "Asia/Jerusalem";
import { readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { deriveBankRows, normalizeVendor } from "./lib.mjs";
import { readSecret } from "./secrets.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const months = Number(argv[argv.indexOf("--months") + 1]) || 2;
const POST = flag("--post");

// Every secret value read below, so no error message can print one.
const SECRETS = [];
const redact = (text) => SECRETS.reduce((s, v) => s.split(v).join("***"), String(text));
function fail(code, msg) {
  console.error(`\n✗ ${redact(msg)}`);
  process.exit(code);
}

function secret(service, setup) {
  if (process.platform !== "darwin" && process.platform !== "win32") fail(1, "This importer runs on a Mac or on Windows.");
  let raw;
  try { raw = readSecret(service); } catch (e) { fail(1, `Reading the secret "${service}" failed: ${String(e.message).slice(0, 200)}`); }
  if (raw == null) fail(1, `No stored secret "${service}". Run ${setup} first.`);
  let parsed;
  try { parsed = JSON.parse(raw); } catch { fail(1, `The secret "${service}" is not the expected JSON. Run ${setup} again.`); }
  for (const v of Object.values(parsed ?? {})) if (typeof v === "string" && v.length >= 4) SECRETS.push(v);
  return parsed;
}

function appEnv() {
  const p = join(HERE, "..", ".env.local");
  if (!existsSync(p)) fail(1, "../.env.local is missing.");
  const env = {};
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) fail(1, "../.env.local has no Supabase address or public key.");
  return env;
}

const HOLD = process.platform === "darwin"
  ? join(process.env.HOME || HERE, "Library", "Application Support", "hotzaot", "bank-hold")
  : join(process.env.LOCALAPPDATA || join(process.env.USERPROFILE || HERE, "AppData", "Local"), "hotzaot", "bank-hold");
if (existsSync(HOLD) && !flag("--show-browser")) {
  fail(6, `On hold since a failed login (${HOLD}). Run once with a window: node bank.mjs --months 2 --show-browser`);
}
const hold = (why) => { try { mkdirSync(dirname(HOLD), { recursive: true }); writeFileSync(HOLD, `${new Date().toISOString()} ${redact(why)}\n`); } catch {} };
// The library does not always say "wrong password" (a refusal shown on the page
// comes back as TIMEOUT or GENERAL_ERROR), so any failed login counts: a refusal
// it does name holds at once, any other failure holds on the SECOND morning in a
// row. At most two tries before a human looks; one bad morning heals by itself.
const STREAK = join(dirname(HOLD), "bank-fail-streak");
// bank-ready: written after the FIRST successful login. The morning run includes
// the bank only once it exists, so the morning never tries before the owner did
// the first run with a window (and with an SMS code, if the bank asked for one).
const READY = join(dirname(HOLD), "bank-ready");
const strike = (why) => {
  let n = 0;
  try { n = Number(readFileSync(STREAK, "utf8")) || 0; } catch {}
  n += 1;
  try { mkdirSync(dirname(STREAK), { recursive: true }); writeFileSync(STREAK, String(n)); } catch {}
  if (n >= 2) hold(why);
  return n >= 2;
};

// B3 runs after B2: card lines in the bank are checked against the charges B2
// brought, and B2 sets up the app login this importer signs in with. Installing
// the bank first and the card later would book every card charge twice.
const APP_SETUP = process.platform === "darwin" ? "setup-keychain.sh" : "setup-windows.ps1";
let hasCard = false;
try { hasCard = readSecret("hotzaot-isracard") != null; } catch { hasCard = false; }
if (!hasCard) fail(1, `The card importer (mission B2) is not set up on this computer. Set it up first (${APP_SETUP}), then the bank.`);
// bank-config.json (its own file, so writing config.json for business cards
// never erases it): { "bankFrom": "YYYY-MM-DD" } when an export file (mission C)
// brought bank lines before that day.
const cfgPath = join(HERE, "bank-config.json");
let BANK_FROM = null;
if (existsSync(cfgPath)) {
  try { BANK_FROM = JSON.parse(readFileSync(cfgPath, "utf8")).bankFrom ?? null; } catch { fail(1, "bank-config.json is not valid JSON."); }
  if (BANK_FROM !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(BANK_FROM))) fail(1, "bank-config.json bankFrom must be YYYY-MM-DD.");
}

const env = appEnv();
const BANK_SETUP = process.platform === "darwin" ? "setup-bank-keychain.sh" : "setup-bank-windows.ps1";
const bank = secret("hotzaot-hapoalim", BANK_SETUP);
if (!bank.userCode || !bank.password) fail(1, `The stored bank login is missing a field. Run ${BANK_SETUP} again.`);

const start = new Date();
start.setMonth(start.getMonth() - months, 1);
console.log(`Bank Hapoalim, from ${start.toISOString().slice(0, 10)}${POST ? "" : " (dry run, nothing is written)"}`);

const { createScraper, CompanyTypes } = await import("israeli-bank-scrapers");
// Our own browser with a saved profile (%LOCALAPPDATA%/hotzaot/bank-profile), so after the
// first SMS code the bank knows this computer and the morning run needs no code.
const { default: puppeteer } = await import("puppeteer");
const SHOW = flag("--show-browser");
const PROFILE = process.platform === "darwin"
  ? join(process.env.HOME || HERE, "Library", "Application Support", "hotzaot", "bank-profile")
  : join(process.env.LOCALAPPDATA || join(process.env.USERPROFILE || HERE, "AppData", "Local"), "hotzaot", "bank-profile");
// No network yet (a computer just woke up) or a profile already in use is not a
// failed login: it fails WITHOUT a hold, and the next morning simply tries.
try {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  await fetch("https://login.bankhapoalim.co.il/", { method: "HEAD", signal: ctl.signal });
  clearTimeout(timer);
} catch (e) {
  fail(7, `The bank's website did not answer (no network?). Nothing was tried: ${e instanceof Error ? e.message : String(e)}`);
}
let browser;
try {
  browser = await puppeteer.launch({ headless: !SHOW, userDataDir: PROFILE, defaultViewport: null, args: ["--lang=he-IL"] });
} catch (e) {
  fail(7, `The browser did not start (another run still open?). Nothing was tried: ${e instanceof Error ? e.message : String(e)}`);
}
const scraper = createScraper({ companyId: CompanyTypes.hapoalim, startDate: start, browser, skipCloseBrowser: true });
if (SHOW) {
  // The library waits 20 seconds for the login to move on; with an SMS code to type, wait 3 minutes.
  const orig = scraper.getLoginOptions.bind(scraper);
  scraper.getLoginOptions = (c) => ({
    ...orig(c),
    postAction: async () => {
      const first = scraper.page.url();
      const until = Date.now() + 180000;
      while (scraper.page.url() === first && Date.now() < until) await new Promise((r) => setTimeout(r, 500));
    },
  });
  console.log("A browser window opens. If the bank sends an SMS code, type it there (you have 3 minutes).");
}
const closeBrowser = () => browser.close().catch(() => {});
process.on("exit", () => { try { browser.process()?.kill(); } catch {} });

let result;
try {
  result = await scraper.scrape({ userCode: String(bank.userCode), password: String(bank.password) });
} catch (e) {
  await closeBrowser();
  const why = e instanceof Error ? e.message : String(e);
  const held = strike(why);
  fail(2, `The scraper threw: ${why}\n  ${held ? "Second failure in a row: the morning run is ON HOLD until a run with --show-browser succeeds." : (existsSync(READY) ? "First failure: the next morning tries ONCE more, then holds." : "The morning run does not include the bank until a run with --show-browser succeeds.")}`);
}
await closeBrowser();
// Only an answer that the login itself was refused puts the mornings on hold:
// those are what lock the account when repeated. A timeout or a generic error
// is retried the next morning.
const LOCKING = ["INVALID_PASSWORD", "CHANGE_PASSWORD", "ACCOUNT_BLOCKED"];
if (!result?.success && LOCKING.includes(String(result?.errorType))) {
  hold(`${result?.errorType} ${result?.errorMessage ?? ""}`);
  fail(2, `The bank refused the login: ${result?.errorType}\n  ${result?.errorMessage ?? ""}\n  The morning run is ON HOLD until a run with --show-browser succeeds (after fixing the password with ${BANK_SETUP}).`);
}
if (!result?.success) {
  const held = strike(`${result?.errorType ?? "unknown"} ${result?.errorMessage ?? ""}`);
  fail(2, `Login or scrape failed: ${result?.errorType ?? "unknown"}\n  ${result?.errorMessage ?? ""}\n  ${held ? "Second failure in a row: the morning run is ON HOLD until a run with --show-browser succeeds." : (existsSync(READY) ? "First failure: the next morning tries ONCE more, then holds." : "The morning run does not include the bank until a run with --show-browser succeeds.")}`);
}
const lines = (result.accounts ?? []).reduce((n, a) => n + (a.txns?.length ?? 0), 0);
if (lines === 0) fail(3, "The bank answered with zero lines. Treated as a failure, not an empty month.");
for (const f of [HOLD, STREAK]) if (existsSync(f)) { try { unlinkSync(f); } catch {} } // a good login clears both
if (!existsSync(READY)) { try { mkdirSync(dirname(READY), { recursive: true }); writeFileSync(READY, new Date().toISOString() + "\n"); console.log("First good login: from now on the morning run includes the bank."); } catch {} }

// Signed in also on a dry run: it only READS (the card charges to check card
// lines against, and the merchant memory). Nothing is written without --post.
let memory = new Map();
let db = null;
let cardRows = [];
let cardFresh = false;
{
  const { createClient } = await import("@supabase/supabase-js");
  const app = secret("hotzaot-app", APP_SETUP);
  db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { error: authErr } = await db.auth.signInWithPassword({ email: app.email, password: app.password });
  if (authErr) fail(5, `Signing in to the app failed: ${authErr.message}`);
  const { data: mem, error: memErr } = await db.from("vendor_memory").select("vendor,scope,category,recognized_pct");
  if (memErr) fail(5, `Reading vendor_memory failed: ${memErr.message}`);
  memory = new Map((mem ?? []).map((m) => [normalizeVendor(m.vendor), m]));
  const since = new Date(start.getTime() - 10 * 86400000).toISOString().slice(0, 10);
  const { data: cards, error: cardErr } = await db.from("transactions").select("occurred_at,amount_gross")
    .eq("source", "card_scan").eq("direction", "expense").gte("occurred_at", since).limit(5000);
  if (cardErr) fail(5, `Reading the card charges failed: ${cardErr.message}`);
  cardRows = cards ?? [];
  // Is B2 working? Its morning run's last-success file, or a card row written in
  // the last 3 days. If not, unmatched card lines are never kept (see lib.mjs).
  const okFile = process.platform === "darwin"
    ? join(process.env.HOME || HERE, "Library", "Logs", "hotzaot-card-sync.last-success")
    : join(process.env.LOCALAPPDATA || join(process.env.USERPROFILE || HERE, "AppData", "Local"), "hotzaot", "card-sync.last-success");
  const fresh = (ms) => Number.isFinite(ms) && Date.now() - ms < 3 * 86400000;
  let fileMs = NaN;
  try { fileMs = statSync(okFile).mtimeMs; } catch {}
  const { data: newest } = await db.from("transactions").select("created_at").eq("source", "card_scan").order("created_at", { ascending: false }).limit(1);
  cardFresh = fresh(fileMs) || fresh(Date.parse(newest?.[0]?.created_at ?? ""));
}

const { rows, perAccount, skipped, waiting, leftOut } = deriveBankRows(result.accounts, { memory, cardRows, cardFresh, from: BANK_FROM });
console.log("\nPer account:");
for (const [acct, a] of Object.entries(perAccount)) {
  console.log(`  account ...${acct}: ${a.out} out, ₪${(a.outAgorot / 100).toFixed(2)} | ${a.in} in, ₪${(a.inAgorot / 100).toFixed(2)}`);
}
console.log(`Card lines: ${skipped.cardMatched} matched a card charge B2 brought (skipped), ${skipped.cardRefund} card refunds, ${skipped.cardBill} Isracard bills, ${skipped.cardDeferred} not matched yet (left for a later morning)`);
if (!cardFresh) console.log("The card importer (B2) has not run in 3 days: card lines with no match wait, none is kept until it runs again.");
console.log(`Kept, waiting for the owner on the phone: ${waiting.network} card lines B2 never brought, ${waiting.other} bills of a card company the app does not pull`);
console.log(`Left out: ${skipped.savings} savings or own-account moves (not spending, not income)`);
for (const l of leftOut) console.log(`    ${String(l.date).slice(0, 10)}  ₪${l.amount.toFixed(2)}  ${l.description}`);
if (BANK_FROM) console.log(`${skipped.beforeFrom} lines before ${BANK_FROM} left out (bank-config.json: they came from an export file).`);
console.log(`Skipped: ${skipped.pending} not yet posted, ${skipped.zero} zero, ${skipped.undated} without a date, ${skipped.badAmount} unreadable amounts`);
writeFileSync(join(HERE, "bank-last-run.json"), JSON.stringify({ at: new Date().toISOString(), perAccount, skipped, leftOut, rows }, null, 2));
console.log(`\n${rows.length} lines ready. The full list: bank-last-run.json`);

if (!POST) { await db.auth.signOut(); process.exit(0); }

const { data: added, error: upErr } = await db
  .from("transactions")
  .upsert(rows, { onConflict: "content_fingerprint", ignoreDuplicates: true })
  .select("id");
if (upErr) fail(5, `Writing failed, nothing was written: ${upErr.message}`);
console.log(`Written: ${added?.length ?? 0} new lines (the rest were already there).`);
await db.auth.signOut();
