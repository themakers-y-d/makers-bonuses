// ── Expenses app: shared types + pure helpers ───────────────────────────────
// This app writes ONLY rows it created itself into the shared finance
// `transactions` table (source = 'manual'). It marks every row it owns with a
// content_fingerprint of the shape  phone:<pay>:<uuid>  so it never confuses
// its own rows with older manual rows entered by hand.
//
// Money is INTEGER AGOROT everywhere (same law as the finance back office).

export type Scope = "personal" | "business";

// How the owner paid. Only the first two can show up later as a card_scan row
// (Bit charges arrive through the card company as "העברה בBIT"), so only they enter
// matching. Cash and "other" are standalone expenses that always count.
export type Pay = "card" | "bit" | "cash" | "other";
export const PAYS: { key: Pay; label: string }[] = [
  { key: "card", label: "אשראי" },
  { key: "bit", label: "ביט" },
  { key: "cash", label: "מזומן" },
  { key: "other", label: "אחר" },
];
export const MATCHABLE: Pay[] = ["card", "bit"];

export const PHONE_PREFIX = "phone:";

export function makeFingerprint(pay: Pay, id: string): string {
  return `${PHONE_PREFIX}${pay}:${id}`;
}

export function parsePay(fp: string | null | undefined): Pay | null {
  if (!fp || !fp.startsWith(PHONE_PREFIX)) return null;
  const p = fp.slice(PHONE_PREFIX.length).split(":")[0];
  return (["card", "bit", "cash", "other"] as const).includes(p as Pay) ? (p as Pay) : null;
}

export interface PhoneRow {
  id: string;
  occurred_at: string;
  scope: Scope;
  category: string | null;
  vendor: string | null;
  description: string | null;
  amount_gross: number;
  content_fingerprint: string | null;
  duplicate_of: string | null;
  created_at: string;
}

export interface CardRow {
  id: string;
  source: string; // 'card_scan' | 'bank_import';
  occurred_at: string;
  vendor: string | null;
  amount_gross: number;
  scope: Scope;
  category: string | null;
  cpa_package_id: string | null;
  duplicate_of: string | null;
}

// An Apple Pay tap waiting in expense_inbox for the owner's personal/business.
export interface InboxItem {
  id: string;
  captured_at: string;
  amount_gross: number;
  merchant: string | null;
  card_name: string | null;
  raw: string | null;
  suggest: { scope: Scope; category: string | null } | null;
}

export interface Category {
  scope: Scope;
  name_he: string;
  default_recognized_pct: number | null;
  // How often the owner used it lately (all sources), for the short list.
  uses?: number;
}

// Income / transfer categories never belong on an expense entry.
export function isExpenseCategory(name: string): boolean {
  return !/הכנסה|משכורת|הפרשות|דיבידנד/.test(name);
}

// "12.5" / "12,50" / "₪ 1,200" → agorot. Returns null for anything that is not
// a positive amount under ₪1,000,000.
export function shekelsToAgorot(raw: string): number | null {
  const cleaned = String(raw).replace(/[₪\s]/g, "");
  // A comma followed by exactly 1-2 digits at the end is a decimal comma.
  const normalized = /,\d{1,2}$/.test(cleaned)
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned.replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const agorot = Math.round(parseFloat(normalized) * 100);
  if (!Number.isFinite(agorot) || agorot <= 0 || agorot >= 100_000_000) return null;
  return agorot;
}

export function formatShekels(agorot: number): string {
  const v = agorot / 100;
  return `₪${v.toLocaleString("he-IL", {
    minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

// Today in Israel as YYYY-MM-DD (the server runs in UTC).
export function todayIL(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
}

// ── Matching (pure) ─────────────────────────────────────────────────────────
// A card charge may post a few days before or after the moment the owner logged
// it. Auto-link ONLY when the pairing is unambiguous both ways: exactly one
// unclaimed card row with the identical amount inside the window, and that
// card row is the only candidate of exactly one phone row. Anything else is
// left for the owner to pick. A wrong link would hide a real expense, which is
// worse than a visible pending one (the back office's dedup standard).
export const MATCH_WINDOW = { before: 3, after: 10 } as const;

// After this many days with no card row, a card/bit entry is shown to the owner
// as "no charge found" (installments, a different card, a typo in the amount).
export const STALE_DAYS = 12;

export function inWindow(phoneDate: string, cardDate: string): boolean {
  const d = daysBetween(phoneDate, cardDate);
  return d >= -MATCH_WINDOW.before && d <= MATCH_WINDOW.after;
}

// Which charge rows can be the same payment as a phone entry at all.
// Card entries match the card company rows only. Bit entries match the card company rows, or a
// bank row that is itself a Bit transfer. Cash withdrawals and every other
// bank line are never candidates (a ₪200 card entry must not stick to a ₪200
// ATM withdrawal).
// "ביט" but never "ביטוח" (ביטוח לאומי is a bank line too); "bit" as a word.
const BIT_RE = /(^|[^a-z])bit([^a-z]|$)|ביט(?!וח)/i;
export function eligible(p: PhoneRow, c: CardRow): boolean {
  const pay = parsePay(p.content_fingerprint);
  if (c.source === "card_scan") return pay === "card" || pay === "bit";
  if (c.source === "bank_import") return pay === "bit" && BIT_RE.test(c.vendor ?? "");
  return false;
}

export function exactCandidates(p: PhoneRow, cards: CardRow[]): CardRow[] {
  return cards.filter(
    (c) => eligible(p, c) && c.amount_gross === p.amount_gross && inWindow(p.occurred_at, c.occurred_at),
  );
}

export function planAutoLinks(
  pending: PhoneRow[],
  freeCards: CardRow[],
): { phoneId: string; cardId: string }[] {
  const candByPhone = new Map<string, CardRow[]>();
  const phonesByCard = new Map<string, string[]>();
  for (const p of pending) {
    const cands = exactCandidates(p, freeCards);
    candByPhone.set(p.id, cands);
    for (const c of cands) phonesByCard.set(c.id, [...(phonesByCard.get(c.id) ?? []), p.id]);
  }
  const links: { phoneId: string; cardId: string }[] = [];
  for (const p of pending) {
    const cands = candByPhone.get(p.id) ?? [];
    if (cands.length !== 1) continue;
    if ((phonesByCard.get(cands[0].id) ?? []).length !== 1) continue;
    links.push({ phoneId: p.id, cardId: cands[0].id });
  }
  return links;
}

// Card rows the owner can choose from for a phone row that did not auto-link:
// same amount first, then nearest amount, inside a wider date window.
export function pickerOptions(p: PhoneRow, freeCards: CardRow[], limit = 8): CardRow[] {
  return freeCards
    .filter((c) => {
      if (!eligible(p, c)) return false;
      const d = daysBetween(p.occurred_at, c.occurred_at);
      return d >= -10 && d <= 40;
    })
    .sort((a, b) => {
      const da = Math.abs(a.amount_gross - p.amount_gross);
      const db = Math.abs(b.amount_gross - p.amount_gross);
      if (da !== db) return da - db;
      return Math.abs(daysBetween(p.occurred_at, a.occurred_at)) - Math.abs(daysBetween(p.occurred_at, b.occurred_at));
    })
    .slice(0, limit);
}
