// OpenRender MCP tools for whiteboards: read a board, add items (laid out for you when they have no
// x, y), change them, remove them, connect them, and raw board ops. Every change goes to the server as one
// batch of board ops (viewer/board-ops.js), applied to the latest whiteboard.json, so what the user does in the
// browser meanwhile is kept, and the whole batch lands or none of it does.

import { selectedNow } from "./selected.mjs";
import crypto from "node:crypto";
import { KINDS, TURNS, SHAPES, SIDES, FIELDS, fieldOf, noField, ordered, pageOfItem, pageTree, normalize, heldBy, applyBoardOps, OpError, tableGrid, fitCols, textWidth, TABLE_COL } from "../viewer/board-ops.js";
import { describeRefs, storeRefs, mapItemWords, cleanName, DELETED } from "../viewer/page-refs.js";
import { boxOf, defaultSize, freeSpot, arrange, flow, sectionAt, titleRoom, union, contains, strokeBox, TITLE_SIZE } from "../viewer/board-geom.js";
import { votesOn, itemName, byText } from "../viewer/votes.js";
import { STICKER_NAMES } from "../viewer/stickers.js";
import { pictureTrouble } from "../viewer/doc-text.js";
import { nearest } from "./args.mjs";

const enc = encodeURIComponent;
// How many versions the artifact keeps (list_versions lists them).
async function versionCount(client, aid) { try { return (await client.call("GET", `/api/artifacts/${enc(aid)}/versions`)).length; } catch { return 0; } }
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const newId = () => "i" + [...crypto.randomBytes(10)].map((b) => B58[b % 58]).join("");
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const LAYOUTS = ["row", "column", "grid", "flow"];
const PAD = 40;           // inside a section, around what it holds
const TIGHT = 16;         // the same in a section whose size is given, when there is no more room
const INNER = 32;         // between items in a section
const GAP = 48;           // between items the tools place
const MANY = 40;          // an answer names each of so many new items; of more, their ids alone
const LONG = 16000;       // characters of items on a page from which get_whiteboard says how to read less

const id = { type: "string" };
const str = { type: "string" }, num = { type: "number" }, bool = { type: "boolean" };
const said = (description, type = "string") => ({ type, description });
const list = (items) => ({ type: "array", items });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const page = said("Else the first.");
const end = { anyOf: [str, { type: "object" }] };

// The names and types of every item's fields. What each kind takes is said once, in add_items.
const itemFields = {
  kind: str, text: str, title: str, name: str, x: num, y: num, w: num, h: num, section: str, fill: str, color: str,
  size: num, textSize: num, bold: bool, italic: bool, underline: bool, align: { type: "string", enum: ["left", "center", "right"] },
  list: { type: "string", enum: ["bullet", "number"] }, link: str, shape: { type: "string", enum: SHAPES }, border: num,
  from: end, to: end, label: str, route: { type: "string", enum: ["elbow", "straight"] }, head: { type: "string", enum: ["end", "both", "none"] }, dash: bool, width: num,
  rows: list(list(str)), cols: list(num), header: bool, heat: list(num), fills: { type: "object" },
  src: str, alt: str, poster: str, d: str, rot: num, initial: str, by: str, borderColor: str, tool: { type: "string", enum: ["pen", "marker", "highlighter"] }, target: str, locked: bool,
};
const bare = Object.fromEntries(Object.entries(itemFields).map(([k, v]) => [k, v.enum ? str : v]));

export const ITEMS = `Each whiteboard item has a kind, that kind's fields, and x, y, w, h, section or locked where you want them:
sticky: text, fill, size, rot, by (the writer, on its tag). 180 square
text: text, size (16; 28 large, 48 title), color
shape: shape (${SHAPES.join(", ")}), text, fill, textSize (16), border (line width, 0), borderColor. 200 x 100
section: title (stands above its box), size (its title's, 14), fill. Fits what it holds, or what lies in its box
connector: from, to (an id, a ref, {item, side: top|right|bottom|left} or {x, y}), label, route (elbow, straight), head (end, both, none), dash, color, width. It follows its items; without a side it takes the ones that face each other
table: rows [["Name","Score"],["Ada","12"]], first row bold unless header: false; size (14). Columns fit their words and long cells wrap, or cols: [width, ...]. heat: [columns shaded by number], fills: {"row,column": colour}, both from 0
sticker: name (thumbs-up, heart, star, check, question, idea, warning, fire, me...), size (64)
image, video: src (assets/... from write_file, or http), alt, poster
stroke: d (SVG path from x, y), tool (pen, marker, highlighter), color, width
pagecard: target, the page id it opens
Stickies, texts and shapes also take bold, italic, underline, align (left, center, right), list (bullet, number) and link (an address). update_items with kind turns one into another in place, its arrows and comments kept. Words can mention a page: @Page name (page <id>).
Colours: yellow, orange, pink, green, blue, purple, grey, white for fill (transparent too); ink, terracotta, blue, green, purple for color; any CSS name (red) or #hex for both.
Without x, y an item is placed clear of what is there; with section (an id or a ref) inside that section. ref names an item within this call, for connectors and section.`;

export const BOARD_TOOLS = [
  {
    name: "get_whiteboard",
    description: "A whiteboard's pages and every item on one, a line each, defaults left out; cut: table cells whose words don't fit.",
    inputSchema: obj({ id, page, section: said("Only this section and what it holds."), version: { type: "string" } }, ["id"]),
  },
  {
    name: "add_items",
    description: "Add items to a whiteboard: [{kind, its fields, x?, y?, section?, ref?}]: sticky (text, fill), text, shape (shape, text), section (title), connector (from, to: ids or refs), table (rows), sticker (name), image, video (src), stroke (d), pagecard (target). ref names one for the rest of the call. All fields: with the first get_whiteboard.",
    inputSchema: obj({
      id, page,
      items: list({ type: "object" }),
      layout: { type: "string", enum: LAYOUTS, description: "Of items without x, y." },
    }, ["id", "items"]),
    reads: { items: list(obj({ ref: str, type: str, ...itemFields }, ["kind"])) },
  },
  {
    name: "update_items",
    description: "Change items: [{id, ...}], null takes one off; page moves one (a section with what it holds). A table: all its rows.",
    inputSchema: obj({ id, items: list({ type: "object" }) }, ["id", "items"]),
    reads: { items: list({ type: "object", properties: { id: str, page: str, ...bare }, required: ["id"] }) },
  },
  {
    name: "remove_items",
    description: "Remove items from a whiteboard, with their connectors.",
    inputSchema: obj({ id, ids: list(str) }, ["id", "ids"]),
  },
  {
    name: "connect", also: "add_items",
    description: "Draw a connector between two items on a whiteboard. from and to: an item id, {item, side} or {x, y}. Without a side it takes the sides that face each other. It follows the items when they move.",
    inputSchema: obj({ id, from: end, to: end, label: str, route: itemFields.route, head: itemFields.head, dash: bool, color: str }, ["id", "from", "to"]),
  },
  {
    name: "whiteboard_ops",
    description: "Whiteboard ops in one batch, all or none: item.add {item}, item.update {id, set}, item.copy {ids, dx?, dy?}, item.remove {id}, table.cells {id, cells: {\"row,column\": text}}, row.add|col.add {id, at?}, row.remove|col.remove {id, at}, page.add|update|copy|remove|move, order.set {ids, to: front|back}, group|ungroup {ids}.",
    inputSchema: obj({
      id, ops: list({ type: "object" }),
      timer: { type: "object", description: "The shared clock, without ops: {action: start|pause|reset|add|set, minutes?}." },
    }, ["id"]),
    reads: { timer: { type: "object", properties: { action: { type: "string", enum: ["start", "pause", "reset", "add", "set"] }, minutes: num, force: bool }, required: ["action"], additionalProperties: false } },
  },
];

// An answer: JSON with a line for each thing in a list.
export function lines(o) {
  const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
  return `{${Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => `${JSON.stringify(k)}: ${Array.isArray(v) && v.length && v.every(isObj) ? `[\n${v.map((x) => JSON.stringify(x)).join(",\n")}\n]` : JSON.stringify(v)}`).join(",\n")}}`;
}

