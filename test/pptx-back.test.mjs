// A deck's PowerPoint, sent out and come back from a colleague: it lands on its own deck, not as a second deck. The words
// she changed wait there slide by slide for him to take or leave (nothing on a slide changes by itself), her comments are
// comments on their slides, a slide she added or took out is said. Made-up words and people.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { pptx } from "../lib/pptx.mjs";
import { readZip, zip } from "../lib/zip.mjs";
import { openDeckBack, readBack, parasChanged } from "../lib/deck-back.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });
const post = async (p, body, type = "application/json") => { const r = await fetch(S.url + p, { method: "POST", headers: { "content-type": type }, body: type === "application/json" ? JSON.stringify(body) : body }); return { status: r.status, j: await r.json() }; };
const text = (t, y) => ({ kind: "text", x: 128, y, w: 1600, h: 80, paras: [{ runs: [{ text: t, size: 40, color: "#152038", font: "Arial" }] }] });

// The file as the export makes it: the deck's id and stamp in it, each slide named by its id.
async function sendOut() {
  const a = (await post("/api/artifacts", { type: "slides", title: "Shed plan" })).j;
  await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [
    { op: "slide.add", id: "one", html: `<h2 class="t-h2">A shed for six bikes</h2><p class="t-body">Paying from month 7</p>` },
    { op: "slide.add", id: "two", html: `<h2 class="t-h2">Three risks</h2><p class="t-body">A builder is hard to find</p>` },
    { op: "slide.add", id: "three", html: `<h2 class="t-h2">The ask</h2><p class="t-body">€9,000 over 3 years</p>` },
  ] });
  const body = pptx({ title: "Shed plan", slides: [
    { id: "one", items: [text("A shed for six bikes", 100), text("Paying from month 7", 300)] },
    { id: "two", items: [text("Three risks", 100), text("A builder is hard to find", 300)], notes: "Name the builder we asked." },
    { id: "three", items: [text("The ask", 100), text("€9,000 over 3 years", 300)] },
  ], source: `${a.id} k1` });
  openDeckBack({ store: S.app.store }).sent(a.id, body, "k1");
  return { id: a.id, body };
}
// Opened and changed in PowerPoint by someone else
function edited(body, change) {
  const files = readZip(body);
  for (const f of files) { const s = f.data.toString("utf8"); const t = change(f.name, s); if (t !== s) f.data = Buffer.from(t); }
  return zip(files, { deflate: true });
}
const COMMENT = (slide) => (name, s) => {
  if (name === "ppt/_rels/presentation.xml.rels") return s.replace("</Relationships>", '<Relationship Id="rIdCa" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/commentAuthors" Target="commentAuthors.xml"/></Relationships>');
  if (name === `ppt/slides/_rels/slide${slide}.xml.rels`) return s.replace("</Relationships>", '<Relationship Id="rIdCm" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments/comment1.xml"/></Relationships>');
  return s;
};

test("the words of each paragraph that changed, one put in and one taken out", () => {
  const said = (l) => l.map(({ was, now, after }) => ({ was, now, ...(after != null ? { after } : {}) }));
  assert.deepEqual(said(parasChanged(["A", "B", "C"], ["A", "B2", "C"])), [{ was: "B", now: "B2" }]);
  assert.deepEqual(said(parasChanged(["A", "C"], ["A", "B", "C"])), [{ was: "", now: "B", after: "A" }]);
  assert.deepEqual(said(parasChanged(["A", "B", "C"], ["A", "C"])), [{ was: "B", now: "" }]);
  // each with its place: paragraph i of the one, j of the other
  assert.deepEqual(parasChanged(["A", "B", "C"], ["A", "B2", "C"]).map((e) => [e.i, e.j]), [[1, 1]]);
});

