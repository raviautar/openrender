// Taking back an agent's change to a sheet never loses a person's work and never changes another cell. The server's
// part is done here by hand: an agent's batches make one undo list, and what a person puts in or takes out moves it.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { followAnchor } from "../viewer/sheet-anchor.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { parseAddr, addr } from "../viewer/sheet-formula.js";
import { startServer } from "./helpers.mjs";
import { planUndo, movedBy, undoBetween } from "../lib/undo-sheet.mjs";

const clone = (v) => JSON.parse(JSON.stringify(v));
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);

// A book with the first ops done, then batches [who, ...ops] one after the other: {m, undo}.
function story(first, ...batches) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, clone(first));
  return { m, undo: go(m, [], batches) };
}
// coms: comments on cells, {word: what its cell says, anchor}, which go along.
function go(m, undo, batches, coms = []) {
  for (const [who, ...ops] of batches) {
    const out = applySheetOps(m, clone(ops));
    for (const c of coms) c.anchor = followAnchor(c.anchor, out.changed.moves);
    if (who === "agent") undo = [...clone(out.undo), ...undo];
    else for (const s of out.changed.shifts) undo = movedBy(m, undo, s);
  }
  return undo;
}
// The agent's change taken back with one answer to every question: {book, asked, notes, back: the undo of the undo}.
function takeBack({ m, undo }, answer = "keep") {
  const was = clone(m), asked = [], notes = [];
  const ops = planUndo(m, clone(undo), (o) => { asked.push(o); return answer; }, notes);
  assert.deepEqual(m, was);
  const after = clone(m), out = applySheetOps(after, clone(ops));
  // As one write it is what it was worked out to be, step by step.
  const steps = clone(m);
  for (const op of ops) applySheetOps(steps, [clone(op)]);
  assert.deepEqual(sorted(after), sorted(steps));
  return { m: after, S: after.sheets.s1, asked: asked.map((o) => o.label), notes, back: out.undo, trail: out.changed.moves };
}
const set = (at, v, sheet = "s1") => ({ op: "cells.set", sheet, at, values: Array.isArray(v) ? v : [[v]] });
const GRID = [set("A1", [["h", "n"], ["a", 1], ["b", 2], ["c", 3]])];
const PLAN = [...GRID, { op: "sheet.add", id: "s2", name: "Plan" }, set("A1", "old", "s2"), set("D1", "=Plan!A1")];
const names = (m) => m.book.sheets.map((s) => s.name);

// ---------- what a person did in rows, columns and sheets the agent added

test("a colour, a height, a merge, a format by rule or a name in an added row is asked about, and stays", () => {
  const added = ["agent", { op: "rows.insert", sheet: "s1", at: 3, count: 2 }];
  for (const [mine, there] of [
    [{ op: "cells.format", sheet: "s1", range: "A3", style: { fill: "#f00" } }, (m) => m.sheets.s1.cells.A3?.s.fill === "#f00"],
    [{ op: "rows.resize", sheet: "s1", at: 3, size: 60 }, (m) => m.sheets.s1.rows[3]?.h === 60],
    [{ op: "merge", sheet: "s1", range: "A3:B4" }, (m) => m.sheets.s1.merges.includes("A3:B4")],
    [{ op: "cf.add", id: "f", sheet: "s1", range: "A3:B3", rule: { kind: "gt", value: 1 } }, (m) => m.sheets.s1.cf.length === 1],
    [{ op: "name.set", name: "Mine", ref: "Sheet1!B3" }, (m) => m.book.names.Mine === "Sheet1!$B$3"],
  ]) {
    const s = story(GRID, added, ["me", mine]);
    const kept = takeBack(s);
    assert.deepEqual(kept.asked, ["the added rows 3:4 on Sheet1"], mine.op);
    assert.ok(there(kept.m), mine.op);
    assert.equal(takeBack(s, "undo").S.cells.A3.v, "b");
  }
});

