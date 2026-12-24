// OpenRender board source: reads a board file (.dc.html) as text and changes one element in it, keeping every
// other byte as it was (scripts, comments, other elements, formatting). Plain JavaScript, no DOM, no imports: the
// page uses it to write what a person changes inside a board, and the tests run it in Node.
//
// An element is found by its path: the indexes of its parents among their element children, from <body> down,
// counting only elements a page shows (helmet, script, style, link, meta, template, noscript, title and base are
// skipped). The board shim (dc-shim.js) counts the same way in the live board, so a path means the same element in
// the file and on the screen, unless a script made elements of its own.
//
//   parse(text) -> root node                  nodes: {tag, attrs, start, openEnd, innerEnd, end, children, parent}
//   bodyOf(root), kids(node), nodeAt(root, path), pathOf(node)
//   textOf(node), nameWords(node), styleOf(node) -> [[prop, value]], isLeaf(node)
//   applyChange(text, change) -> text         change: {path, tag, style?: {prop: value | null}, css?, text?, attrs?}
//   inverseChange(text, change) -> change      what puts the element back as it is in text
//   roleOf({tag, display, dir, kids, text, attrs}) -> "Heading" | "Text" | ...;  layerName(role, words)
//   textHash(text) -> a short hash, to tell whether a file changed since it was read
//
// Edits that change the tree (people adding a table, duplicating, wrapping, moving or deleting an element), each
// with its inverse, so undo puts the file back:
//   {op: "insert", parent: path, index?: n (the last when left out), html, lead?}   html is one or more elements
//   {op: "remove", path}
//   {op: "move", path, index}                    to another place among the same parent's elements
//   {op: "replace", path, html, count?}          count elements from path on (1) replaced by html
//   or a change as above (no op)
//   applyEdits(text, edits) -> {text, inverse: [edits], paths: [path each edit left]}
//   outerOf(text, path) -> the element's text, as the file has it

import { safeHref, runsScript } from "./links.js";
import { own } from "./own.js";

