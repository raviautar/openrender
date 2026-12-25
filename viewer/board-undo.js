// OpenRender whiteboards: undo takes back what a batch of ops changed, and only that. What an agent or another person
// did meanwhile stays: an item they moved, wrote in or joined something to, a page they put things on.
//
//   undoOf(was, now)      the op that takes a board from now back to was, or null when they are the same
//   undoBoard(b, op, how) applies it to a board as it is by then (board-ops.js does, on the page and on the server)
//
// The op, undo.board, holds only what the batch touched:
//   set    {<id>: {was, now}}   the fields changed on an item; one goes back where it still is as the batch left it.
//                               An item's place and size go back together or not at all
//   back   {<id>: item}         removed items, which come back
//   go     {<id>: item}         added items, which go, unless they were changed since or something else hangs on them
//   place  {<id>: {was, now?}}  where they stood in the stack: {below, above, at}
//   pages  {set, back, go, place}   the same for pages; first: the first page then (an item that names no page is on it)
// The undoOf of an undo does it again, so redo is as careful.

import { subtreeIds, tidyPages } from "./canvas-ops.js";
import { renameRefs, mapItemWords } from "./page-refs.js";
import { dict, own } from "./own.js";
import { words3 } from "./words3.js";

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const filled = (o) => Object.keys(o).length > 0;
export function same(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return a == null && b == null;
  if (typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) return false;
  return true;
}

// Items in stacking order, as board-ops.js's ordered().
function stack(b) {
  const seen = new Set(b.order.filter((id) => b.items[id]));
  return [...seen, ...Object.keys(b.items).filter((id) => !seen.has(id))];
}

// ---------- what changed

// The ids of b that stand elsewhere than in a, as few as explain it: all but the longest run still in a's order.
function movedIds(a, b) {
  const at = new Map(a.map((id, i) => [id, i]));
  const both = b.filter((id) => at.has(id));
  const tails = [], prev = new Array(both.length).fill(-1);
  both.forEach((id, i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (at.get(both[tails[m]]) < at.get(id)) lo = m + 1; else hi = m; }
    if (lo) prev[i] = tails[lo - 1];
    tails[lo] = i;
  });
  const stay = new Set();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) stay.add(both[i]);
  return both.filter((id) => !stay.has(id));
}
const spot = (list, i) => ({ below: list[i - 1] ?? null, above: list[i + 1] ?? null, at: i });

// was, now: {<id>: thing}; a, z: their ids in order.
function diff(was, now, a, z) {
  const out = { set: {}, back: {}, go: {}, place: {} };
  const ia = new Map(a.map((id, i) => [id, i])), iz = new Map(z.map((id, i) => [id, i]));
  for (const id of z) if (!was[id]) out.go[id] = clone(now[id]);
  for (const id of a) {
    const x = was[id], y = now[id];
    if (!y) { out.back[id] = clone(x); out.place[id] = { was: spot(a, ia.get(id)) }; continue; }
    const w = {}, n = {};
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (!same(own(x, k), own(y, k))) { w[k] = clone(own(x, k)) ?? null; n[k] = clone(own(y, k)) ?? null; }
    if (filled(w)) out.set[id] = { was: w, now: n };
  }
  for (const id of movedIds(a, z)) out.place[id] = { was: spot(a, ia.get(id)), now: spot(z, iz.get(id)) };
  for (const k of Object.keys(out)) if (!filled(out[k])) delete out[k];
  return filled(out) ? out : null;
}
const pageMap = (b) => dict(Object.fromEntries(b.pages.map((p) => [p.id, p])));

export function undoOf(was, now) {
  const items = diff(was.items, now.items, stack(was), stack(now));
  const pages = diff(pageMap(was), pageMap(now), was.pages.map((p) => p.id), now.pages.map((p) => p.id));
  if (!items && !pages) return null;
  return { op: "undo.board", first: was.pages[0]?.id, ...items, ...(pages ? { pages } : {}) };
}

// ---------- taking it back

const PLACE = ["x", "y", "w", "h", "d", "page", "parent"];
const TABLE = ["rows", "cols", "fills", "heat", "w", "h"];
const size = (rows) => (Array.isArray(rows) ? rows.map((r) => (Array.isArray(r) ? r.length : 0)).join() : "");

