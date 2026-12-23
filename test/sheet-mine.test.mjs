// What one person sees for themselves: filters, saved views and an order of their own (viewer/sheet-order.js, sheet-mine.js,
// sheet.js on the fake DOM). Whatever they type, paste, fill, clear or delete, and whatever others write meanwhile, lands in
// the row it was meant for.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, until, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";
import { orderOf, keepSegments, shiftSegments } from "../viewer/sheet-order.js";
import { fitMine } from "../viewer/sheet-mine.js";
import { applySheetOps, viewOrder, filteredRows, emptySheet, emptyBook } from "../viewer/sheet-ops.js";

after(() => setTimeout(() => process.exit(), 50));       // the page's own clocks

test("an order: which row shows where, and a block on the screen as ranges of the sheet", () => {
  const o = orderOf([{ table: "t", at: 2, rows: [5, 2, 4, 3] }]);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(o.row), [0, 1, 5, 2, 4, 3, 6]);
  assert.deepEqual([2, 3, 4, 5, 6].map(o.place), [3, 5, 4, 2, 6]);
  assert.deepEqual(o.rows(1, 3), [[1, 1], [2, 2], [5, 5]].reduce((l, [a, b]) => { const p = l.at(-1); if (p && a === p[1] + 1) p[1] = b; else l.push([a, b]); return l; }, []));
  assert.deepEqual([o.rows(0, 9), o.places(2, 3)], [[[0, 9]], [[3, 3], [5, 5]]]);
  // rows put in stand beside the row below them, ones taken out are gone
  const S = { ...emptySheet(), tables: [{ id: "t", range: "A2:B7", header: true }], mine: { tables: { t: { sort: [{ col: "A" }] } } } };
  const kept = keepSegments(shiftSegments([{ table: "t", at: 2, rows: [5, 2, 4, 3] }], { axis: "rows", at: 4, count: 1 }), S);
  assert.deepEqual(kept, [{ table: "t", at: 2, rows: [6, 2, 4, 5, 3] }]);
});

const table = (names) => { const m = { book: { ...emptyBook(), sheets: [{ id: "s1", name: "Sheet1" }] }, sheets: { s1: emptySheet() } }; applySheetOps(m, [{ op: "cells.set", at: "A1", values: names }, { op: "table.add", id: "t1", range: `A1:C${names.length}` }]); return m; };

test("a view's filter and order are of who opens it: the shared filter stays another thing; a total row stays last", () => {
  const m = table([["n", "s", "k"], ["a", "x", 3], ["b", "y", 1], ["c", "x", 2], ["sum", "x", "=SUM(C2:C4)"]]), S = m.sheets.s1, val = (r, c) => S.cells["ABC"[c] + (r + 1)]?.v ?? null, show = (sid, r, c) => ({ value: val(r, c), text: String(val(r, c) ?? "") });
  applySheetOps(m, [{ op: "filter.set", table: "t1", col: "B", values: ["y"] }, { op: "view.add", id: "v1", name: "Xs", table: "t1", filters: [{ col: "B", values: ["x"] }], sort: [{ col: "C" }] }]);
  const view = S.views[0];
  assert.deepEqual([[...filteredRows(S, "s1", show)], [...filteredRows(S, "s1", show, view)]], [[1, 3], [2]]);
  assert.deepEqual(viewOrder(S, val, view), [{ table: "t1", at: 1, rows: [2, 3, 1] }]);
  assert.deepEqual(viewOrder(S, val), []);
  assert.throws(() => applySheetOps(m, [{ op: "view.add", name: "xs" }]), /already/);
  assert.throws(() => applySheetOps(m, [{ op: "view.add", name: "New", table: "t1", filters: [{ col: "F", values: [] }] }]), /not in the table/);
  // shown to everyone: the filter is the table's, and the rows move
  applySheetOps(m, [{ op: "view.apply", view: "Xs" }]);
  assert.deepEqual(S.tables[0].filters, { 1: { values: ["x"] } });
  assert.deepEqual([2, 3, 4].map((r) => S.cells["A" + r].v), ["b", "c", "a"]);
});

