// Undo, by seeded chance: a person does any row of steps on a render, with Undo and Redo in between, and after each Undo
// it is exactly as it was before that step, after each Redo exactly as the step left it, and all of them undone it is what
// it was at first. The steps are made, taken back and sent as the pages do it, and the server's own rules (the ops the page
// sends, on what the server has) come to the same.
// For undo-random.test.mjs.
//
//   node test/undo-sim.mjs board 1 5000      runs seeds 1 to 5000 of a kind, and shows each fault once, as short as it gets
//   node test/undo-sim.mjs board 42          one seed
import assert from "node:assert/strict";
import { applyBoardOps, emptyBoard, normalize as normalizeBoard, ordered, firstPage, KINDS as ITEM_KINDS, SHAPES, INKS, FILLS } from "../viewer/board-ops.js";
import { undoOf as undoOfBoard } from "../viewer/board-undo.js";
import { invertOps, normalize as normalizeCanvas, OpError, BLANK_BOARD, duplicatePageOps, retype } from "../viewer/canvas-ops.js";
import { applyEdits, undoOp } from "../viewer/canvas-undo.js";
import { applySheetOps, emptyBook, emptySheet, SheetOpError } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { applyOps as applyMotion, checkMotion, emptyMotion, patchOf, same as sameMotion, undoMotion } from "../viewer/motion-ops.js";
import { createHistory } from "../viewer/doc-history.js";
import { cloneBlock } from "../viewer/doc-merge.js";
import { parseDoc, serializeDoc, plainOf } from "../viewer/doc-md.js";
import { concatRuns, markRuns, sliceRuns, spliceRuns } from "../viewer/doc-edits.js";
import { parseAddr } from "../viewer/sheet-formula.js";
import { applyDeckOps, emptyDeck, normalizeDeck, undoOf as undoOfDeck, TRANSITIONS } from "../viewer/deck-ops.js";
import { LAYOUT_IDS, SIZES } from "../viewer/slide-layouts.js";
import { applyEdits as applyInside, parse, bodyOf, kids, pathOf, isLeaf, textHash, ChangeError } from "../viewer/board-source.js";

export function chance(seed) {
  let s = (seed * 2654435761) >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const n = (k) => Math.floor(next() * k);
  return { next, n, p: (x) => next() < x, pick: (l) => l[n(l.length)], some: (l, most = 3) => { const c = [...l], out = []; for (let i = 1 + n(most); i > 0 && c.length; i--) out.push(...c.splice(n(c.length), 1)); return out; } };
}
export const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
export const NAMES = ["Plan", "Ideas", "Oven", "Bread  rolls", "Été", "計画", "constructor"];
export const WORDS = ["flour", "salt", "oven at 220", "two\nlines", "", "naïve café", "計画", "a & b <c>", ];

// What each kind needs: start(R) a render, step(R, state) one step's ops or null, and how the page does, undoes and shows it.
export const KINDS = {};

// ---------- a whiteboard, as viewer/wb-sync.js does it

KINDS.board = {
  start: () => ({ b: normalizeBoard(emptyBoard()) }),
  // (words that name a page have its name of now: a rename changes them all)
  words: (R, b) => { const p = R.pick(b.pages); return R.p(0.8) ? R.pick(WORDS) : R.pick([`@[${p.name}](page:${p.id})`, `see [${p.name}](page:${p.id})`]); },
  // (an item that names no page is on the first one; the order leaves none out)
  shown: ({ b }) => ({ pages: b.pages, items: Object.fromEntries(Object.entries(b.items).map(([id, it]) => [id, { ...it, page: it.page ?? firstPage(b) }])), order: ordered(b) }),
  do(s, ops) { const out = applyBoardOps(s.b, ops, { defaultPage: s.b.pages.at(-1).id }), undo = undoOfBoard(s.b, out.board); return undo ? [{ b: out.board }, { undo }] : null; },
  back(s, e) { const board = applyBoardOps(s.b, [e.undo], { defaultPage: s.b.pages[0].id }).board, undo = undoOfBoard(s.b, board); return undo ? [{ b: board }, { undo }] : null; },
  step(R, { b }, id) {
    const ids = Object.keys(b.items), some = () => R.some(ids), page = () => R.pick(b.pages).id, said = () => this.words(R, b);
    const n = () => R.n(900), box = () => ({ x: n(), y: n(), w: 40 + n(), h: 40 + n() });
    const of = (k) => ids.filter((x) => b.items[x].kind === k);
    const item = () => {
      const kind = R.pick(ITEM_KINDS), at = R.p(0.8) ? { page: page() } : {}, sec = of("section");
      const it = { kind, ...at, ...box() };
      if (sec.length && R.p(0.3)) { it.parent = R.pick(sec); delete it.page; }
      if (R.p(0.1)) it.locked = true;
      if (["sticky", "shape", "text"].includes(kind)) it.text = said();
      if (kind === "shape") it.shape = R.pick(SHAPES);
      if (kind === "section") it.title = said();
      if (kind === "stroke") it.d = "M0 0 L10 10";
      if (kind === "sticker") return { ...at, kind, x: n(), y: n(), name: "star" };
      if (kind === "image" || kind === "video") it.src = "assets/a.png";
      if (kind === "table") { it.rows = Array.from({ length: 1 + R.n(3) }, () => Array.from({ length: 1 + R.n(3) }, () => said())); if (R.p(0.3)) it.fills = { "0,0": "yellow" }; if (R.p(0.4)) it.cols = Array(Math.max(...it.rows.map((r) => r.length))).fill(90); }
      if (kind === "pagecard") it.target = page();
      if (kind === "connector") { const end = () => { const t = ids.filter((x) => b.items[x].kind !== "connector"); return t.length && R.p(0.8) ? { item: R.pick(t), ...(R.p(0.3) ? { side: "top" } : {}) } : { x: n(), y: n() }; }; return { ...at, kind, from: end(), to: end(), ...(R.p(0.3) ? { label: said() } : {}) }; }
      return it;
    };
    const set = (it) => {
      const s = {};
      if (R.p(0.4)) Object.assign(s, { x: n(), y: n() });
      if (R.p(0.2)) Object.assign(s, { w: 40 + n(), h: 40 + n() });
      if (R.p(0.15)) s.page = page();
      if (R.p(0.15)) s.parent = R.p(0.3) ? null : R.pick(of("section")) ?? null;
      if (R.p(0.1)) s.locked = R.p(0.5) ? true : null;
      if (["sticky", "shape", "text"].includes(it.kind)) { if (R.p(0.4)) s.text = said(); if (R.p(0.2)) s.bold = R.p(0.5) ? true : null; if (R.p(0.15)) s.kind = R.pick(["sticky", "shape", "text"]); if (R.p(0.2)) s.color = R.pick(Object.keys(INKS)); }
      if (it.kind === "sticky" && R.p(0.3)) s.fill = R.pick(Object.keys(FILLS));
      if (it.kind === "section" && R.p(0.3)) s.title = said();
      if (it.kind === "connector") { delete s.x; delete s.y; delete s.w; delete s.h; if (R.p(0.5)) s.to = { x: n(), y: n() }; if (R.p(0.3)) s.label = said(); }
      if (it.kind === "table" && !it.locked && R.p(0.3)) s.rows = [[said(), said()]];
      return s;
    };
    const x = R.n(17);
    if (x < 4 || !ids.length) return Array.from({ length: 1 + R.n(3) }, () => ({ op: "item.add", id: id("i"), item: item(), ...(R.p(0.3) ? { at: R.n(ids.length + 1) } : {}) }));
    if (x < 8) return some().map((k) => ({ op: "item.update", id: k, set: set(b.items[k]) }));
    if (x === 8) return some().map((k) => ({ op: "item.remove", id: k }));
    if (x === 9) return [{ op: "page.add", page: { id: id("p"), name: R.pick(NAMES), ...(R.p(0.4) ? { parent: page() } : {}) }, ...(R.p(0.4) ? { at: R.n(b.pages.length + 1) } : {}) }];
    if (x === 10) return [{ op: "page.update", id: page(), set: R.p(0.5) ? { name: R.pick(NAMES) } : { parent: R.p(0.4) ? null : page() } }];
    if (x === 11) return [{ op: "page.remove", id: page(), force: true }];
    if (x === 12) return [{ op: "page.move", id: page(), at: R.n(b.pages.length) }];
    if (x === 13) return [R.p(0.5) ? { op: "order.set", ids: some(), to: R.pick(["front", "back"]) } : { op: "order.set", order: R.some(ids, ids.length) }];
    if (x === 14) return [ids.length > 1 && R.p(0.6) ? { op: "group", ids: R.some(ids, 4) } : { op: "ungroup", ids: some() }];
    if (x === 15) return [R.p(0.7) ? { op: "item.copy", ids: some(), ...(R.p(0.3) ? { page: page() } : {}) } : { op: "page.copy", id: page() }];
    const t = R.pick(of("table"));
    return t ? [R.pick([{ op: "row.add", id: t, at: 0, cells: ["n"] }, { op: "row.remove", id: t, at: 0 }, { op: "col.add", id: t, at: 0 }, { op: "col.remove", id: t, at: 0 }, { op: "table.cells", id: t, cells: { "0,0": "new" } }])] : null;
  },
};

