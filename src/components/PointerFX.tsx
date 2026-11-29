"use client";

import { useEffect } from "react";

/**
 * One document-wide pointer listener: sets --mx/--my on the hovered .lift card (for its spotlight) and, for
 * .tilt cards, --rx/--ry so they lean towards the pointer. Also drives the scroll progress bar.
 * Does nothing for "reduce motion" or touch-only devices.
 */
export function PointerFX() {
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const bar = document.getElementById("scroll-progress");
    const onScroll = () => {
      if (!bar) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.transform = `scaleX(${max > 0 ? Math.min(1, window.scrollY / max) : 0})`;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    if (reduce || !window.matchMedia("(hover: hover)").matches) return () => window.removeEventListener("scroll", onScroll);

    let last: HTMLElement | null = null;
    const onMove = (e: PointerEvent) => {
      const card = (e.target as HTMLElement | null)?.closest?.(".lift") as HTMLElement | null;
      if (last && last !== card) {
        last.style.removeProperty("--rx");
        last.style.removeProperty("--ry");
      }
      last = card;
      if (!card) return;
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      card.style.setProperty("--mx", `${px * 100}%`);
      card.style.setProperty("--my", `${py * 100}%`);
      if (card.classList.contains("tilt")) {
        card.style.setProperty("--rx", `${(0.5 - py) * 8}deg`);
        card.style.setProperty("--ry", `${(px - 0.5) * 10}deg`);
      }
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("pointermove", onMove);
    };
  }, []);
  return <div id="scroll-progress" aria-hidden className="fixed inset-x-0 top-0 z-50 h-[3px] origin-left scale-x-0 bg-gradient-to-r from-accent via-[var(--st-confirmed)] to-accent" />;
}
