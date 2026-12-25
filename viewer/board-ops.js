// OpenRender whiteboard operations: edits to a whiteboard.json as a list of small operations, like the canvas
// ops of a design (canvas-ops.js). The server applies them to the latest whiteboard.json (lib/store.mjs), and the
// browser applies the same ones to what it shows at once and keeps their inverses for undo. Plain JavaScript,
// runs in Node and browsers.
//
// whiteboard.json (v: 2):
//   {v: 2, pages: [{id, name, parent?}], items: {<id>: item}, order: [<id>, ...]}   order stacks items bottom to top
//   A page with a parent (another page's id) is its subpage; the list keeps each page right before its subpages.
//
// Items, by kind. Every item may also have page (the first page when left out), locked: true, group (a group id
// shared by the items grouped together) and parent (the section it sits in; it moves with it).
//   sticky     {x, y, w, h, text, fill?, author?, rot?, size?, bold?, italic?, underline?, color?, align?}
//   text       {x, y, w, text, size?, bold?, italic?, underline?, color?, align?}     h is the text's own height
//   shape      {x, y, w, h, shape, text?, fill?, border?, textSize?, bold?, italic?, underline?, color?, align?}
//              shape: rect, ellipse, pill, diamond, hexagon, parallelogram, cylinder, queue, document, cloud, person
//   section    {x, y, w, h, title?, size?, fill?}     size: the title's (14 by default)
//   connector  {from, to, route?: elbow | straight, label?, head?: end | both | none, dash?, color?, width?}
//              an end is {item, side?} (side: top, right, bottom, left; the nearest when left out) or {x, y}
//   stroke     {x, y, w, h, d, tool?: pen | marker | highlighter, color?, width?}    d is relative to (x, y)
//   sticker    {x, y, size?, name, initial?}
//   image      {x, y, w, h, src, alt?}       src: an asset path in the artifact (assets/<name>) or an http(s) URL
//   video      {x, y, w, h, src, poster?}   src and poster as an image's src; it plays in place
//   table      {x, y, w, h, rows, cols?, size?, fills?, heat?, header?}   rows: [[cell, ...], ...] short words; the
//              first row is bold unless header is false; fills {"r,c": fill}; heat: the columns that show a heat map;
//              size: its text's (14). cols: each column's width, shares of w. With cols a cell's words wrap and the
//              table grows to hold them; without, the columns are equal and each cell is one line, cut where it ends
//   pagecard   {x, y, w, h, target}    a card that opens page `target`: a small picture of it, its name, its parent
//
// sticky, shape and text may also have list (bullet | number: each line an item) and link (an http(s) URL).
// Their words (and a table's cells) may mention or link a page: @[Page name](page:<id>) and [Page name](page:<id>)
// (page-refs.js). Renaming a page renames every mention and link to it.
//
// Ops:
//   item.add     {id?, item, at?}       an id is made when none is given; at = place in order (a section goes to
//                                       the bottom and everything else to the top when left out)
//   item.update  {id, set, was?}        shallow merge; a null value removes the key. was: {text?, title?, label?}, the
//                                       words the writer began from: words someone wrote meanwhile are kept with these
//                                       (words3.js), refused when both changed the same ones. set.kind turns a sticky, a shape
//                                       or a text into another of the three (turned() below). set.page
//                                       takes an item to another page, a section with what it holds
//   item.copy    {ids, page?, dx?, dy?}  copies of items, a section with what it holds, with the connectors between them;
//                                       clear of what the page holds when dx and dy are left out. Gives {ids: {old: new}}
//   table.cells  {id, cells, was?}      the words of some cells, {"row,column": text}, from 0; the others stay
//   row.add      {id, at?, cells?, was?}   an empty row, or one with these words, before row `at` (from 0; last when left
//                                       out); fills and the heat map move along, the other cells stay as they are
//   row.remove   {id, at, was?}         and so col.add {id, at?, cells?, was?} and col.remove {id, at, was?}
//                                       was, of these five: {rows}, the table's as the writer saw them, so a row or column
//                                       is found where it is by now, and words written in a cell meanwhile stay with these
//                                       (or, both changed the same: refused)
//   item.remove  {id, was?}             also removes the connectors attached to it, and frees its children. was: as
//                                       item.update's, and a table's rows; when its words changed since, the result
//                                       says so (note)
//   page.add     {page, at?}            page = {id?, name, parent?}; a subpage goes after its parent's last one
//   page.update  {id, set}              set.parent moves it under another page (null: to the top); a loop is refused
//   page.remove  {id, force?, was?}     refused while the page holds items or subpages, unless force (then they go too).
//                                       was: {<item id>: its words (wordsOfItem)}, what the remover saw on it: what was put
//                                       or written there since is said (note)
//   page.copy    {id, name?}            a copy right after it, with its items but not its subpages. Gives {id, name, ids}
//   page.move    {id, at}               moves a page, with its subpages, to place `at` among its siblings (from 0)
//   order.set    {order}                bottom to top; ids not there are skipped, the rest keep their place after
//                {ids, to}              to: front | back; these over, or under, everything else
//   group        {ids, group?}          gives the items one group id (made when none is given)
//   ungroup      {ids?, group?}         takes the group off these items, or off every item in the group
//   undo.board   takes back what a batch changed where it is still so (board-undo.js makes and applies it); never
//                refused for what others did meanwhile; when nothing of it could be, its result says so (note)
//
// A field the item's kind doesn't have (FIELDS below) is refused; section is taken for parent. An item belongs only to a
// section on its own page: one that goes to another page leaves a section that stays, and an arrow whose two ends are
// on different pages then goes. The result of such an op says so in `note`.
//
// A locked item can't be moved, resized or removed: an update that touches its place or size is refused unless
// it only sets `locked`.

import { OpError, randomId, merge, insertAt, pageTree, subtreeIds, tidyPages, movePageIn } from "./canvas-ops.js";
import { renameRefs, mapItemWords, REF } from "./page-refs.js";
import { webHref, runsScript } from "./links.js";
import { dict, own, badKey } from "./own.js";
import { undoOf, undoBoard, same } from "./board-undo.js";
import { words3 } from "./words3.js";
import { boxOf, ends, union, freeSpot, sectionAt, titleRoom } from "./board-geom.js";      // (it reads this file too, also only when called)

export { OpError, randomId, pageTree, subtreeIds };

export const KINDS = ["sticky", "text", "shape", "section", "connector", "stroke", "sticker", "image", "table", "video", "pagecard"];
export const PAGECARD = { w: 240, h: 180 };
export const LISTS = ["bullet", "number"];
export const TABLE_ROW = 36, TABLE_COL = 120, TABLE_MAX = { rows: 100, cols: 30, cell: 200 };
export const SHAPES = ["rect", "ellipse", "pill", "diamond", "hexagon", "parallelogram", "cylinder", "queue", "document", "cloud", "person"];
export const SIDES = ["top", "right", "bottom", "left"];
export const ROUTES = ["elbow", "straight"];
export const HEADS = ["end", "both", "none"];
export const PEN_TOOLS = ["pen", "marker", "highlighter"];
export const ALIGNS = ["left", "center", "right"];
export const OP_NAMES = ["item.add", "item.update", "item.copy", "table.cells", "row.add", "row.remove", "col.add", "col.remove", "item.remove", "page.add", "page.update", "page.copy", "page.remove", "page.move", "order.set", "group", "ungroup"];

// Block colours (stickies, shapes, sections) and line colours (drawing, connectors, text).
export const FILLS = dict({
  yellow: "#fdeea0", orange: "#fbd3b0", pink: "#f8cbdc", green: "#cfe8c6", blue: "#c9dcfa", purple: "#ddd0f6",
  grey: "#dfe2e8", white: "#ffffff",
});
export const INKS = dict({ ink: "#1f2433", terracotta: "#c4623f", blue: "#2f6fe0", green: "#2e8a57", purple: "#7a4fd6" });
export const STICKY_SIZE = 180;

// The fields an item has, by kind, besides these that every kind has.
const ANY = ["kind", "id", "page", "parent", "locked", "group", "author"], BOX = ["x", "y", "w", "h"];
const WORDS = ["text", "bold", "italic", "underline", "color", "align", "list", "link"];
export const FIELDS = dict({
  sticky: [...BOX, ...WORDS, "size", "fill", "rot"],
  text: [...BOX, ...WORDS, "size"],
  shape: [...BOX, "shape", ...WORDS, "textSize", "fill", "border", "borderColor"],
  section: [...BOX, "title", "size", "fill"],
  connector: ["from", "to", "label", "route", "head", "dash", "color", "width"],
  stroke: [...BOX, "d", "tool", "color", "width"],
  sticker: [...BOX, "name", "size", "initial"],
  image: [...BOX, "src", "alt"],
  table: [...BOX, "rows", "cols", "size", "header", "heat", "fills"],
  video: [...BOX, "src", "poster"],
  pagecard: [...BOX, "target"],
});
// Another name for a field the kind has, taken as meant.
const ALSO = dict({ section: "parent", textSize: "size", size: "textSize", text: "title", title: "text" });
// What to use for a name nobody has, where it isn't the one spelled most like it.
const MEANT = dict({ name: ["title", "text"], label: ["text", "title"], colour: ["fill", "color"], color: ["fill"], fill: ["color", "fills"], background: ["fill"], fontSize: ["size", "textSize"], width: ["w"], height: ["h"], columns: ["cols"], colWidths: ["cols"], cells: ["rows"], url: ["link", "src"], href: ["link", "src"], font: ["size", "textSize"], type: ["shape", "kind"], style: ["dash"], arrow: ["head"], rotation: ["rot"] });

