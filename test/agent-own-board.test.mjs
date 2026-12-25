// An agent's own board from an earlier connection is its own (mcp/ops-tools.mjs board.html, local): on this computer a
// board.html the connection never read goes to the server, which knows what each agent by its name was shown and wrote
// over its chats (lib/unseen.mjs). The same agent on a new connection (a resumed chat, a restart of its MCP server)
// writes its own board again without reading it; another agent, or a board the user wrote since, is refused there.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, n = 0;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

// one MCP connection, as mcp/server.mjs makes it: a session of its own and the agent's name on every request
const connect = (name) => {
  const session = `own-board-${process.pid}-${++n}`;
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: { "x-openrender-session": session, "x-openrender-agent": encodeURIComponent(name), ...(body == null ? {} : { "content-type": type || "application/json" }) }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  return makeTools({ client, link: (p) => p, agent: () => name });
};
const html = (t, id, words) => t.call("design_ops", { id, ops: [{ op: "board.html", file: "Home", html: `<p>${words}</p>` }] });
const file = async (id) => (await fetch(`${S.url}/api/artifacts/${id}/files/project/Home.dc.html`)).text();

test("its own board, on a new connection, without reading it: written; another agent's or one the user changed: refused", async () => {
  const first = connect("Claude");
  const { id } = JSON.parse(await first.call("create_artifact", { type: "design", title: "Pool" }));
  await first.call("design_ops", { id, ops: [{ op: "board.add", name: "Home", html: "<p>First</p>", w: 390, h: 844 }] });
  // the chat resumed: a new connection of the same agent
  const again = connect("Claude");
  await html(again, id, "Second");
  assert.match(await file(id), /Second/);
  // another agent never shown it: refused, nothing written
  await assert.rejects(html(connect("Codex"), id, "Theirs"), (e) => e instanceof ToolError);
  assert.match(await file(id), /Second/);
  // the user changes it: the agent's next connection, not having read that, is refused
  await fetch(`${S.url}/api/artifacts/${id}/canvas/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: [{ op: "board.html", file: "Home.dc.html", html: "<p>By hand</p>" }] }) });
  await assert.rejects(html(connect("Claude"), id, "Over his"), (e) => e instanceof ToolError);
  assert.match(await file(id), /By hand/);
});
