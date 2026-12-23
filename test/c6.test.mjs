// 0.7.0: tables and the element menu written into a board's file (viewer/board-edits.js, each with an exact
// undo), the shared timer (lib/timer.mjs and its endpoint), the whiteboard table item (board-ops.js and the
// MCP add_items tool), videos, lists and links, and the board set as an artifact's thumbnail.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as T from "../viewer/board-edits.js";
import * as B from "../viewer/board-source.js";
import { applyTimer, timerNow, DEFAULT_MS } from "../lib/timer.mjs";
import { applyBoardOps } from "../viewer/board-ops.js";
import { defaultSize } from "../viewer/board-geom.js";
import { makeBoardTools } from "../mcp/board-tools.mjs";
import { ToolError } from "../mcp/tools.mjs";
import { startServer, collectEvents } from "./helpers.mjs";

const page = (inner) => `<!doctype html><html><head><meta charset="utf-8"><script src="support.js"></script></head><body>\n<div style="display:flex; flex-direction:column; gap:8px">\n  <h1>Title</h1>\n  <p style="color: red">Words</p>\n${inner}</div>\n</body></html>\n`;
const BASE = page("");

// Apply the edits, then their inverse: the text is back byte for byte.
function roundTrip(text, r) {
  const out = B.applyEdits(text, r.edits);
  const back = B.applyEdits(out.text, out.inverse);
  assert.equal(back.text, text, "undo gives the file back as it was");
  return out.text;
}

// ---------- tables in a design board

