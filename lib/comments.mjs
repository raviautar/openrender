// OpenRender comments and chat: threads per artifact, sent to the agent and answered there. No dependencies.
//
//   <data>/artifacts/<id>/comments.json       an artifact's threads
//   <data>/overlay/<name>/comments.json       a pulled canvas's threads (its own folder stays untouched)
//
// comments.json is {v: 1, threads: [thread]}, a thread:
//   {id, kind: "comment" | "chat", anchor, page, createdAt, resolved, resolvedAt, resolvedBy, queued, sentAt,
//    deliveredAt, messages: [{id, author: {name, kind: "person" | "agent"}, text, at, editedAt?}]}
//   anchor  {board, x, y}  x, y from the board's top left, so the pin moves with the board; element: an element
//                          inside it, in words (Heading "Home"), when the comment was made on one
//           {note, x, y}   from the note's x, y
//           {item, x, y}   from a whiteboard item's top left
//           {x, y}         on the canvas
//           A board, note or item anchor also keeps cx, cy (where it was on the canvas) for when it is gone.
//           {tab, quote, before, after}   words in a doc: the tab, the words and a little text around them
//           {sheet, cell}  a cell of a sheet: the sheet's id and the cell (B4)
//           A chat message has no anchor and no page.
//   queued       the person ticked "Queue for agent"; "Send" sends every queued thread at once
//   sentAt       when it was last sent to the agent; it waits for the agent until an agent replies after that
//   deliveredAt  when wait_for_comments last handed it to an agent (each send is handed out once)
//
// Every change calls emit({type: "comments", id, thread, change}).

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { StoreError } from "./store.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { locate, sectionOf } from "../viewer/doc-edits.js";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const rid = (p, n = 10) => p + [...crypto.randomBytes(n)].map((b) => B58[b % 58]).join("");
const now = () => new Date().toISOString();
const MAX_TEXT = 20000;
export const LISTEN_MS = 2 * 60 * 1000;   // an agent counts as listening this long after it last waited or answered
export const STATUSES = ["open", "sent", "resolved", "all"];

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.oa-tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

// The agent's last word in a thread, as a time; "" when it never spoke.
const lastAgentAt = (t) => t.messages.filter((m) => m.author?.kind === "agent").map((m) => m.at).sort().pop() || "";
// Sent to the agent and not answered since.
export const isWaiting = (t) => !!t.sentAt && !t.resolved && lastAgentAt(t) < t.sentAt;
export const isAnswered = (t) => !!t.sentAt && lastAgentAt(t) >= t.sentAt;

