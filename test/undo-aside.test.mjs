// "Undo my last change" never takes back an older one instead: a write that isn't a change on the artifact (a draft, a
// suggestion) is said to be the last, with how that is taken back.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const tools = (S, name) => makeTools({ link: (p) => p, agent: () => name, client: { async call(method, p, body, { raw = false, type } = {}) {
  const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
  if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
  return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
} } });

test("a draft written last: undo says so, and the change before it goes by its id", async () => {
  const S = await startServer({ watch: false, browser: null });
  try {
    const T = tools(S, "Tester"), O = tools(S, "Other"), ok = async (t, n, a) => JSON.parse(await t.call(n, a));
    const { id } = await ok(T, "create_artifact", { type: "dashboard", title: "D" });
    const set = (t, path, data) => t.call("edit_dashboard", { id, writes: [{ op: "set", path, data }] });
    await set(T, "files/index.html", { text: "<h1>One</h1>" });
    const d = await (await fetch(`${S.url}/api/artifacts/${id}/dash/drafts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "dashboard" }) })).json();
    await set(T, `drafts/${d.id}/files/index.html`, { text: "<h1>Two</h1>" });
    const e = await T.call("undo_change", { id }).then(() => null, (x) => x);
    assert.match(e.message, new RegExp(`your last write was in the draft drafts/${d.id}`));
    const change = /change: "(c\w+)"/.exec(e.message)[1];
    await assert.rejects(T.call("undo_change", { id, writes: 1 }), /Nothing was undone: your last write was in the draft/);
    // another agent's own last is its own
    await set(O, "dash/params", { region: "EU" });
    assert.ok((await ok(O, "undo_change", { id })).undone);
    assert.equal((await ok(T, "undo_change", { id, change })).undone, change);
    // a change after the draft is the last one again
    await set(T, "dash/params", { region: "US" });
    assert.ok((await ok(T, "undo_change", { id })).undone);
  } finally { await S.stop(); }
});
