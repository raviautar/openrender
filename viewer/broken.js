// OpenRender: when a script in an artboard, a slide or a dashboard throws, a small panel on that part says so, with
// "Ask your agent to fix it", which puts the details in the chat's box for the person to read and send.
//
// The board shim (dc-shim.js) tells what went wrong: each message once, 20 at most, with the load of the board it was in, so
// a loop of errors is one panel and a board that loads again without one has none. A dashboard's own report says the same.
// Only the page a person works on starts this: never an export, a thumbnail, a version, Play or Present.
// A code render's own panel (code.js) is the same box with the same words for the chat: errorBox, copyErrors, fixText.
//
//   initBroken({parts, ask, readOnly, area}) -> {draw(), move()}
//     parts()   what is on show: [{key, noun, name, where?, window?, errors?, box: {x, y, w, h} in the window}]
//     area()    the part of the window they show in, the same way
//     ask(text) opens the chat with these words in its box

import { icon, esc, toast } from "./ui.js";

// What the boards said: their window -> {run, errors: [{message, line?, where?}]}. Heard from the start, before there is a page.
const heard = new WeakMap();
const heardBy = new Set();
export function hear(source, m) {
  if (!m || m.source !== "oa-board" || typeof m.run !== "string" || (m.type !== "error" && m.type !== "ready")) return false;
  let r = heard.get(source);
  if (!r || r.run !== m.run) { if (m.type === "ready" && !r) return false; heard.set(source, (r = { run: m.run, errors: [] })); }
  if (m.type === "error") {
    const e = { message: String(m.message || "").slice(0, 500), line: Number(m.line) > 0 ? Math.round(m.line) : 0 };
    if (r.errors.length >= 20 || r.errors.some((x) => x.message === e.message && x.line === e.line)) return false;
    r.errors.push(e);
  }
  for (const f of heardBy) f();
  return true;
}
window.addEventListener("message", (ev) => { if (ev.source) hear(ev.source, ev.data); });

const whereOf = (e) => e.where || (e.line ? `Line ${e.line}` : "");
// The words for the chat. On one line and in quotes: a message made to read like the person's own words stays a quote.
export function fixText(p) {
  const what = p.name ? `the ${p.noun} ${JSON.stringify(p.name)}${p.where ? ` (${p.where})` : ""}` : `this ${p.noun}`;
  return `Fix ${what}. This is what it reported when it ran:\n${p.errors.slice(0, 5).map((e) => `- ${[whereOf(e), JSON.stringify(String(e.message).replace(/\s+/g, " ").slice(0, 500))].filter(Boolean).join(": ")}`).join("\n")}\n`;
}

const WARN = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.2v.1"/></svg>';
const WIDE = 280;              // a part narrower than this on screen gets a button that opens the panel

// The box: what stopped, what it said (the first error, and how many more), and what to do about it. say: whether an agent
// can be asked; actions: [[what, label]] of one kind's own, between asking and Copy. Every button carries data-p.
export function errorBox({ title, errors, say = true, actions = [] }) {
  const e = errors[0], more = errors.length - 1;
  const text = [[whereOf(e), e.message].filter(Boolean).join(": "), more ? `(and ${more} more)` : ""].filter(Boolean).join(" ");
  return `<div class="bk-box"><span class="bk-pic">${WARN}</span><div class="bk-text"><strong>${esc(title)}</strong><p class="bk-msg">${esc(text)}</p></div>
      <button type="button" class="icon-btn" data-p="x" aria-label="Close">${icon("x", 15)}</button>
      <div class="bk-acts">${say ? `<button type="button" class="btn primary" data-p="fix">${icon("sparkle", 14)}Ask your agent to fix it</button>` : ""}${actions.map(([p, label]) => `<button type="button" class="btn" data-p="${p}">${esc(label)}</button>`).join("")}<button type="button" class="btn" data-p="copy">Copy error</button></div></div>`;
}
export async function copyErrors(errors) {
  const t = errors.map((x) => [whereOf(x), x.message].filter(Boolean).join(": ")).join("\n");
  try { await navigator.clipboard.writeText(t); toast("Copied"); } catch { toast(t, { ms: 8000 }); }
}

