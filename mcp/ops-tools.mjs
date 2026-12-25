// OpenRender MCP tools that take a list of operations in one go, all or none, as whiteboard_ops does: design_ops over
// POST canvas/ops (viewer/canvas-ops.js) and deck_ops over POST deck/ops (viewer/deck-ops.js). For what has no tool of its
// own: many things at once, locks, groups, stacking, a value taken off, an empty slide's layout, sections.
//
// They are no way round the tools that do have one. What replaces or removes a board's or a slide's file, or a slide's
// notes, goes by what was last read (seen.mjs), as in update_board, write_slide, update_slide and the removals. What is locked
// isn't touched before an op unlocks it. Each op is checked here first, on the design or deck as it will be by then, so a
// refusal comes before anything is sent and says what that op takes; the server checks them all again.

import { randomId, applyInPlace, pageOfItem, OpError, BLANK_BOARD } from "../viewer/canvas-ops.js";
import { applyDeckOps, liftAside } from "../viewer/deck-ops.js";
import { contentHash } from "../lib/base.mjs";
import { isStale, staleText, unreadText } from "./seen.mjs";
import { noteSet, newNote, checkNote, ends, kindOf, changeSet, NOTE_KINDS } from "./notes.mjs";
import { boardIn, pageIn, pick, listed } from "./parts.mjs";
import { say } from "./say.mjs";
import { applyEdits, outerOf, countElements, ChangeError } from "../viewer/board-source.js";
import { pick as pickPart, describe, findSame, sameEdits, placeOf, placeIn, labelOf } from "../viewer/same-part.js";

// What a board.same changes in place, as the page's own edits do (viewer/board-source.js applyChange).
const SAME_SET = ["style", "attrs", "text", "css"];
const inputSchema = { type: "object", properties: { id: { type: "string" }, ops: { type: "array", items: { type: "object" } } }, required: ["id", "ops"], additionalProperties: false };

export const OPS_TOOLS = [
  {
    name: "design_ops",
    description: "Design ops, one batch, all or none: board.add {name, html?, w, h, x?, y?, page?} or {name, copy_of}, board.update {file, set: {x, y, w, h, title, page}}, board.html {file, html}, board.same {file, find, html|set}, board.remove {file}, note.add {note: {kind: sticky|title|arrow|line|rect|oval|pen|image, x, y, text?, fill?}}, note.update {id, set}, note.remove {id}, page.add {page: {name}}, page.update|move, group|ungroup {ids}, order.set {ids, to: front|back}. null in set takes a field off.",
    inputSchema,
  },
  {
    name: "deck_ops",
    description: "Deck ops in one batch, all or none: slide.html {slide, html}, slide.update {slide, notes?, skip?, transition?, section?}, slide.layout {slide, layout}, slide.move {slide, after|to}, slide.remove {slide} (if asked, or yours), section.add {name, slides?}, section.update|remove {id}, deck.update {size?: 4:3, background?, theme_css?}. slide: id or number.",
    inputSchema,
  },
];

// Where a board's base goes, said when a board.html is refused for want of one.
const ON_OP = "The base goes on the op: board.html {file, html, base}, board.remove {file, base}.";

// op -> [what it takes as it is said, the keys it needs, the others]
const DESIGN = {
  "board.add": ["{name, html?, w, h, x?, y?, title?, page?, interactive?, radius?}, or {name, copy_of, from?} for a copy", [], ["name", "file", "html", "w", "h", "x", "y", "title", "page", "interactive", "radius", "copy_of", "from"]],
  "board.update": ["{file, set: {x, y, w, h, title, page, interactive, radius, group, locked}}", ["file", "set"]],
  "board.html": ["{file, html, base?}", ["file", "html"], ["base"]],
  "board.remove": ["{file, base?}", ["file"], ["base"]],
  "board.same": ["{file: the board it is on, find: a selector such as header, nav.tabs or button.primary, text?: its words when find gives more than one; html: one element, in its place on every board where it stands (each keeps its own words where they differ; keep: false: its words as given, each board's own links still its own) or set: {style, attrs}; put?: true also puts html on boards without it, where it stands; page? or boards?: only those; base?: with html, from your read of that board}", ["file"], ["find", "text", "path", "html", "set", "put", "boards", "page", "keep", "base"]],
  "note.add": ["{note: {kind: sticky, title, arrow, line, rect, oval, pen or image; x, y; and by kind text, w, h, fill, color, size, maxW (where a title wraps), x2, y2, from, to (\"b:<board>\" or \"n:<note id>\"), d, src (assets/<name>), bold, italic, behind (true: a rect, oval or image behind the artboards)}}", ["note"], ["id"]],
  "note.update": ["{id, set: {x, y, text, w, h, fill, color, size... as in note.add, group, locked}}", ["id", "set"]],
  "note.remove": ["{id}", ["id"]],
  "page.add": ["{page: {name, id?}, at?}", ["page"], ["at"]],
  "page.update": ["{id, set: {name}}", ["id", "set"]],
  "page.move": ["{id, at: its place, from 0}", ["id", "at"]],
  group: ["{ids: two or more boards and notes}", ["ids"]],
  ungroup: ["{ids}", ["ids"]],
  "order.set": ["{ids, to: \"front\" or \"back\"}, or {order: boards, noteOrder: notes}, bottom to top", [], ["ids", "to", "order", "noteOrder"]],
};
const DECK = {
  "slide.update": ["{slide, notes?, notes_base?, skip?, transition?, section?}", ["slide"], ["notes", "notes_base", "skip", "transition", "section"]],
  "slide.html": ["{slide, html, base?}", ["slide", "html"], ["base"]],
  "slide.layout": ["{slide, layout}", ["slide", "layout"]],
  "slide.remove": ["{slide, base?}", ["slide"], ["base"]],
  "slide.move": ["{slide, after: a slide, 0 for first} or {slide, to: a number from 1}", ["slide"], ["after", "to"]],
  "section.add": ["{name, slides?: [slides]}", ["name"], ["slides"]],
  "section.update": ["{id, name}", ["id", "name"]],
  "section.remove": ["{id}", ["id"]],
  "deck.update": ["{size?: 16:9, 4:3 or like 1728x1080, background?: a CSS colour, theme_css?: like :root { --ink: #1b2a3a }, what it names changes and the rest of the theme stays}", [], ["size", "background", "theme_css"]],
};
const OTHER = { "page.remove": "remove_page", "slide.add": "add_slide" };
// Other names for an op's own, by the kind of thing it is about.
const ALSO = { board: { name: "file", board: "file", is_interactive: "interactive" }, note: { note: "id" }, page: { page: "id" }, slide: { id: "slide" }, section: { section: "id" } };
// What a note takes here beside add_note's fields; ink is the colour of a label's words.
const also = (kind) => ["group", "locked", ...(kind === "rect" || kind === "oval" ? ["ink", "behind"] : kind === "image" ? ["behind"] : [])];
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
// The boards board.same changed on text this connection hadn't read, until it reads or writes them whole.
const blind = (seen) => (seen.sameBlind ??= new Set());

