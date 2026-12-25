// A file sent out from here and handed to an agent goes back onto its render, unless the agent gives it a title of its
// own: February's hours as "Hours March" is a new sheet (it went onto February, and the title was dropped without a word).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, T, dir;
const call = async (method, p, body, { raw, type } = {}) => {
  const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
  if (!res.ok) { const data = await res.json().catch(() => ({})); throw Object.assign(new ToolError(data.error || String(res.status)), { status: res.status, data }); }
  return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
};
before(async () => {
  S = await startServer({ watch: false, browser: null });
  T = makeTools({ client: { call }, link: (p) => p, agent: () => "Agent" });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-title-"));
});
after(async () => { fs.rmSync(dir, { recursive: true, force: true }); await S.stop(); });
const sent = async (id, name, url) => { const f = path.join(dir, name); fs.writeFileSync(f, await call("GET", `/api/artifacts/${id}/${url}`, null, { raw: true })); return f; };
const list = async () => (await call("GET", "/api/artifacts")).map((a) => a.title).filter((t) => t !== "Demo canvas").sort();

test("an Excel file of a sheet: with a title of its own a new sheet, with none or the sheet's own back onto it", async () => {
  const { id } = JSON.parse(await T.call("create_artifact", { type: "sheet", title: "Hours February" }));
  await T.call("set_cells", { id, at: "A1", values: [["Who", "Hours"], ["Noor", 32]] });
  const file = await sent(id, "Hours February.xlsx", "sheet/export?format=xlsx");
  assert.match(await T.call("import_file", { path: file, title: "Hours March" }), /^Made the sheet "Hours March"/);
  assert.deepEqual(await list(), ["Hours February", "Hours March"]);
  for (const title of [undefined, "hours february"]) assert.doesNotMatch(await T.call("import_file", { path: file, ...(title ? { title } : {}) }), /^Made the sheet/);
  assert.deepEqual(await list(), ["Hours February", "Hours March"]);
});

test("a Word file of a doc, by way of the server, and a person's import, which says new itself", async () => {
  const { id } = JSON.parse(await T.call("create_artifact", { type: "doc", title: "House rules" }));
  await T.call("write_doc", { id, markdown: "# House rules\n\nShoes off." });
  await T.call("edit_doc", { id, suggest: true, edits: [{ find: "Shoes off.", replace: "Shoes off, please." }] });
  const file = await sent(id, "House rules.docx", "doc/export?format=docx");
  await T.call("import_file", { path: file, title: "Cottage rules" });
  assert.ok((await list()).includes("Cottage rules"));
});
