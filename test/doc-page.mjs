// The whole doc page (viewer/doc.js) with a pretend server, on doc-dom.mjs: the bars, the tabs, the outline, the text, the
// margin. openPage() opens it anew; heard(fn) does something and gives back what a screen reader is told meanwhile.
import { document, tick, fire } from "./doc-dom.mjs";
import { nameOf } from "./ax.mjs";
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node", clipboard: { writeText: async () => {} } } });
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
document.documentElement ??= document.body.parentNode;
const P = Object.getPrototypeOf(document.createElement("i")), { matches } = P;
P.matches = function (x) { return x === ":focus-visible" ? document.activeElement === this : matches.call(this, x); };
const make = document.createElement.bind(document);
document.createElement = (tag) => {
  const el = make(tag);
  if (tag === "dialog") { let was; el.showModal = () => { was = document.activeElement; el.setAttribute("open", ""); }; el.close = () => { if (!el.isConnected) return; el.removeAttribute("open"); was?.focus?.(); fire(el, "close", { bubbles: false }); el.remove(); }; }
  return el;
};
const { startDoc } = await import("../viewer/doc.js");
const { later } = await import("../viewer/later.js");
const { hashText } = await import("../viewer/doc-md.js");

const BARS = `<header class="topbar"><div class="title-wrap"></div><button type="button" id="more-btn" aria-label="More actions"></button><div class="spacer"></div></header>
<div class="subbar"><div class="left"></div><div class="right"><span id="comments-split"><button type="button" id="comments-btn" aria-label="Comment"></button><button type="button" id="comments-more" aria-label="Comment options"></button></span></div></div>
<main id="stage"></main><div id="toolbar"></div><div class="toasts" role="status"></div><div class="say sr-only" role="status"></div>`;

