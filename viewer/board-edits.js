// OpenRender edits inside a board that change its tree: tables (made, typed in, rows and columns added, moved
// and deleted, the header row turned on and off) and the element menu (duplicate, delete, wrap in a flex or grid,
// group, ungroup, flip, swap fill and border, remove fill, scale, z-order, paste), what ⌘V pastes, and where a
// duplicated board goes on the canvas. Each builder reads the board's
// text and gives a list of edits for board-source.js (applyEdits), plus the path to select afterwards. Plain
// JavaScript, no DOM: the page uses it and the tests run it in Node.

import * as B from "./board-source.js";

export { distributeMoves } from "./space-out.js";

export const CELL = "border: 1px solid #d8dee8; padding: 6px 10px; text-align: left; vertical-align: top; min-width: 64px; height: 22px";
export const HEAD = "background: #f1f3f7; font-weight: 600";
const HEAD_DECLS = Object.fromEntries(B.parseStyle(HEAD));
export const TABLE = "border-collapse: collapse; width: 100%; font-size: 14px; line-height: 1.4; font-family: system-ui, -apple-system, Segoe UI, sans-serif";
const SECTIONS = new Set(["thead", "tbody", "tfoot"]);
const CELLS = new Set(["td", "th"]);

const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const attrEsc = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

// A new table: cols × rows, the first row a header row of "Column". at: {left, top} places it absolutely.
export function tableHtml({ cols = 3, rows = 3, at = null, width = null } = {}) {
  const pos = at ? `; position: absolute; left: ${Math.round(at.left)}px; top: ${Math.round(at.top)}px; width: ${Math.round(width || 300)}px` : "";
  const style = at ? TABLE.replace("width: 100%", "").replace(/;\s*;/, ";").replace(/^;\s*|;\s*$/g, "") + pos : TABLE;
  const th = `<th style="${CELL}; ${HEAD}">Column</th>`;
  const td = `<td style="${CELL}"></td>`;
  const out = [`<table style="${style}">`, "<tbody>"];
  out.push(`<tr>${th.repeat(cols)}</tr>`);
  for (let r = 1; r < rows; r++) out.push(`<tr>${td.repeat(cols)}</tr>`);
  out.push("</tbody>", "</table>");
  return out.join("\n");
}

// ---------- reading a table

function up(root, path, test) {
  for (let i = path.length; i >= 0; i--) {
    const p = path.slice(0, i);
    const n = p.length ? B.nodeAt(root, p) : null;
    if (n && test(n)) return { node: n, path: p };
  }
  return null;
}

// The table an element is in: {path, rows: [{path, cells: [{path, tag}]}], r, c} (r, c: where `at` is, or -1).
export function tableAt(text, at) {
  const root = B.parse(text);
  const t = up(root, at, (n) => n.tag === "table");
  if (!t) return null;
  const rows = [];
  const rowOf = (tr, path) => ({ path, cells: B.kids(tr).map((c, i) => ({ c, i })).filter((x) => CELLS.has(x.c.tag)).map((x) => ({ path: path.concat(x.i), tag: x.c.tag })) });
  B.kids(t.node).forEach((k, i) => {
    const p = t.path.concat(i);
    if (k.tag === "tr") rows.push(rowOf(k, p));
    else if (SECTIONS.has(k.tag)) B.kids(k).forEach((tr, j) => { if (tr.tag === "tr") rows.push(rowOf(tr, p.concat(j))); });
  });
  const key = (p) => p.join(".");
  const ak = key(at);
  let r = -1, c = -1;
  rows.forEach((row, ri) => {
    if (ak === key(row.path) || ak.startsWith(key(row.path) + ".")) {
      r = ri;
      row.cells.forEach((cell, ci) => { if (ak === key(cell.path) || ak.startsWith(key(cell.path) + ".")) c = ci; });
    }
  });
  return { path: t.path, rows, r, c, cols: Math.max(0, ...rows.map((x) => x.cells.length)) };
}

// The cell after (or before) one, in reading order; null past the end.
export function nextCell(info, r, c, d = 1) {
  let i = r * 1000 + c;
  const all = [];
  info.rows.forEach((row, ri) => row.cells.forEach((cell, ci) => all.push({ ri, ci, path: cell.path })));
  i = all.findIndex((x) => x.ri === r && x.ci === c);
  const n = all[i + d];
  return n || null;
}

function cellOpen(text, path) {
  const n = B.nodeAt(B.parse(text), path);
  return { tag: n.tag, attrs: text.slice(n.start + 1 + n.tag.length, n.attrsEnd), style: B.attrOf(n, "style") || "" };
}