// ---------- tables: how wide and how high their cells are, the same for the page, a click and an agent's tool

const CELL_PAD = 21, CELL_LINE = 1.35, CELL_ROOM = 17, COL_MOST = 320;      // left, right and border; line height; above, below and border
const tableRows = (it) => (Array.isArray(it.rows) && it.rows.length ? it.rows.map((r) => (Array.isArray(r) && r.length ? r : [""])) : [[""]]);
// A mention shows as its page's name, with an icon.
const asShown = (t) => String(t ?? "").replace(REF, (_all, at, name) => (at ? `ooo ${name}` : name));

// How wide some words are, near enough: each letter as wide as it is in the board's font (Public Sans), in hundredths of
// the size.
const LETTERS = new Map([[23, ".:"], [24, " ,;"], [25, "i'!"], [26, "j|"], [28, "I"], [30, "l([]"], [31, ")"], [35, "/"], [38, "-"], [39, "rtJ"], [40, "f"], [41, "1"], [48, "z"], [50, "v"], [51, "s"], [52, "?"], [54, "cy"], [55, "a+="], [56, "kx"], [57, "eo"], [58, "hnuL"], [59, "FT"], [60, "27bdpq"], [61, "0Y"], [62, "69gE"], [63, "34"], [64, "5PZ"], [65, "8"], [66, "$"], [67, "BSV"], [68, "KR"], [69, "CDX"], [70, "U"], [71, "A&"], [73, "GO"], [75, "NQ"], [77, "H"], [78, "w"], [86, "m"], [89, "M"], [90, "%"], [95, "W"]]
  .flatMap(([w, all]) => [...all].map((ch) => [ch, w / 100])));
export function textWidth(s, size, bold = false) {
  let n = 0;
  for (const ch of String(s)) n += LETTERS.get(ch) ?? (ch.charCodeAt(0) > 0x2e80 ? 1 : 0.6);
  return n * size * (bold ? 1.03 : 1);
}
// Words as the lines they take in a width. A word wider than that is a line of its own.
export function wrapWords(text, width, size, bold) {
  const out = [];
  for (const para of String(text).split("\n")) {
    let line = "";
    for (const word of para.split(/ +/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, size, bold) > width) { out.push(line); line = word; } else line = next;
    }
    out.push(line);
  }
  return out;
}

const tableSize = (it) => (it.size > 0 ? it.size : 14);
const hasCols = (it, n) => Array.isArray(it.cols) && it.cols.length === n && it.cols.every((w) => isNum(w) && w > 0);
// A table as drawn: {size, cols: [width], rows: [height], h, wraps, cut: ["row,column" whose words are cut or, where they
// wrap, broken inside a word]}.
// Words pasted from outside onto a board, read as what they most look like: cells (two or more columns split by tabs,
// as a sheet or a web page's table copies them) are a table; a bulleted or numbered list is a sticky an item; anything
// else is one text with its lines. Each kept within what a board holds.
export function pastedWords(plain) {
  const lines = String(plain ?? "").replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").split("\n");
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  while (lines.length && !lines[0].trim()) lines.shift();
  if (!lines.length) return null;
  const cut = (t, n) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
  if (lines.length >= 1 && lines.some((l) => l.includes("\t"))) {
    const rows = lines.slice(0, TABLE_MAX.rows).map((l) => l.split("\t").slice(0, TABLE_MAX.cols).map((c) => cut(c.trim(), TABLE_MAX.cell)));
    const n = Math.max(...rows.map((r) => r.length));
    if (n >= 2) return { kind: "table", rows: rows.map((r) => [...r, ...Array(n - r.length).fill("")]) };
  }
  const MARK = /^\s*(?:[-*•◦▪‣–]|\d{1,3}[.)]|[a-z][.)])\s+(?=\S)/i, filled = lines.filter((l) => l.trim());
  if (filled.length >= 2 && filled.every((l) => MARK.test(l))) return { kind: "list", items: filled.slice(0, 60).map((l) => cut(l.replace(MARK, "").trim(), 400)) };
  return { kind: "text", text: cut(lines.map((l) => l.replace(/\s+$/, "")).join("\n"), 5000) };
}

export function tableGrid(it) {
  const rows = tableRows(it), n = Math.max(...rows.map((r) => r.length)), size = tableSize(it), head = it.header !== false;
  const wraps = hasCols(it, n), sum = wraps ? it.cols.reduce((a, b) => a + b, 0) : n, w = it.w || sum, cut = [];
  const cols = Array.from({ length: n }, (_, c) => ((wraps ? it.cols[c] : 1) / sum) * w);
  const need = rows.map((r, y) => {
    let lines = 1;
    r.forEach((t, c) => {
      const room = Math.max(size, cols[c] - CELL_PAD) + 1, bold = head && y === 0, ls = wraps ? wrapWords(asShown(t), room, size, bold) : [asShown(t)];
      const wide = ls.map((l) => textWidth(l, size, bold));
      if (wide.some((v) => v > room)) cut.push(`${y},${c}`);
      lines = Math.max(lines, wide.reduce((s, v) => s + Math.max(1, Math.ceil(v / room)), 0));
    });
    return wraps ? Math.max((TABLE_ROW * size) / 14, lines * size * CELL_LINE + CELL_ROOM) : 0;
  });
  const total = Math.ceil(need.reduce((a, b) => a + b, 0)), h = Math.max(it.h || 0, total);
  return { size, cols, rows: need.map((v) => v + (h - total) / rows.length), h, wraps, cut };
}
// Column widths that suit the words: as wide as their longest line, up to 320, the rest wraps. In a width that is
// given: equal while every line fits, else shared out by what each column holds. Returns {cols, w}.
export function fitCols(it, w = null) {
  const rows = tableRows(it), n = Math.max(...rows.map((r) => r.length)), size = tableSize(it), k = size / 14;
  const most = Array(n).fill(0), least = Array(n).fill(0);
  rows.forEach((r, y) => r.forEach((t, c) => {
    const bold = it.header !== false && y === 0, s = asShown(t);
    most[c] = Math.max(most[c], textWidth(s, size, bold) + CELL_PAD + 2);
    least[c] = Math.max(least[c], 48, ...s.split(" ").map((x) => textWidth(x, size, bold) + CELL_PAD + 2));
  }));
  const add = (a) => a.reduce((x, y) => x + y, 0), whole = (a) => a.map((v) => Math.max(1, Math.round(v)));
  if (w == null) {
    const cols = whole(most.map((v, c) => Math.max(TABLE_COL * k, least[c], Math.min(COL_MOST * k, v))).map(Math.ceil));
    return { cols, w: add(cols) };
  }
  let cols;
  if (Math.max(...most) <= w / n) cols = Array(n).fill(w / n);
  else if (add(most) <= w) cols = most.map((v) => v + (w - add(most)) / n);
  else if (add(least) >= w) cols = least.map((v) => (v / add(least)) * w);
  else {
    // A column that is short goes on one line; the long ones share what is left.
    cols = Array(n).fill(0);
    let rest = w, open = cols.map((_, c) => c), go = true;
    const need = (cs) => add(cs.map((c) => least[c]));
    while (go) {
      const c = open.filter((x) => most[x] <= rest / open.length).sort((x, y) => most[x] - most[y])[0];
      go = c !== undefined && rest - most[c] >= need(open.filter((x) => x !== c));
      if (go) { cols[c] = most[c]; rest -= most[c]; open = open.filter((x) => x !== c); }
    }
    const more = add(open.map((c) => most[c] - least[c])) || 1;
    for (const c of open) cols[c] = least[c] + ((rest - need(open)) * (most[c] - least[c])) / more;
  }
  return { cols: whole(cols), w };
}
// What to set on a table for a row or a column (axis "r" or "c") put in at `at` (d 1, with these cells' words) or taken
// out there (d -1): it grows or shrinks by that one, and the fills, the heat map and the widths move along.
export function tableWith(it, axis, at, d, cells = []) {
  const n = Math.max(1, ...tableRows(it).map((r) => r.length)), grid = tableGrid(it);
  const rows = tableRows(it).map((r) => [...r, ...Array(n - r.length).fill("")]), room = (it.h || grid.h) / rows.length;
  const moved = (k) => (k >= at + (d < 0 ? 1 : 0) ? k + d : k);
  let fills = null;
  for (const [k, v] of Object.entries(it.fills || {})) {
    const [r, c] = k.split(",").map(Number);
    if (d < 0 && (axis === "r" ? r : c) === at) continue;
    (fills ||= {})[axis === "r" ? `${moved(r)},${c}` : `${r},${moved(c)}`] = v;
  }
  if (axis === "r") {
    if (d > 0) rows.splice(at, 0, Array.from({ length: n }, (_, c) => cells[c] ?? "")); else rows.splice(at, 1);
    return { rows, h: Math.round((it.h || grid.h) + (d > 0 ? (grid.wraps ? (TABLE_ROW * grid.size) / 14 : room) : -grid.rows[at])), fills };
  }
  const cw = d > 0 ? it.w / n : grid.cols[at], cols = grid.cols.map((w) => Math.max(1, Math.round(w)));
  if (d > 0) cols.splice(at, 0, Math.max(1, Math.round(cw))); else cols.splice(at, 1);
  const heat = (it.heat || []).filter((c) => d > 0 || c !== at).map(moved);
  return { rows: rows.map((r, y) => (d > 0 ? [...r.slice(0, at), cells[y] ?? "", ...r.slice(at)] : r.filter((_, c) => c !== at))), w: Math.round(it.w + d * cw), ...(grid.wraps ? { cols } : {}), fills, heat: heat.length ? heat : null };
}
// A table whose cells wrap is never lower than its words.
function fitTable(it) {
  if (it.kind !== "table" || !Array.isArray(it.rows) || !it.rows.length || !it.rows.every((r) => Array.isArray(r) && r.length) || !(it.w > 0)) return;
  const g = tableGrid(it);
  if (g.wraps && !(it.h >= g.h)) it.h = g.h;
}
// Rows that came without column widths: the columns that are there keep theirs, a new one gets the average.
function keepCols(next, was) {
  const n = Array.isArray(next.rows) ? Math.max(1, ...next.rows.map((r) => (Array.isArray(r) ? r.length : 1))) : 0, old = was.cols;
  if (!n || !Array.isArray(old) || !old.length || old.length === n) return;
  const mean = Math.round(old.reduce((a, b) => a + b, 0) / old.length) || TABLE_COL;
  next.cols = Array.from({ length: n }, (_, i) => old[i] ?? mean);
}

