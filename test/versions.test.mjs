// Versions of designs, whiteboards and decks (lib/versions.mjs): a minute of edits per version naming everyone who
// wrote, files shared between versions, thinning on a faked clock, restore, the read-only files, and the one
// versions path for every type.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { thinVersions, VERSION_MS } from "../lib/versions.mjs";

let S;
let clock = Date.parse("2026-12-15T09:00:00Z");
const tick = (ms) => { clock += ms; };
before(async () => { S = await startServer({ watch: false, versionClock: () => clock }); });
after(async () => { await S?.stop(); });

async function call(method, p, body, headers = {}) {
  const res = await fetch(S.url + p, {
    method, headers: body == null ? headers : { "content-type": "application/json", ...headers },
    body: body == null ? undefined : typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}
const ok = async (...a) => { const r = await call(...a); assert.ok(r.status < 300, `${a[0]} ${a[1]}: ${r.status} ${r.text}`); return r.json; };
const AGENT = { as: "agent", name: "Helper" };
const make = async (type) => (await ok("POST", "/api/artifacts", { type })).id;
const vdir = (id) => path.join(S.dataDir, "artifacts", id, ".versions");
const blobs = (id) => { try { return fs.readdirSync(path.join(vdir(id), "blobs")).length; } catch { return 0; } };
const board = (html) => `<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc>${html}</x-dc></body></html>`;

test("thinVersions keeps the last day, then one an hour for a week, then one a day", () => {
  const t = Date.parse("2026-12-15T12:00:00Z");
  const at = (msAgo) => new Date(t - msAgo).toISOString();
  const H = 3600e3, D = 24 * H;
  const index = [];
  let n = 0;
  // ten days of a version every 20 minutes, oldest first
  for (let ms = 10 * D; ms >= 0; ms -= 20 * 60e3) index.push({ id: `v${n++}`, at: at(ms) });
  const kept = thinVersions(index, t);
  const ages = kept.map((v) => t - Date.parse(v.at));
  assert.equal(kept.at(-1).id, index.at(-1).id, "the newest stays");
  assert.equal(ages.filter((a) => a < D).length, index.filter((v) => t - Date.parse(v.at) < D).length, "all of the last day");
  const week = ages.filter((a) => a >= D && a < 7 * D);
  assert.equal(new Set(week.map((a) => Math.floor((t - a) / H))).size, week.length, "one an hour in the week");
  assert.ok(week.length >= 6 * 24 - 1 && week.length <= 6 * 24 + 1, `about 144 hourly versions, got ${week.length}`);
  const older = ages.filter((a) => a >= 7 * D);
  assert.equal(new Set(older.map((a) => Math.floor((t - a) / D))).size, older.length, "one a day after that");
  assert.ok(older.length >= 3 && older.length <= 4);
  for (let i = 1; i < kept.length; i++) assert.ok(Date.parse(kept[i].at) >= Date.parse(kept[i - 1].at), "oldest first");
});

test("a design: a minute of edits is one version naming both authors; files are shared; restore makes a new one", async () => {
  const id = await make("design");
  assert.deepEqual(await ok("GET", `/api/artifacts/${id}/versions`), [], "no versions before the first change");
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Home" }, html: board("<h1>Home one</h1>") }] });
  tick(10e3);
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ...AGENT, ops: [{ op: "board.add", file: "Detail.dc.html", entry: { x: 500, y: 0, w: 390, h: 844, title: "Detail" }, html: board("<h1>Detail</h1>") }] });
  let list = await ok("GET", `/api/artifacts/${id}/versions`);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].authors.map((a) => `${a.name}:${a.kind}`), ["You:person", "Helper:agent"]);
  assert.equal(list[0].current, true);
  const first = list[0].id;
  const blobsAfterFirst = blobs(id);
  assert.equal(blobsAfterFirst, 3, "canvas.json and two boards");

  // A minute later: a new version. Only the changed board and the canvas are stored again.
  tick(VERSION_MS + 1);
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ...AGENT, ops: [{ op: "board.html", file: "Home.dc.html", html: board("<h1>Home two</h1>") }] });
  assert.equal(blobs(id), blobsAfterFirst + 1, "Detail.dc.html and canvas.json are shared; only Home's new text is new");
  tick(VERSION_MS + 1);
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: "Third.dc.html", entry: { x: 1000, y: 0, w: 390, h: 844 }, html: board("<p>3</p>") }] });
  list = await ok("GET", `/api/artifacts/${id}/versions`);
  assert.equal(list.length, 3);
  assert.equal(list[1].authors[0].name, "Helper");

  // Nothing changed: no version.
  tick(VERSION_MS + 1);
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.update", file: "Home.dc.html", set: { x: 0 } }] });
  assert.equal((await ok("GET", `/api/artifacts/${id}/versions`)).length, 3);

  // The first version, as the page reads it, and its files.
  const v = await ok("GET", `/api/artifacts/${id}/versions/${first}`);
  assert.deepEqual(v.files.sort(), ["project/Detail.dc.html", "project/Home.dc.html", "project/canvas.json"]);
  assert.deepEqual(Object.keys(v.canvas.canvas.boards).sort(), ["Detail.dc.html", "Home.dc.html"]);
  const c = await ok("GET", `/api/artifacts/${id}/versions/${first}/canvas`);
  assert.deepEqual(Object.keys(c.canvas.boards).sort(), ["Detail.dc.html", "Home.dc.html"]);
  const old = await fetch(`${S.url}/a/${id}/v/${first}/files/project/Home.dc.html`);
  assert.equal(old.status, 200);
  assert.match(old.headers.get("content-type"), /text\/html/);
  assert.match(await old.text(), /Home one/);
  assert.match(await (await fetch(`${S.url}/a/${id}/v/${first}/files/project/support.js`)).text(), /oa-board/, "the shim, as for a live board");
  assert.equal((await fetch(`${S.url}/a/${id}/v/nope/files/project/Home.dc.html`)).status, 404);

  // Restore: the old files come back, the board added since goes, and that is a new version by whoever restored.
  tick(5e3);
  const r = await ok("POST", `/api/artifacts/${id}/versions/${first}/restore`, AGENT);
  assert.equal(r.restored, first);
  assert.ok(r.removed.includes("project/Third.dc.html"));
  const now = await ok("GET", `/api/artifacts/${id}/canvas`);
  assert.deepEqual(Object.keys(now.canvas.boards).sort(), ["Detail.dc.html", "Home.dc.html"]);
  assert.match(fs.readFileSync(path.join(S.dataDir, "artifacts", id, "project", "Home.dc.html"), "utf8"), /Home one/);
  assert.ok(!fs.existsSync(path.join(S.dataDir, "artifacts", id, "project", "Third.dc.html")));
  list = await ok("GET", `/api/artifacts/${id}/versions`);
  assert.equal(list.length, 4, "nothing is lost");
  assert.equal(list[0].restoredFrom, first);
  assert.equal(list[0].authors[0].name, "Helper");
  // The next edit after a restore is a version of its own.
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "note.add", note: { x: 0, y: 900, text: "after" } }] });
  assert.equal((await ok("GET", `/api/artifacts/${id}/versions`)).length, 5);
  // Restoring the current one changes nothing.
  const cur = (await ok("GET", `/api/artifacts/${id}/versions`))[0].id;
  assert.equal((await ok("POST", `/api/artifacts/${id}/versions/${cur}/restore`, {})).unchanged, true);
});