export class ChangeError extends Error {}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes", "noscript"]);
export const SKIP = new Set(["helmet", "script", "style", "link", "meta", "template", "noscript", "title", "base", "head"]);
const CLOSES_P = new Set(["address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset", "figcaption", "figure",
  "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "main", "menu", "nav", "ol", "p", "pre", "section", "table", "ul"]);

// ---------- parsing: a forgiving tokenizer that keeps where each element starts and ends in the text

export function parse(s) {
  const root = { tag: "#root", attrs: [], start: 0, openEnd: 0, innerEnd: s.length, end: s.length, children: [], parent: null };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const closeTo = (i, at) => {          // close stack[i..] at text position `at`
    while (stack.length > i) {
      const n = stack.pop();
      if (n.innerEnd == null) { n.innerEnd = at; n.end = at; }
    }
  };
  let i = 0;
  const len = s.length;
  while (i < len) {
    const lt = s.indexOf("<", i);
    if (lt < 0) { top().children.push({ text: true, start: i, end: len }); break; }
    if (lt > i) top().children.push({ text: true, start: i, end: lt });
    i = lt;
    if (s.startsWith("<!--", i)) {
      const e = s.indexOf("-->", i + 4);
      i = e < 0 ? len : e + 3;
      continue;
    }
    if (s[i + 1] === "!" || s[i + 1] === "?") {
      const e = s.indexOf(">", i);
      i = e < 0 ? len : e + 1;
      continue;
    }
    if (s[i + 1] === "/") {
      const m = /^<\/([A-Za-z][^\s/>]*)[^>]*>?/.exec(s.slice(i, i + 300));
      if (!m) { top().children.push({ text: true, start: i, end: i + 1 }); i++; continue; }
      const name = m[1].toLowerCase();
      const e = s.indexOf(">", i);
      const after = e < 0 ? len : e + 1;
      let k = stack.length - 1;
      while (k > 0 && stack[k].tag !== name) k--;
      if (k > 0) {
        closeTo(k + 1, i);
        const n = stack.pop();
        n.innerEnd = i;
        n.end = after;
      }
      i = after;
      continue;
    }
    if (!/[A-Za-z]/.test(s[i + 1] || "")) { top().children.push({ text: true, start: i, end: i + 1 }); i++; continue; }
    // A start tag: its name, then its attributes, quotes respected.
    let j = i + 1;
    while (j < len && !/[\s/>]/.test(s[j])) j++;
    const tag = s.slice(i + 1, j).toLowerCase();
    const attrs = [];
    let selfClose = false, attrsEnd = j;
    for (;;) {
      while (j < len && /\s/.test(s[j])) j++;
      if (j >= len) break;
      if (s[j] === ">") { j++; break; }
      if (s[j] === "/" && s[j + 1] === ">") { selfClose = true; j += 2; break; }
      if (s[j] === "/") { j++; continue; }
      const aStart = j;
      while (j < len && !/[\s/>=]/.test(s[j])) j++;
      const name = s.slice(aStart, j).toLowerCase();
      let k = j;
      while (k < len && /\s/.test(s[k])) k++;
      let value = "", vStart = j, vEnd = j, quote = "";
      if (s[k] === "=") {
        k++;
        while (k < len && /\s/.test(s[k])) k++;
        if (s[k] === '"' || s[k] === "'") {
          quote = s[k];
          const e = s.indexOf(quote, k + 1);
          vStart = k + 1;
          vEnd = e < 0 ? len : e;
          j = e < 0 ? len : e + 1;
        } else {
          vStart = k;
          while (k < len && !/[\s>]/.test(s[k])) k++;
          vEnd = k;
          j = k;
        }
        value = decode(s.slice(vStart, vEnd));
      }
      if (name) attrs.push({ name, value, start: aStart, end: j, vStart, vEnd, quote, hasValue: vEnd > vStart || !!quote });
      attrsEnd = j;
    }
    const node = { tag, attrs, start: i, attrsEnd, openEnd: j, innerEnd: null, end: null, children: [], parent: null, selfClose };
    // Implied ends, as browsers do for the common cases.
    if (CLOSES_P.has(tag)) { const k = lastOpen(stack, "p", ["div", "section", "article", "body", "html", "x-dc"]); if (k > 0) closeTo(k, i); }
    if (tag === "li") { const k = lastOpen(stack, "li", ["ul", "ol", "menu"]); if (k > 0) closeTo(k, i); }
    if (tag === "dt" || tag === "dd") { const k = lastOpenAny(stack, ["dt", "dd"], ["dl"]); if (k > 0) closeTo(k, i); }
    if (tag === "option") { const k = lastOpen(stack, "option", ["select", "datalist"]); if (k > 0) closeTo(k, i); }
    if (tag === "tr") { const k = lastOpenAny(stack, ["tr", "td", "th"], ["table", "tbody", "thead", "tfoot"]); if (k > 0) closeTo(k, i); }
    if (tag === "td" || tag === "th") { const k = lastOpenAny(stack, ["td", "th"], ["tr", "table"]); if (k > 0) closeTo(k, i); }
    node.parent = top();
    top().children.push(node);
    i = j;
    if (VOID.has(tag) || selfClose) { node.innerEnd = j; node.end = j; continue; }
    if (RAW.has(tag)) {
      const re = new RegExp(`</${tag}[\\s>/]`, "i");
      const m = re.exec(s.slice(j));
      const at = m ? j + m.index : len;
      if (at > j) node.children.push({ text: true, start: j, end: at, raw: true });
      node.innerEnd = at;
      const e = m ? s.indexOf(">", at) : -1;
      node.end = e < 0 ? len : e + 1;
      i = node.end;
      continue;
    }
    stack.push(node);
  }
  closeTo(1, len);
  root.text = s;
  return root;
}

function lastOpen(stack, tag, stops) {
  for (let k = stack.length - 1; k > 0; k--) {
    if (stack[k].tag === tag) return k;
    if (stops.includes(stack[k].tag)) return -1;
  }
  return -1;
}
function lastOpenAny(stack, tags, stops) {
  for (let k = stack.length - 1; k > 0; k--) {
    if (tags.includes(stack[k].tag)) return k;
    if (stops.includes(stack[k].tag)) return -1;
  }
  return -1;
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
export function decode(v) {
  return String(v).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+[0-9]*);/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return own(ENT, e.toLowerCase()) ?? m;
  });
}
const escText = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "&nbsp;");
const escAttr = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