// Where line i of the writer's rows (or columns) is in the table now, or -1: what it holds is found again in the same
// order; one whose words changed since is the one in its place between those, the one most like it when there are more.
export function lineNow(was, now, i) {
  const a = was.map((l) => JSON.stringify(l)), b = now.map((l) => JSON.stringify(l)), n = a.length, m = b.length;
  const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) t[x][y] = a[x] === b[y] ? t[x + 1][y + 1] + 1 : Math.max(t[x + 1][y], t[x][y + 1]);
  let from = [-1, -1], to = [n, m];
  for (let x = 0, y = 0; x < n && y < m;) {
    if (a[x] === b[y]) { if (x === i) return y; if (x < i) from = [x, y]; else { to = [x, y]; break; } x++; y++; } else if (t[x + 1][y] >= t[x][y + 1]) x++; else y++;
  }
  const there = to[1] - from[1] - 1;
  if (there === to[0] - from[0] - 1) return from[1] + (i - from[0]);
  let best = -1, most = 0, tie = false;
  for (let y = from[1] + 1; y < to[1]; y++) {
    const like = now[y].filter((c, k) => c !== "" && c === was[i][k]).length;
    if (like > most) { best = y; most = like; tie = false; } else if (like === most) tie = true;
  }
  return tie ? -1 : best;
}
const square = (rows) => { const n = Math.max(1, ...rows.map((r) => r.length)); return rows.map((r) => [...r, ...Array(n - r.length).fill("")]); };
const across = (rows) => rows[0].map((_, c) => rows.map((r) => r[c]));
// The rows a writer saw against those there are: {row(i), col(i)} -> where it is now, or -1.
function sinceSaw(i, op, it) {
  const saw = isObj(op.was) ? op.was.rows : undefined;
  if (saw === undefined) return null;
  if (!Array.isArray(saw) || !saw.length || saw.length > TABLE_MAX.rows || !saw.every((r) => Array.isArray(r) && r.length && r.length <= TABLE_MAX.cols && r.every((c) => typeof c === "string"))) fail(i, op, "was.rows is the table's rows as you saw them");
  const was = square(saw), now = square(it.rows);
  if (JSON.stringify(was) === JSON.stringify(now)) return null;
  const rows = was.length === now.length, cols = was[0].length === now[0].length;
  return { was, now, row: (r) => (r >= was.length ? -1 : cols ? lineNow(was, now, r) : rows ? r : -1), col: (c) => (c >= was[0].length ? -1 : cols ? c : rows ? lineNow(across(was), across(now), c) : -1) };
}

// The cell [r, c] of the rows a writer saw, in the rows there are now: [r, c], or null when it isn't there any more.
export function cellNow(was, now, r, c) {
  const s = sinceSaw(0, { was: { rows: was } }, { rows: now }), at = s ? [s.row(r), s.col(c)] : [r, c];
  return at[0] < 0 || at[1] < 0 ? null : at;
}

// An item's words, all of them in one text: whether they are others now.
export const wordsOfItem = (it) => ["text", "title", "label"].filter((f) => it?.[f]).map((f) => it[f]).concat(it?.kind === "table" ? it.rows.flat().filter(Boolean) : []).join("\n");

// ---------- fields

const hasField = (kind, k) => ANY.includes(k) || FIELDS[kind]?.includes(k);
// The field of `kind` that k stands for: k itself, the one it is another name of, or null.
export function fieldOf(kind, k) {
  if (hasField(kind, k)) return k;
  return ALSO[k] && hasField(kind, ALSO[k]) ? ALSO[k] : null;
}
// "a table has no field foo: use rows. It has ...": what is wrong with a field, and what there is.
export function noField(kind, k) {
  const fields = FIELDS[kind] || [], plain = (w) => String(w).replace(/[^a-z0-9]/gi, "").toLowerCase(), w = plain(k);
  const near = (MEANT[k] || []).find((f) => fields.includes(f)) || fields.find((f) => plain(f) === w) || (w.length > 2 ? fields.find((f) => f.length > 2 && (plain(f).includes(w) || w.includes(plain(f)))) : null);
  return `a ${kind} has no field ${JSON.stringify(k)}${near ? `: use ${near}` : ""}. It has ${[...fields, "section", "page", "locked"].join(", ")}`;
}

const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const MOVE_KEYS = ["x", "y", "w", "h", "d", "page", "from", "to", "size", "rot"];
const NUM_KEYS = ["x", "y", "w", "h", "rot", "size", "textSize", "width", "border"];
const TEXT_KEYS = ["text", "fill", "author", "color", "title", "label", "name", "initial", "src", "d", "group", "parent", "poster", "link", "target"];
const BOOL_KEYS = ["locked", "bold", "italic", "underline", "dash", "header"];
const MAX_OPS = 5000;

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

export const firstPage = (b) => b.pages[0]?.id;
export const pageOfItem = (b, item) => item?.page ?? firstPage(b);

// A whiteboard of the right shape. A v1 file ({v: 1, items: []}) becomes v2: its items keep their fields and
// get an id and the first page.
export function normalize(b) {
  if (!isObj(b)) b = {};
  // Items by their ids are this kind of board, whatever number the file has (none, or a newer version's): never thrown out.
  if (isObj(b.items)) { if (!(b.v > 2)) b.v = 2; }
  else {
    const old = Array.isArray(b.items) ? b.items : [];
    const items = dict({}), order = [];
    for (const it of old) {
      if (!isObj(it)) continue;
      let id = typeof it.id === "string" && ID.test(it.id) && !items[it.id] ? it.id : null;
      while (!id || items[id]) id = "i" + randomId(10);
      const { id: _drop, ...rest } = it;
      items[id] = rest;
      order.push(id);
    }
    b = { ...b, v: 2, items, order };
  }
  if (!Array.isArray(b.pages)) b.pages = [];
  b.items = dict(isObj(b.items) ? b.items : {});      // looked up by their ids alone
  if (!Array.isArray(b.order)) b.order = [];
  if (!b.pages.length) b.pages.push({ id: "p1", name: "Page 1" });
  b.pages = tidyPages(b.pages);
  for (const it of Object.values(b.items)) if (isObj(it)) cleanItem(it);
  return b;
}
// A file written by hand or by an agent skips the checks an op gets, and the pages draw what they read: numbers are
// numbers, and a link is text that runs no script (one to another app stays in the file, and isn't drawn as a link).
function cleanItem(it) {
  for (const k of NUM_KEYS) {
    if (!(k in it) || isNum(it[k]) || it[k] == null) continue;
    const n = typeof it[k] === "string" && it[k].trim() ? Number(it[k].trim().replace(/px$/i, "")) : NaN;
    if (isNum(n)) it[k] = n; else delete it[k];
  }
  if ("section" in it) delete it.section;       // (the section an item is in is its parent)
  if (it.link != null && (typeof it.link !== "string" || runsScript(it.link))) delete it.link;
}

