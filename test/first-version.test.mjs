// A render made before versions were kept (or copied in by hand) has none. Its first change must not write over the only
// copy of what it was: that becomes its first version.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";

let S;
before(async () => { S = await startServer({ watch: false }); });
after(async () => { await S?.stop(); });

async function ok(method, p, body) {
  const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  const text = await res.text();
  assert.ok(res.status < 300, `${method} ${p}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
const OLD = "2026-01-05T10:00:00.000Z", THEN = "2026-01-06T11:00:00.000Z";
const put = (id, rel, data) => { const f = path.join(S.dataDir, "artifacts", id, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n"); };
const read = (id, rel) => fs.readFileSync(path.join(S.dataDir, "artifacts", id, rel), "utf8");
const meta = (id, type, more = {}) => put(id, "artifact.json", { id, type, title: "Teapots", createdAt: OLD, updatedAt: THEN, openedAt: null, pinned: false, ...more });
const BOARD = "<!doctype html><script src=\"./support.js\"></script><x-dc>Blue teapot</x-dc>";

const KINDS = {
  design: {
    files: { "project/canvas.json": { title: "Teapots", v: 1, pages: [{ id: "p1", name: "Page 1" }], launch: { page: "p1" }, boards: { "a.dc.html": { page: "p1", x: 0, y: 0, w: 390, h: 844 } }, order: ["a.dc.html"], notes: {}, noteOrder: [] }, "project/a.dc.html": BOARD },
    change: (id, q) => ok("POST", `${q}/canvas/ops`, { ops: [{ op: "board.remove", file: "a.dc.html" }], as: "agent", name: "Helper" }),
  },
  whiteboard: {
    files: { "whiteboard.json": { v: 2, pages: [{ id: "p1", name: "Page 1" }], items: { s1: { kind: "sticky", x: 0, y: 0, w: 200, h: 200, text: "Blue teapot" } }, order: ["s1"] } },
    change: (id, q) => ok("POST", `${q}/board/ops`, { ops: [{ op: "item.remove", id: "s1" }] }),
  },
  slides: {
    files: { "project/deck.json": { v: 1, size: "16:9", background: "#ffffff", sections: [], slides: [{ id: "s1", file: "s1.html", notes: "Pour slowly" }] }, "project/s1.html": "<!doctype html><x-dc>Blue teapot</x-dc>" },
    change: (id, q) => ok("POST", `${q}/deck/ops`, { ops: [{ op: "slide.html", slide: "s1", html: "<!doctype html><x-dc>Red</x-dc>" }, { op: "slide.update", slide: "s1", notes: "" }] }),
  },
  doc: {
    files: { "doc.json": { v: 1, title: "Teapots", tabs: [{ id: "t1", title: "Tab 1" }, { id: "t2", title: "Lids" }] }, "doc/t1.md": "Blue teapot\n", "doc/t2.md": "A lid\n" },
    change: (id, q) => ok("PUT", `${q}/doc/tabs/t1`, { markdown: "Red\n", as: "agent", name: "Helper" }),
  },
  sheet: {
    files: { "project/sheet.json": { v: 1, sheets: [{ id: "s1", name: "Teapots" }], locale: "en-US", timeZone: null, names: {} }, "project/sheets/s1.json": { cells: { A1: { v: "Blue teapot" } } } },
    change: (id, q) => ok("POST", `${q}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Red"]] }] }),
  },
};

