// ── Apple Pay capture: pure parsing (no I/O, unit-tested) ───────────────────
// An iOS Wallet "Transaction" automation posts each tap payment to
// /api/capture/<key>. What arrives depends on how the Shortcut was wired and on
// the phone's locale, so this accepts every shape we can expect:
//   amount: 45.9 | "45.90" | "₪45.90" | "45,90 ₪" | "‏₪1,234.50" | "1.234,50"
//   merchant / card: plain strings
//   raw: the whole Shortcut Input as text, when the owner picked the input itself
//        instead of its Amount / Merchant properties.

export const CAPTURE_KEY_RE = /^[A-Za-z0-9_-]{32,64}$/;

// Any money string → positive integer agorot, or null.
export function anyAmountToAgorot(input: unknown): number | null {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input <= 0) return null;
    const a = Math.round(input * 100);
    return a > 0 && a < 100_000_000 ? a : null;
  }
  if (typeof input !== "string") return null;
  // Keep digits, separators and a leading minus; drop currency signs, spaces,
  // RTL marks and letters (ILS, NIS, ש"ח).
  const s = input.replace(/[^\d.,-]/g, "");
  if (!s || s.startsWith("-") || !/\d/.test(s)) return null;
  const body = s.replace(/-/g, "");
  const lastDot = body.lastIndexOf(".");
  const lastComma = body.lastIndexOf(",");
  let normalized: string;
  if (lastDot >= 0 && lastComma >= 0) {
    // Both present: the later one is the decimal separator.
    normalized =
      lastDot > lastComma ? body.replace(/,/g, "") : body.replace(/\./g, "").replace(",", ".");
  } else if (lastComma >= 0) {
    // "45,90" is a decimal comma; "1,234" is thousands.
    normalized = /,\d{1,2}$/.test(body) && (body.match(/,/g) ?? []).length === 1
      ? body.replace(",", ".")
      : body.replace(/,/g, "");
  } else if (lastDot >= 0) {
    // "45.90" decimal; "1.234.567" and "1.234" thousands (a shekel amount
    // never has three decimals).
    normalized = (body.match(/\./g) ?? []).length > 1 || /\.\d{3}$/.test(body) ? body.replace(/\./g, "") : body;
  } else {
    normalized = body;
  }
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
  const a = Math.round(parseFloat(normalized) * 100);
  return Number.isFinite(a) && a > 0 && a < 100_000_000 ? a : null;
}

// The first money-looking number in free text ("Aroma ₪45.90 Visa" → 4590).
export function amountFromRaw(raw: string): number | null {
  const m = raw.match(/-?\d[\d.,]*\d|\d/g);
  if (!m) return null;
  // Prefer a number next to a currency sign, else the first with decimals,
  // else the first number at all.
  // A sign before the number wins over one after it ("1234 ₪45.90" is 45.90,
  // the 1234 being a card's last digits).
  const before = raw.match(/(?:₪|ILS|NIS|\$|€)\s*(\d[\d.,]*)/);
  const after = raw.match(/(\d[\d.,]*)\s*(?:₪|ILS|NIS|ש״ח|ש"ח)/);
  const pick = before?.[1] ?? after?.[1] ?? m.find((x) => /[.,]\d{2}$/.test(x)) ?? m[0];
  return anyAmountToAgorot(pick);
}

// "₪45.90", "45,90 ש״ח", "ILS 1,234.50": a single number with at most a
// currency sign around it.
function isBareMoney(v: string): boolean {
  const c = v.replace(/₪|ILS|NIS|ש״ח|ש"ח|[\s\u200e\u200f\u202a-\u202e]/g, "");
  return /^-?[\d.,]+$/.test(c);
}

function str(v: unknown, max: number): string | null {
  if (v === null || v === undefined) return null;
  const s = (typeof v === "string" ? v : typeof v === "number" ? String(v) : "")
    .replace(/[‎‏‪-‮]/g, "")
    .trim();
  return s ? s.slice(0, max) : null;
}

// Case-insensitive field lookup, so "Amount" / "amount" / "סכום" all work.
function field(body: Record<string, unknown>, names: string[]): unknown {
  const lower = new Map(Object.entries(body).map(([k, v]) => [k.trim().toLowerCase(), v]));
  for (const n of names) {
    if (lower.has(n)) return lower.get(n);
  }
  return undefined;
}

// A foreign-currency tap: the shekel amount is only known when the card charge
// arrives, so the app does not record it (the card company row counts it).
const FOREIGN_RE = /\$|€|£|USD|EUR|GBP|דולר|יורו/i;
export function isForeign(v: unknown): boolean {
  return typeof v === "string" && FOREIGN_RE.test(v);
}

export interface Captured {
  amount: number | null;
  merchant: string | null;
  card: string | null;
  raw: string | null;
  foreign: boolean;
}

export function parseCapture(body: Record<string, unknown>): Captured {
  const amountField = field(body, ["amount", "sum", "סכום"]);
  // When the whole transaction landed in the amount field, keep that text as
  // raw too, so the inbox can show where the money went.
  const raw =
    str(field(body, ["raw", "input", "text", "קלט"]), 500) ??
    (typeof amountField === "string" && !isBareMoney(amountField) ? str(amountField, 500) : null);
  let amount: number | null;
  if (typeof amountField === "string" && !isBareMoney(amountField)) {
    // Text with words or several numbers (the whole transaction was mapped into
    // the amount field): pick the money-looking number, never glue digits.
    amount = amountFromRaw(amountField);
  } else {
    amount = anyAmountToAgorot(amountField);
  }
  if (amount === null && raw) amount = amountFromRaw(raw);
  return {
    amount,
    merchant: str(field(body, ["merchant", "vendor", "store", "בית עסק", "סוחר"]), 120),
    card: str(field(body, ["card", "name", "cardname", "כרטיס"]), 80),
    raw,
    foreign: isForeign(amountField) || (amountField === undefined && isForeign(raw)),
  };
}

// The request body as an object, whatever the Shortcut sent (JSON, form, text).
export function bodyToObject(contentType: string, text: string): Record<string, unknown> {
  const t = text.slice(0, 4000);
  if (/json/i.test(contentType) || /^\s*\{/.test(t)) {
    try {
      const j = JSON.parse(t);
      if (j && typeof j === "object" && !Array.isArray(j)) return j as Record<string, unknown>;
    } catch {}
  }
  if (/x-www-form-urlencoded|multipart/i.test(contentType) && !/multipart/i.test(contentType)) {
    return Object.fromEntries(new URLSearchParams(t));
  }
  return t.trim() ? { raw: t } : {};
}
