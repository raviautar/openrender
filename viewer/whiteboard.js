// OpenRender whiteboard: reads a whiteboard.json and draws one page at a time, on a white board with a faint
// grid, with pan and zoom. It stays live: an agent's edits (or a file written on disk) are drawn as they land.
// People edit it too (wb-edit.js): every edit is a list of board ops (board-ops.js), shown at once and sent to the
// server (wb-sync.js), which applies them to the latest whiteboard.json, so an agent's edits and theirs both land.
//
// Speed: pan and zoom move one layer (the world) and the grid; everything else waits for the next frame. Items
// are drawn again only when they change. ?perf shows frames per second.

import { icon, typeMark, esc, decoded, toast, confirmDialog, openMenu, artifactFileUrl, artifactReadUrl, SHOWN_VERSION, fontsIn } from "./ui.js";
import { wheelZoom, recentred } from "./view.js";
import { applyBoardOps, ordered, pageOfItem, randomId, duplicatePageOps, wordsOfItem, FILLS } from "./board-ops.js";
import { createBoardSync } from "./wb-sync.js";
import { bindSaveQueue, saveNotice } from "./save-queue.js";
import { initPageList } from "./page-list.js";
import { boxOf, route as routeOf, union, spreadSides, layConnectors, labelSize } from "./board-geom.js";
import { drawItem, drawConnector, fillOf } from "./wb-draw.js";
import { initBoardEdit } from "./wb-edit.js";
import { composing } from "./wb-refs.js";
import { pinchGesture, noPageZoom } from "./pinch.js";
import { initKeyboard } from "./keyboard.js";
import { pressed } from "./keys.js";
import { inRows } from "./walk.js";
import { webPicture } from "./doc-pictures.js";
import { mostFor, fitsHere } from "./import-kinds.js";
import { votesOn, voteItems, initTotals, totalText, stickersOn } from "./votes.js";
import { later } from "./later.js";
export { initTimer } from "./timer.js";

// What of the page comes after its first look (viewer/later.js).
export const parts = { comments: later("./comments.js"), panel: later("./panel.js"), versions: later("./versions.js") };

const $ = (s) => document.querySelector(s);
const stage = $("#stage"), world = $("#world");

const MIN_Z = 0.05, MAX_Z = 6;
const CLIENT = "tab-" + randomId(8);
const EXPORTING = new URLSearchParams(location.search).has("export");
// ?export=<w>x<h>: the size of the picture. Chrome opens the page in a lower window than it was asked for and makes it that
// size only for the picture, when the page has been fitted already.
// ?items=<id>,<id>: only these are in it (the things picked).
const ONLY = EXPORTING && new URLSearchParams(location.search).get("items") ? new Set(new URLSearchParams(location.search).get("items").split(",")) : null;
const [EXPORT_W, EXPORT_H] = (new URLSearchParams(location.search).get("export") || "").split("x").map(Number);
const GRID = 24;

const S = {
  a: null, readOnly: false, user: "You",
  data: null, shown: null, previewOps: null,      // data: the board; shown: the board with what is being dragged on it
  pageId: null, z: 1, tx: 0, ty: 0, views: {},
  els: new Map(),          // id -> {el, key}
  measured: new Map(),     // a text's drawn size: id -> {w, h}
  routes: new Map(),       // a connector's points: id -> [{x, y}]
  alone: new Map(),        // the same before its page's others are seen: id -> {key, pts}
  editing: null,           // the item whose text is being typed in place: it is not redrawn meanwhile
  hidden: new Set(),       // items hidden while something stands in for them
};

export const hooks = {};
const listeners = { view: [], render: [] };
export function on(name, fn) { listeners[name].push(fn); }
const fire = (name) => { for (const fn of listeners[name]) { try { fn(); } catch (e) { console.error(e); } } };

let E = null, sync = null;

// ---------- start

export async function startWhiteboard(artifact, { user } = {}) {
  noPageZoom();   // first, so a pinch while it loads doesn't zoom the page (pinch.js)
  S.a = artifact;
  S.readOnly = !!artifact.readOnly;
  if (user) S.user = user;
  stage.classList.add("whiteboard", "wb");
  stage.classList.toggle("ro", S.readOnly);      // (no grip on the section titles: nothing moves)
  document.body.classList.add("is-whiteboard");
  stage.setAttribute("aria-label", "Whiteboard");      // (the page's own word is a design's)
  $("#zoom").hidden = false;
  $("#pages").hidden = false;
  $("#zoom-menu").innerHTML = `<button type="button" data-zoom="in" role="menuitem">Zoom in <kbd>⌘+</kbd></button>
    <button type="button" data-zoom="out" role="menuitem">Zoom out <kbd>⌘−</kbd></button>
    <button type="button" data-zoom="fit" role="menuitem">Fit the board <kbd>⇧1</kbd></button><hr>
    <button type="button" data-zoom="0.25" role="menuitem">25%</button><button type="button" data-zoom="0.5" role="menuitem">50%</button>
    <button type="button" data-zoom="1" role="menuitem">100% <kbd>⌘0</kbd></button><button type="button" data-zoom="2" role="menuitem">200%</button>`;
  const notice = saveNotice(toast, () => sync.Q);
  sync = createBoardSync({ S, id: S.a.id, client: CLIENT, read: fetchBoard, toast, changed: afterData, onState: notice });
  if (artifact.designSystem) await systemChanged();
  await sync.start();
  S.shown = S.data;
  E = initBoardEdit(api);
  keyboard();
  if (!EXPORTING) totals();
  bindUi();
  // What is being typed goes with the page: saved when it closes, kept in this browser when it is only put away.
  if (!S.readOnly) bindSaveQueue(sync.Q, { before: () => { E.finishTyping(); PL?.finishTyping(); }, draft: () => [...(E.typedOps() || []), ...(PL?.typedOps() || [])] });
  if (missed) sync.reread();
  addEventListener("pagehide", () => sync.saveHistory());
  if (new URLSearchParams(location.search).has("perf")) startPerf();
  window.addEventListener("hashchange", () => fromHash(false));
  fromHash(true);
}

