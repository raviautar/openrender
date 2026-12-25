// A whiteboard by the habits of FigJam, Miro and Figma (wb-edit.js, whiteboard.js): ⌘D puts the copy beside and takes
// the same step again, ⌥-drag copies, ⇧-drag moves in a line, Escape goes up a level, ⌘] ⌘[ ] [ change the order without
// hiding a note under its section, ⌥⌘C ⌥⌘V copy the look, a pasted web address is a link, ⇧2 zooms to what is picked,
// full screen steps through the sections, and a file let go anywhere on the page lands on the board or says why not.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { openBoard, document, sleep, until, shown, view, fire, at, toasts } from "./wb-page.mjs";
import { pressKey } from "./fake-dom.mjs";

after(() => setTimeout(() => process.exit(), 50));       // (a test that fails leaves the page waiting)

// A picture that opens, 320 x 240: one that doesn't isn't put on the board.
globalThis.Image = class { naturalWidth = 320; naturalHeight = 240; set src(_) { setTimeout(() => this.onload?.()); } };
// The import of a file as a render of its own, as the server answers it.
const imported = [];
const plain = globalThis.fetch;
globalThis.fetch = async (url, o = {}) => {
  if (String(url).startsWith("/api/artifacts/import")) {
    imported.push(decodeURIComponent(/file=([^&]+)/.exec(url)[1]));
    return { ok: true, status: 200, json: async () => ({ id: "d1", url: "/a/d1", type: "doc", title: "Notes", skipped: [] }) };
  }
  if (String(url) === "/api/info") return { ok: true, status: 200, json: async () => ({ hosted: false }) };
  return plain(url, o);
};

const note = (x, y, text, o = {}) => ({ kind: "sticky", page: "p1", x, y, w: 100, h: 100, text, ...o });
await openBoard({
  v: 2, pages: [{ id: "p1", name: "Plot" }], order: ["sec", "sec2", "a", "b", "c", "d"],
  items: {
    sec: { kind: "section", page: "p1", x: 0, y: 0, w: 400, h: 300, title: "Herbs" },
    sec2: { kind: "section", page: "p1", x: 0, y: 1000, w: 400, h: 300, title: "Leaves" },
    a: note(40, 60, "Mint", { parent: "sec", fill: "green", size: 24 }), b: note(200, 60, "Dill", { parent: "sec" }),
    c: note(1000, 0, "Kale"), d: note(1040, 40, "Chard", { fill: "purple" }),
  },
});
const stage = document.querySelector("#stage"), or = globalThis.openRender, it = () => shown().items;
const press = (key, o = {}) => pressKey(document, key, o);
const click = (x, y, o = {}) => { fire(stage, "pointerdown", { ...at(x, y), ...o }); fire(stage, "pointerup", { ...at(x, y), ...o }); };
const drag = (from, to, o = {}) => {
  fire(stage, "pointerdown", { ...at(...from), ...o });
  for (let n = 1; n <= 4; n++) fire(stage, "pointermove", { ...at(from[0] + ((to[0] - from[0]) * n) / 4, from[1] + ((to[1] - from[1]) * n) / 4), ...o });
  fire(stage, "pointerup", { ...at(...to), ...o });
};
const none = () => { for (let n = 0; n < 4 && or.selection.length; n++) press("Escape"); };
const added = (before) => Object.keys(it()).filter((k) => !before.includes(k));
const undo = async (n = 1) => { for (let i = 0; i < n; i++) { press("z", { code: "KeyZ", metaKey: true }); await sleep(5); } };

