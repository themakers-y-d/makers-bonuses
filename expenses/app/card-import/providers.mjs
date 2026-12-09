// card-import/providers.mjs — every card company and bank the importer can connect, in one place.
// The setup scripts, connect.mjs and the morning run all read this file, so a new bank is one row here.
//
//   node providers.mjs list            id, kind, Hebrew name, proven, known problem (tab separated)
//   node providers.mjs fields <id>     the login fields the setup window asks: key, hidden (1/0), prompt
//   node providers.mjs due             the connections the morning run pulls, cards first, then banks
//   node providers.mjs paths <id>      what stopping a connection deletes (its secret, ready file, profile)
//
// The logins themselves come from israeli-bank-scrapers (pinned in package.json). "proven" means a
// real account logged in with this kit's code. Every other row uses the same library and the same
// safety rules, but nobody logged in to it with this kit yet: the owner's first run is the test.
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hasSecret } from "./secrets.mjs";

const F = {
  id: { key: "id", prompt: "ID number (תעודת זהות)" },
  card6: { key: "card6", prompt: "The 6 card digits the website asks for" },
  userCode: { key: "userCode", prompt: "User code (קוד משתמש)" },
  username: { key: "username", prompt: "Username (שם משתמש)" },
  nationalID: { key: "nationalID", prompt: "ID number (תעודת זהות)" },
  num: { key: "num", prompt: "Identification code (קוד מזהה) from the bank" },
  email: { key: "email", prompt: "Email" },
  phone: { key: "phoneNumber", prompt: "Mobile number, in the form +972501234567" },
  password: { key: "password", prompt: "Password (hidden as you type)", hidden: true },
};

// known: what the library's own issue tracker (github.com/eshaham/israeli-bank-scrapers) says about
// this connection right now, checked 09.12.2026 on 6.8.0-6.13.0. "blocked": a login cannot work today,
// so a NEW connection is not tried (setup-login.mjs and connect.mjs exit 7, nothing tried) and the
// card's bill stays in the bank as one line. One stored before goes on as before (isBlocked).
// "unstable": people report it failing part of the time; the first run is the test, and two failed
// mornings in a row hold it as for any connection. A newer kit may lift a block; this one never guesses.
// billWords: how this card company's monthly bill is worded in a bank statement. When the card is
// connected, that bill is skipped (its charges came one by one); when it is not, the bill is kept.
// host: a page to check the network with before any login, so "no network" is never a failed login.
export const PROVIDERS = {
  isracard: { kind: "card", he: "ישראכרט", company: "isracard", proven: true, fields: [F.id, F.card6, F.password],
    billWords: ["ישראכרט", "isracard"], host: "https://digital.isracard.co.il/" },
  amex: { kind: "card", he: "אמריקן אקספרס", company: "amex", proven: false, fields: [F.id, F.card6, F.password],
    billWords: ["אמריקן אקספרס", "אמקס", "amex", "american express"], host: "https://he.americanexpress.co.il/" },
  max: { kind: "card", he: "מקס", company: "max", proven: false, known: { state: "blocked", since: "2026-12-07", issue: 1238, why: "Max shows a robot check (hCaptcha) to automated browsers before the login page" }, fields: [F.username, F.password],
    billWords: ["מקס איט", "max it", "לאומי קארד"], host: "https://www.max.co.il/" },
  visaCal: { kind: "card", he: "כאל", company: "visaCal", proven: false, fields: [F.username, F.password],
    billWords: ["כאל", "ויזה כאל", "כרטיסי אשראי לישראל"], host: "https://www.cal-online.co.il/" },

  hapoalim: { kind: "bank", he: "בנק הפועלים", company: "hapoalim", proven: true, fields: [F.userCode, F.password],
    host: "https://login.bankhapoalim.co.il/" },
  leumi: { kind: "bank", he: "בנק לאומי", company: "leumi", proven: false, known: { state: "unstable", since: "2026-10-18", issue: 1204, why: "the Leumi home page often loads too slowly and the account number is sometimes not found" }, fields: [F.username, F.password],
    host: "https://www.leumi.co.il/" },
  discount: { kind: "bank", he: "בנק דיסקונט", company: "discount", proven: false, fields: [F.id, F.password, F.num],
    host: "https://start.telebank.co.il/" },
  mercantile: { kind: "bank", he: "בנק מרכנתיל", company: "mercantile", proven: false, fields: [F.id, F.password, F.num],
    host: "https://start.telebank.co.il/" },
  mizrahi: { kind: "bank", he: "בנק מזרחי טפחות", company: "mizrahi", proven: false, fields: [F.username, F.password],
    host: "https://www.mizrahi-tefahot.co.il/" },
  beinleumi: { kind: "bank", he: "הבנק הבינלאומי", company: "beinleumi", proven: false, known: { state: "unstable", since: "2026-11-23", issue: 1227, why: "reported working only with a visible window, while the morning run is hidden" }, fields: [F.username, F.password],
    host: "https://online.fibi.co.il/" },
  otsarHahayal: { kind: "bank", he: "בנק אוצר החייל", company: "otsarHahayal", proven: false, known: { state: "blocked", since: "2026-11-09", issue: 1221, why: "the login page moved and the library loops on it" }, fields: [F.username, F.password],
    host: "https://online.bankotsar.co.il/" },
  massad: { kind: "bank", he: "בנק מסד", company: "massad", proven: false, fields: [F.username, F.password],
    host: "https://online.bankmassad.co.il/" },
  pagi: { kind: "bank", he: "בנק פאג\"י", company: "pagi", proven: false, fields: [F.username, F.password],
    host: "https://online.pagi.co.il/" },
  yahav: { kind: "bank", he: "בנק יהב", company: "yahav", proven: false, fields: [F.username, F.nationalID, F.password],
    host: "https://login.yahav.co.il/" },
  // One Zero logs in with no browser, and asks for an SMS code once: setup-login.mjs trades it for a
  // long-term token, which is what is stored (with the email and password), never the code itself.
  oneZero: { kind: "bank", he: "וואן זירו", company: "oneZero", proven: false, known: { state: "blocked", since: "2026-10-24", issue: 1144, why: "One Zero answers the library with a Cloudflare 403 before the SMS code is sent" }, fields: [F.email, F.password, F.phone],
    otp: true, browserless: true, host: "https://identity.tfd-bank.com/" },
};

