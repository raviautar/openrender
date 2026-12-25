// The sheet page keeping up with its server: what is on the screen is what is saved, whatever others do and however late
// an answer comes.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { HW, HH } from "../viewer/sheet-grid.js";
import { openSheet, $, net, type, shown, sleep, until, fire, click, button, buttons, key } from "./sheet-page.mjs";
import { MESSY_OPS } from "./messy-sales.mjs";
import { hooks } from "../viewer/sheet.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { chartData } from "../viewer/sheet-chart.js";
const { setMe } = await import("../viewer/threads.js");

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

test("what an earlier visit left for a row deleted since is said not to be saved, also when the server can't take the rest yet", async () => {
  const before = async (a, post) => {
    const at = `/api/artifacts/${a.id}/sheet`, d = await (await fetch(at)).json(), on = { seq: d.seq, run: d.run, by: ["old"] };
    localStorage.setItem(`oa-unsaved:${a.id}:old`, JSON.stringify({ at: 1, batches: [{ id: "left-0001", on, ops: [{ op: "cells.set", sheet: "s1", at: "B2", values: [["for b"]] }] }, { id: "left-0002", on, ops: [{ op: "cells.set", sheet: "s1", at: "B3", values: [["for c"]] }] }] }));
    await post(`${at}/ops`, { ops: [{ op: "rows.delete", at: 2 }] });
    net.gate = (url, o, go) => (isPost(o) ? refusing() : go());
  };
  net.gate = null;
  p = await openSheet([{ op: "cells.set", at: "A1", values: [["a"], ["b"], ["c"]] }], { before });
  await until(() => document.querySelectorAll(".toast").some((t) => /Not saved: what you put in B2\. Someone deleted the rows/.test(t.textContent)));
  net.gate = null;
  fire("online");
  await until(async () => (await p.cells()).B2 === "for c");
  assert.deepEqual(await p.cells(), { A1: "a", A2: "c", B2: "for c" });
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

test("a row typed under the data still counts in the total when someone sorted something on the tab meanwhile", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Item", "Qty"], ["Apples", 10], ["Pears", 20], ["Plums", 30], ["Figs", 40]] }, { op: "cells.set", at: "E1", values: [["=SUM(B2:B5)"]] }, { op: "cells.set", at: "G1", values: [[3], [1], [2]] }]);
  await p.agent([{ op: "sort", range: "G1:G3", by: [{ col: "G" }] }]);      // the page hasn't heard of it yet
  type("A6", "Kiwi");
  type("B6", "50");
  await until(async () => (await p.model()).sheets.s1.cells.E1?.f === "=SUM(B2:B6)", 5000).catch(() => {});
  assert.equal((await p.model()).sheets.s1.cells.E1?.f, "=SUM(B2:B6)");
  // and after a sort the page did hear of, the next row too
  const two = await p.agent([{ op: "sort", range: "G1:G3", by: [{ col: "G", desc: true }] }]);
  two.hear();
  await sleep(100);
  type("A7", "Lime");
  type("B7", "60");
  await until(async () => (await p.model()).sheets.s1.cells.E1?.f === "=SUM(B2:B7)", 5000).catch(() => {});
  assert.equal((await p.model()).sheets.s1.cells.E1?.f, "=SUM(B2:B7)");
  await done();
});

test("a growth the page showed that the sheet there doesn't make, as an agent changed the total first, is said", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Item", "Qty"], ["Apples", 10], ["Pears", 20], ["Plums", 30], ["Figs", 40]] }, { op: "cells.set", at: "E1", values: [["=SUM(B2:B5)"]] }]);
  type("A6", "Kiwi");
  await until(async () => (await p.cells()).A6 === "Kiwi");
  let release = null;
  net.gate = async (url, o, go) => { if (isPost(o)) await new Promise((f) => { release = f; }); return go(); };
  type("B6", "50");
  await until(() => release);
  await p.agent([{ op: "cells.set", at: "E1", values: [["=SUM(B2:B4)"]] }]);
  net.gate = null;
  release();
  await until(() => document.querySelectorAll(".toast").some((t) => /Row 6 isn't counted in the totals after all/.test(t.textContent)), 5000).catch(() => {});
  assert.ok(document.querySelectorAll(".toast").some((t) => /Row 6 isn't counted in the totals after all/.test(t.textContent)), [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | "));
  await done();
});

test("writing over a row an agent put in a moment before, unseen here, says so with its words and puts them back on a click", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Item", "Qty"], ["Apples", 10], ["Pears", 20]] }]);
  await p.agent([{ op: "cells.set", at: "A4", values: [["Plums from the agent", 30]] }]);      // the page hasn't heard of it
  type("A4", "Figs");
  const said = () => [...document.querySelectorAll(".toast")].find((t) => /had just put/.test(t.textContent));
  await until(() => said(), 5000).catch(() => {});
  assert.match(said()?.textContent || "", /A had just put “Plums from the agent” in A4, and your edit wrote over it\./, [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | "));
  assert.equal((await p.cells()).A4, "Figs");
  click([...said().querySelectorAll("button")].find((b) => /Put it back/.test(b.textContent)));
  await until(async () => (await p.cells()).A4 === "Plums from the agent", 5000).catch(() => {});
  assert.equal((await p.cells()).A4, "Plums from the agent");
  assert.equal((await p.cells()).B4, 30);
  // what the page wrote over that it had seen (the agent's write heard first) is no news
  const heard = await p.agent([{ op: "cells.set", at: "A5", values: [["Lime from the agent"]] }]);
  heard.hear();
  await until(() => shown("A5") === "Lime from the agent", 5000).catch(() => {});
  for (const t of document.querySelectorAll(".toast")) t.remove?.();
  type("A5", "Kiwi");
  await until(async () => (await p.cells()).A5 === "Kiwi");
  await sleep(200);
  assert.ok(![...document.querySelectorAll(".toast")].some((t) => /“Lime from the agent”/.test(t.textContent)));
  await done();
});

test("deleting a row an agent wrote in a moment before, unseen here, says what went with it", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Item", "Qty"], ["Apples", 10], ["Pears", 20], ["Plums", 30]] }]);
  await p.agent([{ op: "cells.set", at: "C3", values: [["Note from the agent"]] }]);      // the page hasn't heard of it
  hooks.X.setSel(2, 0, { range: { r1: 2, r2: 2, c1: 0, c2: 16383 } });
  hooks.X.menus.headerMenu("row", 2, 2);
  click([...document.querySelectorAll(".menu button")].find((b) => /^Delete row 3/.test(b.textContent.trim())));
  const said = () => [...document.querySelectorAll(".toast")].find((t) => /had just put/.test(t.textContent));
  await until(() => said(), 5000).catch(() => {});
  assert.match(said()?.textContent || "", /A had just put “Note from the agent” in C3, and it went with the row you deleted\./, [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | "));
  assert.ok(![...said().querySelectorAll("button")].some((b) => /Put it back/.test(b.textContent)));
  assert.equal((await p.cells()).A3, "Plums");
  await done();
});

test("on a phone a deleted row or column says so, with an Undo; on a computer, which has its keys, it doesn't", async () => {
  const mm = globalThis.matchMedia, said = () => [...document.querySelectorAll(".toast")].find((t) => /^Deleted/.test(t.textContent.trim()));
  const del = (kind, i, words) => { hooks.X.setSel(kind === "row" ? i : 0, kind === "row" ? 0 : i, { range: kind === "row" ? { r1: i, r2: i, c1: 0, c2: 16383 } : { r1: 0, r2: 1048575, c1: i, c2: i } }); hooks.X.menus.headerMenu(kind, i, i); click([...document.querySelectorAll(".menu button")].find((b) => words.test(b.textContent.trim()))); };
  try {
    await open([{ op: "cells.set", at: "A1", values: [["Item", "Qty"], ["Apples", 10], ["Pears", 20], ["Plums", 30]] }]);
    del("row", 1, /^Delete row 2/);
    await until(async () => (await p.cells()).A2 === "Pears");
    assert.ok(!said());
    globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
    del("row", 1, /^Delete row 2/);
    await until(() => said());
    assert.match(said().textContent, /Deleted 1 row/);
    click(said().querySelector("button"));
    await until(async () => (await p.cells()).A2 === "Pears" && (await p.cells()).A3 === "Plums");
    del("col", 1, /^Delete column B/);
    await until(() => /Deleted 1 column/.test(said()?.textContent || ""));
  } finally { globalThis.matchMedia = mm; await done(); }
});

test("words an agent put in a cell while it was open here are said when what's typed there goes over them, and come back on a click", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Item"], ["Apples"], ["Pears"]] }]);
  const name = $(".sx-name"), sink = $(".sx-sink"), ta = $(".sx-editor textarea");
  name.value = "A4"; key(name, "Enter");
  key(sink, "Enter");
  assert.equal($(".sx-editor").hidden, false);
  const heard = await p.agent([{ op: "cells.set", at: "A4", values: [["Note from the agent"]] }]);
  heard.hear();
  await sleep(300);                                        // heard; reading the cell by the name box would close the editor
  assert.equal($(".sx-editor").hidden, false);
  ta.value = "Mine"; key(ta, "Enter");
  await until(async () => (await p.cells()).A4 === "Mine", 5000).catch(() => {});
  const said = () => [...document.querySelectorAll(".toast")].find((t) => /had just put/.test(t.textContent));
  assert.match(said()?.textContent || "", /Someone had just put “Note from the agent” in A4, and your edit wrote over it\./);
  click([...said().querySelectorAll("button")].find((b) => /Put it back/.test(b.textContent)));
  await until(async () => (await p.cells()).A4 === "Note from the agent", 5000).catch(() => {});
  assert.equal((await p.cells()).A4, "Note from the agent");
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
    net.gate = (url, o, go) => (isPost(o) && /rows\.insert/.test(o.body) ? new Response(JSON.stringify({ error: "That's too big. OpenRender takes at most 20 MB at once." }), { status: 413 }) : go());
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

test("held sideways while typing, the formula bar sits in the strip the keyboard leaves, and goes back after", async () => {
  const size = { innerWidth, innerHeight }, mm = globalThis.matchMedia, heard = [];
  Object.assign(globalThis, { innerWidth: 844, innerHeight: 390, visualViewport: { height: 390, offsetTop: 0, addEventListener: (t, fn) => heard.push(fn) } });
  try {
    await open([{ op: "cells.set", at: "A1", values: [["x"]] }]);
    const bar = $(".subbar");
    globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
    $(".sx-name").value = "A8"; key($(".sx-name"), "Enter"); key($(".sx-sink"), "n");
    // the keyboard and its bar leave a 49 px strip, 136 px down the page
    Object.assign(visualViewport, { height: 49, offsetTop: 136 });
    for (const fn of heard) fn();
    await sleep(450);
    assert.ok(bar.classList.contains("sx-pinned"));
    assert.equal(bar.style.top, "136px");
    key($(".sx-editor textarea"), "Enter");
    assert.ok(bar.classList.contains("sx-pinned"), "Return goes on in the next cell");
    key($(".sx-editor textarea"), "Escape");
    assert.ok(!bar.classList.contains("sx-pinned"));
    assert.equal(bar.style.top, "");
  } finally { Object.assign(globalThis, size); globalThis.matchMedia = mm; delete globalThis.visualViewport; await done(); }
});

test("held sideways in a Safari that makes the window as short as what the keyboard leaves, the formula bar sits there too", async () => {
  const size = { innerWidth, innerHeight }, mm = globalThis.matchMedia, heard = [];
  Object.assign(globalThis, { innerWidth: 844, innerHeight: 390, visualViewport: { height: 390, offsetTop: 0, addEventListener: (t, fn) => heard.push(fn) } });
  try {
    await open([{ op: "cells.set", at: "A1", values: [["x"]] }]);
    const bar = $(".subbar");
    globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
    $(".sx-name").value = "A8"; key($(".sx-name"), "Enter"); key($(".sx-sink"), "n");
    // the keyboard up: the window and what shows of it both 118 px high, nothing scrolled
    Object.assign(globalThis, { innerHeight: 118 }); Object.assign(visualViewport, { height: 118, offsetTop: 0 });
    for (const fn of heard) fn();
    await sleep(450);
    assert.ok(bar.classList.contains("sx-pinned"));
    assert.equal(bar.style.top, "0px");
    // and the keyboard down again: the window as tall as before
    Object.assign(globalThis, { innerHeight: 390 }); Object.assign(visualViewport, { height: 390 });
    for (const fn of heard) fn();
    await sleep(450);
    assert.ok(!bar.classList.contains("sx-pinned"));
  } finally { Object.assign(globalThis, size); globalThis.matchMedia = mm; delete globalThis.visualViewport; await done(); }
});

test("on a phone a number cell opens the number keys, with a minus, = and the letters beside the cell", async () => {
  const mm = globalThis.matchMedia;
  try {
    await open([{ op: "cells.set", at: "A1", values: [["Item", "Amount", "When"], ["Rent", 100, "2025-03-01"], ["Food", 30, "2025-03-02"]] }]);
    globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
    const ta = $(".sx-editor textarea"), bar = $(".sx-numkeys"), go = (a, k) => { $(".sx-name").value = a; key($(".sx-name"), "Enter"); key($(".sx-sink"), k); };
    go("B3", "Enter");
    assert.deepEqual([ta.inputMode, bar.hidden], ["decimal", false]);
    click(bar.querySelector('[data-k="-"]'));
    assert.equal(ta.value, "-30");
    click(bar.querySelector('[data-k="abc"]'));
    assert.deepEqual([ta.inputMode, bar.hidden, ta.value], ["text", true, "-30"]);
    key(ta, "Escape");
    // under the numbers, an empty cell takes a number too; = starts a formula with the letters
    go("B4", "5");
    assert.deepEqual([ta.inputMode, bar.hidden], ["decimal", false]);
    click(bar.querySelector('[data-k="="]'));
    assert.deepEqual([ta.inputMode, ta.value], ["text", "=5"]);
    key(ta, "Escape");
    // words and dates keep the letters
    for (const a of ["A3", "C3"]) { go(a, "Enter"); assert.deepEqual([ta.inputMode, bar.hidden], ["text", true], a); key(ta, "Escape"); }
  } finally { globalThis.matchMedia = mm; await done(); }
});

test("on a phone Return goes on to the next cell with the keyboard up; the number pad has a key for it; a filled cell left alone stays as it was", async () => {
  const mm = globalThis.matchMedia;
  try {
    await open([{ op: "cells.set", at: "A1", values: [["Item", "Amount"], ["Rent", 100], [null, null], ["Total", "=B2*1"]] }]);
    const ta = $(".sx-editor textarea"), ed = $(".sx-editor"), go = (a, k) => { $(".sx-name").value = a; key($(".sx-name"), "Enter"); key($(".sx-sink"), k); };
    // on a computer Return leaves the cell under it closed, as ever
    go("A2", "Enter"); key(ta, "Enter");
    assert.equal(ed.hidden, true);
    globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
    go("A3", "F");
    ta.value = "Food"; key(ta, "Enter");
    // A4 is filled: open, all of it picked, and nothing changes when it is left
    assert.deepEqual([ed.hidden, $(".sx-name").value, ta.value, ta.selectionStart, ta.selectionEnd], [false, "A4", "Total", 0, 5]);
    key(ta, "Enter");
    assert.deepEqual([$(".sx-name").value, ed.hidden, ta.value], ["A5", false, ""]);
    key(ta, "Escape");
    // the number pad has no Return: its bar has a key that does the same
    go("B3", "4");
    click($('.sx-numkeys [data-k="next"]'));
    assert.deepEqual([$(".sx-name").value, ed.hidden, ta.value], ["B4", false, "=B2*1"]);
    key(ta, "Escape");
    assert.deepEqual(["A3", "A4", "A5", "B3", "B4"].map(shown), ["Food", "Total", "", "4", "=B2*1"]);
    // the cells gone over are no steps of their own
    for (let i = 0; i < 2; i++) p.page.history.undo();
    assert.deepEqual([shown("A3"), shown("B3"), p.page.history.canUndo], ["", "", false]);
  } finally { globalThis.matchMedia = mm; await done(); }
});

test("on a phone the keyboard's Done saves what was typed in a cell; a formula being written stays open", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["x"]] }]);
  const mm = globalThis.matchMedia, ta = $(".sx-editor textarea");
  globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
  try {
    $(".sx-name").value = "B2"; key($(".sx-name"), "Enter"); key($(".sx-sink"), "h");
    ta.value = "hello";
    for (const f of ta._listeners.get("input") || []) f({ target: ta });
    document.activeElement = document.body;
    for (const f of ta._listeners.get("blur") || []) f({ target: ta });
    await until(async () => (await p.cells()).B2 === "hello");
    $(".sx-name").value = "B3"; key($(".sx-name"), "Enter"); key($(".sx-sink"), "=");
    ta.value = "=A1";
    for (const f of ta._listeners.get("input") || []) f({ target: ta });
    document.activeElement = document.body;
    for (const f of ta._listeners.get("blur") || []) f({ target: ta });
    await sleep(400);
    assert.equal($(".sx-editor").hidden, false);
  } finally { globalThis.matchMedia = mm; }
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

test("undo brings no formula back that would read another tab with the name of the one it read", async () => {
  const tabs = [{ op: "sheet.add", id: "s2", name: "Old" }, { op: "cells.set", sheet: "s2", at: "A1", values: [[7]] }, { op: "cells.set", sheet: "s1", at: "A1", values: [["=Old!A1"]] }];
  const anew = [{ op: "sheet.add", id: "s3", name: "Old" }, { op: "cells.set", sheet: "s3", at: "A1", values: [[999]] }];
  // someone else deletes the tab and makes a new one
  await open(tabs);
  type("A1", "5");
  await until(async () => (await p.cells()).A1 === 5);
  await p.agent([{ op: "sheet.delete", sheet: "s2" }, ...anew, { op: "rows.insert", sheet: "s3", at: 1 }]);
  await p.page.refresh();
  p.page.history.undo();
  await until(async () => (await p.cells()).A1 !== 5);
  assert.equal((await p.cells()).A1, "=#REF!");
  await done();
  // it is gone by my own delete, and comes back under another name: so it is called in the step before too
  await open(tabs);
  type("A1", "5");
  click('.sx-tab[data-sid="s2"]', "contextmenu");
  click(button("Delete tab"));
  await until(() => button("Cancel"));
  click(button("Delete"));
  await until(async () => !(await p.cells("s2").catch(() => null)));
  await p.agent(anew);
  await p.page.refresh();
  p.page.history.undo();
  p.page.history.undo();
  await until(async () => (await p.cells()).A1 !== 5);
  assert.equal((await p.cells()).A1, "='Old 2'!A1");
  assert.equal(shown("A1"), "='Old 2'!A1");
  await done();
});

test("the People list of a cell has each person once, by their name", async () => {
  setMe({ name: "jane" });
  const by = (name, kind = "person") => ({ messages: [{ author: { name, kind } }] });
  const said = [by("jane@example.com"), by("You"), by("bob"), by("Claude", "agent")];
  await open([{ op: "cells.format", range: "A1", type: "person" }], { threads: { state: { user: { name: "jane" } }, comments: () => said } });
  shown("A1");
  key($(".sx-sink"), "@");
  await until(() => button("jane"));
  assert.deepEqual(buttons().slice(0, 4).map((b) => b.words), ["jane", "bob", "Claude (agent)", "Date"]);
  click(button("jane"));
  await until(async () => (await p.cells()).A1);
  assert.equal((await p.cells()).A1, "jane");
  await done();
});

// The cell's own menu, on the cell the selection is on.
function cellMenu(a) {
  shown(a);
  const b = p.page.agentView.box(p.page.agentView.range(a));
  click(".sg-scroll", "contextmenu", { clientX: b.x + 3, clientY: b.y + 3 });
}

test("the values to filter a column by are the ones in its rows, not in its total", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Region", "Sales"], ["West", 1], ["East", 2], ["West", 3], ["Total", "=SUM(B2:B4)"]] }, { op: "table.add", id: "t1", range: "A1:B5" }]);
  cellMenu("A2");
  click(button("Filter"));
  click(button("Filter by this column"));
  assert.deepEqual([...document.querySelectorAll(".sx-vals label")].map((l) => l.textContent.trim()), ["East1", "West2"]);
  await done();
});

test("on a phone a submenu leaves its row in sight, and a comment's box stays above the keyboard and on the screen", async () => {
  const size = { innerWidth, innerHeight }, heard = [];
  Object.assign(globalThis, { innerWidth: 390, innerHeight: 800, visualViewport: { height: 800, offsetTop: 0, addEventListener: (t, fn) => heard.push(fn) } });
  try {
    await open([{ op: "cells.set", at: "A1", values: [["x"]] }]);
    cellMenu("A1");
    click(button("Comment"));
    const card = $(".mc-compose").parentNode;
    const y = () => parseFloat(card.style.top);
    assert.ok(parseFloat(card.style.left) >= 8, card.style.left);
    visualViewport.height = 260;
    for (const fn of heard) fn();
    assert.ok(y() >= 8 && y() + card.offsetHeight <= 260, `${y()}`);
    click($('[data-k="cancel"]'));
    visualViewport.height = 800;
    click('[data-a="numfmt"]');
    click(button("Locale"));
    const row = button("Locale").getBoundingClientRect(), sub = $(".sx-sub");
    assert.ok(parseFloat(sub.style.top) >= row.bottom || parseFloat(sub.style.left) >= row.right, `${sub.style.left} ${sub.style.top}`);
  } finally { Object.assign(globalThis, size); delete globalThis.visualViewport; await done(); }
});

test("a formula finished on another tab widens its own column, and its text's second line shows", async () => {
  await open([{ op: "sheet.add", id: "s2", name: "Two" }, { op: "cells.format", range: "A1", fmt: "#,##0.00" }]);
  const sheet = async () => (await (await fetch(p.at)).json()).sheets.s1;
  shown("A1");
  key($(".sx-sink"), "=");
  click('.sx-tab[data-sid="s2"]', "pointerdown");
  assert.equal(p.page.agentView.sid(), "s2");
  $(".sx-editor textarea").value = "=123456789012+0";
  key($(".sx-editor textarea"), "Enter");
  await until(async () => (await sheet()).cols.A?.w > 92);
  assert.equal(p.page.agentView.sid(), "s1");
  type("B2", "one\ntwo");
  await until(async () => (await sheet()).rows["2"]?.h > 23);
  assert.deepEqual((await sheet()).cells.B2, { v: "one\ntwo", s: { wrap: "wrap" } });
  p.page.history.undo();
  await until(async () => !(await sheet()).cells.B2);
  assert.deepEqual((await sheet()).rows, {});
  await done();
});

test("a screen reader hears the cell you are on and what it shows, or how many are selected", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Rent", 1200], ["Sum", "=B1*2"]] }]);
  const heard = () => $(".say")?.textContent;
  const arrow = (k, o) => key($(".sx-sink"), k, o);
  shown("A1");
  document.activeElement = $(".sx-sink");
  arrow("ArrowRight");
  await until(() => heard() === "B1, 1200");
  arrow("ArrowDown");
  await until(() => heard() === "B2, 2400, formula");
  arrow("ArrowDown");
  await until(() => heard() === "B3, empty");
  arrow("ArrowUp", { shiftKey: true });
  await until(() => heard() === "B2:B3, 2 cells");
  await done();
});

test("Quick chart from a cell over the empty row or under it: the whole table, from its names, added up by month", async () => {
  await open(MESSY_OPS);
  const name = $(".sx-name");
  for (const cell of ["D10", "D21"]) {
    name.value = cell; key(name, "Enter");
    click('[data-a="chart"]');
    const quick = [...document.querySelectorAll(".sx-chartmenu .sx-list > *")].find((el) => el.textContent.includes("Quick chart"));
    assert.ok(quick, "the chart menu has Quick chart");
    click(quick);
  }
  let charts = [];
  await until(async () => (charts = (await p.model()).sheets.s1.charts || []).length === 2, 5000).catch(() => {});
  assert.equal(charts.length, 2);
  for (const ch of charts) {
    assert.equal(ch.range, "A4:A32,D4:D32", JSON.stringify(ch));
    assert.equal(ch.group, "month");
    assert.equal(ch.title, "Sales by month");
  }
  await done();
});

test("a column chart of picked columns whose labels come back (four regions a month) is summed by label, subtotal left out", async () => {
  await open(MESSY_OPS);
  const name = $(".sx-name");
  for (const range of ["B4:E29", "B4:E16"]) {
    name.value = range; key(name, "Enter");
    click('[data-a="chart"]');
    const column = [...document.querySelectorAll(".sx-chartmenu .sx-list > *")].find((el) => el.textContent.trim() === "Column chart");
    assert.ok(column, [...document.querySelectorAll(".sx-chartmenu .sx-list > *")].map((el) => el.textContent.trim()).join(" | "));
    click(column);
  }
  let charts = [];
  await until(async () => (charts = (await p.model()).sheets.s1.charts || []).length === 2, 5000).catch(() => {});
  assert.equal(charts.length, 2);
  const m = await p.model(), e = createEngine(m);
  for (const ch of charts) {
    assert.equal(ch.group, "label", JSON.stringify(ch));
    const d = chartData(e, "s1", ch, null, m.sheets.s1);
    assert.deepEqual(d.labels, ["North", "South", "East", "West"], JSON.stringify(ch));
  }
  await done();
});

test("Escape in the chart panel's Type list leaves the list and keeps the panel; once more closes it", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Region", "Sales"], ["North", 10], ["South", 20]] }]);
  hooks.X.side.addChart("bar", { r1: 0, c1: 0, r2: 2, c2: 1 });
  await until(() => document.querySelector(".sx-chart"), 5000);
  document.querySelector(".sx-chart")._listeners.get("dblclick").forEach((fn) => fn({ stopPropagation() {} }));
  const panel = document.querySelector(".sx-chartset"), list = panel.querySelector('select[name="type"]');
  const esc = (target) => panel._listeners.get("keydown").forEach((fn) => fn({ key: "Escape", target, stopPropagation() {}, preventDefault() {} }));
  esc(list);
  assert.ok(document.querySelector(".sx-chartset"), "the panel stays");
  esc(panel);
  assert.equal(document.querySelector(".sx-chartset"), null);
  await done();
});

test("a chart's Copy on an address that isn't secure says why nothing was copied, and offers the picture as a download", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Region", "Sales"], ["North", 10], ["South", 20]] }]);
  const was = window.isSecureContext;
  window.isSecureContext = false;
  try {
    hooks.X.side.addChart("bar", { r1: 0, c1: 0, r2: 2, c2: 1 });
    await until(async () => ((await p.model()).sheets.s1.charts || []).length === 1, 5000);
    for (const t of document.querySelectorAll(".toast")) t.remove?.();
    assert.equal(hooks.X.side.copySelected(), true);
    const said = [...document.querySelectorAll(".toast")].find((t) => /Copy needs a secure address/.test(t.textContent));
    assert.ok(said, [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | "));
    assert.match(said.textContent, /\(https, or localhost on this computer\): the browser keeps the clipboard shut on this one\. Download the chart as a picture instead, or open this sheet on its https address\./);
    assert.ok([...said.querySelectorAll("button")].some((b) => b.textContent.trim() === "Download picture"));
  } finally { window.isSecureContext = was; }
  await done();
});

test("a chart's right-click menu has Download picture, to send somebody the chart (a sheet's downloads are its cells)", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Region", "Sales"], ["North", 10], ["South", 20]] }]);
  hooks.X.side.addChart("bar", { r1: 0, c1: 0, r2: 2, c2: 1 });
  await until(async () => ((await p.model()).sheets.s1.charts || []).length === 1, 5000);
  await until(() => document.querySelector(".sx-chart"), 5000);
  document.querySelector(".sx-chart")._listeners.get("contextmenu").forEach((fn) => fn({ clientX: 10, clientY: 10, preventDefault() {}, stopPropagation() {} }));
  const items = [...document.querySelectorAll(".menu button, .menu [role=menuitem]")].map((b) => (b.querySelector(".label") || b).textContent.trim());
  assert.ok(items.includes("Download picture"), items.join(" | "));
  await done();
});

test("a drag with Cmd held adds a second range and keeps the first, as in Google Sheets", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Name", "Type", "Fee"], ["Ada", "Adult", 60], ["Ben", "Junior", 30], ["Cas", "Adult", 60]] }]);
  const sc = $(".sg-scroll"), mouse = (c, r, more = {}) => ({ pointerType: "mouse", pointerId: 1, button: 0, clientX: HW + c * 92 + 46, clientY: HH + r * 23 + 11, target: sc, preventDefault() {}, stopPropagation() {}, ...more });
  sc.scrollLeft = sc.scrollTop = 0;
  const drag = (from, to, more) => { sc.dispatchEvent({ type: "pointerdown", ...mouse(...from, more) }); sc.dispatchEvent({ type: "pointermove", ...mouse(...to, more) }); fire("pointerup", mouse(...to, more)); };
  drag([0, 1], [1, 3]);
  drag([3, 5], [4, 7], { metaKey: true });
  assert.deepEqual(hooks.X.G.sel.ranges.map((g) => [g.r1, g.c1, g.r2, g.c2]), [[1, 0, 3, 1], [5, 3, 7, 4]]);
  // and without Cmd, a drag starts again
  drag([2, 2], [2, 3]);
  assert.deepEqual(hooks.X.G.sel.ranges.map((g) => [g.r1, g.c1, g.r2, g.c2]), [[2, 2, 3, 2]]);
  await done();
});

