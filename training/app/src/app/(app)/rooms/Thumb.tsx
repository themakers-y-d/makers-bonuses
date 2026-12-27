"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import { Print } from "./Print";
import { type PrintData, stripes } from "./print-data";

// True while an element is on the screen or about to be. One observer for all of
// them, so three years of prints cost only the ones that can be seen.
const seen = new WeakMap<Element, (near: boolean) => void>();
let watcher: IntersectionObserver | null = null;
function watch(el: Element, tell: (near: boolean) => void) {
  watcher ??= new IntersectionObserver((list) => list.forEach((e) => seen.get(e.target)?.(e.isIntersecting)), { rootMargin: "700px 0px" });
  seen.set(el, tell);
  watcher.observe(el);
  return () => {
    seen.delete(el);
    watcher?.unobserve(el);
  };
}
function useNear<T extends HTMLElement>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => (ref.current ? watch(ref.current, setNear) : undefined), []);
  return [ref, near];
}

// A print as a small picture. It is drawn only while it can be seen; until then
// the same colours hold its place. null = nothing was marked.
export function Thumb({ data, hold }: { data: PrintData | null; hold?: RefObject<HTMLSpanElement | null> }) {
  const [box, near] = useNear<HTMLSpanElement>();
  return (
    <span ref={box} className="rx-thumb" aria-hidden="true">
      {data && (
        <span ref={hold} style={{ backgroundImage: stripes(data) }}>
          {near && <Print data={data} title="" date="" crop="art" />}
        </span>
      )}
    </span>
  );
}
