// Try other numbers (viewer/sheet-try.js) on the page: what is typed in the panel, and what others do in the sheet meanwhile:
// rows put in, sorted or deleted, and a kept number goes to its own cell. viewer/sheet.js on a made-up page, a real server.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, $, key, click, until } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";
after(() => setTimeout(() => process.exit(), 50));

const ROWS = [["Item", "Price", "Count", "Cost"], ["Tea", 3, 10, "=B2*C2"], ["Cake", 5, 10, "=B3*C3"], ["Pie", 5, 10, "=B4*C4"]];
const JAM = [{ op: "rows.insert", at: 2, count: 1 }, { op: "cells.set", at: "A2", values: [["Jam", 2, 1, "=B2*C2"]] }];
const prices = async (p) => { const c = await p.cells(), out = {}; for (let r = 2; r < 9; r++) if (c[`A${r}`]) out[c[`A${r}`]] = c[`B${r}`]; return out; };
const pick = (a) => { $(".sx-name").value = a; key($(".sx-name"), "Enter"); };
const start = (a) => { pick(a); hooks.X.tryout.items(hooks.X.G.sel.r, hooks.X.G.sel.c)[0].onSelect(); };
const tried = (v) => { const f = $('.sx-try input[type=text][data-i="0"]'); f.type = "text"; f.value = String(v); f.dispatchEvent({ type: "change", target: f, bubbles: true }); };
const press = (what) => click(`.sx-try [data-do="${what}"]`);
const toasts = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent.trim());
const live = () => { const { G } = hooks.X; return (G.viewing?.liveModel || G.model).sheets.s1.cells; };
async function others(p, ops, seen) { const { hear } = await p.agent(ops); hear(); await until(() => seen(live())); }
const sheet = (name, fn) => test(name, async () => { const p = await openSheet([{ op: "cells.set", at: "A1", values: ROWS }]); try { await fn(p); } finally { await p.stop(); } });

test("25 typed over 21% is 25%, in the panel and once kept", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Price", "VAT", "All"], [100, "21%", "=A2*(1+B2)"]] }]);
  try {
    start("B2"); tried("25");
    assert.equal($('.sx-try input[type=text][data-i="0"]').value, "25%");
    assert.equal($(".sx-try .ty-out .tr-val").textContent, "125");
    tried("0.5"); assert.equal($('.sx-try input[type=text][data-i="0"]').value, "50%", "less than one is as it stands");
    tried("12.5%"); assert.equal(hooks.X.G.engine.value("s1", 1, 1), 0.125);
    tried("25"); press("keep");
    await until(async () => (await p.cells()).B2 === 0.25);
  } finally { await p.stop(); }
});

sheet("a number kept after a row was put in above goes into its own row, not into the one that has its place now", async (p) => {
  start("B4"); tried(9);
  await others(p, JAM, (c) => c.A2?.v === "Jam");
  press("keep");
  await until(async () => (await prices(p)).Pie === 9);
  assert.deepEqual(await prices(p), { Jam: 2, Tea: 3, Cake: 5, Pie: 9 });
  assert.equal(document.querySelector("dialog"), null, "nothing to ask: nobody changed that price");
});

sheet("... and after a sort; what is asked about names the cell where it is now", async (p) => {
  start("B4"); tried(9);
  await others(p, [{ op: "sort", range: "A2:D4", by: [{ col: "A", desc: true }] }], (c) => c.A3?.v === "Pie");
  await others(p, [{ op: "cells.set", at: "B3", values: [[6]] }], (c) => c.B3?.v === 6);
  press("keep");
  await until(() => document.querySelector("dialog"));
  assert.match(document.querySelector("dialog").textContent, /B3 \(Pie, Price\) is not what it was/);
  click([...document.querySelectorAll("dialog button")].find((b) => /Put mine in/.test(b.textContent)));
  await until(async () => (await prices(p)).Pie === 9);
  assert.deepEqual(await prices(p), { Tea: 3, Pie: 9, Cake: 5 });
});

sheet("a number whose row was deleted goes nowhere, and that is said", async (p) => {
  start("B3"); tried(9);
  await others(p, [{ op: "rows.delete", at: 3, count: 1 }], (c) => c.A3?.v === "Pie");
  press("keep");
  await until(() => toasts().some((t) => /Nothing put in: Cake, Price was deleted/.test(t)));
  assert.deepEqual(await prices(p), { Tea: 3, Pie: 5 });
});

