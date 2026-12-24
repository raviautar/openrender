// A small fake DOM for running the dashboard runtime (viewer/dash-runtime.js) and the d3 module's selections in
// Node: elements with attributes, children and text; querySelector(All), matches and closest for simple selectors
// (tag, #id, .class, [attr], [attr="v"], :not(...), :first-child, descendant and child combinators, commas);
// MutationObserver for attributes and children; no layout (every box is 600 by 200).

import vm from "node:vm";
import fs from "node:fs";

const VOID = new Set(["br", "hr", "img", "input", "meta", "link"]);

class Node0 {
  // The links up are not enumerable: a failed assert prints a node with every link followed (customInspect off, depth
  // 1000), and from every node the whole document again; it took over 100 GB on 22 Dec. Down the tree only, it's short.
  constructor(doc) { Object.defineProperties(this, { ownerDocument: { value: doc, writable: true }, parentNode: { value: null, writable: true } }); this.childNodes = []; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === this.ownerDocument; }
  get nextSibling() { const p = this.parentNode; if (!p) return null; const i = p.childNodes.indexOf(this); return p.childNodes[i + 1] || null; }
  get previousSibling() { const p = this.parentNode; if (!p) return null; const i = p.childNodes.indexOf(this); return i > 0 ? p.childNodes[i - 1] : null; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes.at(-1) || null; }
  appendChild(c) { return this.insertBefore(c, null); }
  append(...cs) { for (const c of cs) this.appendChild(typeof c === "string" ? this.ownerDocument.createTextNode(c) : c); }
  prepend(...cs) { const at = this.firstChild; for (const c of cs) this.insertBefore(typeof c === "string" ? this.ownerDocument.createTextNode(c) : c, at); }
  insertBefore(c, ref) {
    if (c.parentNode) c.parentNode.removeChild(c);
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (i < 0) this.childNodes.push(c); else this.childNodes.splice(i, 0, c);
    c.parentNode = this;
    this.ownerDocument?._relisted?.(this);
    return c;
  }
  removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); c.parentNode = null; this.ownerDocument?._relisted?.(this); return c; }
  remove() { this.parentNode?.removeChild(this); }
  before(...cs) { for (const c of cs) this.parentNode?.insertBefore(c, this); }
  after(...cs) { const at = this.nextSibling; for (const c of cs) this.parentNode?.insertBefore(c, at); }
  replaceWith(n) { const p = this.parentNode; if (!p) return; p.insertBefore(n, this); p.removeChild(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  compareDocumentPosition(other) {
    if (other === this) return 0;
    if (this.contains(other)) return 16 | 4;
    if (other.contains(this)) return 8 | 2;
    const order = [];
    let root = this; while (root.parentNode) root = root.parentNode;
    (function walk(n) { order.push(n); for (const c of n.childNodes) walk(c); })(root);
    return order.indexOf(other) > order.indexOf(this) ? 4 : 2;
  }
  get textContent() { return this.nodeType === 3 ? this.data : this.childNodes.map((c) => c.textContent).join(""); }
  set textContent(v) { for (const c of [...this.childNodes]) this.removeChild(c); if (v !== "" && v != null) this.appendChild(this.ownerDocument.createTextNode(String(v))); }
}
class Text0 extends Node0 {
  constructor(doc, data) { super(doc); this.nodeType = 3; this.data = data; }
  cloneNode() { return new Text0(this.ownerDocument, this.data); }
}
class Style0 {
  constructor() { this._p = new Map(); }
  setProperty(k, v) { this._p.set(k, String(v)); }
  getPropertyValue(k) { return this._p.get(k) || ""; }
  removeProperty(k) { this._p.delete(k); }
}
class Element0 extends Node0 {
  constructor(doc, tag, ns) {
    super(doc);
    this.nodeType = 1;
    this.tagName = ns && ns !== "http://www.w3.org/1999/xhtml" ? tag : tag.toUpperCase();
    this.localName = tag.toLowerCase();
    this.namespaceURI = ns || "http://www.w3.org/1999/xhtml";
    this.attributes = [];
    this.style = new Style0();
    const el = this;
    this.classList = {
      contains: (c) => el._classes().includes(c),
      add: (...cs) => { const s = new Set(el._classes()); cs.forEach((c) => s.add(c)); el.setAttribute("class", [...s].join(" ")); },
      remove: (...cs) => { const s = el._classes().filter((c) => !cs.includes(c)); if (s.length || el.hasAttribute("class")) el.setAttribute("class", s.join(" ")); },
      toggle: (c, on) => { const has = el._classes().includes(c); const want = on === undefined ? !has : !!on; if (want && !has) el.classList.add(c); if (!want && has) el.classList.remove(c); return want; },
    };
    this.dataset = new Proxy({}, {
      get: (_, k) => el.getAttribute("data-" + String(k).replace(/[A-Z]/g, (m) => "-" + m.toLowerCase())) ?? undefined,
      set: (_, k, v) => { el.setAttribute("data-" + String(k).replace(/[A-Z]/g, (m) => "-" + m.toLowerCase()), v); return true; },
      deleteProperty: (_, k) => { el.removeAttribute("data-" + String(k).replace(/[A-Z]/g, (m) => "-" + m.toLowerCase())); return true; },
    });
    this._listeners = new Map();
  }
  _classes() { return (this.getAttribute("class") || "").split(/\s+/).filter(Boolean); }
  get id() { return this.getAttribute("id") || ""; }
  set id(v) { this.setAttribute("id", v); }
  get className() { return this.getAttribute("class") || ""; }
  set className(v) { this.setAttribute("class", v); }
  get children() { return this.childNodes.filter((c) => c.nodeType === 1); }
  get childElementCount() { return this.children.length; }
  get lastElementChild() { return this.children.at(-1) || null; }
  get firstElementChild() { return this.children[0] || null; }
  get nextElementSibling() { const p = this.parentNode; if (!p) return null; const k = p.children; return k[k.indexOf(this) + 1] || null; }
  get previousElementSibling() { const p = this.parentNode; if (!p) return null; const k = p.children; return k[k.indexOf(this) - 1] || null; }
  getAttribute(n) { const a = this.attributes.find((x) => x.name === n); return a ? a.value : null; }
  hasAttribute(n) { return this.attributes.some((x) => x.name === n); }
  setAttribute(n, v) {
    const old = this.getAttribute(n);
    const a = this.attributes.find((x) => x.name === n);
    if (a) a.value = String(v); else this.attributes.push({ name: n, value: String(v) });
    this.ownerDocument._mutated(this, n, old);
  }
  removeAttribute(n) {
    if (!this.hasAttribute(n)) return;
    const old = this.getAttribute(n);
    this.attributes = this.attributes.filter((x) => x.name !== n);
    this.ownerDocument._mutated(this, n, old);
  }
  setAttributeNS(_ns, n, v) { this.setAttribute(n, v); }
  getAttributeNS(_ns, n) { return this.getAttribute(n); }
  removeAttributeNS(_ns, n) { this.removeAttribute(n); }
  get clientWidth() { return 600; }
  get clientHeight() { return 200; }
  get offsetWidth() { return 600; }
  get offsetHeight() { return 200; }
  get selectedOptions() { return []; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 600, bottom: 200, width: 600, height: 200, x: 0, y: 0 }; }
  scrollIntoView() {}
  focus() {}
  click() { this.dispatchEvent({ type: "click", bubbles: true, detail: 0, button: 0, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this._stopped ||= 1; }, stopImmediatePropagation() { this._stopped = 2; } }); }
  // A text box's value: what was set, else its text (a <textarea>) or its value attribute.
  get value() { return this._value ?? (this.tagName === "TEXTAREA" ? this.textContent : this.getAttribute("value") ?? ""); }
  set value(v) { this._value = String(v); }
  // what is selected in a text box, as set
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  select() { this.selectionStart = 0; this.selectionEnd = this.value.length; }
  // hidden mirrors the attribute, as in a browser.
  get hidden() { return this.getAttribute("hidden") !== null; }
  set hidden(v) { if (v) this.setAttribute("hidden", ""); else this.removeAttribute("hidden"); }
  blur() {}
  // (Those that ask for the capture phase come before the others of the same element.)
  addEventListener(t, fn, o) {
    if (!this._listeners.has(t)) this._listeners.set(t, []);
    const l = this._listeners.get(t), first = o === true || !!o?.capture;
    let add = fn;
    if (o?.once) { add = (e) => { this.removeEventListener(t, add); fn.call(this, e); }; add._of = fn; }
    if (first) { add._first = true; l.splice(l.filter((f) => f._first).length, 0, add); } else l.push(add);
    o?.signal?.addEventListener("abort", () => this.removeEventListener(t, add));
  }
  removeEventListener(t, fn) { const l = this._listeners.get(t); if (l) this._listeners.set(t, l.filter((x) => x !== fn && x._of !== fn)); }
  dispatchEvent(e) { e.target = e.target || this; for (let n = this; n; n = n.parentNode) { e.currentTarget = n; for (const fn of n._listeners?.get(e.type) || []) { fn.call(n, e); if (e._stopped === 2) return true; } if (!e.bubbles || e._stopped) break; } return true; }
  cloneNode(deep) {
    const c = new Element0(this.ownerDocument, this.localName, this.namespaceURI);
    c.attributes = this.attributes.map((a) => ({ ...a }));
    if (deep) for (const k of this.childNodes) c.appendChild(k.cloneNode(true));
    return c;
  }
  matches(sel) { return parseList(sel).some((s) => matchComplex(this, s)); }
  closest(sel) { const list = parseList(sel); for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (list.some((s) => matchComplex(n, s))) return n; return null; }
  querySelectorAll(sel) {
    if (sel.includes(":scope")) {       // the element asked is marked, and found by the mark
      this.attributes.push({ name: "data-scope-x", value: "" });
      try { return this.querySelectorAll(sel.replace(/:scope/g, "[data-scope-x]")); } finally { this.attributes = this.attributes.filter((a) => a.name !== "data-scope-x"); }
    }
    const list = parseList(sel), out = [];
    (function walk(n) { for (const c of n.childNodes) if (c.nodeType === 1) { if (list.some((s) => matchComplex(c, s))) out.push(c); walk(c); } })(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  get innerHTML() { return this.childNodes.map(serialize).join(""); }
  set innerHTML(v) { this.textContent = ""; for (const n of parseHtml(this.ownerDocument, String(v))) this.appendChild(n); }
  get outerHTML() { return serialize(this); }
  insertAdjacentHTML(where, v) {
    const [p, ref] = { beforebegin: [this.parentNode, this], afterbegin: [this, this.childNodes[0] || null], beforeend: [this, null], afterend: [this.parentNode, this.nextSibling] }[where];
    for (const n of parseHtml(this.ownerDocument, String(v))) p.insertBefore(n, ref);
  }
  replaceChildren(...cs) { this.textContent = ""; this.append(...cs); }
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function serialize(n) {
  if (n.nodeType === 3) return esc(n.data);
  const attrs = n.attributes.map((a) => ` ${a.name}="${esc(a.value).replace(/"/g, "&quot;")}"`).join("");
  return VOID.has(n.localName) ? `<${n.localName}${attrs}>` : `<${n.localName}${attrs}>${n.childNodes.map(serialize).join("")}</${n.localName}>`;
}
// Just enough HTML: elements with quoted attributes, text and void tags.
function parseHtml(doc, s) {
  const root = new Element0(doc, "div");
  let cur = root, i = 0;
  const unesc = (t) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  while (i < s.length) {
    if (s[i] === "<") {
      if (s[i + 1] === "/") { const j = s.indexOf(">", i); cur = cur.parentNode || root; i = j + 1; continue; }
      const m = /^<([a-zA-Z][\w-]*)((?:\s+[^\s=>\/]+(?:="[^"]*")?)*)\s*(\/?)>/.exec(s.slice(i));
      if (!m) { cur.appendChild(doc.createTextNode("<")); i++; continue; }
      const el = doc.createElement(m[1]);
      for (const a of m[2].matchAll(/([^\s=>\/]+)(?:="([^"]*)")?/g)) el.attributes.push({ name: a[1], value: unesc(a[2] ?? "") });
      cur.appendChild(el);
      if (!m[3] && !VOID.has(m[1].toLowerCase())) cur = el;
      i += m[0].length;
    } else {
      const j = s.indexOf("<", i);
      const t = s.slice(i, j < 0 ? s.length : j);
      cur.appendChild(doc.createTextNode(unesc(t)));
      i = j < 0 ? s.length : j;
    }
  }
  return [...root.childNodes];
}

// ---------- selectors

function parseList(sel) {
  const out = [];
  let depth = 0, start = 0;
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === "," && !depth) { out.push(parseComplex(sel.slice(start, i))); start = i + 1; }
  }
  out.push(parseComplex(sel.slice(start)));
  return out;
}
function parseComplex(s) {
  const parts = [];
  let i = 0, comb = " ";
  s = s.trim();
  while (i < s.length) {
    while (s[i] === " ") i++;
    if (s[i] === ">") { comb = ">"; i++; continue; }
    let j = i, depth = 0;
    while (j < s.length && (depth || (s[j] !== " " && s[j] !== ">"))) { if (s[j] === "(" || s[j] === "[") depth++; else if (s[j] === ")" || s[j] === "]") depth--; j++; }
    parts.push({ comb, simple: parseCompound(s.slice(i, j)) });
    comb = " ";
    i = j;
  }
  return parts;
}
function parseCompound(s) {
  const tests = [];
  const re = /^(\*|[a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:([~^$*]?=)(?:"([^"]*)"|([^\]"]*)))?\]|:not\(((?:[^()]|\([^()]*\))*)\)|:first-child/y;
  let i = 0;
  while (i < s.length) {
    re.lastIndex = 0;
    const m = re.exec(s.slice(i));
    if (!m) throw new Error(`fake-dom: can't read the selector ${s}`);
    if (m[1] && m[1] !== "*") { const t = m[1].toLowerCase(); tests.push((e) => e.localName === t); }
    else if (m[2]) tests.push((e) => e.getAttribute("id") === m[2]);
    else if (m[3]) tests.push((e) => e.classList.contains(m[3]));
    else if (m[4]) {
      const [, , , , name, op, q, bare] = m;
      const val = q ?? bare;
      tests.push((e) => { const v = e.getAttribute(name); if (v == null) return false; if (!op) return true; if (op === "=") return v === val; if (op === "^=") return v.startsWith(val); if (op === "*=") return v.includes(val); return v.split(/\s+/).includes(val); });
    } else if (m[8] !== undefined) { const inner = parseList(m[8]); tests.push((e) => !inner.some((c) => matchComplex(e, c))); }
    else if (m[0] === ":first-child") tests.push((e) => e.parentNode && e.parentNode.children[0] === e);
    i += m[0].length;
  }
  return (e) => e && e.nodeType === 1 && tests.every((t) => t(e));
}
function matchComplex(el, parts) {
  const go = (e, k) => {
    if (!parts[k].simple(e)) return false;
    if (k === 0) return true;
    if (parts[k].comb === ">") return go(e.parentNode, k - 1);
    for (let p = e.parentNode; p && p.nodeType === 1; p = p.parentNode) if (go(p, k - 1)) return true;
    return false;
  };
  return go(el, parts.length - 1);
}

