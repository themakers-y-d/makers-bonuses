// card-import/lib.mjs — the pure part: scraper lines in, transaction rows out.
// No network, no database, so test.mjs runs it on made-up lines.
//
// The rules are the ones that run every morning in the system this kit came
// from (an Isracard importer plus the back office that turned its lines into
// rows). Each rule below says why it exists; most of them are a bug that
// happened once.
import { createHash } from "node:crypto";

// The same function as normalizeVendor in src/lib/sort.ts. vendor_memory is
// keyed by it, so it has to stay byte-identical.
// A reference code the card company glues to some merchants, different every
// month ("SPOTIFY P11A22B33C", then "SPOTIFY P44D55E66F"): a Latin word of 6 or
// more characters with letters and at least two digits, never the first word.
// Dropped, so the merchant is one place for memory, sorting and fixed charges.
// The first word is the merchant itself ("1PASSWORD COM" stays whole, so two
// shops never collapse into "com"). Hebrew words never match.
const REF_CODE = /^(?=(?:[a-z]*\d){2})(?=[a-z0-9]*[a-z])[a-z0-9]{6,}$/;
export function normalizeVendor(v) {
  const plain = plainVendor(v);
  return plain.split(" ").filter((w, i) => i === 0 || !REF_CODE.test(w)).join(" ");
}
// The fingerprint keeps the code: changing it would mint a second row for
// every charge already in the database.
function plainVendor(v) {
  return String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

// The scraper parses a statement day as local midnight and returns it with
// toISOString(), so "21.11" comes back as "2026-11-20T22:00:00.000Z".
// Cutting that string at 10 characters books the charge a day early.
// The date is read in Israel time instead, whatever zone the Mac is in.
const IL_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit",
});
export function israelDate(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return IL_DAY.format(d); // en-CA formats as YYYY-MM-DD
}

