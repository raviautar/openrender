// The design editor (viewer/edit.js) while something else goes on: keys pressed in the middle of a drag, a marquee
// called off, an agent writing in or deleting the note being typed in, and a finger held for a menu.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";
import { invertOps } from "../viewer/canvas-ops.js";
import { applyEdits } from "../viewer/canvas-undo.js";
import { textHash } from "../viewer/board-source.js";

const { document } = makeWindow();
Object.assign(globalThis, {
  document, window: { addEventListener() {}, removeEventListener() {} }, innerWidth: 1200, innerHeight: 800,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
});
Object.defineProperty(globalThis, "navigator", { value: { platform: "MacIntel", userAgent: "" }, configurable: true, writable: true });
let stage = null;
const { initEdit } = await import("../viewer/edit.js");

let id = 0, kind = "mouse";
function fire(target, type, o = {}) {
  const e = {
    type, bubbles: true, button: 0, buttons: 0, clientX: 0, clientY: 0, pointerId: id, pointerType: kind, shiftKey: false, altKey: false, metaKey: false, ctrlKey: false,
    defaultPrevented: false, ...o, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {},
  };
  target.dispatchEvent(e);
  return e;
}
const down = (x, y, o = {}) => { id++; return fire(stage, "pointerdown", { buttons: 1, clientX: x, clientY: y, ...o }); };
const move = (x, y) => fire(stage, "pointermove", { buttons: 1, button: -1, clientX: x, clientY: y });
const up = (x, y) => fire(stage, "pointerup", { clientX: x, clientY: y });
const key = (k, o = {}) => fire(globalThis.document.body, "keydown", { key: k, ...o });

