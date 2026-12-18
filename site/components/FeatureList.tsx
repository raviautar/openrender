"use client";

import { useEffect, useRef, useState } from "react";
import { Mark } from "./Logo";

const features = [
  { title: "Comments reach the agent", body: "Stick a note right on the thing that bugs you. Your agent reads it where it sits, fixes it and replies in the thread. Like magic, but with receipts." },
  { title: "Edit at the same time", body: "You and your agent on the same page, typing at once. Nobody trips over anybody, nobody loses a word." },
  { title: "Undo for everything", body: "Every render keeps its history and who changed what. Tried something wild? Hop back. Nothing ever gets lost." },
  { title: "Take it anywhere", body: "Word, PDF, Markdown, PowerPoint, PNG, Excel and CSV. Your work leaves as easily as it showed up." },
  { title: "One look, everywhere", body: "Colours, type and components in one spot. Change the blue once and every design, deck and dashboard keeps up." },
];

function Demo({ n }: { n: number }) {
  switch (n) {
    case 0:
      return (
        <div className="fd fd-comment">
          <span className="fd-pin">1</span>
          <div className="fd-bubble">
            <b>You</b>Bigger button, please
          </div>
          <div className="fd-bubble agent">
            <b>
              <Mark className="fd-mark" /> Agent
            </b>
            Done. <span className="fd-ok">✓ Resolved</span>
          </div>
        </div>
      );
    case 1:
      return (
        <div className="fd fd-cursors">
          <div className="fd-doc">
            <span style={{ width: "70%" }} />
            <span style={{ width: "92%" }} />
            <span className="typing-line" />
            <span style={{ width: "60%" }} />
          </div>
          <span className="fd-cursor you">You</span>
          <span className="fd-cursor agent">Agent</span>
        </div>
      );
    case 2:
      return (
        <div className="fd fd-versions">
          {[
            ["Now", "You and Agent", true],
            ["10:42", "Agent", false],
            ["10:31", "You", false],
            ["Yesterday", "Agent", false],
          ].map(([t, w, on]) => (
            <div key={t as string} className={`fd-ver${on ? " on" : ""}`}>
              <i />
              <span>{t}</span>
              <em>{w}</em>
            </div>
          ))}
        </div>
      );
    case 3:
      return (
        <div className="fd fd-export">
          {["PDF", "Word", "Markdown", "PowerPoint", "PNG", "Excel", "CSV", "HTML"].map((x, i) => (
            <span key={x} style={{ ["--i" as string]: i }}>
              {x}
            </span>
          ))}
        </div>
      );
    default:
      return (
        <div className="fd fd-ds">
          {["#3d6df2", "#7b61ff", "#4fb3f6", "#d9e8ff", "#121a33"].map((c, i) => (
            <span key={c} style={{ background: c, ["--i" as string]: i }} />
          ))}
          <div className="fd-ds-type">
            Aa <small>Instrument Serif · Geist</small>
          </div>
        </div>
      );
  }
}

/** A sticky demo box beside a list; the item in view is dark, the rest fade, and the box shows that item. */
export function FeatureList() {
  const [on, setOn] = useState(0);
  const refs = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setOn(Number((e.target as HTMLElement).dataset.i));
      },
      { rootMargin: "-48% 0px -48% 0px" },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);
  return (
    <div className="fl">
      <div className="fl-box" aria-hidden="true">
        <div className="fl-stage" key={on}>
          <Demo n={on} />
        </div>
      </div>
      <div className="fl-list">
        {features.map((f, n) => (
          <article key={f.title} data-i={n} ref={(el) => { refs.current[n] = el; }} className={n === on ? "on" : ""}>
            <div className="fl-mobile-demo" aria-hidden="true">
              <Demo n={n} />
            </div>
            <h3>{f.title}</h3>
            <p>{f.body}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
