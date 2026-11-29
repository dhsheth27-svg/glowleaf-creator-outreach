"use client";

import { useEffect, useState } from "react";

/** Swaps the highlighted phrase every few seconds, with a drawn amber underline. Still for "reduce motion". */
export function RotatingPhrase({ phrases, interval = 2600 }: { phrases: string[]; interval?: number }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((x) => (x + 1) % phrases.length), interval);
    return () => clearInterval(t);
  }, [phrases.length, interval]);
  return (
    <span className="relative inline-block whitespace-nowrap [perspective:600px]" aria-hidden>
      <span key={i} className="phrase relative inline-block">
        {phrases[i]}
        <span className="phrase-underline absolute inset-x-0 -bottom-1 h-[0.12em] rounded-full bg-accent" />
      </span>
    </span>
  );
}
