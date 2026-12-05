// ── Fixed monthly charges: pure detection (no I/O, unit-tested) ─────────────
// Judged on single charges, grouped by merchant and then by amount, so two
// subscriptions at one merchant (two Apple plans) are two lines, a charge that
// slips from the 31st to the 1st is neither lost nor doubled, and a one-off
// purchase at the same merchant is ignored.
// A merchant with more than 3 charges in a typical month (a supermarket, a
// café, fuel) is shopping, not a fixed charge, and is skipped.
// An amount group is a fixed charge when it was charged about once a month in
// at least 2 complete months before the latest one, and in at least 3 months
// in all (counting the latest), within ±15%; and it was charged this month or
// in the last 2 (otherwise it looks stopped). A rise of 8% and ₪3 or more in
// one of the recent months is flagged in the month it happened, and the
// monthly amount is always the current price.
// Installments show when they end; ones already paid off are left out.
// Bit/PayBox transfers and ATM withdrawals are never fixed charges; a bank
// transfer (rent, for example) can be.

import { normalizeVendor } from "./sort.ts";

const P2P = /\bbit\b|\bpaybox\b|פייבוקס|(^|\s)ביט(\s|$)/i;

export interface ChargeRow {
  occurred_at: string; // YYYY-MM-DD
  vendor: string | null;
  description: string | null;
  scope: "personal" | "business";
  category: string | null;
  amount_gross: number;
}

export interface FixedCharge {
  key: string;
  vendor: string;
  scope: "personal" | "business";
  category: string | null;
  monthly: number; // what it costs a month now (price × perMonth), agorot
  perMonth: number; // charges of this amount a month (two lines at one carrier = 2)
  every: 1 | 2; // 2 = a bill every two months (arnona, water, electricity): monthly is half
  months: number; // complete months it was charged in, of the last 6
  last: string; // latest month charged, YYYY-MM
  jumpFrom: number | null; // the price before a recent rise
  jumpMonth: string | null; // the month it rose, YYYY-MM
  latest: number; // current price of one charge
  endsAfter: string | null; // last installment month, YYYY-MM
  day: number; // the day of the month it usually comes (median), 1-31
}

const ATM = /משיכה מבנקט|משיכת מזומן|כספומט/;
const INSTALLMENT = /תשלום\s*(\d+)\s*מתוך\s*(\d+)/;

export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

function ymIndex(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  return y * 12 + m;
}

// The days of the month the group's charges came on (its amount band, ±15%).
function groupDays(months: Set<string>, cs: Charge[], usual: number): number[] {
  return cs.filter((c) => months.has(c.ym) && Math.abs(c.amount - usual) <= usual * 0.15).map((c) => c.day);
}

// The median day of the month, read around the month's edge: a charge that
// comes on the 30th, the 31st or the 1st is an end-of-month charge (day 31,
// clamped later to the month's length), not a mid-month one.
export function usualDay(days: number[]): number {
  if (!days.length) return 1;
  const edge = days.some((d) => d <= 7) && days.some((d) => d >= 24);
  if (!edge) return median(days);
  // The lower middle: between "the 31st" and "the 1st", the end of the month,
  // so a charge that came on the 30th is next expected at this month's end.
  const s = days.map((d) => (d <= 7 ? d + 31 : d)).sort((a, b) => a - b);
  const m = s[Math.floor((s.length - 1) / 2)];
  return m > 31 ? m - 31 : m;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const i = Math.floor(s.length / 2);
  return s.length % 2 ? s[i] : Math.round((s[i - 1] + s[i]) / 2);
}

type Charge = { ym: string; day: number; amount: number; inst: { n: number; of: number } | null };

// Amount groups: sorted charges, a new group whenever one is more than 15%
// above the group's first (smallest) amount.
function cluster(cs: Charge[]): Charge[][] {
  const sorted = [...cs].sort((a, b) => a.amount - b.amount);
  const out: Charge[][] = [];
  for (const c of sorted) {
    const g = out[out.length - 1];
    if (g && c.amount <= g[0].amount * 1.15) g.push(c);
    else out.push([c]);
  }
  return out;
}

