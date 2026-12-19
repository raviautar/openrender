// OpenRender MCP tools for whiteboards: read a board, add items (laid out for you when they have no
// x, y), change them, remove them, connect them, and raw board ops. Every change goes to the server as one
// batch of board ops (viewer/board-ops.js), applied to the latest whiteboard.json, so what the user does in the
// browser meanwhile is kept, and the whole batch lands or none of it does.

import crypto from "node:crypto";
import { KINDS, SHAPES, SIDES, FILLS, INKS, ordered, pageOfItem, pageTree, normalize } from "../viewer/board-ops.js";
import { dict } from "../viewer/own.js";
import { describeRefs, storeRefs, mapItemWords, cleanName, DELETED } from "../viewer/page-refs.js";
import { boxOf, defaultSize, freeSpot, arrange, flow, sectionAt } from "../viewer/board-geom.js";
import { votesOn, itemName, byText } from "../viewer/votes.js";

const enc = encodeURIComponent;
// How many versions the artifact keeps (list_versions lists them).
async function versionCount(client, aid) { try { return (await client.call("GET", `/api/artifacts/${enc(aid)}/versions`)).length; } catch { return 0; } }
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const newId = () => "i" + [...crypto.randomBytes(10)].map((b) => B58[b % 58]).join("");
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const LAYOUTS = ["row", "column", "grid", "flow"];
const PAD = 40;           // inside a section, around what it holds
const GAP = 48;           // between items the tools place