// What the library calls each stored field. Only Isracard's 6 digits differ (stored as card6 since
// the first version, so existing installs keep working).
export function credentialsFor(id, stored) {
  const p = PROVIDERS[id];
  const c = {};
  for (const f of p.fields) c[f.key === "card6" ? "card6Digits" : f.key] = String(stored[f.key] ?? "");
  if (p.otp) { delete c.phoneNumber; c.otpLongTermToken = String(stored.otpLongTermToken ?? ""); }
  return c;
}

export const secretName = (id) => `hotzaot-${id}`;

// Where each connection keeps its state on this computer. Bank Hapoalim keeps the names it had before
// there were other banks (bank-hold, bank-ready, ...), so an install from then goes on as it was.
export function statePaths(id) {
  const HOME = process.env.HOME || process.env.USERPROFILE || ".";
  const dir = process.platform === "win32"
    ? join(process.env.LOCALAPPDATA || join(HOME, "AppData", "Local"), "hotzaot")
    : join(HOME, "Library", "Application Support", "hotzaot");
  const stem = id === "hapoalim" ? "bank" : id;
  const okName = id === "hapoalim" ? "bank-sync.last-success" : `${id}-sync.last-success`;
  return {
    dir,
    hold: join(dir, `${stem}-hold`),
    streak: join(dir, `${stem}-fail-streak`),
    ready: join(dir, `${stem}-ready`),
    profile: join(dir, `${stem}-profile`),
    lastSuccess: process.platform === "win32" ? join(dir, okName) : join(HOME, "Library", "Logs", `hotzaot-${okName}`),
  };
}

// Connected = its login is stored AND one run with a window succeeded (the ready file). Isracard is
// pulled by import.mjs and needs no ready file (it came first, before there was one).
export function isStored(id) { return hasSecret(secretName(id)); }
// Blocked (known.state) stops only a NEW connection, one whose details were never stored: setup-login.mjs
// and connect.mjs refuse it. One stored before stays exactly as it was (storing a new password, the
// window run, connected and due), and a failing morning holds it by the usual rules: treating it as stopped would change which bank bills are
// skipped, and two second looks (09.12.2026) found spending lost on every such path.
export const isBlocked = (id) => PROVIDERS[id]?.known?.state === "blocked";
export function connectedCards() {
  return Object.keys(PROVIDERS).filter((id) => PROVIDERS[id].kind === "card" && isStored(id) && (id === "isracard" || existsSync(statePaths(id).ready)));
}
export function due() {
  const ids = Object.keys(PROVIDERS).filter((id) => id !== "isracard" && isStored(id) && existsSync(statePaths(id).ready));
  return [...ids.filter((id) => PROVIDERS[id].kind === "card"), ...ids.filter((id) => PROVIDERS[id].kind === "bank")];
}

// Run as a command (not imported). Both sides through realpath: a code folder reached through a
// link would otherwise print nothing, and the morning would quietly run no connection.
const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && real(fileURLToPath(import.meta.url)) === real(process.argv[1])) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "list") {
    // Fifth column: blocked / unstable (with the reason and the issue number), or nothing.
    for (const [id, p] of Object.entries(PROVIDERS)) {
      const k = p.known ? `${p.known.state}: ${p.known.why} (library issue ${p.known.issue}, since ${p.known.since})` : "";
      console.log([id, p.kind, p.he, p.proven ? "proven" : "not-tried", k].join("\t"));
    }
  } else if (cmd === "fields") {
    const p = PROVIDERS[arg];
    if (!p) { console.error(`No such connection: ${arg}. Known: ${Object.keys(PROVIDERS).join(" ")}`); process.exit(1); }
    for (const f of p.fields) console.log([f.key, f.hidden ? 1 : 0, f.prompt].join("\t"));
  } else if (cmd === "paths") {
    // What stopping a connection deletes: its secret, its ready file and its browser profile.
    if (!PROVIDERS[arg]) { console.error(`No such connection: ${arg}`); process.exit(1); }
    const s = statePaths(arg);
    console.log(`secret\t${secretName(arg)}\nready\t${s.ready}\nprofile\t${s.profile}\nhold\t${s.hold}\nlast-success\t${s.lastSuccess}`);
  } else if (cmd === "due") {
    for (const id of due()) console.log(id);
  } else {
    console.error("usage: node providers.mjs list | fields <id> | due | paths <id>");
    process.exit(1);
  }
}
