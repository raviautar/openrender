// A design's group moves as one when an agent moves one of it (mcp/ops-tools.mjs design_ops), as a drag of one does on
// the page: a row of screens with its title, notes and arrows, in one call. What the same batch places itself stays
// where it was put, and a locked one stays and is named.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, T;
const clientOf = (s) => ({
  async call(method, p, body, { raw = false, type } = {}) {
    const res = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  },
});
before(async () => { S = await startServer({ watch: false }); T = makeTools({ client: clientOf(S), link: (p) => p, agent: () => "Tester" }); });
after(async () => { await S.stop(); });
const ok = async (name, args) => { const s = await T.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const canvas = async (id) => (await (await fetch(`${S.url}/api/artifacts/${id}/canvas`)).json()).canvas;

test("x, y given to one of a group moves the whole row: screens, title, notes and arrows; what the batch placed stays put", async () => {
  const id = (await ok("create_artifact", { type: "design" })).id;
  await ok("design_ops", { id, ops: [
    { op: "board.add", name: "s1", w: 390, h: 844, x: 0, y: 200, html: "<h1>One</h1>" },
    { op: "board.add", name: "s2", w: 390, h: 844, x: 500, y: 200, html: "<h1>Two</h1>" },
    { op: "note.add", id: "title", note: { kind: "title", x: 0, y: 0, text: "Booking" } },
    { op: "note.add", id: "why", note: { x: 0, y: 1080, text: "Says what is wrong first" } },
    { op: "note.add", id: "go", note: { kind: "arrow", x: 400, y: 600, x2: 490, y2: 600, from: "b:s1", to: "b:s2" } },
    { op: "note.add", id: "far", note: { x: 3000, y: 0, text: "Not in the row" } },
  ] });
  const made = await ok("design_ops", { id, ops: [{ op: "group", ids: ["s1", "s2", "title", "why", "go"] }] });
  assert.ok(made.groups?.length, JSON.stringify(made));
  const r = await ok("design_ops", { id, ops: [{ op: "board.update", file: "s1", set: { x: 100, y: 1200 } }] });
  assert.match(JSON.stringify(r.said), /moved with its group/);
  let c = await canvas(id);
  assert.deepEqual([c.boards["s1.dc.html"].x, c.boards["s1.dc.html"].y], [100, 1200]);
  assert.deepEqual([c.boards["s2.dc.html"].x, c.boards["s2.dc.html"].y], [600, 1200]);
  assert.deepEqual([c.notes.title.x, c.notes.title.y, c.notes.why.y], [100, 1000, 2080]);
  assert.deepEqual([c.notes.go.x, c.notes.go.y, c.notes.go.x2, c.notes.go.y2], [500, 1600, 590, 1600]);
  assert.deepEqual([c.notes.far.x, c.notes.far.y], [3000, 0], "what isn't in the group stays");
  // the agent moving each of them itself, as before: nothing moves twice
  await ok("design_ops", { id, ops: [
    { op: "board.update", file: "s1", set: { y: 1300 } },
    { op: "board.update", file: "s2", set: { y: 1300 } },
    { op: "note.update", id: "title", set: { y: 1100 } },
  ] });
  c = await canvas(id);
  assert.deepEqual([c.boards["s2.dc.html"].y, c.notes.title.y, c.notes.why.y], [1300, 1100, 2180]);
  // a locked one stays, and is said
  await ok("design_ops", { id, ops: [{ op: "note.update", id: "why", set: { locked: true } }] });
  const r2 = await ok("design_ops", { id, ops: [{ op: "board.update", file: "s1", set: { x: 0 } }] });
  assert.match(JSON.stringify(r2.said), /locked, so left where they were: why/);
  c = await canvas(id);
  assert.deepEqual([c.boards["s2.dc.html"].x, c.notes.why.x], [500, 100]);
});