const id = { type: "string", description: "The whiteboard's id, as list_artifacts or create_artifact gives it." };
const str = (description) => ({ type: "string", description });
const num = (description) => ({ type: "number", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const page = str("The page id (see get_whiteboard). Optional: the first page.");
const end = {
  description: "An item id, a ref from this same call, {item, side} (side: top, right, bottom or left) or a spot {x, y}.",
  anyOf: [{ type: "string" }, { type: "object" }],
};

const itemFields = dict({
  ref: str("Your own name for this item in this call, so connectors and section can point at it before it has an id."),
  kind: { type: "string", enum: KINDS, description: "sticky, text, shape, section, connector, stroke, sticker, image, table, video or pagecard (a card that opens a page: give target)." },
  target: str("A pagecard: the id of the page it opens. It shows a small picture of that page, its name and its parent."),
  type: { type: "string", enum: KINDS, description: "The same as kind (either one)." },
  rows: { type: "array", items: { type: "array", items: { type: "string" } }, description: "A table's rows, each a list of short cells: [[\"Name\", \"Score\"], [\"Ada\", \"12\"]]. The first row is bold (header: false for none). A table is 120 wide per column and 36 high per row unless w, h say otherwise." },
  header: { type: "boolean", description: "A table: false when the first row is not a header." },
  heat: { type: "array", items: { type: "number" }, description: "A table: the columns (from 0) that colour their numbers as a heat map." },
  fills: { type: "object", description: "A table: cell colours as {\"row,column\": fill}, rows and columns from 0." },
  list: { type: "string", enum: ["bullet", "number"], description: "A sticky's, shape's or text's lines as a bulleted or numbered list." },
  link: str("A sticky's, shape's or text's link: the http(s), mailto: or tel: address it opens."),
  poster: str("A video's poster picture (assets/…)."),
  text: str("The words on a sticky, a shape or a text. Mention a page as @[Page name](page:<id>) (a chip) or link one as [Page name](page:<id>); a click opens the page. Table cells take the same."),
  title: str("A section's title."),
  x: num("Left, in board pixels. Leave x and y out to have the item placed for you."),
  y: num("Top, in board pixels."),
  w: num("Width. Stickies are 180 square by default, shapes 200 by 100, sections fit what they hold."),
  h: num("Height."),
  shape: { type: "string", enum: SHAPES, description: "A shape's outline: rect (default), ellipse, pill, diamond, hexagon, parallelogram, cylinder, queue, document, cloud or person." },
  fill: str(`A sticky's or shape's colour: ${Object.keys(FILLS).join(", ")}; shapes and sections also take transparent.`),
  color: str(`Text, line or ink colour: ${Object.keys(INKS).join(", ")}.`),
  size: num("Text size of a sticky or text in pixels (16 by default; 28 large, 48 title, 96 huge); a sticker's size."),
  textSize: num("Text size inside a shape."),
  bold: { type: "boolean" }, italic: { type: "boolean" }, underline: { type: "boolean" },
  align: { type: "string", enum: ["left", "center", "right"] },
  border: num("A shape's border width (0 for none)."),
  section: str("The section to put this item in: its id or a ref from this call. Items without x, y are laid out inside it."),
  from: end,
  to: end,
  label: str("A connector's label, written on its middle."),
  route: { type: "string", enum: ["elbow", "straight"], description: "A connector's route: elbow (default, right angles with rounded corners) or straight." },
  head: { type: "string", enum: ["end", "both", "none"], description: "Arrow heads: end (default), both or none." },
  dash: { type: "boolean", description: "A dashed connector." },
  name: str("A sticker's name: thumbs-up, thumbs-down, plus-one, heart, star, check, cross, question, warning, flag, fire, idea, rocket, clap, eyes, party, pin, target, clock, coffee, sparkle, smile, sad, me."),
  src: str("An image's or a video's file in the artifact (assets/…, written with write_file) or an http(s) address."),
  d: str("A stroke's SVG path, relative to its x, y."),
  tool: { type: "string", enum: ["pen", "marker", "highlighter"], description: "A stroke's pen." },
  width: num("A stroke's or connector's line width."),
  locked: { type: "boolean" },
});

export const BOARD_TOOLS = [
  {
    name: "get_whiteboard",
    description: "Read a whiteboard: its pages (each with its parent when it is a subpage) and, for one page, every item in front-to-back order with its id, kind, box (x, y, w, h), words, section and connections. A mention of a page reads @Page name (page <id>) and a link [Page name] (page <id>); a page card names its target. Where people voted with stickers, votes lists what they voted on, the most votes first. Read it before you change it: the user may have moved things.",
    inputSchema: obj({ id, page }, ["id"]),
  },
  {
    name: "add_items",
    description: "Add stickies, texts, shapes, sections, connectors, stickers, images, videos, tables or strokes to a whiteboard in one go. A table is {type: \"table\", rows: [[...], ...]}. Items without x, y are placed for you, right of (or under) what is on the page already, laid out as layout says; items with a section go inside it. A connector names its ends by item id or by the ref of an item in this same call. layout flow lays the items out left to right along the connectors of this call, for flow charts and processes. Everything lands at once and the user watches it appear.",
    inputSchema: obj({
      id, page,
      items: { type: "array", items: obj(itemFields, ["kind"]), description: "The items, in order." },
      layout: { type: "string", enum: LAYOUTS, description: "How to place items without x, y: row (default), column, grid or flow." },
    }, ["id", "items"]),
  },
  {
    name: "update_items",
    description: "Change items on a whiteboard: give each item's id and the fields to change; null removes a field. Moving a section moves what is in it. Locked items refuse changes other than unlocking.",
    inputSchema: obj({
      id,
      items: { type: "array", items: { type: "object", properties: { id: str("The item's id."), ...itemFields }, required: ["id"] }, description: "Each {id, ...fields}." },
    }, ["id", "items"]),
  },
  {
    name: "remove_items",
    description: "Remove items from a whiteboard. Connectors on a removed item go with it; what was in a removed section stays, outside it.",
    inputSchema: obj({ id, ids: { type: "array", items: { type: "string" }, description: "The item ids." } }, ["id", "ids"]),
  },
  {
    name: "connect",
    description: "Draw a connector from one item to another on a whiteboard. It leaves and enters at the sides that face each other unless you name them, and follows the items when they move.",
    inputSchema: obj({ id, from: end, to: end, label: itemFields.label, route: itemFields.route, head: itemFields.head, dash: itemFields.dash, color: itemFields.color }, ["id", "from", "to"]),
  },
  {
    name: "whiteboard_ops",
    description: "Low-level: apply board ops to a whiteboard in one atomic batch, for what the other tools don't cover. Ops: item.add {id?, item, at?}, item.update {id, set} (null removes a field), table.cells {id, cells: {\"row,column\": text}} (from 0; the other cells stay), item.remove {id}, page.add {page: {name, parent?}}, page.update {id, set} (set.parent nests it), page.remove {id, force?} (force also removes its items and subpages), page.move {id, at} (at: its place among its siblings), order.set {order}, group {ids, group?}, ungroup {ids | group}. If one op fails, none land.",
    inputSchema: obj({ id, ops: { type: "array", items: { type: "object" }, description: "The ops." } }, ["id", "ops"]),
  },
];

export function makeBoardTools({ client, artifactLink, agent, ToolError }) {
  const pretty = (v) => JSON.stringify(v, null, 2);

  async function load(aid, { write = true } = {}) {
    if (aid == null || aid === "") throw new ToolError("id is needed");
    const a = await client.call("GET", `/api/artifacts/${enc(aid)}`);
    if (a.type !== "whiteboard") throw new ToolError(`${aid} is a ${a.type}; this tool works on whiteboards`);
    if (write && a.readOnly) throw new ToolError(`${aid} is read-only; duplicate_artifact makes an editable copy`);
    const r = await client.call("GET", `/api/artifacts/${enc(aid)}/board`);
    return { a, b: normalize(r.board) };
  }
  const send = (aid, ops) => client.call("POST", `/api/artifacts/${enc(aid)}/board/ops`, { ops, client: "mcp", as: "agent", name: agent() || "Agent" });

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
  // `@Page name (page <id>)` and a link as `[Page name] (page <id>)`.
  function describe(b, k) {
    const nameOf = (pid) => b.pages.find((q) => q.id === pid)?.name ?? null;
    const it = mapItemWords(b.items[k], (s) => describeRefs(s, nameOf));
    const out = { id: k, kind: it.kind };
    if (it.kind === "connector") {
      Object.assign(out, { from: it.from, to: it.to });
      for (const f of ["label", "route", "head", "dash", "color"]) if (it[f] != null) out[f] = it[f];
    } else {
      const bx = boxOf(it, k);
      Object.assign(out, { x: Math.round(bx.x), y: Math.round(bx.y), w: Math.round(bx.w), h: Math.round(bx.h) });
      for (const f of ["shape", "text", "title", "fill", "color", "size", "textSize", "bold", "italic", "underline", "align", "border", "name", "src", "poster", "tool", "author", "group", "locked", "list", "link", "rows", "header", "heat", "fills"]) {
        if (it[f] != null) out[f] = it[f];
      }
      if (it.parent) out.section = it.parent;
      if (it.kind === "stroke") out.d = it.d.length > 400 ? `${it.d.slice(0, 400)}…` : it.d;
      if (it.kind === "pagecard") { out.target = it.target; out.targetName = nameOf(it.target) ?? DELETED; }
    }
    return out;
  }

  // Fields an agent may give, as stored on an item.
  function fieldsOf(src) {
    const it = {};
    for (const [k, v] of Object.entries(src)) {
      if (["ref", "id", "section", "from", "to"].includes(k) || v === undefined) continue;
      if (!(k in itemFields)) throw new ToolError(`unknown field ${k}`);
      if (k === "type") { if (src.kind != null && src.kind !== v) throw new ToolError(`kind ${src.kind} and type ${v} differ`); it.kind = v; continue; }
      it[k] = v;
    }
    return it;
  }

  // A connector end: an existing id, a ref from this call, {item, side} or {x, y}.
  function endOf(v, refs, b, what) {
    if (v == null) throw new ToolError(`a connector needs ${what}`);
    const resolve = (key) => {
      if (refs.has(key)) return refs.get(key);
      if (b.items[key]) return key;
      throw new ToolError(`${what}: no item or ref ${JSON.stringify(key)}`);
    };
    if (typeof v === "string") return { item: resolve(v) };
    if (typeof v === "object" && !Array.isArray(v)) {
      if (v.item != null) {
        if (v.side != null && !SIDES.includes(v.side)) throw new ToolError(`${what}: side is one of ${SIDES.join(", ")}`);
        return { item: resolve(String(v.item)), ...(v.side ? { side: v.side } : {}) };
      }
      if (isNum(v.x) && isNum(v.y)) return { x: Math.round(v.x), y: Math.round(v.y) };
    }
    throw new ToolError(`${what} is an item id, a ref, {item, side} or {x, y}`);
  }

  const sizeOf = (it) => {
    const s = defaultSize(it);
    return { w: it.w ?? s.w, h: it.h ?? s.h };
  };

  // What people voted on with stickers, the most votes first (viewer/votes.js).
  const votes = (b, pid) => {
    const list = votesOn(b, pid);
    return list.length ? { votes: list.map((v) => ({ id: v.id, what: itemName(mapItemWords(b.items[v.id], (s) => describeRefs(s, (q) => b.pages.find((p) => p.id === q)?.name ?? null))), votes: v.votes, against: v.against, stickers: byText(v) })) } : {};
  };

  const handlers = {
    async get_whiteboard({ id: aid, page: p }) {
      const { a, b } = await load(aid, { write: false });
      const pid = pageFor(b, p);
      const items = ordered(b).filter((k) => pageOfItem(b, b.items[k]) === pid).map((k) => describe(b, k));
      return pretty({
        id: a.id, title: a.title, url: artifactLink(a.id, `#page-${enc(pid)}`),
        versions: await versionCount(client, aid),
        pages: pageList(b),
        page: pid, items,
        ...votes(b, pid),
      });
    },

    async add_items({ id: aid, page: p, items, layout = "row" }) {
      if (!Array.isArray(items) || !items.length) throw new ToolError("items is a list of one or more items");
      if (!LAYOUTS.includes(layout)) throw new ToolError(`layout is one of ${LAYOUTS.join(", ")}`);
      const { a, b } = await load(aid);
      const pid = pageFor(b, p);
      const who = agent() || "Agent";

      // Ids for every item first, so refs resolve whatever their order.
      const refs = new Map();
      const list = items.map((src, i) => {
        if (!src || typeof src !== "object" || Array.isArray(src)) throw new ToolError(`item ${i + 1} is an object`);
        if (src.kind == null && src.type != null) src = { ...src, kind: src.type };
        if (!KINDS.includes(src.kind)) throw new ToolError(`item ${i + 1}: kind is one of ${KINDS.join(", ")}`);
        const nid = newId();
        if (src.ref != null) {
          if (refs.has(String(src.ref))) throw new ToolError(`ref ${JSON.stringify(src.ref)} is used twice`);
          refs.set(String(src.ref), nid);
        }
        return { src, id: nid, it: mapItemWords({ ...fieldsOf(src), page: pid }, (s) => storeRefs(s, b.pages)) };
      });
      const byId = new Map(list.map((e) => [e.id, e]));

      for (const e of list) {
        const { src, it } = e;
        if (it.kind === "connector") {
          it.from = endOf(src.from, refs, b, "from");
          it.to = endOf(src.to, refs, b, "to");
          continue;
        }
        if (!["section", "image", "video", "stroke", "table", "pagecard"].includes(it.kind)) it.author ??= who;
        if (it.kind === "table" && Array.isArray(it.rows)) it.rows = it.rows.map((r) => (Array.isArray(r) ? r.map((c) => (c == null ? "" : String(c))) : r));
        if (it.kind === "sticky") { it.fill ??= "yellow"; it.text ??= ""; }
        if (it.kind === "shape") { it.shape ??= "rect"; it.fill ??= "grey"; it.text ??= ""; }
        if (it.kind === "section") it.title ??= "";
        if (it.kind === "text") it.text ??= "";
        if (src.section != null) {
          const s = String(src.section);
          const sid = refs.get(s) ?? s;
          const sec = byId.get(sid)?.it ?? b.items[sid];
          if (!sec || sec.kind !== "section") throw new ToolError(`section ${JSON.stringify(src.section)} is not a section`);
          it.parent = sid;
        }
        if ((it.x == null) !== (it.y == null)) throw new ToolError(`${it.kind}: give both x and y, or neither`);
        if (["sticky", "shape", "image", "video", "table", "pagecard"].includes(it.kind)) { const s = sizeOf(it); it.w = s.w; it.h = s.h; }
      }

      const placed = (e) => isNum(e.it.x) && isNum(e.it.y);
      const ops = [];

      // Inside sections: unplaced items stand in a grid in their section, under what it holds already.
      const kids = new Map();
      for (const e of list) if (e.it.parent && e.it.kind !== "connector" && !placed(e)) {
        if (!kids.has(e.it.parent)) kids.set(e.it.parent, []);
        kids.get(e.it.parent).push(e);
      }
      const inner = new Map();      // section id -> {rel: [{e, x, y}], w, h}
      for (const [sid, group] of kids) {
        const sizes = group.map((e) => sizeOf(e.it));
        const pos = arrange(sizes, group.length <= 3 ? "row" : "grid", 32);
        const w = Math.max(...pos.map((q, i) => q.x + sizes[i].w)), h = Math.max(...pos.map((q, i) => q.y + sizes[i].h));
        inner.set(sid, { rel: group.map((e, i) => ({ e, ...pos[i] })), w, h });
      }
      // A new section fits what goes in it.
      for (const e of list) if (e.it.kind === "section" && inner.has(e.id)) {
        const n = inner.get(e.id);
        e.it.w = Math.max(e.it.w ?? 0, n.w + 2 * PAD);
        e.it.h = Math.max(e.it.h ?? 0, n.h + 2 * PAD);
      }

      // The rest: placed together, right of (or under) what the page holds, as layout says.
      const top = list.filter((e) => e.it.kind !== "connector" && !placed(e) && !e.it.parent);
      if (top.length) {
        const sizes = top.map((e) => sizeOf(e.it));
        let rel;
        if (layout === "flow") {
          const keys = new Set(top.map((e) => e.id));
          const edges = list.filter((e) => e.it.kind === "connector" && keys.has(e.it.from.item) && keys.has(e.it.to.item)).map((e) => [e.it.from.item, e.it.to.item]);
          // What the connectors join flows left to right; anything else stands in a row under it.
          const joined = new Set(edges.flat());
          const f = flow(top.map((e, i) => ({ key: e.id, ...sizes[i] })).filter((n) => joined.has(n.key)), edges);
          const fh = joined.size ? Math.max(...top.map((e, i) => (joined.has(e.id) ? f[e.id].y + sizes[i].h : 0))) + GAP * 2 : 0;
          const rest = top.map((e, i) => [e, i]).filter(([e]) => !joined.has(e.id));
          const row = arrange(rest.map(([, i]) => sizes[i]), "row", GAP);
          const under = new Map(rest.map(([e], j) => [e.id, { x: row[j].x, y: fh + row[j].y }]));
          rel = top.map((e) => f[e.id] ?? under.get(e.id));
        } else rel = arrange(sizes, layout, GAP);
        const W = Math.max(...rel.map((q, i) => q.x + sizes[i].w)), H = Math.max(...rel.map((q, i) => q.y + sizes[i].h));
        const spot = freeSpot(b, pid, W, H);
        top.forEach((e, i) => { e.it.x = Math.round(spot.x + rel[i].x); e.it.y = Math.round(spot.y + rel[i].y); });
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

      // Children of sections, now their sections have a place.
      for (const [sid, n] of inner) {
        const sec = byId.get(sid)?.it ?? b.items[sid];
        let x0 = sec.x + PAD, y0 = sec.y + PAD;
        if (!byId.has(sid)) {
          // An existing section: under what it holds already, and grown to fit.
          const held = Object.entries(b.items).filter(([, it]) => it.parent === sid && it.kind !== "connector").map(([k, it]) => boxOf(it, k));
          if (held.length) y0 = Math.max(...held.map((q) => q.y + q.h)) + 32;
          const sb = boxOf(sec, sid);
          const needW = x0 - sb.x + n.w + PAD, needH = y0 - sb.y + n.h + PAD;
          if (needW > sb.w || needH > sb.h) ops.push({ op: "item.update", id: sid, set: { w: Math.max(sb.w, Math.round(needW)), h: Math.max(sb.h, Math.round(needH)) } });
        }
        for (const r of n.rel) { r.e.it.x = Math.round(x0 + r.x); r.e.it.y = Math.round(y0 + r.y); }
      }

      // Items given a spot inside an existing section join it.
      for (const e of list) {
        if (e.it.kind === "connector" || e.it.parent || e.it.kind === "section" || e.src.section != null) continue;
        const sec = sectionAt(b, pid, boxOf(e.it, e.id));
        if (sec) e.it.parent = sec;
      }

      for (const e of list) if (e.it.kind === "section") { const s = sizeOf(e.it); e.it.w = s.w; e.it.h = s.h; }
      const rank = (e) => (e.it.kind === "section" ? 0 : e.it.kind === "connector" ? 2 : 1);
      const sorted = [...list].sort((x, y) => rank(x) - rank(y));
      ops.unshift(...sorted.map((e) => ({ op: "item.add", id: e.id, item: e.it })));
      await send(a.id, ops);
      const out = list.map((e) => {
        const r = { id: e.id, kind: e.it.kind };
        if (e.src.ref != null) r.ref = e.src.ref;
        if (e.it.kind !== "connector") { const bx = boxOf(e.it, e.id); Object.assign(r, { x: bx.x, y: bx.y, w: Math.round(bx.w), h: Math.round(bx.h) }); }
        if (e.it.parent) r.section = e.it.parent;
        return r;
      });
      return pretty({ added: out, url: artifactLink(a.id, `#page-${enc(pid)}`) });
    },

    async update_items({ id: aid, items }) {
      if (!Array.isArray(items) || !items.length) throw new ToolError("items is a list of {id, ...fields}");
      const { a, b } = await load(aid);
      const ops = [];
      const moved = new Set();
      for (const src of items) {
        if (!src || typeof src.id !== "string") throw new ToolError("each item needs its id");
        const it = b.items[src.id];
        if (!it) throw new ToolError(`no item ${JSON.stringify(src.id)}`);
        const set = {};
        for (const [k, v] of Object.entries(src)) {
          if (k === "id" || k === "ref" || k === "kind") continue;
          if (k === "section") { set.parent = v == null ? null : v; continue; }
          if (k === "from" || k === "to") { set[k] = endOf(v, new Map(), b, k); continue; }
          if (!(k in itemFields)) throw new ToolError(`unknown field ${k}`);
          set[k] = k === "text" && typeof v === "string" ? storeRefs(v, b.pages) : k === "rows" && Array.isArray(v) ? mapItemWords({ rows: v }, (s) => storeRefs(s, b.pages)).rows : v;
        }
        if (!Object.keys(set).length) throw new ToolError(`nothing to change on ${src.id}`);
        ops.push({ op: "item.update", id: src.id, set });
        // A section that moves takes what it holds along.
        if (it.kind === "section" && (isNum(set.x) || isNum(set.y))) {
          const dx = (isNum(set.x) ? set.x : it.x) - it.x, dy = (isNum(set.y) ? set.y : it.y) - it.y;
          const inside = new Set([src.id]);
          let grew = true;
          while (grew) {
            grew = false;
            for (const [k, c] of Object.entries(b.items)) if (c.parent && inside.has(c.parent) && !inside.has(k)) { inside.add(k); grew = true; }
          }
          inside.delete(src.id);
          for (const k of inside) {
            if (moved.has(k) || items.some((q) => q.id === k && (q.x != null || q.y != null))) continue;
            const c = b.items[k];
            if (c.locked || !isNum(c.x)) continue;
            moved.add(k);
            ops.push({ op: "item.update", id: k, set: { x: Math.round(c.x + dx), y: Math.round(c.y + dy) } });
          }
        }
      }
      await send(a.id, ops);
      return pretty({ updated: items.map((q) => q.id), ...(moved.size ? { movedWithSection: [...moved] } : {}), url: artifactLink(a.id) });
    },

    async remove_items({ id: aid, ids }) {
      if (!Array.isArray(ids) || !ids.length) throw new ToolError("ids is a list of item ids");
      const { a, b } = await load(aid);
      for (const k of ids) if (!b.items[k]) throw new ToolError(`no item ${JSON.stringify(k)}`);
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
      const fromItem = b.items[it.from.item] ?? b.items[it.to.item];
      if (fromItem) it.page = pageOfItem(b, fromItem);
      for (const [k, v] of Object.entries(rest)) if (v != null) it[k] = v;
      const nid = newId();
      await send(a.id, [{ op: "item.add", id: nid, item: it }]);
      return pretty({ connector: nid, from: it.from, to: it.to, url: artifactLink(a.id, `#item-${enc(nid)}`) });
    },

    async whiteboard_ops({ id: aid, ops }) {
      if (!Array.isArray(ops) || !ops.length) throw new ToolError("ops is a list of board ops");
      const { a } = await load(aid);
      const r = await send(a.id, ops);
      return pretty({ rev: r.rev, results: r.results, url: artifactLink(a.id) });
    },
  };

  // Pages, for the page tools shared with designs.
  const pages = {
    async add(aid, name, parent) {
      const { a, b } = await load(aid);
      if (parent != null) pageFor(b, parent);
      const r = await send(a.id, [{ op: "page.add", page: { name, ...(parent != null ? { parent } : {}) } }]);
      const pid = r.results[0].id;
      return pretty({ page: pid, name, ...(parent != null ? { parent } : {}), url: artifactLink(a.id, `#page-${enc(pid)}`), mention: `@[${cleanName(name)}](page:${pid})` });
    },
    async move(aid, pid, at, parent) {
      const { a, b } = await load(aid);
      pageFor(b, pid);
      const ops = [];
      if (parent !== undefined) ops.push({ op: "page.update", id: pid, set: { parent: parent ?? null } });
      if (at != null) ops.push({ op: "page.move", id: pid, at });
      await send(a.id, ops);
      const { b: after } = await load(aid, { write: false });
      return pretty({ page: pid, pages: pageList(after), url: artifactLink(a.id, `#page-${enc(pid)}`) });
    },
    async rename(aid, pid, name) {
      const { a, b } = await load(aid);
      pageFor(b, pid);
      await send(a.id, [{ op: "page.update", id: pid, set: { name } }]);
      return pretty({ page: pid, name, url: artifactLink(a.id, `#page-${enc(pid)}`) });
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
