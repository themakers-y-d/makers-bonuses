import { anyAmountToAgorot, amountFromRaw, parseCapture, bodyToObject } from "../src/lib/capture.ts";
let fail = 0;
const eq = (n: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "PASS" : "FAIL", n, ok ? "" : JSON.stringify(got));
};
eq("number", anyAmountToAgorot(45.9), 4590);
eq("plain", anyAmountToAgorot("45.90"), 4590);
eq("shekel prefix", anyAmountToAgorot("₪45.90"), 4590);
eq("shekel suffix comma", anyAmountToAgorot("45,90 ₪"), 4590);
eq("rtl mark thousands", anyAmountToAgorot("‏₪1,234.50"), 123450);
eq("euro style", anyAmountToAgorot("1.234,50"), 123450);
eq("thousands comma", anyAmountToAgorot("1,234"), 123400);
eq("integer", anyAmountToAgorot("18"), 1800);
eq("ILS word", anyAmountToAgorot("ILS 32.00"), 3200);
eq("negative refund -> null", anyAmountToAgorot("-45.90"), null);
eq("zero -> null", anyAmountToAgorot("0"), null);
eq("empty -> null", anyAmountToAgorot(""), null);
eq("garbage -> null", anyAmountToAgorot("abc"), null);
eq("raw near shekel", amountFromRaw("Aroma Tel Aviv ₪45.90 Visa 1234"), 4590);
eq("raw decimals", amountFromRaw("Visa 1234 Aroma 45.90"), 4590);
eq("parse json fields", parseCapture({ Amount: "₪18.00", Merchant: " Aroma ", Name: "Visa" }), {
  amount: 1800, merchant: "Aroma", card: "Visa", raw: null, foreign: false,
});
eq("parse raw only", parseCapture({ raw: "ארומה ₪18.00" }), { amount: 1800, merchant: null, card: null, raw: "ארומה ₪18.00", foreign: false });
eq("body json", bodyToObject("application/json", '{"amount":"5"}'), { amount: "5" });
eq("body form", bodyToObject("application/x-www-form-urlencoded", "amount=5&merchant=x"), { amount: "5", merchant: "x" });
eq("body text", bodyToObject("text/plain", "₪5 x"), { raw: "₪5 x" });
eq("amount field holds whole input", parseCapture({ amount: "Visa 1234 ₪45.90 Aroma" }).amount, 4590);
eq("amount field bare ILS", parseCapture({ amount: "45,90 ש״ח" }).amount, 4590);
eq("dot thousands", anyAmountToAgorot("1.234"), 123400);
eq("dollar is foreign", parseCapture({ amount: "$45.00" }).foreign, true);
eq("shekel not foreign", parseCapture({ amount: "₪45.00" }).foreign, false);
eq("whole input kept as raw", parseCapture({ amount: "Visa 1234 ₪45.90 Aroma" }).raw, "Visa 1234 ₪45.90 Aroma");
// Android: MacroDroid sends the Google Wallet notification, its title as merchant and its text as raw.
eq("google wallet notification", parseCapture(bodyToObject("application/json", '{"merchant":"ארומה","raw":"₪45.90 עם Visa •••• 1234"}')),
  { amount: 4590, merchant: "ארומה", card: null, raw: "₪45.90 עם Visa •••• 1234", foreign: false });
eq("google wallet english", parseCapture({ merchant: "Aroma", raw: "₪1,234.50 with Mastercard ••1234" }).amount, 123450);
eq("google wallet foreign", parseCapture({ merchant: "Starbucks", raw: "$12.00 with Visa ••1234" }).foreign, true);
console.log(fail ? `${fail} FAILED` : "ALL PASS");
process.exit(fail ? 1 : 0);
