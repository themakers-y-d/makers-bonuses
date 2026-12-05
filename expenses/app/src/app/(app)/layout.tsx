import { requireOwnerOrRedirect } from "@/lib/auth";
import { TopBar } from "@/components/TopBar";
import { TabBar } from "@/components/TabBar";
import { ResumeRefresh } from "@/components/ResumeRefresh";
import { AppToaster } from "@/components/AppToaster";
import { ConsoleThemeProvider } from "@/components/ThemeToggle";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Owner gate (defense in depth alongside middleware + RLS).
  await requireOwnerOrRedirect();
  return (
    <ConsoleThemeProvider>
      <div className="xp-shell" dir="rtl">
        <TopBar />
        <main>{children}</main>
        <TabBar />
        <ResumeRefresh />
        <AppToaster />
      </div>
    </ConsoleThemeProvider>
  );
}
