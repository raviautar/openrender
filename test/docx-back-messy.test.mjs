// A Word file come back, the messy ways: words also changed in Word without tracking them (it comes in as a new doc, as
// any Word file does, so those aren't lost behind the tracked ones), the same file brought back twice (nothing made again,
// and no copy), and a doc of several tabs (each change on the tab whose words it is on). Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readZip, zip } from "../lib/zip.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const j = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); const t = await r.json(); if (!r.ok) throw new Error(t.error); return t; };
const MD = "## Plan\n\nWe open the second spot in June 2027.\n\nThe shop gives a discount on drills.\n";

// Word's pass over the file: a tracked change (June becomes July, by Mila) and a comment of hers, in its XML.
function inWord(buf) {
  const files = readZip(buf);
  const part = (n) => files.find((f) => f.name === n);
  const doc = part("word/document.xml");
  const A = 'w:author="Mila Okafor" w:date="2026-12-20T10:00:00Z"';
  let x = doc.data.toString("utf8");
  x = x.replace(/<w:r>(<w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr>)?<w:t xml:space="preserve">We open the second spot in June 2027\.<\/w:t><\/w:r>/, (m, rpr = "") =>
    `<w:r>${rpr}<w:t xml:space="preserve">We open the second spot in </w:t></w:r><w:del w:id="901" ${A}><w:r>${rpr}<w:delText>June</w:delText></w:r></w:del><w:ins w:id="902" ${A}><w:r>${rpr}<w:t>July</w:t></w:r></w:ins><w:r>${rpr}<w:t xml:space="preserve"> 2027.</w:t></w:r>`);
  x = x.replace(/(<w:r>(?:<w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr>)?<w:t xml:space="preserve">The shop gives a discount on drills\.<\/w:t><\/w:r>)/, '<w:commentRangeStart w:id="90"/>$1<w:commentRangeEnd w:id="90"/><w:r><w:commentReference w:id="90"/></w:r>');
  assert.match(x, /w:del w:id="901"/, "the file has the sentence as one run");
  doc.data = Buffer.from(x);
  const comment = `<w:comment w:id="90" ${A} w:initials="MO"><w:p><w:r><w:t>Which shop? Name it.</w:t></w:r></w:p></w:comment>`;
  const had = part("word/comments.xml");
  if (had) had.data = Buffer.from(had.data.toString("utf8").replace("</w:comments>", `${comment}</w:comments>`));
  else {
    files.push({ name: "word/comments.xml", data: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${comment}</w:comments>`) });
    const ct = part("[Content_Types].xml"), rels = part("word/_rels/document.xml.rels");
    ct.data = Buffer.from(ct.data.toString("utf8").replace("</Types>", '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>'));
    rels.data = Buffer.from(rels.data.toString("utf8").replace("</Relationships>", '<Relationship Id="rIdC9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>'));
  }
  return zip(files);
}
const exported = async (id) => Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`)).arrayBuffer());


test("words changed in Word without tracking them: onto the doc as suggestions apart, said as untracked, the doc itself untouched", async () => {
  const a = await j("POST", "/api/artifacts", { type: "doc", title: "Second spot" });
  await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: MD });
  const files = readZip(inWord(await exported(a.id))), d = files.find((f) => f.name === "word/document.xml");
  d.data = Buffer.from(d.data.toString("utf8").replace("on drills.", "on drills and saws."));
  const r = await (await fetch(`${S.url}/api/artifacts/import?file=plan-mila.docx`, { method: "POST", body: zip(files) })).json();
  assert.equal(r.id, a.id, "back onto its doc: what went out is kept, so her untracked words are told apart");
  assert.ok(r.back && r.untracked >= 1, JSON.stringify(r));
  assert.equal((await j("GET", `/api/artifacts/${a.id}/doc/tabs/t1`)).markdown, MD, "nothing taken yet");
  const items = (await j("GET", `/api/artifacts/${a.id}/doc/suggestions`)).items || [];
  assert.ok(items.some((s) => s.untracked && JSON.stringify(s).includes("and saws")), JSON.stringify(items));
});

test("words changed without tracking in a Word file whose copy isn't kept here: a new doc to compare, the doc untouched", async () => {
  const a = await j("POST", "/api/artifacts", { type: "doc", title: "Second spot" });
  await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: MD });
  const files = readZip(inWord(await exported(a.id))), d = files.find((f) => f.name === "word/document.xml");
  d.data = Buffer.from(d.data.toString("utf8").replace("on drills.", "on drills and saws."));
  const fsm = await import("node:fs"), pathm = await import("node:path");
  fsm.rmSync(pathm.join(S.dataDir, "artifacts", a.id, "doc", ".sent-history"), { recursive: true, force: true });
  const r = await (await fetch(`${S.url}/api/artifacts/import?file=plan-mila.docx`, { method: "POST", body: zip(files) })).json();
  assert.notEqual(r.id, a.id);
  assert.ok(!r.back);
  assert.match((await j("GET", `/api/artifacts/${r.id}/doc/tabs/t1`)).markdown, /drills and saws/, "the untracked words are in the new doc");
  assert.equal((await j("GET", `/api/artifacts/${a.id}/doc/tabs/t1`)).markdown, MD);
  assert.equal(((await j("GET", `/api/artifacts/${a.id}/doc/suggestions`)).items || []).length, 0);
});

