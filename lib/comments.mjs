// OpenRender comments and chat: threads per artifact, which the agent reads (list_comments) and answers. No dependencies.
//
//   <data>/artifacts/<id>/comments.json       an artifact's threads
//   <data>/overlay/<name>/comments.json       a pulled canvas's threads (its own folder stays untouched)
//
// comments.json is {v: 1, threads: [thread]}, a thread:
//   {id, kind: "comment" | "chat", anchor, page, createdAt, resolved, resolvedAt, resolvedBy,
//    messages: [{id, author: {name, kind: "person" | "agent"}, text, at, editedAt?, undone?: {by, at} (an agent's word on a
//    change the person then undid),
//    tour?: {steps} (a guided tour of a sheet, an agent's: lib/sheet-tour.mjs)}]}
//   anchor  {board, x, y}  x, y from the board's top left, so the pin moves with the board; element: an element
//                          inside it, in words (Heading "Home"), when the comment was made on one; on a slide also
//                          words (the element's own) and ex, ey (the point from their top left): it follows them
//           {note, x, y}   from the note's x, y
//           {item, x, y}   from a whiteboard item's top left
//           {x, y}         on the canvas
//           Any of these four may carry w and h: a comment on an area, x, y its top left corner (a copy of OpenRender
//           from before areas shows a pin there). On a board also inside: what is in it, in words, as the page read it.
//           A board, note or item anchor also keeps cx, cy (where it was on the canvas) for when it is gone.
//           {tab, quote, before, after}   words in a doc: the tab, the words and a little text around them
//           (on a chart or a diagram: quote is its name, and art: {type, id?} says it is the block; on a picture,
//           quote is its description and art is {type: "image", src})
//           {el, area?}    a dashboard's part by its id (or "page"); with area, a rectangle of it in shares of its box
//           {sheet, cell}  a cell of a sheet: the sheet's id and the cell (B4); with to, the cells from it to there (B4:D9)
//           On a code render: {board: "preview", x, y} a point of its preview, {item: "L12 <the line>"} a line of its code,
//           with words: the ones picked in it, when it was made on them.
//           A chat message has no anchor and no page.
// Older threads may still carry queued, sentAt and deliveredAt, from when comments were sent to the agent;
// nothing reads them.
//
// removed: what an agent deleted of its own, for 30 days, so it can be brought back (restoreMessage):
//   {at, message, thread: the thread's id, index} or, when it was the thread's first, {at, message, whole: the thread}
// and of what anyone deleted from a doc only its marks, {at, gone, by, on, when} (lib/word-comments.mjs goneMark): a Word
// file that went out before still has it, and coming back would put it here again (goneOf).
//
// Every change calls emit({type: "comments", id, thread, change}).

import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { StoreError } from "./store.mjs";
import { readCodeFile } from "./code-files.mjs";
import { readMotionFile } from "./motion-files.mjs";
import { parseDoc, plainOf, TEXT_TYPES } from "../viewer/doc-md.js";
import { followSpan } from "../viewer/doc-compare.js";
import { followAnchor } from "../viewer/sheet-anchor.js";
import { parseAddr, addr } from "../viewer/sheet-formula.js";
import { locateSpan, anchorSpan, sectionOf, diffBlocks, plainsOf } from "../viewer/doc-edits.js";
import { insideCanvas, overOf, overNow } from "../viewer/comment-area.js";
import { insideBoard } from "../viewer/board-area.js";
import { noteBox } from "../viewer/notes.js";
import { writeAtomic, readToChange } from "./atomic.mjs";
import { goneMark, quoteOf } from "./word-comments.mjs";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const rid = (p, n = 10) => p + [...crypto.randomBytes(n)].map((b) => B58[b % 58]).join("");
const now = () => new Date().toISOString();
const MAX_TEXT = 20000;
// The time a doc's comments may take to follow one write of a tab (many comments on a big doc rewritten): no write holds
// the server longer.
export const FOLLOW_MS = 400;
const KEEP_MS = 30 * 86400000, KEEP = 50, GONE = 200;

// A range's corners follow its rows and columns as a cell does; one corner gone, it shrinks to the cells left (the
// rows or columns above or left of the gone ones), or to its first cell.
export function followRange(anchor, trail) {
  const top = followAnchor(anchor.to ? (({ to, ...rest }) => rest)(anchor) : anchor, trail);
  if (!anchor.to) return top;
  const far = followAnchor({ sheet: anchor.sheet, cell: anchor.to }, trail);
  if (top.gone) return { ...top };
  let to = far.gone ? null : far.cell;
  // its far corner went with rows or columns: the last ones before them that are left
  if (far.gone) {
    const b = parseAddr(anchor.to), g = far.gone;
    const r = g.rows ? b.r - g.rows.off - 1 : b.r, c = (g.cols || g.columns) ? b.c - (g.cols || g.columns).off - 1 : b.c;
    const back = r >= 0 && c >= 0 ? followAnchor({ sheet: anchor.sheet, cell: addr(r, c) }, trail) : null;
    if (back && !back.gone) to = back.cell;
  }
  if (!to) return top === anchor ? { sheet: anchor.sheet, cell: anchor.cell } : top;
  const a = parseAddr(top.cell), b = parseAddr(to);
  if (!a || !b || b.r < a.r || b.c < a.c || (a.r === b.r && a.c === b.c)) return { ...top };
  return top.cell === anchor.cell && to === anchor.to ? anchor : { ...top, to };
}

export const STATUSES = ["open", "resolved", "all"];