test("filters kept in the browser follow their column by its header, and go with it", () => {
  const m = table([["Name", "Status", "Due"], ["a", "x", 1]]), S = m.sheets.s1, head = (r, c) => S.cells["ABC"[c] + (r + 1)].v;
  const kept = { tables: { t1: { filters: { A: { values: ["x"] }, C: { op: "gt", value: 1 } }, sort: [{ col: "A" }, { col: "B" }] }, gone: {} }, heads: { t1: { A: "Status", B: "Was", C: "Due" } }, view: "nope" };
  assert.deepEqual(fitMine(kept, S, head), { tables: { t1: { filters: { B: { values: ["x"] }, C: { op: "gt", value: 1 } }, sort: [{ col: "B" }] } } });
});

const ROWS = [["Name", "Status", "Points"], ["ann", "open", 3], ["bob", "done", 1], ["cat", "open", 2], ["dan", "open", 5], ["eve", "done", 4]];
const open = () => openSheet([{ op: "cells.set", at: "A1", values: ROWS }, { op: "table.add", id: "t1", range: "A1:C6" }]);
const look = (p) => { const { G } = hooks.X; return [0, 1, 2, 3, 4, 5].map((i) => G.order.row(i)).filter((r) => !G.hiddenRows.has(r)).map((r) => G.engine.show("s1", r, 0).text); };
const saved = async (p) => { await sleep(10); await until(() => p.page.agentView.settled()); await sleep(15); };
const t1 = () => hooks.X.G.sheet().tables[0];

test("the page: sorted and filtered just for me, nothing of it is sent, and what I type goes in the row I see", async () => {
  const p = await open(), { X } = hooks, { G } = X;
  try {
    X.mine.set(t1(), { sort: [{ col: "C", desc: true }] }, "me");
    assert.deepEqual(look(), ["Name", "dan", "eve", "ann", "cat", "bob"]);
    X.mine.set(t1(), { col: "B", filter: { values: ["open"] } }, "me");
    assert.deepEqual(look(), ["Name", "dan", "ann", "cat"]);
    // the sheet everyone has is as it was
    assert.equal((await p.cells()).A2, "ann");
    assert.equal(t1().filters, undefined);
    // typed in the second row on the screen, which is ann's
    const r = G.order.row(1);
    X.setSel(r, 2); X.startEdit({ text: "50", origin: "type" }); X.commitEdit();
    assert.deepEqual(look(), ["Name", "dan", "ann", "cat"], "the rows stay where they are while one types");
    await saved(p);
    assert.equal((await p.cells()).C5, 50);
    // down the screen from dan is ann, in row 2
    X.setSel(4, 0); X.focus();
    $(".sx-sink")._listeners.get("keydown").forEach((fn) => fn({ key: "ArrowDown", preventDefault() {}, stopPropagation() {} }));
    assert.equal(G.sel.r, 1);
  } finally { p.stop(); }
});

test("the page: copy, paste, fill and clear in an order of my own go to the rows I see, and to no other", async () => {
  const p = await open(), { X } = hooks, { G } = X;
  try {
    X.mine.set(t1(), { col: "B", filter: { values: ["open"] }, sort: [{ col: "C", desc: true }] }, "me");
    assert.deepEqual(look(), ["Name", "dan", "ann", "cat"]);          // rows 5, 2, 4; hidden: 3 and 6
    const paste = (text) => document._listeners?.get("paste")?.forEach((fn) => fn({ preventDefault() {}, clipboardData: { getData: (t) => (t === "text/plain" ? text : "") } }));
    document.activeElement = $(".sx-sink");
    X.setSel(4, 3);
    paste("1\n2\n3");
    await sleep(30);
    await saved(p);
    let c = await p.cells();
    assert.deepEqual([c.D5, c.D2, c.D4, c.D3, c.D6], [1, 2, 3, undefined, undefined]);
    // the first three rows on the screen, selected and cleared: the ones a filter hides keep theirs
    X.setSel(4, 2); X.setSel(3, 2, { extend: true, end: { r: 3, c: 2 } });
    assert.deepEqual(G.sel.ranges.map((g) => [g.r1, g.r2]), [[1, 1], [3, 5]]);
    await X.clearSel();
    await saved(p);
    c = await p.cells();
    assert.deepEqual([c.C2, c.C3, c.C4, c.C5, c.C6], [undefined, 1, undefined, undefined, 4]);
    // one step back
    X.undo();
    await saved(p);
    assert.equal((await p.cells()).C5, 5);
  } finally { p.stop(); }
});

