// Cycle 6 walk fixes: Escape keeps the words typed in a board, the Header row ✓, a double-click opens any table
// cell for typing, paste keeps every attribute as written, and a duplicated board lands in free space.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import * as T from "../viewer/board-edits.js";
import * as B from "../viewer/board-source.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = `<!doctype html><html><head><meta charset="utf-8"><script src="support.js"></script></head><body>\n<div style="display:flex; flex-direction:column; gap:8px">\n  <h1>Title</h1>\n  <p style="color: red">Words</p>\n</div>\n</body></html>\n`;

// ---------- 1. Escape leaves typing and keeps the words

// A few elements, enough for the board shim to type in one.
function fakeEl(tag, kids = []) {
  const el = {
    tagName: tag.toUpperCase(), attrs: {}, listeners: {}, children: kids, parentElement: null, innerText: "", textContent: "",
    get firstElementChild() { return this.children[0] || null; },
    get nextElementSibling() { const s = this.parentElement?.children || []; return s[s.indexOf(this) + 1] || null; },
    get firstChild() { return null; },
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "contenteditable") this.contentEditable = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    hasAttribute(k) { return k in this.attrs; },
    removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); },
    removeEventListener(t, fn) { this.listeners[t] = (this.listeners[t] || []).filter((f) => f !== fn); },
    focus() {}, appendChild(c) { this.children.push(c); c.parentElement = this; return c; }, removeChild() {},
  };
  for (const k of kids) k.parentElement = el;
  return el;
}

function loadShim() {
  const cell = fakeEl("td");
  const body = fakeEl("body", [cell]);
  const posted = [];
  let onMessage = null;
  const parent = { postMessage: (m) => posted.push(m) };
  const document = {
    readyState: "complete", body, head: fakeEl("head"), documentElement: { scrollWidth: 400, scrollHeight: 400 },
    createElement: (t) => fakeEl(t), querySelectorAll: () => [], addEventListener() {}, elementFromPoint: () => null,
    createRange: () => ({ selectNodeContents() {} }),
  };
  const ctx = {
    document, parent, location: { pathname: "/a/x/files/project/b.dc.html" }, console,
    getSelection: () => ({ removeAllRanges() {}, addRange() {} }), getComputedStyle: () => ({ getPropertyValue: () => "" }),
    requestAnimationFrame: (fn) => fn(),
  };
  ctx.window = ctx;
  ctx.addEventListener = (t, fn) => { if (t === "message") onMessage = fn; };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "viewer/dc-shim.js"), "utf8"), ctx);
  const send = (m) => onMessage({ data: { source: "oa-host", ...m }, source: parent });
  return { cell, posted, send };
}

test("Escape in a cell being typed in leaves it and keeps the words (written like Enter)", () => {
  const { cell, posted, send } = loadShim();
  send({ type: "edit", path: [0], req: 1 });
  assert.equal(cell.attrs["data-oa-editing"], "", "the cell is open for typing");
  cell.innerText = "Score";
  for (const fn of cell.listeners.keydown) fn({ key: "Escape", preventDefault() {} });
  const ed = posted.find((m) => m.type === "edited");
  assert.ok(ed, "the board says the typing stopped");
  assert.equal(ed.text, "Score");
  assert.equal(ed.changed, true, "the page writes the words to the file (and ⌘Z takes them back)");
  assert.equal(cell.innerText, "Score", "the words stay on the board");
  assert.equal(cell.attrs["data-oa-editing"], undefined, "typing is over");
});

test("Escape on the page while typing asks the board to keep the words", () => {
  const src = fs.readFileSync(path.join(ROOT, "viewer/inspect.js"), "utf8");
  assert.match(src, /if \(I\.editing\) \{ ask\(I\.file, "stop-edit", \{ keep: true \}\); return; \}/);
  assert.doesNotMatch(src, /keep: false/);
});

// ---------- 2. Header row shows ✓ and switches both ways

