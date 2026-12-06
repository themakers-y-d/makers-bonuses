import { buildSuggestions, groupForSort, isSortable, isTransfer, normalizeVendor } from "../src/lib/sort.ts";
let fail = 0;
const eq = (n: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "PASS" : "FAIL", n, ok ? "" : JSON.stringify(got));
};
eq("transfer bit", ["העברה בBIT", 'העברה ב BIT בנה"פ', "PAYBOX", "ביט", "Apple Pay", "אטליז השכונה", "ORBIT SHOP", "JABITAT CAFE", "APPLE PAY STORE X", "חברת ביטוח", "ביטוח לאומי", "ביטמן קפה", "העברה ביט"].map(isTransfer), [true, true, true, true, true, false, false, false, false, false, false, false, true]);
eq("cash rows not sortable", [isSortable("cashrest:abc"), isSortable("phone:cash:1"), isSortable(null)], [false, true, true]);
eq("normalize", normalizeVendor("  TEMU   COM "), "temu com");
eq("a bank transfer line is a transfer", isTransfer("העב' לאחר-נייד"), true);
eq("ref code dropped", normalizeVendor("SPOTIFY P11A22B33C"), normalizeVendor("SPOTIFY P44D55E66F"));
eq("ref code dropped, value", normalizeVendor("SPOTIFY P44D55E66F"), "spotify");
eq("plain words kept", normalizeVendor("OPENAI  CHATGPT SUBS"), "openai chatgpt subs");
eq("hebrew kept", normalizeVendor("סונול צומת השרון נתנ"), "סונול צומת השרון נתנ");
eq("a code alone is kept", normalizeVendor("AB12CD34"), "ab12cd34");
eq("the first word is the merchant", normalizeVendor("1PASSWORD COM"), "1password com");
eq("two shops never collapse", normalizeVendor("1PASSWORD COM") !== normalizeVendor("7ELEVEN COM"), true);
eq("one digit is a brand, not a code", normalizeVendor("STORE 3DPRINT"), "store 3dprint");
const r = (id: string, v: string, d: string, a: number) => ({ id, occurred_at: d, vendor: v, description: null, amount_gross: a });
const rows = [
  r("1", "אטליז השכונה", "2026-11-01", 10000),
  r("2", "אטליז  השכונה ", "2026-11-20", 5000),
  r("3", "TEMU COM", "2026-10-01", 30000),
  r("4", "העברה בBIT", "2026-11-14", 40000),
  r("5", "העברה בBIT", "2026-11-29", 5000),
];
const sugg = buildSuggestions(
  [{ vendor: "אטליז השכונה", scope: "personal", category: "אוכל בבית / סופר" }, { vendor: "temu com", scope: "business", category: "x" }],
  [{ vendor: "TEMU COM", category: "קניות" }, { vendor: "TEMU COM", category: "קניות" }, { vendor: "TEMU COM", category: "אחר אישי" }, { vendor: "העברה בBIT", category: "אחר אישי" }],
);
const g = groupForSort(rows, sugg);
eq("order and grouping", g.map((x) => [x.key, x.count, x.total, x.suggest]), [
  ["temu com", 1, 30000, "קניות"],
  ["אטליז השכונה", 2, 15000, "אוכל בבית / סופר"],
  ["row:5", 1, 5000, null],
  ["row:4", 1, 40000, null],
]);
eq("range", [g[1].from, g[1].to], ["2026-11-01", "2026-11-20"]);
// Below 2/3 there is no suggestion from history.
const weak = buildSuggestions([], [{ vendor: "A", category: "x" }, { vendor: "A", category: "y" }]);
eq("no weak suggestion", weak.has("a"), false);
console.log(fail ? `${fail} FAILED` : "ALL PASS");
process.exit(fail ? 1 : 0);