function design(type = "mouse") {
  kind = type;
  const fresh = makeWindow().document;
  globalThis.document = fresh;
  fresh.body.innerHTML = '<main id="stage"><div id="world"></div><div id="labels"></div><div id="overlay"><div class="marks"></div></div></main><div id="toolbar"></div>';
  stage = fresh.querySelector("#stage");
  stage.setPointerCapture = stage.releasePointerCapture = () => {};
  const c = {
    pages: [{ id: "p1", name: "One" }], boards: { "a.dc.html": { x: 600, y: 0, w: 200, h: 200, title: "A", page: "p1" } }, order: ["a.dc.html"],
    notes: { s1: { text: "Hello", x: 0, y: 0, w: 100, h: 100, page: "p1" }, s2: { kind: "rect", x: 300, y: 0, w: 100, h: 100, page: "p1" } }, noteOrder: ["s1", "s2"],
  };
  const S = { a: { id: "x" }, data: c, shown: c, pageId: "p1", z: 1, tx: 0, ty: 0, undone: [] };
  Object.defineProperty(S, "boardsOnPage", { get: () => Object.entries(S.shown.boards).map(([file, b]) => ({ file, b })) });
  const els = new Map();
  const D = {
    S, stage, world: fresh.querySelector("#world"), hooks: {}, inside: null, readOnly: false, commits: [], menus: 0,
    pageOf: (it) => it.page, boardHtmls: async (files) => Object.fromEntries(files.map((f) => [f, "<p></p>"])),
    noteEl: (i) => { if (!els.has(i)) { const el = fresh.createElement("div"); Object.defineProperties(el, { offsetHeight: { value: 100 }, offsetWidth: { value: 100 } }); els.set(i, el); } return els.get(i); },
    toWorld: (x, y) => ({ x, y }), toScreen: (x, y) => ({ x, y }), setView() {}, playing: () => null, stopPlay() {}, fire() {}, hideNote() {}, item: () => null,
    undo() { S.undone.push("undo"); }, redo() {},
    preview(ops) { S.shown = ops?.length ? applyEdits(S.data, ops).canvas : S.data; },
    commit(ops) { const inverse = invertOps(S.data, ops); S.data = S.shown = applyEdits(S.data, ops).canvas; D.commits.push({ ops, inverse }); return true; },
  };
  const E = initEdit(D);
  return { S, D, E, agent: (...ops) => { S.data = S.shown = applyEdits(S.data, ops).canvas; } };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

test("Delete, the arrows and Cmd+Z in the middle of a drag do nothing; the drag lands", async () => {
  const { S, D, E } = design();
  down(50, 50); move(80, 60);
  assert.equal(key("Backspace").defaultPrevented, true);
  key("Delete"); key("ArrowLeft"); key("z", { metaKey: true }); key("d", { metaKey: true }); key("x", { metaKey: true });
  await tick();
  assert.deepEqual(D.commits, []);
  assert.deepEqual(S.undone, []);
  assert.equal(E.dragging(), true, "the view's keys wait too");
  up(80, 60);
  assert.equal(E.dragging(), false);
  assert.equal(D.commits.length, 1);
  assert.deepEqual([S.data.notes.s1.x, S.data.notes.s1.y], [30, 10]);
  key("Backspace");
  await tick();
  assert.ok(!S.data.notes.s1, "after the drag, Delete deletes");
  assert.deepEqual(E.selection(), []);
});

test("Escape in a marquee puts back what was selected before it", () => {
  const { E } = design();
  E.select(["b:a.dc.html"]);
  down(900, 500); move(250, 50);
  assert.ok(E.selection().includes("n:s2"), "the marquee picks as it goes");
  key("Escape");
  assert.deepEqual(E.selection(), ["b:a.dc.html"]);
  up(250, 50);
  assert.deepEqual(E.selection(), ["b:a.dc.html"]);
});

test("an agent deletes or moves one of the things being dragged: the others land, and its own change stays under the drag", () => {
  const { S, D, E, agent } = design();
  E.select(["n:s1", "n:s2"]);
  down(50, 50); move(80, 60);
  agent({ op: "note.remove", id: "s2" });
  up(80, 60);
  assert.deepEqual([S.data.notes.s1.x, S.data.notes.s1.y], [30, 10]);
  assert.ok(!S.data.notes.s2);
  assert.equal(D.commits.length, 1);
});

const open = (D) => { fire(stage, "dblclick", { clientX: 50, clientY: 50 }); return globalThis.document.querySelector(".note-edit"); };
const leave = (ta) => fire(ta, "blur", { bubbles: false });

test("a note opened and left without typing keeps what an agent wrote in it meanwhile", () => {
  const { S, D, agent } = design();
  const ta = open(D);
  assert.equal(ta.value, "Hello");
  agent({ op: "note.update", id: "s1", set: { text: "The agent's words" } });
  leave(ta);
  assert.equal(S.data.notes.s1.text, "The agent's words");
  assert.deepEqual(D.commits, []);
});

test("both wrote in it: yours shows, it says so, and undo has the agent's", () => {
  const { S, D, agent } = design();
  const ta = open(D);
  ta.value = "Mine";
  agent({ op: "note.update", id: "s1", set: { text: "The agent's words" } });
  leave(ta);
  assert.equal(S.data.notes.s1.text, "Mine");
  assert.equal(D.commits.at(-1).inverse[0].set.text, "The agent's words");
  assert.ok(globalThis.document.querySelectorAll(".toast").some((t) => /changed while you typed/.test(t.textContent)));
});

test("the note is deleted while you type in it: the words go in a new note; emptied while an agent wrote in it, it stays", () => {
  let { S, D, agent } = design();
  let ta = open(D);
  ta.value = "Long thoughts";
  agent({ op: "note.remove", id: "s1" });
  leave(ta);
  const kept = Object.values(S.data.notes).find((n) => n.text === "Long thoughts");
  assert.ok(kept && kept.page === "p1" && kept.x === 0);
  ({ S, D, agent } = design());
  ta = open(D);
  ta.value = "";
  agent({ op: "note.update", id: "s1", set: { text: "The agent's words" } });
  leave(ta);
  assert.equal(S.data.notes.s1.text, "The agent's words");
});

test("an artboard whose page can't be read isn't deleted: undone, it would come back empty", async () => {
  const { S, D, E } = design();
  D.boardHtmls = async () => { throw new Error("OpenRender can't be reached"); };
  E.select(["b:a.dc.html"]);
  key("Delete");
  await tick();
  assert.ok(S.data.boards["a.dc.html"]);
  assert.ok(globalThis.document.querySelectorAll(".toast").some((t) => /Couldn't delete it/.test(t.textContent)));
});

test("a finger held on the selected note opens its menu, and the lift doesn't start typing behind it", () => {
  const { D } = design("touch");
  down(50, 50); up(50, 50);
  const doc = globalThis.document;
  down(50, 50);
  fire(stage, "contextmenu", { clientX: 50, clientY: 50 });
  assert.equal(doc.querySelectorAll(".menu").length, 1);
  up(50, 50);
  assert.ok(doc.querySelector(".note-edit") === null);
  assert.equal(doc.querySelectorAll(".menu").length, 1, "the menu stays");
  assert.deepEqual(D.commits, []);
});

test("a design with one page: Move to page opens, and New page takes what is selected there", () => {
  const { S } = design();
  down(50, 50); up(50, 50);
  fire(stage, "contextmenu", { clientX: 50, clientY: 50, button: 2 });
  const doc = globalThis.document;
  const row = (name) => [...doc.querySelectorAll(".menu button")].find((b) => b.textContent.includes(name));
  fire(row("Move to page"), "click");
  fire(row("New page"), "click");
  assert.equal(S.data.pages.length, 2);
  assert.equal(S.data.notes.s1.page, S.data.pages[1].id);
});

const { drawNote, inkOn } = await import("../viewer/notes.js");
const { closeMenu } = await import("../viewer/ui.js");

test("a shape takes a label: Enter or a double-click writes it, emptied it is a shape again, and it goes dark or white by the fill", () => {
  closeMenu();
  const { S, D, E } = design();
  E.select(["n:s2"]);
  key("Enter");
  const field = () => globalThis.document.querySelector("textarea.note-edit");
  assert.ok(field().className.includes("is-label"));
  field().value = "Step one";
  E.finishTyping();
  assert.equal(S.data.notes.s2.text, "Step one");
  assert.equal(drawNote("s2", S.data.notes.s2).textContent, "Step one");
  fire(stage, "dblclick", { clientX: 350, clientY: 50 });
  field().value = "";
  E.finishTyping();
  assert.equal("text" in S.data.notes.s2, false);
  assert.ok(S.data.notes.s2, "the shape stays");
  assert.deepEqual([undefined, "#1b2a4a", "#fff", "blue", "transparent"].map((fill) => drawNote("x", { kind: "rect", x: 0, y: 0, w: 9, h: 9, text: "A", fill }).style.color),
    ["var(--note-ink)", "#ffffff", "var(--note-ink)", "var(--note-ink)", "var(--canvas-title)"]);
  assert.equal(drawNote("x", { kind: "oval", x: 0, y: 0, w: 9, h: 9, text: "A", fill: "#1b2a4a", ink: "#f5b800" }).style.color, "#f5b800");
  assert.equal(inkOn("rebeccapurple"), "var(--note-ink)");
  assert.equal(D.commits.length, 2);
});

test("a shape's fill can be any colour, dark ones and white a click away, and its border has a colour too", () => {
  const { S, E } = design();
  const press = (el) => el.dispatchEvent({ type: "click", bubbles: true, target: el, preventDefault() {}, stopPropagation() {} });
  const $ = (s) => globalThis.document.querySelector(s);
  E.select(["n:s2"]);
  press($('#float-bar [data-b="shapefill"]'));
  press($('.pop [data-c="#111827"]'));
  assert.equal(S.data.notes.s2.fill, "#111827");
  press($('#float-bar [data-b="shapefill"]'));
  const hex = $(".pop .hex");
  hex.value = "8a1c3f";
  hex.dispatchEvent({ type: "keydown", key: "Enter", target: hex, stopPropagation() {}, preventDefault() {} });
  assert.equal(S.data.notes.s2.fill, "#8a1c3f");
  press($('#float-bar [data-b="border"]'));
  press($('.pop [data-c="#e5484d"]'));
  assert.deepEqual(S.data.notes.s2.css, { stroke: "#e5484d", "stroke-width": "2" });
});

test("a press beside the words being typed ends the typing and is a click like any other; a finger only lets go", () => {
  for (const touch of [false, true]) {
    const { S, E } = design(touch ? "touch" : "mouse");
    closeMenu();
    const words = (t) => { fire(stage, "dblclick", { clientX: 50, clientY: 50 }); globalThis.document.querySelector("textarea.note-edit").value = t; };
    words("Typed");
    down(900, 600); up(900, 600);
    assert.equal(S.data.notes.s1.text, "Typed");
    assert.deepEqual(E.selection(), [], "nothing under it: nothing selected");
    words("Again");
    down(350, 50); up(350, 50);
    assert.equal(S.data.notes.s1.text, "Again");
    assert.deepEqual(E.selection(), touch ? ["n:s1"] : ["n:s2"]);
  }
});

test("a click with the artboard tool makes one of the size the last one made by hand has, a phone's at first; a table is as wide as it was dragged", () => {
  const { S, D, E } = design();
  closeMenu();
  const made = () => { key("a"); down(900, 300); up(900, 300); return S.data.boards[E.selection()[0].slice(2)]; };
  assert.deepEqual([made().w, S.data.boards[E.selection()[0].slice(2)].h], [390, 844]);
  D.commit([{ op: "board.update", file: E.selection()[0].slice(2), set: { w: 1280, h: 800 } }]);
  const b = made();
  assert.deepEqual([b.w, b.h], [1280, 800]);
  const tables = [];
  D.inside = { exit() {}, takeKey: () => false, addTable: (...a) => tables.push(a) };
  key("T", { shiftKey: true }); down(620, 20); move(780, 90); up(780, 90);
  key("T", { shiftKey: true }); down(620, 20); up(620, 20);
  assert.deepEqual(tables.map(([file, , wide]) => [file, wide]), [["a.dc.html", 160], ["a.dc.html", null]]);
});

test("what is deleted, and words still being typed when the page goes, say what this page saw there", async () => {
  const { S, D, E } = design();
  E.select(["b:a.dc.html"]);
  key("Delete");
  await tick();
  assert.deepEqual(D.commits.at(-1).ops, [{ op: "board.remove", file: "a.dc.html", was: { html: textHash("<p></p>") } }]);
  fire(stage, "dblclick", { clientX: 50, clientY: 50 });
  const ta = globalThis.document.querySelectorAll("textarea").at(-1);
  ta.value = "Hello mine";
  assert.deepEqual(E.typedOps(), [{ op: "note.update", id: "s1", set: { text: "Hello mine" }, was: { text: "Hello" } }]);
  assert.ok(S.data.notes.s1);
});
