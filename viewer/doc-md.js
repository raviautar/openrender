// OpenRender docs: Markdown to blocks and back. One module for the page, the server and the tests; no DOM.
//
// A doc tab is Markdown: CommonMark plus GitHub's task lists and tables, and a few small extensions:
//   > [!note] text                       a callout (note, tip, important, warning, caution)
//   <details><summary>S</summary> … </details>   a toggle; the blocks inside are its children
//   [^1] and [^1]: text                  a footnote and its text
//   [[toc]]                              a table of contents
//   @2026-12-10                          a date
//   [[select: A | B | *C]]               a dropdown; * marks the choice
//   ![alt](assets/x.png)                 an image; ![video](assets/x.mp4) a video; in the middle of a line, a picture there
//   [words]{color=#c0392b bg=#fff3b0 font="Georgia" size=14}   colour, highlight, font and size of some words
//   a block's last line ending in {align=center spacing=1.5 indent=1}; a table's line after it {header=off borders=rows width=full}
//
// parseDoc(md) -> blocks, serializeDoc(blocks) -> md. A block:
//   {type, indent, inl: runs, attrs: {align?, spacing?}, raw?}   type: p h1 h2 h3 bullet number check toggle quote callout
//   code {lang, text}  divider  table {rows: [[runs]], aligns, header, borders, width}  image {src, alt, video}  toc
//   footnote {fid, inl}; check has checked, toggle has open, callout has kind.
// A run is {text, b?, i?, u?, s?, code?, link?, tip?, color?, bg?, font?, size?} or an atom, one character long:
// {atom: "fn", id}, {atom: "date", value}, {atom: "select", options, selected} or a picture in the line, {atom: "img",
// src, alt, title?, dim?}. An atom carries the marks and the link around it too. tip is the words a link shows on
// hover, title a picture's own.
// A run with md: true holds words exactly as they were written: Markdown or HTML this format has no block or style for
// (an HTML tag, a [reference][link], &copy;, $a_b$, the items of a list in a quote). It shows as those words and is
// written back as them, never escaped, as long as it reads back the same.
// raw is the block's own Markdown as it was read; it is written back as it was while the block is unchanged, so an
// agent's text keeps its shape. serializeDoc(parseDoc(serializeDoc(x))) === serializeDoc(x).

export const ATOM = "\uFFFC";
export const TEXT_TYPES = ["p", "h1", "h2", "h3", "bullet", "number", "check", "toggle", "quote", "callout", "footnote"];
export const LIST_TYPES = ["bullet", "number", "check"];
export const CALLOUTS = ["note", "tip", "important", "warning", "caution"];
import { safeHref, runsScript } from "./links.js";

const MARKS = ["b", "i", "s", "u"];
const SPAN = ["color", "bg", "font", "size"];
const RUN_KEYS = ["b", "i", "s", "u", "code", "link", "tip", "color", "bg", "font", "size", "md"];
const BLOCK_ATTRS = ["align", "spacing", "indent"];
const TABLE_ATTRS = ["header", "borders", "width"];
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

const sameRun = (a, b) => !a.atom && !b.atom && RUN_KEYS.every((k) => (a[k] ?? null) === (b[k] ?? null));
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
  if (b.inl) return plainRuns(b.inl);
  return "";
}

