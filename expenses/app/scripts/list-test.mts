import { applyFilter, byDay, EMPTY, filterFromParams, matches, NO_CAT, originOf, type ListRow } from "../src/lib/list.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { fail++; console.log(`FAIL ${name}\n  got  ${g}\n  want ${w}`); }
};
const r = (id: string, d: string, v: string, a: number, scope: "personal" | "business" = "personal", cat: string | null = "קניות", origin: ListRow["origin"] = "card", desc: string | null = null): ListRow =>
  ({ id, occurred_at: d, vendor: v, description: desc, amount_gross: a, scope, category: cat, origin });

const rows = [
  r("1", "2026-12-01", "סופר-פארם", 4590),
  r("2", "2026-12-03", "ארומה תל אביב", 1800, "personal", "אוכל בחוץ / קפה", "phone"),
  r("3", "2026-12-03", "פז", 32000, "business", "רכב ודלק", "card"),
  r("4", "2026-12-02", "Netflix", 4500, "personal", null, "mail", "מנוי חודשי"),
  r("5", "2026-12-04", "העברה לדני", 10000, "personal", null, "bank"),
];

eq("number finds whole shekels", applyFilter(rows, { ...EMPTY, q: "45" }).map((x) => x.id), ["4", "1"]);
eq("decimal finds exact", applyFilter(rows, { ...EMPTY, q: "45.9" }).map((x) => x.id), ["1"]);
eq("₪ and comma ok", applyFilter(rows, { ...EMPTY, q: "₪320" }).map((x) => x.id), ["3"]);
eq("text any order", applyFilter(rows, { ...EMPTY, q: "תל ארומה" }).map((x) => x.id), ["2"]);
eq("latin case-insensitive", applyFilter(rows, { ...EMPTY, q: "netf" }).map((x) => x.id), ["4"]);
eq("description searched", applyFilter(rows, { ...EMPTY, q: "מנוי" }).map((x) => x.id), ["4"]);
eq("geresh ignored", matches(r("x", "2026-12-01", "צ׳יפס", 100), "ציפס"), true);
eq("scope", applyFilter(rows, { ...EMPTY, scope: "business" }).map((x) => x.id), ["3"]);
eq("no category", applyFilter(rows, { ...EMPTY, cat: NO_CAT }).map((x) => x.id), ["5", "4"]);
eq("origin", applyFilter(rows, { ...EMPTY, origin: "phone" }).map((x) => x.id), ["2"]);
eq("dates inclusive", applyFilter(rows, { ...EMPTY, from: "2026-12-02", to: "2026-12-03" }).map((x) => x.id), ["3", "2", "4"]);
eq("sorted newest, then biggest", applyFilter(rows, EMPTY).map((x) => x.id), ["5", "3", "2", "4", "1"]);
eq("byDay", byDay(applyFilter(rows, EMPTY)).map((g) => [g.date, g.total, g.rows.length]), [["2026-12-04", 10000, 1], ["2026-12-03", 33800, 2], ["2026-12-02", 4500, 1], ["2026-12-01", 4590, 1]]);
eq("origin phone", originOf("manual", "phone:card:abc"), "phone");
eq("origin console manual", originOf("manual", null), "manual");
eq("origin card", originOf("card_scan", "x"), "card");
eq("params", filterFromParams({ q: "קפה", scope: "business", cat: "רכב ודלק", origin: "card", from: "2026-12-01", to: "bad" }, ["רכב ודלק"]), { q: "קפה", scope: "business", cat: "רכב ודלק", origin: "card", from: "2026-12-01", to: null });
eq("params unknown cat dropped", filterFromParams({ cat: "זבל", scope: "x", origin: "zz" }, ["רכב ודלק"]), EMPTY);
eq("params no-cat kept", filterFromParams({ cat: NO_CAT }, []).cat, NO_CAT);

console.log(fail ? `${fail} FAILED` : "ALL PASS");
if (fail) process.exit(1);