// Shekels (a number or a string like "1,234.50") to integer agorot.
// An amount that does not parse is an error, never a zero.
export function toAgorot(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const n = Number(String(value).replace(/[₪,\s]/g, ""));
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

export function last4(accountNumber) {
  return String(accountNumber ?? "").replace(/\D/g, "").slice(-4) || "????";
}

// Stable over what a posted line really is: which card, which day, how much,
// from whom. Memo and installment text are left out on purpose: the card
// company rewords them between fetches, which would mint a second row.
// Two identical charges on the same day get |2, |3: the first keeps the plain
// key, so a re-fetch of a day with one charge finds the same row.
export function fingerprint(cardLabel, occurredAt, agorot, vendor, index = 1) {
  const key = [plainVendor(cardLabel), occurredAt, String(agorot), plainVendor(vendor)].join("|");
  return "card:" + createHash("sha256").update(index > 1 ? `${key}|${index}` : key).digest("hex");
}

/**
 * accounts: the scraper's result.accounts ([{ accountNumber, txns: [...] }]).
 * opts.label: which card company the lines came from (providers.mjs id; isracard by default, the
 *   name every Isracard row already carries in its fingerprint).
 * opts.businessCards: last-4 digits the owner said are business cards.
 * opts.memory: Map normalizeVendor(vendor) -> { scope, category, recognized_pct }.
 * Returns { rows, perCard, skipped, signProblem }.
 */
export function deriveRows(accounts, opts = {}) {
  const business = new Set((opts.businessCards ?? []).map(String));
  const memory = opts.memory ?? new Map();
  const rows = [];
  const perCard = {};
  const skipped = { pending: 0, refund: 0, zero: 0, undated: 0, badAmount: 0 };
  const seen = new Map();
  let completed = 0;
  let negatives = 0;

  for (const a of accounts ?? []) {
    const l4 = last4(a.accountNumber);
    const label = `${opts.label ?? "isracard"}-${l4}`;
    const cardScope = business.has(l4) ? "business" : "personal";
    perCard[l4] ??= { lines: 0, rows: 0, totalAgorot: 0, scope: cardScope };
    for (const t of a.txns ?? []) {
      perCard[l4].lines += 1;
      // Posted lines only. A pending charge changes its date and amount when it
      // posts, and would come back as a second row.
      if (String(t.status ?? "completed").toLowerCase() !== "completed") { skipped.pending += 1; continue; }
      completed += 1;
      const signed = toAgorot(t.chargedAmount);
      if (signed === null) { skipped.badAmount += 1; continue; }
      if (signed < 0) negatives += 1;
      // Negative is a charge. A positive line is a refund or credit: skipped and
      // counted, never booked, because a refund is not spending.
      if (signed === 0) { skipped.zero += 1; continue; }
      if (signed > 0) { skipped.refund += 1; continue; }
      const occurredAt = israelDate(t.date) ?? israelDate(t.processedDate);
      if (!occurredAt) { skipped.undated += 1; continue; }

      const agorot = Math.abs(signed);
      const vendor = String(t.description ?? "").trim();
      const base = fingerprint(label, occurredAt, agorot, vendor);
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);

      const mem = memory.get(normalizeVendor(vendor));
      // A merchant the owner already filed keeps his decision. A business card
      // makes an unknown merchant business; everything else is personal.
      const scope = mem?.scope ?? cardScope;
      const isBusiness = scope === "business";

      const parts = [];
      const memo = String(t.memo ?? "").trim();
      if (memo) parts.push(memo);
      const cur = String(t.originalCurrency ?? "").trim().toUpperCase();
      // chargedAmount is the shekels the card really billed, so it is the
      // amount. The original currency is kept in the description.
      if (cur && cur !== "ILS") {
        const orig = toAgorot(t.originalAmount);
        parts.push(orig ? `${Math.abs(orig) / 100} ${cur}` : cur);
      }
      const inst = t.installments;
      // Isracard often puts the same "תשלום N מתוך M" in the memo already; say it once.
      if (inst && Number(inst.total) > 1 && !/תשלום\s*\d/.test(memo)) parts.push(`תשלום ${inst.number ?? "?"} מתוך ${inst.total}`);

      rows.push({
        occurred_at: occurredAt,
        scope,
        direction: "expense",
        category: mem?.category ?? null,
        vendor: vendor || null,
        description: parts.join(" · ") || null,
        amount_gross: agorot,
        vat_amount: 0,
        amount_net: agorot,
        recognized_pct: isBusiness ? (mem?.recognized_pct ?? null) : null,
        // Personal rows count right away. A business merchant the owner already
        // filed (scope + category, on /sort) counts right away too; an unknown
        // one on a business card waits for the owner.
        review_status: isBusiness && !mem?.category ? "needs_review" : "confirmed",
        source: "card_scan",
        content_fingerprint: n > 1 ? fingerprint(label, occurredAt, agorot, vendor, n) : base,
        card_txn_id: t.identifier !== undefined && t.identifier !== null && String(t.identifier).trim() !== ""
          ? `${label}:${String(t.identifier).trim()}` : null,
      });
      perCard[l4].rows += 1;
      perCard[l4].totalAgorot += agorot;
    }
  }
  // If the card company ever flips its sign convention, every charge would look
  // like a refund and the import would quietly bring in nothing.
  const signProblem = completed > 0 && negatives === 0;
  return { rows, perCard, skipped, signProblem };
}