// ---------- a design, as viewer/design.js does it; its boards' files too, as lib/store.mjs keeps them

const NOTE_KINDS = [null, "title1", "arrow", "line", "rect", "oval", "pen", "image"];
KINDS.design = {
  start: () => ({ c: normalizeCanvas({}), files: {} }),
  shown: ({ c, files }) => {
    const p = c.pages[0].id, on = (l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, { ...v, page: v.page ?? p }]));
    return { pages: c.pages, launch: c.launch?.page ?? null, boards: on(c.boards), notes: on(c.notes), order: c.order, noteOrder: c.noteOrder, files };
  },
  write(s, r) { const files = { ...s.files }; for (const f of r.files.remove) delete files[f]; for (const [f, h] of r.files.write) files[f] = h ?? BLANK_BOARD; return { c: r.canvas, files }; },
  do(s, ops) {
    const out = applyEdits(s.c, ops, { defaultPage: s.c.pages.at(-1).id }), inverse = invertOps(s.c, out.ops, (f) => s.files[f]);
    return [this.write(s, out), { ops: out.ops, inverse }];
  },
  back(s, e) { const [from, to] = e.undone ? [e.ops, e.inverse] : [e.inverse, e.ops]; const r = applyEdits(s.c, [undoOp(from, to, s.c.pages[0].id)], { hashOf: (f) => (s.files[f] == null ? null : textHash(s.files[f])) }); if (r.kept.length) assert.fail(`kept ${r.kept.join()} though nobody else changed anything`); return [this.write(s, r), { ...e, undone: !e.undone }]; },
  step(R, { c, files }, id) {
    const notes = Object.keys(c.notes), boards = Object.keys(c.boards), page = () => R.pick(c.pages).id, n = () => R.n(900);
    const things = [...notes.map((k) => "n:" + k), ...boards.map((f) => "b:" + f)];
    // (an end holds on to a thing, never to another line: edit.js)
    const hold = things.filter((k) => k[0] === "b" || !["arrow", "line", "pen"].includes(c.notes[k.slice(2)].kind));
    const note = () => {
      const kind = R.pick(NOTE_KINDS), it = { ...(kind ? { kind } : {}), x: n(), y: n(), page: page() };
      if (!kind || kind === "title1") it.text = R.pick(WORDS);
      if (["rect", "oval", "image"].includes(kind)) Object.assign(it, { w: 20 + n(), h: 20 + n() });
      if (kind === "image") it.src = "assets/a.png";
      if (kind === "pen") it.d = "M0 0 L9 9";
      if (kind === "arrow" || kind === "line") { Object.assign(it, { x2: n(), y2: n() }); if (hold.length && R.p(0.6)) it.from = R.pick(hold); if (hold.length && R.p(0.4)) it.to = R.pick(hold); }
      if (R.p(0.1)) it.locked = true;
      return it;
    };
    const move = (it) => ({ ...(R.p(0.6) ? { x: n(), y: n() } : {}), ...(R.p(0.15) ? { page: page() } : {}), ...(R.p(0.1) ? { group: R.p(0.7) ? "g1" : null } : {}), ...(it.w && R.p(0.2) ? { w: 20 + n() } : {}) });
    const x = R.n(14), shuffled = (l) => { const from = [...l], out = []; while (from.length) out.push(...from.splice(R.n(from.length), 1)); return out; };
    if (x < 3) return Array.from({ length: 1 + R.n(3) }, () => ({ op: "note.add", id: id("n"), note: note(), ...(R.p(0.2) ? { at: R.n(notes.length + 1) } : {}) }));
    if (x === 3) return [{ op: "board.add", file: `${id("B")}.dc.html`, entry: { x: n(), y: n(), w: 390, h: 844, page: page(), ...(R.p(0.5) ? { title: R.pick(NAMES) } : {}) }, ...(R.p(0.8) ? { html: `<p>${R.pick(WORDS)}</p>` } : {}) }];
    if (x < 7 && things.length) return R.some(things, 4).map((k) => (k[0] === "n" ? { op: "note.update", id: k.slice(2), set: { ...move(c.notes[k.slice(2)]), ...(typeof c.notes[k.slice(2)].text === "string" && R.p(0.4) ? { text: R.pick(WORDS) } : {}), ...(c.notes[k.slice(2)].kind === "arrow" && R.p(0.4) ? { x2: n(), y2: n(), to: hold.length && R.p(0.5) ? R.pick(hold) : null } : {}) } } : { op: "board.update", file: k.slice(2), set: { ...move(c.boards[k.slice(2)]), ...(R.p(0.3) ? { title: R.p(0.7) ? R.pick(NAMES) : null } : {}) } })).filter((o) => Object.keys(o.set).length);
    if (x === 7 && things.length && R.p(0.3)) return R.some(things, 4).map((k) => ({ ...(k[0] === "n" ? { op: "note.update", id: k.slice(2) } : { op: "board.update", file: k.slice(2) }), set: { locked: R.p(0.5) ? true : null } }));
    if (x === 8 && things.length) return R.some(things, 4).map((k) => (k[0] === "n" ? { op: "note.remove", id: k.slice(2) } : { op: "board.remove", file: k.slice(2) }));
    if (x === 9) return [{ op: "page.add", page: { id: id("p"), name: R.pick(NAMES) }, ...(R.p(0.5) ? { at: R.n(c.pages.length + 1) } : {}) }];
    if (x === 10) return R.p(0.5) ? [{ op: "page.remove", id: page(), force: true }] : duplicatePageOps(c, page(), files, { pageIdOf: () => id("p"), noteIdOf: () => id("n") }).ops;
    if (x === 11) return [R.p(0.5) ? { op: "page.move", id: page(), at: R.n(c.pages.length) } : { op: "page.update", id: page(), set: { name: R.pick(NAMES) } }];
    if (x === 12) return [{ op: "order.set", noteOrder: shuffled(c.noteOrder), ...(R.p(0.5) ? { order: shuffled(c.order) } : {}) }];
    const k = R.pick(notes.filter((k) => ["sticky", "title1", "rect", "oval"].includes(c.notes[k].kind || "sticky")));
    if (boards.length && R.p(0.4)) return [{ op: "board.html", file: R.pick(boards), html: `<p>${R.pick(WORDS)} ${R.n(99)}</p>` }];
    const set = k && retype(c.notes[k], R.pick(["sticky", "title", "rect", "oval"]));
    return set && Object.keys(set).length ? [{ op: "note.update", id: k, set }] : null;
  },
};