test("a formula or a chart that reads an added row keeps it, unless the person says otherwise", () => {
  const added = ["agent", { op: "rows.insert", sheet: "s1", at: 3 }, set("A3", [["x", 9]])];
  const s = story(GRID, added, ["me", set("D1", "=B3*2")]);
  const r = takeBack(s);
  assert.equal(r.asked.length, 1);
  assert.equal(r.S.cells.D1.f, "=B3*2");
  assert.equal(r.S.cells.B4.v, 2);
  const c = takeBack(story(GRID, added, ["me", { op: "chart.add", sheet: "s1", id: "c", type: "bar", range: "A3:B3", at: "E2" }]));
  assert.equal(c.asked.length, 1);
  assert.equal(c.S.charts[0].range, "A3:B3");
  // One that only runs over the added row shrinks back, with no question.
  const sum = takeBack(story(GRID, added, ["me", set("D1", "=SUM(B2:B5)")]));
  assert.deepEqual([sum.asked, sum.S.cells.D1.f], [[], "=SUM(B2:B4)"]);
});

test("a name on a sheet the agent added is asked about before the sheet goes", () => {
  const s = story(GRID, ["agent", { op: "sheet.add", id: "ag", name: "Sum" }, set("A1", 5, "ag")], ["me", { op: "name.set", name: "Tot", ref: "Sum!A1" }]);
  const r = takeBack(s);
  assert.deepEqual(r.asked, ["the tab “Sum”"]);
  assert.equal(r.m.book.names.Tot, "Sum!$A$1");
});

// ---------- sheets and their names

test("a deleted sheet comes back beside the person's new one of that name, and its formulas read it, not the new one", () => {
  for (const id of ["s9", "s2"]) {            // s2: the new sheet got the deleted one's id
    const r = takeBack(story(PLAN, ["agent", set("A2", "agent", "s2")], ["agent", { op: "sheet.delete", sheet: "s2" }],
      ["me", { op: "sheet.add", id, name: "Plan" }, set("A1", "mine", id), { op: "rows.insert", sheet: id, at: 1 }]));
    assert.deepEqual([names(r.m).sort(), r.asked], [["Plan", "Plan 2", "Sheet1"], []]);
    const back = r.m.book.sheets.find((s) => s.name === "Plan 2").id;
    assert.deepEqual(r.m.sheets[back].cells, { A1: { v: "old" } });
    assert.deepEqual(r.m.sheets[id].cells, { A2: { v: "mine" } });
    assert.equal(r.S.cells.D1.f, "='Plan 2'!A1");
  }
});

test("formulas from before the agent's rename follow rows put in after it", () => {
  const s = story([...PLAN, set("B1", "=Sheet1!B3", "s2")], ["agent", set("B1", 7, "s2")], ["agent", { op: "sheet.rename", sheet: "s1", name: "Log" }], ["me", { op: "rows.insert", sheet: "s1", at: 2 }]);
  assert.equal(takeBack(s).m.sheets.s2.cells.B1.f, "=Sheet1!B4");
});

test("a name that can't go back, for the person took it: formulas still read the sheet they meant", () => {
  const r = takeBack(story([...PLAN, set("B1", "=Sheet1!B3", "s2")], ["agent", set("B1", "=Sheet1!B2", "s2")], ["agent", { op: "sheet.rename", sheet: "s1", name: "Log" }], ["me", { op: "sheet.add", id: "s9", name: "Sheet1" }]));
  assert.deepEqual(names(r.m), ["Log", "Plan", "Sheet1"]);
  assert.equal(r.m.sheets.s2.cells.B1.f, "=Log!B3");
  assert.deepEqual(r.asked, []);
  assert.equal(r.notes.length, 1);
});

// ---------- one cell, one column

test("a value typed over the one that replaced a formula stays", () => {
  const s = story([set("A1", "=1+1")], ["agent", set("A1", 5)], ["me", set("A1", 6)]);
  assert.deepEqual(takeBack(s).S.cells.A1, { v: 6 });
  assert.deepEqual(takeBack(s, "undo").S.cells.A1, { f: "=1+1" });
});