// md: {tab id: its text}; names: {tab id: its title}; comments: [{id, quote, text, by}]; suggestions as the server has them;
// word: what a Word file it came in as brought ({headNum}).
// others: {doc id: {title, md: {tab id: text}, names}} other docs it may be put beside; hash: the page's address after #.
export async function openPage({ md = { t1: "# One\n" }, names = {}, comments = [], suggestions = [], title = "Plan", readOnly = false, word = null, others = {}, hash = "" } = {}) {
  document._listeners.clear();
  localStorage.removeItem("oa-doc-outline"); localStorage.removeItem("oa-doc-hide-margin"); localStorage.removeItem("oa-doc-tab-x");
  location.hash = hash;
  document.body.innerHTML = BARS;
  const S = { md: { ...md }, tabs: Object.keys(md).map((id, i) => ({ id, title: names[id] || `Tab ${i + 1}`, headings: [...md[id].matchAll(/^(#+) (.+)$/gm)].map((m) => ({ level: m[1].length, text: m[2] })) })), fail: 0, suggestions: [...suggestions] };
  const ok = (d) => ({ ok: true, status: 200, json: async () => d, headers: { get: () => "" } });
  globalThis.fetch = async (url, o = {}) => {
    const m = o.method || "GET", u = String(url), b = o.body ? JSON.parse(o.body) : {}, tab = /\/doc\/tabs\/([^/?]+)/.exec(u)?.[1], sg = /suggestions\/([^/]+)\/(accept|reject)/.exec(u);
    if (S.fail && m !== "GET") return { ok: false, status: S.fail, statusText: "no", json: async () => ({ error: "The disk is full" }) };
    if (S.hold) await S.hold;
    const other = /\/api\/artifacts\/([^/]+)\/doc(?:\/tabs\/([^/?]+))?$/.exec(u);
    if (other && others[other[1]]) {
      const o = others[other[1]], tabs = Object.keys(o.md).map((id, i) => ({ id, title: o.names?.[id] || `Tab ${i + 1}`, headings: [] }));
      return other[2] ? ok({ tab: other[2], markdown: o.md[other[2]] ?? "" }) : ok({ title: o.title || "Other", tabs, fonts: {}, wide: false });
    }
    if (/\/doc$/.test(u)) return ok({ tabs: S.tabs.map((t) => ({ ...t })), fonts: {}, wide: false, ...(word ? { word } : {}) });
    if (/\/doc\/tabs$/.test(u)) { const id = `t${S.tabs.length + 1}`; S.tabs.push({ id, title: b.title || `Tab ${S.tabs.length + 1}`, headings: [] }); S.md[id] = ""; return ok({ tab: id, title: S.tabs.at(-1).title }); }
    if (tab && m === "GET") return ok({ tab, markdown: S.md[tab], hash: hashText(S.md[tab]) });
    if (tab && m === "PUT") { S.md[tab] = b.markdown; return ok({ hash: hashText(b.markdown) }); }
    if (tab && m === "PATCH") { S.tabs.find((t) => t.id === tab).title = b.title; return ok({ title: b.title }); }
    if (tab && m === "DELETE") { S.tabs = S.tabs.filter((t) => t.id !== tab); return ok({}); }
    if (sg) { S.suggestions = S.suggestions.filter((s) => s.id !== sg[1]); return ok({ hash: hashText(S.md.t1) }); }
    if (/suggestions$/.test(u)) return ok({ items: S.suggestions });
    return ok(/versions$|assets$/.test(u) ? [] : {});
  };
  const list = comments.map((c) => ({ id: c.id, resolved: false, anchor: { tab: "t1", before: "", quote: c.quote, after: "" }, messages: [{ id: "m1", author: { name: c.by || "Ana", kind: "person" }, at: new Date().toISOString(), text: c.text }] })), subs = [];
  const threads = {
    state: { user: { name: "Me" }, threads: list, loaded: true }, comments: () => list, thread: (id) => list.find((t) => t.id === id) || null, load: async () => {}, subscribe: (f) => subs.push(f),
    resolve: async (id, v) => { threads.thread(id).resolved = v; subs.forEach((f) => f()); }, reply: async () => ({}), edit: async () => ({}), moveAnchor: async () => {},
  };
  const page = await startDoc({ id: "x", title, type: "doc", updatedAt: new Date().toISOString(), readOnly }, { threads, onPanel() {}, chat: () => ({ open() {} }), info: {} });
  // what the page loads once it is quiet: these tests press at once
  await Promise.all(["./doc-panels.js", "./doc-beside.js", "./emoji.js"].map((f) => later(f)()));
  await tick(60);
  return Object.assign(page, { S, threads });
}
export const $ = (s) => document.querySelector(s);
export const key = (k, o = {}) => fire(document.activeElement === document.body ? document : document.activeElement, "keydown", { key: k, code: "", ...o });
// What has the focus: its name, or "" when it is nowhere.
export const focused = () => { const a = document.activeElement; return a === document.body ? "" : nameOf(a).replace(/\s+/g, " ").trim(); };
// What lands in a live region from fn until there is something, or long enough to know that nothing comes.
export async function heard(fn, { ms = 700 } = {}) {
  const regions = () => document.querySelectorAll('[role="status"]'), was = new Map(regions().map((e) => [e, e.textContent])), out = [];
  const look = () => { for (const e of regions()) { const now = e.textContent; if (now !== (was.get(e) ?? "")) { if (now) out.push(now); was.set(e, now); } } };
  let on = true;
  const loop = (async () => { while (on) { look(); await tick(5); } })();
  await fn();
  for (let t = 0; t < ms && !out.length; t += 10) await tick(10);
  await tick(60);
  on = false; await loop; look();
  for (const x of document.querySelectorAll(".toast")) x.remove();
  return out;
}
export const until = async (fn, what) => { for (let i = 0; i < 400; i++) { const v = fn(); if (v) return v; await tick(10); } throw new Error(`never came: ${what}`); };
