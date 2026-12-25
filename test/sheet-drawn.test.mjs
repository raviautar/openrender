// What the grid draws, seen by the pen it draws with: the lines around merged cells and none inside, words that run on
// over the empty cells beside them (also filled ones, to the left and from a column scrolled past), a header's words
// clear of its filter mark.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { HW, HH } from "../viewer/sheet-grid.js";
import { openSheet, $, net, type, until, sleep, fire } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";
import { contrast } from "../viewer/sheet-ink.js";

let p = null;
const done = async () => { net.gate = null; fire("online"); await sleep(100); await p.stop(); };
after(() => setTimeout(() => process.exit(), 50));

// The words drawn, each with the box it is cut to, and every line of a colour of its own, after one more change.
async function drawn(ops, want, { left = 0 } = {}) {
  net.gate = null;
  p = await openSheet(ops);
  const pen = document.createElement("canvas").getContext("2d"), words = [], lines = [], stack = [];
  let clip = null, box = null, from = null;
  const cut = (a, b) => { const x = Math.max(a[0], b[0]), y = Math.max(a[1], b[1]); return [x, y, Math.min(a[0] + a[2], b[0] + b[2]) - x, Math.min(a[1] + a[3], b[1] + b[3]) - y]; };
  const mine = {
    save: () => stack.push(clip), restore: () => { clip = stack.pop() ?? null; }, beginPath: () => { box = null; },
    rect: (...b) => { box = b; }, clip: () => { if (box) clip = clip ? cut(clip, box) : box; },
    moveTo: (x, y) => { from = [x, y]; }, lineTo: (x, y) => { if (pen.strokeStyle === "#ff0000") lines.push([...from, x, y].map(Math.round).join(" ")); },
    fillText: (t, x) => words.push({ t, x, ink: pen.fillStyle, l: clip?.[0], r: clip ? clip[0] + clip[2] : null }),
    measureText: (t) => ({ width: String(t).length * 8 }),
  };
  Object.assign(pen, mine);
  Object.assign($(".sg-scroll"), { scrollLeft: left, scrollTop: 0 });
  $(".sg-scroll").dispatchEvent({ type: "scroll" });
  type("A30", "x");
  await until(() => words.some((w) => w.t === want), 5000).catch(() => {});
  await sleep(60);
  for (const k of Object.keys(mine)) delete pen[k];
  await done();
  return { of: (t) => words.filter((w) => w.t === t), lines: [...new Set(lines)] };
}
const W = 92;       // a column as it comes
const LONG = "A title of forty letters, over four cols";

test("merged cells with a line around each cell, as Excel writes them, show the lines around them only", async () => {
  const b = { bl: "thin #ff0000", br: "thin #ff0000", bt: "thin #ff0000", bb: "thin #ff0000" };
  const d = await drawn([{ op: "cells.set", at: "B2", values: [["Stock"]] }, { op: "cells.format", range: "B2:D3", style: b }, { op: "merge", range: "B2:D3" }], "Stock");
  const upright = d.lines.map((l) => l.split(" ").map(Number)).filter(([x1, , x2]) => x1 === x2).map(([x]) => x);
  const x = [...new Set(upright)].sort((a, b) => a - b);
  assert.equal(x.length, 2, `left and right, nothing between: ${x}`);
  const level = [...new Set(d.lines.map((l) => l.split(" ").map(Number)).filter(([, y1, , y2]) => y1 === y2).map(([, y]) => y))];
  assert.equal(level.length, 2, `top and bottom, nothing between: ${level}`);
});