test("the page: rows someone else puts in and sorts while I look at mine: my order, my filter and my open cell follow", async () => {
  const p = await open(), { X } = hooks, { G } = X;
  try {
    X.mine.set(t1(), { sort: [{ col: "C", desc: true }] }, "me");
    X.setSel(1, 1); X.startEdit({ text: "wait", origin: "type" });                    // ann's status
    const e = await p.agent([{ op: "rows.insert", sheet: "s1", at: 2 }, { op: "cells.set", sheet: "s1", at: "A2", values: [["zoe", "open", 9]] }]);
    e.hear();
    await until(() => G.engine.show("s1", 1, 0).text === "zoe");
    assert.equal(G.editing.r, 2);
    X.commitEdit();
    await saved(p);
    const c = await p.cells();
    assert.deepEqual([c.A3, c.B3, c.B2], ["ann", "wait", "open"]);
    assert.deepEqual(look().slice(0, 4), ["Name", "zoe", "dan", "eve"], "what they wrote is in my order once the cell is closed");
    // a column put in before: the filter is still on the status
    X.mine.set(t1(), { col: "B", filter: { values: ["done"] } }, "me");
    const f = await p.agent([{ op: "cols.insert", sheet: "s1", at: "B" }]);
    f.hear();
    await until(() => G.sheet().tables[0].range === "A1:D7");
    assert.deepEqual(Object.keys(G.sheet().mine.tables.t1.filters), ["C"]);
    assert.deepEqual([...G.hiddenRows].sort(), [1, 2, 4, 5]);
  } finally { p.stop(); }
});

test("the page: a view saved, opened by another, and shown to everyone", async () => {
  const p = await open(), { X } = hooks, { G } = X;
  try {
    X.mine.set(t1(), { col: "B", filter: { values: ["open"] }, sort: [{ col: "C" }] }, "me");
    X.apply([{ op: "view.add", id: "v1", name: "Open", tables: G.sheet().mine.tables }]);
    const item = (label) => { const i = X.mine.items().find((x) => x.label === label); assert.ok(i, label); return i; };
    item("What everyone sees").onSelect();
    assert.deepEqual(look(), ["Name", "ann", "bob", "cat", "dan", "eve"]);
    item("Open").onSelect();
    assert.deepEqual(look(), ["Name", "cat", "ann", "dan"]);
    // someone changes the saved view while it is open
    await saved(p);
    (await p.agent([{ op: "view.update", sheet: "s1", view: "v1", table: "t1", filters: [{ col: "B", values: ["done"] }] }])).hear();
    await saved(p);
    await until(() => look().length === 3);
    assert.deepEqual(look(), ["Name", "bob", "eve"]);
    item("Show this to everyone").onSelect();
    await saved(p);
    const S = (await (await fetch(p.at)).json()).sheets.s1;
    assert.deepEqual([S.tables[0].filters, S.cells.A2.v, S.mine], [{ 1: { values: ["done"] } }, "bob", undefined]);
  } finally { p.stop(); }
});

