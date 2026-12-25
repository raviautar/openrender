// What the grid draws, seen by the pen it draws with: the lines around merged cells and none inside, words that run on
// over the empty cells beside them (also filled ones, to the left and from a column scrolled past), a header's words
// clear of its filter mark.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { HW, HH } from "../viewer/sheet-grid.js";
import { openSheet, $, net, type, until, sleep, fire } from "./sheet-page.mjs";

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
    fillText: (t, x) => words.push({ t, x, l: clip?.[0], r: clip ? clip[0] + clip[2] : null }),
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