test("words run on over empty cells: filled ones too, to the left when put right, to both sides from the middle", async () => {
  // (the page is 600 wide)
  const d = await drawn([{ op: "cells.set", at: "B1", values: [[LONG]] }, { op: "cells.set", at: "D2", values: [[`${LONG} r`]] }, { op: "cells.set", at: "C3", values: [[`${LONG} m`]] }, { op: "cells.set", at: "D4", values: [[`${LONG} c`, null, "x"]] },
    { op: "cells.format", range: "B1:J1", style: { fill: "#fde68a" } }, { op: "cells.format", range: "D2", style: { al: "right" } }, { op: "cells.format", range: "C3", style: { al: "center" } }], LONG);
  const at = (c) => HW + c * W, width = (t) => { const w = d.of(t)[0]; return [Math.round(w.l), Math.round(w.r)]; };
  const near = (got, l, r, what) => assert.ok(Math.abs(got[0] - l) <= 2 && Math.abs(got[1] - r) <= 2, `${what}: ${got}, not ${l} to ${r}`);
  near(width(LONG), at(1), at(5), "over the filled cells");
  near(width(`${LONG} r`), at(0), at(4), "to the left");
  near(width(`${LONG} m`), at(0), at(5), "to both sides");
  near(width(`${LONG} c`), at(3), at(5), "until the next cell that holds something");
});

test("words that begin in a column scrolled past still show where they run on", async () => {
  const d = await drawn([{ op: "cells.set", at: "A1", values: [[LONG]] }], LONG, { left: W * 2 });
  assert.ok(d.of(LONG).some((w) => w.r > HW + 20), "the rest of the title is there");
});

test("a title in a frozen column runs on past the line, also over filled cells and with nothing scrolled", async () => {
  const d = await drawn([{ op: "cells.set", at: "A1", values: [[LONG], [`${LONG} 2`, "stop"]] }, { op: "freeze", rows: 1, cols: 1 }, { op: "cells.format", range: "A1:F1", style: { fill: "#fde68a" } }], LONG);
  const right = (t) => Math.round(Math.max(...d.of(t).map((w) => w.r)));
  assert.ok(right(LONG) >= HW + 3 * W, `cut at ${right(LONG)}`);
  assert.ok(right(`${LONG} 2`) <= HW + W, "and stops where the next cell holds something");
});

test("a header's words end before its filter mark", async () => {
  const d = await drawn([{ op: "cells.set", at: "A1", values: [["Customer no."], [1], [2]] }, { op: "table.add", range: "A1:A3" }, { op: "cols.resize", at: "A", count: 1, size: W }], "Customer no.");
  assert.ok(d.of("Customer no.")[0].r <= HW + W - 16, `cut at ${d.of("Customer no.")[0].r}`);
});

test("a row grows with larger letters, also in a picture for an agent and in print, unless somebody gave it a height", async () => {
  const { createEngine } = await import("../viewer/sheet-engine.js"), { emptyBook, emptySheet, applySheetOps } = await import("../viewer/sheet-ops.js"), { letterRows } = await import("../viewer/sheet-fit.js"), { gridOf } = await import("../lib/sheet-look.mjs");
  const model = { book: emptyBook(), sheets: { s1: emptySheet() } }, e = createEngine(model), high = () => [...letterRows({ S: model.sheets.s1, engine: e, sid: "s1" })];
  const go = (...ops) => { const r = applySheetOps(model, ops); e.follow ? e.touch("s1", ["A1", "A2", "B3"]) : e.rebuild(); return r; };
  go({ op: "cells.set", at: "A1", values: [["Wedding budget"], ["Venue"]] }); assert.deepEqual(high(), []);
  go({ op: "cells.format", range: "A1", style: { size: 16 } }); assert.deepEqual(high(), [[0, 36]]);
  assert.equal(gridOf(model, "s1").Y[1], 36);
  go({ op: "cells.format", range: "B3", style: { size: 30 } }); assert.deepEqual(high(), [[0, 36]], "an empty cell's letters count for nothing");
  go({ op: "cells.format", range: "A1", style: { size: 10 } }); assert.deepEqual(high(), []);
  go({ op: "cells.format", range: "A1", style: { size: 20 } }, { op: "rows.resize", at: 1, size: 25 }); assert.deepEqual(high(), []);
  // on the page
  const p2 = await openSheet([{ op: "cells.set", at: "A1", values: [["Title"], ["x"]] }, { op: "cells.format", range: "A1", style: { size: 16 } }]);
  assert.equal(hooks.X.grid.cellBox(1, 0).y - hooks.X.grid.cellBox(0, 0).y, 36);
  hooks.X.apply([{ op: "cells.format", range: "A1", style: { size: 10 } }]); await sleep(60);
  assert.equal(hooks.X.grid.cellBox(1, 0).y - hooks.X.grid.cellBox(0, 0).y, 23);
  p = p2; await done();
});

