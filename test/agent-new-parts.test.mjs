// What a new render starts with is nobody's work: an agent writes over it without reading it first (a dashboard's first
// page, a blank board or slide), and a file with somebody's words in it is still refused. And an id given on the sticky or
// the whiteboard item itself is its id: one stray "id" sent a whole batch of boards back.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { BLANK_BOARD } from "../viewer/canvas-ops.js";

let S;
const call = async (method, p, body, { raw, type } = {}) => {
  const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
  if (!res.ok) { const data = await res.json().catch(() => ({})); throw Object.assign(new ToolError(data.error || String(res.status)), { status: res.status, data }); }
  return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
};
const chat = (link = (p) => p) => makeTools({ client: { call }, link, agent: () => "Agent" });
const make = async (T, type) => JSON.parse(await T.call("create_artifact", { type, title: `A ${type}` })).id;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());

test("a new dashboard's page, a blank board and a blank slide are written over without a read", async () => {
  const T = chat();
  const d = await make(T, "dashboard"), page = { id: d, path: "project/files/index.html" };
  await T.call("write_file", { ...page, content: "<h1>Expenses</h1>" });
  await assert.rejects(chat().call("write_file", { ...page, content: "<h1>Mine</h1>" }), /there is already something in project\/files\/index\.html/, "a page somebody wrote is still kept");
  const b = await make(T, "design");
  await call("POST", `/api/artifacts/${b}/canvas/ops`, { ops: [{ op: "board.add", file: "Start.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Start" }, html: BLANK_BOARD }] });
  await chat().call("write_file", { id: b, path: "project/Start.dc.html", content: "<main>Hello</main>" });
  await assert.rejects(chat().call("write_file", { id: b, path: "project/Start.dc.html", content: "<main>Bye</main>" }), /there is already something/);
});

test("an id on the sticky itself is its id", async () => {
  const T = chat(), id = await make(T, "design");
  const r = JSON.parse(await T.call("design_ops", { id, ops: [{ op: "note.add", note: { id: "n-open", kind: "sticky", x: 0, y: 0, text: "Which day?" } }, { op: "note.add", id: "n-two", note: { id: "n-other", text: "Two", x: 300, y: 0 } }] }));
  assert.deepEqual(r.notes, ["n-open", "n-two"]);
  assert.equal(JSON.parse(await T.call("get_canvas", { id })).notes["n-open"].text, "Which day?");
});

test("an id on a whiteboard item is what a connector finds it by", async () => {
  const T = chat(), id = await make(T, "whiteboard");
  const r = JSON.parse(await T.call("add_items", { id, items: [{ id: "a", kind: "shape", text: "Order" }, { id: "b", kind: "shape", text: "Pack" }, { kind: "connector", from: "a", to: "b" }] }));
  assert.equal(r.added.filter((x) => x.kind === "connector").length, 1);
  const [a] = r.added, again = JSON.parse(await T.call("add_items", { id, items: [{ id: a.id, kind: "sticky", text: "A copy" }, { kind: "connector", from: a.id, to: r.added[1].id }] }));
  const board = JSON.parse(await T.call("get_whiteboard", { id }));
  assert.ok(again.added.every((x) => x.id !== a.id) && JSON.stringify(board).includes("Order"), "an id that is on the board stays that item's");
});

test("a new render's link is said to be http where it is, so nobody gets https://localhost", async () => {
  const here = chat((p) => `http://localhost:4321${p}`), site = chat((p) => `https://site.example${p}`);
  const tell = async (T, tool, args) => JSON.parse(await T.call(tool, args)).tell;
  for (const [tool, args] of [["create_artifact", { type: "doc", title: "A" }], ["create_code", { kind: "html", code: "<p>Hi</p>", title: "B" }]]) assert.match(await tell(here, tool, args), /^Give the user this link as it stands \(http:\/\/, not https:\/\/\)/);
  assert.match(await tell(site, "create_artifact", { type: "doc", title: "C" }), /^Give the user this link; /);
});
