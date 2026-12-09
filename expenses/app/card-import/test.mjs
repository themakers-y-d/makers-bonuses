// card-import/test.mjs — runs the pure rules on made-up scraper lines.
//   node test.mjs    → prints ALL PASS, or the first failure and exits 1
import { deriveRows, deriveBankRows, israelDate, fingerprint, toAgorot, wordsRe, cardBillCoverage, cardTxnPrefix, redact } from "./lib.mjs";
import { PROVIDERS, credentialsFor, statePaths, isBlocked } from "./providers.mjs";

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

// A merchant the owner filed as business on /sort counts at once, with its share.
const known = deriveRows([acct("1111", [t({ description: "Higgs" })])], { memory: new Map([["higgs", { scope: "business", category: "SaaS", recognized_pct: 100 }]]) });
eq([known.rows[0].scope, known.rows[0].category, known.rows[0].review_status, known.rows[0].recognized_pct], ["business", "SaaS", "confirmed", 100], "a known business merchant is confirmed");

// Installments: the note appears once, also when the memo already has it.
const inst = deriveRows([acct("1111", [t({ memo: "תשלום 1  מתוך 2", installments: { number: 1, total: 2 } }), t({ description: "Other", installments: { number: 2, total: 3 } })])]);
eq(inst.rows.map((r) => r.description), ["תשלום 1  מתוך 2", "תשלום 2 מתוך 3"], "installment note once");

// The bank. Card lines are checked against the charges B2 brought.
const bl = (o) => ({ status: "completed", date: "2026-11-10T22:00:00.000Z", chargedAmount: -100, description: "x", memo: "", ...o });
const TODAY = "2026-12-06";
const cardRows = [{ occurred_at: "2026-11-09", amount_gross: 1890 }];
const bank = deriveBankRows([{ accountNumber: "12-345-678901", txns: [
  bl({ description: "חיוב לכרטיס ישראכרט", chargedAmount: -5000 }),
  bl({ description: "מסטרקרד", chargedAmount: -18.9 }),
  bl({ description: "מסטרקרד", chargedAmount: 24.2 }),
  bl({ description: "משיכה מבנקט", chargedAmount: -200 }),
  bl({ description: "משכורת", chargedAmount: 9000 }),
  bl({ description: "שכר דירה", chargedAmount: -3000 }),
  bl({ description: "שכר דירה", chargedAmount: -3000 }),
  bl({ status: "pending", description: "עמלה", chargedAmount: -5 }),
] }], { cardRows, today: TODAY });
eq([bank.skipped.cardMatched, bank.skipped.cardRefund, bank.skipped.cardBill], [1, 1, 1], "matched card line, card refund and Isracard bill are skipped");
eq(bank.skipped.pending, 1, "pending waits");
eq(bank.rows.map((r) => [r.direction, r.vendor, r.amount_gross, r.occurred_at]), [["expense", "משיכה מבנקט", 20000, "2026-11-11"], ["income", "משכורת", 900000, "2026-11-11"], ["expense", "שכר דירה", 300000, "2026-11-11"], ["expense", "שכר דירה", 300000, "2026-11-11"]], "bank rows");
eq(bank.rows[2].content_fingerprint !== bank.rows[3].content_fingerprint, true, "two identical lines are two rows");
eq(bank.rows.every((r) => r.source === "bank_import" && r.content_fingerprint.startsWith("bank:")), true, "bank source and key");

// A card line with no matching charge: young = left for a later morning; old = kept, waiting.
const unmatched = deriveBankRows([{ accountNumber: "1", txns: [
  bl({ description: "מסטרקרד", chargedAmount: -18.9, date: "2026-12-03T22:00:00.000Z" }),
  bl({ description: "מסטרקרד", chargedAmount: -55, date: "2026-11-10T22:00:00.000Z" }),
] }], { cardRows: [], today: TODAY });
eq([unmatched.skipped.cardDeferred, unmatched.waiting.network, unmatched.rows.length, unmatched.rows[0]?.review_status], [1, 1, 1, "needs_review"], "young unmatched deferred, old unmatched kept for the owner");
// With B2 stuck, an old unmatched line is NOT kept (B2 would bring it back later).
const stuck = deriveBankRows([{ accountNumber: "1", txns: [bl({ description: "מסטרקרד", chargedAmount: -55 })] }], { cardRows: [], cardFresh: false, today: TODAY });
eq([stuck.skipped.cardDeferred, stuck.rows.length], [1, 0], "B2 stuck: card lines wait");
// One card charge matches ONE bank line, not two.
const twice = deriveBankRows([{ accountNumber: "1", txns: [bl({ description: "מסטרקרד", chargedAmount: -18.9 }), bl({ description: "מסטרקרד", chargedAmount: -18.9 })] }], { cardRows, today: TODAY });
eq([twice.skipped.cardMatched, twice.waiting.network], [1, 1], "one charge, one line");

