// What takes the room, and giving back only what nobody's work is in (lib/room.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { openRoom } from "../lib/room.mjs";
import { ROOT, startServer } from "./helpers.mjs";

const DAY = 86400000;
async function setup(t) {
  const s = await startServer({ watch: false, browser: null });
  t.after(() => s.stop());
  const ok = async (method, u, body) => { const raw = Buffer.isBuffer(body), r = await fetch(s.url + u, { method, headers: body && !raw ? { "content-type": "application/json" } : {}, body: raw || body == null ? body : JSON.stringify(body) }); const j = await r.json(); assert.ok(r.status < 300, `${method} ${u} ${JSON.stringify(j)}`); return j; };
  const make = async (type) => (await ok("POST", "/api/artifacts", { type, title: `My ${type}` })).id;
  const pic = (id, name, text = "picture ".repeat(500)) => ok("PUT", `/api/artifacts/${id}/files/assets/${name}`, Buffer.from(text));
  const there = (id) => fs.readdirSync(path.join(s.dataDir, "artifacts", id, "assets")).sort();
  return { ...s, ok, make, pic, there, room: openRoom({ store: s.app.store, dataDir: s.dataDir }) };
}

test("pictures nobody names go; one named now, in a version, in a comment, from another render or in the trash stays, and so does one put there today", async (t) => {
  const w = await setup(t), later = { now: Date.now() + 2 * DAY };
  const board = await w.make("whiteboard"), doc = await w.make("doc"), other = await w.make("design"), binned = await w.make("design");
  const h = (c) => c.repeat(32);
  for (const n of ["shown.png", "before.png", "said.png", "lost.png", "with space.png", "app.js", `${h("a")}.png`, `${h("b")}.png`]) await w.pic(board, encodeURIComponent(n));
  const item = (src) => w.ok("POST", `/api/artifacts/${board}/board/ops`, { ops: [{ op: "item.add", id: "p", item: { kind: "image", src, x: 0, y: 0, w: 1, h: 1 } }] });
  await item("assets/shown.png");
  await w.pic(doc, "old.png"); await w.pic(doc, "new.png");
  await w.ok("PUT", `/api/artifacts/${doc}/doc/tabs/t1`, { markdown: "![](assets/old.png)" });
  const v = path.join(w.dataDir, "artifacts", doc, "doc", ".history", "index.json"), ix = JSON.parse(fs.readFileSync(v));      // a version of its own
  ix[0].startedAt = ix[0].at = new Date(Date.now() - DAY).toISOString(); fs.writeFileSync(v, JSON.stringify(ix));
  await w.ok("PUT", `/api/artifacts/${doc}/doc/tabs/t1`, { markdown: "![](assets/new.png) and a word about before.png, with%20space.png" });
  await w.ok("POST", `/api/artifacts/${board}/comments`, { text: "put said.png back" });
  const onBoard = (id, html) => w.ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 9, h: 9 }, html }] });
  await onBoard(other, `<img src="/_blob/${h("a")}">`); await onBoard(binned, `<img src="/_blob/${h("b")}">`);
  await w.ok("DELETE", `/api/artifacts/${binned}`);
  assert.equal((await w.room.free("pictures")).n, 0, "all put there today");
  const size = fs.statSync(path.join(w.dataDir, "artifacts", board, "assets", "lost.png")).size;
  assert.equal((await w.room.look(later)).parts.find((p) => p.what === "pictures").free, size);
  assert.deepEqual(await w.room.free("pictures", later), { what: "pictures", n: 1, bytes: size });
  assert.deepEqual(w.there(board), ["shown.png", "before.png", "said.png", "with space.png", "app.js", `${h("a")}.png`, `${h("b")}.png`].sort());
  assert.deepEqual(w.there(doc), ["new.png", "old.png"]);
});

test("the trash gives back what is older than asked for, card pictures all go, and it all adds up", async (t) => {
  const w = await setup(t), a = await w.make("doc"), b = await w.make("design"), thumbs = path.join(w.dataDir, "cache", "thumbs");
  await w.pic(b, "x.png");
  await w.ok("PUT", `/api/artifacts/${a}/doc/tabs/t1`, { markdown: "Words." });
  await w.ok("DELETE", `/api/artifacts/${a}`);
  fs.mkdirSync(path.join(thumbs, ".profiles", "w0-x"), { recursive: true });
  fs.writeFileSync(path.join(thumbs, ".profiles", "w0-x", "Lock"), "x");
  fs.writeFileSync(path.join(thumbs, `${"a".repeat(16)}-10x10.jpg`), "12345");
  const r = await w.ok("GET", "/api/room"), part = (n) => r.parts.find((p) => p.what === n);
  assert.deepEqual(r.renders.map((x) => [x.id, x.title]), [[b, "My design"]]);
  assert.equal(r.total, r.parts.reduce((n, p) => n + p.bytes, 0));
  assert.ok(part("trash").n === 1 && part("trash").free === 0 && part("pictures").bytes > 1000 && r.disk.free > 0);
  assert.equal((await w.ok("POST", "/api/room", { free: "trash" })).n, 0);
  assert.equal((await w.ok("GET", "/api/trash")).length, 1);
  assert.equal((await w.room.free("trash", { now: Date.now() + 31 * DAY })).n, 1);
  assert.equal((await w.ok("GET", "/api/trash")).length, 0);
  const said = await new Promise((done, no) => execFile(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), "room", "--free", "cards"], { env: { ...process.env, OPENRENDER_URL: w.url } }, (e, out) => (e ? no(e) : done(out))));
  assert.match(said, /freed: 1 card picture$/m);
  assert.deepEqual(fs.readdirSync(thumbs), [".profiles"], "a browser at work keeps its folder");
  assert.equal((await fetch(w.url + "/api/room", { method: "POST", headers: { "content-type": "application/json" }, body: "{\"free\": \"renders\"}" })).status, 400);
});
