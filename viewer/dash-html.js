// OpenRender dashboards: a page's HTML as the sandboxed frame runs it, and hand edits written back into the
// stored HTML. Plain JavaScript on viewer/board-source.js's tokenizer; shared by the page and the server (and tested
// in Node).
//
//   preparePage(html, files) -> {html, nodes, scripts, dropped}
//     html     what goes inside <div id="dash-root">: the page with every element numbered (data-oa-n, in the order
//              the stored text has them), the dashboard's own .js and .css files put in place of the <script src>
//              and <link> that name them, and what Claude drops dropped: type="module" scripts, on…= attributes,
//              iframes, objects, embeds, base, and scripts or links that name anything but the dashboard's files
//     nodes    the parsed elements, by number (each {tag, start, openEnd, innerEnd, end} in the stored text)
//     scripts  each script's first line in html and in the stored text, for an error's line number
//   pencilEdits(text, edits, page?) -> {text, outers}   edits: [{n, old, inner}]
//     old      the element's stored text as the page had it; the edit is placed by it, so an agent's change to other
//              words since then is kept
//     inner    the element's new contents as the page serialized them: text, b, i, strong, em, u, s and br, with
//              <oa-keep n> for a drawing (its stored text goes back) and <oa-el n>…</oa-el> for an element that stays
//              (its own start tag goes back round its edited words)
//     page     the whole stored text the person was looking at. With it, an edit whose words changed since is put on
//              the new ones: the same element is found again and the person's words go in beside the other change.
//              Where both changed the same words, or the element is gone, nothing is written and the error's lost
//              says so: [{n, mine, now, hash}], the words as text, now null when it's gone. over: that hash in the next
//              try says the person's words win.

import { parse, textHash, badUrl } from "./board-source.js";
import { runsScript } from "./links.js";
import { lcs } from "./doc-edits.js";

const DROP = new Set(["iframe", "object", "embed", "base", "frame", "frameset", "applet", "portal"]);
const UNWRAP = new Set(["html", "head", "body"]);
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

export class PencilError extends Error {}

const attr = (node, name) => node.attrs?.find((a) => a.name === name) || null;
const attrVal = (node, name) => attr(node, name)?.value ?? null;

// Every element in document order: the numbering the page and the server share.
export function numbered(root) {
  const out = [];
  const walk = (n) => { for (const c of n.children) if (!c.text) { out.push(c); walk(c); } };
  walk(root);
  return out;
}