// ---------- a deck, as viewer/slides.js does it: the ops that take a step back come with the answer

KINDS.deck = {
  start: () => ({ d: normalizeDeck(emptyDeck()), files: { "theme.css": ":root{--c:#123}" } }),
  // (a slide's html may name a layout the deck doesn't have down for it, and an added section puts the others in the order
  // of their slides, as they show: neither is anything one sees)
  shown: ({ d, files }) => ({ deck: { ...d, sections: [...d.sections].sort((a, b) => (a.id < b.id ? -1 : 1)) }, files }),
  run(s, ops) {
    const g = applyDeckOps(s.d, ops.map((o) => ({ ...o, undo: true })), { read: (f) => s.files[f] ?? null }), files = { ...s.files };
    for (const f of g.files.remove) delete files[f];
    for (const [f, h] of g.files.write) files[f] = h;
    const undo = undoOfDeck(g.results);
    return undo.length ? [{ d: g.deck, files }, { undo }] : null;
  },
  do(s, ops) { return this.run(s, ops); },
  back(s, e) { return this.run(s, e.undo); },
  step(R, { d, files }, id) {
    const ids = d.slides.map((s) => s.id), one = () => R.pick(ids), sec = () => (d.sections.length && R.p(0.7) ? R.pick(d.sections).id : null), n = () => R.n(900);
    const place = () => (R.p(0.3) || !ids.length ? {} : R.pick([{ after: one() }, { before: one() }, { index: R.n(ids.length + 1) }]));
    const html = () => `<!doctype html><html><head></head><body class="slide${R.p(0.6) ? ` layout-${R.pick(LAYOUT_IDS)}` : ""}"><h1>${R.pick(NAMES)}</h1><p>${R.n(99)} ${R.pick(["flour", "salt"])}</p><div style="position:absolute;left:${n()}px;top:${n()}px;width:${30 + n()}px;height:${30 + n()}px">box</div></body></html>`;
    const x = R.n(13);
    if (x < 3 || !ids.length) return [{ op: "slide.add", id: id("s"), ...(R.p(0.5) ? { html: html() } : { layout: R.pick(LAYOUT_IDS), ...(R.p(0.3) ? { text: { title: "Hi" } } : {}) }), ...place(), ...(R.p(0.3) ? { notes: R.pick(WORDS) } : {}), ...(R.p(0.3) && sec() ? { section: d.sections[0].id } : {}) }];
    if (x === 3) return R.some(ids, 3).map((k) => ({ op: "slide.remove", slide: k }));
    if (x < 6) return R.some(ids, 3).map((k) => ({ op: "slide.move", slide: k, ...place() })).filter((o) => o.after !== o.slide && o.before !== o.slide);
    if (x === 6) return R.some(ids, 3).map((k) => ({ op: "slide.update", slide: k, ...R.pick([{ notes: R.pick(WORDS) }, { skip: R.p(0.5) }, { transition: R.pick(TRANSITIONS) }, { section: sec() }]) }));
    if (x === 7) return [{ op: "slide.html", slide: one(), html: html() }];
    if (x === 8) return [{ op: "slide.layout", slide: one(), layout: R.pick(LAYOUT_IDS) }];
    if (x === 9) return [{ op: "section.add", id: id("sec-"), name: R.pick(NAMES), slides: R.some(ids, 3) }];
    if (x === 10) return d.sections.length ? [R.p(0.5) ? { op: "section.remove", id: R.pick(d.sections).id } : { op: "section.update", id: R.pick(d.sections).id, name: R.pick(NAMES) }] : null;
    if (x === 11) return [{ op: "deck.update", ...(R.p(0.5) ? { size: R.pick(Object.keys(SIZES)) } : { background: R.pick(["#ffffff", "#112233", "#fafafa"]) }) }];
    return [R.p(0.5) ? { op: "deck.theme", css: `:root{--c:#${100 + R.n(800)}}` } : { op: "sections.set", sections: d.sections.slice(1), assign: Object.fromEntries(R.some(ids, 3).map((k) => [k, d.sections[1]?.id ?? null])) }];
  },
};

// ---------- a sheet, as viewer/sheet.js does it: what rows written under the data make grow is a step of its own