export const emptyBoard = () => ({ v: 2, pages: [{ id: "p1", name: "Page 1" }], items: {}, order: [] });

// Items in stacking order, bottom to top: the order list first, then any it leaves out.
export function ordered(b) {
  const seen = new Set();
  const out = [];
  for (const id of b.order) if (b.items[id] && !seen.has(id)) { seen.add(id); out.push(id); }
  for (const id of Object.keys(b.items)) if (!seen.has(id)) out.push(id);
  return out;
}

const pagesSaid = (b) => `the pages are ${b.pages.map((q) => `${q.id} (${q.name})`).join(", ")}`;
function fail(i, op, msg) {
  throw new OpError(`op ${i + 1} (${op?.op ?? "?"}): ${msg}`);
}

function checkKeys(i, op, obj, what) {
  for (const k of Object.keys(obj)) if (badKey(k)) fail(i, op, `${what} can't have a key named ${k}`);
}

function checkEnd(i, op, b, end, which, selfId) {
  if (!isObj(end)) fail(i, op, `a connector's ${which} is {item, side?} or {x, y}`);
  checkKeys(i, op, end, which);
  if (end.item != null) {
    if (typeof end.item !== "string") fail(i, op, `${which}.item is an item id`);
    const t = b.items[end.item];
    if (!t) fail(i, op, `${which}: no item ${JSON.stringify(end.item)}`);
    if (end.item === selfId || t.kind === "connector") fail(i, op, `${which}: a connector joins items, not connectors`);
    if (end.side != null && !SIDES.includes(end.side)) fail(i, op, `${which}.side is one of ${SIDES.join(", ")}`);
  } else if (!isNum(end.x) || !isNum(end.y)) fail(i, op, `a connector's ${which} needs an item or x and y`);
}

function checkItem(i, op, b, it, selfId) {
  if (!isObj(it)) fail(i, op, "an item is an object");
  checkKeys(i, op, it, "an item");
  if (!KINDS.includes(it.kind)) fail(i, op, `kind is one of ${KINDS.join(", ")}`);
  for (const k of NUM_KEYS) if (k in it && !isNum(it[k])) fail(i, op, `${k} must be a number`);
  for (const k of TEXT_KEYS) if (k in it && typeof it[k] !== "string") fail(i, op, `${k} must be text, not ${JSON.stringify(it[k])?.slice(0, 40)}`);
  for (const k of BOOL_KEYS) if (k in it && typeof it[k] !== "boolean") fail(i, op, `${k} must be true or false`);
  if ("align" in it && !ALIGNS.includes(it.align)) fail(i, op, `align is one of ${ALIGNS.join(", ")}`);
  if (it.page !== undefined && (typeof it.page !== "string" || !b.pages.some((p) => p.id === it.page))) fail(i, op, `no page ${JSON.stringify(it.page)}; ${pagesSaid(b)}`);
  if (it.parent !== undefined) {
    const p = b.items[it.parent];
    if (!p || p.kind !== "section") fail(i, op, `parent ${JSON.stringify(it.parent)} is not a section`);
    if (it.parent === selfId) fail(i, op, "an item can't be its own parent");
  }
  const kind = it.kind;
  const box = () => { if (!(it.w > 0 && it.h > 0)) fail(i, op, `a ${kind} needs w and h above 0`); };
  const at = () => { if (!isNum(it.x) || !isNum(it.y)) fail(i, op, `a ${kind} needs x and y`); };
  if (kind === "connector") {
    checkEnd(i, op, b, it.from, "from", selfId);
    checkEnd(i, op, b, it.to, "to", selfId);
    if ("route" in it && !ROUTES.includes(it.route)) fail(i, op, `route is one of ${ROUTES.join(", ")}`);
    if ("head" in it && !HEADS.includes(it.head)) fail(i, op, `head is one of ${HEADS.join(", ")}`);
    if ("width" in it && !(it.width > 0)) fail(i, op, "width must be above 0");
    return;
  }
  at();
  if (kind === "sticky" || kind === "shape" || kind === "section" || kind === "image" || kind === "video" || kind === "table" || kind === "pagecard") box();
  if (kind === "pagecard") {
    if (typeof it.target !== "string" || !ID.test(it.target)) fail(i, op, "a page card needs target, the id of the page it opens");
    // A new card, or one sent to another page, must name a page that is there; one whose page was deleted stays.
    if ((op.op === "item.add" || "target" in (op.set || {})) && !b.pages.some((p) => p.id === it.target)) fail(i, op, `no page ${JSON.stringify(it.target)} to open; ${pagesSaid(b)}`);
  }
  if (kind === "sticky" && typeof it.text !== "string") fail(i, op, "a sticky needs text (it may be empty)");
  if (kind === "text") {
    if (typeof it.text !== "string") fail(i, op, "a text needs text");
    if ("w" in it && !(it.w > 0)) fail(i, op, "w must be above 0");
  }
  if (kind === "shape" && !SHAPES.includes(it.shape)) fail(i, op, `shape is one of ${SHAPES.join(", ")}`);
  if (kind === "stroke") {
    if (!it.d) fail(i, op, "a stroke needs d, an SVG path relative to x, y");
    if ("tool" in it && !PEN_TOOLS.includes(it.tool)) fail(i, op, `tool is one of ${PEN_TOOLS.join(", ")}`);
  }
  if (kind === "sticker" && !it.name) fail(i, op, "a sticker needs a name");
  if (kind === "image") {
    const src = it.src;
    const ok = typeof src === "string" && (/^https?:\/\/\S+$/.test(src) || (/^assets\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(src)));
    if (!ok) fail(i, op, "an image's src is assets/<file> in this artifact, or an http(s) URL");
  }
  if (kind === "video") {
    const ok = (v) => typeof v === "string" && (/^https?:\/\/\S+$/.test(v) || /^assets\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v));
    if (!ok(it.src)) fail(i, op, "a video's src is assets/<file> in this artifact, or an http(s) URL");
    if ("poster" in it && !ok(it.poster)) fail(i, op, "a video's poster is assets/<file> in this artifact, or an http(s) URL");
  }
  if (kind === "table") checkTable(i, op, it);
  if ("list" in it && !LISTS.includes(it.list)) fail(i, op, `list is one of ${LISTS.join(", ")}`);
  if ("link" in it && !webHref(it.link)) fail(i, op, "link is an http(s), mailto: or tel: address");
  for (const k of ["size", "textSize", "width"]) if (k in it && !(it[k] > 0)) fail(i, op, `${k} must be above 0`);
  if ("border" in it && it.border < 0) fail(i, op, "border must be 0 or more");
}

// A sticky, a shape and a text turn into each other in place, so what is joined to them and their comments stay: the
// item as the other kind, with what that kind has of it: a shape is a rect, and a text's box is a sticky's square or
// a shape's 100 high, or as high as its words when they need more (the page sends that h along).
export const TURNS = ["sticky", "shape", "text"];
function turned(it, kind) {
  const out = { kind };
  for (const [k, v] of Object.entries(it)) {
    const f = k === "kind" ? null : hasField(kind, k) ? k : ALSO[k] && hasField(kind, ALSO[k]) && k !== "text" && k !== "title" ? ALSO[k] : null;
    if (f && out[f] === undefined) out[f] = clone(v);
  }
  if (kind === "shape") out.shape = "rect";
  if (kind !== "text" && !(out.w > 0)) out.w = kind === "sticky" ? STICKY_SIZE : 200;
  if (kind !== "text" && it.kind === "text") out.h = Math.max(kind === "sticky" ? out.w || STICKY_SIZE : 100, it.h > 0 ? it.h : Math.round((it.size || 16) * 1.5 * String(it.text || "").split("\n").length + 40));
  if (kind === "text") delete out.h;
  if (kind === "sticky" && typeof out.text !== "string") out.text = "";
  return out;
}

// The fields given, under the names the kind has them by; one it doesn't have is refused. A null takes a field off,
// whatever its name.
function named(i, op, kind, given) {
  const out = {};
  for (const [k, v] of Object.entries(given)) {
    const f = !KINDS.includes(kind) || badKey(k) ? k : fieldOf(kind, k) ?? (v === null ? k : fail(i, op, noField(kind, k)));
    if (f !== k && given[f] != null && v != null && given[f] !== v) fail(i, op, `${k} and ${f} are the same field of a ${kind}, and they differ`);
    if (f === k || given[f] === undefined) out[f] = v;
  }
  return out;
}