test("a new table: 3 by 3, a grey header row saying Column, written where it was dropped", () => {
  const html = T.tableHtml();
  assert.equal((html.match(/<th /g) || []).length, 3);
  assert.equal((html.match(/<td /g) || []).length, 6);
  assert.match(html, />Column<\/th>/);
  assert.match(html, /background: #f1f3f7/);
  const r = T.insertAt(BASE, [0], html);
  const text = roundTrip(BASE, r);
  const t = T.tableAt(text, [0, 2, 0, 0, 0]);
  assert.equal(t.rows.length, 3);
  assert.equal(t.cols, 3);
  // Placed by position in a parent that lays its elements out absolutely.
  const abs = T.tableHtml({ at: { left: 40, top: 60 } });
  assert.match(abs, /position: absolute; left: 40px; top: 60px/);
});

test("table edits: rows and columns added, moved, deleted, the header row switched; each undoes exactly", () => {
  let text = B.applyEdits(BASE, T.insertAt(BASE, [0], T.tableHtml()).edits).text;
  const cell = [0, 2, 0, 1, 1];          // div > table > tbody > row 1 > cell 1
  for (const action of ["rowAbove", "rowBelow", "colLeft", "colRight", "moveColLeft", "moveColRight", "moveRowUp", "moveRowDown", "header", "deleteRow", "deleteCol"]) {
    const r = T.tableEdits(text, cell, action);
    assert.ok(r && r.edits.length, action);
    roundTrip(text, r);
  }
  let r = T.tableEdits(text, cell, "colRight");
  text = B.applyEdits(text, r.edits).text;
  assert.equal(T.tableAt(text, cell).cols, 4);
  r = T.tableEdits(text, cell, "rowBelow");
  text = B.applyEdits(text, r.edits).text;
  assert.equal(T.tableAt(text, cell).rows.length, 4);
  r = T.tableEdits(text, [0, 2, 0, 0, 0], "header");
  const plain = B.applyEdits(text, r.edits).text;
  assert.equal((plain.match(/<th /g) || []).length, 0, "the header row turned off: plain cells");
  r = T.tableEdits(text, cell, "deleteTable");
  assert.ok(!/<table/.test(B.applyEdits(text, r.edits).text));
});

test("Tab goes to the next cell, and past the last one there is no next (a row is added then)", () => {
  const text = B.applyEdits(BASE, T.insertAt(BASE, [0], T.tableHtml()).edits).text;
  const t = T.tableAt(text, [0, 2, 0, 0, 0]);
  assert.deepEqual(T.nextCell(t, 0, 2, 1).path, [0, 2, 0, 1, 0]);
  assert.deepEqual(T.nextCell(t, 1, 0, -1).path, [0, 2, 0, 0, 2]);
  assert.equal(T.nextCell(t, 2, 2, 1), null);
});

// ---------- the element menu

test("element menu edits write into the file and undo exactly", () => {
  const p = [0, 1];                        // the paragraph
  for (const [action, arg] of [["delete"], ["duplicate"], ["group"], ["wrapFlex"], ["wrapGrid"], ["flipH"], ["flipV"], ["removeFill"], ["swapFill"],
    ["scale", { scale: 1.5 }], ["front", { siblings: [0, 2] }], ["back", { siblings: [1] }],
    ["pasteProps", { css: "color: blue; font-weight: 700" }], ["paste", { html: "<span>Pasted</span>" }]]) {
    const r = T.elementEdits(BASE, p, action, arg);
    assert.ok(r && r.edits.length, action);
    roundTrip(BASE, r);
  }
  const dup = B.applyEdits(BASE, T.elementEdits(BASE, p, "duplicate").edits).text;
  assert.equal(dup.split("Words").length - 1, 2);
  const wrapped = B.applyEdits(BASE, T.elementEdits(BASE, p, "wrapGrid").edits).text;
  assert.match(wrapped, /display: grid[^>]*>\s*<p style="color: red">Words<\/p>/);
  const un = T.elementEdits(wrapped, p, "ungroup");
  assert.equal(B.applyEdits(wrapped, un.edits).text.includes("display: grid"), false);
  const props = B.applyEdits(BASE, T.elementEdits(BASE, p, "pasteProps", { css: "color: blue" }).edits).text;
  assert.match(props, /<p style="color: blue">Words<\/p>/);
});

test("Copy as SVG wraps the element's HTML in a picture of its size", () => {
  const svg = T.svgOf("<p>Hi</p>", 120, 40);
  assert.match(svg, /^<svg[^>]*width="120"[^>]*height="40"/);
  assert.match(svg, /<foreignObject[^>]*>.*<p>Hi<\/p>/s);
});

// ---------- the shared timer

test("timer: start, pause, a minute more or less, reset; one that ran out stops at 0", () => {
  const t0 = 1_000_000;
  let t = applyTimer(null, { action: "add", ms: 60000 }, t0);
  assert.equal(t.duration, DEFAULT_MS + 60000, "before it starts, + sets the time");
  t = applyTimer(t, { action: "start" }, t0);
  assert.equal(t.running, true);
  assert.equal(timerNow(t, t0 + 10000).remaining, t.duration - 10000);
  t = applyTimer(t, { action: "add", ms: -60000 }, t0 + 10000);
  assert.equal(t.duration, DEFAULT_MS + 60000, "while it runs, the set time stays");
  t = applyTimer(t, { action: "pause" }, t0 + 20000);
  assert.equal(t.running, false);
  assert.equal(t.remaining, DEFAULT_MS + 60000 - 20000 - 60000);
  t = applyTimer(t, { action: "reset" }, t0 + 30000);
  assert.equal(t.remaining, t.duration);
  t = applyTimer(t, { action: "start" }, t0);
  const over = timerNow(t, t0 + t.duration + 1);
  assert.equal(over.running, false);
  assert.equal(over.remaining, 0);
  assert.throws(() => applyTimer(t, { action: "jump" }), /action is/);
});

let srv;
before(async () => { srv = await startServer({ browser: null }); });
after(async () => { await srv.stop(); });

const call = async (method, p, body) => {
  const r = await fetch(srv.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};

test("timer endpoint: kept per artifact, sent to every open page, and read back after a reload", async () => {
  const a = (await call("POST", "/api/artifacts", { type: "whiteboard", title: "Timer" })).json;
  const got = (await call("GET", `/api/artifacts/${a.id}/timer`)).json;
  assert.equal(got.timer.running, false);
  assert.equal(got.timer.remaining, DEFAULT_MS);
  const c = await collectEvents(srv.url, (ev) => ev.some((e) => e.type === "timer"), 3000);
  await new Promise((r) => setTimeout(r, 150));
  const started = await call("POST", `/api/artifacts/${a.id}/timer`, { action: "start" });
  assert.equal(started.status, 200);
  assert.equal(started.json.timer.running, true);
  const evs = await c.events;
  const ev = evs.find((e) => e.type === "timer");
  assert.ok(ev, "a timer event");
  assert.equal(ev.id, a.id);
  assert.equal(ev.timer.running, true);
  const again = (await call("GET", `/api/artifacts/${a.id}/timer`)).json;
  assert.equal(again.timer.running, true);
  assert.ok(again.timer.remaining <= DEFAULT_MS);
  assert.equal((await call("POST", `/api/artifacts/${a.id}/timer`, { action: "nope" })).status, 400);
  assert.equal((await call("POST", `/api/artifacts/demo/timer`, { action: "start" })).status, 403);
});

test("Set as thumbnail: one of the design's boards, kept in artifact.json and shown in the list", async () => {
  const a = (await call("POST", "/api/artifacts", { type: "design", title: "Cover" })).json;
  const ops = [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 390, h: 600, title: "Home" }, html: "<!doctype html><p>Home</p>\n" }];
  assert.equal((await call("POST", `/api/artifacts/${a.id}/canvas/ops`, { ops })).status, 200);
  assert.equal((await call("PATCH", `/api/artifacts/${a.id}`, { thumbnail: "nope.dc.html" })).status, 400);
  const set = await call("PATCH", `/api/artifacts/${a.id}`, { thumbnail: "home.dc.html" });
  assert.equal(set.status, 200);
  assert.equal(set.json.thumbnail, "home.dc.html");
  const listed = (await call("GET", "/api/artifacts")).json.find((x) => x.id === a.id);
  assert.equal(listed.thumbnail.board, "home.dc.html");
  assert.equal(listed.thumbnail.w, 390);
  assert.match(listed.thumbnail.src, /home\.dc\.html$/);
  const off = await call("PATCH", `/api/artifacts/${a.id}`, { thumbnail: null });
  assert.equal(off.json.thumbnail, undefined);
  // None set: the list shows its first board (the top left one), not its boards as blank sheets.
  await call("POST", `/api/artifacts/${a.id}/canvas/ops`, { ops: [{ op: "board.add", file: "later.dc.html", entry: { x: 500, y: 0, w: 842, h: 1191, title: "Later" }, html: "<!doctype html><p>Later</p>\n" }] });
  const auto = (await call("GET", "/api/artifacts")).json.find((x) => x.id === a.id).thumbnail;
  assert.equal(auto.board, "home.dc.html");
  assert.equal(auto.auto, true);
  const empty = (await call("POST", "/api/artifacts", { type: "design", title: "Nothing yet" })).json;
  assert.equal((await call("GET", "/api/artifacts")).json.find((x) => x.id === empty.id).thumbnail, undefined);
});

