// card-import/connect.mjs — one card company or bank into the hotzaot app. Which one: --provider,
// an id from providers.mjs (Bank Hapoalim when it is left out, as bank.mjs always was).
//
//   node connect.mjs --provider leumi --months 2                 dry run: prints per account, writes <id>-last-run.json, sends nothing
//   node connect.mjs --provider leumi --months 2 --post          the same, then writes the rows to the app's database
//   node connect.mjs --provider leumi --months 2 --show-browser  a visible window, to type an SMS code if the site asks
//   node connect.mjs --provider leumi --replay                   no login: the lines of today's last run again, through
//                                                                the rules and bank-config.json (the fitting step)
//
// Isracard is pulled by import.mjs, not here.
// Read only on the bank side: the library logs in and reads accounts and lines; nothing here can
// move money. ONE login attempt, never a retry: a few failed logins lock the online account.
// The morning run (no window) includes a connection only after one run with --show-browser succeeded
// (its ready file), and after a failed login it holds: a refusal the site names holds at once, any
// other failure on the second morning in a row. A hold ends with one good run with --show-browser.
// Exit codes: 0 ok · 1 setup missing · 2 login or scrape failed (NOT retried) · 3 zero lines
//             4 sign convention changed · 5 writing to the database failed · 6 on hold · 7 nothing was tried
// Dates are Israeli dates read as local midnight: run on Israel time, whatever zone the computer is
// in, or a shifted date books the window twice.
process.env.TZ = "Asia/Jerusalem";
import { readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { deriveBankRows, deriveRows, normalizeVendor, cardBillCoverage, cardTxnPrefix, redact as redactSecrets } from "./lib.mjs";
import { readSecret } from "./secrets.mjs";
import { PROVIDERS, credentialsFor, secretName, statePaths, connectedCards, isStored, isBlocked, due } from "./providers.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const months = Number(opt("--months")) || 2;
const POST = flag("--post");
const SHOW = flag("--show-browser");
const ID = opt("--provider") ?? "hapoalim";
const REPLAY = flag("--replay");

// Every secret value read below, so no error message can print one.
const SECRETS = [];
const redact = (text) => redactSecrets(text, SECRETS);
function fail(code, msg) {
  console.error(`\n✗ ${redact(msg)}`);
  process.exit(code);
}

const P = PROVIDERS[ID];
if (!P) fail(1, `No such connection: ${ID}. Known: ${Object.keys(PROVIDERS).join(" ")}`);
if (ID === "isracard") fail(1, "Isracard is pulled by import.mjs (node import.mjs --months 2).");
// A NEW connection the library cannot log in to today is not tried at all (providers.mjs, known).
// One whose details were stored before goes on exactly as before (see isBlocked in providers.mjs).
if (isBlocked(ID) && !isStored(ID)) {
  fail(7, `${P.he} cannot be connected right now: ${P.known.why} (israeli-bank-scrapers issue ${P.known.issue}, since ${P.known.since}). Nothing was tried. Its monthly bill or lines stay in the bank as they are.`);
}
const SETUP = `node setup-login.mjs ${ID}`;
const APP_SETUP = `node setup-login.mjs ${ID} (it asks for the app login when it is missing)`;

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

const S = statePaths(ID);
// The lines as the site returned them, kept for one day so the fitting step can try the owner's
// wording without logging in again. Next to the code, never inside a vault.
const RAW = join(HERE, `${ID}-raw.json`);
if (existsSync(S.hold) && !SHOW && !REPLAY) {
  fail(6, `On hold since a failed login (${S.hold}). Run once with a window: node connect.mjs --provider ${ID} --months 2 --show-browser`);
}
const hold = (why) => { try { mkdirSync(S.dir, { recursive: true }); writeFileSync(S.hold, `${new Date().toISOString()} ${redact(why)}\n`); } catch {} };
// The library does not always say "wrong password" (a refusal shown on the page comes back as
// TIMEOUT or GENERAL_ERROR), so any failed login counts. At most two tries before a human looks.
const strike = (why) => {
  let n = 0;
  try { n = Number(readFileSync(S.streak, "utf8")) || 0; } catch {}
  n += 1;
  try { mkdirSync(S.dir, { recursive: true }); writeFileSync(S.streak, String(n)); } catch {}
  if (n >= 2) hold(why);
  return n >= 2;
};
const nextMorning = (held) => held
  ? "Second failure in a row: the morning run is ON HOLD until a run with --show-browser succeeds."
  : (existsSync(S.ready) ? "First failure: the next morning tries ONCE more, then holds." : "The morning run does not include this connection until a run with --show-browser succeeds.");

// The owner's wording from the fitting step, and the day lines start from (bank-config.json, its own
// file, so writing config.json for business cards never erases it). Top-level keys are for every
// bank; a key per bank id ("leumi": {...}) adds to them. bankFrom: the day after the last line an
// export file (mission C) brought, so those lines never come in twice.
const cfgPath = join(HERE, "bank-config.json");
let bankCfg = {};
if (existsSync(cfgPath)) {
  try { bankCfg = JSON.parse(readFileSync(cfgPath, "utf8")) ?? {}; } catch { fail(1, "bank-config.json is not valid JSON."); }
}
const mine = bankCfg[ID] ?? {};
const words = (k) => [...(bankCfg[k] ?? []), ...(mine[k] ?? [])];
const BANK_FROM = mine.bankFrom ?? bankCfg.bankFrom ?? null;
if (BANK_FROM !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(BANK_FROM))) fail(1, "bank-config.json bankFrom must be YYYY-MM-DD.");