// Other card companies and savings are kept, waiting, memory not applied; a name containing מקס is not a card.
const otherBank = deriveBankRows([{ accountNumber: "1", txns: [
  bl({ description: "מקס איט פיננסים", chargedAmount: -800 }),
  bl({ description: "אמריקן אקספרס", chargedAmount: -300 }),
  bl({ description: "הפקדה לחסכון", chargedAmount: -1000 }),
  bl({ description: "משיכה מפקדון", chargedAmount: 2000 }),
  bl({ description: "פיקדון שכירות דירה", chargedAmount: -6000 }),
  bl({ description: "מניעת נזקים בע\"מ", chargedAmount: -90 }),
  bl({ description: "מקס איט פיננסים", chargedAmount: 40 }),
  bl({ description: "העברה למקסים", chargedAmount: -50 }),
] }], { cardRows: [], today: TODAY, memory: new Map([["מקס איט פיננסים", { scope: "business", category: "SaaS", recognized_pct: 100 }]]) });
eq([otherBank.waiting.other, otherBank.skipped.savings, otherBank.skipped.cardRefund, otherBank.skipped.cardBill], [2, 2, 1, 0], "other cards kept, savings both ways and an other-card refund left out");
eq(otherBank.rows.map((r) => [r.review_status, r.scope, r.category]), [["needs_review", "personal", null], ["needs_review", "personal", null], ["confirmed", "personal", null], ["confirmed", "personal", null], ["confirmed", "personal", null]], "waiting rows ignore memory; a rent deposit and a merchant name are real spending");
eq(otherBank.leftOut.map((l) => l.description), ["הפקדה לחסכון", "משיכה מפקדון"], "left-out savings lines are listed by name");

// config.json bankFrom: lines before it came from an export file.
const fromCut = deriveBankRows([{ accountNumber: "1", txns: [bl({ description: "a" }), bl({ description: "b", date: "2026-12-01T22:00:00.000Z" })] }], { from: "2026-12-01", today: TODAY });
eq([fromCut.skipped.beforeFrom, fromCut.rows.map((r) => r.vendor)], [1, ["b"]], "bankFrom cut");

// ── Every bank and card company (providers.mjs) ─────────────────────────────
// Whole words only: a card company's name inside a shop's name is not its bill.
const maxRe = wordsRe(PROVIDERS.max.billWords);
eq([maxRe.test("מקס איט פיננסים"), maxRe.test("חיוב MAX IT"), maxRe.test("מקסים בע\"מ"), maxRe.test("טקסי מקסימום")], [true, true, false, false], "a bill word matches whole words, never inside a name");
eq(wordsRe([]), null, "no words, no pattern");
eq(wordsRe(["a.b (c)"]).test("x a.b (c) y"), true, "an owner's phrase is plain text, never a broken pattern");

// Max connected, Isracard not: the Max bill is skipped (its charges came one by one), the Isracard
// bill is the only record of those purchases, so it is kept and waits for the owner.
const maxBank = deriveBankRows([{ accountNumber: "1", txns: [
  bl({ description: "מקס איט פיננסים", chargedAmount: -1200 }),
  bl({ description: "ישראכרט", chargedAmount: -800 }),
  bl({ description: "סופר יודה", chargedAmount: -60 }),
] }], { label: "leumi", billWords: PROVIDERS.max.billWords, cardRows: [], today: TODAY });
eq([maxBank.skipped.cardBill, maxBank.waiting.other, maxBank.rows.map((r) => [r.vendor, r.review_status])], [1, 1, [["ישראכרט", "needs_review"], ["סופר יודה", "confirmed"]]], "connected bill skipped, an unconnected one kept and waiting");
eq(maxBank.rows[0].content_fingerprint === deriveBankRows([{ accountNumber: "1", txns: [bl({ description: "ישראכרט", chargedAmount: -800 })] }], { label: "hapoalim", billWords: [], cardRows: [], today: TODAY }).rows[0].content_fingerprint, false, "two banks never share a fingerprint");
eq(deriveBankRows([{ accountNumber: "1", txns: [bl({ description: "ישראכרט", chargedAmount: -800 })] }], { cardRows: [], today: TODAY }).skipped.cardBill, 1, "no billWords given: Isracard's bill is skipped, as before");