let gone = 0;
const sheetIds = (ops) => ops.map((o) => ({ ...(o.sheet == null && !/^(sheet|book|name)\./.test(o.op) ? { ...o, sheet: "s1" } : o), ...((/^(rows|cols)\.delete$/.test(o.op) || (o.op === "undo.shift" && o.count < 0)) && !o.id ? { id: `d${++gone}` } : {}) }));
KINDS.sheet = {
  start() {
    const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
    return { m: this.run(m, [
      { op: "cells.set", at: "A1", values: [["Name", "Amount", "Day", "Double"], ["Rent", 100, "2026-01-05", "=B2*2"], ["Food", 30, "2026-02-03", "=B3*2"], ["Fuel", 50, "2026-01-20", "=B4*2"], ["Gym", 20, "2026-03-01", "=B5*2"]] },
      { op: "cells.set", at: "A6", values: [["Total", "=SUM(B2:B5)"]] },
      { op: "table.add", id: "t1", range: "A1:D5", name: "Costs" }, { op: "chart.add", id: "c1", type: "bar", range: "A1:B5", at: "F2" }, { op: "name.set", name: "Amounts", ref: "Sheet1!B2:B5" }, { op: "cf.add", id: "f1", range: "B2:B5", rule: { kind: "gt", value: 25 } },
      { op: "sheet.add", id: "s2", name: "Notes" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["Rent is", "=Sheet1!B2"], ["Sum", "=SUM(Amounts)"]] },
    ]).m };
  },
  run(m, ops) { m = clone(m); const engine = createEngine(m), out = applySheetOps(m, sheetIds(ops), { engine }); return { m, out }; },
  // (the order cells were first written in is nothing one sees; an empty thing is the same as none)
  shown: ({ m }) => {
    const plain = (x) => (Array.isArray(x) ? x.map(plain) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).filter(([, v]) => v != null && !(typeof v === "object" && !Object.keys(v).length)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, plain(v)])) : x);
    const engine = createEngine(m), values = {};
    for (const [id, s] of Object.entries(m.sheets)) values[id] = Object.fromEntries(Object.keys(s.cells).filter((a) => s.cells[a].f).sort().map((a) => { const p = parseAddr(a), v = engine.value(id, p.r, p.c); return [a, typeof v === "object" ? JSON.stringify(v) : v]; }));
    return plain({ book: m.book, sheets: m.sheets, values });
  },
  do(s, ops) {
    const { m, out } = this.run(s.m, ops.map((o) => (["cells.set", "cells.fill", "cells.copy"].includes(o.op) && !o.cut ? { ...o, grow: false } : o)));
    const more = out.results.flatMap((r) => (r?.grow ? [{ op: "ranges.grow", sheet: r.sheet, ...r.grow }] : []));
    return out.undo.length && (out.changed.sheets.size || out.changed.book) ? [{ m }, { undo: out.undo }, more] : null;
  },
  back(s, e) { const { m, out } = this.run(s.m, e.undo); return out.changed.sheets.size || out.changed.book ? [{ m }, { undo: out.undo }] : null; },
  step(R, { m }, id) {
    const tabs = m.book.sheets.map((x) => x.id), sheet = R.pick(tabs), S = m.sheets[sheet], cols = "ABCDEFG", row = () => 1 + R.n(9), col = () => R.pick(cols), at = () => `${col()}${row()}`;
    const range = () => { const a = R.n(6), b = a + R.n(3), r = row(); return `${cols[a]}${r}:${cols[b]}${r + R.n(5)}`; };
    const cell = () => R.pick([1, 42, "word", "Rent", "12%", "2026-05-01", true, "", null, "=B2+1", "=SUM(B2:B5)", `=${at()}`, "=SUM(Costs[Amount])", "=Notes!A1", "=Sheet1!B3*2", "=UNIQUE(A2:A5)"]);
    const table = S.tables[0], chart = S.charts[0], on = { sheet };
    const x = R.n(36);
    if (x < 7) { const w = 1 + R.n(3); return [{ op: "cells.set", ...on, at: at(), values: Array.from({ length: 1 + R.n(3) }, () => Array.from({ length: w }, cell)) }]; }
    if (x === 7) return [{ op: "cells.clear", ...on, range: range(), what: R.pick(["all", "contents", "formats"]) }];
    if (x === 8) return [{ op: "cells.format", ...on, range: range(), ...R.pick([{ fmt: "0.00" }, { style: { b: true } }, { style: { fill: "#ff0000", b: null } }, { type: "checkbox" }, { type: "dropdown", options: [{ label: "a" }] }]) }];
    if (x === 9) return [{ op: "cells.borders", ...on, range: range(), kind: R.pick(["all", "outer", "none", "top"]) }];
    if (x === 10) { const c = col(), r = row(); return [{ op: "cells.fill", ...on, from: `${c}${r}:${c}${r + 1}`, to: `${c}${r}:${c}${r + 4}` }]; }
    if (x < 13) return [{ op: "cells.copy", ...on, from: range(), to: at(), ...(R.p(0.4) ? { cut: true } : {}), ...(R.p(0.2) ? { values: true } : {}) }];
    if (x === 13) return [{ op: "cells.replace", ...(R.p(0.5) ? { all: true } : on), find: R.pick(["o", "2", "B"]), replace: R.pick(["", "9", "x"]), in: R.pick(["values", "both"]) }];
    if (x < 16) return [{ op: R.pick(["rows.insert", "rows.delete"]), ...on, at: row(), count: 1 + R.n(2), ...(R.p(0.3) ? { widen: true } : {}) }];
    if (x < 18) return [{ op: R.pick(["cols.insert", "cols.delete"]), ...on, at: col(), count: 1 + R.n(2), ...(R.p(0.3) ? { widen: true } : {}) }];
    if (x === 18) return [{ op: "rows.move", ...on, at: row(), count: 1 + R.n(2), to: row() }];
    if (x === 19) return [{ op: "cols.move", ...on, at: col(), to: col() }];
    if (x === 20) return [{ op: R.pick(["rows.resize", "cols.resize"]), ...on, at: 1 + R.n(5), count: 1 + R.n(2), size: R.pick([40, 200, null]) }];
    if (x === 21) return [{ op: R.pick(["rows.hide", "cols.hide"]), ...on, at: 1 + R.n(5), count: 1 + R.n(2), hidden: R.p(0.6) }];
    if (x === 22) return [R.p(0.6) ? { op: R.pick(["rows.group", "cols.group"]), ...on, at: 1 + R.n(5), count: 1 + R.n(3), id: id("g") } : { op: R.pick(["rows.ungroup", "rows.fold", "cols.fold"]), ...on, at: 1 + R.n(5), count: 2, ...(R.p(0.5) ? { closed: true } : {}) }];
    if (x === 23) return [R.pick([{ op: "sheet.add", id: id("s9"), name: `Tab ${R.n(99)}`, at: R.n(3) }, { op: "sheet.rename", sheet, name: R.pick(["Money", "It's all", "計画", "Sheet1"]) }, { op: "sheet.move", sheet, to: R.n(3) }, { op: "sheet.duplicate", sheet, id: id("s8") }])];
    if (x === 24) return tabs.length > 1 ? [{ op: "sheet.delete", sheet }] : null;
    if (x === 25) return [R.pick([{ op: "sheet.hide", sheet, hidden: R.p(0.5) }, { op: "sheet.print", sheet, landscape: R.p(0.5), fit: "page" }, { op: "freeze", ...on, rows: R.n(3), cols: R.n(2) }])];
    if (x === 26) return [{ op: R.p(0.7) ? "merge" : "unmerge", ...on, range: range() }];
    if (x === 27) return [R.p(0.5) || !table ? { op: "table.add", ...on, id: id("t"), range: range() } : R.pick([{ op: "table.update", ...on, table: table.id, name: `T${R.n(9)}` }, { op: "table.remove", ...on, table: table.id }, { op: "table.update", ...on, table: table.id, range: range() }])];
    if (x < 30) return [{ op: "sort", ...on, ...(table && R.p(0.5) ? { table: table.id, by: [{ col: table.range[0], desc: R.p(0.5) }] } : { range: "A1:D6", by: [{ col: R.pick(["A", "B", "C"]), desc: R.p(0.5) }], header: true }) }];
    if (x === 30) return table ? [R.p(0.7) ? { op: "filter.set", ...on, table: table.id, col: table.range[0], ...(R.p(0.5) ? { values: ["Rent"] } : { test: "gt", value: 30 }) } : { op: "filter.clear", ...on, table: table.id }] : null;
    if (x === 31) return [chart && R.p(0.6) ? R.pick([{ op: "chart.update", ...on, chart: chart.id, range: range(), title: "T" }, { op: "chart.remove", ...on, chart: chart.id }, { op: "chart.update", ...on, chart: chart.id, type: "line", w: 500 }]) : { op: "chart.add", ...on, id: id("c"), type: "bar", range: range(), at: at() }];
    if (x === 32) return [R.p(0.7) ? { op: "name.set", name: R.pick(["Amounts", "Other"]), ref: `${/^[A-Za-z0-9]+$/.test(m.book.sheets.find((t) => t.id === sheet).name) ? m.book.sheets.find((t) => t.id === sheet).name : "Notes"}!${range()}` } : { op: "name.remove", name: "Amounts" }];
    if (x === 33) return [R.p(0.7) ? { op: "cf.add", ...on, id: id("f"), range: range(), rule: R.pick([{ kind: "lt", value: 5 }, { kind: "scale" }, { kind: "formula", value: "=$B2>30", at: "A2", fill: "#ffeeee" }]) } : S.cf[0] ? { op: "cf.remove", ...on, id: S.cf[0].id } : { op: "protect.range", ...on, range: range(), on: true }];
    if (x === 34) return [R.p(0.5) ? { op: "book.update", locale: R.pick(["en-US", "de-DE", "nl-NL"]) } : { op: "cells.put", ...on, cells: { [at()]: R.pick([{ v: 5 }, { f: "=B2" }, null]), [at()]: { v: "put" } } }];
    return [{ op: "pivot.add", id: id("s7"), from: `${m.book.sheets[0].name === "Sheet1" ? "Sheet1!" : "Notes!"}A1:D5`, rows: ["Name"], values: [{ field: "Amount", by: "sum" }] }];
  },
};