function checkTable(i, op, it) {
  const rows = it.rows;
  if (!Array.isArray(rows) || !rows.length || !rows.every((r) => Array.isArray(r) && r.length)) fail(i, op, 'a table\'s rows are a list of rows, each a list of cells: [["a", "b"], ["1", "2"]]');
  if (rows.length > TABLE_MAX.rows) fail(i, op, `a table has at most ${TABLE_MAX.rows} rows`);
  const cols = Math.max(...rows.map((r) => r.length));
  if (cols > TABLE_MAX.cols) fail(i, op, `a table has at most ${TABLE_MAX.cols} columns`);
  rows.forEach((r, y) => r.forEach((c, x) => {
    if (typeof c !== "string") fail(i, op, `a table's cells are text: cell ${y},${x} as ${JSON.stringify(String(c))}`);
    if (c.length > TABLE_MAX.cell) fail(i, op, `a table cell holds at most ${TABLE_MAX.cell} characters; cell ${y},${x} has ${c.length}`);
  }));
  if ("fills" in it) {
    if (!isObj(it.fills)) fail(i, op, 'fills is {"row,column": fill}');
    for (const [k, v] of Object.entries(it.fills)) {
      if (!/^\d+,\d+$/.test(k) || typeof v !== "string") fail(i, op, 'fills is {"row,column": fill}, rows and columns from 0');
    }
  }
  if (op.set ? "cols" in op.set : "cols" in it) {
    if (!Array.isArray(it.cols) || it.cols.length !== cols || !it.cols.every((w) => isNum(w) && w > 0)) fail(i, op, `cols is the width of each column in pixels: ${cols} number${cols === 1 ? "" : "s"}`);
  }
  if ("heat" in it && (!Array.isArray(it.heat) || !it.heat.every((c) => Number.isInteger(c) && c >= 0 && c < cols))) fail(i, op, "heat is a list of column numbers, from 0");
}

function lockRefuses(item, set) {
  if (!item.locked) return false;
  const keys = Object.keys(set);
  if (keys.length === 1 && keys[0] === "locked") return false;
  return keys.some((k) => MOVE_KEYS.includes(k));
}

// (Not the next number: comments and links would take a new page for a removed one with that id.)
function nextPageId(b) {
  let id;
  do id = "pg" + randomId(6); while (b.pages.some((p) => p.id === id));
  return id;
}

const attachedTo = (b, id) => Object.keys(b.items).filter((k) => {
  const c = b.items[k];
  return c.kind === "connector" && (c.from?.item === id || c.to?.item === id);
});
// What a section holds, and what the sections in it hold.
export function heldBy(b, id) {
  const out = new Set([id]);
  for (const k of out) for (const c of childrenOf(b, k)) out.add(c);
  out.delete(id);
  return [...out];
}
const childrenOf = (b, id) => Object.keys(b.items).filter((k) => b.items[k].parent === id);

// Take an item away with what hangs on it: its connectors go, its children stay where they are, free.
function removeItem(b, id) {
  for (const k of attachedTo(b, id)) delete b.items[k];
  for (const k of childrenOf(b, id)) delete b.items[k].parent;
  delete b.items[id];
  b.order = b.order.filter((k) => b.items[k]);
}

function onPage(b, pageId) {
  return Object.keys(b.items).filter((k) => pageOfItem(b, b.items[k]) === pageId);
}

