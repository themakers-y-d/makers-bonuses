"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/(app)/actions";

// Desktop only: today's workout at root, looking back one click away.
const NAV_MAIN = [
  { href: "/", label: "היום" },
  { href: "/history", label: "היסטוריה" },
];

export function Sidebar({ email }: { email: string }) {
  const pathname = usePathname();
  const initial = (email || "?").trim().charAt(0).toUpperCase();

  return (
    <aside className="sidebar">
      <div className="brand-mark">
        <div className="name">האימונים שלי</div>
      </div>

      <nav className="nav">
        {NAV_MAIN.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={`nav-item ${pathname === item.href ? "active" : ""}`}
          >
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="who">
          <div className="avatar">{initial}</div>
          <span dir="ltr" style={{ overflowWrap: "anywhere" }}>{email}</span>
        </div>
        <form action={signOut} className="mt-2">
          <button
            type="submit"
            className="text-[11px] text-[var(--text-soft)] hover:text-[var(--text)] transition-colors"
          >
            יציאה
          </button>
        </form>
      </div>
    </aside>
  );
}