sheet("Try them again and Your last try: the same numbers, after an agent and you put rows in", async (p) => {
  start("B4"); tried(9); press("close");
  await others(p, JAM, (c) => c.A2?.v === "Jam");
  hooks.X.apply([{ op: "rows.insert", at: 2, count: 1 }]);
  click([...document.querySelectorAll(".toast button")].find((b) => /Try them again/.test(b.textContent)));
  assert.match($(".sx-try .ty-in").textContent, /^Pie.*B6/);
  press("close");
  start("B5");
  assert.equal($('.sx-try [data-do="last"]'), null, "Cake was never tried");
  press("close"); start("B6");
  assert.match($('.sx-try [data-do="last"]').textContent, /Your last try: 9/);
  press("last"); press("keep");
  await until(async () => (await prices(p)).Pie === 9);
  assert.deepEqual(await prices(p), { Jam: 2, Tea: 3, Cake: 5, Pie: 9 });
});

test("what the panels don't list they count and say; a range up to a name and a name that is a formula are told whole", async () => {
  const p = await openSheet([
    { op: "cells.set", at: "A1", values: [["Item", "Price"], ...Array.from({ length: 60 }, (_, i) => [`Item ${i}`, i + 1])] },
    { op: "sheet.add", name: "Costs" }, { op: "cells.set", sheet: "Costs", at: "A1", values: [["Rent", 100], ["Light", 20], ["Water", 5]] },
    { op: "name.set", name: "End", ref: "Costs!B3" }, { op: "name.set", name: "Vat", ref: "=0.21*Costs!B2" },
    { op: "cells.set", at: "E1", values: [["=SUM(B2:B61)*D1+D2"], ["=SUM(B2:B)"], ["=SUM(Costs!B1:End)"], ["=B2*Vat"]] }, { op: "cells.set", at: "D1", values: [[2], [3]] },
  ]);
  const text = (q) => $(q).textContent.replace(/\s+/g, " "), heads = () => [...document.querySelectorAll(".sx-try h3")].map((h) => h.textContent.trim());
  try {
    start("E1");
    assert.deepEqual(heads(), ["Result", "6 of the 62 numbers behind it"]);
    assert.match(text(".sx-try"), /34 more numbers: .*22 others aren't listed: click one in the sheet to try it\./);
    pick("B61"); await until(() => $('.sx-try [data-do="slider"]')); press("slider");
    assert.deepEqual(heads()[1], "7 of the 62 numbers behind it"); assert.match(text(".sx-try"), /21 others aren't listed/);
    press("close"); start("E2");
    assert.equal(heads()[1], "6 of the 60 numbers behind it");
    press("close");
    const from = (a) => { pick(a); hooks.X.trace.items(hooks.X.G.sel.r, hooks.X.G.sel.c)[0].onSelect(); const out = [...document.querySelectorAll('.sx-trace [data-go^="reads"]')].map((x) => (x.querySelector("small") || x.querySelector("b")).textContent); return [out, [...document.querySelectorAll(".sx-trace .tr-said")].map((x) => x.textContent).filter((x) => /stands for/.test(x))]; };
    assert.deepEqual(from("E3"), [["Costs!B1:B3, 3 cells"], []]);
    assert.deepEqual(from("E4"), [["B2", "Costs!B2, in Vat"], ["Vat stands for =0.21*Costs!B2"]]);
    assert.deepEqual(from("E2"), [["B2:B, 60 cells"], []]);
  } finally { await p.stop(); }
});

test("a filter just for you, set while trying, is still there when the panel is closed, on its own column", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: ROWS }, { op: "table.add", id: "t1", range: "A1:D4" }]);
  try {
    const { X } = hooks, { G } = X, filters = () => G.sheet().mine?.tables?.t1?.filters;
    start("B4"); tried(9);
    X.mine.set(G.sheet().tables[0], { col: "B", filter: { op: "gt", value: 4 } }, "me");
    assert.deepEqual([...G.hiddenRows], [1]);
    await others(p, [{ op: "cols.insert", at: "A", count: 1 }], (c) => c.B1?.v === "Item");
    press("close");
    assert.deepEqual(filters(), { C: { op: "gt", value: 4 } });
    assert.deepEqual([...G.hiddenRows], [1]);
    assert.match(localStorage.getItem(`oa-sheet-mine-${X.A.id}`), /"C":\{"op":"gt"/);
    // taken off while trying: off in the sheet too
    start("C4"); X.mine.set(G.sheet().tables[0], { clear: true }, "me"); press("close");
    assert.deepEqual([filters(), [...G.hiddenRows]], [undefined, []]);
  } finally { await p.stop(); }
});
