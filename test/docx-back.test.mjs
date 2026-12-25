// A doc sent out as Word and changed there comes back onto that doc (its Word file says which, in its custom
// properties): its tracked changes as suggestions by who made them, its new comments as comments, the doc's words as
// they are, nothing new in the list. By import (an agent's import_file) and by a drop on the doc's own page. A file of
// it with neither tracked changes nor new comments is a new doc, to compare. Made-up words.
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

test("a Word file of a doc, changed in Word, comes back onto that doc as suggestions and comments", async () => {
  const a = await j("POST", "/api/artifacts", { type: "doc", title: "Second spot" });
  await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: MD });
  await j("POST", `/api/artifacts/${a.id}/comments`, { text: "Check the date", anchor: { tab: "t1", quote: "Plan" }, page: "t1" });
  const out = await exported(a.id);
  assert.match(readZip(out).find((f) => f.name === "docProps/custom.xml").data.toString("utf8"), new RegExp(`name="OpenRender doc"><vt:lpwstr>${a.id}<`), "the file says which doc it is");
  // Meanwhile he writes on in the doc: that stays.
  await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: MD + "\nA line he wrote since.\n" });
  const count = (await j("GET", "/api/artifacts")).length;
  const r = await (await fetch(`${S.url}/api/artifacts/import?file=plan-mila.docx&as=agent&name=Claude`, { method: "POST", body: inWord(out) })).json();
  assert.equal(r.id, a.id, "back onto the doc it came from");
  assert.deepEqual([r.back, r.suggestions, r.comments, r.by], [true, 1, 1, ["Mila Okafor"]]);
  assert.equal((await j("GET", "/api/artifacts")).length, count, "no new doc in the list");
  assert.equal((await j("GET", `/api/artifacts/${a.id}/doc/tabs/t1`)).markdown, MD + "\nA line he wrote since.\n", "the words are as they were: the change waits for a yes");
  const sg = await j("GET", `/api/artifacts/${a.id}/doc/suggestions`);
  const items = sg.items || sg;
  assert.equal(items.length, 1);
  assert.equal(items[0].author.name, "Mila Okafor");
  assert.match(JSON.stringify(items[0]), /June/);
  assert.match(JSON.stringify(items[0]), /July/);
  const threads = (await j("GET", `/api/artifacts/${a.id}/comments`)).threads.map((t) => t.messages.map((m) => m.text).join(" / "));
  assert.deepEqual(threads, ["Check the date", "Mila Okafor (in Word): Which shop? Name it."], "his own comment isn't doubled; hers is new");
  // Accepted, her change is in.
  await j("POST", `/api/artifacts/${a.id}/doc/suggestions/${items[0].id}/accept`, {});
  assert.match((await j("GET", `/api/artifacts/${a.id}/doc/tabs/t1`)).markdown, /second spot in July 2027\./);
});

test("dropped on its own doc's page it comes back the same way; with nothing tracked or said it is a new doc", async () => {
  const a = await j("POST", "/api/artifacts", { type: "doc", title: "Drills" });
  await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: MD });
  const out = await exported(a.id);
  // a page left open from before files came back doesn't say back=1: the words, as it knows them, and nothing beside
  const old = await (await fetch(`${S.url}/api/artifacts/${a.id}/doc/word`, { method: "POST", body: inWord(out) })).json();
  assert.match(old.markdown, /second spot in June 2027/);
  assert.equal((await j("GET", `/api/artifacts/${a.id}/doc/suggestions`)).items.length, 0);
  const r = await (await fetch(`${S.url}/api/artifacts/${a.id}/doc/word?back=1`, { method: "POST", body: inWord(out) })).json();
  assert.deepEqual([r.back, r.suggestions, r.comments], [true, 1, 1], "the page is told what came back, not given the words again");
  assert.equal((await j("GET", `/api/artifacts/${a.id}/doc/tabs/t1`)).markdown, MD);
  // The same file, untouched: nothing to bring back, so it comes in as a new doc to compare.
  // and on Your renders its page reads skipped, as for any file brought in
  assert.deepEqual((await (await fetch(`${S.url}/api/artifacts/import?file=drills.docx`, { method: "POST", body: inWord(out) })).json()).skipped, []);
  const plain = await (await fetch(`${S.url}/api/artifacts/import?file=drills.docx`, { method: "POST", body: out })).json();
  assert.notEqual(plain.id, a.id);
  assert.ok(!plain.back);
});

test("sent from Your renders (with the page's retry mark) it still comes back onto its doc; new=1 makes a doc of its own", async () => {
  const a = await j("POST", "/api/artifacts", { type: "doc", title: "Home drop" });
  await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: MD });
  const file = inWord(await exported(a.id));
  const count = (await j("GET", "/api/artifacts")).length;
  const r = await (await fetch(`${S.url}/api/artifacts/import?file=home-drop.docx&mid=home-drop-0001`, { method: "POST", body: file })).json();
  assert.deepEqual([r.id, r.back, r.suggestions, r.comments], [a.id, true, 1, 1], "onto the doc, not a second one");
  assert.equal((await j("GET", "/api/artifacts")).length, count);
  // Sent again because no answer came: nothing twice.
  const again = await (await fetch(`${S.url}/api/artifacts/import?file=home-drop.docx&mid=home-drop-0001`, { method: "POST", body: file })).json();
  assert.equal(again.id, a.id);
  assert.equal(((await j("GET", `/api/artifacts/${a.id}/doc/suggestions`)).items || []).length, 1);
  // Open as a new one instead
  const fresh = await (await fetch(`${S.url}/api/artifacts/import?file=home-drop.docx&mid=home-drop-0002&new=1`, { method: "POST", body: file })).json();
  assert.notEqual(fresh.id, a.id);
  assert.ok(!fresh.back);
  assert.equal((await j("GET", "/api/artifacts")).length, count + 1);
});
