// The doc editor, its side and its bars running in Node, on fake-dom.mjs with what a contenteditable page needs on
// top: ranges, the selection, a text walker, focus. openDoc() wires them as viewer/doc.js does, and has the ways words
// reach a page: a computer's keys (type, key), Android's keyboard (compose: the browser writes the letters first and
// says so afterwards) and an autocorrect (replaceWord, with the range it replaces in getTargetRanges).

import { makeWindow } from "./fake-dom.mjs";

const { win, document } = makeWindow();
export { document };
const realTimeout = setTimeout;
const Elem = Object.getPrototypeOf(document.body), NodeP = Object.getPrototypeOf(Elem), TextP = Object.getPrototypeOf(document.createTextNode(""));

const path = (n) => { const p = []; for (; n.parentNode; n = n.parentNode) p.unshift(n.parentNode.childNodes.indexOf(n)); return p; };
const rootOf = (n) => { while (n.parentNode) n = n.parentNode; return n; };
function cmp(a, b) {          // two boundary points, as paths: a point before a node comes before anything in it
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}
const at = (n, o) => [...path(n), o];
const RECT = { left: 0, top: 100, right: 60, bottom: 120, width: 60, height: 20, x: 0, y: 100 };

class Range0 {
  constructor() { this.startContainer = this.endContainer = document; this.startOffset = this.endOffset = 0; }
  setStart(n, o) { this.startContainer = n; this.startOffset = o; if (rootOf(n) !== rootOf(this.endContainer) || cmp(at(n, o), at(this.endContainer, this.endOffset)) > 0) { this.endContainer = n; this.endOffset = o; } }
  setEnd(n, o) { this.endContainer = n; this.endOffset = o; if (rootOf(n) !== rootOf(this.startContainer) || cmp(at(n, o), at(this.startContainer, this.startOffset)) < 0) { this.startContainer = n; this.startOffset = o; } }
  setStartBefore(n) { this.setStart(n.parentNode, n.parentNode.childNodes.indexOf(n)); }
  setEndBefore(n) { this.setEnd(n.parentNode, n.parentNode.childNodes.indexOf(n)); }
  setStartAfter(n) { this.setStart(n.parentNode, n.parentNode.childNodes.indexOf(n) + 1); }
  setEndAfter(n) { this.setEnd(n.parentNode, n.parentNode.childNodes.indexOf(n) + 1); }
  selectNode(n) { this.setStartBefore(n); this.setEndAfter(n); }
  selectNodeContents(n) { this.setStart(n, 0); this.setEnd(n, n.nodeType === 3 ? n.data.length : n.childNodes.length); }
  get collapsed() { return this.startContainer === this.endContainer && this.startOffset === this.endOffset; }
  get commonAncestorContainer() { let n = this.startContainer; while (n && !n.contains(this.endContainer)) n = n.parentNode; return n || document.body; }   // (its ends taken out of the page: the page itself)
  cloneRange() { const r = new Range0(); Object.assign(r, this); return r; }
  _part(n) {
    const s = at(this.startContainer, this.startOffset), e = at(this.endContainer, this.endOffset);
    if (n.nodeType === 3) {
      const lo = this.startContainer === n ? this.startOffset : cmp(s, at(n, 0)) <= 0 ? 0 : Infinity;
      const hi = this.endContainer === n ? this.endOffset : cmp(e, at(n, 0)) >= 0 ? n.data.length : -1;
      return hi >= lo ? document.createTextNode(n.data.slice(lo, hi)) : null;
    }
    const p = path(n), after = [...p.slice(0, -1), p[p.length - 1] + 1];
    if (cmp(e, p) <= 0 || cmp(s, after) >= 0) return null;
    const c = n.cloneNode(false);
    for (const k of n.childNodes) { const x = this._part(k); if (x) c.appendChild(x); }
    return c;
  }
  cloneContents() {
    const top = this.commonAncestorContainer, out = document.createElement("div");
    if (top.nodeType === 3) out.appendChild(this._part(top));
    else for (const k of top.childNodes) { const x = this._part(k); if (x) out.appendChild(x); }
    return out;
  }
  toString() { return this.cloneContents().textContent; }
  getClientRects() { return [RECT]; }
  getBoundingClientRect() { return RECT; }
}

