import { requireOwnerOrRedirect } from "@/lib/auth";
import { Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/TopBar";
import { AppThemeProvider } from "@/components/ThemeToggle";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Owner gate (defense in depth alongside middleware + RLS). Redirects a
  // non-owner / unauthenticated visitor to /login before any data renders.
  const owner = await requireOwnerOrRedirect();

  return (
    <AppThemeProvider>
      <div style={{ display: "flex", minHeight: "100vh" }} dir="rtl">
        <Sidebar email={owner.email} />
        <main className="main">
          <TopBar />
          {children}
        </main>
      </div>
    </AppThemeProvider>
  );
}
