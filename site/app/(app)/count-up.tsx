"use client";

import { useEffect, useRef, useState } from "react";

// A number that counts up from 0 once, when the page opens in view. Every later change (a delete, an Undo) shows at
// once, so it never lags the list. The server renders the real value, so without script, in a background tab
// (which gets no animation frames) or with reduced motion, it simply shows it.
export function CountUp({ value, ms = 700 }: { value: number; ms?: number }) {
  const [shown, setShown] = useState(value);
  const first = useRef(true);
  useEffect(() => {
    const animate = first.current && value > 0 && document.visibilityState === "visible"
      && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    first.current = false;
    if (!animate) { setShown(value); return; }
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      setShown(Math.round(value * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    setShown(0);
    raf = requestAnimationFrame(tick);
    const done = setTimeout(() => setShown(value), ms + 150);   // whatever the frames do, it ends on the value
    return () => { cancelAnimationFrame(raf); clearTimeout(done); setShown(value); };
  }, [value, ms]);
  return <>{shown.toLocaleString("en")}</>;
}