// ---------- inside an artboard or a slide, as viewer/inspect.js does it: the file comes back byte for byte

const STYLES = ["position:absolute;left:10px;top:20px;color:#333", "position: absolute; left: 10px", "color:red;", "font:600 14px/1.2 'Public Sans',sans-serif;margin:0;margin-left:4px", "background:url(&quot;assets/a;b.png&quot;) ;  width :  12.5px", "", " color : RED ; ; left:3px ", "LEFT:4PX;left:5px"];
const INSIDE = ["Bread", "Fresh bread &mdash; every\n     morning &copy;", "A &amp; B &lt;c&gt;", "two<br>lines", "two<br/>\n  lines", "caf\u00e9&nbsp;&#8594; caf&eacute;", "", "  spaced  ", "&notasign; &rarr;", "<em>Fresh</em> bread", "a <b>big</b> and <i>small</i> one", "<svg viewBox='0 0 1 1'><path d='M0 0'/></svg> Save", "<!-- keep -->words"];
const markup = (R, deep = 0) => {
  const tag = R.pick(["div", "div", "h1", "span", "a", "section", "img", "button"]), nl = R.pick(["", "\n", "\n    "]);
  const attrs = [R.p(0.7) ? R.pick([`style="${R.pick(STYLES)}"`, `style='${R.pick(STYLES.filter((x) => !x.includes("'")))}'`]) : "", R.p(0.3) ? 'class="a b"' : "", R.p(0.2) ? "data-x" : "", R.p(0.2) ? "title=plain" : "", R.p(0.2) ? 'aria-label="A &quot;b&quot; &rarr;"' : ""].filter(Boolean);
  const open = `<${tag}${attrs.map((a) => R.pick([" ", "  ", "\n  "]) + a).join("")}${R.pick(["", " "])}>`;
  if (tag === "img") return nl + open;
  const held = deep < 2 && ["div", "section"].includes(tag) && R.p(0.8) ? Array.from({ length: 1 + R.n(3) }, () => markup(R, deep + 1)).join("") + R.pick(["", "\n"]) : R.pick(INSIDE);
  return `${nl}${open}${held}</${tag}>`;
};
KINDS.inside = {
  start: () => ({ t: "<html><body>\n</body></html>" }),
  shown: ({ t }) => ({ t }),
  // (the first step writes the file; a page has it from the server)
  do(s, ops) { if (ops[0].file != null) return [{ t: ops[0].file }, { was: s.t, file: ops[0].file }]; try { const r = applyInside(s.t, ops); return r.text === s.t ? null : [{ t: r.text }, { undo: r.inverse, redo: r.checked }]; } catch (e) { if (e instanceof ChangeError) throw new OpError(e.message); throw e; } },
  back(s, e) {
    if (e.file != null) return [{ t: e.undone ? e.file : e.was }, { ...e, undone: !e.undone }];
    try { return [{ t: applyInside(s.t, e.undone ? e.redo : e.undo).text }, { ...e, undone: !e.undone }]; } catch (x) { if (x instanceof ChangeError) throw new OpError(x.message); throw x; }
  },
  step(R, { t }) {
    const root = parse(t), all = [], walk = (n) => { for (const k of kids(n)) { all.push(k); if (k.tag !== "svg") walk(k); } };
    walk(bodyOf(root));
    if (!all.length) return [{ file: `<!doctype html>\n<html><head><style>p{margin:0}</style></head>\n<body class="slide">${Array.from({ length: 1 + R.n(4) }, () => markup(R)).join("")}\n</body></html>\n` }];
    const k = R.pick(all), path = pathOf(k), tag = k.tag, x = R.n(9);
    if (x < 3) return [{ path, tag, style: Object.fromEntries(R.some(["left", "top", "color", "margin", "width", "font-size"], 3).map((p) => [p, R.p(0.25) ? null : R.pick(["5px", "0", "#123456", "url(\"a;b\")"])])) }];
    if (x === 3) return isLeaf(k) ? [{ path, tag, text: R.pick(["Rolls", "", "two\nlines", "a \u2014 b & c", "<b>"]) }] : null;
    if (x === 4) return [{ path, tag, html: R.pick(["<em>Rolls</em>", "plain", "a<br>b"]) }];
    if (x === 5) return [R.p(0.5) ? { path, tag, attrs: { title: R.pick(["T", null]), class: R.pick(["c", null]), ...(R.p(0.3) ? { href: "https://example.com/?a=1&b=2" } : {}) } } : { path, tag, css: R.pick(["left: 4px", ""]) }];
    if (x === 6) return [{ op: "remove", path }];
    if (x === 7) return [R.p(0.5) ? { op: "move", path, index: R.n(4) } : { op: "replace", path, html: R.p(0.7) ? `<span>${R.pick(INSIDE)}</span>` : "" }];
    // (a list's item or a cell in any other element isn't HTML: a browser and board-source.js take it apart)
    return [{ op: "insert", parent: ["div", "section"].includes(tag) ? path : [], index: R.p(0.5) ? R.n(3) : undefined, html: markup(R, 1).trim() }];
  },
};

