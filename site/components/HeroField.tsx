"use client";

import { useEffect, useRef } from "react";

const GLYPHS = "{}<>/=;:#[]()*+.\"'01abcdefhimnoprstuvxz".split("");
const CODE_MS = 2000;

type Dot = { x: number; y: number; r: number; a: number; s: number; ph: number; g: string; until: number; len: number };

/**
 * A calm field of dots in the accent colour, behind the hero only. Click or tap the hero and every dot turns into a
 * code character for about two seconds, then settles back into a dot: source in, render out.
 * Reduced motion: the dots are drawn once and stay still. It stops drawing when the hero is off screen.
 */
export function HeroField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !host || !ctx) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#3d6df2";
    const mono = getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim() || "ui-monospace";
    let dots: Dot[] = [];
    let w = 0;
    let h = 0;
    let raf = 0;
    let visible = true;

    const seed = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = host.clientWidth;
      h = host.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(900, (w * h) / 2600));
      dots = Array.from({ length: n }, () => {
        // Denser towards the top corners, thin in the middle where the words are.
        const x = Math.random() * w;
        const edge = Math.abs(x / w - 0.5) * 2;
        const y = Math.random() ** (1.2 - edge * 0.5) * h * 0.9;
        return { x, y, r: 0.8 + Math.random() * 1.4, a: 0.12 + Math.random() * 0.3 * (0.4 + edge), s: 0.15 + Math.random() * 0.35, ph: Math.random() * Math.PI * 2, g: "", until: 0, len: 0 };
      });
    };

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = accent;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const d of dots) {
        const dx = still ? 0 : Math.sin(t / 4000 + d.ph) * 6 * d.s;
        const dy = still ? 0 : Math.cos(t / 5200 + d.ph) * 4 * d.s;
        const left = d.until - t;
        if (left > 0) {
          // A character that fades back into its dot over its last half second.
          const k = Math.min(1, left / 500);
          ctx.globalAlpha = Math.min(0.85, d.a * 2.2) * k + d.a * (1 - k);
          if (k > 0.15) {
            ctx.font = `${Math.round(9 + d.r * 3)}px ${mono}`;
            ctx.fillText(d.g, d.x + dx, d.y + dy);
            continue;
          }
        } else ctx.globalAlpha = d.a;
        ctx.beginPath();
        ctx.arc(d.x + dx, d.y + dy, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const loop = (t: number) => {
      draw(t);
      raf = visible && !still ? requestAnimationFrame(loop) : 0;
    };
    const start = () => {
      if (!raf && !still) raf = requestAnimationFrame(loop);
    };

    const flip = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest("a, button, input, .window")) return;
      const t = performance.now();
      for (const d of dots) {
        d.g = GLYPHS[(Math.random() * GLYPHS.length) | 0];
        d.until = t + CODE_MS * (0.75 + Math.random() * 0.5);
      }
      if (still) {
        draw(t);
        setTimeout(() => draw(performance.now()), CODE_MS * 1.3);
      } else start();
    };

    seed();
    draw(performance.now());
    start();
    const ro = new ResizeObserver(() => {
      seed();
      draw(performance.now());
    });
    ro.observe(host);
    const io = new IntersectionObserver(([en]) => {
      visible = en.isIntersecting && !document.hidden;
      if (visible) start();
    });
    io.observe(host);
    const vis = () => {
      visible = !document.hidden;
      if (visible) start();
    };
    document.addEventListener("visibilitychange", vis);
    host.addEventListener("click", flip);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", vis);
      host.removeEventListener("click", flip);
    };
  }, []);

  return <canvas ref={ref} className="hero-field" aria-hidden="true" />;
}
