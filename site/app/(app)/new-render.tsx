"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { makeRender } from "./make-render.mjs";

const NAME: Record<string, string> = { design: "Design", doc: "Doc", whiteboard: "Whiteboard", slides: "Slides", sheet: "Sheet", data: "Dashboard", "design-system": "Design system" };

// A button that makes a render, named by its kind and the person's own local time ("Design, 17 Dec 16:52") rather
// than Untitled; a doc stays untitled and Your renders names it the same way. The page stays until the render is there,
// so without a connection it says so here. Without script the form posts and the server names it.
export function NewRender({ kind, className, children }: { kind: string; className: string; children: React.ReactNode }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(""), 10000);
    return () => clearTimeout(t);
  }, [error]);
  // Back from the render to this page as the browser kept it: the button works again.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => { if (e.persisted) setBusy(false); };
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, []);
  return (
    <form
      action="/api/renders"
      method="post"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        // A doc keeps its own empty Title (the doc page shows a placeholder); the list names it by date instead.
        const when = new Date().toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(",", "");
        const r = await makeRender({
          type: kind, ...(kind === "doc" ? {} : { title: `${NAME[kind] || "Render"}, ${when}` }),
          // A sheet's TODAY() goes by the clock of the person who makes it, also when their agent reads it.
          ...(kind === "sheet" ? { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || undefined } : {}),
        });
        // (the button works again also when going there was stopped)
        if (r.go) { location.assign(r.go); setTimeout(() => setBusy(false), 8000); return; }
        setBusy(false);
        setError(r.error || "");
      }}
    >
      <input type="hidden" name="kind" value={kind} />
      <button type="submit" className={className} aria-busy={busy || undefined}>{children}</button>
      {error && createPortal(<p role="alert" className="app-not-made">{error}</p>, document.body)}
    </form>
  );
}
