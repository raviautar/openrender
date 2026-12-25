// A whiteboard out as a file: a page, or only the things picked on it, as an .svg that stands alone (shapes as shapes,
// words as words at the size they have on the board, tables and stickers too, its pictures inside), made without a
// browser, so the hosted site has it as well; and what the picked things take along. The PDF and the pictures need Chrome:
// test/board-export-browser.test.mjs.

import test from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";
import { pickedOn, boardExtent } from "../lib/export.mjs";
import { exportUrl } from "../mcp/file-tools.mjs";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const OPS = [
  { op: "item.add", id: "sec", item: { kind: "section", x: 0, y: 0, w: 500, h: 300, title: "This week" } },
  { op: "item.add", id: "a", item: { kind: "sticky", x: 20, y: 40, w: 160, h: 160, text: "Order seeds & soil", parent: "sec" } },
  { op: "item.add", id: "b", item: { kind: "shape", shape: "diamond", x: 260, y: 40, w: 200, h: 140, text: "Enough beds?", textSize: 20, parent: "sec" } },
  { op: "item.add", id: "c", item: { kind: "connector", from: { item: "a" }, to: { item: "b" }, label: "then" } },
  { op: "item.add", id: "t", item: { kind: "table", x: 600, y: 0, w: 300, h: 108, rows: [["Bed", "Crop"], ["North", "Beans"], ["South", "Kale"]] } },
  { op: "item.add", id: "s", item: { kind: "sticker", name: "heart", x: 620, y: 200, size: 48 } },
  { op: "item.add", id: "far", item: { kind: "text", x: 2000, y: 1500, text: "Later" } },
];
const words = (svg) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
const size = (svg) => /^<svg [^>]*width="(\d+)" height="(\d+)"/.exec(svg).slice(1).map(Number);

test("a page of a board as an .svg: everything on it, words at their own size, its picture inside", async (t) => {
  const s = await startServer({ watch: false, browser: null });
  t.after(() => s.stop());
  const call = async (method, p, body, type = "application/json") => { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type }, body: body == null ? undefined : type === "application/json" ? JSON.stringify(body) : body }); return { status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) }; };
  const id = JSON.parse((await call("POST", "/api/artifacts", { type: "whiteboard", title: "Garden" })).buf).id, at = `/api/artifacts/${id}`;
  const src = "assets/0123456789abcdef0123456789abcdef.png";                     // named by its bytes, as the page does
  assert.equal((await call("PUT", `${at}/files/${src}`, PNG, "application/octet-stream")).status, 200);
  const put = await call("POST", `${at}/board/ops`, { ops: [...OPS, { op: "item.add", id: "p", item: { kind: "image", src, x: 700, y: 200, w: 80, h: 80 } }] });
  assert.equal(put.status, 200, String(put.buf));

  let r = await call("GET", `${at}/export?format=svg`);
  assert.equal(r.status, 200, String(r.buf));
  assert.equal(r.headers.get("content-type").split(";")[0], "image/svg+xml");
  assert.match(decodeURIComponent(r.headers.get("content-disposition")), /Garden - .*\.svg/);
  let svg = String(r.buf);
  for (const w of ["This week", "Order seeds &amp; soil", "Enough beds?".split(" ")[0], "then", "Bed", "Beans", "Kale", "Later"]) assert.ok(words(svg).join(" ").includes(w), `${w} in ${words(svg).join(" | ")}`);
  assert.match(svg, /<text [^>]*font-size="20"[^>]*>Enough/, "words keep the board's size");
  assert.match(svg, /href="data:image\/png;base64,/, "its picture is inside: nothing is fetched");
  assert.match(svg, /<svg x="620" y="200" width="48"/, "the sticker");
  assert.doesNotMatch(svg, /\/_blob\/|assets\//);
  assert.deepEqual(JSON.parse(decodeURIComponent(r.headers.get("x-openrender-left-out"))), []);

  // Only what is picked: a section takes what it holds, and the arrow between two picked things comes along.
  r = await call("POST", `${at}/export`, { format: "svg", items: ["sec"] });
  svg = String(r.buf);
  assert.match(decodeURIComponent(r.headers.get("content-disposition")), /\(part\)\.svg/);
  assert.deepEqual([/Order seeds/, /Enough/, /then/].map((x) => x.test(svg)), [true, true, true]);
  assert.doesNotMatch(svg, /Kale|Later/);
  const [w, h] = size(svg);
  assert.ok(w < 600 && h < 400, `${w} × ${h}: as big as the picked things`);
  assert.match(String((await call("GET", `${at}/export?format=svg&items=t`)).buf), /Kale/);
  r = await call("POST", `${at}/export`, { format: "svg", items: ["gone"] });
  assert.equal(r.status, 404);
  assert.match(String(r.buf), /isn't on the board any more/);
  r = await call("GET", `${at}/export?format=docx`);
  assert.equal(r.status, 400);
  assert.match(String(r.buf), /a whiteboard is saved as png, svg, pdf, not docx/);
});

test("what the picked things take along, and the room they need", () => {
  const b = { v: 1, pages: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }], order: [], items: Object.fromEntries(OPS.map((o) => [o.id, { ...o.item, page: "p1" }])) };
  b.items.other = { kind: "text", x: 0, y: 0, text: "x", page: "p2" };
  b.order = Object.keys(b.items);
  assert.deepEqual(pickedOn(b, ["a", "b"]).sort(), ["a", "b", "c"]);
  assert.deepEqual(pickedOn(b, "a"), ["a"]);
  assert.deepEqual(pickedOn(b, ["a", "other"]), ["a"], "one page's");
  const e = boardExtent(b, "p1", ["a", "b", "c"]);
  assert.deepEqual([e.x, e.w], [20, 440]);
  const s = boardExtent(b, "p1", ["sec"]);
  assert.deepEqual([s.y, s.h], [-40, 340], "room for the section's title");
});

