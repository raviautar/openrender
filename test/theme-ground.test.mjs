// A deck's background is the deck's own (deck.json), set over what theme.css says. An agent that gives the theme its
// colours writes --slide-bg there with the others: the deck takes it, or the colour would never show.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let server, T;
before(async () => {
  server = await startServer({ watch: false, browser: null });
  const call = async (method, p, body, { raw, type } = {}) => {
    const res = await fetch(server.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!res.ok) { const data = await res.json().catch(() => ({})); throw Object.assign(new ToolError(data.error || String(res.status)), { status: res.status, data }); }
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  };
  T = makeTools({ client: { call }, link: (p) => p, agent: () => "Agent" });
});
after(() => server.stop());

const deck = async () => JSON.parse(await T.call("create_artifact", { type: "slides", title: "Talk" })).id;
const ground = async (id) => JSON.parse(await T.call("get_deck", { id })).background;

test("--slide-bg written into a deck's theme is the deck's background, and the answer says so", async () => {
  const id = await deck();
  assert.equal(await ground(id), "#ffffff");
  const r = JSON.parse(await T.call("edit_file", { id, path: "project/theme.css", edits: [{ find: ":root {", replace: ":root {\n  --slide-bg: #ffc82e;" }] }));
  assert.equal(r.background, "#ffc82e");
  assert.equal(await ground(id), "#ffc82e");
  // a colour of the theme's own, by its name
  await T.call("edit_file", { id, path: "project/theme.css", edits: [{ find: "--slide-bg: #ffc82e;", replace: "--night: #10243a; --slide-bg: var(--night);" }] });
  assert.equal(await ground(id), "#10243a");
});

test("a whole theme.css too; one that says nothing new of it leaves what the user picked", async () => {
  const id = await deck();
  const css = await T.call("read_file", { id, path: "project/theme.css" }).then(() => fetch(`${server.url}/a/${id}/files/project/theme.css`)).then((r) => r.text());
  await T.call("write_file", { id, path: "project/theme.css", content: css.replace(":root {", ":root {\n  --slide-bg: #f1f5f0;") });
  assert.equal(await ground(id), "#f1f5f0");
  await T.call("deck_ops", { id, ops: [{ op: "deck.update", background: "#223344" }] });       // as the page's own Background does
  const r = JSON.parse(await T.call("edit_file", { id, path: "project/theme.css", edits: [{ find: "/* The deck's theme", replace: "/* This deck's theme" }] }));
  assert.equal(r.background, undefined);
  assert.equal(await ground(id), "#223344");
});
