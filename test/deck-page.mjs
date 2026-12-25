// The deck page (viewer/slides.js) in Node: a fake page (fake-dom.mjs) whose requests go to a real server, and slide
// frames that answer as the shim in them does (dc-shim.js): their elements, typing in one, the words when it ends.
// Each page is a visit of its own: closed, nothing it still does reaches the server.

import fs from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import { makeWindow, pressKey } from "./fake-dom.mjs";
import * as B from "../viewer/board-source.js";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, what = "", ms = 20000) {
  const t = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`waited too long: ${what || fn}`); await sleep(5); }
}
export function memoryStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

const visit = new AsyncLocalStorage();
const realFetch = globalThis.fetch;
// A page's timers don't keep the test process alive.
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ...a) => { const t = realTimeout(fn, ...a); if (visit.getStore()) t.unref(); return t; };
globalThis.fetch = async (url, init = {}) => {
  const p = visit.getStore();
  if (!p) return realFetch(url, init);
  if (p.closed && !init.keepalive) return new Promise(() => {});
  const req = { url: String(url), method: init.method || "GET", body: init.body };
  p.requests.push(req);
  const mode = (typeof p.net === "function" ? p.net(req) : p.net) || "up";
  const hang = () => new Promise((_, no) => init.signal?.addEventListener("abort", () => no(Object.assign(new Error("aborted"), { name: "AbortError" }))));
  if (mode === "hang") return hang();
  if (mode === "down") throw new TypeError("fetch failed");
  if (mode === "broken") return new Response(JSON.stringify({ error: "it broke" }), { status: 503 });
  if (typeof mode === "object") await mode;
  const res = await realFetch(new URL(url, p.base), { ...init, headers: { ...init.headers, connection: "close" } });
  const text = await res.text();
  if (mode === "lost") throw new TypeError("connection lost");
  return new Response(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") || "text/plain" } });
};

let current = null;            // the page shown: what the globals are
const bus = (set) => ({ addEventListener: (t, fn) => { (set[t] ||= []).push(fn); }, removeEventListener: (t, fn) => { set[t] = (set[t] || []).filter((x) => x !== fn); } });

class SVGElement0 {}
// A live stream that never says anything (talk.js opens one for the deck's talk; a page in a browser has it).
class EventSource0 { constructor(url) { this.url = url; this.readyState = 0; } addEventListener() {} removeEventListener() {} close() { this.readyState = 2; } }
// An observer keeps what it watches: resized(el) tells those watching el that its size changed.
const watching = new Set();
class Observer { constructor(fn) { this.fn = fn; this.els = new Set(); } observe(el) { this.els.add(el); watching.add(this); } unobserve(el) { this.els.delete(el); } disconnect() { watching.delete(this); } }
export const resized = (el) => { for (const o of watching) if (o.els.has(el)) o.fn([{ target: el }], o); };
Object.assign(globalThis, {
  ResizeObserver: Observer, IntersectionObserver: Observer, SVGElement: SVGElement0, EventSource: EventSource0,
  CSS: { escape: (s) => String(s), supports: () => true },
  innerWidth: 1200, innerHeight: 800, matchMedia: (q) => ({ matches: !!current?.media?.(q), addEventListener() {} }),
  requestAnimationFrame: (fn) => setTimeout(fn, 0), cancelAnimationFrame: (t) => clearTimeout(t), getComputedStyle: () => ({ flexDirection: "column", getPropertyValue: () => "" }),
  KeyboardEvent: class {
    constructor(type, o) { Object.assign(this, { code: "", shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, defaultPrevented: false }, o, { type }); }
    preventDefault() { this.defaultPrevented = true; }
    stopPropagation() { this._stopped ||= 1; }
    stopImmediatePropagation() { this._stopped = 2; }
  },
  window: globalThis,
});

export const ev = (type, o = {}) => ({ type, bubbles: true, cancelable: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, stopImmediatePropagation() { this.stopped = true; }, ...o });

// ---------- a slide's frame

const LOOK = { position: "static", display: "block", "font-size": "16px", "font-weight": "400", "font-family": "Arial", "line-height": "20px", color: "rgb(0, 0, 0)", "text-align": "left", "background-color": "rgba(0, 0, 0, 0)", opacity: "1" };

function slideFrame(page, frame) {
  const win = { editing: null, path: null };
  let body = null, loads = 0;
  const at = (path) => path.reduce((n, i) => n && B.kids(n)[i], body);
  const wordsAt = (path) => { const n = at(path); return n ? (win.words.get(String(path)) ?? B.textOf(n)) : null; };
  const named = (path) => { const n = at(path); return n ? win.words.get(String(path)) ?? (B.kids(n).length ? B.kids(n).map((_, i) => named([...path, i])).join(" ") : B.textOf(n)) : null; };
  const post = (m) => page.later(() => { if (frame.isConnected) page.fire("message", { source: win, data: { source: "oa-board", board: decodeURIComponent(win.src.split("?")[0].split("/").pop()), ...m } }); });
  const info = (path) => {
    const n = at(path);
    if (!n) return null;
    const attrs = Object.fromEntries(["class", "alt", "aria-label", "data-oa-placeholder", "data-oa-image", "data-oa-shape"].map((k) => [k, B.attrOf(n, k)]).filter(([, v]) => v != null));
    return { path, tag: n.tag, rect: { x: 10, y: 10, w: 100, h: 40 }, style: B.attrOf(n, "style") || "", leaf: !B.kids(n).length, text: wordsAt(path), cs: { ...LOOK }, attrs, inherited: [], kids: B.kids(n).length };
  };
  function stop(keep = true) {
    const e = win.editing;
    if (!e) return;
    win.editing = null;
    if (!keep) win.words.delete(String(e.path));
    const text = wordsAt(e.path) || "";
    post({ type: "edited", path: e.path, text, changed: keep && text !== e.before, nav: null, to: null });
  }
  win.postMessage = (m) => page.later(() => {
    if (!frame.isConnected || !body) return;
    const tree = (n) => ({ t: n.tag, d: "block", x: B.textOf(n).slice(0, 48), a: { ...(B.attrOf(n, "data-oa-placeholder") != null ? { ph: 1 } : {}), ...(B.attrOf(n, "data-oa-image") != null ? { img: 1 } : {}) }, k: B.kids(n).map(tree) });
    let out = null;
    if (m.type === "tree") out = B.kids(body).map(tree);
    else if (m.type === "info") out = info(m.path);
    else if (m.type === "rects") out = m.paths.map((p) => info(p)?.rect || null);
    else if (m.type === "siblings") {
      const p = m.path.slice(0, -1), kids = p.length ? B.kids(at(p)) : B.kids(body), rect = { x: 10, y: 10, w: 100, h: 40 };
      out = at(m.path) ? { index: m.path.at(-1), kids: kids.map(() => ({ rect, z: 0, position: "static", display: "block" })), parent: { rect, display: "block", dir: "row", wrap: "nowrap", padding: [0, 0, 0, 0], border: [0, 0], cols: "none" } } : null;
    }
    else if (m.type === "words") out = m.paths.map(named);
    else if (m.type === "hit") out = [0];
    else if (m.type === "apply") { if (m.change.text != null) win.words.set(String(m.path), m.change.text); out = info(m.path); }
    else if (m.type === "edit") { stop(); win.editing = { path: m.path, before: wordsAt(m.path) || "" }; if (m.initial) win.type(m.initial); out = true; }
    else if (m.type === "stop-edit") { stop(m.keep !== false); out = true; }
    else if (m.type === "caret") { out = !!win.editing; if (out) win.caret = { x: m.x, y: m.y }; }      // a tap in the words being typed
    else if (m.type === "type") win.keys.push(...m.keys);      // keys the page passed on to the words being typed
    if (m.req != null) post({ type: "reply", req: m.req, data: out });
  });
  // The person types: the element's words are these now.
  win.type = (text) => { win.words.set(String(win.editing.path), text); post({ type: "typing", path: win.editing.path, text }); };
  win.blur = () => stop();
  win.words = new Map();
  win.keys = [];
  win.shown = (path) => wordsAt(path);
  Object.defineProperty(win, "loads", { get: () => loads });
  frame.contentWindow = win;
  Object.defineProperty(frame, "src", {
    get: () => win.src,
    set(v) {
      win.src = v;
      const n = ++loads;
      body = null; win.editing = null; win.words = new Map();
      fetch(v).then((r) => (r.ok ? r.text() : "<body></body>")).then((t) => {
        if (n !== loads || !frame.isConnected) return;
        body = B.bodyOf(B.parse(t));
        win.text = t;
        post({ type: "ready" });
      }).catch(() => {});
    },
  });
}

// ---------- the page

const SKELETON = `<div class="subbar"><div class="left"></div><div class="right"><button id="play-btn" hidden=""></button><button id="panel-btn" hidden=""></button></div></div>
<main id="stage"><div id="world"></div><div id="overlay"></div></main><div id="empty" hidden=""></div><div id="toolbar"></div>`;
let visits = 0;

// A design's page is the same one with its own parts (viewer/design.js): its artboards are such frames too.
const DESIGN = SKELETON.replace('<div class="left"></div>', `<div class="left"><div id="pages"><button id="page-button" aria-expanded="false"><span id="page-count"></span><span id="page-name"></span></button><ul id="page-list" hidden=""></ul></div></div>`)
  .replace('<div id="world"></div>', '<div id="world"></div><div id="labels"></div>').replace('<div id="overlay"></div>', '<div id="overlay"><div class="marks"></div></div>').replace('id="stage"', 'id="stage" tabindex="0"')
  + `<div id="zoom"><button id="zoom-button"></button><span id="zoom-value"></span><div id="zoom-menu" hidden=""><button data-zoom="in"></button><button data-zoom="fit"></button></div></div>`;
export async function openDesign(base, id, opts = {}) {
  const page = await openDeck(base, id, { ...opts, design: true });
  return page;
}

export async function openDeck(base, id, { storage = memoryStorage(), net = "up", hash = "", media = null, design = false, hosted = false } = {}) {
  const { document, win } = makeWindow();
  const listeners = {};
  const page = {
    base, net, storage, media, requests: [], closed: false, document, opened: [],
    in: (fn) => visit.run(page, fn),
    later: (fn) => page.in(() => setImmediate(() => { if (!page.closed) fn(); })),
    fire: (type, o = {}) => page.in(() => { for (const fn of [...(listeners[type] || [])]) fn(ev(type, o)); }),
    $: (s) => document.querySelector(s),
    all: (s) => document.querySelectorAll(s),
    click: (el, o = {}) => page.in(() => el.dispatchEvent(ev("click", o))),
    // A field written in, as typing does it: focused, its words there, an input event.
    write(el, text) { page.in(() => { el.focus(); el.value = text; el.dispatchEvent(ev("input")); }); },
    key: (key, o = {}) => page.in(() => document.dispatchEvent(ev("keydown", { key, code: "", target: document.body, ...o }))),
    // The same key as a browser gives it, to what has the focus: the event, so whether the page took it can be asked.
    press: (key, o = {}, target) => page.in(() => pressKey(document, key, o, { target, rest: listeners.keydown || [] })),
    undo: () => page.in(() => page.deck.history.undo()),
    redo: () => page.in(() => page.deck.history.redo()),
    toasts: () => page.all(".toast").map((t) => t.textContent),
    get slides() { return page.deck.deck.slides; },
    get order() { return page.slides.map((s) => s.id).join(" "); },
    get cur() { return page.deck.current(); },
    // The frame of the slide shown (or of a file), once it is drawn.
    async frame(file = page.cur.file) {
      const of = () => page.all(".slide-box iframe").find((f) => f.contentWindow.src?.includes(`/${file}?`));
      await until(() => page.deck.editorApi.frameReady(file) && of(), `the frame of ${file}`);
      return of().contentWindow;
    },
    // A text of the slide shown, typed in: the one at path. The words are there, and the typing is still open.
    async type(path, text) {
      const f = await page.frame(), file = page.cur.file;
      await page.in(() => page.deck.editorApi.inside.select(file, path));
      page.in(() => page.deck.editorApi.inside.editText());
      await until(() => f.editing && String(f.editing.path) === String(path), "typing");
      page.in(() => f.type(text));
      await sleep(2);
      return f;
    },
    agent: (ops) => realFetch(`${base}/api/artifacts/${id}/deck/ops`, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify({ ops, as: "agent", name: "Agent" }) })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); page.in(() => page.deck.onChange(j.path, { client: "agent", files: j.files })); return j; }),
    server: () => realFetch(`${base}/api/artifacts/${id}/deck`, { headers: { connection: "close" } }).then((r) => r.json()).then((d) => d.deck),
    file: (f) => realFetch(`${base}/a/${id}/files/project/${f}`, { headers: { connection: "close" } }).then((r) => (r.ok ? r.text() : null)).catch(() => null),
    post: () => page.requests.filter((r) => r.method === "POST"),
    // The page goes: what it sends on its way out still goes out, nothing after.
    leave() { page.fire("pagehide"); page.closed = true; },
  };
  const proto = Object.getPrototypeOf(document.body);
  if (!proto._focus) {
    proto._focus = true;
    proto.focus = function () { const d = this.ownerDocument; if (d.activeElement === this) return; d.activeElement.blur?.(); d.active = this; this.dispatchEvent(ev("focusin")); };
    proto.blur = function () {
      const d = this.ownerDocument;
      if (d.active !== this) return;
      d.active = null;
      if (this._value != null && this._value !== this._at) { this._at = this._value; this.dispatchEvent(ev("change")); }
      this.dispatchEvent(ev("blur", { bubbles: false }));
      this.dispatchEvent(ev("focusout"));
    };
  }
  Object.defineProperty(document, "activeElement", { get: () => (document.active?.isConnected ? document.active : document.body) });
  document.visibilityState = "visible";
  document.dispatchEvent = (e) => { e.target ||= document; for (const fn of [...(document._listeners.get(e.type) || [])]) fn(e); return true; };
  const create = document.createElement.bind(document);
  document.createElement = (t) => {
    const e = create(t);
    if (t === "iframe") slideFrame(page, e);
    if (t === "dialog") { e.showModal = () => e.setAttribute("open", ""); e.close = () => { e.removeAttribute("open"); e.dispatchEvent(ev("close", { bubbles: false })); }; }
    if (t === "canvas") e.getContext = () => ({ measureText: (s) => ({ width: String(s).length * 7 }), drawImage() {}, fillRect() {} });
    return e;
  };
  document.fonts = { ready: Promise.resolve(), addEventListener() {} };
  document.body.innerHTML = design ? DESIGN : SKELETON;
  current = page;
  Object.assign(globalThis, bus(listeners), {
    document, MutationObserver: win.MutationObserver, localStorage: storage, location: { hash, search: "", pathname: `/a/${id}`, origin: base },
    history: { replaceState: (_a, _b, h) => { globalThis.location.hash = h; }, pushState: (_a, _b, h) => { globalThis.location.hash = h; } },
    open: (...a) => { page.opened.push(a); return page.popup === undefined ? {} : page.popup; },
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node", onLine: true } });
  await page.in(async () => {
    if (design) {
      const mod = await import(`../viewer/design.js?visit=${++visits}`);
      await mod.startDesign({ id, type: "design" }, { hosted });
      page.design = mod; page.D = mod.editorApi;
      return;
    }
    const mod = await import(`../viewer/slides.js?visit=${++visits}`);
    page.deck = await mod.startSlides({ id, type: "slides" }, {});
    await mod.hooks.parts();           // presenting, charts and the rest are there
  });
  return page;
}