test("undoing the later edit too takes back the field both changed, not the person's other ones", () => {
  const cell = story(GRID, ["agent", set("B2", 10)], ["me", set("B2", 11), { op: "cells.format", sheet: "s1", range: "B2", style: { b: true } }]);
  assert.deepEqual(takeBack(cell, "undo").S.cells.B2, { v: 1, s: { b: true } });
  const chart = story([...GRID, { op: "chart.add", sheet: "s1", id: "c", type: "bar", range: "A1:B3", title: "One" }], ["agent", { op: "chart.update", sheet: "s1", chart: "c", title: "Two" }], ["me", { op: "chart.update", sheet: "s1", chart: "c", title: "Three", w: 700 }]);
  const { title, w } = takeBack(chart, "undo").S.charts[0];
  assert.deepEqual([title, w], ["One", 700]);
});

test("what the person put back to an earlier step of the agent's is theirs: asked about, and it stays", () => {
  const s = story([set("A1", 1)], ["agent", set("A1", 2)], ["agent", set("A1", 3), { op: "rows.insert", sheet: "s1", at: 1 }], ["me", set("A2", 2)]);
  const r = takeBack(s);
  assert.deepEqual([r.asked, r.S.cells.A1.v], [["A1 on Sheet1"], 2]);
  assert.equal(takeBack(s, "undo").S.cells.A1.v, 1);
});

test("a column the agent made wider and the person hid: no question, the width goes back and it stays hidden", () => {
  const r = takeBack(story(GRID, ["agent", { op: "cols.resize", sheet: "s1", at: "B", size: 200 }], ["me", { op: "cols.hide", sheet: "s1", at: "B" }]));
  assert.deepEqual([r.asked, r.S.cols.B], [[], { hidden: true }]);
});