let range = null, told = false;
// As in a browser, a page hears that the selection moved a moment after it did.
const changed = () => { if (told) return; told = true; queueMicrotask(() => { told = false; for (const fn of document._listeners.get("selectionchange") || []) fn({ type: "selectionchange" }); }); };
const selection = {
  get rangeCount() { return range ? 1 : 0; }, getRangeAt: () => range,
  get isCollapsed() { return !range || range.collapsed; },
  get anchorNode() { return range?.startContainer || null; }, get anchorOffset() { return range?.startOffset || 0; },
  removeAllRanges() { range = null; changed(); }, addRange(r) { range = r; changed(); },
  setBaseAndExtent(a, ao, f, fo) { const r = new Range0(), back = cmp(at(a, ao), at(f, fo)) > 0; r.setStart(back ? f : a, back ? fo : ao); r.setEnd(back ? a : f, back ? ao : fo); range = r; changed(); },
};

// What the fake elements lack.
const def = (o, props) => { for (const [k, v] of Object.entries(props)) Object.defineProperty(o, k, { configurable: true, ...(typeof v === "function" ? { value: v, writable: true } : v) }); };
def(NodeP, { lastChild: { get() { return this.childNodes[this.childNodes.length - 1] || null; } } });
def(TextP, { nodeName: { get() { return "#text"; } } });
const { querySelectorAll } = Elem;
let active = null;
def(Elem, {
  nodeName: { get() { return this.tagName; } },
  querySelectorAll(sel) {
    if (!sel.includes(":scope")) return querySelectorAll.call(this, sel);
    this.attributes.push({ name: "data-scope-x", value: "" });       // ":scope > .x": the element asked is marked
    try { return querySelectorAll.call(this, sel.replace(/:scope/g, "[data-scope-x]")); } finally { this.attributes = this.attributes.filter((a) => a.name !== "data-scope-x"); }
  },
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
  prepend(c) { this.insertBefore(c, this.childNodes[0] || null); },
  after(c) { this.parentNode.insertBefore(c, this.nextSibling); },
  before(c) { this.parentNode.insertBefore(c, this); },
  insertAdjacentHTML(where, html) { const d = document.createElement("div"); d.innerHTML = html; const first = this.childNodes[0] || null; for (const c of [...d.childNodes]) where === "afterbegin" ? this.insertBefore(c, first) : where === "afterend" ? this.after(c) : this.appendChild(c); },
  outerHTML: { get: Object.getOwnPropertyDescriptor(Elem, "outerHTML").get, set(v) { const d = document.createElement("div"); d.innerHTML = v; this.replaceWith(d.childNodes[0]); } },
  focus() { if (!document.contains(this)) return; const was = document.activeElement; active = this; if (was !== this) { was.dispatchEvent({ type: "blur", bubbles: false }); this.dispatchEvent({ type: "focus", bubbles: false }); this.dispatchEvent({ type: "focusin", bubbles: true }); } },
  blur() { if (active === this) { active = null; this.dispatchEvent({ type: "blur", bubbles: false }); } },
  click() { fire(this, "click"); },
  selectionStart: { get() { return this._s ?? this.value.length; }, set(v) { this._s = v; } },
  selectionEnd: { get() { return this._e ?? this.value.length; }, set(v) { this._e = v; } },
  setSelectionRange(a, b) { this._s = a; this._e = b; },
  select() {}, setPointerCapture() {}, scrollBy() {},
  getClientRects() { return [RECT]; },
});
document.createRange = () => new Range0();
document.getSelection = () => selection;
document.createTreeWalker = (top) => { const all = []; (function walk(n) { for (const c of n.childNodes) { if (c.nodeType === 3) all.push(c); else walk(c); } })(top); let i = -1; return { nextNode: () => all[++i] || null }; };
Object.defineProperty(document, "activeElement", { get: () => (active && document.contains(active) ? active : document.body) });

