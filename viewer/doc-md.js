// OpenRender docs: Markdown to blocks and back. One module for the page, the server and the tests; no DOM.
//
// A doc tab is Markdown: CommonMark plus GitHub's task lists and tables, and a few small extensions:
//   > [!note] text                       a callout (note, tip, important, warning, caution)
//   <details><summary>S</summary> … </details>   a toggle; the blocks inside are its children
//   [^1] and [^1]: text                  a footnote and its text
//   [[toc]]                              a table of contents; [[toc: 2]] one that stops at ## headings
//   <!-- pagebreak -->                   a new page starts here in print, PDF and Word (PAGE_BREAK: what else is read as one)
//   [[pending: what comes here]]         a part still to come, on a line of its own (viewer/doc-pending.js); no export has it
//   @2026-12-10                          a date
//   [[select: A | B | *C]]               a dropdown; * marks the choice
//   ![alt](assets/x.png)                 an image; ![video](assets/x.mp4) a video; in the middle of a line, a picture there
//   [words]{color=#c0392b bg=#fff3b0 font="Georgia" size=14}   colour, highlight, font and size of some words
//   ```chart and ```mermaid               a chart from a small table, and a diagram (doc-art.js says what is in them)
//   a block's last line ending in {align=center spacing=1.5 indent=1}; a table's line after it {header=off borders=rows width=full}
//
// parseDoc(md) -> blocks, serializeDoc(blocks) -> md. A block:
//   {type, indent, inl: runs, attrs: {align?, spacing?}, raw?}   type: p h1..h6 bullet number check toggle quote callout
//   code {lang, text}  chart {text}  diagram {text}  divider {page?: a new page starts here}
//   table {rows: [[runs]], aligns, header, borders, width}  image {src, alt, video}  toc {depth?}
//   pending {intent}  footnote {fid, inl}; check has checked, toggle has open, callout has kind.
// Kept for the file only: info (the words after a code's language), front
// (code that is the settings at the top of a file), own (a callout's kind alone on its line), more (an <img>'s other
// attributes), pad (a block in a list item: the column its item's words start at), start (a list's first number).
// A run is {text, b?, i?, u?, s?, code?, link?, tip?, color?, bg?, font?, size?} or an atom, one character long:
// {atom: "fn", id}, {atom: "date", value}, {atom: "select", options, selected}, an equation in the line {atom: "math",
// tex, two?} ($…$, two: $$…$$) or a picture in the line, {atom: "img", src, alt, title?, dim?}. An atom carries the marks and the link around it too. tip is the words a link shows on
// hover, title a picture's own.
// A run with md: true holds words exactly as they were written: Markdown or HTML this format has no block or style for
// (an HTML tag, a [reference][link], an unknown &name;, the items of a list in a quote). It shows as those words and is
// written back as them, never escaped, as long as it reads back the same.
// snug is the raw of the block right above when no empty line stood between the two; none is put there while both are as
// they were.
// raw is the block's own Markdown as it was read; it is written back as it was while the block is unchanged, so an
// agent's text keeps its shape. serializeDoc(parseDoc(serializeDoc(x))) === serializeDoc(x).

import { dict } from "./own.js";

export const ATOM = "\uFFFC";
export const TEXT_TYPES = ["p", "h1", "h2", "h3", "h4", "h5", "h6", "bullet", "number", "check", "toggle", "quote", "callout", "footnote"];
export const LIST_TYPES = ["bullet", "number", "check"];
export const CALLOUTS = ["note", "tip", "important", "warning", "caution"];
import { safeHref, runsScript } from "./links.js";
import { artType, isArt, ART_LANG, artWords, artHtml, PAPER_CAP } from "./doc-art.js";

const MARKS = ["b", "i", "s", "u"];
const SPAN = ["color", "bg", "font", "size"];
const RUN_KEYS = ["b", "i", "s", "u", "code", "link", "tip", "ref", "color", "bg", "font", "size", "md"];
// A reference link's definitions ([d]: https://…) while a doc is read: a [text][d], [text][] or [d] whose label has one
// is a link. Its run keeps ref, how it was written ("][d]", "][]" or "]", a line, then the address it meant), so it is
// written back the same while it goes where it went.
let REFS = null;
const refLabel = (s) => s.replace(/\s+/g, " ").trim().toLowerCase();
const LINK_DEF = /^ {0,3}\[((?:[^\]\\]|\\.){1,200})\]:[ \t]*<?([^\s<>]+)>?(?:[ \t]+(?:"([^"]*)"|'([^']*)'|\(([^)]*)\)))?[ \t]*$/;
const BLOCK_ATTRS = ["align", "spacing", "indent", "style"];
// A paragraph's style from Word that the doc shows and gives back: {style=subtitle} or {style=caption}.
export const PARA_STYLES = ["subtitle", "caption"];
const TABLE_SETS = { header: ["on", "off"], borders: ["all", "rows", "none"], width: ["full", "normal"], total: ["on", "off"] }, TABLE_ATTRS = Object.keys(TABLE_SETS);
const PUNCT = /[!-/:-@[-`{-~]/;
const VIDEO = /\.(mp4|webm|mov|m4v|ogv)([?#].*)?$/i;
const PICTURE = /\.(png|jpe?g|jfif|gif|webp|svg|avif|apng|bmp|ico|hei[cf]|tiff?)([?#].*)?$/i;
const namedVideo = (alt) => String(alt || "").trim().toLowerCase() === "video";
// What a file is goes by its ending. ![video](..) says so only for an address that doesn't tell: a picture whose
// description is "video" (uploaded from video.png) stays a picture.
const isVideo = (src, alt) => VIDEO.test(src) || (namedVideo(alt) && !PICTURE.test(src));

// ---------- small helpers

export function hashText(s) {
  // FNV-1a, 52 bits, as 13 hex digits: the same on the page and the server.
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c ^ (h1 >>> 7), 2246822519) >>> 0;
  }
  return (h2 & 0xfffff).toString(16).padStart(5, "0") + h1.toString(16).padStart(8, "0");
}

// (trk: a tracked change on the way out to Word, lib/docx.mjs; words of two never run together)
const sameRun = (a, b) => !a.atom && !b.atom && a.trk === b.trk && RUN_KEYS.every((k) => (a[k] ?? null) === (b[k] ?? null));
export const runMarks = (r) => { const o = {}; for (const k of RUN_KEYS) if (r[k] != null && r[k] !== false) o[k] = r[k]; return o; };

export function pushRun(out, r) {
  if (!r.atom && !r.text) return;
  const last = out[out.length - 1];
  if (last && sameRun(last, r)) last.text += r.text;
  else out.push({ ...r });
}
const unlinked = ({ link, tip, ...r }) => r;
// A link that runs a script (links.js) goes; its words stay. One to another app (slack:, a PROJ:123) stays as written
// and is drawn as plain words.
export function normRuns(runs) {
  const out = [];
  for (const r of runs || []) pushRun(out, r.link != null && runsScript(r.link) ? unlinked(r) : r);
  return out;
}
export const plainRuns = (runs) => (runs || []).map((r) => (r.atom ? ATOM : r.text)).join("");

export function plainOf(b) {
  if (!b) return "";
  if (b.type === "code") return b.text || "";
  if (b.type === "table") return b.rows.map((r) => r.map(plainRuns).join("\t")).join("\n");
  if (b.type === "image") return b.alt || "";
  if (isArt(b)) return artWords(b);
  if (b.inl) return plainRuns(b.inl);
  return "";              // a rule, a contents list, a placeholder: its intent isn't words of the doc
}

export function atomText(r) {
  if (r.atom === "fn") return `[${r.id}]`;
  if (r.atom === "date") return r.value;
  if (r.atom === "select") return r.options[r.selected] ?? r.options[0] ?? "";
  if (r.atom === "img") return r.alt || "";
  if (r.atom === "math") return r.tex || "";
  return "";
}
// Words a person reads: atoms as their words.
export function readText(runs) { return (runs || []).map((r) => (r.atom ? atomText(r) : r.text)).join(""); }

// HTML's named signs a Markdown file uses most; another name stays as written.
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", "#39": "'", copy: "©", reg: "®", trade: "™", mdash: "—", ndash: "–", hellip: "…",
  euro: "€", pound: "£", yen: "¥", cent: "¢", deg: "°", times: "×", divide: "÷", plusmn: "±", minus: "−", middot: "·", bull: "•", sect: "§", para: "¶",
  laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", sbquo: "‚", bdquo: "„", frac12: "½", frac14: "¼", frac34: "¾", sup1: "¹", sup2: "²", sup3: "³",
  micro: "µ", larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔", rArr: "⇒", lArr: "⇐", le: "≤", ge: "≥", ne: "≠", asymp: "≈", infin: "∞", radic: "√", sum: "∑",
  ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", shy: "\u00ad", zwj: "\u200d", zwnj: "\u200c", dagger: "†", Dagger: "‡", permil: "‰", prime: "′", Prime: "″",
  iexcl: "¡", iquest: "¿", ordf: "ª", ordm: "º", not: "¬", szlig: "ß", eacute: "é", egrave: "è", ecirc: "ê", euml: "ë", aacute: "á", agrave: "à", acirc: "â", auml: "ä",
  aring: "å", oacute: "ó", ograve: "ò", ocirc: "ô", ouml: "ö", oslash: "ø", uacute: "ú", ugrave: "ù", ucirc: "û", uuml: "ü", iacute: "í", iuml: "ï", ccedil: "ç", ntilde: "ñ",
  Eacute: "É", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", Aring: "Å", Oslash: "Ø", Ccedil: "Ç", Ntilde: "Ñ", aelig: "æ", AElig: "Æ", check: "✓", hearts: "♥", star: "☆" };
function entity(s, i) {
  const m = /^&(#\d{1,6}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,7});/i.exec(s.slice(i, i + 12));
  if (!m) return null;
  const k = m[1];
  let ch = null;
  if (k[0] === "#") {
    const n = k[1] === "x" || k[1] === "X" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    if (n > 0 && n < 0x110000) ch = String.fromCodePoint(n);
  } else ch = ENT[k] ?? ENT[k.toLowerCase()] ?? null;
  return ch == null ? null : { ch, len: m[0].length };
}

// key=value key="two words" -> {key: value}, only for the keys allowed; null when anything else is there.
function parseAttrs(s, allowed) {
  const out = {};
  const re = /\s*([a-z]+)=(?:"([^"]*)"|([^\s"}]+))\s*/gy;
  let m, at = 0;
  while ((m = re.exec(s))) {
    if (!allowed.includes(m[1])) return null;
    out[m[1]] = m[2] ?? m[3];
    at = re.lastIndex;
  }
  if (at !== s.length || !Object.keys(out).length) return null;
  return out;
}
function attrText(obj, keys) {
  const parts = [];
  for (const k of keys) {
    if (obj[k] == null || obj[k] === "") continue;
    const v = String(obj[k]);
    parts.push(/^[^\s"{}]+$/.test(v) ? `${k}=${v}` : `${k}="${v.replace(/"/g, "'")}"`);
  }
  return parts.join(" ");
}

// ---------- inline: parse

export function parseInline(src) {
  const out = [];
  try { parseSeg(String(src ?? ""), {}, out); } finally { CLOSES.clear(); RUNS.clear(); PARENS.clear(); TAGS.clear(); REACH.clear(); }
  for (const r of out) delete r.bare;
  return settle(out);
}

// The end of a code span that starts at i with n backticks, or -1. In a long text the runs of backticks are found once
// (RUNS): the span ends at the next run of exactly n, so many runs that never close (` `` ``` …) don't each read to the end.
const RUNS = new Map();
function codeEnd(s, i, n) {
  if (s.length < 1024 || s[i + n] === "`") return scanCode(s, i, n);
  let runs = RUNS.get(s);
  if (!runs) {
    if (RUNS.size > 32) RUNS.clear();
    RUNS.set(s, (runs = new Map()));
    for (let j = s.indexOf("`"); j >= 0; j = s.indexOf("`", j)) {
      let k = j;
      while (s[k] === "`") k++;
      if (!runs.has(k - j)) runs.set(k - j, []);
      runs.get(k - j).push(j);
      j = k;
    }
  }
  const at = runs.get(n);
  if (!at) return -1;
  let lo = 0, hi = at.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (at[m] < i + n) lo = m + 1; else hi = m; }
  return lo < at.length ? at[lo] : -1;
}
function scanCode(s, i, n) {
  let j = i + n;
  while (j < s.length) {
    if (s[j] !== "`") { j++; continue; }
    let k = j;
    while (s[k] === "`") k++;
    if (k - j === n) return j;
    j = k;
  }
  return -1;
}

// The index of the </tag> that closes a tag whose words start at from, or -1: not one escaped, in code, or of a tag of
// the same name inside.
// Where the words of each tag end is worked out once (TAGS, for the texts being read now), as with [ (closeBracket): many
// <b> that close late or never don't each read to the end.
const TAGS = new Map();
function tagEnd(s, from, tag) {
  if (s.length < 1024) return scanTag(s, from, tag);
  let byTag = TAGS.get(s);
  if (!byTag) { if (TAGS.size > 32) TAGS.clear(); TAGS.set(s, (byTag = new Map())); }
  let at = byTag.get(tag);
  if (!at) byTag.set(tag, (at = new Map()));
  if (at.has(from)) return at.get(from);
  const re = new RegExp(`^<(/?)${tag}\\s*>`, "i");
  const open = [from];
  let j = from;
  while (j < s.length) {
    if (s[j] === "\\") { j += 2; continue; }
    if (s[j] === "`") { let k = j; while (s[k] === "`") k++; const e = codeEnd(s, j, k - j); j = e < 0 ? k : e + (k - j); continue; }
    const m = s[j] === "<" ? re.exec(s.slice(j, j + 200)) : null;
    if (m && !m[1]) {
      const inner = j + m[0].length;
      if (!at.has(inner)) { open.push(inner); j = inner; continue; }
      const r = at.get(inner);
      if (r < 0) break;
      j = r + 1;
      continue;
    }
    if (m) { at.set(open.pop(), j); if (!open.length) return j; }
    j++;
  }
  for (const o of open) at.set(o, -1);
  return -1;
}
function scanTag(s, from, tag) {
  const re = new RegExp(`^<(/?)${tag}\\s*>`, "i");
  for (let j = from, depth = 0; j < s.length; j++) {
    if (s[j] === "\\") { j++; continue; }
    if (s[j] === "`") { let k = j; while (s[k] === "`") k++; const e = codeEnd(s, j, k - j); j = (e < 0 ? k : e + (k - j)) - 1; continue; }
    const m = s[j] === "<" ? re.exec(s.slice(j, j + 200)) : null;
    if (m && !m[1]) depth++;
    else if (m && depth-- === 0) return j;
  }
  return -1;
}

// The ] that closes a [ at i (nested brackets count), skipping escapes and code; -1 when none.
// Where each [ of a text closes is worked out once (CLOSES, for the texts being read now): a scan that meets a [ it
// knows jumps past its ], and one that never closes ends every scan that meets it. So a text of many [ that close late
// or never ("[[[[…", "![![…", "[^a[^a…") is read in time that grows with its length, not with its square. A scan lands
// on a [ the same way whether it starts there or before it, so what is known of it holds for both.
const CLOSES = new Map();
function closeBracket(s, i) {
  if (s[i] !== "[") return scanBracket(s, i);
  let at = CLOSES.get(s);
  if (!at) { if (CLOSES.size > 32) CLOSES.clear(); CLOSES.set(s, (at = new Map())); }
  if (at.has(i)) return at.get(i);
  const open = [i];
  let j = i + 1;
  while (j < s.length) {
    const c = s[j];
    if (c === "\\") { j += 2; continue; }
    if (c === "`") { let k = j; while (s[k] === "`") k++; const e = codeEnd(s, j, k - j); j = e > 0 ? e + (k - j) : k; continue; }
    if (c === "[") {
      if (!at.has(j)) { open.push(j); j++; continue; }
      const r = at.get(j);
      if (r < 0) break;
      j = r + 1;
      continue;
    }
    if (c === "]") { at.set(open.pop(), j); if (!open.length) return j; }
    j++;
  }
  for (const o of open) at.set(o, -1);
  return -1;
}
function scanBracket(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") { j++; continue; }
    if (c === "`") { let k = j; while (s[k] === "`") k++; const e = codeEnd(s, j, k - j); if (e > 0) { j = e + (k - j) - 1; continue; } j = k - 1; continue; }
    if (c === "[") depth++;
    else if (c === "]") { depth--; if (depth === 0) return j; }
  }
  return -1;
}

