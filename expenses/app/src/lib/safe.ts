// ── A server call that never crashes the screen ─────────────────────────────
// A server action whose request fails (no signal, the connection dropped, the
// server down) rejects, and a rejection inside a transition takes down the
// whole screen. Every call from the phone goes through safe(): a failure comes
// back as an ordinary { ok: false } with `net: true`, so the caller's existing
// "it did not work" path runs (the card comes back, the sheet stays open).

export type NetFail = { ok: false; error: string; net: true };

export function netMessage(): string {
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  return offline
    ? "אין קליטה כרגע. כשהחיבור יחזור, המסך יתעדכן לבד"
    : "לא הצלחתי להגיע לשרת. כדאי לנסות שוב בעוד רגע";
}

export async function safe<T>(fn: () => Promise<T>): Promise<T | NetFail> {
  try {
    return await fn();
  } catch {
    return { ok: false, error: netMessage(), net: true };
  }
}

export function isNet(r: unknown): r is NetFail {
  return !!r && typeof r === "object" && (r as { net?: unknown }).net === true;
}