// One field back to what it was: whole where it is still as it was left; of a table's words and cell fills, those cells
// that are.
function backTo(k, cur, was, now) {
  if (same(cur, now)) return was;
  if (k === "rows" && size(cur) === size(now) && size(was) === size(now)) {
    return cur.map((r, i) => r.map((c, j) => (c === now[i][j] ? was[i][j] : c)));
  }
  // Words someone wrote since: only this batch's own come out, theirs stay (words3.js); both changed the same: left.
  if ((k === "text" || k === "title" || k === "label") && typeof cur === "string" && typeof now === "string") {
    const back = words3(now, was ?? "", cur);
    return back ?? cur;
  }
  if (k === "fills") {
    const out = { ...cur };
    for (const c of new Set([...Object.keys(was || {}), ...Object.keys(now || {})])) if (same(cur?.[c], now?.[c])) { if (was?.[c] == null) delete out[c]; else out[c] = was[c]; }
    return filled(out) ? out : null;
  }
  return cur;
}

// The item with its part of the undo done. can(key, value): whether a field may go back to that value.
function revertItem(it, { was, now }, can) {
  const out = { ...it };
  const put = (k, v) => { if (v == null) delete out[k]; else out[k] = clone(v); };
  const locked = it.locked && !("locked" in now && same(it.locked, now.locked));      // someone locked it since
  const table = it.kind === "table" && "rows" in now && size(was.rows) !== size(now.rows);
  // A sticky, shape or text turned into another kind goes back whole, or not at all.
  const units = "kind" in now ? [Object.keys(now)] : [
    table ? TABLE : [],
    [...PLACE, ...(it.kind === "sticker" ? ["size"] : [])].filter((k) => !(table && TABLE.includes(k))),
  ];
  const done = new Set(units.flat());
  for (const unit of units) {
    const keys = unit.filter((k) => k in now);
    // (an arrow is on the page of what it joins, locked or not)
    if (locked && keys.some((k) => k !== "parent" && !(k === "page" && it.kind === "connector"))) continue;
    if (keys.every((k) => same(it[k], now[k]))) for (const k of keys) if (can(k, was[k] ?? null)) put(k, was[k]);
  }
  for (const k of Object.keys(now)) {
    if (done.has(k) || k === "kind" || (locked && (k === "from" || k === "to"))) continue;
    const v = backTo(k, it[k], was[k] ?? null, now[k]);
    if (!same(v, it[k]) && can(k, v ?? null)) put(k, v);
  }
  return out;
}

// The moved ones of a list that still stand where the batch left them.
function stillThere(list, place = {}) {
  const at = new Map(list.map((id, i) => [id, i]));
  return Object.keys(place).filter((id) => {
    const n = place[id].now, i = at.get(id);
    return n && i != null && ((list[i - 1] ?? null) === n.below || (list[i + 1] ?? null) === n.above);
  });
}
// The list with these ids put back where they stood: right above what was below them, else right below what was above.
function putBack(list, place, ids) {
  const take = new Set(ids);
  const out = list.filter((id) => !take.has(id));
  for (const id of [...ids].sort((a, b) => place[a].was.at - place[b].was.at)) {
    const { below, above, at } = place[id].was;
    const b = below == null ? -1 : out.indexOf(below), a = above == null ? -1 : out.indexOf(above);
    out.splice(b >= 0 ? b + 1 : a >= 0 ? a : below == null ? 0 : Math.min(at, out.length), 0, id);
  }
  return out;
}