// Goes through a list of ops: each(op, fail) for every one, after its name and keys are checked. fail(message) throws with
// the op's number, and what it takes when that helps.
async function walk(list, all, tool, ToolError, each) {
  if (!Array.isArray(list) || !list.length) throw new ToolError(`ops is a list with at least one op; ${tool} has ${Object.keys(all).join(", ")}`);
  for (const [i, given] of list.entries()) {
    const name = given?.op, takes = Object.hasOwn(all, String(name)) ? all[name] : null;
    const fail = (m, more = true) => { throw new ToolError(`Nothing was done: op ${i + 1} (${name ?? "?"}): ${m}${more && takes ? `. ${name} takes ${takes[0]}` : ""}`); };
    if (!takes) fail(Object.hasOwn(OTHER, String(name)) ? `${OTHER[name]} does that` : `unknown op; the ops are ${Object.keys(all).join(", ")}`);
    const op = {}, also = ALSO[name.split(".")[0]] || {}, knows = [...takes[1], ...(takes[2] || [])];
    for (const [k, v] of Object.entries(given)) {
      if (k === "op" || v === undefined) continue;
      const to = knows.includes(k) ? k : knows.includes(also[k]) && given[also[k]] === undefined ? also[k] : fail(`it has no ${k}`);
      op[to] = v;
    }
    const need = takes[1].filter((k) => op[k] == null);
    if (need.length) fail(`${need.join(", ")} ${need.length === 1 ? "is" : "are"} needed`);
    await each(op, name, fail, i);
  }
}
// A server's refusal names an op by its place in what was sent: the one the agent gave, then.
const ownNumber = (message, from) => message.replace(/^op (\d+) /, (all, n) => (from[n - 1] == null ? all : `op ${from[n - 1] + 1} `));

// The words of a design's notes as this connection last read or wrote them (get_canvas, design_ops), by note.
const canvasWords = (seen, aid) => {
  const all = (seen.canvasWords ??= new Map());
  if (!all.has(aid)) { all.set(aid, new Map()); if (all.size > 200) all.delete(all.keys().next().value); }
  return all.get(aid);
};
export function noteCanvasWords(seen, aid, notes) {
  const m = canvasWords(seen, aid);
  for (const [id, n] of Object.entries(notes || {})) if (n) m.set(id, { text: n.text, label: n.label });
}

