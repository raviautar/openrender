// A whiteboard in random orders: two people, two windows and an agent on the same stickies, arrows, sections, tables and
// pages, with everything test/random-world.mjs lets go wrong, on a computer's server and on the hosted one's two
// instances. The page is viewer/wb-sync.js; its edits are made as wb-edit.js, wb-more.js and page-list.js make them.
//   SEEDS=2000 FROM=1 node --test test/board-random.test.mjs       more of them
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createBoardSync } from "../viewer/wb-sync.js";
import { applyBoardOps, normalize, ordered, pageOfItem, pasteOps, duplicatePageOps, subtreeIds, cellNow, wordsOfItem } from "../viewer/board-ops.js";
import { seeds, wordsOf, same } from "./random-world.mjs";

const clone = (v) => JSON.parse(JSON.stringify(v));
const itemsOn = (b, page) => ordered(b).filter((k) => pageOfItem(b, b.items[k]) === page);
const FIELD = { sticky: "text", text: "text", shape: "text", section: "title", connector: "label" };
const arrowsOf = (b, id) => Object.keys(b.items).filter((k) => b.items[k].kind === "connector" && (b.items[k].from?.item === id || b.items[k].to?.item === id));

// Words changed as somebody typing changes them -> {text, adds, removes}
export function retype(R, from, w) {
  const parts = String(from || "").split(" ").filter(Boolean), at = R.int(parts.length + 1), how = R();
  const adds = [], removes = [];
  if (how < 0.72 || !parts.length) { adds.push(w.word()); parts.splice(R() < 0.5 ? parts.length : at, 0, adds[0]); }
  else { const i = R.int(parts.length); removes.push(...wordsOf(parts[i])); if (how < 0.88) { adds.push(w.word()); parts[i] = adds[0]; } else parts.splice(i, 1); }
  return { text: parts.join(" "), adds, removes };
}