// ---------- the whiteboard table item, videos, lists and links

const board = () => ({ v: 2, pages: [{ id: "p1", name: "Page 1" }], items: {}, order: [] });

test("whiteboard table item: rows of short text, fills and heat columns checked", () => {
  const ok = applyBoardOps(board(), [{ op: "item.add", id: "t", item: { kind: "table", x: 0, y: 0, w: 240, h: 72, rows: [["Name", "Score"], ["Ada", "12"]], heat: [1], fills: { "1,0": "green" } } }]);
  assert.deepEqual(ok.board.items.t.rows, [["Name", "Score"], ["Ada", "12"]]);
  const bad = (item) => assert.throws(() => applyBoardOps(board(), [{ op: "item.add", item: { kind: "table", x: 0, y: 0, w: 100, h: 36, ...item } }]));
  bad({ rows: [] });
  bad({ rows: [["a"], "b"] });
  bad({ rows: [[1]] });
  bad({ rows: [["a"]], heat: [3] });
  bad({ rows: [["a"]], fills: { x: "green" } });
  bad({ rows: [["a".repeat(201)]] });
  assert.deepEqual(defaultSize({ kind: "table", rows: [["a", "b", "c"], ["d", "e", "f"]] }), { w: 360, h: 72 });
});

test("videos, queue and person shapes, lists and links are items like any other", () => {
  const b = applyBoardOps(board(), [
    { op: "item.add", id: "v", item: { kind: "video", x: 0, y: 0, w: 320, h: 180, src: "assets/abc.mp4", poster: "assets/abc.jpg" } },
    { op: "item.add", id: "q", item: { kind: "shape", shape: "queue", x: 0, y: 200, w: 200, h: 90 } },
    { op: "item.add", id: "p", item: { kind: "shape", shape: "person", x: 300, y: 200, w: 120, h: 160 } },
    { op: "item.add", id: "s", item: { kind: "sticky", x: 0, y: 400, w: 180, h: 180, text: "a\nb", list: "number", link: "https://example.com" } },
  ]).board;
  assert.equal(b.items.v.kind, "video");
  assert.equal(b.items.s.list, "number");
  assert.throws(() => applyBoardOps(board(), [{ op: "item.add", item: { kind: "video", x: 0, y: 0, w: 1, h: 1, src: "/etc/passwd" } }]), /video's src/);
  assert.throws(() => applyBoardOps(board(), [{ op: "item.add", item: { kind: "sticky", x: 0, y: 0, w: 1, h: 1, text: "", list: "dots" } }]), /list is one of/);
  assert.throws(() => applyBoardOps(board(), [{ op: "item.add", item: { kind: "text", x: 0, y: 0, text: "", link: "javascript:alert(1)" } }]), /link is/);
});

test("MCP add_items takes a table as {type: \"table\", rows}", async () => {
  const a = (await call("POST", "/api/artifacts", { type: "whiteboard", title: "Tables" })).json;
  const client = {
    async call(method, p, body) {
      const r = await call(method, p, body);
      if (r.status >= 400) throw new Error(r.json?.error || String(r.status));
      return r.json;
    },
  };
  const { handlers } = makeBoardTools({ client, artifactLink: (id) => `${srv.url}/a/${id}`, agent: () => "Agent", ToolError });
  await handlers.add_items({ id: a.id, items: [{ type: "table", rows: [["Name", "Score"], ["Ada", 12], ["Bo", "7"]] }] });
  const b = (await call("GET", `/api/artifacts/${a.id}/board`)).json.board;
  const t = Object.values(b.items).find((i) => i.kind === "table");
  assert.ok(t, "a table item");
  assert.deepEqual(t.rows, [["Name", "Score"], ["Ada", "12"], ["Bo", "7"]]);
  assert.equal(t.w, 240);
  assert.equal(t.h, 108);
  await assert.rejects(handlers.add_items({ id: a.id, items: [{ type: "table", rows: "nope" }] }));
});

test("files are served in parts for a video to seek", async () => {
  const a = (await call("POST", "/api/artifacts", { type: "whiteboard", title: "Video" })).json;
  const bytes = Buffer.from("0123456789abcdef");
  const put = await fetch(`${srv.url}/api/artifacts/${a.id}/files/assets/clip.mp4`, { method: "PUT", body: bytes });
  assert.equal(put.status, 200);
  const r = await fetch(`${srv.url}/api/artifacts/${a.id}/files/assets/clip.mp4`, { headers: { range: "bytes=4-7" } });
  assert.equal(r.status, 206);
  assert.equal(r.headers.get("content-range"), "bytes 4-7/16");
  assert.equal(r.headers.get("content-type"), "video/mp4");
  assert.equal(await r.text(), "4567");
});
