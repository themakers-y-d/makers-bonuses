// Runs every scripts/*-test.mts, on Mac, Windows and Linux. No network.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
let failed = 0;
for (const f of readdirSync(here).filter((x) => x.endsWith("-test.mts")).sort()) {
  const run = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", join(here, f)], { encoding: "utf8" });
  const lines = `${run.stdout}${run.stderr}`.trim().split(/\r?\n/);
  const bad = run.status !== 0;
  if (bad) failed += 1;
  console.log(`${bad ? "FAIL" : "PASS"} ${f}: ${lines.filter((l) => l.startsWith("PASS")).length} checks`);
  if (bad) lines.filter((l) => !l.startsWith("PASS")).forEach((l) => console.log(`   ${l}`));
}
process.exitCode = failed ? 1 : 0;