// ---------- finding elements

const isEl = (n) => n && !n.text;

// The element children that count for paths.
export function kids(node) {
  return node.children.filter((c) => isEl(c) && !SKIP.has(c.tag));
}

// <body>, or where a browser would put the body's elements when the file has no <body>.
export function bodyOf(root) {
  const find = (n) => {
    for (const c of n.children) {
      if (!isEl(c)) continue;
      if (c.tag === "body") return c;
      if (c.tag === "html") { const b = find(c); if (b) return b; }
    }
    return null;
  };
  const body = find(root);
  if (body) return body;
  const html = root.children.find((c) => isEl(c) && c.tag === "html");
  return html || root;
}

export function nodeAt(root, path) {
  let n = bodyOf(root);
  for (const i of path) {
    const k = kids(n);
    if (!Number.isInteger(i) || i < 0 || i >= k.length) return null;
    n = k[i];
  }
  return n;
}

export function pathOf(node) {
  const out = [];
  let n = node;
  while (n.parent && n.tag !== "body") {
    const i = kids(n.parent).indexOf(n);
    if (i < 0) return null;
    out.unshift(i);
    n = n.parent;
    if (n.tag === "#root" || n.tag === "html") break;
  }
  return out;
}

export const attrOf = (node, name) => node.attrs.find((a) => a.name === name)?.value ?? null;

// The words in an element, spaces collapsed.
export function textOf(node, s = rootText(node)) {
  let out = "";
  const walk = (n) => {
    for (const c of n.children) {
      if (c.text) { if (!c.raw) out += decode(s.slice(c.start, c.end)); }
      else if (c.tag === "br") out += BR;
      else if (!SKIP.has(c.tag) && c.tag !== "svg") walk(c);
    }
  };
  walk(node);
  return out.replace(/[ \t\r\n\f]+/g, " ").replace(BR_RE, "\n").trim();
}
// The same as a name: in one line, with a space between parts that aren't letters in a line (cells, paragraphs).
const INLINE = new Set(["a", "abbr", "b", "bdi", "bdo", "cite", "code", "em", "font", "i", "kbd", "mark", "q", "s", "samp", "small", "span", "strike", "strong", "sub", "sup", "time", "u", "var"]);
export function nameWords(node, s = rootText(node)) {
  const walk = (n) => n.children.map((c) => (c.text ? (c.raw ? "" : decode(s.slice(c.start, c.end))) : c.tag === "br" ? " "
    : SKIP.has(c.tag) || c.tag === "svg" ? "" : INLINE.has(c.tag) ? walk(c) : ` ${walk(c)} `)).join("");
  return walk(node).replace(/\s+/g, " ").trim();
}
const BR = String.fromCharCode(1), BR_RE = new RegExp(" ?" + BR + " ?", "g");
function rootText(n) { while (n.parent) n = n.parent; return n.text || ""; }

// No element inside but line breaks: its words can be typed over.
export const isLeaf = (node) => !node.children.some((c) => isEl(c) && c.tag !== "br");
// Words with marks in them (<h1>Fresh <em>bread</em></h1>): nothing inside but inline elements and line breaks.
export const isInline = (node) => node.children.every((c) => !isEl(c) || c.tag === "br" || (INLINE.has(c.tag) && isInline(c)));
// Words with their marks, as typed in the page (dc-shim.js inlineHtml): only inline elements and line breaks, no
// handlers, no script addresses. -> the HTML, or a ChangeError.
function inlineHtml(html) {
  const bad = (n) => n.children.some((c) => isEl(c) && (!(c.tag === "br" || INLINE.has(c.tag)) || c.attrs.some((a) => /^on/i.test(a.name) || (a.hasValue && badUrl(a.name, decode(a.value)))) || bad(c)));
  if (bad(parse(String(html)))) throw new ChangeError("words with marks take only inline elements (em, strong, a, span...)");
  return String(html);
}