// ---------- an animation, as viewer/motion-sync.js does it: the page's step, sent as a patch the server puts on what it has

KINDS.motion = {
  start: () => ({ m: checkMotion({ ...emptyMotion(), scenes: [{ id: "s1", name: "One", length: 4, elements: [] }, { id: "s2", length: 3, elements: [], camera: { zoom: 1 } }] }) }),
  // (sounds play by their time, not their place in the list; keys go by their times; captions at one time in any order)
  shown: ({ m }) => {
    const o = clone(m), by = (f) => (a, b) => (f(a) < f(b) ? -1 : 1);
    o.sounds.sort(by((x) => x.id)); o.captions.sort(by((x) => `${String(x.from).padStart(9)} ${x.id}`));
    for (const l of ["under", "over"]) if (o[l] && !o[l].length) delete o[l];
    for (const x of [...(o.under || []), ...o.scenes.flatMap((q) => [...q.elements, q.camera || {}]), ...(o.over || [])]) for (const k of Object.values(x.keys || {})) k.sort(by((q) => String(q[0]).padStart(9)));
    for (const q of o.scenes) if (q.camera && !Object.keys(q.camera).length) delete q.camera;
    const plain = (x) => (Array.isArray(x) ? x.map(plain) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, plain(x[k])])) : x);
    return plain(o);
  },
  do({ m }, ops) { const next = applyMotion(m, ops).motion; return sameMotion(next, m) ? null : [{ m: next }, { from: m, to: next }]; },
  back({ m }, e) {
    const next = e.undone ? undoMotion(m, e.to, e.from) : undoMotion(m, e.from, e.to);
    if (sameMotion(next, m)) return null;
    const server = applyMotion(m, [patchOf(m, next)]).motion;
    try { assert.deepEqual(this.shown({ m: server }), this.shown({ m: next })); } catch { assert.fail("the server's is another than the page's"); }
    return [{ m: next }, { ...e, undone: !e.undone }];
  },
  step(R, { m }, id) {
    const places = ["under", ...m.scenes.map((x) => x.id), "over"], scene = () => R.pick(m.scenes).id, t = () => R.n(40) / 10, n = () => R.n(900);
    const all = [...(m.under || []), ...m.scenes.flatMap((x) => x.elements), ...(m.over || [])], el = R.pick(all), at = el && [...(m.under ? [["under", m.under]] : []), ...m.scenes.map((x) => [x.id, x.elements]), ...(m.over ? [["over", m.over]] : [])].find(([, l]) => l.includes(el));
    const mates = at ? at[1].filter((x) => x !== el) : [], prop = R.pick(["x", "y", "opacity", "scale"]), val = () => (prop === "opacity" ? R.n(10) / 10 : n());
    const x = R.n(20);
    if (x < 4 || !el) {
      const type = R.pick(["text", "shape", "group", "image"]), list = R.pick(places), there = list === "under" ? m.under || [] : list === "over" ? m.over || [] : m.scenes.find((q) => q.id === list).elements, g = there.filter((q) => q.type === "group");
      return [{ op: "el.add", scene: list, el: { id: id("e"), type, x: n(), y: n(), ...(type === "text" ? { text: R.pick(WORDS) } : type === "shape" ? { shape: "rect", w: 50, h: 50 } : type === "image" ? { src: "assets/a.png" } : {}), ...(g.length && R.p(0.4) ? { parent: R.pick(g).id } : {}), ...(R.p(0.3) ? { from: t(), in: { type: "fade" } } : {}), ...(R.p(0.2) ? { keys: { opacity: [[2, 1], [0, 0, "hold"]] } } : {}) }, ...(R.p(0.3) ? { at: R.n(3) } : {}) }];
    }
    if (x < 7) return [{ op: "el.set", el: el.id, set: R.pick([{ x: n() }, { name: R.pick(NAMES) }, { rotate: n(), opacity: 0.5 }, { from: t(), to: "end-0.4" }, { hidden: true }, { hidden: null }, { shadow: { x: 1, blur: 4 } }, { loop: { type: "spin" } }, { parent: null }, { parent: R.pick(mates.filter((q) => q.type === "group"))?.id ?? null }, { clip: R.pick(mates)?.id ?? null }, { keys: { x: [[0, 5], [1, 50, "hold"]] } }, { keys: { x: null } }]) }];
    if (x === 7) return [{ op: "el.shift", el: el.id, by: R.n(3), x: R.n(50) }];
    if (x === 8) return [{ op: "el.remove", el: el.id }];
    if (x === 9) return [{ op: "el.move", el: el.id, to: R.n(4), ...(R.p(0.4) ? { scene: R.pick(places) } : {}) }];
    if (x < 12) return [{ op: "key.set", ...(R.p(0.8) ? { el: el.id, prop, value: val() } : { scene: scene(), prop: "zoom", value: 1 + R.n(3) }), t: R.pick([0, 1, 2.5, "end"]), ...(R.p(0.3) ? { ease: "hold" } : {}) }];
    if (x === 12) { const p = R.pick(Object.keys(el.keys || {})), k = p && R.pick(el.keys[p]); return p ? [R.p(0.5) ? { op: "key.move", el: el.id, prop: p, t: k[0], to: t() } : { op: "key.remove", el: el.id, prop: p, ...(R.p(0.5) ? { t: k[0] } : {}) }] : null; }
    if (x === 13) return [R.p(0.5) ? { op: "scene.add", scene: { id: id("q"), length: 1 + R.n(4) }, at: R.n(3) } : { op: "scene.move", scene: scene(), to: R.n(3) }];
    if (x === 14) return [R.p(0.4) ? { op: "scene.remove", scene: scene() } : { op: "scene.set", scene: scene(), set: R.pick([{ name: R.pick(NAMES) }, { length: 1 + R.n(5) }, { transition: { type: "fade" } }, { transition: null }, { camera: { x: 5, keys: { zoom: [[0, 1], [1, 2]] } } }, { camera: null }, { background: "#123456" }]) }];
    if (x === 15) return [{ op: "scene.trim", scene: scene(), edge: R.pick(["start", "end"]), by: R.pick([0.5, 1, -1]) }];
    if (x === 16) return [{ op: "scene.stretch", scene: scene(), length: 1 + R.n(6) }];
    if (x === 17) return [{ op: "doc.set", set: R.pick([{ size: [1080, 1080] }, { fps: 60 }, { theme: { accent: "#ff0000" } }, { theme: { accent: null } }, { background: "#fff" }, { captionStyle: { size: 40 } }]) }];
    if (x === 18) { const c = R.pick(m.captions); return [c && R.p(0.6) ? R.pick([{ op: "caption.remove", caption: c.id }, { op: "caption.set", caption: c.id, set: { text: R.pick(WORDS), to: c.from + 2 } }]) : { op: "caption.add", caption: { id: id("k"), text: "Say", from: t(), to: 9, ...(R.p(0.5) ? { scene: scene() } : {}) } }]; }
    const q = R.pick(m.sounds);
    return [q && R.p(0.6) ? R.pick([{ op: "sound.remove", sound: q.id }, { op: "sound.set", sound: q.id, set: { volume: 0.5, at: t() } }]) : { op: "sound.add", sound: { id: id("w"), src: "assets/a.mp3", ...(R.p(0.5) ? { scene: scene() } : {}) } }];
  },
};

