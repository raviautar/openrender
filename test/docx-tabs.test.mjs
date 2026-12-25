// Tabs in a Word file stay tabs (opening hours in a column), out to Word and back: put in, taken out, two in a row, at
// a line's start and end, in a table's cell, beside a changed figure, inside tracked words, and a file whose tab was
// written inside its words (as the version before wrote it). Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readZip, zip } from "../lib/zip.mjs";
import { readDocx } from "../lib/docx-in.mjs";
import { parseDoc, serializeDoc, docHtml } from "../viewer/doc-md.js";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const j = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
const A = 'w:author="Mila Okafor" w:date="2026-12-20T10:00:00Z"';
let n = 100;
const at = () => `w:id="${++n}" ${A}`;
const out = async (id) => Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`)).arrayBuffer());
const xmlOf = (buf) => readZip(buf).find((f) => f.name === "word/document.xml").data.toString("utf8");
const edit = (buf, fn) => { const files = readZip(buf), d = files.find((f) => f.name === "word/document.xml"); d.data = Buffer.from(fn(d.data.toString("utf8"))); return zip(files); };
const back = async (buf) => (await fetch(`${S.url}/api/artifacts/import?file=back.docx`, { method: "POST", body: buf })).json();
const doc = async (md) => { const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Hours" }); await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: md }); return a.id; };
const md = async (id) => (await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).body.markdown;
const acceptAll = async (id) => { const items = (await j("GET", `/api/artifacts/${id}/doc/suggestions`)).body.items; for (const s of items.filter((s) => !s.unsure)) await j("POST", `/api/artifacts/${id}/doc/suggestions/${s.id}/accept`, {}); return items; };
const T = "w:t xml:space=\"preserve\"";

const HOURS = "## Opening hours\n\nMonday to Friday\t7:00 to 18:00\n\nSaturday\t\t8:00 to 16:00\n\n&#9;Closed on Sunday&#9;\n\n| Day | Hours |\n| --- | --- |\n| Market\tday | 6:00\t12:00 |\n\nRent\t1.250 a month\n";

test("in the doc's Markdown a tab stays a tab, also at a line's start and end, and on paper it is a tab", () => {
  const b = parseDoc(HOURS);
  assert.equal(b[1].inl[0].text, "Monday to Friday\t7:00 to 18:00");
  assert.equal(b[2].inl[0].text, "Saturday\t\t8:00 to 16:00");
  assert.equal(b[3].inl[0].text, "\tClosed on Sunday\t");
  assert.equal(b[4].rows[1][0][0].text, "Market\tday");
  assert.equal(serializeDoc(b.map((x) => ({ ...x, raw: null }))), HOURS);
  assert.match(docHtml(b, {}), /Monday to Friday<span class="tab">\t<\/span>7:00/);
});

test("out to Word each tab is Word's own, and a Word file's tabs come in as tabs", async () => {
  const id = await doc(HOURS);
  const x = xmlOf(await out(id));
  assert.match(x, new RegExp(`<${T}>Monday to Friday</w:t><w:tab/><${T}>7:00 to 18:00</w:t>`));
  assert.match(x, new RegExp(`<${T}>Saturday</w:t><w:tab/><w:tab/><${T}>8:00`));
  assert.match(x, new RegExp(`<w:tab/><${T}>Closed on Sunday</w:t><w:tab/>`));
  assert.ok(!/<w:t[^>]*>[^<]*\t/.test(x), "no tab inside words");
  const d = readDocx(await out(id));
  const texts = d.blocks.map((b) => (b.inl ? b.inl.map((r) => r.text).join("") : b.rows ? b.rows[1][0].map((r) => r.text).join("") : ""));
  for (const t of ["Monday to Friday\t7:00 to 18:00", "Saturday\t\t8:00 to 16:00", "\tClosed on Sunday\t", "Market\tday", "Rent\t1.250 a month"]) assert.ok(texts.includes(t), `${JSON.stringify(t)} in ${JSON.stringify(texts)}`);
});

test("back unchanged but for a tab: the file is still this doc's, and a tab-only change is seen", async () => {
  const id = await doc(HOURS);
  const f = edit(await out(id), (x) => x.replace(`<${T}>Saturday</w:t><w:tab/><w:tab/>`, `<${T}>Saturday</w:t><w:tab/>`));
  const r = await back(f);
  assert.equal(r.id, id, JSON.stringify(r));
  assert.equal(r.suggestions, 1, JSON.stringify(r));
  await acceptAll(id);
  assert.equal(await md(id), HOURS.replace("Saturday\t\t8:00", "Saturday\t8:00"));
});

test("she puts a tab in and takes one out without tracking: two changes, taken, the tabs where she left them", async () => {
  const id = await doc(HOURS);
  const f = edit(await out(id), (x) => x
    .replace(`<${T}>Monday to Friday</w:t><w:tab/><${T}>7:00 to 18:00</w:t>`, `<${T}>Monday to Friday 7:00 to 18:00</w:t>`)
    .replace(`<${T}>Rent</w:t><w:tab/><${T}>1.250 a month</w:t>`, `<${T}>Rent</w:t><w:tab/><w:tab/><${T}>1.250 a month</w:t>`));
  const r = await back(f);
  assert.equal(r.suggestions, 2, JSON.stringify(r));
  await acceptAll(id);
  assert.equal(await md(id), HOURS.replace("Monday to Friday\t7:00", "Monday to Friday 7:00").replace("Rent\t1.250", "Rent\t\t1.250"));
});

test("tracked: a figure beside a tab changed, and a tab inside tracked words: the tabs stay where they are", async () => {
  const id = await doc(HOURS);
  const f = edit(await out(id), (x) => x
    .replace(`<${T}>1.250 a month</w:t></w:r>`, `</w:r><w:del ${at()}><w:r><w:delText>1.250</w:delText></w:r></w:del><w:ins ${at()}><w:r><w:t>1.400</w:t></w:r></w:ins><w:r><${T}> a month</w:t></w:r>`)
    .replace(`<${T}>Saturday</w:t>`, `<${T}>Saturday</w:t></w:r><w:ins ${at()}><w:r><w:t xml:space="preserve"> and Sunday</w:t><w:tab/><w:t>(summer)</w:t></w:r></w:ins><w:r>`));
  const r = await back(f);
  assert.equal(r.suggestions, 2, JSON.stringify(r));
  await acceptAll(id);
  assert.equal(await md(id), HOURS.replace("Rent\t1.250", "Rent\t1.400").replace("Saturday\t\t8:00", "Saturday and Sunday\t(summer)\t\t8:00"));
});

test("a file sent out before tabs counted (its mark 2-, the tab inside its words): it is still this doc's, nothing doubled", async () => {
  const { wordsMark } = await import("../lib/docx.mjs");
  const id = await doc("Monday to Friday\t7:00 to 18:00\n\nEnd.\n");
  const old = edit(await out(id), (x) => x.replace(`<${T}>Monday to Friday</w:t><w:tab/><${T}>7:00 to 18:00</w:t>`, `<${T}>Monday to Friday\t7:00 to 18:00</w:t>`));
  // As the version before marked it: tabs not counted.
  const files = readZip(old), c = files.find((f) => f.name === "docProps/custom.xml"), x = xmlOf(old);
  c.data = Buffer.from(c.data.toString("utf8").replace(/<vt:lpwstr>3-[^<]*<\/vt:lpwstr>/, `<vt:lpwstr>${wordsMark(x)}</vt:lpwstr>`));
  const f = edit(zip(files), (y) => y.replace(/<w:r>(?:<w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr>)?<w:t xml:space="preserve">End\.<\/w:t><\/w:r>/, `<w:del ${at()}><w:r><w:delText>End.</w:delText></w:r></w:del><w:ins ${at()}><w:r><w:t>The end.</w:t></w:r></w:ins>`));
  const r = await back(f);
  assert.equal(r.id, id, JSON.stringify(r));
  assert.equal(r.suggestions, 1, JSON.stringify(r));
  await acceptAll(id);
  assert.equal(await md(id), "Monday to Friday\t7:00 to 18:00\n\nThe end.\n");
});
