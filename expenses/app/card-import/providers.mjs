// card-import/providers.mjs — every card company and bank the importer can connect, in one place.
// The setup scripts, connect.mjs and the morning run all read this file, so a new bank is one row here.
//
//   node providers.mjs list            id, kind, Hebrew name, proven (tab separated)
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

// billWords: how this card company's monthly bill is worded in a bank statement. When the card is
// connected, that bill is skipped (its charges came one by one); when it is not, the bill is kept.
// host: a page to check the network with before any login, so "no network" is never a failed login.
export const PROVIDERS = {
  isracard: { kind: "card", he: "ישראכרט", company: "isracard", proven: true, fields: [F.id, F.card6, F.password],
    billWords: ["ישראכרט", "isracard"], host: "https://digital.isracard.co.il/" },
  amex: { kind: "card", he: "אמריקן אקספרס", company: "amex", proven: false, fields: [F.id, F.card6, F.password],
    billWords: ["אמריקן אקספרס", "אמקס", "amex", "american express"], host: "https://he.americanexpress.co.il/" },
  max: { kind: "card", he: "מקס", company: "max", proven: false, fields: [F.username, F.password],
    billWords: ["מקס איט", "max it", "לאומי קארד"], host: "https://www.max.co.il/" },
  visaCal: { kind: "card", he: "כאל", company: "visaCal", proven: false, fields: [F.username, F.password],
    billWords: ["כאל", "ויזה כאל", "כרטיסי אשראי לישראל"], host: "https://www.cal-online.co.il/" },

  hapoalim: { kind: "bank", he: "בנק הפועלים", company: "hapoalim", proven: true, fields: [F.userCode, F.password],
    host: "https://login.bankhapoalim.co.il/" },
  leumi: { kind: "bank", he: "בנק לאומי", company: "leumi", proven: false, fields: [F.username, F.password],
    host: "https://www.leumi.co.il/" },
  discount: { kind: "bank", he: "בנק דיסקונט", company: "discount", proven: false, fields: [F.id, F.password, F.num],
    host: "https://start.telebank.co.il/" },
  mercantile: { kind: "bank", he: "בנק מרכנתיל", company: "mercantile", proven: false, fields: [F.id, F.password, F.num],
    host: "https://start.telebank.co.il/" },
  mizrahi: { kind: "bank", he: "בנק מזרחי טפחות", company: "mizrahi", proven: false, fields: [F.username, F.password],
    host: "https://www.mizrahi-tefahot.co.il/" },
  beinleumi: { kind: "bank", he: "הבנק הבינלאומי", company: "beinleumi", proven: false, fields: [F.username, F.password],
    host: "https://online.fibi.co.il/" },
  otsarHahayal: { kind: "bank", he: "בנק אוצר החייל", company: "otsarHahayal", proven: false, fields: [F.username, F.password],
    host: "https://online.bankotsar.co.il/" },
  massad: { kind: "bank", he: "בנק מסד", company: "massad", proven: false, fields: [F.username, F.password],
    host: "https://online.bankmassad.co.il/" },
  pagi: { kind: "bank", he: "בנק פאג\"י", company: "pagi", proven: false, fields: [F.username, F.password],
    host: "https://online.pagi.co.il/" },
  yahav: { kind: "bank", he: "בנק יהב", company: "yahav", proven: false, fields: [F.username, F.nationalID, F.password],
    host: "https://login.yahav.co.il/" },
  // One Zero logs in with no browser, and asks for an SMS code once: setup-login.mjs trades it for a
  // long-term token, which is what is stored (with the email and password), never the code itself.
  oneZero: { kind: "bank", he: "וואן זירו", company: "oneZero", proven: false, fields: [F.email, F.password, F.phone],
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
    for (const [id, p] of Object.entries(PROVIDERS)) console.log([id, p.kind, p.he, p.proven ? "proven" : "not-tried"].join("\t"));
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