// The (address "title") after a ] or a ![..], its ( at i: {url, title, dim, end}, end the index of the ); null when it
// isn't one. dim is the size some editors write after a picture's address (=100x200). An address with spaces in it that
// was not put in <> is taken whole when it looks like a file or an address, so nothing after the space is lost.
const TARGET_END = /^[ \t]*(?:("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\((?:\\[\s\S]|[^()\\])*\))[ \t]*|(=\d*%?x?\d*%?)[ \t]*)?\)/;
const unescMd = (s) => s.replace(/\\([!-/:-@[-`{-~])/g, "$1");
function readTarget(s, i) {
  let j = i + 1;
  while (s[j] === " " || s[j] === "\t") j++;
  const a = j;
  const close = (url, at, spaced = true) => {
    const m = TARGET_END.exec(s.slice(at, at + 2000));
    if (!m || (m[1] || m[2]) && !spaced) return null;
    return { url: unescMd(url), ...(m[1] ? { title: unescMd(m[1].slice(1, -1)) } : {}), ...(m[2] ? { dim: m[2] } : {}), end: at + m[0].length - 1 };
  };
  if (s[j] === "<") {
    j = angleEnd(s, j + 1);
    return s[j] === ">" ? close(s.slice(a + 1, j), j + 1, /[ \t]/.test(s[j + 1] || "")) : null;
  }
  j = addressEnd(s, j);
  const hit = close(s.slice(a, j), j);
  if (hit) return hit;
  const m = /^([^()\n"<>]*[^\s()"<>])[ \t]*\)/.exec(s.slice(a, a + 2000));
  return m && (/^(?:[a-z][a-z0-9+.-]*:|\.{0,2}\/|#)/i.test(m[1]) || /\.\w{1,5}(?:[?#].*)?$/.test(m[1])) ? { url: unescMd(m[1]), end: a + m[0].length - 1 } : null;
}

// Scans whose only state is where they are, in a long text: what each place they pass comes to is kept (REACH, for the
// texts being read now), so many that start before the same far end ([[select: without its ]], <address without its >)
// read the text once between them.
const REACH = new Map();
function reachFrom(kind, s, from, step) {
  if (s.length < 1024) { for (let e = from; ; ) { const r = step(e); if (typeof r === "object") return r.end; e = r; } }
  let byKind = REACH.get(s);
  if (!byKind) { if (REACH.size > 32) REACH.clear(); REACH.set(s, (byKind = new Map())); }
  let memo = byKind.get(kind);
  if (!memo) byKind.set(kind, (memo = new Int32Array(s.length + 2).fill(-2)));
  const path = [];
  let e = from, end;
  for (;;) {
    if (e >= 0 && e < memo.length && memo[e] !== -2) { end = memo[e]; break; }
    const r = step(e);
    if (typeof r === "object") { end = r.end; break; }
    path.push(e);
    e = r;
  }
  for (const p of path) if (p >= 0 && p < memo.length) memo[p] = end;
  return end;
}
// The ]] that ends a [[select: whose options start at from, or -1.
const selectEnd = (s, from) => reachFrom("select", s, from, (e) => (e >= s.length ? { end: -1 } : s.startsWith("]]", e) ? { end: e } : e + (s[e] === "\\" ? 2 : 1)));
// Where an address in <> whose words start at from ends: its >, a line's end, or the end of the text.
const angleEnd = (s, from) => reachFrom("angle", s, from, (j) => (j >= s.length || s[j] === ">" || s[j] === "\n" ? { end: j } : j + (s[j] === "\\" ? 2 : 1)));

// Where an address written without <> that starts at a ends: at a space, a line's end, or the ) that closes more than it
// opened. Where each ( of a text closes is worked out once (PARENS, for the texts being read now), as with [ (closeBracket):
// many addresses that never end ("![a](![a](…") don't each read to the end.
const PARENS = new Map();
function addressEnd(s, a) {
  let at = PARENS.get(s);
  if (!at) { if (PARENS.size > 32) PARENS.clear(); PARENS.set(s, (at = new Map())); }
  const open = [];
  let j = a;
  while (j < s.length && !/[ \t\n]/.test(s[j])) {
    const c = s[j];
    if (c === "\\") { j += 2; continue; }
    if (c === "(") {
      const r = at.get(j);
      if (!r) { open.push(j); j++; continue; }
      if (r.open) { j = r.to; break; }
      j = r.to + 1;
      continue;
    }
    if (c === ")") { if (!open.length) break; at.set(open.pop(), { to: j }); }
    j++;
  }
  for (const o of open) at.set(o, { to: j, open: true });
  return j;
}

// ![alt](src "title") with its ! at i: {src, alt, title?, dim?, end}; null when it isn't a picture.
function readPicture(s, i) {
  const e = closeBracket(s, i + 1);
  const t = e > 0 && s[e + 1] === "(" ? readTarget(s, e + 1) : null;
  if (!t || !t.url) return null;
  return { src: t.url, alt: unescMd(s.slice(i + 2, e)).replace(/\s+/g, (x) => (x.includes("\n") ? " " : x)), ...(t.title ? { title: t.title } : {}), ...(t.dim ? { dim: t.dim } : {}), end: t.end };
}

// A web address written out in the words (GitHub-style): http(s):// or www., up to a space or <. Punctuation after it
// isn't part of it; a ")" is only when the address opened one (Wikipedia's do).
export function bareUrl(s) {
  // A \ ends it (an escape or a line break after it), and so do a footnote or a link written right after it; a [ in
  // the address itself (?filter[status]=open) stays in.
  const m = /^(?:https?:\/\/|www\.)[^\s<>\\`]+/i.exec(s);
  if (!m) return null;
  let url = m[0];
  const cut = /\[(?![^\s[\]^]*\](?![({]))/.exec(url);
  if (cut) url = url.slice(0, cut.index);
  while (/[.,;:!?'"\u2019\u201d*_~]$/.test(url) || (url.endsWith(")") && url.split("(").length < url.split(")").length)
    || (url.endsWith("]") && url.split("[").length < url.split("]").length)) url = url.slice(0, -1);
  return /^(?:https?:\/\/|www\.)[\w-]/i.test(url) ? url : null;
}
export const urlHref = (url) => (/^www\./i.test(url) ? "https://" + url : url);

// Right before an @date, these make it part of a word or a path, not a date.
const ENTITY = /^&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/i;
const MATH = /^\$(?![\s$])(?:\\.|[^$\\`])*(?<!\s)\$(?![\d$])|^\$\$(?!\s)(?:\\.|[^$\\`])+\$\$(?!\$)/;
// A tag, a comment or an <address>, whole.
const HTML_TAG = /^<(?:\/?[a-z][a-z0-9-]*(?:\s(?:[^"'<>]|"[^"]*"|'[^']*')*)?\/?>|!--[\s\S]*?-->|[?!][^<>]*>|[a-z][a-z0-9+.-]{1,31}:[^\s<>]*>|[a-z][\w.+-]*@[\w-]+(?:\.[\w-]+)+>)/i;
const DATE_GLUE = /[\p{L}\p{N}/-]/u;

// The *, _ and ~~ of a stretch, paired the way CommonMark pairs them (***a** b*, **a *b***): a closing one looks back for
// the nearest one like it that opens. items are runs {r} and delimiters {c, n, o: can open, z: can close}; what is
// between a pair gets the style, and characters left over stay as words.
function pairMarks(items, ctx, out) {
  const floor = {};                 // by kind of closer: nothing before this index opens one
  for (let j = 0; j < items.length; j++) {
    const z = items[j];
    if (!z.c || !z.z) continue;
    const size = z.n, key = z.c + (z.o ? "o" : "") + (size % 3);
    let from = j - 1;
    while (z.n) {
      let k = from;
      for (; k >= (floor[key] || 0); k--) {
        const o = items[k];
        if (o.c === z.c && o.o && o.n && !((o.z || z.o) && (o.size + size) % 3 === 0 && (o.size % 3 || size % 3))) break;
      }
      if (k < (floor[key] || 0)) { if (z.n === size) floor[key] = j; break; }
      const use = z.c === "~" || (items[k].n > 1 && z.n > 1) ? 2 : 1;
      const mark = z.c === "~" ? "s" : use === 2 ? "b" : "i";
      for (let x = k + 1; x < j; x++) { (items[x].m ||= {})[mark] = true; if (items[x].c) items[x].o = false; }
      items[k].n -= use;
      z.n -= use;
      from = k;
    }
  }
  for (const it of items) {
    if (it.c) { if (it.n) pushRun(out, { ...ctx, ...it.m, text: it.c.repeat(it.n) }); continue; }
    // A web address is a link only in plain words: inside bold, italic or struck words it would split the style when
    // written back.
    if (it.bare && it.m) { const { link, ...words } = it.r; pushRun(out, { ...words, ...it.m }); } else pushRun(out, { ...it.r, ...it.m, ...(it.bare ? { bare: true } : {}) });
  }
}

const CUT_KINDS = ["_", "~", "**", "*"];
const CUTS = { "_": /_(?![\p{L}\p{N}_])/u, "~": /~~/, "**": /\*\*/, "*": /\*/ };
function parseSeg(s, ctx, out) {
  let i = 0;
  // The words read and not yet a run, in pieces, with how many spaces end them and their last letter: a long paragraph
  // of many lines is never read again to see how it ends (that took 30 s for 256 KB of lines).
  const B = { parts: [], len: 0, trail: 0, last: "" };
  const add = (x) => {
    if (!x) return;
    B.parts.push(x);
    B.len += x.length;
    B.last = x[x.length - 1];
    let k = x.length;
    while (k > 0 && x[k - 1] === " ") k--;
    B.trail = k === 0 ? B.trail + x.length : x.length - k;
  };
  // The spaces at the end taken off.
  const untrail = () => {
    for (let k = B.trail; k > 0;) {
      const last = B.parts[B.parts.length - 1];
      if (last.length <= k) { B.parts.pop(); B.len -= last.length; k -= last.length; } else { B.parts[B.parts.length - 1] = last.slice(0, last.length - k); B.len -= k; k = 0; }
    }
    B.trail = 0;
    const last = B.parts[B.parts.length - 1];
    B.last = last ? last[last.length - 1] : "";
  };
  const items = [];
  const push = (run, more) => items.push({ r: run, ...more });
  const flush = () => { if (B.len) { push({ ...ctx, text: B.parts.join("") }); B.parts = []; B.len = 0; B.trail = 0; B.last = ""; } };
  const atom = (a) => { flush(); push({ ...ctx, ...a }); };
  // Words kept as they are written.
  let low = null;
  const lastClose = new Map(), codeCloses = [];
  const closed = (tag) => { if (!lastClose.has(tag)) lastClose.set(tag, (low ??= s.toLowerCase()).lastIndexOf(`</${tag}`)); return lastClose.get(tag); };
  // The first } from a place on, the places found once.
  let braces = null;
  const nextBrace = (from) => {
    if (s.length < 1024) return s.indexOf("}", from);
    if (!braces) { braces = []; for (let k = s.indexOf("}"); k >= 0; k = s.indexOf("}", k + 1)) braces.push(k); }
    let lo = 0, hi = braces.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (braces[m] < from) lo = m + 1; else hi = m; }
    return lo < braces.length ? braces[lo] : -1;
  };
  // The first </code> from a place on, the places found once.
  const codeClose = (from) => {
    if (!codeCloses.found) { low ??= s.toLowerCase(); for (let k = low.indexOf("</code>"); k >= 0; k = low.indexOf("</code>", k + 1)) codeCloses.push(k); codeCloses.found = true; }
    let lo = 0, hi = codeCloses.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (codeCloses[m] < from) lo = m + 1; else hi = m; }
    return lo < codeCloses.length ? codeCloses[lo] : -1;
  };
  const ends = new Set();           // where a ] closes a [ that was kept
  // The style marks opened so far (for an address in the words): by kind and by mark, their places among the open ones.
  const marks = { seen: 0, size: 0, byKey: new Map(), cuts: { "_": [], "~": [], "**": [], "*": [] }, quiet: new Set() };
  const keep = (text) => { flush(); push({ ...ctx, text: text.replace(/[ \t]*\n[ \t]*/g, " "), md: true }); i += text.length; };
  const inside = (src, more) => { flush(); const runs = []; parseSeg(src, { ...ctx, ...more }, runs); for (const { bare, ...run } of runs) push(run, bare && { bare }); };
  while (i < s.length) {
    const c = s[i];
    if ((c === "h" || c === "H" || c === "w" || c === "W") && !ctx.link && !ctx.b && !ctx.i && !ctx.s && !ctx.u && (i === 0 || /[\s(]/.test((B.len ? B.last : "") || s[i - 1]))) {
      let raw = bareUrl(s.slice(i, i + 2000));
      // In words a style was opened for, what closes it ends the address: **see https://a.io**, then more. (The marks
      // seen so far are gone over once, not again for each address.)
      for (; raw && marks.seen < items.length; marks.seen++) {
        const it = items[marks.seen];
        if (!it.c) continue;
        const same = marks.byKey.get(it.c + it.n), k = it.z && same?.length ? same[same.length - 1] : -1;
        if (k >= 0) {
          marks.size = k;
          for (const list of [...marks.byKey.values(), ...Object.values(marks.cuts)]) while (list.length && list[list.length - 1] >= k) list.pop();
        } else if (it.o) {
          if (!marks.byKey.has(it.c + it.n)) marks.byKey.set(it.c + it.n, []);
          marks.byKey.get(it.c + it.n).push(marks.size);
          marks.cuts[it.c === "_" ? "_" : it.c === "~" ? "~" : it.n > 1 ? "**" : "*"].push(marks.size);
          marks.size++;
        }
      }
      // The open marks in order, each cutting the address where its kind closes. One that cuts nothing cuts nothing again
      // until the address changes, so only the next mark of a kind that still may is tried.
      for (let p = -1; raw;) {
        let next = Infinity, kind = null;
        for (const t of CUT_KINDS) {
          const list = marks.cuts[t];
          if (marks.quiet.has(t) || !list.length) continue;
          let lo = 0, hi = list.length;
          while (lo < hi) { const m = (lo + hi) >> 1; if (list[m] <= p) lo = m + 1; else hi = m; }
          if (lo < list.length && list[lo] < next) { next = list[lo]; kind = t; }
        }
        if (!kind) break;
        p = next;
        const at = raw.search(CUTS[kind]);
        if (at > 0) { raw = bareUrl(raw.slice(0, at)); marks.quiet.clear(); } else marks.quiet.add(kind);
      }
      marks.quiet.clear();
      if (raw) {
        // &amp; in it is read, as everywhere else in the words.
        const url = raw.replace(/&amp;/g, "&");
        flush(); push({ ...ctx, text: url, link: urlHref(url) }, { bare: true }); i += raw.length; continue;
      }
    }
    if (c === "\\") {
      const n = s[i + 1];
      if (n === "\n") { add("\n"); i += 2; continue; }
      if (n != null && PUNCT.test(n)) { add(n); i += 2; continue; }
      add(c); i++; continue;
    }
    if (c === "\n") {
      // A soft break is a space, a hard break (two spaces before it) a line break.
      const hard = B.trail >= 2;
      untrail();
      add(hard ? "\n" : " ");
      i++;
      while (s[i] === " ") i++;
      continue;
    }
    if (c === "&") { const e = entity(s, i); if (e) { add(e.ch); i += e.len; continue; }
      const m = ENTITY.exec(s.slice(i, i + 40));
      if (m) { keep(m[0]); continue; }
    }
    if (c === "$" && !isWord(s[i - 1]) && !ctx.code) {
      const m = MATH.exec(s.slice(i, i + 2000));
      // An equation in the line, drawn ($5 and $10 is no formula, and neither is one with this format's escapes in
      // it, as docs saved before have). $$…$$ in a line stays one too.
      if (m && !/\n/.test(m[0]) && !/\*\*|\]\(|\[\[|\[\^|:\/\/|@\d{4}|\\[\\_*[\]`~<&@]/.test(m[0])) {
        const two = m[0].startsWith("$$");
        atom({ atom: "math", tex: two ? m[0].slice(2, -2) : m[0].slice(1, -1), ...(two ? { two: true } : {}) });
        i += m[0].length;
        continue;
      }
    }
    if (c === "`") {
      let k = i; while (s[k] === "`") k++;
      const n = k - i, e = codeEnd(s, i, n);
      if (e < 0) { add(s.slice(i, k)); i = k; continue; }
      let t = s.slice(k, e).replace(/\n/g, " ");
      if (t.length > 1 && t[0] === " " && t[t.length - 1] === " " && t.trim()) t = t.slice(1, -1);
      flush();
      push({ ...ctx, text: t, code: true });
      i = e + n;
      continue;
    }
    if (c === "*" || c === "_" || c === "~") {
      let k = i; while (s[k] === c) k++;
      const n = k - i, next = s[k], prev = s[i - 1];
      const inWord = (ch) => c === "_" && isWord(ch);
      const o = next != null && !/\s/.test(next) && !inWord(prev), z = prev != null && !/\s/.test(prev) && !inWord(next);
      if ((o || z) && (c === "~" ? n === 2 : n <= 3)) { flush(); items.push({ c, n, size: n, o, z }); } else add(s.slice(i, k));
      i = k;
      continue;
    }
    if (c === "<") {
      const rest = s.slice(i, i + 40);
      let m;
      // (Spaces after a line break start no line: they'd be gone the next time.)
      if ((m = /^<br\s*\/?>[ \t]*\n?[ \t]*/i.exec(s.slice(i, i + 200)))) { add("\n"); i += m[0].length; continue; }
      if ((m = /^<(u|ins|i|em|b|strong|s|del|strike|code)>/i.exec(rest))) {
        const tag = m[1].toLowerCase();
        const end = tag === "code" ? codeClose(i + m[0].length) : closed(tag) > i ? tagEnd(s, i + m[0].length, tag) : -1;
        if (end > 0) {
          const inner = s.slice(i + m[0].length, end);
          const mk = { u: "u", ins: "u", i: "i", em: "i", b: "b", strong: "b", s: "s", del: "s", strike: "s" }[tag];
          if (tag === "code") { flush(); push({ ...ctx, text: inner.replace(/\n/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"), code: true }); } else inside(inner, { [mk]: true });
          i = s.indexOf(">", end) + 1;
          continue;
        }
      }
      if ((m = /^<((?:https?|mailto):[^\s<>]+)>/i.exec(s.slice(i, i + 2000)))) {
        flush(); push({ ...ctx, text: m[1], link: m[1] }); i += m[0].length; continue;
      }
      if ((m = HTML_TAG.exec(s.slice(i, i + 4000)))) { keep(m[0]); continue; }
    }
    if (c === "!" && s[i + 1] === "[") {
      const p = readPicture(s, i);
      if (p) { const { end, ...pic } = p; atom({ atom: "img", ...pic }); i = end + 1; continue; }
      const e = closeBracket(s, i + 1);
      if (e > 0 && s[i + 2] !== "^" && s[e + 1] !== "{" && !s.startsWith("[[select:", i + 1)) { ends.add(e); keep("!["); continue; }
    }
    if (c === "[") {
      let m;
      if (s.startsWith("[[select:", i)) {
        const e = selectEnd(s, i + 9);
        if (e >= 0) {
          const parts = splitPipes(s.slice(i + 9, e)).map(trimBlank).filter(Boolean);
          const options = parts.map((p) => unescMd(p[0] === "*" ? trimBlank(p.slice(1)) : p));
          atom({ atom: "select", options: options.length ? options : [""], selected: Math.max(0, parts.findIndex((p) => p[0] === "*")) });
          i = e + 2;
          continue;
        }
      }
      if ((m = /^\[\^([A-Za-z0-9_-]{1,32})\]/.exec(s.slice(i, i + 40)))) { atom({ atom: "fn", id: m[1] }); i += m[0].length; continue; }
      const e = closeBracket(s, i);
      if (e > 0) {
        const inner = s.slice(i + 1, e);
        if (s[e + 1] === "(") {
          const to = readTarget(s, e + 1);
          // An address that runs a script ([x](javascript:…)) leaves the words as they were written.
          if (to && runsScript(to.url)) { add(s.slice(i, to.end + 1)); i = to.end + 1; continue; }
          // (With no words to show it would be gone: it stays as written.)
          if (to && to.url && !inner) { keep(s.slice(i, to.end + 1)); continue; }
          if (to && to.url && !to.dim) {
            inside(inner, { link: to.url, ...(to.title ? { tip: to.title } : {}) });
            i = to.end + 1;
            continue;
          }
        }
        if (REFS && inner && !s.startsWith("[[", i)) {
          let close = null, label = inner;
          if (s[e + 1] === "[") { const e2 = s.indexOf("]", e + 2); if (e2 > 0 && !s.slice(e + 2, e2).includes("[")) { close = s.slice(e, e2 + 1); label = s.slice(e + 2, e2) || inner; } }
          else if (s[e + 1] !== "(" && s[e + 1] !== ":" && s[e + 1] !== "{") close = "]";
          const def = close && REFS.get(refLabel(label));
          if (def && !runsScript(def.url)) {
            inside(inner, { link: def.url, ...(def.title ? { tip: def.title } : {}), ref: `${close}\n${def.url}` });
            i = e + close.length;
            continue;
          }
        }
        if (s[e + 1] === "{") {
          const ce = nextBrace(e + 2);
          const attrs = ce > 0 ? parseAttrs(s.slice(e + 2, ce), SPAN) : null;
          if (attrs && inner) {
            if (attrs.size != null) attrs.size = Number(attrs.size) || null;
            inside(inner, attrs);
            i = ce + 1;
            continue;
          }
        }
        // Brackets that are no link here may be one elsewhere ([text][ref], [ref]), or a box: kept as they are.
        ends.add(e);
        keep("[");
        continue;
      }
    }
    if (c === "]" && ends.has(i)) { keep("]"); continue; }
    if (c === "@" && /^@\d{4}-\d{2}-\d{2}(?![\d-])/.test(s.slice(i, i + 12)) && (i === 0 || !DATE_GLUE.test(s[i - 1]) || (!B.len && items[items.length - 1]?.r?.atom))) {
      atom({ atom: "date", value: s.slice(i + 1, i + 11) });
      i += 11;
      continue;
    }
    add(c);
    i++;
  }
  flush();
  pairMarks(items, ctx, out);
}

// The parts of a dropdown between its |, escapes and all.
function splitPipes(s) {
  const out = [];
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && i + 1 < s.length) { cur += s[i] + s[i + 1]; i++; continue; }
    if (s[i] === "|") { out.push(cur); cur = ""; continue; }
    cur += s[i];
  }
  out.push(cur);
  return out;
}

// ---------- inline: serialize

const isWord = (ch) => !!ch && /[\p{L}\p{N}]/u.test(ch);

// What wraps a run: its link, its colours and font, then b, i, s, u. Each opens where a stretch of runs starts that has
// it and closes where the stretch ends, so **bold [link](u) more** is one bold with the link in it.
const spanKey = (r) => SPAN.map((k) => (r[k] != null ? `${k}=${r[k]}` : "")).join("|").replace(/^\|+$/, "");
function wraps(r) {
  const out = [];
  if (r.link) out.push({ k: "link", id: `link ${r.link}\n${r.tip ?? ""}\n${r.ref ?? ""}` });
  const sp = spanKey(r);
  if (sp) out.push({ k: "span", id: "span " + sp });
  for (const m of MARKS) if (r[m]) out.push({ k: m, id: m });
  return out;
}

// Where each wrap opens and closes, nested: {opens: per run, closes: per run (and one past the end)} of {k, id, a, z}.
// What lasts longest opens first, so as little as possible closes only to open again.
function planWraps(runs) {
  const W = runs.map(wraps), ends = [];
  for (let k = runs.length - 1; k >= 0; k--) { ends[k] = new Map(); for (const w of W[k]) ends[k].set(w.id, ends[k + 1]?.get(w.id) ?? k + 1); }
  const opens = runs.map(() => []), closes = Array.from({ length: runs.length + 1 }, () => []), stack = [];
  for (let k = 0; k <= runs.length; k++) {
    let keep = 0;
    while (keep < stack.length && k < runs.length && ends[k].has(stack[keep].id)) keep++;
    while (stack.length > keep) { const w = stack.pop(); w.z = k; closes[k].push(w); }
    if (k === runs.length) break;
    const neu = W[k].filter((w) => !stack.some((x) => x.id === w.id)).sort((x, y) => ends[k].get(y.id) - ends[k].get(x.id));
    for (const w of neu) { w.a = k; stack.push(w); opens[k].push(w); }
  }
  return { opens, closes };
}

// Runs as Markdown can say them, and as they're read back: a style starts and ends on a word, so the spaces at its edges
// go without it; code is one line, so a line break in it ends the code and starts it again.
function settle(runs) {
  runs = normRuns(runs);
  if (runs.some((r) => r.code && r.text?.includes("\n"))) {
    runs = normRuns(runs.flatMap((r) => (r.code ? r.text.split(/(\n)/).map((t) => { const x = { ...r, text: t }; if (t === "\n") delete x.code; return x; }) : [r])));
  }
  if (runs.some((r) => r.text?.includes("\n"))) {
    // (Spaces that start a line, or stand before an empty one, have no Markdown.)
    let nl = false;
    runs = normRuns(runs.map((r) => {
      if (r.atom || r.code || r.md) { nl = !!r.md && r.text.endsWith("\n"); return r; }
      let text = r.text.replace(/\n[ \t]+/g, "\n").replace(/[ \t]+(?=\n\n)/g, "");
      if (nl) text = text.replace(/^[ \t]+/, "");
      if (text) nl = text.endsWith("\n");
      return { ...r, text };
    }));
  }
  const edge = (r) => !r.atom && !r.code && !r.md && /^\s|\s$/.test(r.text);
  for (let more = true; more && runs.some((r) => (r.b || r.i || r.s || r.u)) && runs.some(edge);) {
    more = false;
    const { closes } = planWraps(runs), lead = new Map(), tail = new Map();
    const drop = (map, k, m) => { if (!map.has(k)) map.set(k, new Set()); map.get(k).add(m); more = true; };
    for (const w of closes.flat()) {
      if (w.k === "link" || w.k === "span") continue;
      const a = runs[w.a], z = runs[w.z - 1];
      if (edge(a) && /^\s/.test(a.text)) drop(lead, w.a, w.k);
      if (edge(z) && /\s$/.test(z.text)) drop(tail, w.z - 1, w.k);
    }
    if (!more) break;
    runs = normRuns(runs.flatMap((r, k) => {
      if (!lead.has(k) && !tail.has(k)) return [r];
      const [, l, mid, t] = /^(\s*)([\s\S]*?)(\s*)$/.exec(r.text);
      const without = (text, marks) => { const x = { ...r, text }; for (const m of marks || []) delete x[m]; return x; };
      return mid ? [without(l, lead.get(k)), without(mid), without(t, tail.get(k))] : [without(r.text, [...(lead.get(k) || []), ...(tail.get(k) || [])])];
    }));
  }
  return runs;
}

// An address starting at a in t would be read as one: http or www right there, after a space, a ( or the start.
function urlStart(t, a, prev) {
  if (a < 0 || !/^(https?:\/\/|www\.)/i.test(t.slice(a))) return false;
  const before = a > 0 ? t[a - 1] : prev;
  return !before || /[\s(]/.test(before);
}

function escText(t, { table = false, inLink = false, prev = "", next = "", struck = "", dollar = false } = {}) {
  let o = "";
  for (let k = 0; k < t.length; k++) {
    const c = t[k];
    const p = k ? t[k - 1] : prev, n = k + 1 < t.length ? t[k + 1] : next;
    if (c === "\\" || c === "*" || c === "`" || c === "[" || c === "]") o += "\\" + c;
    // (A _ or ~ next to other styling has that styling's own characters beside it, not the letter it shows.)
    else if (c === "_") o += k && k + 1 < t.length && isWord(p) && isWord(n) ? c : "\\_";
    else if (c === "~") o += p === "~" || n === "~" || (!k && struck.includes("<")) || (k + 1 === t.length && struck.includes(">")) ? "\\~" : c;
    else if (c === "<") o += /[A-Za-z/!?]/.test(n || "") ? "\\<" : c;
    else if (c === "&") o += ENTITY.test(t.slice(k, k + 40)) ? "\\&" : c;
    else if (c === "@") o += /^@\d{4}-\d{2}-\d{2}/.test(t.slice(k, k + 11)) ? "\\@" : c;
    // A web address in plain words (a link taken off) stays plain: written https\:// or www\. so it isn't read as one.
    else if (c === ":" && !inLink && t.startsWith("//", k + 1) && urlStart(t, k - (/https$/i.test(t.slice(Math.max(0, k - 5), k)) ? 5 : 4), prev)) o += "\\:";
    else if (c === "." && !inLink && /^www$/i.test(t.slice(k - 3, k)) && urlStart(t, k - 3, prev)) o += "\\.";
    else if (c === "$" && dollar) o += "\\$";
    else if (c === "\n") o += table ? "<br>" : "\\\n";
    else o += c;
  }
  return o;
}

function codeSpan(t) {
  let n = 1;
  for (const m of t.match(/`+/g) || []) n = Math.max(n, m.length + 1);
  const f = "`".repeat(n);
  const pad = t.startsWith("`") || t.endsWith("`") || (t.startsWith(" ") && t.endsWith(" ") && t.trim()) ? " " : "";
  return f + pad + t + pad + f;
}

// An address inside the ( ) of a link or a picture, and the words it shows on hover.
// A reference link as it was written, while it still goes where it went: "][d]", "][]" or "]".
function refClose(r) {
  if (typeof r.ref !== "string") return null;
  const k = r.ref.indexOf("\n"), close = r.ref.slice(0, k), url = r.ref.slice(k + 1);
  return k > 0 && url === r.link && /^\](?:\[[^\]\n]*\])?$/.test(close) ? close : null;
}
function targetMd(url, { title, dim } = {}) {
  const u = String(url).replace(/\\/g, "\\\\").replace(/\n/g, "%0A");
  return (/[\s()<>]/.test(u) ? `<${u.replace(/[<>]/g, "\\$&")}>` : u) + (title ? ` "${String(title).replace(/["\\]/g, "\\$&").replace(/\s+/g, (x) => (x.includes("\n") ? " " : x))}"` : "") + (dim ? ` ${dim}` : "");
}
const picMd = (p) => `![${String(p.alt || "").replace(/[[\]\\`]/g, "\\$&").replace(/\s+/g, (x) => (x.includes("\n") ? " " : x))}](${targetMd(p.src, p)})`;

function atomMd(r) {
  if (r.atom === "fn") return `[^${r.id}]`;
  if (r.atom === "date") return `@${r.value}`;
  if (r.atom === "img") return picMd(r);
  if (r.atom === "math") return r.two ? `$$${r.tex}$$` : `$${r.tex}$`;
  if (r.atom === "select") return `[[select: ${r.options.map((o, k) => (k === r.selected ? "*" : "") + String(o).replace(/[|\]\\]|^\*/g, "\\$&")).join(" | ")}]]`;
  return "";
}

// The text a stretch of runs starts and ends with, for deciding how italic is written.
const firstCh = (runs, i) => { for (; i < runs.length; i++) { const r = runs[i]; if (r.atom) return "@"; if (r.text) return r.text[0]; } return ""; };
const lastCh = (runs, i) => { for (; i >= 0; i--) { const r = runs[i]; if (r.atom) return r.atom === "date" ? r.value.slice(-1) : "]"; if (r.text) return r.text[r.text.length - 1]; } return ""; };

// Superscript and subscript as the Unicode letters for them (mc², H₂O, 10⁻⁶): a doc has no raised or lowered words.
// Text with a letter that has none stays as it is (1st, a footnote's *).
const SUP = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹", "+": "⁺", "-": "⁻", "−": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ", a: "ᵃ", b: "ᵇ", c: "ᶜ", d: "ᵈ", e: "ᵉ", f: "ᶠ", g: "ᵍ", h: "ʰ", j: "ʲ", k: "ᵏ", l: "ˡ", m: "ᵐ", o: "ᵒ", p: "ᵖ", r: "ʳ", s: "ˢ", t: "ᵗ", u: "ᵘ", v: "ᵛ", w: "ʷ", x: "ˣ", y: "ʸ", z: "ᶻ", " ": " " };
const SUB = { 0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉", "+": "₊", "-": "₋", "−": "₋", "=": "₌", "(": "₍", ")": "₎", a: "ₐ", e: "ₑ", h: "ₕ", i: "ᵢ", j: "ⱼ", k: "ₖ", l: "ₗ", m: "ₘ", n: "ₙ", o: "ₒ", p: "ₚ", r: "ᵣ", s: "ₛ", t: "ₜ", u: "ᵤ", v: "ᵥ", x: "ₓ", " ": " " };
export function scriptText(text, kind) {
  const t = String(text ?? "");
  if (kind === "sup" && /^\s*TM\s*$/.test(t)) return "™";
  const map = kind === "sub" ? SUB : SUP;
  return t && [...t].every((ch) => map[ch]) ? [...t].map((ch) => map[ch]).join("") : t;
}

// Whether text pasted as plain text is Markdown: a heading, a list, a quote, a fence, a table, a rule, **bold**, a
// link, `code` or an equation. Words with an asterisk or a backslash alone (2*3*4, C:\Users) are not, and go in as
// they are written (plainBlocks).
export function looksLikeMarkdown(text) {
  const t = String(text ?? "").replace(/\r\n?/g, "\n");
  const lines = t.split("\n");
  const block = [/^ {0,3}#{1,6} \S/, /^ {0,3}(?:[-*+]|\d{1,9}[.)]) +\S/, /^ {0,3}> ?\S/, /^ {0,3}(?:```|~~~)/, /^ {0,3}\$\$\s*$/, /^ {0,3}\[\[[a-z]+(?::[^\]]*)?\]\]\s*$/];
  if (lines.some((l) => block.some((re) => re.test(l)))) return true;
  if (lines.some((l, i) => /^\s*\|.*\|\s*$/.test(l) && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] || ""))) return true;
  if (lines.length > 1 && lines.some((l) => /^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(l))) return true;
  return /\*\*[^*\s][^*\n]*\*\*|__[^_\s][^_\n]*__|!?\[[^\]\n]+\]\((?:https?:|mailto:|\/|#|\.)[^)\s]*\)|(?:^|\s)`[^`\n]+`/.test(t);
}
// Plain text as it is written: a paragraph a line, its words as they are (no Markdown read in them); empty lines go.
export function plainBlocks(text) {
  return String(text ?? "").replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim()).map((l) => ({ type: "p", inl: [{ text: l.replace(/^[ \t]+/, "") }], indent: 0, attrs: {} }));
}

export function serializeInline(runs, opts = {}) {
  runs = settle(runs);
  const out = unguard(writeWords(runs, opts));
  const back = runs.some((r) => r.md) && !(opts.table && out.includes("\n")) ? parseInline(out) : null;
  return !runs.some((r) => r.md) || (back && sameWords(back, runs, opts) && unguard(writeRuns(back, opts)) === out) ? out : writeRuns(plainly(runs), opts);
}

// Words kept as written (md) go out between two characters no text has, their line breaks as a third, so what guards a
// line's start and end leaves them alone; unguard takes the marks off.
// An empty line in a quote or a footnote (two line breaks in plain words, no more) is one in the Markdown too: GAP.
const MD_A = "\uFDD0", MD_Z = "\uFDD1", MD_NL = "\uFDD2", GAP = "\uFDD3";
const kept = (t) => MD_A + t.replace(/\n/g, MD_NL) + MD_Z;
const unguard = (s) => s.replace(/[\uFDD0\uFDD1]/g, "").replace(/\uFDD2/g, "\n").replace(/\uFDD3/g, "\n\n");
// The same runs with nothing kept as written: every character escaped that has to be.
const plainly = (runs) => normRuns((runs || []).map(({ md, ...r }) => r));
const sameWords = (a, b, opts) => { const f = (runs) => writeRuns(settle(plainly(runs)), { ...opts, dollar: true }); return f(a) === f(b); };
// Words with two $ in them that would read as a formula and aren't one have their $ escaped.
function writeWords(runs, opts) {
  const out = writeRuns(runs, opts);
  if (opts.dollar || !/\$[^$]*\$/.test(out) || runs.some((r) => r.md && /\n|^ *(?:[-*+>#]|\d+[.)])/.test(r.text)) || sameWords(parseInline(unguard(out)), runs, opts)) return out;
  return writeRuns(runs, { ...opts, dollar: true });
}

// A ! right before a [ would make a picture of the link after it.
const beforeBracket = (out) => (out.endsWith("!") && /(?:^|[^\\])(?:\\\\)*!$/.test(out) ? out.slice(0, -1) + "\\!" : out);
// A letter or a digit right before or after a date would hide the date: it's written as its character code.
const coded = (ch) => `&#${ch.charCodeAt(0)};`;

// The words of a link that is written as its bare address (read back the same), or null.
function bareLink(runs, k, out) {
  const r = runs[k], t = r.text;
  if (r.atom || r.tip || Object.keys(r).some((x) => x !== "text" && x !== "link")) return null;
  // ...only where it reads back the same: the end, a space, or punctuation then a space or the end (not a line
  // break, written with a backslash, nor anything glued on after the punctuation).
  const nx = runs[k + 1];
  let fits = !nx || nx.atom === "fn";
  if (nx && !nx.atom && !Object.keys(nx).some((x) => x !== "text")) {
    const pm = /^([.,;:!?)]*)([ \t\n]|$)/.exec(nx.text);
    fits = !!pm && (!!pm[2] || k + 2 === runs.length) && bareUrl(t + pm[1]) === t;
  }
  return fits && urlHref(t) === r.link && bareUrl(t) === t && !/\\|&(#\d+|#x[0-9a-f]+|[a-z]+);/i.test(t) && (!out || /[ \t(\n]/.test(out.slice(-1))) ? t : null;
}

function writeRuns(runs, opts) {
  const { opens, closes } = planWraps(runs);
  const OPEN = { b: "**", i: "_", s: "~~", u: "<u>" }, CLOSE = { b: "**", i: "_", s: "~~", u: "</u>" };
  const bracket = (w) => w.k === "link" || w.k === "span";
  // _x_ next to a letter isn't italic: there it's written <i>x</i>. (A [ or ) between them is no letter.)
  const byLetter = (w) => {
    let a = w.a; while (a > 0 && runs[a - 1].i) a--;
    const left = closes[w.a].some(bracket) || opens[w.a].slice(0, opens[w.a].indexOf(w)).some(bracket) ? "" : lastCh(runs, a - 1);
    const right = closes[w.z].some((x) => bracket(x) && (x.a < w.a || (x.a === w.a && opens[w.a].indexOf(x) < opens[w.a].indexOf(w)))) || opens[w.z]?.some(bracket) ? "" : firstCh(runs, w.z);
    return isWord(left) || isWord(right);
  };
  let out = "";
  for (let k = 0; k <= runs.length; k++) {
    for (const w of closes[k]) {
      const of = runs[w.a];
      if (w.bare) continue;
      // ([^1] would be a footnote, whatever comes after it.)
      if (w.k === "link" || w.k === "span") out = out.replace(/\[(?=\^[A-Za-z0-9_-]{1,32}$)/, "[\\");
      out += w.k === "link" ? refClose(of) ?? `](${targetMd(of.link, { title: of.tip })})` : w.k === "span" ? `]{${attrText(of, SPAN)}}` : w.html ? "</i>" : CLOSE[w.k];
    }
    if (k === runs.length) break;
    const r = runs[k];
    const bare = r.link && opens[k].length === 1 && opens[k][0].k === "link" && opens[k][0].z === k + 1 ? bareLink(runs, k, out) : null;
    if (bare) { opens[k][0].bare = true; out += bare; continue; }
    for (const w of opens[k]) {
      if (bracket(w)) { out = beforeBracket(out) + "["; continue; }
      w.html = w.k === "i" && byLetter(w);
      out += w.html ? "<i>" : OPEN[w.k];
    }
    if (r.atom) {
      if (r.atom === "date" && !runs[k - 1]?.atom && DATE_GLUE.test(out.slice(-1))) out = out.slice(0, -1) + coded(out.slice(-1));
      out += atomMd(r);
      continue;
    }
    if (r.code) { out += codeSpan(r.text); continue; }
    if (r.md) { out = (r.text[0] === "[" ? beforeBracket(out) : out) + kept(r.text); continue; }
    // (An address in styled words takes in whatever is right after it: a style or a date there has it written https\\://.)
    const runsOn = (opens[k + 1]?.length || runs[k + 1]?.atom === "date") && /(?:https?:\/\/|www\.)\S*$/i.test(r.text);
    const esc = { table: opts.table, inLink: !!r.link || (!!(r.b || r.i || r.s || r.u) && !runsOn), prev: opens[k].some(bracket) ? "" : lastCh(runs, k - 1), next: firstCh(runs, k + 1),
      struck: ([...opens[k], ...closes[k]].some((w) => w.k === "s") ? "<" : "") + ([...closes[k + 1], ...(opens[k + 1] || [])].some((w) => w.k === "s") ? ">" : ""), dollar: opts.dollar };
    // (the cheap test first: out.slice on every piece made a line of many pieces take the square of their number)
    if (/^[\d-]/.test(r.text) && runs[k - 1]?.atom === "date" && /@\d{4}-\d{2}-\d{2}$/.test(out.slice(-11))) out += coded(r.text) + escText(r.text.slice(1), { ...esc, prev: r.text[0] });
    else if (opts.gaps && !wraps(r).length && r.text.includes("\n\n")) {
      const gap = (at) => at > 0 ? r.text[at - 1] !== "\n" : k > 0 && lastCh(runs, k - 1) !== "\n";
      const ends = (at) => at < r.text.length ? r.text[at] !== "\n" : firstCh(runs, k + 1) !== "\n";
      const parts = [];
      let from = 0;
      for (const m of r.text.matchAll(/\n\n/g)) if (gap(m.index) && ends(m.index + 2)) { parts.push(r.text.slice(from, m.index)); from = m.index + 2; }
      parts.push(r.text.slice(from));
      out += parts.map((t, x) => escText(t, { ...esc, prev: x ? "\n" : esc.prev, next: x < parts.length - 1 ? "\n" : esc.next })).join(GAP);
    } else out += escText(r.text, esc);
  }
  return out;
}

// ---------- blocks: parse

const LIST_RE = /^( *)([-*+]|\d{1,9}[.)])( +|$)(.*)$/;
const ATTR_TAIL = /\s\{([a-z]+=(?:"[^"]*"|[^\s"}]+)(?:\s+[a-z]+=(?:"[^"]*"|[^\s"}]+))*)\}[ \t]*$/;
// A divider: up to three spaces, then three or more of one of - * _ with spaces between ( *\1 repeated as a pattern ran out
// of stack on a line of three million stars).
const DIVIDER = { test(line) {
  let i = 0;
  while (i < 3 && line[i] === " ") i++;
  const c = line[i];
  if (c !== "-" && c !== "*" && c !== "_") return false;
  let n = 0;
  for (let j = i; j < line.length; j++) { if (line[j] === c) n++; else if (line[j] !== " ") return false; }
  return n >= 3;
} };
// A line that starts a new page, as other Markdown tools write it: the comment (Markdown Preview Enhanced and TinyMCE; every
// reader hides it), Pandoc's \newpage, and the empty <div> Typora and Obsidian print as one. It is a divider with page set.
// Where a section of a Word file ended (its page size, landscape or not, its header and footer, kept with the doc and
// given back in Word): <!-- word-section 2 -->, shown as a page break.
const WORD_SECTION = /^\s*<!--\s*word-section\s+(\d{1,3})\s*-->\s*$/i;
const PAGE_BREAK = /^\s*(?:<!--\s*(?:page-?break|new-?page)\s*-->|\\(?:newpage|pagebreak)|<div\s+style="\s*(?:page-)?break-(?:after|before):\s*(?:always|page)\s*;?\s*"\s*>\s*<\/div>)\s*$/i;
const TOC = /^\[\[toc(?::\s*([1-6]))?\s*\]\]$/i;
// A line that says where a [reference] goes.
const REF_DEF = /^ {0,3}\[(?!\^)(?:\\.|[^[\]\\])+\]:\s*(?:<[^<>]*>|\S+)(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*$/;
// Tags that start a block of HTML, which goes on to the next empty line; the others in HTML_RAW go on to their end.
const HTML_BLOCK = /^ {0,3}<\/?(?:address|article|aside|audio|base|basefont|blockquote|body|canvas|caption|center|col|colgroup|dd|dialog|dir|div|dl|dt|embed|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|input|legend|li|link|main|menu|menuitem|meta|nav|noframes|object|ol|optgroup|option|p|param|picture|search|section|source|table|tbody|td|template|tfoot|th|thead|title|tr|track|ul|video)(?=[\s/>]|$)/i;
const HTML_RAW = [[/^ {0,3}<(?:script|pre|style|textarea)(?=[\s>]|$)/i, /<\/(?:script|pre|style|textarea)>/i], [/^ {0,3}<!--/, /-->/], [/^ {0,3}<\?/, /\?>/], [/^ {0,3}<!\[CDATA\[/, /\]\]>/], [/^ {0,3}<![a-z]/i, />/]];

const indentOf = (l) => /^ */.exec(l)[0].length;
// A line without its first n spaces (or the fewer it has).
const cut = (l, n) => (n ? l.slice(Math.min(n, indentOf(l))) : l);

// The code fenced from line i of get(k) (to: past the last line): {end: past its closing line, lang, info, text}; null
// when no fence opens there. Words after the language (```js title="x") count only when the fence is closed too.
function fenceAt(get, i, to) {
  const m = /^( {0,3})(`{3,}|~{3,})\s*([^\s`]*)[ \t]*(.*?)\s*$/.exec(get(i) || "");
  if (!m || (m[2][0] === "`" && m[4].includes("`"))) return null;
  const close = new RegExp(`^ {0,3}${m[2][0]}{${m[2].length},}\\s*$`);
  let k = i + 1;
  while (k < to && !close.test(get(k))) k++;
  if (k >= to && m[4]) return null;
  const body = [];
  for (let j = i + 1; j < k; j++) body.push(cut(get(j), m[1].length));
  // Never closed: the file's last line break isn't code, nor part of the block (it would grow a line at every save).
  const last = k >= to && body.length > 1 && !body.at(-1);
  if (last) body.pop();
  return { end: last ? to - 1 : Math.min(k + 1, to), lang: m[3], info: m[4], text: body.join("\n"), closed: k < to };
}

// An equation: LaTeX between a line "$$" and the next line "$$", or "$$ … $$" alone on a line (viewer/doc-math.js draws
// it). In the model it is a code block in "math" with dollars set, so it is written back the same way; a ```math fence
// reads as the same block and stays a fence.
function mathAt(get, i, to) {
  const l = (get(i) || "").trim();
  if (!l.startsWith("$$")) return null;
  const one = /^\$\$(.*\S.*?)\$\$$/.exec(l);
  if (one && !one[1].includes("$$")) return { end: i + 1, text: one[1].trim() };
  if (l !== "$$" && !/^\$\$[^$]/.test(l)) return null;
  const first = l.slice(2).trim(), body = first ? [first] : [];
  // (An equation is never longer than this, nor goes past an empty line: a "$$" never closed costs little to read.)
  for (let k = i + 1; k < Math.min(to, i + 200); k++) {
    const t = (get(k) || "").trim();
    if (t === "$$") return { end: k + 1, text: body.join("\n") };
    if (t.endsWith("$$") && !t.slice(0, -2).includes("$$")) { body.push(t.slice(0, -2).trimEnd()); return { end: k + 1, text: body.join("\n") }; }
    if (!t) return null;
    body.push(get(k));
  }
  return null;
}

const SEPARATOR = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;
// A table starts at line i: a row, then a separator row.
const tableAt = (get, i, to) => i + 1 < to && get(i).includes("|") && SEPARATOR.test(get(i + 1)) && /\||--/.test(get(i + 1)) && get(i + 1).includes("-");
const tableRow = (l) => !isBlank(l) && l.includes("|") && !/^\s*\{/.test(l) && !PENDING_RE.test(l);

function takeAttrs(text, allowed = BLOCK_ATTRS) {
  const m = ATTR_TAIL.exec(text);
  if (!m) return { text, attrs: {} };
  const a = parseAttrs(m[1], allowed);
  // (A value it can't have is words, not a setting.)
  if (!a || isBlank(text.slice(0, m.index)) || (a.align && !["left", "center", "right", "justify"].includes(a.align)) || (a.spacing && !(Number(a.spacing) > 0)) || (a.indent && !(Number(a.indent) >= 0)) || (a.style && !PARA_STYLES.includes(a.style))) return { text, attrs: {} };
  return { text: text.slice(0, m.index), attrs: a };
}

function blockAttrs(a) {
  const out = {};
  if (a.align && a.align !== "left") out.align = a.align;
  if (a.spacing) out.spacing = Number(a.spacing);
  if (PARA_STYLES.includes(a.style)) out.style = a.style;
  return out;
}

// A text without the spaces and tabs at its end (a loop: a pattern tries every space of a long gap again and again).
function trimTail(s) {
  let n = s.length;
  while (n && (s[n - 1] === " " || s[n - 1] === "\t")) n--;
  return s.slice(0, n);
}
const isBlank = (l) => !l || /^[ \t]*$/.test(l);

// A placeholder's line. In the intent a ] and a \ are written with a \ before them; a single one, or one at the very end,
// is read without it too. An unescaped ]] before the end means the line holds more than a placeholder: it is words.
const PENDING_RE = /^\s*\[\[pending:((?:\\[\s\S]|[^\\\]]|\](?!\])|\](?=\]+\]\s*$))*)\]\]\s*$/i;
const MAX_INTENT = 200;
// An intent as it is kept: one line, at most 200 characters.
export const intentText = (s) => Array.from(String(s ?? "").replace(/\s+/g, " ").trim()).slice(0, MAX_INTENT).join("").trimEnd();

