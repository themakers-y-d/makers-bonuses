// card-import/test.mjs — runs the pure rules on made-up scraper lines.
//   node test.mjs    → prints ALL PASS, or the first failure and exits 1
import { deriveRows, deriveBankRows, israelDate, fingerprint, toAgorot, wordsRe, cardBillCoverage, cardTxnPrefix, redact, rateNeeds, loadBoiRates, parseBoiCsv, rateOn, planFxCorrections, applyFxCorrections, parsePending, parseAcks, withPending, nextPending, redPending, undoFxCorrections, parseSnapshot, parseUndone, accountKeys, parseAwaiting, awaitingFile, attentionEntry, mergeAttention, correctionsCode, parseDecided, mergeDecided, lineKey, txnIdOfKey } from "./lib.mjs";
import { PROVIDERS, credentialsFor, statePaths, isBlocked } from "./providers.mjs";

let n = 0;
// A run the owner said yes to: the first --post run lists the corrections (awaiting, nothing is
// rewritten), the second, with --fix-history, makes exactly those. Most checks below look at the
// second; the K4 checks call applyFxCorrections directly.
async function applyApproved(db, o) {
  if (o.dryRun) return applyFxCorrections(db, o);
  const first = await applyFxCorrections(db, { ...o, log: () => {}, snapshotDir: null });
  return applyFxCorrections(db, { ...o, fixHistory: true, approveCode: first.code });
}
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

const BOI_HEAD = "SERIES_CODE,FREQ,BASE_CURRENCY,COUNTER_CURRENCY,UNIT_MEASURE,DATA_TYPE,DATA_SOURCE,TIME_COLLECT,CONF_STATUS,PUB_WEBSITE,UNIT_MULT,COMMENTS,TIME_PERIOD,OBS_VALUE,RELEASE_STATUS";
const boiCsv = (cur, mult, days) => [BOI_HEAD, ...days.map(([d, v]) => `RER_${cur}_ILS,D,${cur},ILS,ILS,OF00,BOI_MRKT,V,F,Y,${mult},,${d},${v},YP`)].join("\n");
// A shekel-billed foreign purchase is checked against its purchase currency, so r1 carries a USD rate.
const r1Rates = new Map([["USD", { series: parseBoiCsv(boiCsv("USD", 0, [["2026-11-20", "3.65"], ["2026-11-23", "3.66"]])) }]]);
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
], { businessCards: ["2222"], memory: new Map([["ksp", { scope: "personal", category: "ציוד ומחשבים", recognized_pct: null }]]), rates: r1Rates, today: "2026-12-01" });

eq(r1.rows.length, 4, "4 rows: 3 personal charges + 1 business");
eq(r1.skipped, { pending: 1, refund: 1, zero: 1, undated: 1, badAmount: 0, fxWaiting: 0, fx: 0, fxAcked: 0, fxBooked: 0 }, "pending, refund, zero and undated are skipped and counted");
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

// ── Foreign billing (09.12.2026): chargedAmount is in chargedCurrency ─────────
// Made-up Bank of Israel answers in the bank's real CSV layout, and a fake fetch.
const BOI = {
  USD: boiCsv("USD", 0, [["2026-08-06", "3.01"], ["2026-08-07", "3.006"], ["2026-08-10", "2.998"], ["2026-08-11", "3.005"], ["2026-08-12", "3.01"]]),
  EUR: boiCsv("EUR", 0, [["2026-08-07", "3.4628"], ["2026-08-10", "3.4653"], ["2026-08-11", "3.4668"]]),
  GBP: boiCsv("GBP", 0, [["2026-08-10", "4.04"], ["2026-08-11", "4.05"], ["2026-08-12", "4.06"]]),
};
const fetchCalls = [];
const fakeFetch = (answers) => async (url) => {
  fetchCalls.push(url);
  const a = answers[/RER_([A-Z]{3})_ILS/.exec(url)[1]];
  if (a instanceof Error) throw a;
  if (typeof a === "number") return { ok: false, status: a, text: async () => "" };
  return { ok: true, status: 200, text: async () => a };
};
const at = (iso) => `${iso}T12:00:00.000Z`; // midday: the same day in Israel
const fxLines = [
  t({ identifier: 111222333, date: at("2026-08-11"), description: "EXAMPLE APP", chargedAmount: -100, chargedCurrency: "USD", originalAmount: -100, originalCurrency: "USD" }),
  t({ date: at("2026-08-10"), description: "CANVA", chargedAmount: -19.99, chargedCurrency: "EUR", originalAmount: -19.99, originalCurrency: "EUR" }),
  t({ date: at("2026-08-11"), description: "AMAZON UK", chargedAmount: -74.5, chargedCurrency: "ILS", originalAmount: -18, originalCurrency: "GBP" }),
  t({ date: at("2026-08-08"), description: "WEEKEND SHOP", chargedAmount: -20, chargedCurrency: "USD", originalAmount: -20, originalCurrency: "USD" }),
  t({ date: at("2026-08-13"), description: "BOUGHT TODAY", chargedAmount: -5, chargedCurrency: "USD", originalAmount: -5, originalCurrency: "USD" }),
];
const fxAccounts = [acct("4580123412341111", fxLines)];
const needs = rateNeeds(fxAccounts);
eq([...needs.entries()], [["USD", { from: "2026-08-08", to: "2026-08-13" }], ["EUR", { from: "2026-08-10", to: "2026-08-10" }]], "rates are needed per billing currency, for the window; the shekel-billed line needs none");
const needsP = rateNeeds(fxAccounts, { withPurchase: true }); // + GBP, the UK purchase's own currency, for the check
const rates = await loadBoiRates(needsP, fakeFetch(BOI));
eq(fetchCalls.length, 3, "one request per currency, not one per line");
const fxr = deriveRows(fxAccounts, { rates, today: "2026-08-13" });
const byVendor = Object.fromEntries(fxr.rows.map((r) => [r.vendor, r]));
eq(byVendor["EXAMPLE APP"].amount_gross, 30050, "USD-billed: $100 at 3.005 is ₪300.50, not ₪100");
eq(byVendor["EXAMPLE APP"].description, "100 USD · שער יציג 3.005 (11.08.2026)", "USD-billed: the rate and its day in the description");
eq(byVendor["CANVA"].amount_gross, 6927, "EUR-billed: €19.99 at 3.4653 is ₪69.27");
eq(byVendor["CANVA"].description, "19.99 EUR · שער יציג 3.4653 (10.08.2026)", "EUR-billed description");
eq([byVendor["AMAZON UK"].amount_gross, byVendor["AMAZON UK"].description], [7450, "18 GBP"], "shekel-billed foreign purchase: unchanged (18 GBP at 4.05 is ₪72.90, +2.2%)");
eq([byVendor["WEEKEND SHOP"].amount_gross, byVendor["WEEKEND SHOP"].description], [6012, "20 USD · שער יציג 3.006 (07.08.2026)"], "weekend: Saturday takes Friday's rate");
eq(byVendor["BOUGHT TODAY"], undefined, "a day whose rate may still come is not booked yet");
eq([fxr.skipped.fxWaiting, fxr.skipped.fx], [1, 0], "it waits for the next run, counted, not an error");
eq(fxr.converted.length, 3, "the converted rows are listed");

// Rate fetch failure: the line is skipped and listed, never booked at the foreign number.
for (const bad of [503, new Error("network down"), "not,a,boi,answer"]) {
  const down = deriveRows(fxAccounts, { rates: await loadBoiRates(needsP, fakeFetch({ ...BOI, USD: bad })), today: "2026-08-13" });
  eq(down.rows.map((r) => r.vendor).sort(), ["AMAZON UK", "CANVA"], `USD rate unavailable (${bad}): no USD-billed row is written`);
  eq([down.skipped.fx, down.fxProblems.every((p) => p.reason === "fx_unavailable")], [3, true], "the USD-billed lines are counted and listed with a reason");
}
const noRates = deriveRows(fxAccounts, { today: "2026-08-13" });
eq([noRates.rows.length, noRates.skipped.fx + noRates.skipped.fxWaiting, noRates.fxProblems.find((p) => p.vendor === "AMAZON UK")?.reason], [0, 5, "fx_unverified"], "no rates passed at all: nothing is written, not even the shekel-billed foreign purchase (it cannot be checked)");
eq(deriveRows([acct("1111", [t({ chargedCurrency: "??" })])]).skipped.fx, 1, "an unreadable billing currency is skipped, not guessed");

// The yen is quoted per 100 (UNIT_MULT 2).
const yen = parseBoiCsv(boiCsv("JPY", 2, [["2026-08-11", "1.8866"]]));
eq(yen[0].rate, 0.018866, "UNIT_MULT divides the rate");
eq(rateOn([{ date: "2026-08-01", rate: 3 }, { date: "2026-08-20", rate: 3 }], "2026-08-12").reason, "gap_too_wide", "a gap wider than a holiday weekend is not a rate");

