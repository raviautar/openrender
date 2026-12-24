// An agent's own work is its own, also from an earlier chat or a second connection of the same agent (by its name, as
// mcp/server.mjs sends it in x-openrender-agent, and done before this chat began): a rename of a page it made, an undo of
// its change, a board it made. Two chats of one name at work at the same time are two. What somebody else put there and
// it hasn't seen is still asked about, and the refusal names who.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools } from "../mcp/tools.mjs";

let S, n = 0;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

const call = async (method, p, body, { raw = false, type } = {}, head = {}) => {
  const res = await fetch(S.url + p, { method, headers: { ...head, ...(body == null ? {} : { "content-type": type || "application/json" }) }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
  if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new Error(j?.error || String(res.status)), { status: res.status, data: j?.data }); }
  return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
};
// One chat of an agent: a session of its own, and its name.
function chat(name) {
  const head = { "x-openrender-session": `own-${process.pid}-${++n}`, "x-openrender-agent": encodeURIComponent(name) };
  const t = makeTools({ client: { call: (m, p, b, o) => call(m, p, b, o, head) }, link: (p) => p, agent: () => name });
  return async (tool, args) => (await t.run(tool, args)).map((x) => x.text).join("\n");
}
const refused = (p) => p.then((x) => assert.fail(`went through: ${x}`), (e) => e.message);
const title = async (id) => (await call("GET", `/api/artifacts/${id}`)).title;

