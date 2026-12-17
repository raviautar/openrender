"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { types } from "@/lib/site";
import { Mark } from "./Logo";

export function Rotator({ words, every = 2200 }: { words: string[]; every?: number }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((n) => (n + 1) % words.length), every);
    return () => clearInterval(t);
  }, [words.length, every]);
  const prev = (i - 1 + words.length) % words.length;
  const box = useRef<HTMLSpanElement>(null);
  const [w, setW] = useState<number | undefined>(undefined);
  useEffect(() => {
    const el = box.current?.children[i] as HTMLElement | undefined;
    if (el) setW(el.offsetWidth);
  }, [i]);
  return (
    <span className="rotator" ref={box} style={{ width: w }}>
      {words.map((word, n) => (
        <span key={word} className={n === i ? "on" : n === prev ? "off" : ""} aria-hidden={n !== i}>
          {word}
        </span>
      ))}
    </span>
  );
}

export function TypeTabs() {
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!auto || !visible) return;
    const t = setTimeout(() => setI((n) => (n + 1) % types.length), 5000);
    return () => clearTimeout(t);
  }, [i, auto, visible]);

  return (
    <div ref={ref}>
      <div className="tabs" role="tablist" aria-label="What you can make">
        {types.map((t, n) => (
          <button
            key={t.key}
            role="tab"
            className="tab"
            aria-selected={n === i}
            onClick={() => {
              setI(n);
              setAuto(false);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="tab-stage carry-out">
        {types.map((t, n) => (
          <Image
            key={t.key}
            src={t.img}
            alt={`${t.label} in OpenRender`}
            width={t.w}
            height={t.h}
            sizes="(max-width: 1200px) 100vw, 1100px"
            className={n === i ? "on" : ""}
            loading="lazy"
          />
        ))}
      </div>
      <p className="tab-caption">{types[i].line}</p>
      {auto && visible && (
        <div className="progress" aria-hidden="true">
          <i key={i} />
        </div>
      )}
    </div>
  );
}

export function Steps({ items }: { items: { title: string; body: string; visual: React.ReactNode }[] }) {
  const [on, setOn] = useState(0);
  const refs = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setOn(Number((e.target as HTMLElement).dataset.i));
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);
  return (
    <div className="steps">
      <div className="steps-nav">
        {items.map((s, n) => (
          <button key={s.title} className={n === on ? "on" : ""} onClick={() => refs.current[n]?.scrollIntoView({ behavior: "smooth", block: "center" })}>
            {s.title}
          </button>
        ))}
      </div>
      <div className="steps-media carry-in" aria-hidden="true">
        {items.map((s, n) => (
          <div key={s.title} className={n === on ? "on" : ""}>
            {s.visual}
          </div>
        ))}
      </div>
      <div className="steps-text">
        {items.map((s, n) => (
          <article key={s.title} data-i={n} ref={(el) => { refs.current[n] = el; }}>
            <span className="eyebrow">Step {n + 1}</span>
            <h3 className="h3">{s.title}</h3>
            <p className="muted">{s.body}</p>
          </article>
        ))}
      </div>
    </div>
  );
}

export function Faq({ items }: { items: { q: string; a: string }[] }) {
  const [i, setI] = useState(0);
  const shown = i >= 0 ? i : 0;
  return (
    <div className="faq-list-wrap">
      <div className="faq">
        <div className="faq-list">
          <div className="faq-label">Questions</div>
          {items.map((it, n) => (
            <div key={it.q}>
              <button className="faq-q" aria-expanded={n === i} onClick={() => setI(n === i ? -1 : n)}>
                <span>{it.q}</span>
                <span className="plus" aria-hidden="true" />
              </button>
              <div className={`faq-a${n === i ? " open" : ""}`}>
                <div>{it.a}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="faq-panel" aria-live="polite">
          <div className="faq-label">Answer</div>
          <div className="fade" key={shown}>
            <div className="faq-sent">{items[shown].q}</div>
            <div className="faq-reply">{items[shown].a}</div>
            <div className="faq-who">
              <Mark /> OpenRender
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