// Votes (votes.js): what was voted on, on this page, and the totals on it.
const votes = () => votesOn(S.shown, S.pageId, (id) => itemBox(id));
const votedOn = (id) => { const v = votes().find((x) => x.id === id); return v ? totalText(v) : ""; };
export const voteRows = () => (S.shown && S.pageId ? voteItems(votes(), S.shown.items, showItem) : []);
function totals() {
  const T = initTotals({
    layer: $("#labels"), toScreen: (x, y) => api.toScreen(x, y), zoom: () => S.z, boxOf: (id) => itemBox(id),
    open: (el) => openMenu(el, [{ head: "Votes on this page" }, ...voteRows()], { label: "Votes on this page" }),
  });
  on("render", () => T.render(votes()));
  on("view", T.place);
}

// By keyboard (keyboard.js): Tab goes along the items in reading order, a group as one and a section as one; Return goes
// into a group or a section (Tab then goes along what it holds, and Escape comes back to it), or into the words. A sticker
// on an item is no stop of its own: the item says its votes.
let KB = null;
function keyboard() {
  const WORDS = { sticky: "Sticky note", text: "Text", shape: "Shape", section: "Section", connector: "Connector", stroke: "Drawing", image: "Picture", video: "Video", table: "Table", sticker: "Sticker", pagecard: "Page card" };
  const sel = () => E.selection(), groupOf = (id) => { const g = S.shown.items[id]?.group; return g ? idsOnPage().filter((k) => S.shown.items[k].group === g) : [id]; };
  const around = (ids) => {
    const bs = ids.map((id) => itemBox(id)).filter(Boolean);
    if (!bs.length) return null;
    const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
    return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
  };
  const rows = (sets) => inRows(sets.map((ids) => ({ ids, b: around(ids) })).filter((u) => u.b), (u) => u.b);
  const oneIn = () => sel().length === 1 && groupOf(sel()[0]).length > 1;
  const isSection = (id) => S.shown.items[id]?.kind === "section";
  // The section an item is walked in: the one it belongs to, on this page.
  const secOf = (id) => { const p = S.shown.items[id]?.parent; return p && isSection(p) && S.shown.items[p].page === S.shown.items[id].page ? p : null; };
  const stops = (sec) => {
    const riding = stickersOn(S.shown, S.pageId, (id) => itemBox(id));
    return idsOnPage().filter((id) => !riding.has(id) && secOf(id) === sec);
  };
  const units = (ids) => { const seen = new Set(), sets = []; for (const id of ids) if (!seen.has(id)) { const g = groupOf(id).filter((k) => ids.includes(k)); for (const k of g) seen.add(k); sets.push(g.length ? g : [id]); } return sets; };
  const inSec = () => { const ids = sel(); const s = ids.length && secOf(ids[0]); return s && ids.every((id) => secOf(id) === s) ? s : null; };
  function level() {
    if (oneIn()) { const items = rows(groupOf(sel()[0]).map((id) => [id])); return { items, at: items.findIndex((u) => u.ids[0] === sel()[0]), round: true }; }
    const sec = inSec(), items = rows(units(stops(sec)));
    return { items, at: items.findIndex((u) => u.ids.some((id) => sel().includes(id))), round: !!sec, sec };
  }
  const nameOf = (id) => {
    const it = S.shown.items[id], words = String(it.text || it.title || it.label || it.alt || "").replace(/\s+/g, " ").trim();
    return `${WORDS[it.kind] || "Item"}${words ? ` “${words.length > 60 ? words.slice(0, 59) + "…" : words}”` : ""}`;
  };
  function pick(u) {
    const p = api.toScreen(u.b.x, u.b.y), W = stage.clientWidth, H = stage.clientHeight;
    if (p.x < 0 || p.y < 0 || p.x + u.b.w * S.z > W || p.y + u.b.h * S.z > H) showItem(u.ids[0]);
    E.select(u.ids);
  }
  KB = initKeyboard({
    kind: "whiteboard", stage, level, pick,
    off: () => E.busy() || document.body.classList.contains("vh-viewing"),
    typing: () => E.typing() || E.offering(), holds: () => sel().length > 0,
    into() {
      const ids = sel();
      if (!ids.length) { const u = level().items[0]; if (u) pick(u); return !!u; }
      if (ids.length === 1 && isSection(ids[0])) { const u = rows(units(stops(ids[0])))[0]; if (u) { pick(u); return true; } }
      if (ids.length > 1) { if (groupOf(ids[0]).length !== ids.length) return false; pick(rows(ids.map((id) => [id]))[0]); return true; }
      return E.editWords(ids[0]);
    },
    up() { if (!sel().length) return false; const sec = !oneIn() && inSec(); E.select(oneIn() ? groupOf(sel()[0]) : sec ? [sec] : []); return true; },
    menu() {
      const b = around(sel()), r = stage.getBoundingClientRect(), p = b ? api.toScreen(b.x + b.w / 2, b.y + b.h / 2) : { x: stage.clientWidth / 2, y: stage.clientHeight / 2 };
      const at = (v, max) => Math.max(8, Math.min(max - 8, v));
      E.menuHere(sel()[0] || null, r.left + at(p.x, stage.clientWidth), r.top + at(p.y, stage.clientHeight));
    },
    order() {},
    comment() { const id = sel()[0]; if (!id || !hooks.comment) return false; hooks.comment("i:" + id); return true; },
    tell() {
      const ids = sel();
      if (!ids.length) return null;
      const l = level(), group = ids.length > 1 && groupOf(ids[0]).length === ids.length;
      const holds = ids.length === 1 && isSection(ids[0]) ? stops(ids[0]).length : 0;
      return { key: ids.join(), box: around(ids), name: ids.length > 1 ? (group ? `Group of ${ids.length}` : `${ids.length} selected`) : nameOf(ids[0]),
        nth: ids.length > 1 && !group ? "" : `${l.at + 1} of ${l.items.length}${l.sec ? ` in ${nameOf(l.sec).replace(/^Section /, "")}` : ""}`,
        more: [ids.every((id) => S.shown.items[id].locked) && "locked", ids.length === 1 && votedOn(ids[0]), holds && `holds ${holds}, Return to go in`].filter(Boolean).join(", ") };
    },
    quiet: () => E.busy() || E.typing(),
  });
  on("render", KB.speaker.update);
}