test("the page: rows carried by their header, groups folded for everyone and for a reader", async () => {
  const p = await open(), { X } = hooks, { G, grid } = X;
  try {
    await X.groups.move("rows", 1, 2, 6);
    await saved(p);
    assert.deepEqual(look(), ["Name", "cat", "dan", "eve", "ann", "bob"]);
    assert.deepEqual([G.sel.ranges[0].r1, G.sel.ranges[0].r2], [4, 5]);
    X.setSel(2, 0, { range: { r1: 2, r2: 3, c1: 0, c2: 16383 } });
    X.groups.items("rows").find((x) => /^Group/.test(x.label)).onSelect();
    X.groups.items("rows").find((x) => x.label === "Fold the group").onSelect();
    assert.deepEqual([1, 2, 3, 4].map((r) => grid.rowH(r) > 0), [true, false, false, true]);
    X.groups.place();
    assert.equal($(".sx-folds.rows button").getAttribute("aria-expanded"), "false");
    X.undo(); X.undo();
    assert.deepEqual(G.sheet().groups, []);
    await saved(p);
    assert.equal((await (await fetch(p.at)).json()).sheets.s1.groups?.length || 0, 0);
  } finally { p.stop(); }
});

// A person who sorted and filtered for themselves works at random, while an agent writes, puts in, deletes, moves and sorts
// rows. Every row carries its own name in all its cells, so one that comes apart or goes missing shows.
test("the page: at random, no row comes apart, none goes that nobody deleted, and what I type stands beside the name I saw", async () => {
  let seed = Number(process.env.SEED || 11);
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return Math.floor((seed / 0x7fffffff) * n) % n; }, pick = (l) => l[rnd(l.length)];
  const N = 9, p = await openSheet([{ op: "cells.set", at: "A1", values: [["id", "k", "note", "twin"], ...Array.from({ length: N }, (_, i) => [`r${i}`, (i * 7) % 10, "", `r${i}`])] }, { op: "table.add", id: "t1", range: `A1:D${N + 1}` }]), { X } = hooks, { G } = X;
  try {
    const gone = new Set(), notes = new Map();
    let made = N;
    const at = (id, book) => Object.entries(book).find(([a, v]) => a[0] === "A" && v === id)?.[0].slice(1);
    for (let turn = 0; turn < 60; turn++) {
      const t = t1(), g = { r1: 1, r2: Number(/\d+$/.exec(t.range)[0]) - 1 }, seen = Array.from({ length: g.r2 }, (_, i) => G.order.row(i + 1)).filter((r) => !G.hiddenRows.has(r));
      const name = (r) => G.engine.show("s1", r, 0).text, agent = async (ops) => { await saved(p); const x = await p.agent(ops); assert.ok(!x.r.error, x.r.error); x.hear(); await sleep(40); };
      const r = seen.length ? pick(seen) : null;
      switch (rnd(11)) {
        case 0: X.mine.set(t, { sort: [{ col: pick(["A", "B"]), desc: !!rnd(2) }] }, "me"); break;
        case 1: X.mine.set(t, { col: "B", filter: rnd(3) ? { op: "gt", value: rnd(5) } : null }, "me"); break;
        case 2: case 3: if (r != null) { const id = name(r), v = `n${turn}`; X.setSel(r, 2); X.startEdit({ text: v, origin: "type" }); X.commitEdit(); notes.set(id, v); } break;
        case 4: if (seen.length > 1) {          // a note filled over some rows as they stand on the screen
          const i = rnd(seen.length - 1), j = i + 1 + rnd(seen.length - i - 1), v = `f${turn}x`;
          X.setSel(seen[i], 2); X.startEdit({ text: v, origin: "type" }); X.commitEdit();
          X.setSel(seen[i], 2); X.setSel(seen[j], 2, { extend: true, end: { r: seen[j], c: 2 } });
          const ids = seen.slice(i, j + 1).map(name);
          $(".sx-sink")._listeners.get("keydown").forEach((fn) => fn({ key: "d", metaKey: true, preventDefault() {}, stopPropagation() {} }));
          await sleep(5);
          for (const id of ids) notes.set(id, v);
        } break;
        case 5: if (seen.length > 1) { const i = rnd(seen.length - 1), ids = [seen[i], seen[i + 1]].map(name); X.setSel(seen[i], 2); X.setSel(seen[i + 1], 2, { extend: true, end: { r: seen[i + 1], c: 2 } }); await X.clearSel(); for (const id of ids) notes.set(id, ""); } break;
        case 6: await agent([{ op: "rows.insert", sheet: "s1", at: 2 + rnd(g.r2 - 1), count: 1 }].flatMap((o) => { const id = `r${made++}`; return [o, { op: "cells.set", sheet: "s1", at: `A${o.at}`, values: [[id, rnd(10), "", id]] }]; })); break;
        case 7: if (g.r2 > 4) { const row = 2 + rnd(g.r2 - 1); await saved(p); gone.add((await p.cells())[`A${row}`]); await agent([{ op: "rows.delete", sheet: "s1", at: row }]); } break;
        case 8: await agent([{ op: "rows.move", sheet: "s1", at: 2 + rnd(g.r2 - 2), count: 1 + rnd(2), to: 2 + rnd(g.r2) }]); break;
        case 9: await agent([{ op: "sort", sheet: "s1", table: "t1", by: [{ col: pick(["A", "B"]), desc: !!rnd(2) }] }]); break;
        case 10: await agent([{ op: "cells.set", sheet: "s1", at: `B${2 + rnd(g.r2)}`, values: [[rnd(10)]] }]); break;
      }
      await saved(p);
      const book = await p.cells(), say = `turn ${turn}`;
      for (let i = 0; i < made; i++) {
        const id = `r${i}`, row = at(id, book);
        if (gone.has(id)) continue;
        assert.ok(row, `${say}: ${id} is gone`);
        assert.equal(book[`D${row}`], id, `${say}: ${id} came apart`);
        assert.equal(book[`C${row}`] ?? "", notes.get(id) ?? "", `${say}: the note of ${id}`);
      }
      // the screen holds what is saved, in one place each
      const places = Array.from({ length: G.engine.bounds("s1").rows }, (_, i) => G.order.row(i));
      assert.equal(new Set(places).size, places.length, say);
      for (const x of places) assert.equal(name(x), String(book[`A${x + 1}`] ?? ""), say);
    }
  } finally { p.stop(); }
});

