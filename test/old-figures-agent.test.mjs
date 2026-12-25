// An agent's export_artifact of a deck or a doc whose figures from a sheet the sheet has changed since: the answer says so,
// in the words the page asks with before a file goes out (viewer/old-figures.js), and nothing in the render changes; the
// file has them as they were. When everything matches, not a word. Made-up numbers.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { makeTools } from "../mcp/tools.mjs";
import { writeChart, readChart } from "../viewer/doc-art.js";

let S, T, dir;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  const client = { async call(method, p, body, o = {}) {
    const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).error || String(r.status)), { status: r.status });
    if (o.file) return { body: Buffer.from(await r.arrayBuffer()), name: /filename="?([^";]+)/.exec(r.headers.get("content-disposition") || "")?.[1] || "out.bin", left: [], headers: r.headers };
    return o.raw ? Buffer.from(await r.arrayBuffer()) : r.json();
  } };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-old-figures-"));
});
after(async () => { fs.rmSync(dir, { recursive: true, force: true }); await S.stop(); });

const call = async (p, body, method = body ? "POST" : "GET") => { const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); assert.ok(r.ok, `${p}: ${r.status}`); return r.json(); };
async function sheet() {
  const rid = (await call("/api/artifacts", { type: "sheet", title: "Made-up bakery sales" })).id;
  await call(`/api/artifacts/${rid}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Month", "Bread"], ["Jan", 10], ["Feb", 20]] }, { op: "chart.add", type: "bar", range: "A1:B3", title: "Bread by month", id: "c1" }] });
  return { rid, sid: (await call(`/api/artifacts/${rid}/sheet/values?range=A1`)).sheet.id };
}

test("a doc: export_artifact says a chart no longer matches its sheet, and leaves the doc as it was", async () => {
  const { rid, sid } = await sheet();
  const doc = (await call("/api/artifacts", { type: "doc", title: "Bakery report" })).id, tab = (await call(`/api/artifacts/${doc}/doc`)).tabs[0].id;
  const md = `# Report\n\n\`\`\`chart\n${writeChart({ type: "bar", title: "Bread by month", id: "k1", from: `${rid}/${sid}/c1`, rows: [["Month", "Bread"], ["Jan", "10"], ["Feb", "20"]] })}\n\`\`\`\n`;
  await call(`/api/artifacts/${doc}/doc/tabs/${tab}`, { markdown: md }, "PUT");
  const out = () => T.call("export_artifact", { id: doc, format: "md", path: `${dir}/` });
  assert.doesNotMatch(await out(), /no longer match/, "all matches: not a word");
  await call(`/api/artifacts/${rid}/sheet/ops`, { ops: [{ op: "cells.set", at: "B3", values: [[25]] }] });
  const said = await out();
  assert.match(said, /A chart in this doc no longer matches its sheet “Made-up bakery sales”: the chart “Bread by month”\. The file has them as they were\. Tell the user: its page takes the sheet's numbers in with one press/, said);
  const now = (await call(`/api/artifacts/${doc}/doc/tabs/${tab}`)).markdown;
  assert.deepEqual(readChart(/```chart\n([\s\S]*?)\n```/.exec(now)[1]).rows, [["Month", "Bread"], ["Jan", "10"], ["Feb", "20"]], "nothing changed in the doc");
});

test("a deck: export_artifact names the slide and the chart that no longer match their sheet", async () => {
  const { rid } = await sheet();
  const { id } = JSON.parse(await T.call("create_artifact", { type: "slides", title: "Bakery talk" }));
  await T.call("add_slide", { id, html: `<h2 class="t-h2">Bread</h2><svg width="1400" height="600" data-oa-chart='{"type":"bar","title":"Bread by month","from":{"sheet":"${rid}","range":"A1:B3"}}'></svg>` });
  const out = () => T.call("export_artifact", { id, format: "html", path: `${dir}/` });
  assert.doesNotMatch(await out(), /no longer match/, "all matches: not a word");
  await call(`/api/artifacts/${rid}/sheet/ops`, { ops: [{ op: "cells.set", at: "B3", values: [[25]] }] });
  const said = await out();
  assert.match(said, /A chart on slide 1 no longer matches its sheet “Made-up bakery sales”: slide 1: the chart “Bread by month”\. The file has them as they were\./, said);
});
