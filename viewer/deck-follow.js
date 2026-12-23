// A deck made from a doc says, in one quiet line over its slides, when the doc changed since: which slides that touches,
// what is new in the doc and what isn't there any more, with one click to take it in slide by slide (lib/turn-into.mjs
// docChanges and planDocChanges). A slide somebody worked on is never written over; it says so. The ops are applied by the
// deck's own run(), so Undo takes them back. Its × says no: the line isn't shown again for the doc as it is now.
//
// docLine({stage, id, docId, run(ops, label), readOnly, shown()}) -> {check(), onOther(evt)}

import { icon, esc, toast } from "./ui.js";

const enc = encodeURIComponent;
const quote = (t) => `“${t.length > 48 ? t.slice(0, 47).trimEnd() + "…" : t}”`;
const listed = (names) => names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;

// The line's words for what changed: {text, take}. take: whether anything can be taken in.
export function sayDocChanges(c) {
  const free = c.changed.filter((x) => !x.worked), worked = c.changed.filter((x) => x.worked);
  const bits = [];
  if (free.length) bits.push(`${listed(free.map((x) => x.title || "a slide"))} ${free.length === 1 ? "has" : "have"} new words`);
  if (c.added.length) bits.push(c.added.length === 1 ? `${quote(c.added[0].title)} is new` : `${c.added.length} parts are new`);
  if (worked.length) bits.push(`${listed(worked.map((x) => x.title || "a slide"))} ${worked.length === 1 ? "was" : "were"} changed here, so ${worked.length === 1 ? "it stays" : "they stay"} as ${worked.length === 1 ? "it is" : "they are"}`);
  if (c.gone.length) bits.push(`${listed(c.gone.map((x) => x.title || "a slide"))} ${c.gone.length === 1 ? "isn't" : "aren't"} in the doc any more`);
  return { text: bits.join("; ") + ".", take: free.length > 0 || c.added.length > 0 };
}

export function docLine({ stage, id, docId = null, run, readOnly = false, shown = () => {} }) {
  const line = document.createElement("div");
  line.className = "deck-from-doc";
  line.setAttribute("role", "status");
  line.hidden = true;
  stage.append(line);
  let c = null, busy = false, timer = null, asked = 0;
  const api = (method, body) => fetch(`/api/artifacts/${enc(id)}/deck/doc`, { method, ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) })
    .then(async (r) => { const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || "OpenRender couldn't do that just now. Try again."); return j; });

  function paint() {
    const was = line.hidden ? -1 : line.offsetHeight;
    if (!c || readOnly) line.hidden = true;
    else {
      const s = sayDocChanges(c);
      line.innerHTML = `<span class="lead">The doc <a href="${esc(c.doc.url)}">${esc(quote(c.doc.title))}</a> changed since this deck was made:</span><span class="it">${esc(s.text)}</span>`
        + (s.take ? `<button type="button" class="text-btn" data-take ${busy ? "disabled" : ""}>${busy ? "Taking it in…" : "Take it in"}</button>` : "")
        + `<button type="button" class="icon-btn deck-imported-x" aria-label="Not now" data-tip="Not now: it isn't said again for these changes">${icon("x", 14)}</button>`;
      line.hidden = false;
    }
    if ((line.hidden ? -1 : line.offsetHeight) !== was) shown();
  }
  async function check() {
    if (readOnly || busy) return;
    asked = Date.now();
    try { c = (await api("GET"))?.changes || null; } catch { return; }
    if (c?.doc?.id) docId = c.doc.id;
    paint();
  }
  async function take() {
    if (!c || busy) return;
    busy = true;
    paint();
    try {
      const plan = await api("POST", { do: "plan" });
      if (plan.ops?.length) {
        const j = await run(plan.ops, "Take in the doc's changes");
        if (!j) return;           // refused (a slide changed meanwhile): run said so; the line is asked again below
      }
      if (plan.hash) await api("POST", { do: "done", hash: plan.hash });
      const slides = new Set(plan.ops.filter((o) => o.op === "slide.html").map((o) => o.slide)).size, added = plan.ops.filter((o) => o.op === "slide.add").length;
      const did = [slides && `${slides} slide${slides === 1 ? "" : "s"} took the doc's new words`, added && `${added} new slide${added === 1 ? "" : "s"}`].filter(Boolean).join(", ");
      const kept = plan.kept?.length ? ` ${listed(plan.kept)} stayed as changed here.` : "";
      toast(`${did || "Nothing to take in"}.${kept} Undo takes it back.`, { ms: 8000 });
    } catch (e) { toast(e.message, { error: true }); }
    finally { busy = false; c = null; paint(); check(); }
  }
  line.addEventListener("click", (e) => {
    if (e.target.closest("[data-take]")) { take(); return; }
    if (!e.target.closest(".deck-imported-x") || !c) return;
    const hash = c.hash;
    c = null;
    paint();
    api("POST", { do: "no", hash }).catch(() => {});
  });
  // Back on the page (from the doc, in another tab): asked again, not more than every few seconds.
  const again = () => { if (!document.hidden && Date.now() - asked > 5000) check(); };
  addEventListener("focus", again);
  document.addEventListener("visibilitychange", again);
  check();
  return {
    check,
    // The doc changed (this server's events): asked again a moment later, once.
    onOther(evt) {
      if (!docId || evt.id !== docId || !/^(changed|renamed)$/.test(evt.type)) return;
      clearTimeout(timer);
      timer = setTimeout(check, 1500);
    },
  };
}
