"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties } from "react";

type Kind = { word: string; name: string; tag: string; line: string; img: string; alt: string; bg: string; ink: string; hl: string };

/** One card per kind of render, in the order the headline names them. `hl` is the marker behind the word up top. */
const kinds: Kind[] = [
  { word: "a design.", name: "Design", tag: "Prototypes", line: "Artboards made of HTML. Click through them like a prototype.", img: "/media/design.webp", alt: "A design with four phone screens and a comment thread", bg: "#3d6df2", ink: "#fff", hl: "#cbdaff" },
  { word: "a whiteboard.", name: "Whiteboard", tag: "Planning", line: "Stickies, shapes, sections and arrows that stay attached.", img: "/media/whiteboard.webp", alt: "A whiteboard with stickies in Now, Next and Later", bg: "#f5d35b", ink: "#1b1709", hl: "#ffe58c" },
  { word: "a doc.", name: "Doc", tag: "Writing", line: "Your agent suggests edits, and you accept or reject them.", img: "/media/doc.webp", alt: "A doc with tabs and suggestions", bg: "#1f4a3d", ink: "#f4f1e8", hl: "#c9e2d6" },
  { word: "slides.", name: "Slides", tag: "Pitches", line: "Ten layouts, speaker notes and a presenter view.", img: "/media/deck.webp", alt: "A slide deck with a purple title slide", bg: "#7b61ff", ink: "#fff", hl: "#dcd3ff" },
  { word: "a sheet.", name: "Sheet", tag: "Numbers", line: "Over 500 functions, charts and pivot tables.", img: "/media/sheet.webp", alt: "A sheet of weekly runs with a bar chart", bg: "#bfe0c9", ink: "#12261a", hl: "#cdebd7" },
  { word: "a dashboard.", name: "Dashboard", tag: "Metrics", line: "Every number shows where it came from.", img: "/media/dash.webp", alt: "A dashboard where every number shows its source", bg: "#141a2e", ink: "#e9ecf7", hl: "#cfd6ec" },
  { word: "a design system.", name: "Design system", tag: "Brand", line: "Colours, type and components your designs and slides use.", img: "/media/ds.webp", alt: "A design system with colours, type and components", bg: "#f08462", ink: "#22100a", hl: "#ffd2c2" },
];

const said = `Ask for ${kinds.slice(0, -1).map((k) => k.word.replace(".", "")).join(", ")} or ${kinds.at(-1)!.word} Watch it render.`;

/**
 * The headline names one kind at a time, and the card for that kind steps forward in the fan below. Pointing at a
 * card (or tabbing to it) names it up top and holds the turn. With reduced motion the words still take turns, slower,
 * as a plain fade. The pause button stops it for good.
 */
