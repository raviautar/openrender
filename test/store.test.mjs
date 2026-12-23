import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStore, newId, safeRel, computePreview, boardAsCanvas, StoreError } from "../lib/store.mjs";
import { readVersionIndex } from "../lib/atomic.mjs";
import { tempDirs } from "./helpers.mjs";

function setup(t) {
  const dirs = tempDirs();
  t.after(dirs.cleanup);
  return { ...dirs, store: openStore({ dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir }) };
}

const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof StoreError, e.message); return e.status; } return 0; };

test("ids are 12 base58 characters", () => {
  for (let i = 0; i < 200; i++) assert.match(newId(), /^[1-9A-HJ-NP-Za-km-z]{12}$/);
});

test("create a design and a whiteboard; a dashboard; other types are refused", (t) => {
  const { store, dataDir } = setup(t);
  const d = store.create({ type: "design" });
  assert.equal(d.title, "Untitled design");
  assert.equal(d.readOnly, false);
  assert.equal(d.index, "project/canvas.json");
  const c = JSON.parse(fs.readFileSync(path.join(dataDir, "artifacts", d.id, "project", "canvas.json"), "utf8"));
  assert.equal(c.pages.length, 1);
  const meta = JSON.parse(fs.readFileSync(path.join(dataDir, "artifacts", d.id, "artifact.json"), "utf8"));
  assert.deepEqual(Object.keys(meta).sort(), ["createdAt", "id", "openedAt", "pinned", "title", "type", "updatedAt"]);
  const w = store.create({ type: "whiteboard", title: "  Retro   board " });
  assert.equal(w.title, "Retro board");
  assert.ok(fs.existsSync(path.join(dataDir, "artifacts", w.id, "whiteboard.json")));
  assert.equal(store.create({ type: "data" }).type, "data");
  assert.equal(code(() => store.create({ type: "nope" })), 400);
  assert.equal(code(() => store.create({ type: "design", title: "" })), 400);
});

test("list holds own artifacts and pulled canvases, with previews", (t) => {
  const { store } = setup(t);
  const d = store.create({ type: "design", title: "Mine" });
  const list = store.list();
  assert.deepEqual(list.map((a) => a.id).sort(), [d.id, "demo"].sort());
  const demo = list.find((a) => a.id === "demo");
  assert.equal(demo.readOnly, true);
  assert.equal(demo.title, "Demo canvas");
  assert.equal(demo.source.url, "https://example.invalid/demo");
  // The first page only: one board, one sticky, one title, one arrow
  assert.deepEqual(demo.preview.boxes.map((b) => b.kind).sort(), ["arrow", "board", "sticky", "title"]);
  for (const b of demo.preview.boxes) for (const k of ["x", "y"]) assert.ok(b[k] >= 0 && b[k] <= 1, `${k} in 0..1`);
  assert.deepEqual(list.find((a) => a.id === d.id).preview.boxes, []);
});

test("rename and pin; read-only canvases pin but do not rename", async (t) => {
  const { store, canvasesDir, dataDir } = setup(t);
  const d = store.create({ type: "design" });
  await new Promise((r) => setTimeout(r, 5));
  const r = store.update(d.id, { title: "Renamed" });
  assert.equal(r.title, "Renamed");
  assert.ok(r.updatedAt > d.updatedAt, "rename bumps updatedAt");
  assert.equal(store.update(d.id, { pinned: true }).pinned, true);
  assert.equal(store.get(d.id).pinned, true);
  assert.equal(code(() => store.update(d.id, { pinned: "yes" })), 400);
  assert.equal(code(() => store.update(d.id, { type: "whiteboard" })), 400);

  const before = fs.readFileSync(path.join(canvasesDir, "demo", "project", "canvas.json"), "utf8");
  assert.equal(code(() => store.update("demo", { title: "x" })), 403);
  assert.equal(store.update("demo", { pinned: true }).pinned, true);
  assert.equal(store.markOpened("demo").readOnly, true);
  assert.ok(store.get("demo").openedAt);
  assert.equal(fs.readFileSync(path.join(canvasesDir, "demo", "project", "canvas.json"), "utf8"), before, "pulled canvas untouched");
  assert.ok(fs.existsSync(path.join(dataDir, "overlay", "demo.json")));
  assert.deepEqual(fs.readdirSync(path.join(canvasesDir, "demo")).sort(), ["assets", "project", "source.json"]);
});

