import { planCash, remainderId } from "../src/lib/cash.ts";
let fail = 0;
const eq = (n: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "PASS" : "FAIL", n, ok ? "" : JSON.stringify(got));
};
const w = (id: string, d: string, a: number) => ({ id, occurred_at: d, amount_gross: a, category: "אחר אישי", duplicate_of: null });
const e = (id: string, d: string, a: number) => ({ id, occurred_at: d, amount_gross: a });
const sum = (p: { split: boolean; remainder: number; withdrawal: { amount_gross: number } }[], es: { amount_gross: number }[]) =>
  p.reduce((s, x) => s + (x.split ? x.remainder : x.withdrawal.amount_gross), 0) + es.reduce((s, x) => s + x.amount_gross, 0);

// No cash entries: the bank row counts alone.
let p = planCash([w("a", "2026-11-12", 100000)], []);
eq("no entries no split", p.map((x) => [x.split, x.remainder]), [[false, 100000]]);
// Partly reported: entries + remainder = withdrawal.
let es = [e("1", "2026-11-12", 20000), e("2", "2026-11-20", 15000)];
p = planCash([w("a", "2026-11-12", 100000)], es);
eq("partly reported", p.map((x) => [x.split, x.reported, x.remainder]), [[true, 35000, 65000]]);
eq("total equals withdrawal", sum(p, es), 100000);
// Over-reported: remainder 0, extra still counts.
es = [e("1", "2026-11-13", 80000), e("2", "2026-11-14", 50000)];
p = planCash([w("a", "2026-11-12", 100000)], es);
eq("over reported remainder 0", p[0].remainder, 0);
eq("over reported total", sum(p, es), 130000);
// Entry before any withdrawal stays alone.
es = [e("1", "2026-10-01", 5000)];
p = planCash([w("a", "2026-11-12", 100000)], es);
eq("entry before first withdrawal", [p[0].split, p[0].reported], [false, 0]);
eq("entry before first withdrawal total", sum(p, es), 105000);
// Two withdrawals: each entry goes to the latest on or before its date.
es = [e("1", "2026-11-05", 1000), e("2", "2026-11-12", 2000), e("3", "2026-11-30", 3000)];
p = planCash([w("b", "2026-11-12", 60000), w("a", "2026-11-01", 50000)], es);
eq("newest pool pays first", p.map((x) => [x.withdrawal.id, x.reported]), [["a", 1000], ["b", 5000]]);
eq("two pools total", sum(p, es), 110000);
// Overflow spills into the older pool: 1,000 on 1.11 + 500 on 10.11, then 800
// of cash after 10.11 = 1,500 counted, not 1,800.
es = [e("1", "2026-11-15", 80000)];
p = planCash([w("a", "2026-11-01", 100000), w("b", "2026-11-10", 50000)], es);
eq("spill into older pool", p.map((x) => [x.withdrawal.id, x.reported, x.remainder, x.split]), [["a", 30000, 70000, true], ["b", 50000, 0, true]]);
eq("spill total", sum(p, es), 150000);
// Cash beyond every withdrawal counts on its own.
es = [e("1", "2026-11-15", 200000)];
p = planCash([w("a", "2026-11-01", 100000), w("b", "2026-11-10", 50000)], es);
eq("beyond all pools total", sum(p, es), 200000);
// Two withdrawals the same day: the id breaks the tie, the total holds.
es = [e("1", "2026-11-10", 70000)];
p = planCash([w("y", "2026-11-10", 50000), w("x", "2026-11-10", 50000)], es);
eq("same day order", p.map((x) => [x.withdrawal.id, x.reported]), [["x", 20000], ["y", 50000]]);
eq("same day total", sum(p, es), 100000);
// Invariant on a mixed history: counted = max(withdrawals, ...) never double.
const ws = [w("a", "2026-10-02", 30000), w("b", "2026-10-20", 20000), w("c", "2026-11-05", 40000)];
es = [e("0", "2026-10-01", 1000), e("1", "2026-10-03", 10000), e("2", "2026-10-25", 35000), e("3", "2026-11-06", 10000), e("4", "2026-11-30", 50000)];
p = planCash(ws, es);
const reportedAll = p.reduce((s, x) => s + x.reported, 0);
const entriesAll = es.reduce((s, x) => s + x.amount_gross, 0);
eq("invariant: reported never above entries", reportedAll <= entriesAll, true);
eq("invariant: counted = withdrawals + unpaid cash", sum(p, es), 90000 + (entriesAll - reportedAll));
eq("invariant: no pool below 0", p.every((x) => x.remainder >= 0 && x.reported + x.remainder === x.withdrawal.amount_gross), true);
// A frozen pool takes exactly its cap; the rest of the cash falls on the next.
es = [e("1", "2026-11-15", 60000)];
p = planCash([w("a", "2026-11-01", 100000), { ...w("b", "2026-11-10", 50000), cap: 20000, frozen: true }], es);
eq("frozen cap", p.map((x) => [x.withdrawal.id, x.reported]), [["a", 40000], ["b", 20000]]);
// A withdrawal imported later never takes cash away from a frozen pool.
p = planCash([{ ...w("a", "2026-11-01", 100000), cap: 30000, frozen: true }, w("b", "2026-11-10", 50000)], es);
eq("frozen filled first", p.map((x) => [x.withdrawal.id, x.reported]), [["a", 30000], ["b", 30000]]);
// Cap 0 pool passes everything through.
p = planCash([w("a", "2026-11-01", 100000), { ...w("b", "2026-11-10", 50000), cap: 0 }], es);
eq("cap zero", p.map((x) => [x.withdrawal.id, x.reported]), [["a", 60000], ["b", 0]]);
// Stable remainder id.
eq("remainder id shape", /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/.test(remainderId("0123456789abcdef0123456789abcdef0123")), true);
console.log(fail ? `${fail} FAILED` : "ALL PASS");
process.exit(fail ? 1 : 0);