// ---------- styles

// "a: b; c: d" -> [["a", "b"], ["c", "d"]], semicolons inside brackets and quotes kept.
export function parseStyle(text) {
  const out = [];
  let cur = "", depth = 0, q = "";
  const push = () => {
    const k = cur.indexOf(":");
    if (k > 0) {
      const p = cur.slice(0, k).trim().toLowerCase(), v = cur.slice(k + 1).trim();
      if (p && v) out.push([p, v]);
    }
    cur = "";
  };
  for (const ch of String(text || "")) {
    if (q) { if (ch === q) q = ""; cur += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === ";" && !depth) { push(); continue; }
    cur += ch;
  }
  push();
  return out;
}
export const styleText = (decls) => decls.map(([p, v]) => `${p}: ${v}`).join("; ");
export const styleOf = (node) => parseStyle(attrOf(node, "style") || "");

// Set or remove declarations, keeping the order of the others; a new one goes at the end.
export function patchStyle(decls, patch) {
  const out = decls.map((d) => [...d]);
  for (const [p0, v] of Object.entries(patch)) {
    const p = p0.toLowerCase();
    const i = out.findIndex((d) => d[0] === p);
    if (v == null || v === "") { if (i >= 0) out.splice(i, 1); }
    else if (i >= 0) out[i][1] = String(v);
    else out.push([p, String(v)]);
  }
  return out;
}

// ---------- changes

function splice(s, a, b, ins) { return s.slice(0, a) + ins + s.slice(b); }

// The text with one attribute of node set (or removed with null).
function withAttr(s, node, name, value) {
  const a = node.attrs.find((x) => x.name === name);
  if (value == null) {
    if (!a) return s;
    let from = a.start;
    while (from > 0 && /\s/.test(s[from - 1])) from--;
    return splice(s, from, a.end, "");
  }
  const html = `${name}="${escAttr(value)}"`;
  if (a) return splice(s, a.start, a.end, html);
  return splice(s, node.attrsEnd, node.attrsEnd, " " + html);
}

function target(root, change) {
  if (!Array.isArray(change.path)) throw new ChangeError("no path");
  const node = nodeAt(root, change.path);
  if (!node) throw new ChangeError("that element isn't there any more");
  if (change.tag && node.tag !== String(change.tag).toLowerCase()) throw new ChangeError("that element isn't there any more");
  return node;
}

// An address that may not be set: a link to anything but the web, mail, a phone or a page, or any other address that
// runs script.
export function badUrl(name, value) {
  const n = String(name).toLowerCase(), v = String(value);
  if (n === "href" || n === "xlink:href") return !!v.trim() && !safeHref(v);
  return (n === "src" || n === "action" || n === "formaction" || n === "data") && runsScript(v);
}

// One change to one element; the rest of the text is left as it was.
export function applyChange(s, change) {
  let root = parse(s);
  let node = target(root, change);
  // Text first (it does not move the start tag), then attributes from the end of the tag backwards.
  if (change.html != null) {
    if (!isInline(node)) throw new ChangeError("that element holds other elements; change their words instead");
    if (VOID.has(node.tag) || node.innerEnd == null) throw new ChangeError("that element holds no words");
    s = splice(s, node.openEnd, node.innerEnd, inlineHtml(change.html));
    root = parse(s);
    node = target(root, change);
  } else if (change.text != null) {
    if (!isLeaf(node)) throw new ChangeError("that element holds other elements; change their words instead");
    if (VOID.has(node.tag) || node.innerEnd == null) throw new ChangeError("that element holds no words");
    const words = escText(change.text).replace(/\n/g, "<br>");
    s = splice(s, node.openEnd, node.innerEnd, words);
    root = parse(s);
    node = target(root, change);
  }
  const attrs = { ...(change.attrs || {}) };
  if (change.css != null) attrs.style = String(change.css).trim() ? styleText(parseStyle(change.css)) : null;
  else if (change.style) {
    const next = patchStyle(styleOf(node), change.style);
    attrs.style = next.length ? styleText(next) : null;
  }
  // Attributes later in the tag first, so the earlier offsets hold.
  const names = Object.keys(attrs).sort((a, b) => (posOf(node, b) - posOf(node, a)));
  for (const name of names) {
    if (!/^[a-z_:][a-z0-9_.:-]*$/i.test(name) || /^on/i.test(name)) throw new ChangeError(`can't set ${name}`);
    if (attrs[name] != null && badUrl(name, attrs[name])) throw new ChangeError(`${name} must be a web address or a page, not a script`);
    s = withAttr(s, node, name, attrs[name]);
  }
  return s;
}
const posOf = (node, name) => node.attrs.find((a) => a.name === name)?.start ?? Infinity;