// at: a Map to fill, each block of the page itself -> the line it starts on (0: the first); what is folded in a toggle
// has none of its own.
export function parseDoc(md, at = null) {
  const src = String(md ?? "").replace(/\r\n?/g, "\n").split("\n");
  // Tabs at the start of a line count as four spaces for the shape of the page (list levels). Code in a fence keeps
  // its own: Go, a Makefile, or anything indented with tabs comes back the same.
  const flat = src.map((l) => (l.includes("\t") ? l.replace(/^[ \t]*(?:(?:[-*+]|\d{1,9}[.)]|>)[ \t]+)*/, (a) => a.replace(/\t/g, "    ")) : l));
  const lines = [];
  for (let i = 0; i < flat.length;) {
    const l = flat[i], in0 = indentOf(l);
    const f = /^\s*(?:`{3}|~{3})/.test(l) ? fenceAt((k) => cut(flat[k], in0), i, flat.length) : null;
    if (!f) { lines.push(l); i++; continue; }
    lines.push(l);
    for (let k = i + 1; k < f.end; k++) {
      // (The spaces a fence in a list item is set in by go; what is left of the line is the code's.)
      let n = 0, j = 0;
      while (n < in0 && (src[k][j] === " " || src[k][j] === "\t")) n += src[k][j++] === "\t" ? 4 : 1;
      lines.push(" ".repeat(n) + src[k].slice(j));
    }
    i = f.end;
  }
  const blocks = [];
  const first = frontMatter(lines, blocks);
  if (at && blocks.length) at.set(blocks[0], 0);
  const defs = new Map();
  for (const l of lines) { const m = l.includes("]:") && LINK_DEF.exec(l); if (m && !defs.has(refLabel(m[1]))) defs.set(refLabel(m[1]), { url: m[2], title: m[3] ?? m[4] ?? m[5] ?? null }); }
  const was = REFS;
  REFS = defs.size ? defs : null;
  try { return blocks.concat(parseLines(lines, first, lines.length, 0, at || true)); } finally { REFS = was; }
}

// Settings at the very top of a file (--- title: x ---, or +++ for TOML) are a code block that is written back between
// the same lines. Returns the line after them.
function frontMatter(lines, blocks) {
  const m = /^(---|\+\+\+) *$/.exec(lines[0]);
  const key = m?.[1] === "---" ? /^[\w"'$][^:]*:(?:\s|$)/ : /^(?:\[|[\w"'][^=]*=)/;
  if (!m || !key.test(lines[1] || "")) return 0;
  const end = lines.findIndex((l, k) => k && (l.trimEnd() === m[1] || (m[1] === "---" && l.trimEnd() === "...")));
  if (end < 2 || !lines.slice(1, end).every((l) => isBlank(l) || /^(?:\s|#|- |[\]}])/.test(l) || key.test(l))) return 0;
  blocks.push({ type: "code", lang: m[1] === "---" ? "yaml" : "toml", text: lines.slice(1, end).join("\n"), front: m[1], raw: lines.slice(0, end + 1).join("\n"), indent: 0 });
  return end + 1;
}

// The words of a block that is one stretch here but may hold more in Markdown: a quote, a callout, a list item, a
// footnote. Soft line breaks are spaces. What this format has no block for inside it (a list, a heading, code or a
// table in a quote) keeps its lines, and its marks stay as written (md). shape: false for a paragraph, where only
// references have lines of their own.
function parseFlow(lines, { shape = true } = {}) {
  const out = [];
  const get = (k) => lines[k];
  let src = [], gap = "", own = false;        // gap: what comes before the next words; own: they start on a line of their own
  const add = (runs) => {
    if (out.length && gap === "\n\n") pushRun(out, { text: "\n\n" });
    else if (out.length && gap) pushRun(out, { text: gap, md: true });
    for (const r of runs) pushRun(out, r);
    gap = "";
  };
  const flush = () => { if (src.length) { const t = trimTail(src.join("\n")); add(endRuns(parseInline(t), "\n", t)); } src = []; };
  const keep = (from, to) => { flush(); if (out.length && !gap) gap = "\n"; add([{ text: lines.slice(from, to).join("\n").trimEnd(), md: true }]); own = true; };
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (isBlank(l)) { flush(); gap = "\n\n"; own = false; i++; continue; }
    if (REF_DEF.test(l) && !src.length) { keep(i, i + 1); i++; continue; }
    if (shape) {
      const f = fenceAt(get, i, lines.length);
      if (f?.closed) { keep(i, f.end); i = f.end; continue; }
      if (tableAt(get, i, lines.length)) { let k = i + 2; while (k < lines.length && tableRow(lines[k])) k++; keep(i, k); i = k; continue; }
      if (DIVIDER.test(l)) { keep(i, i + 1); i++; continue; }
      const m = /^ *(?:(?:(?:[-*+]|\d{1,9}[.)])(?= |$)|>|#{1,6}(?= |$))[ \t]*)+/.exec(l);
      if (m && !(src.length && /^ *\d{4,}/.test(l))) {
        flush();
        if (out.length && !gap) gap = "\n";
        const rest = l.slice(m[0].length);
        const mark = isBlank(rest) ? m[0].trimEnd() : m[0];
        add([{ text: out.length ? mark : mark.trimStart(), md: true }]);
        if (!isBlank(rest)) src.push(rest);
        // (A heading's line ends with it, unless a line break carries it on.)
        own = isBlank(rest) || (/#/.test(m[0]) && !/(?:^|[^\\])(?:\\\\)*\\$/.test(rest));
        if (own) flush();
        i++;
        continue;
      }
    }
    if (own && !src.length && !gap) gap = "\n";
    own = false;
    src.push(l.replace(/^[ \t]+/, ""));
    i++;
  }
  flush();
  return endRuns(out, "\n", lines.join("\n"));
}
// A block's words start and end on a word: a space before it, a space or a line break after it have no Markdown.
// raw: the Markdown read; a tab at a block's edge that isn't in it was written &#9; (a tab from a Word file) and stays.
function endRuns(runs, line = "\n", raw = null) {
  const ws = raw != null && !/^[ \t]*\t/.test(raw) && !/(?<![ \t])[ \t]+$/.exec(raw)?.[0].includes("\t") ? " " : " \t", lead = ws === " " ? /^ +/ : /^[ \t]+/;
  for (let r = runs[0]; r && !r.atom && !r.code && lead.test(r.text); r = runs[0]) {
    r.text = r.text.replace(lead, "");
    if (r.text) break;
    runs.shift();
  }
  for (let r = runs[runs.length - 1]; r && !r.atom && !r.code && (ws + line).includes(r.text.at(-1) ?? " "); r = runs[runs.length - 1]) {
    let n = r.text.length;
    while (n && (ws + line).includes(r.text[n - 1])) n--;
    r.text = r.text.slice(0, n);
    if (r.text) break;
    runs.pop();
  }
  return runs;
}

// Whether a line starts something of its own, so a paragraph or an item above it ends. (1986. in running words is a
// year, not the 1986th item.)
const startsItem = (l, ordered = false) => LIST_RE.test(l) && (ordered || !/^ *\d{4,}/.test(l));
function startsBlock(get, i, to) {
  const line = get(i);
  return /^ {0,3}(#{1,6}\s|#{1,6}$|>|<details|<img\s[^>]*>\s*$|\[\[toc(?::\s*[1-6])?\s*\]\]|\[\^[^\]]+\]:|!\[[^\]]*\]\([^)]*\)\s*$)/i.test(line)
    || DIVIDER.test(line) || PAGE_BREAK.test(line) || WORD_SECTION.test(line) || /^\s*\{(header|borders|width|total)=/.test(line) || !!fenceAt(get, i, to) || tableAt(get, i, to) || PENDING_RE.test(line);
}

// Where <details> in the lines from at ends: {line, from, to} of its </details>, or null. Code and escaped tags don't count.
function detailsEnd(get, at, to) {
  let last = null;                  // (one opened inside and never closed: the last </details> there is ends this one)
  for (let k = at, depth = 0, html = false; k < to;) {
    const l = get(k);
    html = !isBlank(l) && (html || HTML_BLOCK.test(l));     // (no code is fenced in a block of HTML)
    const f = html ? null : fenceAt(get, k, to);
    if (f?.closed) { k = f.end; continue; }
    if (/^\s*<details[\s>]/i.test(l)) depth++;
    for (let j = 0; j < l.length; j++) {
      if (l[j] === "\\") { j++; continue; }
      if (l[j] === "`") { let n = j; while (l[n] === "`") n++; const e = codeEnd(l, j, n - j); j = (e < 0 ? n : e + (n - j)) - 1; continue; }
      const m = l[j] === "<" ? /^<\/details\s*>/i.exec(l.slice(j, j + 40)) : null;
      if (!m) continue;
      last = { line: k, from: j, to: j + m[0].length };
      if (depth-- === 0) return last;
    }
    k++;
  }
  return last;
}

function parseLines(lines, from, to, base, top) {
  const blocks = [];
  let i = from;
  let levels = [];                  // content columns of the open list items, for nesting
  let boxes = [];                   // per level: the item has a task box (words under it may line up after the box)
  let counts = [];                  // per level: {kind, n} of the list there, as the editor counts it
  let above = null, aboveEnd = -1;       // the block before, and the line after it
  const add = (b, a, z) => {
    if (top && b.raw == null) b.raw = lines.slice(a, z).join("\n");
    if (top && b.codePipes) b.raw = b.raw.split("\n").map(codePipes).join("\n");
    delete b.codePipes;
    // (A toggle nobody closed runs to the file's end: its empty lines there would grow at every save.)
    if (top && b.type === "toggle") b.raw = b.raw.replace(/(?:\n[ \t]*)+$/, "");
    if (top && a === aboveEnd && above?.raw) b.snug = above.raw;
    above = b; aboveEnd = z;
    if (b.indent == null) b.indent = base;
    if (b.inl && !b.inl.length && b.attrs) b.attrs = {};      // (no words to centre)
    if (top?.set) top.set(b, a);
    blocks.push(b);
  };
  while (i < to) {
    const line = lines[i];
    if (isBlank(line)) { i++; continue; }
    const start = i, s = indentOf(line);
    const afterBlank = i === from ? top : isBlank(lines[i - 1]);
    let m;
    if (!DIVIDER.test(line) && (m = LIST_RE.exec(line))) {
      let depth = 0;
      while (depth < levels.length && s >= levels[depth]) depth++;
      levels = levels.slice(0, depth);
      boxes = boxes.slice(0, depth);
      const col = s + m[2].length + Math.max(1, m[3].length || 1);
      levels.push(col);
      const ordered = /\d/.test(m[2]);
      let body = [m[4]];
      // Code fenced right after the marker belongs to the item.
      const own = (k) => (k === i ? m[4] : cut(lines[k], col));
      const f = fenceAt(own, i, to);
      if (f?.closed) { for (let k = i + 1; k < f.end; k++) body.push(own(k)); i = f.end; } else {
        i++;
        // Lines that carry on the item: indented, or not starting anything else.
        while (i < to && !isBlank(lines[i]) && !startsItem(lines[i], ordered) && !startsBlock((k) => lines[k], i, to) && !startsBlock((k) => cut(lines[k], col), i, to)) body.push(cut(lines[i++], col));
      }
      let type = ordered ? "number" : "bullet", checked = false;
      const cm = /^\[([ xX])\](?:[ \t]+|$)(.*)$/.exec(body[0]);
      if (!ordered && cm) { type = "check"; checked = cm[1] !== " "; body[0] = cm[2]; }
      boxes.push(type === "check");
      const ta = takeAttrs(body.join("\n"));
      const b = { type, inl: parseFlow(ta.text.split("\n")), attrs: blockAttrs(ta.attrs), indent: base + depth };
      if (type === "check") b.checked = checked;
      counts = counts.slice(0, depth + 1);
      const had = counts[depth];
      if (type === "number") {
        const n = parseInt(m[2], 10);
        if (m[2].endsWith(")")) b.paren = true;
        if (had?.kind === "number") had.n++;
        else { counts[depth] = { kind: type, n }; if (n !== 1) b.start = n; }
      } else counts[depth] = { kind: type };
      add(b, start, i);
      continue;
    }
    // Anything else indented under a list item is in it: pad is the column the item's words start at.
    let depth = 0;
    while (depth < levels.length && s >= levels[depth]) depth++;
    const pad = depth ? levels[depth - 1] : 0;
    const get = pad ? (k) => cut(lines[k], pad) : (k) => lines[k];
    const l = get(i), t = trimBlank(l);
    // A block that isn't a paragraph: the list goes on after one in an item, and ends at any other.
    const block = (b, z, count = false) => {
      if (depth) { b.indent ??= base + depth; b.pad = pad; }
      add(b, start, z);
      i = z;
      levels = levels.slice(0, depth);
      boxes = boxes.slice(0, depth);
      counts = count ? counts.slice(0, depth) : [];
    };
    const math = mathAt(get, i, to);
    if (math) { block({ type: "code", lang: "math", dollars: true, text: math.text }, math.end); continue; }
    const fence = fenceAt(get, i, to);
    if (fence) {
      const art = fence.closed && artType(fence.lang);
      block({ ...(art ? { type: art } : { type: "code", lang: fence.lang }), ...(fence.info ? { info: fence.info } : {}), text: fence.text }, fence.end);
      continue;
    }
    // A toggle
    if ((m = /^<details(?:\s+open)?(?:\s+data-indent="(\d+)")?(?:\s+open)?\s*>(.*)$/i.exec(t))) {
      const open = /\sopen\b/i.test(t.slice(0, t.indexOf(">") + 1));
      // What is inside: the rest of this line, then the lines after it.
      // (Read as they are needed: all of them copied for each toggle, a file of 20,000 took 18 s.)
      const inner = new Map([[0, m[2]]]), many = to - i, at = (k) => (inner.has(k) ? inner.get(k) : get(i + k));
      let first = 0, summary = "";
      while (first < many && isBlank(at(first))) first++;
      if (first < many && /^\s*<summary\s*>/i.test(at(first) || "")) {
        let z = first, said = at(first).replace(/^\s*<summary\s*>/i, ""), e;
        while ((e = tagEnd(said, 0, "summary")) < 0 && z + 1 < many && !isBlank(at(z + 1))) said += "\n" + at(++z);
        if (e >= 0) { summary = said.slice(0, e); first = z; inner.set(z, said.slice(said.indexOf(">", e) + 1).replace(/^[ \t]+/, "")); }
      }
      const end = detailsEnd(at, first, many);
      const z = end ? end.line : many - 1;
      const after = end ? at(z).slice(end.to) : "";
      const kidLines = [];
      for (let k = first; k <= z; k++) kidLines.push(at(k));
      if (end) kidLines[kidLines.length - 1] = at(z).slice(0, end.from);
      if (isBlank(kidLines[0])) kidLines.shift();
      const toggle = { type: "toggle", indent: base + depth + (Number(m[1]) || 0), inl: parseInline(summary.replace(/^[ \t\n]+|[ \t\n]+$/g, "")), open, attrs: {} };
      // Words after </details> on its line are a paragraph of their own.
      if (!isBlank(after)) {
        if (top) { const all = lines.slice(start, i + z + 1).join("\n").trimEnd(); toggle.raw = all.slice(0, all.length - after.trimEnd().length); }
        lines = lines.slice();
        lines[i + z] = " ".repeat(pad) + after.replace(/^[ \t]+/, "");
        block(toggle, i + z, true);
        aboveEnd = -1;
      } else block(toggle, i + z + 1, true);
      const kids = parseLines(kidLines, 0, kidLines.length, toggle.indent + 1, false);
      // The toggle's source holds its children too: it is written back as it was only while none of them changed.
      toggle.kidCount = kids.length;
      for (const kid of kids) { kid.fromSrc = toggle; blocks.push(kid); }
      continue;
    }
    if ((m = TOC.exec(t))) { block({ type: "toc", attrs: {}, ...(m[1] ? { depth: +m[1] } : {}) }, i + 1); continue; }
    if (PAGE_BREAK.test(l)) { block({ type: "divider", page: true }, i + 1); continue; }
    { const ws = WORD_SECTION.exec(l); if (ws) { block({ type: "divider", page: true, section: Number(ws[1]) }, i + 1); continue; } }
    if ((m = PENDING_RE.exec(l))) { block({ type: "pending", intent: intentText(m[1].replace(/\\([\\\]])/g, "$1")) }, i + 1); continue; }
    if (DIVIDER.test(l)) { block({ type: "divider" }, i + 1); continue; }
    if ((m = headingOf(l))) {
      const { text, attrs } = takeAttrs(m[2] || "");
      block({ type: "h" + m[1].length, inl: endRuns(parseInline(text), "\n", text), attrs: blockAttrs(attrs) }, i + 1);
      continue;
    }
    if (/^ {0,3}>/.test(l)) {
      const body = [];
      let z = i;
      while (z < to && /^ {0,3}>/.test(get(z))) body.push(get(z++).replace(/^ {0,3}> ?/, ""));
      const cm = /^\[!([A-Za-z]+)\][ ]?(.*)$/.exec(body[0]);
      const callout = cm && CALLOUTS.includes(cm[1].toLowerCase());
      if (callout) body[0] = cm[2];
      while (body.length > 1 && isBlank(body[0])) body.shift();
      const ta = takeAttrs(body.join("\n"));
      const b = { type: callout ? "callout" : "quote", ...(callout ? { kind: cm[1].toLowerCase() } : {}), inl: parseFlow(ta.text.split("\n")), attrs: blockAttrs(ta.attrs) };
      // (The kind alone on its line, as GitHub wants it, stays alone.)
      if (callout && isBlank(cm[2]) && b.inl.length) b.own = true;
      if (Number(ta.attrs.indent)) b.indent = base + depth + Number(ta.attrs.indent);
      block(b, z);
      continue;
    }
    if ((m = /^\[\^([A-Za-z0-9_-]{1,32})\]:\s?(.*)$/.exec(t))) {
      const body = [m[2]];
      let z = i + 1;
      // Its next lines are indented; after an empty line, by four.
      for (; z < to; z++) {
        if (/^ {2,}[^ \t]/.test(get(z))) { body.push(get(z).replace(/^ {2,4}/, "")); continue; }
        let k = z;
        while (k < to && isBlank(get(k))) k++;
        if (k === z || k >= to || !/^ {4}/.test(get(k))) break;
        body.push("");
        z = k - 1;
      }
      const b = { type: "footnote", fid: m[1], inl: parseFlow(body), attrs: {} };
      block(b, z);
      continue;
    }
    if ((m = /^<img\s[^>]*>\s*$/i.exec(t)) && /\ssrc="[^"]+"/i.test(t)) {
      const at = (k) => { const x = new RegExp(`\\s${k}="([^"]*)"`, "i").exec(t); return x ? unescHtml(x[1]) : ""; };
      const b = { type: "image", src: at("src"), alt: at("alt"), video: false };
      if (at("title")) b.title = at("title");
      // Only a share of the page sets the size here. A width in pixels, as READMEs have, and whatever else the tag
      // says goes back into the file with it (more).
      const w = /^(\d{1,3})%$/.exec(at("width"));
      if (w && +w[1] > 0 && +w[1] < 100) b.width = +w[1];
      // align="left" or "right" (as GitHub reads it): the words go beside the picture.
      const al = at("align").toLowerCase();
      if (al === "left" || al === "right") b.float = al;
      const more = t.slice(4, -1).replace(/\s(src|alt|title|width|align)="([^"]*)"/gi, (all, k, v) => (/^(src|alt|title)$/i.test(k) || (/^width$/i.test(k) && b.width) || (/^align$/i.test(k) && b.float) ? "" : all)).replace(/\/\s*$/, "").trim();
      if (more) b.more = more;
      block(b, i + 1);
      continue;
    }
    if ((m = t.startsWith("![") ? readPicture(t, 0) : null) && m.end === t.length - 1) {
      const { end, ...pic } = m;
      block({ type: "image", ...pic, video: isVideo(pic.src, pic.alt) }, i + 1);
      continue;
    }
    // A table: a row, then a separator row
    if (tableAt(get, i, to)) {
      const aligns = rowCells(trimBlank(get(i + 1))).map((c) => (/^:-+:$/.test(c) ? "center" : /^-+:$/.test(c) ? "right" : /^:-+$/.test(c) ? "left" : ""));
      const head = rowCells(t, aligns.length);
      const n = Math.max(head.length, aligns.length);
      const rows = [head];
      let z = i + 2;
      // (a row read as its columns only by keeping a | in code: GitHub would split it there, so as written it gets \| there)
      const loose = (row, got) => row.includes("`") && rowCells(row, n, true).length !== got.length;
      let lenient = loose(t, head);
      while (z < to && tableRow(get(z))) { const row = trimBlank(get(z++)), got = rowCells(row, n); lenient ||= loose(row, got); rows.push(got); }
      // Its settings: the line right under it, or after one empty line when they are settings it knows.
      let attrs = {};
      const gap = z + 1 < to && isBlank(get(z)) ? 1 : 0;
      if (z + gap < to && /^\s*\{[^}]*\}\s*$/.test(get(z + gap))) {
        const a = parseAttrs(trimBlank(get(z + gap)).slice(1, -1), TABLE_ATTRS);
        if (a && (!gap || Object.entries(a).every(([k, v]) => TABLE_SETS[k].includes(v)))) { attrs = a; z += gap + 1; }
      }
      const width = Math.max(n, ...rows.map((r) => r.length));
      const cells = rows.map((r) => Array.from({ length: width }, (_, k) => endRuns(parseInline(r[k] ?? ""), "", r[k] ?? "")));
      const tb = {
        type: "table", rows: cells, aligns: Array.from({ length: width }, (_, k) => aligns[k] || ""),
        header: attrs.header !== "off", borders: ["rows", "none"].includes(attrs.borders) ? attrs.borders : "all", width: attrs.width === "full" ? "full" : "",
        ...(attrs.total === "on" ? { total: true } : {}),
        ...(lenient ? { codePipes: true } : {}),
      };
      // (a total row is added up again on every read: what an agent or another app wrote under it follows its cells)
      if (tb.total && totalLast(tb)) tb.dirty = true;
      if (tb.total && sumRow(tb)) tb.dirty = true;
      block(tb, z);
      continue;
    }
    // Code by its indentation: four spaces more than the words around it, after an empty line.
    const deep = boxes[depth - 1] ? 8 : 4;
    if (afterBlank && indentOf(l) >= deep && (depth || !levels.length)) {
      let z = i, last = i;
      for (; z < to && (isBlank(lines[z]) || indentOf(get(z)) >= deep); z++) if (!isBlank(lines[z])) last = z;
      const body = [];
      for (let k = i; k <= last; k++) body.push(cut(get(k), deep));
      block({ type: "code", lang: "", text: body.join("\n") }, last + 1);
      continue;
    }
    // A paragraph: in a list item when it's indented under one.
    const { z, inl, attrs, type } = readPara(get, i, to);
    if (type) { block({ type, inl, attrs: blockAttrs(attrs) }, z); continue; }
    const b = { type: "p", inl, attrs: blockAttrs(attrs), indent: base + depth + (Number(attrs.indent) || 0) };
    if (depth) b.pad = pad;
    // Indented only by its {indent=N} (how a doc saved before wrote it): it stays outside the list above it.
    else if (b.indent > base) b.loose = true;
    levels = levels.slice(0, depth);
    boxes = boxes.slice(0, depth);
    counts = counts.slice(0, depth);
    i = z;
    add(b, start, z);
  }
  return blocks;
}