for (const [type, k] of Object.entries(KINDS)) {
  test(`a ${type} with no version yet: its first change keeps it as it was, and restore brings every file back`, async () => {
    const id = `old-${type}`, q = `/api/artifacts/${id}`;
    meta(id, type);
    for (const [rel, data] of Object.entries(k.files)) put(id, rel, data);
    const was = Object.fromEntries(Object.keys(k.files).map((rel) => [rel, read(id, rel)]));
    assert.equal((await ok("GET", `${q}/versions`)).length, 0);
    await k.change(id, q);
    const list = await ok("GET", `${q}/versions`);
    assert.equal(list.length, 2);
    assert.equal(list[1].at, THEN, "of the time it was last changed");
    assert.equal(list[1].author.name, "Earlier edits");
    // More edits go on in their own version, never in that one.
    await k.change(id, q).catch(() => {});
    assert.equal((await ok("GET", `${q}/versions`)).length, 2);
    await ok("POST", `${q}/versions/${list[1].id}/restore`, {});
    for (const [rel, data] of Object.entries(was)) {
      const main = (d) => d.slides || d.boards || d.items || d.tabs || d.cells || d.sheets;
      if (rel.endsWith(".json")) assert.deepEqual(main(JSON.parse(read(id, rel))), main(JSON.parse(data)), rel);
      else assert.equal(read(id, rel), data, rel);
    }
  });
}

test("renamed a moment before its first change, it is kept all the same", async () => {
  const id = "old-renamed", q = `/api/artifacts/${id}`;
  meta(id, "doc");
  for (const [rel, data] of Object.entries(KINDS.doc.files)) put(id, rel, data);
  await ok("PATCH", q, { title: "Teapots and lids" });
  await KINDS.doc.change(id, q);
  const list = await ok("GET", `${q}/versions`);
  assert.equal(list.length, 2);
  assert.equal((await ok("GET", `${q}/versions/${list[1].id}`)).md.t1, "Blue teapot\n");
});

test("a new one nobody wrote in has nothing to keep: its first edit is its first version", async () => {
  for (const type of ["design", "whiteboard", "doc", "sheet"]) {
    const id = `new-${type}`, q = `/api/artifacts/${id}`;
    meta(id, type, { updatedAt: OLD });
    for (const [rel, data] of Object.entries(KINDS[type].files)) put(id, rel, data);
    await KINDS[type].change(id, q);
    assert.equal((await ok("GET", `${q}/versions`)).length, 1, type);
  }
});

test("a slide written with its notes in an <aside>, before asides were notes: its words are in the notes, not lost, once", async () => {
  const id = "old-asides", q = `/api/artifacts/${id}`;
  meta(id, "slides");
  const html = (x) => `<!doctype html><html><body class="slide"><x-dc><h2>Teapots</h2>${x}</x-dc></body></html>`;
  put(id, "project/deck.json", { v: 1, size: "16:9", background: "#ffffff", sections: [], slides: [{ id: "a", file: "a.html", notes: "" }, { id: "b", file: "b.html", notes: "Smile" }, { id: "c", file: "c.html", notes: "" }] });
  put(id, "project/a.html", html("<aside>Warm the pot first</aside>"));
  put(id, "project/b.html", html('<aside style="color:red">Pour <b>slowly</b></aside>'));
  put(id, "project/c.html", html('<aside class="box">A sidebar</aside>'));
  const notes = async () => (await ok("GET", `${q}/deck`)).deck.slides.map((s) => s.notes);
  assert.deepEqual(await notes(), ["Warm the pot first", "Smile\n\nPour slowly", ""]);
  // Another edit writes them down, and doesn't say them twice.
  await ok("POST", `${q}/deck/ops`, { ops: [{ op: "slide.update", slide: "c", notes: "Last" }] });
  assert.deepEqual(await notes(), ["Warm the pot first", "Smile\n\nPour slowly", "Last"]);
  assert.match(read(id, "project/c.html"), /A sidebar/);
  // Notes the person clears stay cleared.
  await ok("POST", `${q}/deck/ops`, { ops: [{ op: "slide.update", slide: "a", notes: "" }] });
  assert.deepEqual(await notes(), ["", "Smile\n\nPour slowly", "Last"]);
  // A slide written over keeps the notes it had.
  await ok("POST", `${q}/deck/ops`, { ops: [{ op: "slide.html", slide: "b", html: html("") }] });
  assert.deepEqual(await notes(), ["", "Smile\n\nPour slowly", "Last"]);
});