// A row an older kit wrote at the foreign number is corrected in place, not written twice.
const claude = byVendor["EXAMPLE APP"];
const oldRow = { id: "old-1", card_txn_id: claude.card_txn_id, occurred_at: "2026-08-11", amount_gross: 10000, vat_amount: 0, description: "100 USD", content_fingerprint: "card:old" };
const plan = planFxCorrections(fxr.rows, fxr.converted, [oldRow]);
eq(plan.updates.map((u) => [u.id, u.from, u.patch]), [["old-1", 10000, { amount_gross: 30050, amount_net: 30050, description: "100 USD · שער יציג 3.005 (11.08.2026)", content_fingerprint: claude.content_fingerprint }]], "the old ₪100 row becomes ₪300.50 with the importer's own fingerprint");
eq([...plan.skip], [claude.content_fingerprint], "and its fixed twin is not inserted");
eq(planFxCorrections(fxr.rows, fxr.converted, [{ ...oldRow, amount_gross: 30050, content_fingerprint: claude.content_fingerprint }]).updates.length, 0, "idempotent: a corrected row is left alone");
eq(planFxCorrections(fxr.rows, fxr.converted, [{ ...oldRow, occurred_at: "2026-08-12" }]).updates.length, 0, "another day is another line");
eq(planFxCorrections(fxr.rows, fxr.converted, [oldRow, { ...oldRow, id: "new-1", amount_gross: 30050, content_fingerprint: claude.content_fingerprint }]).conflicts.length, 1, "old and fixed both present: reported, not touched");

// The same through a fake database: one read of all card rows, guarded updates, the twin left out.
function fakeDb(table) {
  const calls = [];
  const q = (op, payload) => {
    const f = { op, payload, filters: [], range: null };
    const chain = {
      select() { return chain; }, eq(k, v) { f.filters.push(["eq", k, v]); return chain; },
      order() { return chain; }, range(a, b) { f.range = [a, b]; return chain; }, limit() { return chain; },
      then(res) {
        calls.push(f);
        const match = (r) => f.filters.every(([o, k, v]) => (o === "eq" ? r[k] === v : true));
        if (op === "update") { const hit = table.filter(match); hit.forEach((r) => Object.assign(r, payload)); return Promise.resolve({ data: hit.map((r) => ({ id: r.id })), error: null }).then(res); }
        const all = table.filter(match).map((r) => ({ ...r }));
        return Promise.resolve({ data: f.range ? all.slice(f.range[0], f.range[1] + 1) : all, error: null }).then(res);
      },
    };
    return chain;
  };
  return { calls, from: () => ({ select: () => q("select"), update: (p) => q("update", p) }) };
}
const HIST = { USD: boiCsv("USD", 0, [["2026-03-02", "3.6"], ["2026-03-03", "3.61"], ...BOI.USD.split("\n").slice(1).map((l) => [l.split(",")[12], l.split(",")[13]])]) };
const L = "isracard-1111";
const table = [
  { ...oldRow, source: "card_scan", vendor: "EXAMPLE APP" },
  // An older kit's row from March, before any window: corrected at the rate of ITS day (3.6).
  { id: "older", source: "card_scan", card_txn_id: `${L}:5`, occurred_at: "2026-03-02", vendor: "EXAMPLE STUDIO", amount_gross: 3000, vat_amount: 0, description: "30 USD", content_fingerprint: fingerprint(L, "2026-03-02", 3000, "EXAMPLE STUDIO") },
  // The same without a transaction number: proved by recomputing its fingerprint with this run's card label.
  { id: "older-noid", source: "card_scan", card_txn_id: null, occurred_at: "2026-03-03", vendor: "EXAMPLE NOTES", amount_gross: 1000, vat_amount: 0, description: "מנוי · 10 USD", content_fingerprint: fingerprint(L, "2026-03-03", 1000, "EXAMPLE NOTES") },
  // Cannot be proved (its fingerprint matches no card, although its number is this card company's): listed, not touched.
  { id: "unproven", source: "card_scan", card_txn_id: `${L}:404`, occurred_at: "2026-03-03", vendor: "ODD", amount_gross: 500, vat_amount: 0, description: "5 USD", content_fingerprint: "card:nobody" },
  // Another card company's row: its own run fixes it, this one leaves it alone.
  { id: "max-row", source: "card_scan", card_txn_id: "max-2222:9", occurred_at: "2026-03-02", vendor: "X", amount_gross: 700, vat_amount: 0, description: "7 USD", content_fingerprint: fingerprint("max-2222", "2026-03-02", 700, "X") },
  // A shekel-billed foreign purchase: no trace, untouched.
  { id: "ils", source: "card_scan", card_txn_id: `${L}:6`, occurred_at: "2026-03-03", vendor: "AMAZON", amount_gross: 9130, vat_amount: 0, description: "24.5 USD", content_fingerprint: "card:o3" },
];
const logs = [];
const fixes = await applyApproved(fakeDb(table), { rows: fxr.rows, converted: fxr.converted, txnPrefix: "isracard-", labels: [L], fetcher: fakeFetch(HIST), today: "2026-08-13", log: (l) => logs.push(l) });
eq([fixes.corrected, fixes.failed.length, fixes.conflicts.length], [1, 0, 0], "one row of this run corrected in place");
eq([table[0].amount_gross, table[0].content_fingerprint], [30050, claude.content_fingerprint], "the database row now has the shekel amount and the new key");
eq(fixes.toWrite.some((r) => r.content_fingerprint === claude.content_fingerprint), false, "no second row for the same charge");
eq(fixes.toWrite.length, fxr.rows.length - 1, "everything else is still written");
eq(fixes.history.corrected, 2, "older rows with the bug's trace, of any age, are corrected too");
eq([table[1].amount_gross, table[1].description, table[1].content_fingerprint], [10800, "30 USD · שער יציג 3.6 (02.03.2026)", fingerprint(L, "2026-03-02", 10800, "EXAMPLE STUDIO")], "at the rate of their own day, with the importer's own fingerprint");
eq([table[2].amount_gross, table[2].amount_net, table[2].description], [3610, 3610, "מנוי · 10 USD · שער יציג 3.61 (03.03.2026)"], "a row without a transaction number, proved by its fingerprint");
eq([table[3].amount_gross, fixes.history.problems.map((u) => [u.id, u.reason])], [500, [["unproven", "fx_unproven"]]], "a row that cannot be proved is listed, not touched");
eq([table[4].amount_gross, table[5].amount_gross], [700, 9130], "another card company's row and a shekel-billed one are left alone");
eq(logs.some((l) => l.includes("corrected (this run): 2026-08-11 EXAMPLE APP")) && logs.some((l) => l.includes("corrected (older row): 2026-03-02 EXAMPLE STUDIO")), true, "every correction is logged");
const secondRun = await applyApproved(fakeDb(table), { rows: fxr.rows, converted: fxr.converted, txnPrefix: "isracard-", labels: [L], fetcher: fakeFetch(HIST), today: "2026-08-13", log: () => {} });
eq([secondRun.corrected, secondRun.history.corrected, secondRun.toWrite.length], [0, 0, fxr.rows.length], "a second run changes nothing and adds nothing new (upsert ignores the existing key)");
// A fixed twin already in the table: the old row is a charge held twice, reported, not touched.
const twiceTable = [
  { id: "a", source: "card_scan", card_txn_id: `${L}:7`, occurred_at: "2026-03-02", vendor: "Y", amount_gross: 200, vat_amount: 0, description: "2 USD", content_fingerprint: fingerprint(L, "2026-03-02", 200, "Y") },
  { id: "b", source: "card_scan", card_txn_id: `${L}:7b`, occurred_at: "2026-03-02", vendor: "Y", amount_gross: 720, vat_amount: 0, description: "2 USD · שער יציג 3.6 (02.03.2026)", content_fingerprint: fingerprint(L, "2026-03-02", 720, "Y") },
];
const heldTwice = await applyApproved(fakeDb(twiceTable), { rows: [], converted: [], txnPrefix: "isracard-", labels: [L], fetcher: fakeFetch(HIST), today: "2026-08-13", log: () => {} });
eq([heldTwice.history.conflicts.map((c) => c.id), twiceTable[0].amount_gross], [["a"], 200], "an old row whose fixed twin exists is a conflict (red), not corrected");
// The bank's rate unreachable: the older row is not corrected and the run is red, never a default rate.
const down2 = await applyApproved(fakeDb([{ ...table[1], amount_gross: 3000, description: "30 USD", content_fingerprint: fingerprint(L, "2026-03-02", 3000, "EXAMPLE STUDIO") }]), { rows: [], converted: [], txnPrefix: "isracard-", labels: [L], fetcher: fakeFetch({ USD: 503 }), today: "2026-08-13", log: () => {} });
eq([down2.history.corrected, down2.history.failed.length], [0, 1], "no rate for the older row: a failure, not a guess");

