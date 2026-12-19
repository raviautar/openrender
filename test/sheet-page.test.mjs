// The sheet page keeping up with its server: what is on the screen is what is saved, whatever others do and however late
// an answer comes.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { HW, HH } from "../viewer/sheet-grid.js";
import { openSheet, $, net, type, shown, sleep, until, fire } from "./sheet-page.mjs";

const refusing = () => new Response(JSON.stringify({ error: "busy" }), { status: 503 });
const isPost = (o) => o.method === "POST";
let p = null;
async function open(ops, x) { net.gate = null; p = await openSheet(ops, x); return p; }
const done = async () => { net.gate = null; fire("online"); await sleep(100); await p.stop(); };
after(() => setTimeout(() => process.exit(), 50));       // the page's own clocks

// The page shows this, at the latest after some seconds (on a busy machine), and still a moment later.
async function shows(now, want) {
  await until(() => JSON.stringify(now()) === JSON.stringify(want), 20000).catch(() => {});
  await sleep(100);
  assert.deepEqual(now(), want);
}

test("a page opens with edits an earlier visit left, also when the server still can't take them", async () => {
  const before = (a) => {
    localStorage.setItem(`oa-unsaved:${a.id}:old`, JSON.stringify({ at: 1, batches: [{ id: "left-0001", ops: [{ op: "cells.set", at: "B1", values: [["left"]] }] }] }));
    net.gate = (url, o, go) => (isPost(o) ? refusing() : go());
  };
  net.gate = null;
  p = await openSheet([{ op: "cells.set", at: "A1", values: [["x"]] }], { before });
  assert.equal(shown("B1"), "left");
  net.gate = null;
  fire("online");
  await until(async () => (await p.cells()).B1 === "left");
  await done();
});

test("an edit saved while the sheet is being read stays on the screen", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["x"]] }]);
  let release, held = 0;
  net.gate = async (url, o, go) => { const r = await go(); if (!isPost(o) && !held++) await new Promise((f) => { release = f; }); return r; };
  p.page.refresh();
  await until(() => release);
  type("B1", "mine");
  await until(async () => (await p.cells()).B1 === "mine");
  await sleep(50);
  release();
  await sleep(150);
  assert.equal(shown("B1"), "mine");
  await done();
});

test("undo finds its cell after rows an agent put in while the page heard no events", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["a"], ["b"], ["c"]] }]);
  type("A2", "mine");
  await until(async () => (await p.cells()).A2 === "mine");
  await p.agent([{ op: "rows.insert", at: 1, count: 2 }]);
  await p.page.refresh();
  p.page.history.undo();
  await until(async () => (await p.cells()).A4 === "b");
  assert.deepEqual(await p.cells(), { A3: "a", A4: "b", A5: "c" });
  await done();
});

test("a change to a second tab shows, also when the first one's read was late enough to say so already", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["a"]] }, { op: "sheet.add", id: "s2", name: "Two" }]);
  const one = await p.agent([{ op: "cells.set", sheet: "s1", at: "B1", values: [["one"]] }]), two = await p.agent([{ op: "cells.set", sheet: "s2", at: "B1", values: [["two"]] }]);
  one.hear();
  await sleep(100);
  two.hear();
  await shows(() => [shown("Sheet1!B1"), shown("Two!B1")], ["one", "two"]);
  await done();
});

test("a finger's tap near the fill handle opens the selected cell, as anywhere else on it; a drag from there fills", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["7"]] }]);
  const sc = $(".sg-scroll"), finger = (x, y, t) => ({ pointerType: "touch", pointerId: 1, button: 0, clientX: x, clientY: y, offsetX: x, offsetY: y, timeStamp: t, target: sc, preventDefault() {}, stopPropagation() {} });
  sc.scrollLeft = sc.scrollTop = 0;
  const at = finger(HW + 88, HH + 16, 100);
  shown("A1");
  assert.ok($(".sx-editor").hidden);
  sc.dispatchEvent({ type: "pointerdown", ...at });
  fire("pointerup", finger(HW + 88, HH + 16, 180));
  assert.ok(!$(".sx-editor").hidden, "the cell opens");
  $(".sx-editor textarea")._listeners.get("keydown").forEach((fn) => fn({ key: "Escape", target: $(".sx-editor textarea"), preventDefault() {}, stopPropagation() {} }));
  sc.dispatchEvent({ type: "pointerdown", ...at });
  sc.dispatchEvent({ type: "pointermove", ...finger(HW + 88, HH + 60, 160) });
  fire("pointerup", finger(HW + 88, HH + 60, 220));
  await until(async () => (await p.cells()).A2 != null);
  assert.ok($(".sx-editor").hidden);
  await done();
});