// ---------- whose rows a total and a chart count

const COSTS = [{ op: "cells.set", at: "A1", values: [["Name", "Open", "Cost"], ["a", "yes", 10], ["b", "no", 20], ["c", "yes", 30]] }, { op: "cells.set", at: "C6", values: [["=SUBTOTAL(9,C2:C4)"], ["=SUBTOTAL(109,C2:C4)"], ["=AGGREGATE(9,5,C2:C4)"], ["=SUM(C2:C4)"]] },
  { op: "table.add", id: "t1", range: "A1:C4" }, { op: "chart.add", id: "c1", type: "bar", range: "A1:A4,C1:C4", at: "E1" }];
const yes = { col: "B", filter: { values: ["yes"] } };
const chips = () => [...document.querySelectorAll(".sx-apart")].map((b) => [b._x.r + 1, b.dataset.tip]);
const note = () => { const n = document.querySelector(".sx-chart.noted .sx-chart-note"); return n ? n.textContent.replaceAll("&#39;", "'") : null; };
const drawn = async () => { hooks.X.side.place(); hooks.X.side.changed(); await sleep(5); };

test("a filter just for me: a total and a chart that count everyone's rows say so, and one press filters for everyone", async () => {
  const p = await openSheet(COSTS), { X } = hooks, { G } = X;
  try {
    await drawn();
    assert.deepEqual([chips(), note()], [[], null]);
    X.mine.set(G.sheet().tables[0], yes, "me");
    await drawn();
    assert.equal(G.engine.value("s1", 5, 2), 60);
    const says = "Counts everyone's rows, not yours. With yours it is 40";
    assert.deepEqual(chips(), [[6, says], [7, says], [8, says]]);
    assert.equal(note(), "Everyone's rows, not yoursFilter for everyone");
    // the same filter for everyone: every number follows, and there is nothing to say
    X.mine.showAll();
    await drawn();
    assert.deepEqual([G.engine.value("s1", 5, 2), G.sheet().tables[0].filters, chips(), note()], [40, { 1: { values: ["yes"] } }, [], null]);
    // cleared only for me: they leave out a row I see
    X.mine.set(G.sheet().tables[0], { clear: true }, "me");
    await drawn();
    assert.equal(chips()[0][1], "Counts everyone's rows, not yours. With yours it is 60");
    assert.match(note(), /^Everyone's rows/);
    X.mine.leave();
    await drawn();
    assert.deepEqual([chips(), note()], [[], null]);
  } finally { await p.stop(); }
});

test("a view, an order of my own, a total on another tab, and a filter that hides nothing that counts", async () => {
  const p = await openSheet([...COSTS, { op: "view.add", id: "v1", name: "Open ones", table: "t1", filters: [{ col: "B", values: ["yes"] }] }, { op: "sheet.add", id: "s2", name: "Sums" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["=SUBTOTAL(9,Sheet1!C2:C4)"]] }]), { X } = hooks, { G } = X, t = () => G.model.sheets.s1.tables[0];
  try {
    X.switchSheet("s1");
    X.mine.set(t(), { sort: [{ col: "C", desc: true }] }, "me");
    await drawn();
    assert.deepEqual([chips(), note()], [[], "In the sheet's order, not yoursSort for everyone"]);
    X.mine.set(t(), yes, "me");
    X.switchSheet("s2");
    await drawn();
    assert.deepEqual(chips(), [[1, "Counts everyone's rows, not yours. With yours it is 40"]]);
    X.switchSheet("s1");
    X.mine.leave();
    X.mine.set(t(), { col: "C", filter: { op: "gt", value: 0 } }, "me");
    await drawn();
    assert.deepEqual([chips(), note()], [[], null]);
  } finally { await p.stop(); }
});