export function findFixed(today: string, rows: ChargeRow[]): FixedCharge[] {
  const thisMonth = today.slice(0, 7);
  const window = Array.from({ length: 6 }, (_, i) => addMonths(thisMonth, -(i + 1))); // complete months
  const inWindow = new Set(window);
  const recent = new Set([addMonths(thisMonth, -1), addMonths(thisMonth, -2), thisMonth]);

  type G = { vendor: string; scope: ChargeRow["scope"]; cats: Map<string, number>; charges: Charge[] };
  const groups = new Map<string, G>();
  for (const r of rows) {
    const name = (r.vendor ?? "").trim();
    if (!name || P2P.test(name) || ATM.test(`${name} ${r.description ?? ""}`)) continue;
    const key = `${r.scope}|${normalizeVendor(name)}`;
    let g = groups.get(key);
    if (!g) {
      g = { vendor: name, scope: r.scope, cats: new Map(), charges: [] };
      groups.set(key, g);
    }
    const m = INSTALLMENT.exec(r.description ?? "");
    g.charges.push({ ym: r.occurred_at.slice(0, 7), day: Number(r.occurred_at.slice(8, 10)), amount: r.amount_gross, inst: m ? { n: Number(m[1]), of: Number(m[2]) } : null });
    if (r.category) g.cats.set(r.category, (g.cats.get(r.category) ?? 0) + 1);
  }

  const out: FixedCharge[] = [];
  for (const [vkey, g] of groups) {
    const past = g.charges.filter((c) => c.ym <= thisMonth);
    const seen = [...new Set(past.map((c) => c.ym))].sort();
    const last = seen[seen.length - 1];
    if (!last || !recent.has(last)) continue;
    // Shopping, not a subscription: many charges in a typical month.
    const perMonth = window.map((ym) => past.filter((c) => c.ym === ym).length).filter((n) => n > 0);
    if (perMonth.length === 0 || median(perMonth) > 3) continue;

    const base = past.filter((c) => inWindow.has(c.ym) && c.ym !== last);
    const latestCharges = past.filter((c) => c.ym === last);
    const used = new Set<Charge>();
    const cat = [...g.cats.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    // Groups that look like one charge a month. "price" is what it cost in its
    // latest base month (the current price, even after a small rise inside the
    // group's ±15%).
    const groupsOk = cluster(base)
      .map((grp) => {
        const months = new Set(grp.map((c) => c.ym));
        const lastBase = [...months].sort().pop()!;
        const priceByMonth = new Map<string, number>();
        for (const ym of months) priceByMonth.set(ym, median(grp.filter((c) => c.ym === ym).map((c) => c.amount)));
        // Charges a month now: the median of the last 3 calendar months it
        // spans, empty months included (so a charge that slips over a month
        // edge is still one a month, and a line opened or cancelled in the
        // middle of the window counts as it is today). Those 3 months must add
        // up to about k a month, or it is not a steady charge.
        const sorted = [...months].sort();
        const span = ymIndex(sorted[sorted.length - 1]) - ymIndex(sorted[0]) + 1;
        const tail = Array.from({ length: Math.min(3, span) }, (_, i) => addMonths(sorted[sorted.length - 1], -i));
        const counts = tail.map((ym) => grp.filter((c) => c.ym === ym).length).sort((a, b) => a - b);
        const k = Math.max(1, counts[Math.floor((counts.length - 1) / 2)]);
        const steady = Math.abs(counts.reduce((t, n) => t + n, 0) - counts.length * k) <= 1;
        const lastCount = grp.filter((c) => c.ym === lastBase).length;
        const allOne = [...months].every((ym) => grp.filter((c) => c.ym === ym).length === 1);
        return { months, steady, k, lastCount, allOne, usual: median(grp.map((c) => c.amount)), price: priceByMonth.get(lastBase)!, priceByMonth };
      })
      .filter((x) => x.months.size >= 2 && x.k <= 3 && x.steady && x.price > 0);
    // The latest month's charges are claimed in two passes: first every group
    // takes its same-price charges (from 15% below to 8% above its price), and
    // only then may a group without one take a higher charge (8% to 60% above),
    // from charges nobody claimed and that are not another group's price. So an
    // old price never steals the current price's charge. The higher-charge pass
    // runs only on a complete month: in the current month the subscription may
    // simply not have been charged yet, and a one-off at the same merchant
    // would pass for a rise.
    const same = (a: number, p: number) => a >= p * 0.85 && a <= p * 1.08;
    const hits = new Map<number, Charge[]>();
    groupsOk.forEach((x, i) => {
      const cs = latestCharges
        .filter((c) => !used.has(c) && same(c.amount, x.price))
        .sort((a, b) => Math.abs(a.amount - x.price) - Math.abs(b.amount - x.price))
        .slice(0, x.k);
      if (cs.length) {
        cs.forEach((c) => used.add(c));
        hits.set(i, cs);
      }
    });
    if (last < thisMonth) {
      groupsOk.forEach((x, i) => {
        if (hits.has(i)) return;
        const cs = latestCharges
          .filter((c) => !used.has(c) && !groupsOk.some((y) => same(c.amount, y.price)))
          .filter((c) => c.amount > x.price * 1.08 && c.amount <= x.price * 1.6 && c.amount - x.price >= 300)
          .sort((a, b) => a.amount - b.amount)
          .slice(0, x.k);
        if (cs.length) {
          cs.forEach((c) => used.add(c));
          hits.set(i, cs);
        }
      });
    }

    groupsOk.forEach((x, i) => {
      const hit = hits.get(i);
      const total = x.months.size + (hit ? 1 : 0);
      const lastHit = hit ? last : [...x.months].sort().pop()!;
      if (total < 3 || !recent.has(lastHit)) return;
      // The price month by month. A rise is 8% and ₪3 or more above every one
      // of the 3 months before it (so coming back from one cheaper month is not
      // a rise); it is flagged only when it happened in a recent month.
      const series = [...x.priceByMonth.entries()].sort((a, b) => a[0].localeCompare(b[0]));
      if (hit) series.push([last, median(hit.map((c) => c.amount))]);
      let jumpFrom: number | null = null;
      let jumpMonth: string | null = null;
      for (let j = series.length - 1; j > 0; j--) {
        const [ym, p] = series[j];
        const before = Math.max(...series.slice(Math.max(0, j - 3), j).map((e) => e[1]));
        if (p >= before * 1.08 && p - before >= 300) {
          if (recent.has(ym)) {
            jumpFrom = before;
            jumpMonth = ym;
          }
          break;
        }
      }
      const current = series[series.length - 1][1];
      // Lines charged now: a complete latest month says it outright (a line
      // was cancelled = fewer charges). In the current month, which may be
      // partial, the last complete month decides, unless more came already.
      const perMonth =
        hit && last < thisMonth
          ? Math.min(x.k, hit.length)
          : Math.min(x.k, Math.max(1, x.lastCount, hit?.length ?? 0));
      // A bill every two months: one charge each time, every gap exactly 2.
      const chargeMonths = series.map((e) => e[0]);
      const oneEach = x.allOne && x.k === 1 && (hit?.length ?? 1) === 1;
      const every: 1 | 2 =
        oneEach && chargeMonths.length >= 2 && chargeMonths.every((ym, j) => j === 0 || ymIndex(ym) - ymIndex(chargeMonths[j - 1]) === 2) ? 2 : 1;
      // Installments of this amount group (future rows included), when they end.
      const inst = g.charges
        .filter((c) => c.inst && Math.abs(c.amount - x.usual) <= x.usual * 0.15)
        .sort((a, b) => b.ym.localeCompare(a.ym))[0];
      const endsAfter = inst?.inst ? addMonths(inst.ym, inst.inst.of - inst.inst.n) : null;
      if (endsAfter && endsAfter < thisMonth) return; // already paid off
      out.push({
        key: `${vkey}|${x.usual}`,
        vendor: g.vendor,
        scope: g.scope,
        category: cat,
        monthly: every === 2 ? Math.round(current / 2) : current * perMonth,
        perMonth,
        every,
        months: total,
        last: lastHit,
        jumpFrom,
        jumpMonth,
        latest: current,
        endsAfter,
        day: usualDay([...groupDays(x.months, g.charges, x.usual), ...(hit ?? []).map((c) => c.day)]),
      });
    });
  }
  return out.sort((a, b) => b.monthly - a.monthly || a.key.localeCompare(b.key));
}

function daysIn(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// When the next charge should come: the usual day, in the month after the last
// one (two months after, for a bill every two months). "late" = that day has
// passed and it has not come yet.
export function nextCharge(f: Pick<FixedCharge, "last" | "day" | "every">, today: string): { date: string; late: boolean } {
  const ym = addMonths(f.last, f.every);
  const d = Math.min(Math.max(1, f.day), daysIn(ym));
  const date = `${ym}-${String(d).padStart(2, "0")}`;
  return { date, late: date < today };
}
