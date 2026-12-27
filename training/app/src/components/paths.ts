"use client";

import { usePathname } from "next/navigation";

// Where the two screens live. The preview has its own copies of both, because
// the real ones ask for an account.
export function usePaths(): { home: string; history: string } {
  return usePathname() === "/preview" ? { home: "/preview", history: "/preview?view=history" } : { home: "/", history: "/history" };
}