// Who spoke last in a thread: "person" or "agent". An agent's word last means it was answered.
const lastWord = (t) => t.messages[t.messages.length - 1]?.author?.kind || "person";
// A thread's status for the agent: resolved; asked (it waits for the user: the agent opened it, or its last words end in
// a question, and the user has said nothing since); answered (the user asked and the agent answered last); open (the
// user's words are the last). Kept in step with viewer/threads.js statusOf, which shows it to the person.
const asksQuestion = (text) => /\?[\s"'”’»)\]*_]*$/.test(String(text || ""));
export function stateOf(t) {
  if (t.resolved) return "resolved";
  const ms = t.messages || [], last = ms[ms.length - 1];
  if (last?.author?.kind !== "agent") return "open";
  return !ms.some((m) => m.author?.kind !== "agent") || asksQuestion(last.text) ? "asked" : "answered";
}

// A person's photo: an https address, else none.
export const photoOf = (v) => (typeof v === "string" && /^https:\/\/[^\s"'<>]{1,2000}$/.test(v.trim()) ? v.trim() : null);
const nameOf = (v) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 60);

// user: the person's name ("Ravi"), or {name, avatar} with their photo. On a server of one's own, OPENRENDER_USER and
// OPENRENDER_USER_AVATAR. setUser() renames them later: the hosted site, once a request says who's signed in.
export function openComments({ store, dataDir, emit = () => {}, user = { name: process.env.OPENRENDER_USER, avatar: process.env.OPENRENDER_USER_AVATAR }, sheetCell = null, sheetTour = null }) {
  const OVERLAY = path.join(dataDir, "overlay");
  const given = user && typeof user === "object" ? user : { name: user };
  const person = { name: nameOf(given.name) || "You", kind: "person" };
  let avatar = photoOf(given.avatar);
  function setUser({ name, avatar: photo } = {}) {
    if (nameOf(name)) person.name = nameOf(name);
    if (photo !== undefined) avatar = photoOf(photo);
  }
  const me = () => ({ ...person, ...(avatar ? { avatar } : {}) });

  function fileOf(id) {
    const a = store.get(id);
    return { a, file: a.readOnly ? path.join(OVERLAY, id, "comments.json") : path.join(store.artifactsDir, id, "comments.json") };
  }

  function load(id, { change = false } = {}) {
    const { a, file } = fileOf(id);
    let data = null;
    if (change) data = readToChange(file, null);
    else try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
    const threads = Array.isArray(data?.threads) ? data.threads.filter((t) => t && t.id && Array.isArray(t.messages)) : [];
    const lately = (Array.isArray(data?.removed) ? data.removed : []).filter((r) => Date.now() - Date.parse(r?.at) < KEEP_MS);
    const removed = [...lately.filter((r) => r.gone).slice(-GONE), ...lately.filter((r) => !r.gone).slice(-KEEP)];
    return { a, file, threads, removed };
  }

  // (removed goes with every write: without it, what an agent deleted is gone for good)
  function save(id, file, threads, a, removed) {
    if (!a.readOnly) store.noteWrite(id, "comments.json");
    writeAtomic(file, JSON.stringify({ v: 1, threads, ...(removed.length ? { removed } : {}) }, null, 2) + "\n");
  }

  // Read, change, write: synchronous, so nothing else on this server runs in between.
  function change(id, tid, fn, what) {
    const { a, file, threads, removed } = load(id, { change: true });
    const t = tid == null ? null : threads.find((x) => x.id === tid);
    if (tid != null && !t) throw new StoreError(404, `no comment thread ${tid} on ${id}`);
    const out = fn(t, threads, removed);
    save(id, file, threads, a, removed);
    emit({ type: "comments", id, thread: tid ?? out?.id ?? null, change: what });
    return out;
  }

  // Who is writing: the person (the browser, OPENRENDER_USER) unless the caller says it is an agent.
  function authorOf(body = {}) {
    if (body.as === "agent") {
      const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : "Agent";
      return { name, kind: "agent" };
    }
    return me();
  }
  const same = (a, b) => a?.kind === b.kind && (a.kind === "person" || a.name === b.name);

  function text(v) {
    if (typeof v !== "string" || !v.trim()) throw new StoreError(400, "text is needed: what the comment says");
    if (v.length > MAX_TEXT) throw new StoreError(400, `A message can be at most ${MAX_TEXT} characters`);
    return v.replace(/\s+$/, "");
  }

  function anchorOf(v) {
    if (v == null) return null;
    if (typeof v !== "object" || Array.isArray(v)) throw new StoreError(400, "anchor is {board, x, y} (a slide too), {note, x, y}, {item, x, y} or {x, y} (with w, h for an area), in a doc {tab, quote, before, after}, in a sheet {sheet, cell}, in a dashboard {el, source?, field?, value?}, in a design system {ds: section, name?}");
    // A part of a design system: its section (colors, type, spacing, radius, shadow, components, assets, overview or
    // a further section) and the row's name.
    if (typeof v.ds === "string") {
      const t = (k, max) => (v[k] == null ? undefined : String(v[k]).replace(/\s+/g, " ").trim().slice(0, max) || undefined);
      const out = { ds: v.ds.slice(0, 80) };
      for (const [k, max] of [["name", 200], ["what", 160], ["theme", 64], ["value", 200]]) { const x = t(k, max); if (x != null) out[k] = x; }
      return out;
    }
    // A part of a dashboard: the nearest element with an id, and the figure's source, field and shown value.
    if (typeof v.el === "string") {
      const t = (k, max) => (v[k] == null ? undefined : String(v[k]).replace(/\s+/g, " ").trim().slice(0, max) || undefined);
      const out = { el: v.el.slice(0, 128) };
      for (const [k, max] of [["source", 64], ["field", 128], ["value", 200], ["row", 200], ["what", 160]]) { const x = t(k, max); if (x != null) out[k] = x; }
      // an area of that part (or of the page), in shares of its box: {x, y, w, h}, each 0 to 1
      if (v.area != null) {
        const a = v.area, ok = (n) => typeof n === "number" && Number.isFinite(n);
        if (!a || typeof a !== "object" || !["x", "y", "w", "h"].every((k) => ok(a[k])) || a.w <= 0 || a.h <= 0) throw new StoreError(400, "anchor.area is {x, y, w, h} in shares of the part's box, w and h more than 0");
        const c = (n) => Math.round(Math.max(0, Math.min(1, n)) * 10000) / 10000;
        out.area = { x: c(a.x), y: c(a.y), w: c(Math.min(a.w, 1 - c(a.x))), h: c(Math.min(a.h, 1 - c(a.y))) };
        if (!(out.area.w > 0 && out.area.h > 0)) throw new StoreError(400, "anchor.area is off the part");
      }
      return out;
    }
    // A cell of a sheet.
    if (typeof v.cell === "string") {
      const cell = v.cell.trim().toUpperCase().replace(/\$/g, "");
      if (!/^[A-Z]{1,3}[0-9]{1,7}$/.test(cell)) throw new StoreError(400, "anchor.cell is a cell like B4");
      const sheet = String(v.sheet ?? "").slice(0, 60);
      if (v.to == null || v.to === "") return { sheet, cell };
      // a range: its top left cell and its bottom right one, whichever corners were given
      const to = String(v.to).trim().toUpperCase().replace(/\$/g, "");
      if (!/^[A-Z]{1,3}[0-9]{1,7}$/.test(to)) throw new StoreError(400, "anchor.to is the range's other corner, a cell like D9");
      const a = parseAddr(cell), b = parseAddr(to);
      if (!a || !b) throw new StoreError(400, "anchor.cell and anchor.to are cells like B4 and D9");
      const tl = addr(Math.min(a.r, b.r), Math.min(a.c, b.c)), br = addr(Math.max(a.r, b.r), Math.max(a.c, b.c));
      return { sheet, cell: tl, ...(br !== tl ? { to: br } : {}) };
    }
    // Words in a doc: the tab, the words and a little text before and after, so it holds through edits around it.
    if (typeof v.quote === "string") {
      const s = (k, max) => (typeof v[k] === "string" ? v[k].slice(0, max) : "");
      const out = { tab: String(v.tab ?? "").slice(0, 60), quote: s("quote", 20000), before: s("before", 200), after: s("after", 200) };
      if (!out.quote.trim()) throw new StoreError(400, "anchor.quote is the words the comment is on");
      if (Number.isInteger(v.hint)) out.hint = v.hint;
      if (typeof v.blockText === "string") out.blockText = v.blockText.slice(0, 200);
      // A chart or a diagram: quote is its name (viewer/doc-art-edits.js).
      if (v.art && typeof v.art === "object" && ["chart", "diagram"].includes(v.art.type)) out.art = { type: v.art.type, ...(typeof v.art.id === "string" && v.art.id ? { id: v.art.id.slice(0, 60) } : {}) };
      // A table's row: its number then (quote and blockText are its words); words in one of its cells: the cell's column
      // too (quote, before and after are in the cell, blockText the row's words).
      if (v.art && typeof v.art === "object" && v.art.type === "table" && Number.isInteger(v.art.row) && v.art.row >= 0) {
        out.art = { type: "table", row: Math.min(v.art.row, 100000), ...(Number.isInteger(v.art.col) && v.art.col >= 0 ? { col: Math.min(v.art.col, 1000) } : {}) };
        if (typeof v.under === "string") out.under = v.under.slice(0, 200);
      }
      // A picture: its file, and the heading it is under (to know it again when it was put in from another file).
      if (v.art && typeof v.art === "object" && v.art.type === "image" && typeof v.art.src === "string" && v.art.src) {
        out.art = { type: "image", src: v.art.src.slice(0, 500) };
        if (typeof v.under === "string") out.under = v.under.slice(0, 200);
      }
      // Words over several blocks: the first block's words (head) and the last block's (to), as anchorSpan makes them.
      if (typeof v.head === "string" && v.to && typeof v.to === "object" && typeof v.to.quote === "string" && v.head && v.to.quote) {
        out.head = v.head.slice(0, 20000);
        out.to = { quote: v.to.quote.slice(0, 20000), after: typeof v.to.after === "string" ? v.to.after.slice(0, 200) : "" };
        if (Number.isInteger(v.to.hint)) out.to.hint = v.to.hint;
        if (typeof v.to.blockText === "string") out.to.blockText = v.to.blockText.slice(0, 200);
      }
      return out;
    }
    const n = (k) => { if (typeof v[k] !== "number" || !Number.isFinite(v[k])) throw new StoreError(400, `anchor.${k} must be a number`); return Math.round(v[k] * 10) / 10; };
    const out = { x: n("x"), y: n("y") };
    if (v.board != null) out.board = String(v.board).slice(0, 200);
    else if (v.note != null) out.note = String(v.note).slice(0, 200);
    else if (v.item != null) out.item = String(v.item).slice(0, 200);
    if ((out.board || out.note || out.item) && typeof v.cx === "number" && typeof v.cy === "number") { out.cx = n("cx"); out.cy = n("cy"); }
    // An area: the rectangle's size, its top left at x, y.
    if (v.w != null || v.h != null) {
      out.w = n("w"); out.h = n("h");
      if (!(out.w > 0 && out.h > 0)) throw new StoreError(400, "anchor.w and anchor.h are the area's size, both more than 0");
      if (out.board && Array.isArray(v.inside)) {
        const words = v.inside.filter((x) => typeof x === "string" && x.trim()).slice(0, 40).map((x) => x.replace(/\s+/g, " ").trim().slice(0, 160));
        if (words.length) out.inside = words;
      }
    }
    // Words picked in a code render's line (item "L12 ..."): as they are, line breaks kept, so the agent knows which.
    if (out.item && /^L\d+ /.test(out.item) && typeof v.words === "string" && v.words.trim()) out.words = v.words.slice(0, 2000);
    // A moment of an animation: seconds into its scene (the board).
    if (out.board && typeof v.t === "number" && Number.isFinite(v.t)) out.t = Math.round(Math.max(0, v.t) * 1000) / 1000;
    // An element inside a board, in words: Heading "Home".
    if (out.board && typeof v.element === "string" && v.element.trim()) out.element = v.element.replace(/\s+/g, " ").trim().slice(0, 160);
    // The words a comment on a point of a slide is on, and where on them (ex, ey from their top left): the page
    // moves it with them, and says when they're gone (viewer/comments.js).
    if (out.board && !(out.w > 0) && typeof v.words === "string" && v.words.trim()) {
      out.words = v.words.replace(/\s+/g, " ").trim().slice(0, 300);
      if (typeof v.ex === "number" && Number.isFinite(v.ex)) out.ex = n("ex");
      if (typeof v.ey === "number" && Number.isFinite(v.ey)) out.ey = n("ey");
    }
    return out;
  }

  // A comment on a spot of a design, a whiteboard, a deck or an animation: x, y, and none of the other kinds' keys.
  const onCanvas = (a) => !!a && typeof a === "object" && !Array.isArray(a) && typeof a.x === "number" && typeof a.y === "number"
    && ["quote", "cell", "el", "ds"].every((k) => a[k] === undefined);

  // mid: the id the page gave it. The same one again is the same message, sent once more because no answer came.
  const midOf = (body) => (typeof body.mid === "string" && /^m[A-Za-z0-9]{8,40}$/.test(body.mid) ? body.mid : null);
  // at: when it was written, given only by the server's own callers (a Word file's comments keep their dates); a time
  // in the future or no time at all is now.
  const whenOf = (at) => { const t = Date.parse(at); return Number.isFinite(t) && t <= Date.now() && t > 0 ? new Date(t).toISOString() : null; };
  const message = (author, body, at = null) => ({ id: midOf(body) || rid("m", 8), author, text: text(body.text), at: whenOf(at) || now() });
  // The tour of a sheet a message brings along, held against the sheet as it is.
  function tourOf(id, body) {
    if (body.tour == null) return {};
    if (!sheetTour || store.get(id).type !== "sheet") throw new StoreError(400, "a tour goes through a sheet's cells: only a sheet has one");
    return { tour: sheetTour(id, body.tour) };
  }

  // ---------- one artifact

  function list(id) {
    const { threads } = load(id);
    return { user: me(), threads };
  }

  // The marks of what was deleted from this doc lately.
  const goneOf = (id) => load(id).removed.filter((r) => r.gone);

  function create(id, body = {}, { at = null } = {}) {
    const kind = body.kind === "chat" ? "chat" : "comment";
    const author = authorOf(body);
    const there = midOf(body) && load(id).threads.find((t) => t.messages[0]?.id === body.mid);
    if (there) return there;
    const first = { ...message(author, body, at), ...tourOf(id, body) };
    const t = {
      id: rid("c"), kind,
      anchor: kind === "chat" ? null : anchorOf(body.anchor),
      page: kind === "chat" || body.page == null ? null : String(body.page).slice(0, 200),
      createdAt: first.at, resolved: false, resolvedAt: null, resolvedBy: null,
      messages: [first],
    };
    if (kind === "comment" && !t.anchor) t.anchor = { x: 0, y: 0 };
    if (kind === "comment") lay(id, t.anchor, t.page);
    return change(id, null, (_, threads) => { threads.push(t); return t; }, "created");
  }

  // Many doc comments at once, from the server's own callers (a Word file brought in): [{body, at, replies: [{body, at}],
  // resolved}], each as create and reply would make it, in one write however many there are. The threads made.
  function createMany(id, list = []) {
    const made = [];
    for (const c of list) {
      try {
        const first = message(authorOf(c.body), c.body, c.at);
        const t = { id: rid("c"), kind: "comment", anchor: anchorOf(c.body?.anchor) || { x: 0, y: 0 }, page: null, createdAt: first.at, resolved: false, resolvedAt: null, resolvedBy: null, messages: [first] };
        for (const r of c.replies || []) { try { t.messages.push(message(authorOf(r.body), r.body, r.at)); } catch {} }
        if (c.resolved) resolveIn(t, authorOf(c.body));
        made.push(t);
      } catch {}
    }
    if (!made.length) return [];
    return change(id, null, (_, threads) => { threads.push(...made); return made; }, "created");
  }

  function reply(id, tid, body = {}, { at = null } = {}) {
    const author = authorOf(body);
    const there = midOf(body) && load(id).threads.find((t) => t.id === tid && t.messages.some((m) => m.id === body.mid));
    if (there) return there;
    const tour = tourOf(id, body);
    return change(id, tid, (t) => {
      t.messages.push({ ...message(author, body, at), ...tour });
      if (author.kind === "person") {
        if (t.resolved) Object.assign(t, { resolved: false, resolvedAt: null, resolvedBy: null });
      } else if (body.resolve) resolveIn(t, author);
      return t;
    }, "replied");
  }

  function resolveIn(t, author) {
    Object.assign(t, { resolved: true, resolvedAt: now(), resolvedBy: author });
  }

  function update(id, tid, body = {}) {
    const author = authorOf(body);
    const known = ["resolved", "anchor", "as", "name"];
    const bad = Object.keys(body).filter((k) => !known.includes(k));
    if (bad.length) throw new StoreError(400, `cannot change ${bad.join(", ")}; only resolved, or the anchor of a comment on a doc's words or on a canvas`);
    return change(id, tid, (t) => {
      if ("anchor" in body) {
        // A doc comment's words, after they were edited: same tab, the words as they are now.
        if (typeof t.anchor?.quote === "string") {
          const an = anchorOf({ ...body.anchor, tab: t.anchor.tab });
          if (typeof an?.quote !== "string") throw new StoreError(400, "anchor is {quote, before, after} in the same tab");
          t.anchor = an;
        } else if (onCanvas(t.anchor)) {
          // A pin dragged to another spot of a design, a whiteboard or a slide: on what it was dropped on, or the
          // canvas. An area keeps its size unless a new one is given.
          const an = onCanvas(body.anchor) ? anchorOf(body.anchor) : null;
          if (!an) throw new StoreError(400, "anchor is {board, x, y}, {note, x, y}, {item, x, y} or {x, y}: where on the render the comment moves to");
          if (an.w == null && t.anchor.w > 0 && t.anchor.h > 0) Object.assign(an, { w: t.anchor.w, h: t.anchor.h });
          lay(id, an, t.page);
          t.anchor = an;
        } else throw new StoreError(400, "only a comment on a doc's words or on a canvas (a design, a whiteboard, a slide) can move");
      }
      if ("resolved" in body) {
        if (body.resolved) { if (!t.resolved) resolveIn(t, author); }
        else Object.assign(t, { resolved: false, resolvedAt: null, resolvedBy: null });
      }
      return t;
    }, "updated");
  }

  // An agent's change to a doc undone by the person (lib/agent-changes.mjs undo; places: [{tab, shown: {before, after}}]):
  // the agent's last word in an open comment on those words says it was undone, so its "Done" doesn't stand. Returns the
  // threads marked.
  function undoneOn(id, { agent, places = [], by }) {
    const spots = places.filter((p) => p.tab && (p.shown?.before || p.shown?.after)).map((p) => ({ tab: p.tab, text: [p.shown.before, p.shown.after].filter(Boolean).join("\n") }));
    if (!spots.length || !agent?.name) return [];
    const { threads } = load(id);
    const hit = (t) => {
      const m = t.messages[t.messages.length - 1], an = t.anchor || {}, q = String(an.quote || "").trim();
      // (with a little of what stands around them: the same words in another line are another comment's)
      const here = `${String(an.before || "").slice(-12)}${an.quote}${String(an.after || "").slice(0, 12)}`.trim();
      return !t.resolved && q.length >= 2 && m?.author?.kind === "agent" && m.author.name === agent.name && !m.undone && spots.some((s) => s.tab === an.tab && s.text.includes(here));
    };
    const ids = threads.filter(hit).map((t) => t.id);
    if (!ids.length) return [];
    change(id, null, (_, all) => {
      for (const t of all) if (ids.includes(t.id)) t.messages[t.messages.length - 1].undone = { by: String(by?.name || "Someone").slice(0, 60), at: now() };
      return { id: ids[0] };
    }, "undone");
    return ids;
  }

  function editMessage(id, tid, mid, body = {}) {
    const author = authorOf(body);
    return change(id, tid, (t) => {
      const m = t.messages.find((x) => x.id === mid);
      if (!m) throw new StoreError(404, `no message ${mid} in thread ${tid}`);
      if (!same(m.author, author)) throw new StoreError(403, "only its author can edit a message");
      m.text = text(body.text);
      m.editedAt = now();
      return t;
    }, "edited");
  }

  // Deleting the first message deletes the thread. An agent never deletes what others said under its own comment, and
  // what it deletes is kept for a while.
  function deleteMessage(id, tid, mid, body = {}) {
    const author = authorOf(body);
    return change(id, tid, (t, threads, removed) => {
      const i = t.messages.findIndex((x) => x.id === mid);
      if (i < 0) throw new StoreError(404, `no message ${mid} in thread ${tid}`);
      if (!same(t.messages[i].author, author)) throw new StoreError(403, "only its author can delete a message");
      const agents = author.kind === "agent";
      if (agents && i === 0 && t.messages.some((m) => !same(m.author, author))) throw new StoreError(409, "others answered under this comment, and deleting it would take their words too; resolve it instead");
      if (agents) removed.push({ at: now(), message: t.messages[i], ...(i === 0 ? { whole: t } : { thread: tid, index: i }) });
      if (typeof t.anchor?.quote === "string") for (const m of i === 0 ? t.messages : [t.messages[i]]) removed.push({ at: now(), ...goneMark(m, quoteOf(t.anchor)) });
      if (i === 0) { threads.splice(threads.indexOf(t), 1); return { id: tid, deleted: true }; }
      t.messages.splice(i, 1);
      return t;
    }, "deleted");
  }

  // What an agent deleted of its own, back where it was. mid "last": the last one it deleted in that thread.
  function restoreMessage(id, tid, mid, body = {}) {
    const author = authorOf(body);
    return change(id, null, (_, threads, removed) => {
      const i = removed.findLastIndex((r) => (r.whole?.id ?? r.thread) === tid && (mid === "last" || r.message.id === mid) && same(r.message.author, author));
      if (i < 0) throw new StoreError(404, `nothing of yours to bring back in thread ${tid}`);
      const r = removed[i], t = r.whole || threads.find((x) => x.id === tid);
      if (!t) throw new StoreError(409, `thread ${tid} is gone, and its reply with it`);
      if (r.whole) threads.push(t); else t.messages.splice(Math.min(r.index, t.messages.length), 0, r.message);
      removed.splice(i, 1);
      if (typeof t.anchor?.quote === "string") for (const m of r.whole ? t.messages : [r.message]) {
        const g = goneMark(m, quoteOf(t.anchor)), k = removed.findIndex((x) => ["gone", "by", "on", "when"].every((f) => x[f] === g[f]));
        if (k >= 0) removed.splice(k, 1);
      }
      return t;
    }, "restored");
  }
  // A sheet's rows or columns moved, went or were sorted: the comments on their cells go along (viewer/sheet-ops.js).
  store.onTrail = (id, trail) => {
    try {
      const { a, file, threads, removed } = load(id);
      let moved = false;
      const go = (p) => { const n = typeof p?.cell === "string" ? followRange(p, trail) : p; if (n !== p) moved = true; return n; };
      for (const t of threads) {
        if (t.anchor) t.anchor = go(t.anchor);
        for (const m of t.messages) for (const s of m.tour?.steps || []) { s.at = go(s.at); for (const k of ["change", "from"]) if (s[k]) s[k] = s[k].map(go); }
      }
      if (!moved) return;
      save(id, file, threads, a, removed);
      emit({ type: "comments", id, thread: null, change: "moved" });
    } catch (e) { console.error(e); }      // the sheet is written by now
  };

  // A doc's tab was written (by anyone, whether a page has it open or not): a comment whose line stayed as it was but
  // now stands higher or lower (lines put in or taken out above it) keeps where it is in its saved place, or a reload
  // could take the same words in another line. A line that changed is left to the words around it, except when an
  // agent's rewrite took the comment's words away: then it goes onto the words the agent put in their place (in the
  // line that became of it), so the card stays beside the change that answered it.
  store.onDocTab = (id, tab, before, after, { agent = false, wasBlocks = null } = {}) => {
    try {
      const { a, file, threads, removed } = load(id);
      const mine = threads.filter((t) => !t.resolved && typeof t.anchor?.quote === "string" && t.anchor.tab === tab);
      if (!mine.length) return;
      const was = wasBlocks || parseDoc(before), now = parseDoc(after), to = new Map(), ops = diffBlocks(was, now);
      const textOf = (b) => (TEXT_TYPES.includes(b.type) ? plainOf(b) : null);
      let i = 0, j = 0;
      for (const d of ops) {
        if (d.op === "same") to.set(i++, j++);
        else if (d.op === "del") i++;
        else j++;
      }
      let moved = false;
      const t0 = Date.now(), plains = plainsOf(was);
      for (const t of mine) {
        if (Date.now() - t0 > FOLLOW_MS) break;          // the rest are found by their words when the doc is read
        const at = locateSpan(was, t.anchor, plains);
        if (!at) continue;
        if (!to.has(at.bi) || !to.has(at.bi2)) {
          if (!agent || locateSpan(now, t.anchor)) continue;
          const go = followSpan(was, now, ops, at, textOf);
          const an = go && anchorSpan(now, go.bi, go.start, go.bi2, go.end);
          if (!an?.quote.trim()) continue;
          // Where it was is kept: a restore or an undo that brings those words back brings the comment back to them.
          t.past = [...(Array.isArray(t.past) ? t.past : []), t.anchor].slice(-3);
          t.anchor = { tab: t.anchor.tab, ...an };
          moved = true;
          continue;
        }
        const hint = to.get(at.bi), hint2 = to.get(at.bi2);
        if (hint === t.anchor.hint && (!t.anchor.to || hint2 === t.anchor.to.hint)) continue;
        t.anchor = { ...t.anchor, hint, ...(t.anchor.to ? { to: { ...t.anchor.to, hint: hint2 } } : {}) };
        moved = true;
      }
      if (!moved) return;
      save(id, file, threads, a, removed);
      emit({ type: "comments", id, thread: null, change: "moved" });
    } catch (e) { console.error(e); }      // the tab is written by now
  };

  // A tab written back (a version restored, a change undone): a comment an agent's rewrite moved onto its new words
  // goes back to the words it was on once those are there again and the new ones aren't.
  store.onDocBack = (id, tab, markdown) => {
    try {
      const { a, file, threads, removed } = load(id);
      const now = parseDoc(markdown), t0 = Date.now();
      let moved = false;
      for (const t of threads) {
        if (Date.now() - t0 > FOLLOW_MS) break;
        if (t.resolved || !Array.isArray(t.past) || !t.past.length || t.anchor?.tab !== tab || locateSpan(now, t.anchor)) continue;
        const k = t.past.findLastIndex((p) => locateSpan(now, p));
        if (k < 0) continue;
        t.anchor = t.past[k];
        t.past = t.past.slice(0, k);
        if (!t.past.length) delete t.past;
        moved = true;
      }
      if (!moved) return;
      save(id, file, threads, a, removed);
      emit({ type: "comments", id, thread: null, change: "moved" });
    } catch (e) { console.error(e); }
  };

  // Boards and notes that are gone now, with where they last were (canvasOps' gone): their pins stay at that spot and on
  // that page, and not where the comment was first made. Undo brings the board back and the pins onto it.
  function left(id, gone = []) {
    if (!gone.length) return;
    const { a, file, threads, removed } = load(id);
    let moved = false;
    for (const t of threads) {
      const an = t.anchor || {};
      const was = gone.find((g) => (an.board ? g.file === an.board : an.note ? g.id === an.note : an.item ? g.item === an.item : false));
      if (!was) continue;
      const cx = Math.round((was.x + an.x) * 10) / 10, cy = Math.round((was.y + an.y) * 10) / 10, page = was.page ?? t.page;
      if (!Number.isFinite(cx + cy) || (cx === an.cx && cy === an.cy && page === t.page)) continue;
      Object.assign(an, { cx, cy });
      t.page = page;
      moved = true;
    }
    if (!moved) return;
    save(id, file, threads, a, removed);
    emit({ type: "comments", id, thread: null, change: "left" });
  }

  function removeThread(id, tid, body = {}) {
    return deleteMessage(id, tid, load(id).threads.find((t) => t.id === tid)?.messages[0]?.id ?? "-", body);
  }

  function resolveAll(id, body = {}) {
    const author = authorOf(body);
    const { a, file, threads, removed } = load(id, { change: true });
    let n = 0;
    for (const t of threads) {
      if (t.resolved || t.kind !== "comment") continue;
      resolveIn(t, author);
      n++;
    }
    if (n) {
      save(id, file, threads, a, removed);
      emit({ type: "comments", id, thread: null, change: "resolved" });
    }
    return { id, resolved: n };
  }

  // ---------- across artifacts, for the agent

  function artifactIds() {
    const ids = [];
    try {
      for (const d of fs.readdirSync(store.artifactsDir, { withFileTypes: true })) {
        if (d.isDirectory() && fs.existsSync(path.join(store.artifactsDir, d.name, "comments.json"))) ids.push(d.name);
      }
    } catch {}
    try {
      for (const d of fs.readdirSync(OVERLAY, { withFileTypes: true })) {
        if (d.isDirectory() && fs.existsSync(path.join(OVERLAY, d.name, "comments.json")) && store.isPulled(d.name)) ids.push(d.name);
      }
    } catch {}
    return ids;
  }

  const matches = (t, status) => {
    if (status === "all") return true;
    if (status === "resolved") return t.resolved;
    // open: a comment not resolved, or a chat message the agent hasn't answered yet
    return !t.resolved && (t.kind === "comment" || lastWord(t) === "person");
  };

  // What a thread can sit on: a design's canvas or a whiteboard's board.
  function contentOf(id, a) {
    try {
      if (a.type === "design") return { canvas: store.readCanvas(id).canvas, board: null };
      if (a.type === "whiteboard") return { canvas: null, board: store.readBoard(id).board };
      if (a.type === "doc") return { canvas: null, board: null, doc: docOf(id) };
      if (a.type === "slides") return { canvas: null, board: null, deck: store.readDeck(id).deck };
      if (a.type === "motion") return { canvas: null, board: null, motion: readMotionFile(store.rootOf(id)).motion };
      if (a.type === "code") return { canvas: null, board: null, code: readCodeFile(store.rootOf(id)) };
    } catch {}
    return { canvas: null, board: null };
  }

  // A doc's tabs, each read and parsed once when asked for.
  function docOf(id) {
    const dir = store.rootOf(id);
    let meta = {};
    try { meta = JSON.parse(fs.readFileSync(path.join(dir, "doc.json"), "utf8")) || {}; } catch {}
    const cache = new Map();
    return {
      // As lib/docs.mjs names them: a doc that lists no tabs has "Tab 1".
      title: (tab) => (Array.isArray(meta.tabs) && meta.tabs.length ? meta.tabs.find((t) => t.id === tab)?.title : tab === "t1" ? "Tab 1" : null) ?? null,
      blocks(tab) {
        if (!cache.has(tab)) {
          let md = "";
          if (/^[A-Za-z0-9][A-Za-z0-9_-]{0,40}$/.test(tab)) try { md = fs.readFileSync(path.join(dir, "doc", `${tab}.md`), "utf8"); } catch {}
          cache.set(tab, parseDoc(md));
        }
        return cache.get(tab);
      },
    };
  }

  // An area on a design's canvas, on none of its artboards alone (over two screens, say): what it lies over, kept beside
  // it, so it stays on what is left of them when they move, merge or go, and says what it was on when none is (overOf).
  function lay(id, an, page) {
    if (!an || an.board != null || an.note != null || an.item != null || !(an.w > 0 && an.h > 0)) return;
    let a;
    try { a = store.get(id); } catch { return; }
    if (a?.type !== "design") return;
    const over = overOf(contentOf(id, a).canvas, page, { x: an.x, y: an.y, w: an.w, h: an.h }, noteBox);
    if (over.length) an.over = over;
  }
  const findOn = (canvas) => (o) => (o.board ? canvas?.boards?.[o.board] : o.note ? canvas?.notes?.[o.note] : null) || null;

  // A comment on an area: its size and what is inside it now. Elements of an artboard are as the page read them when the
  // comment was made; items, boards and notes are looked up.
  function areaIn(t, an, canvas, board) {
    const on = an.board ? canvas?.boards?.[an.board] : an.note ? canvas?.notes?.[an.note] : an.item ? board?.items?.[an.item] : null;
    const over = !on && !an.board && !an.note && !an.item ? overNow(an, findOn(canvas)) : null;
    const base = on ? { x: on.x, y: on.y } : an.board || an.note || an.item ? (an.cx != null ? { x: an.cx - an.x, y: an.cy - an.y } : null) : over ? { x: over.x - an.x, y: over.y - an.y } : { x: 0, y: 0 };
    const out = { area: { w: an.w, h: an.h } };
    if (an.board) return { ...out, ...(an.inside ? { inside: an.inside } : {}) };
    if (!base) return out;
    const rect = { x: base.x + an.x, y: base.y + an.y, w: an.w, h: an.h }, page = on?.page ?? t.page;
    const got = board ? insideBoard(board, page, rect, { except: an.item && board.items[an.item]?.kind === "section" ? an.item : null }) : insideCanvas(canvas, page, rect, { noteBox });
    return { ...out, ...got };
  }

  // A thread as the agent reads it: where it sits, in words, and a link.
  function describe(id, t, ctx = {}) {
    const a = ctx.a || store.get(id);
    let { canvas, board, deck } = ctx;
    if (canvas === undefined && board === undefined) ({ canvas, board, deck } = contentOf(id, a));
    const out = {
      artifact: { id, title: a.title, type: a.type, ...(a.readOnly ? { readOnly: true } : {}) },
      thread: t.id, kind: t.kind,
      status: stateOf(t),
      link: `/a/${encodeURIComponent(id)}${t.kind === "chat" ? "#chat" : `#comment-${t.id}`}`,
    };
    if (t.kind === "comment") {
      // The page it is on now: what it sits on may have gone to another since, and its pin with it.
      const an = t.anchor || {}, on = canvas?.boards?.[an.board] ?? canvas?.notes?.[an.note] ?? board?.items?.[an.item] ?? null, pageId = on?.page ?? t.page;
      const page = (canvas || board)?.pages?.find((p) => p.id === pageId) || null;
      // A doc's pages are its tabs.
      const doc = a.type === "doc" ? ctx.doc || contentOf(id, a).doc || null : null;
      out.page = pageId ? { id: pageId, name: page?.name ?? doc?.title(pageId) ?? null } : null;
      if (a.type === "motion") {
        const s = (ctx.motion || contentOf(id, a).motion)?.scenes.find((x) => x.id === an.board);
        out.page = s ? { id: s.id, name: s.name || s.id } : null;
        out.anchor = { scene: an.board ?? null, ...(an.t == null ? {} : { at: `${an.t} s into the scene` }), ...(an.element ? { element: an.element } : {}), x: an.x, y: an.y, ...(s ? {} : { gone: true }) };
      } else if (a.type === "code") {
        // A line of the code: where those words are now; or a point of the preview.
        const m = /^L(\d+) ([\s\S]*)$/.exec(an.item || "");
        out.page = { id: m ? "code" : "preview", name: m ? "Code" : "Preview" };
        if (m) {
          const lines = (ctx.code || contentOf(id, a).code)?.text.split("\n") || [], want = Number(m[1]);
          const at = lines.reduce((best, l, i) => (l.trim().slice(0, 160) === m[2] && (best == null || Math.abs(i + 1 - want) < Math.abs(best - want)) ? i + 1 : best), null);
          out.anchor = { line: at ?? want, text: m[2], ...(an.words ? { words: an.words } : {}), ...(at == null ? { gone: true } : {}) };
        } else out.anchor = { preview: true, ...(an.element ? { element: an.element } : {}), x: an.x, y: an.y };
      } else if (an.board && a.type === "slides") {
        // A point on a slide: the slide's number and id, the element there and the words it was put on, and the point in slide pixels.
        const i = deck ? deck.slides.findIndex((s) => s.file === an.board) : -1;
        const s = i >= 0 ? deck.slides[i] : null;
        out.page = s ? { id: s.id, name: `Slide ${i + 1}` } : out.page;
        out.anchor = { slide: s ? i + 1 : null, slideId: s?.id ?? t.page ?? null, file: `project/${an.board}`, ...(an.element ? { element: an.element } : {}), ...(an.words ? { words: an.words } : {}), x: an.x, y: an.y, ...(s ? {} : { gone: true }) };
      } else if (an.board) {
        const b = canvas?.boards?.[an.board];
        out.anchor = { board: an.board, title: b?.title ?? null, file: a.index ? path.posix.join(path.posix.dirname(a.index), an.board) : an.board, ...(an.element ? { element: an.element } : {}), x: an.x, y: an.y, ...(b ? {} : { gone: true }) };
      } else if (an.note) {
        const n = canvas?.notes?.[an.note];
        const kind = n ? (n.kind === "title1" ? "text" : n.kind || "sticky") : null;
        out.anchor = { note: an.note, kind, ...(n?.text ? { text: String(n.text).slice(0, 200) } : {}), x: an.x, y: an.y, ...(n ? {} : { gone: true }) };
      } else if (an.item) {
        const it = board?.items?.[an.item];
        const words = it ? it.text || it.title || it.label || (it.kind === "sticker" ? it.name : "") : "";
        out.anchor = {
          item: an.item, kind: it?.kind ?? null, ...(it?.shape ? { shape: it.shape } : {}), ...(words ? { text: String(words).slice(0, 200) } : {}),
          ...(it?.parent && board.items[it.parent] ? { section: board.items[it.parent].title || it.parent } : {}),
          x: an.x, y: an.y, ...(it ? {} : { gone: true }),
        };
      } else if (typeof an.ds === "string") {
        out.anchor = { system: a.title, section: an.ds, ...(an.name ? { name: an.name } : {}), ...(an.what ? { what: an.what } : {}), ...(an.theme ? { theme: an.theme } : {}), ...(an.value ? { value: an.value } : {}) };
        out.page = { id: an.ds, name: an.ds };
      } else if (typeof an.el === "string") {
        out.anchor = { element: an.el, ...(an.area ? { area: an.area } : {}), ...(an.what ? { what: an.what } : {}), ...(an.source ? { source: an.source } : {}), ...(an.field ? { field: an.field } : {}), ...(an.row ? { row: an.row } : {}), ...(an.value != null ? { value: an.value } : {}) };
      } else if (typeof an.cell === "string" && an.to && !an.gone) {
        // a range: what is in it, its first cells as they show
        const a0 = parseAddr(an.cell), b0 = parseAddr(an.to), cells = [];
        let d0 = null;
        for (let r = a0.r; r <= b0.r && cells.length < 24; r++) for (let c = a0.c; c <= b0.c && cells.length < 24; c++) {
          const d = sheetCell ? sheetCell(id, an.sheet, addr(r, c)) : null;
          d0 ||= d;
          if (d && d.value !== "" && d.value != null) cells.push({ cell: addr(r, c), value: d.value, ...(d.formula ? { formula: d.formula } : {}) });
        }
        out.anchor = { sheet: d0?.sheet ?? an.sheet, sheetName: d0?.sheetName ?? null, cell: an.cell, to: an.to, range: `${an.cell}:${an.to}`, cells, ...((b0.r - a0.r + 1) * (b0.c - a0.c + 1) > 24 ? { more: true } : {}) };
        if (d0?.sheetName) out.page = { id: d0.sheet, name: d0.sheetName };
      } else if (typeof an.cell === "string") {
        const d = sheetCell ? sheetCell(id, an.sheet, an.cell) : null;
        out.anchor = { sheet: d?.sheet ?? an.sheet, sheetName: d?.sheetName ?? null, cell: an.cell, ...(d && "value" in d ? { value: d.value } : {}), ...(d?.formula ? { formula: d.formula } : {}), ...(an.gone ? { gone: true } : d?.gone ? { gone: true } : {}) };
        if (an.gone) { delete out.anchor.value; delete out.anchor.formula; }
        if (d?.sheetName) out.page = { id: d.sheet, name: d.sheetName };
      } else if (typeof an.quote === "string") {
        const blocks = doc ? doc.blocks(an.tab) : [];
        const at = locateSpan(blocks, an);
        const section = at ? sectionOf(blocks, at.bi) : null;
        out.anchor = { tab: an.tab, tabTitle: doc?.title(an.tab) ?? null, quote: an.quote, ...(an.art && !Number.isInteger(an.art.col) ? { on: an.art.type === "image" ? "picture" : an.art.type === "table" ? "a table's row" : an.art.type } : { before: an.before, after: an.after, ...(an.art ? { on: "words in a table's cell" } : {}) }), ...(section ? { section } : {}), ...(at ? {} : { gone: true }) };
      } else {
        out.anchor = { canvas: true, x: an.x, y: an.y };
        // An area over artboards or notes: where it is now, what it is on, and what of that is gone.
        const over = canvas ? overNow(an, findOn(canvas)) : null;
        if (over) {
          Object.assign(out.anchor, { x: over.x, y: over.y });
          if (over.on) out.anchor.on = an.over.filter((o) => !over.gone.includes(o)).map((o) => o.title);
          if (over.gone.length) out.anchor.was_on = over.gone.map((o) => `${o.title} (${o.board ? "artboard" : "note"}, gone)`);
        }
      }
      if (an.w > 0 && an.h > 0 && (canvas || board || (an.board && a.type === "slides"))) Object.assign(out.anchor, areaIn(t, an, canvas, board));
    }
    out.messages = t.messages.map((m) => ({ id: m.id, from: m.author?.kind === "person" && m.author?.name && m.author.name !== "You" && m.author.name === me().name ? `${m.author.name} (the user)` : m.author?.name, kind: m.author?.kind, text: m.text, at: m.at, ...(m.undone ? { undone: `${m.undone.by === me().name ? "The user" : m.undone.by} undid this change` } : {}), ...(m.tour ? { tour: `${m.tour.steps.length} step${m.tour.steps.length === 1 ? "" : "s"}: ${m.tour.steps.map((s) => s.title).join("; ")}` } : {}) }));
    out.createdAt = t.createdAt;
    return out;
  }

  function all({ id = null, status = "open" } = {}) {
    if (!STATUSES.includes(status)) throw new StoreError(400, `status is one of ${STATUSES.join(", ")}`);
    const ids = id ? [id] : artifactIds();
    const out = [];
    for (const aid of ids) {
      let loaded;
      try { loaded = load(aid); } catch (e) { if (id) throw e; continue; }
      const picked = loaded.threads.filter((t) => matches(t, status));
      if (!picked.length) continue;
      const content = contentOf(aid, loaded.a);
      for (const t of picked) out.push(describe(aid, t, { a: loaded.a, ...content }));
    }
    return out.sort((x, y) => x.createdAt.localeCompare(y.createdAt));
  }

  return {
    user: person, me, setUser, list, goneOf, create, createMany, reply, update, undoneOn, editMessage, deleteMessage, restoreMessage, removeThread, left, resolveAll, all,
  };
}
