import { notFound } from "next/navigation";
import { ExpenseApp } from "../(app)/ExpenseApp";
import { TopBar } from "@/components/TopBar";
import { TabBar } from "@/components/TabBar";
import { AppToaster } from "@/components/AppToaster";
import { ConsoleThemeProvider } from "@/components/ThemeToggle";
import type { Category, PhoneRow } from "@/lib/expenses";

// Dev-only visual harness with fabricated data (no auth, no DB). 404 in prod.
export default function Preview() {
  if (process.env.NODE_ENV !== "development") notFound();
  const today = "2026-12-02";
  const r = (id: string, d: string, v: string, a: number, pay: string, scope: "personal" | "business", cat: string | null, dup: string | null = null): PhoneRow => ({
    id, occurred_at: d, scope, category: cat, vendor: v, description: null, amount_gross: a,
    content_fingerprint: `phone:${pay}:${id}`, duplicate_of: dup, created_at: d,
  });
  const rows = [
    r("1", today, "קפה", 1800, "card", "personal", "אוכל בחוץ / קפה"),
    r("2", today, "דלק", 32000, "card", "business", "רכב ודלק", "c9"),
    r("3", "2026-12-01", "שוק", 8500, "cash", "personal", "אוכל בבית / סופר"),
    r("4", "2026-11-18", "ספר", 9900, "card", "personal", "קניות"),
  ];
  const categories: Category[] = [
    "אוכל בחוץ / קפה", "אוכל בבית / סופר", "תחבורה", "קניות", "ספורט ואימון", "בריאות וטיפוח", "בילויים ופנאי", "אחר אישי",
  ].map((n): Category => ({ scope: "personal", name_he: n, default_recognized_pct: null }))
    .concat(["רכב ודלק", "SaaS וכלים דיגיטליים", "ציוד", "כיבוד"].map((n): Category => ({ scope: "business", name_he: n, default_recognized_pct: 100 })));
  return (
    <ConsoleThemeProvider>
      <div className="xp-shell" dir="rtl">
        <TopBar />
        <main>
        <ExpenseApp
          today={today}
          rows={rows}
          categories={categories}
          decisions={[{ phone: rows[3], reason: "stale", options: [
            { id: "c1", source: "card_scan", occurred_at: "2026-11-20", vendor: "סטימצקי", amount_gross: 3300, scope: "personal", category: null, cpa_package_id: null, duplicate_of: null },
          ] }]}
          cardById={{ c9: { vendor: "פז", date: today } }}
          linkedNow={0}
          inbox={[
            { id: "i1", captured_at: `${today}T09:12:00Z`, amount_gross: 1800, merchant: "ארומה", card_name: "Visa", raw: null, suggest: { scope: "personal", category: "אוכל בחוץ / קפה" } },
            { id: "i2", captured_at: `${today}T07:40:00Z`, amount_gross: 24990, merchant: "KSP", card_name: "Visa", raw: null, suggest: null },
          ]}
          applePayOn={false}
          loose={{ count: 23, total: 418700 }}
          bizReview={9}
          review={[
            { id: "r1", occurred_at: "2026-12-01", vendor: "SUPER ONLINE", category: null, amount_gross: 48120 },
            { id: "r2", occurred_at: "2026-11-30", vendor: "אטליז השכונה", category: "אוכל בבית / סופר", amount_gross: 18450 },
          ]}
          month={{
            spent: 1450000, budget: 2050000, day: 2, days: 31, uncategorized: 90122,
            lines: [
              { category: "אוכל בבית / סופר", spent: 231000, budget: 175000, over: 56000 },
              { category: "דיור", spent: 650000, budget: 650000, over: 0 },
              { category: "חשבונות", spent: 60900, budget: 150000, over: 0 },
              { category: "מתנות", spent: 9000, budget: 0, over: 0 },
            ],
          }}
        />
        </main>
        <TabBar />
        <AppToaster />
      </div>
    </ConsoleThemeProvider>
  );
}
