// A dashboard and a code render saved as files by an agent: the same file a person's Export menu gives, by way of the
// page itself. What needs a browser is skipped where there is none.

import { test, before, after } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { downloaded } from "../mcp/file-tools.mjs";
import { findBrowser } from "../lib/thumbs.mjs";

const browser = findBrowser(), needs = { skip: browser ? false : "no Chrome on this computer" };
const out = fs.mkdtempSync(path.join(os.tmpdir(), "or-files-"));
let S, T, dash;
before(async () => {
  S = await startServer({ watch: false, browser });
  const client = {
    async call(method, p, body, { raw = false, type, file = false } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      if (file) return { body: Buffer.from(await res.arrayBuffer()), ...downloaded(res.headers) };
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
  dash = (await ok("create_artifact", { type: "dashboard", title: "Harbour / sales" })).id;
  const up = await ok("upload_dashboard_file", { id: dash, name: "sales.csv", text: "month,boats\nJan,12\nFeb,19\n" });
  const url = up.url || /\/_blob\/\w+/.exec(JSON.stringify(up))[0];
  await ok("edit_dashboard", { id: dash, writes: [
    { op: "set", path: "datasets/sales", data: { title: "Sales", source: { kind: "file", url, name: "sales.csv", format: "csv" } } },
    { op: "set", path: "files/index.html", data: { text: "<main><h1>Boats sold</h1><p id=\"n\"></p></main><script>openrender.data('sales').then((r) => { document.getElementById('n').textContent = r.rows.length; })</script>" } },
  ] });
});
after(async () => { await S.stop(); fs.rmSync(out, { recursive: true, force: true }); });

const ok = async (name, args) => { const s = await T.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const refused = (name, args, ...res) => assert.rejects(T.call(name, args), (e) => { assert.ok(e instanceof ToolError, e.stack); for (const re of res) assert.match(e.message, re); return true; });
const saved = async (args) => { const said = await T.call("export_artifact", { path: out + "/", ...args }), at = /as (.+) \(\d+ KB/.exec(said)[1]; return { at, body: fs.readFileSync(at), said }; };

test("a dashboard's source as CSV, and a code file as itself", async () => {
  const c = await saved({ id: dash, format: "csv" });
  assert.match(path.basename(c.at), /^Harbour _ sales - sales( \(\d+\))?\.csv$/);
  assert.match(c.body.toString(), /month,boats\r?\nJan,12/);
  await refused("export_artifact", { id: dash, format: "csv", source: "nope", path: out }, /no source nope: give source, one of sales/);
  await refused("export_artifact", { id: dash, format: "xlsx", path: out }, /a dashboard exports as html, pdf, csv, png, not xlsx/);
  const { id } = await ok("create_code", { kind: "code", language: "python", title: "Tides", code: "print('tide')\n" });
  const f = await saved({ id });
  assert.match(f.at, /Tides\.py$/);
  assert.equal(f.body.toString(), "print('tide')\n");
  await refused("export_artifact", { id, format: "png", path: out }, /this one is saved as file, not png/);
});

test("a source of more rows than a dashboard takes says so with the file too", async () => {
  const { id } = await ok("create_artifact", { type: "dashboard", title: "Long" }), up = await ok("upload_dashboard_file", { id, name: "long.csv", text: `n\n${"1\n".repeat(60000)}` });
  await ok("edit_dashboard", { id, writes: [{ op: "set", path: "datasets/long", data: { source: { kind: "file", url: up.url, name: "long.csv", format: "csv" } } }, { op: "set", path: "files/index.html", data: { text: "<h1 id=\"n\">Long</h1><script>openrender.data('long').then((r) => { document.getElementById('n').textContent = r.rows.length; })</script>" } }] });
  const cut = /The rows of long after the first 50,000: there are more than came in, so a total of these isn't the whole\./;
  assert.match((await saved({ id, format: "csv" })).said, cut);
  if (browser) assert.match((await saved({ id, format: "html" })).said, cut);
  assert.doesNotMatch((await saved({ id: dash, format: "csv" })).said, /The rows of/);
});

test("a dashboard as one page that works on its own, with its rows in it, and as a PDF", needs, async () => {
  const h = (await saved({ id: dash, format: "html" })).body.toString();
  assert.match(h, /Boats sold/);
  assert.match(h, /"Feb"/);
  assert.ok(!h.includes(S.url), "nothing in it points back at the server");
  const p = await saved({ id: dash, format: "pdf" });
  assert.equal(p.body.subarray(0, 5).toString(), "%PDF-");
  assert.ok(p.body.length > 3000);
});

test("a diagram as SVG and PNG, an SVG as PNG, and why when it can't be drawn", needs, async () => {
  const { id } = await ok("create_code", { kind: "mermaid", title: "Flow", code: "graph TD\n  A[Dock] --> B[Sail]\n" });
  assert.match((await saved({ id, format: "svg" })).body.toString(), /<svg[\s\S]*Dock/);
  assert.equal((await saved({ id, format: "png" })).body.subarray(1, 4).toString(), "PNG");
  const svg = await ok("create_code", { kind: "svg", title: "Mark", code: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"40\" height=\"40\"><circle cx=\"20\" cy=\"20\" r=\"18\" fill=\"#e4572e\"/></svg>" });
  assert.equal((await saved({ id: svg.id, format: "png" })).body.subarray(1, 4).toString(), "PNG");
});

test("without a browser it says what is missing", async () => {
  const S2 = await startServer({ watch: false, browser: null });
  try {
    const a = await (await fetch(`${S2.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "data", title: "x" }) })).json();
    const r = await fetch(`${S2.url}/api/artifacts/${a.id}/export?format=pdf`);
    assert.equal(r.status, 501);
    assert.match((await r.json()).error, /needs Google Chrome or Chromium/);
  } finally { await S2.stop(); }
});