test("Header row: ✓ for a new table, off and on again from any cell", () => {
  let text = B.applyEdits(BASE, T.insertAt(BASE, [0], T.tableHtml()).edits).text;
  const head = [0, 2, 0, 0, 1], cell = [0, 2, 0, 2, 2];
  assert.equal(T.headerRowOn(text, head), true, "a new table has a header row");
  assert.equal(T.headerRowOn(text, cell), true, "asked from a plain cell too");
  text = B.applyEdits(text, T.tableEdits(text, cell, "header").edits).text;
  assert.equal(T.headerRowOn(text, cell), false, "switched off");
  assert.equal((text.match(/<th[ >]/g) || []).length, 0);
  text = B.applyEdits(text, T.tableEdits(text, head, "header").edits).text;
  assert.equal(T.headerRowOn(text, cell), true, "and on again");
  assert.equal((text.match(/<th[ >]/g) || []).length, 3);
  assert.equal(T.headerRowOn(BASE, [0, 1]), false, "not in a table");
});

// ---------- 3. A double-click opens any table cell for typing

// inspect.js in Node, with a stand-in page and a stand-in board that answers the shim's messages.
function stub() {
  const own = {};
  return new Proxy(function () {}, {
    get(t, k) {
      if (k in own) return own[k];
      if (k === "then") return undefined;
      if (k === Symbol.toPrimitive) return () => "";
      if (/^(offset|client)(Width|Height)$/.test(k)) return 100;
      if (k === "style" || k === "dataset") return (own[k] = {});
      return (own[k] = stub());
    },
    set(t, k, v) { own[k] = v; return true; },
    apply() { return stub(); },
  });
}

async function inspectHarness(boardHtml, hitOf, infoOf) {
  const listeners = [];
  globalThis.window = { addEventListener: (t, fn) => { if (t === "message") listeners.push(fn); } };
  globalThis.document = stub();
  globalThis.innerHeight = 800;          // and a phone's keyboard is told by how high it is
  globalThis.innerWidth = 1200;          // a selection's bar keeps beside a side panel, so it asks how wide the window is
  globalThis.document.querySelectorAll = () => [];   // and no panel is open
  Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => null, setItem() {}, removeItem() {} }, configurable: true });
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => boardHtml, json: async () => ({}) });
  const asked = [];
  const win = {
    postMessage(m) {
      asked.push(m);
      const data = m.type === "hit" ? hitOf() : m.type === "info" ? infoOf(m.path) : m.type === "edit" ? true : null;
      setTimeout(() => { for (const fn of listeners) fn({ data: { source: "oa-board", type: "reply", req: m.req, data, board: "b.dc.html" }, source: win }); }, 0);
    },
  };
  const D = {
    canvas: { boards: { "b.dc.html": { x: 0, y: 0, w: 400, h: 400, page: "p" } } }, pageId: "p", z: 1, stage: stub(), hooks: {},
    on() {}, pinFrame() {}, frameReady: () => true, frameWindow: () => win, boardUrl: (f) => "http://oa.test/" + f,
    item: () => ({ el: stub(), frame: stub() }), toScreen: (x, y) => ({ x, y }), toWorld: (x, y) => ({ x, y }), pageOf: (b) => b.page, record() {},
  };
  const { initInspect } = await import("../viewer/inspect.js");
  return { insp: initInspect(D), asked };
}

test("double-clicking a table cell, empty or not, opens it for typing; other elements are selected first", async () => {
  const html = `<!doctype html><html><body><p>Hi</p><table><tbody><tr><th>Name</th><td></td></tr></tbody></table></body></html>`;
  const info = (p) => {
    const n = B.nodeAt(B.parse(html), p);
    return { path: p, tag: n.tag, rect: { x: 0, y: 0, w: 100, h: 30 }, style: "", leaf: true, text: "", cs: {}, parent: null, inherited: [], attrs: {}, kids: 0 };
  };
  let hit = null;                        // what the board says is under the pointer
  const { insp, asked } = await inspectHarness(html, () => hit, info);
  const edits = () => asked.filter((m) => m.type === "edit").map((m) => m.path.join("."));
  const enter = async (p) => { hit = p; asked.length = 0; };

  await enter([1, 0, 0, 1]);             // the empty cell
  await insp.enter("b.dc.html", { x: 150, y: 10 });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(insp.state.info?.tag, "td");
  assert.deepEqual(edits(), ["1.0.0.1"], "the empty cell opens for typing");
  insp.exit();
  await enter([1, 0, 0, 0]);
  await insp.enter("b.dc.html", { x: 50, y: 10 });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(edits(), ["1.0.0.0"], "a filled cell too, in one double-click");
  insp.exit();
  await enter([0]);
  await insp.enter("b.dc.html", { x: 5, y: 5 });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(insp.state.info?.tag, "p");
  assert.deepEqual(edits(), [], "a paragraph is selected first, as before");
});

