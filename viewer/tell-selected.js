// What he has selected, in words, for his agent (lib/http.mjs selected): "those two" are the two picked. Looked at
// twice a second, sent when it changed and held still a moment; nothing goes while nothing changes, but a page that
// opens says what it has, nothing too, so what a page that is gone had picked (a browser quit) isn't taken for it. A window he comes
// back to (shown again, or clicked into) says its own again, so with two windows on one render "these" are the ones in
// the window he is in, not the last picked in the other; one he stays in says them again every ten minutes, as the
// server forgets them after half an hour. One goes at a time and the newest after it, so on a slow line an older one never
// comes in last, and they hold one connection of the browser's few; only a page that is going asks it to be kept
// (keepalive: one of those that hangs keeps its connection after the page has given it up). One without an answer is
// given up after a while: on another network the newest would wait minutes for it, and the agent go by an older one.
//
// tellSelected(A, now() -> [words], {send?, doc?, win?, every?, hold?, keep?, wait?})   (the rest: for tests)

import { said } from "./said.js";

export function tellSelected(A, now, { send = null, doc = globalThis.document, win = globalThis, every = 500, hold = 400, keep = 10 * 60000, wait = 15000 } = {}) {
  if (A.readOnly) return null;
  let last = null, timer = null, sentAt = 0, on = false, next = null;
  const put = send || ((items, going) => fetch(`/api/artifacts/${encodeURIComponent(A.id)}/selected`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ items }), ...(going ? { keepalive: true } : { signal: AbortSignal.timeout?.(wait) }) }).catch(() => {}));
  // (what it said, and when, is kept for an agent's server that asks the page: viewer/said.js)
  const go = (items) => { sentAt = Date.now(); said.selected = { items, at: sentAt }; if (on) next = items; else say(items); };
  const say = async (items) => { on = true; try { await put(items); } catch {} on = false; if (next) { const n = next; next = null; say(n); } };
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
  win?.addEventListener?.("pagehide", () => { if (last === "[]" || last === null) return; next = null; said.selected = { items: [], at: Date.now() }; put([], true); });
  return { stop: () => { clearInterval(iv); clearTimeout(timer); } };
}
