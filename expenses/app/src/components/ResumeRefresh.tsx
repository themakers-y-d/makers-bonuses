"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// ── Fresh data when the app comes back ──────────────────────────────────────
// iOS keeps an installed PWA in memory: the owner pays with Apple Pay, opens the
// app, and without this the new card would not be there. Back after 20s or
// more in the background, or when the signal returns: fetch the screen again.
// Local state (an open sheet, a hidden card, a pending delete) is kept.
const AWAY_MS = 20_000;

export function ResumeRefresh() {
  const router = useRouter();
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt >= AWAY_MS) {
        hiddenAt = 0;
        router.refresh();
      }
    };
    const onOnline = () => router.refresh();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onOnline);
    };
  }, [router]);
  return null;
}