test("duplicate copies the folder; a read-only copy becomes editable", (t) => {
  const { store } = setup(t);
  const d = store.create({ type: "design", title: "Original" });
  store.writeFile(d.id, "project/a.dc.html", Buffer.from("<x-dc>A</x-dc>"));
  const c = store.duplicate(d.id);
  assert.notEqual(c.id, d.id);
  assert.equal(c.title, "Original (copy)");
  assert.equal(c.pinned, false);
  assert.equal(fs.readFileSync(store.readFile(c.id, "project/a.dc.html").file, "utf8"), "<x-dc>A</x-dc>");

  const p = store.duplicate("demo");
  assert.equal(p.readOnly, false);
  assert.equal(p.title, "Demo canvas (copy)");
  assert.equal(p.index, "project/canvas.json");
  assert.equal(p.origin.duplicatedFrom, "demo");
  assert.ok(store.listFiles(p.id).some((f) => f.path === "assets/abc123.png"));
  assert.ok(!store.listFiles(p.id).some((f) => f.path === "source.json"));
  store.writeFile(p.id, "project/one.dc.html", Buffer.from("changed"));
  assert.equal(code(() => store.writeFile("demo", "project/one.dc.html", Buffer.from("no"))), 403);
});

test("delete moves the folder to the trash; read-only canvases cannot be deleted", (t) => {
  const { store, dataDir } = setup(t);
  const d = store.create({ type: "whiteboard" });
  const r = store.remove(d.id);
  assert.ok(r.trash.startsWith(path.join(dataDir, "trash")));
  assert.ok(fs.existsSync(path.join(r.trash, "artifact.json")));
  assert.equal(code(() => store.get(d.id)), 404);
  assert.ok(!store.list().some((a) => a.id === d.id));
  assert.equal(code(() => store.remove("demo")), 403);
});

test("the trash lists what was deleted; restore brings it back, purge deletes it for good", (t) => {
  const { store } = setup(t);
  const d = store.create({ type: "doc", title: "Plans" });
  const w = store.create({ type: "whiteboard", title: "Board" });
  const r1 = store.remove(d.id);
  const r2 = store.remove(w.id);
  const trash = store.listTrash();
  assert.deepEqual(trash.map((e) => e.title).sort(), ["Board", "Plans"]);
  const e = trash.find((x) => x.trashId === r1.trashId);
  assert.equal(e.id, d.id);
  assert.equal(e.type, "doc");
  assert.ok(Date.parse(e.deletedAt) > 0);
  const back = store.restore(r1.trashId);
  assert.equal(back.id, d.id);
  assert.equal(back.title, "Plans");
  assert.ok(store.list().some((a) => a.id === d.id));
  assert.ok(!store.listTrash().some((x) => x.trashId === r1.trashId));
  assert.equal(code(() => store.restore(r1.trashId)), 404);
  // Its id taken meanwhile: it comes back under a new one.
  const r3 = store.remove(d.id);
  store.create({ type: "doc" });
  fs.mkdirSync(path.join(store.artifactsDir, d.id));
  fs.writeFileSync(path.join(store.artifactsDir, d.id, "artifact.json"), JSON.stringify({ id: d.id, type: "doc", title: "Other" }));
  const again = store.restore(r3.trashId);
  assert.notEqual(again.id, d.id);
  assert.equal(again.title, "Plans");
  assert.equal(JSON.parse(fs.readFileSync(path.join(store.artifactsDir, again.id, "artifact.json"), "utf8")).id, again.id);
  assert.deepEqual(store.purge(r2.trashId), { trashId: r2.trashId, purged: true });
  assert.equal(store.listTrash().length, 0);
  assert.equal(code(() => store.purge(r2.trashId)), 404);
  for (const bad of ["../x-1234567890123", "x", "", null]) assert.equal(code(() => store.restore(bad)), 404);
});

test("file paths stay inside the artifact", (t) => {
  const { store, base } = setup(t);
  const d = store.create({ type: "design" });
  for (const bad of ["../x", "a/../../x", "/etc/passwd", "a\\b", ".hidden", "a/./b", "a//b", "", "x\0y"]) {
    assert.equal(safeRel(bad), null, bad);
    assert.equal(code(() => store.writeFile(d.id, bad, Buffer.from("x"))), 400, bad);
    assert.equal(code(() => store.readFile(d.id, bad)), 400, bad);
  }
  assert.equal(code(() => store.writeFile(d.id, "artifact.json", Buffer.from("{}"))), 400);
  assert.equal(code(() => store.get("../demo")), 404);
  assert.equal(code(() => store.readFile("..", "x")), 404);
  assert.ok(!fs.existsSync(path.join(base, "x")));
  assert.equal(code(() => store.readFile(d.id, "missing.txt")), 404);
  store.writeFile(d.id, "deep/er/file.txt", Buffer.from("ok"));
  assert.equal(fs.readFileSync(store.readFile(d.id, "deep/er/file.txt").file, "utf8"), "ok");
});

