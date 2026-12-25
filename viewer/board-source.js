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

export class ChangeError extends Error {}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes", "noscript"]);
export const SKIP = new Set(["helmet", "script", "style", "link", "meta", "template", "noscript", "title", "base", "head"]);
const CLOSES_P = new Set(["address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset", "figcaption", "figure",
  "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "main", "menu", "nav", "ol", "p", "pre", "section", "table", "ul"]);

// ---------- parsing: a forgiving tokenizer that keeps where each element starts and ends in the text

const DEEP = 512;      // elements in each other at most, as in a browser: one further in stands beside what is in the last one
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
  let i = 0, over = 0;      // over: those further in that are open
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
      if (stack.length <= DEEP) over = 0; else if (over) { over--; i = after; continue; }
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
    if (stack.length > DEEP) { over++; node.innerEnd = j; node.end = j; continue; }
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

// The names HTML has for signs, as agents write them (&mdash; &rarr; &copy;): HTML 4's all, and the usual ones of later.
const NAMED = Object.create(null);
"nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml"
  .split(" ").forEach((n, i) => { NAMED[n] = 160 + i; });
"Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho - Sigma Tau Upsilon Phi Chi Psi Omega".split(" ").forEach((n, i) => { if (n !== "-") NAMED[n] = 913 + i; });
"alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigmaf sigma tau upsilon phi chi psi omega".split(" ").forEach((n, i) => { NAMED[n] = 945 + i; });
Object.assign(NAMED, {
  amp: 38, lt: 60, gt: 62, quot: 34, apos: 39, excl: 33, num: 35, dollar: 36, percnt: 37, lpar: 40, rpar: 41, ast: 42, plus: 43, comma: 44, period: 46, sol: 47, colon: 58, semi: 59, equals: 61, quest: 63, commat: 64,
  lbrack: 91, lsqb: 91, bsol: 92, rbrack: 93, rsqb: 93, lowbar: 95, grave: 96, lbrace: 123, lcub: 123, vert: 124, rbrace: 125, rcub: 125, half: 189, OElig: 338, oelig: 339, Scaron: 352, scaron: 353, Yuml: 376, fnof: 402, circ: 710, tilde: 732,
  ensp: 8194, emsp: 8195, numsp: 8199, puncsp: 8200, thinsp: 8201, hairsp: 8202, zwnj: 8204, zwj: 8205, lrm: 8206, rlm: 8207, hyphen: 8208, ndash: 8211, mdash: 8212, horbar: 8213, lsquo: 8216, rsquo: 8217, sbquo: 8218, ldquo: 8220, rdquo: 8221, bdquo: 8222,
  dagger: 8224, Dagger: 8225, bull: 8226, bullet: 8226, hellip: 8230, permil: 8240, prime: 8242, Prime: 8243, lsaquo: 8249, rsaquo: 8250, oline: 8254, frasl: 8260, euro: 8364, image: 8465, ell: 8467, numero: 8470, weierp: 8472, real: 8476, trade: 8482, alefsym: 8501,
  frac13: 8531, frac23: 8532, frac15: 8533, frac18: 8539, frac38: 8540, frac58: 8541, frac78: 8542, larr: 8592, uarr: 8593, rarr: 8594, darr: 8595, harr: 8596, varr: 8597, nwarr: 8598, nearr: 8599, searr: 8600, swarr: 8601, crarr: 8629,
  lArr: 8656, uArr: 8657, rArr: 8658, dArr: 8659, hArr: 8660, forall: 8704, part: 8706, exist: 8707, empty: 8709, nabla: 8711, isin: 8712, notin: 8713, ni: 8715, prod: 8719, sum: 8721, minus: 8722, lowast: 8727, radic: 8730, prop: 8733, infin: 8734, ang: 8736,
  and: 8743, or: 8744, cap: 8745, cup: 8746, int: 8747, there4: 8756, sim: 8764, cong: 8773, asymp: 8776, approx: 8776, ne: 8800, equiv: 8801, le: 8804, ge: 8805, sub: 8834, sup: 8835, nsub: 8836, sube: 8838, supe: 8839, oplus: 8853, otimes: 8855, perp: 8869, sdot: 8901, vellip: 8942,
  lceil: 8968, rceil: 8969, lfloor: 8970, rfloor: 8971, lang: 10216, rang: 10217, squ: 9633, square: 9633, starf: 9733, bigstar: 9733, star: 9734, phone: 9742, female: 9792, male: 9794, loz: 9674, spades: 9824, clubs: 9827, hearts: 9829, diams: 9830, sung: 9834, check: 10003, checkmark: 10003, cross: 10007,
});
export function decode(v) {
  return String(v).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+[0-9]*);/gi, (m, e) => {
    const n = e[0] !== "#" ? NAMED[e] ?? NAMED[e.toLowerCase()] : /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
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

// Set or remove declarations, keeping the order of the others; a new one goes at the end. Of one that is there twice
// (height:100vh;height:100dvh) the last counts: that one is set, and none stays when it is removed.
export function patchStyle(decls, patch) {
  let out = decls.map((d) => [...d]);
  for (const [p0, v] of Object.entries(patch)) {
    const p = p0.toLowerCase();
    const i = out.findLastIndex((d) => d[0] === p);
    if (v == null || v === "") out = out.filter((d) => d[0] !== p);
    else if (i >= 0) out[i][1] = String(v);
    else out.push([p, String(v)]);
  }
  return out;
}

// A style attribute's source with new values for properties it has, and the rest of it as it is written. Of one that is
// there twice, the last, as patchStyle.
export function restyled(source, patch) {
  const last = new Map();        // property -> [from, to] of its value in source
  let from = 0, colon = -1, depth = 0, q = "";
  const end = (at) => {
    if (colon > from) {
      const p = decode(source.slice(from, colon)).trim().toLowerCase(), raw = source.slice(colon + 1, at), v = raw.trim();
      if (p && v) { const a = colon + 1 + raw.indexOf(v); last.set(p, [a, a + v.length]); }
    }
    from = at + 1; colon = -1;
  };
  const sign = /&(?:#x?[0-9a-f]+|[a-z]+[0-9]*);|[^]/gi;
  for (let m; (m = sign.exec(source));) {
    const ch = decode(m[0]);
    if (q) { if (ch === q) q = ""; continue; }
    if (ch === '"' || ch === "'") { q = ch; continue; }
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === ":" && colon < 0) colon = m.index;
    if (ch === ";" && !depth) { end(m.index); from = m.index + m[0].length; }
  }
  end(source.length);
  const puts = Object.entries(patch).map(([p, v]) => [last.get(p.toLowerCase()), v]).filter(([at]) => at).sort((x, y) => y[0][0] - x[0][0]);
  for (const [[a, b], v] of puts) source = source.slice(0, a) + escAttr(v) + source.slice(b);
  return source;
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
  return isObj(change.raw) ? asItWas(s, change) : s;
}
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// An undo gives the file back byte for byte, not only the same values written our way (style="a:b" stays without its
// spaces, &mdash; stays a name, words stay on the lines they were on): an earlier step, or an agent's hash of the file,
// must find it as it was. raw: {tag: the element's start tag, inner: what was in it}, as the file had them; each goes in
// only where it says what is there now, so it never brings back what someone changed since.
const rawOf = (s, node, e) => ({ tag: s.slice(node.start, node.openEnd), ...(e.text != null && node.innerEnd != null ? { inner: s.slice(node.openEnd, node.innerEnd) } : {}) });
const attrsSig = (n) => n.attrs.map((a) => `${a.name}=${a.name === "style" ? styleSig(a.value) : a.value}`).filter((a) => a !== "style=").sort().join("\n");
function asItWas(s, change) {
  const { tag, inner } = change.raw;
  let node = target(parse(s), change);
  if (typeof inner === "string" && change.text != null) {
    const was = parse(`<div>${inner}</div>`).children;
    if (was.length === 1 && isLeaf(was[0]) && textOf(was[0]) === textOf(node, s)) { s = splice(s, node.openEnd, node.innerEnd, inner); node = target(parse(s), change); }
  }
  if (typeof tag === "string") {
    const was = parse(tag).children;
    if (was.length === 1 && was[0].tag === node.tag && was[0].openEnd === tag.length && attrsSig(was[0]) === attrsSig(node)) s = splice(s, node.start, node.openEnd, tag);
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

// The words between an element and the next one (or its parent's end), when there are any: an icon taken out of
// <button><svg/> Save</button> goes back in front of its word.
function restOf(s, n) {
  const k = kids(n.parent), next = k[k.indexOf(n) + 1], rest = s.slice(n.end, next ? next.start : n.parent.innerEnd ?? n.parent.end);
  return rest.trim() ? { rest } : {};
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

// rest: the words that came right after it where it was taken out (an undo's): it goes back in front of them.
function insertAt(s, root, parentPath, index, html, lead, rest) {
  const p = parentAt(root, parentPath);
  const k = kids(p);
  const i = index == null || index > k.length ? k.length : Math.max(0, index);
  const end = i < k.length ? k[i].start : p.innerEnd ?? p.end;
  let at, ws;
  if (typeof rest === "string" && rest && s.slice(i ? k[i - 1].end : p.openEnd, end).endsWith(rest)) {
    at = end - rest.length;
    ws = lead ?? "";
  } else if (i < k.length) {
    ws = wsBefore(s, k[i].start);
    at = k[i].start - ws.length;
    if (at < p.openEnd) { at = p.openEnd; ws = ""; }
  } else {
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
const styleSig = (css) => [...new Map(parseStyle(css || ""))].map(([p, v]) => p + ":" + v).sort().join(";");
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
    const inverse = { ...inverseChange(s, e), raw: rawOf(s, target(parse(s), e), e) };
    return { text: applyChange(s, e), inverse, path: e.path };
  }
  const root = parse(s);
  switch (e.op) {
    case "insert": {
      if (!Array.isArray(e.parent)) throw new ChangeError("insert needs a parent path");
      const html = String(e.html ?? "");
      if (!countElements(html)) throw new ChangeError("nothing to put in");
      const r = insertAt(s, root, e.parent, e.index, html, e.lead, e.rest);
      return { text: r.text, path: r.path, inverse: { op: "replace", path: r.path, html: "", count: r.n, lead: r.lead } };
    }
    case "remove": {
      const n = target(root, e);
      if (n.tag === "body" || n.tag === "html") throw new ChangeError("the board itself can't be removed");
      const ws = wsBefore(s, n.start);
      const from = Math.max(n.parent ? n.parent.openEnd : 0, n.start - ws.length);
      const lead = s.slice(from, n.start);
      const out = splice(s, from, n.end, "");
      return { text: out, path: e.path, inverse: { op: "insert", parent: e.path.slice(0, -1), index: e.path[e.path.length - 1], html: s.slice(n.start, n.end), lead, ...restOf(s, n) } };
    }
    case "move": {
      const n = target(root, e);
      const parent = e.path.slice(0, -1), from = e.path[e.path.length - 1];
      const count = kids(n.parent).length;
      const to = Math.max(0, Math.min(count - 1, Number(e.index) | 0));
      if (to === from) return { text: s, path: e.path, inverse: { op: "move", path: e.path, index: from } };
      const rm = applyEdit(s, { op: "remove", path: e.path });
      const ins = insertAt(rm.text, parse(rm.text), parent, to, s.slice(n.start, n.end), e.lead ?? rm.inverse.lead, e.rest);
      return { text: ins.text, path: ins.path, inverse: { op: "move", path: ins.path, index: from, lead: rm.inverse.lead, ...restOf(s, n) } };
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
        : { op: "insert", parent: e.path.slice(0, -1), index: i, html: old, lead, ...restOf(s, k[i + count - 1]) };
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

// Words typed in elements (edits, made on from), html with them in, and now: the same text with a write of the page's
// own that is still on its way. All of it as one, also when those words, or the first of them, are in that write
// already; null when an element isn't in its place there.
export function typedOnTop({ from, edits }, now, html) {
  const both = bothChanges(from, now, html);
  if (both != null) return both;
  try { return edits.every((e) => samePlace(from, now, e.path)) ? applyEdits(now, edits).text : null; } catch { return null; }
}
// Whether path leads to the same element in both texts: as many beside it all the way down, and one of its kind.
export function samePlace(from, now, path) {
  const [a, b] = [parse(from), parse(now)], many = (n, i) => { const p = nodeAt(n, path.slice(0, i)); return p ? kids(p).length : -1; };
  return path.every((_, i) => many(a, i) === many(b, i)) && nodeAt(a, path)?.tag === nodeAt(b, path)?.tag;
}
