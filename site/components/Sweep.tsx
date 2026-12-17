"use client";

import { useEffect, useRef } from "react";

export type SweepCard = { kind: string; title: string; prompt: string; facts: [string, string][]; color: string; ink?: string; href: string };

/**
 * Cards fly across a pinned dark stage as you scroll: flat in the middle, tilted in 3D at the edges.
 * One rAF per scroll frame, transforms only. On phones it's a plain swipe row.
 */
export function Sweep({ cards }: { cards: SweepCard[] }) {
  const wrap = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLAnchorElement | null)[]>([]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const mq = window.matchMedia("(min-width: 861px) and (prefers-reduced-motion: no-preference)");
    let raf = 0;
    const frame = () => {
      raf = 0;
      if (!mq.matches) {
        items.current.forEach((c) => c && (c.style.transform = ""));
        return;
      }
      const r = el.getBoundingClientRect();
      const total = r.height - window.innerHeight;
      const p = Math.min(1, Math.max(0, -r.top / Math.max(1, total)));
      const n = cards.length;
      items.current.forEach((c, i) => {
        if (!c) return;
        // each card's own position: -1 (entering bottom-left) .. 0 (centre) .. 1 (leaving top-right)
        const t = (p * (n + 1) - (i + 0.5)) * 0.9;
        const x = t * 62;
        const y = -t * 26;
        const rot = Math.max(-1, Math.min(1, t)) * -38;
        const z = -Math.abs(t) * 260;
        const o = Math.abs(t) > 1.6 ? 0 : 1;
        c.style.transform = `translate3d(${x}vw, ${y}vh, ${z}px) rotateY(${rot}deg) rotateX(${Math.abs(t) * 10}deg)`;
        c.style.opacity = String(o);
        c.style.zIndex = String(100 - Math.round(Math.abs(t) * 10));
      });
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    frame();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    mq.addEventListener("change", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
      mq.removeEventListener("change", on);
      cancelAnimationFrame(raf);
    };
  }, [cards.length]);

  return (
    <div className="sweep" ref={wrap} style={{ ["--n" as string]: cards.length }}>
      <div className="sweep-stage">
        {cards.map((c, i) => (
          <a
            key={c.title}
            href={c.href}
            ref={(el) => {
              items.current[i] = el;
            }}
            className="sweep-card"
            style={{ background: c.color, color: c.ink ?? "#121a33" }}
          >
            <span className="sweep-kind">{c.kind}</span>
            <h3>{c.title}</h3>
            <p className="sweep-prompt">“{c.prompt}”</p>
            <div className="sweep-facts">
              {c.facts.map(([v, l]) => (
                <div key={l}>
                  <strong>{v}</strong>
                  <span>{l}</span>
                </div>
              ))}
            </div>
            <span className="sweep-go">See how it&apos;s made ›</span>
          </a>
        ))}
      </div>
    </div>
  );
}
