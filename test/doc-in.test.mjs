// A Markdown file as a page: brought in as a doc (lib/doc-in.mjs), its text as it was written, its title from the file,
// and a file that isn't text refused with nothing left behind. The way in on the home page: home-page.test.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { makeFileTools } from "../mcp/file-tools.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const bring = async (name, body, more = "") => {
  const r = await fetch(`${S.url}/api/artifacts/import?file=${encodeURIComponent(name)}${more}`, { method: "POST", headers: { "content-type": "application/zip" }, body });
  return { status: r.status, ...(await r.json()) };
};
const textOf = async (id) => (await (await fetch(`${S.url}/api/artifacts/${id}/doc/tabs/t1`)).json()).markdown;
const count = async () => (await (await fetch(`${S.url}/api/artifacts`)).json()).length;

const BODY = "Some *words* with a [link](https://example.com).\n\n* one\n* two\n\n| A | B |\n|:--|--:|\n| 1 | 2 |\n\n```js\nlet x = 1;\n```\n\n<script>alert(1)</script>\n";

test("a .md is a doc: its first heading the title, the rest as it was written", async () => {
  const r = await bring("README.md", `# My **project**\n\n${BODY}`);
  assert.deepEqual([r.status, r.type, r.title, r.skipped], [201, "doc", "My project", []]);
  assert.equal(await textOf(r.id), BODY);
  // And out again as it came in.
  const out = await (await fetch(`${S.url}/api/artifacts/${r.id}/doc/export?format=md`)).text();
  const again = await bring("again.md", out);
  assert.equal(again.title, "My project");
  assert.equal(await textOf(again.id), BODY);
  const page = await (await fetch(`${S.url}/api/artifacts/${r.id}/doc/export?format=html`)).text();
  assert.ok(!page.includes("<script>alert(1)"), "HTML in it shows as words");
});

test("a doc with what only OpenRender has says what its Markdown file leaves out, and nothing more", async () => {
  const left = async (md, tabs = 1) => {
    const { id } = await (await fetch(`${S.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "doc", title: "D" }) })).json();
    const put = (t, markdown) => fetch(`${S.url}/api/artifacts/${id}/doc/tabs/${t}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ markdown }) });
    await put("t1", md);
    if (tabs > 1) await fetch(`${S.url}/api/artifacts/${id}/doc/tabs`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Two" }) });
    const res = await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=md`);
    return JSON.parse(decodeURIComponent(res.headers.get("x-openrender-left-out") || "%5B%5D")).map((l) => l.what);
  };
  assert.deepEqual(await left(BODY), []);
  assert.deepEqual(await left("> [!warning] Careful now\n\n\\newpage\n\nx\n"), [], "said another way, and all of it there");
  assert.deepEqual(await left("[[toc]]\n\n# One\n\nA [red]{color=red} word.\n\nMiddle. {align=center}\n\n| A | B |\n|---|---|\n| 1 | 2 |\n{header=off width=full}\n"), ["The contents list", "Colours and fonts", "Alignment and spacing", "A table's own settings"]);
  assert.deepEqual(await left("x\n", 2), ["The doc's tabs"]);
});

test("the title: asked for, then the settings at the top, then the heading, then the file's name", async () => {
  assert.equal((await bring("a.md", "# Heading\n\nx", "&title=Asked")).title, "Asked");
  const front = await bring("a.markdown", "---\ntitle: \"From the settings\"\ntags: [a]\n---\n\n# Another heading\n\nx\n");
  assert.equal(front.title, "From the settings");
  assert.match(await textOf(front.id), /^---\ntitle: "From the settings"\ntags: \[a\]\n---\n\n# Another heading\n/);
  assert.equal((await bring("notes/Meeting notes.md", "No heading here.\n\n# Later\n")).title, "Meeting notes");
  assert.equal((await bring("Empty.md", "")).title, "Empty");
});

test("Windows and Mac files read the same, and pictures beside the file are named", async () => {
  const w = await bring("w.md", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("# Größe\r\n\r\nOne\r\ntwo\r\n")]));
  assert.equal(w.title, "Größe");
  assert.equal(await textOf(w.id), "One\ntwo\n");
  const u = await bring("u.md", Buffer.from("\ufeff# Wide\n\nyes\n", "utf16le"));
  assert.equal(u.title, "Wide");
  const p = await bring("p.md", "![a](img/one.png)\n\nand ![b](two.png) in a line, ![c](https://example.com/c.png)\n\n![a](img/one.png)\n");
  assert.deepEqual(p.skipped, ["2 pictures are named in the file but didn't come with it: img/one.png, two.png. Add them by hand."]);
});

test("a file that isn't text, or is too big, is refused and leaves nothing", async () => {
  const was = await count();
  const png = await bring("p.md", Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0, 1, 2, 3, 4, 5]));
  assert.equal(png.status, 400);
  assert.match(png.error, /isn't text/);
  assert.equal((await bring("big.md", Buffer.alloc((5 << 20) + 1, 97))).status, 413);
  assert.equal(await count(), was);
});

test("sent again with the same id it is there once", async () => {
  const was = await count(), id = "&mid=markdown-once";
  const a = await bring("once.md", "# Once\n\nx\n", id), b = await bring("once.md", "# Once\n\nx\n", id);
  assert.equal(a.id, b.id);
  assert.equal(await count(), was + 1);
});

test("for agents: import_doc, and openrender import goes by the file's name", async () => {
  const file = path.join(S.base, "plan.md");
  fs.writeFileSync(file, "# The plan\n\nGo now.\n\n![map](map.png)\n");
  const client = { call: (m, p, b) => fetch(S.url + p, { method: m, body: b }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; }) };
  const make = (platform) => makeFileTools({ client, link: (u) => `http://or.test${u}`, agent: () => "Codex", platform, ToolError: Error }).handlers;
  assert.match(await make().import_doc({ path: file }), /^Made the doc "The plan" \(\w+\): \d+ words\nhttp:\/\/or\.test\/a\/\w+\nTell the user: A picture is named in the file but didn't come with it: map\.png/);
  await assert.rejects(make("hosted").import_doc({ path: file }), /can't be read from here: send it in the call/);
  const out = await new Promise((done, fail) => execFile(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), "import", file], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "" } }, (e, o) => (e ? fail(e) : done(o))));
  assert.match(out, /^Made the doc "The plan"/);
});