// The fitting step: the owner's own wording, from bank-config.json.
const fitted = deriveBankRows([{ accountNumber: "1", txns: [
  bl({ description: "העברה לחשבון שלי בדיסקונט", chargedAmount: -3000 }),
  bl({ description: "כרטיס דביט", chargedAmount: -18.9 }),
  bl({ description: "חיוב כרטיסים חודשי", chargedAmount: -900 }),
] }], { label: "leumi", billWords: ["חיוב כרטיסים"], cardLineWords: ["כרטיס דביט"], leaveOutWords: ["לחשבון שלי"], cardRows, today: TODAY });
eq([fitted.skipped.savings, fitted.skipped.cardMatched, fitted.skipped.cardBill, fitted.rows.length], [1, 1, 1, 0], "owner wording: an own-account move left out, a per-charge card line matched, a bill skipped");

// Cards from another company carry its own name in the fingerprint, so one charge pulled by two
// companies' importers could never collide, and Isracard keeps the name its rows already have.
const maxCard = deriveRows([acct("5326-1234", [t({})])], { label: "max" });
eq([maxCard.rows[0].content_fingerprint === deriveRows([acct("5326-1234", [t({})])]).rows[0].content_fingerprint, maxCard.rows[0].card_txn_id], [false, null], "a Max row is not an Isracard row");

// What each site is sent: Isracard's 6 digits keep their stored name; One Zero sends the token.
eq(credentialsFor("isracard", { id: "1", card6: "123456", password: "p" }), { id: "1", card6Digits: "123456", password: "p" }, "isracard credentials");
eq(credentialsFor("oneZero", { email: "e", password: "p", otpLongTermToken: "tok" }), { email: "e", password: "p", otpLongTermToken: "tok" }, "one zero sends the long-term token, never a phone number");
eq(Object.values(PROVIDERS).every((p) => p.host?.startsWith("https://") && p.fields.some((f) => f.hidden)), true, "every connection has a network check and a hidden password field");
eq([statePaths("hapoalim").ready.endsWith("bank-ready"), statePaths("leumi").ready.endsWith("leumi-ready")], [true, true], "Bank Hapoalim keeps its old file names");

// Hebrew glues letters in front: "לישראכרט" is still Isracard's bill (as the old substring rule had it).
const isrRe = wordsRe(PROVIDERS.isracard.billWords);
eq([isrRe.test("לישראכרט"), isrRe.test("העברה לישראכרט בע\"מ"), isrRe.test("ישראכרטון")], [true, true, false], "a prefix letter is allowed, a longer word is not");
// "מקס סטוק" is a shop, never swallowed as Max's bill: it is kept (waiting, as any line that looks like a card).
const stock = deriveBankRows([{ accountNumber: "1", txns: [bl({ description: "מקס סטוק", chargedAmount: -90 })] }], { label: "leumi", bills: [{ words: PROVIDERS.max.billWords }], cardRows: [], today: TODAY });
eq([stock.skipped.cardBill, stock.rows.length], [0, 1], "a shop named like a card company is never skipped as its bill");
// Coverage: a Max bill from before Max's charges reach is the only record of those purchases (kept);
// one after a stopped card's last morning + 35 days is new spending (kept); one inside is skipped.
const D = (iso) => Date.parse(iso);
const cov = deriveBankRows([{ accountNumber: "1", txns: [
  bl({ description: "מקס איט פיננסים", chargedAmount: -1000, date: "2026-10-02T21:00:00.000Z" }),
  bl({ description: "מקס איט פיננסים", chargedAmount: -1100, date: "2026-11-02T22:00:00.000Z" }),
  bl({ description: "מקס איט פיננסים", chargedAmount: -1200, date: "2026-12-02T22:00:00.000Z" }),
] }], { label: "leumi", bills: [{ words: PROVIDERS.max.billWords, from: D("2026-09-10") + 30 * 86400000, until: D("2026-10-20") + 35 * 86400000 }], cardRows: [], today: TODAY });
eq([cov.skipped.cardBill, cov.rows.map((r) => r.amount_gross)], [1, [100000, 120000]], "a bill outside the card's days is kept, inside is skipped");
eq(deriveBankRows([{ accountNumber: "1", txns: [bl({ description: "מקס איט", chargedAmount: -10 })] }], { bills: [{ words: PROVIDERS.max.billWords }], billWords: ["מקס איט"], cardRows: [], today: TODAY }).skipped.cardBill, 1, "the owner's cardBillWords are always skipped");