test("a table that can't come back, for the person made one there, is said", () => {
  const r = takeBack(story([...GRID, { op: "table.add", sheet: "s1", id: "t", range: "A1:B4" }], ["agent", { op: "table.remove", sheet: "s1", table: "t" }], ["me", { op: "table.add", sheet: "s1", id: "u", range: "A1:B3" }]));
  assert.deepEqual(r.S.tables.map((t) => t.id), ["u"]);
  assert.match(r.notes[0], /doesn't come back/);
});

test("an agent's restore taken back: the order of the sheets, a name on a sheet it brought back, and a sheet's own name", () => {
  const after = story(PLAN).m, before = clone(after);
  applySheetOps(before, [{ op: "sheet.move", sheet: "s2", to: 0 }, { op: "sheet.delete", sheet: "s1" }, { op: "sheet.add", id: "n1", name: "Sheet1" }]);
  applySheetOps(after, [{ op: "sheet.add", id: "n2", name: "More" }, { op: "name.set", name: "Tot", ref: "More!A1" }, { op: "sheet.move", sheet: "n2", to: 0 }]);
  for (const [from, to] of [[before, after], [after, before]]) {
    const r = takeBack({ m: to, undo: undoBetween(from, to) });
    assert.deepEqual([r.asked, sorted(r.m)], [[], sorted(from)]);
  }
});

// ---------- thousands of made-up stories, the same ones every time (SEED and STORIES: others, and more)

const SEED = Number(process.env.SEED) || 1, STORIES = Number(process.env.STORIES) || 0;

function dice(seed) {
  const next = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (a, b) => a + Math.floor(next() * (b - a + 1));
  return { int, pick: (list) => list[int(0, list.length - 1)], maybe: (p) => next() < p };
}
const ROWS = 6, COLS = 4;
// Every cell says something of its own, so one that lands elsewhere shows.
const BASE = ["s1", "s2"].flatMap((id) => [...(id === "s2" ? [{ op: "sheet.add", id, name: "Plan" }] : []), set("A1", Array.from({ length: ROWS }, (_, r) => Array.from({ length: COLS }, (_, c) => `${id} ${r} ${c}`)), id)])
  .concat(set("F1", [["=SUM(A2:B5)"], ["=Plan!B3"]]), set("F1", "=Sheet1!B3", "s2"), { op: "merge", sheet: "s1", range: "C5:D6" }, { op: "name.set", name: "Base", ref: "Sheet1!B2:B4" }, { op: "chart.add", sheet: "s2", id: "c0", type: "bar", range: "Sheet1!A1:B4", at: "H2" });
const T0 = "2026-01-01T00:00:00.000Z";
let n = 0;
function makeUp({ int, pick, maybe }, who, kinds, m) {
  const sheet = pick(m.book.sheets).id, r = int(0, ROWS), c = int(0, COLS), at = addr(r, c), range = `${at}:${addr(r + int(0, 2), c + 1)}`, axis = pick(["rows", "cols"]);
  const word = () => `${who} ${n++}`;
  const other = pick(m.book.sheets).name;
  return {
    set: () => set(at, Array.from({ length: int(1, 2) }, () => [word(), word()]), sheet),
    formula: () => set(at, `='${other}'!${addr(int(0, ROWS), int(0, COLS))}&"${word()}"`, sheet),
    format: () => ({ op: "cells.format", sheet, range, style: { fill: word() } }),
    clear: () => ({ op: "cells.clear", sheet, range, what: "all" }),
    insert: () => ({ op: `${axis}.insert`, sheet, at: int(1, 6), count: int(1, 3) }),
    delete: () => ({ op: `${axis}.delete`, sheet, at: int(1, 5), count: int(1, 2) }),
    moveRows: () => ({ op: `${axis}.move`, sheet, at: int(1, 5), count: int(1, 2), to: int(1, 8) }),
    group: () => ({ op: `${axis}.group`, sheet, at: int(2, 5), count: int(1, 3), id: `g${who}${n++}` }),
    fold: () => ({ op: `${axis}.fold`, sheet, closed: maybe(0.6) }),
    ungroup: () => ({ op: `${axis}.ungroup`, sheet, at: int(2, 5), count: int(1, 2) }),
    view: () => ({ op: "view.add", sheet, id: `v${n++}`, name: word(), tables: { t0: { filters: { [pick(["A", "B", "C"])]: { values: ["x"] } }, sort: [{ col: pick(["A", "D"]) }] } } }),
    size: () => ({ op: `${axis}.resize`, sheet, at: int(1, 6), size: int(20, 300) }),
    merge: () => ({ op: "merge", sheet, range }),
    table: () => ({ op: "table.add", sheet, id: `t${n++}`, range: `${at}:${addr(r + 2, c + 1)}` }),
    chart: () => ({ op: "chart.add", sheet, id: `c${n++}`, type: "bar", range, at: "H4", title: word() }),
    name: () => ({ op: "name.set", name: pick(["Base", "Two"]), ref: `'${other}'!${range}` }),
    source: () => ({ op: "source.add", sheet, at, id: `i${n++}`, kind: "url", url: `https://x.com/${n}`, time: T0, values: Array.from({ length: int(1, 4) }, () => [word(), maybe(0.2) ? null : word()]), over: maybe(0.7) }),
    fill: () => { const [on, x] = pick(m.book.sheets.flatMap((s) => m.sheets[s.id].sources.map((y) => [s.id, y]))) || []; return { op: "source.fill", sheet: on, source: x?.id, time: T0, values: Array.from({ length: int(1, 5) }, () => Array.from({ length: int(1, 3) }, word)), over: maybe(0.7) }; },
    unsource: () => { const [on, x] = pick(m.book.sheets.flatMap((s) => m.sheets[s.id].sources.map((y) => [s.id, y]))) || []; return maybe(0.5) ? { op: "source.remove", sheet: on, source: x?.id } : { op: "source.update", sheet: on, source: x?.id, url: `https://y.com/${word().replace(" ", "/")}` }; },
    sort: () => ({ op: "sort", sheet, range: "A1:D6", by: [{ col: int(1, 4), desc: maybe(0.5) }] }),
    cut: () => ({ op: "cells.copy", sheet, from: range, to: addr(int(0, ROWS), int(0, COLS)), cut: true }),
    addSheet: () => ({ op: "sheet.add", id: `n${n++}`, name: pick(["Plan", "Sheet1", "More"]) }),
    deleteSheet: () => ({ op: "sheet.delete", sheet }),
    rename: () => ({ op: "sheet.rename", sheet, name: `Name ${n++}` }),
    move: () => ({ op: "sheet.move", sheet, to: int(0, 2) }),
  }[pick(kinds)]();
}
// A batch of one to three ops that can be done.
function batch(d, who, kinds, m) {
  const trial = clone(m), ops = [];
  for (let i = d.int(1, 3); i--;) { const op = makeUp(d, who, kinds, trial); try { applySheetOps(trial, [clone(op)]); ops.push(op); } catch {} }
  return [who, ...ops];
}
const EDITS = ["set", "set", "formula", "format", "clear", "size", "merge", "table", "chart", "name", "group", "ungroup", "fold", "view", "source", "fill", "fill", "unsource"], MOVES = ["insert", "insert", "delete"], SHEETS = ["addSheet", "deleteSheet", "move"];

test("nobody else wrote: the book is exactly as before, and the undo taken back gives the change again", () => {
  for (let i = 0; i < (STORIES || 120); i++) {
    const seed = SEED * 1e6 + i, d = dice(seed), s = story(BASE), before = clone(s.m);
    for (let i = d.int(1, 4); i--;) s.undo = go(s.m, s.undo, [batch(d, "agent", [...EDITS, ...MOVES, "moveRows", "moveRows", ...SHEETS, "rename", "sort", "cut"], s.m)]);
    const r = takeBack(s);
    assert.deepEqual([r.asked, sorted(r.m)], [[], sorted(before)], `story ${seed}`);
    assert.deepEqual(sorted(takeBack({ m: r.m, undo: r.back }).m), sorted(s.m), `story ${seed}, back`);
  }
});

// Where each word is: word -> {sheet, r, c}; one that is there twice is left out.
function words(m) {
  const at = new Map();
  for (const { id } of m.book.sheets) for (const [a, cell] of Object.entries(m.sheets[id].cells)) if (typeof cell.v === "string") at.set(cell.v, at.has(cell.v) ? null : { sheet: id, ...parseAddr(a) });
  return at;
}
// What a formula of makeUp reads: {tag -> the word in the cell it points at}.
function reads(m) {
  const out = new Map();
  for (const { id } of m.book.sheets) for (const { f } of Object.values(m.sheets[id].cells)) {
    const p = /^=(?:(?:'(.+)'|(\w+))!)?([A-Z]+\d+|#REF!)&"(me \d+)"$/.exec(f || "");
    if (p) out.set(p[4], m.sheets[m.book.sheets.find((s) => s.name === (p[1] || p[2]))?.id ?? id]?.cells[p[3]]?.v ?? null);
  }
  return out;
}

test("whatever a person did before, between and after stays, beside the same cells, and their formulas read what they read", () => {
  let asked = 0, followed = 0, noted = 0;
  for (let k = 0; k < (STORIES || 250); k++) {
    const seed = SEED * 1e6 + k, d = dice(seed * 7919), s = story(BASE), coms = [], say = `story ${seed}`;
    const turns = seed % 2 === 0;         // the agent moves rows too: taken back, they are beside others again
    const agent = [...EDITS, ...MOVES, ...MOVES, ...(turns ? ["moveRows", "moveRows"] : []), ...(seed % 3 ? [] : [...SHEETS, "rename"])], me = ["set", "set", "formula", "format", "size", "merge", "table", "chart", "view", "source", "fill", ...MOVES, "moveRows"];
    for (let i = d.int(2, 5); i--;) {
      s.undo = go(s.m, s.undo, [d.maybe(0.5) ? batch(d, "agent", agent, s.m) : batch(d, "me", me, s.m)], coms);
      const all = [...words(s.m)].filter(([, a]) => a), [word, a] = all.length ? d.pick(all) : [];
      if (word) coms.push({ word, anchor: { sheet: a.sheet, cell: addr(a.r, a.c) } });
    }
    const r = takeBack(s), was = words(s.m), now = words(r.m);
    asked += r.asked.length ? 1 : 0;
    for (const [word, a] of was) {
      if (!word.startsWith("me") || !a) continue;
      const b = now.get(word);
      assert.ok(b, `${say}: ${word} is gone`);
      if (!turns) for (const [beside, x] of was) {
        const y = now.get(beside);
        if (!x || !y || x.sheet !== a.sheet) continue;
        assert.deepEqual([y.sheet === b.sheet, Math.sign(y.r - b.r), Math.sign(y.c - b.c)], [true, Math.sign(x.r - a.r), Math.sign(x.c - a.c)], `${say}: ${word} and ${beside}`);
      }
    }
    for (const { word, anchor } of coms) {
      const a = now.get(word), an = followAnchor(anchor, r.trail);
      if (a) { noted++; assert.deepEqual([an.sheet, an.cell, !!an.gone], [a.sheet, addr(a.r, a.c), false], `${say}: the comment on ${word}`); }
    }
    for (const [tag, read] of reads(s.m)) {
      assert.ok(reads(r.m).has(tag), `${say}: the formula of ${tag} is gone`);
      if (read && now.get(read)) { followed++; assert.equal(reads(r.m).get(tag), read, `${say}: ${tag}`); }
    }
    // Colours and charts too: each says whose it is.
    const marks = (m) => new Set(JSON.stringify(m.sheets).match(/"(?:fill|title|name|url)":"[^"]*\bme[ /]\d+"/g));
    for (const x of marks(s.m)) assert.ok(marks(r.m).has(x), `${say}: ${x}`);
    assert.deepEqual(sorted(takeBack({ m: r.m, undo: r.back }).m), sorted(s.m), `${say}, back`);
  }
  assert.ok(asked > 10 && followed > 10 && noted > 10, `${asked} with a question, ${followed} formulas followed, ${noted} comments`);
});

// ---------- through the server

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.app.close(); S.cleanup(); });
async function call(method, p, body) {
  const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });
  return { status: r.status, v: await r.json() };
}
// The same, by the server: {status, v: what the undo said, m: the book after it}.
async function served(first, ...batches) {
  const at = `/api/artifacts/${(await call("POST", "/api/artifacts", { type: "sheet", title: "T" })).v.id}`;
  for (const [who, ...ops] of [["me", ...first], ...batches]) {
    const r = await call("POST", `${at}/sheet/ops`, { ops, ...(who === "me" ? {} : { as: "agent", name: who }) });
    assert.equal(r.status, 200, JSON.stringify(r.v));
  }
  const whole = (await call("GET", `${at}/agent`)).v.changes.find((c) => c.agent.name === "agent").id;
  const { status, v } = await call("POST", `${at}/agent/changes/${whole}/undo`, { as: "agent", name: "agent" });
  const { book, sheets } = (await call("GET", `${at}/sheet`)).v;
  return { status, v, m: { book, sheets }, cells: sheets.s1?.cells };
}
const LIST = [set("A1", [["h", "n"], ["a", 1], ["b", 2], ["c", 3], ["d", 4]])];
const SORT = { op: "sort", sheet: "s1", range: "A1:C5", header: true, by: [{ col: "B", desc: true }] };