// A bank after the cards: card lines in the bank are checked against the charges the card
// connections brought. Setting up a bank before its cards would book every card charge twice.
// "cards": "none" in bank-config.json is the owner saying no card of his can be connected: then
// every card line and bill in the bank is kept, waiting for him.
let cards = [];
if (P.kind === "bank") {
  cards = connectedCards();
  if (!cards.length && bankCfg.cards !== "none") {
    fail(1, "No card company is connected on this computer yet. Connect the cards first (mission B2), then the bank. If no card of the owner can be connected, write \"cards\": \"none\" in bank-config.json.");
  }
}

const env = appEnv();
const stored = secret(secretName(ID), SETUP);
const creds = credentialsFor(ID, stored);
for (const [k, v] of Object.entries(creds)) if (!v) fail(1, `The stored ${P.he} login is missing "${k}". Run ${SETUP} again.`);

const start = new Date();
start.setMonth(start.getMonth() - months, 1);
console.log(`${P.he} (${ID}), from ${start.toISOString().slice(0, 10)}${POST ? "" : " (dry run, nothing is written)"}${P.proven ? "" : ". Not tried with a real account in this kit yet: this run is the test."}`);

let result;
if (REPLAY) {
  let raw = null;
  try { raw = JSON.parse(readFileSync(RAW, "utf8")); } catch {}
  if (!raw || Date.now() - Date.parse(raw.at) > 86400000) fail(1, `No lines from a run in the last day (${RAW.split(/[\\/]/).pop()}). Run once without --replay.`);
  result = { success: true, accounts: raw.accounts };
  console.log(`Replaying the lines of ${raw.at} (no login).`);
} else {
  // No network yet (a computer just woke up) or a profile already in use is not a failed login: it
  // fails WITHOUT a hold, and the next morning simply tries.
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    await fetch(P.host, { method: "HEAD", signal: ctl.signal });
    clearTimeout(timer);
  } catch (e) {
    fail(7, `The website of ${P.he} did not answer (no network?). Nothing was tried: ${e instanceof Error ? e.message : String(e)}`);
  }

  const { createScraper } = await import("israeli-bank-scrapers");
  let browser = null;
  let scraper;
  if (P.browserless) {
    scraper = createScraper({ companyId: P.company, startDate: start });
  } else {
    // Our own browser with a saved profile, so after the first SMS code the site knows this computer
    // and the morning run needs no code.
    const { default: puppeteer } = await import("puppeteer");
    try {
      browser = await puppeteer.launch({ headless: !SHOW, userDataDir: S.profile, defaultViewport: null, args: ["--lang=he-IL"] });
    } catch (e) {
      fail(7, `The browser did not start (another run still open?). Nothing was tried: ${e instanceof Error ? e.message : String(e)}`);
    }
    scraper = createScraper({ companyId: P.company, startDate: start, browser, skipCloseBrowser: true, combineInstallments: false });
    if (SHOW) {
      const orig = scraper.getLoginOptions.bind(scraper);
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      scraper.getLoginOptions = (c) => {
        const o = orig(c);
        if (ID === "hapoalim") {
          // Proven on real accounts: the library waits 20 seconds for the login to move on; with an
          // SMS code to type, wait up to 3 minutes for the page to change.
          return { ...o, postAction: async () => {
            const first = scraper.page.url();
            const until = Date.now() + 180000;
            while (scraper.page.url() === first && Date.now() < until) await sleep(500);
          } };
        }
        // Any other site: its own wait after the login, given up to 3 minutes. Waiting again never
        // sends the password again; when the time is up, the library judges the login by the page.
        return { ...o, postAction: async () => {
          const until = Date.now() + 180000;
          while (Date.now() < until) {
            try { if (o.postAction) await o.postAction(); return; } catch { await sleep(2000); }
          }
        } };
      };
      console.log("A browser window opens. If the site sends a code, by SMS or in its app, type it there (you have 3 minutes).");
    }
  }
  const closeBrowser = () => (browser ? browser.close().catch(() => {}) : Promise.resolve());
  process.on("exit", () => { try { browser?.process()?.kill(); } catch {} });

  try {
    result = await scraper.scrape(creds);
  } catch (e) {
    await closeBrowser();
    const why = e instanceof Error ? e.message : String(e);
    fail(2, `The scraper threw: ${why}\n  ${nextMorning(strike(why))}`);
  }
  await closeBrowser();
  // A refusal the site names is what locks the account when repeated: it holds at once.
  const LOCKING = ["INVALID_PASSWORD", "CHANGE_PASSWORD", "ACCOUNT_BLOCKED", "INVALID_OTP"];
  if (!result?.success && LOCKING.includes(String(result?.errorType))) {
    hold(`${result?.errorType} ${result?.errorMessage ?? ""}`);
    fail(2, `${P.he} refused the login: ${result?.errorType}\n  ${result?.errorMessage ?? ""}\n  The morning run is ON HOLD until a run with --show-browser succeeds (after fixing the details with ${SETUP}).`);
  }
  if (!result?.success) {
    const why = `${result?.errorType ?? "unknown"} ${result?.errorMessage ?? ""}`;
    fail(2, `Login or scrape failed: ${result?.errorType ?? "unknown"}\n  ${result?.errorMessage ?? ""}\n  ${nextMorning(strike(why))}`);
  }
  const lines = (result.accounts ?? []).reduce((n, a) => n + (a.txns?.length ?? 0), 0);
  if (lines === 0) fail(3, `${P.he} answered with zero lines. Treated as a failure, not an empty month.`);
  for (const f of [S.hold, S.streak]) if (existsSync(f)) { try { unlinkSync(f); } catch {} } // a good login clears both
  if (!existsSync(S.ready)) { try { mkdirSync(S.dir, { recursive: true }); writeFileSync(S.ready, new Date().toISOString() + "\n"); console.log("First good login: from now on the morning run includes this connection."); } catch {} }
  writeFileSync(RAW, JSON.stringify({ at: new Date().toISOString(), accounts: result.accounts }));
}