export function inverseChange(s, change) {
  const node = target(parse(s), change);
  const inv = { path: change.path, tag: node.tag };
  if (change.html != null) inv.html = node.innerEnd == null ? "" : s.slice(node.openEnd, node.innerEnd);
  else if (change.text != null) inv.text = textOf(node, s);
  if (change.css != null) inv.css = attrOf(node, "style") || "";
  else if (change.style) {
    const cur = Object.fromEntries(styleOf(node));
    inv.style = Object.fromEntries(Object.keys(change.style).map((p) => [p.toLowerCase(), cur[p.toLowerCase()] ?? null]));
  }
  if (change.attrs) inv.attrs = Object.fromEntries(Object.keys(change.attrs).map((n) => [n, attrOf(node, n)]));
  return inv;
}

// ---------- edits to the tree

// The whitespace right before position `at` (back to the last thing that is not whitespace).
function wsBefore(s, at) {
  let i = at;
  while (i > 0 && /[ \t\r\n]/.test(s[i - 1])) i--;
  return s.slice(i, at);
}

function parentAt(root, path) {
  const p = path.length ? nodeAt(root, path) : bodyOf(root);
  if (!p) throw new ChangeError("that element isn't there any more");
  if (VOID.has(p.tag) || RAW.has(p.tag)) throw new ChangeError(`a <${p.tag}> holds no elements`);
  return p;
}

// The number of elements a fragment of HTML makes (the ones that count for paths).
export function countElements(html) {
  return kids(parse(String(html))).length;
}

export function outerOf(s, path) {
  const n = nodeAt(parse(s), path);
  if (!n) throw new ChangeError("that element isn't there any more");
  return s.slice(n.start, n.end);
}

// The inner text of an element, as the file has it.
export function innerOf(s, path) {
  const n = nodeAt(parse(s), path);
  if (!n) throw new ChangeError("that element isn't there any more");
  return s.slice(n.openEnd, n.innerEnd ?? n.end);
}

function insertAt(s, root, parentPath, index, html, lead) {
  const p = parentAt(root, parentPath);
  const k = kids(p);
  const i = index == null || index > k.length ? k.length : Math.max(0, index);
  let at, ws;
  if (i < k.length) {
    ws = wsBefore(s, k[i].start);
    at = k[i].start - ws.length;
    if (at < p.openEnd) { at = p.openEnd; ws = ""; }
  } else {
    const end = p.innerEnd ?? p.end;
    const trail = wsBefore(s, end);
    at = Math.max(p.openEnd, end - trail.length);
    ws = k.length ? wsBefore(s, k[k.length - 1].start) : "";
  }
  const pre = lead ?? (/\n/.test(ws) ? ws : "");
  const out = splice(s, at, at, pre + html);
  return { text: out, path: parentPath.concat(i), n: countElements(html), lead: pre };
}