test("rows the agent puts in after a cell it wrote, in the same change: both go back", async () => {
  const r = await served(LIST, ["agent", set("B4", "agent")], ["agent", { op: "rows.insert", sheet: "s1", at: 2 }], ["me", { op: "rows.insert", sheet: "s1", at: 1 }]);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  assert.deepEqual([r.cells.B5.v, r.cells.A6.v, r.cells.A7], [3, "d", undefined]);
});

test("the last of two writes goes back alone, also after somebody put a row in above", async () => {
  const at = `/api/artifacts/${(await call("POST", "/api/artifacts", { type: "sheet", title: "T" })).v.id}`, by = { as: "agent", name: "agent" };
  const ops = async (list, who = {}) => assert.equal((await call("POST", `${at}/sheet/ops`, { ops: list, ...who })).status, 200);
  await ops(LIST); await ops([set("B4", "one")], by); await ops([set("B5", "two")], by); await ops([{ op: "rows.insert", sheet: "s1", at: 1 }]);
  const cells = async () => (await call("GET", `${at}/sheet`)).v.sheets.s1.cells, undo = () => call("POST", `${at}/agent/changes/latest/undo`, by);
  const r = await undo();
  assert.equal(r.status, 200, JSON.stringify(r.v));
  assert.deepEqual([(await cells()).B5.v, (await cells()).B6.v, r.v.still.writes], ["one", 4, 1]);
  assert.equal((await undo()).status, 200);
  assert.deepEqual([(await cells()).B5.v, (await cells()).B6.v], [3, 4]);
});

