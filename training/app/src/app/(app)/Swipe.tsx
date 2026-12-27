"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { World } from "@/lib/kinds";
import { Words, calm } from "./rooms";

// ── From section to section by hand ──────────────────────────────────────────
// Forward and back, like slides. A swipe and not a tap on
// the sides of the screen: the iron is a button there ("סיימתי סט"). The card of
// the next section comes in with the finger, from the left like the next page of
// a Hebrew book, and goes back when the owner lets go half way. When a clock would be
// stopped by it, the card asks first.

export type SwipeCard = { to: number; world: World; n: string; unit: string; title: string };

const START = 12; // px before it is a swipe and not a tap
const EDGE = 24; // px at the sides that belong to the browser's own back swipe
const FAR = 0.28; // of the width: let go here and it goes on
const FAST = 0.45; // px a ms, for a short flick
const FLICK = 44; // px, the least a flick travels
const SLIDE = { in: 240, stay: 260, out: 300 };
const EASE = "cubic-bezier(.2,.8,.2,1)";

const wide = (box: RefObject<HTMLDivElement | null>) => box.current?.clientWidth ?? 0;

export function Swipe({
  box,
  cardAt,
  stopsClock,
  onGo,
}: {
  box: RefObject<HTMLDivElement | null>;
  cardAt: (d: -1 | 1) => SwipeCard | null; // null = nothing on that side
  stopsClock: boolean;
  onGo: (to: number) => void;
}) {
  const [card, setCard] = useState<(SwipeCard & { d: -1 | 1; ask: boolean }) | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const x = useRef(0); // px the card stands from its place, 0 = covers the screen
  const busy = useRef(false); // it moves by itself, or it asks
  const props = useRef({ cardAt, stopsClock, onGo });
  useEffect(() => {
    props.current = { cardAt, stopsClock, onGo };
  }, [cardAt, stopsClock, onGo]);

  const place = useCallback((at: number) => {
    x.current = at;
    if (el.current) el.current.style.transform = `translateX(${at}px)`;
  }, []);
  // Slides to a place. A tab that sleeps must not hold the workout: the timer
  // ends it, not the animation.
  const slide = useCallback(
    (to: number, ms: number) =>
      new Promise<void>((done) => {
        const from = x.current;
        place(to);
        if (calm() || !el.current) return done();
        el.current.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], { duration: ms, easing: EASE });
        window.setTimeout(done, ms);
      }),
    [place],
  );
  const show = useCallback(
    (d: -1 | 1, next: SwipeCard) => {
      x.current = -d * wide(box);
      setCard({ ...next, d, ask: false });
    },
    [box],
  );

  const back = useCallback(
    async (d: -1 | 1) => {
      busy.current = true;
      await slide(-d * wide(box), SLIDE.in);
      setCard(null);
      busy.current = false;
    },
    [box, slide],
  );
  const leave = useCallback(
    async (d: -1 | 1, to: number) => {
      busy.current = true;
      props.current.onGo(to);
      if (!calm()) await new Promise((r) => window.setTimeout(r, SLIDE.stay));
      await slide(d * wide(box), SLIDE.out);
      setCard(null);
      busy.current = false;
    },
    [box, slide],
  );
  const commit = useCallback(
    async (d: -1 | 1, to: number) => {
      busy.current = true;
      await slide(0, SLIDE.in);
      if (props.current.stopsClock) setCard((c) => c && { ...c, ask: true });
      else await leave(d, to);
    },
    [leave, slide],
  );

  useEffect(() => {
    const root = box.current;
    if (!root) return;
    let from: { id: number; x: number; y: number } | null = null;
    let drag: { d: -1 | 1; to: number; last: number; at: number; v: number } | null = null;
    let swallow = 0; // the click that ends a swipe is not a tap on what is under it

    function down(e: PointerEvent) {
      if (e.isPrimary) {
        swallow = 0;
        // A new first finger while one is still dragging: its end never came.
        if (drag) void back(drag.d);
        from = drag = null;
      }
      if (drag || busy.current || !e.isPrimary || e.button !== 0) return;
      if (e.target instanceof Element && e.target.closest("input, textarea")) return;
      if (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return;
      from = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
    function move(e: PointerEvent) {
      if (!from || e.pointerId !== from.id) return;
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      if (!drag) {
        if (Math.abs(dy) > START && Math.abs(dy) >= Math.abs(dx)) {
          from = null;
          return;
        }
        if (Math.abs(dx) < START || Math.abs(dx) < Math.abs(dy) * 1.3) return;
        const d = dx > 0 ? 1 : -1;
        const next = props.current.cardAt(d);
        swallow = Infinity;
        if (!next) return;
        root!.setPointerCapture(e.pointerId);
        drag = { d, to: next.to, last: e.clientX, at: e.timeStamp, v: 0 };
        show(d, next);
      }
      const ms = e.timeStamp - drag.at;
      if (ms > 0) {
        drag.v = ((e.clientX - drag.last) / ms) * drag.d;
        drag.last = e.clientX;
        drag.at = e.timeStamp;
      }
      const width = root!.clientWidth;
      place(-drag.d * (width - Math.min(width, Math.max(0, dx * drag.d))));
    }
    function up(e: PointerEvent) {
      if (!from || e.pointerId !== from.id) return;
      const far = drag ? (e.clientX - from.x) * drag.d : 0;
      const was = drag;
      from = drag = null;
      if (swallow) swallow = performance.now() + 350;
      if (!was) return;
      const still = e.timeStamp - was.at > 90; // the owner stopped before the owner let go
      const go = e.type === "pointerup" && (far > root!.clientWidth * FAR || (!still && was.v > FAST && far > FLICK));
      void (go ? commit(was.d, was.to) : back(was.d));
    }
    function lost(e: PointerEvent) {
      if (e.target === root) up(e); // only ours: the element under the finger loses it to us first
    }
    function click(e: MouseEvent) {
      const mine = swallow > performance.now();
      swallow = 0;
      if (!mine) return;
      e.preventDefault();
      e.stopPropagation();
    }
    function key(e: KeyboardEvent) {
      if (busy.current || drag || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      if (e.target instanceof Element && e.target.closest("input, textarea")) return;
      const d = e.key === "ArrowLeft" ? 1 : -1;
      const next = props.current.cardAt(d);
      if (!next) return;
      e.preventDefault();
      show(d, next);
      busy.current = true;
      requestAnimationFrame(() => void commit(d, next.to));
    }
    root.addEventListener("pointerdown", down);
    root.addEventListener("pointermove", move);
    root.addEventListener("pointerup", up);
    root.addEventListener("pointercancel", up);
    root.addEventListener("lostpointercapture", lost);
    root.addEventListener("click", click, true);
    root.addEventListener("keydown", key);
    return () => {
      root.removeEventListener("pointerdown", down);
      root.removeEventListener("pointermove", move);
      root.removeEventListener("pointerup", up);
      root.removeEventListener("pointercancel", up);
      root.removeEventListener("lostpointercapture", lost);
      root.removeEventListener("click", click, true);
      root.removeEventListener("keydown", key);
    };
  }, [back, box, commit, place, show]);

  if (!card) return null;
  const { d, to, ask } = card;
  return (
    <div className="wm-walk" data-swipe="">
      <div
        ref={(node) => {
          el.current = node;
          if (node) node.style.transform = `translateX(${x.current}px)`;
        }}
        className="wm-card rx-deep"
        data-rw={card.world}
        role={ask ? "alertdialog" : undefined}
        aria-label={ask ? `לעבור ל${card.title} ולעצור את השעון?` : undefined}
        aria-hidden={ask ? undefined : true}
        onKeyDown={(e) => {
          if (!ask || e.key !== "Escape") return;
          e.stopPropagation();
          void back(d);
        }}
      >
        {card.unit && <span className="rx-unit">{card.unit}</span>}
        {card.n && (
          <span className="rx-n" data-len={card.n.length}>
            {card.n}
          </span>
        )}
        <span className="rx-cas">
          <Words>{card.title}</Words>
        </span>
        {ask && (
          <div className="wm-ask">
            <p>השעון עדיין רץ, והמעבר יעצור אותו.<br />מה שסומן נשאר.</p>
            <div className="wm-pair">
              <button type="button" className="wm-big" onClick={() => void leave(d, to)}>
                לעצור ולעבור
              </button>
              <button type="button" className="wm-side" autoFocus onClick={() => void back(d)}>
                להישאר
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
