// A design's note turns into another kind in place (viewer/canvas-ops.js retype, mcp/notes.mjs changeSet): a sticky, a
// text, a rect and an oval, by design_ops note.update {set: {kind}}. Same id, so its comments and the
// arrows stuck to it stay; same place, words and colour. (update_note doesn't take kind: its words would cost the tool list.) A sticky also takes a colour of its own as #rrggbb.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { retype } from "../viewer/canvas-ops.js";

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

test("what a note keeps when it turns into another kind", () => {
  const sticky = { x: 10, y: 20, text: "I want to book my bike", fill: "purple", bold: true, w: 300, size: 22, color: "#333333" };
  assert.deepEqual(retype(sticky, "rect", 90), { kind: "rect", color: null, w: 300, h: 90, ink: "#333333" });
  assert.deepEqual(retype({ x: 0, y: 0, text: "Hi" }, "oval").fill, "yellow", "a sticky's own yellow stays yellow");
  const rect = { kind: "rect", x: 0, y: 0, w: 320, h: 120, fill: "#cdb8ff", css: { stroke: "#6741d9" }, text: "Hi", size: 22, ink: "#222222" };
  assert.deepEqual(retype(rect, "sticky"), { kind: null, h: null, css: null, ink: null, color: "#222222", fill: "#cdb8ff", w: 320 });
  assert.deepEqual(retype({ kind: "title1", x: 0, y: 0, text: "Bike rides", size: 75 }, "sticky"), { kind: null, w: 444 });
  assert.equal(retype({ kind: "arrow", x: 0, y: 0, x2: 9, y2: 9 }, "rect"), null);
  assert.deepEqual(retype(rect, "rect"), {});
  // one that lies behind the artboards stays there as an oval; a sticky or a text never lies there
  assert.deepEqual(retype({ ...rect, behind: true }, "oval"), { kind: "oval", w: 320 });
  assert.equal(retype({ ...rect, behind: true }, "sticky").behind, null);
});

test("an agent turns a sticky into a shape and back in place: its comment and its arrow stay on it", async () => {
  const id = (await ok("create_artifact", { type: "design" })).id;
  await ok("design_ops", { id, ops: [
    { op: "note.add", id: "card", note: { x: 0, y: 0, text: "I want to book my bike", fill: "purple" } },
    { op: "note.add", id: "next", note: { x: 600, y: 0, text: "Picks a day" } },
    { op: "note.add", note: { kind: "arrow", x: 300, y: 20, x2: 600, y2: 20, from: "n:card", to: "n:next" } },
  ] });
  const t = await (await fetch(`${S.url}/api/artifacts/${id}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Washed out", anchor: { note: "card", x: 40, y: 10 } }) })).json();
  // a colour of its own, as a sticky
  await ok("design_ops", { id, ops: [{ op: "note.update", id: "card", set: { fill: "#c9b6ff" } }] });
  assert.equal((await canvas(id)).notes.card.fill, "#c9b6ff");
  await assert.rejects(T.call("design_ops", { id, ops: [{ op: "note.update", id: "card", set: { fill: "lilac" } }] }), /yellow, gray.*or a colour as #rrggbb/);
  // an outline asked for as css (the walk's agent did, twice) is told where an outline is
  await assert.rejects(T.call("design_ops", { id, ops: [{ op: "note.update", id: "card", set: { css: { border: "2px solid #6741d9" } } }] }), /a sticky has no css.*For an outline, kind "rect" with color and width/);
  await assert.rejects(T.call("design_ops", { id, ops: [{ op: "note.update", id: "card", set: { kind: "rect", css: { stroke: "#6741d9" } } }] }), /a rect has no css.*Its outline is color and width/);
  // a shape, with a border, in one call
  await ok("design_ops", { id, ops: [{ op: "note.update", id: "card", set: { kind: "rect", fill: "#cdb8ff", color: "#6741d9", bold: true } }] });
  let n = (await canvas(id)).notes.card;
  assert.equal(n.kind, "rect");
  assert.ok(n.w > 0 && n.h > 0, JSON.stringify(n));
  assert.equal(n.text, "I want to book my bike");
  assert.equal(n.css.stroke, "#6741d9");
  const c = await canvas(id), arrow = Object.values(c.notes).find((x) => x.kind === "arrow");
  assert.equal(arrow.from, "n:card", "the arrow is still stuck to it");
  const threads = (await (await fetch(`${S.url}/api/artifacts/${id}/comments`)).json()).threads;
  assert.equal(threads.find((x) => x.id === t.id).anchor.note, "card", "the comment is still on it");
  // back to a sticky, and to a text
  await ok("design_ops", { id, ops: [{ op: "note.update", id: "card", set: { kind: "sticky" } }] });
  n = (await canvas(id)).notes.card;
  assert.equal(n.kind, undefined);
  assert.equal(n.fill, "#cdb8ff");
  assert.equal(n.css, undefined);
  const said = await ok("design_ops", { id, ops: [{ op: "note.update", id: "card", set: { kind: "title" } }] });
  assert.equal((await canvas(id)).notes.card.kind, "title1");
  assert.match(JSON.stringify(said.said), /card is a text now, and a text has no fill: its #cdb8ff went/, "the colour that goes is said");
  await assert.rejects(T.call("design_ops", { id, ops: [{ op: "note.update", id: Object.keys(c.notes).find((k) => c.notes[k].kind === "arrow"), set: { kind: "rect" } }] }), /only a sticky, a title, a rect and an oval turn into each other/);
});