// The paragraph from line i: {z: past its last line, inl, attrs}, with type h1 or h2 when a line of = or - under it makes
// it a heading. A block of HTML or a formula between $$ lines is a paragraph of words kept as written.
function readPara(get, i, to) {
  const l = get(i);
  const raw = HTML_RAW.find(([open]) => open.test(l));
  let z = i + 1, html = false;
  if (raw) {
    let k = i;
    while (k < to && !raw[1].test(k === i ? get(k).replace(/^\s*<!?-*/, "") : get(k))) k++;
    if (k < to) { z = k + 1; html = true; }
  } else if (HTML_BLOCK.test(l)) {
    html = true;
    while (z < to && !isBlank(get(z))) z++;
  } else if (/^ {0,3}\$\$ *$/.test(l)) {
    let k = z;
    while (k < to && !isBlank(get(k)) && !/^ {0,3}\$\$ *$/.test(get(k))) k++;
    if (k < to && k > z && !isBlank(get(k))) { z = k + 1; html = true; }
  }
  const body = () => { const out = []; for (let k = i; k < z; k++) out.push(get(k)); return out; };
  if (html) {
    const ta = takeAttrs(trimTail(body().join("\n")));
    return { z, inl: [{ text: ta.text.replace(/^ +/, ""), md: true }], attrs: ta.attrs };
  }
  while (z < to && !isBlank(get(z)) && !startsItem(get(z)) && !startsBlock(get, z, to) && !/^ {0,3}={2,} *$/.test(get(z))) z++;
  const ta = takeAttrs(trimTail(body().join("\n")));
  // A line of = under words makes them a heading 1, a line of - under one line a heading 2. (Under a sentence that ends,
  // --- is a line across the page, which is what it was meant as.)
  const under = z < to ? /^ {0,3}(={2,}|-{3,}) *$/.exec(get(z)) : null;
  if (under && !REF_DEF.test(get(z - 1)) && (under[1][0] === "=" || (z === i + 1 && !/[.,:;]\s*$/.test(l)))) {
    return { z: z + 1, type: under[1][0] === "=" ? "h1" : "h2", inl: endRuns(parseInline(ta.text.replace(/^ +/gm, ""))), attrs: ta.attrs };
  }
  // (Nothing but <br>: kept as it is, or the empty line it makes would be gone.)
  const inl = parseFlow(ta.text.split("\n"), { shape: false });
  return { z, inl: inl.length ? inl : [{ text: trimBlank(ta.text), md: true }], attrs: ta.attrs };
}