// The same cell, empty (a header cell says "Column"), with the attributes of the one it is made from.
function blankLike(text, path, header) {
  const o = cellOpen(text, path);
  const tag = header ? "th" : "td";
  let style = B.parseStyle(o.style);
  if (header && o.tag !== "th") style = B.patchStyle(style, HEAD_DECLS);
  if (!header && o.tag === "th") style = B.patchStyle(style, Object.fromEntries(Object.keys(HEAD_DECLS).map((k) => [k, null])));
  const attrs = o.attrs.replace(/\s(style|id|colspan|rowspan)\s*=\s*("[^"]*"|'[^']*'|[^\s>]*)/gi, "").replace(/\s*\/$/, "");
  return `<${tag}${attrs}${style.length ? ` style="${attrEsc(B.styleText(style))}"` : ""}>${header ? "Column" : ""}</${tag}>`;
}

// Enter at the end of a bullet: a new empty bullet after it, the same tag, class and style (no id), with a grey
// "Point" hint while it is empty. A bullet placed by hand (absolute) gets none: there is no room to know.
export function bulletAfter(text, at) {
  const o = cellOpen(text, at);
  if (/position\s*:\s*(absolute|fixed)/i.test(o.style)) return { edits: [], select: at };
  const attrs = o.attrs.replace(/\s(id|data-oa-placeholder|data-oa-locked|contenteditable)(\s*=\s*("[^"]*"|'[^']*'|[^\s>]*))?/gi, "").replace(/\s*\/$/, "")
    // (a numbered item's next counts on from it: where the list starts stays with the first)
    .replace(/(\sstyle\s*=\s*")([^"]*)"/i, (m, a, st) => `${a}${st.replace(/\s*counter-(set|reset)\s*:[^;"]*;?/gi, "").trim()}"`);
  const idx = at[at.length - 1] + 1;
  const parent = at.slice(0, -1);
  return { edits: [{ op: "insert", parent, index: idx, html: `<${o.tag}${attrs} data-oa-placeholder="Point"></${o.tag}>` }], select: parent.concat(idx) };
}

// Tab and Shift-Tab on a slide's bullet: one level in (by 1) or out (by -1), at most four in. The level is the bullet's
// margin-left, 1.5em a level (lib/turn-deck.mjs writes 46px a level); PowerPoint reads the indent as the list's level.
export const BULLET_LEVELS = 4;
export function bulletLevelOf(marginLeft) {
  const v = String(marginLeft || "").trim(), n = parseFloat(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(BULLET_LEVELS, Math.round(/em$/i.test(v) ? (n - 1.2) / 1.5 : /px$/i.test(v) ? (n - 38) / 46 : 0)));
}
export function bulletLevel(text, at, by) {
  const n = B.nodeAt(B.parse(text), at);
  if (!n) throw new B.ChangeError("that element isn't there any more");
  const now = bulletLevelOf(decls(text, at)["margin-left"]), lvl = Math.max(0, Math.min(BULLET_LEVELS, now + by));
  if (lvl === now) return { edits: [], select: at };
  return { edits: [{ path: at, tag: n.tag, style: { "margin-left": lvl ? `${+(1.2 + 1.5 * lvl).toFixed(1)}em` : null } }], select: at };
}

// Link (⌘K) on a slide's text: the text as a whole links to href (its words inside <a href>), or the link it is, or
// holds all its words in, goes there instead; an empty href takes the link off again, its words kept.
// plain: the words keep their look (a link to another artboard, as a prototype's: no blue, no underline).
export function linkWords(text, at, href, { plain = false } = {}) {
  const n = B.nodeAt(B.parse(text), at);
  if (!n) throw new B.ChangeError("that element isn't there any more");
  const q = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const inner = (x) => text.slice(x.openEnd, x.innerEnd ?? x.end), kids = B.kids(n);
  const outside = kids.length === 1 && kids[0].tag === "a" ? text.slice(n.openEnd, kids[0].start) + text.slice(kids[0].end, n.innerEnd ?? n.end) : null;
  const a = n.tag === "a" ? { node: n, path: at } : outside != null && !outside.trim() ? { node: kids[0], path: at.concat(0) } : null;
  if (a && href) return { edits: [{ path: a.path, tag: "a", attrs: { href } }], select: at };
  if (a && a.node === n) return { edits: [{ op: "replace", path: at, html: inner(n) }], select: at.slice(0, -1) };
  if (a) return { edits: [{ op: "replace", path: at, html: text.slice(n.start, n.openEnd) + inner(a.node) + text.slice(n.innerEnd ?? n.end, n.end) }], select: at };
  if (!href) return { edits: [], select: at };
  return { edits: [{ op: "replace", path: at, html: `${text.slice(n.start, n.openEnd)}<a href="${q(href)}"${plain ? PLAIN : ""}>${inner(n)}</a>${text.slice(n.innerEnd ?? n.end, n.end)}` }], select: at };
}
const PLAIN = ' style="color: inherit; text-decoration: none"';

// A box, a picture or a group as a link as a whole: inside an <a> (href ""): out of the one it is in). The element keeps
// its place: an <a> around it has no box of its own, so one placed by position stays where it is.
export function linkWhole(text, at, href, { plain = true } = {}) {
  const root = B.parse(text), n = B.nodeAt(root, at);
  if (!n) throw new B.ChangeError("that element isn't there any more");
  const q = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const up = at.length > 1 ? B.nodeAt(root, at.slice(0, -1)) : null;
  if (n.tag === "a") return href ? { edits: [{ path: at, tag: "a", attrs: { href } }], select: at } : { edits: [{ op: "replace", path: at, html: text.slice(n.openEnd, n.innerEnd ?? n.end) }], select: at };
  if (up?.tag === "a" && B.kids(up).length === 1) {
    const p = at.slice(0, -1);
    return href ? { edits: [{ path: p, tag: "a", attrs: { href } }], select: at } : { edits: [{ op: "replace", path: p, html: text.slice(n.start, n.end) }], select: p };
  }
  if (!href) return { edits: [], select: at };
  return { edits: [{ op: "replace", path: at, html: `<a href="${q(href)}"${plain ? PLAIN : ""}>${text.slice(n.start, n.end)}</a>` }], select: at.concat(0) };
}

