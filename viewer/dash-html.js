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
//   pencilEdits(text, edits) -> {text, outers}   edits: [{n, old, inner}]
//     old      the element's stored text as the page had it; the edit is placed by it, so an agent's change to other
//              words since then is kept
//     inner    the element's new contents as the page serialized them: text, b, i, strong, em, u, s and br, with
//              <oa-keep n> for a drawing (its stored text goes back) and <oa-el n>…</oa-el> for an element that stays
//              (its own start tag goes back round its edited words)

import { parse, badUrl } from "./board-source.js";
import { runsScript } from "./links.js";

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

export function pencilEdits(text, edits) {
  let t = String(text ?? "");
  const outers = [];
  for (const e of Array.isArray(edits) ? edits : []) {
    if (!e || typeof e.old !== "string" || !e.old || !Number.isInteger(e.n)) throw new PencilError("each edit is {n, old, inner}");
    // a hand edit is words and inline marks: no scripts, frames, styles or on…= handlers of its own
    if (/<\s*(script|iframe|object|embed|base|link|style|meta)\b|\son[a-z]+\s*=|javascript:/i.test(String(e.inner ?? ""))
      || numbered(parse(String(e.inner ?? ""))).some((n) => n.attrs.some((a) => /^on/i.test(a.name) || badUrl(a.name, a.value ?? "")))) throw new PencilError("a hand edit holds words and inline marks, not scripts or handlers");
    const at = locate(t, e.old, Number(e.at) || 0);
    if (at < 0) throw new PencilError("those words changed since the page showed them; it shows the newest now");
    const { inner, self } = expandInner(e.inner, e.old, e.n);
    // never inside a drawing: the stored page holds a drawing's placeholder, not what its script drew
    const root = parse(t);
    let node = numbered(root).find((x) => x.start === at && x.end === at + e.old.length);
    if (!node) throw new PencilError("those words changed since the page showed them; it shows the newest now");
    for (let p = node; p && p.tag !== "#root"; p = p.parent) if (attr(p, "data-draw")) throw new PencilError("a drawing's words come from its script; ask the agent to change them");
    const innerStart = at + (self.openEnd - self.start), innerEnd = at + (self.innerEnd - self.start);
    const outer = t.slice(at, innerStart) + inner + t.slice(innerEnd, at + e.old.length);
    t = t.slice(0, at) + outer + t.slice(at + e.old.length);
    outers.push({ n: e.n, outer, at });
  }
  // Words only: every script and style of the page is still what it was.
  const code = (s) => numbered(parse(s)).filter((x) => x.tag === "script" || x.tag === "style").map((x) => s.slice(x.start, x.end)).join("\n");
  if (code(t) !== code(String(text ?? ""))) throw new PencilError("a hand edit changes words, not scripts or styles");
  return { text: t, outers };
}

export { escText };