// Signed in also on a dry run: it only READS (the card charges to check card lines against, and the
// merchant memory). Nothing is written without --post.
const { createClient } = await import("@supabase/supabase-js");
const app = secret("hotzaot-app", APP_SETUP);
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const { error: authErr } = await db.auth.signInWithPassword({ email: app.email, password: app.password });
if (authErr) fail(5, `Signing in to the app failed: ${authErr.message}`);
const { data: mem, error: memErr } = await db.from("vendor_memory").select("vendor,scope,category,recognized_pct");
if (memErr) fail(5, `Reading vendor_memory failed: ${memErr.message}`);
const memory = new Map((mem ?? []).map((m) => [normalizeVendor(m.vendor), m]));

let rows;
let report;
if (P.kind === "card") {
  let cfg = { businessCards: [] };
  const cp = join(HERE, "config.json");
  if (existsSync(cp)) { try { cfg = JSON.parse(readFileSync(cp, "utf8")); } catch { fail(1, "config.json is not valid JSON."); } }
  const d = deriveRows(result.accounts, { label: ID, businessCards: cfg.businessCards, memory });
  if (d.signProblem) fail(4, `No completed line has a negative amount. Either the statement is all refunds (check by eye) or ${P.he} changed its sign convention, and this tool must be fixed.`);
  rows = d.rows;
  console.log("\nPer card:");
  for (const [l4, c] of Object.entries(d.perCard)) console.log(`  card ...${l4}: ${c.rows} charges, ₪${(c.totalAgorot / 100).toFixed(2)} (${c.scope})`);
  console.log(`Skipped: ${d.skipped.pending} not yet posted, ${d.skipped.refund} refunds, ${d.skipped.zero} zero, ${d.skipped.undated} without a date, ${d.skipped.badAmount} unreadable amounts`);
  const days = rows.map((r) => r.occurred_at).sort();
  if (days.length) console.log(`Dates: ${days[0]} to ${days[days.length - 1]}`);
  report = { perCard: d.perCard, skipped: d.skipped };

  // A card connected after a bank: the bank may hold this company's old bills, now counted twice.
  if (due().some((b) => PROVIDERS[b].kind === "bank")) console.log(`A bank is connected too. If it was connected before ${P.he}, check its old bills: node old-bills.mjs ${ID}`);
} else {
  const since = new Date(start.getTime() - 10 * 86400000).toISOString().slice(0, 10);
  const { data: cardData, error: cardErr } = await db.from("transactions").select("occurred_at,amount_gross")
    .eq("source", "card_scan").eq("direction", "expense").gte("occurred_at", since).limit(5000);
  if (cardErr) fail(5, `Reading the card charges failed: ${cardErr.message}`);
  // Are the card connections working? A last-success file of one of them, or a card row written in
  // the last 3 days. If not, unmatched card lines are never kept (see lib.mjs).
  const fresh = (ms) => Number.isFinite(ms) && Date.now() - ms < 3 * 86400000;
  const okFile = (c) => (c === "isracard"
    ? (process.platform === "darwin" ? join(process.env.HOME || HERE, "Library", "Logs", "hotzaot-card-sync.last-success") : join(S.dir, "card-sync.last-success"))
    : statePaths(c).lastSuccess);
  const okFiles = cards.map(okFile);
  let cardFresh = okFiles.some((f) => { try { return fresh(statSync(f).mtimeMs); } catch { return false; } });
  const { data: newest } = await db.from("transactions").select("created_at").eq("source", "card_scan").order("created_at", { ascending: false }).limit(1);
  cardFresh = cardFresh || fresh(Date.parse(newest?.[0]?.created_at ?? ""));
  if (bankCfg.cards === "none" && !cards.length) cardFresh = true; // nothing will ever come from a card: keep what is unmatched
  // Which monthly card bills in the bank to skip, and for which days. Every card company this
  // computer ever pulled counts, not only the ones connected right now: one whose details are being
  // stored again, or that was stopped, still brought its charges one by one. Its bill is skipped only
  // for the days its charges cover: from 30 days after its oldest charge in the app (an older bill
  // paid for purchases before that, and is their only record), and, once stopped, up to 35 days after
  // its last good morning (a later bill is new spending again). The owner's own bill words from the
  // fitting step (cardBillWords) are always skipped.
  const bills = [];
  for (const c of Object.keys(PROVIDERS).filter((k) => PROVIDERS[k].kind === "card")) {
    let okMs = null;
    try { okMs = statSync(okFile(c)).mtimeMs; } catch {}
    const connected = cards.includes(c), stored = isStored(c);
    if (!connected && !stored && okMs === null) continue;
    const { data: oldest, error: oErr } = await db.from("transactions").select("occurred_at").eq("source", "card_scan")
      .like("card_txn_id", `${cardTxnPrefix(c)}%`).order("occurred_at", { ascending: true }).limit(1);
    if (oErr) fail(5, `Reading the card charges failed: ${oErr.message}`);
    const first = Date.parse(oldest?.[0]?.occurred_at ?? "");
    const cov = cardBillCoverage({ connected, stored, okMs, firstMs: Number.isFinite(first) ? first : null });
    if (cov) bills.push({ words: PROVIDERS[c].billWords ?? [], ...cov });
  }
  const d = deriveBankRows(result.accounts, {
    label: ID, memory, cardRows: cardData ?? [], cardFresh, from: BANK_FROM,
    bills, billWords: words("cardBillWords").length ? words("cardBillWords") : undefined,
    cardLineWords: words("cardLineWords"), leaveOutWords: words("leaveOutWords"),
  });
  rows = d.rows;
  const { skipped, waiting, leftOut } = d;
  console.log("\nPer account:");
  for (const [acct, a] of Object.entries(d.perAccount)) {
    console.log(`  account ...${acct}: ${a.out} out, ₪${(a.outAgorot / 100).toFixed(2)} | ${a.in} in, ₪${(a.inAgorot / 100).toFixed(2)}`);
  }
  console.log(`Connected cards: ${cards.length ? cards.map((c) => PROVIDERS[c].he).join(", ") : "none"}`);
  console.log(`Card lines: ${skipped.cardMatched} matched a card charge already in the app (skipped), ${skipped.cardRefund} card refunds, ${skipped.cardBill} monthly bills of a connected card (skipped), ${skipped.cardDeferred} not matched yet (left for a later morning)`);
  if (!cardFresh) console.log("No card connection ran in 3 days: card lines with no match wait, none is kept until one runs again.");
  console.log(`Kept, waiting for the owner on the phone: ${waiting.network} card lines no connection brought, ${waiting.other} bills of a card company the app does not pull`);
  console.log(`Left out: ${skipped.savings} savings or own-account moves (not spending, not income)`);
  for (const l of leftOut) console.log(`    ${String(l.date).slice(0, 10)}  ₪${l.amount.toFixed(2)}  ${l.description}`);
  if (BANK_FROM) console.log(`${skipped.beforeFrom} lines before ${BANK_FROM} left out (bank-config.json: they came from an export file).`);
  console.log(`Skipped: ${skipped.pending} not yet posted, ${skipped.zero} zero, ${skipped.undated} without a date, ${skipped.badAmount} unreadable amounts`);
  report = { perAccount: d.perAccount, skipped, waiting, leftOut };
}
const runFile = join(HERE, ID === "hapoalim" ? "bank-last-run.json" : `${ID}-last-run.json`);
writeFileSync(runFile, JSON.stringify({ at: new Date().toISOString(), provider: ID, ...report, rows }, null, 2));
console.log(`\n${rows.length} lines ready. The full list: ${runFile.split(/[\\/]/).pop()}`);

if (!POST) { await db.auth.signOut(); process.exit(0); }
if (REPLAY) { await db.auth.signOut(); fail(1, "--replay never writes: run --post on its own, which logs in once more and is also the proof that the morning works without a code."); }

// Same day, same account, same amount, same text = the same row, so pulling the same two months
// every morning only adds what is new.
const { data: added, error: upErr } = await db
  .from("transactions")
  .upsert(rows, { onConflict: "content_fingerprint", ignoreDuplicates: true })
  .select("id");
if (upErr) fail(5, `Writing failed, nothing was written: ${upErr.message}`);
console.log(`Written: ${added?.length ?? 0} new lines (the rest were already there).`);
await db.auth.signOut();