test("a write bumps updatedAt and finds blobs of any artifact", async (t) => {
  const { store } = setup(t);
  const d = store.create({ type: "design" });
  await new Promise((r) => setTimeout(r, 5));
  store.writeFile(d.id, "assets/ffee00.png", Buffer.from("png"));
  assert.ok(store.get(d.id).updatedAt > d.updatedAt);
  assert.ok(store.findBlob("ffee00").endsWith("ffee00.png"));
  assert.ok(store.findBlob("abc123").endsWith("abc123.png"));
  assert.equal(store.findBlob("nothing"), null);
});

test("preview keeps the shape of a page", () => {
  const p = computePreview({ pages: [{ id: "p" }], boards: { "a.dc.html": { x: 0, y: 0, w: 200, h: 100 } }, notes: {} });
  assert.equal(p.aspect, 2);
  assert.deepEqual(p.boxes, [{ kind: "board", x: 0, y: 0, w: 1, h: 0.5 }]);
});

test("a whiteboard write the watcher hears of late is still the store's own, not an edit on disk; a later one from outside isn't", async (t) => {
  const { store, dataDir } = setup(t);
  const w = store.create({ type: "whiteboard" });
  store.boardOps(w.id, [{ op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 100, h: 100, text: "Hi" } }]);
  assert.equal(store.wroteRecently(w.id, "whiteboard.json"), true);
  // The watcher's event comes after the 1 second window (here: a window of 0), on a busy machine.
  assert.equal(store.wroteRecently(w.id, "whiteboard.json", 0), true, "the file's time says it was this write");
  // Someone edits the file by hand a while later.
  const file = path.join(dataDir, "artifacts", w.id, "whiteboard.json");
  fs.appendFileSync(file, " ");
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(file, later, later);
  assert.equal(store.wroteRecently(w.id, "whiteboard.json", 0), false, "an edit from outside, later");
});

test("a file copied in a minute later with an old time (cp -p) is an edit from outside, not the store's own write", async (t) => {
  const { store } = setup(t);
  const w = store.create({ type: "whiteboard" });
  store.boardOps(w.id, [{ op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 100, h: 100, text: "Hi" } }]);
  const real = Date.now;
  t.after(() => { Date.now = real; });
  const at = real();
  Date.now = () => at + 60000;   // the file's time still matches the store's write, but that was a minute ago
  assert.equal(store.wroteRecently(w.id, "whiteboard.json", 0), false);
});

test("a new artifact's files are the store's own writes, so its first version isn't an edit on disk", async (t) => {
  const { store } = setup(t);
  for (const type of ["whiteboard", "design", "doc", "sheet"]) {
    const a = store.create({ type });
    const files = fs.readdirSync(path.join(store.artifactsDir, a.id), { recursive: true })
      .filter((f) => !path.basename(f).startsWith(".") && fs.statSync(path.join(store.artifactsDir, a.id, f)).isFile());
    for (const f of files) assert.equal(store.wroteRecently(a.id, f.split(path.sep).join("/")), true, `${type}: ${f}`);
  }
});

test("a page drawn with the pen has a card picture: its strokes, a few points each", () => {
  const long = "M 0 0 " + Array.from({ length: 200 }, (_, i) => `L ${i} ${i % 7}`).join(" ");
  const board = { v: 2, pages: [{ id: "p1" }], items: {
    a: { kind: "stroke", page: "p1", x: 100, y: 100, w: 200, h: 10, d: long, tool: "pen", color: "blue" },
    b: { kind: "stroke", page: "p1", x: 400, y: 300, w: 20, h: 20, d: "M 0 0 L 20 20", tool: "pen" },
  }, order: ["a", "b"] };
  const p = computePreview(boardAsCanvas(board));
  assert.equal(p.boxes.length, 2, "a whiteboard of only strokes is not a blank card");
  const [a, b] = p.boxes;
  assert.equal(a.kind, "stroke");
  assert.equal(a.fill, "blue");
  assert.ok(a.d.split(" L").length <= 24, "at most 24 points a stroke");
  assert.match(a.d, /^M[\d. L-]+$/);
  assert.ok(b.d.endsWith(" L1 0.688"), `in the page's 0..1 frame: ${b.d}`);
  // A design's pen note counts the same way.
  const d = computePreview({ pages: [{ id: "p" }], notes: { n: { kind: "pen", x: 0, y: 0, w: 50, h: 50, d: "M0 0 L50 50", css: { stroke: "#c93535" } } } });
  assert.equal(d.boxes[0].fill, "#c93535");
});