test("⌘D puts a section's copy beside it, not on it; again, the same step; a copy he moved sets the step", async () => {
  none();
  click(200, -6);      // the section's title
  assert.deepEqual(or.selection, ["sec"]);
  const was = Object.keys(it());
  press("d", { code: "KeyD", metaKey: true });
  await until(() => added(was).length === 3);
  const copy = added(was).find((k) => it()[k].kind === "section");
  assert.deepEqual([it()[copy].x, it()[copy].y], [440, 0], "beside it, 40 apart");
  assert.deepEqual(added(was).filter((k) => k !== copy).map((k) => it()[k].parent), [copy, copy], "what it holds came along");
  // moved down by its title, then ⌘D: the step from the first to the copy, again
  none();
  drag([640, -6], [640, 194]);
  await until(() => it()[copy].y === 200);
  const was2 = Object.keys(it());
  press("d", { code: "KeyD", metaKey: true });
  await until(() => added(was2).length === 3);
  const third = added(was2).find((k) => it()[k].kind === "section");
  assert.deepEqual([it()[third].x, it()[third].y], [880, 400]);
  await undo(3);
  await until(() => Object.keys(it()).length === 6);
});

test("⌥ and a drag leaves the note where it is and drops a copy; ⌘D then takes the same step", async () => {
  none();
  const was = Object.keys(it());
  drag([1010, 10], [1010, 310], { altKey: true });
  await until(() => added(was).length === 1);
  const copy = added(was)[0];
  assert.deepEqual([it().c.x, it().c.y], [1000, 0], "the note stays");
  assert.deepEqual([it()[copy].text, it()[copy].x, it()[copy].y], ["Kale", 1000, 300]);
  assert.deepEqual(or.selection, [copy]);
  press("d", { code: "KeyD", metaKey: true });
  await until(() => added(was).length === 2);
  const next = added(was).find((k) => k !== copy);
  assert.deepEqual([it()[next].x, it()[next].y], [1000, 600]);
  await undo(2);
  await until(() => Object.keys(it()).length === 6);
});

test("⇧ and a drag on what is picked moves it in a line; ⇧ and a click without moving takes it out, or adds one", async () => {
  none();
  click(1010, 10);
  drag([1010, 10], [1110, 30], { shiftKey: true });
  await until(() => it().c.x === 1100);
  assert.equal(it().c.y, 0, "straight across");
  assert.deepEqual(or.selection, ["c"]);
  click(1060, 130, { shiftKey: true });      // Chard, below Kale: added
  assert.deepEqual([...or.selection].sort(), ["c", "d"]);
  click(1060, 130, { shiftKey: true });
  assert.deepEqual(or.selection, ["c"]);
  await undo();
  await until(() => it().c.x === 1000);
});

test("Escape goes up a level: from a note in a section to the section, then to nothing", () => {
  none();
  click(50, 70);
  assert.deepEqual(or.selection, ["a"]);
  press("Escape");
  assert.deepEqual(or.selection, ["sec"]);
  press("Escape");
  assert.deepEqual(or.selection, []);
});

test("⌘[ and ⌘] a step past what it overlaps, [ and ] to the back and front; a note never goes under its section", async () => {
  const order = () => shown().order.filter((k) => it()[k]);
  none();
  click(1010, 10);      // Kale, under Chard
  press("]", { code: "BracketRight", metaKey: true });
  await until(() => order().indexOf("c") > order().indexOf("d"));
  press("[", { code: "BracketLeft", metaKey: true });
  await until(() => order().indexOf("c") < order().indexOf("d"));
  none();
  click(210, 70);      // Dill, in Herbs
  press("[", { code: "BracketLeft" });
  await until(() => order().indexOf("b") === order().indexOf("sec") + 1);
  press("[", { code: "BracketLeft", metaKey: true });
  await sleep(10);
  assert.equal(order().indexOf("b"), order().indexOf("sec") + 1, "not under its section's fill");
  press("]", { code: "BracketRight" });
  await until(() => order().at(-1) === "b");
  await undo(2);
});

