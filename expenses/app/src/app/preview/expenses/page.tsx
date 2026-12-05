import { notFound } from "next/navigation";
import { ExpensesList } from "../../(app)/expenses/ExpensesList";
import { TopBar } from "@/components/TopBar";
import { TabBar } from "@/components/TabBar";
import { AppToaster } from "@/components/AppToaster";
import { ConsoleThemeProvider } from "@/components/ThemeToggle";
import { EMPTY, type ListRow } from "@/lib/list";

// Dev-only visual harness with fabricated data (no auth, no DB). 404 in prod.
export default function PreviewExpenses() {
  if (process.env.NODE_ENV !== "development") notFound();
  const r = (id: string, d: string, v: string, a: number, scope: ListRow["scope"], cat: string | null, origin: ListRow["origin"]): ListRow =>
    ({ id, occurred_at: d, vendor: v, description: null, amount_gross: a, scope, category: cat, origin });
  const rows = [
    r("1", "2026-12-04", "ארומה", 1800, "personal", "אוכל בחוץ / קפה", "phone"),
    r("2", "2026-12-04", "פז", 32000, "business", "רכב ודלק", "card"),
    r("3", "2026-12-03", "שופרסל", 41290, "personal", "אוכל בבית / סופר", "card"),
    r("4", "2026-12-02", "Netflix", 4990, "personal", null, "mail"),
    r("5", "2026-12-01", "העברה לחבר", 10000, "personal", null, "bank"),
  ];
  return (
    <ConsoleThemeProvider>
      <div className="xp-shell" dir="rtl">
        <TopBar />
        <main>
          <ExpensesList rows={rows} categories={["אוכל בחוץ / קפה", "רכב ודלק", "אוכל בבית / סופר"]} initial={EMPTY} today="2026-12-04" failed={false} />
        </main>
        <TabBar />
        <AppToaster />
      </div>
    </ConsoleThemeProvider>
  );
}