test("a page it made, renamed from its next chat: its own; another agent that read it may too; one that never did is asked", async () => {
  const first = chat("Claude");
  const id = JSON.parse(await first("create_code", { kind: "html", title: "Crumb & Co: Custom Cake Orders", code: "<!doctype html><h1>Cakes</h1>" })).id;
  // the walk's case: a second chat reads it with get_code, then renames it
  const second = chat("Claude");
  await second("get_code", { id });
  await second("organize_artifact", { id, title: "Crumb & Co: Cake & Party Orders" });
  assert.equal(await title(id), "Crumb & Co: Cake & Party Orders");
  // a third chat that didn't read it: still its own title
  await chat("claude")("organize_artifact", { id, title: "Crumb & Co: Orders" });
  assert.equal(await title(id), "Crumb & Co: Orders");
  // another agent that read it (get_code names the title) may rename it
  const other = chat("Codex");
  await other("get_code", { id });
  await other("organize_artifact", { id, title: "Crumb & Co: Orders (Codex)" });
  // one that never read it is asked
  assert.match(await refused(chat("Gemini")("organize_artifact", { id, title: "Mine" })), /somebody else put there that you haven't seen[\s\S]*its title: “Crumb & Co: Orders \(Codex\)”/);
  // the person renames it: no chat of Claude's has seen that one
  await call("PATCH", `/api/artifacts/${id}`, { title: "Cake orders, by hand" });
  assert.match(await refused(first("organize_artifact", { id, title: "Again" })), /its title: “Cake orders, by hand”/);
  assert.match(await refused(chat("Claude")("organize_artifact", { id, title: "Again" })), /its title: “Cake orders, by hand”/);
  assert.equal(await title(id), "Cake orders, by hand");
});

test("undo_change of its own change from another chat goes; another agent's still waits for the user", async () => {
  const a = chat("Claude");
  const id = JSON.parse(await a("create_code", { kind: "html", title: "Price list", code: "<!doctype html><p>Bread 3</p>" })).id;
  await a("edit_code", { id, edits: [{ find: "Bread 3", replace: "Bread 4" }] });
  const newest = async () => (await call("GET", `/api/artifacts/${id}/agent`)).changes.slice().sort((x, y) => Date.parse(y.at) - Date.parse(x.at))[0].id;
  const change = await newest();
  assert.match(await refused(chat("Codex")("undo_change", { id, change })), /that change is Claude's\. Take back another agent's change only when the user asks you to/);
  assert.match(await chat("Claude")("undo_change", { id, change }), /undone/);
  // (made and edited within a minute: one change, so the undo takes both)
  assert.doesNotMatch(String((await call("GET", `/api/artifacts/${id}/code`)).text), /Bread 4/);
});

test("two chats of one name at work at the same time are two: neither writes over, removes or undoes the other's work unseen", async () => {
  const A = chat("Claude"), B = chat("Claude");
  // a whiteboard: B rewrites a sticky A read before; A's words would go over it
  const w = JSON.parse(await A("create_artifact", { type: "whiteboard", title: "Bake sale" })).id;
  await A("add_items", { id: w, items: [{ kind: "sticky", text: "Buy flour", ref: "s" }] });
  const sid = Object.keys((await call("GET", `/api/artifacts/${w}/board`)).board.items)[0];
  await A("get_whiteboard", { id: w });
  await B("get_whiteboard", { id: w });
  await B("update_items", { id: w, items: [{ id: sid, text: "Buy flour and 2 kg sugar" }] });
  assert.match(await refused(A("update_items", { id: w, items: [{ id: sid, text: "Buy rye flour" }] })), /somebody else put there that you haven't seen/);
  assert.equal((await call("GET", `/api/artifacts/${w}/board`)).board.items[sid].text, "Buy flour and 2 kg sugar");
  // a board B changed after A read it: A's remove names the other chat and asks
  const id = JSON.parse(await A("create_artifact", { type: "design", title: "Flyer" })).id;
  const dir = ((await call("GET", `/api/artifacts/${id}`)).index || "project/canvas.json").replace(/[^/]*$/, "");
  await A("add_board", { id, name: "front", w: 400, h: 300, html: "<h1>Front</h1>" });
  await B("read_file", { id, path: `${dir}front.dc.html` });
  await A("update_board", { id, name: "front", html: "<h1>Front, new</h1>" });
  assert.match(await refused(B("remove_board", { id, name: "front" })), /Nothing was removed: another chat named Claude changed board front\.dc\.html since you read it[\s\S]*ask whether it can still go/);
  // B's change, by its id: A takes it back only when the user asks
  const c = JSON.parse(await B("create_code", { kind: "html", title: "Price list", code: "<!doctype html><p>Bread 3</p>" })).id;
  const change = (await call("GET", `/api/artifacts/${c}/agent`)).changes[0].id;
  assert.match(await refused(A("undo_change", { id: c, change })), /that change is from another chat named Claude, at work while you were\. Take back another agent's change only when the user asks you to/);
  assert.match(await A("undo_change", { id: c, change, asked: true }), /undone/);
});

test("remove_board: its own board from an earlier chat goes; one the person changed is asked about, naming the user", async () => {
  const d1 = chat("Claude");
  const id = JSON.parse(await d1("create_artifact", { type: "design", title: "Flyer" })).id;
  const dir = ((await call("GET", `/api/artifacts/${id}`)).index || "project/canvas.json").replace(/[^/]*$/, "");
  await d1("add_board", { id, name: "front", w: 400, h: 300, html: "<h1>Front</h1>" });
  await d1("add_board", { id, name: "back", w: 400, h: 300, html: "<h1>Back</h1>" });
  // the next chat, after the first is done
  const d2 = chat("Claude");
  await d2("read_file", { id, path: `${dir}front.dc.html` });
  assert.match(await d2("remove_board", { id, name: "front" }), /Removed front\.dc\.html/);
  await d2("read_file", { id, path: `${dir}back.dc.html` });
  await call("PUT", `/api/artifacts/${id}/files/${dir}back.dc.html`, "<h1>Back, by hand</h1>", { type: "text/html" });
  assert.match(await refused(d2("remove_board", { id, name: "back" })), /Nothing was removed: the user changed board back\.dc\.html since you read it/);
  assert.ok((await call("GET", `/api/artifacts/${id}/canvas`)).canvas.boards["back.dc.html"], "the person's board stays");
});

test("a sheet's cells it wrote in one chat, written over from its next: its own; a cell the person changed since, and another agent, are still asked", async () => {
  const first = chat("Claude");
  const id = JSON.parse(await first("create_artifact", { type: "sheet", title: "Household 2025" })).id;
  await first("set_cells", { id, at: "A1", values: [["Bill", "Paid"], ["Car tax", false], ["School trip", false]] });
  // the walk's case: next month, a new connection ticks a bill it wrote itself
  const second = chat("Claude");
  assert.match(await second("set_cells", { id, at: "B2", values: [[true]] }), /Set B2/);
  // the person unticks the school trip on the page: the agent's next chat is asked before it writes over that
  await call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "B3", values: [["later"]] }] });
  assert.match(await refused(chat("Claude")("set_cells", { id, at: "B3", values: [[true]] })), /B3: “later”/);
  // another agent that never read it is asked about the first agent's cells
  assert.match(await refused(chat("Codex")("set_cells", { id, at: "A2", values: [["Road tax"]] })), /A2: “Car tax”/);
  assert.equal((await call("GET", `/api/artifacts/${id}/sheet`)).sheets.s1.cells.B2.v, true);
});