test("cells the agent moved, and somebody took out the column they came from: undo asks before it drops them", async () => {
  const at = `/api/artifacts/${(await call("POST", "/api/artifacts", { type: "sheet", title: "T" })).v.id}`, by = { as: "agent", name: "agent" };
  const ops = async (list, who = {}) => assert.equal((await call("POST", `${at}/sheet/ops`, { ops: list, ...who })).status, 200);
  await ops([set("A2", "mine"), set("C5", "old")]); await ops([{ op: "cells.copy", sheet: "s1", from: "A2", to: "C5", cut: true }], by); await ops([{ op: "cols.delete", sheet: "s1", at: 1 }]);
  const undo = (more) => call("POST", `${at}/agent/changes/latest/undo`, { ...by, ...more }), b5 = async () => (await call("GET", `${at}/sheet`)).v.sheets.s1.cells.B5.v;
  const r = await undo();
  assert.equal(r.status, 409);
  assert.match(JSON.stringify(r.v.overlaps), /moved here from a place that was deleted since/);
  assert.equal(await b5(), "mine");
  assert.equal((await undo({ overlaps: "keep" })).status, 200);
  assert.equal(await b5(), "mine");
});

test("a table the agent sorted: what the person writes in a row goes back with that row", async () => {
  const r = await served(LIST, ["agent", SORT], ["me", set("B2", 44), set("C2", "about d")]);
  assert.deepEqual([r.status, r.cells.A2.v, r.cells.B2.v, r.cells.A5.v, r.cells.B5.v, r.cells.C5.v], [200, "a", 1, "d", 44, "about d"]);
});

