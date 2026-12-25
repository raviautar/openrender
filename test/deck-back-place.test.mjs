// A deck's PowerPoint come back: a change goes to the paragraph she changed, or, where that isn't certain, it waits apart
// with what is there now and what came, never taken with the others and never dropped without a word. The same figure
// twice on a slide, the same words in two boxes, boxes brought forward or moved, a slide copied there, a table with equal
// cells, slides sorted there: as single cases, and a few thousand random ones from a fixed seed. Made-up words and people.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { pptx } from "../lib/pptx.mjs";
import { readZip, zip } from "../lib/zip.mjs";
import { openDeckBack, readBack, slideChanges } from "../lib/deck-back.mjs";
import { edited } from "../viewer/deck-back.js";
import * as B from "../viewer/board-source.js";
import { rng, makeCase } from "./fixtures/deck-fuzz.mjs";

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const words = (html) => clean(html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<"));
const take = (html, changes) => { const r = edited(html, changes); return { ...r, html: B.applyEdits(html, r.edits).text }; };
const said = (l) => l.map(({ was, now, n, k, apart }) => ({ was, now, n, ...(k != null ? { k } : {}), ...(apart ? { apart } : {}) }));

test("the same figure twice on a slide: her change to the first goes to the first; both changed, both go in", () => {
  const html = `<!doctype html><html><body><section><h2>Growth</h2><p>12%</p><p>12%</p></section></body></html>`;
  const was = { paras: ["Growth", "12%", "12%"], keys: ["2:0", "3:0", "4:0"], dom: [0, 1, 2] };
  const first = slideChanges(was, { paras: ["Growth", "15%", "12%"], keys: ["2:0", "3:0", "4:0"] });
  assert.deepEqual(said(first), [{ was: "12%", now: "15%", n: 2, k: 0 }]);
  assert.deepEqual(first[0].ctx, ["Growth", "12%"], "the lines round it go with it");
  assert.match(take(html, first).html, /<p>15%<\/p><p>12%<\/p>/);
  const both = slideChanges(was, { paras: ["Growth", "15%", "18%"], keys: ["2:0", "3:0", "4:0"] });
  assert.match(take(html, both).html, /<p>15%<\/p><p>18%<\/p>/, "both go in, each in its place");
  // the slide's own order isn't the file's (the first box was brought to the front): its place on the slide counts
  const front = { paras: ["Growth", "12%", "12%"], keys: ["2:0", "3:0", "4:0"], dom: [0, 2, 1] };
  assert.match(take(html, slideChanges(front, { paras: ["Growth", "15%", "12%"], keys: ["2:0", "3:0", "4:0"] })).html, /<p>12%<\/p><p>15%<\/p>/);
  // from a file that went out before the slide's order was kept: not sure which, so nothing taken, and it says so
  const old = slideChanges({ paras: ["Growth", "12%", "12%"] }, { paras: ["Growth", "15%", "12%"] });
  const r = take(html, old);
  assert.equal(r.edits.length, 0);
  assert.deepEqual(r.apart.map((e) => [e.was, e.now, e.apart]), [["12%", "15%", "many"]]);
  // a third 12% here since: the k-th isn't the same one any more
  const r3 = take(html.replace("</section>", "<p>12%</p></section>"), first);
  assert.equal(r3.edits.length, 0);
  assert.deepEqual(r3.apart.map((e) => [e.apart, e.here]), [["many", 3]]);
});

test("boxes brought forward, moved, or their words moved round; a table with equal cells", () => {
  // brought to the front in PowerPoint: the same shapes in another order, nothing changed
  assert.deepEqual(slideChanges({ paras: ["A", "B"], keys: ["2:0", "3:0"] }, { paras: ["B", "A"], keys: ["3:0", "2:0"] }), []);
  // a file whose shapes lost their ids: the words moved round, not changed, so not taken
  assert.deepEqual(slideChanges({ paras: ["A", "B"] }, { paras: ["B", "A"] }).map((c) => c.apart), ["moved", "moved"]);
  // two paragraphs of one box the other way round: neither is taken out
  assert.ok(slideChanges({ paras: ["A", "B"], keys: ["2:0", "2:1"] }, { paras: ["B", "A"], keys: ["2:0", "2:1"] }).every((c) => c.apart));
  // one changed and one put in next to it, and they look alike: which is which can't be told
  assert.deepEqual(slideChanges({ paras: ["12%"], keys: ["2:0"] }, { paras: ["14%", "15%"], keys: ["2:0", "2:1"] }).map((c) => c.apart), ["guess", "added"]);
  // ... but a clear one is taken: a word changed in a sentence, a new line after it
  assert.deepEqual(slideChanges({ paras: ["Open in June and close in May"], keys: ["2:0"] }, { paras: ["Open in June and close in April", "Q1"], keys: ["2:0", "2:1"] }).map((c) => c.apart || "sure"), ["sure", "added"]);
  // a table: the cell she changed is known by its row's words and its column, also after he sorted the rows; one she
  // emptied stays a cell, empty; in rows exactly alike, which one isn't sure
  const html = `<!doctype html><html><body><section><table><tr><td>North</td><td>100</td></tr><tr><td>South</td><td>100</td></tr></table></section></body></html>`;
  const keys = ["5:0.0:0", "5:0.1:0", "5:1.0:0", "5:1.1:0"], was = { paras: ["North", "100", "South", "100"], keys, dom: [0, 0, 0, 0] };
  const sorted = html.replace(/<tr>.*<\/tr>/, "<tr><td>South</td><td>100</td></tr><tr><td>North</td><td>100</td></tr>");
  assert.match(take(sorted, slideChanges(was, { paras: ["North", "120", "South", "100"], keys })).html, /<tr><td>South<\/td><td>100<\/td><\/tr><tr><td>North<\/td><td>120<\/td><\/tr>/);
  assert.match(take(sorted, slideChanges(was, { paras: ["North", "South", "100"], keys: ["5:0.0:0", "5:1.0:0", "5:1.1:0"] })).html, /<tr><td>South<\/td><td>100<\/td><\/tr><tr><td>North<\/td><td><\/td><\/tr>/);
  const zeros = `<!doctype html><html><body><section><table><tr><td>0</td><td>0</td></tr><tr><td>0</td><td>0</td></tr></table></section></body></html>`;
  const r0 = take(zeros, slideChanges({ paras: ["0", "0", "0", "0"], keys, dom: [0, 0, 0, 0] }, { paras: ["0", "0", "7", "0"], keys }));
  assert.equal(r0.edits.length, 0);
  assert.deepEqual(r0.apart.map((e) => [e.was, e.now, e.apart]), [["0", "7", "many"]]);
});

// A real table come back: its rows paired by what is in them, so a row she put in or took out doesn't shift the cells
// under it; a row of his with the same words isn't hers; fewer rows alike than went out: only with both rows round it.
test("tables: a row put in or taken out there, a row of his alike, fewer rows alike than went out", () => {
  const T = (rows) => `<!doctype html><html><body><section><table>${rows.map((r) => `<tr>${r.map((t) => `<td>${t}</td>`).join("")}</tr>`).join("")}</table></section></body></html>`;
  const file = (rows) => ({ paras: rows.flat(), keys: rows.flatMap((r, i) => r.map((_, c) => `5:${i}.${c}:0`)) });
  const sent = (rows) => ({ ...file(rows), dom: rows.flat().map(() => 0) });
  const said = (r) => [...r.apart, ...r.gone].map((e) => [e.was, e.now, e.apart || "gone"]);
  // 1. she puts a row in and changes a figure under it: North gets her 7005, the new row waits as a row
  let rows = [["Rent", "300"], ["Rent", "200"], ["North", "0"]];
  let r = take(T(rows), slideChanges(sent(rows), file([["Rent", "300"], ["Rent", "200"], ["New", "7004"], ["North", "7005"]])));
  assert.match(r.html, /<tr><td>North<\/td><td>7005<\/td><\/tr>/);
  assert.deepEqual(said(r), [["", "New, 7004", "added"]]);
  // she takes South out and makes Staff's 9% 7001: Staff gets it, South waits as a row taken out, nothing emptied
  rows = [["South", "0"], ["Staff", "9%"], ["Power", "9%"]];
  r = take(T(rows), slideChanges(sent(rows), file([["Staff", "7001"], ["Power", "9%"]])));
  assert.match(r.html, /<tr><td>South<\/td><td>0<\/td><\/tr><tr><td>Staff<\/td><td>7001<\/td><\/tr><tr><td>Power<\/td><td>9%<\/td><\/tr>/);
  assert.deepEqual(said(r), [["South, 0", "", "row"]]);
  // 2. he changed her row and put in a new one with its words above it: hers waits
  rows = [["Costs", "9%"], ["Rent", "1.250"], ["South", "300"]];
  const ch = slideChanges(sent(rows), file([["Costs", "9%"], ["Hers", "1.250"], ["South", "300"]]));
  r = take(T([["Costs", "9%"], ["Rent", "1.250"], ["200", "1.250"], ["South", "300"]]), ch);
  assert.equal(r.edits.length, 0);
  assert.deepEqual(said(r), [["Rent", "Hers", "around"]]);
  // ... but after he only sorted the rows it goes in
  assert.match(take(T([["South", "300"], ["Rent", "1.250"], ["Costs", "9%"]]), ch).html, /<tr><td>Hers<\/td><td>1.250<\/td><\/tr>/);
  // rows between the same two rows, one taken out there, one changed, one put in: nothing goes on the wrong row
  rows = [["Rent", "300", "12%"], ["Staff", "300", "300"], ["Power", "12%", "100"], ["Rent", "12%", "300"]];
  r = take(T(rows), slideChanges(sent(rows), file([["Rent", "300", "12%"], ["Power", "12%", "Hers7"], ["HersRow2", "7004", "7006"], ["Rent", "12%", "300"]])));
  assert.doesNotMatch(r.html, /<td>Staff<\/td><td>Hers7<\/td>|7006<\/td><\/tr><tr><td>Rent<\/td><td>12%/);
  assert.match(r.html, /<tr><td>Staff<\/td><td>300<\/td><td>300<\/td><\/tr>/);
  assert.doesNotMatch(r.html, /<td>Power<\/td><td>12%<\/td><td>7006<\/td>/);
  // 3. Power 300 twice, she changed the second, he took the second out: the first isn't hers
  rows = [["Power", "300"], ["Staff", "0"], ["Power", "300"]];
  r = take(T([["Power", "300"], ["Staff", "0"]]), slideChanges(sent(rows), file([["Power", "300"], ["Staff", "0"], ["Power", "301"]])));
  assert.equal(r.edits.length, 0);
  assert.deepEqual(said(r).map((x) => x[2]), ["many"]);
  // she put a row in at the top, took North out and changed South: read as North turned into South, so its last cell waits too
  rows = [["South", "1.250", "200", "9%"], ["North", "1.250", "0", "300"], ["South", "200", "300", "100"]];
  r = take(T([rows[0], ...rows]), slideChanges(sent(rows), file([["HersRow2", "7004", "7006", "7008"], ["South", "1.250", "200", "7009"], rows[2]])));
  assert.equal(r.edits.length, 0);
  // Rent 1.250 first in two tables of the slide; she changed the second table's, he took that row out: the first table's isn't hers
  const one = [["Rent", "1.250"], ["Power", "100"]], two = [["Rent", "1.250"], ["Water", "100"], ["North", "12%"]];
  const both = (b) => { const x = file(one), y = file(b); return { paras: [...x.paras, ...y.paras], keys: [...x.keys, ...y.keys.map((k) => k.replace("5:", "6:"))] }; };
  const page = (b) => T(one).replace("</section>", `${/<table>.*<\/table>/.exec(T(b))[0]}</section>`), out = both(two);
  const her = slideChanges({ ...out, dom: out.paras.map((_, x) => x) }, both([["Rent", "7001"], ...two.slice(1)]));
  r = take(page(two.slice(1)), her);
  assert.equal(r.edits.length, 0);
  assert.equal(said(r).length, 1);
});

test("random slides changed in PowerPoint (4,500 with FULL=1): every change taken is in its place, every other one is shown", () => {
  const seen = {};
  for (const mode of ["keyed", "ids lost", "old"]) {
    const rand = rng(mode === "keyed" ? 19 : mode === "ids lost" ? 1919 : 191919);
    const n = (seen[mode] = { taken: 0, apart: 0 });
    for (let i = 0; i < (process.env.FULL ? 1500 : 200); i++) {
      const c = makeCase(rand, mode), ch = slideChanges(c.wasSent, c.rs), r = take(c.html, ch);
      n.taken += ch.filter((e) => !e.apart).length; n.apart += ch.filter((e) => e.apart).length;
      assert.deepEqual(c.judge(r.html, [...r.apart, ...r.gone]), [], `${mode} #${i}: ${c.ops.join(", ")}\n  sent ${JSON.stringify(c.sent.paras)}\n  back ${JSON.stringify(c.back.paras)}\n  changes ${JSON.stringify(ch)}`);
    }
  }
  // from PowerPoint (its shapes keep their ids) most are certain, even with the same words all over the slide; with only
  // the words to go by, much less is
  if (process.env.DECK_FUZZ_SAY) console.log(JSON.stringify(seen));
  assert.ok(seen.keyed.taken > seen.keyed.apart / 2, JSON.stringify(seen));
});

// ---------- the whole way: out as a file, back from her, waiting on the deck
let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });
const post = async (p, body, type = "application/json") => { const r = await fetch(S.url + p, { method: "POST", headers: { "content-type": type }, body: type === "application/json" ? JSON.stringify(body) : body }); return { status: r.status, j: await r.json().catch(() => null) }; };
const text = (t, y, n) => ({ kind: "text", x: 128, y, w: 1600, h: 80, n, paras: [{ runs: [{ text: t, size: 40, color: "#152038", font: "Arial" }] }] });
const waiting = async (id) => (await (await fetch(`${S.url}/api/artifacts/${id}/pptx-back`)).json()).waiting;
const slideHtml = async (id, sid) => (await fetch(`${S.url}/api/artifacts/${id}/files/project/slide-${sid}.html`)).text();
function changed(body, change) {
  const files = readZip(body);
  for (const f of files) { const s = f.data.toString("utf8"); const t = change(f.name, s, files); if (t !== s) f.data = Buffer.from(t); }
  return files;
}
async function sendOut(slides) {
  const a = (await post("/api/artifacts", { type: "slides", title: "Bike shed" })).j;
  await post(`/api/artifacts/${a.id}/deck/ops`, { ops: slides.map((s) => ({ op: "slide.add", id: s.id, html: s.lines.map((l, i) => (i ? `<p class="t-body">${l}</p>` : `<h2 class="t-h2">${l}</h2>`)).join("") })) });
  const places = [];
  const body = pptx({ title: "Bike shed", slides: slides.map((s) => ({ id: s.id, items: s.lines.map((l, i) => text(l, 100 + i * 150, i)) })), source: `${a.id} k1`, places });
  openDeckBack({ store: S.app.store }).sent(a.id, body, "k1", places);
  return { id: a.id, body };
}
const bring = (id, files, name = "back.pptx") => post(`/api/artifacts/import?file=${encodeURIComponent(name)}`, Array.isArray(files) ? zip(files, { deflate: true }) : files, "application/octet-stream");
const by = (who) => (name, s) => (name === "docProps/core.xml" ? s.replace(/<cp:lastModifiedBy>[^<]*</, `<cp:lastModifiedBy>${who}<`) : s);

