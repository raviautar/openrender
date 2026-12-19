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
//   section    {x, y, w, h, title?, fill?}
//   connector  {from, to, route?: elbow | straight, label?, head?: end | both | none, dash?, color?, width?}
//              an end is {item, side?} (side: top, right, bottom, left; the nearest when left out) or {x, y}
//   stroke     {x, y, w, h, d, tool?: pen | marker | highlighter, color?, width?}    d is relative to (x, y)
//   sticker    {x, y, size?, name, initial?}
//   image      {x, y, w, h, src}       src: an asset path in the artifact (assets/<name>) or an http(s) URL
//   video      {x, y, w, h, src, poster?}   src and poster as an image's src; it plays in place
//   table      {x, y, w, h, rows, fills?, heat?, header?}   rows: [[cell, ...], ...] short words; the first row
//              is bold unless header is false; fills {"r,c": fill}; heat: the columns that show a heat map
//   pagecard   {x, y, w, h, target}    a card that opens page `target`: a small picture of it, its name, its parent
//
// sticky, shape and text may also have list (bullet | number: each line an item) and link (an http(s) URL).
// Their words (and a table's cells) may mention or link a page: @[Page name](page:<id>) and [Page name](page:<id>)
// (page-refs.js). Renaming a page renames every mention and link to it.
//
// Ops:
//   item.add     {id?, item, at?}       an id is made when none is given; at = place in order (a section goes to
//                                       the bottom and everything else to the top when left out)
//   item.update  {id, set}              shallow merge; a null value removes the key; the kind can't change
//   table.cells  {id, cells}            the words of some cells, {"row,column": text}, from 0; the others stay
//   item.remove  {id}                   also removes the connectors attached to it, and frees its children
//   page.add     {page, at?}            page = {id?, name, parent?}; a subpage goes after its parent's last one
//   page.update  {id, set}              set.parent moves it under another page (null: to the top); a loop is refused
//   page.remove  {id, force?}           refused while the page holds items or subpages, unless force (then they go too)
//   page.move    {id, at}               moves a page, with its subpages, to place `at` among its siblings (from 0)
//   order.set    {order}                bottom to top; ids not there are skipped, the rest keep their place after
//   group        {ids, group?}          gives the items one group id (made when none is given)
//   ungroup      {ids?, group?}         takes the group off these items, or off every item in the group
//   undo.board   takes back what a batch changed where it is still so (board-undo.js makes and applies it); never
//                refused for what others did meanwhile
//
// A locked item can't be moved, resized or removed: an update that touches its place or size is refused unless
// it only sets `locked`.

import { OpError, randomId, merge, insertAt, pageTree, subtreeIds, tidyPages, movePageIn } from "./canvas-ops.js";
import { renameRefs, mapItemWords, REF } from "./page-refs.js";
import { webHref, runsScript } from "./links.js";
import { dict, own, badKey } from "./own.js";
import { undoOf, undoBoard } from "./board-undo.js";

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
export const OP_NAMES = ["item.add", "item.update", "table.cells", "item.remove", "page.add", "page.update", "page.remove", "page.move", "order.set", "group", "ungroup"];