// ---------- a doc, as viewer/doc-editor.js keeps its steps (doc-history.js), its text as the file has it

export const MD = ["Plain words here.", "## A heading", "- one\n- two\n  - deeper\n- three", "1. first\n2. second", "- [ ] to do\n- [x] done", "> a quote", "```js\nlet a = 1;\n\nb();\n```", "| A | B |\n| --- | ---: |\n| x | 1 |\n| y | 2 |", "---", "![pic](assets/a.png)", "Words with **bold**, *italic*, `code` and a [link](https://example.com).", "$$\na^2\n$$", "Caf\u00e9 \u8a08\u753b \u0645\u0631\u062d\u0628\u0627 \ud83c\udf5e", "<details>\n<summary>More</summary>\n\nInside.\n\n</details>", "Two lines<br>in one"];
let blockIds = 0;
const withIds = (l) => l.map((b) => (b.id ? b : { ...b, id: `b${++blockIds}` }));
KINDS.doc = {
  start() { const h = createHistory(), blocks = withIds(parseDoc("# Title\n\nFirst line of words.\n\nSecond line of words.\n")); h.settle(h.capture(blocks)); return { h, blocks }; },
  // (each block written afresh: a line break as <br> or as \\ and a list's own numbers are the same doc)
  shown: ({ blocks }) => ({ md: serializeDoc(blocks.map((b) => ({ ...cloneBlock(b), raw: null, dirty: true }))) }),
  do(s, ops) {
    const next = withIds(this.edit(s.blocks.map(cloneBlock), ops[0]) || []);
    if (!next.length || this.shown({ blocks: next }).md === this.shown(s).md) return null;
    s.h.begin(() => s.h.capture(s.blocks), null);
    s.h.settle(s.h.capture(next));
    return [{ h: s.h, blocks: next }, {}];
  },
  back(s, e) {
    const at = s.h.capture(s.blocks), live = new Map(at.blocks.map((b, i) => [b, s.blocks[i]])), to = s.h[e.undone ? "redo" : "undo"](at);
    if (!to) return null;
    const blocks = to.blocks.map((b) => live.get(b) || cloneBlock(b));
    to.done(s.h.capture(blocks));
    return [{ h: s.h, blocks }, { undone: !e.undone }];
  },
  edit(l, o) {
    const b = l[o.i], own = () => { b.raw = null; b.dirty = true; };
    if (o.op !== "add" && !b) return null;
    if (o.op === "add") { l.splice(o.i, 0, ...parseDoc(o.md)); return l; }
    if (o.op === "delete") { l.splice(o.i, o.n || 1); return l.length ? l : null; }
    if (o.op === "move") { l.splice(o.to, 0, ...l.splice(o.i, 1)); return l; }
    if (o.op === "kind" && b.inl) { b.type = o.type; b.level = o.level; own(); return l; }
    if (o.op === "indent" && b.inl) { b.indent = Math.max(0, (b.indent || 0) + o.by); own(); return l; }
    if (o.op === "cell" && b.rows) { const r = o.r % b.rows.length, c = o.c % b.rows[r].length; b.rows = b.rows.map((row, k) => (k === r ? row.map((x, q) => (q === c ? [{ text: o.text }] : x)) : row)); own(); return l; }
    if (o.op === "row" && b.rows) { b.rows = b.rows.slice(); if (o.out && b.rows.length > 1) b.rows.splice(1, 1); else b.rows.splice(1, 0, b.rows[0].map(() => [{ text: "n" }])); own(); return l; }
    const size = b.type === "code" ? b.text.length : b.inl ? plainOf(b).length : -1, a = Math.min(size, o.a ?? 0), z = Math.min(size, o.z ?? a);
    if (size < 0) return null;
    if (o.op === "type") { if (b.type === "code") b.text = b.text.slice(0, a) + o.text + b.text.slice(z); else b.inl = spliceRuns(b.inl, a, z, o.text); own(); return l; }
    if (!b.inl) return null;
    if (o.op === "mark") { b.inl = markRuns(b.inl, a, z, o.k, true); own(); return l; }
    if (o.op === "split") { const rest = { ...b, id: null, inl: sliceRuns(b.inl, a), raw: null, dirty: true }; b.inl = sliceRuns(b.inl, 0, a); own(); l.splice(o.i + 1, 0, rest); return l; }
    if (o.op === "join" && o.i && l[o.i - 1].inl) { const up = l[o.i - 1]; up.inl = concatRuns(up.inl, b.inl); up.raw = null; up.dirty = true; l.splice(o.i, 1); return l; }
    return null;
  },
  step(R, { blocks }) {
    const i = R.n(blocks.length), a = R.n(30), z = a + R.n(12), x = R.n(18);
    if (x < 6) return [{ op: "type", i, a, z: R.p(0.6) ? a : z, text: R.pick(["new ", "x", "", "caf\u00e9 ", "*not bold*", "1. ", "# ", "\ud83c\udf5e"]) }];
    if (x < 8) return [{ op: "add", i: R.n(blocks.length + 1), md: R.some(MD, 3).join("\n\n") }];
    if (x === 8) return [{ op: "delete", i, n: 1 + R.n(3) }];
    if (x === 9) return [{ op: "move", i, to: R.n(blocks.length) }];
    if (x < 12) return [{ op: "split", i, a }];
    if (x === 12) return [{ op: "join", i }];
    if (x === 13) return [{ op: "mark", i, a, z, k: R.pick(["b", "i", "code"]) }];
    if (x === 14) return [{ op: "kind", i, type: R.pick([...new Set(blocks.filter((b) => b.inl).map((b) => b.type))]) }];
    if (x === 15) return [{ op: "indent", i, by: R.pick([1, -1]) }];
    const t = blocks.findIndex((b) => b.rows);
    return t < 0 ? null : [x === 16 ? { op: "cell", i: t, r: R.n(4), c: R.n(3), text: R.pick(["9", "", "a|b", "two words"]) } : { op: "row", i: t, out: R.p(0.5) }];
  },
};

