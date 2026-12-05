"use client";

import { ThemeProvider, useTheme } from "next-themes";
import { useEffect, useSyncExternalStore } from "react";

// Night mode toggle.
// Per browser, remembered in localStorage under "makers-theme"; light is
// the default. All the colors live in
// src/app/dark.css, keyed on html.dark.

const META = { light: "#fffbf1", dark: "#141310" } as const;

// The provider lives only in the owner app ((app) layout). Leaving it by a
// soft navigation (sign-out redirects to /login) would otherwise keep html.dark
// on pages that have no toggle, so it takes the class with it on unmount.
function DropDarkOnLeave() {
  useEffect(() => () => document.documentElement.classList.remove("dark"), []);
  return null;
}

export function ConsoleThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem={false}
      storageKey="makers-theme"
      disableTransitionOnChange
    >
      <DropDarkOnLeave />
      {children}
    </ThemeProvider>
  );
}

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  // false on the server and in the first client render, true after: no
  // hydration mismatch, and no setState inside an effect.
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const dark = mounted && resolvedTheme === "dark";

  // Keep the installed-PWA status bar in the same color as the page.
  useEffect(() => {
    if (!mounted) return;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? META.dark : META.light);
  }, [dark, mounted]);

  return (
    <button
      type="button"
      className="theme-toggle"
      aria-pressed={dark}
      aria-label="מצב לילה"
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      {dark ? (
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
          <circle cx="8" cy="8" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <line x1="8" y1="1" x2="8" y2="2.6" />
            <line x1="8" y1="13.4" x2="8" y2="15" />
            <line x1="1" y1="8" x2="2.6" y2="8" />
            <line x1="13.4" y1="8" x2="15" y2="8" />
            <line x1="3" y1="3" x2="4.1" y2="4.1" />
            <line x1="11.9" y1="11.9" x2="13" y2="13" />
            <line x1="3" y1="13" x2="4.1" y2="11.9" />
            <line x1="11.9" y1="4.1" x2="13" y2="3" />
          </g>
        </svg>
      ) : (
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
          <path
            d="M13.6 10.2A6 6 0 0 1 5.8 2.4a6 6 0 1 0 7.8 7.8Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      )}
      <span className="theme-toggle-label" aria-hidden="true">{dark ? "מצב יום" : "מצב לילה"}</span>
    </button>
  );
}