// ---------- 4. Paste keeps every attribute as written

test("paste takes the exact copy over the browser's rewritten HTML: href and src as written", () => {
  const exact = `<div><a href="#">A link</a> <img src="../assets/pic.png" alt="pic"></div>`;
  const rewritten = `<meta charset="utf-8"><div><a href="http://127.0.0.1:4397/a/abc#">A link</a> <img src="http://127.0.0.1:4397/assets/pic.png" alt="pic"></div>`;
  const html = T.pasteHtml({ html: rewritten, plain: exact });
  assert.equal(html, exact);
  const text = B.applyEdits(BASE, T.elementEdits(BASE, [0, 1], "paste", { html }).edits).text;
  assert.match(text, /<a href="#">A link<\/a>/);
  assert.match(text, /<img src="\.\.\/assets\/pic\.png" alt="pic">/);
  assert.doesNotMatch(text, /127\.0\.0\.1/);
  // From elsewhere: HTML with words on text/plain is taken as HTML, without its document around it.
  assert.equal(T.pasteHtml({ html: `<html><body><!--StartFragment--><b>Bold</b><!--EndFragment--></body></html>`, plain: "Bold" }), "<b>Bold</b>");
  // Words become a paragraph; an empty clipboard falls back to the last copy inside a board.
  assert.equal(T.pasteHtml({ plain: "a < b\nc" }), "<p>a &lt; b<br>c</p>");
  assert.equal(T.pasteHtml({ fallback: exact }), exact);
  assert.equal(T.pasteHtml({}), "");
});

// ---------- 5. A duplicated board lands in free space

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test("Duplicate on the first of three boards in a row: right of the row, on nothing", () => {
  const row = [0, 470, 940].map((x) => ({ x, y: 0, w: 390, h: 600 }));
  const d = T.duplicateSpot(row[0], row, 80);
  assert.deepEqual(d, { dx: 1410, dy: 0 }, "80 px right of the last board");
  // The last board of the row: right of it is free.
  assert.deepEqual(T.duplicateSpot(row[2], row, 80), { dx: 470, dy: 0 });
  // A single board: right of it.
  assert.deepEqual(T.duplicateSpot(row[0], [row[0]], 80), { dx: 470, dy: 0 });
  // A board below the row's end sticking up into the spot is stepped past.
  const tall = row.concat({ x: 1300, y: 300, w: 300, h: 900 });
  const t = T.duplicateSpot(row[0], tall, 80);
  const copy = { x: row[0].x + t.dx, y: row[0].y + t.dy, w: 390, h: 600 };
  assert.ok(tall.every((o) => !overlaps(copy, o)), "on no board");
  assert.equal(t.dy, 0, "still in the row");
});

test("a duplicated board never overlaps another, wherever the boards stand", () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let k = 0; k < 300; k++) {
    const boards = [];
    for (let i = 0; i < 2 + rnd(8); i++) boards.push({ x: rnd(4000) - 1000, y: rnd(3000) - 1000, w: 200 + rnd(1200), h: 200 + rnd(900) });
    const u = boards[rnd(boards.length)];
    const d = T.duplicateSpot(u, boards, 80);
    const copy = { x: u.x + d.dx, y: u.y + d.dy, w: u.w, h: u.h };
    assert.ok(boards.every((o) => !overlaps(copy, o)), `layout ${k}: the copy lands on a board`);
  }
});