test("a person sorted cells the agent changed: undone where the sort put them, and nothing else", async () => {
  const r = await served(LIST, ["agent", set("B3", 4)], ["me", SORT]);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  const rows = [2, 3, 4, 5].map((i) => `${r.cells[`A${i}`].v}${r.cells[`B${i}`].v}`);
  assert.deepEqual(rows.slice().sort(), ["a1", "b2", "c3", "d4"], rows.join(" "));
  assert.equal(rows[0], "b2", "b stays where the sort put it");
});
test("a person sorted a formula the agent wrote: not undone, and said", async () => {
  // (a formula that reads another row would show another number after the sort, which is refused: this one reads none)
  const r = await served(LIST, ["agent", set("C3", "=SUM(2,1)")], ["me", SORT]);
  assert.equal(r.status, 409);
  assert.match(r.v.error, /sorted/);
});

test("the agent sorts and the person deletes or puts in rows among the sorted ones: the rows left go back in order", () => {
  let at = 7;
  const rnd = (n) => { at = (at * 1103515245 + 12345) % 2147483648; return Math.floor((at / 2147483648) * n); };
  for (let t = 0; t < 400; t++) {
    const n = 3 + rnd(6), m = { book: emptyBook(), sheets: { s1: emptySheet() } };
    const rows = Array.from({ length: n }, (_, i) => [`r${i}`, rnd(50)]);
    applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["name", "n"], ...rows] }]);
    const before = rnd(n);          // a cell written before the sort, so its place is seen from there
    let undo = [];
    const agent = (ops) => { undo = [...applySheetOps(m, ops).undo, ...undo]; };
    agent([{ op: "cells.set", at: `C${before + 2}`, values: [["x"]] }]);
    agent([{ op: "sort", range: `A1:C${n + 1}`, by: [{ col: "B", desc: !!rnd(2) }], header: true }]);
    const gone = new Set();
    for (let k = 0; k < 1 + rnd(2); k++) {
      const row = 2 + rnd(n), count = 1 + rnd(2), del = rnd(2);
      const now = (r) => m.sheets.s1.cells[`A${r}`]?.v;
      if (del) for (let r = row; r < row + count; r++) if (now(r)) gone.add(now(r));
      const out = applySheetOps(m, [{ op: del ? "rows.delete" : "rows.insert", at: row, count }]);
      for (const s of out.changed.shifts) undo = movedBy(m, undo, s);
    }
    for (const op of planUndo(m, undo, () => assert.fail("nothing to ask"), [])) applySheetOps(m, [op]);
    const cells = m.sheets.s1.cells, left = [];
    for (let r = 2; r < 60; r++) if (cells[`A${r}`]) { left.push([cells[`A${r}`].v, cells[`B${r}`].v]); assert.equal(cells[`C${r}`], undefined, `case ${t}: the agent's cell stayed`); }
    assert.deepEqual(left, rows.filter(([name]) => !gone.has(name)), `case ${t}`);
  }
});