test("a whiteboard's card draws its connectors the way they go, and its stickers", () => {
  const box = (x, y) => ({ kind: "shape", page: "p1", x, y, w: 100, h: 100 });
  const items = { a: box(0, 0), b: box(300, 200), mid: box(150, 400),
    c: { kind: "connector", page: "p1", from: { item: "a" }, to: { item: "b" } },
    s: { kind: "connector", page: "p1", route: "straight", from: { item: "a", side: "bottom" }, to: { item: "mid", side: "top" } },
    vote: { kind: "sticker", page: "p1", x: 340, y: 20, size: 40, name: "heart" }, t: { kind: "table", page: "p1", x: 0, y: 400, w: 100, h: 100, rows: [["A"]] } };
  const p = computePreview(boardAsCanvas({ v: 2, pages: [{ id: "p1" }], items, order: Object.keys(items) }));
  const kinds = p.boxes.map((b) => b.kind);
  assert.deepEqual(kinds, ["rect", "rect", "rect", "line", "line", "sticker", "rect"]);
  // Out of a's right side, down the middle, into b's left side: 500 wide and high.
  assert.equal(p.boxes[3].d, "M0.2 0.1 L0.4 0.1 L0.4 0.5 L0.6 0.5");
  assert.deepEqual([p.boxes[4].d, p.boxes[4].x, p.boxes[4].y, p.boxes[4].x2, p.boxes[4].y2], [undefined, 0.1, 0.2, 0.4, 0.8]);
  assert.deepEqual(p.boxes[5], { kind: "sticker", x: 0.68, y: 0.04, w: 0.08, h: 0.08, name: "heart" });
});

test("a page drawn all over keeps a small card, and odd colours don't break it", () => {
  const items = {};
  for (let i = 0; i < 300; i++) items["s" + i] = { kind: "stroke", page: "p1", x: i, y: i, w: 100, h: 100, d: "M0 0 " + Array.from({ length: 100 }, (_, j) => `L${j} ${j}`).join(" "), color: i ? "blue" : "constructor" };
  const p = computePreview(boardAsCanvas({ v: 2, pages: [{ id: "p1" }], items, order: Object.keys(items) }));
  const points = p.boxes.reduce((n, b) => n + b.d.split(" L").length, 0);
  assert.ok(points <= 2400 + 300, `about 2400 points in all, not ${points}`);
  assert.ok(JSON.stringify(p).length < 60000, "the card stays small");
  const d = computePreview({ pages: [{ id: "p" }], notes: { n: { kind: "pen", x: 0, y: 0, w: 5, h: 5, d: "M0 0 L5 5", css: { stroke: 42 } } } });
  assert.equal(d.boxes[0].fill, undefined, "a colour that isn't text is left out");
});

test("an artifact.json a power cut left blank, half or gone breaks nothing: the render is listed under its name, and half a one is set aside, never written over", (t) => {
  const { store } = setup(t);
  for (const type of ["design", "doc", "slides", "sheet", "whiteboard", "data", "design-system", "code", "motion"]) {
    const a = store.create({ type, title: "Mine" }), dir = path.join(store.artifactsDir, a.id), file = path.join(dir, "artifact.json"), half = "{ \"title\": \"Mi";
    store.update(a.id, { title: "My plan", pinned: true, folder: "f1" });
    for (const cut of ["", "\0\0\0\0", half, null]) {
      if (cut == null) fs.unlinkSync(file); else fs.writeFileSync(file, cut);
      const back = store.list().find((x) => x.id === a.id);
      assert.deepEqual([back?.type, back?.title, back?.pinned, back?.folder], [type, "My plan", true, "f1"], `${type} ${JSON.stringify(cut)}`);
      assert.ok(Date.parse(back.updatedAt));
      // in the trash and back as well
      const gone = store.remove(a.id);
      assert.equal(store.listTrash().find((x) => x.id === a.id)?.title, "My plan");
      store.restore(gone.trashId);
      store.touch(a.id);
      assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).title, "My plan");
    }
    const aside = fs.readdirSync(dir).filter((f) => f.startsWith(".artifact.json.unreadable-"));
    assert.deepEqual(aside.map((f) => fs.readFileSync(path.join(dir, f), "utf8")), [half]);
    // one made before there was a copy beside it: the files say what it is
    fs.unlinkSync(path.join(dir, ".artifact.json"));
    fs.writeFileSync(file, half);
    assert.equal(store.get(a.id).type, type);
    if (["doc", "data", "design-system"].includes(type)) assert.equal(store.get(a.id).title, "Mine", "the name its own files hold");
  }
  assert.equal(store.list().filter((a) => !a.readOnly).length, 9);
});

