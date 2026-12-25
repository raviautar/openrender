// A phone held sideways, a sheet's cell being typed in: the keyboard leaves a strip of 58 px, and the row typed in stands
// in it under a low formula bar, with the number keys beside the cell; after Return everything is back and the next cell
// is in sight. And a list of 2,000 rows scrolled by thumb keeps its header. Chrome as an iPhone (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
async function phone(J) {
  await J.b.send("Emulation.setUserAgentOverride", { userAgent: PHONE, platform: "iPhone" }, J.S);
  await J.b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, J.S);
  const touch = (type, at) => J.b.send("Input.dispatchTouchEvent", { type, touchPoints: at.map(([x, y]) => ({ x, y })) }, J.S);
  return {
    size: async (w, h) => { await J.b.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: true }, J.S); await J.wait(700); },
    tap: async (x, y) => { await touch("touchStart", [[x, y]]); await J.wait(40); await touch("touchEnd", []); await J.wait(250); },
    swipe: async (x, y0, y1) => { await touch("touchStart", [[x, y0]]); for (let i = 1; i <= 8; i++) { await touch("touchMove", [[x, y0 + (y1 - y0) * i / 8]]); await J.wait(10); } await touch("touchEnd", []); },
  };
}
const list = (n) => "Item,Shelf,Counted\n" + Array.from({ length: n }, (_, i) => `Item ${i + 1},${"ABC"[i % 3]}${i % 7},${10 + i}`).join("\n") + "\n";
const boxes = `(() => { const at = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }; return { cell: at(".sx-editor"), keys: at(".sx-numkeys"), bar: at(".subbar"), stage: at("#sheet-stage"), top: getComputedStyle(document.querySelector(".topbar")).visibility }; })()`;
const cellAt = (r, c) => `(async () => { const { hooks } = await import("/viewer/sheet.js"), g = hooks.X.grid, b = g.cellBox(${r}, ${c}), o = g.canvas.getBoundingClientRect(); return [o.left + b.x + b.w / 2, o.top + b.y + b.h / 2]; })()`;

test("held sideways with the keyboard up, the cell being typed in is in sight, and all is back after Return", { skip, timeout: 120000 }, () => journey(async (J) => {
  const P = await phone(J), made = await J.reimport("stock.csv", Buffer.from(list(60)), "Stock count");
  await P.size(874, 330); await J.open(`/a/${made.body.id}`, 1500);
  const at = await J.run(cellAt(5, 2));
  await P.tap(...at); await P.tap(...at);
  await J.until(`!document.querySelector(".sx-editor").hidden`, "the cell is being typed in");
  // iPhone Safari: the window is as short as what the keyboard leaves, 60 px of it under the keyboard's own bar
  await P.size(874, 118);
  let b = await J.run(boxes);
  assert.ok(b.cell[0] >= b.bar[1] && b.cell[1] <= 58 && b.bar[0] === 0, `the cell under the formula bar, in the 58 px: ${JSON.stringify(b)}`);
  assert.ok(b.keys[0] >= b.bar[1] - 2 && b.keys[1] <= 62, `the number keys beside it: ${JSON.stringify(b)}`);
  await J.type("7"); await J.wait(150);
  b = await J.run(boxes);
  assert.ok(b.cell[1] <= 58, JSON.stringify(b));
  await J.key("Enter"); await P.size(874, 330);
  b = await J.run(boxes);
  assert.deepEqual([b.top, b.bar[0] > 0, b.stage[0] === b.bar[1]], ["visible", true, true], JSON.stringify(b));
  const [, y] = await J.run(cellAt(6, 2));
  assert.ok(y > b.stage[0] + 24 && y < b.stage[1], `the next cell is in sight: ${y} in ${b.stage}`);
}, { width: 874, height: 330 }));

test("a list of 2,000 rows scrolled by thumb keeps its header", { skip, timeout: 120000 }, () => journey(async (J) => {
  const P = await phone(J), made = await J.reimport("stock.csv", Buffer.from(list(2000)), "Stock count");
  await P.size(402, 714); await J.open(`/a/${made.body.id}`, 1500);
  for (let i = 0; i < 4; i++) { await P.swipe(200, 560, 200); await J.wait(60); }
  await J.wait(500);
  const [scrolled, header, first] = await J.run(`(async () => { const { hooks } = await import("/viewer/sheet.js"), g = hooks.X.grid; return [g.scroller.scrollTop, g.cellBox(0, 0).y, g.visibleRows().top]; })()`);
  assert.ok(scrolled > 800 && first > 30, `it scrolled: ${scrolled}, row ${first}`);
  assert.ok(header >= 0 && header < 40, `the header is at the top: ${header}`);
}, { width: 402, height: 714 }));

test("the keys beside a number cell: on the screen in the last column too, and a finger on each does what it says", { skip, timeout: 120000 }, () => journey(async (J) => {
  const P = await phone(J), made = await J.reimport("stock.csv", Buffer.from(list(8)), "Stock count");
  await P.size(390, 520); await J.open(`/a/${made.body.id}`, 1500);
  const press = async (k) => { const at = await J.run(`(() => { const r = document.querySelector('.sx-numkeys [data-k="${k}"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`); await P.tap(...at); };
  const now = () => J.run(`(() => ({ cell: document.querySelector(".sx-name").value, open: !document.querySelector(".sx-editor").hidden, text: document.querySelector(".sx-editor textarea").value, keys: !document.querySelector(".sx-numkeys").hidden }))()`);
  const at = await J.run(cellAt(9, 2));
  await P.tap(...at); await P.tap(...at);
  await J.until(`!document.querySelector(".sx-editor").hidden && !document.querySelector(".sx-numkeys").hidden`, "the number keys");
  await J.wait(300);
  const off = await J.run(`[...document.querySelectorAll(".sx-numkeys button")].map((x) => x.getBoundingClientRect()).filter((r) => r.left < 0 || r.right > innerWidth).length`);
  assert.equal(off, 0, "all of them on the screen");
  // the total of the numbers above, in one press
  await press("sum");
  await J.until(`/Added up C2:C9/.test(document.querySelector(".toasts")?.textContent || "")`, "it says what it added up");
  assert.deepEqual([(await now()).open, await J.run(`(async () => { const { hooks } = await import("/viewer/sheet.js"), G = hooks.X.G; return G.engine.value(G.sid, 9, 2); })()`)], [false, 108]);
  // a number made negative, then on to the next cell
  const two = await J.run(cellAt(7, 2));
  await P.tap(...two); await P.tap(...two);
  await J.until(`!document.querySelector(".sx-numkeys").hidden`, "the number keys again");
  await press("-");
  assert.equal((await now()).text, "-16");
  await press("next");
  assert.deepEqual([(await now()).cell, (await now()).open], ["C9", true]);
  await press("abc");
  assert.deepEqual([(await now()).keys, (await now()).open], [false, true], "the letters");
}, { width: 390, height: 520 }));
