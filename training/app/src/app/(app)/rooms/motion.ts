// ── Motion ───────────────────────────────────────────────────────────────────
// All the values in one place. transform and opacity only. Nothing here keeps
// state of the app: every function takes an element that is already in its final
// state and plays the way to it.

export function calm(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const NO_KG = 6; // body weight answers a tap like a light bell

// Weight has weight: a 24 sinks and stays there a moment, an 8 bounces.
export function thud(el: Element | null, kg: number | null) {
  if (!el || calm()) return;
  const k = kg ?? NO_KG;
  const down = 3 + k * 0.3;
  const up = Math.max(0, 8 - k * 0.33);
  const flat = 0.03 + k * 0.0014;
  el.animate(
    [
      { transform: "none" },
      { transform: `translateY(${down}px) scale(${1 + flat},${1 - flat * 1.4})`, offset: 0.22, easing: "ease-out" },
      { transform: `translateY(${-up}px)`, offset: 0.6, easing: "ease-in-out" },
      { transform: "none" },
    ],
    { duration: 240 + k * 12, easing: "cubic-bezier(.3,0,.3,1)" },
  );
}

// ── The level inside an object ───────────────────────────────────────────────
// A window moves up and its content moves down by the same amount. 100 = empty,
// 0 = full. The first set already shows, the last one before the end has a rim.
export function levelY(share: number): number {
  return share <= 0 ? 100 : share >= 1 ? 0 : Math.round((97 - 94 * share) * 100) / 100;
}

type Spring = { y: number; v: number; r: number; w: number; frame: number };
const springs = new WeakMap<HTMLElement, Spring>();

function put(win: HTMLElement, y: number, r: number) {
  const inner = win.firstElementChild as HTMLElement;
  win.style.transform = `translateY(${y}%) rotate(${r}deg)`;
  inner.style.transform = `rotate(${-r}deg) translateY(${-y}%)`;
}

export function pourLevel(win: HTMLElement | null, from: number, to: number, kg: number | null) {
  if (!win) return;
  stopLevel(win, false);
  if (calm()) {
    springs.delete(win);
    put(win, to, 0);
    return;
  }
  const k = kg ?? NO_KG;
  const s = springs.get(win) ?? { y: from, v: 0, r: 0, w: 0, frame: 0 };
  springs.set(win, s);
  s.w += (s.y > to ? 1 : -1) * (95 - k * 1.6);
  const stiff = 210 - k * 2.6;
  const damp = 2 * Math.sqrt(stiff) * (0.52 + k * 0.008);
  let before = performance.now();
  put(win, s.y, s.r);
  const step = (t: number) => {
    const dt = Math.min(0.024, Math.max(0.001, (t - before) / 1000));
    before = t;
    s.v += (-stiff * (s.y - to) - damp * s.v) * dt;
    s.y += s.v * dt;
    s.w += (-150 * s.r - 9 * s.w) * dt;
    s.r += s.w * dt;
    if (Math.abs(s.y - to) < 0.15 && Math.abs(s.v) < 1 && Math.abs(s.r) < 0.06 && Math.abs(s.w) < 0.6) {
      springs.delete(win);
      put(win, to, 0);
      return;
    }
    put(win, to <= 0 ? Math.max(0, s.y) : s.y, s.r);
    s.frame = requestAnimationFrame(step);
  };
  s.frame = requestAnimationFrame(step);
}

export function stopLevel(win: HTMLElement | null, forget = true) {
  const s = win && springs.get(win);
  if (!s) return;
  cancelAnimationFrame(s.frame);
  if (forget) springs.delete(win);
}

// ── Water ────────────────────────────────────────────────────────────────────
// The wet face drains and uncovers the one behind it. Two linear animations, so
// the compositor does all of it and the clock only corrects it.
export function drain(wet: HTMLElement, totalSeconds: number): Animation[] {
  const o: KeyframeAnimationOptions = { duration: totalSeconds * 1000, easing: "linear", fill: "both" };
  return [
    wet.animate([{ transform: "translateY(0%)" }, { transform: "translateY(100%)" }], o),
    wet.firstElementChild!.animate([{ transform: "translateY(0%)" }, { transform: "translateY(-100%)" }], o),
  ];
}
// Holds the pour to the clock. `due` is made of whole seconds that were rounded
// down, so up to a second ahead of it is on time.
const DRIFT_MS = 300;
export function keepTime(pour: Animation[], due: number, paused: boolean) {
  for (const a of pour) {
    const at = Number(a.currentTime ?? 0);
    if (at < due - DRIFT_MS || at > due + 1000 + DRIFT_MS) a.currentTime = due;
    if (paused) a.pause();
    else if (a.playState === "paused") a.play();
  }
}
// Comes up from below to wherever the drain stands.
export function rise(wet: HTMLElement) {
  if (calm()) return;
  const o = { duration: 420, easing: "cubic-bezier(.3,.7,.2,1)" };
  wet.animate([{ transform: "translateY(100%)", offset: 0 }], o);
  wet.firstElementChild!.animate([{ transform: "translateY(-100%)", offset: 0 }], o);
}

// ── From the board into the workout, and back ────────────────────────────────
// The room opens to the edges of the screen while its object flies to its place.
// `full` holds a .rx-ground (the field) and, somewhere, an object marked
// data-hero. Resolves when it is over; the caller unmounts after a way back.
const GROW = { duration: 520, easing: "cubic-bezier(.22,.9,.24,1)" };

// A second call while it plays (React runs an effect twice in dev) joins the first.
const growing = new WeakMap<HTMLElement, Promise<void>>();

export function growRoom(full: HTMLElement, from: HTMLElement | null, back = false): Promise<void> {
  const same = !back && growing.get(full);
  if (same) return same;
  const run = play(full, from, back).finally(() => {
    if (growing.get(full) === run) growing.delete(full);
  });
  growing.set(full, run);
  return run;
}

async function play(full: HTMLElement, from: HTMLElement | null, back: boolean): Promise<void> {
  const heroes = [...full.querySelectorAll<HTMLElement>("[data-hero]")];
  const hero = full.querySelector<HTMLElement>(".rx-wet [data-hero]") ?? heroes[0];
  const ground = full.querySelector<HTMLElement>(".rx-ground");
  if (calm() || !from || !hero || !ground) return;

  const height = window.innerHeight;
  const room = from.closest(".rx-room")?.getBoundingClientRect();
  const top = Math.max(0, room?.top ?? 0);
  const tall = Math.max(40, Math.min(height, room?.bottom ?? height) - top);
  const a = from.getBoundingClientRect();
  const b = hero.getBoundingClientRect();
  const box = full.getBoundingClientRect();
  const content = [...full.children].filter((c) => c !== ground);
  // The next minute's face waits its turn behind the one that is on.
  const under = full.querySelector(".rx-wet") ? full.querySelector<HTMLElement>(".rx-face") : null;

  const fly = hero.cloneNode(true) as HTMLElement;
  const colours = getComputedStyle(hero);
  for (const v of ["--rx-o", "--rx-ghost", "--rx-onobj", "--rx-bg"]) fly.style.setProperty(v, colours.getPropertyValue(v));
  Object.assign(fly.style, {
    position: "absolute", left: `${b.left - box.left}px`, top: `${b.top - box.top}px`,
    width: `${b.width}px`, height: `${b.height}px`, margin: "0", transformOrigin: "0 0", zIndex: "8",
  });
  fly.setAttribute("aria-hidden", "true");
  fly.removeAttribute("data-hero");
  full.append(fly);

  const hidden = [from, ...heroes, ...(under ? [under] : [])];
  for (const el of hidden) el.style.visibility = "hidden";
  const o: KeyframeAnimationOptions = { ...GROW, duration: GROW.duration * (back ? 0.8 : 1), fill: "both" };
  const way = (k: Keyframe[]) => (back ? k.reverse() : k);
  const all = [
    ground.animate(way([{ transform: `translateY(${top}px) scaleY(${tall / height})` }, { transform: "none" }]), o),
    ...content.map((c) => c.animate(way([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }]), o)),
    fly.animate(
      way([
        { transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${a.width / b.width})` },
        { transform: "none" },
      ]),
      o,
    ),
  ];
  try {
    await Promise.all(all.map((x) => x.finished));
  } catch {
    // Cancelled half way: the screen is going away anyway.
  } finally {
    from.style.visibility = "";
    if (!back) {
      for (const el of hidden) el.style.visibility = "";
      fly.remove();
      all.forEach((x) => x.cancel());
    }
  }
}

// A small picture that grows into the big one, from where it was tapped.
export function growFrom(el: HTMLElement | null, from: DOMRect | null): () => void {
  if (!el || !from || calm() || !el.animate) return () => {};
  const to = el.getBoundingClientRect();
  if (to.width === 0) return () => {};
  const scale = from.width / to.width;
  const x = from.left + from.width / 2 - (to.left + to.width / 2);
  const move = el.animate(
    [{ transform: `translate(${x}px, ${from.top - to.top}px) scale(${scale})` }, { transform: "none" }],
    { duration: 380, easing: "cubic-bezier(.2, .9, .25, 1)" },
  );
  return () => move.cancel();
}