// The colours an artboard's elements are given in their style (#hex, rgb(), hsl()), most used first: [{colour, n}], the
// colour as written the first time (#E4E7EE and #e4e7ee are one colour; #fff and #ffffff are too).
const COLOUR = /#[0-9a-f]{8}\b|#[0-9a-f]{6}\b|#[0-9a-f]{3,4}\b|\b(?:rgba?|hsla?)\([^()]*\)/gi;
const sameColour = (c) => { const h = c.toLowerCase().replace(/\s+/g, ""); return /^#[0-9a-f]{3,4}$/.test(h) ? "#" + [...h.slice(1)].map((x) => x + x).join("") : h; };
// A colour written as a var()'s fallback (var(--accent, #2f6bff)) isn't what shows while the design system or a tweak
// sets that name: it is left out of the colours, and a colour changed everywhere leaves it as it is.
function outsideVars(st, fn, keep = true) {
  let out = "", i = 0;
  for (const m of st.matchAll(/var\(/gi)) {
    if (m.index < i) continue;
    let d = 0, j = m.index + 3;
    for (; j < st.length; j++) { if (st[j] === "(") d++; else if (st[j] === ")" && --d === 0) break; }
    out += fn(st.slice(i, m.index)) + (keep ? st.slice(m.index, j + 1) : " ");
    i = j + 1;
  }
  return out + fn(st.slice(i));
}
function eachStyled(text, fn) {
  const root = B.parse(text);
  const walk = (n, path) => B.kids(n).forEach((k, i) => { const p = path.concat(i), st = B.attrOf(k, "style"); if (st) fn(k, p, st); walk(k, p); });
  walk(B.bodyOf(root), []);
}
export function coloursOf(text) {
  const seen = new Map();
  eachStyled(text, (n, p, st) => { for (const m of outsideVars(st, (x) => x, false).match(COLOUR) || []) { const k = sameColour(m), o = seen.get(k); if (o) o.n++; else seen.set(k, { colour: m, n: 1 }); } });
  return [...seen.values()].sort((a, b) => b.n - a.n);
}
// One colour for another in every element's style, as one change of the file: {edits, select: undefined}.
export function recolour(text, from, to) {
  const want = sameColour(from), edits = [];
  eachStyled(text, (n, path, st) => {
    const next = outsideVars(st, (x) => x.replace(COLOUR, (m) => (sameColour(m) === want ? to : m)));
    if (next !== st) edits.push({ path, tag: n.tag, attrs: { style: next } });
  });
  return { edits };
}

// The ground of a whole artboard: {colour, path, tag} when an element as large as it carries it (an agent's screens),
// {colour} when it is the page's own (body in its style part, as a new artboard has it); colour null when it is no plain one.
const BODY_RULE = /((?:^|[}\s;,])body\s*\{)([^{}]*)(?=\})/gi, GROUND = /(^|;)(\s*background(?:-color)?\s*:\s*)([^;]*)/i;
// A page with a ground in <body style="…">: {name, value, from, to} (where that style stands in the text), else null.
function bodyStyle(text) {
  const body = B.bodyOf(B.parse(text)), a = body.tag === "body" && body.attrs.find((x) => x.name === "style"), d = a && B.styleOf(body).findLast(([p]) => p === "background" || p === "background-color");
  return d ? { name: d[0], value: d[1], from: a.vStart, to: a.vEnd } : null;
}
export function groundOf(text, { w, h }) {
  const full = (v, px) => /^100(\.0+)?(%|vw|vh|dvh|svh)$/.test(v || "") || (/^[\d.]+px$/.test(v || "") && parseFloat(v) >= px - 1);
  const body = B.kids(B.bodyOf(B.parse(text))), dc = body.findIndex((k) => k.tag === "x-dc"), at = dc < 0 ? [] : [dc];
  for (const [i, k] of (dc < 0 ? body : B.kids(body[dc])).entries()) {
    const st = Object.fromEntries(B.styleOf(k)), bg = st["background-color"] || st.background, all = /^0(px)?$/.test(st.inset || "");
    if (!bg || /^(none|transparent)$/i.test(bg) || !(all || ((!st.width || full(st.width, w)) && (full(st.height, h) || full(st["min-height"], h))))) continue;
    return { colour: colourIn(bg), path: [...at, i], tag: k.tag };
  }
  let colour = null;
  for (const [, css] of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) for (const m of css.matchAll(BODY_RULE)) { const bg = GROUND.exec(m[2])?.[3]; if (bg) colour = colourIn(bg); }
  const own = bodyStyle(text);
  if (own) colour = colourIn(own.value);
  return { colour };
}
// That page's own ground in another colour: the last rule that says it, else a rule of its own.
export function withGround(text, to) {
  const own = bodyStyle(text);
  if (own) return text.slice(0, own.from) + B.restyled(text.slice(own.from, own.to), { [own.name]: to }) + text.slice(own.to);
  let at = null;
  for (const s of text.matchAll(/(<style\b[^>]*>)([\s\S]*?)<\/style>/gi)) for (const m of s[2].matchAll(BODY_RULE)) {
    const g = GROUND.exec(m[2]);
    if (g) { const from = s.index + s[1].length + m.index + m[1].length + g.index + g[1].length + g[2].length; at = [from, from + g[3].length]; }
  }
  if (at) return text.slice(0, at[0]) + to + text.slice(at[1]);
  const rule = `<style>body{background:${to}}</style>`;
  if (/<\/helmet>/i.test(text)) return text.replace(/<\/helmet>/i, `${rule}</helmet>`);
  if (/<x-dc\b[^>]*>/i.test(text)) return text.replace(/<x-dc\b[^>]*>/i, (m) => `${m}<helmet>${rule}</helmet>`);
  // a web page as it was brought in, without either
  return /<\/head>/i.test(text) ? text.replace(/<\/head>/i, (m) => rule + m) : /<body\b[^>]*>/i.test(text) ? text.replace(/<body\b[^>]*>/i, (m) => m + rule) : rule + text;
}

// An element's html with its style patched ({prop: value, or null to take it out}).
function restyled(text, n, patch) {
  const open = text.slice(n.start, n.openEnd), css = B.styleText(B.patchStyle(B.styleOf(n), patch));
  const tag = /\sstyle\s*=\s*("[^"]*"|'[^']*')/i.test(open) ? open.replace(/\sstyle\s*=\s*("[^"]*"|'[^']*')/i, css ? ` style="${css.replace(/"/g, "&quot;")}"` : "")
    : css ? open.replace(/\s*(\/?)>$/, ` style="${css.replace(/"/g, "&quot;")}"$1>`) : open;
  return tag + text.slice(n.openEnd, n.end);
}
const isPlaced = (n) => /^(absolute|fixed)$/i.test(Object.fromEntries(B.styleOf(n)).position || "");
const pct = (v) => `${Math.round(v * 10000) / 10000}%`;
const LEAF_BOX = /^(img|svg|video|iframe|canvas|table)$/i;

// ⌘G with several picked (Shift-click, or a box drawn over them): one group of them all, side by side in one parent.
// picks: [{path, rect: {x, y, w, h} on the board}]. Words in the flow, all of them: wrapped where the first stands.
// Otherwise one box placed by position over them all, in the place of the frontmost, each of them in it at its own
// place as shares of the box (left, top, width; height too for a picture, a chart or a box), so the group moves,
// sizes, copies and aligns as one thing. {edits, select}
export function groupMany(text, picks) {
  if (!Array.isArray(picks) || picks.length < 2) throw new B.ChangeError("pick two or more to group");
  const root = B.parse(text), parent = picks[0].path.slice(0, -1);
  if (picks.some((p) => p.path.length !== picks[0].path.length || p.path.slice(0, -1).join() !== parent.join())) throw new B.ChangeError("they aren't side by side: group things that are in the same place, not one inside another");
  const all = picks.map((p) => ({ ...p, n: B.nodeAt(root, p.path), i: p.path[p.path.length - 1] })).sort((a, b) => a.i - b.i);
  if (all.some((x) => !x.n)) throw new B.ChangeError("one of them isn't there any more");
  const outer = (x) => text.slice(x.n.start, x.n.end);
  const gone = (keep) => all.filter((x) => x !== keep).sort((a, b) => b.i - a.i).map((x) => ({ op: "remove", path: x.path }));
  if (all.every((x) => !isPlaced(x.n))) {
    const first = all[0];
    return { edits: [...gone(first), { op: "replace", path: first.path, html: `<div data-oa-group>\n${all.map(outer).join("\n")}\n</div>` }], select: first.path };
  }
  if (all.some((x) => !x.rect || !(x.rect.w > 0) || !(x.rect.h > 0))) throw new B.ChangeError("one of them has no size on the slide");
  // rects are where they show on the board; left and top are from what they are placed in: the gap, read off one placed in px
  const ref = all.map((x) => ({ x, st: Object.fromEntries(B.styleOf(x.n)) })).find(({ x, st }) => isPlaced(x.n) && /^-?[\d.]+px$/.test(st.left || "") && /^-?[\d.]+px$/.test(st.top || ""));
  const ox = ref ? ref.x.rect.x - parseFloat(ref.st.left) : 0, oy = ref ? ref.x.rect.y - parseFloat(ref.st.top) : 0;
  const L = Math.min(...all.map((x) => x.rect.x)), T = Math.min(...all.map((x) => x.rect.y));
  const W = Math.max(...all.map((x) => x.rect.x + x.rect.w)) - L, H = Math.max(...all.map((x) => x.rect.y + x.rect.h)) - T;
  const kids = all.map((x) => restyled(text, x.n, { position: "absolute", left: pct(((x.rect.x - L) / W) * 100), top: pct(((x.rect.y - T) / H) * 100), width: pct((x.rect.w / W) * 100),
    height: LEAF_BOX.test(x.n.tag) || !B.textOf(x.n).trim() ? pct((x.rect.h / H) * 100) : null, right: null, bottom: null, margin: "0" }));
  const front = all[all.length - 1];
  const html = `<div data-oa-group style="position: absolute; left: ${Math.round(L - ox)}px; top: ${Math.round(T - oy)}px; width: ${Math.round(W)}px; height: ${Math.round(H)}px">\n${kids.join("\n")}\n</div>`;
  return { edits: [{ op: "replace", path: front.path, html }, ...gone(front)], select: parent.concat(front.i - (all.length - 1)) };
}

const isHeaderRow = (row) => !!row && row.cells.length > 0 && row.cells.every((c) => c.tag === "th");

// Whether the table the element at `at` is in has a header row (its first row all <th>): the ✓ on the cell
// menu's Header row.
export function headerRowOn(text, at) {
  const t = tableAt(text, at);
  return !!t && isHeaderRow(t.rows[0]);
}

// Table edits: {edits, select: path to select after, or null}. action: rowAbove, rowBelow, colLeft, colRight,
// moveColLeft, moveColRight, moveRowUp, moveRowDown, header, deleteRow, deleteCol, deleteTable.
export function tableEdits(text, at, action) {
  const t = tableAt(text, at);
  if (!t) throw new B.ChangeError("that is not in a table");
  const { rows } = t;
  const r = Math.max(0, t.r), c = Math.max(0, t.c);
  const row = rows[r];
  const edits = [];
  let select = null;
  switch (action) {
    case "rowAbove": case "rowBelow": {
      const ref = rows[r];
      const header = isHeaderRow(ref) && action === "rowAbove" ? false : false;
      const cells = ref.cells.map((cell) => blankLike(text, cell.path, header)).join("");
      const tr = cellOpen(text, ref.path);
      const html = `<tr${tr.attrs.replace(/\s*\/$/, "")}>${cells}</tr>`;
      const idx = ref.path[ref.path.length - 1] + (action === "rowBelow" ? 1 : 0);
      const parent = ref.path.slice(0, -1);
      edits.push({ op: "insert", parent, index: idx, html });
      select = parent.concat(idx, ref.cells[0] ? ref.cells[0].path[ref.cells[0].path.length - 1] : 0);
      break;
    }
    case "colLeft": case "colRight": {
      for (const rw of rows) {
        const ref = rw.cells[Math.min(c, rw.cells.length - 1)];
        if (!ref) continue;
        const idx = ref.path[ref.path.length - 1] + (action === "colRight" ? 1 : 0);
        edits.push({ op: "insert", parent: rw.path, index: idx, html: blankLike(text, ref.path, ref.tag === "th") });
        if (rw === row) select = rw.path.concat(idx);
      }
      break;
    }
    case "moveColLeft": case "moveColRight": {
      const d = action === "moveColRight" ? 1 : -1;
      if (c + d < 0 || c + d >= t.cols) return { edits: [], select: at };
      for (const rw of rows) {
        const cell = rw.cells[c], other = rw.cells[c + d];
        if (!cell || !other) continue;
        edits.push({ op: "move", path: cell.path, index: other.path[other.path.length - 1] });
        if (rw === row) select = other.path;
      }
      break;
    }
    case "moveRowUp": case "moveRowDown": {
      const d = action === "moveRowDown" ? 1 : -1;
      const other = rows[r + d];
      if (!other || other.path.slice(0, -1).join(".") !== row.path.slice(0, -1).join(".")) return { edits: [], select: at };
      edits.push({ op: "move", path: row.path, index: other.path[other.path.length - 1] });
      select = other.path.concat(row.cells[c] ? row.cells[c].path[row.cells[c].path.length - 1] : 0);
      break;
    }
    case "header": {
      const first = rows[0];
      if (!first) break;
      const on = !isHeaderRow(first);
      for (const cell of first.cells) {
        const o = cellOpen(text, cell.path);
        const tag = on ? "th" : "td";
        const inner = B.innerOf(text, cell.path);
        let style = B.parseStyle(o.style);
        style = on ? B.patchStyle(style, HEAD_DECLS) : B.patchStyle(style, Object.fromEntries(Object.keys(HEAD_DECLS).map((k) => [k, null])));
        const attrs = o.attrs.replace(/\sstyle\s*=\s*("[^"]*"|'[^']*'|[^\s>]*)/i, "").replace(/\s*\/$/, "");
        edits.push({ op: "replace", path: cell.path, html: `<${tag}${attrs}${style.length ? ` style="${attrEsc(B.styleText(style))}"` : ""}>${inner}</${tag}>` });
      }
      select = at;
      break;
    }
    case "deleteRow": {
      if (rows.length <= 1) return tableEdits(text, at, "deleteTable");
      edits.push({ op: "remove", path: row.path });
      const next = rows[r + 1] && rows[r + 1].path.slice(0, -1).join(".") === row.path.slice(0, -1).join(".") ? row.path : rows[r - 1]?.path;
      select = next ? next.concat(0) : t.path;
      break;
    }
    case "deleteCol": {
      if (t.cols <= 1) return tableEdits(text, at, "deleteTable");
      for (const rw of rows) if (rw.cells[c]) edits.push({ op: "remove", path: rw.cells[c].path });
      const keep = row.cells[c + 1] ? row.cells[c].path : row.cells[c - 1]?.path;
      select = keep || t.path;
      break;
    }
    case "deleteTable": edits.push({ op: "remove", path: t.path }); select = null; break;
    default: throw new B.ChangeError(`unknown table action ${action}`);
  }
  return { edits, select };
}

// ---------- the element menu

// Holds blocks of other elements: pasted elements go in it rather than after it.
const CONTAINERS = new Set(["div", "section", "main", "article", "aside", "header", "footer", "nav", "form", "body", "x-dc", "ul", "ol", "li", "figure", "fieldset", "details", "td", "th", "blockquote"]);
export const isContainer = (tag) => CONTAINERS.has(String(tag).toLowerCase());

const decls = (text, path) => Object.fromEntries(B.styleOf(B.nodeAt(B.parse(text), path)));
const change = (text, path, style) => ({ path, tag: B.nodeAt(B.parse(text), path).tag, style });

// What a delete takes: the element, or the group it is in when all that is left of the group is empty places to type (a
// slide layout's number with its line and its label): no empty label is left behind to move up where the number was.
function emptiedUp(root, path) {
  const blank = (n) => B.attrOf(n, "data-oa-placeholder") != null && !B.textOf(n).trim() && B.isLeaf(n);
  let at = path;
  while (at.length > 1) {
    const up = B.nodeAt(root, at.slice(0, -1));
    if (!up || /^(body|html)$/i.test(up.tag)) break;
    const rest = B.kids(up).filter((k, i) => i !== at[at.length - 1]);
    if (!rest.length || !rest.every(blank)) break;
    at = at.slice(0, -1);
  }
  return at;
}

// {edits, select}. arg: what the action needs (the html to paste, a scale, the siblings' z-indexes).
export function elementEdits(text, path, action, arg = {}) {
  const root = B.parse(text);
  const n = B.nodeAt(root, path);
  if (!n) throw new B.ChangeError("that element isn't there any more");
  const parent = path.slice(0, -1), i = path[path.length - 1];
  const outer = text.slice(n.start, n.end);
  const st = decls(text, path);
  switch (action) {
    case "delete": return { edits: [{ op: "remove", path: emptiedUp(root, path) }], select: null };
    case "duplicate": {
      // Placed by position (a slide's picture or box, a design's card), the copy shows as a copy rather than hiding on the
      // one it came from: arg.offset, that much down and to the right (a slide); arg.beside, that gap to its right, or
      // below when the board (arg.room: [w, h]) has no room there (a design, as FigJam and Miro). On the copy again
      // (arg.last: what the one before placed): the same step, or the one he gave the copy by moving it (Figma's ⌘D); a
      // step to the right that leaves the board goes on in a row under it, from where the row began (cards in a grid).
      // placed: {at, step, rowLeft}, for the next ⌘D.
      let html = outer, placed = null;
      const px = (v) => (/^-?\d+(?:\.\d+)?px$/.test(String(v ?? "").trim()) ? parseFloat(v) : null);
      const L = px(st.left), Tp = px(st.top), W = px(st.width) ?? 0, H = px(st.height) ?? 0, [rw, rh] = arg.room || [Infinity, Infinity];
      let dx = 0, dy = 0, step = null, rowLeft = L;
      if (/^(absolute|fixed)$/i.test(st.position || "") && L != null && Tp != null) {
        const last = arg.last;
        if (last) {
          const moved = L !== last.at.left || Tp !== last.at.top;
          step = moved ? { dx: L - last.from.left, dy: Tp - last.from.top } : last.step;
          rowLeft = moved ? L : last.rowLeft;
          if (!step.dx && !step.dy) step = null;
        }
        if (arg.to) { dx = Math.round(arg.to.left - L); dy = Math.round(arg.to.top - Tp); step = { dx, dy }; }      // ⌥-drag: where it was let go
        else if (step) {
          ({ dx, dy } = step);
          if (dx > 0 && !dy && L + dx + W > rw) { dy = H + Math.max(0, dx - W); dx = rowLeft - L; }
        } else if (arg.beside != null) {
          const gap = Number(arg.beside) || 16;
          if (L + 2 * W + gap <= rw) dx = W + gap;
          else if (Tp + 2 * H + gap <= rh) dy = H + gap;
          else dx = dy = gap;
          step = { dx, dy };
        } else dx = dy = Number(arg.offset) || 0;
      }
      if (dx || dy) {
        const open = text.slice(n.start, n.openEnd).replace(/(\sstyle\s*=\s*")([^"]*)"/i, (m, a, css) => `${a}${css
          .replace(/(^|;)\s*left\s*:[^;]*/i, `$1 left: ${L + dx}px`).replace(/(^|;)\s*top\s*:[^;]*/i, `$1 top: ${Tp + dy}px`).replace(/^ /, "")}"`);
        html = open + text.slice(n.openEnd, n.end);
        placed = { from: { left: L, top: Tp }, at: { left: L + dx, top: Tp + dy }, step: step || { dx, dy }, rowLeft: rowLeft ?? L };
      }
      return { edits: [{ op: "insert", parent, index: i + 1, html }], select: parent.concat(i + 1), placed };
    }
    case "group": return { edits: [{ op: "replace", path, html: `<div>${outer}</div>` }], select: path };
    case "wrapFlex": return { edits: [{ op: "replace", path, html: `<div style="display: flex; gap: 8px; align-items: flex-start">${outer}</div>` }], select: path };
    case "wrapGrid": return { edits: [{ op: "replace", path, html: `<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px">${outer}</div>` }], select: path };
    case "ungroup": {
      const k = B.kids(n);
      if (!k.length) throw new B.ChangeError("it holds no elements to take out");
      // A group of ours placed by position (groupMany): each back at its place on the slide, in pixels.
      const box = isPlaced(n) && B.attrOf(n, "data-oa-group") != null ? ["left", "top", "width", "height"].map((p) => parseFloat(st[p])) : null;
      if (box && box.every(Number.isFinite)) {
        const [L, T, W, H] = box, of = (v, all, at = 0) => (/%$/.test(String(v || "")) ? at + (parseFloat(v) / 100) * all : /px$/.test(String(v || "")) ? at + parseFloat(v) : null);
        const out = k.map((c) => {
          const cs = Object.fromEntries(B.styleOf(c)), px = (v) => (v == null ? null : `${Math.round(v)}px`);
          return restyled(text, c, { position: "absolute", left: px(of(cs.left, W, L) ?? L), top: px(of(cs.top, H, T) ?? T), width: px(of(cs.width, W)), height: cs.height ? px(of(cs.height, H)) : null });
        });
        return { edits: [{ op: "replace", path, html: out.join("\n") }], select: path };
      }
      const inner = text.slice(n.openEnd, n.innerEnd ?? n.end).trim();
      return { edits: [{ op: "replace", path, html: inner }], select: path };
    }
    case "flipH": case "flipV": {
      const fn = action === "flipH" ? "scaleX(-1)" : "scaleY(-1)";
      const cur = st.transform || "";
      const has = cur.includes(fn);
      const next = (has ? cur.replace(fn, "") : `${cur} ${fn}`).replace(/\s+/g, " ").trim();
      return { edits: [change(text, path, { transform: next || null })], select: path };
    }
    case "removeFill": return { edits: [change(text, path, { background: null, "background-image": null, "background-color": "transparent" })], select: path };
    case "swapFill": {
      const fill = arg.fill || colourIn(st["background-color"] || st.background || "");
      const border = parseBorder(st.border || "");
      const line = arg.border || st["border-color"] || border.color || "";
      const width = border.width || "1px", style = border.style || "solid";
      const patch = { background: null, "background-color": line || "transparent", "border-color": null };
      patch.border = fill && fill !== "transparent" ? `${width} ${style} ${fill}` : null;
      return { edits: [change(text, path, patch)], select: path };
    }
    case "scale": {
      const k = Number(arg.scale);
      if (!(k > 0)) throw new B.ChangeError("scale is a number above 0");
      const now = Number(st.zoom) || 1;
      const z = Math.round(now * k * 1000) / 1000;
      return { edits: [change(text, path, { zoom: Math.abs(z - 1) < 0.001 ? null : String(z) })], select: path };
    }
    case "front": case "back": case "forward": case "backward": {
      const sib = (arg.siblings || []).filter((v) => Number.isFinite(v));
      const cur = Number(st["z-index"]) || 0;
      const max = sib.length ? Math.max(...sib) : 0, min = sib.length ? Math.min(...sib) : 0;
      const z = action === "front" ? Math.max(cur, max + 1) : action === "back" ? Math.min(cur, min - 1) : action === "forward" ? cur + 1 : cur - 1;
      const patch = { "z-index": String(z) };
      if (!st.position || st.position === "static") patch.position = "relative";
      return { edits: [change(text, path, patch)], select: path };
    }
    case "pasteProps": return { edits: [{ path, tag: n.tag, css: String(arg.css || "") }], select: path };
    case "paste": case "pasteInside": {
      const html = String(arg.html || "");
      const count = B.countElements(html);
      if (!count) throw new B.ChangeError("nothing to paste");
      // Onto an empty place to type (a slide layout's placeholder): it fills that place, as in Keynote and Google Slides.
      // Words take the place's own style; anything else takes its place.
      if (action === "paste" && B.attrOf(n, "data-oa-placeholder") != null && !B.textOf(n).trim() && B.isLeaf(n)) {
        const w = `<body>${html}</body>`, got = B.kids(B.bodyOf(B.parse(w))), one = count === 1 && got.length === 1 ? got[0] : null;
        const inline = (x) => B.kids(x).every((k) => /^(b|i|em|strong|span|a|br|u|s|sub|sup|mark|code|small)$/i.test(k.tag) && inline(k));
        const words = one && inline(one) && !/^(img|svg|video|iframe|canvas|table|ul|ol)$/i.test(one.tag) && B.textOf(one).trim();
        if (words) return { edits: [{ op: "replace", path, html: text.slice(n.start, n.openEnd) + w.slice(one.openEnd, one.innerEnd ?? one.end) + `</${n.tag}>` }], select: path };
        return { edits: [{ op: "replace", path, html }], select: path };
      }
      const inside = action === "pasteInside" || (isContainer(n.tag) && !CELLS.has(n.tag) && n.tag !== "li");
      const at = inside ? { parent: path, index: B.kids(n).length } : { parent, index: i + 1 };
      return { edits: [{ op: "insert", parent: at.parent, index: at.index, html }], select: at.parent.concat(at.index) };
    }
    default: throw new B.ChangeError(`unknown action ${action}`);
  }
}

// A paste or a table at a point: into `parent` as its last element; placed at (left, top) when its parent lays
// out its elements by position. {edits, select}
export function insertAt(text, parent, html, { at = null } = {}) {
  const root = B.parse(text);
  const p = parent.length ? B.nodeAt(root, parent) : B.bodyOf(root);
  if (!p) throw new B.ChangeError("that element isn't there any more");
  const index = B.kids(p).length;
  const edits = [{ op: "insert", parent, index, html }];
  const path = parent.concat(index);
  if (at) {
    const tmp = B.applyEdits(text, edits).text;
    const tag = B.nodeAt(B.parse(tmp), path)?.tag;
    if (tag) edits.push({ path, tag, style: { position: "absolute", left: `${Math.round(at.left)}px`, top: `${Math.round(at.top)}px`, margin: "0" } });
  }
  return { edits, select: path };
}

// ---------- shapes and words drawn on a board with the canvas tools

export const SANS = "system-ui, -apple-system, Segoe UI, sans-serif";

// A rectangle, an ellipse or a line of words drawn on a board, placed by position at (left, top) in the board.
// kind: rect, oval or text. A shape holds its words centred: type in it to label it.
export function drawnHtml(kind, { left, top, w = 120, h = 120 } = {}) {
  const at = `position: absolute; left: ${Math.round(left)}px; top: ${Math.round(top)}px; margin: 0`;
  if (kind === "text") return `<p style="${at}; font-family: ${SANS}; font-size: 28px; line-height: 1.25; color: #111827; white-space: pre">Text</p>`;
  const shape = kind === "oval" ? "ellipse" : "rect";
  const radius = kind === "oval" ? "50%" : "8px";
  return `<div data-oa-shape="${shape}" style="${at}; width: ${Math.max(1, Math.round(w))}px; height: ${Math.max(1, Math.round(h))}px; box-sizing: border-box; background: #e4e7ee; border-radius: ${radius}; display: flex; align-items: center; justify-content: center; text-align: center; font-family: ${SANS}; font-size: 16px; color: #111827"></div>`;
}

// Where a drawn shape goes: the board's x-dc wrapper when the body holds only that, else the body. A path.
export function topParent(text) {
  const root = B.parse(text);
  const body = B.bodyOf(root);
  if (!body) return [];
  const ks = B.kids(body);
  return ks.length === 1 && ks[0].tag === "x-dc" ? [0] : [];
}

// ---------- pasting

// HTML from the clipboard as elements: no document around them (html, head, body), no fragment marks.
export function cleanHtml(html) {
  html = String(html || "").replace(/^[\s\S]*?<!--StartFragment-->/, "").replace(/<!--EndFragment-->[\s\S]*$/, "");
  const body = /<body[^>]*>([\s\S]*?)(?:<\/body>|$)/i.exec(html);
  if (body) html = body[1];
  return html.replace(/<\/?(?:html|body)[^>]*>/gi, "").replace(/<head[^>]*>[\s\S]*?<\/head>/gi, "").replace(/<meta[^>]*>/gi, "").trim();
}

// What ⌘V puts in a board, from the clipboard's text/html and text/plain (and our own last copy, when the
// clipboard holds neither). The browser rewrites text/html as it goes onto the clipboard: every href and src made
// into a full address against the page (href="#" comes back as "http://host/a/<id>#"). Copy inside a board puts
// the element's exact text on text/plain as well, so markup there wins: every attribute as it was written.
// Words become a paragraph. "" when there is nothing to paste.
export function pasteHtml({ html = "", plain = "", fallback = "" } = {}) {
  const text = String(plain || "");
  if (/^\s*</.test(text) && B.countElements(text)) return text.trim();
  const h = cleanHtml(html);
  if (B.countElements(h)) return h;
  if (text.trim()) return `<p>${esc(text.trim()).replace(/\n/g, "<br>")}</p>`;
  return cleanHtml(fallback);
}

// ---------- boards on the canvas

// Where a duplicate of boards goes: {dx, dy} to move the copy by. `u` is the box of what is copied, `others` the
// boxes of every board on the page (the originals too). Right of the original when that spot is clear; else the
// first clear spot right of the row the original stands in (or under the row, when right of it is far off); the
// copy never overlaps another board, with `gap` between them.
export function duplicateSpot(u, others, gap = 80) {
  const clear = (x, y) => others.every((o) => x + u.w + gap / 2 <= o.x || o.x + o.w + gap / 2 <= x || y + u.h + gap / 2 <= o.y || o.y + o.h + gap / 2 <= y);
  const at = (x, y) => ({ dx: Math.round(x - u.x), dy: Math.round(y - u.y) });
  let x = u.x + u.w + gap;
  if (clear(x, u.y)) return at(x, u.y);
  // The row: the boards beside the original, top to bottom overlapping it.
  const row = others.filter((o) => o.y < u.y + u.h && u.y < o.y + o.h);
  const right = Math.max(u.x + u.w, ...row.map((o) => o.x + o.w));
  x = right + gap;
  for (let i = 0; i < others.length + 1; i++) {
    if (clear(x, u.y)) {
      // Far right of a long row: under the row is nearer.
      if (x - (u.x + u.w) <= Math.max(1600, u.w * 4)) return at(x, u.y);
      break;
    }
    const blocking = others.filter((o) => !(x + u.w + gap / 2 <= o.x || o.x + o.w + gap / 2 <= x || u.y + u.h + gap / 2 <= o.y || o.y + o.h + gap / 2 <= u.y));
    x = Math.max(...blocking.map((o) => o.x + o.w)) + gap;
  }
  let y = Math.max(u.y + u.h, ...row.map((o) => o.y + o.h)) + gap;
  for (let i = 0; i < others.length + 1; i++) {
    if (clear(u.x, y)) return at(u.x, y);
    const blocking = others.filter((o) => !(u.x + u.w + gap / 2 <= o.x || o.x + o.w + gap / 2 <= u.x || y + u.h + gap / 2 <= o.y || o.y + o.h + gap / 2 <= y));
    y = Math.max(...blocking.map((o) => o.y + o.h)) + gap;
  }
  return at(u.x, y);
}

// The colour in a background shorthand, if it is a plain one.
function colourIn(v) {
  const m = /(#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|\b(?:transparent|white|black|red|blue|green|gray|grey|yellow|orange|purple|pink)\b)/i.exec(String(v));
  return m ? m[1] : "";
}

function parseBorder(v) {
  const out = { width: "", style: "", color: "" };
  const parts = String(v).match(/(?:[a-z-]+\([^)]*\)|[^\s]+)/gi) || [];
  for (const p of parts) {
    if (/^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/i.test(p)) out.style = p;
    else if (/^\d|^(thin|medium|thick)$/i.test(p)) out.width = p;
    else out.color = p;
  }
  return out;
}

// The HTML of an element with its looks written into it, for Copy as SVG: the shim sends the element with every
// computed style inlined; this wraps it in an SVG.
export function svgOf(html, w, h) {
  const W = Math.max(1, Math.round(w)), H = Math.max(1, Math.round(h));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><foreignObject x="0" y="0" width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml">${html}</div></foreignObject></svg>`;
}

export { esc };