// fits(id, item): whether an item can stand on the board like that.
export function undoBoard(b, op, { fits = () => true } = {}) {
  const set = op.set || {}, back = op.back || {}, go = op.go || {}, pages = op.pages || {};
  const pageAt = (id) => b.pages.findIndex((p) => p.id === id), hasPage = (id) => pageAt(id) >= 0;
  // Items that name no page get theirs for now, so none changes page with the order of the pages.
  const bare = new Set(), first0 = b.pages[0].id;
  for (const [id, it] of Object.entries(b.items)) if (it.page === undefined) { it.page = first0; bare.add(id); }
  const order0 = stack(b), still = stillThere(order0, op.place);
  const pageIds = b.pages.map((p) => p.id), pagesStill = stillThere(pageIds, pages.place);

  // Pages that come back, at the end until their place is found below.
  const pagesBack = Object.keys(pages.back || {}).filter((id) => !hasPage(id));
  for (const id of pagesBack) b.pages.push({ ...clone(pages.back[id]), id });

  // Items that come back: connectors last, once what they join is there.
  const isConn = (id) => back[id].kind === "connector";
  const itemsBack = [];
  for (const id of Object.keys(back).sort((x, y) => isConn(x) - isConn(y))) {
    if (b.items[id]) continue;
    const it = clone(back[id]);
    if (it.page === undefined) { it.page = op.first; bare.add(id); }
    if (!hasPage(it.page) || [it.from, it.to].some((e) => e?.item != null && !b.items[e.item])) continue;
    b.items[id] = it;
    itemsBack.push(id);
  }
  for (const id of itemsBack) {
    const it = b.items[id];
    if (it.parent !== undefined && b.items[it.parent]?.kind !== "section") delete it.parent;
    if (!fits(id, it)) delete b.items[id];
  }

  // The changed items with that taken back. What is joined to an added item that stays, stays joined to it.
  const isSection = (id) => b.items[id]?.kind === "section";
  const reverted = (stays) => {
    const out = new Map();
    for (const [id, s] of Object.entries(set)) {
      const it = b.items[id];
      if (!it) continue;
      const was = s.was.parent != null && (s.was.parent === id || !isSection(s.was.parent)) ? { ...s.was, parent: null } : s.was;
      const next = revertItem(it, { was, now: s.now }, (k, v) => {
        if (k === "parent") return !stays(it.parent);
        if (k === "from" || k === "to") return !stays(it[k]?.item) && isObj(v) && (v.item == null || !!b.items[v.item]);
        return k !== "page" || hasPage(v ?? op.first);
      });
      const onFirst = next.page === undefined;
      if (onFirst) next.page = op.first;
      if (!fits(id, next)) continue;
      out.set(id, next);
      if (onFirst) bare.add(id);
    }
    return out;
  };

  // Added items go, but one that was changed since stays, and so does what something that stays hangs on. One whose
  // section was taken away meanwhile, so that it came in in no section (board-ops.js item.add), wasn't changed by that.
  const asLeft = (id) => {
    const it = { ...b.items[id], page: null };
    if (it.parent === undefined && go[id].parent != null && !b.items[go[id].parent]) it.parent = go[id].parent;
    return it;
  };
  const goes = new Set(Object.keys(go).filter((id) => b.items[id] && same(asLeft(id), { ...go[id], page: null }) && b.items[id].page === (go[id].page ?? op.first)));
  const free = reverted(() => false);
  for (let again = true; again;) {
    again = false;
    for (const id of Object.keys(b.items)) {
      if (goes.has(id)) continue;
      const it = free.get(id) || b.items[id];
      for (const on of [it.parent, it.from?.item, it.to?.item]) if (on != null && goes.delete(on)) again = true;
    }
  }
  for (const [id, next] of reverted((on) => on != null && Object.hasOwn(go, on) && !goes.has(on))) b.items[id] = next;
  for (const id of goes) delete b.items[id];

  for (const [id, s] of Object.entries(pages.set || {})) {
    const p = b.pages[pageAt(id)];
    if (!p) continue;
    const next = { ...p };
    for (const k of Object.keys(s.now)) {
      if (!same(p[k], s.now[k])) continue;
      if (k === "parent" && s.was[k] != null && (!hasPage(s.was[k]) || subtreeIds(b.pages, id).includes(s.was[k]))) continue;
      if (s.was[k] == null) delete next[k]; else next[k] = clone(s.was[k]);
    }
    if (typeof next.name !== "string" || !next.name.trim()) continue;
    b.pages[pageAt(id)] = next;
    if (next.name !== p.name) for (const [k, it] of Object.entries(b.items)) b.items[k] = mapItemWords(it, (t) => renameRefs(t, id, next.name));
  }
  // Added pages go once nothing is on or under them; one that was renamed or moved under another page since stays.
  const goPages = new Set(Object.keys(pages.go || {}).filter((id) => hasPage(id) && same(b.pages[pageAt(id)], pages.go[id])));
  for (const it of Object.values(b.items)) goPages.delete(it.page);
  for (let again = true; again;) {
    again = false;
    for (const p of b.pages) if (!goPages.has(p.id) && p.parent != null && goPages.delete(p.parent)) again = true;
  }
  if (goPages.size < b.pages.length) b.pages = b.pages.filter((p) => !goPages.has(p.id));

  const list = order0.filter((id) => b.items[id]);
  b.order = putBack(list, op.place || {}, [...itemsBack.filter((id) => b.items[id]), ...still.filter((id) => b.items[id])]);
  const byId = pageMap(b);
  for (const p of b.pages) if (p.parent != null && !byId[p.parent]) delete p.parent;
  b.pages = tidyPages(putBack(pageIds.filter((id) => byId[id]), pages.place || {}, [...pagesBack.filter((id) => byId[id]), ...pagesStill.filter((id) => byId[id])]).map((id) => byId[id]));
  for (const id of bare) if (b.items[id]?.page === b.pages[0].id) delete b.items[id].page;
}
