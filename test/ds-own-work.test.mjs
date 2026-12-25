// A design system an agent made from a code folder is its own work: it goes on writing there without reading each file
// first. And get_design_system shows the README whole, so that is a read of it. What the user wrote since is still kept.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, dir;
const call = async (method, p, body, { raw, type } = {}) => {
  const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
  if (!res.ok) { const data = await res.json().catch(() => ({})); throw Object.assign(new ToolError(data.error || String(res.status)), { status: res.status, data }); }
  return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
};
const chat = () => makeTools({ client: { call }, link: (p) => p, agent: () => "Agent" });
before(async () => {
  S = await startServer({ watch: false, browser: null });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-ds-own-"));
  fs.writeFileSync(path.join(dir, "styles.css"), ":root{--ink:#14323d;--paper:#f4f1ea;--tide:#0f7c86;--gap-1:4px;--gap-2:8px}\n");
});
after(async () => { fs.rmSync(dir, { recursive: true, force: true }); await S.stop(); });
const synced = async (T) => /\((\w+)\) from/.exec(await T.call("sync_design_system", { folder: dir }))[1];

test("after sync_design_system the agent writes the README and the tokens it just made, without a read first", async () => {
  const T = chat(), id = await synced(T);
  assert.match(await T.call("write_design_system", { id, files: { "README.md": "# Tidepool\nText is ink on paper.\n" } }), /^Wrote \d+ file/);
  await T.call("delete_artifact", { id });
});

test("get_design_system shows the README and gives its base: a chat that read it there may write it", async () => {
  const id = await synced(chat()), T = chat();
  const text = await T.call("get_design_system", { id });
  assert.match(text, /README\.md's base: \w+/);
  assert.match(await T.call("write_design_system", { id, files: { "README.md": "# Read, then written\n" } }), /^Wrote \d+ file/);
  // a chat that read nothing is still asked to
  await assert.rejects(chat().call("write_design_system", { id, files: { "README.md": "# Blind\n" } }), /isn't clear which state of it you worked from/);
  // and what the user wrote after the read is kept
  const U = chat();
  await U.call("get_design_system", { id });
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "README.md": "# The user's own words\n" } });
  await assert.rejects(U.call("write_design_system", { id, files: { "README.md": "# Over them\n" } }), /changed since you read it/);
});

test("a save of its own in between, which stamps the index and writes the README's generated part, leaves the bases it read good", async () => {
  const id = await synced(chat()), T = chat();
  const base = async (p) => /base: (\w+)/.exec((await T.run("get_design_system", { id, path: p })).map((x) => x.text).join("\n"))[1];
  const index = await base("design-system.json"), readme = await base("README.md");
  await T.call("edit_file", { id, path: "project/tokens.json", edits: [{ find: "#0f7c86", replace: "#0a6a74" }] });
  await T.call("write_design_system", { id, files: { "components/Button/README.md": "The one action of a screen.\n" } });
  assert.notEqual(await base("design-system.json"), index, "the save stamped it");
  // the bases from before, given as they were read
  assert.match(await T.call("write_design_system", { id, bases: { "design-system.json": index, "README.md": readme }, files: { "design-system.json": { title: "Tides", groups: ["Actions"] }, "README.md": "# Tides\n" } }), /^Wrote \d+ file/);
  // somebody's own words in between still count
  const again = await base("README.md");
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "README.md": "# Tides\nThe user's line.\n" } });
  await assert.rejects(T.call("write_design_system", { id, bases: { "README.md": again }, files: { "README.md": "# Mine\n" } }), /changed since you read it/);
});

test("tokens.json given as JSON, not as its text, is taken", async () => {
  const T = chat(), id = JSON.parse(await T.call("create_artifact", { type: "design-system", title: "Rye" })).id;
  const tokens = { name: "Rye", color: { themes: [{ id: "light", name: "Light" }], tokens: [{ name: "crust", value: "#4a1f13" }] } };
  assert.match(await T.call("write_design_system", { id, files: { "tokens.json": tokens } }), /Nothing skipped/);
  assert.deepEqual(JSON.parse((await T.call("get_design_system", { id, path: "tokens.json" })).replace(/\n\nbase: [\s\S]*$|^base: .*\n+/, "")), tokens);
});