// The dashboard file a src or href names (app.js, ./app.js, files/app.js), or null.
export function ownFile(ref, files) {
  if (typeof ref !== "string") return null;
  let r = ref.trim().split(/[?#]/)[0];
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(r)) return null;
  r = r.replace(/^\.\//, "").replace(/^files\//, "").replace(/^\/+/, "");
  return Object.prototype.hasOwnProperty.call(files || {}, r) && r !== "index.html" ? r : null;
}

const lineOf = (s, at) => { let n = 1; for (let i = s.indexOf("\n"); i >= 0 && i < at; i = s.indexOf("\n", i + 1)) n++; return n; };

export function preparePage(html, files = {}) {
  const s = String(html ?? "");
  const root = parse(s);
  const nodes = numbered(root);
  const num = new Map(nodes.map((n, i) => [n, i]));
  const dropped = [];
  const scripts = [];
  let out = "";

  function startTag(node, extra = "") {
    let t = "";
    let at = node.start;
    for (const a of node.attrs) {
      const kill = /^on/.test(a.name) || (/^(href|xlink:href|src|action|formaction|data)$/.test(a.name) && runsScript(a.value)) || a.name === "data-oa-n";
      if (!kill) continue;
      t += s.slice(at, a.start);
      at = a.end;
    }
    let head = t + s.slice(at, node.openEnd);
    // the number goes in before > or />
    const close = head.endsWith("/>") ? head.length - 2 : head.endsWith(">") ? head.length - 1 : head.length;
    return head.slice(0, close).replace(/\s+$/, "") + ` data-oa-n="${num.get(node)}"` + extra + head.slice(close);
  }

  function emit(node) {
    if (node.text) { out += s.slice(node.start, node.end); return; }
    const tag = node.tag;
    if (DROP.has(tag)) { dropped.push(`<${tag}>`); return; }
    if (UNWRAP.has(tag)) { for (const c of node.children) emit(c); return; }
    if (tag === "script") {
      const type = (attrVal(node, "type") || "").trim().toLowerCase();
      if (type === "module") { dropped.push("a type=\"module\" script"); return; }
      const src = attrVal(node, "src");
      if (src != null) {
        const f = ownFile(src, files);
        if (!f) { dropped.push(`the script ${src}`); return; }
        scripts.push({ n: num.get(node), line: lineOf(out, out.length) + 0, srcLine: 1, file: f });
        out += `<script data-oa-n="${num.get(node)}" data-oa-file="${f.replace(/"/g, "")}">\n${String(files[f]).replace(/<\/script/gi, "<\\/script")}\n</script>`;
        scripts[scripts.length - 1].line += 1;
        return;
      }
      if (type && !/^(text|application)\/(javascript|ecmascript)$|^text\/x-/.test(type) && type !== "application/json" && type !== "text/plain") { /* data blocks stay */ }
      scripts.push({ n: num.get(node), line: lineOf(out, out.length), srcLine: lineOf(s, node.openEnd), file: "index.html" });
      out += startTag(node);
      for (const c of node.children) emit(c);
      out += s.slice(node.innerEnd, node.end);
      return;
    }
    if (tag === "link") {
      const href = attrVal(node, "href");
      const rel = (attrVal(node, "rel") || "").toLowerCase();
      const f = ownFile(href, files);
      if (f && /stylesheet/.test(rel)) { out += `<style data-oa-n="${num.get(node)}" data-oa-file="${f.replace(/"/g, "")}">\n${String(files[f]).replace(/<\/style/gi, "<\\/style")}\n</style>`; return; }
      dropped.push(`the link ${href || ""}`.trim());
      return;
    }
    out += startTag(node);
    if (VOID.has(tag) || node.selfClose) return;
    for (const c of node.children) emit(c);
    out += s.slice(node.innerEnd, node.end);
  }
  for (const c of root.children) emit(c);
  return { html: out, nodes, scripts, dropped };
}

// The text of element n in a stored page.
// What the Sources list shows on a source's right: "Failed" for one that didn't load (whether the page read it or
// the panel did), "…" while it loads or before it has, else the file's age or how many rows came back.
export function sourceRight(ds, r, ago = () => "") {
  if (r && r.status && r.status !== "ok" && r.status !== "loading") return { failed: true, text: "Failed" };
  if (!r || r.status === "loading") return { loading: true, text: "…" };
  const n = Array.isArray(r.rows) ? r.rows.length : 0;
  if (ds?.source?.kind === "file") return { text: ago(ds.updated?.at || r.at) || `${n} row${n === 1 ? "" : "s"}` };
  if (!n && r.value !== undefined) return { text: ago(r.at) || "loaded" };
  return { text: `${n} row${n === 1 ? "" : "s"}` };
}

// A source's error in plain words: "refused: x" reads "Not allowed: x.", anything else "Didn't load: x."
export function plainError(message) {
  let m = String(message || "").trim();
  if (!m) return "Didn't load.";
  let lead = "Didn't load: ";
  const r = /^refused:\s*/i.exec(m);
  if (r) { lead = "Not allowed: "; m = m.slice(r[0].length); }
  if (!/[.!?]$/.test(m)) m += ".";
  return lead + m;
}

export function outerOf(text, n) {
  const nodes = numbered(parse(String(text)));
  const node = nodes[n];
  return node ? String(text).slice(node.start, node.end) : null;
}

const ALLOWED = new Set(["b", "i", "strong", "em", "u", "s", "br"]);
const escText = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The new inner text of an element: the serialized words with its drawings and kept elements put back from old.
export function expandInner(inner, old, n) {
  const oroot = parse(String(old));
  const list = numbered(oroot);
  const self = list[0];
  if (!self) throw new PencilError("the element isn't in the page any more");
  const byN = (k) => list[k - n] || null;
  const out = [];
  const stack = [];
  const re = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)|(<)/g;
  let m;
  const src = String(inner ?? "");
  while ((m = re.exec(src))) {
    if (m[5] != null) { out.push(m[5].replace(/&(?![a-zA-Z]+;|#\d+;|#x[0-9a-f]+;)/gi, "&amp;").replace(/>/g, "&gt;")); continue; }
    if (m[6] != null) { out.push("&lt;"); continue; }
    const closing = !!m[1], tag = m[2].toLowerCase(), attrs = m[3] || "";
    if (tag === "oa-keep") {
      if (closing) continue;
      const k = Number((/\bn="(\d+)"/.exec(attrs) || [])[1]);
      const node = byN(k);
      if (node) out.push(String(old).slice(node.start, node.end));
      continue;
    }
    if (tag === "oa-el") {
      if (closing) { const node = stack.pop(); if (node) out.push(node.end > node.innerEnd ? String(old).slice(node.innerEnd, node.end) : ""); continue; }
      const k = Number((/\bn="(\d+)"/.exec(attrs) || [])[1]);
      const node = byN(k);
      stack.push(node);
      if (node) out.push(String(old).slice(node.start, node.openEnd));
      continue;
    }
    if (!ALLOWED.has(tag)) continue;
    if (tag === "br") { if (!closing) out.push("<br>"); continue; }
    out.push(closing ? `</${tag}>` : `<${tag}>`);
  }
  while (stack.length) { const node = stack.pop(); if (node && node.end > node.innerEnd) out.push(String(old).slice(node.innerEnd, node.end)); }
  return { inner: out.join(""), self };
}

// Where old stands in text now: its offset, or -1. With more than one, the one nearest `near`.
function locate(text, old, near = 0) {
  let best = -1;
  for (let i = text.indexOf(old); i >= 0; i = text.indexOf(old, i + 1)) {
    if (best < 0 || Math.abs(i - near) < Math.abs(best - near)) best = i;
  }
  return best;
}

// Both sides' changes to the same words, as HTML: a word, a tag or a space at a time. null when they touch the same
// ones, or the tags wouldn't close.
const tokens = (s) => String(s).match(/<[^>]*>|\s+|[^\s<]+|</g) || [];
export function mergeWords(old, mine, theirs) {
  const base = tokens(old);
  const hunks = (other) => {
    const b = tokens(other), out = [];
    let i = 0, j = 0;
    for (const [x, y] of [...lcs(base, b), [base.length, b.length]]) {
      if (x > i || y > j) out.push({ from: i, to: x, put: b.slice(j, y).join("") });
      i = x + 1; j = y + 1;
    }
    return out;
  };
  const a = hunks(mine), b = hunks(theirs);
  const all = [...a];
  for (const h of b) {
    if (a.some((x) => x.from === h.from && x.to === h.to && x.put === h.put)) continue;
    if (a.some((x) => (x.from < h.to && h.from < x.to) || (x.from === h.from && (x.to === x.from || h.to === h.from)))) return null;
    all.push(h);
  }
  all.sort((x, y) => x.from - y.from || x.to - y.to);
  let out = "", at = 0;
  for (const h of all) { out += base.slice(at, h.from).join("") + h.put; at = h.to; }
  out += base.slice(at).join("");
  const open = [];
  for (const [, close, tag, self] of out.matchAll(/<(\/?)([a-zA-Z][\w-]*)[^>]*?(\/?)>/g)) {
    if (self || VOID.has(tag.toLowerCase())) continue;
    if (!close) open.push(tag.toLowerCase());
    else if (open.pop() !== tag.toLowerCase()) return null;
  }
  return open.length ? null : out;
}

export const plain = (html) => String(html).replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const wordsOf = (html) => plain(html).split(" ").filter(Boolean);
const alike = (a, b) => (a.length || b.length ? (2 * lcs(a, b).length) / (a.length + b.length) : 1);

// The element that was number n in page, in the page as it is now (nodes of text): the one with its id, else the one
// with its start tag whose words are most like what it held, when no other is as much.
function findAgain(text, nodes, page, n, old) {
  const was = numbered(parse(page));
  const me = was[n];
  if (!me) return null;
  const id = attrVal(me, "id");
  if (id) {
    const same = nodes.filter((x) => x.tag === me.tag && attrVal(x, "id") === id);
    if (same.length === 1) return same[0];
  }
  const head = page.slice(me.start, me.openEnd);
  const there = nodes.filter((x) => x.tag === me.tag && text.slice(x.start, x.openEnd) === head);
  const before = was.filter((x) => x.tag === me.tag && page.slice(x.start, x.openEnd) === head);
  const words = wordsOf(old);
  const scored = there.map((x) => [alike(words, wordsOf(text.slice(x.start, x.end))), x]).sort((a, b) => b[0] - a[0]);
  if (!scored.length || scored[0][0] < 0.5) return null;
  if (scored[1]?.[0] === scored[0][0]) {
    const twin = there.length === before.length ? there[before.indexOf(me)] : null;
    return scored.find(([s, x]) => s === scored[0][0] && x === twin)?.[1] || null;
  }
  return scored[0][1];
}

export function pencilEdits(text, edits, page = null) {
  let t = String(text ?? "");
  const outers = [], lost = [];
  for (const e of Array.isArray(edits) ? edits : []) {
    if (!e || typeof e.old !== "string" || !e.old || !Number.isInteger(e.n)) throw new PencilError("each edit is {n, old, inner}");
    // a hand edit is words and inline marks: no scripts, frames, styles or on…= handlers of its own
    // (in its tags: "one = two" among the words is only words)
    if ((String(e.inner ?? "").match(/<[^>]*>?/g) || []).some((tag) => /^<\s*(script|iframe|object|embed|base|link|style|meta)\b|\son[a-z]+\s*=|javascript:/i.test(tag))
      || numbered(parse(String(e.inner ?? ""))).some((n) => n.attrs.some((a) => /^on/i.test(a.name) || badUrl(a.name, a.value ?? "")))) throw new PencilError("a hand edit holds words and inline marks, not scripts or handlers");
    const at = locate(t, e.old, Number(e.at) || 0);
    const { inner, self } = expandInner(e.inner, e.old, e.n);
    const nodes = numbered(parse(t));
    let node = at < 0 ? null : nodes.find((x) => x.start === at && x.end === at + e.old.length);
    const moved = !node;
    if (moved) {
      if (typeof page !== "string") throw new PencilError("those words changed since the page showed them; it shows the newest now");
      node = findAgain(t, nodes, page, e.n, e.old);
      if (!node) { lost.push({ n: e.n, mine: plain(inner), now: null }); continue; }
    }
    // never inside a drawing: the stored page holds a drawing's placeholder, not what its script drew
    for (let p = node; p && p.tag !== "#root"; p = p.parent) if (attr(p, "data-draw")) throw new PencilError("a drawing's words come from its script; ask the agent to change them");
    let put = inner;
    const now = t.slice(node.openEnd, node.innerEnd);
    if (moved && e.over !== textHash(now)) {
      put = mergeWords(e.old.slice(self.openEnd - self.start, self.innerEnd - self.start), inner, now);
      if (put == null) { lost.push({ n: e.n, mine: plain(inner), now: plain(now), hash: textHash(now) }); continue; }
    }
    t = t.slice(0, node.openEnd) + put + t.slice(node.innerEnd);
    // what the person's page holds for it now: the next edit there is told apart from that
    outers.push({ n: e.n, outer: e.old.slice(0, self.openEnd - self.start) + inner + e.old.slice(self.innerEnd - self.start), at: node.start, ...(moved ? { moved } : {}) });
  }
  if (lost.length) throw Object.assign(new PencilError("those words changed since the page showed them, or are gone; nothing was written"), { lost });
  // Words only: every script and style of the page is still what it was.
  const code = (s) => numbered(parse(s)).filter((x) => x.tag === "script" || x.tag === "style").map((x) => s.slice(x.start, x.end)).join("\n");
  if (code(t) !== code(String(text ?? ""))) throw new PencilError("a hand edit changes words, not scripts or styles");
  return { text: t, outers };
}

export { escText };
