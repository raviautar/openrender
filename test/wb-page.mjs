// A whiteboard page for tests: viewer/whiteboard.js on the fake DOM, with a board in memory as its server. No layout:
// every element is 600 by 200, so a tap is aimed at an item through where the view puts it (at()).
import { makeWindow } from "./fake-dom.mjs";
import { applyBoardOps } from "../viewer/board-ops.js";

const { document } = makeWindow();
const heard = new Map();
const hear = (t, fn) => { if (!heard.has(t)) heard.set(t, []); heard.get(t).push(fn); };
function memory() {
  const m = new Map();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
// What a browser gives and the fake DOM doesn't: words as they show, the focus, a selection.
const Element = document.createElement("div").constructor;
Object.defineProperty(Element.prototype, "innerText", { get() { return this.textContent; }, configurable: true });
Element.prototype.focus = function () { if (document.activeElement === this) return; document.activeElement = this; this.dispatchEvent({ type: "focusin", bubbles: true, target: this }); };
Element.prototype.setPointerCapture = Element.prototype.releasePointerCapture = () => {};
document.activeElement = document.body;
document.removeEventListener = (t, fn) => { const l = document._listeners.get(t); if (l) document._listeners.set(t, l.filter((x) => x !== fn)); };
document.fonts = { ready: Promise.resolve() };
document.visibilityState = "visible";
document.createRange = () => ({ selectNodeContents() {}, collapse() {}, setStart() {}, getBoundingClientRect: () => net.caret || { left: 0, top: 0, bottom: 0, width: 0, height: 0 } });
const range = document.createRange();
const viewport = { height: 800, offsetTop: 0, width: 1200, addEventListener: (t, fn) => hear("vv:" + t, fn), removeEventListener() {} };

// touch: what matchMedia says of the pointer. caret: the caret's box; sel: where it is, {anchorNode, anchorOffset}. post(body): the server's answer to a write, else the write is done.
export const net = { board: null, rev: 1, posts: [], post: null, touch: false, caret: null, sel: null };
const answer = (status, j) => ({ ok: status < 400, status, json: async () => structuredClone(j) });
Object.assign(globalThis, {
  document, window: globalThis, addEventListener: hear, removeEventListener() {}, innerWidth: 1200, innerHeight: 800, visualViewport: viewport,
  localStorage: memory(), sessionStorage: memory(), location: { search: "", hash: "", pathname: "/a/x", origin: "http://x" },
  history: { pushState() {}, replaceState() {} }, matchMedia: (q) => ({ matches: net.touch && /coarse|hover: none/.test(q), addEventListener() {} }),
  requestAnimationFrame: (f) => setTimeout(f, 0), cancelAnimationFrame: clearTimeout, getComputedStyle: () => ({ overflowY: "visible" }),
  getSelection: () => ({ removeAllRanges() {}, addRange() {}, rangeCount: 1, isCollapsed: true, getRangeAt: () => range, anchorNode: null, ...net.sel }),
  fetch: async (url, o = {}) => {
    if (o.method !== "POST") return answer(200, { board: net.board, rev: String(net.rev) });
    const body = JSON.parse(o.body), list = body.batches || [{ id: body.batch, ops: body.ops }];
    net.posts.push({ ...body, keepalive: !!o.keepalive });
    const said = net.post?.(body);
    if (said) return said;
    const prev = String(net.rev);
    for (const b of list) if (!net.done.has(b.id)) { net.done.add(b.id); theirs(...b.ops); }
    return answer(200, { prev, rev: String(net.rev), results: [] });
  },
});
net.done = new Set();
// Someone else's edit, on the server.
export function theirs(...ops) { net.board = applyBoardOps(net.board, ops).board; net.rev++; }

document.body.innerHTML = '<main id="stage"><div id="world"></div><div id="labels"></div><div id="overlay"><div class="marks"></div></div></main><div id="toolbar"></div>'
  + '<div id="zoom"></div><div id="pages"></div><div id="empty"></div><button id="page-button"><span id="page-name"></span><span id="page-count"></span></button>'
  + '<ul id="page-list" hidden></ul><div id="zoom-menu" hidden></div><button id="zoom-button"></button><span id="zoom-value"></span>';
export const stage = document.querySelector("#stage");
export { document, viewport };

export async function openBoard(board) {
  net.board = applyBoardOps(board, [{ op: "order.set", order: [] }]).board;
  const page = await import("../viewer/whiteboard.js");
  await page.startWhiteboard({ id: "x1", type: "whiteboard" }, { user: "Tester" });
  return page;
}
export const view = () => globalThis.openRender.view;
export const shown = () => globalThis.openRender.board;
export const tell = (type, e = {}) => { for (const fn of heard.get(type) || []) fn({ type, ...e }); };
export function fire(target, type, o = {}) {
  let stop = false;
  const e = {
    type, bubbles: true, button: 0, buttons: 1, clientX: 0, clientY: 0, pointerId: 1, pointerType: "mouse", shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, defaultPrevented: false, ...o,
    preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { stop = true; }, stopPropagation() { stop = true; },
  };
  // As dispatchEvent, with propagation that can be stopped between elements.
  e.target = target;
  for (let n = target; n && !stop; n = n.parentNode) for (const fn of n._listeners?.get(type) || []) fn.call(n, e);
  return e;
}
export const key = (k, o = {}, target = document.body) => fire(target, "keydown", { key: k, ...o });
// A point of the board, on the screen.
export const at = (x, y) => { const v = view(); return { clientX: x * v.z + v.tx, clientY: y * v.z + v.ty }; };
export const sleep = (ms = 0) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, ms = 20000) { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error(`waited too long for ${fn}`); await sleep(5); } }
export const toasts = () => document.querySelectorAll(".toast").map((t) => t.textContent);
export const refuse = (status, error) => answer(status, { error });
