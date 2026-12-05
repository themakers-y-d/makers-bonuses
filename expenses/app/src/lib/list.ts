// ── The expenses list: pure search and filters (no I/O, unit-tested) ────────
// Every expense that counts (never a linked duplicate) from BOOKS_START on,
// from every source. Search finds a merchant, a word in the description, or an
// amount; the filters narrow by side, category, where it came from and dates.

export const NO_CAT = "בלי סיווג";

export type Origin = "phone" | "card" | "bank" | "mail" | "manual";
export const ORIGIN_LABEL: Record<Origin, string> = {
  phone: "מהטלפון",
  card: "כרטיס אשראי",
  bank: "בנק",
  mail: "מייל",
  manual: "נרשם בקונסולה",
};

export interface ListRow {
  id: string;
  occurred_at: string; // YYYY-MM-DD
  vendor: string | null;
  description: string | null;
  amount_gross: number; // agorot
  scope: "personal" | "business";
  category: string | null;
  origin: Origin;
}

export interface ListFilter {
  q: string;
  scope: "all" | "personal" | "business";
  cat: string | null; // NO_CAT = no category
  origin: Origin | null;
  from: string | null; // YYYY-MM-DD, inclusive
  to: string | null;
}

export const EMPTY: ListFilter = { q: "", scope: "all", cat: null, origin: null, from: null, to: null };

export function originOf(source: string | null, fingerprint: string | null): Origin {
  const fp = String(fingerprint ?? "");
  if (fp.startsWith("phone:")) return "phone"; // typed on the phone or an accepted Apple Pay tap
  if (source === "card_scan") return "card";
  if (source === "bank_import") return "bank";
  if (source === "gmail_scan") return "mail";
  return "manual";
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[֑-ׇ]/g, "").replace(/["'״׳]/g, "").replace(/\s+/g, " ").trim();
}

// A search that is a number looks for that amount: "45" finds ₪45 and ₪45.90,
// "45.9" finds ₪45.90 only. Anything else looks in the merchant and the
// description, every word must be there, in any order.
export function matches(r: ListRow, q: string): boolean {
  const t = norm(q);
  if (!t) return true;
  const num = t.replace(/[₪,\s]/g, "");
  if (/^\d+(\.\d{1,2})?$/.test(num)) {
    if (num.includes(".")) {
      const [w, f] = num.split(".");
      const target = Number(w) * 100 + Number(f.padEnd(2, "0"));
      return r.amount_gross === target;
    }
    return Math.floor(r.amount_gross / 100) === Number(num);
  }
  const hay = norm(`${r.vendor ?? ""} ${r.description ?? ""} ${r.category ?? ""}`);
  return t.split(" ").every((w) => hay.includes(w));
}

export function applyFilter(rows: ListRow[], f: ListFilter): ListRow[] {
  return rows
    .filter(
      (r) =>
        (f.scope === "all" || r.scope === f.scope) &&
        (f.cat === null || (f.cat === NO_CAT ? r.category === null : r.category === f.cat)) &&
        (f.origin === null || r.origin === f.origin) &&
        (f.from === null || r.occurred_at >= f.from) &&
        (f.to === null || r.occurred_at <= f.to) &&
        matches(r, f.q),
    )
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.amount_gross - a.amount_gross || a.id.localeCompare(b.id));
}

export interface DayGroup {
  date: string;
  total: number;
  rows: ListRow[];
}

// Rows already sorted newest first: one group per day, in the same order.
export function byDay(rows: ListRow[]): DayGroup[] {
  const out: DayGroup[] = [];
  for (const r of rows) {
    const g = out[out.length - 1];
    if (g && g.date === r.occurred_at) {
      g.rows.push(r);
      g.total += r.amount_gross;
    } else out.push({ date: r.occurred_at, total: r.amount_gross, rows: [r] });
  }
  return out;
}

// From the page address (?q=&scope=&cat=&origin=&from=&to=), anything unknown dropped.
export function filterFromParams(p: Record<string, string | string[] | undefined>, cats: string[]): ListFilter {
  const one = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : null);
  const date = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  const scope = one("scope");
  const cat = one("cat");
  const origin = one("origin");
  return {
    q: (one("q") ?? "").slice(0, 60),
    scope: scope === "personal" || scope === "business" ? scope : "all",
    cat: cat && (cat === NO_CAT || cats.includes(cat)) ? cat : null,
    origin: origin && origin in ORIGIN_LABEL ? (origin as Origin) : null,
    from: date(one("from")),
    to: date(one("to")),
  };
}