const kept = new Map();
Object.assign(globalThis, {
  document, getSelection: () => selection, Node: { DOCUMENT_POSITION_FOLLOWING: 4 }, NodeFilter: { SHOW_TEXT: 4 }, CSS: win.CSS,
  window: { addEventListener() {}, removeEventListener() {} }, innerWidth: 1200, innerHeight: 800,
  location: { hash: "", href: "http://localhost/a/x", origin: "http://localhost", pathname: "/a/x", search: "" },
  history: { replaceState() {} }, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  getComputedStyle: () => ({ lineHeight: "24px", overflowY: "visible", getPropertyValue: () => "" }),
  cancelAnimationFrame() {}, requestAnimationFrame: (fn) => { realTimeout(fn, 0).unref?.(); return 0; }, setInterval: () => 0,
  setTimeout: (fn, ms, ...a) => { const t = realTimeout(fn, ms, ...a); t.unref?.(); return t; },
  localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } },
  Event: class { constructor(t, o = {}) { this.type = t; this.bubbles = !!o.bubbles; } },
  // No server: what a suggestion sends gets an id back.
  fetch: async (url, o = {}) => ({ ok: true, status: 200, json: async () => (o.method === "POST" ? { id: "s-" + Math.random().toString(36).slice(2, 8) } : {}) }),
});

export const tick = (ms = 0) => new Promise((r) => realTimeout(r, ms));
export function fire(target, type, o = {}) {
  const e = {
    type, bubbles: true, defaultPrevented: false, isComposing: false, button: 0, clientX: 0, clientY: 0,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this._stopped ||= 1; }, stopImmediatePropagation() { this._stopped = 2; }, ...o,
  };
  target.dispatchEvent(e);
  return e;
}

const { createEditor } = await import("../viewer/doc-editor.js");
const { initDocSide } = await import("../viewer/doc-side.js");
const { initDocBars } = await import("../viewer/doc-bars.js");
const { initDocArt } = await import("../viewer/doc-art-panel.js");
const { initDocAt } = await import("../viewer/doc-at.js");
const { later } = await import("../viewer/later.js");
await Promise.all(["./doc-panels.js", "./emoji.js"].map((f) => later(f)()));      // what comes after the page's first look
const { initDocKeys } = await import("../viewer/doc-keys.js");
const { parseDoc, plainOf } = await import("../viewer/doc-md.js");

