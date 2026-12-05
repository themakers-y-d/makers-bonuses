"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Home, List, Plus, Repeat } from "lucide-react";

// ── One fixed bar at the bottom of every screen, in the thumb's reach ───────
// Right to left (RTL): home, every expense (search), add, charts, fixed
// charges. "+" on the home screen opens the sheet at once; from any other
// screen it goes home and opens it there (/?add=1).
export function TabBar() {
  const path = usePathname();
  const onHome = path === "/";
  return (
    <nav className="xp-tabbar" aria-label="ניווט">
      <Link href="/" className={`xp-tab${onHome ? " on" : ""}`} aria-current={onHome ? "page" : undefined}>
        <Home size={22} aria-hidden="true" />
        בית
      </Link>
      <Link href="/expenses" className={`xp-tab${path === "/expenses" ? " on" : ""}`} aria-current={path === "/expenses" ? "page" : undefined}>
        <List size={22} aria-hidden="true" />
        ההוצאות
      </Link>
      {onHome ? (
        <button type="button" className="xp-tab add" aria-label="הוצאה חדשה" onClick={() => window.dispatchEvent(new Event("xp:add"))}>
          <Plus size={26} aria-hidden="true" />
          הוצאה
        </button>
      ) : (
        <Link href="/?add=1" className="xp-tab add" aria-label="הוצאה חדשה">
          <Plus size={26} aria-hidden="true" />
          הוצאה
        </Link>
      )}
      <Link href="/stats" className={`xp-tab${path === "/stats" ? " on" : ""}`} aria-current={path === "/stats" ? "page" : undefined}>
        <BarChart3 size={22} aria-hidden="true" />
        גרפים
      </Link>
      <Link href="/fixed" className={`xp-tab${path === "/fixed" ? " on" : ""}`} aria-current={path === "/fixed" ? "page" : undefined}>
        <Repeat size={22} aria-hidden="true" />
        קבועים
      </Link>
    </nav>
  );
}