async function fetchBoard() {
  const res = await fetch(artifactReadUrl(S.a.id, "board"));
  if (!res.ok) throw new Error("OpenRender couldn't read the whiteboard. Reload the page to try again.");
  return res.json();
}

const fileUrl = (rel) => artifactFileUrl(S.a.id, rel);
// Images are kept by their content hash (assets/<hash>.<ext>), so a pasted copy finds them in any artifact.
function assetUrl(src) {
  if (/^https?:/.test(src)) return src;
  const m = /^assets\/([0-9a-f]{16,64})\.[a-z0-9]+$/i.exec(src || "");
  return m ? `/_blob/${m[1]}` : fileUrl(src || "");
}

// #page-<id> opens a page; #item-<id> opens the page an item is on and centres it.
function fromHash(first) {
  const h = decoded(location.hash || "");
  let m = h.match(/^#page-(.+)$/);
  if (m) return go(m[1], false);
  if (/^#(comment-.+|chat)$/.test(h)) { if (first || !S.pageId) go(null, false, true); return; }
  m = h.match(/^#item-(.+)$/);
  if (m && S.shown.items[m[1]]) {
    go(pageOf(S.shown.items[m[1]]), false, true);
    showItem(m[1]);
    return;
  }
  if (first || !S.pageId) go(null, false);
}

function go(pageId, push = true, keepHash = false) {
  const pages = S.shown.pages;
  const page = pages.find((p) => p.id === pageId) || pages[0];
  if (!keepHash) {
    const hash = `#page-${page.id}`;
    if (location.hash !== hash) { if (push) history.pushState(null, "", hash); else history.replaceState(null, "", hash); }
  }
  if (S.pageId !== page.id) showPage(page);
}

function showItem(id) {
  const b = itemBox(id);
  if (!b) return;
  const vw = stage.clientWidth, vh = stage.clientHeight;
  const z = Math.min(1.5, Math.max(S.z, 0.5), (vw - 160) / Math.max(1, b.w), (vh - 160) / Math.max(1, b.h));
  setView(z, vw / 2 - (b.x + b.w / 2) * z, vh / 2 - (b.y + b.h / 2) * z, true);
  E?.select([id]);
}

// ---------- a page

const pageOf = (item) => pageOfItem(S.shown, item);

function showPage(page) {
  if (S.pageId) S.views[S.pageId] = { z: S.z, tx: S.tx, ty: S.ty };
  S.pageId = page.id;
  world.replaceChildren();
  S.els.clear();
  S.measured.clear();
  S.routes.clear();
  S.alone.clear();
  E?.pageChanged();
  render();
  const saved = S.views[page.id];
  if (saved) setView(saved.z, saved.tx, saved.ty, true);
  else {
    fit(true, { open: true });
    const first = { z: S.z, tx: S.tx, ty: S.ty };
    fontsIn().then(() => {
      if (S.pageId !== page.id) return;
      S.measured.clear();
      for (const d of S.els.values()) d.key = null;
      render();
      if (S.z === first.z && S.tx === first.tx && S.ty === first.ty) fit(true, { open: true });
    });
  }
}

// Items on the current page, bottom to top.
function idsOnPage(b = S.shown) {
  return ordered(b).filter((id) => pageOfItem(b, b.items[id]) === S.pageId && (!ONLY || ONLY.has(id)));
}

const measuredOf = (id) => S.measured.get(id);
function itemBox(id, b = S.shown) {
  const it = b.items[id];
  if (!it) return null;
  if (it.kind === "connector") {
    const pts = S.routes.get(id) || routeOf(it, (k) => itemBox(k, b));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  return boxOf(it, id, measuredOf);
}

// Draw what S.shown holds for the current page. Each item is drawn again only when it changed (a connector also
// when an item it joins moved).
function render() {
  const page = S.shown.pages.find((p) => p.id === S.pageId);
  $("#page-name").textContent = page ? page.name : "Page";
  renderPageList();
  const b = S.shown;
  const ids = idsOnPage(b);
  const keep = new Set();
  const texts = [];
  const previews = new Map();
  const ctx = { assetUrl, page: pageInfo, preview: (pid) => { if (!previews.has(pid)) previews.set(pid, pagePreview(pid)); return previews.get(pid); } };
  ids.forEach((id, i) => {
    const it = b.items[id];
    keep.add(id);
    if (it.kind === "connector") return;
    let d = S.els.get(id);
    const key = JSON.stringify(it) + refsKey(it, ctx);
    if (id !== S.editing && (!d || d.key !== key)) {
      const el = drawItem(id, it, ctx);
      if (d) d.el.replaceWith(el); else world.append(el);
      d = { el, key };
      S.els.set(id, d);
      if (it.kind === "text") texts.push(id);
    }
    if (d) {
      d.el.style.zIndex = String(i + 1);
      d.el.style.visibility = S.hidden.has(id) ? "hidden" : "";
    }
  });
  // Texts are as tall as their words: measure them once drawn, for selections and connectors.
  for (const id of texts) {
    const el = S.els.get(id)?.el;
    if (el) S.measured.set(id, { w: el.offsetWidth, h: el.offsetHeight });
  }
  // Connectors run around the items in their way: each gets the boxes near its two ends (sections aside), and
  // connectors between the same two items get different sides.
  const conns = ids.filter((id) => b.items[id].kind === "connector");
  const obstacles = conns.length ? ids.filter((id) => !["connector", "section"].includes(b.items[id].kind)).map((id) => ({ id, ...itemBox(id, b) })) : [];
  const spread = spreadSides(conns.map((id) => [id, b.items[id]]));
  const lines = [];
  let fresh = S.alone.size !== conns.length;
  for (const id of conns) {
    let it = b.items[id];
    if (spread.has(id)) { const s = spread.get(id); it = { ...it, from: { ...it.from, side: s }, to: { ...it.to, side: s } }; }
    const boxFor = (k) => (b.items[k] && pageOf(b.items[k]) === S.pageId ? itemBox(k, b) : null);
    const ends = [it.from?.item, it.to?.item].map((k) => (k ? boxFor(k) : null));
    const near = ends[0] && ends[1] && it.route !== "straight" ? nearBoxes(ends[0], ends[1], obstacles) : null;
    const key = JSON.stringify([it, ends, near]);
    let r = S.alone.get(id);
    if (r?.key !== key) { r = { key, pts: routeOf(it, boxFor, near) }; S.alone.set(id, r); fresh = true; }
    const size = it.label ? labelSize(it, (k) => b.items[k]) : 0;
    if (r.size !== size) { r.size = size; fresh = true; }
    lines.push({ id, it, pts: r.pts, size });
  }
  // Two that would lie on each other go side by side, and each label has its own line to itself.
  if (fresh) for (const [id, pts] of layConnectors(lines, obstacles)) S.routes.set(id, pts);
  const drawn = new Map(lines.map((l) => [l.id, l.it])), sizes = new Map(lines.map((l) => [l.id, l.size]));
  ids.forEach((id, i) => {
    const it = drawn.get(id);
    if (!it) return;
    const pts = S.routes.get(id);
    const key = JSON.stringify([it, pts, pts?.label, sizes.get(id)]);
    let d = S.els.get(id);
    if (!d || d.key !== key) {
      const el = drawConnector(id, it, pts, sizes.get(id));
      if (d) d.el.replaceWith(el); else world.append(el);
      d = { el, key };
      S.els.set(id, d);
    }
    d.el.style.zIndex = String(i + 1);
    d.el.style.visibility = S.hidden.has(id) ? "hidden" : "";
  });
  for (const [id, d] of S.els) {
    if (keep.has(id) || id === S.editing) continue;
    d.el.remove();
    S.els.delete(id);
    S.measured.delete(id);
    S.routes.delete(id);
    S.alone.delete(id);
  }
  updateEmpty(ids.length);
  E?.rendered();
  fire("render");
}

// A page as mentions, links and cards show it: its name and its parent's (null when it is gone).
function pageInfo(pid) {
  const pages = S.shown.pages;
  const p = pages.find((q) => q.id === pid);
  if (!p) return null;
  return { id: p.id, name: p.name, parentName: pages.find((q) => q.id === p.parent)?.name || "" };
}

// What a drawn item shows of other pages, so it is drawn again when that changes.
function refsKey(it, ctx) {
  if (it.kind === "pagecard") { const p = pageInfo(it.target); return p ? `|${p.name}|${p.parentName}|${ctx.preview(it.target)}` : "|gone"; }
  const words = [it.text, ...(Array.isArray(it.rows) ? it.rows.flat() : [])].filter((s) => typeof s === "string" && s.includes("](page:"));
  if (!words.length) return "";
  const ids = new Set();
  for (const s of words) for (const m of s.matchAll(/\]\(page:([A-Za-z0-9][A-Za-z0-9_.-]*)\)/g)) ids.add(m[1]);
  return "|" + [...ids].map((k) => pageInfo(k)?.name ?? "\u0000").join("|");
}

// A page in miniature, for a page card: its items as plain blocks, fitted into the card's picture.
function pagePreview(pid) {
  const b = S.shown;
  const boxes = [];
  for (const id of ordered(b)) {
    const it = b.items[id];
    if (pageOfItem(b, it) !== pid || it.kind === "connector") continue;
    const bx = boxOf(it, id);
    if (!bx || !(bx.w > 0) || !(bx.h > 0)) continue;
    boxes.push({ it, bx });
    if (boxes.length > 300) break;
  }
  if (!boxes.length) return "";
  const u = union(boxes.map((x) => x.bx));
  const pad = Math.max(u.w, u.h) * 0.06;
  const vb = [u.x - pad, u.y - pad, u.w + pad * 2, u.h + pad * 2].map((v) => Math.round(v)).join(" ");
  const r = (v) => Math.round(v);
  const shapes = boxes.map(({ it, bx }) => {
    const at = `x="${r(bx.x)}" y="${r(bx.y)}" width="${r(bx.w)}" height="${r(bx.h)}"`;
    switch (it.kind) {
      case "section": return `<rect ${at} rx="8" fill="${esc(it.fill ? fillOf(it.fill) : "#f6f7f9")}" stroke="#c9cfdb" vector-effect="non-scaling-stroke"/>`;
      case "sticky": return `<rect ${at} fill="${esc(fillOf(it.fill))}"/>`;
      case "shape": return `<rect ${at} rx="${r(Math.min(bx.w, bx.h) * (it.shape === "ellipse" || it.shape === "pill" ? 0.5 : 0.08))}" fill="${esc(fillOf(it.fill, FILLS.grey))}"/>`;
      case "text": return `<rect x="${r(bx.x)}" y="${r(bx.y + bx.h * 0.3)}" width="${r(bx.w)}" height="${r(Math.max(2, bx.h * 0.4))}" rx="2" fill="#aab2c3"/>`;
      case "stroke": return `<path d="${esc(it.d)}" transform="translate(${r(it.x)} ${r(it.y)})" fill="none" stroke="#8a93a6" stroke-width="3" vector-effect="non-scaling-stroke"/>`;
      default: return `<rect ${at} rx="4" fill="#dfe2e8"/>`;
    }
  }).join("");
  return `<svg viewBox="${vb}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${shapes}</svg>`;
}

// The boxes a connector between boxes a and b may have to go around: those in or near the space the two span,
// reaching a little further above and below (where a run round the row goes).
const REACH = 400;
function nearBoxes(a, b, boxes) {
  const x0 = Math.min(a.x, b.x) - 60, x1 = Math.max(a.x + a.w, b.x + b.w) + 60;
  const y0 = Math.min(a.y, b.y) - REACH, y1 = Math.max(a.y + a.h, b.y + b.h) + REACH;
  const out = [];
  for (const o of boxes) if (o.x < x1 && o.x + o.w > x0 && o.y < y1 && o.y + o.h > y0) out.push(o);
  return out;
}

function updateEmpty(n) {
  const el = $("#empty");
  el.hidden = n > 0;
  if (n) return;
  const any = Object.keys(S.shown.items).length > 0;
  el.className = "stage-empty wb-empty";
  el.innerHTML = any
    ? `<div class="card"><p>Nothing on this page yet.</p>${S.readOnly ? "" : "<p>Add a sticky note, a shape or a section from the bar below, or drop in a picture.</p>"}</div>`
    : `<div class="card">${typeMark("whiteboard", 40, 22)}<h2>This whiteboard is empty</h2>${S.readOnly ? "" : `<p>Add a sticky note, a shape or a section from the bar below, or drop in a picture.</p>
       <p class="tip"><span>Tip</span> Ask your agent to lay it out: “map our launch plan as a flow on this whiteboard”.</p>`}</div>`;
}

// ---------- live: what changed on disk or through the API

let dataTimer = null, missed = false;      // missed: a change told while the first read was under way
// The design system it uses: its own names (var(--color-primary) in a note's fill) and its font, on the board's world
// alone, so they don't reach the page's own colours. Asked again when the system changes or another is picked.
let systemVars = [];
export async function systemChanged() {
  let sy = null;
  try { sy = await (await fetch(`/api/artifacts/${encodeURIComponent(S.a.id)}/system`, { cache: "no-store" })).json(); } catch { return; }
  for (const k of systemVars) world.style.removeProperty(`--${k}`);
  systemVars = [];
  for (const [k, v] of Object.entries(sy?.vars || {})) {
    if (v == null || !/^[\w-]{1,80}$/.test(k)) continue;
    world.style.setProperty(`--${k}`, String(v));
    systemVars.push(k);
  }
}

export function onChange(path, evt = {}) {
  if (path !== "whiteboard.json" && path !== "") return;
  if (evt.client === CLIENT) return;
  if (!E) { missed = true; return; }
  clearTimeout(dataTimer);
  dataTimer = setTimeout(() => sync.reread(), 30);
}

// The hosted site reconnects every few seconds to catch edits made elsewhere. Redraw only when the server's copy has
// moved on, and never under an edit in progress (a sticky being typed, ours still on its way).
const typing = () => { const a = document.activeElement; return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)); };
// at: the render's updatedAt (artifact.js), when known: the board isn't read again while that is the one it was last
// found up to date at. A check skipped because of an edit in progress is made at the next one.
let seenAt = null;
export async function refreshIfChanged(at) {
  if (!E) { missed = true; return; }
  sync.Q.kick();
  const busy = () => S.pending.length || S.previewOps || typing();
  if (busy()) return;
  if (at != null && at === seenAt && !sync.stale) return;
  let j;
  try { j = await fetchBoard(); } catch { return; }
  if (busy()) return;
  if (j.rev === S.rev && !sync.stale) { seenAt = at ?? null; return; }
  await refresh();
  seenAt = at ?? null;
}

export async function refresh() {
  if (!E) { missed = true; return; }
  sync.Q.kick();
  if (!await sync.reread()) throw new Error("OpenRender can't be reached");
}

function afterData() {
  if (!E) return;      // not drawn yet
  const before = S.shown;
  if (S.previewOps) {
    try { S.shown = applyBoardOps(S.data, S.previewOps, { defaultPage: S.pageId }).board; } catch { S.previewOps = null; S.shown = S.data; E?.cancel(); }
  } else S.shown = S.data;
  if (S.pageId && !S.shown.pages.some((p) => p.id === S.pageId)) {
    // The page open here deleted in another window or by an agent: said, with the way back, as docs and slides do.
    // (One deleted here is still in the server's copy when the screen changes; one deleted elsewhere is gone from it.)
    const gone = S.pageId, name = before?.pages?.find((p) => p.id === gone)?.name;
    S.pageId = null;
    go(null, false);
    if (!SHOWN_VERSION && before && !S.server?.pages?.some((p) => p.id === gone)) toast(`“${name || "The page"}” was deleted somewhere else. Version history has it.`, { ms: 10000, action: { label: "Version history", onClick: () => document.dispatchEvent(new CustomEvent("oa-versions")) } });
    return;
  }
  render();
}

function preview(ops) {
  S.previewOps = ops && ops.length ? ops : null;
  afterData();
}

// ---------- view: pan and zoom

function setView(z, tx, ty, now = false) {
  S.z = Math.min(MAX_Z, Math.max(MIN_Z, z));
  S.tx = tx;
  S.ty = ty;
  world.style.transform = `translate(${S.tx}px, ${S.ty}px) scale(${S.z})`;
  // The grid: one line every 24 px, every 120 px when that gets too fine.
  let step = GRID * S.z;
  while (step < 12) step *= 5;
  stage.style.backgroundSize = `${step}px ${step}px`;
  stage.style.backgroundPosition = `${S.tx % step}px ${S.ty % step}px`;
  frame(now);
}

let frameReq = 0, lz = null;
function frame(now = false) {
  if (now) { cancelAnimationFrame(frameReq); frameReq = 0; onFrame(); return; }
  if (!frameReq) frameReq = requestAnimationFrame(onFrame);
}
function onFrame() {
  frameReq = 0;
  if (lz !== S.z) {
    lz = S.z;
    const pct = S.z * 100;
    $("#zoom-value").textContent = (pct < 10 ? Math.round(pct * 10) / 10 : Math.round(pct)) + "%";
  }
  E?.viewChanged();
  fire("view");
}

function zoomAt(sx, sy, factor) {
  const z = Math.min(MAX_Z, Math.max(MIN_Z, S.z * factor));
  const wx = (sx - S.tx) / S.z, wy = (sy - S.ty) / S.z;
  setView(z, sx - wx * z, sy - wy * z);
}
const zoomTo = (z) => zoomAt(stage.clientWidth / 2, stage.clientHeight / 2, z / S.z);

function pageBounds() {
  const ids = idsOnPage();
  return union(ids.map((id) => itemBox(id)));
}

// open: the page as it first opens. On a phone it opens whole, as Fit does, nothing cut off at the right; only when
// that is too small to read anything (under SMALL), on its first section (top row, leftmost), whole, if it has one.
const SMALL = 0.25;
function firstSection() {
  const secs = idsOnPage().map((id) => [id, S.shown.items[id]]).filter(([, it]) => it?.kind === "section" && !it.parent).map(([id]) => itemBox(id)).filter(Boolean);
  if (!secs.length) return null;
  const top = Math.min(...secs.map((b) => b.y)), row = secs.filter((b) => b.y < top + Math.min(...secs.filter((x) => x.y === top).map((x) => x.h)) / 2);
  return row.sort((p, q) => p.x - q.x)[0];
}
function fit(now = true, { open = false, box = null } = {}) {
  const u = box || pageBounds();
  const vw = EXPORT_H ? EXPORT_W : stage.clientWidth, vh = EXPORT_H || stage.clientHeight;
  if (!u) { setView(1, vw / 2, vh / 2 - 40, now); return; }
  // ?export (lib/export.mjs): the page alone, fitted to the window with a small margin.
  const exp = EXPORTING, narrow = !exp && vw < 640;
  const pad = exp ? 40 : narrow ? 16 : 80, bar = exp ? 0 : narrow ? 70 : 60;
  const z = Math.min(box ? 2 : 1, (vw - 2 * pad) / Math.max(1, u.w), (vh - 2 * pad - bar) / Math.max(1, u.h));
  if (open && narrow && z < SMALL && !box) {
    const sec = firstSection();
    if (sec && (sec.w < u.w - 1 || sec.h < u.h - 1)) return fit(now, { box: sec });
  }
  setView(z, (vw - u.w * z) / 2 - u.x * z, (vh - bar - u.h * z) / 2 - u.y * z, now);
}

// Full screen is how a board is presented: with nothing picked, → and ← (↓ and ↑) go from section to section, in
// reading order (rows from the top, left to right in a row), each one filling the screen, as Miro's frames do. Before
// the first and after the last: the whole board. A board without sections: the keys do nothing here.
let presentAt = -1;
function presentKey(e) {
  if (!document.body.classList.contains("oa-full")) { presentAt = -1; return false; }
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || (E && E.selection().length)) return false;
  const fwd = e.key === "ArrowRight" || e.key === "ArrowDown", back = e.key === "ArrowLeft" || e.key === "ArrowUp";
  if (!fwd && !back) return false;
  const secs = Object.entries(S.shown.items).filter(([, it]) => it.kind === "section" && !it.parent && pageOf(it) === S.pageId)
    .map(([id]) => itemBox(id)).filter(Boolean);
  if (!secs.length) return false;
  // rows: a section starts a new row when it begins below the middle of the row's first one
  secs.sort((a, b) => a.y - b.y);
  const rows = [];
  for (const b of secs) { const r = rows.find((x) => b.y < x[0].y + x[0].h / 2); if (r) r.push(b); else rows.push([b]); }
  const list = rows.flatMap((r) => r.sort((a, b) => a.x - b.x));
  presentAt = Math.min(presentAt, list.length) + (fwd ? 1 : -1);
  if (presentAt < 0 || presentAt >= list.length) { presentAt = presentAt < 0 ? -1 : list.length; fit(); return true; }
  fit(true, { box: list[presentAt] });
  return true;
}