test("a copy of a tab that an agent changed just before shows what was saved", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["a"]] }]);
  let release = null;
  net.gate = async (url, o, go) => { if (isPost(o)) await new Promise((f) => { release = f; }); return go(); };
  $(".sx-tab .caret").dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
  [...document.querySelectorAll("button, [role=menuitem]")].find((b) => b.textContent.trim().startsWith("Duplicate")).dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
  await until(() => release);
  (await p.agent([{ op: "cells.set", sheet: "s1", at: "B1", values: [["agent"]] }])).hear();
  release();
  await shows(() => [shown("'Sheet1 copy'!B1"), shown("Sheet1!B1")], ["agent", "agent"]);
  await done();
});

test("what is typed, and undone, on rows an agent sorted meanwhile stays with its row", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["b"], ["c"], ["a"]] }]);
  const one = await p.agent([{ op: "sort", range: "A1:C3", by: [{ col: "A" }] }]);
  type("B3", "for a");
  await until(async () => (await p.cells()).B1 === "for a");
  one.hear();
  await shows(() => [shown("A1"), shown("B1"), shown("B3")], ["a", "for a", ""]);
  type("C2", "for b");
  await until(async () => (await p.cells()).C2 === "for b");
  await p.agent([{ op: "sort", range: "A1:C3", by: [{ col: "A", desc: true }] }, { op: "rows.insert", at: 1 }]);
  await p.page.refresh();
  p.page.history.undo();
  await until(async () => !(await p.cells()).C3);
  p.page.history.undo();
  await until(async () => !(await p.cells()).B4);
  assert.deepEqual(await p.cells(), { A2: "c", A3: "b", A4: "a" });
  await done();
});

test("an edit too big for the server to take in: it is said, and what was typed after it is beside the row it was typed for", async () => {
  const before = async (a, post) => {
    const at = `/api/artifacts/${a.id}/sheet`, d = await (await fetch(at)).json();
    const on = { seq: d.seq, run: d.run, by: ["old"] };
    localStorage.setItem(`oa-unsaved:${a.id}:old`, JSON.stringify({ at: 1, batches: [{ id: "big-00001", on, ops: [{ op: "rows.insert", sheet: "s1", at: 1, count: 2 }] }, { id: "big-00002", on, ops: [{ op: "cells.set", sheet: "s1", at: "B4", values: [["for b"]] }] }] }));
    net.gate = (url, o, go) => (isPost(o) && /rows\.insert/.test(o.body) ? new Response(JSON.stringify({ error: "A request can be at most 20 MB." }), { status: 413 }) : go());
  };
  net.gate = null;
  p = await openSheet([{ op: "cells.set", at: "A1", values: [["a"], ["b"], ["c"]] }], { before });
  await until(async () => Object.values(await p.cells()).includes("for b"));
  assert.deepEqual(await p.cells(), { A1: "a", A2: "b", A3: "c", B2: "for b" });
  await until(() => document.querySelectorAll(".toast").some((t) => /Not saved.*at most 20 MB/.test(t.textContent)));
  await shows(() => [shown("A2"), shown("B2")], ["b", "for b"]);
  await done();
});

test("Turn into, with a cell still open: what is typed in it is saved first", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["a"]] }]);
  type("B1", "x");
  await until(async () => (await p.cells()).B1 === "x");
  $(".sx-name").value = "B2";
  const key = (el, k) => el._listeners.get("keydown").forEach((fn) => fn({ key: k, target: el, currentTarget: el, preventDefault() {}, stopPropagation() {} }));
  key($(".sx-name"), "Enter");
  key($(".sx-sink"), "o");
  $(".sx-editor textarea").value = "open";
  let before = null;
  p.page.moreMenu(document.body, { turnItems: (o) => { before = o.before; return []; } });
  assert.equal(await before(), true);
  assert.equal((await p.cells()).B2, "open");
  net.gate = (url, o, go) => (isPost(o) ? refusing() : go());
  await done();
});

