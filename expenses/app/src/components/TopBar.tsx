"use client";

import { ThemeToggle } from "./ThemeToggle";

// RTL flex: the first child sits on the right, the toggle on the top left
// (the owner's standing rule for every tool).
export function TopBar() {
  return (
    <header className="xp-top">
      <div className="xp-brand">
        <span className="xp-mark" dir="ltr">[[ MAKERS ]]</span>
        <span className="xp-title">הוצאות</span>
      </div>
      <ThemeToggle />
    </header>
  );
}