// ---------- the page list (page-list.js): switch, add, nest, rename, duplicate, move and delete pages

let PL = null;
function pageList() {
  PL ||= initPageList({
    kind: "whiteboard", id: S.a.id, nested: true,
    pages: () => S.shown.pages, current: () => S.pageId, readOnly: () => S.readOnly,
    counts() {
      const counts = {};
      for (const it of Object.values(S.shown.items)) counts[pageOf(it)] = (counts[pageOf(it)] || 0) + 1;
      return Object.fromEntries(Object.entries(counts).map(([k, n]) => [k, `${n} item${n === 1 ? "" : "s"}`]));
    },
    held(ids) {
      const set = new Set(ids);
      return { items: Object.values(S.shown.items).filter((it) => set.has(pageOf(it))).length };
    },
    // What the pages hold as shown here: what somebody put there since is said when they are deleted (board-ops.js).
    saw: (ids) => Object.fromEntries(Object.entries(S.data.items).filter(([, it]) => ids.includes(pageOf(it))).map(([id, it]) => [id, wordsOfItem(it)])),
    commit: (ops, opts) => sync.commit(ops, opts),
    go: (id) => go(id),
    // On a phone the page's named sections are in the list too, top to bottom, a tap centres one.
    boards: (pid) => Object.entries(S.shown.items).filter(([, it]) => it.kind === "section" && it.title?.trim() && pageOf(it) === pid)
      .sort(([, a], [, b]) => (a.y - b.y) || (a.x - b.x)).map(([id, it]) => ({ id, name: it.title.trim() })),
    goBoard: (id) => showItem(id),
    duplicate: async (id) => duplicatePageOps(S.data, id),
  });
  return PL;
}
function renderPageList() { pageList().render(); }
function togglePages(open) { pageList().toggle(open); }