// Spaces and tabs at both ends, and only those: a no-break or an ideographic space is part of the words.
const trimBlank = (s) => trimTail(s.replace(/^[ \t]+/, ""));

// The cells of a table row. \| is a | in a cell, whatever is around it (GitHub reads it the same), so cellText undoes it
// exactly. A | inside inline code splits nothing either, as docs saved before wrote it, nor one inside a mark of ours
// ([[select: To do | Done]]) or a link's words, address or title ([a | b](url "c | d")), unless the row only has the
// columns it should (n) when it does: | don`t | won`t | is two cells, not one with code in it.
function rowCells(t, n = 0, strict = false) {
  let s = t;
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  // Where a mark or a link that starts at i ends (just past it), or -1. Each search goes on from where the last one
  // stopped, so a row full of [[ or [ that never close is read once.
  let noMark = -1, noLink = -1;
  const markEnd = (i) => {
    if (i < noMark) return -1;
    const e = s.indexOf("]]", i + 2);
    if (e < 0) { noMark = s.length; return -1; }
    return e + 2;
  };
  const linkEnd = (i) => {
    if (i < noLink) return -1;
    const m = s.indexOf("](", i + 1), nl = s.indexOf("[", i + 1);
    if (m < 0) { noLink = s.length; return -1; }
    if (nl >= 0 && nl < m) return -1;                       // another [ first: this one is words
    const e = s.indexOf(")", m + 2);
    if (e < 0) { noLink = s.length; return -1; }
    return e + 1;
  };
  const split = (code) => {
    const out = [];
    let cur = "";
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === "\\" && s[i + 1] === "|") { cur += "|"; i++; continue; }
      if (c === "\\" && (s[i + 1] === "`" || (s[i + 1] === "\\" && s[i + 2] !== "|"))) { cur += c + s[++i]; continue; }
      if (c === "[" && code) {
        const to = s[i + 1] === "[" ? markEnd(i) : linkEnd(i);
        if (to > 0 && s.slice(i, to).includes("|")) { cur += s.slice(i, to).replace(/\\\|/g, "|"); i = to - 1; continue; }
      }
      if (c === "`" && code) {
        let k = i; while (s[k] === "`") k++;
        const e = codeEnd(s, i, k - i), to = e < 0 ? k : e + (k - i);
        cur += s.slice(i, to).replace(/\\\|/g, "|");
        i = to - 1;
        continue;
      }
      if (c === "|") { out.push(cur); cur = ""; continue; }
      cur += c;
    }
    out.push(cur);
    return out.map(trimBlank);
  };
  if (strict) return split(false);
  const cells = split(true);
  if (!n || cells.length === n || !/[`[]/.test(s)) return cells;
  const plain = split(false);
  return plain.length === n ? plain : cells;
}
// A table's line with each | inside `code` escaped (GitHub splits a row at every | that isn't).
function codePipes(line) {
  let out = "";
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\") { out += line[i] + (line[i + 1] ?? ""); i++; continue; }
    if (line[i] !== "`") { out += line[i]; continue; }
    let k = i; while (line[k] === "`") k++;
    const e = codeEnd(line, i, k - i);
    if (e < 0) { out += line.slice(i, k); i = k - 1; continue; }
    const to = e + (k - i);
    out += line.slice(i, to).replace(/(^|[^\\])\|/g, "$1\\|").replace(/(^|[^\\])\|/g, "$1\\|");
    i = to - 1;
  }
  return out;
}
// A cell's Markdown as it stands in its row.
const cellText = (md) => md.replace(/\|/g, "\\|");