test("a new system's tokens go in after a first card or a font, without a read; the font stays listed", async () => {
  const T = chat(), make = async () => JSON.parse(await T.call("create_artifact", { type: "design-system", title: "Rye" })).id;
  const tokens = (more = {}) => JSON.stringify({ color: { themes: [{ id: "light", name: "Light" }], tokens: [{ name: "crust", value: { light: "#7a4a21" } }] }, ...more });
  const card = '<!-- @dsCard group="Test" height=100 -->\n<p>One</p>', read = async (id, p) => (await T.call("get_design_system", { id, path: p }));
  const a = await make();
  await T.call("write_design_system", { id: a, files: { "components/Specimen/preview.html": card } });
  assert.match(await T.call("write_design_system", { id: a, files: { "components/Specimen/preview.html": null, "tokens.json": tokens() } }), /^Wrote 1 file, removed 1/);
  const b = await make(), font = Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(200)]);
  await T.call("upload_design_system_asset", { id: b, path: "fonts/Rye-Bold.woff2", base64: font.toString("base64") });
  assert.match(await T.call("write_design_system", { id: b, files: { "tokens.json": tokens({ type: { families: { head: "Rye" }, groups: [] } }) } }), /keeps the fonts put in before \(type\.fonts: Rye\)/);
  assert.match(await read(b, "tokens.json"), /fonts\/Rye-Bold\.woff2/);
  // once there are tokens in it, another chat still has to read it
  await assert.rejects(chat().call("write_design_system", { id: b, files: { "tokens.json": tokens() } }), /isn't clear which state of it you worked from/);
});

test("write_design_system takes files from this computer, many in one call; one that isn't there refuses all of it", async () => {
  const T = chat(), id = JSON.parse(await T.call("create_artifact", { type: "design-system", title: "Icons" })).id, files = {};
  for (const n of ["lamp", "kettle", "radio"]) { fs.writeFileSync(path.join(dir, `${n}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><title>${n}</title></svg>`); files[`assets/Things/${n}.svg`] = { from: path.join(dir, `${n}.svg`) }; }
  assert.match(await T.call("write_design_system", { id, files: { ...files, "components/bundle.css": ".a{color:var(--ink)}" } }), /^Wrote 4 files/);
  assert.match(await T.call("get_design_system", { id, path: "assets/Things/kettle.svg" }), /<title>kettle<\/title>/);
  await assert.rejects(T.call("write_design_system", { id, files: { "assets/Things/bike.svg": { from: path.join(dir, "bike.svg") }, "README.md": "# Icons" } }), /^Error: Nothing was written: assets\/Things\/bike\.svg: there is no file/);
});

test("screenshots put in first don't stand in the way of the first write, also in a chat that remembers nothing", async () => {
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const { id } = await call("POST", "/api/artifacts", { type: "design-system", title: "From pictures" });
  await chat().call("upload_design_system_asset", { id, path: "assets/Screens/1.png", base64: PNG });
  await chat().call("upload_design_system_asset", { id, path: "assets/Screens/2.png", base64: PNG });
  const index = JSON.stringify({ title: "From pictures", namespace: "pics", groups: ["Actions"] });
  assert.match(await chat().call("write_design_system", { id, files: { "design-system.json": index, "README.md": "# Pictures\n" } }), /^Wrote/);
  // written by hand since, it is read first
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "design-system.json": JSON.stringify({ title: "From pictures", namespace: "pics", groups: ["Screens", "Actions"] }) }, client: "page" });
  await assert.rejects(chat().call("write_design_system", { id, files: { "design-system.json": index } }), /isn't clear which state of it you worked from/);
});
