// Pictures in a design (viewer/pictures.js, the image note): what is taken, where it goes, and that it can be undone.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { writePng } from "../lib/png.mjs";
import { applyOps, invertOps } from "../viewer/canvas-ops.js";
import { applyEdits } from "../viewer/board-source.js";

// Enough of a browser for the module: its document, and a picture that says its size.
const { document } = makeWindow();
const heard = new Map();
document.addEventListener = (t, fn) => heard.set(t, fn);
Object.assign(globalThis, { document, matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, location: { pathname: "/a/x", search: "", hash: "" } });
globalThis.window ||= globalThis;
globalThis.addEventListener ||= () => {};
globalThis.Image = class { set src(v) { setTimeout(() => (this.naturalWidth = 1000, this.naturalHeight = 500, globalThis.broken ? this.onerror() : this.onload())); } };
URL.createObjectURL = () => "blob:x"; URL.revokeObjectURL = () => {};
const P = await import("../viewer/pictures.js");
after(() => { setTimeout(() => process.exit(), 50); });      // (the page's own clocks: a toast's two minutes)

const bytes = (s) => new Uint8Array(Buffer.from(s, "latin1"));
const PNG = writePng(Buffer.alloc(16, 255), 2, 2);

test("what a file is comes from its first bytes", () => {
  const t = { png: PNG, jpg: bytes("\xff\xd8\xff\xe0"), gif: bytes("GIF89a"), webp: bytes("RIFF....WEBPVP8 "), avif: bytes("....ftypavif"), svg: bytes('\ufeff'.slice(1) + '<?xml version="1.0"?>\n<!-- made by x -->\n<svg xmlns="a">') };
  for (const [k, v] of Object.entries(t)) assert.equal(P.pictureType(v), k);
  for (const no of ["<html><svg>", "%PDF-1.4", "MZ", "....ftypheic", ""]) assert.equal(P.pictureType(bytes(no)), null, no);
});

test("the words for a picture come from a name a person gave it", () => {
  const t = { "Team at the beach.jpg": "Team at the beach", "oak_board-2.png": "oak board 2", "IMG_2031.HEIC": "", "Screenshot 2026-12-19 at 10.11.12.png": "", "image.png": "", "3f2a9c0d11e84b7799aa3f2a9c0d11e8.png": "", "1234.png": "", "مطبخ.png": "مطبخ" };
  for (const [k, v] of Object.entries(t)) assert.equal(P.altFrom(k), v, k);
});

test("a paste is of a picture only when the words beside it aren't what was copied", () => {
  const f = { type: "image/png" }, data = (html, plain, files = [f]) => ({ files, getData: (t) => (t === "text/html" ? html : plain) });
  assert.equal(P.pastedPictures(data("", "")).length, 1);
  assert.equal(P.pastedPictures(data('<meta charset="utf-8"><img src="https://x.example/a.png">', "")).length, 1);
  assert.equal(P.pastedPictures(data("<table><tr><td>1</td></tr></table>", "1")).length, 0);
  assert.equal(P.pastedPictures(data("", "hello")).length, 0);
  assert.equal(P.pastedPictures(data("", "", [{ type: "text/plain" }])).length, 0);
});

test("dropped on an artboard it goes inside it (and what else was selected is let go), beside them onto the design; each is one step to undo", async () => {
  const s = await startServer({ watch: false, browser: null });
  try {
    const call = async (m, p, b) => (await fetch(s.url + p, { method: m, headers: { "content-type": "application/json" }, body: b && JSON.stringify(b) })).json();
    const a = await call("POST", "/api/artifacts", { type: "design", title: "T" });
    const canvas = { pages: [{ id: "p1", name: "P" }], boards: { "A.dc.html": { page: "p1", x: 0, y: 0, w: 400, h: 800, title: "A" } }, order: ["A.dc.html"], notes: {}, noteOrder: [] };
    let text = '<!doctype html>\n<html><head><script src="./support.js"></script></head><body><x-dc><p>Hi</p></x-dc></body></html>';
    const was = text, commits = [], edits = [];
    const stage = document.createElement("div");
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800 });
    const D = { id: a.id, stage, z: 1, pageId: "p1", canvas, readOnly: false, toWorld: (x, y) => ({ x, y }), toScreen: (x, y) => ({ x, y }), undo() {},
      E: { selection: () => D.sel, select: (k) => { D.sel = k; } }, sel: ["n:other"], commit: async (ops, o) => { commits.push([ops, o.label]); },
      inside: { active: false, commitEdits: async (file, build, label) => { const r = build(text); text = applyEdits(text, r.edits).text; edits.push([file, label]); return r; } } };
    const real = globalThis.fetch;
    globalThis.fetch = (u, o) => real(String(u).startsWith("/") ? s.url + u : u, o);
    try {
      const pics = P.initPictures(D, { boardAt: (w) => (w.x < 400 ? "A.dc.html" : null), select: (k) => { D.selected = k; } });
      const file = (name, buf = PNG) => new File([buf], name, { type: "image/png" });
      await pics.add([file('A "good" <cat>.png')], { x: 390, y: 400 });
      assert.deepEqual(edits, [["A.dc.html", "Add picture"]]);
      assert.deepEqual(D.sel, ["b:A.dc.html"], "a picture selected elsewhere on the design is let go: Delete is about the new one");
      const m = /<img src="\.\.\/(assets\/[0-9a-f]{32}\.png)" alt="([^"]*)" style="position: absolute; left: (\d+)px; top: (\d+)px; width: 320px; height: 160px/.exec(text);
      assert.ok(m, text);
      assert.equal(m[2], "A &quot;good&quot; &lt;cat>");
      assert.equal(Number(m[3]), 80, "kept inside the artboard");
      assert.ok(text.includes("<p>Hi</p>") && text !== was);
      assert.equal((await real(`${s.url}/a/${a.id}/files/${m[1]}`)).status, 200);
      // The same picture named by a board of another design is found by its hash.
      const b = await call("POST", "/api/artifacts", { type: "design", title: "U" });
      assert.equal((await real(`${s.url}/a/${b.id}/files/${m[1]}`)).status, 200);
      assert.equal((await real(`${s.url}/a/${b.id}/files/assets/nope.png`)).status, 404);

      await pics.add([file("one.png"), file("two.png")], { x: 700, y: 300 });
      const [ops, label] = commits[0];
      assert.equal(label, "Add 2 pictures");
      assert.equal(D.selected.length, 2);
      const next = applyOps(canvas, ops).canvas;
      assert.deepEqual(Object.values(next.notes).map((n) => [n.kind, n.w, n.h, n.y]), [["image", 600, 300, 150], ["image", 600, 300, 150]]);
      assert.deepEqual({ ...applyOps(next, invertOps(canvas, ops)).canvas.notes }, {});

      // From the button with nothing selected: into the only artboard in view (as on a phone); with two, on the design.
      D.sel = [];
      const only = [{ file: "A.dc.html", b: canvas.boards["A.dc.html"] }], ins = edits.length;
      D.S = { boardsOnPage: only };
      await pics.add([file("three.png")]);
      assert.equal(edits.length, ins + 1, "it went into the artboard");
      D.S.boardsOnPage = [...only, { file: "B.dc.html", b: { x: 500, y: 0, w: 400, h: 800 } }];
      await pics.add([file("four.png")]);
      assert.equal(edits.length, ins + 1);
      assert.equal(commits.pop()[1], "Add picture", "on the design, beside them");

      globalThis.broken = true;
      await pics.add([file("notes.txt", Buffer.from("hello"))], { x: 700, y: 300 });
      assert.equal(commits.length, 1, "what isn't a picture adds nothing");
      D.readOnly = true; globalThis.broken = false;
      await pics.add([file("x.png")]);
      assert.equal(commits.length, 1);
    } finally { globalThis.fetch = real; }
  } finally { await s.stop(); }
});

