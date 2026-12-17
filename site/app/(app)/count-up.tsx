"use client";

import { useEffect, useRef, useState } from "react";

// A number that counts up from 0 when the page opens, and later moves from where it is to its new value (after a
// delete, say). The server renders the real value, so without script, or with reduced motion, it simply shows it.
export function CountUp({ value, ms = 700 }: { value: number; ms?: number }) {
  const [shown, setShown] = useState(value);
  const at = useRef(0);   // the number on screen while animating; 0 before the first run
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { at.current = value; setShown(value); return; }
    const from = at.current;
    if (from === value) { setShown(value); return; }
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      at.current = Math.round(from + (value - from) * (1 - Math.pow(1 - k, 3)));
      setShown(at.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    setShown(from);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <>{shown.toLocaleString("en")}</>;
}