test("the hosted site makes the .svg too, and only for the board's own person", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), host = w.host();
  const id = (await ann.call("POST", "/api/artifacts", { type: "whiteboard", title: "Garden" }, host)).body.id;
  assert.equal((await ann.call("POST", `/api/artifacts/${id}/board/ops`, { ops: OPS }, host)).status, 200);
  const r = await ann.call("GET", `/api/artifacts/${id}/export?format=svg`, null, w.newHost());
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(String(r.text ?? r.body), /Enough/);
  assert.notEqual((await bob.call("GET", `/api/artifacts/${id}/export?format=svg`, null, host)).status, 200);
  // and at once, where the site's browser is still being fetched: it needs none
  const late = w.newHost({ browser: { path: "/nowhere", ready: () => new Promise(() => {}) } });
  let timer; const got = await Promise.race([ann.call("GET", `/api/artifacts/${id}/export?format=svg`, null, late), new Promise((ok) => { timer = setTimeout(() => ok(null), 8000); })]);
  clearTimeout(timer);
  assert.equal(got?.status, 200, "it waited for a browser");
});

test("an agent: svg and pdf of a whiteboard, page with a picture of one", async () => {
  const a = { id: "x", type: "whiteboard", title: "Garden" };
  assert.equal(exportUrl(a, {}).url, "/api/artifacts/x/export?");
  assert.equal(exportUrl(a, { format: "svg", page: "p2" }).url, "/api/artifacts/x/export?format=svg&page=p2");
  assert.equal(exportUrl(a, { format: "pdf" }).url, "/api/artifacts/x/export?format=pdf");
  assert.match(exportUrl(a, { format: "pdf", page: "p2" }).aside.join(), /page goes with png, svg, not pdf/);
  assert.throws(() => exportUrl(a, { format: "docx" }), /a whiteboard exports as png, svg, pdf, not docx/);
});