// The coverage lookup finds a card company's rows by the start of card_txn_id: it must be what
// deriveRows really writes (a lookup that never matches would leave every bill skipped).
const maxTxn = deriveRows([{ accountNumber: "4821", txns: [{ status: "completed", date: "2026-11-10T22:00:00.000Z", chargedAmount: -50, description: "סופר", identifier: 77 }] }], { label: "max" });
eq([maxTxn.rows[0].card_txn_id.startsWith(cardTxnPrefix("max")), maxTxn.rows[0].card_txn_id.startsWith(cardTxnPrefix("amex"))], [true, false], "cardTxnPrefix finds the rows deriveRows writes, only its own company");
const F0 = Date.parse("2026-10-01"), OK0 = Date.parse("2026-11-20"), DAYMS = 86400000;
eq(cardBillCoverage({ connected: true, stored: true, okMs: OK0, firstMs: F0 }), { from: F0 + 30 * DAYMS, until: null }, "connected: from 30 days after its oldest charge");
eq(cardBillCoverage({ connected: true, stored: true, okMs: null, firstMs: null }), { from: null, until: null }, "connected, rows without numbers (older install): always covered, as before");
eq(cardBillCoverage({ connected: false, stored: true, okMs: null, firstMs: null }), null, "stored but never ran, no rows: covers nothing, its bills are kept");
eq(cardBillCoverage({ connected: false, stored: true, okMs: null, firstMs: F0 }), { from: F0 + 30 * DAYMS, until: null }, "stored again after it ran: still covered");
eq(cardBillCoverage({ connected: false, stored: false, okMs: OK0, firstMs: F0 }), { from: F0 + 30 * DAYMS, until: OK0 + 35 * DAYMS }, "stopped: up to 35 days after its last good morning");
eq(cardBillCoverage({ connected: false, stored: false, okMs: null, firstMs: F0 }), null, "never connected here: covers nothing");
eq(wordsRe(PROVIDERS.isracard.billWords).test("ישראכרט12/26"), true, "a bill word glued to digits still matches");
const calLatin = deriveBankRows([{ accountNumber: "1", txns: [bl({ description: "CAL", chargedAmount: -700 })] }], { label: "leumi", bills: [], cardRows: [], today: TODAY });
eq(calLatin.waiting.other, 1, "a Cal bill in Latin letters waits for the owner, never counted silently");

// Error messages (issue 1223: the library can echo the form it posted, with the password).
const leak = 'POST failed {"id":"123456789","password":"Ab!c d"} form=id=123456789&password=Ab%21c+d url=Ab!c%20d';
const clean = redact(leak, ["123456789", "Ab!c d"]);
eq([clean.includes("123456789"), clean.includes("Ab!c"), clean.includes("Ab%21c"), clean.includes("Ab!c%20d")], [false, false, false, false], "no stored value survives in any encoding");
eq(redact('{"card6Digits":"654321","userCode":"zz9"}', []), '{"card6Digits":***,"userCode":***}', "a login field's value is cut out even when it was never stored");
eq(redact("Isracard answered with zero lines. Treated as a failure.", ["123456789"]), "Isracard answered with zero lines. Treated as a failure.", "an ordinary message is left as it is");

// What the library's issue tracker says today (providers.mjs known).
eq(Object.keys(PROVIDERS).filter(isBlocked), ["max", "otsarHahayal", "oneZero"], "blocked today: Max, Otsar Hahayal, One Zero");
eq(Object.values(PROVIDERS).every((p) => !p.known || (["blocked", "unstable"].includes(p.known.state) && p.known.issue && p.known.since && p.known.why)), true, "every known problem has a state, a reason, an issue number and a date");
eq([PROVIDERS.isracard.known, PROVIDERS.hapoalim.known], [undefined, undefined], "the proven connections carry no known problem");

console.log(`ALL PASS (${n} checks)`);