// What an undo or a redo expects to find before it writes: the values a change set (was), or what the elements
// an edit to the tree takes are (expect: each one's tag, attributes, style and words). The file may have changed
// since (an agent, another tab): found something else there, it is refused, so it never writes over or removes a
// neighbour that moved into place. Compared as values, not bytes: an undo of a change gives the same values back
// written its own way (style spacing, entities, line breaks).
const GONE = "that element isn't there any more";
const words = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
const styleSig = (css) => parseStyle(css || "").map(([p, v]) => p + ":" + v).sort().join(";");
// The element and everything in it (a picture in a figure counts), so a look-alike neighbour isn't taken for it.
function shapeOf(k) {
  const attrs = k.attrs.filter((a) => a.name !== "style").map((a) => a.name + "=" + (a.value ?? "")).sort().join(",");
  return k.tag + "|" + attrs + "|" + styleSig(attrOf(k, "style")) + "[" + kids(k).map(shapeOf).join(",") + "]";
}
const sigOf = (s, k) => shapeOf(k) + "|" + words(textOf(k, s));
function spanAt(s, path, count = 1) {
  if (!Array.isArray(path) || !path.length) return null;
  const p = path.length > 1 ? nodeAt(parse(s), path.slice(0, -1)) : bodyOf(parse(s));
  const k = p ? kids(p) : [], i = path[path.length - 1], n = Math.max(1, Number(count) || 1);
  if (!Number.isInteger(i) || i < 0 || i + n > k.length) return null;
  return k.slice(i, i + n).map((x) => sigOf(s, x)).join("\n");
}
function valuesOf(s, e) {
  const v = inverseChange(s, e);
  delete v.path; delete v.tag;
  return v;
}
function norm(v) {
  const o = { ...v };
  if (o.text != null) o.text = words(o.text);
  if (o.html != null) o.html = String(o.html).replace(/\s+/g, " ").trim();
  if (o.css != null) o.css = styleSig(o.css);
  return JSON.stringify(o);
}
function check(s, e) {
  if (e.was && norm(valuesOf(s, { path: e.path, tag: e.tag, ...e.was })) !== norm(e.was)) throw new ChangeError(GONE);
  if (e.expect != null && e.op !== "insert" && spanAt(s, e.path, e.op === "replace" ? e.count : 1) !== e.expect) throw new ChangeError(GONE);
}

// The one element with this tag and these words, when the file changed and it is no longer at the path it had
// (an agent put something before it). null when there is none, or more than one. tag null: of any kind (an agent
// made the button a link), the innermost one, since a box round it alone has the same words.
export function findByWords(s, tag, words) {
  const found = [];
  const walk = (n) => {
    for (const k of kids(n)) {
      if ((tag == null || k.tag === tag) && textOf(k, s) === words) found.push(k);
      if (tag != null && found.length > 1) return;
      walk(k);
    }
  };
  walk(bodyOf(parse(s)));
  const inside = (n, a) => { for (let p = n.parent; p; p = p.parent) if (p === a) return true; return false; };
  const at = tag == null ? found.filter((k) => !found.some((o) => o !== k && inside(o, k))) : found;
  return at.length === 1 ? pathOf(at[0]) : null;
}

// One edit: {text, inverse, path, checked}. The inverse expects what this edit leaves; checked is this edit
// expecting what it found (for a redo).
export function applyEdit(s, e) {
  if (!e || typeof e !== "object") throw new ChangeError("an edit is an object");
  check(s, e);
  const r = applyEditNow(s, e);
  const { was, expect, ...plain } = e;
  if (!e.op) {
    r.inverse.was = valuesOf(r.text, e);
    r.checked = { ...plain, was: valuesOf(s, e) };
    return r;
  }
  const inv = r.inverse;
  if (inv.op === "replace") inv.expect = spanAt(r.text, inv.path, inv.count);
  else if (inv.op === "move") inv.expect = spanAt(r.text, inv.path);
  if (inv.expect == null) delete inv.expect;
  const found = e.op === "remove" || e.op === "move" ? spanAt(s, e.path) : e.op === "replace" ? spanAt(s, e.path, e.count) : null;
  r.checked = found == null ? plain : { ...plain, expect: found };
  return r;
}