test("a cell half under the left edge comes into view whole when it is typed in, not left showing nothing", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Name", "Type", "Fee", "Note", "More", "Even more", "Far", "Farther", "Last"], ["Ada", "Adult", 60, "x", "y", "z", "f", "g", "h"]] }]);
  const sc = $(".sg-scroll"), at = (c, r) => ({ pointerType: "mouse", pointerId: 1, button: 0, clientX: HW + c * 92 + 46, clientY: HH + r * 23 + 11, target: sc, preventDefault() {}, stopPropagation() {} });
  sc.scrollTop = 0; sc.scrollLeft = 92 * 2 + 46;      // C is half under the row numbers
  hooks.X.grid.layout();
  const p0 = { ...at(0, 1), clientX: HW + 20 };
  sc.dispatchEvent({ type: "pointerdown", ...p0 }); fire("pointerup", p0);
  assert.deepEqual([hooks.X.G.sel.r, hooks.X.G.sel.c], [1, 2]);
  key($(".sx-sink"), "Enter");
  assert.equal($(".sx-editor").hidden, false);
  assert.ok(sc.scrollLeft <= 92 * 2, `scrolled to ${sc.scrollLeft}`);
  assert.ok(parseFloat($(".sx-editor").style.left) >= HW, $(".sx-editor").style.left);
  key($(".sx-editor textarea"), "Escape");
  await done();
});

