// One lock on the page's scroll, shared by the full screen workout and the
// sheets above it. Counted, because React may close the lower one first: then
// each putting back "what was there before" would leave the page locked.
let held = 0;

export function lockScroll(): () => void {
  const root = document.documentElement;
  held += 1;
  root.style.overflow = "hidden";
  let mine = true;
  return () => {
    if (!mine) return;
    mine = false;
    held -= 1;
    if (held === 0) root.style.overflow = "";
  };
}
