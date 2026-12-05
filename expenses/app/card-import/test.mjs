// card-import/test.mjs — runs the pure rules on made-up scraper lines.
//   node test.mjs    → prints ALL PASS, or the first failure and exits 1
import { deriveRows, israelDate, fingerprint, toAgorot } from "./lib.mjs";

let n = 0;
function eq(got, want, what) {
  n += 1;
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    console.error(`FAIL ${what}\n  got:  ${JSON.stringify(got)}\n  want: ${JSON.stringify(want)}`);
    process.exit(1);
  }
}

// What the scraper really returns: local Israel midnight as UTC.
eq(israelDate("2026-11-20T22:00:00.000Z"), "2026-11-21", "winter: 22:00Z is the next day in Israel");
eq(israelDate("2026-07-20T21:00:00.000Z"), "2026-07-21", "summer: 21:00Z is the next day in Israel");
eq(israelDate("2026-11-21T10:30:00.000Z"), "2026-11-21", "midday stays the same day");
eq(israelDate("not a date"), null, "an unreadable date is null");
eq(toAgorot("1,234.50"), 123450, "commas and decimals");
eq(toAgorot(-33.4), -3340, "negative charge");
eq(toAgorot(""), null, "empty amount is not zero");

const day = "2026-11-20T22:00:00.000Z"; // = 21.11 in Israel
const acct = (num, txns) => ({ accountNumber: num, txns });
const t = (o) => ({ date: day, processedDate: "2026-12-01T22:00:00.000Z", status: "completed", description: "ארומה", chargedAmount: -18, ...o });

const r1 = deriveRows([
  acct("4580123412341111", [
    t({}),
    t({ status: "pending", chargedAmount: -50 }),
    t({ description: "זיכוי", chargedAmount: 40 }),
    t({ chargedAmount: 0 }),
    t({ description: "KSP", chargedAmount: -249.9, installments: { number: 2, total: 6 } }),
    t({ description: "AMAZON", chargedAmount: -91.3, originalAmount: -24.5, originalCurrency: "USD" }),
    t({ date: null, processedDate: null }),
  ]),
  acct("4580999988882222", [t({ description: "WIX.COM", chargedAmount: -120 })]),
], { businessCards: ["2222"], memory: new Map([["ksp", { scope: "personal", category: "ציוד ומחשבים", recognized_pct: null }]]) });

eq(r1.rows.length, 4, "4 rows: 3 personal charges + 1 business");
eq(r1.skipped, { pending: 1, refund: 1, zero: 1, undated: 1, badAmount: 0 }, "pending, refund, zero and undated are skipped and counted");
eq(r1.rows[0].occurred_at, "2026-11-21", "purchase date in Israel time, not a day early");
eq(r1.rows[0].amount_gross, 1800, "agorot, positive");
eq([r1.rows[0].scope, r1.rows[0].review_status, r1.rows[0].source, r1.rows[0].direction], ["personal", "confirmed", "card_scan", "expense"], "personal card row");
eq(r1.rows[1].description, "תשלום 2 מתוך 6", "installments in the form src/lib/recurring.ts reads");
eq(r1.rows[1].category, "ציוד ומחשבים", "a merchant the owner filed keeps his category");
eq(r1.rows[2].amount_gross, 9130, "foreign purchase: the shekels the card billed");
eq(r1.rows[2].description, "24.5 USD", "foreign purchase: the original amount kept in the description");
eq([r1.rows[3].scope, r1.rows[3].review_status, r1.rows[3].recognized_pct], ["business", "needs_review", null], "business card row waits for review");
eq(r1.perCard["1111"].rows, 3, "per-card count");
eq(r1.perCard["2222"].scope, "business", "per-card scope");
eq(r1.rows.every((r) => r.content_fingerprint.startsWith("card:")), true, "fingerprints carry the card: prefix of the contract");
eq(r1.signProblem, false, "normal sign convention");

// Two identical coffees on the same day are two rows, and the first keeps the plain key.
const r2 = deriveRows([acct("1111", [t({}), t({})])]);
eq(r2.rows.length, 2, "identical charges on one day are both kept");
eq(r2.rows[0].content_fingerprint, fingerprint("isracard-1111", "2026-11-21", 1800, "ארומה"), "the first keeps the plain key");
eq(r2.rows[0].content_fingerprint !== r2.rows[1].content_fingerprint, true, "the second gets its own key");

// Fetching the same day again gives the same keys, so a daily re-pull adds nothing.
const again = deriveRows([acct("1111", [t({ memo: "reworded memo" })])]);
eq(again.rows[0].content_fingerprint, r2.rows[0].content_fingerprint, "a reworded memo does not mint a new row");

// The same merchant, amount and day on another card is another row.
const other = deriveRows([acct("3333", [t({})])]);
eq(other.rows[0].content_fingerprint !== r2.rows[0].content_fingerprint, true, "another card is another row");

// The sign guard.
eq(deriveRows([acct("1111", [t({ chargedAmount: 18 }), t({ chargedAmount: 5 })])]).signProblem, true, "all-positive statement trips the sign guard");

console.log(`ALL PASS (${n} checks)`);
