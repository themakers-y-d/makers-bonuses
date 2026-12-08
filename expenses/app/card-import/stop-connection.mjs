// card-import/stop-connection.mjs — stops one connection on this computer, all of it:
//   node stop-connection.mjs <id>      for example: node stop-connection.mjs leumi
// Deletes its ready file first (so no morning run starts in the middle), then its stored login, its
// browser profile (where the site remembered this computer) and any hold. Rows already in the app
// stay: they are the owner's data, and he deletes them in the app if he wants. Isracard's morning
// run also needs the LaunchAgent or the Windows task removed when it is the last connection.
import { execFileSync } from "node:child_process";
import { existsSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PROVIDERS, secretName, statePaths, connectedCards, due } from "./providers.mjs";
import { hasSecret, winSecretPath } from "./secrets.mjs";

const id = process.argv[2];
if (!PROVIDERS[id]) { console.log(`Which connection? One of: ${Object.keys(PROVIDERS).join(", ")}`); process.exit(1); }
const s = statePaths(id);
const gone = [];
for (const f of [s.ready, s.hold, s.streak]) if (existsSync(f)) { rmSync(f, { force: true }); gone.push(f); }
const name = secretName(id);
if (hasSecret(name)) {
  if (process.platform === "darwin") execFileSync("security", ["delete-generic-password", "-s", name, "-a", "owner"], { stdio: "ignore" });
  else rmSync(winSecretPath(name), { force: true });
  gone.push(`the stored login ${name}`);
}
if (existsSync(s.profile)) { rmSync(s.profile, { recursive: true, force: true }); gone.push(s.profile); }
// Isracard on Windows also ran on an older kind of stored login, found by its last-success file: this
// tells the morning that file no longer means "still connected". Its setup writes a new login, which wins.
if (id === "isracard" && process.platform === "win32") { mkdirSync(s.dir, { recursive: true }); writeFileSync(join(s.dir, "isracard-stopped"), new Date().toISOString() + "\n"); }
console.log(gone.length ? `Stopped ${PROVIDERS[id].he}. Deleted:\n  ${gone.join("\n  ")}` : `${PROVIDERS[id].he} was not connected on this computer.`);
// The last card stopped while a bank goes on: the bank refuses to run with no card (it could not tell a
// card line from spending). Say it now, not in a log a month later.
if (PROVIDERS[id].kind === "card" && !connectedCards().length) {
  const banks = due().filter((b) => PROVIDERS[b].kind === "bank");
  if (banks.length) console.log(`\nNo card company is connected any more, and ${banks.map((b) => PROVIDERS[b].he).join(", ")} still is: from tomorrow its morning run fails until either a card is connected again, or "cards": "none" is written in bank-config.json (then the card bills in the bank are kept, waiting for the owner), or it is stopped too.`);
}