test("a design's version holds its tweaks and the assets its boards name; a file written through the API makes one too", async () => {
  const id = await make("design");
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  await ok("PUT", `/api/artifacts/${id}/files/assets/logo.png`, png, { "content-type": "application/octet-stream" });
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: "A.dc.html", entry: { x: 0, y: 0, w: 100, h: 100 }, html: board('<img src="../assets/logo.png">') }] });
  await ok("PUT", `/api/artifacts/${id}/tweaks`, { tweaks: [{ id: "accent", type: "color", value: "#2f6bff" }] });
  const [v] = await ok("GET", `/api/artifacts/${id}/versions`);
  const full = await ok("GET", `/api/artifacts/${id}/versions/${v.id}`);
  assert.ok(full.files.includes("assets/logo.png"));
  assert.ok(full.files.includes("project/tweaks.json"));
  assert.deepEqual(v.authors.map((a) => a.kind), ["person", "agent"], "set_tweaks is the agent's");
  const img = await fetch(`${S.url}/a/${id}/v/${v.id}/files/assets/logo.png`);
  assert.equal(img.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), png);
  tick(VERSION_MS + 1);
  await ok("PUT", `/api/artifacts/${id}/files/project/A.dc.html?as=agent&name=Writer`, board("<p>by file</p>"), { "content-type": "application/octet-stream" });
  const list = await ok("GET", `/api/artifacts/${id}/versions`);
  assert.equal(list.length, 2);
  assert.equal(list[0].authors[0].name, "Writer");
});

