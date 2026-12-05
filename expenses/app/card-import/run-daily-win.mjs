// run-daily-win.mjs — what the 07:00 Windows task runs (the Mac uses run-daily.sh). Writes a log and, on
// success, a last-success file, both in %LOCALAPPDATA%\hotzaot. Same rule as the Mac: never retry, except
// Isracard's bot wall refusing the LOGIN PAGE itself (HTTP 403), once, an hour later.
import { spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync, mkdirSync } from "node:fs";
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

let { rc, out } = run();
if (rc === 2 && out.includes("status code: 403")) {
  appendFileSync(LOG, "bot wall (403 on the login page), one more try in an hour\n", "utf8");
  await new Promise((res) => setTimeout(res, 3600 * 1000));
  ({ rc } = run());
}
if (rc === 0) writeFileSync(OK, stamp() + "\n", "utf8");
process.exit(rc);
