// card-import/setup-login.mjs — the owner runs this himself, in his own Terminal or PowerShell window,
// never in the chat with the agent:
//   node setup-login.mjs <connection>      for example: node setup-login.mjs leumi
// It asks the login fields of that card company or bank (passwords hidden), stores them encrypted on
// this computer (the Mac Keychain, or a Windows DPAPI file), and reads them back. If the expenses app
// login is not stored yet, it asks for it too. Storing new details removes the connection's ready
// file, so the morning run never tries details nobody has logged in with yet: run connect.mjs with
// --show-browser once after this.
// One Zero: it also sends an SMS code to the phone, the owner types the code here, and what is stored
// is the long-term token the bank gives back, not the code.
import readline from "node:readline";
import { Writable } from "node:stream";
import { existsSync, unlinkSync } from "node:fs";
import { PROVIDERS, secretName, statePaths } from "./providers.mjs";
import { readSecret, writeSecret, hasSecret } from "./secrets.mjs";

const id = process.argv[2];
const p = PROVIDERS[id];
if (!p) {
  console.log(`Which connection? One of: ${Object.keys(PROVIDERS).join(", ")}`);
  process.exit(1);
}
if (process.platform !== "darwin" && process.platform !== "win32") { console.log("Mac or Windows only."); process.exit(1); }
// A NEW connection the library cannot log in to today (providers.mjs, known): nothing is asked, nothing
// stored. One whose details were stored before goes on exactly as before, a new password included.
if (p.known?.state === "blocked" && !hasSecret(secretName(id))) {
  console.log(`${p.he} cannot be connected right now: ${p.known.why} (israeli-bank-scrapers issue ${p.known.issue}, since ${p.known.since}). Nothing was asked and nothing was stored.`);
  process.exit(7);
}

let muted = false;
const out = new Writable({ write(chunk, enc, cb) { if (!muted) process.stdout.write(chunk); cb(); } });
const rl = readline.createInterface({ input: process.stdin, output: out, terminal: !!process.stdin.isTTY });
async function ask(prompt, hidden = false) {
  process.stdout.write(`   ${prompt}: `);
  muted = hidden;
  const a = await new Promise((r) => rl.question("", r));
  if (hidden) process.stdout.write("\n");
  muted = false;
  return String(a ?? "").trim();
}
const stop = (msg) => { console.log(`${msg} Nothing was stored.`); rl.close(); process.exit(1); };

console.log(`\n${p.he}: the website login (read only: the importer never moves money)`);
const v = {};
for (const f of p.fields) {
  v[f.key] = await ask(f.prompt, !!f.hidden);
  if (!v[f.key]) stop("Every field is needed.");
}
if (v.card6 !== undefined && !/^\d{6}$/.test(v.card6)) stop("The card digits must be exactly 6 numbers.");
if (v.phoneNumber !== undefined && !/^\+\d{9,15}$/.test(v.phoneNumber.replace(/[\s-]/g, ""))) stop("The phone number must start with + and the country code, like +972501234567.");

let app = null;
if (!hasSecret("hotzaot-app")) {
  console.log("\nYour login to the expenses app (the same one you use on the phone)");
  const email = await ask("Email");
  const password = await ask("Password (hidden as you type)", true);
  if (!email || !password) stop("Both are needed.");
  app = { email, password };
}

let toStore = v;
if (p.otp) {
  const { createScraper } = await import("israeli-bank-scrapers");
  const phone = v.phoneNumber.replace(/[\s-]/g, "");
  const scraper = createScraper({ companyId: p.company, startDate: new Date() });
  console.log(`\n${p.he} is sending a code by SMS to ${phone.slice(0, 4)}...${phone.slice(-3)}`);
  const sent = await scraper.triggerTwoFactorAuth(phone).catch((e) => ({ success: false, errorMessage: String(e?.message ?? e) }));
  if (!sent?.success) stop(`Sending the code failed: ${sent?.errorMessage ?? "unknown"}.`);
  const code = await ask("The code from the SMS");
  const got = await scraper.getLongTermTwoFactorToken(code).catch((e) => ({ success: false, errorMessage: String(e?.message ?? e) }));
  if (!got?.success || !got.longTermTwoFactorAuthToken) stop(`The code was not accepted: ${got?.errorMessage ?? "unknown"}.`);
  toStore = { email: v.email, password: v.password, otpLongTermToken: got.longTermTwoFactorAuthToken };
}

const name = secretName(id);
// The ready file goes first: from here on the morning waits for one run with a window, even if
// storing fails halfway (new details are never tried alone by the morning).
const ready = statePaths(id).ready;
if (existsSync(ready)) { try { unlinkSync(ready); } catch {} }
if (existsSync(ready)) stop(`Could not delete ${ready}. Nothing was stored.`);
try {
  writeSecret(name, JSON.stringify(toStore));
  if (app) writeSecret("hotzaot-app", JSON.stringify(app));
} catch (e) {
  console.log(`Storing failed: ${String(e?.message ?? e).slice(0, 200)}. Run this window again. Until a run with a window works, the morning does not try this connection.`);
  rl.close(); process.exit(1);
}
for (const k of Object.keys(v)) v[k] = null;
toStore = null; app = null;
rl.close();

let back = null;
try { back = readSecret(name); } catch {}
if (!back || !back.startsWith("{")) { console.log(`Could not read back ${name}.`); process.exit(1); }
back = null;
console.log(`Stored: ${name}`);
if (hasSecret("hotzaot-app")) console.log("Stored: hotzaot-app");
console.log("\nDone. You can close this window and tell Claude it is stored.");
