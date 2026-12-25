// What he has selected, in words, for his agent (lib/http.mjs selected): "those two" are the two picked. Looked at
// twice a second, sent when it changed and held still a moment; nothing goes while nothing changes, but a page that
// opens says what it has, nothing too, so what a page that is gone had picked (a browser quit) isn't taken for it. A window he comes
// back to (shown again, or clicked into) says its own again, so with two windows on one render "these" are the ones in
// the window he is in, not the last picked in the other; one he stays in says them again every ten minutes, as the
// server forgets them after half an hour.
//
// tellSelected(A, now() -> [words], {send?, doc?, win?, every?, hold?, keep?})   (the rest: for tests)

import { said } from "./said.js";

// Words picked in a text, for that list: whole when short, else how they begin and end, on one line. The server keeps 200
// characters of each (lib/http.mjs).
export function wordsPicked(words, max = 110) {
  const w = String(words || "").replace(/\s+/g, " ").trim(), a = Math.round(max * 0.6);
  return w.length <= max ? `“${w}”` : `“${w.slice(0, a).trimEnd()} … ${w.slice(w.length - (max - a)).trimStart()}”`;
}

export function tellSelected(A, now, { send = null, doc = globalThis.document, win = globalThis, every = 500, hold = 400, keep = 10 * 60000 } = {}) {
  if (A.readOnly) return null;
  let last = null, timer = null, sentAt = 0;
  const put = send || ((items) => fetch(`/api/artifacts/${encodeURIComponent(A.id)}/selected`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ items }), keepalive: true }).catch(() => {}));
  // (what it said, and when, is kept for an agent's server that asks the page: viewer/said.js)
  const go = (items) => { sentAt = Date.now(); said.selected = { items, at: sentAt }; put(items); };
  const tick = () => {
    if (doc?.visibilityState === "hidden") return;
    let items = [];
    try { items = now(); } catch {}
    const k = JSON.stringify(items);
    if (k === last) {
      if (k !== "[]" && Date.now() - sentAt > keep && doc?.hasFocus?.()) go(items);
      return;
    }
    last = k;
    clearTimeout(timer);
    timer = setTimeout(() => go(items), hold);
  };
  const iv = setInterval(tick, every);
  // back in this window: its selection is the one meant again (sent at the next look, if it has one)
  const again = () => { if (last !== "[]") last = null; };
  doc?.addEventListener?.("visibilitychange", () => { if (doc.visibilityState !== "hidden") again(); });
  win?.addEventListener?.("focus", again);
  win?.addEventListener?.("pagehide", () => { if (last !== "[]" && last !== null) go([]); });
  return { stop: () => { clearInterval(iv); clearTimeout(timer); } };
}