// A charge with no transaction number: matched by day + merchant + description + the foreign amount.
const canva = byVendor["CANVA"];
const canvaOld = { id: "c-old", card_txn_id: null, occurred_at: "2026-08-10", vendor: "CANVA", amount_gross: 1999, vat_amount: 0, description: "19.99 EUR", content_fingerprint: "card:canva-old" };
const pNoId = planFxCorrections(fxr.rows, fxr.converted, [canvaOld]);
eq(pNoId.updates.map((u) => [u.id, u.patch.amount_gross, u.patch.content_fingerprint]), [["c-old", 6927, canva.content_fingerprint]], "no transaction number: the old row is still found and corrected");
eq([...pNoId.skip], [canva.content_fingerprint], "and its twin is not inserted");
eq(planFxCorrections(fxr.rows, fxr.converted, [{ ...canvaOld, description: "something else" }]).updates.length, 0, "another description is another charge");
const amb = planFxCorrections(fxr.rows, fxr.converted, [canvaOld, { ...canvaOld, id: "c-old-2", content_fingerprint: "card:canva-old-2" }]);
eq([amb.updates.length, amb.conflicts.map((c) => c.why), [...amb.skip]], [0, ["ambiguous"], [canva.content_fingerprint]], "two candidates: a conflict, nothing corrected, and the twin NOT inserted");

// The 15% plausibility check against the purchase currency.
const plLines = [acct("4580123412341111", [
  // The old bug from another angle: $100 labelled as shekels. 100 USD is ₪300.50; ₪100 is −67%.
  t({ identifier: 999, date: at("2026-08-11"), description: "MISLABELLED", chargedAmount: -100, chargedCurrency: "ILS", originalAmount: -100, originalCurrency: "USD" }),
  // A real shekel-billed USD purchase at the card's own rate (+1%): passes.
  t({ identifier: 998, date: at("2026-08-11"), description: "FINE", chargedAmount: -303.5, chargedCurrency: "ILS", originalAmount: -100, originalCurrency: "USD" }),
  // A purchase currency with no bank rate: written, and listed as not checked.
  t({ identifier: 997, date: at("2026-08-11"), description: "BANGKOK", chargedAmount: -30, chargedCurrency: "ILS", originalAmount: -300, originalCurrency: "THB" }),
  // One installment of six: checked against its share (100 / 6 USD at 3.005 = ₪50.08).
  t({ identifier: 996, date: at("2026-08-11"), description: "INSTALL", chargedAmount: -50.08, chargedCurrency: "ILS", originalAmount: -100, originalCurrency: "USD", installments: { number: 1, total: 6 } }),
  // A zero line never reaches the check: the normal zero skip.
  t({ identifier: 995, date: at("2026-08-11"), description: "ZERO", chargedAmount: 0, chargedCurrency: "USD", originalAmount: -100, originalCurrency: "USD" }),
])];
eq([...rateNeeds(plLines, { withPurchase: true }).keys()], ["USD", "THB"], "the purchase currencies are fetched for the check (installments too)");
const plRates = await loadBoiRates(new Map([["USD", { from: "2026-08-11", to: "2026-08-11" }]]), fakeFetch(BOI));
const pl = deriveRows(plLines, { rates: plRates, today: "2026-08-13" });
eq(pl.rows.map((r) => r.vendor), ["FINE", "INSTALL"], "the implausible line and the unverifiable one are held, the others are written");
eq([pl.fxProblems.map((p) => [p.key, p.reason]), pl.skipped.fx, pl.skipped.zero], [[["isracard-1111:999", "fx_implausible"], ["isracard-1111:997", "fx_unverified"]], 2, 1], "held with a reason and a key; the zero line is the ordinary zero skip");
eq(pl.fxProblems[1].detail.startsWith("no bank rate for the purchase currency THB"), true, "a foreign purchase billed in shekels that cannot be checked is held (R2), and says why");
const book = (amount, extra = {}) => ({ action: "book", reason: "on the statement of 10.09", amountAgorot: amount, overrideReason: null, ...extra });
const plAck = deriveRows(plLines, { rates: plRates, today: "2026-08-13", acks: new Map([["isracard-1111:999", book(30350)], ["isracard-1111:997", { action: "skip", reason: "a refund I checked" }]]) });
const mis = plAck.rows.find((r) => r.vendor === "MISLABELLED");
eq([mis?.amount_gross, mis?.description, plAck.skipped.fx, plAck.skipped.fxBooked, plAck.skipped.fxAcked], [30350, "100 USD · סכום לפי דף החיוב, אושר ידנית", 0, 1, 1], "a book ack writes the statement amount with the manual note; a skip ack leaves the other out");
const plBad = deriveRows(plLines, { rates: plRates, today: "2026-08-13", acks: new Map([["isracard-1111:999", book(10000)]]) });
eq([plBad.rows.some((r) => r.vendor === "MISLABELLED"), plBad.ackMisuse.length, plBad.skipped.fx], [false, 1, 2], "a book ack 67% off the purchase is refused, and the charge stays held");
const plOver = deriveRows(plLines, { rates: plRates, today: "2026-08-13", acks: new Map([["isracard-1111:999", book(10000, { overrideReason: "the statement really says 100" })], ["isracard-1111:997", book(3000)]]) });
eq([plOver.rows.find((r) => r.vendor === "MISLABELLED")?.amount_gross, plOver.rows.find((r) => r.vendor === "BANGKOK")?.amount_gross, plOver.amber.length], [10000, 3000, 2], "override_reason writes it anyway, and an unchecked book amount is written: both said in amber");

// The pending file: a held charge is checked on every run, beyond the window, until written or acked.
const run1 = deriveRows(plLines, { rates: plRates, today: "2026-08-13" });
let pend = nextPending({}, run1.outcomes, "2026-08-13T07:00:00Z");
eq([Object.keys(pend), redPending(pend).length, pend["isracard-1111:999"].last4], [["isracard-1111:999", "isracard-1111:997"], 2, "1111"], "run 1: the held charges are in the pending file, red");
const parsedPend = parsePending(JSON.stringify({ version: 1, lines: pend }));
const merged = withPending([acct("4580123412341111", [t({ identifier: 1, date: at("2026-08-12"), description: "NEW", chargedAmount: -5 })])], parsedPend.lines, "isracard");
eq([merged.added, merged.accounts[0].txns.map((x) => x.description)], [2, ["NEW", "MISLABELLED", "BANGKOK"]], "run 2: the scrape no longer brings them, they are checked again from the file");
const run2 = deriveRows(merged.accounts, { rates: plRates, today: "2026-08-13" });
eq([run2.fxProblems[0].fromPending, run2.rows.map((r) => r.vendor)], [true, ["NEW"]], "still held, still listed");
pend = nextPending(pend, run2.outcomes, "2026-08-14T07:00:00Z");
eq([redPending(pend).length, pend["isracard-1111:999"].first_seen], [2, "2026-08-13T07:00:00Z"], "still red, since the first day");
eq(Object.keys(nextPending(pend, new Map(), "x")).length, 2, "nothing leaves the file by omission");
const run3 = deriveRows(withPending([], pend, "isracard").accounts, { rates: plRates, today: "2026-08-13", acks: new Map([["isracard-1111:999", book(30350)], ["isracard-1111:997", { action: "skip", reason: "fine, booked by hand" }]]) });
pend = nextPending(pend, new Map([...run3.outcomes, ...run3.booked.map((b) => [b.key, { kind: "booked" }])]), "y");
eq(pend, {}, "acked, or written at the ack's amount: it leaves the file");
// A waiting charge is kept but not red; once its rate comes it is written and leaves.
const wait1 = deriveRows([acct("1111", [t({ identifier: 5, date: at("2026-08-13"), description: "LATE", chargedAmount: -5, chargedCurrency: "USD" })])], { rates, today: "2026-08-13" });
let wp = nextPending({}, wait1.outcomes, "z");
eq([Object.keys(wp).length, redPending(wp).length], [1, 0], "waiting for the rate: kept, not red");
const later = await loadBoiRates(new Map([["USD", { from: "2026-08-13", to: "2026-08-13" }]]), fakeFetch({ USD: boiCsv("USD", 0, [["2026-08-13", "2.983"], ["2026-08-14", "2.954"]]) }));
const wait2 = deriveRows(withPending([], wp, "isracard").accounts, { rates: later, today: "2026-08-14" });
wp = nextPending(wp, new Map(wait2.booked.map((b) => [b.key, { kind: "booked" }])), "w");
eq([wait2.rows[0]?.amount_gross, wp], [1492, {}], "the next day it is written at its rate and leaves the file");
// Broken files are errors, never an empty list or a silent ack.
eq([Boolean(parsePending("{oops").error), parseAcks('[{"card_txn_id": "x"}]').errors.length, parseAcks('[{"card_txn_id": "isracard-1111:9", "action": "skip", "reason": "ok fine"}]').byKey.get("isracard-1111:9")?.reason], [true, 1, "ok fine"], "a bad pending or ack file is an error");

