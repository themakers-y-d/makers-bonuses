import { addMonths, findFixed, nextCharge, usualDay } from "../src/lib/recurring.ts";
let fail = 0;
const eq = (n: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "PASS" : "FAIL", n, ok ? "" : JSON.stringify(got));
};
eq("addMonths", [addMonths("2026-12", 1), addMonths("2026-01", -1), addMonths("2026-06", -6)], ["2027-01", "2025-12", "2025-12"]);
const r = (d: string, v: string, a: number, desc: string | null = null, scope: "personal" | "business" = "business", category: string | null = "SaaS") => ({ occurred_at: d, vendor: v, description: desc, scope, category, amount_gross: a });
const rows = [
  // steady
  ...["2026-06-03", "2026-07-03", "2026-08-03", "2026-09-03", "2026-10-03", "2026-11-03"].map((d) => r(d, "Cellco", 9900)),
  // jumped last month
  r("2026-08-10", "StreamCo", 12000), r("2026-09-10", "StreamCo", 12000), r("2026-10-10", "StreamCo", 12000), r("2026-11-10", "StreamCo", 15600),
  // installments ending 2027-01 (a future row exists)
  r("2026-09-05", "PHONESHOP", 41250, "תשלום 2 מתוך 6"), r("2026-10-05", "PHONESHOP", 41250, "תשלום 3 מתוך 6"), r("2026-11-05", "PHONESHOP", 41250, "תשלום 4 מתוך 6"),
  r("2027-01-05", "PHONESHOP", 41250, "תשלום 6 מתוך 6"),
  // stopped: last seen in August
  r("2026-06-01", "Old", 5000), r("2026-07-01", "Old", 5000), r("2026-08-01", "Old", 5000),
  // unsteady
  r("2026-09-01", "Shop", 1000), r("2026-10-01", "Shop", 9000), r("2026-11-01", "Shop", 3000),
  // transfers never count
  ...["2026-09-01", "2026-10-01", "2026-11-01"].map((d) => r(d, "העברה בBIT", 10000, null, "personal")),
  // only twice
  r("2026-10-01", "Twice", 2000), r("2026-11-01", "Twice", 2000),
];
rows.push(
  // slips over the month edge: Oct empty, Nov twice; still found, not doubled
  r("2026-07-31", "Slip", 5000), r("2026-08-31", "Slip", 5000), r("2026-09-30", "Slip", 5000), r("2026-11-01", "Slip", 5000), r("2026-11-30", "Slip", 5000),
  // a one-off extra purchase at a fixed merchant does not flag a jump
  ...["2026-08-02", "2026-09-02", "2026-10-02", "2026-11-02"].map((d) => r(d, "CloudBox", 2400)), r("2026-11-20", "CloudBox", 30000),
  // installments that already ended in October are left out
  r("2026-08-07", "Done", 9000, "תשלום 2 מתוך 4"), r("2026-09-07", "Done", 9000, "תשלום 3 מתוך 4"), r("2026-10-07", "Done", 9000, "תשלום 4 מתוך 4"),
  // rent by bank transfer counts
  ...["2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"].map((d) => r(d, "העברה לבעל הבית", 650000, null, "personal", "דיור")),
);
// a supermarket: many varied charges a month, never a fixed charge
for (const ym of ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"])
  for (const [d, a] of [["03", 8000], ["09", 12000], ["14", 9500], ["21", 30000], ["27", 10500]] as const)
    rows.push(r(`${ym}-${d}`, "Super", a, null, "personal", "סופר"));
// two subscriptions at one merchant: two lines
for (const ym of ["2026-09", "2026-10", "2026-11"]) rows.push(r(`${ym}-15`, "StreamCo Two", 3000), r(`${ym}-16`, "StreamCo Two", 12000));
// price went up in September: one line at the new price, no false jump
for (const ym of ["2026-06", "2026-07", "2026-08"]) rows.push(r(`${ym}-12`, "Raised", 5000));
for (const ym of ["2026-09", "2026-10", "2026-11"]) rows.push(r(`${ym}-12`, "Raised", 6000));
// two plans, this month only the bigger one charged so far
for (const ym of ["2026-09", "2026-10", "2026-11"]) rows.push(r(`${ym}-05`, "TwoPlans", 4000), r(`${ym}-06`, "TwoPlans", 5000));
rows.push(r("2026-12-02", "TwoPlans", 5000));
// a typical small rise inside ±15%: ₪49.90 to ₪54.90 last month is flagged
for (const ym of ["2026-08", "2026-09", "2026-10"]) rows.push(r(`${ym}-20`, "Small", 4990));
rows.push(r("2026-11-20", "Small", 5490));
// it rose in October: flagged in October, current price shown
for (const ym of ["2026-07", "2026-08", "2026-09"]) rows.push(r(`${ym}-21`, "Oct", 4990));
for (const ym of ["2026-10", "2026-11"]) rows.push(r(`${ym}-21`, "Oct", 5490));
// two identical lines at one carrier: one row, two charges a month
for (const ym of ["2026-08", "2026-09", "2026-10", "2026-11"]) rows.push(r(`${ym}-15`, "Lines", 4990), r(`${ym}-15`, "Lines", 4990));
// one cheaper month (a promo), then back to the usual price: not a rise
for (const ym of ["2026-07", "2026-08", "2026-09", "2026-11"]) rows.push(r(`${ym}-17`, "Promo", 5000));
rows.push(r("2026-10-17", "Promo", 4000));
// not charged yet this month, a one-off in-app purchase this month: not a rise
for (const ym of ["2026-08", "2026-09", "2026-10", "2026-11"]) rows.push(r(`${ym}-25`, "Cloud", 1190));
rows.push(r("2026-12-01", "Cloud", 1490));
// one charge that slips over month edges: [1,2,1,2] over six months is one a month
for (const d of ["2026-06-30", "2026-08-01", "2026-08-31", "2026-09-30", "2026-11-01", "2026-11-30"]) rows.push(r(d, "Edge", 3000));
// two lines, one cancelled in November: one charge counted
for (const ym of ["2026-08", "2026-09", "2026-10"]) rows.push(r(`${ym}-16`, "Lines2", 2990), r(`${ym}-16`, "Lines2", 2990));
rows.push(r("2026-11-16", "Lines2", 2990));
// a rise after a promo month: measured from the usual price
for (const ym of ["2026-07", "2026-08", "2026-09"]) rows.push(r(`${ym}-18`, "PromoRise", 5000));
rows.push(r("2026-10-18", "PromoRise", 4000), r("2026-11-18", "PromoRise", 5500));
// two lines, one cancelled after August: the line still paid stays, once
for (const ym of ["2026-06", "2026-07", "2026-08"]) rows.push(r(`${ym}-19`, "MidCancel", 3990), r(`${ym}-19`, "MidCancel", 3990));
for (const ym of ["2026-09", "2026-10", "2026-11"]) rows.push(r(`${ym}-19`, "MidCancel", 3990));
// a second line opened in September: two a month now
for (const ym of ["2026-06", "2026-07", "2026-08"]) rows.push(r(`${ym}-22`, "MidOpen", 1990));
for (const ym of ["2026-09", "2026-10", "2026-11"]) rows.push(r(`${ym}-22`, "MidOpen", 1990), r(`${ym}-22`, "MidOpen", 1990));
// arnona every two months: half a month, marked
for (const ym of ["2026-06", "2026-08", "2026-10"]) rows.push(r(`${ym}-15`, "CityTax", 90000, null, "personal", "דיור"));
// two lines, one cancelled in November, December partial with one charge: once
for (const ym of ["2026-09", "2026-10"]) rows.push(r(`${ym}-03`, "LateCancel", 2490), r(`${ym}-03`, "LateCancel", 2490));
rows.push(r("2026-11-03", "LateCancel", 2490), r("2026-12-03", "LateCancel", 2490));
const f = findFixed("2026-12-04", rows);
const by = (v: string) => f.find((x) => x.vendor === v);
eq("found (and nothing else)", f.map((x) => x.vendor).sort(), ["העברה לבעל הבית", "PHONESHOP", "StreamCo", "Cellco", "StreamCo Two", "Lines", "Raised", "PromoRise", "Oct", "Small", "Promo", "Slip", "TwoPlans", "TwoPlans", "MidCancel", "MidOpen", "StreamCo Two", "Edge", "Lines2", "CloudBox", "Cloud", "CityTax", "LateCancel"].sort());
eq("sorted by monthly", f.every((x, i) => i === 0 || f[i - 1].monthly >= x.monthly), true);
eq("two lines: one row, both charges", f.filter((x) => x.vendor === "Lines").map((x) => [x.monthly, x.perMonth, x.latest]), [[9980, 2, 4990]]);
eq("back from a promo is not a rise", f.filter((x) => x.vendor === "Promo").map((x) => [x.monthly, x.jumpFrom]), [[5000, null]]);
eq("one-off this month is not a rise", f.filter((x) => x.vendor === "Cloud").map((x) => [x.monthly, x.jumpFrom]), [[1190, null]]);
eq("slipping charge counted once", f.filter((x) => x.vendor === "Edge").map((x) => [x.monthly, x.perMonth]), [[3000, 1]]);
eq("cancelled line not doubled", f.filter((x) => x.vendor === "Lines2").map((x) => [x.monthly, x.perMonth]), [[2990, 1]]);
eq("rise after promo from usual price", f.filter((x) => x.vendor === "PromoRise").map((x) => [x.monthly, x.jumpFrom, x.jumpMonth]), [[5500, 5000, "2026-11"]]);
eq("line cancelled mid-window: kept, once", f.filter((x) => x.vendor === "MidCancel").map((x) => [x.monthly, x.perMonth]), [[3990, 1]]);
eq("line opened mid-window: two a month", f.filter((x) => x.vendor === "MidOpen").map((x) => [x.monthly, x.perMonth]), [[3980, 2]]);
eq("every two months: half, marked", f.filter((x) => x.vendor === "CityTax").map((x) => [x.monthly, x.every, x.latest]), [[45000, 2, 90000]]);
eq("monthly charges are every 1", by("Cellco")!.every, 1);
eq("cancelled last complete month, partial now: once", f.filter((x) => x.vendor === "LateCancel").map((x) => [x.monthly, x.perMonth]), [[2490, 1]]);
eq("small rise flagged", f.filter((x) => x.vendor === "Small").map((x) => [x.monthly, x.jumpFrom, x.jumpMonth]), [[5490, 4990, "2026-11"]]);
eq("rise in October flagged in October", f.filter((x) => x.vendor === "Oct").map((x) => [x.monthly, x.jumpFrom, x.jumpMonth]), [[5490, 4990, "2026-10"]]);
eq("raised: one line, new price, no jump", f.filter((x) => x.vendor === "Raised").map((x) => [x.monthly, x.jumpFrom]), [[6000, null]]);
eq("two plans, one charged so far", f.filter((x) => x.vendor === "TwoPlans").map((x) => [x.monthly, x.jumpFrom]), [[5000, null], [4000, null]]);
eq("two subscriptions", f.filter((x) => x.vendor === "StreamCo Two").map((x) => x.monthly), [12000, 3000]);
eq("partner", [by("Cellco")!.monthly, by("Cellco")!.months, by("Cellco")!.jumpFrom], [9900, 6, null]);
eq("apple jumped, new price shown", [by("StreamCo")!.jumpFrom, by("StreamCo")!.latest, by("StreamCo")!.monthly, by("StreamCo")!.jumpMonth], [12000, 15600, 15600, "2026-11"]);
eq("installments end", by("PHONESHOP")!.endsAfter, "2027-01");
eq("slip not doubled", by("Slip")!.monthly, 5000);
eq("one-off is not a jump", [by("CloudBox")!.monthly, by("CloudBox")!.jumpFrom], [2400, null]);
eq("usual day", [by("Cellco")!.day, by("CityTax")!.day, by("LateCancel")!.day], [3, 15, 3]);
eq("next: monthly, not come yet this month = late", nextCharge(by("Cellco")!, "2026-12-04"), { date: "2026-12-03", late: true });
eq("next: every two months", nextCharge(by("CityTax")!, "2026-12-04"), { date: "2026-12-15", late: false });
eq("next: already charged this month", nextCharge(by("LateCancel")!, "2026-12-04"), { date: "2027-01-03", late: false });
eq("usualDay split 31/1 is the edge", [usualDay([31, 1, 31, 1]), usualDay([30, 1, 2]), usualDay([10, 12, 14]), usualDay([])], [31, 1, 12, 1]); // the month's end, never 16
eq("edge slip: end of month, not mid-month", by("Edge")!.day >= 28, true);
eq("next: day clamped to a short month", nextCharge({ last: "2027-01", day: 31, every: 1 }, "2027-02-01"), { date: "2027-02-28", late: false });
console.log(fail ? `${fail} FAILED` : "ALL PASS");
process.exit(fail ? 1 : 0);
