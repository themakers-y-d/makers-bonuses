// run-daily-win.mjs — what the 07:00 Windows task runs (the Mac uses run-daily.sh). Writes a log and, on
// success, a last-success file, both in %LOCALAPPDATA%\hotzaot. Same rule as the Mac: never retry, except
// Isracard's bot wall refusing the LOGIN PAGE itself (HTTP 403), once, an hour later.
import { spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { hasSecret } from "./secrets.mjs";
import { due, statePaths, PROVIDERS } from "./providers.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DIR = join(process.env.LOCALAPPDATA || join(process.env.USERPROFILE || "", "AppData", "Local"), "hotzaot");
const LOG = join(DIR, "card-sync.log"), OK = join(DIR, "card-sync.last-success");
mkdirSync(DIR, { recursive: true });
const stamp = () => new Date().toLocaleString("sv-SE", { timeZone: "Asia/Jerusalem" });

function run() {
  appendFileSync(LOG, `=== ${stamp()}\n`, "utf8");
  const r = spawnSync(process.execPath, [join(HERE, "import.mjs"), "--months", "2", "--post"], { cwd: HERE, encoding: "utf8", windowsHide: true });
  const out = `${r.stdout || ""}${r.stderr || ""}`;
  appendFileSync(LOG, out + "\n", "utf8");
  return { rc: r.status ?? 1, out };
}

// Isracard first, when its login is stored (an owner with only other cards has none).
let rc = 0, out = "";
// An install from before the other connections may keep its login elsewhere (the keyring alternative):
// a last-success file means Isracard ran here before, so it still runs.
// stop-connection.mjs isracard leaves a stopped file, so that last-success file no longer counts.
if (hasSecret("hotzaot-isracard") || (existsSync(OK) && !existsSync(join(DIR, "isracard-stopped")))) {
  ({ rc, out } = run());
  if (rc === 2 && out.includes("status code: 403")) {
    appendFileSync(LOG, "bot wall (403 on the login page), one more try in an hour\n", "utf8");
    await new Promise((res) => setTimeout(res, 3600 * 1000));
    ({ rc } = run());
  }
  // Exit 6 is "logged in, the rest was written, foreign charges wait for the owner": the login works,
  // so the last-success file is written too (the bank reads it). The morning still exits 6, red.
  if (rc === 0 || rc === 6) writeFileSync(OK, stamp() + "\n", "utf8");
}

// Then every other connection (providers.mjs due): the other cards first, then the banks. Each only
// after its first successful run with a window (its ready file). One attempt each, never a retry: a
// few failed logins lock the online account. If a site asks for a code again, this fails and the log
// says so; run connect.mjs --provider <id> --show-browser.
let otherRc = 0;
for (const id of due()) {
  appendFileSync(LOG, `=== ${id} ${stamp()}\n`, "utf8");
  const b = spawnSync(process.execPath, [join(HERE, "connect.mjs"), "--provider", id, "--months", "2", "--post"], { cwd: HERE, encoding: "utf8", windowsHide: true });
  appendFileSync(LOG, `${b.stdout || ""}${b.stderr || ""}\n`, "utf8");
  const r = b.status ?? 1;
  // A card's exit 8: the rest was written, foreign charges wait. It counts for last-success (the run
  // stays red). Exit 6 from connect.mjs is a login hold and never counts.
  if (r === 0 || (r === 8 && PROVIDERS[id]?.kind === "card")) writeFileSync(statePaths(id).lastSuccess, stamp() + "\n", "utf8");
  if (r !== 0 && !otherRc) otherRc = r;
}
process.exit(rc || otherRc);
