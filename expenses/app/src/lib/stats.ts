// ── The charts' numbers: pure grouping (no I/O, unit-tested) ────────────────
// Expenses that count (never a linked duplicate) from BOOKS_START on, summed by
// week (Sunday to Saturday, the Israeli week), by month, and by category for
// whichever week or month the owner picked.

export const NO_CAT = "בלי סיווג";

export interface StatRow {
  occurred_at: string; // YYYY-MM-DD
  category: string | null;
  amount_gross: number; // agorot
}

export interface Period {
  key: string; // "w:YYYY-MM-DD" (the week's Sunday) or "m:YYYY-MM"
  from: string; // first day counted (never before the start)
  to: string; // last day counted (never after today)
  total: number;
}

export interface CatLine {
  category: string;
  total: number;
  count: number;
}

function day(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}
function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}
export function addDays(s: string, n: number): string {
  const d = day(s);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}
export function sundayOf(s: string): string {
  return addDays(s, -day(s).getUTCDay());
}
function nextMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}
function lastDayOf(ym: string): string {
  return addDays(`${nextMonth(ym)}-01`, -1);
}

const sumIn = (rows: StatRow[], from: string, to: string) =>
  rows.reduce((t, r) => (r.occurred_at >= from && r.occurred_at <= to ? t + r.amount_gross : t), 0);

// Every week from the start's week to today's, oldest first (empty weeks too).
export function weeks(rows: StatRow[], start: string, today: string): Period[] {
  const out: Period[] = [];
  for (let w = sundayOf(start); w <= today; w = addDays(w, 7)) {
    const from = w < start ? start : w;
    const end = addDays(w, 6);
    const to = end > today ? today : end;
    out.push({ key: `w:${w}`, from, to, total: sumIn(rows, from, to) });
  }
  return out;
}

// Every month from the start's month to today's, oldest first.
export function months(rows: StatRow[], start: string, today: string): Period[] {
  const out: Period[] = [];
  for (let ym = start.slice(0, 7); ym <= today.slice(0, 7); ym = nextMonth(ym)) {
    const from = `${ym}-01` < start ? start : `${ym}-01`;
    const end = lastDayOf(ym);
    const to = end > today ? today : end;
    out.push({ key: `m:${ym}`, from, to, total: sumIn(rows, from, to) });
  }
  return out;
}

// Spend per category inside [from, to], biggest first, "no category" last.
export function byCategory(rows: StatRow[], from: string, to: string): CatLine[] {
  const m = new Map<string, CatLine>();
  for (const r of rows) {
    if (r.occurred_at < from || r.occurred_at > to) continue;
    const k = r.category ?? NO_CAT;
    const l = m.get(k) ?? { category: k, total: 0, count: 0 };
    l.total += r.amount_gross;
    l.count += 1;
    m.set(k, l);
  }
  return [...m.values()].sort(
    (a, b) => Number(a.category === NO_CAT) - Number(b.category === NO_CAT) || b.total - a.total || a.category.localeCompare(b.category),
  );
}
