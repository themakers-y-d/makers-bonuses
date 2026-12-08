// card-import/old-bills.mjs — after a card company is connected AFTER a bank:
//   node old-bills.mjs <card id>            lists the bank lines that are now counted twice
//   node old-bills.mjs <card id> --drop     deletes exactly those lines, after the owner said yes
// Before the card was connected, the bank kept this company's monthly bills, waiting for the owner,
// as "the only record of these purchases". Now the same purchases came one by one from the card. A
// bill dated 30 days or more after the card's oldest charge in the app paid for purchases the app
// already has, so it is counted twice. An older bill paid for purchases from before, and stays.
// Only rows the bank import wrote and the owner has not handled yet (needs_review), never a row in an
// accountant package. Nothing changes without --drop.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { wordsRe, WAIT_NOTE } from "./lib.mjs";
import { readSecret } from "./secrets.mjs";
import { PROVIDERS } from "./providers.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const id = process.argv[2];
const DROP = process.argv.includes("--drop");
const stop = (msg) => { console.error(`\n✗ ${msg}`); process.exit(1); };
if (!PROVIDERS[id] || PROVIDERS[id].kind !== "card") stop(`Which card company? One of: ${Object.keys(PROVIDERS).filter((k) => PROVIDERS[k].kind === "card").join(", ")}`);
const P = PROVIDERS[id];

const envPath = join(HERE, "..", ".env.local");
if (!existsSync(envPath)) stop("../.env.local is missing.");
const env = {};
for (const line of readFileSync(envPath, "utf8").split("\n")) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
let app = null;
try { app = JSON.parse(readSecret("hotzaot-app") ?? "null"); } catch {}
if (!app?.email || !app?.password) stop("No stored app login. Run node setup-login.mjs <id> first.");

const { createClient } = await import("@supabase/supabase-js");
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const { error: authErr } = await db.auth.signInWithPassword({ email: app.email, password: app.password });
app = null;
if (authErr) stop(`Signing in to the app failed: ${authErr.message}`);

const { data: oldest, error: oErr } = await db.from("transactions").select("occurred_at").eq("source", "card_scan")
  .like("card_txn_id", `${id}:%`).order("occurred_at", { ascending: true }).limit(1);
if (oErr) stop(`Reading the card charges failed: ${oErr.message}`);
let first = oldest?.[0]?.occurred_at;
if (!first) {
  // Rows from a card site that gives no transaction number carry no company name: use the oldest card
  // charge of any company. The owner sees every line before anything is deleted.
  const { data: any } = await db.from("transactions").select("occurred_at").eq("source", "card_scan").order("occurred_at", { ascending: true }).limit(1);
  first = any?.[0]?.occurred_at;
}
if (!first) { console.log(`No charge of ${P.he} is in the app yet: nothing is counted twice. Run this after its first --post.`); await db.auth.signOut(); process.exit(0); }
const coverFrom = new Date(Date.parse(first) + 30 * 86400000).toISOString().slice(0, 10);

const { data: kept, error: kErr } = await db.from("transactions").select("id,occurred_at,vendor,amount_gross")
  .eq("source", "bank_import").eq("review_status", "needs_review").is("cpa_package_id", null)
  .like("description", `${WAIT_NOTE.other}%`).gte("occurred_at", coverFrom).order("occurred_at");
if (kErr) stop(`Reading the bank lines failed: ${kErr.message}`);
const re = wordsRe(P.billWords);
const twice = (kept ?? []).filter((r) => re.test(String(r.vendor ?? "")));
console.log(`${P.he}: charges in the app from ${first}. Bank bills of ${P.he} from ${coverFrom} on, kept before it was connected: ${twice.length}`);
for (const r of twice) console.log(`    ${r.occurred_at}  ₪${(Number(r.amount_gross) / 100).toFixed(2)}  ${r.vendor}`);
if (!DROP) {
  if (twice.length) console.log("Show these to the owner. On yes: node old-bills.mjs " + id + " --drop");
  await db.auth.signOut(); process.exit(0);
}
if (!twice.length) { await db.auth.signOut(); process.exit(0); }
const { data: gone, error: dErr } = await db.from("transactions").delete()
  .in("id", twice.map((r) => r.id)).eq("source", "bank_import").eq("review_status", "needs_review").is("cpa_package_id", null).select("id");
if (dErr) stop(`Deleting failed, nothing changed: ${dErr.message}`);
console.log(`Deleted: ${gone?.length ?? 0} bank lines (their purchases are in the app one by one).`);
await db.auth.signOut();