export const BOARD = {
  type: "whiteboard", ops: "board/ops",
  start(R, w) {
    const words = [], word = () => { const x = w.word(); words.push(x); return x; };
    const sticky = (x) => ({ kind: "sticky", page: "p1", x, y: 0, w: 180, h: 180, text: `${word()} ${word()}` });
    return { ops: [
      { op: "page.add", page: { id: "p2", name: w.name() } },
      { op: "item.add", id: "sec", item: { kind: "section", page: "p1", x: -400, y: 400, w: 1200, h: 600, title: word() } },
      { op: "item.add", id: "s1", item: sticky(0) }, { op: "item.add", id: "s2", item: sticky(300) },
      { op: "item.add", id: "s3", item: { ...sticky(0), y: 500, parent: "sec" } },
      { op: "item.add", id: "c1", item: { kind: "connector", page: "p1", from: { item: "s1" }, to: { item: "s2" }, label: word() } },
      { op: "item.add", id: "t1", item: { kind: "table", page: "p1", x: 0, y: 1200, w: 360, h: 108, rows: [[word(), word()], [word(), word()], [word(), word()]] } },
    ], adds: words };
  },
  parse: (files) => normalize(JSON.parse(files["whiteboard.json"] || '{"v":2}')),
  alike(shown, now) {
    if (!same(shown.pages, now.pages)) return `pages ${JSON.stringify(shown.pages)} | ${JSON.stringify(now.pages)}`;
    for (const id of new Set([...Object.keys(shown.items), ...Object.keys(now.items)])) if (!same(shown.items[id], now.items[id])) return `${id} ${JSON.stringify(shown.items[id])} | ${JSON.stringify(now.items[id])}`;
    return same(ordered(shown), ordered(now)) ? null : `order ${ordered(shown)} | ${ordered(now)}`;
  },
  check(b) {
    const bad = [], pages = new Set(b.pages.map((p) => p.id));
    if (new Set(b.order).size !== b.order.length) bad.push("the order names something twice");
    for (const id of b.order) if (!b.items[id]) bad.push(`the order names ${id}, which isn't there`);
    for (const [id, it] of Object.entries(b.items)) {
      if (it.page !== undefined && !pages.has(it.page)) bad.push(`${id} is on page ${it.page}, which isn't there`);
      if (it.parent !== undefined) { const s = b.items[it.parent]; if (s?.kind !== "section") bad.push(`${id} sits in ${it.parent}, which is no section`); else if (pageOfItem(b, s) !== pageOfItem(b, it)) bad.push(`${id} sits in a section on another page`); }
      for (let p = it.parent, n = 0; p; p = b.items[p]?.parent) if (p === id || n++ > 50) { bad.push(`${id} sits in itself`); break; }
      for (const e of it.kind === "connector" ? [it.from, it.to] : []) if (e?.item != null) { if (!b.items[e.item]) bad.push(`arrow ${id} holds on to ${e.item}, which is gone`); else if (pageOfItem(b, b.items[e.item]) !== pageOfItem(b, it)) bad.push(`arrow ${id} is on another page than ${e.item}`); }
      if (it.kind === "table" && new Set(it.rows.map((r) => r.length)).size > 1) bad.push(`table ${id} has rows of ${it.rows.map((r) => r.length)}`);
      if (it.kind === "table" && it.cols && it.cols.length !== it.rows[0].length) bad.push(`table ${id} has ${it.cols.length} widths for ${it.rows[0].length} columns`);
    }
    for (const p of b.pages) if (p.parent && !pages.has(p.parent)) bad.push(`page ${p.id} is under ${p.parent}, which isn't there`);
    return bad;
  },
  others(a, b, ops, note) {
    if (/"op":"(page\.|item\.copy)|"pages":\{/.test(ops)) return [];
    const named = (id) => ops.includes(`"${id}"`), out = [];
    for (const id of new Set([...Object.keys(a.items), ...Object.keys(b.items)])) {
      if (named(id) || same(a.items[id], b.items[id])) continue;
      const it = a.items[id] || b.items[id];
      if (note.includes(`connector ${id} is removed`) || note.includes(`${id} is on page`)) continue;
      const held = [it.from?.item, it.to?.item];          // (an arrow goes along with what it holds, also what stands in a section)
      if ([...held, it.parent, ...held.map((k) => a.items[k]?.parent)].some((k) => k && named(k))) continue;
      if (/"op":"ungroup"/.test(ops) && Object.keys(a.items).some((k) => named(k) && a.items[k].group === it.group)) continue;
      out.push(`${id}: ${JSON.stringify(a.items[id])} -> ${JSON.stringify(b.items[id])}`);
    }
    return out;
  },

  // ---------- a page

  open(w, p) {
    const S = { readOnly: false, pageId: "p1" };
    let n = 0, typing = null, seenAt = null;
    const sync = createBoardSync({ S, id: w.id, client: p.client, session: p.session, toast: p.toast, retry: () => 2 ** 30, read: () => p.get("board"), queue: p.queue,
      changed() { if (S.data && !S.data.pages.some((x) => x.id === S.pageId)) S.pageId = S.data.pages[0].id; } });
    p.noted(sync.Q);
    const newId = () => `${p.name}-${++n}`;
    const commit = (e, opts) => { p.now = e; try { return sync.commit(e.ops, { label: e.label, ...opts }) ? e.label : null; } finally { p.now = null; } };
    // Typing (wb-edit.js startEdit, wordsOps, backWith; wb-more.js editCell, cellOps): begun on what is there, put in when it ends.
    function typeOn() {
      typing.edit = (({ text, adds, removes }) => { typing.text = text; typing.adds.push(...adds.filter((x) => text.includes(x))); typing.removes.push(...removes.filter((x) => !typing.adds.includes(x))); typing.adds = typing.adds.filter((x) => text.includes(x)); })(retype(w.R, typing.text, w));
    }
    function typed() {
      const ed = typing, it = S.data.items[ed.id];
      if (ed.text === ed.from) return [];
      if (ed.cell) {
        const [r, c] = ed.cell, old = clone(ed.was.rows);
        if (!it) { old[r][c] = ed.text; return back(ed, { rows: old }); }
        return cellNow(old, it.rows, r, c) ? [{ op: "table.cells", id: ed.id, cells: { [`${r},${c}`]: ed.text }, was: { rows: old } }] : [];
      }
      const value = ed.field === "label" && !ed.text.trim() ? null : ed.text;
      if (it) return ed.text === (it[ed.field] || "") ? [] : [{ op: "item.update", id: ed.id, set: { [ed.field]: value }, ...(typeof ed.from === "string" ? { was: { [ed.field]: ed.from } } : {}) }];
      return ed.text.trim() ? back(ed, { [ed.field]: value }) : [];
    }
    function back(ed, set) {
      const b = S.data, it = { ...clone(ed.was), ...set };
      if (!b.pages.some((x) => x.id === (it.page ?? b.pages[0].id)) || [it.from, it.to].some((e) => e?.item != null && !b.items[e.item])) return [];
      if (it.parent && b.items[it.parent]?.kind !== "section") delete it.parent;
      ed.again = wordsOf(it);
      return [{ op: "item.add", id: ed.id, item: it }];
    }
    function finish() {
      if (!typing) return null;
      const ops = typed(), ed = typing;
      typing = null;
      if (!ops.length) { if (ed.text !== ed.from) p.toast("It was deleted while you typed"); return null; }
      return commit({ ops, adds: ed.adds, removes: ed.removes, label: `types “${ed.text}” in ${ed.id}${ed.cell ? ` ${ed.cell}` : ""} (began on “${ed.from}”)` });
    }
    const EDITS = {
      add(R, b) {
        const id = newId(), kind = R.pick(["sticky", "sticky", "text", "shape"]), x = w.word();
        const secs = itemsOn(b, S.pageId).filter((k) => b.items[k].kind === "section");
        const parent = secs.length && R() < 0.3 ? R.pick(secs) : null;
        const item = { kind, page: S.pageId, x: R.int(2000), y: R.int(2000), w: 180, ...(kind === "text" ? {} : { h: 180 }), text: x, ...(kind === "shape" ? { shape: "rect" } : {}), ...(parent ? { parent } : {}) };
        return { ops: [{ op: "item.add", id, item }], adds: [x], label: `adds ${kind} ${id}` };
      },
      connect(R, b, on) {
        const ends = on.filter((k) => !["connector", "section"].includes(b.items[k].kind));
        if (ends.length < 2) return null;
        const [from, to] = R.some(ends, 1).concat(R.pick(ends)), id = newId(), x = w.word();
        return from === to ? null : { ops: [{ op: "item.add", id, item: { kind: "connector", page: S.pageId, from: { item: from }, to: R() < 0.2 ? { x: 5, y: 5 } : { item: to }, label: x } }], adds: [x], label: `connects ${from} to ${to}` };
      },
      reconnect(R, b, on) {
        const cs = on.filter((k) => b.items[k].kind === "connector"), ends = on.filter((k) => !["connector", "section"].includes(b.items[k].kind));
        if (!cs.length || !ends.length) return null;
        const id = R.pick(cs), to = R.pick(ends);
        return { ops: [{ op: "item.update", id, set: { [R.pick(["from", "to"])]: { item: to } } }], label: `hangs ${id} on ${to}` };
      },
      section(R, b, on) {
        const id = newId(), x = w.word(), inside = on.filter((k) => !b.items[k].parent && !["connector", "section"].includes(b.items[k].kind) && !b.items[k].locked), some = inside.length ? R.some(inside) : [];
        return { ops: [{ op: "item.add", id, item: { kind: "section", page: S.pageId, x: 0, y: 0, w: 900, h: 700, title: x } }, ...some.map((k) => ({ op: "item.update", id: k, set: { parent: id } }))], adds: [x], label: `a section ${id} around ${some}` };
      },
      move(R, b, on) {
        const free = on.filter((k) => b.items[k].kind !== "connector" && !b.items[k].locked);
        if (!free.length) return null;
        const ids = R.some(free), dx = R.int(900) - 400, secs = on.filter((k) => b.items[k].kind === "section" && !ids.includes(k)), sec = secs.length && R() < 0.4 ? R.pick(secs) : null;
        const all = new Set(ids); for (const k of all) for (const c of on) if (b.items[c].parent === k && !b.items[c].locked) all.add(c);
        const ops = [...all].map((k) => ({ op: "item.update", id: k, set: { x: b.items[k].x + dx, y: b.items[k].y + 7 } }));
        for (const k of ids) if (b.items[k].kind !== "section" && !(b.items[k].parent && all.has(b.items[k].parent)) && (sec || null) !== (b.items[k].parent || null)) ops.push({ op: "item.update", id: k, set: { parent: sec } });
        return { ops, label: `moves ${[...all]}${sec ? ` into ${sec}` : ""}` };
      },
      resize(R, b, on) {
        const free = on.filter((k) => ["sticky", "shape", "table", "section"].includes(b.items[k].kind) && !b.items[k].locked);
        if (!free.length) return null;
        const id = R.pick(free);
        return { ops: [{ op: "item.update", id, set: { x: b.items[id].x, y: b.items[id].y, w: 100 + R.int(500), h: 100 + R.int(500) } }], label: `resizes ${id}` };
      },
      look(R, b, on) {
        const free = on.filter((k) => ["sticky", "shape"].includes(b.items[k].kind));
        if (!free.length) return null;
        const ids = R.some(free), set = R.pick([{ fill: R.pick(["pink", "green", "blue"]) }, { bold: true }, { bold: null }, { locked: true }, { locked: null }]);
        return { ops: ids.map((id) => ({ op: "item.update", id, set })), label: `${JSON.stringify(set)} on ${ids}` };
      },
      turn(R, b, on) {
        const free = on.filter((k) => ["sticky", "shape", "text"].includes(b.items[k].kind) && !b.items[k].locked);
        if (!free.length) return null;
        const id = R.pick(free), kind = R.pick(["sticky", "shape", "text"].filter((k) => k !== b.items[id].kind));
        return { ops: [{ op: "item.update", id, set: { kind } }], label: `turns ${id} into a ${kind}` };
      },
      remove(R, b, on) {
        const gone = R.some(on.filter((k) => !b.items[k].locked)), conns = gone.filter((k) => b.items[k].kind === "connector"), rest = gone.filter((k) => !conns.includes(k)), removes = [];
        if (!gone.length) return null;
        const ops = conns.map((id) => ({ op: "item.remove", id, was: { label: b.items[id].label ?? "" } }));
        for (const id of rest) { const it = b.items[id], was = { arrows: arrowsOf(b, id), labels: Object.fromEntries(arrowsOf(b, id).map((k) => [k, b.items[k].label ?? ""])) }; for (const f of ["text", "title", "label"]) if (typeof it[f] === "string") was[f] = it[f]; if (it.kind === "table") was.rows = it.rows; ops.push({ op: "item.remove", id, was }); removes.push(...was.arrows); }
        // (wb-edit.js dedupeRemoves: an arrow that goes with what it hangs on isn't named)
        const hung = new Set(rest.flatMap((id) => arrowsOf(b, id)));
        return { ops: ops.filter((o) => !hung.has(o.id)), removes: [...new Set([...gone, ...removes])].flatMap((k) => wordsOf(b.items[k])), label: `deletes ${gone}` };
      },
      group(R, b, on) {
        const ids = R.some(on.filter((k) => b.items[k].kind !== "connector"), 4);
        return ids.length < 2 ? null : { ops: [{ op: "group", ids, group: `g${newId()}` }], label: `groups ${ids}` };
      },
      ungroup(R, b, on) { const g = on.filter((k) => b.items[k].group); return g.length ? { ops: [{ op: "ungroup", ids: R.some(g) }], label: "ungroups" } : null; },
      order(R, b, on) { const picked = R.some(on), rest = on.filter((k) => !picked.includes(k)); return { ops: [{ op: "order.set", order: R() < 0.5 ? rest.concat(picked) : picked.concat(rest) }], label: `restacks ${picked}` }; },
      paste(R, b, on) {
        const list = R.some(on).map((id) => ({ id, item: b.items[id] })), all = list.filter((c) => c.item.kind !== "connector");
        if (!all.length) return null;
        const { ops } = pasteOps(b, all, { page: S.pageId, dx: 40, dy: 40, itemIdOf: newId });
        return ops.length ? { ops, copies: wordsOf(all), label: `copies ${all.map((c) => c.id)}` } : null;
      },
      row(R, b, on) {
        const t = on.filter((k) => b.items[k].kind === "table" && !b.items[k].locked);
        if (!t.length) return null;
        return w.K.tableEdit(R, b, R.pick(t));
      },
      page(R, b) {
        const id = newId(), how = R(), pages = b.pages, one = R.pick(pages).id;
        if (how < 0.25) return { ops: [{ op: "page.add", page: { id, name: w.name(), ...(R() < 0.4 ? { parent: one } : {}) } }], label: `adds page ${id}` };
        if (how < 0.45) return { ops: [{ op: "page.update", id: one, set: { name: w.name() } }], label: `renames page ${one}` };
        if (how < 0.6) return { ops: [{ op: "page.move", id: one, at: R.int(3) }], label: `moves page ${one}` };
        if (how < 0.72) { const { ops } = duplicatePageOps(b, one, { pageIdOf: newId, itemIdOf: newId }); return { ops, copies: itemsOn(b, one).flatMap((k) => wordsOf(b.items[k])), label: `copies page ${one}` }; }
        if (how < 0.8) { const gone = subtreeIds(pages, one); return gone.length >= pages.length ? null : { ops: [{ op: "page.remove", id: one, force: true, was: Object.fromEntries(gone.flatMap((x) => itemsOn(b, x)).map((k) => [k, wordsOfItem(b.items[k])])) }], removes: gone.flatMap((x) => itemsOn(b, x)).flatMap((k) => wordsOf(b.items[k])), label: `deletes page ${one}` }; }
        S.pageId = one;
        return null;
      },
      topage(R, b, on) {
        const free = on.filter((k) => b.items[k].kind !== "connector" && !b.items[k].locked), to = R.pick(b.pages).id;
        if (!free.length || to === S.pageId) return null;
        const id = R.pick(free), all = [id]; for (const k of all) for (const c of Object.keys(b.items)) if (b.items[c].parent === k) all.push(c);
        const cut = all.flatMap((k) => arrowsOf(b, k)).filter((c) => [b.items[c].from?.item, b.items[c].to?.item].some((k) => k && !all.includes(k)));
        return { ops: [{ op: "item.update", id, set: { page: to } }], removes: cut.flatMap((k) => wordsOf(b.items[k])), label: `puts ${id} on page ${to}` };
      },
    };
    const MIX = [[14, "add"], [7, "connect"], [3, "reconnect"], [3, "section"], [16, "move"], [5, "resize"], [6, "look"], [3, "turn"], [9, "remove"], [3, "group"], [2, "ungroup"], [4, "order"], [4, "paste"], [6, "row"], [7, "page"], [3, "topage"]];
    return {
      start: () => sync.start(),
      shown: () => S.data,
      busy: () => sync.Q.size > 0 || sync.stale,
      edit(R) {
        if (!S.data) return null;
        if (typing) { if (R() < 0.4) { typeOn(); return null; } return finish(); }
        const b = S.data, on = itemsOn(b, S.pageId);
        if (R() < 0.35) {
          const can = on.filter((k) => FIELD[b.items[k].kind] || b.items[k].kind === "table");
          if (!can.length) return null;
          const id = R.pick(can), it = b.items[id], field = FIELD[it.kind];
          if (field) typing = { id, field, from: it[field] || "", was: clone(it) };
          else { const cell = [R.int(it.rows.length), R.int(it.rows[0].length)]; typing = { id, cell, from: it.rows[cell[0]][cell[1]] ?? "", was: clone(it) }; }
          Object.assign(typing, { text: typing.from, adds: [], removes: [] });
          typeOn();
          return R() < 0.6 ? finish() : null;
        }
        const e = EDITS[R.of(MIX)](R, b, on);
        return e && e.ops.length ? commit(e) : null;
      },
      undo() { if (typing || !S.undo.length) return null; const was = S.undo.at(-1).label; p.now = { undo: true, label: `undoes ${was}` }; sync.undo(); p.now = null; return `undoes ${was}`; },
      redo() { if (typing || !S.redo.length) return null; const was = S.redo.at(-1).label; p.now = { undo: true, label: `does ${was} again` }; sync.redo(); p.now = null; return `does ${was} again`; },
      again() { sync.Q.kick(); if (sync.stale) sync.reread(); },
      hear(events) { if (events.some((e) => e.type === "changed" && (e.path === "whiteboard.json" || e.path === "") && e.client !== p.client)) sync.reread(); },
      // (whiteboard.js refreshIfChanged)
      async poll(at) {
        sync.Q.kick();
        const busy = () => S.pending.length || typing;
        if (busy() || (at != null && at === seenAt && !sync.stale)) return;
        let j;
        try { j = await p.get("board"); } catch { return; }
        if (busy()) return;
        if (j.rev === S.rev && !sync.stale) { seenAt = at ?? null; return; }
        sync.Q.kick();
        if (await sync.reread()) seenAt = at ?? null;
      },
      refresh() { sync.Q.kick(); sync.reread(); },
      leave() { finish(); sync.Q.leave(); sync.saveHistory(); },
      kill() { const ed = typing, ops = ed && typed(); p.keep(sync.Q, ops, { adds: ed?.adds, removes: ed?.removes, label: `types “${ed?.text}” in ${ed?.id}` }); },
      finish, stop() { sync.stop(); },
    };
  },
  // Rows and columns, as wb-more.js line() makes them.
  tableEdit(R, b, id) {
    const it = b.items[id], axis = R.pick(["r", "c"]), n = axis === "r" ? it.rows.length : it.rows[0].length, d = R() < 0.7 || n < 2 ? 1 : -1, at = R.int(n + (d > 0 ? 1 : 0));
    const removes = d > 0 ? [] : axis === "r" ? wordsOf(it.rows[at]) : wordsOf(it.rows.map((r) => r[at]));
    return { ops: [{ op: `${axis === "r" ? "row" : "col"}.${d > 0 ? "add" : "remove"}`, id, at, was: { rows: it.rows } }], removes, label: `${d > 0 ? "adds" : "deletes"} ${axis === "r" ? "row" : "column"} ${at} of ${id}` };
  },

  // ---------- an agent, by its tools' ops: from what it read just now, or from before

  async agent(w, R, { fresh }) {
    const headers = { "x-openrender-session": "agent-session-1", "x-openrender-agent": "Bot" };
    if (!w.agent || w.agent.old || fresh || R() < 0.7) { const r = await w.direct("GET", "board?read=1", null, headers); if (r.status !== 200) return null; w.agent = { b: r.body.board, n: w.agent?.n || 0 }; if (!fresh && R() < 0.3) return "reads"; }
    const A = w.agent, b = A.b, ids = Object.keys(b.items), id = `a${++A.n}`, page = R.pick(b.pages).id, on = itemsOn(b, page), plain = on.filter((k) => !["connector", "section"].includes(b.items[k].kind));
    const make = {
      add() { const x = w.word(); return { ops: [{ op: "item.add", id, item: { kind: "sticky", page, x: R.int(3000), y: 0, w: 180, h: 180, text: x } }], adds: [x], label: `adds ${id}` }; },
      write() { const can = ids.filter((k) => FIELD[b.items[k].kind]); if (!can.length) return null; const k = R.pick(can), f = FIELD[b.items[k].kind], t = retype(R, b.items[k][f], w); return { ops: [{ op: "item.update", id: k, set: { [f]: t.text } }], ...t, label: `writes “${t.text}” in ${k}` }; },
      cell() { const can = ids.filter((k) => b.items[k].kind === "table"); if (!can.length) return null; const k = R.pick(can), it = b.items[k], r = R.int(it.rows.length), c = R.int(it.rows[0].length), t = retype(R, it.rows[r][c], w); return { ops: [{ op: "table.cells", id: k, cells: { [`${r},${c}`]: t.text } }], ...t, label: `writes “${t.text}” in ${k} ${r},${c}` }; },
      row() { const can = ids.filter((k) => b.items[k].kind === "table"); if (!can.length) return null; const k = R.pick(can), x = w.word(), at = R.int(b.items[k].rows.length + 1); return { ops: [{ op: "row.add", id: k, at, cells: [x] }], adds: [x], label: `adds row ${at} to ${k}` }; },
      move() { if (!plain.length) return null; const some = R.some(plain); return { ops: some.map((k) => ({ op: "item.update", id: k, set: { x: R.int(3000), y: R.int(3000) } })), label: `moves ${some}` }; },
      connect() { if (plain.length < 2) return null; const [from, to] = [R.pick(plain), R.pick(plain)]; if (from === to) return null; const x = w.word(); return { ops: [{ op: "item.add", id, item: { kind: "connector", page, from: { item: from }, to: { item: to }, label: x } }], adds: [x], label: `connects ${from} to ${to}` }; },
      remove() { if (!on.length) return null; const k = R.pick(on); return { ops: [{ op: "item.remove", id: k }], removes: [k, ...arrowsOf(b, k)].flatMap((x) => wordsOf(b.items[x])), label: `removes ${k}` }; },
      section() { const x = w.word(), some = plain.length ? R.some(plain) : []; return { ops: [{ op: "item.add", id, item: { kind: "section", page, x: 0, y: 0, w: 900, h: 900, title: x } }, ...some.map((k) => ({ op: "item.update", id: k, set: { parent: id } }))], adds: [x], label: `a section ${id} around ${some}` }; },
      page() { return { ops: [{ op: "page.add", page: { id, name: w.name() } }], label: `adds page ${id}` }; },
    };
    const e = make[R.of([[5, "add"], [5, "write"], [3, "cell"], [2, "row"], [4, "move"], [2, "connect"], [2, "remove"], [1, "section"], [1, "page"]])]();
    if (!e) return null;
    const edit = { id: "agent's", adds: [], removes: [], copies: [], ...e, text: JSON.stringify(e.ops) };
    const r = await w.direct("POST", "board/ops", { ops: e.ops, as: "agent", name: "Bot", client: "mcp" }, headers, { edit });
    if (r.status === 200) try { A.b = applyBoardOps(b, e.ops).board; } catch {}      // (what it wrote itself it knows)
    return `${e.label}${r.status === 200 ? "" : `: refused (${r.body?.error?.slice(0, 120)})`}`;
  },
};

if (process.argv[1]?.endsWith("board-random.test.mjs")) {
  after(() => setTimeout(() => process.exit(), 100));       // (what a closed page still waits for)
  // (before the hosted ones: a hosted server keeps this whole process to its own folders)
  test("a whiteboard with one page at a time and nobody else: nothing is refused, put beside or said to have changed", async () => {
    const { runs, bad } = await seeds(BOARD, { count: 4, alone: true });
    assert.equal(bad.length, 0, `${bad.length} of ${runs} went wrong\n${bad[0]}`);
  });
  for (const hosted of [false, true]) test(`a whiteboard${hosted ? " on the hosted site, two instances" : ""}: everybody ends up with the same, and nothing typed is gone unsaid`, async () => {
    const { runs, edits, bad } = await seeds(BOARD, { count: hosted ? 3 : 12, hosted });
    assert.ok(edits > runs * 5, `${edits} edits`);
    assert.equal(bad.length, 0, `${bad.length} of ${runs} went wrong\n${bad.map((m) => m.split("\n").slice(0, 2).join(" ")).join("\n").slice(0, 6000)}\n\n${bad[0]}`);
  });
}