test("from a real file: the first 12% she changed is the first on the slide; Shift+Enter keeps its space", async () => {
  const { id, body } = await sendOut([{ id: "one", lines: ["Growth", "12%", "12%"] }, { id: "two", lines: ["Plan", "Open in June and close in May"] }]);
  let k = 0;
  const files = changed(body, (name, s) => {
    if (name === "ppt/slides/slide1.xml") return s.replace(/<a:t>12%<\/a:t>/g, (m) => (++k === 1 ? "<a:t>15%</a:t>" : m));
    if (name === "ppt/slides/slide2.xml") return s.replace(/<a:r>((?:(?!<\/a:r>).)*?)<a:t>Open in June and close in May<\/a:t><\/a:r>/s, (m, p) => `<a:r>${p}<a:t>Open in June</a:t></a:r><a:br/><a:r>${p}<a:t>and close in April</a:t></a:r>`);
    return by("Femke Jansen")(name, s);
  });
  assert.equal((await bring(id, files)).j.edits, 2);
  const w = await waiting(id);
  assert.deepEqual(w.map((x) => [x.slide, said(x.edits)]), [["one", [{ was: "12%", now: "15%", n: 2, k: 0 }]], ["two", [{ was: "Open in June and close in May", now: "Open in June and close in April", n: 1, k: 0 }]]]);
  const html = await slideHtml(id, "one"), r = take(html, w[0].edits);
  assert.match(words(r.html), /Growth 15% 12%/);
});