test("on a dark page: a header on a light fill, an amount in Excel's blue and a black line around a cell can be read", async () => {
  const was = globalThis.getComputedStyle, dark = { "--surface": "#151d30", "--ink": "#e5ebf9", "--muted": "#a3b0cc" };
  globalThis.getComputedStyle = () => ({ ...was(), getPropertyValue: (k) => dark[k] || "" });
  document.documentElement.dataset.theme = "dark";
  try {
    const d = await drawn([{ op: "cells.set", at: "A1", values: [["Budget"], [1200]] }, { op: "cells.format", range: "A1", style: { fill: "#d9e1f2" } }, { op: "cells.format", range: "A2", style: { color: "#0000ff" } }, { op: "cells.set", at: "B1", values: [["Plain"]] }], "Plain");
    const ink = (t) => d.of(t)[0].ink;
    assert.equal(ink("Plain"), "#e5ebf9");
    assert.ok(contrast(ink("Budget"), "#d9e1f2") > 7, `the header: ${ink("Budget")}`);
    assert.ok(contrast(ink("1200"), "#151d30") >= 4.5, `the amount: ${ink("1200")}`);
  } finally { delete document.documentElement.dataset.theme; globalThis.getComputedStyle = was; }
});

test("looks from Excel: an accounting sign at the left and its number at the right, words in pieces, centred over empty cells, made to fit", async () => {
  const acc = '_-€ * #,##0.00_-;-€ * #,##0.00_-;_-€ * "-"??_-;_-@_-';
  // (what few sheets have is drawn by a file of its own, sheet-grid-looks.js: in after the first of them)
  const PIECES = { op: "cells.put", sheet: "s1", cells: { B2: { v: "Due: soon", rt: [{ t: "Due: ", b: true }, { t: "soon", color: "#c00000" }] } } };
  await drawn([PIECES], "x");
  const d = await drawn([
    { op: "cells.set", at: "B1", values: [[{ v: 5, fmt: acc }, { v: "n/a", fmt: acc }]] },
    PIECES,
    { op: "cells.set", at: "B3", values: [["Quarter"]] }, { op: "cells.format", range: "B3:D3", style: { al: "center", ac: true } },
    { op: "cells.set", at: "B4", values: [[LONG]] }, { op: "cells.format", range: "B4", style: { wrap: "shrink" } },
    { op: "cells.set", at: "B5", values: [["one two three four five"]] }, { op: "cells.format", range: "B5", style: { jy: "justify", wrap: "wrap" } }, { op: "rows.resize", at: 5, size: 80 },
  ], "soon");
  const x = (t) => Math.round(d.of(t)[0]?.x), B = HW + W;
  assert.ok(x(" €") - B < 8, `the sign at the left: ${x(" €")}`);
  assert.equal(x("5.00 "), B + W - 5, "the number at the right");
  assert.ok(d.of("n/a").length, "words in such a cell as they are");
  assert.deepEqual([x("Due: "), x("soon"), d.of("soon")[0].ink], [B + 5, B + 5 + 5 * 8, "#c00000"]);
  assert.equal(x("Quarter"), B + (3 * W) / 2, "in the middle of the three");
  assert.ok(d.of(LONG)[0].r <= B + W, "in its own cell, smaller");
  assert.equal(x("one"), B + 5); assert.ok(x("two") > B + 5 + 3 * 8 + 8, "set out to both sides");
});
