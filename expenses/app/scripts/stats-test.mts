import { addDays, byCategory, months, sundayOf, weeks } from "../src/lib/stats.ts";
let fail = 0;
const eq = (n: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "PASS" : "FAIL", n, ok ? "" : JSON.stringify(got));
};
const r = (d: string, c: string | null, a: number) => ({ occurred_at: d, category: c, amount_gross: a });
const rows = [r("2026-12-01", "אוכל", 5000), r("2026-12-05", "אוכל", 3000), r("2026-12-06", "דלק", 20000), r("2026-12-09", null, 1000), r("2026-11-30", "אוכל", 99999), r("2027-01-02", "דלק", 7000)];
eq("sunday of a Tuesday", sundayOf("2026-12-01"), "2026-11-29");
eq("sunday of a Sunday", sundayOf("2026-12-06"), "2026-12-06");
eq("add days over a month", addDays("2026-12-30", 3), "2027-01-02");
eq(
  "weeks: first one starts at the start, last ends today, empty kept",
  weeks(rows, "2026-12-01", "2026-12-22").map((w) => [w.key, w.from, w.to, w.total]),
  [["w:2026-11-29", "2026-12-01", "2026-12-05", 8000], ["w:2026-12-06", "2026-12-06", "2026-12-12", 21000], ["w:2026-12-13", "2026-12-13", "2026-12-19", 0], ["w:2026-12-20", "2026-12-20", "2026-12-22", 0]],
);
eq("months across a year", months(rows, "2026-12-01", "2027-01-04").map((m) => [m.key, m.from, m.to, m.total]), [["m:2026-12", "2026-12-01", "2026-12-31", 29000], ["m:2027-01", "2027-01-01", "2027-01-04", 7000]]);
eq("nothing before the start", months(rows, "2026-12-01", "2026-12-31")[0].total, 29000);
eq(
  "by category, no category last",
  byCategory(rows, "2026-12-01", "2026-12-31").map((c) => [c.category, c.total, c.count]),
  [["דלק", 20000, 1], ["אוכל", 8000, 2], ["בלי סיווג", 1000, 1]],
);
console.log(fail ? `${fail} FAILED` : "ALL PASS");
process.exit(fail ? 1 : 0);
