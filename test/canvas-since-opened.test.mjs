// An agent that comes to a design later, with no memory of it, reads in get_canvas when the user last opened it and
// what changed after that, by whom (mcp/tools.mjs sinceOpened): "what's new on the design?" needs no guessed date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

test("get_canvas says when the user last opened the design and what changed since, by whom", async () => {
  let clock = Date.now() - 3600000;
  const s = await startServer({ watch: false, browser: null, versionClock: () => clock });
  const client = { async call(method, p, body, { raw = false, type } = {}) {
    const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status, data: j }); }
    return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
  } };
  const T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
  const read = async (args) => JSON.parse(await T.call("get_canvas", args));
  try {
    const d = JSON.parse(await T.call("create_artifact", { type: "design", title: "Seed swap" })).id;
    await T.call("design_ops", { id: d, ops: [{ op: "board.add", name: "Pick", w: 390, h: 844, html: "<h1>Pick a seed</h1>" }] });
    assert.equal((await read({ id: d })).userOpened, "never", "nobody opened it yet");
    // He opens it; an hour of the agent's work after that
    await fetch(`${s.url}/api/artifacts/${d}/opened`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    let c = await read({ id: d });
    assert.ok(Date.parse(c.userOpened) > Date.now() - 60000, c.userOpened);
    assert.equal(c.changedSince, "nothing", "what he saw is what is there");
    clock = Date.now() + 10 * 60000;
    await T.call("design_ops", { id: d, ops: [{ op: "board.add", name: "Ask", x: 500, w: 390, h: 844, html: "<h1>Ask for it</h1>" }] });
    c = await read({ id: d });
    assert.equal(c.changedSince.length, 1, JSON.stringify(c.changedSince));
    assert.equal(c.changedSince[0].by, "Tester (agent)");
    assert.match(c.changedSince[0].changes, /artboard added/);
    // one page of it says the same
    assert.equal((await read({ id: d, page: Object.values(c.pages)[0].id })).changedSince.length, 1);
  } finally { await s.stop(); }
});