// Block colours (stickies, shapes, sections) and line colours (drawing, connectors, text).
export const FILLS = dict({
  yellow: "#fdeea0", orange: "#fbd3b0", pink: "#f8cbdc", green: "#cfe8c6", blue: "#c9dcfa", purple: "#ddd0f6",
  grey: "#dfe2e8", white: "#ffffff",
});
export const INKS = dict({ ink: "#1f2433", terracotta: "#c4623f", blue: "#2f6fe0", green: "#2e8a57", purple: "#7a4fd6" });
export const STICKY_SIZE = 180;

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
  if (b.v !== 2 || Array.isArray(b.items)) {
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
  for (const k of TEXT_KEYS) if (k in it && typeof it[k] !== "string") fail(i, op, `${k} must be text`);
  for (const k of BOOL_KEYS) if (k in it && typeof it[k] !== "boolean") fail(i, op, `${k} must be true or false`);
  if ("align" in it && !ALIGNS.includes(it.align)) fail(i, op, `align is one of ${ALIGNS.join(", ")}`);
  if (it.page !== undefined && (typeof it.page !== "string" || !b.pages.some((p) => p.id === it.page))) fail(i, op, `no page ${JSON.stringify(it.page)}`);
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
    if ((op.op === "item.add" || "target" in (op.set || {})) && !b.pages.some((p) => p.id === it.target)) fail(i, op, `no page ${JSON.stringify(it.target)} to open`);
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

function checkTable(i, op, it) {
  const rows = it.rows;
  if (!Array.isArray(rows) || !rows.length || !rows.every((r) => Array.isArray(r) && r.length)) fail(i, op, 'a table\'s rows are a list of rows, each a list of cells: [["a", "b"], ["1", "2"]]');
  if (rows.length > TABLE_MAX.rows) fail(i, op, `a table has at most ${TABLE_MAX.rows} rows`);
  const cols = Math.max(...rows.map((r) => r.length));
  if (cols > TABLE_MAX.cols) fail(i, op, `a table has at most ${TABLE_MAX.cols} columns`);
  for (const r of rows) for (const c of r) {
    if (typeof c !== "string") fail(i, op, "a table's cells are text");
    if (c.length > TABLE_MAX.cell) fail(i, op, `a table cell holds at most ${TABLE_MAX.cell} characters: short words`);
  }
  if ("fills" in it) {
    if (!isObj(it.fills)) fail(i, op, 'fills is {"row,column": fill}');
    for (const [k, v] of Object.entries(it.fills)) {
      if (!/^\d+,\d+$/.test(k) || typeof v !== "string") fail(i, op, 'fills is {"row,column": fill}, rows and columns from 0');
    }
  }
  if ("heat" in it && (!Array.isArray(it.heat) || !it.heat.every((c) => Number.isInteger(c) && c >= 0 && c < cols))) fail(i, op, "heat is a list of column numbers, from 0");
}

function lockRefuses(item, set) {
  if (!item.locked) return false;
  const keys = Object.keys(set);
  if (keys.length === 1 && keys[0] === "locked") return false;
  return keys.some((k) => MOVE_KEYS.includes(k));
}

function nextPageId(b) {
  let n = b.pages.length + 1, id;
  do id = `p${n++}`; while (b.pages.some((p) => p.id === id));
  return id;
}

const attachedTo = (b, id) => Object.keys(b.items).filter((k) => {
  const c = b.items[k];
  return c.kind === "connector" && (c.from?.item === id || c.to?.item === id);
});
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
      const it = clone(op.item);
      checkItem(i, op, b, it, id);
      if (it.page === undefined) it.page = ctx.defaultPage && b.pages.some((p) => p.id === ctx.defaultPage) ? ctx.defaultPage : firstPage(b);
      b.items[id] = it;
      const at = op.at ?? (it.kind === "section" ? 0 : undefined);
      b.order = insertAt(ordered(b).filter((k) => k !== id), id, at);
      return { id };
    }
    case "item.update": {
      const it = b.items[op.id];
      if (!it) fail(i, op, `no item ${JSON.stringify(op.id)}`);
      if (!isObj(op.set)) fail(i, op, "set is an object");
      checkKeys(i, op, op.set, "set");
      if ("kind" in op.set && op.set.kind !== it.kind) fail(i, op, "an item's kind can't change");
      if (lockRefuses(it, op.set)) fail(i, op, `item ${op.id} is locked`);
      const next = clone(it);
      merge(next, op.set);
      checkItem(i, op, b, next, op.id);
      b.items[op.id] = next;
      return { id: op.id };
    }
    case "table.cells": {
      const it = b.items[op.id];
      if (!it) fail(i, op, `no item ${JSON.stringify(op.id)}`);
      if (it.kind !== "table") fail(i, op, `item ${op.id} is not a table`);
      if (!isObj(op.cells)) fail(i, op, 'cells is {"row,column": text}, from 0');
      const next = { ...it, rows: it.rows.map((r) => r.slice()) };
      const cols = Math.max(...next.rows.map((r) => r.length));
      for (const [k, text] of Object.entries(op.cells)) {
        const [r, c] = /^\d+,\d+$/.test(k) ? k.split(",").map(Number) : [];
        if (!next.rows[r] || !(c < cols)) fail(i, op, `no cell ${k}`);
        while (next.rows[r].length <= c) next.rows[r].push("");
        next.rows[r][c] = text;
      }
      checkItem(i, op, b, next, op.id);
      b.items[op.id] = next;
      return { id: op.id };
    }
    case "item.remove": {
      const it = b.items[op.id];
      if (!it) fail(i, op, `no item ${JSON.stringify(op.id)}`);
      if (it.locked) fail(i, op, `item ${op.id} is locked`);
      removeItem(b, op.id);
      return { id: op.id };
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
      if (p.parent !== undefined && (typeof p.parent !== "string" || !b.pages.some((q) => q.id === p.parent))) fail(i, op, `parent: no page ${JSON.stringify(p.parent)}`);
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
      if (!p) fail(i, op, `no page ${JSON.stringify(op.id)}`);
      if (!isObj(op.set)) fail(i, op, "set is an object");
      checkKeys(i, op, op.set, "set");
      if ("id" in op.set) fail(i, op, "a page's id can't change");
      const next = clone(p);
      merge(next, op.set);
      if (typeof next.name !== "string" || !next.name.trim()) fail(i, op, "a page needs a name");
      next.name = next.name.replace(/\s+/g, " ").trim().slice(0, 200);
      if ("parent" in op.set && op.set.parent != null) {
        const par = op.set.parent;
        if (typeof par !== "string" || !b.pages.some((q) => q.id === par)) fail(i, op, `parent: no page ${JSON.stringify(par)}`);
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
      if (idx < 0) fail(i, op, `no page ${JSON.stringify(op.id)}`);
      const gone = subtreeIds(b.pages, op.id);
      if (gone.length >= b.pages.length) fail(i, op, "a whiteboard keeps at least one page");
      const subs = gone.length - 1;
      const held = gone.flatMap((pid) => onPage(b, pid));
      if ((held.length || subs) && op.force !== true) {
        const what = [subs ? `${subs} subpage${subs === 1 ? "" : "s"}` : "", held.length ? `${held.length} item${held.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
        fail(i, op, `page ${op.id} holds ${what}; pass force: true to remove them too`);
      }
      const first = firstPage(b);
      for (const k of held) if (b.items[k]) removeItem(b, k);
      const goneSet = new Set(gone);
      b.pages = b.pages.filter((q) => !goneSet.has(q.id));
      // Items without a page sat on the first page; if that went, they went with it above.
      if (firstPage(b) !== first) for (const it of Object.values(b.items)) if (it.page === undefined) it.page = first;
      return { id: op.id, removed: held.length, pages: gone.length };
    }
    case "page.move": {
      if (!b.pages.some((q) => q.id === op.id)) fail(i, op, `no page ${JSON.stringify(op.id)}`);
      if (!isNum(op.at)) fail(i, op, "at is the page's new place among its siblings, from 0");
      const first = firstPage(b);
      b.pages = movePageIn(b.pages, op.id, op.at);
      if (firstPage(b) !== first) for (const it of Object.values(b.items)) if (it.page === undefined) it.page = first;
      return { id: op.id };
    }
    case "order.set": {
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
      undoBoard(b, op, { fits: (id, it) => { try { checkItem(i, { op: op.op }, b, it, id); return true; } catch { return false; } } });
      return {};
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
// as it was. Returns {board, results}.
export function applyBoardOps(board, ops, { defaultPage } = {}) {
  if (!Array.isArray(ops) || !ops.length) throw new OpError("ops is a list of one or more operations");
  if (ops.length > MAX_OPS) throw new OpError(`at most ${MAX_OPS} ops at once`);
  const b = normalize(clone(board));
  const ctx = { defaultPage };
  const results = ops.map((op, i) => applyOne(b, op, i, ctx));
  return { board: b, results };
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

// The ops that put copied items on a page, dx and dy from where they were: list [{id, item}], bottom to top. They get
// new ids, and what they hang on (sections, connectors, groups) is each other. Sections go under what is on the board
// and the rest on top, stacked as they were. Returns {ops, ids: the new ids, left: how many couldn't come}.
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
    const it = clone(c.item);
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
  return { ops, ids: items.map((c) => map.get(c.id)), left: list.length - items.length };
}

// The ops that copy a page right after it, among its siblings: "<name> copy", with its items under new ids. What
// the copies hang on (connectors, sections, groups) is the copies, and a mention, link or card inside it that
// pointed at the page itself points at the copy. Returns {ops, page: the new page's id}.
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
    let it = mapItemWords(clone(b.items[k]), self);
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
  return { ops, page: pid };
}