// The wait has a ceiling: 3 publication days, then it is a failure.
const waitLine = [acct("1111", [t({ date: at("2026-08-13"), description: "LATE", chargedAmount: -5, chargedCurrency: "USD" })])];
eq(deriveRows(waitLine, { rates, today: "2026-08-18" }).skipped.fxWaiting, 1, "Fri, Mon, Tue: still waiting");
const stale = deriveRows(waitLine, { rates, today: "2026-08-19" });
eq([stale.skipped.fxWaiting, stale.skipped.fx, stale.fxProblems[0].reason], [0, 1, "fx_stale"], "a 4th publication day without a rate is a failure");

// ── Part B (09.12.2026): preview and undo, the accountant's lock, rows the owner fixed, red until acked ──
// A fake database with tables, .in() and a refused update (the guard on packages sent to the accountant).
function fakeDb2(tables, { lockIds = new Set() } = {}) {
  const calls = [];
  const q = (name, op, payload) => {
    const f = { name, op, payload, filters: [], range: null };
    const chain = {
      select() { return chain; }, eq(k, v) { f.filters.push(["eq", k, v]); return chain; },
      in(k, vs) { f.filters.push(["in", k, vs]); return chain; },
      order() { return chain; }, range(a, b) { f.range = [a, b]; return chain; }, limit() { return chain; },
      then(res) {
        calls.push(f);
        const rows = tables[name] ?? [];
        const match = (r) => f.filters.every(([o, k, v]) => (o === "eq" ? r[k] === v : v.includes(r[k])));
        if (op === "update") {
          const hit = rows.filter(match);
          if (hit.some((r) => lockIds.has(r.id))) return Promise.resolve({ data: null, error: { message: `transaction ${hit[0].id} belongs to a SENT cpa_package and is read-only` } }).then(res);
          hit.forEach((r) => Object.assign(r, payload));
          return Promise.resolve({ data: hit.map((r) => ({ id: r.id })), error: null }).then(res);
        }
        const all = rows.filter(match).map((r) => ({ ...r }));
        return Promise.resolve({ data: f.range ? all.slice(f.range[0], f.range[1] + 1) : all, error: null }).then(res);
      },
    };
    return chain;
  };
  return { calls, from: (name) => ({ select: () => q(name, "select"), update: (p) => q(name, "update", p) }) };
}
const { mkdtempSync, readdirSync, readFileSync: readF } = await import("node:fs");
const { tmpdir } = await import("node:os");
const { join: pjoin } = await import("node:path");
const stateDir = mkdtempSync(pjoin(tmpdir(), "fx-state-"));
const HIST2 = { ...HIST, AUD: boiCsv("AUD", 0, [["2026-08-10", "1.99"], ["2026-08-11", "2.0"], ["2026-08-12", "2.01"]]) };
const mid = () => ({ id: "mj", source: "card_scan", card_txn_id: `${L}:5`, occurred_at: "2026-03-02", vendor: "EXAMPLE STUDIO", amount_gross: 3000, vat_amount: 0, amount_net: 3000, description: "30 USD", content_fingerprint: fingerprint(L, "2026-03-02", 3000, "EXAMPLE STUDIO") });
const run = (db, o = {}) => applyApproved(db, { rows: [], converted: [], txnPrefix: "isracard-", labels: [L], fetcher: fakeFetch(HIST2), today: "2026-08-13", log: () => {}, snapshotDir: stateDir, ...o });

// B1: the dry run lists exactly what it would change and writes nothing, not even the snapshot.
const tb1 = [mid()];
const pv = [];
const db1 = fakeDb2({ transactions: tb1 });
const prev = await run(db1, { dryRun: true, log: (l) => pv.push(l) });
eq([prev.planned, tb1[0].amount_gross, db1.calls.some((c) => c.op === "update"), readdirSync(stateDir).length], [1, 3000, false, 0], "B1: a dry run plans the correction and writes nothing");
eq(pv.some((l) => l.includes("would correct (older row): 2026-03-02 EXAMPLE STUDIO: ₪30.00 → ₪108.00")), true, "B1: the preview names the row and both amounts");
// The real run writes the before rows first, never overwriting an earlier snapshot of the same day.
const real = await run(fakeDb2({ transactions: tb1 }));
eq([real.history.corrected, tb1[0].amount_gross, real.snapshotFile?.endsWith("fx-history-before-2026-08-13.json")], [1, 10800, true], "B1: the real run corrects, after writing fx-history-before-<date>.json");
const snap1 = parseSnapshot(readF(real.snapshotFile, "utf8"));
eq([snap1.snapshot.rows[0].id, snap1.snapshot.rows[0].before.amount_gross, snap1.snapshot.rows[0].after.amount_gross], ["mj", 3000, 10800], "B1: the snapshot holds the row before and after");
const tb1b = [mid()];
const real2 = await run(fakeDb2({ transactions: tb1b }));
eq([real2.snapshotFile.endsWith("fx-history-before-2026-08-13-2.json"), readdirSync(stateDir).length], [true, 2], "B1: a second snapshot the same day is -2; the first is never overwritten");
// --undo-fx: a preview first, then the rows that still hold what the correction wrote go back.
const udb = fakeDb2({ transactions: tb1 });
const uPrev = await undoFxCorrections(udb, snap1.snapshot, { dryRun: true, log: () => {} });
eq([uPrev.restored, tb1[0].amount_gross], [["mj"], 10800], "B1: the undo preview restores nothing");
const uReal = await undoFxCorrections(udb, snap1.snapshot, { dryRun: false, log: () => {} });
eq([uReal.restored, tb1[0].amount_gross, tb1[0].description, tb1[0].content_fingerprint], [["mj"], 3000, "30 USD", mid().content_fingerprint], "B1: the undo puts the row back as it was");
const again2 = await run(fakeDb2({ transactions: tb1 }), { undone: new Set(["mj"]) });
eq([again2.history.corrected, tb1[0].amount_gross], [0, 3000], "B1: a row the owner put back is never corrected again (fx-undone.json)");
tb1b[0].amount_gross = 11111; // the owner changed it after the correction
const uChanged = await undoFxCorrections(fakeDb2({ transactions: tb1b }), parseSnapshot(readF(real2.snapshotFile, "utf8")).snapshot, { dryRun: false, log: () => {} });
eq([uChanged.restored.length, uChanged.changed.map((c) => c.id), tb1b[0].amount_gross], [0, ["mj"], 11111], "B1: a row changed since the correction is left alone and listed");
eq([Boolean(parseSnapshot("{").error), Boolean(parseUndone("[]").error), parseUndone('{"version":1,"rows":{"mj":{}}}').ids.has("mj")], [true, true, true], "B1: a broken snapshot or undone file is an error");

// B2: a row in a package already sent to the accountant: locked, listed once, never red forever.
const lockedRow = { ...mid(), cpa_package_id: "pkg-1" };
const tb2 = [lockedRow];
const lk = await run(fakeDb2({ transactions: tb2, cpa_packages: [{ id: "pkg-1", status: "sent" }] }));
eq([lk.newLocked.map((l) => l.key), tb2[0].amount_gross, lk.rowOutcomes.get("row:mj")?.kind], [["row:mj"], 3000, "locked"], "B2: not corrected, listed as locked");
let pB2 = nextPending({}, lk.rowOutcomes, "2026-08-13T07:00:00Z");
eq([pB2["row:mj"].state, redPending(pB2).length], ["locked", 0], "B2: kept in the pending file, not red after the first run");
const lk2 = await run(fakeDb2({ transactions: tb2, cpa_packages: [{ id: "pkg-1", status: "sent" }] }), { pendingLines: pB2 });
eq(lk2.newLocked.length, 0, "B2: the next run does not list it again");
const lk3 = await run(fakeDb2({ transactions: tb2, cpa_packages: [{ id: "pkg-1", status: "sent" }] }), { pendingLines: pB2, acks: new Map([["row:mj", { action: "skip", reason: "the accountant has it" }]]) });
pB2 = nextPending(pB2, lk3.rowOutcomes, "x");
eq(pB2, {}, "B2: a skip ack clears it");
// Sent between the read and the write: the database refuses, and it is the same lock.
const tb2b = [mid()];
const lk4 = await run(fakeDb2({ transactions: tb2b }, { lockIds: new Set(["mj"]) }));
eq([lk4.newLocked.map((l) => l.id), lk4.history.failed.length, tb2b[0].amount_gross], [["mj"], 0, 3000], "B2: guard_sent_package_rows refusing the update is a lock, not a failure");

