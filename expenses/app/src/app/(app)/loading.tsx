// ── While a screen is on its way ────────────────────────────────────────────
// Shown at once on every tab tap and on a cold open (the top bar and the tab
// bar stay, they live in the layout), so the screen answers before the server
// does. Shapes only, no fake numbers.
export default function Loading() {
  return (
    <div className="xp-page" aria-busy="true">
      <p className="sr-only" role="status">טוען</p>
      <div className="xp-skel xp-skel-hero" />
      <div className="xp-skel xp-skel-card" />
      <div className="xp-skel xp-skel-card short" />
      <div className="xp-skel xp-skel-card" />
    </div>
  );
}