// ---------- document and window

class Doc0 extends Node0 {
  constructor() {
    super(null);
    this.ownerDocument = this;
    this.nodeType = 9;
    this.readyState = "complete";
    this._observers = [];
    this.documentElement = this.createElement("html");
    this.appendChild(this.documentElement);
    this.head = this.createElement("head");
    this.body = this.createElement("body");
    this.documentElement.append(this.head, this.body);
    this._listeners = new Map();
  }
  createElement(t) { return new Element0(this, t); }
  createElementNS(ns, t) { return new Element0(this, t, ns); }
  createTextNode(t) { return new Text0(this, t); }
  getElementById(id) { return this.documentElement.querySelector(`#${id}`) || (this.documentElement.id === id ? this.documentElement : null); }
  querySelectorAll(s) { return [this.documentElement, ...this.documentElement.querySelectorAll(s)].filter((e) => e.matches(s)); }
  // (no layout here: nothing is under a point)
  elementFromPoint() { return null; }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  addEventListener(t, fn, o) { if (!this._listeners.has(t)) this._listeners.set(t, []); const l = this._listeners.get(t); if (o === true || o?.capture) { fn._first = true; l.splice(l.filter((f) => f._first).length, 0, fn); } else l.push(fn); }
  removeEventListener(t, fn) { const l = this._listeners.get(t); if (l) this._listeners.set(t, l.filter((x) => x !== fn && x._of !== fn)); }
  execCommand() { return false; }
  _relisted(target) { for (const o of this._observers || []) if (o.list && o.root.contains(target)) o.queue({ type: "childList", target }); }
  _mutated(target, name, oldValue) {
    for (const o of this._observers) if (o.root.contains(target) && (!o.filter || o.filter.includes(name))) o.queue({ type: "attributes", target, attributeName: name, oldValue });
  }
}