function applyOne(b, op, i, ctx) {
  if (!isObj(op)) fail(i, op, "an op is an object");
  switch (op.op) {
    case "item.add": {
      let id = op.id;
      if (id === undefined) { do id = "i" + randomId(10); while (b.items[id]); }
      if (typeof id !== "string" || !ID.test(id)) fail(i, op, `bad item id ${JSON.stringify(id)}`);
      if (b.items[id]) fail(i, op, `item ${id} is already there`);
      if (!isObj(op.item)) fail(i, op, "an item is an object");
      const it = clone(named(i, op, op.item.kind, op.item));
      fitTable(it);
      // In a section somebody took away since the writer last read the board (a page's paste while an agent deletes
      // it): it comes in where it was put, in no section, and says so; a writer that is up to date naming a section
      // that isn't there is still refused, and an item that isn't a section still can't hold it.
      let gone = null;
      if (ctx.stale && typeof it.parent === "string" && ID.test(it.parent) && !b.items[it.parent]) { gone = it.parent; delete it.parent; }
      checkItem(i, op, b, it, id);
      if (it.page === undefined && it.parent !== undefined) it.page = pageOfItem(b, b.items[it.parent]);
      if (it.page === undefined) it.page = ctx.defaultPage && b.pages.some((p) => p.id === ctx.defaultPage) ? ctx.defaultPage : firstPage(b);
      b.items[id] = it;
      ctx.touched.set(id, i);
      const at = op.at ?? (it.kind === "section" ? 0 : undefined);
      b.order = insertAt(ordered(b).filter((k) => k !== id), id, at);
      return { id, ...(gone ? { note: "The section it was put in was deleted meanwhile, so it is in no section" } : {}) };
    }
    case "item.update": {
      const it = b.items[op.id];
      if (!it) fail(i, op, `no item ${JSON.stringify(op.id)}`);
      if (!isObj(op.set)) fail(i, op, "set is an object");
      checkKeys(i, op, op.set, "set");
      const turn = "kind" in op.set && op.set.kind !== it.kind;
      if (turn && !(TURNS.includes(it.kind) && TURNS.includes(op.set.kind))) fail(i, op, `only a ${TURNS.join(", a ")} turn into each other; this is a ${it.kind}`);
      const { kind: _k, ...given } = op.set;
      // Words written meanwhile by someone else stay, with these (or, both changed the same words: refused).
      for (const f of ["text", "title", "label"]) {
        const from = isObj(op.was) ? op.was[f] : undefined, cur = it[f] ?? "";
        if (typeof from !== "string" || !(typeof given[f] === "string" || given[f] === null) || cur === from) continue;
        const both = words3(from, given[f] ?? "", typeof cur === "string" ? cur : "");
        if (both == null) fail(i, op, `${op.id}'s words were changed meanwhile to “${String(cur).slice(0, 80)}”; nothing was written`);
        given[f] = both || given[f];
      }
      const set = named(i, op, turn ? op.set.kind : it.kind, given);
      if ((turn && it.locked) || lockRefuses(it, set)) fail(i, op, `item ${op.id} is locked`);
      const next = turn ? turned(it, op.set.kind) : clone(it);
      merge(next, set);
      if (it.kind === "table" && "rows" in set && !("cols" in set)) keepCols(next, it);
      fitTable(next);
      checkItem(i, op, b, next, op.id);
      const was = pageOfItem(b, it), now = pageOfItem(b, next);
      b.items[op.id] = next;
      ctx.touched.set(op.id, i);
      if (now !== was) {
        ctx.moved.set(op.id, i);
        // A section takes what it holds along.
        if (it.kind === "section") for (const k of heldBy(b, op.id)) if (pageOfItem(b, b.items[k]) === was) { b.items[k] = { ...b.items[k], page: now }; ctx.moved.set(k, i); }
      }
      return { id: op.id };
    }
    case "table.cells": {
      const it = b.items[op.id];
      if (!it) fail(i, op, `no item ${JSON.stringify(op.id)}`);
      if (it.kind !== "table") fail(i, op, `item ${op.id} is not a table`);
      if (!isObj(op.cells)) fail(i, op, 'cells is {"row,column": text}, from 0');
      const next = { ...it, rows: it.rows.map((r) => r.slice()) };
      const cols = Math.max(...next.rows.map((r) => r.length)), since = sinceSaw(i, op, it);
      for (let [k, text] of Object.entries(op.cells)) {
        let [r, c] = /^\d+,\d+$/.test(k) ? k.split(",").map(Number) : [];
        if (since) {
          const from = since.was[r]?.[c];
          if (from === undefined) fail(i, op, `no cell ${k}`);
          r = since.row(r); c = since.col(c);
          if (r < 0 || c < 0) fail(i, op, "the row or column it is in was taken out meanwhile; nothing was written");
          const cur = since.now[r][c];
          if (cur !== from && typeof text === "string") {
            const both = words3(from, text, cur);
            if (both == null) fail(i, op, `the words in that cell were changed meanwhile to “${cur.slice(0, 80)}”; nothing was written`);
            text = both;
          }
        }
        if (!next.rows[r] || !(c < cols)) fail(i, op, `no cell ${k}: rows and columns count from 0, and this table ends at ${next.rows.length - 1},${cols - 1}`);
        while (next.rows[r].length <= c) next.rows[r].push("");
        next.rows[r][c] = text;
      }
      fitTable(next);
      checkItem(i, op, b, next, op.id);
      b.items[op.id] = next;
      return { id: op.id };
    }
    case "row.add": case "row.remove": case "col.add": case "col.remove": {
      const it = b.items[op.id], axis = op.op[0], d = op.op.endsWith("add") ? 1 : -1, one = axis === "r" ? "row" : "column";
      if (!it) fail(i, op, `no item ${JSON.stringify(op.id)}`);
      if (it.kind !== "table") fail(i, op, `item ${op.id} is not a table`);
      if (it.locked) fail(i, op, `item ${op.id} is locked`);
      const n = axis === "r" ? it.rows.length : Math.max(...it.rows.map((r) => r.length)), since = sinceSaw(i, op, it);
      let at = op.at ?? (d > 0 ? n : undefined), late = "";
      if (since && Number.isInteger(at)) {
        const where = axis === "r" ? since.row : since.col, line = (rows, k) => (axis === "r" ? rows : across(rows))[k];
        if (d < 0) {
          const k = where(at);
          if (k < 0) fail(i, op, `that ${one} was changed or taken out meanwhile; nothing was deleted`);
          const saw = line(since.was, at);
          late = line(since.now, k).filter((c) => c && !saw.includes(c)).join(", ");
          at = k;
        } else if (op.at !== undefined) {
          // Under the line it was put under, or over the one it was put over; at the end when it was put there.
          const size = axis === "r" ? since.was.length : since.was[0].length, up = at > 0 ? where(at - 1) : -1, down = where(at);
          at = at >= size ? n : up >= 0 ? up + 1 : down >= 0 ? down : Math.min(at, n);
        }
      }
      if (!Number.isInteger(at) || at < 0 || at > n - (d > 0 ? 0 : 1)) fail(i, op, `at is a ${one}, from 0 to ${n - (d > 0 ? 0 : 1)}`);
      if (d < 0 && n < 2) fail(i, op, `a table keeps at least one ${one}`);
      if (op.cells !== undefined && (d < 0 || !Array.isArray(op.cells) || op.cells.length > Math.max(1, axis === "r" ? Math.max(...it.rows.map((r) => r.length)) : it.rows.length))) fail(i, op, `cells is the words of the new ${one}, a text for each cell`);
      applyOne(b, { op: "item.update", id: op.id, set: tableWith(it, axis, at, d, (op.cells || []).map((c) => (typeof c === "number" ? String(c) : c))) }, i, ctx);
      return { id: op.id, ...(late ? { note: `The ${one} went with words written in it since (“${late.slice(0, 60)}”); Undo brings it back`, late: true } : {}) };
    }
    case "item.copy": {
      if (!Array.isArray(op.ids) || !op.ids.length) fail(i, op, "ids lists the items to copy");
      for (const k of op.ids) if (!b.items[k]) fail(i, op, `no item ${JSON.stringify(k)}`);
      for (const k of ["dx", "dy"]) if (op[k] != null && !isNum(op[k])) fail(i, op, `${k} is a number`);
      const page = op.page ?? pageOfItem(b, b.items[op.ids[0]]);
      if (!b.pages.some((p) => p.id === page)) fail(i, op, `no page ${JSON.stringify(page)}; ${pagesSaid(b)}`);
      const { list, at } = takeCopy(b, op.ids);
      let { dx, dy } = op;
      if (dx == null && dy == null) {
        const head = Math.max(0, ...list.map((c) => titleRoom(c.item))), spot = at && freeSpot(b, page, at.w, at.h + head);
        [dx, dy] = at ? [spot.x - at.x, spot.y + head - at.y] : [24, 24];
      }
      const { ops, map, left } = pasteOps(b, list, { page, dx: dx ?? 0, dy: dy ?? 0 });
      if (!ops.length) fail(i, op, "nothing to copy: a card to a page that isn't there, or a connector to one");
      for (const o of ops) applyOne(b, o, i, ctx);
      // A copy put down on a section is in it, as one moved there.
      for (const k of Object.values(map)) {
        const it = b.items[k], sec = it.kind !== "connector" && !it.parent && sectionAt(b, page, boxOf(it, k), new Set([k, ...heldBy(b, k)]));
        if (sec) b.items[k] = { ...it, parent: sec };
      }
      return { ids: map, ...(left ? { note: `${left} left out: a card to a page that isn't there, or a connector to one` } : {}) };
    }
    case "page.copy": {
      if (!b.pages.some((p) => p.id === op.id)) fail(i, op, `no page ${JSON.stringify(op.id)}; ${pagesSaid(b)}`);
      const { ops, page, map } = duplicatePageOps(b, op.id);
      if (op.name !== undefined) ops[0].page.name = op.name;
      for (const o of ops) applyOne(b, o, i, ctx);
      return { id: page, name: b.pages.find((p) => p.id === page).name, ids: map };
    }
    case "item.remove": {
      const it = b.items[op.id];
      if (!it) fail(i, op, `no item ${JSON.stringify(op.id)}`);
      if (it.locked) fail(i, op, `item ${op.id} is locked`);
      // What the remover hadn't seen yet goes with it, and is said: words written since, an arrow drawn to it since.
      const unseen = [];
      if (isObj(op.was)) {
        for (const f of ["text", "title", "label"]) if (typeof op.was[f] === "string" && (it[f] ?? "") !== op.was[f]) unseen.push(`its words written since (“${String(it[f] ?? "").slice(0, 60)}”)`);
        if (Array.isArray(op.was.rows) && it.kind === "table" && !same(op.was.rows, it.rows)) unseen.push(`words written in it since (“${it.rows.flat().filter((c) => c && !op.was.rows.some((r) => Array.isArray(r) && r.includes(c))).join(", ").slice(0, 60)}”)`);
        if (Array.isArray(op.was.arrows)) { const on = attachedTo(b, op.id), late = on.filter((k) => !op.was.arrows.includes(k)), named = on.filter((k) => !late.includes(k) && isObj(op.was.labels) && (b.items[k].label ?? "") !== (own(op.was.labels, k) ?? "")); if (named.length) unseen.push(`words written on its arrow since (“${named.map((k) => b.items[k].label ?? "").join(", ").slice(0, 60)}”)`); if (late.length) unseen.push(late.length === 1 ? "an arrow drawn to it since" : `${late.length} arrows drawn to it since`); }
      }
      removeItem(b, op.id);
      return { id: op.id, ...(unseen.length ? { note: `${op.id} went with ${unseen.join(" and ")}; Undo brings it back`, late: true } : {}) };
    }
    case "page.add": {
      const p = clone(op.page);
      if (!isObj(p)) fail(i, op, "page is an object: {id?, name}");
      checkKeys(i, op, p, "a page");
      if (p.id === undefined) p.id = nextPageId(b);
      if (typeof p.id !== "string" || !ID.test(p.id)) fail(i, op, `bad page id ${JSON.stringify(p.id)}`);
      if (b.pages.some((q) => q.id === p.id)) fail(i, op, `page ${p.id} is already there`);
      if (typeof p.name !== "string" || !p.name.trim()) fail(i, op, "a page needs a name");
      p.name = p.name.replace(/\s+/g, " ").trim().slice(0, 200);
      if (p.parent === null) delete p.parent;
      if (p.parent !== undefined && (typeof p.parent !== "string" || !b.pages.some((q) => q.id === p.parent))) fail(i, op, `parent: no page ${JSON.stringify(p.parent)}; ${pagesSaid(b)}`);
      let at = isNum(op.at) ? Math.max(0, Math.min(b.pages.length, Math.round(op.at))) : b.pages.length;
      // A subpage goes after the last page under its parent, unless at says where.
      if (!isNum(op.at) && p.parent) { const under = new Set(subtreeIds(b.pages, p.parent)); at = Math.max(...b.pages.map((q, k) => (under.has(q.id) ? k : -1))) + 1; }
      const first = firstPage(b);
      b.pages.splice(at, 0, p);
      b.pages = tidyPages(b.pages);
      if (firstPage(b) !== first) for (const it of Object.values(b.items)) if (it.page === undefined) it.page = first;
      return { id: p.id };
    }
    case "page.update": {
      const p = b.pages.find((q) => q.id === op.id);
      if (!p) fail(i, op, `no page ${JSON.stringify(op.id)}; ${pagesSaid(b)}`);
      if (!isObj(op.set)) fail(i, op, "set is an object");
      checkKeys(i, op, op.set, "set");
      if ("id" in op.set) fail(i, op, "a page's id can't change");
      const next = clone(p);
      merge(next, op.set);
      if (typeof next.name !== "string" || !next.name.trim()) fail(i, op, "a page needs a name");
      next.name = next.name.replace(/\s+/g, " ").trim().slice(0, 200);
      if ("parent" in op.set && op.set.parent != null) {
        const par = op.set.parent;
        if (typeof par !== "string" || !b.pages.some((q) => q.id === par)) fail(i, op, `parent: no page ${JSON.stringify(par)}; ${pagesSaid(b)}`);
        if (subtreeIds(b.pages, op.id).includes(par)) fail(i, op, par === op.id ? "a page can't be its own parent" : `page ${par} is under ${op.id}: a page can't go under its own subpage`);
      }
      const moved = (p.parent ?? null) !== (next.parent ?? null);
      const first = firstPage(b);
      b.pages[b.pages.indexOf(p)] = next;
      // A page that changes parent goes last among its new siblings, its subpages with it.
      if (moved) b.pages = movePageIn(b.pages, op.id, Infinity);
      if (firstPage(b) !== first) for (const it of Object.values(b.items)) if (it.page === undefined) it.page = first;
      // Every mention, link and card of it follows a new name.
      if (next.name !== p.name) {
        for (const [k, it] of Object.entries(b.items)) {
          const t = mapItemWords(it, (s) => renameRefs(s, op.id, next.name));
          if (t !== it) b.items[k] = t;
        }
      }
      return { id: op.id };
    }
    case "page.remove": {
      const idx = b.pages.findIndex((q) => q.id === op.id);
      if (idx < 0) fail(i, op, `no page ${JSON.stringify(op.id)}; ${pagesSaid(b)}`);
      const gone = subtreeIds(b.pages, op.id);
      if (gone.length >= b.pages.length) fail(i, op, "a whiteboard keeps at least one page");
      const subs = gone.length - 1;
      const held = gone.flatMap((pid) => onPage(b, pid));
      if ((held.length || subs) && op.force !== true) {
        const what = [subs ? `${subs} subpage${subs === 1 ? "" : "s"}` : "", held.length ? `${held.length} item${held.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
        fail(i, op, `page ${op.id} holds ${what}; pass force: true to remove them too`);
      }
      // What the remover hadn't seen yet goes with it, and is said.
      const late = isObj(op.was) ? held.filter((k) => (b.items[k].kind !== "connector" || b.items[k].label) && wordsOfItem(b.items[k]) !== own(op.was, k)) : [], first = firstPage(b);
      const what = late.length ? late.map((k) => wordsOfItem(b.items[k])).filter(Boolean).join(", ").slice(0, 60) : "";
      for (const k of held) if (b.items[k]) removeItem(b, k);
      const goneSet = new Set(gone);
      b.pages = b.pages.filter((q) => !goneSet.has(q.id));
      // Items without a page sat on the first page; if that went, they went with it above.
      if (firstPage(b) !== first) for (const it of Object.values(b.items)) if (it.page === undefined) it.page = first;
      return { id: op.id, removed: held.length, pages: gone.length, ...(late.length ? { note: `The page went with ${late.length === 1 ? "something" : `${late.length} things`} put or written on it since${what ? ` (“${what}”)` : ""}; Undo brings it back`, late: true } : {}) };
    }
    case "page.move": {
      if (!b.pages.some((q) => q.id === op.id)) fail(i, op, `no page ${JSON.stringify(op.id)}; ${pagesSaid(b)}`);
      if (!isNum(op.at)) fail(i, op, "at is the page's new place among its siblings, from 0");
      const first = firstPage(b);
      b.pages = movePageIn(b.pages, op.id, op.at);
      if (firstPage(b) !== first) for (const it of Object.values(b.items)) if (it.page === undefined) it.page = first;
      return { id: op.id };
    }
    case "order.set": {
      if (op.ids !== undefined || op.to !== undefined) {
        if (!Array.isArray(op.ids) || !op.ids.length || op.order !== undefined || !["front", "back"].includes(op.to)) fail(i, op, "give order alone, or ids with to: front or back");
        for (const k of op.ids) if (!b.items[k]) fail(i, op, `no item ${JSON.stringify(k)}`);
        const all = ordered(b), picked = all.filter((k) => op.ids.includes(k)), rest = all.filter((k) => !op.ids.includes(k));
        b.order = op.to === "front" ? [...rest, ...picked] : [...picked, ...rest];
        return {};
      }
      const given = op.order;
      if (!Array.isArray(given) || given.some((v) => typeof v !== "string")) fail(i, op, "order is a list of item ids");
      if (new Set(given).size !== given.length) fail(i, op, "order names an item twice");
      const kept = given.filter((k) => b.items[k]);
      const seen = new Set(kept);
      b.order = kept.concat(ordered(b).filter((k) => !seen.has(k)));
      return {};
    }
    case "group": {
      if (!Array.isArray(op.ids) || op.ids.length < 2) fail(i, op, "ids lists two or more items");
      for (const k of op.ids) if (!b.items[k]) fail(i, op, `no item ${JSON.stringify(k)}`);
      let g = op.group;
      if (g === undefined) g = "g" + randomId(8);
      if (typeof g !== "string" || !ID.test(g)) fail(i, op, `bad group id ${JSON.stringify(g)}`);
      for (const k of op.ids) b.items[k].group = g;
      return { group: g };
    }
    case "ungroup": {
      const ids = ungroupIds(b, op, i);
      for (const k of ids) delete b.items[k].group;
      return { ids };
    }
    case "undo.board": {
      checkUndo(i, op);
      const pageWas = new Map(Object.entries(b.items).map(([id, it]) => [id, pageOfItem(b, it)]));
      const mine = new Set([op.set, op.back, op.go, op.place].flatMap((x) => Object.keys(x || {})));
      const now = () => JSON.stringify([[...mine].map((id) => b.items[id] ?? null), b.order, b.pages]), before = now();
      undoBoard(b, op, { fits: (id, it) => { try { checkItem(i, { op: op.op }, b, it, id); return true; } catch { return false; } } });
      // What hangs on it may have gone to another page since: as after any other change (onePage).
      for (const id of [...Object.keys(op.set || {}), ...Object.keys(op.back || {})]) if (b.items[id]) ctx.touched.set(id, i);
      for (const [id, it] of Object.entries(b.items)) if (pageWas.has(id) && pageWas.get(id) !== pageOfItem(b, it)) { ctx.touched.set(id, i); ctx.moved.set(id, i); }
      // Nothing of it could be taken back, and it isn't as it was already: said, else the undone thing just comes back.
      const left = Object.entries(op.set || {}).some(([id, s]) => b.items[id] && Object.keys(s.was).some((k) => !same(b.items[id][k], s.was[k])))
        || Object.keys(op.go || {}).some((id) => b.items[id]) || Object.keys(op.back || {}).some((id) => !b.items[id]);
      return left && now() === before ? { note: "What was changed since stays as it is" } : {};
    }
    default:
      fail(i, op, `unknown op; one of ${OP_NAMES.join(", ")}`);
  }
}

// An undo's parts are maps of ids to objects, as undoOf makes them.
function checkUndo(i, op) {
  for (const part of [op, op.pages || {}]) {
    if (!isObj(part)) fail(i, op, "pages is an object");
    for (const k of ["set", "back", "go", "place"]) {
      if (part[k] === undefined) continue;
      if (!isObj(part[k])) fail(i, op, `${k} is an object`);
      for (const [id, v] of Object.entries(part[k])) {
        if (!ID.test(id)) fail(i, op, `bad id ${JSON.stringify(id)}`);
        if (!isObj(v)) fail(i, op, `${k}.${id} is an object`);
        checkKeys(i, op, v, k);
        if (k === "set") for (const side of ["was", "now"]) { if (!isObj(v[side])) fail(i, op, `${k}.${id} is {was, now}`); checkKeys(i, op, v[side], k); }
        if (k === "place" && (!isObj(v.was) || !isNum(v.was.at))) fail(i, op, `${k}.${id} is {was: {below, above, at}, now?}`);
      }
    }
    for (const id of Object.keys(part.back || {})) if (!own(part.place, id)) fail(i, op, `place.${id} is missing`);
    if (part !== op) for (const p of Object.values(part.back || {})) if (typeof p.name !== "string" || !p.name.trim()) fail(i, op, "a page needs a name");
  }
}

function ungroupIds(b, op, i) {
  if (op.ids !== undefined) {
    if (!Array.isArray(op.ids)) fail(i, op, "ids is a list of item ids");
    for (const k of op.ids) if (!b.items[k]) fail(i, op, `no item ${JSON.stringify(k)}`);
    const groups = new Set(op.ids.map((k) => b.items[k].group).filter(Boolean));
    return Object.keys(b.items).filter((k) => groups.has(b.items[k].group));
  }
  if (typeof op.group !== "string") fail(i, op, "give ids or group");
  return Object.keys(b.items).filter((k) => b.items[k].group === op.group);
}

// Apply ops in order to a copy. All or nothing: the first bad op throws an OpError and the board given is left
// as it was. Returns {board, results}. A result with late: true took away what its writer may not have seen.
// stale: the board changed since the writer read it (its base isn't the rev written now).
export function applyBoardOps(board, ops, { defaultPage, stale = false } = {}) {
  if (!Array.isArray(ops) || !ops.length) throw new OpError("ops is a list of one or more operations");
  if (ops.length > MAX_OPS) throw new OpError(`at most ${MAX_OPS} ops at once`);
  const b = normalize(clone(board));
  const ctx = { defaultPage, stale, touched: new Map(), moved: new Map() };
  const results = ops.map((op, i) => applyOne(b, op, i, ctx));
  onePage(b, ctx, results);
  return { board: b, results };
}

// What was changed belongs to a section on its own page, and an arrow joins things on one page.
function onePage(b, { touched, moved }, results) {
  const note = (i, s) => { results[i].note = [results[i].note, s].filter(Boolean).join("; "); };
  for (const [id, i] of new Map([...moved, ...touched])) {
    const it = b.items[id], sec = b.items[it?.parent];
    if (!sec || pageOfItem(b, sec) === pageOfItem(b, it)) continue;
    note(i, `${id} is on page ${pageOfItem(b, it)} and section ${it.parent} on page ${pageOfItem(b, sec)}, so it is in no section`);
    b.items[id] = { ...it };
    delete b.items[id].parent;
  }
  // (an arrow drawn or hung on something that went to another page meanwhile, too)
  const at = (k) => moved.get(k) ?? touched.get(k);
  for (const [id, c] of moved.size || [...touched.keys()].some((k) => b.items[k]?.kind === "connector") ? Object.entries(b.items) : []) {
    if (c.kind !== "connector") continue;
    const ends = [c.from?.item, c.to?.item].filter((k) => b.items[k]), hit = ends.find((k) => moved.has(k)) ?? (touched.has(id) && ends.length ? id : null);
    if (!hit) continue;
    const pages = new Set(ends.map((k) => pageOfItem(b, b.items[k])));
    if (pages.size === 1) { const [page] = pages; if (pageOfItem(b, c) !== page) b.items[id] = { ...c, page }; continue; }
    note(at(hit), `connector ${id} is removed: its two ends are on different pages now`);
    results[at(hit)].late = true;
    removeItem(b, id);
  }
}

// The ops that undo `ops` on `board` (board-undo.js): none when they change nothing.
export function invertBoardOps(board, ops) {
  const b = normalize(clone(board));
  const undo = undoOf(b, applyBoardOps(b, ops).board);
  return undo ? [undo] : [];
}

// Of copied items, {id, item}, those that can be made again: not a card to a page that isn't there, nor a connector to
// one of them.
function copyable(b, list) {
  const pages = new Set(b.pages.map((p) => p.id));
  const gone = new Set(list.filter(({ item }) => item.kind === "pagecard" && !pages.has(item.target)).map((c) => c.id));
  return list.filter(({ id, item }) => !gone.has(id) && !gone.has(item.from?.item) && !gone.has(item.to?.item));
}

// A copy without fields a file written by hand may hold and nobody reads.
function known(it) {
  for (const k of Object.keys(it)) if (KINDS.includes(it.kind) && !hasField(it.kind, k)) delete it[k];
  return it;
}

// What copying these items takes along: {list: [{id, item}] bottom to top, at: the box around them or null}. A section
// brings what it holds, and connectors between copied things come too. An end on something that isn't copied is a spot.
function takeCopy(b, ids) {
  const all = new Set(ids.flatMap((k) => [k, ...heldBy(b, k)]));
  for (const [k, c] of Object.entries(b.items)) {
    const on = c.kind === "connector" ? [c.from?.item, c.to?.item].filter((x) => x != null) : [];
    if (on.length && on.every((x) => all.has(x))) all.add(k);
  }
  const boxFor = (k) => (b.items[k] ? boxOf(b.items[k], k) : null);
  const list = ordered(b).filter((k) => all.has(k)).map((id) => {
    const item = clone(b.items[id]);
    if (item.kind === "connector") for (const end of ["from", "to"]) if (item[end]?.item != null && !all.has(item[end].item)) { const p = ends(b.items[id], boxFor)[end]; item[end] = { x: Math.round(p.x), y: Math.round(p.y) }; }
    return { id, item };
  });
  return { list, at: union(list.filter((c) => c.item.kind !== "connector").map((c) => boxOf(c.item, c.id))) };
}

// The ops that put copied items on a page, dx and dy from where they were: list [{id, item}], bottom to top. They get
// new ids, and what they hang on (sections, connectors, groups) is each other. Sections go under what is on the board
// and the rest on top, stacked as they were. Returns {ops, ids: the new ids, map: {old: new}, left: how many couldn't come}.
export function pasteOps(board, list, { page, dx = 0, dy = 0, itemIdOf = () => "i" + randomId(10) }) {
  const b = normalize(clone(board));
  const items = copyable(b, list), map = new Map(), groups = new Map();
  for (const { id } of items) { let n; do n = itemIdOf(); while (b.items[n] || [...map.values()].includes(n)); map.set(id, n); }
  const by = new Map(items.map((c, i) => [c.id, { ...c, i }]));
  const depth = (c) => { let d = 0, p = by.get(c.item.parent); while (p && d < 50) { d++; p = by.get(p.item.parent); } return d; };
  const rank = ({ item }) => (item.kind === "section" ? 0 : item.kind === "connector" ? 2 : 1);
  // A section before what it holds, connectors last: each finds what it hangs on there.
  const adds = [...by.values()].sort((x, y) => rank(x) - rank(y) || (rank(x) ? 0 : depth(x) - depth(y)) || x.i - y.i);
  const ops = adds.map((c, n) => {
    const it = known(clone(c.item));
    delete it.locked;
    it.page = page;
    if (it.parent !== undefined) { if (map.has(it.parent)) it.parent = map.get(it.parent); else delete it.parent; }
    if (it.group) { if (!groups.has(it.group)) groups.set(it.group, "g" + randomId(8)); it.group = groups.get(it.group); }
    if (it.kind === "connector") {
      for (const end of ["from", "to"]) {
        const e = it[end];
        if (e?.item != null) it[end] = { ...e, item: map.get(e.item) };
        else if (e) it[end] = { x: Math.round(e.x + dx), y: Math.round(e.y + dy) };
      }
    } else { it.x = Math.round(it.x + dx); it.y = Math.round(it.y + dy); }
    const at = rank(c) ? {} : { at: adds.slice(0, n).filter((o) => o.i < c.i).length };
    return { op: "item.add", id: map.get(c.id), item: it, ...at };
  });
  const tops = adds.filter(rank);
  if (tops.some((c, n) => n && c.i < tops[n - 1].i)) {
    const inOrder = [...by.values()].map((c) => ({ id: map.get(c.id), top: rank(c) > 0 }));
    ops.push({ op: "order.set", order: [...inOrder.filter((c) => !c.top).map((c) => c.id), ...ordered(b), ...inOrder.filter((c) => c.top).map((c) => c.id)] });
  }
  return { ops, ids: items.map((c) => map.get(c.id)), map: Object.fromEntries(map), left: list.length - items.length };
}

// The ops that copy a page right after it, among its siblings: "<name> copy", with its items under new ids. What
// the copies hang on (connectors, sections, groups) is the copies, and a mention, link or card inside it that
// pointed at the page itself points at the copy. Returns {ops, page: the new page's id, map: {old item: new}}.
export function duplicatePageOps(board, pageId, { pageIdOf = () => "pg" + randomId(6), itemIdOf = () => "i" + randomId(10) } = {}) {
  const b = normalize(clone(board));
  const src = b.pages.find((p) => p.id === pageId);
  if (!src) throw new OpError(`no page ${JSON.stringify(pageId)}`);
  let pid;
  do pid = pageIdOf(); while (b.pages.some((p) => p.id === pid));
  const names = new Set(b.pages.map((p) => p.name));
  let name = `${src.name} copy`;
  for (let n = 2; names.has(name); n++) name = `${src.name} copy ${n}`;
  const under = new Set(subtreeIds(b.pages, pageId));
  const at = Math.max(...b.pages.map((q, k) => (under.has(q.id) ? k : -1))) + 1;
  const page = { id: pid, name };
  if (src.parent) page.parent = src.parent;
  const ops = [{ op: "page.add", page, at }];
  const here = ordered(b).filter((k) => pageOfItem(b, b.items[k]) === pageId), can = new Set(copyable(b, here.map((k) => ({ id: k, item: b.items[k] }))).map((c) => c.id));
  const ids = here.filter((k) => can.has(k));
  const map = new Map(), groups = new Map();
  for (const k of ids) { let n; do n = itemIdOf(); while (b.items[n] || [...map.values()].includes(n)); map.set(k, n); }
  const self = (s) => String(s).replace(REF, (all, at2, nm, ref) => (ref === pageId ? `${at2}[${nm}](page:${pid})` : all));
  const copy = (k) => {
    let it = mapItemWords(known(clone(b.items[k])), self);
    it = { ...it, page: pid };
    if (it.parent) { if (map.has(it.parent)) it.parent = map.get(it.parent); else delete it.parent; }
    if (it.group) { if (!groups.has(it.group)) groups.set(it.group, "g" + randomId(8)); it.group = groups.get(it.group); }
    if (it.kind === "pagecard" && it.target === pageId) it.target = pid;
    for (const end of ["from", "to"]) if (it[end]?.item != null && map.has(it[end].item)) it[end] = { ...it[end], item: map.get(it[end].item) };
    return it;
  };
  // Sections before what they hold, connectors last, and then the copies stacked as the originals are.
  const rank = (k) => (b.items[k].kind === "connector" ? 2 : b.items[k].parent && map.has(b.items[k].parent) ? 1 : 0);
  const depth = (k) => { let d = 0, p = b.items[k].parent; while (p && map.has(p) && d < 50) { d++; p = b.items[p].parent; } return d; };
  const adds = [...ids].sort((x, y) => rank(x) - rank(y) || depth(x) - depth(y));
  for (const k of adds) ops.push({ op: "item.add", id: map.get(k), item: copy(k) });
  if (ids.length > 1) ops.push({ op: "order.set", order: ids.map((k) => map.get(k)) });
  return { ops, page: pid, map: Object.fromEntries(map) };
}
