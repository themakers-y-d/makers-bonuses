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
export function normalizeVendor(v) {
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
  const key = [normalizeVendor(cardLabel), occurredAt, String(agorot), normalizeVendor(vendor)].join("|");
  return "card:" + createHash("sha256").update(index > 1 ? `${key}|${index}` : key).digest("hex");
}

/**
 * accounts: the scraper's result.accounts ([{ accountNumber, txns: [...] }]).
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
    const label = `isracard-${l4}`;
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
      if (inst && Number(inst.total) > 1) parts.push(`תשלום ${inst.number ?? "?"} מתוך ${inst.total}`);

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
        // Personal rows count right away. Business rows wait for the owner to
        // confirm category, recognized % and allocation number.
        review_status: isBusiness ? "needs_review" : "confirmed",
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