function applyEditNow(s, e) {
  if (!e.op) {
    const inverse = inverseChange(s, e);
    return { text: applyChange(s, e), inverse, path: e.path };
  }
  const root = parse(s);
  switch (e.op) {
    case "insert": {
      if (!Array.isArray(e.parent)) throw new ChangeError("insert needs a parent path");
      const html = String(e.html ?? "");
      if (!countElements(html)) throw new ChangeError("nothing to put in");
      const r = insertAt(s, root, e.parent, e.index, html, e.lead);
      return { text: r.text, path: r.path, inverse: { op: "replace", path: r.path, html: "", count: r.n, lead: r.lead } };
    }
    case "remove": {
      const n = target(root, e);
      if (n.tag === "body" || n.tag === "html") throw new ChangeError("the board itself can't be removed");
      const ws = wsBefore(s, n.start);
      const from = Math.max(n.parent ? n.parent.openEnd : 0, n.start - ws.length);
      const lead = s.slice(from, n.start);
      const out = splice(s, from, n.end, "");
      return { text: out, path: e.path, inverse: { op: "insert", parent: e.path.slice(0, -1), index: e.path[e.path.length - 1], html: s.slice(n.start, n.end), lead } };
    }
    case "move": {
      const n = target(root, e);
      const parent = e.path.slice(0, -1), from = e.path[e.path.length - 1];
      const count = kids(n.parent).length;
      const to = Math.max(0, Math.min(count - 1, Number(e.index) | 0));
      if (to === from) return { text: s, path: e.path, inverse: { op: "move", path: e.path, index: from } };
      const rm = applyEdit(s, { op: "remove", path: e.path });
      const ins = insertAt(rm.text, parse(rm.text), parent, to, s.slice(n.start, n.end), rm.inverse.lead);
      return { text: ins.text, path: ins.path, inverse: { op: "move", path: ins.path, index: from } };
    }
    case "replace": {
      if (!Array.isArray(e.path) || !e.path.length) throw new ChangeError("replace needs a path");
      const parent = parentAt(root, e.path.slice(0, -1));
      const k = kids(parent), i = e.path[e.path.length - 1], count = Math.max(1, Number(e.count) || 1);
      if (!Number.isInteger(i) || i < 0 || i + count > k.length) throw new ChangeError("that element isn't there any more");
      if (e.tag && k[i].tag !== String(e.tag).toLowerCase()) throw new ChangeError("that element isn't there any more");
      const html = String(e.html ?? "");
      let from = k[i].start;
      const to = k[i + count - 1].end;
      let lead = "";
      if (!html) {          // nothing in its place: the whitespace before it goes too
        const ws = wsBefore(s, from);
        lead = ws;
        from = Math.max(parent.openEnd, from - ws.length);
      } else if (e.lead != null) {
        lead = wsBefore(s, from);
        from -= lead.length;
      }
      const old = s.slice(k[i].start, to);
      const ins = html ? (e.lead != null ? e.lead : "") + html : "";
      const out = splice(s, from, to, ins);
      const n = countElements(html);
      const inverse = n
        ? { op: "replace", path: e.path, html: old, count: n, ...(e.lead != null ? { lead } : {}) }
        : { op: "insert", parent: e.path.slice(0, -1), index: i, html: old, lead };
      return { text: out, path: e.path, inverse };
    }
    default: throw new ChangeError(`unknown edit ${e.op}`);
  }
}

// Edits in order, all or none: {text, inverse (to undo them, in order), paths}.
export function applyEdits(s, edits) {
  const list = Array.isArray(edits) ? edits : [edits];
  const inv = [], paths = [], checked = [];
  for (const e of list) {
    const r = applyEdit(s, e);
    s = r.text;
    inv.unshift(r.inverse);
    paths.push(r.path);
    checked.push(r.checked);
  }
  return { text: s, inverse: inv, paths, checked };
}

// ---------- names in the layer list

const IMAGE = new Set(["img", "svg", "picture", "video", "canvas", "iframe", "object"]);
const TEXTY = new Set(["p", "span", "label", "small", "strong", "em", "b", "i", "u", "s", "code", "pre", "blockquote", "figcaption", "cite", "q", "time", "mark", "sup", "sub", "abbr", "dt", "dd", "td", "th", "caption", "legend"]);

const TABLE = { table: "Table", thead: "Rows", tbody: "Rows", tfoot: "Rows", tr: "Row", td: "Cell", th: "Cell" };