export function HomeHero() {
  const [i, setI] = useState(0);
  const [held, setHeld] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [calm, setCalm] = useState(false);
  const [seen, setSeen] = useState(true);
  const hero = useRef<HTMLElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  const clip = useRef<HTMLDivElement>(null);
  const fan = useRef<HTMLUListElement>(null);
  const [shift, setShift] = useState(0);
  const [w, setW] = useState<number | undefined>(undefined);

  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setCalm(q.matches);
    on();
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    const el = hero.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (paused || held !== null || !seen) return;
    const t = setInterval(() => setI((n) => (n + 1) % kinds.length), calm ? 4000 : 2200);
    return () => clearInterval(t);
  }, [paused, held, seen, calm]);

  const now = held ?? i;
  const prev = (now - 1 + kinds.length) % kinds.length;

  // The marker hugs the word: measure the one showing.
  useEffect(() => {
    const measure = () => {
      const el = box.current?.children[now] as HTMLElement | undefined;
      if (el) setW(el.offsetWidth);
    };
    measure();
    window.addEventListener("resize", measure);
    document.fonts?.ready.then(measure);
    return () => window.removeEventListener("resize", measure);
  }, [now]);

  // The row is wider than the window: it pans, slowly, to bring the named card in. Pointing at a card holds it still.
  useEffect(() => {
    const pan = () => {
      const c = clip.current, f = fan.current, card = f?.children[i] as HTMLElement | undefined;
      if (!c || !f || !card || calm || window.matchMedia("(max-width: 760px)").matches) return setShift(0);
      const spare = (f.scrollWidth - c.clientWidth) / 2;
      if (spare <= 0) return setShift(0);
      const off = card.offsetLeft + card.offsetWidth / 2 - f.scrollWidth / 2;
      setShift(Math.max(-spare - 48, Math.min(spare + 48, -off)));
    };
    pan();
    window.addEventListener("resize", pan);
    return () => window.removeEventListener("resize", pan);
  }, [i, calm]);

  // On a phone the row is a swipe row: it scrolls the named card in, until the person swipes it themselves.
  const swiped = useRef(false);
  useEffect(() => {
    const f = fan.current;
    if (!f) return;
    const mine = () => { swiped.current = true; };
    const opts = { passive: true } as const;
    f.addEventListener("touchstart", mine, opts);
    f.addEventListener("pointerdown", mine, opts);
    f.addEventListener("wheel", mine, opts);
    return () => { f.removeEventListener("touchstart", mine); f.removeEventListener("pointerdown", mine); f.removeEventListener("wheel", mine); };
  }, []);
  useEffect(() => {
    const f = fan.current, card = f?.children[i] as HTMLElement | undefined, first = f?.children[0] as HTMLElement | undefined;
    if (!f || !card || !first || calm || swiped.current || !window.matchMedia("(max-width: 760px)").matches) return;
    f.scrollTo({ left: card.offsetLeft - first.offsetLeft, behavior: "smooth" });
  }, [i, calm]);

  const hold = (n: number | null) => () => setHeld(n);

  return (
    <section className="hm-hero" ref={hero}>
      <div className="hm-col">
        <h1 className="hm-h1">
          <span className="sr-only">{said}</span>
          <span aria-hidden="true">
            <span className="hm-line">Ask for</span>
            <span className="hm-line">
              <span className="hm-rot" ref={box} style={{ width: w, ["--hl" as string]: kinds[now].hl } as CSSProperties}>
                {kinds.map((k, n) => (
                  <span key={k.word} className={n === now ? "on" : n === prev && held === null ? "off" : ""}>
                    {k.word}
                  </span>
                ))}
              </span>
            </span>
            <span className="hm-line">
              Watch it <span className="hm-scribble">render.</span>
            </span>
          </span>
        </h1>
        <p className="hm-lead">
          Open source (MIT) designs, whiteboards, docs, slides, sheets and dashboards that your coding agent reads and writes over MCP.{" "}
          <button type="button" className="hm-pause" aria-pressed={paused} onClick={() => setPaused((p) => !p)}>
            {paused ? "Play the words" : "Pause the words"}
          </button>
        </p>
      </div>

      <h2 className="sr-only">What you can make</h2>
      <div className="hm-fan-clip" ref={clip}>
      <ul className="hm-fan" ref={fan} style={{ ["--shift" as string]: `${shift}px` } as CSSProperties} onMouseLeave={hold(null)}>
        {kinds.map((k, n) => (
          <li
            key={k.name}
            className={`hm-card${n === now ? " is-on" : ""}`}
            style={{ ["--bg" as string]: k.bg, ["--ink" as string]: k.ink, ["--n" as string]: n } as CSSProperties}
            onMouseEnter={hold(n)}
          >
            <div className="hm-card-head">
              <span className="hm-chip">{k.tag}</span>
              <h3 className="hm-card-name">{k.name}</h3>
              <p>{k.line}</p>
            </div>
            <div className="hm-card-shot">
              <Image src={k.img} alt={k.alt} width={1440} height={757} sizes="(max-width: 760px) 80vw, 360px" />
            </div>
          </li>
        ))}
      </ul>
      </div>
    </section>
  );
}