// B3: a charge the owner fixed by hand: the row stays, no second row, the difference is logged.
const claudeRow = (amount) => ({ id: "hand", source: "card_scan", card_txn_id: claude.card_txn_id, occurred_at: "2026-08-11", vendor: "EXAMPLE APP", amount_gross: amount, vat_amount: 0, description: "100 USD", content_fingerprint: "card:hand" });
const b3log = [];
const tb3 = [claudeRow(30500)];
const b3 = await run(fakeDb2({ transactions: tb3 }), { rows: fxr.rows, converted: fxr.converted, log: (l) => b3log.push(l) });
eq([b3.toWrite.some((r) => r.content_fingerprint === claude.content_fingerprint), b3.corrected, tb3[0].amount_gross, b3.kept.map((k) => k.id)], [false, 0, 30500, ["hand"]], "B3: kept as it is, and its twin is not inserted");
eq(b3log.some((l) => l.includes("kept as it is: 2026-08-11 EXAMPLE APP is in the app at ₪305.00, the bank rate gives ₪300.50 (difference ₪4.50)")), true, "B3: a difference of more than 1 agora is logged");
const quiet = [];
await run(fakeDb2({ transactions: [claudeRow(30051)] }), { rows: fxr.rows, converted: fxr.converted, log: (l) => quiet.push(l) });
eq(quiet.some((l) => l.includes("kept as it is")), false, "B3: one agora off is not worth a line");
const canvaHand = { id: "c-hand", source: "card_scan", card_txn_id: null, occurred_at: "2026-08-10", vendor: "CANVA", amount_gross: 7000, vat_amount: 0, description: "19.99 EUR", content_fingerprint: "card:c-hand" };
const b3b = await run(fakeDb2({ transactions: [canvaHand] }), { rows: fxr.rows, converted: fxr.converted });
eq([b3b.toWrite.some((r) => r.vendor === "CANVA"), b3b.kept.map((k) => k.id)], [false, ["c-hand"]], "B3: without a number too (same day, merchant and foreign amount)");

// B4: older rows the importer cannot fix by itself are red until acked.
const audRow = () => ({ id: "aud", source: "card_scan", card_txn_id: `${L}:77`, occurred_at: "2026-08-11", vendor: "EXAMPLE SaaS", amount_gross: 2600, vat_amount: 0, description: "40 AUD", content_fingerprint: fingerprint(L, "2026-08-11", 2600, "EXAMPLE SaaS") });
const tb4 = [audRow()];
const b4 = await run(fakeDb2({ transactions: tb4 }));
eq([b4.history.problems.map((p) => [p.key, p.reason]), tb4[0].amount_gross, b4.rowOutcomes.get("row:aud")?.kind], [[["row:aud", "fx_third_currency"]], 2600, "failed"], "B4: a third-currency row (AUD bought, USD figure booked) is red, not touched");
let pB4 = nextPending({}, b4.rowOutcomes, "a");
eq(redPending(pB4).length, 1, "B4: and stays red in the pending file");
const b4book = await run(fakeDb2({ transactions: tb4 }), { pendingLines: pB4, acks: new Map([["row:aud", { action: "book", reason: "statement 11.08", amountAgorot: 7800, overrideReason: null }]]) });
eq([tb4[0].amount_gross, tb4[0].description, b4book.history.booked], [7800, "40 AUD · סכום לפי דף החיוב, אושר ידנית", 1], "B4: a book ack corrects it at the statement amount, with the manual note");
pB4 = nextPending(pB4, b4book.rowOutcomes, "b");
eq(pB4, {}, "B4: and it leaves the pending file");
const tb4c = [audRow()];
const b4bad = await run(fakeDb2({ transactions: tb4c }), { acks: new Map([["row:aud", { action: "book", reason: "statement 11.08", amountAgorot: 2600, overrideReason: null }]]) });
eq([b4bad.history.misuse.length, b4bad.history.problems.length, tb4c[0].amount_gross], [1, 1, 2600], "B4: a book ack at the USD figure (-68%) is refused, and the row stays red");
const b4skip = await run(fakeDb2({ transactions: tb4c }), { acks: new Map([["row:aud", { action: "skip", reason: "leave it" }]]) });
eq([b4skip.history.problems.length, b4skip.rowOutcomes.get("row:aud")?.kind], [0, "acked"], "B4: a skip ack leaves the row and clears the red");
const odd = { id: "odd", source: "card_scan", card_txn_id: `${L}:405`, occurred_at: "2026-03-03", vendor: "ODD", amount_gross: 500, vat_amount: 0, description: "5 USD", content_fingerprint: "card:nobody" };
const b4u = await run(fakeDb2({ transactions: [odd] }));
eq([b4u.history.problems.map((p) => p.reason), redPending(nextPending({}, b4u.rowOutcomes, "c")).length], [["fx_unproven"], 1], "B4: an unproven row is red until acked too");

// A3: two identical charges without a number on one day keep two keys, so one ack never covers both.
const twins = [acct("1111", [
  t({ date: at("2026-08-11"), description: "STREET FOOD", chargedAmount: -30, chargedCurrency: "ILS", originalAmount: -300, originalCurrency: "THB" }),
  t({ date: at("2026-08-11"), description: "STREET FOOD", chargedAmount: -30, chargedCurrency: "ILS", originalAmount: -300, originalCurrency: "THB" }),
])];
const tw = deriveRows(twins, { rates: plRates, today: "2026-08-13" });
const twKeys = tw.fxProblems.map((p) => p.key);
eq([twKeys.length, new Set(twKeys).size, twKeys[1] === `${twKeys[0]}#2`], [2, 2, true], "A3: the second identical charge is #2");
const tw2 = deriveRows(twins, { rates: plRates, today: "2026-08-13", acks: new Map([[twKeys[1], { action: "skip", reason: "the second was refunded" }]]) });
eq([tw2.fxProblems.map((p) => p.key), tw2.skipped.fxAcked], [[twKeys[0]], 1], "A3: an ack on #2 leaves the first one held");
eq(accountKeys(L, [{ _key: "kept-key" }, t({})])[0], "kept-key", "A3: a line put back from the pending file keeps its own key");

// S3: a foreign installment billed in shekels is checked against its share.
const instLine = (amount) => [acct("1111", [t({ identifier: 41, date: at("2026-08-11"), description: "APPLE", chargedAmount: amount, chargedCurrency: "ILS", originalAmount: -600, originalCurrency: "USD", installments: { number: 2, total: 6 } })])];
eq(deriveRows(instLine(-300.5), { rates: plRates, today: "2026-08-13" }).rows.length, 1, "S3: 600 / 6 USD at 3.005 = ₪300.50: written");
const instBad = deriveRows(instLine(-100), { rates: plRates, today: "2026-08-13" });
eq([instBad.rows.length, instBad.fxProblems[0]?.reason, /installment 2\/6 \(100 USD of 600 USD\)/.test(instBad.fxProblems[0]?.detail)], [0, "fx_unverified", true], "S3: the foreign figure on one part is held as unverified");

