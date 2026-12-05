// ── Expenses saved with no signal, waiting on the phone ─────────────────────
// Kept in localStorage until the server has them. Each one carries the id it
// will be saved under (clientId), so sending it again after a lost answer is
// the same row, never a second one. An item the server refused (the month
// already went to the accountant, the date is too old) keeps its reason and
// waits for the owner: fix it, or let it go.

import type { NewExpense } from "@/app/(app)/actions";

export const OUTBOX_KEY = "xp-outbox";
export const DRAFT_KEY = "xp-draft";

export type OutItem = NewExpense & { clientId: string; error?: string };

export function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Older browsers: a v4 UUID from getRandomValues.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function readOutbox(): OutItem[] {
  try {
    const v = JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.clientId === "string" && typeof x.amount === "string") : [];
  } catch {
    return [];
  }
}

export function writeOutbox(items: OutItem[]): void {
  try {
    if (items.length) localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
    else localStorage.removeItem(OUTBOX_KEY);
  } catch {}
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {}
}