export function makeBoardTools({ client, artifactLink, agent, ToolError }) {
  // The words of each item as this connection last read them (get_whiteboard), so its update_items keeps words someone
  // wrote since together with its own, or is refused where both changed the same ones (board-ops.js item.update was).
  const readWords = new Map();      // `${board id}\0${item id}` -> {text?, title?, label?}
  const WORDS = ["text", "title", "label"];
  const noteWords = (aid, b, ids) => {
    for (const k of ids) { const it = b.items[k], w = {}; for (const f of WORDS) if (typeof it?.[f] === "string") w[f] = it[f]; readWords.delete(`${aid}\0${k}`); readWords.set(`${aid}\0${k}`, w); }
    while (readWords.size > 20000) readWords.delete(readWords.keys().next().value);
  };
  async function load(aid, { write = true, version = null, read = null } = {}) {
    if (aid == null || aid === "") throw new ToolError("id is needed");
    const a = await client.call("GET", `/api/artifacts/${enc(aid)}`);
    if (a.type !== "whiteboard") throw new ToolError(`${aid} is a ${a.type}; this tool works on whiteboards`);
    if (write && a.readOnly) throw new ToolError(`${aid} is read-only; duplicate_artifact makes an editable copy`);
    const r = await client.call("GET", `/api/artifacts/${enc(aid)}/${version ? `versions/${enc(version)}/` : ""}board${read && !version ? `?read=${enc(JSON.stringify(read))}` : ""}`);
    return { a, b: normalize(r.board) };
  }
  // The artifact's files, each picture with its size, asked for once a call and only when something names one.
  const filesOf = (aid) => { let p = null; return () => (p ||= client.call("GET", `/api/artifacts/${enc(aid)}/files?pictures=1`)); };
  // What the agent should know of the pictures and videos in items [{id, it}]: ones that aren't there.
  async function lost(list, files) {
    const out = [];
    for (const { id, it } of list) for (const k of ["src", "poster"]) if (/^assets\//.test(it?.[k] || "")) { const t = pictureTrouble(it[k], (await files()).map((f) => f.path)); if (t) out.push(`${id}: ${t}`); }
    return out;
  }
  // A new picture in its own shape, 480 at most, when the file says its size; w or h alone gives the other.
  async function shaped(it, files) {
    if ((it.w && it.h) || !/^assets\//.test(it.src || "")) return;
    const s = (await files()).find((f) => f.path === it.src);
    if (!s?.w || !s.h) return;
    const k = it.w ? it.w / s.w : it.h ? it.h / s.h : Math.min(1, 480 / Math.max(s.w, s.h));
    it.w = Math.max(1, Math.round(s.w * k)); it.h = Math.max(1, Math.round(s.h * k));
  }
  // A drawing as the page keeps one: its box, and its path from that box's corner.
  function drawn(it, where) {
    const s = typeof it.d === "string" && strokeBox(it.d);
    if (!s) { if (typeof it.d === "string") throw new ToolError(`Nothing was changed. ${where}: d is an SVG path, like "M0 0 L120 40", and this one can't be read`); return; }
    if (isNum(it.x)) it.x += s.x;
    if (isNum(it.y)) it.y += s.y;
    it.d = s.d; it.w ??= s.w; it.h ??= s.h;
  }
  // The same for a new path of a drawing that is there.
  function redrawn(it, set, where) { const s = { x: it.x, y: it.y, ...set }; drawn(s, where); for (const k of ["d", "x", "y", "w", "h"]) set[k] = s[k]; }
  function checkSticker(kind, set, where) {
    const n = kind === "sticker" ? set?.name : null;
    if (n == null || STICKER_NAMES.includes(n)) return;
    const near = nearest(n, STICKER_NAMES);
    throw new ToolError(`Nothing was changed. ${where}: there is no sticker ${JSON.stringify(n)}${near ? `; did you mean ${near}?` : ""} There are ${STICKER_NAMES.join(", ")}`);
  }
  const clock = (ms) => `${Math.floor(Math.ceil(ms / 1000) / 60)}:${String(Math.ceil(ms / 1000) % 60).padStart(2, "0")}`;
  const timerSaid = (t) => ({ state: t.running ? "running" : t.remaining <= 0 ? "time is up" : t.remaining === t.duration ? "not started" : "paused", left: clock(t.remaining), of: clock(t.duration) });
  // (all or none: a refusal that names an op says that nothing was changed)
  const send = (aid, ops) => client.call("POST", `/api/artifacts/${enc(aid)}/board/ops`, { ops, client: "mcp", as: "agent", name: agent() || "Agent" }).catch((e) => { if (/^op \d+ \(/.test(e.message)) e.message = `Nothing was changed. ${e.message}`; throw e; });
  // Changes to many items, while a person moves some of them: the ones they changed since the agent looked are left as
  // they left them, and the rest is written (all or nothing, a sort was refused again and again). -> {results, left}
  // together: lists of ids that go all or none (a section that moves and what it takes along): one left out leaves the
  // others too, so a note isn't left outside its section's box. -> left: {ids: those changed, along: those left with them}
  async function sendKeeping(aid, ops, together = []) {
    try { return { ...(await send(aid, ops)), left: null }; } catch (e) {
      const changed = new Set((Array.isArray(e?.data?.boxes) ? e.data.boxes : []).filter((x) => x.startsWith("item ")).map((x) => x.slice(5)));
      const skip = new Set(changed);
      for (let grew = true; grew;) { grew = false; for (const g of together) if (g.some((k) => skip.has(k)) && g.some((k) => !skip.has(k))) { for (const k of g) skip.add(k); grew = true; } }
      const rest = ops.filter((o) => !skip.has(o.id));
      if (!changed.size || !rest.length || rest.length === ops.length) throw e;
      const along = [...skip].filter((k) => !changed.has(k));
      return { ...(await send(aid, rest)), left: { ids: [...changed], ...(along.length ? { along } : {}), now: (e.data.unseen || []).slice(0, 12).map((u) => `${u.part}${u.now == null ? ": taken out" : u.now ? `: ${u.now}` : ""}`) } };
    }
  }

  function pageFor(b, p) {
    if (p == null) return b.pages[0].id;
    if (!b.pages.some((q) => q.id === p)) throw new ToolError(`no page ${JSON.stringify(p)}; the pages are ${b.pages.map((q) => `${q.id} (${q.name})`).join(", ")}`);
    return p;
  }

  // The pages in tree order, each with its parent (a subpage) and how many items it holds.
  function pageList(b) {
    return pageTree(b.pages).map(({ page: q }) => ({
      id: q.id, name: q.name, ...(q.parent && b.pages.some((x) => x.id === q.parent) ? { parent: q.parent } : {}),
      items: Object.values(b.items).filter((it) => pageOfItem(b, it) === q.id).length,
    }));
  }

  // An item as the agent reads it: its box filled in, its section and its words named, a mention of a page as
  // `@Page name (page <id>)` and a link as `[Page name] (page <id>)`. What is as it is when nobody says is left out.
  const plainly = { rot: 0, border: 0, textSize: 16, bold: false, italic: false, underline: false, dash: false, locked: false, route: "elbow", head: "end", header: true };
  function describe(b, k) {
    const nameOf = (pid) => b.pages.find((q) => q.id === pid)?.name ?? null;
    const it = mapItemWords(b.items[k], (s) => describeRefs(s, nameOf));
    const out = { id: k, kind: it.kind };
    if (it.kind !== "connector") { const bx = boxOf(it, k); Object.assign(out, { x: Math.round(bx.x), y: Math.round(bx.y), w: Math.round(bx.w), h: Math.round(bx.h) }); }
    if (it.parent) out.section = it.parent;
    for (const f of FIELDS[it.kind] || []) {
      const v = it[f];
      if (v == null || f in out || v === plainly[f] || (f === "shape" && v === "rect") || (f === "size" && it.kind === "text" && v === 16) || (f === "align" && v === (it.kind === "shape" ? "center" : "left"))) continue;
      out[f] = f === "d" && v.length > 200 ? `${v.slice(0, 200)}…` : v;
    }
    if (it.kind === "pagecard") out.targetName = nameOf(it.target) ?? DELETED;
    if (it.kind === "table") { const g = tableGrid(it); if (!g.wraps && g.cut.length) out.cut = g.cut; }
    if (it.author && (it.kind === "sticky" || it.kind === "sticker")) out.author = it.author;
    for (const f of ["group", "locked"]) if (it[f]) out[f] = it[f];
    return out;
  }

  // Fields an agent may give an item, under the names they are stored by, its words with their page mentions. where:
  // how to name the item in an error. A field the kind doesn't have is refused: it would do nothing.
  function fieldsOf(src, kind, b, where) {
    const it = {};
    for (const [k, v] of Object.entries(src)) {
      if (["ref", "id", "kind", "section", "from", "to", "page"].includes(k) || v === undefined) continue;
      // Who wrote it, on its tag (stored as author): a person's name for a post-it typed up from their hand.
      if (k === "by") {
        if (!["sticky", "text", "shape"].includes(kind)) throw new ToolError(`${where}: a ${kind} has no field "by"; stickies, texts and shapes have it`);
        it.author = v == null ? null : String(v).replace(/\s+/g, " ").trim().slice(0, 40) || null;
        continue;
      }
      const f = k === "type" && kind !== "shape" ? "kind" : fieldOf(kind, k);
      if (f === "kind") { if (v !== kind) throw new ToolError(`${where}: it is a ${kind}, and type says ${JSON.stringify(v)}; ${src.id ? "kind turns a sticky, shape or text into another" : "give kind alone"}`); continue; }
      if (!f || ["author", "parent"].includes(k)) throw new ToolError(`${where}: ${k === "parent" ? "parent isn't a field here: section (an id or a ref) puts it in one" : k === "set" ? `the fields go beside id, not in set: {"id": ${JSON.stringify(src.id)}, "text": "…"}` : noField(kind, k)}`);
      it[f] = f === "rows" && Array.isArray(v) ? v.map((r) => (Array.isArray(r) ? r.map((c) => (c == null ? "" : String(c))) : r)) : v;
    }
    checkSticker(kind, it, where);
    return mapItemWords(it, (s) => storeRefs(s, b.pages));
  }

  // A table whose columns suit its words. it: as it will be; given: what the agent set; was: as it is now. Widths a
  // person or an agent set stay, and so does a width of the whole that isn't the one it would have by itself.
  function fitTable(it, given = it, was = null) {
    if (!Array.isArray(it.rows) || !it.rows.length || !it.rows.every((r) => Array.isArray(r) && r.length)) return {};
    const set = {}, sum = (a) => a.reduce((x, y) => x + y, 0), n = Math.max(...it.rows.map((r) => r.length));
    if (given.cols != null) {
      if (!Array.isArray(given.cols) || given.cols.length !== n || !given.cols.every((w) => w > 0)) return {};       // (the op refuses it)
      set.w = given.w ?? sum(given.cols);
    } else {
      const grid = was && tableGrid(was), same = (x) => x.cols.every((v, i) => Math.abs(v - was.cols[i]) < 2) && Math.abs(x.w - was.w) < 2;
      const own = was && (grid.wraps ? same(fitCols(was)) : was.w === grid.cols.length * TABLE_COL);
      if (!was || !grid.wraps || own || same(fitCols(was, was.w))) Object.assign(set, fitCols(it, given.w ?? (was && !own ? was.w : null)));
      else if (n !== grid.cols.length) { const cols = Array.from({ length: n }, (_, i) => was.cols[i] ?? Math.round(sum(was.cols) / was.cols.length)); Object.assign(set, { cols, w: given.w ?? Math.round(was.w * sum(cols) / sum(was.cols)) }); }
    }
    const need = (t) => tableGrid({ ...t, h: 0 }).h, next = { ...it, ...set };
    if (set.cols || given.cols || was) {
      const low = need(next);
      set.h = Math.max(low, given.h ?? (was ? low + Math.max(0, Math.round((was.h || 0) - (tableGrid(was).wraps ? need(was) : was.rows.length * 36))) : 0));
    }
    return set;
  }

  // What the agent should know of items as they ended up: cells and titles that don't fit, and what stands outside the
  // section it belongs to.
  function unfit(b, ids) {
    const out = [];
    for (const k of new Set(ids)) {
      const it = b.items[k], sec = b.items[it?.parent];
      if (sec && it.kind !== "connector") {
        const bx = boxOf(it, k), mid = { x: bx.x + bx.w / 2, y: bx.y + bx.h / 2, w: 0, h: 0 };
        if (!contains(sec, it.kind === "text" ? mid : bx)) out.push(`${k} belongs to section ${it.parent} but stands outside its frame (${sec.x}, ${sec.y}, ${sec.w} x ${sec.h})`);
      }
      if (it?.kind === "table") {
        const g = tableGrid(it), cells = g.cut.slice(0, 12).map((c) => { const [y, x] = c.split(",").map(Number); return `${c} (${JSON.stringify(String(it.rows[y][x]).slice(0, 30))})`; }).join(", ");
        if (cells) out.push(g.wraps ? `table ${k}: a word is wider than its column in cell ${cells}; give a larger w or cols, or a smaller size` : `table ${k}: the words are cut in cell ${cells}; update_items with rows or cols makes them wrap`);
      } else if (it?.kind === "section" && it.title && textWidth(it.title, it.size || TITLE_SIZE) > it.w) out.push(`section ${k}: its title is cut at ${Math.round(it.w)} wide; shorten it, or give a larger w or a smaller size`);
    }
    return out;
  }

  // Items placed in a section: where each goes, relative to the first, in columns that fit its width.
  function inside(sizes, width = null) {
    const size = (pos) => ({ w: Math.max(...pos.map((q, i) => q.x + sizes[i].w)), h: Math.max(...pos.map((q, i) => q.y + sizes[i].h)) });
    let pos = arrange(sizes, sizes.length <= 3 ? "row" : "grid", INNER), s = size(pos);
    if (width != null && s.w > width - 2 * TIGHT) {
      const cols = Math.max(1, Math.floor((width - 2 * TIGHT + INNER) / (Math.max(...sizes.map((q) => q.w)) + INNER)));
      pos = arrange(sizes, "grid", INNER, cols);
      s = size(pos);
    }
    return { pos, ...s };
  }
  const padOf = (room, need) => Math.max(TIGHT, Math.min(PAD, Math.floor((room - need) / 2)));
  // In a section that is there: under what it holds. ids: the items, already on the board b. Returns [{id, x, y}].
  function under(b, sid, ids) {
    const sec = boxOf(b.items[sid], sid), mine = new Set(ids);
    const held = Object.entries(b.items).filter(([k, it]) => it.parent === sid && it.kind !== "connector" && !mine.has(k)).map(([k, it]) => boxOf(it, k));
    const n = inside(ids.map((k) => boxOf(b.items[k], k)), sec.w);
    const x0 = sec.x + padOf(sec.w, n.w), y0 = held.length ? Math.max(sec.y + TIGHT, ...held.map((q) => q.y + q.h + INNER)) : sec.y + padOf(sec.h, n.h);
    return ids.map((k, i) => ({ id: k, x: Math.round(x0 + n.pos[i].x), y: Math.round(y0 + n.pos[i].y) }));
  }
  // The ops that make sections hold these of their items, and a note for each that grew.
  function growFor(b, ids, notes) {
    const ops = [];
    for (const sid of new Set(ids.map((k) => b.items[k]?.parent).filter(Boolean))) {
      const sec = boxOf(b.items[sid], sid), u = union(ids.filter((k) => b.items[k].parent === sid).map((k) => boxOf(b.items[k], k)));
      const w = Math.max(sec.w, Math.round(u.x + u.w + TIGHT - sec.x)), h = Math.max(sec.h, Math.round(u.y + u.h + TIGHT - sec.y));
      if (w === sec.w && h === sec.h) continue;
      const now = { ...sec, w, h }, on = pageOfItem(b, b.items[sid]), held = new Set([sid, ...heldBy(b, sid)]);
      const over = Object.entries(b.items).filter(([k, it]) => !held.has(k) && it.kind !== "connector" && pageOfItem(b, it) === on && k !== b.items[sid].parent && hits(now, boxOf(it, k)) && !hits(sec, boxOf(it, k))).map(([k]) => k);
      ops.push({ op: "item.update", id: sid, set: { w, h } });
      notes.push(`section ${sid} grew from ${sec.w} x ${sec.h} to ${w} x ${h} to hold what is in it${over.length ? `, and now covers ${over.slice(0, 8).join(", ")}: move ${over.length === 1 ? "it" : "them"}` : ""}`);
    }
    return ops;
  }
  // Sections as a person's hand leaves them. What was moved joins the section it lies in and leaves the one it left
  // (moved: ids); a section drawn or resized (sections: ids) takes in what lies wholly inside, and lets go what doesn't.
  // Ops and a note for each; said: ids whose section was given outright.
  function joined(b, { moved = [], sections = [] }, notes, said = new Set()) {
    const ops = [], now = { ...b, items: Object.assign(Object.create(null), b.items) }, into = new Map(), out = new Map();
    const put = (k, sec) => {
      const was = now.items[k].parent;
      now.items[k] = { ...now.items[k], parent: sec || undefined };
      ops.push({ op: "item.update", id: k, set: { parent: sec || null } });
      const m = sec ? into : out, at = sec || was;
      if (m.has(at)) m.get(at).push(k); else m.set(at, [k]);
    };
    const free = (k) => { const it = now.items[k]; return it && it.kind !== "connector" && !it.locked && !said.has(k); };
    for (const k of moved) {
      if (!free(k) || moved.includes(now.items[k].parent)) continue;
      if (reads(now, k, now.items[k].parent)) continue;
      const sec = sectionAt(now, pageOfItem(now, now.items[k]), boxOf(now.items[k], k), new Set([k, ...heldBy(now, k)]));
      if ((sec || null) !== (now.items[k].parent || null)) put(k, sec);
    }
    const area = (k) => now.items[k].w * now.items[k].h;
    for (const s of [...sections].sort((x, y) => area(x) - area(y))) {
      const sec = now.items[s], on = pageOfItem(now, sec), up = new Set();
      for (let p = sec.parent; p && !up.has(p); p = now.items[p]?.parent) up.add(p);
      for (const k of ordered(now)) {
        if (k === s || up.has(k) || !free(k) || pageOfItem(now, now.items[k]) !== on) continue;
        const bx = boxOf(now.items[k], k), inside = contains(sec, bx);
        if (inside && !now.items[k].parent && !(now.items[k].kind === "section" && contains(bx, sec))) put(k, s);
        else if (!inside && now.items[k].parent === s && !reads(now, k, s)) put(k, null);
      }
    }
    const names = (ks) => `${ks.slice(0, 12).join(", ")}${ks.length > 12 ? ` and ${ks.length - 12} more` : ""} ${ks.length === 1 ? "is" : "are"}`;
    for (const [s, ks] of into) notes.push(`${names(ks)} in section ${s} now, for it lies round ${ks.length === 1 ? "it" : "them"}`);
    for (const [s, ks] of out) notes.push(`${names(ks)} not in section ${s} any more: ${ks.length === 1 ? "it lies" : "they lie"} outside it`);
    return ops;
  }
  // Whether a text's middle is in this section: how far its words reach is a guess here, so it isn't thrown out over an edge.
  const reads = (b, k, s) => { const it = b.items[k], bx = boxOf(it, k); return it.kind === "text" && b.items[s]?.kind === "section" && pageOfItem(b, b.items[s]) === pageOfItem(b, it) && contains(b.items[s], { x: bx.x + bx.w / 2, y: bx.y + bx.h / 2, w: 0, h: 0 }); };
  const hits = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
  // The board after the ops; an error names the item it is about. name(i): the item of op i.
  function apply(b, ops, name) {
    try { return applyBoardOps(b, ops).board; } catch (e) {
      if (!(e instanceof OpError)) throw e;
      throw new ToolError(`Nothing was changed. ${e.message.replace(/^op (\d+) \([\w.]+\)/, (all, n) => name(n - 1) ?? all)}`);
    }
  }
  // The one page the items at a connector's ends are on.
  function pageOfEnds(b, it, d) {
    const on = [...new Set([it.from, it.to].map((e) => b.items[e.item]).filter(Boolean).map((x) => pageOfItem(b, x)))];
    if (on.length > 1) throw new ToolError(`a connector joins items on one page; ${it.from.item} is on page ${on[0]} and ${it.to.item} on page ${on[1]}`);
    return on[0] ?? d;
  }

  // A section named by its title, or by an id that is something else's: which there are.
  function notSection(b, given, it) {
    const all = Object.entries(b.items).filter(([, x]) => x.kind === "section");
    return `section ${JSON.stringify(given)} is ${it ? `a ${it.kind}, not a section` : "not a section's id"}${all.length ? `; there ${all.length > 1 ? "are" : "is"} ${all.slice(0, 30).map(([k, x]) => `${k} (${x.title || "no title"})`).join(", ")}` : "; there is none yet"}`;
  }
  // A connector end: an existing id, a ref from this call, {item, side} or {x, y}.
  function endOf(v, refs, b, what) {
    if (v == null) throw new ToolError(`${what} is missing: a connector needs from and to, each an item's id, a ref of this call, {item, side} or {x, y}`);
    const resolve = (key) => {
      if (refs.has(key)) return refs.get(key);
      if (b.items[key]) return key;
      throw new ToolError(`${what}: no item or ref ${JSON.stringify(key)}; ${refs.size ? `the refs of this call are ${[...refs.keys()].slice(0, 20).join(", ")}` : "this call gives no refs, and a ref holds only in the call that gives it"}. Items there before go by id, as get_whiteboard shows them`);
    };
    if (typeof v === "string" || typeof v === "number") return { item: resolve(String(v)) };
    if (typeof v === "object" && !Array.isArray(v)) {
      if (v.item != null) {
        if (v.side != null && !SIDES.includes(v.side)) throw new ToolError(`${what}: side is one of ${SIDES.join(", ")}`);
        return { item: resolve(String(v.item)), ...(v.side ? { side: v.side } : {}) };
      }
      if (isNum(v.x) && isNum(v.y)) return { x: Math.round(v.x), y: Math.round(v.y) };
    }
    throw new ToolError(`${what}: ${JSON.stringify(v)} doesn't say where: give an item's id, a ref, {item, side} or {x, y}`);
  }

  const sizeOf = (it) => {
    const s = defaultSize(it);
    return { w: it.w ?? s.w, h: it.h ?? s.h };
  };

  // What people voted on with stickers, the most votes first (viewer/votes.js).
  const votes = (b, pid, only = null) => {
    const list = votesOn(b, pid).filter((v) => !only || only.has(v.id));
    return list.length ? { votes: list.map((v) => ({ id: v.id, what: itemName(mapItemWords(b.items[v.id], (s) => describeRefs(s, (q) => b.pages.find((p) => p.id === q)?.name ?? null))), votes: v.votes, against: v.against, stickers: byText(v) })) } : {};
  };

  const handlers = {
    async get_whiteboard({ id: aid, page: p, section, version }) {
      const { a, b } = await load(aid, { write: false, version, read: section != null ? { section } : { page: p ?? "" } });
      const sec = section != null ? b.items[section] : null;
      if (section != null && sec?.kind !== "section") throw new ToolError(`${JSON.stringify(section)} is not a section${sec ? `, it is a ${sec.kind}` : ` here; the sections are ${Object.entries(b.items).filter(([, it]) => it.kind === "section").slice(0, 30).map(([k, it]) => `${k} (${it.title || "no title"})`).join(", ") || "none"}`}`);
      const pid = p == null && sec ? pageOfItem(b, sec) : pageFor(b, p);
      if (sec && pid !== pageOfItem(b, sec)) throw new ToolError(`section ${section} is on page ${pageOfItem(b, sec)}, not on ${pid}`);
      // A section: it, what it holds, and the connectors that start or end there.
      const held = sec && new Set([section, ...heldBy(b, section)]), mine = (k) => !held || held.has(k) || (b.items[k].kind === "connector" && (held.has(b.items[k].from?.item) || held.has(b.items[k].to?.item)));
      const ids = ordered(b).filter((k) => pageOfItem(b, b.items[k]) === pid && mine(k)), items = ids.map((k) => describe(b, k));
      if (!version) noteWords(a.id, b, ids);
      const parts = held ? [] : ids.filter((k) => b.items[k].kind === "section"), long = parts.length && JSON.stringify(items).length > LONG;
      const { timer: t } = version ? {} : await client.call("GET", `/api/artifacts/${enc(a.id)}/timer`);
      return lines({
        id: a.id, title: a.title, url: artifactLink(a.id, `#page-${enc(pid)}`),
        ...(version ? { version, note: "As it was then, only to read. get_whiteboard without version is how it is now." } : { versions: await versionCount(client, aid) }),
        ...(t?.updatedAt ? { timer: timerSaid(t) } : {}),
        pages: pageList(b),
        page: pid, ...(sec ? { section } : {}),
        ...(version ? {} : await selectedNow(client, aid)),
        ...(long ? { shorter: `This page is long. section: "<id>" reads one section with what it holds: ${parts.slice(0, 40).map((k) => `${k} (${b.items[k].title || "no title"}, ${heldBy(b, k).length})`).join(", ")}${parts.length > 40 ? " and more" : ""}` } : {}),
        items,
        ...votes(b, pid, held),
      });
    },

    async add_items({ id: aid, page: p, items, layout = "row" }) {
      if (!Array.isArray(items) || !items.length) throw new ToolError("items is a list of one or more items");
      if (!LAYOUTS.includes(layout)) throw new ToolError(`layout is one of ${LAYOUTS.join(", ")}`);
      const { a, b } = await load(aid);
      const pid = pageFor(b, p);
      const who = agent() || "Agent", files = filesOf(a.id);

      // Ids for every item first, so refs resolve whatever their order.
      const refs = new Map();
      const list = items.map((src, i) => {
        if (!src || typeof src !== "object" || Array.isArray(src)) throw new ToolError(`item ${i + 1} is an object`);
        if (src.kind == null && src.type != null) src = { ...src, kind: src.type };
        if (!KINDS.includes(src.kind)) throw new ToolError(`item ${i + 1}: kind is one of ${KINDS.join(", ")}`);
        if (src.ref == null && src.id != null && !Object.hasOwn(b.items, String(src.id))) src = { ...src, ref: src.id };
        const nid = newId();
        if (src.ref != null) {
          if (refs.has(String(src.ref))) throw new ToolError(`ref ${JSON.stringify(src.ref)} is used twice`);
          refs.set(String(src.ref), nid);
        }
        const where = `item ${i + 1}${src.ref != null ? ` (${src.ref})` : ""}`;
        if (src.page != null && src.page !== pid) throw new ToolError(`${where}: page goes beside items, one page for the whole call`);
        return { src, where, id: nid, it: { kind: src.kind, ...fieldsOf(src, src.kind, b, where), page: pid } };
      });
      const byId = new Map(list.map((e) => [e.id, e]));
      const signed = [...Object.values(b.items), ...list.map((e) => e.it)].some((it) => it.kind === "sticky" && it.author);

      for (const e of list) {
        const { src, it } = e;
        if (it.kind === "connector") {
          it.from = endOf(src.from, refs, b, `${e.where}: from`);
          it.to = endOf(src.to, refs, b, `${e.where}: to`);
          it.page = pageOfEnds(b, it, pid);
          continue;
        }
        // A sticky's tag shows: the agent signs its own only where notes are signed (people's names beside them), or its name
        // stood on all 24 of a board it made for someone.
        if (it.author === undefined && (it.kind === "sticky" ? signed : !["section", "image", "video", "stroke", "table", "pagecard"].includes(it.kind))) it.author = who;
        if (it.author === null) delete it.author;
        if (it.kind === "table") { e.asked = it.h; Object.assign(it, fitTable(it)); }
        if (it.kind === "image") await shaped(it, files);
        if (it.kind === "stroke") drawn(it, `item ${list.indexOf(e) + 1}${src.ref != null ? ` (${src.ref})` : ""}`);
        if (it.kind === "sticker" && it.name === "me") it.initial ??= (who.trim()[0] || "?").toUpperCase();
        if (it.kind === "sticky") { it.fill ??= "yellow"; it.text ??= ""; }
        if (it.kind === "shape") { it.shape ??= "rect"; it.fill ??= "grey"; it.text ??= ""; }
        if (it.kind === "section") it.title ??= "";
        if (it.kind === "text") it.text ??= "";
        if (src.section != null) {
          const s = String(src.section);
          const sid = refs.get(s) ?? s;
          const sec = byId.get(sid)?.it ?? b.items[sid];
          if (!sec || sec.kind !== "section") throw new ToolError(notSection(b, src.section, sec));
          if (b.items[sid] && pageOfItem(b, b.items[sid]) !== pid) throw new ToolError(`section ${sid} is on page ${pageOfItem(b, b.items[sid])}: give page: ${JSON.stringify(pageOfItem(b, b.items[sid]))}`);
          it.parent = sid;
        }
        if ((it.x == null) !== (it.y == null)) throw new ToolError(`${e.where}: give both x and y, or neither`);
        if (["sticky", "shape", "image", "video", "table", "pagecard"].includes(it.kind)) { const s = sizeOf(it); it.w = s.w; it.h = s.h; }
      }

      const placed = (e) => isNum(e.it.x) && isNum(e.it.y);
      const notes = [];

      // A new section fits what goes in it: what has no place stands in a grid, and what has one counts when the
      // section has one too. One whose size was given keeps it while its things fit.
      const kids = new Map();
      for (const e of list) if (e.it.parent && e.it.kind !== "connector") {
        if (!kids.has(e.it.parent)) kids.set(e.it.parent, []);
        kids.get(e.it.parent).push(e);
      }
      // Inner sections first, so an outer one knows how big they are.
      const depth = (e) => { let d = 0, p = byId.get(e.it.parent); while (p && d < 50) { d++; p = byId.get(p.it.parent); } return d; };
      for (const e of list.filter((x) => x.it.kind === "section").sort((x, y) => depth(y) - depth(x))) {
        const mine = kids.get(e.id) || [], loose = mine.filter((k) => !placed(k)), set = placed(e) ? mine.filter(placed) : [];
        const asked = { w: e.it.w, h: e.it.h };
        let needW = 0, needH = 0;
        if (set.length) { const u = union(set.map((k) => ({ x: k.it.x, y: k.it.y, ...sizeOf(k.it) }))); needW = u.x + u.w - e.it.x; needH = u.y + u.h - e.it.y; }
        if (loose.length) {
          const n = inside(loose.map((k) => sizeOf(k.it)), asked.w ?? null), top = set.length ? needH + INNER - PAD : 0;
          e.inner = { loose, pos: n.pos, padX: asked.w ? padOf(asked.w, n.w) : PAD, padY: asked.h && !top ? padOf(asked.h, n.h) : PAD, top };
          needW = Math.max(needW, e.inner.padX + n.w);
          needH = Math.max(needH, top + e.inner.padY + n.h);
        }
        if (!mine.length) continue;
        const fit = (v, room) => (v == null ? room + PAD : Math.max(v, room + TIGHT));
        e.it.w = fit(asked.w, needW);
        e.it.h = fit(asked.h, needH);
        if (asked.w < e.it.w || asked.h < e.it.h) notes.push(`section ${e.src.ref ?? e.id} is ${e.it.w} x ${e.it.h}, larger than you gave (${asked.w ?? "any"} x ${asked.h ?? "any"}), to hold what is in it`);
      }

      // The rest: placed together, right of (or under) what the page holds, as layout says.
      const all = list.filter((e) => e.it.kind !== "connector" && !placed(e) && !e.it.parent);
      // Large words first in the list are the heading of what follows, and the texts right after them go with it: they
      // stand above the rest (a flow put them under the last step).
      const linked = new Set(list.flatMap((e) => (e.it.kind === "connector" ? [e.it.from?.item, e.it.to?.item] : [])));
      let n = 0;
      if (all[0]?.it.kind === "text" && Number(all[0].it.size) >= 24) while (all[n]?.it.kind === "text" && !linked.has(all[n].id)) n++;
      const heading = n < all.length ? all.slice(0, n) : [], top = all.slice(heading.length);
      if (top.length) {
        // Room for the titles that stand above sections, where they are large.
        const head = Math.max(0, ...top.map((e) => titleRoom(e.it) - 25));
        const sizes = top.map((e) => { const q = sizeOf(e.it); return { w: q.w, h: q.h + head }; });
        let rel;
        if (layout === "flow") {
          const keys = new Set(top.map((e) => e.id));
          const edges = list.filter((e) => e.it.kind === "connector" && keys.has(e.it.from.item) && keys.has(e.it.to.item)).map((e) => [e.it.from.item, e.it.to.item]);
          // What the connectors join flows left to right; anything else stands in a row under it.
          const joined = new Set(edges.flat());
          const f = flow(top.map((e, i) => ({ key: e.id, ...sizes[i] })).filter((n) => joined.has(n.key)), edges, { gapX: Math.max(96, ...list.filter((e) => e.it.kind === "connector" && e.it.label).map((e) => Math.ceil(textWidth(e.it.label, 13)) + 60)) });
          const fh = joined.size ? Math.max(...top.map((e, i) => (joined.has(e.id) ? f[e.id].y + sizes[i].h : 0))) + GAP * 2 : 0;
          const rest = top.map((e, i) => [e, i]).filter(([e]) => !joined.has(e.id));
          const row = arrange(rest.map(([, i]) => sizes[i]), "row", GAP);
          const under = new Map(rest.map(([e], j) => [e.id, { x: row[j].x, y: fh + row[j].y }]));
          rel = top.map((e) => f[e.id] ?? under.get(e.id));
        } else rel = arrange(sizes, layout, GAP);
        const heads = heading.map((e) => sizeOf(e.it)), over = heads.reduce((h, q) => h + q.h + 12, heads.length ? GAP : 0);
        const W = Math.max(...heads.map((q) => q.w), ...rel.map((q, i) => q.x + sizes[i].w)), H = over + Math.max(...rel.map((q, i) => q.y + sizes[i].h));
        const spot = freeSpot(b, pid, W, H);
        heading.reduce((y, e, i) => { e.it.x = Math.round(spot.x); e.it.y = Math.round(y); return y + heads[i].h + 12; }, spot.y);
        spot.y += over;
        top.forEach((e, i) => { e.it.x = Math.round(spot.x + rel[i].x); e.it.y = Math.round(spot.y + rel[i].y + head); });
        // In a flow, a connector back to an earlier item runs round the row, not back through it: out of the
        // bottom and into the bottom, the next one over the top, and so on.
        if (layout === "flow") {
          let n = 0;
          for (const e of list) {
            const c = e.it;
            if (c.kind !== "connector" || c.from?.item == null || c.to?.item == null || c.from.side || c.to.side) continue;
            const f = byId.get(c.from.item)?.it, t = byId.get(c.to.item)?.it;
            if (!f || !t || f.x == null || t.x == null || t.x >= f.x) continue;
            const side = n++ % 2 ? "top" : "bottom";
            c.from = { ...c.from, side };
            c.to = { ...c.to, side };
          }
        }
      }

      // What goes into a section that was there gets its place below, once its size is known.
      const waiting = new Map();
      for (const e of list) if (b.items[e.it.parent] && e.it.kind !== "connector" && !placed(e)) { if (!waiting.has(e.it.parent)) waiting.set(e.it.parent, []); waiting.get(e.it.parent).push(e); }
      for (const g of waiting.values()) for (const e of g) { e.it.x = 0; e.it.y = 0; }

      // What is in a new section, now the section has a place: outer sections first.
      for (const e of list.filter((x) => x.inner).sort((x, y) => depth(x) - depth(y))) {
        const { loose, pos, padX, padY, top } = e.inner;
        loose.forEach((k, i) => { k.it.x = Math.round(e.it.x + padX + pos[i].x); k.it.y = Math.round(e.it.y + top + padY + pos[i].y); });
      }

      // Items given a spot inside an existing section join it.
      for (const e of list) {
        if (e.it.kind === "connector" || e.it.parent || e.it.kind === "section" || e.src.section != null || !placed(e)) continue;
        const sec = sectionAt(b, pid, boxOf(e.it, e.id));
        if (sec) e.it.parent = sec;
      }

      for (const e of list) if (e.it.kind === "section") { const s = sizeOf(e.it); e.it.w = s.w; e.it.h = s.h; }
      const rank = (e) => (e.it.kind === "section" ? 0 : e.it.kind === "connector" ? 2 : 1);
      const sorted = [...list].sort((x, y) => rank(x) - rank(y) || (rank(x) ? 0 : depth(x) - depth(y)));
      // In a section that was there: under what it holds, and the section grows to fit. What a new section in it holds
      // goes along.
      const ops = sorted.map((e) => ({ op: "item.add", id: e.id, item: e.it }));
      const name = (i) => { const e = sorted[i]; return e && `item ${list.indexOf(e) + 1} (${e.src.ref ?? e.it.kind})`; };
      let after = apply(b, ops, name);
      for (const [sid, g] of waiting) for (const at of under(after, sid, g.map((e) => e.id))) {
        const e = byId.get(at.id), dx = at.x - e.it.x, dy = at.y - e.it.y;
        for (const k of heldBy(after, at.id)) { const c = byId.get(k)?.it; if (isNum(c?.x)) { c.x += dx; c.y += dy; } }
        e.it.x = at.x; e.it.y = at.y;
      }
      if (waiting.size) after = apply(b, ops, name);
      const more = growFor(after, [...waiting.values()].flat().map((e) => e.id), notes);
      if (more.length) { ops.push(...more); after = apply(b, ops, name); }
      // A section drawn where things are takes them in, and goes into one it lies in itself.
      const drawnAt = list.filter((e) => e.it.kind === "section" && isNum(e.src.x));
      if (drawnAt.length) {
        const keys = drawnAt.map((e) => e.id), said = new Set(list.filter((e) => e.src.section !== undefined).map((e) => e.id));
        const took = joined(after, { moved: keys, sections: keys }, notes, said);
        if (took.length) { ops.push(...took); after = apply(b, ops, name); }
      }
      notes.push(...await lost(list, files));
      for (const e of list) if (e.asked > 0 && e.asked < e.it.h) notes.push(`table ${e.src.ref ?? e.id} is ${e.it.h} high, not ${e.asked}, to hold its words`);
      const { results } = await send(a.id, ops);
      notes.push(...results.map((r) => r.note).filter(Boolean), ...unfit(after, list.map((e) => e.id)));
      const out = list.map((e) => {
        const r = { id: e.id, kind: e.it.kind };
        if (e.src.ref != null) r.ref = e.src.ref;
        if (e.it.kind !== "connector") { const bx = boxOf(e.it, e.id); Object.assign(r, { x: bx.x, y: bx.y, w: Math.round(bx.w), h: Math.round(bx.h) }); }
        if (after.items[e.id]?.parent) r.section = after.items[e.id].parent;
        return r;
      });
      // Of many, what the agent goes on with: the ids in the order given, the refs, and where they are.
      if (out.length > MANY) {
        const u = union(out.filter((r) => r.kind !== "connector"));
        return lines({ added: out.length, ids: out.map((r) => r.id), ...(out.some((r) => r.ref != null) ? { refs: Object.fromEntries(out.filter((r) => r.ref != null).map((r) => [r.ref, r.id])) } : {}), ...(u ? { area: u } : {}), sections: out.filter((r) => r.kind === "section"), ...(notes.length ? { notes: notes.length > 20 ? [...notes.slice(0, 20), `and ${notes.length - 20} more: look_at shows the page`] : notes } : {}), url: artifactLink(a.id, `#page-${enc(pid)}`) });
      }
      return lines({ added: out, ...(notes.length ? { notes } : {}), url: artifactLink(a.id, `#page-${enc(pid)}`) });
    },

    async update_items({ id: aid, items }) {
      if (!Array.isArray(items) || !items.length) throw new ToolError("items is a list of {id, ...fields}");
      const { a, b } = await load(aid);
      const ops = [], notes = [], given = new Map();
      const pageNow = (k) => given.get(k)?.page ?? pageOfItem(b, b.items[k]);
      for (const src of items) {
        if (!src || typeof src.id !== "string") throw new ToolError("each item needs its id");
        const it = b.items[src.id];
        if (!it) throw new ToolError(`no item ${JSON.stringify(src.id)}; get_whiteboard shows the ids, a page at a time`);
        const kind = src.kind ?? it.kind;
        if (kind !== it.kind && !(TURNS.includes(kind) && TURNS.includes(it.kind))) throw new ToolError(`${src.id} is a ${it.kind}; only a ${TURNS.join(", a ")} turn into each other: remove it and add a ${kind}`);
        const set = fieldsOf(src, kind, b, src.id);
        if (kind !== it.kind) set.kind = kind;
        if (src.page !== undefined) set.page = pageFor(b, src.page ?? "none");
        if (src.section !== undefined) set.parent = src.section;
        for (const k of ["from", "to"]) if (src[k] !== undefined) { if (it.kind !== "connector") throw new ToolError(`${src.id}: ${noField(it.kind, k)}`); set[k] = endOf(src[k], new Map(), b, k); }
        if (it.kind === "table" && ["rows", "cols", "size", "header", "w"].some((k) => k in set)) {
          const next = { ...it, ...set };
          for (const k of Object.keys(next)) if (next[k] === null) delete next[k];
          if (set.cols === null) delete set.cols;
          Object.assign(set, fitTable(next, set, it));
          if (set.h > src.h) notes.push(`table ${src.id} is ${set.h} high, not ${src.h}, to hold its words`);
        }
        if (it.kind === "stroke" && set.d != null) redrawn(it, set, src.id);
        if (!Object.keys(set).length) throw new ToolError(`nothing to change on ${src.id}`);
        given.set(src.id, { ...given.get(src.id), ...set });
        const read = readWords.get(`${a.id}\0${src.id}`), was = {};
        if (read) for (const f of WORDS) if (typeof set[f] === "string" && typeof read[f] === "string") was[f] = read[f];
        ops.push({ op: "item.update", id: src.id, set, ...(Object.keys(was).length ? { was } : {}) });
      }
      // A section and what goes in it are on one page.
      for (const [k, set] of given) {
        if (set.parent == null) continue;
        const sec = b.items[set.parent];
        if (sec?.kind !== "section") throw new ToolError(notSection(b, set.parent, sec));
        if (pageNow(set.parent) !== pageNow(k)) throw new ToolError(`section ${set.parent} is on page ${pageNow(set.parent)} and ${k} on page ${pageNow(k)}: give ${k} page: ${JSON.stringify(pageNow(set.parent))} too`);
      }
      // A section that moves takes what it holds along.
      const moved = new Set(), follows = new Map();      // follows: a section that moves -> what it takes along
      for (const [k, set] of given) {
        const it = b.items[k];
        if (it.kind !== "section" || !(isNum(set.x) || isNum(set.y))) continue;
        const dx = (isNum(set.x) ? set.x : it.x) - it.x, dy = (isNum(set.y) ? set.y : it.y) - it.y;
        follows.set(k, []);
        for (const c of heldBy(b, k)) {
          const q = b.items[c], own = given.get(c);
          if (moved.has(c) || own?.x != null || own?.y != null || q.locked || !isNum(q.x)) continue;
          moved.add(c);
          follows.get(k).push(c);
          ops.push({ op: "item.update", id: c, set: { x: Math.round(q.x + dx), y: Math.round(q.y + dy) } });
        }
      }
      // Where things end up. What goes into a section without a spot of its own is placed in it; what goes to another
      // page keeps its spot there, or all of it moves clear of what that page holds.
      const name = (i) => ops[i]?.id;
      let after = apply(b, ops, name);
      const still = (k) => { const s = given.get(k); return s.x == null && s.y == null && after.items[k].kind !== "connector"; };
      const left = (k) => pageOfItem(after, after.items[k]) !== pageOfItem(b, b.items[k]);
      const into = new Map(), away = new Map(), spots = [];
      for (const [k, set] of given) {
        if (!still(k)) continue;
        const sec = set.parent != null ? after.items[set.parent] : null;
        if (sec && (left(k) || !contains(boxOf(sec), boxOf(after.items[k], k)))) { if (!into.has(set.parent)) into.set(set.parent, []); into.get(set.parent).push(k); }
        else if (!sec && left(k) && !given.has(after.items[k].parent)) { const p = pageOfItem(after, after.items[k]); if (!away.has(p)) away.set(p, []); away.get(p).push(k); }
      }
      const shift = (k, dx, dy) => { for (const c of [k, ...heldBy(after, k)]) if (isNum(after.items[c].x) && (c === k || !given.get(c)?.x)) spots.push({ op: "item.update", id: c, set: { x: Math.round(after.items[c].x + dx), y: Math.round(after.items[c].y + dy) } }); };
      for (const [p, ks] of away) {
        const mine = new Set(ks.flatMap((k) => [k, ...heldBy(after, k)]));
        const there = Object.entries(after.items).filter(([k, it]) => !mine.has(k) && it.kind !== "connector" && pageOfItem(after, it) === p).map(([k, it]) => boxOf(it, k));
        const u = union(ks.map((k) => boxOf(after.items[k], k)));
        if (!there.some((q) => ks.some((k) => hits(q, boxOf(after.items[k], k))))) continue;
        const spot = freeSpot({ ...after, items: Object.fromEntries(Object.entries(after.items).filter(([k]) => !mine.has(k))) }, p, u.w, u.h);
        for (const k of ks) shift(k, spot.x - u.x, spot.y - u.y);
      }
      for (const [sid, ks] of into) for (const at of under(after, sid, ks)) shift(at.id, at.x - after.items[at.id].x, at.y - after.items[at.id].y);
      const locked = spots.find((o) => after.items[o.id].locked);
      if (locked) throw new ToolError(`${locked.id} is locked. Only when the user asks, unlock it first, in a call of its own: update_items {items: [{"id": "${locked.id}", "locked": false}]}`);
      if (spots.length) { ops.push(...spots); after = apply(b, ops, name); }
      const sized = [...given].filter(([k, s]) => after.items[k].kind === "table" && "h" in s).map(([k]) => k);
      const more = growFor(after, [...new Set([...into.values()].flat().concat(sized))], notes);
      if (more.length) { ops.push(...more); after = apply(b, ops, name); }
      // What was moved or resized joins and leaves sections, as under a person's hand. (A section's things move with it.)
      const at = [...given].filter(([, s]) => isNum(s.x) || isNum(s.y)).map(([k]) => k), boxed = [...given].filter(([k, s]) => b.items[k].kind === "section" && (isNum(s.w) || isNum(s.h))).map(([k]) => k);
      const took = joined(after, { moved: at, sections: boxed }, notes, new Set([...given].filter(([, s]) => "parent" in s).map(([k]) => k)));
      if (took.length) { ops.push(...took); after = apply(b, ops, name); }
      for (const k of at) {
        const g = b.items[k].group, rest = g ? Object.keys(b.items).filter((o) => b.items[o].group === g && !at.includes(o) && !moved.has(o)) : [];
        if (rest.length) notes.push(`${k} is in a group with ${rest.slice(0, 12).join(", ")}${rest.length > 12 ? ` and ${rest.length - 12} more` : ""}, which stayed where ${rest.length === 1 ? "it is" : "they are"}: move ${rest.length === 1 ? "it" : "them"} as far to keep the group together`);
      }
      notes.push(...await lost([...given].map(([k, s]) => ({ id: k, it: s })), filesOf(a.id)));
      const { results, left: kept } = await sendKeeping(a.id, ops, [...follows].map(([k, cs]) => [k, ...cs]));
      const skipped = new Set([...(kept?.ids || []), ...(kept?.along || [])]), done = [...given.keys()].filter((k) => !skipped.has(k));
      for (const k of skipped) moved.delete(k);
      notes.push(...results.map((r) => r.note).filter(Boolean), ...unfit(after, done));
      for (const k of done) { const st = given.get(k), w = readWords.get(`${a.id}\0${k}`); if (w) for (const f of WORDS) if (typeof st[f] === "string") w[f] = st[f]; }
      const now = done.filter((k) => spots.some((o) => o.id === k) || sized.includes(k)).map((k) => { const bx = boxOf(after.items[k], k); return { id: k, page: pageOfItem(after, after.items[k]), x: bx.x, y: bx.y, w: Math.round(bx.w), h: Math.round(bx.h) }; });
      return lines({ updated: done, ...(kept ? { notWritten: { ids: kept.ids, why: "somebody changed them since you looked: left as they left them; read the board and send yours again if it should still go", ...(kept.along ? { along: kept.along, alongWhy: "left too: a section and what it holds move together" } : {}), now: kept.now } } : {}), ...(moved.size ? { movedWithSection: [...moved] } : {}), ...(now.length ? { now } : {}), ...(notes.length ? { notes: [...new Set(notes)] } : {}), url: artifactLink(a.id) });
    },

    async remove_items({ id: aid, ids }) {
      if (!Array.isArray(ids) || !ids.length) throw new ToolError("ids is a list of item ids");
      const { a, b } = await load(aid);
      for (const k of ids) if (!b.items[k]) throw new ToolError(`no item ${JSON.stringify(k)}; get_whiteboard shows the ids, a page at a time`);
      // Connectors first: one that hangs on another removed item would already be gone after it.
      const gone = new Set();
      const ops = [];
      const order = [...ids].sort((x, y) => (b.items[y].kind === "connector") - (b.items[x].kind === "connector"));
      for (const k of order) {
        if (gone.has(k)) continue;
        ops.push({ op: "item.remove", id: k });
        gone.add(k);
        for (const [c, it] of Object.entries(b.items)) if (it.kind === "connector" && (it.from?.item === k || it.to?.item === k)) gone.add(c);
      }
      await send(a.id, ops);
      return `Removed ${ids.length} item${ids.length === 1 ? "" : "s"}.`;
    },

    async connect({ id: aid, from, to, ...rest }) {
      const { a, b } = await load(aid);
      const it = { kind: "connector", from: endOf(from, new Map(), b, "from"), to: endOf(to, new Map(), b, "to") };
      it.page = pageOfEnds(b, it);
      for (const [k, v] of Object.entries(rest)) if (v != null) it[k] = v;
      const nid = newId();
      await send(a.id, [{ op: "item.add", id: nid, item: it }]);
      return lines({ connector: nid, from: it.from, to: it.to, url: artifactLink(a.id, `#item-${enc(nid)}`) });
    },

    async whiteboard_ops({ id: aid, ops, timer }) {
      if (timer && !ops?.length) return setTimer((await load(aid)).a, timer).then((t) => lines(t));
      if (!Array.isArray(ops) || !ops.length) throw new ToolError('ops is a list with at least one op, e.g. [{"op": "item.update", "id": "…", "set": {"text": "…"}}]');
      if (timer) throw new ToolError("Nothing was done: timer goes in a call of its own, without ops");
      const { a, b } = await load(aid);
      // A table gets columns that suit its words here too.
      const files = filesOf(a.id), pictures = [];
      const fitted = [];
      for (const [i, given] of ops.entries()) {
        let o = given;
        const item = o?.op === "item.add" && o.item && typeof o.item === "object" ? { ...o.item } : null, where = `op ${i + 1}`;
        if (item) {
          checkSticker(item.kind, item, where);
          if (item.kind === "stroke") drawn(item, where);
          if (item.kind === "image") await shaped(item, files);
          if (item.kind === "image") { const s = sizeOf(item); item.w ??= s.w; item.h ??= s.h; }
          o = { ...o, item };
          pictures.push({ id: where, it: item });
        } else if (o?.op === "item.update") {
          const it = b.items[o.id];
          checkSticker(it?.kind, o.set, where);
          if (it?.kind === "stroke" && o.set?.d != null) { o = { ...o, set: { ...o.set } }; redrawn(it, o.set, where); }
          pictures.push({ id: o.id, it: o.set });
        }
        fitted.push(fittedOp(o));
      }
      function fittedOp(o) {
        if (o?.op === "item.add" && o.item?.kind === "table" && o.item.cols == null) return { ...o, item: { ...o.item, ...fitTable(o.item) } };
        const it = o?.op === "item.update" && o.set?.rows && b.items[o.id];
        return it && it.kind === "table" ? { ...o, set: { ...o.set, ...fitTable({ ...it, ...o.set }, o.set, it) } } : o;
      }
      const gone = await lost(pictures, files), r = await send(a.id, fitted);
      const notes = [...r.results.map((x) => x.note).filter(Boolean), ...gone];
      const tables = fitted.map((o, i) => (/^(table|row|col)\./.test(o.op) || o.item?.kind === "table" || b.items[o.id]?.kind === "table" ? r.results[i].id : null)).filter(Boolean);
      if (tables.length) notes.push(...unfit((await load(aid, { write: false })).b, tables));
      return lines({ rev: r.rev, results: r.results.map(({ note: _note, ...x }) => x), ...(notes.length ? { notes } : {}), url: artifactLink(a.id) });
    },
  };

  // The clock everyone on the board sees. It is no part of the board: no version and no undo, so what it was is said.
  async function setTimer(a, { action, minutes, force }) {
    const path = `/api/artifacts/${enc(a.id)}/timer`, needs = ["add", "set"].includes(action);
    if (!["start", "pause", "reset", "add", "set"].includes(action)) throw new ToolError("timer needs action: start, pause, reset, add or set");
    if (needs ? !isNum(minutes) : minutes != null && action !== "start") throw new ToolError(needs ? `${action} takes minutes` : `${action} takes no minutes; add, set and start do`);
    const { timer: was } = await client.call("GET", path);
    const { timer } = await client.call("POST", path, { action, ...(minutes != null ? { ms: minutes * 60000 } : {}), ...(force ? { force: true } : {}), as: "agent", name: agent() || "Agent" });
    return { timer: timerSaid(timer), was: was.updatedAt ? timerSaid(was) : "never used", url: artifactLink(a.id) };
  }

  // Pages, for the page tools shared with designs.
  const pages = {
    async add(aid, name, parent) {
      const { a, b } = await load(aid);
      if (parent != null) pageFor(b, parent);
      const r = await send(a.id, [{ op: "page.add", page: { name, ...(parent != null ? { parent } : {}) } }]);
      const pid = r.results[0].id;
      return lines({ page: pid, name, ...(parent != null ? { parent } : {}), url: artifactLink(a.id, `#page-${enc(pid)}`), mention: `@${cleanName(name)} (page ${pid})` });
    },
    async move(aid, pid, at, parent) {
      const { a, b } = await load(aid);
      pageFor(b, pid);
      const ops = [];
      if (parent !== undefined) ops.push({ op: "page.update", id: pid, set: { parent: parent ?? null } });
      if (at != null) ops.push({ op: "page.move", id: pid, at });
      await send(a.id, ops);
      const { b: after } = await load(aid, { write: false });
      return lines({ page: pid, pages: pageList(after), url: artifactLink(a.id, `#page-${enc(pid)}`) });
    },
    async rename(aid, pid, name) {
      const { a, b } = await load(aid);
      pageFor(b, pid);
      await send(a.id, [{ op: "page.update", id: pid, set: { name } }]);
      return lines({ page: pid, name, url: artifactLink(a.id, `#page-${enc(pid)}`) });
    },
    async remove(aid, pid, force) {
      const { a, b } = await load(aid);
      pageFor(b, pid);
      const r = await send(a.id, [{ op: "page.remove", id: pid, ...(force ? { force: true } : {}) }]);
      const n = r.results[0].removed;
      return `Removed page ${pid}${n ? ` and the ${n} item${n === 1 ? "" : "s"} on it` : ""}.`;
    },
  };

  return { handlers, pages };
}
