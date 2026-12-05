import { daysInMonth, monthPicture } from "../src/lib/month.ts";
let fail = 0;
const eq = (n: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "PASS" : "FAIL", n, ok ? "" : JSON.stringify(got));
};
eq("days", [daysInMonth("2026-02"), daysInMonth("2028-02"), daysInMonth("2026-12")], [28, 29, 31]);
const m = monthPicture(
  "2026-12-04",
  [
    { category: "אוכל בבית / סופר", amount_gross: 150000 },
    { category: "אוכל בבית / סופר", amount_gross: 110000 },
    { category: "דיור", amount_gross: 650000 },
    { category: null, amount_gross: 5000 },
    { category: "מתנות", amount_gross: 9000 },
  ],
  [
    { category: "אוכל בבית / סופר", monthly_limit_agorot: 85000, saved_limit_agorot: 200000 },
    { category: "דיור", monthly_limit_agorot: 650000, saved_limit_agorot: null },
    { category: "מנויים", monthly_limit_agorot: 0, saved_limit_agorot: 30000 },
  ],
);
eq("saved total like the console (unsaved line = 0)", m.budget, 200000 + 0 + 30000);
eq("spent includes uncategorized", [m.spent, m.uncategorized], [924000, 5000]);
eq("over first, budget-only last", m.lines.map((l) => [l.category, l.over, l.spent]), [["אוכל בבית / סופר", 60000, 260000], ["דיור", 0, 650000], ["מתנות", 0, 9000], ["מנויים", 0, 0]]);
eq("no budget line", m.lines[2].budget, 0);
const w = monthPicture("2026-12-04", [], [{ category: "x", monthly_limit_agorot: 5000, saved_limit_agorot: null }]);
eq("nothing saved: draft used", w.budget, 5000);
eq("day", [m.day, m.days], [4, 31]);
console.log(fail ? `${fail} FAILED` : "ALL PASS");
process.exit(fail ? 1 : 0);