// ── Kit round 2: K2 a book ack is never dropped, K3 acks and scope in history, K4 no unattended
// rewrite, K5 the attention file ─────────────────────────────────────────────
{
  const kDir = mkdtempSync(pjoin(tmpdir(), "fx-k-"));
  const kRun = (db, o = {}) => applyFxCorrections(db, { rows: [], converted: [], txnPrefix: "isracard-", labels: [L], fetcher: fakeFetch(HIST2), today: "2026-08-13", log: () => {}, snapshotDir: kDir, ...o });
  // K2: a charge billed in shekels at the foreign figure (₪40 for 40 USD, -67%) is held. An older
  // kit wrote it at ₪40 with "40 USD": the history pass would correct that row at the bank rate.
  const heldLine = () => [acct("1111", [t({ identifier: 61, date: at("2026-08-11"), description: "EXAMPLE TOOL", chargedAmount: -40, chargedCurrency: "ILS", originalAmount: -40, originalCurrency: "USD" })])];
  const toolRow = (amount, description = "40 USD") => ({ id: "tool", source: "card_scan", card_txn_id: `${L}:61`, occurred_at: "2026-08-11", vendor: "EXAMPLE TOOL", amount_gross: amount, vat_amount: 0, amount_net: amount, description, content_fingerprint: fingerprint(L, "2026-08-11", amount, "EXAMPLE TOOL") });
  const k2a = deriveRows(heldLine(), { rates: plRates, today: "2026-08-13" });
  eq(k2a.fxProblems.map((p) => [p.key, p.reason]), [[`${L}:61`, "fx_implausible"]], "K2: the shekel figure of a 40 USD charge is held");
  const bare = await kRun(fakeDb2({ transactions: [toolRow(4000)] }), { rows: k2a.rows, converted: k2a.converted, dryRun: true });
  const guarded = await kRun(fakeDb2({ transactions: [toolRow(4000)] }), { rows: k2a.rows, converted: k2a.converted, dryRun: true, held: k2a.fxProblems });
  eq([bare.planned, guarded.planned], [1, 0], "K2: the row of a held charge is left out of the history pass in the same run");
  // The owner books the statement amount: the old row at ₪40 is corrected to it (after his yes), and
  // only then is the line settled.
  const acksBook = new Map([[`${L}:61`, { action: "book", reason: "statement", amountAgorot: 11800, overrideReason: null }]]);
  const k2b = deriveRows(heldLine(), { rates: plRates, today: "2026-08-13", acks: acksBook });
  const tbk = [toolRow(4000)];
  const k2wait = await kRun(fakeDb2({ transactions: tbk }), { rows: k2b.rows, converted: k2b.converted, acks: acksBook });
  eq([tbk[0].amount_gross, k2wait.unsettled.get(k2b.rows[0].content_fingerprint)?.reason, k2wait.toWrite.length], [4000, "fx_history_awaiting", 0], "K2: a book ack whose old row waits for the owner's yes is not settled, and no twin is added");
  const k2fix = await kRun(fakeDb2({ transactions: tbk }), { rows: k2b.rows, converted: k2b.converted, acks: acksBook, fixHistory: true, approveCode: k2wait.code });
  eq([tbk[0].amount_gross, k2fix.unsettled.size, k2fix.corrected], [11800, 0, 1], "K2: after the yes, the old row holds the ack amount and the line settles");
  // The row is already in the app at another figure, more than 15% from the ack: red, nothing changed.
  const tbd = [toolRow(20000)];
  const k2log = [];
  const dbd = fakeDb2({ transactions: tbd });
  const k2d = await kRun(dbd, { rows: k2b.rows, converted: k2b.converted, acks: acksBook, log: (l) => k2log.push(l) });
  eq([k2d.unsettled.get(k2b.rows[0].content_fingerprint)?.reason, k2d.toWrite.length, tbd[0].amount_gross, dbd.calls.some((c) => c.op === "update"), k2d.kept.length], ["booked_row_disagrees", 0, 20000, false, 0], "K2: a book ack 15% away from the app's row is booked_row_disagrees, not booked");
  eq(k2log.some((l) => l.includes("Fix the row by hand in the app, or change the ack to \"skip\"")) && !k2log.some((l) => l.includes("the bank rate gives")), true, "K2: it says so, and no line claims the bank rate");
  const acksSkip = new Map([[`${L}:61`, { action: "skip", reason: "the app row is right" }]]);
  const k2s = deriveRows(heldLine(), { rates: plRates, today: "2026-08-13", acks: acksSkip });
  eq([k2s.outcomes.get(`${L}:61`)?.kind, k2s.converted.length], ["acked", 0], "K2: a skip ack clears it");
  // Within 15% of the ack: the app's row stands, said as the ack, not as the bank rate.
  const k2near = [];
  const k2keep = await kRun(fakeDb2({ transactions: [toolRow(11500)] }), { rows: k2b.rows, converted: k2b.converted, acks: acksBook, log: (l) => k2near.push(l) });
  eq(k2near.some((l) => l.includes("your \"book\" ack says ₪118.00 (difference ₪3.00, within 15%)")), true, "K2: a row near the ack amount is kept, and the log names the ack");
  eq(k2keep.decided.map((d) => [d.row_id, d.action, d.ack_key]), [["tool", "book", `${L}:61`]], "M: a book by the charge's key that keeps the app's row records that one row");
  const k2sk = await kRun(fakeDb2({ transactions: [toolRow(4000), { ...toolRow(4000), id: "tool-other", occurred_at: "2026-08-12", content_fingerprint: fingerprint(L, "2026-08-12", 4000, "EXAMPLE TOOL") }] }), { rows: k2s.rows, converted: k2s.converted, ackedLines: k2s.acked });
  eq([k2s.acked.map((a) => a.key), k2sk.decided.map((d) => [d.row_id, d.action, d.ack_key])], [[`${L}:61`], [["tool", "skip", `${L}:61`]]], "M: a held charge skipped by its key records only the row of its day, not a sibling");

  // K3: a skip ack on a row the history pass could correct by itself leaves it alone.
  const tk3 = [mid()];
  const k3 = await kRun(fakeDb2({ transactions: tk3 }), { acks: new Map([["row:mj", { action: "skip", reason: "the owner keeps it" }]]), fixHistory: true, approveCode: "none" });
  eq([tk3[0].amount_gross, k3.history.acked.map((a) => a.id), k3.awaiting.length, k3.rowOutcomes.get("row:mj")?.kind], [3000, ["mj"], 0, "acked"], "K3: a skip ack on a proven row is honoured");
  // A row without a transaction number belongs to the connection its fingerprint proves.
  const maxRow = { id: "max-noid", source: "card_scan", card_txn_id: null, occurred_at: "2026-03-02", vendor: "Y", amount_gross: 700, vat_amount: 0, description: "7 USD", content_fingerprint: fingerprint("max-2222", "2026-03-02", 700, "Y") };
  const k3a = await kRun(fakeDb2({ transactions: [maxRow] }), { dryRun: true });
  const k3b = await kRun(fakeDb2({ transactions: [maxRow] }), { dryRun: true, txnPrefix: "max-", labels: ["max-2222"] });
  eq([k3a.planned, k3a.history.problems.length, k3b.planned], [0, 0, 1], "K3: another connection's row without a number is left to its own pass");
  const nobody = { ...maxRow, id: "nobody", content_fingerprint: "card:nobody" };
  const k3c = await kRun(fakeDb2({ transactions: [nobody] }), { dryRun: true });
  eq([k3c.planned, k3c.history.problems.length], [0, 0], "K3: a row without a number that no connection proves is left out of history");

  // K4: a --post run without --fix-history rewrites nothing and lists what it would correct.
  const tk4 = [mid()];
  const db4 = fakeDb2({ transactions: tk4 });
  const k4 = await kRun(db4);
  eq([tk4[0].amount_gross, db4.calls.some((c) => c.op === "update"), k4.snapshotFile, k4.awaiting.map((a) => [a.approval, a.kind])], [3000, false, null, [["mj|3000|10800", "older row"]]], "K4: the morning run lists the correction and writes nothing");
  eq([k4.code, correctionsCode(["mj|3000|10800"]), parseAwaiting(JSON.stringify(awaitingFile("isracard", k4.awaiting, "x", k4.code))).rows.length], [correctionsCode(["mj|3000|10800"]), k4.code, 1], "K4: the list and its code are saved");

  // L2: the dry run lists the same corrections, with the same code, so it exits red like --post.
  const l2 = await kRun(fakeDb2({ transactions: [mid()] }), { dryRun: true });
  eq([l2.awaiting.length, l2.code, l2.refused], [1, k4.code, null], "L2: the dry run collects the awaiting corrections and their code");
  // L3: --fix-history corrects only with the code of the list as it is now.
  const db3 = fakeDb2({ transactions: tk4 });
  const l3bad = await kRun(db3, { fixHistory: true, approveCode: "deadbeef" });
  eq([l3bad.refused, tk4[0].amount_gross, db3.calls.some((c) => c.op === "update"), l3bad.awaiting.length], [{ code: k4.code, given: "deadbeef" }, 3000, false, 1], "L3: a code that is not the list's now is refused, nothing written");
  const l3none = await kRun(fakeDb2({ transactions: tk4 }), { fixHistory: true, approveCode: null });
  eq([Boolean(l3none.refused), tk4[0].amount_gross], [true, 3000], "L3: no code, no correction");
  const k4yes = await kRun(fakeDb2({ transactions: tk4 }), { fixHistory: true, approveCode: k4.code });
  eq([tk4[0].amount_gross, k4yes.history.corrected, Boolean(k4yes.snapshotFile), k4yes.awaiting.length, k4yes.refused], [10800, 1, true, 0, null], "L3: the code of the list the owner saw corrects it, snapshot first");
  eq([parseAwaiting("{bad").error !== undefined, parseAwaiting(null).rows.length], [true, 0], "K4: an unreadable awaiting file is reported");

  // L1: the owner says no to correcting a row of a charge still in the fetch window.
  const appLine = () => [acct("1111", [t({ identifier: 71, date: at("2026-08-11"), description: "EXAMPLE APP", chargedAmount: -70, chargedCurrency: "USD", originalAmount: -70, originalCurrency: "USD" })])];
  const appRow = () => ({ id: "app-old", source: "card_scan", card_txn_id: `${L}:71`, occurred_at: "2026-08-11", vendor: "EXAMPLE APP", amount_gross: 7000, vat_amount: 0, amount_net: 7000, description: "70 USD", content_fingerprint: fingerprint(L, "2026-08-11", 7000, "EXAMPLE APP") });
  const l1d = deriveRows(appLine(), { rates: plRates, today: "2026-08-13" });
  const fp71 = l1d.rows[0].content_fingerprint;
  const tl1 = [appRow()];
  const l1a = await kRun(fakeDb2({ transactions: tl1 }), { rows: l1d.rows, converted: l1d.converted });
  eq([l1a.awaiting.map((a) => [a.kind, a.key]), l1a.unsettled.get(fp71)?.reason, /"key": "row:app-old", "action": "skip"/.test(l1a.unsettled.get(fp71)?.detail ?? "")], [[["this run", "row:app-old"]], "fx_history_awaiting", true], "L1: an in-window correction waits, and names the key that says no");
  const p1 = nextPending({}, new Map([[`${L}:71`, { kind: "failed", reason: "fx_history_awaiting", detail: "x", occurredAt: "2026-08-11" }]]), "a");
  const l1dec = new Map();
  for (const key of [`${L}:71`, "row:app-old"]) {
    const l1n = await kRun(fakeDb2({ transactions: tl1 }), { rows: l1d.rows, converted: l1d.converted, acks: new Map([[key, { action: "skip", reason: "the owner says no" }]]) });
    // The caller settles every booked line that is not unsettled: the pending entry leaves, the run is green.
    const settledL1 = new Map(l1d.booked.map((b) => [b.key, l1n.unsettled.has(b.content_fingerprint) ? { kind: "failed", reason: "x" } : { kind: "booked" }]));
    eq([l1n.awaiting.length, l1n.unsettled.size, l1n.toWrite.some((r) => r.content_fingerprint === fp71), tl1[0].amount_gross, l1n.rowOutcomes.get("row:app-old")?.kind, redPending(nextPending(p1, settledL1, "b")).length], [0, 0, false, 7000, "acked", 0], `L1: a skip by ${key} keeps the row as it is, adds no twin, and clears the red`);
    // M: a skip by the charge's key records the one row it settled; a "row:" ack needs no record.
    eq(l1n.decided.map((d) => [d.row_id, d.action, d.ack_key]), key === "row:app-old" ? [] : [["app-old", "skip", `${L}:71`]], `M: a skip by ${key} records ${key === "row:app-old" ? "nothing" : "its one row"} in fx-decided-rows.json`);
    for (const d of l1n.decided) l1dec.set(d.row_id, d);
  }
  // Out of the fetch window, the history pass honours the recorded row; the bare key matches no history row.
  const l1ack = new Map([[`${L}:71`, { action: "skip", reason: "the owner says no" }]]);
  const l1h = await kRun(fakeDb2({ transactions: tl1 }), { acks: l1ack, decidedRows: l1dec });
  eq([l1h.awaiting.length, l1h.history.acked.map((a) => a.id), l1h.unsettled.size], [0, ["app-old"], 0], "L1: later, the history pass leaves the decided row alone too");
  const l1bare = await kRun(fakeDb2({ transactions: tl1 }), { acks: l1ack });
  eq(l1bare.awaiting.map((a) => a.key), ["row:app-old"], "M: a transaction-number ack never matches a history row directly");

  // M (a): a "no" by the nokey: key of a charge without a number sticks after it leaves the window.
  const nLine = () => [acct("1111", [t({ date: at("2026-08-11"), description: "EXAMPLE NOTES", chargedAmount: -20, chargedCurrency: "USD", originalAmount: -20, originalCurrency: "USD" })])];
  const nRow = () => ({ id: "notes-old", source: "card_scan", card_txn_id: null, occurred_at: "2026-08-11", vendor: "EXAMPLE NOTES", amount_gross: 2000, vat_amount: 0, amount_net: 2000, description: "20 USD", content_fingerprint: fingerprint(L, "2026-08-11", 2000, "EXAMPLE NOTES") });
  const nd = deriveRows(nLine(), { rates: plRates, today: "2026-08-13" });
  const nKey = nd.converted[0]?.key;
  eq([String(nKey).startsWith("nokey:"), (await kRun(fakeDb2({ transactions: [nRow()] }), { rows: nd.rows, converted: nd.converted })).awaiting.map((a) => a.key)], [true, ["row:notes-old"]], "M(a): a charge without a number, written at its foreign figure, waits");
  const nAck = new Map([[nKey, { action: "skip", reason: "the owner says no" }]]);
  const nIn = await kRun(fakeDb2({ transactions: [nRow()] }), { rows: nd.rows, converted: nd.converted, acks: nAck });
  eq([nIn.awaiting.length, nIn.unsettled.size, nIn.decided.map((d) => [d.row_id, d.ack_key])], [0, 0, [["notes-old", nKey]]], "M(a): in the window the nokey: skip settles it and records its row");
  const nDecFile = mergeDecided({}, nIn.decided);
  const nRead = parseDecided(JSON.stringify(nDecFile));
  eq([nDecFile.version, Object.keys(nRead.rows), parseDecided("{bad").error !== undefined, parseDecided(null).map.size, parseDecided('{"rows":[]}').error !== undefined], [1, ["notes-old"], true, 0, true], "M: fx-decided-rows.json round-trips, and a bad file is reported");
  const nOut = await kRun(fakeDb2({ transactions: [nRow()] }), { acks: nAck, decidedRows: nRead.map });
  eq([nOut.awaiting.length, nOut.unsettled.size, nOut.history.acked.map((a) => a.id), nOut.history.problems.length, nOut.decided.length], [0, 0, ["notes-old"], 0, 0], "M(a): out of the window it is never listed again, and the run stays green");
  eq((await kRun(fakeDb2({ transactions: [nRow()] }), { acks: nAck })).awaiting.map((a) => a.key), ["row:notes-old"], "M(a): without the recorded row, the bare nokey: ack would not have held");
  eq(mergeDecided({ x: { action: "skip", ack_key: "k", why: "w", date: "2026-08-01" } }, [{ row_id: "x", action: "book", ack_key: "k2", why: "w2", date: "2026-08-13" }]).rows.x.ack_key, "k", "M: an earlier decision is never rewritten");

  // M (d): two parts of one installment purchase, one number, both held: the key carries the part.
  const instLine = (n) => t({ identifier: 62, date: at("2026-08-11"), description: "EXAMPLE SEAT", chargedAmount: -20, chargedCurrency: "ILS", originalAmount: -40, originalCurrency: "USD", installments: { number: n, total: 2 } });
  const inst = (acks) => deriveRows([acct("1111", [instLine(1), instLine(2)])], { rates: plRates, today: "2026-08-13", acks });
  const i0 = inst(new Map());
  eq(i0.fxProblems.map((x) => [x.key, x.reason]), [[`${L}:62#p1/2`, "fx_unverified"], [`${L}:62#p2/2`, "fx_unverified"]], "M(d): both parts are held, each under its own key");
  const i2 = inst(new Map([[`${L}:62#p2/2`, { action: "skip", reason: "the owner says no" }]]));
  eq([i2.fxProblems.map((x) => x.key), i2.acked.map((x) => x.key)], [[`${L}:62#p1/2`], [`${L}:62#p2/2`]], "M(d): a skip on part 2 leaves part 1 held");
  const iBare = inst(new Map([[`${L}:62`, { action: "skip", reason: "the owner says no" }]]));
  eq([iBare.fxProblems.length, iBare.acked.length], [2, 0], "M(d): a skip by the shared number reaches neither part");
  eq([lineKey(L, t({ identifier: 61 }), "2026-08-11"), lineKey(L, t({ identifier: 61, installments: { number: 1, total: 1 } }), "2026-08-11"), txnIdOfKey(`${L}:62#p2/2`), txnIdOfKey(`${L}:61`), txnIdOfKey("nokey:x#p1/2")], [`${L}:61`, `${L}:61`, `${L}:62`, `${L}:61`, null], "M(d): a charge without installments keeps exactly its key; the number is read back from the key");
  const oldPend = parsePending(JSON.stringify({ version: 1, lines: { [`${L}:62`]: { key: `${L}:62`, state: "failed", line: { identifier: 62, installments: { number: 2, total: 2 } } }, [`${L}:61`]: { key: `${L}:61`, state: "failed", line: { identifier: 61 } } } }));
  eq([Object.keys(oldPend.lines), oldPend.lines[`${L}:62#p2/2`]?.key, nextPending({}, new Map([[`${L}:62#p2/2`, { kind: "failed", reason: "x", occurredAt: "2026-08-11" }]]), "a")[`${L}:62#p2/2`].card_txn_id], [[`${L}:62#p2/2`, `${L}:61`], `${L}:62#p2/2`, `${L}:62`], "M(d): an older pending entry of a part moves to its part key; others keep theirs");

  // M (b), (c): two parts of an installment share one transaction number (different days).
  const part = (id, date) => ({ id, source: "card_scan", card_txn_id: `${L}:88`, occurred_at: date, vendor: "EXAMPLE DESK", amount_gross: 5000, vat_amount: 0, amount_net: 5000, description: "50 USD", content_fingerprint: fingerprint(L, date, 5000, "EXAMPLE DESK") });
  const parts = () => [part("desk-a", "2026-03-02"), part("desk-b", "2026-03-03")];
  const skipA = await kRun(fakeDb2({ transactions: parts() }), { acks: new Map([["row:desk-a", { action: "skip", reason: "the owner says no" }]]) });
  eq([skipA.history.acked.map((a) => a.id), skipA.awaiting.map((a) => a.key)], [["desk-a"], ["row:desk-b"]], "M(b): a skip on one part leaves the other part listed");
  const skipNum = await kRun(fakeDb2({ transactions: parts() }), { acks: new Map([[`${L}:88`, { action: "skip", reason: "the owner says no" }]]) });
  eq([skipNum.history.acked.length, skipNum.awaiting.map((a) => a.key).sort()], [0, ["row:desk-a", "row:desk-b"]], "M(b): a skip by the shared number matches neither part");
  const bookA = await kRun(fakeDb2({ transactions: parts() }), { acks: new Map([["row:desk-a", { action: "book", amountAgorot: 18200, reason: "the statement" }]]) });
  eq(bookA.awaiting.map((a) => [a.key, a.to]).sort(), [["row:desk-a", 18200], ["row:desk-b", 18050]], "M(c): a book on one part books that part only; the other part waits at its own bank-rate figure");
  const bookNum = await kRun(fakeDb2({ transactions: parts() }), { acks: new Map([[`${L}:88`, { action: "book", amountAgorot: 17000, reason: "the statement" }]]) });
  eq(bookNum.awaiting.map((a) => [a.key, a.to]).sort(), [["row:desk-a", 18000], ["row:desk-b", 18050]], "M(c): a book by the shared number spreads to neither part");

  // K5: the attention file: what waits for the owner, per connection.
  const pl = {
    a: { key: "a", state: "failed", occurred_at: "2026-08-11" }, "row:x": { key: "row:x", state: "failed", occurred_at: "2026-03-02" },
    w: { key: "w", state: "waiting", occurred_at: "2026-08-12" }, "row:l": { key: "row:l", state: "locked", occurred_at: "2026-01-05" },
  };
  const ent = attentionEntry(pl, 2, "2026-08-13T05:00:00.000Z");
  eq([ent.decisions, ent.oldest, ent.waiting_rate, ent.locked, ent.history_awaiting], [2, "2026-03-02", 1, 1, 2], "K5: decisions, the oldest of them, rate waits, locked rows and corrections awaiting");
  const merged = mergeAttention(JSON.stringify(mergeAttention(null, "amex", attentionEntry({}, 0, "x"))), "isracard", ent);
  eq([Object.keys(merged.connections).sort(), merged.connections.amex.decisions, mergeAttention("{bad", "isracard", ent).connections.isracard.decisions], [["amex", "isracard"], 0, 2], "K5: one entry per connection, a broken file is started again");
}