// n: {tag, display?, dir?, kids (element children), text (has words), attrs?: {type, role}}
export function roleOf(n) {
  const tag = n.tag;
  const type = (n.attrs?.type || "").toLowerCase();
  if (/^h[1-6]$/.test(tag)) return "Heading";
  if (tag === "a") return "Link";
  if (tag === "button" || n.attrs?.role === "button" || (tag === "input" && ["button", "submit", "reset"].includes(type))) return "Button";
  if (tag === "input" || tag === "textarea" || tag === "select") return "Input";
  if (IMAGE.has(tag)) return "Image";
  if (tag === "ul" || tag === "ol") return "List";
  if (Object.hasOwn(TABLE, tag)) return TABLE[tag];
  // A slide's placeholder (viewer/slide-layouts.js): words go in it, empty or not; its empty picture is a picture.
  if (n.attrs?.img || n.attrs?.["data-oa-image"] != null) return "Image";
  if ((n.attrs?.ph || n.attrs?.["data-oa-placeholder"] != null) && !n.kids) return "Text";
  if (n.attrs?.shape || n.attrs?.["data-oa-shape"] != null) return n.text ? "Text" : "Shape";
  const disp = n.display || "";
  if (n.kids) {
    if (/flex/.test(disp)) return /column/.test(n.dir || "") ? "Column" : "Row";
    if (/grid/.test(disp)) return "Frame";
    if (TEXTY.has(tag) && n.text) return "Text";
    return "Column";
  }
  if (n.text) return "Text";
  return "Frame";
}

export function layerName(role, words) {
  const w = String(words || "").replace(/\s+/g, " ").trim();
  if (!w) return role;
  return `${role} “${w.length > 28 ? w.slice(0, 27) + "…" : w}”`;
}

// The display and flex direction a style attribute sets (for elements without a live frame).
export function layoutOf(decls) {
  const m = Object.fromEntries(decls);
  return { display: m.display || "", dir: m["flex-direction"] || "" };
}

// ---------- hashes

// FNV-1a and djb2 over the characters, 16 hex digits: the same in the page and in Node.
export function textHash(text) {
  let s = String(text ?? "");
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a ^= c; a = Math.imul(a, 0x01000193) >>> 0;
    b = (Math.imul(b, 33) + c) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

// Whether a board's message really comes from that board's frame: another board, or a window that opened this page,
// can write any name in it, and what it says is saved. A frame taken away as its last words arrive has no window any
// more: those are kept only for the board being typed in.
export function saidByBoard(ev, board, frame, typingIn = null) {
  if (typeof board !== "string" || !board) return false;
  return ev.source ? ev.source === frame : board === typingIn;
}

// The words of a board file, element by element: [{src: path, words}] for each element with words of its own.
export function boardWords(text) {
  const root = parse(text);
  const out = [];
  const walk = (n, path) => {
    kids(n).forEach((k, i) => {
      const p = path.concat(i);
      if (k.tag === "svg") return;
      let own = "";
      for (const c of k.children) if (c.text && !c.raw) own += decode(text.slice(c.start, c.end));
      own = own.replace(/\s+/g, " ").trim();
      if (own) out.push({ src: p, words: isLeaf(k) ? textOf(k, text) : own, tag: k.tag });
      walk(k, p);
    });
  };
  walk(bodyOf(root), []);
  return out;
}

// Two changes made from the same text, in different places, as one; null when they touch.
export function bothChanges(from, a, b) {
  const part = (t) => {
    let i = 0, j = 0;
    while (i < from.length && i < t.length && from[i] === t[i]) i++;
    while (j < from.length - i && j < t.length - i && from[from.length - 1 - j] === t[t.length - 1 - j]) j++;
    return { at: i, end: from.length - j, put: t.slice(i, t.length - j) };
  };
  const [x, y] = [part(a), part(b)].sort((p, q) => p.at - q.at || p.end - q.end);
  return x.end < y.at ? from.slice(0, x.at) + x.put + from.slice(x.end, y.at) + y.put + from.slice(y.end) : null;
}