// A doc open on the page, written by "Me". reload: what this browser kept (drafts) stays.
export function openDoc(md, { suggest = false, comments: list = [], reload = false } = {}) {
  if (!reload) kept.clear();
  document._listeners.clear();
  document.body.textContent = "";
  active = null; range = null;
  const stage = document.createElement("main"), page = document.createElement("div"), root = document.createElement("div"), margin = document.createElement("div");
  document.body.append(stage); stage.append(page); page.append(root, margin);
  const toasts = [], posted = [], sent = [], subs = [];
  const D = { mode: suggest ? "suggest" : "edit", tab: "t1", saves: 0 };
  const threads = {
    state: { user: { name: "Me" }, threads: list }, comments: () => list, thread: (id) => list.find((t) => t.id === id) || null,
    create: async (t) => { const x = { id: "c" + (list.length + 1), resolved: false, messages: [{ id: "m1", author: { name: "Me", kind: "person" }, text: t.text }], anchor: t.anchor }; posted.push(t); list.push(x); return x; },
    moveAnchor: async (id, an) => { sent.push([id, an]); threads.thread(id).anchor = an; }, reply: async () => ({}), edit: async () => ({}),
    resolve: async (id, v) => { threads.thread(id).resolved = v; }, subscribe: (fn) => subs.push(fn), load: async () => {},
  };
  let side = null, bars = null, art = null, at = null, keys = null, hidden = false;
  const comment = (bid = art.picked()) => side.startComment(bid);
  const E = createEditor(root, {
    onChange: () => { D.saves++; side.refresh(); },
    onSelection: (s) => { bars.showBar(s); bars.slashTyped(s); at?.typed(s); side?.caretMoved(); }, onSlash: (p) => bars.openSlash(p), onTyped: (s, e) => { bars.slashTyped(s); at.typed(s, /^insert/.test(e.inputType || "")); },
    onKey: (e) => bars.slashKey(e) || at.key(e) || art.key(e) || keys.key(e), art: true, onDrawn: () => art?.drawn(), onAtom: (...a) => bars.atomCard(...a), onCodeLang: (...a) => bars.codeLang(...a),
    onLink: (el, h) => bars.linkPeek(el, h), openLink() {}, onToast: (t) => toasts.push(t),
    uploadFile: async (f) => { await doc.sends?.(); return "assets/" + f.name; }, suggesting: () => D.mode === "suggest",
    onSuggestInput: (e, s) => side.onSuggestInput(e, s), onSuggestTyped: (s) => side.onSuggestTyped(s), onSuggestCompose: (s, t) => side.onSuggestCompose(s, t),
    onComposed: (late) => { if (late) side.refresh(); },
  });
  bars = initDocBars({ E, stage, page: { origin: () => "", readOnly: () => false, suggesting: () => D.mode === "suggest", fonts: () => ({ headings: "serif", body: "sans" }), setFonts() {}, comment: (bid) => comment(bid), get art() { return art; }, get at() { return at; }, ask() {}, upload() {}, canComment: () => true } });
  art = initDocArt({ E, stage, page: { readOnly: () => false, suggesting: () => D.mode === "suggest", menu: (bid, a) => bars.blockMenu(bid, a), describe: (bid) => bars.altCard(bid) } });
  at = initDocAt({ E, id: "x", page: { tabs: () => [{ id: "t1", title: "One" }, { id: "t2", title: "Two" }], tab: () => D.tab, people: () => side.people(), readOnly: () => false, suggesting: () => D.mode === "suggest" } });
  keys = initDocKeys({ E, bars, page: { readOnly: () => false, suggesting: () => D.mode === "suggest", get art() { return art; }, toast: (t) => toasts.push(t), hideComments: () => { side.setHideMargin(hidden = !hidden); toasts.push(hidden ? "Comments hidden" : "Comments shown"); } } });
  side = initDocSide({ E, threads, id: "x", margin, stage, tab: () => D.tab, tabs: () => [{ id: "t1", title: "One" }, { id: "t2", title: "Two" }], tabTitle: () => "One", goTab: async (t) => { D.tab = t; }, onPanel() {}, flush: async () => {} });
  E.setBlocks(parseDoc(md));
  side.refresh();
  root.focus();
  const S = side.state;
  const txEl = (i) => E.els.get(E.blocks[i].id).querySelector(":scope > .tx");
  // A place in line i, n characters into the words as they show (suggested words count); inside: where two pieces of
  // text meet, the start of the second rather than the end of the first.
  const point = (i, n, inside = false) => {
    const w = document.createTreeWalker(txEl(i));
    let last = null;
    for (let t = w.nextNode(); t; t = w.nextNode()) { if (n < t.data.length || (n === t.data.length && !inside)) return [t, n]; n -= t.data.length; last = t; }
    return last ? [last, last.data.length] : [txEl(i), 0];
  };
  const doc = {
    E, side, bars, art, at, keys, S, D, root, margin, stage, threads, posted, sent,
    notify: () => subs.forEach((f) => f()),
    // What the page said since it was last asked.
    said() { const out = [...toasts.splice(0), ...document.querySelectorAll(".toast").map((t) => { t.remove(); return t.childNodes[0]?.data || ""; })]; return out; },
    md: () => E.markdown(), words: (i = 0) => plainOf(E.blocks[i]),
    // The line as it shows: [suggested] and ~struck~ words.
    shown(i = 0) {
      let out = "";
      (function walk(n, del) { for (const c of n.childNodes) { if (c.nodeType === 3) out += c.data && del ? `~${c.data}~` : c.data; else if (c.matches("ins.sg")) out += c.textContent ? `[${c.textContent}]` : ""; else walk(c, del || c.matches(".sg-del")); } })(txEl(i), false);
      return out.replace(/~~/g, "");
    },
    suggestions: () => S.items.map((s) => [s.quote, s.text]),
    caret(i, n, inside) { const [a, o] = point(i, n, inside); selection.setBaseAndExtent(a, o, a, o); },
    select(i, n, j, m) { const [a, ao] = point(i, n, true), [f, fo] = point(j, m); selection.setBaseAndExtent(a, ao, f, fo); },
    // Where the caret is in its line as it shows.
    caretAt() { const s = E.getSel(); if (!s) return null; const r = document.createRange(); r.setStart(txEl(E.indexOf(s.a.bid)), 0); r.setEnd(range.startContainer, range.startOffset); return r.toString().length; },
    theirs(s, name = "Someone") { S.items.push({ id: "their" + S.items.length, tab: "t1", kind: "text", before: "", after: "", quote: "", text: "", author: { name, kind: "person" }, replies: [], ...s }); side.refresh(); },
    input(inputType, data = null, o = {}) {
      const e = fire(root, "beforeinput", { inputType, data, ...o });
      if (D.mode === "suggest" && !e.defaultPrevented) throw new Error(`while suggesting, the browser was left to do ${inputType}`);
      return e;
    },
    type(text) { for (const ch of text) doc.input("insertText", ch); },
    back: (t = "deleteContentBackward") => doc.input(t), forward: (t = "deleteContentForward") => doc.input(t),
    key: (key, o = {}) => fire(root, "keydown", { key, code: "", ...o }),
    // A spell checker or an autocorrect: the caret stays after the word, the range says which word goes.
    replaceWord(i, n, m, text) { const [a, ao] = point(i, n, true), [f, fo] = point(i, m); return doc.input("insertReplacementText", text, { getTargetRanges: () => [{ startContainer: a, startOffset: ao, endContainer: f, endOffset: fo }] }); },
    // Gboard composing in line i: the letters from n to m as they show are the word being composed, and each step is
    // what that word reads next. The browser writes every step itself; nothing can be refused before compositionend.
    // during: what happens on the page before the composing ends (a promise is waited for).
    // Letters both readings share stay in the text they were in; caret: where in the word the caret ends (its end).
    compose(i, n, m, steps, { caret, during } = {}) {
      fire(root, "compositionstart", { data: "" });
      const nodes = () => { const w = document.createTreeWalker(txEl(i)), out = []; for (let x = w.nextNode(); x; x = w.nextNode()) out.push(x); return out; };
      const cut = (a, b) => { let pos = 0; for (const t of nodes()) { const len = t.data.length, lo = Math.max(0, a - pos), hi = Math.min(len, b - pos); if (hi > lo) t.data = t.data.slice(0, lo) + t.data.slice(hi); pos += len; } };
      let was = nodes().map((t) => t.data).join("").slice(n, m);
      for (const text of steps) {
        fire(root, "keydown", { key: "Unidentified", keyCode: 229, code: "", isComposing: true });
        fire(root, "beforeinput", { inputType: "insertCompositionText", data: text, isComposing: true });
        let p = 0, s = 0;
        while (p < Math.min(was.length, text.length) && was[p] === text[p]) p++;
        while (s < Math.min(was.length, text.length) - p && was[was.length - 1 - s] === text[text.length - 1 - s]) s++;
        cut(n + p, n + was.length - s);
        let [t, o] = point(i, n + p);
        if (t.nodeType !== 3) { const x = document.createTextNode(""); t.insertBefore(x, t.childNodes[0] || null); t = x; o = 0; }
        t.data = t.data.slice(0, o) + text.slice(p, text.length - s) + t.data.slice(o);
        const [c, co] = point(i, n + (caret ?? text.length));
        selection.setBaseAndExtent(c, co, c, co);
        fire(root, "input", { inputType: "insertCompositionText", data: text, isComposing: true });
        was = text;
      }
      const end = () => fire(root, "compositionend", { data: steps.at(-1) }), p = during?.();
      if (p?.then) return p.then(end);
      end();
    },
    // The same over a selection from line i to line j: the browser joins them into the first, around what is composed.
    composeOver(i, n, j, m, text) {
      doc.select(i, n, j, m);
      fire(root, "compositionstart", { data: "" });
      fire(root, "beforeinput", { inputType: "insertCompositionText", data: text, isComposing: true });
      const first = txEl(i), head = first.textContent.slice(0, n);
      first.textContent = head + text + txEl(j).textContent.slice(m);
      for (let k = j; k > i; k--) E.els.get(E.blocks[k].id).remove();
      selection.setBaseAndExtent(first.childNodes[0], n + text.length, first.childNodes[0], n + text.length);
      fire(root, "input", { inputType: "insertCompositionText", data: text, isComposing: true });
      fire(root, "compositionend", { data: text });
    },
  };
  return doc;
}
