"use client";

import Image from "next/image";
import { useState } from "react";
import { types } from "@/lib/site";

/** What it makes: one tab per type over one big screenshot. */
export function Types() {
  const [i, setI] = useState(0);
  return (
    <div>
      <div className="tabs" role="tablist" aria-label="What OpenRender makes">
        {types.map((t, n) => (
          <button key={t.key} role="tab" className="tab" aria-selected={n === i} aria-controls="types-stage" onClick={() => setI(n)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="tab-stage" id="types-stage" role="tabpanel">
        {types.map((t, n) => (
          <Image key={t.key} className={n === i ? "on" : undefined} src={t.img} width={t.w} height={t.h} alt={`${t.label} in OpenRender`} sizes="(max-width: 1440px) 100vw, 1440px" aria-hidden={n !== i} />
        ))}
      </div>
      <p className="tab-caption" aria-live="polite">
        {types[i].line}
      </p>
    </div>
  );
}