test("the same file brought back twice: its changes wait once, and no copy is made", async () => {
  const a = await j("POST", "/api/artifacts", { type: "doc", title: "Twice" });
  await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: MD });
  const back = inWord(await exported(a.id));
  const count = (await j("GET", "/api/artifacts")).length;
  const r1 = await (await fetch(`${S.url}/api/artifacts/import?file=x.docx`, { method: "POST", body: back })).json();
  const r2 = await (await fetch(`${S.url}/api/artifacts/import?file=x.docx`, { method: "POST", body: back })).json();
  const r3 = await (await fetch(`${S.url}/api/artifacts/${a.id}/doc/word?back=1`, { method: "POST", body: back })).json();
  assert.deepEqual([r1.suggestions, r1.comments], [1, 1]);
  assert.deepEqual([r2.id, r2.back, r2.suggestions, r2.comments, r2.already], [a.id, true, 0, 0, true]);
  assert.deepEqual([r3.back, r3.already], [true, true], "dropped on the doc again: said, not its words put in");
  assert.equal((await j("GET", "/api/artifacts")).length, count);
  assert.equal((await j("GET", `/api/artifacts/${a.id}/doc/suggestions`)).items.length, 1);
  assert.equal((await j("GET", `/api/artifacts/${a.id}/comments`)).threads.length, 1);
});

test("a doc of several tabs: a change and a comment on the second tab's words land on that tab", async () => {
  const a = await j("POST", "/api/artifacts", { type: "doc", title: "Two tabs" });
  await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: "## One\n\nFirst tab words.\n" });
  const t2 = await j("POST", `/api/artifacts/${a.id}/doc/tabs`, { title: "Second" });
  const tid = t2.id || t2.tab;
  await j("PUT", `/api/artifacts/${a.id}/doc/tabs/${tid}`, { markdown: MD });
  const r = await (await fetch(`${S.url}/api/artifacts/import?file=x.docx`, { method: "POST", body: inWord(await exported(a.id)) })).json();
  assert.deepEqual([r.id, r.suggestions, r.comments], [a.id, 1, 1]);
  assert.equal((await j("GET", `/api/artifacts/${a.id}/doc/suggestions`)).items[0].tab, tid);
  assert.equal((await j("GET", `/api/artifacts/${a.id}/comments`)).threads[0].anchor.tab, tid);
});

// Accepted here and brought in again (by mistake, or sent again with more in it), her added word stood in the doc twice.
test("a Word file brought back again after its changes were decided: they aren't offered again, only what is new in it", async () => {
  const a = await j("POST", "/api/artifacts", { type: "doc", title: "Decided" }), sg = `/api/artifacts/${a.id}/doc/suggestions`;
  await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: `${MD}\nThe hall seats forty.\n` });
  const with_ = (buf, from, to) => { const files = readZip(buf), d = files.find((f) => f.name === "word/document.xml"), was = d.data.toString("utf8"); d.data = Buffer.from(was.replace(from, to)); assert.notEqual(d.data.toString("utf8"), was); return zip(files); };
  const bring = async (buf) => (await fetch(`${S.url}/api/artifacts/import?file=x.docx`, { method: "POST", body: buf })).json();
  const words = async () => (await j("GET", `/api/artifacts/${a.id}/doc/tabs/t1`)).markdown, waits = async () => (await j("GET", sg)).items;
  const back = with_(inWord(await exported(a.id)), "a discount on drills", "a big discount on drills");
  assert.equal((await bring(back)).suggestions, 2, "June to July, tracked, and big, untracked");
  const big = (await waits()).find((s) => s.untracked), july = (await waits()).find((s) => !s.untracked);
  await j("POST", `${sg}/${big.id}/accept`, {});
  assert.match(await words(), /gives a big discount/);
  const r2 = await bring(back);
  assert.deepEqual([r2.id, r2.suggestions, r2.decided], [a.id, 0, 1]);
  assert.deepEqual((await waits()).map((s) => s.id), [july.id], "the one that waits is there once, the accepted one not again");
  await j("POST", `${sg}/${july.id}/reject`, {});
  const now = await words(), r3 = await bring(back);
  assert.deepEqual([r3.id, r3.back, r3.suggestions, r3.decided, r3.already], [a.id, true, 0, 2, undefined]);
  assert.match(r3.notes.join(" "), /2 changes in it were accepted or rejected here before/);
  assert.equal((await waits()).length, 0);
  assert.equal(await words(), now);
  const r4 = await bring(with_(back, "seats forty", "seats fifty"));
  assert.deepEqual([r4.suggestions, r4.decided], [1, 2]);
  assert.match(JSON.stringify(await waits()), /fifty|fif/);
});
