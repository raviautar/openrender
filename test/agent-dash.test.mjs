// A dashboard's agent: a look by its name has its colours, a draft is started and written in one call, a source is tried
// before it is saved, an older version is read, and many rows come a page at a time.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { resolveLook, LOOKS, DEFAULT_LOOK } from "../viewer/dash-looks.js";

let S, T, id;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  T = makeTools({ link: (p) => p, agent: () => "Tester", client: { async call(method, p, body, { raw = false, type } = {}) {
    const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  } } });
  id = (await ok("create_artifact", { type: "dashboard", title: "D" })).id;
});
after(async () => { await S.stop(); });
const ok = async (name, args) => { const s = await T.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const refused = (name, args, ...res) => assert.rejects(T.call(name, args), (e) => { assert.ok(e instanceof ToolError, e.stack); for (const re of res) assert.match(e.message, re); return true; });
const look = async () => (await (await fetch(`${S.url}/api/artifacts/${id}/dash`)).json()).look;
const write = (op, path, data) => T.call("edit_dashboard", { id, writes: [{ op, path, data }] });

test("a look by its name is that look, and one nobody has is refused", async () => {
  await write("set", "dash/look", { system: { name: "sky" } });
  assert.deepEqual(resolveLook(await look()).light.charts, LOOKS.find((l) => l.system.name === "Sky").light.charts);
  await write("update", "dash/look", { system: { name: "Harbor" }, tweaks: { chartColors: "Ocean", corners: 4 } });
  assert.equal(resolveLook(await look()).light.ground, LOOKS[0].light.ground);
  assert.equal((await look()).tweaks.chartColors, "Ocean");
  await write("update", "dash/look", { system: { name: "Default look" } });
  assert.equal(resolveLook(await look()).light.ground, DEFAULT_LOOK.light.ground);
  assert.equal((await look()).tweaks.corners, 4, "the person's tweaks stay");
  await refused("edit_dashboard", { id, writes: [{ op: "update", path: "dash/look", data: { system: { name: "Harbour" } } }] }, /no look "Harbour": it is Harbor, Iris, Sky/);
  await refused("edit_dashboard", { id, writes: [{ op: "update", path: "dash/look", data: { tweaks: { shadow: 1, pageColor: "Purple" } } }] }, /tweaks has no shadow/, /pageColor is Default, White/);
});

test("a look from before looks were checked comes back with an undo, as it was", async () => {
  const old = { system: { name: "House" }, fonts: { body: "Georgia" } };
  await fetch(`${S.url}/api/artifacts/${id}/dash/write`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ writes: [{ op: "set", path: "dash/look", data: old }] }) });
  const was = await look();
  assert.equal(was.system.name, "House");
  const { bases } = await (await fetch(`${S.url}/api/artifacts/${id}/dash`)).json();
  await ok("edit_dashboard", { id, writes: [{ op: "set", path: "dash/look", data: { system: { name: "Sky" } }, base: bases["dash/look"] }] });
  await ok("undo_change", { id, writes: 1 });
  assert.deepEqual(await look(), was);
});

test("a draft is started and written in one call, and the page stays as it is", async () => {
  await write("set", "files/index.html", { text: "<h1>Page</h1>" });
  const r = await ok("edit_dashboard", { id, new_draft: { kind: "scrollyteller" }, writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>Story</h1>" } }] });
  assert.match(r.written[0], /^drafts\/\w+\/files\/index\.html$/);
  const d = await T.call("get_dashboard", { id, draft: r.draft.split("/")[1] });
  assert.match(d, /--- files\/index\.html ---\n<h1>Page/);
  assert.match(d, /<h1>Story/);
  // one of its own isn't saved yet: another isn't started over it
  await refused("edit_dashboard", { id, new_draft: { kind: "visual-short" } }, /not saved yet/, /replace/);
  await refused("edit_dashboard", { id, new_draft: { kind: "poster" } }, /kind is one of/);
  await refused("edit_dashboard", { id, new_draft: {}, writes: [{ op: "set", path: "dash/meta", data: {} }] }, /with new_draft a path is/);
});

test("a source is tried before it is saved, many rows come a page at a time, long ones cut", async () => {
  const rows = Array.from({ length: 30 }, (_, i) => `${i + 1},${"x".repeat(i === 0 ? 900 : 3)}`).join("\n");
  const up = await ok("upload_dashboard_file", { id, name: "n.csv", text: `n,t\n${rows}\n` });
  const source = { kind: "file", url: up.url, name: "n.csv", format: "csv" };
  let q = await ok("query_source", { id, dataset: "new", source, limit: 2 });
  assert.equal(q.rows, 30);
  assert.match(JSON.stringify(q.first[0]), /900 characters; limit 1 shows it whole/);
  await refused("query_source", { id, dataset: "new" }, /no dataset new; there is none yet/);
  await write("set", "datasets/n", { source });
  q = await ok("query_source", { id, dataset: "n", limit: 5, offset: 28 });
  assert.equal(q.from_row_29.length, 2);
  await refused("query_source", { id, dataset: "nope" }, /the datasets are n/);
});

test("an older version is read without bringing it back", async () => {
  const [{ version: v }] = await ok("list_versions", { id });
  const s = await T.call("get_dashboard", { id, version: v });
  assert.match(s, /as it was in version/);
  await refused("get_dashboard", { id, version: "nope" }, /no version nope/);
});

test("a saved row that was there is said to be replaced, and undo brings it back", async () => {
  await fetch(`${S.url}/api/artifacts/${id}/dash/rows`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "set", path: "notes/a", data: { text: "mine" } }) });
  assert.equal((await ok("edit_dashboard", { id, writes: [{ op: "set", path: "data/notes/b", data: { text: "new" } }] })).replaced, undefined);
  assert.match((await ok("edit_dashboard", { id, writes: [{ op: "set", path: "data/notes/a", data: { text: "over" } }] })).replaced, /data\/notes\/a held a saved row/);
  await ok("undo_change", { id, writes: 1 });
  await ok("edit_dashboard", { id, writes: [{ op: "set", path: "datasets/notes", data: { source: { kind: "store", path: "notes" } } }] });
  assert.match(JSON.stringify(await ok("query_source", { id, dataset: "notes" })), /mine/);
});
