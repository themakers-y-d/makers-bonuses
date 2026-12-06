// ── Sorting uncategorized expenses: pure grouping (no I/O, unit-tested) ─────
// Personal expenses that reached the books with no category are invisible to
// the budgets and to the back office's breakdown. The /sort screen groups them by merchant,
// biggest total first, so one tap files every charge from the same place, and
// that choice is remembered (vendor_memory) for next month's import.
// Transfers (Bit, PayBox) go to a different person each time: they are never
// grouped into one decision and never taught to memory; each is sorted alone.

// A reference code the card company glues to some merchants, different every
// month ("SPOTIFY P11A22B33C", then "SPOTIFY P44D55E66F"): a Latin word of 6 or
// more characters with letters and at least two digits, never the first word.
// Dropped, so the merchant is one place for memory, sorting and fixed charges.
// The first word is the merchant itself ("1PASSWORD COM" stays whole, so two
// shops never collapse into "com"). Hebrew words never match.
const REF_CODE = /^(?=(?:[a-z]*\d){2})(?=[a-z0-9]*[a-z])[a-z0-9]{6,}$/;
export function normalizeVendor(v: string | null | undefined): string {
  // Every importer must key vendor_memory with this same function,
  // so a key written here is the key the next import looks up.
  const plain = String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return plain.split(" ").filter((w, i) => i === 0 || !REF_CODE.test(w)).join(" ");
}

// Also a generic name that says nothing about the merchant ("Apple Pay").
export const TRANSFER_RE = /\bbit\b|\bpaybox\b|פייבוקס|(^|\s)ביט(\s|$)|העברה ב|העברה ל|העב' ל|^\s*apple pay\s*$/i;
export function isTransfer(vendor: string | null | undefined): boolean {
  return TRANSFER_RE.test(String(vendor ?? ""));
}

// Rows the app itself derives (the cash remainder rows) are never sorted here:
// their category follows the withdrawal, and their side must stay personal.
export function isSortable(fingerprint: string | null | undefined): boolean {
  return !String(fingerprint ?? "").startsWith("cashrest:");
}

export interface LooseRow {
  id: string;
  occurred_at: string;
  vendor: string | null;
  description: string | null;
  amount_gross: number;
}

export interface SortGroup {
  key: string; // normalized vendor, or "row:<id>" for a single transfer
  vendor: string; // as shown
  ids: string[];
  total: number; // agorot
  count: number;
  from: string;
  to: string;
  transfer: boolean;
  suggest: string | null; // a category the owner already used for this merchant
}

// suggestFor: normalized vendor -> category already known (memory or history).
export function groupForSort(rows: LooseRow[], suggestFor: Map<string, string>): SortGroup[] {
  const groups = new Map<string, SortGroup>();
  for (const r of rows) {
    const transfer = isTransfer(r.vendor);
    const norm = normalizeVendor(r.vendor) || "(בלי שם)";
    const key = transfer ? `row:${r.id}` : norm;
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        vendor: (r.vendor ?? "").trim() || "בלי שם",
        ids: [],
        total: 0,
        count: 0,
        from: r.occurred_at,
        to: r.occurred_at,
        transfer,
        suggest: transfer ? null : (suggestFor.get(norm) ?? null),
      };
      groups.set(key, g);
    }
    g.ids.push(r.id);
    g.total += r.amount_gross;
    g.count += 1;
    if (r.occurred_at < g.from) g.from = r.occurred_at;
    if (r.occurred_at > g.to) g.to = r.occurred_at;
  }
  // Merchants first, biggest total first; transfers after, newest first.
  return [...groups.values()].sort((a, b) => {
    if (a.transfer !== b.transfer) return a.transfer ? 1 : -1;
    if (a.transfer) return b.to.localeCompare(a.to) || a.key.localeCompare(b.key);
    return b.total - a.total || a.key.localeCompare(b.key);
  });
}

// The one category history points at for a merchant: vendor memory wins (a
// decision the owner made); otherwise the category used most for that merchant,
// only when it is clearly the usual one (at least 2/3 of its categorized rows).
export function buildSuggestions(
  memory: { vendor: string; scope: string; category: string | null }[],
  history: { vendor: string | null; category: string | null }[],
): Map<string, string> {
  const out = new Map<string, string>();
  const counts = new Map<string, Map<string, number>>();
  for (const h of history) {
    if (!h.category) continue;
    const k = normalizeVendor(h.vendor);
    if (!k) continue;
    const m = counts.get(k) ?? new Map<string, number>();
    m.set(h.category, (m.get(h.category) ?? 0) + 1);
    counts.set(k, m);
  }
  for (const [k, m] of counts) {
    const total = [...m.values()].reduce((s, n) => s + n, 0);
    const [best, n] = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (n * 3 >= total * 2) out.set(k, best);
  }
  for (const v of memory) {
    if (v.scope === "personal" && v.category) out.set(normalizeVendor(v.vendor), v.category);
  }
  return out;
}