export function atomText(r) {
  if (r.atom === "fn") return `[${r.id}]`;
  if (r.atom === "date") return r.value;
  if (r.atom === "select") return r.options[r.selected] ?? r.options[0] ?? "";
  if (r.atom === "img") return r.alt || "";
  return "";
}
// Words a person reads: atoms as their words.
export function readText(runs) { return (runs || []).map((r) => (r.atom ? atomText(r) : r.text)).join(""); }

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", "#39": "'" };
function entity(s, i) {
  const m = /^&(#\d{1,6}|#x[0-9a-f]{1,6}|[a-z]{2,8});/i.exec(s.slice(i, i + 12));
  if (!m) return null;
  const k = m[1];
  let ch = null;
  if (k[0] === "#") {
    const n = k[1] === "x" || k[1] === "X" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    if (n > 0 && n < 0x110000) ch = String.fromCodePoint(n);
  } else ch = ENT[k.toLowerCase()] ?? null;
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
  parseSeg(String(src ?? ""), {}, out);
  return settle(out);
}

// The end of a code span that starts at i with n backticks, or -1.
function codeEnd(s, i, n) {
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
function tagEnd(s, from, tag) {
  const re = new RegExp(`^<(/?)${tag}(?=[\\s>])[^<>]*>`, "i");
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
function closeBracket(s, i) {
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
    for (j++; j < s.length && s[j] !== ">" && s[j] !== "\n"; j++) if (s[j] === "\\") j++;
    return s[j] === ">" ? close(s.slice(a + 1, j), j + 1, /[ \t]/.test(s[j + 1] || "")) : null;
  }
  for (let depth = 0; j < s.length && !/[ \t\n]/.test(s[j]); j++) {
    if (s[j] === "\\") { j++; continue; }
    if (s[j] === "(") depth++;
    else if (s[j] === ")" && --depth < 0) break;
  }
  const hit = close(s.slice(a, j), j);
  if (hit) return hit;
  const m = /^([^()\n"<>]*[^\s()"<>])[ \t]*\)/.exec(s.slice(a, a + 2000));
  return m && (/^(?:[a-z][a-z0-9+.-]*:|\.{0,2}\/|#)/i.test(m[1]) || /\.\w{1,5}(?:[?#].*)?$/.test(m[1])) ? { url: unescMd(m[1]), end: a + m[0].length - 1 } : null;
}

// ![alt](src "title") with its ! at i: {src, alt, title?, dim?, end}; null when it isn't a picture.
function readPicture(s, i) {
  const e = closeBracket(s, i + 1);
  const t = e > 0 && s[e + 1] === "(" ? readTarget(s, e + 1) : null;
  if (!t || !t.url) return null;
  return { src: t.url, alt: unescMd(s.slice(i + 2, e)).replace(/\s*\n\s*/g, " "), ...(t.title ? { title: t.title } : {}), ...(t.dim ? { dim: t.dim } : {}), end: t.end };
}

// A web address written out in the words (GitHub-style): http(s):// or www., up to a space or <. Punctuation after it
// isn't part of it; a ")" is only when the address opened one (Wikipedia's do).
export function bareUrl(s) {
  // A \ ends it (an escape or a line break after it), and so do a footnote or a link written right after it; a [ in
  // the address itself (?filter[status]=open) stays in.
  const m = /^(?:https?:\/\/|www\.)[^\s<>\\]+/i.exec(s);
  if (!m) return null;
  let url = m[0];
  const cut = /\[\^|\[[^\]]*\]\(/.exec(url);
  if (cut) url = url.slice(0, cut.index);
  while (/[.,;:!?'"\u2019\u201d*_~]$/.test(url) || (url.endsWith(")") && url.split("(").length < url.split(")").length)
    || (url.endsWith("]") && url.split("[").length < url.split("]").length)) url = url.slice(0, -1);
  return /^(?:https?:\/\/|www\.)[\w-]/i.test(url) ? url : null;
}
export const urlHref = (url) => (/^www\./i.test(url) ? "https://" + url : url);

// Right before an @date, these make it part of a word or a path, not a date.
const ENTITY = /^&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/i;
const MATH = /^\$(?![\s$])(?:\\.|[^$\\\n`])*(?<!\s)\$(?![\d$])|^\$\$(?!\s)(?:\\.|[^$\\\n`])+\$\$(?!\$)/;
// A tag, a comment or an <address>, whole.
const HTML_TAG = /^<(?:\/?[a-z][a-z0-9-]*(?:\s(?:[^"'<>]|"[^"]*"|'[^']*')*)?\/?>|!--[\s\S]*?-->|[?!][^<>]*>|[a-z][a-z0-9+.-]{1,31}:[^\s<>]*>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>)/i;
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
    if (it.bare && it.m) { const { link, ...words } = it.r; pushRun(out, { ...words, ...it.m }); } else pushRun(out, { ...it.r, ...it.m });
  }
}

function parseSeg(s, ctx, out) {
  let i = 0, buf = "";
  const items = [];
  const push = (run, more) => items.push({ r: run, ...more });
  const flush = () => { if (buf) { push({ ...ctx, text: buf }); buf = ""; } };
  const atom = (a) => { flush(); push({ ...ctx, ...a }); };
  // Words kept as they are written.
  const ends = new Set();           // where a ] closes a [ that was kept
  const keep = (text) => { flush(); push({ ...ctx, text, md: true }); i += text.length; };
  const inside = (src, more) => { flush(); const runs = []; parseSeg(src, { ...ctx, ...more }, runs); for (const run of runs) push(run); };
  while (i < s.length) {
    const c = s[i];
    if ((c === "h" || c === "H" || c === "w" || c === "W") && !ctx.link && !ctx.b && !ctx.i && !ctx.s && !ctx.u && (i === 0 || /[\s(]/.test(s[i - 1]))) {
      let raw = bareUrl(s.slice(i, i + 2000));
      // In words a style was opened for, what closes it ends the address: **see https://a.io**, then more.
      for (const it of raw ? items : []) {
        if (!it.c || !it.o || it.n < 1) continue;
        const at = raw.search(it.c === "_" ? /_(?![\p{L}\p{N}_])/u : it.c === "~" ? /~~/ : it.n > 1 ? /\*\*/ : /\*/);
        if (at > 0) raw = bareUrl(raw.slice(0, at));
        if (!raw) break;
      }
      if (raw) {
        // &amp; in it is read, as everywhere else in the words.
        const url = raw.replace(/&amp;/g, "&");
        flush(); push({ ...ctx, text: url, link: urlHref(url) }, { bare: true }); i += raw.length; continue;
      }
    }
    if (c === "\\") {
      const n = s[i + 1];
      if (n === "\n") { buf += "\n"; i += 2; continue; }
      if (n != null && PUNCT.test(n)) { buf += n; i += 2; continue; }
      buf += c; i++; continue;
    }
    if (c === "\n") {
      // A soft break is a space, a hard break (two spaces before it) a line break.
      if (/ {2,}$/.test(buf)) { buf = buf.replace(/ +$/, "") + "\n"; } else buf = buf.replace(/ +$/, "") + " ";
      i++;
      while (s[i] === " ") i++;
      continue;
    }
    if (c === "&") { const e = entity(s, i); if (e) { buf += e.ch; i += e.len; continue; }
      const m = ENTITY.exec(s.slice(i, i + 40));
      if (m) { keep(m[0]); continue; }
    }
    if (c === "$" && !isWord(s[i - 1])) {
      const m = MATH.exec(s.slice(i, i + 2000));
      // ($5_a and $6 is no formula, and neither is one with this format's escapes in it, as docs saved before have.)
      if (m && /[\\^_{*]/.test(m[0]) && !/\*\*|\]\(|\\[\\_*[\]`~<&@]/.test(m[0])) { keep(m[0]); continue; }
    }
    if (c === "`") {
      let k = i; while (s[k] === "`") k++;
      const n = k - i, e = codeEnd(s, i, n);
      if (e < 0) { buf += s.slice(i, k); i = k; continue; }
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
      if ((o || z) && (c === "~" ? n === 2 : n <= 3)) { flush(); items.push({ c, n, size: n, o, z }); } else buf += s.slice(i, k);
      i = k;
      continue;
    }
    if (c === "<") {
      const rest = s.slice(i, i + 40);
      let m;
      if ((m = /^<br\s*\/?>/i.exec(rest))) { buf += "\n"; i += m[0].length; continue; }
      if ((m = /^<(u|ins|i|em|b|strong|s|del|strike|code)>/i.exec(rest))) {
        const tag = m[1].toLowerCase();
        const end = tag === "code" ? s.toLowerCase().indexOf("</code>", i + m[0].length) : tagEnd(s, i + m[0].length, tag);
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
      if (e > 0 && s[i + 2] !== "^" && s[e + 1] !== "{") { ends.add(e); keep("!["); continue; }
    }
    if (c === "[") {
      let m;
      if (s.startsWith("[[select:", i)) {
        let e = i + 9;
        while (e < s.length && !s.startsWith("]]", e)) e += s[e] === "\\" ? 2 : 1;
        if (e < s.length) {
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
          if (to && to.url && !to.dim && !runsScript(to.url)) {
            inside(inner, { link: to.url, ...(to.title ? { tip: to.title } : {}) });
            i = to.end + 1;
            continue;
          }
        }
        if (s[e + 1] === "{") {
          const ce = s.indexOf("}", e + 2);
          const attrs = ce > 0 ? parseAttrs(s.slice(e + 2, ce), SPAN) : null;
          if (attrs) {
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
    if (c === "@" && /^@\d{4}-\d{2}-\d{2}(?![\d-])/.test(s.slice(i, i + 12)) && (i === 0 || !DATE_GLUE.test(s[i - 1]) || (!buf && items[items.length - 1]?.r?.atom))) {
      atom({ atom: "date", value: s.slice(i + 1, i + 11) });
      i += 11;
      continue;
    }
    buf += c;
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
  if (r.link) out.push({ k: "link", id: `link ${r.link}\n${r.tip ?? ""}` });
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

function escText(t, { table = false, inLink = false, prev = "", next = "", struck = "" } = {}) {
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
function targetMd(url, { title, dim } = {}) {
  const u = String(url).replace(/\\/g, "\\\\").replace(/\n/g, "%0A");
  return (/[\s()<>]/.test(u) ? `<${u.replace(/[<>]/g, "\\$&")}>` : u) + (title ? ` "${String(title).replace(/["\\]/g, "\\$&").replace(/\s*\n\s*/g, " ")}"` : "") + (dim ? ` ${dim}` : "");
}
const picMd = (p) => `![${String(p.alt || "").replace(/[[\]\\`]/g, "\\$&").replace(/\s*\n\s*/g, " ")}](${targetMd(p.src, p)})`;

function atomMd(r) {
  if (r.atom === "fn") return `[^${r.id}]`;
  if (r.atom === "date") return `@${r.value}`;
  if (r.atom === "img") return picMd(r);
  if (r.atom === "select") return `[[select: ${r.options.map((o, k) => (k === r.selected ? "*" : "") + String(o).replace(/[|\]\\]|^\*/g, "\\$&")).join(" | ")}]]`;
  return "";
}

// The text a stretch of runs starts and ends with, for deciding how italic is written.
const firstCh = (runs, i) => { for (; i < runs.length; i++) { const r = runs[i]; if (r.atom) return "@"; if (r.text) return r.text[0]; } return ""; };
const lastCh = (runs, i) => { for (; i >= 0; i--) { const r = runs[i]; if (r.atom) return "]"; if (r.text) return r.text[r.text.length - 1]; } return ""; };

export function serializeInline(runs, opts = {}) {
  runs = settle(runs);
  const out = unguard(writeRuns(runs, opts));
  return !runs.some((r) => r.md) || (!(opts.table && out.includes("\n")) && sameWords(parseInline(out), runs, opts)) ? out : writeRuns(plainly(runs), opts);
}

// Words kept as written (md) go out between two characters no text has, their line breaks as a third, so what guards a
// line's start and end leaves them alone; unguard takes the marks off.
const MD_A = "\uFDD0", MD_Z = "\uFDD1", MD_NL = "\uFDD2";
const kept = (t) => MD_A + t.replace(/\n/g, MD_NL) + MD_Z;
const unguard = (s) => s.replace(/[\uFDD0\uFDD1]/g, "").replace(/\uFDD2/g, "\n");
// The same runs with nothing kept as written: every character escaped that has to be.
const plainly = (runs) => normRuns((runs || []).map(({ md, ...r }) => r));
const sameWords = (a, b, opts) => writeRuns(settle(plainly(a)), opts) === writeRuns(settle(plainly(b)), opts);

// A ! right before a [ would make a picture of the link after it.
const beforeBracket = (out) => (/(?:^|[^\\])(?:\\\\)*!$/.test(out) ? out.slice(0, -1) + "\\!" : out);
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
  return fits && urlHref(t) === r.link && bareUrl(t) === t && !/\\|&(#\d+|#x[0-9a-f]+|[a-z]+);/i.test(t) && (!out || /[ \t(\n]$/.test(out)) ? t : null;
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
      out += w.k === "link" ? `](${targetMd(of.link, { title: of.tip })})` : w.k === "span" ? `]{${attrText(of, SPAN)}}` : w.html ? "</i>" : CLOSE[w.k];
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
    const esc = { table: opts.table, inLink: !!(r.link || r.b || r.i || r.s || r.u), prev: lastCh(runs, k - 1), next: firstCh(runs, k + 1),
      struck: (runs[k - 1] && !runs[k - 1].s !== !r.s ? "<" : "") + (runs[k + 1] && !runs[k + 1].s !== !r.s ? ">" : "") };
    if (/@\d{4}-\d{2}-\d{2}$/.test(out) && /^[\d-]/.test(r.text)) out += coded(r.text) + escText(r.text.slice(1), { ...esc, inLink: true, prev: ";" });
    else out += escText(r.text, esc);
  }
  return out;
}

// ---------- blocks: parse

const LIST_RE = /^( *)([-*+]|\d{1,9}[.)])( +|$)(.*)$/;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)\s*$/;
const ATTR_TAIL = /\s\{([a-z]+=(?:"[^"]*"|[^\s"}]+)(?:\s+[a-z]+=(?:"[^"]*"|[^\s"}]+))*)\}\s*$/;

function takeAttrs(text, allowed = BLOCK_ATTRS) {
  const m = ATTR_TAIL.exec(text);
  if (!m) return { text, attrs: {} };
  const a = parseAttrs(m[1], allowed);
  if (!a) return { text, attrs: {} };
  return { text: text.slice(0, m.index), attrs: a };
}

function blockAttrs(a) {
  const out = {};
  if (a.align && ["left", "center", "right", "justify"].includes(a.align) && a.align !== "left") out.align = a.align;
  if (a.spacing && Number(a.spacing) > 0) out.spacing = Number(a.spacing);
  return out;
}

const isBlank = (l) => !l || !l.trim();

export function parseDoc(md) {
  // Tabs count as four spaces for the shape of the page (list levels), but code fenced at the left edge keeps its tabs
  // as they are: Go, a Makefile, or anything indented with tabs comes back the same.
  let fence = null;
  const lines = String(md ?? "").replace(/\r\n?/g, "\n").split("\n").map((l) => {
    if (fence) {
      if (new RegExp(`^ {0,3}${fence[0] === "`" ? "`" : "~"}{${fence.length},}\\s*$`).test(l)) fence = null;
      return l;
    }
    const m = FENCE_RE.exec(l);
    if (m && !/^\s/.test(l)) fence = m[1];
    return l.replace(/\t/g, "    ");
  });
  return parseLines(lines, 0, lines.length, 0, true);
}

function parseLines(lines, from, to, base, top) {
  const blocks = [];
  let i = from;
  const inItem = new Set();         // paragraphs read as inside a list item (by their indentation)
  let levels = [];                  // content columns of the open list items, for nesting
  const add = (b, a, z) => {
    if (top) b.raw = lines.slice(a, z).join("\n");
    if (b.indent == null) b.indent = base;
    blocks.push(b);
  };
  while (i < to) {
    const line = lines[i];
    if (isBlank(line)) { i++; continue; }
    const start = i;
    const t = line.trim();
    let m;
    // A fenced code block
    if ((m = FENCE_RE.exec(line))) {
      const fence = m[1];
      const body = [];
      i++;
      while (i < to && !new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`).test(lines[i])) body.push(lines[i++]);
      if (i < to) i++;
      levels = [];
      add({ type: "code", lang: m[2] || "", text: body.join("\n") }, start, i);
      continue;
    }
    // A toggle
    if ((m = /^<details(?:\s+open)?(?:\s+data-indent="(\d+)")?(?:\s+open)?\s*>(.*)$/i.exec(t))) {
      const open = /\sopen\b/i.test(t.slice(0, t.indexOf(">") + 1));
      const extra = Number(m[1]) || 0;
      let rest = m[2];
      let j = i + 1;
      let summary = "";
      const sm = /<summary>([\s\S]*?)<\/summary>(.*)$/i.exec(rest);
      if (sm) { summary = sm[1]; rest = sm[2]; }
      else if (j < to && /^\s*<summary>/i.test(lines[j])) {
        const s2 = /<summary>([\s\S]*?)<\/summary>/i.exec(lines[j]);
        if (s2) { summary = s2[1]; j++; }
      }
      // Find the matching </details>
      let depth = 1, k = j;
      if (/<\/details>\s*$/i.test(rest)) depth = 0, k = j - 1;
      for (; depth > 0 && k < to; k++) {
        if (/^\s*<details[\s>]/i.test(lines[k])) depth++;
        if (/<\/details>\s*$/i.test(lines[k])) { depth--; if (!depth) break; }
      }
      const end = Math.min(k, to);
      const toggle = { type: "toggle", indent: base + extra, inl: parseInline(summary.trim().replace(/<br\s*\/?>/gi, "\\\n")), open, attrs: {} };
      add(toggle, start, Math.min(end + 1, to));
      const kids = depth === 0 && end >= j ? parseLines(lines, j, end, base + extra + 1, false) : [];
      // The toggle's source holds its children too: it is written back as it was only while none of them changed.
      toggle.kidCount = kids.length;
      for (const kid of kids) { kid.fromSrc = toggle; blocks.push(kid); }
      i = Math.min(end + 1, to);
      levels = [];
      continue;
    }
    if (/^\[\[toc\]\]$/i.test(t)) { add({ type: "toc", attrs: {} }, start, ++i); levels = []; continue; }
    if (/^ {0,3}([-*_])( *\1){2,} *$/.test(line)) { add({ type: "divider" }, start, ++i); levels = []; continue; }
    if ((m = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(line))) {
      const lvl = Math.min(3, m[1].length);
      const { text, attrs } = takeAttrs(m[2] || "");
      add({ type: "h" + lvl, inl: parseInline(text), attrs: blockAttrs(attrs) }, start, ++i);
      levels = [];
      continue;
    }
    if (/^ {0,3}>/.test(line)) {
      const body = [];
      while (i < to && /^ {0,3}>/.test(lines[i])) body.push(lines[i++].replace(/^ {0,3}> ?/, ""));
      levels = [];
      const cm = /^\[!([A-Za-z]+)\][ ]?(.*)$/.exec(body[0]);
      let text = body.join("\n");
      let b;
      if (cm && CALLOUTS.includes(cm[1].toLowerCase())) {
        text = [cm[2], ...body.slice(1)].join("\n").replace(/^\n/, "");
        const ta = takeAttrs(text);
        b = { type: "callout", kind: cm[1].toLowerCase(), inl: parseInline(ta.text), attrs: blockAttrs(ta.attrs) };
        if (ta.attrs.indent) b.indent = base + (Number(ta.attrs.indent) || 0);
      } else {
        const ta = takeAttrs(text);
        b = { type: "quote", inl: parseInline(ta.text), attrs: blockAttrs(ta.attrs) };
        if (ta.attrs.indent) b.indent = base + (Number(ta.attrs.indent) || 0);
      }
      add(b, start, i);
      continue;
    }
    if ((m = /^\[\^([A-Za-z0-9_-]{1,32})\]:\s?(.*)$/.exec(t))) {
      const body = [m[2]];
      i++;
      while (i < to && /^ {2,}\S/.test(lines[i])) body.push(lines[i++].trim());
      add({ type: "footnote", fid: m[1], inl: parseInline(body.join("\n")), attrs: {} }, start, i);
      levels = [];
      continue;
    }
    if ((m = /^<img\s[^>]*>\s*$/i.exec(t)) && /\ssrc="[^"]+"/i.test(t)) {
      const at = (k) => { const x = new RegExp(`\\s${k}="([^"]*)"`, "i").exec(t); return x ? unescHtml(x[1]) : ""; };
      const b = { type: "image", src: at("src"), alt: at("alt"), video: false };
      if (at("title")) b.title = at("title");
      // Only a share of the page sets the size (a width in pixels, as READMEs have, is left out).
      const w = /^(\d{1,3})%$/.exec(at("width"));
      if (w && +w[1] > 0 && +w[1] < 100) b.width = +w[1];
      // align="left" or "right" (as GitHub reads it): the words go beside the picture.
      const al = at("align").toLowerCase();
      if (al === "left" || al === "right") b.float = al;
      add(b, start, ++i);
      levels = [];
      continue;
    }
    if ((m = t.startsWith("![") ? readPicture(t, 0) : null) && m.end === t.length - 1) {
      const { end, ...pic } = m;
      add({ type: "image", ...pic, video: isVideo(pic.src, pic.alt) }, start, ++i);
      levels = [];
      continue;
    }
    // A table: a row, then a separator row
    if (t.includes("|") && i + 1 < to && /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(lines[i + 1]) && lines[i + 1].includes("-")) {
      const aligns = rowCells(lines[i + 1].trim()).map((c) => (/^:-+:$/.test(c) ? "center" : /^-+:$/.test(c) ? "right" : /^:-+$/.test(c) ? "left" : ""));
      const head = rowCells(t, aligns.length);
      const n = Math.max(head.length, aligns.length);
      const rows = [head];
      i += 2;
      while (i < to && !isBlank(lines[i]) && lines[i].includes("|") && !/^\s*\{/.test(lines[i])) rows.push(rowCells(trimBlank(lines[i++]), n));
      let attrs = {};
      if (i < to && /^\s*\{[^}]*\}\s*$/.test(lines[i])) {
        const a = parseAttrs(lines[i].trim().slice(1, -1), TABLE_ATTRS);
        if (a) { attrs = a; i++; }
      }
      const width = Math.max(n, ...rows.map((r) => r.length));
      const cells = rows.map((r) => Array.from({ length: width }, (_, k) => parseInline(r[k] ?? "")));
      add({
        type: "table", rows: cells, aligns: Array.from({ length: width }, (_, k) => aligns[k] || ""),
        header: attrs.header !== "off", borders: ["rows", "none"].includes(attrs.borders) ? attrs.borders : "all", width: attrs.width === "full" ? "full" : "",
      }, start, i);
      levels = [];
      continue;
    }
    if ((m = LIST_RE.exec(line)) && (m[4] !== "" || m[3] === "")) {
      const s = m[1].length;
      let depth = 0;
      while (depth < levels.length && s >= levels[depth]) depth++;
      levels = levels.slice(0, depth);
      levels.push(s + m[2].length + Math.max(1, m[3].length || 1));
      const ordered = /\d/.test(m[2]);
      let text = m[4];
      const body = [];
      i++;
      // Lines that carry on the item: indented, or not starting anything else.
      while (i < to && !isBlank(lines[i]) && !LIST_RE.test(lines[i]) && !startsBlock(lines[i])) body.push(lines[i++].trim());
      if (body.length) text += "\n" + body.join("\n");
      let type = ordered ? "number" : "bullet", checked = false;
      const cm = /^\[([ xX])\](?:\s+|$)([\s\S]*)$/.exec(text);
      if (!ordered && cm) { type = "check"; checked = cm[1] !== " "; text = cm[2]; }
      const ta = takeAttrs(text);
      const b = { type, inl: parseInline(ta.text), attrs: blockAttrs(ta.attrs), indent: base + depth };
      if (type === "check") b.checked = checked;
      // (A paragraph under the item before doesn't end the list: the numbers go on after it.)
      let pk = blocks.length - 1;
      while (pk >= 0 && inItem.has(blocks[pk])) pk--;
      if (ordered && depth === 0 && blocks[pk]?.type !== "number") { const n = parseInt(m[2], 10); if (n !== 1) b.start = n; }
      add(b, start, i);
      continue;
    }
    // An indented line inside a list: a paragraph under the item
    let depth = 0;
    if (levels.length) {
      const s = line.length - line.trimStart().length;
      while (depth < levels.length && s >= levels[depth]) depth++;
      levels = levels.slice(0, depth);
    }
    const body = [line];
    i++;
    while (i < to && !isBlank(lines[i]) && !startsBlock(lines[i]) && !LIST_RE.test(lines[i])) body.push(lines[i++]);
    const ta = takeAttrs(body.map((l) => l.replace(/^ +/, "")).join("\n").replace(/\s+$/, ""));
    const b = { type: "p", inl: parseInline(ta.text), attrs: blockAttrs(ta.attrs), indent: base + depth + (Number(ta.attrs.indent) || 0) };
    if (depth) inItem.add(b);
    // Indented only by its {indent=N} (how a doc saved before wrote it): it stays outside the list above it.
    else if (b.indent > base) b.loose = true;
    add(b, start, i);
  }
  return blocks;
}

function startsBlock(line) {
  return FENCE_RE.test(line) || /^ {0,3}(#{1,6}\s|>|<details|<img\s[^>]*>\s*$|\[\[toc\]\]|\[\^[^\]]+\]:|!\[[^\]]*\]\([^)]*\)\s*$)/i.test(line)
    || /^ {0,3}([-*_])( *\1){2,} *$/.test(line) || /^\s*\{(header|borders|width)=/.test(line);
}

// Spaces and tabs at both ends, and only those: a no-break or an ideographic space is part of the words.
const trimBlank = (s) => s.replace(/^[ \t]+|[ \t]+$/g, "");

// The cells of a table row. \| is a | in a cell, whatever is around it (GitHub reads it the same), so cellText undoes it
// exactly. A | inside inline code splits nothing either, as docs saved before wrote it, unless the row only has the
// columns it should (n) when it does: | don`t | won`t | is two cells, not one with code in it.
function rowCells(t, n = 0) {
  let s = t;
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const split = (code) => {
    const out = [];
    let cur = "";
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === "\\" && s[i + 1] === "|") { cur += "|"; i++; continue; }
      if (c === "\\" && (s[i + 1] === "`" || (s[i + 1] === "\\" && s[i + 2] !== "|"))) { cur += c + s[++i]; continue; }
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
  const cells = split(true);
  if (!n || cells.length === n || !s.includes("`")) return cells;
  const plain = split(false);
  return plain.length === n ? plain : cells;
}
// A cell's Markdown as it stands in its row.
const cellText = (md) => md.replace(/\|/g, "\\|");

// ---------- blocks: serialize

// A line of a paragraph that would read as something else gets a backslash.
function guardLine(s) {
  if (/^ *\d{1,9}[.)](\s|$)/.test(s)) return s.replace(/^( *\d{1,9})([.)])/, "$1\\$2");
  if (/^( *)(#{1,6}(\s|$)|[-+*](\s|$)|>|~~~|\|)/.test(s) || /^ {0,3}([-*_])( *\1){2,} *$/.test(s) || /^\s*\{(header|borders|width)=/.test(s)) {
    const k = s.search(/\S/);
    return s.slice(0, k) + "\\" + s.slice(k);
  }
  return s;
}
const guardStart = (s) => s.split("\\\n").map(guardLine).join("\\\n");
function guardEnd(s) {
  // A line break at the very end of a block has no Markdown: written out it would come back as a stray backslash.
  s = s.replace(/(?:\\\n)+$/, "");
  s = ATTR_TAIL.test(s) ? s.replace(/\{([^{}]*)\}\s*$/, "\\{$1}") : s;
  return s;
}

function attrTail(b, extra = {}) {
  const a = { ...(b.attrs || {}), ...extra };
  const s = attrText(a, BLOCK_ATTRS);
  return s ? ` {${s}}` : "";
}

const inlineText = (runs) => serializeInline(runs || []);

// One block on its own (lists start at 1), at an indent relative to base.
export function serializeBlock(b, { rel = 0, number = 1, lead = "", raw = false } = {}) {
  const tail = (extra) => attrTail(b, extra);
  switch (b.type) {
    case "h1": case "h2": case "h3": {
      // A heading is one line in Markdown: a line break in it is kept as <br>.
      const t = guardEnd(inlineText(b.inl).replace(/(?:\\\n|[ \t])+$/, "")).replace(/\\\n/g, "<br>").replace(/(\s)#(#*)$/, "$1\\#$2");
      return `${"#".repeat(Number(b.type[1]))} ${t}${tail()}`.replace(/ +$/, "");
    }
    case "p": {
      const t = guardEnd(guardStart(inlineText(b.inl)));
      if (!t) return "";
      return t + tail(rel > 0 ? { indent: rel } : {});
    }
    case "bullet": case "number": case "check": {
      const marker = b.type === "number" ? `${number}.` : "-";
      const pad = lead + " ".repeat(marker.length + 1);
      let t = guardStart(inlineText(b.inl));
      if (b.type === "check") t = `[${b.checked ? "x" : " "}] ${t}`;
      t = guardEnd(t);
      return `${lead}${marker} ${t.replace(/\\\n/g, "\\\n" + pad)}${tail()}`.replace(/ +$/, "");
    }
    case "quote": case "callout": {
      let t = guardEnd(guardStart(inlineText(b.inl))) + tail(rel > 0 ? { indent: rel } : {});
      if (b.type === "callout") t = `[!${b.kind || "note"}] ${t}`;
      return ("> " + t.replace(/\\\n/g, "\\\n> ")).replace(/ +$/gm, "");
    }
    case "code": {
      const text = b.text || "";
      let f = "```";
      while (text.includes(f)) f += "`";
      return `${f}${b.lang || ""}\n${text}\n${f}`;
    }
    case "divider": return "---";
    case "toc": return "[[toc]]";
    case "image": {
      // A picture made smaller is written as an <img> with its width, which GitHub and most readers show the same.
      if ((b.width || b.float) && !b.video) return `<img src="${escHtml(b.src)}" alt="${escHtml(b.alt || "")}"${b.width ? ` width="${b.width}%"` : ""}${b.float ? ` align="${b.float}"` : ""}${b.title ? ` title="${escHtml(b.title)}"` : ""}>`;
      if (b.video) return picMd(VIDEO.test(b.src) && b.alt ? b : { ...b, alt: "video" });
      // (A picture with no file ending described as "video" would come back as one: as an <img> it doesn't.)
      return isVideo(b.src, b.alt) ? `<img src="${escHtml(b.src)}" alt="${escHtml(b.alt)}"${b.title ? ` title="${escHtml(b.title)}"` : ""}>` : picMd(b);
    }
    case "footnote": return `[^${b.fid}]: ${inlineText(b.inl).replace(/\\\n/g, "\\\n  ")}`.replace(/ +$/, "");
    case "table": {
      const w = Math.max(1, ...b.rows.map((r) => r.length));
      const cell = (r) => (r ? cellText(serializeInline(r, { table: true })) : "");
      const line = (row) => `| ${Array.from({ length: w }, (_, k) => cell(row[k])).join(" | ")} |`.replace(/ {2}\|/g, " |");
      const al = Array.from({ length: w }, (_, k) => ({ center: ":---:", right: "---:", left: ":---" }[b.aligns?.[k]] || "---"));
      const out = [line(b.rows[0] || []), `| ${al.join(" | ")} |`, ...b.rows.slice(1).map(line)];
      const a = attrText({ header: b.header === false ? "off" : null, borders: b.borders && b.borders !== "all" ? b.borders : null, width: b.width === "full" ? "full" : null }, TABLE_ATTRS);
      if (a) out.push(`{${a}}`);
      return out.join("\n");
    }
    case "toggle": return `<details${b.open ? " open" : ""}${rel > 0 ? ` data-indent="${rel}"` : ""}><summary>${inlineText(b.inl).replace(/\\\n/g, "<br>")}</summary>`;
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
const joinOf = (a, b) => (a.tight && b.tight && !b.brk ? "\n" : "\n\n");

function serBlocks(blocks, from, to, base, parts, top) {
  let stack = [];       // the content columns of the list items above, by level
  let num = [];         // the next number per level
  let kinds = [];       // the list type last seen per level
  let renum = [];       // per level: the list's first number changed, so its items write their numbers again
  for (let i = from; i < to; i++) {
    const b = blocks[i];
    const rel = Math.max(0, (b.indent || 0) - base);
    if (b.type === "toggle") {
      let j = i + 1;
      while (j < to && (blocks[j].indent || 0) > (b.indent || 0)) j++;
      const kidBlocks = blocks.slice(i + 1, j);
      const unchanged = top && b.raw && !b.dirty && rel === 0 && kidBlocks.length === (b.kidCount || 0)
        && kidBlocks.every((k) => k.fromSrc === b && !k.dirty);
      if (unchanged) parts.push({ text: b.raw });
      else {
        const kids = [];
        serBlocks(blocks, i + 1, j, (b.indent || 0) + 1, kids, false);
        let text = serializeBlock(b, { rel });
        const inner = kids.map((p, k) => (k ? joinOf(kids[k - 1], p) : "") + p.text).join("");
        text += inner ? `\n\n${inner}\n\n</details>` : "\n\n</details>";
        parts.push({ text });
      }
      i = j - 1;
      stack = []; num = []; kinds = []; renum = [];
      continue;
    }
    if (LIST_TYPES.includes(b.type)) {
      const lvl = Math.min(rel, stack.length);
      stack = stack.slice(0, lvl);
      num = num.slice(0, lvl + 1);
      kinds = kinds.slice(0, lvl + 1);
      renum = renum.slice(0, lvl + 1);
      const first = b.type === "number" && (kinds[lvl] !== "number" || num[lvl] == null);
      if (first) num[lvl] = b.start || 1;
      // A list of another kind (bulleted, numbered, checklist) right after one starts after a blank line, so the
      // Markdown keeps them apart as the editor does.
      const brk = kinds[lvl] != null && kinds[lvl] !== b.type;
      kinds[lvl] = b.type;
      const lead = lvl ? " ".repeat(stack[lvl - 1]) : "";
      const n = num[lvl] ?? 1;
      const prev = blocks[i - 1];
      // The first number of a list is where it counts from. An item that has become first (the one before it gone, or a
      // paragraph put in between) writes the number the editor shows, not its old one.
      const reuse = top && b.raw && !b.dirty && lvl === rel && (lvl === 0 || (i > from && prev && !prev.dirty && prev.raw && LIST_TYPES.includes(prev.type)))
        && !(b.type === "number" && (first || renum[lvl]) && parseInt(b.raw.trimStart(), 10) !== n);
      if (first) renum[lvl] = !!b.raw && parseInt(b.raw.trimStart(), 10) !== n;
      const text = reuse ? b.raw : serializeBlock(b, { rel, number: n, lead });
      if (b.type === "number") num[lvl] = n + 1;
      const lm = LIST_RE.exec(text.split("\n")[0]);
      // The item's words start where the parser reads them: after the marker and its spaces (Pandoc writes "1.  a").
      stack.push(lm ? lm[1].length + lm[2].length + Math.max(1, lm[3].length) : lead.length + 2);
      parts.push({ text, tight: true, brk });
      continue;
    }
    // A paragraph under a list item is written indented under the item's words, so the list goes on after it
    // (2. after 1., here and in any other Markdown reader).
    if (b.type === "p" && !b.loose && rel > 0 && stack.length >= rel) {
      const t = guardEnd(guardStart(inlineText(b.inl)));
      stack = stack.slice(0, rel); num = num.slice(0, rel); kinds = kinds.slice(0, rel); renum = renum.slice(0, rel);
      if (!t) continue;
      const pad = " ".repeat(stack[rel - 1]);
      parts.push({ text: (pad + t.replace(/\\\n/g, "\\\n" + pad) + attrTail(b)).replace(/ +$/, "") });
      continue;
    }
    stack = []; num = []; kinds = []; renum = [];
    const reuse = top && b.raw && !b.dirty && rel === 0;
    const text = reuse ? b.raw : serializeBlock(b, { rel });
    if (text) parts.push({ text });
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
    if (!/^h[123]$/.test(b.type)) return;
    const text = readText(b.inl).trim();
    let s = slug(text);
    const n = seen.get(s) || 0;
    seen.set(s, n + 1);
    if (n) s += "-" + n;
    out.push({ level: Number(b.type[1]), text, slug: s, index: i });
  });
  return out;
}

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

export function inlineHtml(runs, { footnotes = null, assetUrl } = {}) {
  let out = "";
  for (const r of normRuns(runs)) {
    if (r.atom === "fn") { out += `<sup class="fn-ref"><a href="#fn-${escHtml(r.id)}">${escHtml(footnotes?.get(r.id) ?? r.id)}</a></sup>`; continue; }
    let h = r.atom === "date" ? `<time datetime="${escHtml(r.value)}">${escHtml(prettyDate(r.value))}</time>`
      : r.atom === "select" ? `<span class="select">${escHtml(r.options[r.selected] ?? "")}</span>`
        : r.atom === "img" ? picHtml(r, assetUrl) : escHtml(r.text).replace(/\n/g, "<br>");
    if (r.code) h = `<code>${h}</code>`;
    if (r.u) h = `<u>${h}</u>`;
    if (r.s) h = `<s>${h}</s>`;
    if (r.i) h = `<em>${h}</em>`;
    if (r.b) h = `<strong>${h}</strong>`;
    const st = [];
    if (r.color) st.push(`color:${cssColor(r.color)}`);
    if (r.bg) st.push(`background:${cssColor(r.bg)}`);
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

// Named colours of the text bar, and any CSS colour as it is.
export const COLORS = {
  gray: "#6b7280", red: "#c0392b", orange: "#c2620a", yellow: "#a17c00", green: "#1e8a4c", blue: "#2a5bd7", purple: "#7a3fd1", pink: "#c03a83",
};
export const HIGHLIGHTS = {
  gray: "#e9ebef", red: "#fde2e1", orange: "#fde9d4", yellow: "#fff3b0", green: "#dcf3e4", blue: "#dfe9ff", purple: "#ece2fd", pink: "#fbe0ef",
};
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

// A whole tab as HTML (the export and the printout). assetUrl(src) turns assets/x.png into a link.
export function docHtml(blocks, { assetUrl = (s) => s } = {}) {
  const fnNum = new Map();
  for (const b of blocks) if (b.inl) for (const r of b.inl) if (r.atom === "fn" && !fnNum.has(r.id)) fnNum.set(r.id, String(fnNum.size + 1));
  return htmlRange(blocks, 0, blocks.length, 0, { opt: { footnotes: fnNum, assetUrl }, hs: headings(blocks), assetUrl, fnNum });
}

function htmlRange(blocks, from, to, base, ctx) {
  const { opt, hs, assetUrl, fnNum } = ctx;
  const out = [];
  const lists = [];                 // the open lists: "ol", "ul" or "ul.checks"
  const counts = [];                // per level: the list kind and how many items it has had
  const closeTag = (t) => `</${t.split(".")[0]}>`;
  const closeLists = () => { while (lists.length) out.push(closeTag(lists.pop())); };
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
      while (lists.length > lvl) out.push(closeTag(lists.pop()));
      if (lists.length === lvl && lists[lvl - 1] !== tag) out.push(closeTag(lists.pop()));
      while (lists.length < lvl) {
        lists.push(tag);
        // A numbered list picks up its count again after a paragraph under one of its items.
        const at = lists.length - 1, from = tag === "ol" ? (counts[at]?.tag === "ol" ? counts[at].n + 1 : lists.length === lvl && b.start || 1) : 1;
        // A level opened only to hold a deeper item keeps the count it had (a numbered list goes on after it).
        if (at === lvl - 1 || !counts[at]) counts[at] = { tag, n: from - 1 };
        out.push(`<${tag.split(".")[0]}${b.type === "check" ? ' class="checks"' : ""}${from !== 1 ? ` start="${from}"` : ""}>`);
      }
      counts.length = lvl; counts[lvl - 1].n++;
      const box = b.type === "check" ? `<input type="checkbox" disabled${b.checked ? " checked" : ""}> ` : "";
      out.push(`<li${b.checked ? ' class="done"' : ""}${style(b, ind)}>${box}${inlineHtml(b.inl, opt)}</li>`);
      continue;
    }
    if (b.type === "p" && !b.loose && ind > 0 && counts.length >= ind) { closeLists(); counts.length = ind; out.push(`<p${style(b, ind)}>${inlineHtml(b.inl, opt) || "<br>"}</p>`); continue; }
    closeLists(); counts.length = 0;
    switch (b.type) {
      case "h1": case "h2": case "h3": {
        const h = hs.find((x) => x.index === i);
        out.push(`<${b.type} id="${escHtml(h?.slug || "")}"${style(b, 0)}>${inlineHtml(b.inl, opt)}</${b.type}>`);
        break;
      }
      case "p": out.push(`<p${style(b, ind)}>${inlineHtml(b.inl, opt) || "<br>"}</p>`); break;
      case "quote": out.push(`<blockquote${style(b, ind)}>${inlineHtml(b.inl, opt)}</blockquote>`); break;
      case "callout": out.push(`<div class="callout ${escHtml(b.kind)}"${style(b, ind)}>${inlineHtml(b.inl, opt)}</div>`); break;
      case "code": out.push(`<pre><code${b.lang ? ` class="language-${escHtml(b.lang)}"` : ""}>${escHtml(b.text)}</code></pre>`); break;
      case "divider": out.push("<hr>"); break;
      case "toc": out.push(`<nav class="toc"><ul>${hs.map((h) => `<li class="l${h.level}"><a href="#${escHtml(h.slug)}">${escHtml(h.text)}</a></li>`).join("")}</ul></nav>`); break;
      case "image":
        out.push(b.video ? `<figure><video src="${escHtml(assetUrl(b.src))}" controls></video></figure>` : `<figure${b.float ? ` style="float:${b.float};width:${b.width || 50}%;margin:4px ${b.float === "left" ? "18px 8px 0" : "0 8px 18px"}"` : ""}><img src="${escHtml(assetUrl(b.src))}" alt="${escHtml(b.alt)}"${b.float ? ` style="width:100%;display:block"` : b.width ? ` style="width:${b.width}%;margin:0 auto;display:block"` : ""}></figure>`);
        break;
      case "toggle": {
        let j = i + 1;
        while (j < to && (blocks[j].indent || 0) > (b.indent || 0)) j++;
        out.push(`<details${b.open ? " open" : ""}${style(b, ind)}><summary>${inlineHtml(b.inl, opt)}</summary>\n${htmlRange(blocks, i + 1, j, (b.indent || 0) + 1, ctx)}\n</details>`);
        i = j - 1;
        break;
      }
      case "footnote": out.push(`<p class="footnote" id="fn-${escHtml(b.fid)}"><sup>${escHtml(fnNum.get(b.fid) ?? b.fid)}</sup> ${inlineHtml(b.inl, opt)}</p>`); break;
      case "table": {
        const cls = [b.borders && b.borders !== "all" ? `borders-${b.borders}` : "", b.width === "full" ? "full" : ""].filter(Boolean).join(" ");
        const rows = b.rows.map((r, ri) => `<tr>${r.map((c, ci) => {
          const tag = ri === 0 && b.header !== false ? "th" : "td";
          const al = b.aligns?.[ci] ? ` style="text-align:${b.aligns[ci]}"` : "";
          return `<${tag}${al}>${inlineHtml(c, opt)}</${tag}>`;
        }).join("")}</tr>`).join("");
        out.push(`<table${cls ? ` class="${cls}"` : ""}>${rows}</table>`);
        break;
      }
    }
  }
  closeLists();
  return out.join("\n");
}

export const DOC_CSS = `
body{margin:0;background:#fff;color:#1d2433;font:11pt/1.6 "Public Sans",system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
main{max-width:640px;margin:48px auto;padding:0 24px}
h1,h2,h3,.doc-title{font-family:"Source Serif 4",Georgia,"Times New Roman",serif;font-weight:500;line-height:1.25}
.doc-title{font-size:28pt;margin:0 0 18px}
h1{font-size:20pt;margin:28px 0 8px}h2{font-size:16pt;margin:22px 0 6px}h3{font-size:13pt;margin:18px 0 4px}
p{margin:6px 0}blockquote{margin:10px 0;padding:2px 14px;border-left:3px solid #c9d1df;color:#4a5468}
.callout{margin:10px 0;padding:10px 14px 10px 38px;border-radius:8px;background:#e8effc;position:relative}
.callout::before{content:"";position:absolute;left:13px;top:13px;width:16px;height:16px;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%232a5bd7' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='8.5'/%3E%3Cpath d='M12 11v5.5M12 7.8v.2'/%3E%3C/svg%3E") no-repeat center/16px}
.callout.tip{background:#e4f5ea}.callout.tip::before{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231e8a4c' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1.1 1.3 1.1 2.2h5c0-.9.5-1.7 1.1-2.2A6 6 0 0 0 12 3z'/%3E%3C/svg%3E")}
.callout.important{background:#efe8fc}.callout.important::before{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%237a3fd1' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4.5 5.5a1 1 0 0 1 1-1h13a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H10l-4.5 3.5v-3.5h0a1 1 0 0 1-1-1z'/%3E%3Cpath d='M12 7.8v4.2M12 14.3v.2'/%3E%3C/svg%3E")}
.callout.warning{background:#fdf0dc}.callout.warning::before{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23c2620a' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 4 2.8 19.5h18.4z'/%3E%3Cpath d='M12 10v4.5M12 16.8v.2'/%3E%3C/svg%3E")}
.callout.caution{background:#fdecea}.callout.caution::before{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23c0392b' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8.3 3.5h7.4l5.3 5.3v7.4l-5.3 5.3H8.3L3 16.2V8.8z'/%3E%3Cpath d='M12 8v5M12 15.8v.2'/%3E%3C/svg%3E")}
pre{background:#f4f5f7;border-radius:8px;padding:12px 14px;overflow:auto;font:10pt/1.5 ui-monospace,Menlo,Consolas,monospace}
code{font:0.92em ui-monospace,Menlo,Consolas,monospace;background:#f1f2f5;padding:1px 4px;border-radius:4px}pre code{background:none;padding:0}
table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #d8dde6;padding:6px 9px;text-align:left;vertical-align:top}
th{background:#f3f5f8;font-weight:600}table.borders-rows th,table.borders-rows td{border-width:0 0 1px}table.borders-none th,table.borders-none td{border:0}
hr{border:0;border-top:1px solid #d8dde6;margin:18px 0}img,video{max-width:100%;border-radius:6px}figure{margin:12px 0}a>img,p img,li img,td img,th img{vertical-align:middle}h1,h2,h3,table,pre,hr,blockquote,.callout{clear:both}
ul.checks{list-style:none;padding-left:4px}ul.checks ul.checks{padding-left:24px}li.done{color:#6b7280;text-decoration:line-through}
ol ol{list-style-type:lower-alpha}ol ol ol{list-style-type:lower-roman}ol ol ol ol{list-style-type:decimal}.footnote{font-size:9.5pt;color:#4a5468}
nav.toc{margin:10px 0;padding:4px 0 4px 12px;border-left:2px solid #e3e7ee}nav.toc ul{list-style:none;padding:0;margin:0}nav.toc .l2{padding-left:16px}nav.toc .l3{padding-left:32px}nav.toc a{color:#4a5468;text-decoration:none}
details{margin:6px 0}summary{cursor:pointer}a{color:#2a5bd7}time,.select{background:#eef1f6;border-radius:4px;padding:0 4px}
@media print{main{margin:0 auto}}
`;

export function docPage(title, blocks, { assetUrl } = {}) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escHtml(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${DOC_CSS}</style></head>
<body><main><h1 class="doc-title">${escHtml(title)}</h1>
${docHtml(blocks, { assetUrl })}
</main></body></html>
`;
}

function unescHtml(s) {
  return String(s).replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'" })[e]);
}