// ── The bank (Bank Hapoalim): account lines in, transaction rows out ─────────
// Money out is an expense, money in is income, both personal. Card lines:
//
// NETWORK_RE: Bank Hapoalim books each charge of its cards as its own line named
//   after the network ("מסטרקרד"). The wording does not say WHICH card, so a line
//   is skipped only when the card importer (B2) brought a charge of the same
//   amount within 7 days (opts.cardRows, one for one). An unmatched line younger
//   than 10 days is left for a later morning (the card may not have come in yet,
//   say Isracard blocked one morning); older, it is a card B2 does not pull: KEPT,
//   waiting for the owner. Only while B2 is working (opts.cardFresh): with B2
//   stuck, an unmatched line is never kept, or every charge B2 brings back later
//   would be counted twice. Money IN on such a line
//   is a card refund: skipped, like the card importer skips refunds.
// ISRACARD_BILL_RE: a monthly Isracard bill, the total of charges B2 already
//   brought one by one: skipped, and counted in `skipped.cardBill`.
// OTHER_CARD_RE: a bill of a card company B2 cannot pull (Amex, Max, Cal, Diners,
//   Leumi Card). It is the only record of those purchases: KEPT, waiting. Money
//   IN on such a line is a refund: skipped, like the card importer.
// SAVINGS_RE: money moved to or from savings, or between the owner's own
//   accounts, is neither spending nor income: skipped and counted.
export const NETWORK_RE = /מסטרקרד|מאסטרקארד|מאסטרכרד|mastercard|^\s*ויזה\s*$|^\s*visa\s*$/i;
export const ISRACARD_BILL_RE = /ישראכרט|isracard/i;
export const OTHER_CARD_RE = /ישראכרט|isracard|אמריקן\s*אקספרס|אמקס|\bamex\b|ויזה|(^|\s)כאל(\s|$)|מקס\s*איט|(^|\s)מקס(\s|$)|לאומי\s*קארד|דיינרס|כרטיס(י)?\s*אשראי|\bvisa\b|\bmax\s*it\b|diners|\bcal\b/i;
// Words as whole words: "מקס" is a card company, "מקסים" is a shop. Plain text in, so a phrase the
// owner gave in the fitting step can never be a broken pattern.
// The card_txn_id of every card row starts with this (deriveRows: `${label}-${last4}:${identifier}`),
// so the rows of one card company can be found again. Rows from a site that gives no transaction
// number have no card_txn_id at all.
export const cardTxnPrefix = (id) => `${id}-`;

// For which days a card company's monthly bill in a bank is covered by its charges in the app (and so
// skipped). Returns null when it is not covered at all: then the bill is the only record and is kept.
//   connected: the card is connected now (stored + its ready file; Isracard: stored)
//   stored:    its details are stored (maybe being stored again, before the window run)
//   okMs:      its last good morning (ms), or null
//   firstMs:   its oldest charge in the app (ms, found by cardTxnPrefix), or null
// A bill pays for the month before it, so it is covered from 30 days after the oldest charge on. A
// card that ran but left no findable rows (an older install) keeps the old rule: always covered.
// A card that never ran and has no rows covers nothing. A stopped card covers up to 35 days after its
// last good morning.
export function cardBillCoverage({ connected, stored, okMs, firstMs }) {
  const DAY = 86400000;
  const from = firstMs === null || firstMs === undefined ? null : firstMs + 30 * DAY;
  if (connected) return { from, until: null };
  if (stored && from !== null) return { from, until: null };
  if (okMs !== null && okMs !== undefined) return { from, until: okMs + 35 * DAY };
  return null;
}

// Whole words, so "מקס" never matches inside "מקסים". A Hebrew word may carry up to two of the
// letters Hebrew glues in front (ל, ב, ה, ו, מ, ש, כ): "לישראכרט" is still Isracard.
export function wordsRe(words) {
  const list = (words ?? []).map((w) => String(w).trim()).filter(Boolean)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*"));
  return list.length ? new RegExp(`(^|[^\\p{L}])[ובלמהשכ]{0,2}(${list.join("|")})($|[^\\p{L}])`, "iu") : null;
}
export const SAVINGS_RE = /הפקדה\s*ל(ח|חי)סכון|הפקדה\s*ל(פ|פי)קדון|משיכה\s*מ(פ|פי)קדון|משיכה\s*מ(ח|חי)סכון|פרעון\s*(פ|פי)קדון|העברה\s*בין\s*חשבונות|קרן\s*השתלמות|קופת\s*גמל/;
export const WAIT_NOTE = {
  network: "חיוב בכרטיס שלא נמצא בחיובי הכרטיס שנמשכים לאפליקציה. אם הכרטיס הזה כבר נמשך, לא לרשום",
  other: "חיוב של חברת אשראי שלא מחוברת לאפליקציה. זה הרישום היחיד של הקניות האלה",
};