test("a deck's PowerPoint come back with changed words and a comment lands on its own deck, waiting for him", async () => {
  const { id, body } = await sendOut();
  assert.match(readBack(body).source, new RegExp(`^${id} k1$`));
  assert.deepEqual(readBack(body).slides.map((s) => s.name), ["one", "two", "three"]);
  const back = edited(body, (name, s) => {
    if (name === "ppt/slides/slide1.xml") return s.replace("<a:t>Paying from month 7</a:t>", "<a:t>First repayment in month 7</a:t>");
    if (name === "ppt/slides/slide2.xml") return s.replace("<a:t>A builder is hard to find</a:t>", "<a:t>We are talking to one already</a:t>");
    if (name === "docProps/core.xml") return s.replace(/<cp:lastModifiedBy>[^<]*</, "<cp:lastModifiedBy>Femke Jansen<");
    return COMMENT(3)(name, s);
  });
  const files = readZip(back);
  files.push({ name: "ppt/commentAuthors.xml", data: Buffer.from('<?xml version="1.0"?><p:cmAuthorLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cmAuthor id="1" name="Femke Jansen" initials="FJ" lastIdx="1" clrIdx="0"/></p:cmAuthorLst>') });
  files.push({ name: "ppt/comments/comment1.xml", data: Buffer.from('<?xml version="1.0"?><p:cmLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cm authorId="1" dt="2026-12-24T20:10:00.000" idx="1"><p:pos x="600" y="300"/><p:text>Is that with the floor?</p:text></p:cm></p:cmLst>') });
  const file = zip(files, { deflate: true });
  const before = await (await fetch(`${S.url}/api/artifacts`)).json();
  const r = await post("/api/artifacts/import?file=Shed%20plan%20FJ.pptx&as=agent&name=Claude", file, "application/octet-stream");
  assert.equal(r.status, 200);
  assert.equal(r.j.id, id, "onto its own deck");
  assert.equal(r.j.back, true);
  assert.deepEqual([r.j.slides, r.j.edits, r.j.comments, r.j.by], [2, 2, 1, ["Femke Jansen"]]);
  assert.equal((await (await fetch(`${S.url}/api/artifacts`)).json()).length, before.length, "no second deck");
  // nothing on the slides changed by itself
  const slide = async (sid) => (await fetch(`${S.url}/api/artifacts/${id}/files/project/slide-${sid}.html`)).text();
  assert.match(await slide("one"), /Paying from month 7/);
  // what waits, slide by slide
  const w = (await (await fetch(`${S.url}/api/artifacts/${id}/pptx-back`)).json()).waiting;
  assert.deepEqual(w.map((x) => [x.slide, x.by, x.file, x.edits.map(({ was, now, n, k }) => ({ was, now, n, k }))]), [
    ["one", "Femke Jansen", "Shed plan FJ.pptx", [{ was: "Paying from month 7", now: "First repayment in month 7", n: 1, k: 0 }]],
    ["two", "Femke Jansen", "Shed plan FJ.pptx", [{ was: "A builder is hard to find", now: "We are talking to one already", n: 1, k: 0 }]],
  ]);
  // her comment, on slide three
  const threads = (await (await fetch(`${S.url}/api/artifacts/${id}/comments`)).json()).threads;
  const c = threads.find((t) => /with the floor/.test(t.messages[0].text));
  assert.equal(c.page, "three");
  assert.equal(c.messages[0].text, "Femke Jansen (in PowerPoint): Is that with the floor?");
  // the same file again: no second comment, the same waiting changes
  const again = await post("/api/artifacts/import?file=Shed%20plan%20FJ.pptx", file, "application/octet-stream");
  assert.equal(again.j.comments, 0);
  assert.equal((await (await fetch(`${S.url}/api/artifacts/${id}/pptx-back`)).json()).waiting.length, 2);
  // one taken (or left): it goes from the list
  const done = await post(`/api/artifacts/${id}/pptx-back`, { key: w[0].key });
  assert.deepEqual(done.j.waiting.map((x) => x.slide), ["two"]);
  // the file kept by OpenRender, not written as a file
  const put = await fetch(`${S.url}/api/artifacts/${id}/files/pptx/back.json`, { method: "PUT", body: "{}" });
  assert.equal(put.status, 400);
});