test("⌥⌘C and ⌥⌘V: one note's colour and size onto others", async () => {
  none();
  click(50, 70);
  press("c", { code: "KeyC", metaKey: true, altKey: true });
  assert.match(toasts().at(-1), /Copied the look/);
  none();
  click(1010, 10);
  click(1130, 130, { shiftKey: true });
  press("v", { code: "KeyV", metaKey: true, altKey: true });
  await until(() => it().c.fill === "green" && it().d.fill === "green");
  assert.deepEqual([it().c.size, it().d.size, it().d.text], [24, 24, "Chard"]);
  await undo();
  await until(() => it().d.fill === "purple");
});

test("a web address pasted on the board is a link", async () => {
  none();
  const was = Object.keys(it());
  fire(document, "paste", { target: document.body, clipboardData: { files: [], getData: (t) => (t === "text/plain" ? "https://example.com/seeds" : "") } });
  await until(() => added(was).length === 1);
  const t = it()[added(was)[0]];
  assert.deepEqual([t.kind, t.text, t.link], ["text", "https://example.com/seeds", "https://example.com/seeds"]);
  await undo();
});

test("⇧2 fits what is picked; in full screen → and ← go from section to section, then the whole board", async () => {
  // (the test page is 600 by 200: what fills it is seen by where its middle lands)
  const middle = ([x, y]) => { const v = view(); return [Math.round(v.tx + x * v.z), Math.round(v.ty + y * v.z)]; };
  none();
  click(1010, 10);
  const before = view().z;
  press("@", { code: "Digit2", shiftKey: true });
  await until(() => view().z !== before);
  assert.equal(middle([1050, 50])[0], 300, "Kale in the middle");
  document.body.classList.add("oa-full");
  none();
  const step = async (k) => { press(k); await sleep(5); return [middle([200, 150])[0], middle([200, 1150])[0], Math.round(view().ty)]; };
  const one = await step("ArrowRight"), two = await step("ArrowRight");
  assert.equal(one[0], 300, "Herbs first");
  assert.equal(two[1], 300, "then Leaves, below it");
  assert.notEqual(one[2], two[2]);
  assert.deepEqual(await step("ArrowLeft"), one, "and back");
  await step("ArrowRight");
  const z = view().z;
  await step("ArrowRight");
  assert.ok(view().z < z, "after the last: the whole board");
  document.body.classList.remove("oa-full");
});