/**
 * opts.label: which bank (providers.mjs id; hapoalim by default, as every row it wrote carries).
 * opts.billWords: how the bills of the CONNECTED card companies are worded (skipped: their charges
 *   came one by one). Isracard's by default. A bill of any other card company is kept (OTHER_CARD_RE).
 * opts.bills: the same, per card company, with the days its charges cover:
 *   [{ words, from, until }] (ms; null = open). A bill dated before `from` (its charges are older than
 *   anything the card brought) or after `until` (the card was stopped) is the only record of those
 *   purchases, so it is kept, waiting for the owner, like a bill of a card that was never connected.
 * opts.cardLineWords / opts.leaveOutWords: the owner's own wording from the fitting step
 *   (bank-config.json): more per-charge card lines, and more moves that are neither spending nor income.
 */
export function deriveBankRows(accounts, opts = {}) {
  const memory = opts.memory ?? new Map();
  const BILL_RE = opts.billWords ? wordsRe(opts.billWords) : opts.bills ? null : ISRACARD_BILL_RE;
  const BILLS = (opts.bills ?? []).map((b) => ({ re: wordsRe(b.words), from: b.from ?? null, until: b.until ?? null })).filter((b) => b.re);
  const LINE_RE = wordsRe(opts.cardLineWords);
  const OUT_RE = wordsRe(opts.leaveOutWords);
  const from = opts.from ?? null; // config.json bankFrom: lines before it came from an export file (mission C)
  // Card charges B2 brought, as a pool: each matches one bank line at most.
  const pool = (opts.cardRows ?? []).map((c) => ({ day: Date.parse(c.occurred_at), agorot: Number(c.amount_gross), used: false }));
  const rows = [];
  const perAccount = {};
  const today = opts.today ? Date.parse(opts.today) : Date.now();
  const cardFresh = opts.cardFresh !== false;
  const skipped = { pending: 0, cardBill: 0, cardMatched: 0, cardRefund: 0, cardDeferred: 0, savings: 0, beforeFrom: 0, zero: 0, undated: 0, badAmount: 0 };
  const waiting = { network: 0, other: 0 };
  const leftOut = []; // the savings lines, printed by name so none disappears unseen
  const seen = new Map();
  for (const a of accounts ?? []) {
    const acct = String(a.accountNumber ?? "").replace(/\D/g, "").slice(-4) || "????";
    const label = `${opts.label ?? "hapoalim"}-${acct}`;
    perAccount[acct] ??= { out: 0, outAgorot: 0, in: 0, inAgorot: 0 };
    for (const t of a.txns ?? []) {
      if (String(t.status ?? "completed").toLowerCase() !== "completed") { skipped.pending += 1; continue; }
      const signed = toAgorot(t.chargedAmount);
      if (signed === null) { skipped.badAmount += 1; continue; }
      if (signed === 0) { skipped.zero += 1; continue; }
      const text = `${t.description ?? ""} ${t.memo ?? ""}`.trim();
      const desc = String(t.description ?? "").trim();
      let wait = null;
      if (NETWORK_RE.test(desc) || (LINE_RE && LINE_RE.test(desc))) {
        if (signed > 0) { skipped.cardRefund += 1; continue; }
        const day = Date.parse(t.date);
        const hit = pool.find((c) => !c.used && c.agorot === -signed && Math.abs(c.day - day) <= 7 * 86400000);
        if (hit) { hit.used = true; skipped.cardMatched += 1; continue; }
        if (!cardFresh || today - day < 10 * 86400000) { skipped.cardDeferred += 1; continue; }
        wait = "network";
      } else if (BILL_RE && BILL_RE.test(text)) { skipped.cardBill += 1; continue; }
      else if (BILLS.some((b) => b.re.test(text))) {
        const day = Date.parse(t.date);
        const covered = BILLS.some((b) => b.re.test(text) && (b.from === null || day >= b.from) && (b.until === null || day <= b.until));
        if (covered) { skipped.cardBill += 1; continue; }
        if (signed > 0) { skipped.cardRefund += 1; continue; }
        wait = "other";
      }
      else if (OTHER_CARD_RE.test(text)) {
        if (signed > 0) { skipped.cardRefund += 1; continue; }
        wait = "other";
      }
      else if (SAVINGS_RE.test(text) || (OUT_RE && OUT_RE.test(text))) { skipped.savings += 1; leftOut.push({ date: t.date, description: desc, amount: signed / 100 }); continue; }
      const occurredAt = israelDate(t.date) ?? israelDate(t.processedDate);
      if (!occurredAt) { skipped.undated += 1; continue; }
      if (from && occurredAt < from) { skipped.beforeFrom += 1; continue; }
      if (wait) waiting[wait] += 1;
      const agorot = Math.abs(signed);
      const out = signed < 0;
      const vendor = String(t.description ?? "").trim();
      const key = ["bank", plainVendor(label), occurredAt, String(signed), plainVendor(vendor)].join("|");
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      const mem = out && !wait ? memory.get(normalizeVendor(vendor)) : null;
      const memo = [wait ? WAIT_NOTE[wait] : "", String(t.memo ?? "").trim()].filter(Boolean).join(" · ");
      rows.push({
        occurred_at: occurredAt,
        scope: mem?.scope ?? "personal",
        direction: out ? "expense" : "income",
        category: mem?.category ?? null,
        vendor: vendor || null,
        description: memo || null,
        amount_gross: agorot,
        vat_amount: 0,
        amount_net: agorot,
        recognized_pct: mem?.scope === "business" ? (mem?.recognized_pct ?? null) : null,
        review_status: wait || (mem?.scope === "business" && !mem?.category) ? "needs_review" : "confirmed",
        source: "bank_import",
        content_fingerprint: "bank:" + createHash("sha256").update(n > 1 ? `${key}|${n}` : key).digest("hex"),
        card_txn_id: null,
      });
      if (out) { perAccount[acct].out += 1; perAccount[acct].outAgorot += agorot; }
      else { perAccount[acct].in += 1; perAccount[acct].inAgorot += agorot; }
    }
  }
  return { rows, perAccount, skipped, waiting, leftOut };
}

// The library can put the login it sent into an error message (issue 1223: Isracard and Amex, on a
// page that is not JSON), and that request is form-encoded. Every message that is printed, logged or
// written to a hold file goes through here first (fail() and hold() in import.mjs and connect.mjs): each stored value is cut out, raw, URL-encoded (both ways) and JSON-escaped, and so is whatever
// follows a login field's name.
export function redact(text, secrets = []) {
  let s = String(text ?? "");
  for (const v of secrets) {
    const t = String(v ?? "").trim();
    if (t.length < 3) continue;
    const formEnc = new URLSearchParams({ v: t }).toString().slice(2);
    for (const form of new Set([t, encodeURIComponent(t), formEnc, JSON.stringify(t).slice(1, -1)])) s = s.split(form).join("***");
  }
  s = s.replace(/(\b(password|card6Digits|card6|userCode|username|nationalID|otpLongTermToken|num|id)"?\s*[:=]\s*)("[^"]*"|[^\s,&}]+)/gi, "$1***");
  return s;
}