test("a folder of a render's files put there by hand is in the list, and can be named", (t) => {
  const { store } = setup(t);
  const dir = path.join(store.artifactsDir, "by-hand");
  fs.mkdirSync(path.join(dir, "project"), { recursive: true });
  fs.writeFileSync(path.join(dir, "project", "canvas.json"), JSON.stringify({ title: "Found", pages: [{ id: "p1", name: "One" }], boards: {} }));
  fs.mkdirSync(path.join(store.artifactsDir, "nothing-in-it"));
  assert.deepEqual(store.list().filter((a) => !a.readOnly).map((a) => [a.id, a.type, a.title]), [["by-hand", "design", "Found"]]);
  store.update("by-hand", { title: "Named" });
  assert.equal(store.get("by-hand").title, "Named");
});

test("what a render holds can be anything, and it is listed all the same, its card empty", (t) => {
  const { store } = setup(t), quiet = console.error;
  console.error = () => {};
  t.after(() => { console.error = quiet; });
  const a = store.create({ type: "design", title: "Mine" }), b = store.create({ type: "whiteboard", title: "Board" });
  const file = { [a.id]: "project/canvas.json", [b.id]: "whiteboard.json" };
  for (const text of ["null", "7", "{\"boards\": {\"a.dc.html\": null}, \"notes\": 3, \"pages\": null}", "{\"items\": {\"x\": null}, \"pages\": 1}"]) {
    for (const id in file) fs.writeFileSync(path.join(store.artifactsDir, id, file[id]), text);
    assert.deepEqual(store.list().filter((x) => !x.readOnly).map((x) => x.title).sort(), ["Board", "Mine"], text);
  }
  // a list of versions with something in it that is none
  const index = path.join(store.artifactsDir, a.id, "index.json");
  fs.writeFileSync(index, JSON.stringify([null, 1, "x", { id: "v1", at: "2026-01-01T00:00:00.000Z" }]));
  assert.deepEqual(readVersionIndex(index, store.artifactsDir).map((v) => v.id), ["v1"]);
});

test("files a newer version wrote, or with no version number: what is in them stays, also what nothing here knows", (t) => {
  const d = tempDirs();
  t.after(() => d.cleanup());
  const store = openStore({ dataDir: d.dataDir, canvasesDir: d.canvasesDir });
  for (const v of [3, "2", undefined]) {
    const { id } = store.create({ type: "whiteboard" }), file = path.join(store.rootOf(id), "whiteboard.json");
    fs.writeFileSync(file, JSON.stringify({ v, pages: [{ id: "p1", name: "One" }], items: { a: { kind: "sticky", text: "Mine", x: 1, y: 1, w: 9, h: 9, later: 1 } }, order: ["a"] }));
    store.boardOps(id, [{ op: "item.add", id: "b", item: { kind: "sticky", text: "New", x: 1, y: 1, w: 9, h: 9 } }]);
    const is = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.deepEqual([Object.keys(is.items), is.items.a?.later, is.v], [["a", "b"], 1, v === 3 ? 3 : 2], `v ${v}`);
  }
  const { id } = store.create({ type: "slides" }), file = path.join(store.rootOf(id), "project", "deck.json");
  store.deckOps(id, [{ op: "slide.add", html: "<h1>A</h1>" }]);
  const was = JSON.parse(fs.readFileSync(file, "utf8"));
  was.slides[0].timing = 5; was.slides[0].transition = "odd";
  fs.writeFileSync(file, JSON.stringify({ ...was, v: 9 }));
  store.deckOps(id, [{ op: "slide.add", html: "<h1>B</h1>" }]);
  const is = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual([is.slides[0].timing, is.slides[0].transition, is.slides.length], [5, undefined, was.slides.length + 1]);
});

test("a whiteboard's card says how many lines of words each sticky and box has, so a brainstorm doesn't look empty", () => {
  const note = (x, text) => ({ kind: "sticky", page: "p1", x, y: 0, w: 180, h: 180, text, fill: "purple" });
  const items = { a: note(0, "Dawn patrol buddy finder"), b: note(200, "Showers"), c: note(400, ""), d: note(600, "One\nTwo\nThree\nFour\nFive\nSix\nSeven"),
    s: { kind: "shape", page: "p1", shape: "rect", x: 0, y: 300, w: 460, h: 120, text: "Summary: buddies first" } };
  const p = computePreview(boardAsCanvas({ v: 2, pages: [{ id: "p1" }], items, order: Object.keys(items) }));
  assert.deepEqual(p.boxes.map((b) => b.lines), [2, 1, undefined, 5, 1]);
});