test("let go on the board: a CSV is a table there, a Word file its own doc linked there, a PDF one line why not", async () => {
  none();
  const drop = (files, target = stage, p = at(2000, 500)) => fire(target, "drop", { ...p, dataTransfer: { types: ["Files"], files, items: [] } });
  let was = Object.keys(it());
  drop([new File(["seed,who\nTomato,Ana\nBasil,Bo\n"], "seeds.csv", { type: "text/csv" })]);
  await until(() => added(was).length === 1);
  const t = it()[added(was)[0]];
  assert.deepEqual([t.kind, t.rows, t.x + t.w / 2, t.y + t.h / 2], ["table", [["seed", "who"], ["Tomato", "Ana"], ["Basil", "Bo"]], 2000, 500]);
  assert.match(toasts().at(-1), /seeds\.csv came in as a table/);
  was = Object.keys(it());
  drop([new File(["PK"], "notes.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })]);
  await until(() => added(was).length === 1);
  const l = it()[added(was)[0]];
  assert.deepEqual([l.kind, l.text, l.link, imported], ["text", "notes.docx", "http://x/a/d1", ["notes.docx"]]);
  assert.match(toasts().join(" "), /notes\.docx is a doc of its own now, in your files, linked here/);
  was = Object.keys(it());
  const e = drop([new File(["%PDF"], "rules.pdf", { type: "application/pdf" })]);
  await until(() => /rules\.pdf isn't brought in: a PDF can't be read yet/.test(toasts().join(" ")));
  assert.deepEqual([e.defaultPrevented, added(was)], [true, []]);
  // over the top bar: the browser would open it in the board's place; it goes on the board
  was = Object.keys(it());
  const bar = document.createElement("header");
  document.body.append(bar);
  const e2 = fire(bar, "drop", { dataTransfer: { types: ["Files"], files: [new File(["a,b\n1,2\n"], "two.csv", { type: "text/csv" })], items: [] } });
  assert.equal(e2.defaultPrevented, true);
  await until(() => added(was).length === 1);
  assert.equal(it()[added(was)[0]].kind, "table");
  const over = fire(bar, "dragover", { dataTransfer: { types: ["Files"] } });
  assert.equal(over.defaultPrevented, true);
});

test("a picture let go in a section joins it", async () => {
  const was = Object.keys(it());
  fire(stage, "drop", { ...at(200, 1150), dataTransfer: { types: ["Files"], files: [new File([new Uint8Array([137, 80, 78, 71])], "seed.png", { type: "image/png" })], items: [] } });
  await until(() => added(was).length === 1);
  assert.equal(it()[added(was)[0]].parent, "sec2");
});

test("a section being named isn't lifted over what it holds", () => {
  const css = fs.readFileSync(new URL("../viewer/whiteboard.css", import.meta.url), "utf8");
  assert.match(css, /\.wb-item\.editing:not\(\.wb-section\) \{ z-index: 400000 !important; \}/);
  assert.doesNotMatch(css, /\.wb-item\.editing \{ z-index/);
});

test("several picked line up and space out evenly, as in a design: ⌥A, ⇧⌥H, the bar's Line up; each one undo", async () => {
  none();
  click(1010, 10);
  click(1130, 130, { shiftKey: true });
  assert.deepEqual(or.selection.sort(), ["c", "d"]);
  press("a", { code: "KeyA", altKey: true });
  await until(() => it().d.x === 1000);
  assert.deepEqual([it().c.x, it().c.y, it().d.y], [1000, 0, 40], "only across");
  await undo();
  await until(() => it().d.x === 1040);
  click(290, 150, { shiftKey: true });
  assert.equal(or.selection.length, 3);
  press("h", { code: "KeyH", altKey: true, shiftKey: true });
  await until(() => it().c.x === 620);
  assert.deepEqual([it().b.x, it().d.x, it().c.y], [200, 1040, 0], "the first and the last stay, the gaps are equal");
  await undo();
  await until(() => it().c.x === 1000);
  const btn = document.querySelector('[data-b="align"]');
  assert.ok(btn, "Line up on the bar of several");
  btn.click();
  const top = [...document.querySelectorAll(".pop button")].find((b) => /Align top/.test(b.textContent));
  top.click();
  await until(() => it().d.y === 0 && it().b.y === 0);
  await undo();
  await until(() => it().d.y === 40);
});

test("what a drop puts in lands in the clear nearest where it was let go, never on a sticky", async () => {
  none();
  const clear = (k) => Object.entries(it()).filter(([o, x]) => o !== k && x.page === "p1" && !["connector", "section"].includes(x.kind)).every(([, o]) => {
    const n = it()[k], h = n.h || 24;
    return n.x >= o.x + o.w || o.x >= n.x + n.w || n.y >= o.y + o.h || o.y >= n.y + h;
  });
  let was = Object.keys(it());
  fire(stage, "drop", { ...at(1050, 50), dataTransfer: { types: ["Files"], files: [new File(["a,b\n1,2\n"], "two.csv", { type: "text/csv" })], items: [] } });
  await until(() => added(was).length === 1);
  const t = added(was)[0];
  assert.ok(clear(t), `the table is on nothing: ${JSON.stringify(it()[t])}`);
  assert.ok(Math.hypot(it()[t].x - 1000, it()[t].y) < 400, "and near where it was let go");
  was = Object.keys(it());
  fire(stage, "drop", { ...at(1050, 50), dataTransfer: { types: ["Files"], files: [new File([new Uint8Array([137, 80, 78, 71])], "seed.png", { type: "image/png" })], items: [] } });
  await until(() => added(was).length === 1);
  assert.ok(clear(added(was)[0]), "the picture too, and on the table neither");
  await undo(2);
  await until(() => Object.keys(it()).length === was.length - 1);
});
