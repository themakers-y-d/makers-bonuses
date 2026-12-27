"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";
import { usePaths } from "./paths";

const LABELS: Record<string, string> = {
  "/": "היום",
  "/history": "היסטוריה",
};

// On a slow connection the main screen takes a moment, so the tap answers here.
function BackLabel() {
  const { pending } = useLinkStatus();
  return (
    <>
      <ArrowRight size={20} strokeWidth={2.4} aria-hidden />
      {pending ? "רגע, חוזרים" : "חזרה למסך הראשי"}
    </>
  );
}

// On a phone the side menu is off screen, so every page that is not the main
// one carries its own way back, pinned to the top while the page scrolls.
export function TopBar({ at }: { at?: "/" | "/history" }) {
  const here = usePathname();
  const pathname = at ?? here; // the preview says which screen it shows
  const { home } = usePaths();
  const label = LABELS[pathname] ?? "היום";

  return (
    <div className="topbar">
      <div className="topbar-left">
        {pathname !== "/" && (
          <Link href={home} className="topbar-back">
            <BackLabel />
          </Link>
        )}
        <div className="crumb">
          האימונים שלי
          <span className="sep">·</span>
          <span style={{ fontStyle: "normal", color: "var(--terracotta)" }}>{label}</span>
        </div>
      </div>
      <ThemeToggle />
    </div>
  );
}