// A window for vm: the runtime and d3 see `window`, `document` and the usual globals.
export function makeWindow({ init = null, html = "" } = {}) {
  const document = new Doc0();
  const posted = [];
  const listeners = new Map();
  const parent = { postMessage: (m) => posted.push(JSON.parse(JSON.stringify(m))) };
  class MutationObserver0 {
    constructor(fn) { this.fn = fn; this.records = []; this.scheduled = false; }
    observe(root, opts = {}) { this.root = root; this.filter = opts.attributeFilter || null; this.list = !!opts.childList; document._observers.push(this); }
    queue(r) { this.records.push(r); if (!this.scheduled) { this.scheduled = true; queueMicrotask(() => { this.scheduled = false; const rs = this.records.splice(0); this.fn(rs, this); }); } }
    disconnect() { document._observers = document._observers.filter((o) => o !== this); }
  }
  const win = {
    document, parent, __DASH: init, innerWidth: 1200, innerHeight: 800, scrollX: 0, scrollY: 0, devicePixelRatio: 1,
    addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
    removeEventListener: () => {},
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    CSS: { escape: (s) => String(s).replace(/["\\]/g, "\\$&") },
    MutationObserver: MutationObserver0,
    Node: { DOCUMENT_POSITION_FOLLOWING: 4, DOCUMENT_POSITION_PRECEDING: 2 },
    Event: class { constructor(t, o = {}) { this.type = t; this.bubbles = !!o.bubbles; } },
    CustomEvent: class { constructor(t, o = {}) { this.type = t; this.detail = o.detail; this.bubbles = !!o.bubbles; } },
    // timers that never keep the test process alive
    setTimeout: (fn, ms, ...a) => { const t = setTimeout(fn, ms, ...a); t.unref?.(); return t; }, clearTimeout, setInterval: () => 0, clearInterval: () => {}, queueMicrotask, Promise, console, JSON, Math, Date,
    posted,
    // the app page sends the frame a message
    send(data) { for (const fn of listeners.get("message") || []) fn({ source: parent, data: { oa: "dash", ...data } }); },
    fire(type, ev) { for (const fn of listeners.get(type) || []) fn(ev); },
  };
  win.window = win;
  win.self = win;
  win.globalThis = win;
  document.defaultView = win;
  const ctx = vm.createContext(win);
  if (html) {
    const root = document.createElement("div");
    root.id = "dash-root";
    document.body.appendChild(root);
    root.innerHTML = html;
  }
  return {
    win, document, ctx, posted,
    load(file) { vm.runInContext(fs.readFileSync(file, "utf8"), ctx, { filename: file }); },
    run(code, filename) { return vm.runInContext(code, ctx, filename ? { filename } : undefined); },
  };
}

// A key as a browser gives it: to what has the focus, the page's capturing listeners first and its others last, then (not
// prevented) a button pressed with Return or Space. Returns the event. rest: listeners of the window.
export function pressKey(document, key, o = {}, { target = document.activeElement || document.body, rest = [] } = {}) {
  const e = {
    type: "keydown", key, code: "", shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, bubbles: true, cancelable: true, defaultPrevented: false, target, ...o,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this._stopped ||= 1; }, stopImmediatePropagation() { this._stopped = 2; },
  };
  const run = (list) => { for (const fn of [...list]) { fn.call(null, e); if (e._stopped === 2) break; } return !e._stopped; };
  const doc = document._listeners.get("keydown") || [];
  let on = run(doc.filter((f) => f._first));
  for (let n = target; on && n && n !== document; n = n.parentNode) on = run(n._listeners?.get("keydown") || []);
  if (on) run([...doc.filter((f) => !f._first), ...rest]);
  if (!e.defaultPrevented && (key === "Enter" || key === " ") && target.localName === "button" && !e.metaKey && !e.ctrlKey) target.click();
  return e;
}
