"use client";

import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { localDateKey } from "@/lib/training";

// The phone's own calendar day. The page can stay open past midnight, so the
// value is read again every time the app comes back to the front.
function onReturn(cb: () => void) {
  document.addEventListener("visibilitychange", cb);
  window.addEventListener("focus", cb);
  return () => {
    document.removeEventListener("visibilitychange", cb);
    window.removeEventListener("focus", cb);
  };
}
export function useToday(serverToday: string): string {
  return useSyncExternalStore(onReturn, () => localDateKey(new Date()), () => serverToday);
}

// A remembered choice, per browser. Storage may be blocked: the choice then
// simply lives until the page closes.
const memory = new Map<string, string>();
const listeners = new Set<() => void>();
function readStored(key: string): string | null {
  if (memory.has(key)) return memory.get(key) ?? null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function useStored(key: string): [string | null, (v: string) => void] {
  const value = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => readStored(key),
    () => null,
  );
  const set = (v: string) => {
    memory.set(key, v);
    try {
      window.localStorage.setItem(key, v);
    } catch {
      // blocked storage, memory holds it
    }
    listeners.forEach((l) => l());
  };
  return [value, set];
}

// Rendered width of an element, 0 until measured.
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}