test("the sum in the bottom bar leaves out what doesn't show: rows a filter or a hand hides, a closed group, hidden columns", async () => {
  const p = await openSheet([...COSTS, { op: "cells.set", at: "D1", values: [["More"], [1], [1], [1]] }]), { X } = hooks, { G } = X, sum = () => { X.setSel(1, 2, { range: { r1: 1, c1: 2, r2: 3, c2: 3 } }); X.updateBars(); return document.querySelector(".sx-sum").textContent; };
  try {
    assert.equal(sum(), "Sum 63");
    X.apply([{ op: "rows.hide", at: 2, hidden: true }]);
    assert.equal(sum(), "Sum 52");
    X.apply([{ op: "rows.hide", at: 2, hidden: false }, { op: "rows.group", at: 3, count: 1 }, { op: "rows.fold", at: 3, closed: true }]);
    assert.equal(sum(), "Sum 42");
    X.apply([{ op: "cols.hide", at: "D", hidden: true }]);
    assert.equal(sum(), "Sum 40");
  } finally { await p.stop(); }
});

test("a group's fold button stays when the row right above it is hidden: it goes to the nearest row shown", async () => {
  const p = await open(), { X } = hooks, { G } = X;
  try {
    X.apply([{ op: "rows.hide", at: 2, count: 1, hidden: true }, { op: "rows.group", at: 3, count: 2 }]);      // row 2 hidden, rows 3 and 4 a group
    X.groups.place();
    const b = $(".sx-folds.rows button");
    assert.ok(b, "a fold button");
    assert.equal(b.getAttribute("aria-label"), "Fold rows 3 to 4");
    assert.ok(G.sheet().groups.length === 1);
  } finally { p.stop(); }
});
