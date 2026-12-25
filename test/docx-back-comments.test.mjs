// A doc's Word file come back with comments and answers written in Word: each lands, also one that reads like another one on
// the doc, and an answer lands under the comment it was written under. The same file again, or a newer one, brings nothing
// twice, also when the doc's words changed meanwhile or a comment was resolved; one deleted here stays deleted. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import "./fixtures/no-supabase-js.mjs";
import { startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";
import { readZip, zip } from "../lib/zip.mjs";
import { pairComments } from "../lib/word-comments.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const here = async (method, p, body) => {
  const r = await fetch(S.url + p, { method, headers: body && !Buffer.isBuffer(body) ? { "content-type": "application/json" } : {}, body: Buffer.isBuffer(body) ? body : body ? JSON.stringify(body) : undefined });
  const b = Buffer.from(await r.arrayBuffer());
  assert.ok(r.ok, `${method} ${p}: ${b.toString().slice(0, 200)}`);
  return /json/.test(r.headers.get("content-type")) ? JSON.parse(b) : b;
};
const MD = "The lamps come from Delft.\n\nThe chairs cost 900 euro.\n\nWe open in June.\n\nThe floor is oak.\n";
const MILA = { author: "Mila Okafor", at: "2026-12-20T10:00:00Z" };

// A doc with his comments on it: [its words, what he says]
async function doc(call, his = [], md = MD) {
  const { id } = await call("POST", "/api/artifacts", { type: "doc", title: "Shop" });
  await call("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: md });
  for (const [quote, text] of his) await call("POST", `/api/artifacts/${id}/comments`, { text, anchor: { tab: "t1", quote, ...around(md, quote) }, page: "t1" });
  return id;
}
const around = (md, quote) => { const l = md.split("\n").find((x) => x.includes(quote)) || "", i = l.indexOf(quote); return { before: l.slice(0, i).slice(-32), after: l.slice(i + quote.length).slice(0, 32) }; };
const sent = (call, id) => call("GET", `/api/artifacts/${id}/doc/export?format=docx`);
// Word's pass over it: comments {on: a whole line, says}, answers {under: words the comment stands on, says}; bare: without
// names and dates, as Word saves it with "Remove personal information".
function inWord(buf, { comments = [], answers = [], bare = false }) {
  const files = readZip(buf), part = (n) => files.find((f) => f.name === n), of = (n) => part(n)?.data.toString("utf8");
  let doc = of("word/document.xml"), c = of("word/comments.xml"), e = of("word/commentsExtended.xml"), k = 90;
  const add = (says, { author, at } = MILA) => {
    const pid = `0A0B${(k).toString(16).toUpperCase().padStart(4, "0")}`;
    c = c.replace("</w:comments>", `<w:comment w:id="${k}" w:author="${author}" w:date="${at}" w:initials="M"><w:p w14:paraId="${pid}"><w:r><w:t>${says}</w:t></w:r></w:p></w:comment></w:comments>`);
    return pid;
  };
  for (const { on, says, by } of comments) {
    const was = doc;
    doc = doc.replace(new RegExp(`((?:<w:commentRangeStart [^>]*/>)*<w:r>(?:<w:rPr>(?:(?!</w:rPr>).)*</w:rPr>)?<w:t xml:space="preserve">${on.replace(/\./g, "\\.")}</w:t></w:r>)`), `<w:commentRangeStart w:id="${k}"/>$1<w:commentRangeEnd w:id="${k}"/><w:r><w:commentReference w:id="${k}"/></w:r>`);
    assert.notEqual(doc, was, `the file has the line “${on}”`);
    add(says, by); k++;
  }
  for (const { under, says, by } of answers) {
    const id = [...doc.matchAll(/<w:commentRangeStart w:id="(\d+)"\/>([\s\S]*?)<w:commentRangeEnd w:id="\1"\/>/g)].find((m) => m[2].replace(/<[^>]*>/g, "").includes(under))?.[1];
    const to = new RegExp(`<w:comment w:id="${id}"[\\s\\S]*?w14:paraId="([0-9A-F]+)"`).exec(c)?.[1];
    assert.ok(to, `a comment on “${under}”`);
    e = e.replace("</w15:commentsEx>", `<w15:commentEx w15:paraId="${add(says, by)}" w15:paraIdParent="${to}" w15:done="0"/></w15:commentsEx>`); k++;
  }
  if (bare) c = c.replace(/ w:date="[^"]*"/g, "").replace(/w:author="[^"]*"/g, 'w:author="Author"');
  for (const [n, v] of [["word/document.xml", doc], ["word/comments.xml", c], ["word/commentsExtended.xml", e]]) if (v != null) part(n).data = Buffer.from(v);
  return zip(files);
}
const bring = (call, buf) => call("POST", "/api/artifacts/import?file=shop-mila.docx", buf);
const said = async (call, id) => (await call("GET", `/api/artifacts/${id}/comments`)).threads.map((t) => [t.anchor.quote, ...t.messages.map((m) => m.text)]);
const hers = (t) => `Mila Okafor (in Word): ${t}`;

test("a comment that reads like another one on the doc arrives, on its own words", async () => {
  const id = await doc(here, [["Delft", "Why?"]]);
  const r = await bring(here, inWord(await sent(here, id), { comments: [{ on: "The floor is oak.", says: "Why?" }, { on: "We open in June.", says: "Too early" }] }));
  assert.deepEqual([r.id, r.comments, r.already], [id, 2, undefined]);
  assert.deepEqual((await said(here, id)).sort(), [["Delft", "Why?"], ["The floor is oak.", hers("Why?")], ["We open in June.", hers("Too early")]]);
});

test("an answer that reads like another comment arrives; of two comments that read the same, the one she answered has it", async () => {
  const id = await doc(here, [["Delft", "Agreed"], ["oak", "Is it paid?"]]);
  const r = await bring(here, inWord(await sent(here, id), { answers: [{ under: "oak", says: "Agreed" }] }));
  assert.deepEqual([r.comments, r.replies, r.already], [0, 1, undefined]);
  assert.deepEqual(await said(here, id), [["Delft", "Agreed"], ["oak", "Is it paid?", hers("Agreed")]]);
  const two = await doc(here, [["Delft", "Check this"], ["oak", "Check this"]]);
  await bring(here, inWord(await sent(here, two), { answers: [{ under: "oak", says: "Checked" }] }));
  assert.deepEqual(await said(here, two), [["Delft", "Check this"], ["oak", "Check this", hers("Checked")]]);
});

// One written a moment ago: Word writes the clock on the wall as if it were UTC, so it lies ahead.
const NOW = { author: "Mila Okafor", at: new Date(Date.now() + 2 * 3600000).toISOString().replace(/\.\d+Z$/, "Z") };
for (const [what, by] of [["", MILA], [", written a moment ago", NOW]]) test(`the same file again brings nothing twice, also after the doc's words changed and a thread was resolved${what}`, async () => {
  const id = await doc(here, [["Delft", "Why?"], ["oak", "Why?"]]);
  const file = inWord(await sent(here, id), { comments: [{ on: "The chairs cost 900 euro.", says: "Why?", by }], answers: [{ under: "oak", says: "Yes", by }] });
  await bring(here, file);
  const was = await said(here, id);
  assert.equal(was.length, 3);
  const again = async (why) => { const r = await bring(here, file); assert.deepEqual([r.id, r.comments, r.replies, r.already], [id, 0, 0, true], why); };
  await again("as it was");
  const { threads } = await here("GET", `/api/artifacts/${id}/comments`);
  await here("PATCH", `/api/artifacts/${id}/comments/${threads[1].id}`, { resolved: true });
  await again("one resolved");
  assert.equal((await here("GET", `/api/artifacts/${id}/comments`)).threads[1].resolved, true, "and it stays resolved");
  await here("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: MD.replace("The chairs cost 900 euro.", "All the chairs together are 950 euro.").replace("The floor is oak.", "The floor is made of ash.") });
  await again("its words changed");
  assert.deepEqual((await said(here, id)).map((t) => t.slice(1)), was.map((t) => t.slice(1)));
});

test("a newer file with one more comment of the same words brings only that one", async () => {
  const a = await doc(here, [["Delft", "Look"]]), file = await sent(here, a);
  await bring(here, inWord(file, { comments: [{ on: "We open in June.", says: "Why?" }] }));
  const r = await bring(here, inWord(file, { comments: [{ on: "The chairs cost 900 euro.", says: "Why?", by: { ...MILA, at: "2026-12-21T09:30:00Z" } }, { on: "We open in June.", says: "Why?" }] }));
  assert.equal(r.comments, 1);
  assert.deepEqual((await said(here, a)).slice(1), [["We open in June.", hers("Why?")], ["The chairs cost 900 euro.", hers("Why?")]]);
});

test("one deleted here since stays deleted, his or hers, unless there is a new answer under it", async () => {
  const id = await doc(here, [["Delft", "Why?"], ["oak", "Is it paid?"]]), out = await sent(here, id);
  const file = inWord(out, { comments: [{ on: "We open in June.", says: "Too early" }], answers: [{ under: "oak", says: "Yes" }] });
  await bring(here, file);
  const at = async (i) => (await here("GET", `/api/artifacts/${id}/comments`)).threads[i];
  await here("DELETE", `/api/artifacts/${id}/comments/${(await at(2)).id}`);
  await here("DELETE", `/api/artifacts/${id}/comments/${(await at(0)).id}`);
  const paid = await at(0);
  await here("DELETE", `/api/artifacts/${id}/comments/${paid.id}/messages/${paid.messages[1].id}`);
  const r = await bring(here, file);
  assert.deepEqual([r.comments, r.replies, r.already], [0, 0, true]);
  assert.deepEqual(await said(here, id), [["oak", "Is it paid?"]]);
  // she answers the one he deleted: her answer isn't lost, so what it answers is there with it
  const more = await bring(here, inWord(out, { answers: [{ under: "Delft", says: "The best ones are there" }] }));
  assert.equal(more.comments, 1);
  assert.deepEqual((await said(here, id)).at(-1).slice(2), [hers("The best ones are there")]);
  // and a comment of the same words on another line is another one
  const other = await bring(here, inWord(out, { comments: [{ on: "The chairs cost 900 euro.", says: "Too early", by: { ...MILA, at: "2026-12-22T08:00:00Z" } }] }));
  assert.equal(other.comments, 1);
});

test("a file saved without names and dates, and one brought in, sent out and brought back again", async () => {
  const id = await doc(here, [["Delft", "Why?"]]);
  const bare = inWord(await sent(here, id), { bare: true, comments: [{ on: "The floor is oak.", says: "Why?" }] });
  assert.equal((await bring(here, bare)).comments, 1);
  assert.equal((await bring(here, bare)).already, true);
  assert.deepEqual(await said(here, id), [["Delft", "Why?"], ["The floor is oak.", "Author (in Word): Why?"]]);
  const b = await doc(here, [["Delft", "Why?"]]);
  await bring(here, inWord(await sent(here, b), { comments: [{ on: "The floor is oak.", says: "Why?" }] }));
  const r = await bring(here, inWord(await sent(here, b), { answers: [{ under: "The floor is oak.", says: "Sorry, clear now" }] }));
  assert.deepEqual([r.comments, r.replies], [0, 1]);
  assert.deepEqual(await said(here, b), [["Delft", "Why?"], ["The floor is oak.", hers("Why?"), hers("Sorry, clear now")]]);
});

test("two thousand comments that read the same are told apart in a moment", () => {
  const n = 2000, at = (i) => new Date(Date.UTC(2026, 11, 1) + i * 60000).toISOString(), place = (i) => ({ quote: `word ${i}`, before: `line ${i}, `, after: "" });
  const all = Array.from({ length: n }, (_, i) => ({ author: "Mila", text: "?", at: at(i), replies: [], ...place(i) }));
  const threads = all.map((c, i) => ({ id: i, anchor: place(i), messages: [{ author: { name: "You", kind: "person" }, text: "Mila (in Word): ?", at: c.at }] })).reverse();
  const t = performance.now(), got = pairComments(all, threads);
  assert.ok(all.every((c, i) => got.get(c)?.id === i));
  assert.ok(performance.now() - t < 8000, `${Math.round(performance.now() - t)} ms`);
});

test("on the hosted site too, each time on another instance", async (t) => {
  const w = hosted(t), ann = w.person("ann"), hosts = [w.host(), w.newHost()];
  let n = 0;
  const call = async (method, p, body) => { const r = await ann.call(method, p, body, hosts[n++ % 2]); assert.ok(r.status < 300, `${method} ${p}: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`); return r.body; };
  const id = await doc(call, [["Delft", "Check this"], ["oak", "Check this"]]);
  const file = inWord(await sent(call, id), { comments: [{ on: "We open in June.", says: "Check this" }], answers: [{ under: "oak", says: "Checked" }] });
  const r = await bring(call, file);
  assert.deepEqual([r.id, r.comments, r.replies], [id, 1, 1]);
  assert.deepEqual(await said(call, id), [["Delft", "Check this"], ["oak", "Check this", hers("Checked")], ["We open in June.", hers("Check this")]]);
  await call("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: MD.replace("We open in June.", "The doors open in July.") });
  const { threads } = await call("GET", `/api/artifacts/${id}/comments`);
  await call("DELETE", `/api/artifacts/${id}/comments/${threads[0].id}`);
  assert.equal((await bring(call, file)).already, true);
  assert.deepEqual((await said(call, id)).map((x) => x.slice(1)), [["Check this", hers("Checked")], [hers("Check this")]]);
});