test("image notes: checked, undone, drawn from the design's own assets only", () => {
  const c = { pages: [{ id: "p", name: "P" }], boards: {}, order: [], notes: {}, noteOrder: [] };
  const add = (note) => applyOps(c, [{ op: "note.add", id: "i", note: { kind: "image", x: 0, y: 0, w: 10, h: 10, src: "assets/a.png", ...note } }]);
  const made = add({ alt: "A cat" }).canvas;
  assert.equal(made.notes.i.src, "assets/a.png");
  for (const bad of [{ src: "https://x.example/a.png" }, { src: "../canvas.json" }, { src: "assets/../project/canvas.json" }, { src: "javascript:alert(1)" }, { w: 0 }, { src: null }, { alt: 4 }]) assert.throws(() => add(bad), JSON.stringify(bad));
  const set = [{ op: "note.update", id: "i", set: { src: "assets/b.png" } }];
  const back = invertOps(made, set);
  assert.equal(applyOps(applyOps(made, set).canvas, back).canvas.notes.i.src, "assets/a.png");
});

test("Replace picture changes the one that was selected when it was chosen, also when another is by the time the file is in", async () => {
  const real = globalThis.fetch, edits = [];
  let inFile = null;
  const box = { x: 0, y: 0, width: 800, height: 600, left: 0, top: 0, right: 800, bottom: 600 }, stage = Object.assign(document.createElement("div"), { getBoundingClientRect: () => box });
  const state = { file: "A.dc.html", src: [1, 0], info: { tag: "img" } };
  const D = { id: "x", readOnly: false, stage, canvas: { boards: { "A.dc.html": { x: 0, y: 0, w: 400, h: 400 } }, notes: {} }, inside: { active: true, state, commitEdits: async (file, build, label) => { edits.push([file, build().edits[0], build().select, label]); } } };
  globalThis.fetch = async (u, o) => (o?.method === "PUT" ? new Promise((r) => { inFile = () => r(Response.json({})); }) : Response.json({ hosted: false }));
  const make = document.createElement.bind(document);
  try {
    const pics = P.initPictures(D, { boardAt: () => null, select() {} });
    let input = null;
    document.createElement = (t) => { const e = make(t); if (t === "input") { input = e; e.click = () => {}; } return e; };
    pics.replaceSelected();
    document.createElement = make;
    input.files = [new File([PNG], "oats.png", { type: "image/png" })];
    input.dispatchEvent({ type: "change" });
    for (let i = 0; i < 200 && !inFile; i++) await new Promise((r) => setTimeout(r, 5));
    Object.assign(state, { file: "B.dc.html", src: [0, 2], info: { tag: "img" } });      // he goes to another one meanwhile
    inFile();
    for (let i = 0; i < 200 && !edits.length; i++) await new Promise((r) => setTimeout(r, 5));
    const [file, edit, select, label] = edits[0];
    assert.deepEqual([file, edit.path, label], ["A.dc.html", [1, 0], "Replace picture"]);
    assert.match(edit.attrs.src, /^\.\.\/assets\/[0-9a-f]{32}\.png$/);
    assert.equal(select, undefined, "what he went to stays selected");
  } finally { document.createElement = make; globalThis.fetch = real; }
});
