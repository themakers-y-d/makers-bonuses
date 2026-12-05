// ── One tap, one card ────────────────────────────────────────────────────────
// A card leaves the screen the moment it is tapped, and the next card slides
// into the same place. Taps answer at once (no double-tap wait), so a quick
// double tap would land its second half on the next card's button. After a
// card leaves, taps are ignored for a moment: long enough for a double tap,
// short enough that a deliberate next tap is never lost.
const HOLD_MS = 450;
let until = 0;

// For a tap that makes a card leave: false = too soon after the last one.
export function guardTap(): boolean {
  const now = Date.now();
  if (now < until) return false;
  until = now + HOLD_MS;
  return true;
}

// For a tap that only opens something: true = a card just left, ignore it.
export function tapLocked(): boolean {
  return Date.now() < until;
}