function toggleZoomMenu(open) {
  const m = $("#zoom-menu");
  open = open ?? m.hidden;
  m.hidden = !open;
  $("#zoom-button").setAttribute("aria-expanded", String(open));
  if (open && $("#zoom-button").matches(":focus-visible")) m.querySelector("button")?.focus();
}

function bindUi() {
  $("#page-button").addEventListener("click", (e) => { e.stopPropagation(); togglePages(); });
  $("#zoom-button").addEventListener("click", (e) => { e.stopPropagation(); toggleZoomMenu(); });
  $("#zoom-menu").addEventListener("click", (e) => {
    const v = e.target.closest("button")?.dataset.zoom;
    if (!v) return;
    toggleZoomMenu(false);
    if (v === "in") zoomTo(S.z * 1.25);
    else if (v === "out") zoomTo(S.z / 1.25);
    else if (v === "fit") fit();
    else zoomTo(Number(v));
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest?.("#page-list, .menu, dialog")) togglePages(false);
    if (!e.target.closest?.("#zoom-menu")) toggleZoomMenu(false);
  });
  // An iPad turned, or a window made wider or narrower: what was in the middle stays in the middle (as in a design).
  let shownAt = null;
  const keepCentre = () => {
    const was = shownAt, now = shownAt = { w: stage.clientWidth, h: stage.clientHeight };
    if (!was || !was.w || !now.w || was.w === now.w) return;      // (only the height: a phone's bars or keyboard)
    const v = recentred({ z: S.z, tx: S.tx, ty: S.ty, ...was }, now);
    setView(v.z, v.tx, v.ty, true);
  };
  window.addEventListener("resize", () => { keepCentre(); frame(); });
  if (typeof ResizeObserver === "function") new ResizeObserver(keepCentre).observe(stage);
  keepCentre();
  // Two fingers on a touch screen zoom around the point between them and pan as it moves (pinch.js), also from the
  // words being typed: a lone finger there is the text's, as its press goes on to it.
  pinchGesture({
    stage, view: () => S, setView: (z, tx, ty) => setView(z, tx, ty), zoomAt, min: MIN_Z, max: MAX_Z,
    skip: ".wb-pop, .pop, .menu, input, textarea",
  });
  // Scroll pans; pinch, or ⌘ or Ctrl with the wheel, zooms around the pointer.
  stage.addEventListener("wheel", (e) => {
    if (e.target.closest?.(".wb-pop, [contenteditable='plaintext-only'], [contenteditable='true']")) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stage.clientHeight : 1;
    const r = stage.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX - r.left, e.clientY - r.top, wheelZoom(e, stage.clientHeight));
    else setView(S.z, S.tx - e.deltaX * unit, S.ty - e.deltaY * unit);
    E?.scrolled?.();
  }, { passive: false });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !composing(e)) { togglePages(false); toggleZoomMenu(false); }
    if (e.target.closest?.("input, select, textarea, [contenteditable], .menu, dialog") || composing(e)) return;
    const is = pressed("whiteboard", e);
    if (is.has("zoom100")) { e.preventDefault(); zoomTo(1); }
    else if (is.has("zoomIn")) { e.preventDefault(); zoomTo(S.z * 1.25); }
    else if (is.has("zoomOut")) { e.preventDefault(); zoomTo(S.z / 1.25); }
    else if (is.has("fit")) { e.preventDefault(); fit(); }
    else if (is.has("zoomSel")) {      // what is picked, up to 200%; nothing picked: the board
      e.preventDefault();
      const box = union((E ? E.selection() : []).map((id) => itemBox(id)));
      fit(true, { box });
    }
    else if (presentKey(e)) e.preventDefault();
    else if (is.has("nextPage") || is.has("prevPage")) {
      const pages = S.shown.pages;
      const i = pages.findIndex((p) => p.id === S.pageId) + (is.has("nextPage") ? 1 : -1);
      if (pages[i]) { e.preventDefault(); go(pages[i].id); }
    }
  });
}

