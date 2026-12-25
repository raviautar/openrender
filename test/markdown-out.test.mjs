// A Markdown file kept as a code render goes out as a doc does (Word, HTML, and PDF where there is a browser), and is
// turned into a doc: its first heading the title, its text as it is, the file itself unchanged. Other code isn't.

import test from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { exportUrl } from "../mcp/file-tools.mjs";
import { targetsOf, cantTurn } from "../viewer/turn-into.js";
import { readMarkdown } from "../lib/doc-in.mjs";

const MD = "# Bed notes\n\nThe north bed is **dry** in May.\n\n- Water it at seven\n- Mulch it in July\n\n| Bed | Crop |\n| --- | --- |\n| North | Beans |\n\n![The bed](photos/bed.png)\n";

test("a Markdown file: Word and HTML, and a doc made of it", async (t) => {
  const s = await startServer({ watch: false, browser: null });
  t.after(() => s.stop());
  const client = { async call(method, p, body) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status, data: j }); } return r.json(); } };
  const T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
  const make = async (title, language, code) => { const a = await client.call("POST", "/api/artifacts", { type: "code", kind: "code", language, title }); await client.call("PUT", `/api/artifacts/${a.id}/code`, { text: code }); return a.id; };
  const id = await make("notes.md", "markdown", MD), js = await make("app.js", "javascript", "const a = 1;\n");

  const get = async (of, format) => { const r = await fetch(`${s.url}/api/artifacts/${of}/doc/export?format=${format}`); return { status: r.status, name: decodeURIComponent(r.headers.get("content-disposition") || ""), body: Buffer.from(await r.arrayBuffer()) }; };
  let r = await get(id, "html");
  assert.equal(r.status, 200, String(r.body));
  const html = String(r.body);
  assert.equal(html.match(/Bed notes<\/h1>/g)?.length, 1, "its title once");
  assert.match(html, /<strong>dry<\/strong>/); assert.match(html, /<td[^>]*>(<p>)?Beans/); assert.match(html, /Mulch it in July/);
  r = await get(id, "docx");
  assert.equal(r.status, 200);
  assert.match(r.name, /Bed notes\.docx/);
  assert.equal(r.body.subarray(0, 2).toString(), "PK");
  r = await get(js, "docx");
  assert.equal(r.status, 400);
  assert.match(String(r.body), /only a Markdown file goes out as Word, PDF or HTML/);

  // By an agent (and by hand, the ··· menu's Turn into): a doc beside it.
  const made = JSON.parse(await T.call("turn_into", { id, to: "doc" }));
  assert.equal(made.type, "doc"); assert.equal(made.title, "Bed notes", "its heading, which stands on the doc's page");
  assert.match(JSON.stringify(made.left), /photos\/bed\.png/);
  const d = await client.call("GET", `/api/artifacts/${made.id}/doc`), text = (await client.call("GET", `/api/artifacts/${made.id}/doc/tabs/${d.tabs[0].id}`)).markdown;
  assert.match(text, /^The north bed is \*\*dry\*\* in May\./); assert.match(text, /\| North \| Beans \|/);
  assert.equal((await client.call("GET", `/api/artifacts/${id}/code`)).text, MD, "the file is as it was");
  assert.equal((await client.call("GET", `/api/artifacts/${made.id}`)).origin.duplicatedFrom, id, "the doc says what it is based on");
  await assert.rejects(T.call("turn_into", { id: js, to: "doc" }), /A code render can't be turned into anything yet.*a Markdown file into a doc/);
  await assert.rejects(T.call("turn_into", { id, to: "slides" }), /A Markdown file can be turned into a doc, not slides/);
});

test("which files, and what the agent's export asks for", () => {
  assert.deepEqual(targetsOf("code", { language: "markdown" }), ["doc"]);
  assert.deepEqual(targetsOf("code", { language: "python" }), []);
  assert.deepEqual(targetsOf("code"), []);
  assert.equal(cantTurn("code", "doc", { language: "markdown" }), null);
  assert.equal(exportUrl({ id: "x", type: "code", title: "notes.md" }, { format: "docx" }).url, "/api/artifacts/x/doc/export?format=docx");
  assert.equal(readMarkdown("---\ntitle: Plan\n---\n\nHello\n").title, "Plan");
  assert.equal(readMarkdown("Hello\n", { file: "to do.md" }).title, "to do");
});
