import { notFound } from "next/navigation";
import { StatsApp, type StatsRow } from "../../(app)/stats/StatsApp";
import { TopBar } from "@/components/TopBar";
import { TabBar } from "@/components/TabBar";
import { AppToaster } from "@/components/AppToaster";
import { ConsoleThemeProvider } from "@/components/ThemeToggle";

// Dev-only visual harness for /stats with fabricated data. 404 in prod.
export default function PreviewStats() {
  if (process.env.NODE_ENV !== "development") notFound();
  const cats = ["אוכל בבית / סופר", "אוכל בחוץ / קפה", "תחבורה", "קניות", "דיור", null];
  const rows: StatsRow[] = [];
  // Fixed pseudo-random sample, so the preview is the same on every load.
  const rnd = (() => {
    const st = { v: 7 };
    return () => {
      st.v = (st.v * 9301 + 49297) % 233280;
      return st.v / 233280;
    };
  })();
  for (let d = 1; d <= 22; d++) {
    for (let i = 0; i < 3; i++) {
      rows.push({ occurred_at: `2026-12-${String(d).padStart(2, "0")}`, scope: rnd() > 0.8 ? "business" : "personal", category: cats[Math.floor(rnd() * cats.length)], amount_gross: Math.round(rnd() * 30000) + 1500 });
    }
  }
  return (
    <ConsoleThemeProvider>
      <div className="xp-shell" dir="rtl">
        <TopBar />
        <main><StatsApp rows={rows} today="2026-12-22" start="2026-12-01" failed={false} /></main>
        <TabBar />
        <AppToaster />
      </div>
    </ConsoleThemeProvider>
  );
}
