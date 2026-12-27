"use client";

import { type RefObject, useEffect } from "react";

// The room the owner stands in: its header is pinned, and the phone's own bars take its
// colour. An enhancement only. Everything is put back on leave, and nothing here
// scrolls or locks the page.
// The bars with no room under them, as ThemeToggle has them.
const page = () => (document.documentElement.classList.contains("dark") ? "#141310" : "#fffbf1");
const PIN_AFTER = 118; // px of the sign that have left the screen

export function useRoomTint(root: RefObject<HTMLElement | null>, on = true) {
  useEffect(() => {
    const board = root.current;
    if (!on || !board) return;
    const html = document.documentElement;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const before = html.style.backgroundColor;
    let painted = "";
    let frame = 0;

    const tint = (color: string) => {
      if (color === painted) return;
      painted = color;
      if (meta) meta.content = color || page();
      html.style.backgroundColor = color || before;
    };
    const look = () => {
      frame = 0;
      let color = "";
      for (const room of board.querySelectorAll<HTMLElement>(".rx-room")) {
        const { top, bottom } = room.getBoundingClientRect();
        room.toggleAttribute("data-pinned", top < -PIN_AFTER && bottom > 40);
        if (top <= 60 && bottom > 60) color = getComputedStyle(room).backgroundColor;
      }
      tint(color);
    };
    const ask = () => {
      frame ||= requestAnimationFrame(look);
    };
    look();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    const theme = new MutationObserver(ask); // day and night
    theme.observe(html, { attributes: true, attributeFilter: ["class"] });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
      theme.disconnect();
      tint("");
    };
  }, [root, on]);
}

// The same for a full screen: the bars take the colour of its ground.
export function useGroundTint(root: RefObject<HTMLElement | null>, world: string) {
  useEffect(() => {
    const ground = root.current?.querySelector(".rx-ground");
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const html = document.documentElement;
    if (!ground || !meta) return;
    const before = { meta: meta.content, html: html.style.backgroundColor };
    meta.content = html.style.backgroundColor = getComputedStyle(ground).backgroundColor;
    return () => {
      meta.content = before.meta;
      html.style.backgroundColor = before.html;
    };
  }, [root, world]);
}