export function openComments({ store, dataDir, emit = () => {}, user = process.env.OPENRENDER_USER || "You", sheetCell = null }) {
  const OVERLAY = path.join(dataDir, "overlay");
  const person = { name: String(user).trim().slice(0, 60) || "You", kind: "person" };

  function fileOf(id) {
    const a = store.get(id);
    return { a, file: a.readOnly ? path.join(OVERLAY, id, "comments.json") : path.join(store.artifactsDir, id, "comments.json") };
  }

  function load(id) {
    const { a, file } = fileOf(id);
    let data = null;
    try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
    const threads = Array.isArray(data?.threads) ? data.threads.filter((t) => t && t.id && Array.isArray(t.messages)) : [];
    return { a, file, threads };
  }

  function save(id, file, threads, a) {
    if (!a.readOnly) store.noteWrite(id, "comments.json");
    writeAtomic(file, JSON.stringify({ v: 1, threads }, null, 2) + "\n");
  }

  // Read, change, write: synchronous, so nothing else on this server runs in between.
  function change(id, tid, fn, what) {
    const { a, file, threads } = load(id);
    const t = tid == null ? null : threads.find((x) => x.id === tid);
    if (tid != null && !t) throw new StoreError(404, `no comment thread ${tid} on ${id}`);
    const out = fn(t, threads);
    save(id, file, threads, a);
    emit({ type: "comments", id, thread: tid ?? out?.id ?? null, change: what });
    pump();
    return out;
  }

  // Who is writing: the person (the browser, OPENRENDER_USER) unless the caller says it is an agent.
  function authorOf(body = {}) {
    if (body.as === "agent") {
      const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : "Agent";
      seen();
      return { name, kind: "agent" };
    }
    return { ...person };
  }
  const same = (a, b) => a?.kind === b.kind && (a.kind === "person" || a.name === b.name);

  function text(v) {
    if (typeof v !== "string" || !v.trim()) throw new StoreError(400, "text is needed: what the comment says");
    if (v.length > MAX_TEXT) throw new StoreError(400, `text is longer than ${MAX_TEXT} characters`);
    return v.replace(/\s+$/, "");
  }

  function anchorOf(v) {
    if (v == null) return null;
    if (typeof v !== "object" || Array.isArray(v)) throw new StoreError(400, "anchor is {board, x, y}, {note, x, y}, {item, x, y}, {x, y}, in a doc {tab, quote, before, after}, in a sheet {sheet, cell}, in a dashboard {el, source?, field?, value?}, in a design system {ds: section, name?}");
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
      return out;
    }
    // A cell of a sheet.
    if (typeof v.cell === "string") {
      const cell = v.cell.trim().toUpperCase().replace(/\$/g, "");
      if (!/^[A-Z]{1,3}[0-9]{1,7}$/.test(cell)) throw new StoreError(400, "anchor.cell is a cell like B4");
      return { sheet: String(v.sheet ?? "").slice(0, 60), cell };
    }
    // Words in a doc: the tab, the words and a little text before and after, so it holds through edits around it.
    if (typeof v.quote === "string") {
      const s = (k, max) => (typeof v[k] === "string" ? v[k].slice(0, max) : "");
      const out = { tab: String(v.tab ?? "").slice(0, 60), quote: s("quote", 2000), before: s("before", 200), after: s("after", 200) };
      if (!out.quote.trim()) throw new StoreError(400, "anchor.quote is the words the comment is on");
      if (Number.isInteger(v.hint)) out.hint = v.hint;
      if (typeof v.blockText === "string") out.blockText = v.blockText.slice(0, 200);
      return out;
    }
    const n = (k) => { if (typeof v[k] !== "number" || !Number.isFinite(v[k])) throw new StoreError(400, `anchor.${k} must be a number`); return Math.round(v[k] * 10) / 10; };
    const out = { x: n("x"), y: n("y") };
    if (v.board != null) out.board = String(v.board).slice(0, 200);
    else if (v.note != null) out.note = String(v.note).slice(0, 200);
    else if (v.item != null) out.item = String(v.item).slice(0, 200);
    if ((out.board || out.note || out.item) && typeof v.cx === "number" && typeof v.cy === "number") { out.cx = n("cx"); out.cy = n("cy"); }
    // An element inside a board, in words: Heading "Home".
    if (out.board && typeof v.element === "string" && v.element.trim()) out.element = v.element.replace(/\s+/g, " ").trim().slice(0, 160);
    return out;
  }

  const message = (author, body) => ({ id: rid("m", 8), author, text: text(body), at: now() });

  // ---------- one artifact

  function list(id) {
    const { threads } = load(id);
    return { user: person, threads };
  }

  function create(id, body = {}) {
    const kind = body.kind === "chat" ? "chat" : "comment";
    const author = authorOf(body);
    const first = message(author, body.text);
    const t = {
      id: rid("c"), kind,
      anchor: kind === "chat" ? null : anchorOf(body.anchor),
      page: kind === "chat" || body.page == null ? null : String(body.page).slice(0, 200),
      createdAt: first.at, resolved: false, resolvedAt: null, resolvedBy: null,
      queued: kind === "comment" && !!body.queued && author.kind === "person", sentAt: kind === "chat" && author.kind === "person" ? first.at : null,
      messages: [first],
    };
    if (kind === "comment" && !t.anchor) t.anchor = { x: 0, y: 0 };
    return change(id, null, (_, threads) => { threads.push(t); return t; }, "created");
  }

  function reply(id, tid, body = {}) {
    const author = authorOf(body);
    return change(id, tid, (t) => {
      t.messages.push(message(author, body.text));
      if (author.kind === "person") {
        if (body.queued) t.queued = true;
        if (t.kind === "chat") t.sentAt = t.messages[t.messages.length - 1].at;
        if (t.resolved) Object.assign(t, { resolved: false, resolvedAt: null, resolvedBy: null });
      } else if (body.resolve) resolveIn(t, author);
      return t;
    }, "replied");
  }

  function resolveIn(t, author) {
    if (author.kind === "agent" && !t.sentAt) {
      throw new StoreError(403, `thread ${t.id} was not sent to the agent, so an agent can't resolve it; reply instead, or ask the person to resolve it`);
    }
    Object.assign(t, { resolved: true, resolvedAt: now(), resolvedBy: author, queued: false });
  }

  function update(id, tid, body = {}) {
    const author = authorOf(body);
    const known = ["resolved", "queued", "as", "name"];
    const bad = Object.keys(body).filter((k) => !known.includes(k));
    if (bad.length) throw new StoreError(400, `cannot change ${bad.join(", ")}; only resolved and queued`);
    return change(id, tid, (t) => {
      if ("resolved" in body) {
        if (body.resolved) { if (!t.resolved) resolveIn(t, author); }
        else Object.assign(t, { resolved: false, resolvedAt: null, resolvedBy: null });
      }
      if ("queued" in body) {
        if (author.kind !== "person") throw new StoreError(403, "only the person queues comments for the agent");
        t.queued = !!body.queued;
      }
      return t;
    }, "updated");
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

  // Deleting the first message deletes the thread.
  function deleteMessage(id, tid, mid, body = {}) {
    const author = authorOf(body);
    return change(id, tid, (t, threads) => {
      const i = t.messages.findIndex((x) => x.id === mid);
      if (i < 0) throw new StoreError(404, `no message ${mid} in thread ${tid}`);
      if (!same(t.messages[i].author, author)) throw new StoreError(403, "only its author can delete a message");
      if (i === 0) { threads.splice(threads.indexOf(t), 1); return { id: tid, deleted: true }; }
      t.messages.splice(i, 1);
      return t;
    }, "deleted");
  }

  function removeThread(id, tid, body = {}) {
    return deleteMessage(id, tid, load(id).threads.find((t) => t.id === tid)?.messages[0]?.id ?? "-", body);
  }

  // Send queued threads (or the ones named) to the agent. Returns the threads sent.
  function send(id, body = {}) {
    const ids = Array.isArray(body.threads) ? new Set(body.threads.map(String)) : null;
    const at = now();
    const sent = [];
    const { a, file, threads } = load(id);
    for (const t of threads) {
      if (t.resolved || t.kind !== "comment") continue;
      if (ids ? !ids.has(t.id) : !t.queued) continue;
      t.queued = false;
      t.sentAt = at;
      sent.push(t);
    }
    if (ids) for (const tid of ids) if (!threads.some((t) => t.id === tid)) throw new StoreError(404, `no comment thread ${tid} on ${id}`);
    if (sent.length) {
      save(id, file, threads, a);
      emit({ type: "comments", id, thread: null, change: "sent", threads: sent.map((t) => t.id) });
      pump();
    }
    return { id, sent: sent.map((t) => t.id) };
  }

  function resolveAll(id, body = {}) {
    const author = authorOf(body);
    const { a, file, threads } = load(id);
    let n = 0;
    for (const t of threads) {
      if (t.resolved || t.kind !== "comment") continue;
      if (author.kind === "agent" && !t.sentAt) continue;
      resolveIn(t, author);
      n++;
    }
    if (n) {
      save(id, file, threads, a);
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
    if (status === "sent") return isWaiting(t);
    return !t.resolved && t.kind === "comment";     // open
  };

  // What a thread can sit on: a design's canvas or a whiteboard's board.
  function contentOf(id, a) {
    try {
      if (a.type === "design") return { canvas: store.readCanvas(id).canvas, board: null };
      if (a.type === "whiteboard") return { canvas: null, board: store.readBoard(id).board };
      if (a.type === "doc") return { canvas: null, board: null, doc: docOf(id) };
      if (a.type === "slides") return { canvas: null, board: null, deck: store.readDeck(id).deck };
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

  // A thread as the agent reads it: where it sits, in words, and a link.
  function describe(id, t, ctx = {}) {
    const a = ctx.a || store.get(id);
    let { canvas, board, deck } = ctx;
    if (canvas === undefined && board === undefined) ({ canvas, board, deck } = contentOf(id, a));
    const out = {
      artifact: { id, title: a.title, type: a.type, ...(a.readOnly ? { readOnly: true } : {}) },
      thread: t.id, kind: t.kind,
      status: t.resolved ? "resolved" : isWaiting(t) ? "sent" : isAnswered(t) ? "answered" : t.queued ? "queued" : "open",
      link: `/a/${encodeURIComponent(id)}${t.kind === "chat" ? "#chat" : `#comment-${t.id}`}`,
    };
    if (t.kind === "comment") {
      const page = (canvas || board)?.pages?.find((p) => p.id === t.page) || null;
      // A doc's pages are its tabs.
      const doc = a.type === "doc" ? ctx.doc || contentOf(id, a).doc || null : null;
      out.page = t.page ? { id: t.page, name: page?.name ?? doc?.title(t.page) ?? null } : null;
      const an = t.anchor || {};
      if (an.board && a.type === "slides") {
        // A point on a slide: the slide's number and id, the element's words there, and the point in slide pixels.
        const i = deck ? deck.slides.findIndex((s) => s.file === an.board) : -1;
        const s = i >= 0 ? deck.slides[i] : null;
        out.page = s ? { id: s.id, name: `Slide ${i + 1}` } : out.page;
        out.anchor = { slide: s ? i + 1 : null, slideId: s?.id ?? t.page ?? null, file: `project/${an.board}`, ...(an.element ? { element: an.element } : {}), x: an.x, y: an.y, ...(s ? {} : { gone: true }) };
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
        out.anchor = { element: an.el, ...(an.what ? { what: an.what } : {}), ...(an.source ? { source: an.source } : {}), ...(an.field ? { field: an.field } : {}), ...(an.row ? { row: an.row } : {}), ...(an.value != null ? { value: an.value } : {}) };
      } else if (typeof an.cell === "string") {
        const d = sheetCell ? sheetCell(id, an.sheet, an.cell) : null;
        out.anchor = { sheet: d?.sheet ?? an.sheet, sheetName: d?.sheetName ?? null, cell: an.cell, ...(d && "value" in d ? { value: d.value } : {}), ...(d?.formula ? { formula: d.formula } : {}), ...(d?.gone ? { gone: true } : {}) };
        if (d?.sheetName) out.page = { id: d.sheet, name: d.sheetName };
      } else if (typeof an.quote === "string") {
        const blocks = doc ? doc.blocks(an.tab) : [];
        const at = locate(blocks, an);
        const section = at ? sectionOf(blocks, at.bi) : null;
        out.anchor = { tab: an.tab, tabTitle: doc?.title(an.tab) ?? null, quote: an.quote, before: an.before, after: an.after, ...(section ? { section } : {}), ...(at ? {} : { gone: true }) };
      } else out.anchor = { canvas: true, x: an.x, y: an.y };
    }
    out.messages = t.messages.map((m) => ({ id: m.id, from: m.author?.name, kind: m.author?.kind, text: m.text, at: m.at }));
    out.createdAt = t.createdAt;
    if (t.sentAt) out.sentAt = t.sentAt;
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
    return out.sort((x, y) => (x.sentAt || x.createdAt).localeCompare(y.sentAt || y.createdAt));
  }

  // ---------- waiting agents

  const waiters = [];          // {resolve, timer, name}, oldest first
  let lastSeen = 0, listenTimer = null, wasListening = false;

  const listening = () => waiters.length > 0 || Date.now() - lastSeen < LISTEN_MS;
  function agents() {
    return { listening: listening(), waiting: waiters.length, lastSeenAt: lastSeen ? new Date(lastSeen).toISOString() : null };
  }
  function announce() {
    const l = listening();
    if (l !== wasListening) { wasListening = l; emit({ type: "agents", ...agents() }); }
    clearTimeout(listenTimer);
    if (l && !waiters.length) listenTimer = setTimeout(announce, Math.max(50, lastSeen + LISTEN_MS - Date.now() + 20));
    listenTimer?.unref?.();
  }
  function seen() { lastSeen = Date.now(); announce(); }

  // Threads sent and not answered that no agent was handed yet, oldest first.
  function undelivered() {
    const out = [];
    for (const aid of artifactIds()) {
      let loaded;
      try { loaded = load(aid); } catch { continue; }
      const ready = loaded.threads.filter((t) => isWaiting(t) && !(t.deliveredAt && t.deliveredAt >= t.sentAt));
      if (ready.length) out.push({ aid, loaded, ready });
    }
    return out;
  }

  // Hand everything waiting to the agent that has waited longest.
  function pump() {
    if (!waiters.length) return;
    const found = undelivered();
    if (!found.length) return;
    const w = waiters.shift();
    clearTimeout(w.timer);
    const at = now(), out = [];
    for (const { aid, loaded, ready } of found) {
      for (const t of ready) t.deliveredAt = at;
      save(aid, loaded.file, loaded.threads, loaded.a);
      const content = contentOf(aid, loaded.a);
      for (const t of ready) out.push(describe(aid, t, { a: loaded.a, ...content }));
    }
    out.sort((x, y) => x.sentAt.localeCompare(y.sentAt));
    seen();
    w.resolve(out);
  }

  // Resolves with the threads sent to the agent, as soon as there are any, or [] after ms.
  function wait({ ms = 60000, name = "Agent", signal } = {}) {
    return new Promise((resolve) => {
      const w = { name, resolve: null, timer: null };
      const done = (v) => {
        const i = waiters.indexOf(w);
        if (i >= 0) waiters.splice(i, 1);
        clearTimeout(w.timer);
        seen();
        resolve(v);
      };
      w.resolve = done;
      w.timer = setTimeout(() => done([]), Math.max(0, ms));
      signal?.addEventListener("abort", () => done([]), { once: true });
      waiters.push(w);
      seen();
      pump();
    });
  }

  function close() {
    clearTimeout(listenTimer);
    for (const w of [...waiters]) w.resolve([]);
  }

  return {
    user: person, list, create, reply, update, editMessage, deleteMessage, removeThread, send, resolveAll,
    all, wait, agents, pump, close, seen,
  };
}