const press = (el) => { for (const fn of el._listeners.get("click") || []) fn({ target: el, currentTarget: el, preventDefault() {}, stopPropagation() {} }); };

test("on a phone the empty list of comments takes one on the cell that is picked", async () => {
  await open([{ op: "cells.set", at: "B2", values: [["x"]] }]);
  const mm = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
  try {
    press($("#sx-comments"));
    const panel = document.body.querySelector(".sx-panel");
    assert.doesNotMatch(panel.innerHTML, /Right-click/);
    const b = panel.querySelector(".sx-comment-cell");
    assert.match(b.innerHTML, /Comment on [A-Z]\d/);
    press(b);
    assert.equal(document.body.querySelector(".sx-panel"), null);
    assert.equal($(".sx-card").hidden, false);
  } finally { globalThis.matchMedia = mm; }
  await done();
});

test("on a phone a cell low on the screen goes up before its keyboard comes", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["x"]] }]);
  const mm = globalThis.matchMedia, sc = $(".sg-scroll"), high = innerHeight;
  const edit = () => { $(".sx-name").value = "A20"; for (const f of $(".sx-name")._listeners.get("keydown")) f({ key: "Enter", target: $(".sx-name"), preventDefault() {}, stopPropagation() {} }); type("A20", "n"); };
  sc.scrollTop = sc.scrollLeft = 0;
  try {
    globalThis.innerHeight = 300;
    edit(); const before = sc.scrollTop;
    globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
    edit();
    assert.ok(sc.scrollTop > before, `${before} -> ${sc.scrollTop}`);
  } finally { globalThis.matchMedia = mm; globalThis.innerHeight = high; }
  await done();
});

test("a finger picks a cell when it lifts, also low on a scrolled sheet; a swipe leaves the selection", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["7"]] }]);
  const sc = $(".sg-scroll"), name = () => $(".sx-name").value;
  // offsetY is told from the sheet's whole height, which is what the finger is on
  const finger = (type, x, y, t) => sc.dispatchEvent({ type, pointerType: "touch", pointerId: 1, button: 0, clientX: x, clientY: y, offsetX: x, offsetY: y + 4000, timeStamp: t, preventDefault() {} });
  sc.scrollLeft = sc.scrollTop = 0;
  shown("A1");
  finger("pointerdown", HW + 130, HH + 60, 100);
  finger("pointercancel", HW + 130, HH + 40, 160);
  finger("pointerup", HW + 130, HH + 60, 200);
  assert.equal(name(), "A1");
  finger("pointerdown", HW + 130, HH + 60, 1100);
  finger("pointerup", HW + 130, HH + 60, 1160);
  assert.match(name(), /^B[2-9]$/);
  assert.ok($(".sx-editor").hidden);
  finger("pointerdown", HW + 130, HH + 60, 2100);
  finger("pointerup", HW + 130, HH + 60, 2160);
  assert.ok(!$(".sx-editor").hidden, "a second tap opens it");
  await done();
});

test("a swipe over a chart scrolls the sheet; the chart moves only once it is selected", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Day", "n"], ["Mon", 1], ["Tue", 2]] }, { op: "chart.add", type: "column", range: "A1:B3", at: "D2", w: 300, h: 180 }]);
  await until(() => document.querySelector(".sx-chart"));
  const el = document.querySelector(".sx-chart"), sc = $(".sg-scroll"), moves = [];
  sc.scrollLeft = sc.scrollTop = 0;
  net.gate = (url, o, go) => { if (isPost(o)) moves.push(o.body); return go(); };
  const at = (y, type) => ({ type, pointerType: "touch", pointerId: 1, button: 0, clientX: 300, clientY: y, preventDefault() {}, stopPropagation() {} });
  const drag = (a, b) => { el.dispatchEvent(at(a, "pointerdown")); if (b !== a) fire("pointermove", at(b, "pointermove")); fire("pointerup", at(b, "pointerup")); };
  drag(150, 90); await sleep(80);
  assert.equal(sc.scrollTop, 60);
  assert.equal(moves.length, 0);
  assert.ok(!el.classList.contains("on"));
  drag(150, 150);
  assert.ok(el.classList.contains("on"), "a tap selects it");
  drag(150, 190);
  await until(() => moves.length);
  assert.match(String(moves[0]), /chart\.update/);
  await done();
});