test("a cell opened with Enter and left for the name box is finished, and what is typed next lands where the name box went", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Club budget"]] }]);
  const name = $(".sx-name"), sink = $(".sx-sink");
  name.value = "A2"; key(name, "Enter");
  key(sink, "Enter");                                    // Enter on a cell opens it, as in Google Sheets
  assert.equal($(".sx-editor").hidden, false);
  name.dispatchEvent({ type: "focus" });
  name.value = "A3"; key(name, "Enter");
  sink.value = "Fees paid"; sink.dispatchEvent({ type: "input" });
  assert.equal($(".sx-editor textarea").value, "Fees paid");
  key($(".sx-editor textarea"), "Enter");
  await until(async () => (await p.cells()).A3 === "Fees paid", 5000).catch(() => {});
  assert.equal((await p.cells()).A3, "Fees paid");
  await done();
});

test("a row scrolled half under the frozen row shows no number over the frozen row's", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Date", "Amount"], ...Array.from({ length: 30 }, (_, i) => [`d${i}`, i])] }, { op: "freeze", rows: 1, cols: 0 }]);
  const pen = document.createElement("canvas").getContext("2d"), seen = [], stack = [];
  let clip = null, path = null;
  const cut = (a, b) => { const x = Math.max(a[0], b[0]), y = Math.max(a[1], b[1]); return [x, y, Math.min(a[0] + a[2], b[0] + b[2]) - x, Math.min(a[1] + a[3], b[1] + b[3]) - y]; };
  Object.assign(pen, {
    save: () => stack.push(clip), restore: () => { clip = stack.pop() ?? null; }, beginPath: () => { path = null; },
    rect: (...b) => { path = b; }, clip: () => { if (path) clip = clip ? cut(clip, path) : path; },
    fillText: (t, x, y) => { if (x === HW / 2 && /^\d+$/.test(t) && (!clip || (y >= clip[1] && y <= clip[1] + clip[3] && clip[2] > 0))) seen.push([t, y]); },
  });
  Object.assign($(".sg-scroll"), { scrollLeft: 0, scrollTop: 15 });
  $(".sg-scroll").dispatchEvent({ type: "scroll" });
  await until(() => seen.some(([t]) => t === "1"), 5000).catch(() => {});
  await sleep(50);
  for (const k of ["save", "restore", "beginPath", "rect", "clip", "fillText"]) delete pen[k];
  const band = seen.filter(([, y]) => y >= HH && y <= HH + 23).map(([t]) => t);
  assert.ok(band.includes("1"), JSON.stringify(seen));
  assert.deepEqual([...new Set(band)], ["1"], "only the frozen row's number in its band");
  await done();
});

test("a title over a frozen column and the rest shows its words in both", async () => {
  await open([{ op: "cells.set", at: "A1", values: [["Budget"]] }, { op: "merge", range: "A1:F1" }, { op: "freeze", rows: 0, cols: 1 }]);
  const pen = document.createElement("canvas").getContext("2d"), at = [];
  let clip = null;
  Object.assign($(".sg-scroll"), { scrollLeft: 0, scrollTop: 0 });
  pen.rect = (...b) => { if (b[3] > 60) clip = b; };       // (a part of the page, not a cell)
  pen.fillText = (words) => { if (words === "Budget") at.push(clip[0]); };
  type("B3", "x");                                       // (drawn again)
  await until(() => new Set(at).size >= 2, 5000).catch(() => {});
  delete pen.rect; delete pen.fillText;
  assert.equal(new Set(at).size, 2, "the words are drawn in the frozen part and beside it");
  await done();
});