// A screen put up by its name before it is drawn (board.add without html), so the user sees the plan of a design at once:
// its title and "Not drawn yet" on a plain ground. ready: the title is markup already (read back by isComing).
function comingHtml({ title, w, h }, ready = false) {
  const fs = Math.round(Math.min(56, Math.max(14, Math.min(w, h) * 0.055))), t = ready ? title : String(title).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<div data-coming="${w} ${h}" style="box-sizing:border-box;min-height:${h}px;padding:${fs}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${Math.round(fs * 0.4)}px;text-align:center;font:${fs}px/1.25 system-ui,sans-serif;color:#33373d;background:#f3f4f4"><b style="font-weight:600">${t}</b><span style="font-size:${Math.max(12, Math.round(fs * 0.6))}px;color:#62676f">Not drawn yet</span></div>`;
}
// Whether a board's file is still just that: nobody has drawn or typed in it.
function isComing(text, boardHtml) {
  const m = /<div data-coming="([\d.]+) ([\d.]+)"[^>]*><b[^>]*>([^<]*)<\/b>/.exec(text), w = Number(m?.[1]), h = Number(m?.[2]);
  return !!m && text === boardHtml(comingHtml({ title: m[3], w, h }, true), w, h);
}

// local: an OpenRender on this computer, whose server knows what each agent (by its name, over its chats and connections)
// was shown and wrote (lib/unseen.mjs): a board this connection never read goes there to be asked about, so the agent's
// own boards from an earlier connection are its own. The hosted site's requests each stand alone: refused here.
export function makeOpsTools({ ToolError, seen, artifactLink, canvas, deck, who = async () => ({ own: false, by: null }), local = false }) {
  const { loadCanvas, ops: sendCanvas, readBytes, boardHtml, boards: made } = canvas;

  const readWords = (aid) => canvasWords(seen, aid);
  // (a read since prints a base, which the write then carries: only a write with none is held back)
  const blindSame = (aid, path) => blind(seen).has(`${aid}\0${path}`) && seen.get(aid, path) == null;
  // A screen named "Wrong code" is the file Wrong-code.dc.html: what the same batch says of it (a link to it, an arrow's
  // end, an op on it) goes to that file too.
  function toFiles(list) {
    if (!Array.isArray(list)) return list;
    const files = [];
    for (const o of list) {
      const name = o?.op === "board.add" ? o.name ?? o.file : null;
      if (typeof name !== "string") continue;
      const was = made.title(name);
      try { const is = made.title(made.file(was)); if (is !== was) files.push([was, is]); } catch {}      // the op itself says what is wrong
    }
    if (!files.length) return list;
    files.sort((a, b) => b[0].length - a[0].length);
    // (each ".dc.html" looked up by the names that can end there, longest first: not every name over every string)
    const by = new Map(), named = new Map(files);
    for (const [was, is] of files) for (const k of [was, encodeURI(was)]) if (!by.has(k)) by.set(k, is);
    const sizes = [...new Set([...by.keys()].map((k) => k.length))].sort((a, b) => b - a);
    const inText = (s) => {
      if (!s.includes(".dc.html")) return s;
      let out = "", from = 0;
      for (let i = s.indexOf(".dc.html"); i >= 0; i = s.indexOf(".dc.html", i + 8))
        for (const n of sizes) { const to = n <= i - from && by.get(s.slice(i - n, i)); if (to) { out += s.slice(from, i - n) + to; from = i; break; } }
      return out + s.slice(from);
    };
    const swap = (v, key) => {
      if (Array.isArray(v)) return v.map((x) => swap(x, key));
      if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x, k)]));
      if (typeof v !== "string" || ["op", "name", "title", "text"].includes(key)) return v;
      const [, pre = "", bare, ext = ""] = /^(b:)?([\s\S]*?)(\.dc\.html)?$/i.exec(v), to = named.has(bare) && [bare, named.get(bare)];
      return to && ["file", "from", "to", "ids", "copy_of"].includes(key) ? pre + to[1] + ext : inText(v);
    };
    return list.map((o) => swap(o));
  }
  // An arrow or a line stuck to a board or a note the same batch adds after it goes after them, as if sent so.
  function endsLast(list) {
    if (!Array.isArray(list)) return list;
    const at = new Map();
    list.forEach((o, i) => {
      if (o?.op === "board.add") for (const n of [o.file, o.name]) if (typeof n === "string") { at.set(`b:${n}`, i); at.set(`b:${n.replace(/\.dc\.html$/i, "")}`, i); at.set(`b:${n.replace(/\.dc\.html$/i, "")}.dc.html`, i); }
      if (o?.op === "note.add") for (const n of [o.id, o.note?.id]) if (typeof n === "string") at.set(`n:${n}`, i);
    });
    const late = (o, i) => { const s = o?.op === "note.add" ? o.note : o?.op === "note.update" ? o.set : null; return !!s && typeof s === "object" && ["from", "to"].some((k) => typeof s[k] === "string" && (at.get(s[k]) ?? -1) > i); };
    const now = [], after = [];
    list.forEach((o, i) => (late(o, i) ? after : now).push(o));
    return after.length ? [...now, ...after] : list;
  }
  async function design_ops({ id: aid, ops: given }) {
    const list = endsLast(toFiles(given));
    const { c, a, dir } = await loadCanvas(aid), ctx = { files: { write: new Map(), remove: new Set() }, defaultPage: c.launch?.page };
    const was = structuredClone(c), sent = [], from = [], added = [], pages = [], groups = [], htmls = new Map(), newBoards = [], coming = [], said = [], same = [];
    // board -> the hash of the text board.same changed: written on the newest text, not from what the agent read
    const sameOnly = new Map();
    // A board or a note of a group given a new x or y: the rest of its group goes along, as on the page (moved: by group,
    // the first such move; placed: what the batch put somewhere itself, which stays where it was put).
    const moved = new Map(), placed = new Set();
    // One sent to another page takes its group to that page, as Move to page does on the page.
    const placing = (what, key, item, set, i) => {
      const page = set.page != null && set.page !== pageOfItem(c, item) ? set.page : null;
      if (!("x" in set || "y" in set || page)) return;
      placed.add(`${what}:${key}`);
      const dx = (set.x ?? item.x) - item.x, dy = (set.y ?? item.y) - item.y;
      if (item.group && !("group" in set) && (dx || dy || page) && !moved.has(item.group)) moved.set(item.group, { dx, dy, page, i });
    };
    await walk(list, DESIGN, "design_ops", ToolError, async (op, name, fail, i) => {
      const put = (o) => { let r; try { r = applyInPlace(c, o, ctx); } catch (e) { if (e instanceof OpError) fail(e.message.replace(/^op 1 \([^)]*\): /, "")); throw e; } sent.push(o); from.push(i); return r; };
      const note = (nid) => (typeof nid === "string" && Object.hasOwn(c.notes, nid) ? c.notes[nid] : fail(`no note ${JSON.stringify(nid)}; get_canvas shows them`, false));
      const board = (file) => boardIn(c, file, (m) => fail(m, false));
      const free = (item, what, key) => { if (item.locked) fail(`${what} ${key} is locked. Only when the user asks, unlock it with an op before this one: {"op": "${what}.update", "${what === "board" ? "file" : "id"}": "${key}", "set": {"locked": false}}`, false); };
      // Unlocked in the same op: first that, then the rest.
      const update = (o, item, what, key) => {
        if (item.locked && !("locked" in o.set && o.set.locked !== true)) { if (Object.keys(o.set).some((k) => k !== "locked")) free(item, what, key); }
        else if (item.locked) { put({ ...o, set: { locked: null } }); o.set = Object.fromEntries(Object.entries(o.set).filter(([k]) => k !== "locked")); if (!Object.keys(o.set).length) return; }
        put(o);
      };
      // A board or a note, by the name it has here or as an arrow's end names it: {what, key, item}.
      const thing = (ref) => {
        const s = String(ref), bare = s.replace(/^[nb]:/, "");
        if (!s.startsWith("b:") && Object.hasOwn(c.notes, bare)) return { what: "note", key: bare, item: c.notes[bare] };
        if (s.startsWith("n:")) fail(`no note ${bare}`, false);
        const file = board(bare);
        return { what: "board", key: file, item: c.boards[file] };
      };
      const things = (ids, least) => { if (!Array.isArray(ids) || ids.length < least) fail(`ids lists ${least > 1 ? "two or more" : "one or more"} boards and notes`); return ids.map(thing); };
      const setOn = ({ what, key }, set) => put(what === "board" ? { op: "board.update", file: key, set } : { op: "note.update", id: key, set });
      if (op.set !== undefined && (!isObj(op.set) || !Object.keys(op.set).length)) fail("set is an object with the fields to change");
      switch (name) {
        case "board.add": {
          // As add_board: a new file next to the page's last board, or a copy of one.
          const as = (f) => { try { return f(); } catch (e) { if (e instanceof ToolError) fail(e.message, false); throw e; } };
          const file = as(() => made.file(op.name ?? op.file)), isCopy = op.copy_of != null || op.from != null;
          if (isCopy ? op.html != null : op.html != null && (typeof op.html !== "string" || !op.html.trim())) fail(isCopy ? "copy_of copies a board as it is: leave html out, and change the copy after with board.html" : "html is the board's markup; or give copy_of, a board to copy");
          for (const k of ["w", "h"]) if (!(isCopy && op[k] == null) && !(typeof op[k] === "number" && op[k] > 0)) fail(`${k} is needed: a number of pixels`);
          const same = Object.keys(c.boards).find((f) => f.toLowerCase() === file.toLowerCase());
          if (same) fail(`board ${same} is already there: board.update or board.html changes it, or give yours another name`, false);
          // A file that is there but on no canvas (drafted, then written with write_file): without html the board takes it as it is.
          const there = (await readBytes(a.id, dir + file))?.toString("utf8") || null;
          if (there && (isCopy || op.html != null)) fail(`${dir + file} is already there, though not on the canvas: leave html out and the board shows that file, or pick another name`, false);
          const copy = isCopy ? await made.copier.board(a.id, op.copy_of, op.from, { a, c, dir }) : null;
          const page = op.page == null && copy?.entry.page ? copy.entry.page : op.page == null ? (c.pages.some((p) => p.id === c.launch?.page) ? c.launch.page : c.pages[0].id) : pageIn(c.pages, op.page, (m) => fail(m, false));
          const spot = made.spot(c, page), b = as(() => made.patch({ ...op, x: op.x ?? spot.x, y: op.y ?? spot.y }, { ...copy?.entry, page }));
          if (b.title == null) b.title = made.title(op.name ?? op.file);
          const html = copy ? await copy.html(file) : there ?? boardHtml(op.html ?? comingHtml(b), b.w, b.h);
          if (!copy && !there && op.html == null) coming.push(file);
          if (copy?.notes.length) said.push(...copy.notes);
          if (!html.includes("support.js")) said.push(`${file} does not load ./support.js, so <helmet> and links between boards will not work in it`);
          htmls.set(file, html);
          newBoards.push(file);
          return put({ op: name, file, entry: b, html });
        }
        case "board.update": {
          const file = board(op.file), set = {};
          for (const [given, v] of Object.entries(op.set)) {
            // get_canvas shows it as is_interactive.
            const k = given === "is_interactive" ? "interactive" : given;
            if (k !== given && op.set[k] !== undefined) fail(`${k} is there twice`);
            if (!["x", "y", "w", "h", "title", "page", "interactive", "radius", "group", "locked"].includes(k)) fail(k === "html" ? "html goes in an op of its own, board.html {file, html}; edit_file changes part of a board" : `a board has no ${k}`);
            if (v === null && ["x", "y", "w", "h", "page"].includes(k)) fail(`${k} can't be taken off a board`);
            set[k === "interactive" ? "is_interactive" : k] = k === "page" ? pageIn(c.pages, v, (m) => fail(m, false)) : k === "locked" && v === false ? null : v;
          }
          placing("board", file, c.boards[file], set, i);
          return update({ op: name, file, set }, c.boards[file], "board", file);
        }
        case "note.update": {
          const n = note(op.id), { kind, set: given } = changeSet(n, op.set, (m) => fail(m, false), also), set = ends(given, c, (m) => fail(m, false));
          if (set.page != null) set.page = pageIn(c.pages, set.page, (m) => fail(m, false));
          if (!Object.keys(set).length) fail("there is nothing to change in it");
          checkNote(kind, { ...n, ...set }, (m) => fail(m, false));
          placing("note", op.id, n, set, i);
          if (kind === "title1" && kindOf(n) !== "title1" && n.fill && n.fill !== "yellow" && n.fill !== "transparent") said.push(`${op.id} is a text now, and a text has no fill: its ${n.fill} went (undo_change brings it back)`);
          // The words get_canvas showed go along, so words the user wrote since are kept beside these, or the op is refused.
          const shown = readWords(aid).get(op.id), was = shown && Object.fromEntries(["text", "label"].filter((f) => typeof set[f] === "string" && typeof shown[f] === "string").map((f) => [f, shown[f]]));
          return update({ op: name, id: op.id, set, ...(was && Object.keys(was).length ? { was } : {}) }, n, "note", op.id);
        }
        case "note.add": {
          if (!isObj(op.note)) fail("note is an object");
          // its id given inside the note, as the canvas shows it: the op's id
          const { kind = "sticky", id: inner, ...given } = op.note;
          if (kind !== "title1" && !NOTE_KINDS.includes(kind)) fail(`kind is one of ${NOTE_KINDS.join(", ")}`, false);
          const n = ends(newNote(kind === "title" ? "title1" : kind, given, (m) => fail(m, false), also(kind)), c, (m) => fail(m, false));
          if (n.page != null) n.page = pageIn(c.pages, n.page, (m) => fail(m, false));
          n.page ??= c.pages.some((p) => p.id === c.launch?.page) ? c.launch.page : c.pages[0].id;
          const nid = put({ op: name, id: op.id ?? (typeof inner === "string" ? inner : null) ?? "n" + randomId(), note: n }).id;
          if (n.group) placed.add(`note:${nid}`);       // put into a group where it was asked: it stays there
          return added.push(nid);
        }
        case "note.remove": free(note(op.id), "note", op.id); return put({ op: name, id: op.id });
        case "board.remove": {
          const file = board(op.file), base = op.base ?? seen.get(a.id, dir + file);
          free(c.boards[file], "board", file);
          htmls.delete(file);
          return put({ op: name, file, ...(base != null ? { base } : {}) });
        }
        case "board.html": {
          const file = board(op.file), b = c.boards[file], path = dir + file;
          free(b, "board", file);
          if (typeof op.html !== "string" || !op.html.trim()) fail("html must be the board's markup");
          let base = op.base ?? seen.get(a.id, path);
          // board.same changed it on words the agent hasn't read: a whole board from what it knew before would take them away
          if (base == null && blindSame(a.id, path)) throw new ToolError(unreadText(`board ${file}`, `board.same changed it on its newest words, which you haven't read. Read it with read_file (path: ${JSON.stringify(path)})`, "design_ops", ON_OP));
          if (base == null) {
            const cur = await readBytes(a.id, path);
            const text = cur?.toString("utf8") ?? "", there = cur?.length && text !== BLANK_BOARD && !isComing(text, boardHtml);
            if (there && !local) throw new ToolError(unreadText(`board ${file}`, `Read it with read_file (path: ${JSON.stringify(path)})`, "design_ops", ON_OP));
            // on this computer, without a base: the server asks whether this agent was shown it or wrote it, in any chat
            base = there ? null : contentHash(cur ?? "");
          }
          const html = boardHtml(op.html, b.w, b.h);
          htmls.set(file, html);
          sameOnly.delete(file);
          return put({ op: name, file, html, ...(base != null ? { base } : {}) });
        }
        case "board.same": {
          // One piece on all the boards it stands on, found by what it is; each board's file changed only there, from
          // the file as it is now (its base), all in one change, so one Undo takes it back.
          const file = board(op.file);
          if ((op.html == null) === (op.set == null)) fail("give html, what goes in its place, or set: {style, attrs}; one of the two");
          if (op.html != null && (typeof op.html !== "string" || countElements(op.html) !== 1)) fail("html is one element, such as <header>...</header>");
          if (op.set != null && Object.keys(op.set).some((k) => !SAME_SET.includes(k))) fail(`set takes ${SAME_SET.join(", ")}`);
          if (op.put && op.html == null) fail("put goes with html: what goes on the boards without it");
          if (op.find == null && !Array.isArray(op.path)) fail("find is needed: a selector such as header");
          const read = async (f) => htmls.get(f) ?? (await readBytes(a.id, dir + f))?.toString("utf8") ?? "";
          const baseOf = async (f) => (htmls.has(f) ? sent.findLast((o) => o.op === "board.html" && o.file === f)?.base : contentHash((await readBytes(a.id, dir + f)) ?? ""));
          // The board it is picked from takes html as given: from the agent's own read of it, as board.html does, so his
          // newer words there are not written over. Without a read here it is refused on this computer too: the reads
          // board.same makes itself to find the piece would tell the server it was shown.
          let srcBase;
          if (op.html != null && !htmls.has(file)) {
            const path = dir + file;
            srcBase = op.base ?? seen.get(a.id, path);
            if (srcBase == null && blindSame(a.id, path)) throw new ToolError(unreadText(`board ${file}`, `board.same changed it on its newest words, which you haven't read. Read it with read_file (path: ${JSON.stringify(path)})`, "design_ops", ON_OP));
            if (srcBase == null) {
              const cur = await readBytes(a.id, path), text = cur?.toString("utf8") ?? "", there = cur?.length && text !== BLANK_BOARD && !isComing(text, boardHtml);
              if (there) throw new ToolError(unreadText(`board ${file}`, `Read it with read_file (path: ${JSON.stringify(path)})`, "design_ops", ON_OP));
              srcBase = contentHash(cur ?? "");
            }
          }
          const src = await read(file);
          let at;
          try { at = pickPart(src, op); } catch (e) { if (e instanceof ChangeError) fail(e.message); throw e; }
          if (!at.path) fail(`on board ${file}, ${at.why}`, false);
          const sig = describe(src, at.path), was = outerOf(src, at.path), place = op.put ? placeOf(src, at.path) : null, how = { html: op.html, set: op.set, keep: op.keep !== false, was };
          const onPage = op.page != null ? pageIn(c.pages, op.page, (m) => fail(m, false)) : null;
          const on = Array.isArray(op.boards) ? [...new Set([file, ...op.boards.map(board)])] : [file, ...Object.keys(c.boards).filter((f) => f !== file && (onPage == null || pageOfItem(c, c.boards[f]) === onPage))];
          const changed = [], left = [];
          free(c.boards[file], "board", file);
          for (const f of on) {
            if (c.boards[f].locked) { left.push(`${f}: locked`); continue; }
            const text = await read(f);
            let edits, what;
            if (f === file) edits = op.set ? [{ path: at.path, tag: sig.tag, ...op.set }] : [{ op: "replace", path: at.path, html: op.html }];
            else {
              const found = findSame(text, sig);
              if (found.path) {
                const r = sameEdits(text, found.path, how);
                if (r.why) { left.push(`${f}: ${r.why}; change it on its own if it should`); continue; }
                edits = r.edits; what = found.name;
                if (!edits.length) { left.push(`${f}: the same already`); continue; }
              }
              else if (place && found.why === "none like it") {
                const p = placeIn(text, place);
                if (p.why) { left.push(`${f}: none like it, and ${p.why}`); continue; }
                edits = [{ op: "insert", parent: p.parent, index: p.index, html: op.html }]; what = "put in";
              } else { left.push(`${f}: ${found.why}${found.names ? ` (${found.names.join(", ")}): give boards and a closer find` : ""}`); continue; }
            }
            let next;
            try { next = applyEdits(text, edits).text; } catch (e) { if (e instanceof ChangeError) { left.push(`${f}: ${e.message}`); continue; } throw e; }
            if (next === text) { left.push(`${f}: the same already`); continue; }
            const own = f === file && srcBase !== undefined, base = own ? srcBase : await baseOf(f);
            if (!htmls.has(f) && !own) sameOnly.set(f, base);
            if (own) sameOnly.delete(f);
            htmls.set(f, next);
            put({ op: "board.html", file: f, html: next, ...(base != null ? { base } : {}) });
            changed.push(what && what !== "put in" && f !== file ? f : what === "put in" ? `${f} (put in)` : f);
          }
          return same.push({ element: labelOf(src, at.path), changed, ...(left.length ? { left } : {}) });
        }
        case "page.add": {
          if (!isObj(op.page)) fail("page is an object");
          const strange = Object.keys(op.page).find((k) => !["name", "id"].includes(k));
          if (strange) fail(`a design's page has no ${strange}`);
          return pages.push(put({ op: name, page: { id: "pg" + randomId(6), ...op.page }, ...(op.at != null ? { at: op.at } : {}) }).id);
        }
        case "page.update": case "page.move": {
          const id = pageIn(c.pages, op.id, (m) => fail(m, false));
          if (name === "page.move") return put({ op: name, id, at: op.at });
          if (Object.keys(op.set).some((k) => k !== "name")) fail("a page has only a name to change");
          return put({ op: name, id, set: { name: op.set.name } });
        }
        case "group": {
          const on = things(op.ids, 2), group = "g" + randomId(8);
          for (const t of on) free(t.item, t.what, t.key);
          for (const t of on) setOn(t, { group });
          return groups.push(group);
        }
        case "ungroup": {
          // The whole group, as on the page: picking one of it picks them all.
          const of = new Set(things(op.ids, 1).map((t) => t.item.group).filter(Boolean));
          const on = [...Object.entries(c.boards).map(([key, item]) => ({ what: "board", key, item })), ...Object.entries(c.notes).map(([key, item]) => ({ what: "note", key, item }))].filter((t) => of.has(t.item.group));
          if (!on.length) fail("none of them is in a group", false);
          for (const t of on) free(t.item, t.what, t.key);
          for (const t of on) setOn(t, { group: null });
          return;
        }
        case "order.set": {
          const all = { board: [...new Set([...c.order.filter((f) => c.boards[f]), ...Object.keys(c.boards)])], note: [...new Set([...c.noteOrder.filter((k) => c.notes[k]), ...Object.keys(c.notes)])] };
          const out = { op: name };
          if (op.ids !== undefined || op.to !== undefined) {
            if (op.order !== undefined || op.noteOrder !== undefined || !["front", "back"].includes(op.to)) fail("give ids and to: \"front\" or \"back\"");
            const on = things(op.ids, 1);
            for (const t of on) free(t.item, t.what, t.key);
            for (const [what, key] of [["board", "order"], ["note", "noteOrder"]]) {
              const its = new Set(on.filter((t) => t.what === what).map((t) => t.key)), moved = all[what].filter((k) => its.has(k)), rest = all[what].filter((k) => !its.has(k));
              if (its.size) out[key] = op.to === "front" ? [...rest, ...moved] : [...moved, ...rest];
            }
          } else {
            for (const [key, find] of [["order", board], ["noteOrder", (k) => note(k) && k]]) if (op[key] !== undefined) out[key] = Array.isArray(op[key]) ? op[key].map(find) : fail(`${key} is a list`);
            if (!out.order && !out.noteOrder) fail("give ids and to");
          }
          return put(out);
        }
      }
    });
    for (const [g, { dx, dy, page, i }] of moved) {
      const along = [], stuck = [];
      for (const [what, all] of [["board", c.boards], ["note", c.notes]]) for (const [key, it] of Object.entries(all)) {
        if (it.group !== g || placed.has(`${what}:${key}`)) continue;
        if (it.locked) { stuck.push(key); continue; }
        const set = { x: it.x + dx, y: it.y + dy, ...(what === "note" && it.x2 != null ? { x2: it.x2 + dx, y2: it.y2 + dy } : {}), ...(page && pageOfItem(c, it) !== page ? { page } : {}) };
        const o = what === "board" ? { op: "board.update", file: key, set } : { op: "note.update", id: key, set };
        applyInPlace(c, o, ctx); sent.push(o); from.push(i); along.push(key);
      }
      if (along.length) said.push(`moved with its group${page ? `, to page ${JSON.stringify(c.pages.find((p) => p.id === page)?.name ?? page)}` : ""}: ${listed(along)}${stuck.length ? `; locked, so left where they were: ${listed(stuck)}` : ""}`);
    }
    // A line and what it is stuck to on different pages afterwards: that end lets go, as on the page.
    const away = (cv, n, end) => { const t = /^([nb]):(.+)$/.exec(n?.[end] || ""), it = t && (t[1] === "b" ? cv.boards : cv.notes)[t[2]]; return !!it && pageOfItem(cv, it) !== pageOfItem(cv, n); }, freed = [];
    for (const [nid, n] of Object.entries(c.notes)) {
      const set = Object.fromEntries(["from", "to"].filter((end) => away(c, n, end) && !away(was, was.notes[nid], end)).map((end) => [end, null]));
      if (Object.keys(set).length) { sent.push({ op: "note.update", id: nid, set }); freed.push(nid); }
    }
    try { await sendCanvas(a.id, sent); } catch (e) {
      if (isStale(e)) {
        const file = e.data?.file || /^(\S+) changed since/.exec(e.message)?.[1], how = `Read it with read_file (path: ${JSON.stringify(dir + file)})`;
        // A board somebody else changed since the read goes only when the user says it can still go (remove_board said so).
        if (sent.some((o) => o.op === "board.remove" && o.file === file)) { const w = await who(a.id, dir + file); throw new ToolError(`Nothing was removed: ${w.by ? `${w.by} changed board ${file}` : `board ${file} changed`} since you read it. ${how}, ${w.own ? "and if it can still go call design_ops again with the base that read prints" : "ask the user whether it can still go, and if so call design_ops again with the base that read prints"}.`); }
        throw new ToolError(staleText(`board ${file}`, how, "design_ops", ON_OP));
      }
      throw e instanceof ToolError ? new ToolError(`Nothing was done: ${ownNumber(e.message, from)}`) : e;
    }
    noteCanvasWords(seen, aid, c.notes);
    // What board.same alone changed is the agent's only where its last read was the text it changed; else the next write
    // of that board still needs a read.
    const bases = {};
    for (const [f, html] of htmls) {
      const path = dir + f, h = contentHash(html);
      if (!sameOnly.has(f)) { bases[f] = seen.wrote(a.id, path, h); continue; }
      seen.advance(a.id, path, sameOnly.get(f), h);
      if (seen.get(a.id, path) === h) { bases[f] = h; blind(seen).delete(`${a.id}\0${path}`); } else blind(seen).add(`${a.id}\0${path}`);
    }
    if (coming.length) said.push(`${listed(coming)} show${coming.length === 1 ? "s" : ""} only a name so far: board.html {file, html} draws ${coming.length === 1 ? "it" : "each"}`);
    return say({ done: list.length, ...(newBoards.length ? { boards: newBoards } : {}), ...(added.length ? { notes: added } : {}), ...(pages.length ? { pages } : {}), ...(groups.length ? { groups } : {}), ...(htmls.size ? { bases } : {}), ...(freed.length ? { note: `let go of what is on another page now: ${listed(freed)}` } : {}), ...(same.length ? { same } : {}), ...(said.length ? { said } : {}), url: artifactLink(a.id, newBoards.length ? `#artboard-${encodeURIComponent(newBoards[0])}` : "") });
  }

  async function deck_ops({ id: aid, ops: list }) {
    const { d } = await deck.deckOf(aid), sections = d.deck.sections.map((s) => ({ ...s })), sent = [], from = [], touched = { html: new Set(), notes: new Set(), sections: false };
    const gone = new Set();
    await walk(list, DECK, "deck_ops", ToolError, async (op, name, fail, i) => {
      const put = (o) => { sent.push(o); from.push(i); };
      const slide = (ref) => { const s = deck.find(d, ref); return gone.has(s.id) ? fail(`slide ${s.id} was removed by an op before it`, false) : s; };
      const section = (ref) => pick(ref, sections, "section", (m) => fail(`${m} section.add makes one`, false)).id;
      switch (name) {
        case "slide.update": {
          const s = slide(op.slide), o = { op: name, slide: s.id };
          if (Object.keys(op).length === 1) fail("give what to change");
          if (op.notes_base !== undefined && op.notes === undefined) fail("notes_base goes with notes");
          if (op.notes !== undefined) { Object.assign(o, { notes: op.notes ?? "", notesBase: deck.notesBase(aid, s, op.notes_base, "deck_ops") }); touched.notes.add(s.id); }
          if (op.skip !== undefined) o.skip = op.skip === null ? false : typeof op.skip === "boolean" ? op.skip : fail("skip is true or false");
          if (op.transition !== undefined) o.transition = op.transition;
          if (op.section !== undefined) {
            // A section named here that isn't there yet is made, in the same write.
            const known = op.section == null || op.section === "" || sections.some((x) => x.id === op.section || x.name.toLowerCase() === String(op.section).toLowerCase());
            if (!known && typeof op.section === "string") { const sid = `sec-${randomId(6)}`; sections.push({ id: sid, name: op.section }); touched.sections = true; put({ op: "section.add", id: sid, name: op.section, slides: [] }); }
            o.section = op.section == null || op.section === "" ? null : section(op.section);
          }
          return put(o);
        }
        case "slide.html": {
          const s = slide(op.slide);
          if (typeof op.html !== "string" || !op.html.trim()) fail("html is the slide's whole file, or markup for its body");
          const l = liftAside(op.html);
          if (l.notes) fail("speaker notes go in slide.update, not in an <aside>", false);
          put({ op: name, slide: s.id, html: await deck.withCharts(aid, d, l.html), base: await deck.slideBase(aid, d, s, op.base, "deck_ops") });
          return touched.html.add(s.id);
        }
        case "slide.layout": { const s = slide(op.slide); touched.html.add(s.id); return put({ op: name, slide: s.id, layout: op.layout }); }
        case "slide.remove": {
          const s = slide(op.slide), base = op.base ?? seen.get(aid, `project/${s.file}`);
          gone.add(s.id);
          return put({ op: name, slide: s.id, ...(base != null ? { base } : {}) });
        }
        case "slide.move": {
          const s = slide(op.slide);
          if ((op.after == null) === (op.to == null)) fail("give after or to");
          if (op.to != null && !(Number.isInteger(op.to) && op.to > 0)) fail("to is a number from 1");
          const after = op.after == null || String(op.after) === "0" ? null : slide(op.after);
          if (after?.id === s.id) fail("a slide can't go after itself", false);
          return put({ op: name, slide: s.id, ...(op.to != null ? { index: op.to - 1 } : after ? { after: after.id } : { index: 0 }) });
        }
        case "section.add": {
          if (typeof op.name !== "string" || !op.name.trim()) fail("name is the section's name");
          if (op.slides !== undefined && !Array.isArray(op.slides)) fail("slides is a list of slides");
          const id = `sec-${randomId(6)}`;
          sections.push({ id, name: op.name });
          touched.sections = true;
          return put({ op: name, id, name: op.name, slides: (op.slides || []).map((r) => slide(r).id) });
        }
        case "section.update": {
          if (typeof op.name !== "string") fail("name is the section's new name");
          const id = section(op.id);
          sections.find((x) => x.id === id).name = op.name;
          touched.sections = true;
          return put({ op: name, id, name: op.name });
        }
        case "section.remove": {
          const id = section(op.id);
          sections.splice(sections.findIndex((x) => x.id === id), 1);
          touched.sections = true;
          return put({ op: name, id });
        }
        case "deck.update": {
          if (op.size == null && op.background == null && op.theme_css == null) fail("give size, background or theme_css");
          if (op.theme_css != null) {
            if (typeof op.theme_css !== "string" || !/@import|\{[^{}]*\}/.test(op.theme_css)) fail('theme_css is CSS, like ":root { --ink: #1b2a3a; --accent: #c2410c }"');
            touched.theme = [touched.theme, op.theme_css].filter(Boolean).join("\n");
            if (op.background != null) touched.ground = false;
            if (op.size == null && op.background == null) return;
          }
          touched.deck = true;
          return put({ op: name, ...(op.size != null ? { size: op.size } : {}), ...(op.background != null ? { background: op.background } : {}) });
        }
      }
    });
    const refused = (e) => new ToolError(`Nothing was done: ${ownNumber(e.message, from).replace(/(the slide is not empty any more)$/, "$1: its words would be lost. Make a new slide with add_slide, or change its html")}`);
    let after;
    try { after = sent.length ? applyDeckOps(d.deck, sent).deck : d.deck; } catch (e) { throw e instanceof OpError ? refused(e) : e; }
    // A section whose last slide left it goes: the page shows none of it, and get_deck would go on listing it.
    const inIt = (dk) => new Set(dk.slides.map((s) => s.section).filter(Boolean)), had = inIt(d.deck), has = inIt(after);
    const emptied = [];
    for (const s of after.sections) if (had.has(s.id) && !has.has(s.id)) { sent.push({ op: "section.remove", id: s.id }); emptied.push(s.name || s.id); }
    let r = d;
    if (sent.length) try { r = await deck.ops(aid, sent); } catch (e) {
      if (isStale(e)) { const sid = e.data?.slide, notes = /notes changed/.test(e.message); throw new ToolError(staleText(sid ? `slide ${sid}${notes ? "'s notes" : ""}` : "a slide", `Read ${notes ? "them" : "it"} with get_deck (${notes ? "" : "html: true, "}slide: "${sid}")`, "deck_ops")); }
      throw e instanceof ToolError ? refused(e) : e;
    }
    const bases = {}, notes_bases = {};
    for (const s of r.deck.slides) {
      if (touched.html.has(s.id)) bases[s.id] = seen.wrote(aid, `project/${s.file}`, r.bases?.[s.file]);
      if (touched.notes.has(s.id)) notes_bases[s.id] = seen.wrote(aid, `notes/${s.id}`, contentHash(s.notes || ""));
    }
    let theme = null;
    if (touched.theme) try { theme = await deck.addTheme(aid, touched.theme, touched.ground !== false); } catch (e) { throw new ToolError(`${sent.length ? "All was done but theme_css" : "Nothing was done"}: ${e.message}`); }
    return say({ done: list.length, ...(emptied.length ? { sections_gone: `${emptied.map((n) => `“${n}”`).join(", ")} had no other slide, so ${emptied.length === 1 ? "it" : "they"} went` } : {}), ...(touched.deck ? { size: r.deck.size, background: r.deck.background } : {}), ...theme, ...(touched.sections ? { sections: r.deck.sections } : {}), ...(touched.html.size ? { bases } : {}), ...(touched.notes.size ? { notes_bases } : {}), url: artifactLink(aid) });
  }

  return { handlers: { design_ops, deck_ops } };
}