// ---------- the run

const no = (x) => x instanceof OpError || x instanceof SheetOpError || x.name === "AssertionError";

// script: what is done, {do: ops}, "undo" or "redo", one after the other. -> null, or what went wrong: {at, why, was, is}.
export function play(kind, script) {
  const K = KINDS[kind];
  let s = K.start(), fault = null;
  const states = [clone(K.shown(s))], undo = [], redo = [];
  const step = (from, to, verb) => {
    const e = from.pop();
    let r;
    try { r = K.back(s, e); } catch (x) { if (!no(x)) throw x; return { why: `${verb} was refused: ${x.message}` }; }
    if (!r) return { why: `${verb} changed nothing` };
    s = r[0];
    to.push(r[1]);
    const was = states[undo.length], is = clone(K.shown(s));
    try { assert.deepEqual(is, was); } catch { return { why: `${verb} left it otherwise`, was, is }; }
    return null;
  };
  const doing = (ops) => {
    let r;
    try { r = K.do(s, clone(ops)); } catch (x) { if (!no(x)) throw x; return false; }
    if (!r) return false;
    s = r[0];
    undo.push(r[1]);
    redo.length = 0;
    states.length = undo.length;
    states.push(clone(K.shown(s)));
    return true;
  };
  const one = (a) => (a === "undo" ? (undo.length ? step(undo, redo, a) : null) : a === "redo" ? (redo.length ? step(redo, undo, a) : null) : (doing(a.do), null));
  for (let i = 0; i < script.length; i++) if ((fault = one(script[i]))) return { at: i, ...fault };
  while (undo.length) if ((fault = step(undo, redo, "undo"))) return { at: script.length, ...fault };
  while (redo.length) if ((fault = step(redo, undo, "redo"))) return { at: script.length, ...fault };
  return null;
}

// A row of steps made by chance, each from the render as it is then.
export function scriptOf(kind, seed) {
  const K = KINDS[kind], R = chance(seed), out = [];
  let made = 0, s = K.start();
  const id = (p) => `${p}${++made}`, undo = [], redo = [];
  const back = (from, to, verb) => { const r = K.back(s, from.pop()); if (r) { s = r[0]; to.push(r[1]); } out.push(verb); };
  try {
    for (let i = 6 + R.n(26); i > 0; i--) {
      if (undo.length && R.p(0.2)) { back(undo, redo, "undo"); continue; }
      if (redo.length && R.p(0.4)) { back(redo, undo, "redo"); continue; }
      const ops = K.step(R, s, id);
      if (!ops?.length) continue;
      let r;
      try { r = K.do(s, clone(ops)); } catch (x) { if (!no(x)) throw x; continue; }
      if (!r) continue;
      for (let more = ops; more?.length;) {
        out.push({ do: clone(more) });
        s = r[0];
        undo.push(r[1]);
        redo.length = 0;
        more = r[2];
        if (!more?.length) break;
        try { r = K.do(s, clone(more)); } catch (x) { if (!no(x)) throw x; break; }
        if (!r) break;
      }
    }
  } catch (x) { if (!no(x)) throw x; }      // (play says it)
  return out;
}

// The same fault with as little as it takes.
export function shorten(kind, script) {
  const bad = (l) => { try { return !!play(kind, l); } catch { return false; } };
  let l = clone(script);
  for (let again = true; again;) {
    again = false;
    for (let i = l.length - 1; i >= 0; i--) {
      const less = l.filter((_, k) => k !== i);
      if (bad(less)) { l = less; again = true; continue; }
      if (!l[i].do) continue;
      for (let j = l[i].do.length - 1; j >= 0 && l[i].do.length > 1; j--) {
        const t = clone(l);
        t[i].do.splice(j, 1);
        if (bad(t)) { l = t; again = true; }
      }
      for (const o of l[i].do) for (const at of [o, o.set, o.item, o.note, o.entry, o.style, o.attrs]) for (const k of Object.keys(at || {})) {
        if (["op", "id", "file", "kind", "path", "tag", "parent", "page", "sheet", "md", "i"].includes(k)) continue;
        const v = at[k];
        delete at[k];
        if ((at !== o.set || Object.keys(at).length) && bad(l)) again = true; else at[k] = v;
      }
    }
  }
  return l;
}

const HELD = JSON.stringify;
export function difference(a, b, at = "") {
  if (HELD(a) === HELD(b)) return [];
  if (a && b && typeof a === "object" && typeof b === "object" && !(Array.isArray(a) && a.every((x) => typeof x !== "object"))) return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => difference(a[k], b[k], `${at}.${k}`));
  try { assert.deepEqual(a, b); return []; } catch { return [`${at}: was ${HELD(a)?.slice(0, 300)}, is ${HELD(b)?.slice(0, 300)}`]; }
}

if (process.argv[1]?.endsWith("undo-sim.mjs")) {
  const [kind, from, to = from] = process.argv.slice(2), seen = new Map();
  let bad = 0;
  for (let seed = Number(from); seed <= Number(to); seed++) {
    const script = scriptOf(kind, seed);
    let f;
    try { f = play(kind, script); } catch (e) { console.log(`seed ${seed} broke: ${e.stack}`); bad++; continue; }
    if (!f) continue;
    bad++;
    if (seen.size > 24) continue;
    const l = shorten(kind, script), g = play(kind, l), key = `${g.why} ${difference(g.was, g.is).map((x) => x.replace(/[a-z]+\d+|\d+/g, "#").slice(0, 60)).sort()[0] || ""} ${l.at(-1)?.do?.map((o) => o.op) ?? l.at(-1)}`;
    if (seen.has(key)) { seen.get(key).n++; continue; }
    seen.set(key, { n: 1, seed, l, g });
  }
  for (const { n, seed, l, g } of seen.values()) console.log(`\n${n} times, seed ${seed}: ${g.why}\n${l.map((a) => "  " + (a.do ? HELD(a.do) : a)).join("\n").slice(0, 1800)}\n${difference(g.was, g.is).slice(0, 6).map((x) => "    " + x).join("\n")}`);
  console.log(`\n${kind}: ${bad} of ${Number(to) - Number(from) + 1} went wrong`);
}