test("a whiteboard: versions of whiteboard.json, restore", async () => {
  const id = await make("whiteboard");
  await ok("POST", `/api/artifacts/${id}/board/ops`, { ops: [{ op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "first" } }] });
  await ok("POST", `/api/artifacts/${id}/board/ops`, { ...AGENT, ops: [{ op: "item.add", id: "s2", item: { kind: "sticky", x: 200, y: 0, w: 180, h: 180, text: "agent" } }] });
  tick(VERSION_MS + 1);
  await ok("POST", `/api/artifacts/${id}/board/ops`, { ops: [{ op: "item.remove", id: "s1" }] });
  const list = await ok("GET", `/api/artifacts/${id}/versions`);
  assert.equal(list.length, 2);
  assert.deepEqual(list[1].authors.map((a) => a.name), ["You", "Helper"]);
  const old = await ok("GET", `/api/artifacts/${id}/versions/${list[1].id}/board`);
  assert.deepEqual(Object.keys(old.board.items).sort(), ["s1", "s2"]);
  await ok("POST", `/api/artifacts/${id}/versions/${list[1].id}/restore`, {});
  assert.deepEqual(Object.keys((await ok("GET", `/api/artifacts/${id}/board`)).board.items).sort(), ["s1", "s2"]);
  assert.equal((await ok("GET", `/api/artifacts/${id}/versions`)).length, 3);
});

test("a deck: versions of its slides and notes, restore brings back a removed slide", async () => {
  const id = await make("slides");
  await ok("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.add", id: "a", layout: "title", text: { title: "Hello" } }, { op: "slide.add", id: "b", layout: "title-body", text: { title: "Two" }, notes: "Say hi" }] });
  const list1 = await ok("GET", `/api/artifacts/${id}/versions`);
  assert.equal(list1.length, 1);
  const v1 = await ok("GET", `/api/artifacts/${id}/versions/${list1[0].id}`);
  assert.ok(v1.files.includes("project/theme.css") && v1.files.includes("project/deck.json"));
  assert.equal(v1.files.filter((f) => /^project\/.*\.html$/.test(f)).length, 2);
  tick(VERSION_MS + 1);
  await ok("POST", `/api/artifacts/${id}/deck/ops`, { ...AGENT, ops: [{ op: "slide.remove", slide: "b" }, { op: "slide.update", slide: "a", notes: "changed" }] });
  const list2 = await ok("GET", `/api/artifacts/${id}/versions`);
  assert.equal(list2.length, 2);
  const deck = await ok("GET", `/api/artifacts/${id}/versions/${list1[0].id}/deck`);
  assert.deepEqual(deck.deck.slides.map((s) => s.id), ["a", "b"]);
  assert.equal(deck.deck.slides[1].notes, "Say hi");
  assert.equal(deck.w, 1920);
  await ok("POST", `/api/artifacts/${id}/versions/${list1[0].id}/restore`, AGENT);
  const now = await ok("GET", `/api/artifacts/${id}/deck`);
  assert.deepEqual(now.deck.slides.map((s) => s.id), ["a", "b"]);
  assert.equal(now.deck.slides[0].notes || "", "");
  assert.ok(now.hashes[now.deck.slides[1].file], "the removed slide's file is back");
});