// ── The morning wrappers: last-success on a run that logged in and wrote ────
// Exit 6 from import.mjs and exit 8 from a CARD connect.mjs mean "the rest was written, foreign
// charges wait for the owner": the last-success file is written (the bank reads it) and the morning
// still exits red. Exit 6 from connect.mjs is a login hold and never counts. Run in a sandbox with a
// fake node, so nothing real is touched.
{
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { spawnSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const HERE_T = path.dirname(fileURLToPath(import.meta.url));
  const made = [];
  const sandbox = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "hz-wrap-")); made.push(d); return d; };
  const has = (p) => fs.existsSync(p);
  if (process.platform !== "win32") {
    const sh = (env) => {
      const home = sandbox(), kit = path.join(home, "kit"), bin = path.join(home, ".makers-node", "bin");
      fs.mkdirSync(kit, { recursive: true }); fs.mkdirSync(bin, { recursive: true });
      fs.copyFileSync(path.join(HERE_T, "run-daily.sh"), path.join(kit, "run-daily.sh"));
      fs.writeFileSync(path.join(bin, "node"), `#!/bin/sh
case "$1" in
  import.mjs) exit "\${FAKE_IMPORT_RC:-0}" ;;
  providers.mjs) if [ "$2" = due ]; then printf '%s\\n' $FAKE_DUE; else printf 'amex\\tcard\\tx\\nleumi\\tbank\\tx\\n'; fi; exit 0 ;;
  connect.mjs) eval "exit \\\${FAKE_RC_$3:-0}" ;;
esac
exit 0
`, { mode: 0o755 });
      fs.writeFileSync(path.join(bin, "security"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      const r = spawnSync("bash", [path.join(kit, "run-daily.sh")], { env: { PATH: process.env.PATH, HOME: home, FAKE_DUE: "amex leumi", ...env }, encoding: "utf8" });
      const logs = path.join(home, "Library", "Logs");
      return { rc: r.status, isracard: has(path.join(logs, "hotzaot-card-sync.last-success")), amex: has(path.join(logs, "hotzaot-amex-sync.last-success")), leumi: has(path.join(logs, "hotzaot-leumi-sync.last-success")) };
    };
    eq(sh({ FAKE_IMPORT_RC: "6", FAKE_RC_amex: "8", FAKE_RC_leumi: "8" }), { rc: 6, isracard: true, amex: true, leumi: false }, "run-daily.sh: import 6 and a card's 8 write last-success and stay red; a bank's 8 does not count");
    eq(sh({ FAKE_IMPORT_RC: "0", FAKE_RC_amex: "8", FAKE_RC_leumi: "0" }), { rc: 8, isracard: true, amex: true, leumi: true }, "run-daily.sh: a card's 8 keeps the morning red (exit 8)");
    eq(sh({ FAKE_IMPORT_RC: "2", FAKE_RC_amex: "6", FAKE_RC_leumi: "1" }), { rc: 2, isracard: false, amex: false, leumi: false }, "run-daily.sh: a failed login (2), connect's hold (6) and 1 write no last-success");
  }
  const win = (env) => {
    const root = sandbox(), kit = path.join(root, "kit"), local = path.join(root, "local");
    fs.mkdirSync(kit, { recursive: true });
    fs.copyFileSync(path.join(HERE_T, "run-daily-win.mjs"), path.join(kit, "run-daily-win.mjs"));
    fs.writeFileSync(path.join(kit, "import.mjs"), "process.exit(Number(process.env.FAKE_IMPORT_RC || 0));\n");
    fs.writeFileSync(path.join(kit, "connect.mjs"), "const id = process.argv[process.argv.indexOf('--provider') + 1]; process.exit(Number(process.env['FAKE_RC_' + id] || 0));\n");
    fs.writeFileSync(path.join(kit, "secrets.mjs"), "export const hasSecret = () => true;\n");
    fs.writeFileSync(path.join(kit, "providers.mjs"), `import { join } from "node:path";
export const PROVIDERS = { amex: { kind: "card" }, leumi: { kind: "bank" } };
export const due = () => ["amex", "leumi"];
export const statePaths = (id) => ({ lastSuccess: join(process.env.LOCALAPPDATA, "hotzaot", id + "-sync.last-success") });
`);
    const r = spawnSync(process.execPath, [path.join(kit, "run-daily-win.mjs")], { env: { ...process.env, LOCALAPPDATA: local, ...env }, encoding: "utf8" });
    const d = path.join(local, "hotzaot");
    return { rc: r.status, isracard: has(path.join(d, "card-sync.last-success")), amex: has(path.join(d, "amex-sync.last-success")), leumi: has(path.join(d, "leumi-sync.last-success")) };
  };
  eq(win({ FAKE_IMPORT_RC: "6", FAKE_RC_amex: "8", FAKE_RC_leumi: "8" }), { rc: 6, isracard: true, amex: true, leumi: false }, "run-daily-win.mjs: import 6 and a card's 8 write last-success and stay red; a bank's 8 does not count");
  eq(win({ FAKE_IMPORT_RC: "0", FAKE_RC_amex: "8", FAKE_RC_leumi: "0" }), { rc: 8, isracard: true, amex: true, leumi: true }, "run-daily-win.mjs: a card's 8 keeps the morning red (exit 8)");
  eq(win({ FAKE_IMPORT_RC: "2", FAKE_RC_amex: "6", FAKE_RC_leumi: "1" }), { rc: 2, isracard: false, amex: false, leumi: false }, "run-daily-win.mjs: a failed login (2), connect's hold (6) and 1 write no last-success");
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
}

console.log(`ALL PASS (${n} checks)`);