test("a slide added and one taken out in her copy are said, not brought in", async () => {
  const { id, body } = await sendOut();
  // her copy without slide two (its place in the presentation gone)
  const back = edited(body, (name, s) => (name === "ppt/presentation.xml" ? s.replace(/<p:sldId [^>]*r:id="([^"]+)"[^>]*\/>/g, (m, i, off) => (/id="257"/.test(m) ? "" : m)) : s));
  const r = await post("/api/artifacts/import?file=x.pptx", back, "application/octet-stream");
  assert.equal(r.j.id, id);
  assert.equal(r.j.edits, 0);
  assert.ok(r.j.notes.some((n) => /Slide 2 isn't in the file: it was taken out there, and stays here/.test(n)), JSON.stringify(r.j.notes));
});

test("slides put in another order in her copy: said, and the order here stays", async () => {
  const { id, body } = await sendOut();
  const swap = (s) => { const l = s.match(/<p:sldId [^>]*\/>/g); return s.replace(l.join(""), [...l.slice(1), l[0]].join("")); };
  const r = await post("/api/artifacts/import?file=x.pptx", edited(body, (name, s) => (name === "ppt/presentation.xml" ? swap(s) : s)), "application/octet-stream");
  assert.deepEqual([r.j.id, r.j.edits], [id, 0]);
  assert.ok(r.j.notes.some((n) => /^The slides stand in another order in the file \((2, 1|2, 3, 1)\): that isn't brought in, the order here stays\.$/.test(n)), JSON.stringify(r.j.notes));
  // the file as it went out says nothing of it
  const same = await post("/api/artifacts/import?file=y.pptx", body, "application/octet-stream");
  assert.ok(!(same.j.notes || []).some((n) => /another order/.test(n)));
});

test("a PowerPoint that didn't go out from a deck here comes in as a new deck, as before", async () => {
  const body = pptx({ title: "Elsewhere", slides: [{ items: [text("Made somewhere else", 100)] }] });
  const r = await post("/api/artifacts/import?file=else.pptx", body, "application/octet-stream");
  assert.equal(r.status, 201);
  assert.ok(!r.j.back);
  assert.equal(r.j.type, "slides");
});

test("what she changed and someone put in already (an agent, or by hand) doesn't wait any more", async () => {
  const { id, body } = await sendOut();
  const back = edited(body, (name, s) => (name === "ppt/slides/slide3.xml" ? s.replace("<a:t>€9,000 over 3 years</a:t>", "<a:t>€9,500 over 3 years</a:t>") : s));
  const r = await post("/api/artifacts/import?file=y.pptx", back, "application/octet-stream");
  assert.equal(r.j.edits, 1);
  const waiting = async () => (await (await fetch(`${S.url}/api/artifacts/${id}/pptx-back`)).json()).waiting;
  assert.equal((await waiting()).length, 1);
  const now = await (await fetch(`${S.url}/api/artifacts/${id}/files/project/slide-three.html`)).text();
  const put = await fetch(`${S.url}/api/artifacts/${id}/files/project/slide-three.html`, { method: "PUT", body: now.replace("€9,000 over 3 years", "€9,500 over 3 years") });
  assert.ok(put.ok, await put.text());
  assert.deepEqual(await waiting(), []);
});

test("sent from Your renders (with the page's retry mark) a PowerPoint still comes back onto its deck; new=1 makes a deck of its own", async () => {
  const { id, body } = await sendOut();
  const back = edited(body, (name, s) => name === "ppt/slides/slide1.xml" ? s.replace("<a:t>Paying from month 7</a:t>", "<a:t>Paying from month 8</a:t>") : s);
  const r = await post("/api/artifacts/import?file=home.pptx&mid=deck-home-0001", back, "application/octet-stream");
  assert.equal(r.j.id, id);
  assert.ok(r.j.back);
  const fresh = await post("/api/artifacts/import?file=home.pptx&mid=deck-home-0002&new=1", back, "application/octet-stream");
  assert.notEqual(fresh.j.id, id);
  assert.ok(!fresh.j.back);
});

// Speaker notes changed in her copy wait on their slide as a change, like its words (25 Dec 2026: lost without a word).
test("speaker notes changed in her copy wait on the slide as a change to take", async () => {
  const { id, body } = await sendOut();
  const back = edited(body, (name, s) => (/notesSlide2\.xml$/.test(name) ? s.replace("Name the builder we asked.", "Name the builder we asked. Say he starts in May.") : s));
  const r = await post("/api/artifacts/import?file=x.pptx", back, "application/octet-stream");
  assert.deepEqual([r.j.id, r.j.edits], [id, 1]);
  assert.deepEqual(r.j.list, [{ slide: 2, edits: [{ notes: true, was: "Name the builder we asked.", now: "Name the builder we asked. Say he starts in May." }] }]);
  const w = (await (await fetch(`${S.url}/api/artifacts/${id}/pptx-back`)).json()).waiting;
  assert.equal(w.length, 1);
  // taken here (the notes say it now): it goes from the list
  await post(`/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.update", slide: "two", notes: "Name the builder we asked.  Say he starts in May." }] });
  assert.deepEqual((await (await fetch(`${S.url}/api/artifacts/${id}/pptx-back`)).json()).waiting, []);
  // the file as it went out has none
  const same = await post("/api/artifacts/import?file=y.pptx", body, "application/octet-stream");
  assert.equal(same.j.edits, 0);
});