// ---------- blocks: serialize

// A line of a paragraph that would read as something else gets a backslash. later: not the first line, where a line of
// = or a table's |---| would make something of the line above it.
function guardLine(s, later = false) {
  if (/^ *\d{1,9}[.)](\s|$)/.test(s)) return s.replace(/^( *\d{1,9})([.)])/, "$1\\$2");
  if (/^ *\[\^[A-Za-z0-9_-]{1,32}\]:/.test(s)) return s.replace("]:", "]\\:");
  if (/^( *)(#{1,6}(\s|$)|[-+*](\s|$)|>|~~~|\|)/.test(s) || DIVIDER.test(s) || /^\s*\{(header|borders|width|total)=/.test(s) || (later && (/^ *=+ *$/.test(s) || (SEPARATOR.test(s) && s.includes("-"))))) {
    const k = s.search(/\S/);
    return s.slice(0, k) + "\\" + s.slice(k);
  }
  return s;
}
const guardLater = (l) => l.split(MD_NL + MD_Z).map((x, k) => (k ? guardLine(x, true) : x)).join(MD_NL + MD_Z);
// (A picture alone on a later line would be a block of its own: the line break before it is written <br>.)
const ALONE = /^ *(?:!\[[^\]]*\]\([^)]*\)|\uFDD0?<img\s[^>]*>\uFDD1?)\s*$/i;
// (Spaces that start a block have no Markdown; a tab there, from a Word file, is written &#9; so it stays a tab.)
// A line that is a heading, [line, its #s, its words] without #s that close it, else null:
// /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/, in one pass over a long run of spaces.
export function headingOf(l) {
  const m = /^ {0,3}(#{1,6})(?:([ \t]+)|$)/.exec(l);
  if (!m || /[\r\u2028\u2029]/.test(l)) return null;
  return [l, m[1], m[2] && l.slice(m[0].length).replace(/(?<![ \t])[ \t]+$/, "").replace(/(?<![ \t])[ \t]+#+$/, "")];
}
const edgeTabs = (w) => w.replace(/ /g, "").replace(/\t/g, "&#9;");
const guardStart = (s) => s.replace(/^[ \t]+/, edgeTabs).split(/(\\\n|\uFDD3)/).map((l, k, all) => (k % 2 ? (l !== GAP && ALONE.test(all[k + 1]) ? "<br>" : l) : guardLater(guardLine(l, k > 0)))).join("");
function guardEnd(s) {
  // A line break at the very end of a block has no Markdown: written out it would come back as a stray backslash.
  s = s.replace(/(?:(?:\\\n|\uFDD3)[ \t]*)+$/, "");
  s = s.replace(/(?<![ \t])[ \t]+$/, (w) => (w.includes("\t") ? edgeTabs(w) : w));
  s = ATTR_TAIL.test(s) ? s.replace(/\{([^{}]*)\}[ \t]*$/, "\\{$1}") : s;
  return s;
}

function attrTail(b, extra = {}) {
  const a = { ...(b.attrs || {}), ...extra };
  const s = attrText(a, BLOCK_ATTRS);
  return s ? ` {${s}}` : "";
}

// (What is kept as written still has its marks around it here: the caller takes them off with unguard.)
const guarded = (runs, opts = {}) => writeWords(settle(runs), opts);
const inlineText = (runs) => serializeInline(runs || []);

// One block on its own (lists start at 1), at an indent relative to base. Words kept as they were written are escaped
// instead when they'd no longer read back as the same block (its words changed around them).
export function serializeBlock(b, { rel = 0, number = 1, lead = "", paren = false } = {}) {
  const text = writeBlock(b, { rel, number, lead, paren });
  if (!b.inl?.some((r) => r.md)) return text;
  const alone = writeBlock(b, { rel: 0, number: 1, lead: "" });
  const back = parseDoc(b.type === "toggle" ? alone + "\n\n</details>" : alone);
  const same = back.length === 1 && back[0].type === b.type && !!back[0].checked === !!b.checked && (back[0].attrs?.align || "") === (b.attrs?.align || "") && sameWords(back[0].inl, b.inl, {})
    && writeBlock({ ...back[0], indent: 0 }, { rel: 0, number: back[0].start ?? 1, lead: "" }) === alone;
  return same ? text : writeBlock({ ...b, inl: plainly(b.inl) }, { rel, number, lead });
}

function writeBlock(b, { rel, number, lead, paren = false }) {
  // (bare: for a reader that knows only plain Markdown, so no settings: plainMarkdown in doc-text.js.)
  const tail = (extra) => (b.bare ? "" : attrTail(b, extra));
  switch (b.type) {
    case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": {
      // A heading is one line in Markdown: a line break in it is kept as <br>.
      const t = unguard(guardEnd(guarded(b.inl, { table: true }).replace(/(?<![ \t]|(?<!\\)<br>)(?:(?<!\\)<br>|[ \t])+$/, "")).replace(/(^|\s)#(#*)$/, "$1\\#$2")).replace(/\n/g, " ");
      return `${"#".repeat(Number(b.type[1]))} ${t}${t ? tail() : ""}`.replace(/(?<! ) +$/, "");
    }
    case "p": {
      const t = unguard(guardEnd(guardStart(guarded(b.inl))));
      if (!t) return "";
      return t + tail(rel > 0 ? { indent: rel } : {});
    }
    case "bullet": case "number": case "check": {
      const marker = b.type === "number" ? `${number}${paren || b.paren ? ")" : "."}` : "-";
      const pad = lead + " ".repeat(marker.length + 1);
      let t = guardEnd(guardStart(guarded(b.inl)));
      if (/^-[- ]*$/.test(t) && b.type === "bullet") t = "\\" + t;       // (- -- would be a line across the page)
      t = unguard(t);
      const box = b.type === "check" ? `[${b.checked ? "x" : " "}] ` : "";
      return `${lead}${marker} ${box}${t.replace(/\n(?!\n|$)/g, "\n" + pad)}${t ? tail() : ""}`.replace(/(?<! ) +$/, "");
    }
    case "quote": case "callout": {
      const words = guardEnd(guardStart(guarded(b.inl, { gaps: true })));
      let t = unguard(words) + (words ? tail(rel > 0 ? { indent: rel } : {}) : "");
      // (A list or code in a callout starts on the line after its kind.)
      if (b.type === "callout") t = `[!${b.bare ? (b.kind || "note").toUpperCase() : b.kind || "note"}]${words && (b.own || b.bare || words[0] === MD_A) ? "\n" : " "}${t}`;
      return ("> " + t.replace(/\n/g, "\n> ")).replace(/^> +$/gm, ">").replace(/(?<! ) +$/, "");
    }
    case "code": case "chart": case "diagram": {
      if (b.type === "code" && b.lang === "math" && b.dollars && !String(b.text || "").includes("$$")) return `$$\n${b.text || ""}\n$$`;
      const text = b.text || "", lang = ART_LANG[b.type] || b.lang || "";
      const info = lang + (lang && b.info ? " " + b.info : "");
      let f = info.includes("`") ? "~~~" : "```";
      while (text.includes(f)) f += f[0];
      return `${f}${info}\n${text}\n${f}`;
    }
    case "divider": return b.section ? `<!-- word-section ${b.section} -->` : b.page ? "<!-- pagebreak -->" : "---";
    case "toc": return b.depth ? `[[toc: ${b.depth}]]` : "[[toc]]";
    case "pending": return `[[pending:${` ${intentText(b.intent).replace(/[\\\]]/g, "\\$&")}`.trimEnd()}]]`;
    case "image": {
      if (b.video) return picMd(VIDEO.test(b.src) && b.alt ? b : { ...b, alt: "video" });
      // A picture made smaller is written as an <img> with its width, which GitHub and most readers show the same. (So is
      // one with no file ending described as "video", which would come back as a video.)
      if (b.width || b.float || b.more || isVideo(b.src, b.alt)) {
        const more = b.width ? String(b.more || "").replace(/(^|\s)(width|height)=("[^"]*"|\S+)/gi, "").trim() : b.more;
        return `<img src="${escHtml(b.src)}" alt="${escHtml(b.alt || "")}"${b.width ? ` width="${b.width}%"` : ""}${b.float ? ` align="${b.float}"` : ""}${b.title ? ` title="${escHtml(b.title)}"` : ""}${more ? " " + more : ""}>`;
      }
      return picMd(b);
    }
    case "footnote": {
      const [first, ...more] = unguard(guardEnd(guarded(b.inl, { gaps: true }).replace(/^([^\\\uFDD3]*(?:\\[^\n][^\\\uFDD3]*)*)([\s\S]*)$/, (_, a, rest) => a + guardStart(rest)))).split("\n\n");
      return [`[^${b.fid}]: ${first.replace(/\n/g, "\n  ")}`, ...more.map((x) => "    " + x.replace(/\n/g, "\n    "))].join("\n\n").replace(/(?<! ) +$/, "");
    }
    case "table": {
      const w = Math.max(1, ...b.rows.map((r) => r.length));
      const cell = (r) => (r ? cellText(serializeInline(r, { table: true })) : "");
      const line = (row) => `| ${Array.from({ length: w }, (_, k) => cell(row[k])).join(" | ")} |`.replace(/ {2}\|/g, " |");
      const al = Array.from({ length: w }, (_, k) => ({ center: ":---:", right: "---:", left: ":---" }[b.aligns?.[k]] || "---"));
      const out = [line(b.rows[0] || []), `| ${al.join(" | ")} |`, ...b.rows.slice(1).map(line)];
      const a = attrText({ header: b.header === false ? "off" : null, borders: b.borders && b.borders !== "all" ? b.borders : null, width: b.width === "full" ? "full" : null, total: b.total ? "on" : null }, TABLE_ATTRS);
      if (a && !b.bare) out.push(`{${a}}`);
      return out.join("\n");
    }
    case "toggle": return `<details${b.open ? " open" : ""}${rel > 0 && !b.bare ? ` data-indent="${rel}"` : ""}><summary>${serializeInline(b.inl || [], { table: true })}</summary>`;
    default: return "";
  }
}

// The key of a block for comparing versions: what it says and where, without its source.
export function blockKey(b) {
  if (b.type === "toggle") return `toggle|${b.indent}|${b.open ? 1 : 0}|${inlineText(b.inl)}`;
  return `${b.type}|${b.indent || 0}|${serializeBlock({ ...b, raw: null }, { rel: 0 })}`;
}

export function serializeDoc(blocks) {
  const parts = [];
  serBlocks(blocks || [], 0, blocks?.length || 0, 0, parts, true);
  let out = "";
  for (let k = 0; k < parts.length; k++) {
    if (k) out += joinOf(parts[k - 1], parts[k]);
    out += parts[k].text;
  }
  return out ? out + "\n" : "";
}

// List items of one list sit on consecutive lines; a list of another kind right after one starts after a blank line.
const joinOf = (a, b) => ((a.tight && b.tight && !b.brk) || (b.snug != null && a.was === b.snug) ? "\n" : "\n\n");

function serBlocks(blocks, from, to, base, parts, top) {
  let stack = [];       // the content columns of the list items above, by level
  let num = [];         // the next number per level
  let kinds = [];       // the list type last seen per level
  let renum = [], parens = [];       // per level: the list's first number changed, so its items write their numbers again
  for (let i = from; i < to; i++) {
    const b = blocks[i];
    const rel = Math.max(0, (b.indent || 0) - base);
    // A block under a list item is written indented under the item's words, so the list goes on after it (2. after 1.,
    // here and in any other Markdown reader). A quote, a callout or a toggle set in with Tab says so itself instead.
    const inItem = !LIST_TYPES.includes(b.type) && rel > 0 && stack.length >= rel && !b.loose && (b.pad != null || !["quote", "callout", "toggle"].includes(b.type));
    const pad = inItem ? stack[rel - 1] : 0;
    // Set in by four spaces it was words only right under the block above: after an empty line it would read as code.
    const code = b.snug != null && b.type !== "code" && parts.at(-1)?.was !== b.snug && indentOf(b.raw || "") >= 4;
    const asWas = top && b.raw && !b.dirty && !code && (inItem ? b.pad === pad : rel === 0);
    const put = (text) => {
      if (text) parts.push({ text: asWas || !pad ? text : text.replace(/^(?=.)/gm, " ".repeat(pad)), ...(asWas && text === b.raw ? { was: b.raw, snug: b.snug } : {}) });
      // After a paragraph or a toggle in an item its list counts on; after another block the editor starts it again
      // (its next item says where).
      const on = inItem && (b.type === "p" || b.type === "toggle");
      stack = inItem ? stack.slice(0, rel) : [];
      num = on ? num.slice(0, rel) : []; kinds = on ? kinds.slice(0, rel) : []; renum = on ? renum.slice(0, rel) : [];
    };
    if (b.type === "toggle") {
      let j = i + 1;
      while (j < to && (blocks[j].indent || 0) > (b.indent || 0)) j++;
      const kidBlocks = blocks.slice(i + 1, j);
      if (asWas && kidBlocks.length === (b.kidCount || 0) && kidBlocks.every((k) => k.fromSrc === b && !k.dirty)) put(b.raw);
      else {
        const kids = [];
        serBlocks(blocks, i + 1, j, (b.indent || 0) + 1, kids, false);
        const inner = kids.map((p, k) => (k ? joinOf(kids[k - 1], p) : "") + p.text).join("");
        const text = serializeBlock(b, { rel: inItem ? 0 : rel }) + (inner ? `\n\n${inner}\n\n</details>` : "\n\n</details>");
        parts.push({ text: text.replace(/^(?=.)/gm, " ".repeat(pad)) });
        put("");
      }
      i = j - 1;
      continue;
    }
    if (LIST_TYPES.includes(b.type)) {
      const lvl = Math.min(rel, stack.length);
      const under = stack[lvl];     // where the item before at this level has its words
      stack = stack.slice(0, lvl);
      num = num.slice(0, lvl + 1);
      kinds = kinds.slice(0, lvl + 1);
      renum = renum.slice(0, lvl + 1);
      parens = parens.slice(0, lvl + 1);
      const first = b.type === "number" && (kinds[lvl] !== "number" || num[lvl] == null);
      if (first) { num[lvl] = b.start ?? 1; parens[lvl] = !!b.paren; }
      // A list of another kind (bulleted, numbered, checklist) right after one starts after a blank line, so the
      // Markdown keeps them apart as the editor does.
      // (So does a list that starts at 1000 or more: right under words, 1986. is a year.)
      const brk = (kinds[lvl] != null && kinds[lvl] !== b.type) || (first && num[lvl] > 999);
      kinds[lvl] = b.type;
      const lead = lvl ? " ".repeat(stack[lvl - 1]) : "";
      const n = num[lvl] ?? 1;
      // An item is written as it was while it still reads at its level there. The first number of a list is where it
      // counts from. An item that has become first (the one before it gone, or a paragraph put in between) writes the
      // number the editor shows, not its old one.
      const reuse = top && b.raw && !b.dirty && lvl === rel && indentOf(b.raw) >= lead.length && !(indentOf(b.raw) >= under)
        && !(b.type === "number" && (first || renum[lvl]) && parseInt(b.raw.trimStart(), 10) !== n);
      if (first) renum[lvl] = !!b.raw && parseInt(b.raw.trimStart(), 10) !== n;
      const text = reuse ? b.raw : serializeBlock(b, { rel, number: n, lead, paren: b.type === "number" && !!parens[lvl] });
      if (b.type === "number") num[lvl] = n + 1;
      const lm = LIST_RE.exec(text.split("\n")[0]);
      // The item's words start where the parser reads them: after the marker and its spaces (Pandoc writes "1.  a").
      stack.push(lm ? lm[1].length + lm[2].length + Math.max(1, lm[3].length) : lead.length + 2);
      parts.push({ text, tight: true, brk, ...(reuse ? { was: b.raw, snug: b.snug } : {}) });
      continue;
    }
    // Settings at the top of a file (front matter) are that only there.
    if (b.front && b.type === "code") {
      const text = `${b.front}\n${b.text || ""}\n${b.front}`;
      if (top && i === 0 && asWas) { put(b.raw); continue; }
      if (top && i === 0 && b.lang === (b.front === "---" ? "yaml" : "toml") && frontMatter(text.split("\n"), []) === text.split("\n").length) { put(text); continue; }
      put(serializeBlock({ ...b, raw: null }, { rel: inItem ? 0 : rel }));
      continue;
    }
    put(asWas ? b.raw : serializeBlock(b, { rel: inItem ? 0 : rel }));
  }
}

// ---------- a doc's words and headings

export function wordCount(blocks) {
  let words = 0, chars = 0;
  for (const b of blocks) {
    const t = b.type === "table" ? b.rows.flat().map(readText).join(" ") : b.type === "code" ? b.text : readText(b.inl);
    if (!t) continue;
    chars += t.replace(/\s/g, "").length;
    words += (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) || []).length;
  }
  return { words, chars };
}

export function slug(text) {
  return String(text).toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s+/g, "-").slice(0, 60) || "section";
}

export function headings(blocks) {
  const out = [];
  const seen = new Map();
  blocks.forEach((b, i) => {
    if (!/^h[1-6]$/.test(b.type)) return;
    const text = readText(b.inl).trim();
    let s = slug(text);
    const n = seen.get(s) || 0;
    seen.set(s, n + 1);
    if (n) s += "-" + n;
    out.push({ level: Number(b.type[1]), text, slug: s, index: i });
  });
  return out;
}

// The headings a table of contents lists: all of them, or down to its depth.
export const tocOf = (hs, b) => (b.depth ? hs.filter((h) => h.level <= b.depth) : hs);

// ---------- HTML, for export and the clipboard

export function escHtml(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// A picture in the line, as the export and the editor draw it (more: attributes for the editor). One that is really a
// video plays there.
export function picHtml(r, assetUrl = (s) => s, more = "") {
  const size = /^=(\d*)x(\d*)$/.exec(r.dim || "");
  const a = `src="${escHtml(assetUrl(r.src))}"${r.title ? ` title="${escHtml(r.title)}"` : ""}${size?.[1] ? ` width="${size[1]}"` : ""}${size?.[2] ? ` height="${size[2]}"` : ""}${more ? " " + more : ""}`;
  return VIDEO.test(r.src) ? `<video ${a} controls preload="metadata"></video>` : `<img ${a} alt="${escHtml(r.alt || "")}">`;
}

// refs: the footnotes pointed to so far, on a page where a note leads back to its place.
// math: (tex, {display}) => MathML for an equation in a line; without it its LaTeX between dollars, as code.
export function inlineHtml(runs, { footnotes = null, assetUrl, refs = null, math = null } = {}) {
  let out = "";
  for (const r of normRuns(runs)) {
    if (r.atom === "fn") {
      const n = escHtml(footnotes?.get(r.id) ?? r.id), id = escHtml(r.id), first = refs && !refs.has(r.id);
      if (first) refs.add(r.id);
      out += `<sup class="fn-ref"${first ? ` id="fnref-${id}"` : ""}><a href="#fn-${id}" aria-label="Footnote ${n}">${n}</a></sup>`;
      continue;
    }
    let h = r.atom === "date" ? `<time datetime="${escHtml(r.value)}">${escHtml(prettyDate(r.value))}</time>`
      : r.atom === "select" ? `<span class="select">${escHtml(r.options[r.selected] ?? "")}</span>`
        : r.atom === "img" ? picHtml(r, assetUrl) : r.atom === "math" ? (math ? `<span class="math-in">${math(r.tex, { display: false })}</span>` : `<code>${escHtml(`$${r.tex}$`)}</code>`) : escHtml(r.text).replace(/\n/g, "<br>").replace(/\t/g, '<span class="tab">\t</span>');
    if (r.code) h = `<code>${h}</code>`;
    if (r.u) h = `<u>${h}</u>`;
    if (r.s) h = `<s>${h}</s>`;
    if (r.i) h = `<em>${h}</em>`;
    if (r.b) h = `<strong>${h}</strong>`;
    const st = [];
    if (r.color) st.push(`color:${cssColor(r.color)}`);
    if (r.bg) st.push(`background:${cssColor(r.bg, true)}`);
    if (r.font) st.push(`font-family:${cssFont(r.font)}`);
    if (r.size) st.push(`font-size:${Number(r.size)}pt`);
    if (st.length) h = `<span style="${escHtml(st.join(";"))}">${h}</span>`;
    if (r.link && safeHref(r.link)) h = `<a href="${escHtml(r.link)}"${r.tip ? ` title="${escHtml(r.tip)}"` : ""}>${h}</a>`;
    out += h;
  }
  return out;
}

export function prettyDate(v) {
  const d = new Date(v + "T12:00:00");
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// Named colours of the text bar, and any CSS colour as it is. Each can be read on every highlight, callout and commented word
// (test/contrast-doc.test.mjs); doc.css has the same ones for the page.
export const COLORS = dict({
  gray: "#4f5666", red: "#a3301f", orange: "#8f4500", yellow: "#6f5400", green: "#0f6b38", blue: "#2a52c2", purple: "#6a32bd", pink: "#9c2b69",
});
export const HIGHLIGHTS = dict({
  gray: "#e9ebef", red: "#fde2e1", orange: "#fde9d4", yellow: "#fff3b0", green: "#dcf3e4", blue: "#dfe9ff", purple: "#ece2fd", pink: "#fbe0ef",
});
export function cssColor(c, bg = false) {
  const v = String(c || "");
  const named = (bg ? HIGHLIGHTS : COLORS)[v] || (bg ? COLORS : HIGHLIGHTS)[v] && (bg ? HIGHLIGHTS[v] : COLORS[v]);
  if (named) return named;
  return /^(#[0-9a-f]{3,8}|[a-z]{3,20}|(rgb|hsl)a?\([\d\s.,%]+\))$/i.test(v) ? v : "inherit";
}
export function cssFont(f) {
  const v = String(f || "");
  if (v === "serif") return "var(--doc-serif, Georgia, serif)";
  if (v === "sans") return "var(--doc-sans, system-ui, sans-serif)";
  if (v === "mono") return "ui-monospace, Menlo, monospace";
  return `"${v.replace(/["\\;{}<>]/g, "")}"`;
}

// The footnotes of a block, in a table's cells too, and each one's number in reading order: {id -> "1"}.
export const notesIn = (b) => [...(b.inl || []), ...(b.rows || []).flat(2)].filter((r) => r.atom === "fn");
export function noteNumbers(blocks) {
  const out = new Map();
  for (const b of blocks) for (const r of notesIn(b)) if (!out.has(r.id)) out.set(r.id, String(out.size + 1));
  return out;
}

// What a callout is called: "Warning".
export const calloutName = (kind) => { const k = String(kind || "note"); return escHtml(k[0].toUpperCase() + k.slice(1)); };

// A line in italics, or one that starts "Table 2:", "Figure 1." or the like: a caption, kept on one page with what it names.
export const isCaption = (runs) => { const w = (runs || []).filter((r) => r.atom || r.text.trim()); return w.length > 0 && (w.every((r) => r.i) || /^(table|figure|fig\.|chart)\s*\d+\s*[.:]/i.test(readText(runs).trim())); };

// A whole tab as HTML (the export and the printout). assetUrl(src) turns assets/x.png into a link; art: how charts and
// diagrams go in (artHtml in doc-art.js). What is still to come (a placeholder) is left out. page: a page of its own, where
// a footnote leads back to its place (words copied into another app have no such link).
// Whether words run from the right: their first letter says it, as in an editor (dates and numbers don't).
const RTL_LETTER = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
export function isRtl(runs) {
  for (const r of runs || []) { const m = !r.atom && /\p{L}/u.exec(r.text || ""); if (m) return RTL_LETTER.test(m[0]); }
  return false;
}
const dirOf = (runs) => (isRtl(runs) ? ' dir="rtl"' : "");
// A word no column can hold: its cell may break it anywhere (others keep their words whole).
const LONG_WORD = 28, MANY_COLUMNS = 8;
const longIn = (runs) => (runs || []).some((r) => !r.atom && new RegExp(`\\S{${LONG_WORD}}`).test(r.text || ""));

// math: (tex, {display}) => MathML, for equations (viewer/doc-math.js); without it an equation is its LaTeX as code.
// lines: what parseDoc filled (block -> its line): each block's element says it, data-l="12" (the first is 1).
export function docHtml(blocks, { assetUrl = (s) => s, art = {}, page = false, math = null, pages = null, lines = null } = {}) {
  blocks = blocks.filter((b) => b.type !== "pending");
  const fnNum = noteNumbers(blocks);
  return htmlRange(blocks, 0, blocks.length, 0, { opt: { footnotes: fnNum, assetUrl, refs: page ? new Set() : null, math }, hs: headings(blocks), assetUrl, fnNum, art, math, pages, lines });
}

function htmlRange(blocks, from, to, base, ctx) {
  const { opt, hs, assetUrl, fnNum } = ctx;
  const out = [];
  const lists = [];                 // the open lists: "ol", "ul" or "ul.checks"
  const counts = [];                // per level: the list kind and how many items it has had
  const item = [];                  // per level: whether its last item is still open (a deeper list stands in it)
  const closeItem = (lvl) => { if (item[lvl]) out[out.length - 1] += "</li>"; item[lvl] = false; };
  const closeList = () => { closeItem(lists.length); out.push(`</${lists.pop().split(".")[0]}>`); };
  const closeLists = () => { while (lists.length) closeList(); };
  const line = (b) => { const n = ctx.lines?.get(b); if (n != null) out[out.length - 1] = out[out.length - 1].replace(/^<[a-z]\w*/, (t) => `${t} data-l="${n + 1}"`); };
  const style = (b, ind) => {
    const st = [];
    if (b.attrs?.align) st.push(`text-align:${b.attrs.align}`);
    if (b.attrs?.spacing) st.push(`line-height:${1.5 * b.attrs.spacing}`);
    if (ind && !LIST_TYPES.includes(b.type)) st.push(`margin-left:${ind * 24}px`);
    return st.length ? ` style="${st.join(";")}"` : "";
  };
  for (let i = from; i < to; i++) {
    const b = blocks[i];
    const ind = Math.max(0, (b.indent || 0) - base);
    if (LIST_TYPES.includes(b.type)) {
      // A checklist is a list of its own: a bulleted list and a checklist next to each other stay apart.
      const tag = b.type === "number" ? "ol" : b.type === "check" ? "ul.checks" : "ul";
      const lvl = ind + 1;
      while (lists.length > lvl) closeList();
      if (lists.length === lvl && lists[lvl - 1] !== tag) closeList();
      while (lists.length < lvl) {
        lists.push(tag);
        // A numbered list picks up its count again after a paragraph under one of its items.
        const at = lists.length - 1, from = tag === "ol" ? (counts[at]?.tag === "ol" ? counts[at].n + 1 : lists.length === lvl ? b.start ?? 1 : 1) : 1;
        // A level opened only to hold a deeper item keeps the count it had (a numbered list goes on after it).
        if (at === lvl - 1 || !counts[at]) counts[at] = { tag, n: from - 1 };
        out.push(`<${tag.split(".")[0]}${b.type === "check" ? ' class="checks"' : tag === "ol" && b.paren ? ' class="paren"' : ""}${dirOf(b.inl)}${from !== 1 ? ` start="${from}"` : ""}>`);
      }
      counts.length = lvl; counts[lvl - 1].n++;
      closeItem(lvl);
      const box = b.type === "check" ? `<input type="checkbox" aria-label="To-do" disabled${b.checked ? " checked" : ""}> ` : "", words = inlineHtml(b.inl, opt);
      // (What is done is struck through in a box of its own: the list under it isn't.)
      out.push(`<li${b.checked ? ' class="done"' : ""}${dirOf(b.inl)}${style(b, ind)}>${box}${b.checked ? `<span>${words}</span>` : words}`);
      line(b);
      item[lvl] = true;
      continue;
    }
    if (b.type === "p" && !b.loose && ind > 0 && counts.length >= ind) { closeLists(); counts.length = ind; out.push(`<p${dirOf(b.inl)}${style(b, ind)}>${inlineHtml(b.inl, opt) || "<br>"}</p>`); line(b); continue; }
    closeLists(); counts.length = 0;
    switch (b.type) {
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": {
        const h = hs.find((x) => x.index === i);
        out.push(`<${b.type} id="${escHtml(h?.slug || "")}"${dirOf(b.inl)}${style(b, 0)}>${inlineHtml(b.inl, opt)}</${b.type}>`);
        break;
      }
      case "p": {
        // A caption right above a table stays on its page; one right under a table goes with it (PRINT_BREAKS).
        const cls = [isCaption(b.inl) ? (blocks[i + 1]?.type === "table" ? "cap-next" : blocks[i - 1]?.type === "table" ? "cap-after" : "") : "", PARA_STYLES.includes(b.attrs?.style) ? b.attrs.style : ""].filter(Boolean).join(" ");
        const cap = cls ? ` class="${cls}"` : "";
        out.push(`<p${cap}${dirOf(b.inl)}${style(b, ind)}>${inlineHtml(b.inl, opt) || "<br>"}</p>`); break;
      }
      case "quote": out.push(`<blockquote${dirOf(b.inl)}${style(b, ind)}>${inlineHtml(b.inl, opt)}</blockquote>`); break;
      case "callout": out.push(`<div class="callout ${escHtml(b.kind)}" role="note" aria-label="${calloutName(b.kind)}"${dirOf(b.inl)}${style(b, ind)}>${inlineHtml(b.inl, opt)}</div>`); break;
      case "code":
        if (b.lang === "math" && ctx.math) { out.push(`<div class="math"${style(b, ind)}>${ctx.math(b.text || "", { display: true })}</div>`); break; }
        out.push(`<pre><code${b.lang ? ` class="language-${escHtml(b.lang)}"` : ""}>${escHtml(b.text)}</code></pre>`); break;
      case "chart": case "diagram": out.push(artHtml(b, ctx.art)); break;
      case "divider": out.push(b.page ? '<hr class="pagebreak">' : "<hr>"); break;
      // On paper, the page each heading is on (pages: {slug: n}, from a first printing), after a line of dots.
      case "toc": out.push(`<nav class="toc${ctx.pages ? " paged" : ""}" aria-label="Contents">${opt.refs ? '<p class="toc-title">Contents</p>' : ""}<ul>${tocOf(hs, b).map((h) => `<li class="l${h.level}"><a href="#${escHtml(h.slug)}"><span>${escHtml(h.text)}</span>${ctx.pages?.[h.slug] ? `<span class="toc-pg">${ctx.pages[h.slug]}</span>` : ""}</a></li>`).join("")}</ul></nav>`); break;
      case "image": {
        // The line in italics under a picture is its caption: the two stay on one page.
        const cap = blocks[i + 1]?.type === "p" && isCaption(blocks[i + 1].inl) ? ' class="cap"' : "";
        out.push(b.video ? `<figure${cap}><video src="${escHtml(assetUrl(b.src))}" controls></video></figure>` : `<figure${cap}${b.float ? ` style="float:${b.float};width:${b.width || 50}%;margin:4px ${b.float === "left" ? "18px 8px 0" : "0 8px 18px"}"` : ""}><img src="${escHtml(assetUrl(b.src))}" alt="${escHtml(b.alt)}"${b.float ? ` style="width:100%;display:block"` : b.width ? ` style="width:${b.width}%;margin:0 auto;display:block"` : ""}></figure>`);
        break;
      }
      case "toggle": {
        let j = i + 1;
        while (j < to && (blocks[j].indent || 0) > (b.indent || 0)) j++;
        out.push(`<details${b.open ? " open" : ""}${dirOf(b.inl)}${style(b, ind)}><summary>${inlineHtml(b.inl, opt)}</summary>\n${htmlRange(blocks, i + 1, j, (b.indent || 0) + 1, ctx)}\n</details>`);
        i = j - 1;
        break;
      }
      case "footnote": if (opt.refs && blocks[i - 1]?.type !== "footnote") out.push('<p class="notes-title">Notes</p>');
        out.push(`<p class="footnote" id="fn-${escHtml(b.fid)}"${dirOf(b.inl)}><sup>${escHtml(fnNum.get(b.fid) ?? b.fid)}</sup> ${inlineHtml(b.inl, opt)}${opt.refs?.has(b.fid) ? ` <a class="back" href="#fnref-${escHtml(b.fid)}" aria-label="Back to the text">↩</a>` : ""}</p>`); break;
      case "table": {
        const cls = [b.borders && b.borders !== "all" ? `borders-${b.borders}` : "", b.width === "full" ? "full" : "", Math.max(0, ...b.rows.map((r) => r.length)) > MANY_COLUMNS ? "many" : "", Math.max(0, ...b.rows.map((r) => r.length)) > 11 ? "lots" : ""].filter(Boolean).join(" ");
        const rows = b.rows.map((r, ri) => `<tr>${r.map((c, ci) => {
          const tag = ri === 0 && b.header !== false ? "th" : "td";
          const al = b.aligns?.[ci] ? ` style="text-align:${b.aligns[ci]}"` : "";
          return `<${tag}${longIn(c) ? ' class="long"' : ""}${dirOf(c)}${al}>${inlineHtml(c, opt)}</${tag}>`;
        }).join("")}</tr>`);
        // (Its header row in a thead: a table that goes on over the page says it again there.)
        const head = b.header !== false && rows.length > 1 ? `<thead>${rows.shift()}</thead>` : "";
        out.push(`<table${cls ? ` class="${cls}"` : ""}${dirOf(b.rows[0]?.find((c) => c.length))}>${head}<tbody>${rows.join("")}</tbody></table>`);
        break;
      }
    }
    line(b);
  }
  closeLists();
  return out.join("\n");
}

// Where a page may end, on paper. A heading keeps with what it is over. A table keeps its header row with two rows under it
// and says it again on the next page (on a wide page it stands a pixel in, or the paper's edge cuts its right line off). A row, a picture with its caption, a callout and a quote stay whole (one longer than
// a page still goes on). A tall diagram is no higher than most of the page; a width it is given counts from the biggest
// that fits (onPaper in doc-art.js). Chrome cuts off what a box would scroll to: code doesn't scroll on paper, its long lines wrap.
const PRINT_BREAKS = `
h1,h2,h3,h4,h5,h6,.doc-title{break-after:avoid;break-inside:avoid}p,li{orphans:2;widows:2}
thead{display:table-header-group;break-inside:avoid}tr,figure,.callout,blockquote{break-inside:avoid}
thead,tbody>tr:first-child{break-after:avoid}figure.cap,p.cap-next{break-after:avoid;break-inside:avoid}p.cap-after{break-before:avoid}
figure img,figure video,figure.art>svg{max-height:85vh;object-fit:contain}
figure.art.diagram>img{max-height:${100 * PAPER_CAP.most}vh}figure.art.diagram[style]>img{max-height:calc(${100 * PAPER_CAP.asked}vh*var(--w,1))}
table.many{font-size:8pt}table.lots{font-size:6.5pt}table.many th,table.many td{padding:3px}
details.nums,.back{display:none}pre{overflow:visible;white-space:pre-wrap;overflow-wrap:anywhere}
hr.pagebreak{visibility:hidden;height:0;margin:0;border:0;break-after:page}
nav.toc{line-height:1.25;border-left:0;padding-left:0}figure img{border-radius:0}p.notes-title{break-after:avoid}`;
export const DOC_CSS = `.tab{white-space:pre;tab-size:3.25em}.math-in math{font-family:math;font-size:1.05em}.math-in merror{color:#b42318}.math{text-align:center;margin:6px 0;padding:.6em 0;font-size:1.25em;overflow-x:auto;overflow-y:hidden}.math math{font-family:math}.math merror{color:#b42318}.math merror mtext{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.8em}

body{margin:0;background:#fff;color:#1d2433;font:11pt/1.6 "Public Sans",system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
main{max-width:640px;margin:48px auto;padding:0 24px;overflow-wrap:break-word}main.wide{max-width:1040px}
h1,h2,h3,h4,h5,h6,.doc-title{font-family:"Source Serif 4",Georgia,"Times New Roman",serif;font-weight:500;line-height:1.25}
.doc-title{font-size:28pt;margin:0 0 18px}
h1{font-size:20pt;margin:28px 0 8px}h2{font-size:16pt;margin:22px 0 6px}h3{font-size:13pt;margin:18px 0 4px}h4{font-size:11.5pt;margin:16px 0 4px;font-weight:600}h5,h6{font-size:10.5pt;margin:14px 0 4px;font-weight:600}h6{color:#5b6472}
p{margin:6px 0}blockquote{margin:10px 0;padding:2px 14px;border-inline-start:3px solid #c9d1df;color:#4a5468}
.callout{margin:10px 0;padding-block:10px;padding-inline:38px 14px;border-radius:8px;background:#e8effc;position:relative}
.callout::before{content:"";position:absolute;inset-inline-start:13px;top:13px;width:16px;height:16px;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%232a5bd7' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='8.5'/%3E%3Cpath d='M12 11v5.5M12 7.8v.2'/%3E%3C/svg%3E") no-repeat center/16px}
.callout.tip{background:#e4f5ea}.callout.tip::before{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231e8a4c' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1.1 1.3 1.1 2.2h5c0-.9.5-1.7 1.1-2.2A6 6 0 0 0 12 3z'/%3E%3C/svg%3E")}
.callout.important{background:#efe8fc}.callout.important::before{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%237a3fd1' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4.5 5.5a1 1 0 0 1 1-1h13a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H10l-4.5 3.5v-3.5h0a1 1 0 0 1-1-1z'/%3E%3Cpath d='M12 7.8v4.2M12 14.3v.2'/%3E%3C/svg%3E")}
.callout.warning{background:#fdf0dc}.callout.warning::before{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23c2620a' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 4 2.8 19.5h18.4z'/%3E%3Cpath d='M12 10v4.5M12 16.8v.2'/%3E%3C/svg%3E")}
.callout.caution{background:#fdecea}.callout.caution::before{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23c0392b' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8.3 3.5h7.4l5.3 5.3v7.4l-5.3 5.3H8.3L3 16.2V8.8z'/%3E%3Cpath d='M12 8v5M12 15.8v.2'/%3E%3C/svg%3E")}
pre{background:#f4f5f7;border-radius:8px;padding:12px 14px;overflow:auto;font:10pt/1.5 ui-monospace,Menlo,Consolas,monospace}
code{font:0.92em ui-monospace,Menlo,Consolas,monospace;background:#f1f2f5;padding:1px 4px;border-radius:4px}pre code{background:none;padding:0}
table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #d8dde6;padding:6px 9px;text-align:start;vertical-align:top}
.long{overflow-wrap:anywhere}th{background:#f3f5f8;font-weight:600}table.borders-rows th,table.borders-rows td{border-width:0 0 1px}table.borders-none th,table.borders-none td{border:0}
hr{border:0;border-top:1px solid #d8dde6;margin:18px 0}img,video{max-width:100%;border-radius:6px}figure{margin:12px 0}figure.art{break-inside:avoid;margin:16px auto}figure.art>svg,figure.art>img{display:block;width:100%;height:auto;margin:0 auto;border-radius:0}figure.art.diagram>img{width:auto;max-width:100%}figure.art.diagram[style]>img{width:100%}figcaption{margin-top:6px;color:#5b6472;font-size:9.5pt;text-align:center}a>img,p img,li img,td img,th img{vertical-align:middle}h1,h2,h3,h4,h5,h6,table,pre,hr,blockquote,.callout{clear:both}
ol.paren>li::marker{content:counter(list-item) ") "}ul.checks{list-style:none;padding-left:4px}ul.checks ul.checks{padding-left:24px}li.done>span{color:#4f5666;text-decoration:line-through}
ol ol{list-style-type:lower-alpha}ol ol ol{list-style-type:lower-roman}ol ol ol ol{list-style-type:decimal}.footnote{font-size:9.5pt;color:#4a5468}sup{line-height:0}sup.fn-ref a{color:inherit;text-decoration:none}
p.subtitle{font-size:14pt;color:#4a5468;margin:-10px 0 18px}p.caption{font-size:9.5pt;font-style:italic;color:#4a5468}
p.toc-title,p.notes-title{font-family:"Source Serif 4",Georgia,"Times New Roman",serif;font-weight:500;font-size:16pt;line-height:1.25;color:#1d2433;margin:22px 0 6px}p.notes-title{border-top:1px solid #d8dde6;padding-top:12px}
nav.toc{margin:10px 0;padding:4px 0 4px 12px;border-left:2px solid #e3e7ee}nav.toc ul{list-style:none;padding:0;margin:0}nav.toc .l2{padding-left:16px}nav.toc .l3{padding-left:32px}nav.toc .l4,nav.toc .l5,nav.toc .l6{padding-left:48px}nav.toc a{color:#4a5468;text-decoration:none}nav.toc.paged a{display:flex;align-items:baseline}nav.toc.paged a::after{content:"";flex:1;order:1;border-bottom:1px dotted #aab1bd;margin:0 6px}nav.toc .toc-pg{order:2;font-variant-numeric:tabular-nums}
details{margin:6px 0}summary{cursor:pointer}a{color:#2a52c2}.back{text-decoration:none}details.nums{margin:6px 0 0;font-size:10pt}details.nums summary{color:#4a5468}details.nums table{width:auto;min-width:50%;margin:6px 0}time,.select{background:#eef1f6;border-radius:4px;padding:0 4px}
hr.pagebreak{border-top-style:dashed}
@media print{main,main.wide{margin:0 auto}main.wide{max-width:none;padding:0 1px}${PRINT_BREAKS}}
`;

// On paper the fonts the doc shows on screen (viewer/artifact.html loads the same): without them Chrome prints in
// whatever the server has (Georgia and the system font on a Mac, there drawn as Type 3, which copies and searches badly).
const PRINT_FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Public+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,500;0,8..60,600;1,8..60,400&display=block">';

// (No language is named: nobody says which one a doc is in, and a wrong one is read in the wrong voice.)
// paper: for print, "a4" or "letter": the page's size, and its number at the foot of each page.
export function docPage(title, blocks, { assetUrl, art = {}, wide = false, head = "", math = null, paper = null, pages = null } = {}) {
  const sheet = paper ? `<style>@page{size:${paper === "a4" ? "A4" : "letter"};margin:20mm 15mm 18mm;@bottom-center{content:counter(page);font:9pt system-ui,-apple-system,"Segoe UI",Arial,sans-serif;color:#6b7280}}</style>` : "";
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${escHtml(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${DOC_CSS}</style>${sheet}${paper ? PRINT_FONTS : ""}${head}</head>
<body><main${wide ? ' class="wide"' : ""}><h1 class="doc-title">${escHtml(title)}</h1>
${docHtml(blocks, { assetUrl, page: true, math, pages, art: { pageWidth: wide ? 1040 : 640, ...art } })}
</main></body></html>
`;
}

function unescHtml(s) {
  return String(s).replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'" })[e]);
}

// ---------- a table's total row (its {total=on}): the last row, each column of amounts added up

// An amount as people write it in a table: 1,200 · 1.200,50 · £40 · 12.5% · (30) · −4 · 3 k€. null when it isn't one.
export function amountOf(t) {
  const m = /^\s*([-+−(]?)\s*([€$£¥]?)\s*(\d[\d.,\s\u00a0\u202f]*)\s*(%|€|\$|£|k€|k|m|bn)?\s*(\)?)\s*$/i.exec(String(t || ""));
  if (!m) return null;
  let d = m[3].replace(/[\s\u00a0\u202f]/g, ""), dec = 0, group = false;
  const lc = d.lastIndexOf(","), ld = d.lastIndexOf(".");
  const decAt = lc > ld ? (/,\d{3}$/.test(d) && !d.includes(".") ? -1 : lc) : (ld >= 0 && !(/\.\d{3}$/.test(d) && lc < 0 && (d.match(/\./g) || []).length > 1) ? ld : -1);
  const sep = decAt >= 0 ? d[decAt] : null;
  group = /[.,]/.test(sep ? d.slice(0, decAt) : d);
  if (sep) { dec = d.length - decAt - 1; d = d.slice(0, decAt).replace(/[.,]/g, "") + "." + d.slice(decAt + 1); }
  else d = d.replace(/[.,]/g, "");
  const v = Number(d);
  if (!Number.isFinite(v)) return null;
  const neg = (m[1] === "-" || m[1] === "−" || (m[1] === "(" && m[5]));
  return { v: neg ? -v : v, dec, group, pre: m[2] || "", post: m[4] || "", comma: sep === "," };
}
// The amount written the way the column writes its own: the first one's sign and unit, the most decimals any has.
function amountText(v, like) {
  const dec = Math.max(...like.map((a) => a.dec)), group = like.some((a) => a.group), comma = like.some((a) => a.comma), f = like[0];
  let t = Math.abs(v).toFixed(dec);
  let [i, fr] = t.split(".");
  if (group) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, comma ? "." : ",");
  t = fr ? `${i}${comma ? "," : "."}${fr}` : i;
  return `${v < 0 ? "-" : ""}${f.pre}${t}${f.post && f.post.length > 1 ? " " : ""}${f.post}`;
}
// A table with a total row: in its last row, each column whose cells above (under the header) are all amounts, one at
// least, gets their sum; other cells of that row stay as written (its label: "Total"). Which columns: sumCols(b).
export function sumCols(b) {
  if (!b?.total || b.rows.length < 2) return [];
  const body = b.rows.slice(b.header === false ? 0 : 1, -1), w = Math.max(...b.rows.map((r) => r.length));
  return Array.from({ length: w }, (_, c) => c).filter((c) => {
    const ts = body.map((r) => plainRuns(r[c] || []).trim()).filter(Boolean);
    return ts.length > 0 && ts.every((t) => amountOf(t));
  });
}
// Rows an agent or another app wrote under the total row (it knows it by its label, Total) are rows of the table: the
// total row goes last again, so their amounts are kept and added up, not written over with the sum.
export const TOTAL_LABEL = /^(total|totals|sum|grand total|totaal|summe|gesamt)\b/i;
function totalLast(b) {
  const first = b.header === false ? 0 : 1, n = b.rows.length;
  let t = -1;
  for (let r = n - 1; r >= first; r--) if (TOTAL_LABEL.test(plainRuns(b.rows[r][0] || []).trim())) { t = r; break; }
  if (t < 0 || t === n - 1) return false;
  b.rows.push(...b.rows.splice(t, 1));
  return true;
}
export function sumRow(b) {
  if (!b?.total || b.rows.length < 2) return false;
  const cols = sumCols(b);
  const body = b.rows.slice(b.header === false ? 0 : 1, -1), last = b.rows[b.rows.length - 1];
  let changed = false;
  // (a column that has stopped being all amounts: its total was the sum of figures no longer there, and goes)
  last.forEach((cell, c) => { if (!cols.includes(c) && cell?.length === 1 && cell[0].b && amountOf(cell[0].text || "")) { last[c] = []; changed = true; } });
  for (const c of cols) {
    const all = body.map((r) => amountOf(plainRuns(r[c] || []).trim())).filter(Boolean);
    const sum = Math.round(all.reduce((n, a) => n + a.v, 0) * 1e9) / 1e9;
    const text = amountText(sum, all);
    if (plainRuns(last[c] || []) !== text) { last[c] = [{ text, b: true }]; changed = true; }
  }
  return changed;
}
