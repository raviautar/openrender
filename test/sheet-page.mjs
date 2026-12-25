// A sheet page for tests: viewer/sheet.js on the fake DOM, against a real server. No layout: every box is 600 by 200.
// Its requests go through net.gate, so a test can hold, refuse or lose them, and others' edits are told with hear().
import { makeWindow } from "./fake-dom.mjs";
import { startServer } from "./helpers.mjs";

const { document } = makeWindow();
const Element = document.createElement("div").constructor;
const heard = new Map(), listen = (t, fn) => { if (!heard.has(t)) heard.set(t, []); heard.get(t).push(fn); };
export const fire = (t, e = {}) => { for (const fn of heard.get(t) || []) fn({ preventDefault() {}, ...e }); };
function memory() {
  const m = new Map();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
const pen = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === "measureText" ? (x) => ({ width: String(x).length * 7 }) : () => ({ addColorStop() {} })), set: (t, k, v) => ((t[k] = v), true) });
Object.assign(Element.prototype, {
  insertAdjacentHTML(where, html) {
    const box = document.createElement("div"), into = where === "afterbegin" || where === "beforeend" ? this : this.parentNode;
    box.innerHTML = html;
    const ref = where === "afterbegin" ? this.firstChild : where === "afterend" ? this.nextSibling : where === "beforebegin" ? this : null;
    for (const c of [...box.childNodes]) into.insertBefore(c, ref);
  },
  getContext: () => pen, focus() { document.activeElement = this; }, blur() {}, select() { this.selectionStart = 0; this.selectionEnd = String(this.value ?? "").length; }, setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }, setPointerCapture() {}, releasePointerCapture() {}, scrollIntoView() {},
  scrollLeft: 0, scrollTop: 0, showModal() {}, close() { this.dispatchEvent({ type: "close" }); },
});
document.activeElement = document.body;
document.visibilityState = "visible";
document.removeEventListener ||= () => {};
export const realFetch = fetch;
// gate(url, options, go): the answer to a request; go() makes it.
export const net = { gate: null };
let s = null;
Object.assign(globalThis, {
  document, window: globalThis, addEventListener: listen, removeEventListener(t, fn) { if (heard.has(t)) heard.set(t, heard.get(t).filter((x) => x !== fn)); }, innerWidth: 1200, innerHeight: 800, devicePixelRatio: 1,
  localStorage: memory(), sessionStorage: memory(), location: { search: "", hash: "", pathname: "/a/x", origin: "http://x" }, history: { pushState() {}, replaceState() {} },
  matchMedia: () => ({ matches: false, addEventListener() {} }), ResizeObserver: class { observe() {} disconnect() {} unobserve() {} }, MutationObserver: class { observe() {} disconnect() {} },
  requestAnimationFrame: (f) => setTimeout(f, 0), cancelAnimationFrame: clearTimeout, getComputedStyle: () => ({ getPropertyValue: () => "", overflowY: "visible" }),
  fetch: (url, o = {}) => { const { signal, ...rest } = o, go = () => realFetch(String(url).startsWith("/") ? s.url + url : url, rest); return net.gate ? net.gate(String(url), o, go) : go(); },
});

const BODY = '<header class="subbar"><div class="left"></div><div class="right"></div></header><button id="more-btn"></button><main id="stage"></main><div id="toolbar"></div><div id="zoom"></div><div id="empty"></div>';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, ms = 20000) { const t = Date.now(); while (!(await fn())) { if (Date.now() - t > ms) throw new Error("waited too long for " + fn); await sleep(10); } }

// {page, at: the sheet's address, agent(ops): someone else's edit, cells(sid), stop()}
export async function openSheet(ops, { before = () => {}, threads: more = {}, parts = true, ctx = {} } = {}) {
  document.body.innerHTML = BODY;
  heard.clear();
  s = await startServer({ watch: false });
  const post = (url, body) => realFetch(s.url + url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  const a = await post("/api/artifacts", { type: "sheet", title: "T" }), at = `/api/artifacts/${a.id}/sheet`;
  await post(`${at}/ops`, { ops });
  await before(a, post);
  const { startSheet, hooks } = await import("../viewer/sheet.js");
  const threads = { load: async () => {}, comments: () => [], chats: () => [], all: () => [], list: () => [], subscribe() {}, threads: [], get: () => null, state: { user: { name: "You" }, threads: [] }, ...more };
  const page = await startSheet({ ...a }, { threads, user: "You", onPanel() {}, ...ctx });
  if (parts) await hooks.parts();         // the menus, the charts and the rest are there
  return {
    page, at, post, stop: () => s.stop(), app: s.app,
    agent: async (list) => { const r = await post(`${at}/ops`, { ops: list, as: "agent", name: "A", client: "agent" }); return { r, hear: (x = {}) => page.onChange("project/sheet.json", { seq: r.seq, run: r.run, sheets: r.sheets, client: "agent", ...x }) }; },
    model: async () => (await realFetch(s.url + at)).json(),
    cells: async (sid = "s1") => Object.fromEntries(Object.entries((await (await realFetch(s.url + at)).json()).sheets[sid].cells).map(([k, c]) => [k, c.f ?? c.v])),
  };
}

export const key = (el, k, x = {}) => { el._listeners.get("keydown").forEach((fn) => fn({ key: k, target: el, currentTarget: el, preventDefault() {}, stopPropagation() {}, ...x })); };
export const $ = (q) => document.querySelector(q);
export function type(cell, text) {
  $(".sx-name").value = cell;
  key($(".sx-name"), "Enter");
  key($(".sx-sink"), text[0]);
  $(".sx-editor textarea").value = text;
  key($(".sx-editor textarea"), "Enter");
}
// What the formula bar says a cell holds.
export function shown(cell) { $(".sx-name").value = cell; key($(".sx-name"), "Enter"); return $(".sx-input").value; }
// A click on what `q` finds, or on the menu's or dialog's button with these words.
export const click = (el, type = "click", x = {}) => (typeof el === "string" ? $(el) : el).dispatchEvent({ type, bubbles: true, button: 0, clientX: 5, clientY: 5, ...x, preventDefault() {}, stopPropagation() { this._stopped = 1; } });
export const buttons = () => [...document.querySelectorAll(".menu button, dialog button")].map((el) => ({ el, words: (el.querySelector(".label") || el).textContent.trim() }));
export const button = (words) => buttons().find((b) => b.words === words)?.el;