test("a slide copied in her file: neither copy is taken for it, what changed in it waits apart, and the file says so", async () => {
  const { id, body } = await sendOut([{ id: "one", lines: ["Growth", "12%"] }, { id: "two", lines: ["Plan", "Q1"] }]);
  const files = readZip(body);
  const s1 = files.find((f) => f.name === "ppt/slides/slide1.xml");
  files.push({ name: "ppt/slides/slide9.xml", data: Buffer.from(s1.data.toString().replace("<a:t>12%</a:t>", "<a:t>40%</a:t>")) });
  for (const f of files) {
    if (f.name === "ppt/_rels/presentation.xml.rels") f.data = Buffer.from(f.data.toString().replace("</Relationships>", '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide9.xml"/></Relationships>'));
    if (f.name === "ppt/presentation.xml") f.data = Buffer.from(f.data.toString().replace("</p:sldIdLst>", '<p:sldId id="999" r:id="rId99"/></p:sldIdLst>'));
  }
  const r = await bring(id, files);
  assert.ok(r.j.notes.some((n) => /Slide 1 stands 2 times in the file \(its slides 1, 3\): a copy isn't brought in, and what was changed in them waits apart/.test(n)), JSON.stringify(r.j.notes));
  const w = await waiting(id);
  assert.deepEqual(w.map((x) => [x.slide, x.edits.map((e) => [e.was, e.now, e.apart])]), [["one", [["12%", "40%", "copy"]]]]);
  const t = take(await slideHtml(id, "one"), w[0].edits);
  assert.equal(t.edits.length, 0, "nothing taken");
});

test("slides sorted in a file that lost their names: each slide's changes go to its own slide, by its words", async () => {
  const { id, body } = await sendOut([{ id: "one", lines: ["North", "Open in June", "12 bikes"] }, { id: "two", lines: ["South", "Close in May", "8 bikes"] }]);
  const files = changed(body, (name, s) => {
    if (/^ppt\/slides\/slide\d\.xml$/.test(name)) s = s.replace(/(<p:cSld)\s+name="[^"]*"/, "$1");
    if (name === "ppt/slides/slide2.xml") s = s.replace("<a:t>8 bikes</a:t>", "<a:t>9 bikes</a:t>");
    if (name === "ppt/presentation.xml") s = s.replace(/<p:sldIdLst>([\s\S]*?)<\/p:sldIdLst>/, (m, l) => { const x = l.match(/<p:sldId [^>]*\/>/g); return `<p:sldIdLst>${x.reverse().join("")}</p:sldIdLst>`; });
    return s;
  });
  await bring(id, files);
  assert.deepEqual((await waiting(id)).map((x) => [x.slide, x.edits.map((e) => e.now)]), [["two", ["9 bikes"]]]);
});

test("the same comment on two slides comes on both; her newer file with a change taken back leaves nothing waiting", async () => {
  const { id, body } = await sendOut([{ id: "one", lines: ["North", "a"] }, { id: "two", lines: ["South", "b"] }]);
  const files = changed(body, (name, s) => {
    if (name === "ppt/slides/slide1.xml") s = s.replace("<a:t>a</a:t>", "<a:t>aa</a:t>");
    if (name === "ppt/_rels/presentation.xml.rels") s = s.replace("</Relationships>", '<Relationship Id="rIdCa" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/commentAuthors" Target="commentAuthors.xml"/></Relationships>');
    for (const n of [1, 2]) if (name === `ppt/slides/_rels/slide${n}.xml.rels`) s = s.replace("</Relationships>", `<Relationship Id="rIdCm" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments/comment${n}.xml"/></Relationships>`);
    return by("Femke Jansen")(name, s);
  });
  files.push({ name: "ppt/commentAuthors.xml", data: Buffer.from('<?xml version="1.0"?><p:cmAuthorLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cmAuthor id="1" name="Femke Jansen" initials="FJ" lastIdx="2" clrIdx="0"/></p:cmAuthorLst>') });
  for (const n of [1, 2]) files.push({ name: `ppt/comments/comment${n}.xml`, data: Buffer.from(`<?xml version="1.0"?><p:cmLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cm authorId="1" dt="2026-12-24T20:10:00.000" idx="${n}"><p:pos x="600" y="300"/><p:text>Source?</p:text></p:cm></p:cmLst>`) });
  const r = await bring(id, files, "v1.pptx");
  assert.equal(r.j.comments, 2, "one on each slide");
  assert.equal((await waiting(id)).length, 1);
  // her next file, from the same export, with "aa" back to "a"
  const v2 = changed(body, by("Femke Jansen"));
  await bring(id, v2, "v2.pptx");
  assert.deepEqual(await waiting(id), [], "her newer file takes the place of her older one");
});

test("taken: what isn't sure stays on the line apart, the rest goes", async () => {
  const { id, body } = await sendOut([{ id: "one", lines: ["Growth", "12%", "Q1"] }]);
  const files = changed(body, (name, s) => (name === "ppt/slides/slide1.xml" ? s.replace("<a:t>12%</a:t>", "<a:t>15%</a:t>").replace("<a:t>Q1</a:t>", "<a:t>Q2</a:t>") : s));
  await bring(id, files);
  const [w] = await waiting(id);
  assert.equal(w.edits.length, 2);
  // he put a second 12% on the slide since: that one isn't sure any more; Q1 is
  const html = (await slideHtml(id, "one")).replace(/(<p class="t-body">12%<\/p>)/, "$1$1");
  const r = take(html, w.edits);
  assert.equal(r.edits.length, 1);
  assert.deepEqual(r.apart.map((e) => [e.was, e.apart, e.here]), [["12%", "many", 2]]);
  const done = await post(`/api/artifacts/${id}/pptx-back`, { key: w.key, left: r.apart });
  assert.deepEqual(done.j.waiting.map((x) => x.edits.map((e) => [e.was, e.now, e.apart, e.here])), [[["12%", "15%", "many", 2]]]);
  // made-up edits in left are not kept
  const again = await post(`/api/artifacts/${id}/pptx-back`, { key: w.key, left: [{ was: "x", now: "y" }] });
  assert.deepEqual(again.j.waiting, []);
});

test("a file with a slide she added says so, not \"no words changed in it\"", async () => {
  globalThis.document ??= {};
  const { backSaid } = await import("../viewer/import-many.js");
  const said = backSaid({ type: "slides", edits: 0, slides: 0, comments: 0, notes: ['The file has a slide more (its slide 4: "A second shed"): add it by hand if it should be here.'] });
  assert.doesNotMatch(said, /no words changed/);
  assert.match(said, /a slide more \(its slide 4: "A second shed"\): add it by hand if it should be here$/);
  assert.equal(backSaid({ type: "slides", edits: 0, slides: 0, comments: 0, notes: [] }), "no words changed in it");
});