test("a sheet the person renamed since: no question, and formulas that come back say its new name", async () => {
  const r = await served([...PLAN, set("B1", "=Sheet1!B3", "s2")], ["agent", set("B1", "=Sheet1!B2", "s2")], ["me", { op: "sheet.rename", sheet: "s1", name: "Log" }]);
  assert.deepEqual([r.status, r.m.sheets.s2.cells.B1.f], [200, "=Log!B3"]);
});

test("a deleted sheet's formulas follow rows put in while it was away; frozen rows follow too", async () => {
  const r = await served([...PLAN, set("B1", "=Sheet1!B3", "s2")], ["agent", { op: "sheet.delete", sheet: "s2" }, { op: "freeze", sheet: "s1", rows: 1 }], ["me", { op: "rows.insert", sheet: "s1", at: 1 }]);
  assert.deepEqual([r.status, r.m.sheets.s2.cells.B1.f, r.m.sheets.s1.frozen.rows], [200, "=Sheet1!B4", 0]);
});

test("a sheet the agent added and the person renamed is asked about; a pivot whose data got a row is not", async () => {
  const named = await served(LIST, ["agent", { op: "sheet.add", id: "ag", name: "Sum" }], ["me", { op: "sheet.rename", sheet: "ag", name: "Mine" }]);
  assert.equal(named.status, 409);
  const pivot = await served(LIST, ["agent", { op: "pivot.add", from: "Sheet1!A1:B5", rows: ["h"], values: [{ field: "n", by: "sum" }] }], ["me", { op: "rows.insert", sheet: "s1", at: 3 }]);
  assert.deepEqual([pivot.status, names(pivot.m)], [200, ["Sheet1"]]);
});

test("a sheet added after another was deleted never passes for it", async () => {
  const r = await served(PLAN, ["agent", set("A1", "agent", "s2")], ["me", { op: "sheet.delete", sheet: "s2" }], ["Other", { op: "sheet.add", name: "New" }, set("A1", "agent", "New")]);
  assert.equal(r.m.sheets[r.m.book.sheets.find((s) => s.name === "New").id].cells.A1.v, "agent");
});