test("thinning on a faked clock drops old versions and the blobs only they named", async () => {
  const id = await make("whiteboard");
  for (let i = 0; i < 30; i++) {
    await ok("POST", `/api/artifacts/${id}/board/ops`, { ops: [{ op: "item.add", id: `s${i}`, item: { kind: "sticky", x: i * 200, y: 0, w: 180, h: 180, text: `n${i}` } }] });
    tick(20 * 60e3);   // a version every 20 minutes, for 10 hours
  }
  assert.equal((await ok("GET", `/api/artifacts/${id}/versions`)).length, 30);
  assert.equal(blobs(id), 30);
  tick(3 * 24 * 3600e3);   // three days on, one more edit: the old ones thin to one an hour
  await ok("POST", `/api/artifacts/${id}/board/ops`, { ops: [{ op: "item.add", id: "late", item: { kind: "sticky", x: 0, y: 400, w: 180, h: 180, text: "late" } }] });
  const list = await ok("GET", `/api/artifacts/${id}/versions`);
  assert.ok(list.length >= 11 && list.length <= 12, `one an hour for ten hours, and the new one: ${list.length}`);
  assert.equal(blobs(id), list.length, "blobs of dropped versions are gone");
  const manifests = fs.readdirSync(path.join(vdir(id), "v")).length;
  assert.equal(manifests, list.length);
  // Every kept version still opens.
  for (const v of list) assert.ok((await ok("GET", `/api/artifacts/${id}/versions/${v.id}/board`)).board);
});

test("the one versions path works for every type, and a duplicate starts its own history", async () => {
  const doc = await make("doc");
  const tabs = (await ok("GET", `/api/artifacts/${doc}/doc`)).tabs;
  await ok("PUT", `/api/artifacts/${doc}/doc/tabs/${tabs[0].id}`, { markdown: "# Hi\n", ...AGENT });
  const dl = await ok("GET", `/api/artifacts/${doc}/versions`);
  assert.ok(dl.length >= 1);
  assert.deepEqual(dl, await ok("GET", `/api/artifacts/${doc}/doc/versions`));
  const sheet = await make("sheet");
  await ok("POST", `/api/artifacts/${sheet}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [[1]] }] });
  assert.ok((await ok("GET", `/api/artifacts/${sheet}/versions`)).length >= 1);
  const ds = await make("design-system");
  assert.ok(Array.isArray(await ok("GET", `/api/artifacts/${ds}/versions`)));
  const dash = await make("data");
  assert.ok(Array.isArray(await ok("GET", `/api/artifacts/${dash}/versions`)));

  const id = await make("design");
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "note.add", note: { x: 0, y: 0, text: "x" } }] });
  const copy = await ok("POST", `/api/artifacts/${id}/duplicate`);
  assert.deepEqual(await ok("GET", `/api/artifacts/${copy.id}/versions`), []);
  assert.ok(!(await ok("GET", `/api/artifacts/${id}/files`)).some((f) => f.path.startsWith(".versions")), "versions are not among the files");
  // A pulled canvas keeps none and can't be restored.
  assert.deepEqual(await ok("GET", "/api/artifacts/demo/versions"), []);
  assert.equal((await call("POST", "/api/artifacts/demo/versions/v1/restore", {})).status, 403);
});

test("a change and its undo in the same minute leave no version behind", async () => {
  const id = await make("design");
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Home" }, html: board("<h1>Home</h1>") }] });
  assert.equal((await ok("GET", `/api/artifacts/${id}/versions`)).length, 1);
  tick(VERSION_MS + 1);
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.update", file: "Home.dc.html", set: { x: 200 } }] });
  assert.equal((await ok("GET", `/api/artifacts/${id}/versions`)).length, 2, "the move is a version");
  tick(10e3);
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.update", file: "Home.dc.html", set: { x: 0 } }] });
  const list = await ok("GET", `/api/artifacts/${id}/versions`);
  assert.equal(list.length, 1, "undone within the minute: back to one version");
  assert.equal(list[0].current, true);
  tick(VERSION_MS + 1);
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.update", file: "Home.dc.html", set: { x: 50 } }] });
  assert.equal((await ok("GET", `/api/artifacts/${id}/versions`)).length, 2, "later changes still make versions");
});