// ---------- ?perf: frames per second and items drawn

function startPerf() {
  const box = document.createElement("div");
  box.id = "perf";
  document.body.append(box);
  let frames = 0, t0 = performance.now();
  const samples = [];
  const tick = (t) => {
    frames++;
    if (t - t0 >= 500) {
      const fps = Math.round(frames * 1000 / (t - t0));
      samples.push(fps);
      if (samples.length > 120) samples.shift();
      frames = 0; t0 = t;
      box.textContent = `${fps} fps · ${S.els.size} items drawn of ${idsOnPage().length} on this page · ${Math.round(S.z * 1000) / 10}%`;
      box.classList.toggle("slow", fps < 50);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.openRender.fpsSamples = samples;
}

// ---------- what the editor works with

const api = {
  S, stage, world, CLIENT, hooks, settled: () => settled(),
  get readOnly() { return S.readOnly; },
  get user() { return S.user; },
  toWorld(cx, cy) {
    const r = stage.getBoundingClientRect();
    return { x: (cx - r.left - S.tx) / S.z, y: (cy - r.top - S.ty) / S.z };
  },
  toScreen(x, y) { return { x: x * S.z + S.tx, y: y * S.z + S.ty }; },
  setView, zoomAt, zoomTo, fit, render, preview, pageOf, go,
  commit: (ops, opts) => sync.commit(ops, opts), undo: () => sync.undo(), redo: () => sync.redo(), dropLastUndo: (ops) => sync.dropLastUndo(ops),
  lastStep: () => S.undo.at(-1) || null,      // the step an Undo now takes back
  idsOnPage: () => idsOnPage(), itemBox: (id) => itemBox(id), routeOf: (id) => S.routes.get(id) || null,
  el: (id) => S.els.get(id)?.el || null, assetUrl, pageInfo,
  // A mention, a link or a card opens its page.
  openPage(pid) { if (pageInfo(pid)) go(pid); else toast("That page was deleted"); },
  boxFor: (b) => (k) => itemBox(k, b),
  setEditing(id) { S.editing = id; },
  hide(ids) { S.hidden = new Set(ids); render(); },
  measure(id) {
    const el = S.els.get(id)?.el;
    if (el && S.shown.items[id]?.kind === "text") S.measured.set(id, { w: el.offsetWidth, h: el.offsetHeight });
  },
  async upload(file, ext = null) {
    try { file = await webPicture(file, { most: await mostFor(file) }); await fitsHere(file); } catch (e) { throw new Error(`Couldn't add ${file.name || "it"}: ${e.message}`); }
    const buf = await file.arrayBuffer();
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
    ext ||= ({ "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "video/ogg": "ogv", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg", "image/avif": "avif" })[file.type] || "png";
    const rel = `assets/${hash}.${ext}`;
    const res = await fetch(`/api/artifacts/${encodeURIComponent(S.a.id)}/files/${rel}`, { method: "PUT", body: buf, headers: { "content-type": "application/octet-stream" } });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "Couldn't save the file. Try again.");
    return rel;
  },
};

// ---------- what comments.js works with

export function commentHost() {
  const r = () => stage.getBoundingClientRect();
  return {
    kind: "whiteboard", stage, get readOnly() { return S.readOnly; },
    toWorld: (cx, cy) => api.toWorld(cx, cy),
    toScreen: (x, y) => api.toScreen(x, y),
    z: () => S.z,
    pageId: () => S.pageId,
    pages: () => S.shown.pages,
    go: (pageId) => go(pageId, true, true),
    centerOn(x, y, z = S.z) { setView(z, r().width / 2 - x * z, r().height / 2 - y * z, true); },
    board: () => null,
    note: () => null,
    item(id) {
      const it = S.shown.items[id];
      if (!it) return null;
      const box = itemBox(id);
      if (!box) return null;
      return { x: box.x, y: box.y, box, kind: it.kind, shape: it.shape, text: it.text || it.title || it.label || "", page: pageOf(it) };
    },
    hit: (w) => E?.hit(w) ?? null,
    // What a comment's area can sit on, from back to front; an arrow is its ends'.
    areas: () => idsOnPage().filter((id) => S.shown.items[id].kind !== "connector").map((id) => ({ item: id, box: itemBox(id), in: S.shown.items[id].parent || null })).filter((x) => x.box),
    panTap: (e, onTap) => E?.panTap(e, onTap),
    endPan: () => E?.cancel(),
    panBy: (dx, dy) => setView(S.z, S.tx + dx, S.ty + dy),
    // A comment moved: a step of this page's undo list (wb-sync.js).
    recordUndo: (step, label) => sync.record(step, label),
    onView: (fn) => on("view", fn),
    onRender: (fn) => on("render", fn),
    focusOpen: () => false,
    clearSelection: () => E?.select([]),
  };
}

// Edits of this page on their way to the server (agent-live.js waits for them before it undoes anything).
export const saving = () => S.pending.length > 0 || S.sending;
// What was just typed is saved: turn-menu.js waits for it.
export const settled = () => { if (!S.readOnly) { E.finishTyping(); PL?.finishTyping(); } return sync.Q.settled(); };

// What the side panel (panel.js) and the title menu work with.
const editHistory = { undo: () => sync.undo(), redo: () => sync.redo(), get canUndo() { return S.undo.length > 0 && !S.readOnly; }, get canRedo() { return S.redo.length > 0 && !S.readOnly; } };
export function panelHost() {
  return {
    kind: "whiteboard",
    get readOnly() { return S.readOnly; },
    pageId: () => S.pageId,
    items: () => idsOnPage().map((id) => ({ id, it: S.shown.items[id] })),
    selection: () => (E ? E.selection() : []),
    select: (ids) => E?.select(ids),
    show: (id) => showItem(id),
    onRender: (fn) => on("render", fn),
  };
}
// Find: the items on every page whose words hold q, this page's first, each with the page it is on.
export function findIn(q) {
  const out = [];
  const needle = q.toLowerCase();
  const b = S.shown;
  const pages = b.pages;
  const many = pages.length > 1;
  const at = pages.findIndex((p) => p.id === S.pageId);
  const order = pages.map((p, i) => ({ p, i })).sort((x, y) => (x.i === at ? -1 : y.i === at ? 1 : x.i - y.i));
  for (const { p } of order) {
    for (const id of ordered(b)) {
      const it = b.items[id];
      if (pageOfItem(b, it) !== p.id) continue;
      const cells = it.kind === "table" && Array.isArray(it.rows) ? it.rows.flat() : [];
      const words = [it.text, it.title, it.label, ...cells].filter(Boolean).join(" ");
      if (words && words.toLowerCase().includes(needle)) out.push({ id, words, page: p.id, pageName: many ? p.name : null });
    }
  }
  return out;
}
// Show an item found: its page first.
export function showFound(id) {
  const it = S.shown.items[id];
  if (!it) return;
  const p = pageOf(it);
  if (p !== S.pageId) go(p);
  showItem(id);
}

window.openRender = {
  get view() { return { z: S.z, tx: S.tx, ty: S.ty, page: S.pageId }; },
  setView: (z, tx, ty) => setView(z, tx, ty, true), fit, zoomTo, bounds: pageBounds, refresh, refreshIfChanged,
  centerOn(x, y, z = S.z) { setView(z, stage.clientWidth / 2 - x * z, stage.clientHeight / 2 - y * z, true); },
  get board() { return S.shown; },
  get selection() { return E ? E.selection() : []; },
  stats: () => ({ items: idsOnPage().length, drawn: S.els.size, z: S.z }),
};

export { editHistory as history };