export function initBroken({ parts, ask, readOnly = false, area }) {
  const layer = document.createElement("div");
  layer.className = "broken-layer";
  document.body.append(layer);
  const els = new Map();       // key -> {el, sig, open}
  const closed = new Map();    // key -> the message closed, so the same one doesn't come back with every load

  function broken() {
    return parts().map((p) => ({ ...p, errors: p.errors || (p.window && heard.get(p.window))?.errors || [] })).filter((p) => {
      if (!p.errors.length) { if (p.ready !== false) closed.delete(p.key); return false; }
      return closed.get(p.key) !== p.errors[0].message;
    });
  }
  function panel(p) {
    const e = p.errors[0], el = document.createElement("div");
    el.className = "broken";
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", `${p.name || `This ${p.noun}`} stopped with an error`);
    el.innerHTML = `<button type="button" class="bk-open" data-p="open" aria-label="This ${esc(p.noun)} stopped with an error" data-tip="Stopped with an error">${WARN}</button>
      ${errorBox({ title: `This ${p.noun} stopped with an error`, errors: p.errors, say: !readOnly })}`;
    el.addEventListener("click", (ev) => {
      const what = ev.target.closest("[data-p]")?.dataset.p, at = els.get(p.key);
      if (what === "open") { at.open = !at.open; move(); }
      if (what === "x") { if (at.small) at.open = false; else closed.set(p.key, e.message); draw(); move(); }
      if (what === "fix") { at.open = false; move(); ask(fixText(p)); }
      if (what === "copy") copyErrors(p.errors);
    });
    return el;
  }
  // What is shown for what went wrong: made again only when that changed.
  function draw() {
    const list = broken(), keep = new Set(list.map((p) => p.key));
    for (const [k, v] of els) if (!keep.has(k)) { v.el.remove(); els.delete(k); }
    for (const p of list) {
      const sig = JSON.stringify([p.name, p.errors]), was = els.get(p.key);
      if (was?.sig === sig) continue;
      const el = panel(p);
      if (was) was.el.replaceWith(el); else layer.append(el);
      els.set(p.key, { el, sig, open: was?.open || false });
    }
    move();
  }
  // Each on its part, as the view moves.
  function move() {
    if (!els.size) return;
    const a = area(), at = new Map(parts().map((p) => [p.key, p.box]));
    for (const [k, v] of els) {
      const b = at.get(k);
      const seen = !!b && b.x < a.x + a.w && b.x + b.w > a.x && b.y < a.y + a.h && b.y + b.h > a.y;
      v.el.hidden = !seen || b.w < 12;
      if (v.el.hidden) continue;
      v.small = b.w < WIDE;
      v.el.classList.toggle("small", v.small);
      v.el.classList.toggle("open", v.small && v.open);
      const w = Math.min(420, a.w - 16, v.small ? 320 : b.w - 16);
      const left = v.small ? Math.min(b.x + b.w - 24, a.x + a.w - 36) : b.x + (b.w - w) / 2;
      const bottom = Math.min(b.y + b.h, a.y + a.h) - 8;
      const put = (n, t, px) => { if (n.style[t] !== px) n.style[t] = px; };
      put(v.el, "left", `${Math.round(Math.max(a.x + 8, Math.min(a.x + a.w - (v.small ? 36 : w + 8), left)))}px`);
      put(v.el, "top", `${Math.round(v.small ? Math.max(a.y + 4, b.y - 6) : bottom)}px`);
      put(v.el.querySelector(".bk-box"), "width", `${Math.round(w)}px`);
      // Opened from the button it hangs beside it, inside the window.
      const r = v.small && v.open ? v.el.getBoundingClientRect() : null;
      put(v.el.querySelector(".bk-box"), "marginLeft", r ? `${Math.round(Math.min(0, a.x + a.w - 8 - w - r.left))}px` : "");
    }
  }
  heardBy.add(draw);
  draw();
  return { draw, move, stop() { heardBy.delete(draw); layer.remove(); } };
}
