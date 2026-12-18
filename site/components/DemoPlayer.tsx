"use client";

import { useState } from "react";
import { HeroLoop, runs } from "./HeroLoop";

/** Pick a run; the loop restarts from the prompt each time (keyed remount). */
export function DemoPlayer() {
  const [i, setI] = useState(0);
  return (
    <div className="demo-player">
      <div className="demo-tabs" role="tablist" aria-label="Pick a run">
        {runs.map((r, n) => (
          <button key={r.label} role="tab" aria-selected={n === i} onClick={() => setI(n)}>
            {r.label}
          </button>
        ))}
      </div>
      <HeroLoop key={i} run={runs[i]} priority={i === 0} />
      <p className="demo-caption">
        A recorded run, played back: the prompt, the render arriving, a comment, the fix. <b>{runs[i].prompt}</b>
      </p>
    </div>
  );
}
