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

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const words = (html) => clean(html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<"));
const take = (html, changes) => { const r = edited(html, changes); return { ...r, html: B.applyEdits(html, r.edits).text }; };

test("the same figure twice on a slide: her change to the first goes to the first; both changed, both go in", () => {
  const html = `<!doctype html><html><body><section><h2>Growth</h2><p>12%</p><p>12%</p></section></body></html>`;
  const was = { paras: ["Growth", "12%", "12%"], keys: ["2:0", "3:0", "4:0"], dom: [0, 1, 2] };
  const first = slideChanges(was, { paras: ["Growth", "15%", "12%"], keys: ["2:0", "3:0", "4:0"] });
  assert.deepEqual(first, [{ was: "12%", now: "15%", n: 2, k: 0 }]);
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
  // a table of equal cells: the cell she changed, by its row and column; one she emptied stays a cell, empty
  const html = `<!doctype html><html><body><section><table><tr><td>0</td><td>0</td></tr><tr><td>0</td><td>0</td></tr></table></section></body></html>`;
  const keys = ["5:0.0:0", "5:0.1:0", "5:1.0:0", "5:1.1:0"], was = { paras: ["0", "0", "0", "0"], keys, dom: [0, 0, 0, 0] };
  const ch = slideChanges(was, { paras: ["0", "0", "7", "0"], keys });
  assert.match(take(html, ch).html, /<tr><td>0<\/td><td>0<\/td><\/tr><tr><td>7<\/td><td>0<\/td><\/tr>/);
  const gone = slideChanges(was, { paras: ["0", "0", "0"], keys: ["5:0.0:0", "5:1.0:0", "5:1.1:0"] });
  assert.match(take(html, gone).html, /<tr><td>0<\/td><td><\/td><\/tr><tr><td>0<\/td><td>0<\/td><\/tr>/);
});

// ---------- a few thousand random slides, changed at random in PowerPoint
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const VOCAB = ["12%", "15%", "Q1", "Q2", "Growth", "Plan", "0", "Open in June", "North", "South", "€9,000", "Close in May"];

function fuzzOne(rand, mode) {
  const pick = (l) => l[Math.floor(rand() * l.length)];
  const edit = (t) => pick([() => t.replace(/\d/, (d) => String((+d + 3) % 10)), () => `${t} more`, () => pick(VOCAB.filter((v) => v !== t)), () => t.replace(/[a-z]/, "x")])() || "z";
  let q = 0;
  const para = (t) => ({ t, q: q++ });
  // the slide, in its own order: boxes of one to three paragraphs, and sometimes a table
  const shapes = [];
  const nBoxes = 2 + Math.floor(rand() * 4);
  for (let b = 0; b < nBoxes; b++) shapes.push({ id: 2 + b, dom: shapes.length, paras: Array.from({ length: 1 + Math.floor(rand() * 3) }, () => para(pick(VOCAB))) });
  if (rand() < 0.4) { const cols = 2 + Math.floor(rand() * 2); shapes.splice(Math.floor(rand() * shapes.length), 0, { id: 40, table: true, rows: Array.from({ length: 2 }, () => Array.from({ length: cols }, () => para(pick(["0", "0", "12%", "5"])))) }); shapes.forEach((s, i) => (s.dom = i)); }
  const html = `<!doctype html><html><body><section>${shapes.map((s) => (s.table ? `<table>${s.rows.map((r) => `<tr>${r.map((c) => `<td data-q="${c.q}">${esc(c.t)}</td>`).join("")}</tr>`).join("")}</table>` : `<div>${s.paras.map((p) => `<p data-q="${p.q}">${esc(p.t)}</p>`).join("")}</div>`)).join("")}</section></body></html>`;
  const orig = new Map(shapes.flatMap((s) => (s.table ? s.rows.flat() : s.paras)).map((p) => [p.q, p.t]));
  // the file: the shapes back to front (not the slide's order), each paragraph with its place
  const file = shapes.slice().sort(() => rand() - 0.5);
  const flat = (list) => {
    const paras = [], keys = [], dom = [];
    for (const s of list) {
      if (s.table) s.rows.forEach((r, ri) => r.forEach((c, ci) => { if (c.t) { paras.push(c.t); keys.push(`${s.id}:${ri}.${ci}:0`); dom.push(s.dom); } }));
      else s.paras.filter((p) => p.t).forEach((p, n) => { paras.push(p.t); keys.push(`${s.id}:${n}`); dom.push(s.dom); });
    }
    return { paras, keys, dom };
  };
  const sent = flat(file);
  // what she does in PowerPoint
  const hers = file.map((s) => (s.table ? { ...s, rows: s.rows.map((r) => r.map((c) => ({ ...c }))) } : { ...s, paras: s.paras.map((p) => ({ ...p })) }));
  const boxes = () => hers.filter((s) => !s.table);
  const ops = [];
  for (let n = 1 + Math.floor(rand() * 3); n > 0; n--) {
    // a file whose shapes lost their ids (made over by another app) has only its words in order to go by: a line taken
    // out of one box and another put in the next box at the same spot reads the same as a word changed, so there one
    // line put in or taken out at most, with the other changes
    // (words swapped between two boxes count as such a line too)
    const structural = ops.some((o) => ["del", "ins", "delbox", "addbox", "swap"].includes(o));
    const op = pick(mode === "keyed" ? ["edit", "edit", "edit", "del", "ins", "delbox", "addbox", "front", "swap", "cell", "empty", "inbox"] : structural ? ["edit", "edit", "cell", "empty"] : ["edit", "edit", "edit", "del", "ins", "delbox", "addbox", "swap", "cell", "empty"]);
    ops.push(op);
    const bx = boxes().filter((s) => s.paras.length), b = bx.length ? pick(bx) : null, tb = hers.find((s) => s.table);
    // (there, words changed into the very words of another line read as those moved: not done)
    const onSlide = () => hers.flatMap((x) => (x.table ? x.rows.flat() : x.paras)).map((p) => p.t);
    const fresh = (t) => { if (mode === "keyed") return edit(t); for (let n = 0; n < 20; n++) { const e = edit(t); if (!onSlide().includes(e) && !orig.has(e) && ![...orig.values()].includes(e)) return e; } return `${t} ${q++}`; };
    if (op === "edit" && b) { const p = pick(b.paras); p.t = fresh(p.t); }
    else if (op === "del" && b) b.paras.splice(Math.floor(rand() * b.paras.length), 1);
    else if (op === "ins" && b) b.paras.splice(Math.floor(rand() * (b.paras.length + 1)), 0, { t: pick(VOCAB), q: null });
    else if (op === "delbox" && b) hers.splice(hers.indexOf(b), 1);
    else if (op === "addbox") hers.splice(Math.floor(rand() * (hers.length + 1)), 0, { id: 100 + hers.length, paras: [{ t: pick(VOCAB), q: null }] });
    else if (op === "front" && hers.length > 1) { const i = Math.floor(rand() * hers.length); hers.push(hers.splice(i, 1)[0]); }
    else if (op === "swap" && bx.length > 1) { const [x, y] = [pick(bx), pick(bx)]; if (x !== y) { const p1 = pick(x.paras), p2 = pick(y.paras); [p1.t, p2.t] = [p2.t, p1.t]; } }
    else if (op === "cell" && tb) { const c = pick(tb.rows.flat()); c.t = fresh(c.t || "0"); }
    else if (op === "empty" && tb) pick(tb.rows.flat()).t = "";
    else if (op === "inbox" && b && b.paras.length > 1) { const p = b.paras.splice(Math.floor(rand() * b.paras.length), 1)[0]; b.paras.splice(Math.floor(rand() * (b.paras.length + 1)), 0, p); }
  }
  const back = flat(hers);
  const truth = new Map([...orig.keys()].map((k) => [k, null]));
  // a box that says word for word what hers says is right, however it got there
  const boxOf = new Map(shapes.flatMap((s) => (s.table ? [] : s.paras.map((p) => [p.q, s]))));
  const sameBox = (k) => { const s = boxOf.get(k), h = s && hers.find((x) => x.id === s.id); return !!s && JSON.stringify(s.paras.map((p) => finals.get(p.q)).filter(Boolean)) === JSON.stringify(h ? h.paras.map((p) => p.t).filter(Boolean) : []); };
  // what her copy has in the same place: the same box (by its id), the same line in it (or the same cell)
  const inPlace = new Map();
  for (const s of shapes) {
    const h = hers.find((x) => x.id === s.id);
    if (!h) continue;
    if (s.table) s.rows.forEach((r, ri) => r.forEach((c, ci) => inPlace.set(c.q, h.rows[ri][ci].t || null)));
    else s.paras.forEach((p, i) => inPlace.set(p.q, h.paras[i]?.t ?? null));
  }
  const added = [];
  for (const s of hers) for (const p of s.table ? s.rows.flat() : s.paras) { if (p.q == null) { if (p.t) added.push(p.t); } else truth.set(p.q, p.t || null); }
  const wasSent = mode === "old" ? { paras: sent.paras } : mode === "ids lost" ? { paras: sent.paras, dom: sent.dom } : sent;
  const ch = slideChanges(wasSent, mode === "keyed" ? back : { paras: back.paras });
  const r = take(html, ch);
  const left = [...r.apart, ...r.gone];
  const root = B.parse(r.html), finals = new Map();
  const walk = (n) => { for (const k of B.kids(n)) { const qa = B.attrOf(k, "data-q"); if (qa != null) finals.set(+qa, clean(B.textOf(k, r.html)) || null); walk(k); } };
  walk(B.nodeAt(root, []));
  const bad = [];
  for (const [k, o] of orig) {
    const f = finals.has(k) ? finals.get(k) : null, t = truth.get(k);
    // a paragraph taken out of a box and another put in its place is the same as one changed: the box says the same
    if (f !== o && f !== t && f !== inPlace.get(k) && !sameBox(k)) bad.push(`wrong place: "${o}" became "${f}" (she made it "${t}")`);
  }
  // what is on the slide now and what her copy says, word for word: each difference is shown on the line
  const now = [...finals.values()].filter(Boolean), hersAll = [...[...truth.values()].filter(Boolean), ...added];
  const minus = (a, b) => { const l = [...b]; return a.filter((x) => { const i = l.indexOf(x); if (i < 0) return true; l.splice(i, 1); return false; }); };
  for (const t of minus(now, hersAll)) if (!left.some((e) => e.was === t)) bad.push(`dropped: "${t}" stays and nothing says it went or changed`);
  for (const t of minus(hersAll, now)) if (!left.some((e) => e.now === t)) bad.push(`dropped: her "${t}" isn't here and nothing says so`);
  return { bad, ops, sent: sent.paras, back: back.paras, ch, html };
}

test("a few thousand random slides changed in PowerPoint: every change taken is in its place, every other one is shown", () => {
  const seen = {};
  for (const mode of ["keyed", "ids lost", "old"]) {
    const rand = rng(mode === "keyed" ? 19 : mode === "ids lost" ? 1919 : 191919);
    const n = (seen[mode] = { taken: 0, apart: 0 });
    for (let i = 0; i < 1500; i++) {
      const r = fuzzOne(rand, mode);
      n.taken += r.ch.filter((c) => !c.apart).length; n.apart += r.ch.filter((c) => c.apart).length;
      assert.deepEqual(r.bad, [], `${mode} #${i}: ${r.ops.join(", ")}\n  sent ${JSON.stringify(r.sent)}\n  back ${JSON.stringify(r.back)}\n  changes ${JSON.stringify(r.ch)}`);
    }
  }
  // from PowerPoint (its shapes keep their ids) most are certain, even with the same words all over the slide; with only
  // the words to go by, much less is
  if (process.env.DECK_FUZZ_SAY) console.log(JSON.stringify(seen));
  assert.ok(seen.keyed.taken > seen.keyed.apart, JSON.stringify(seen));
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
  assert.deepEqual(w.map((x) => [x.slide, x.edits]), [["one", [{ was: "12%", now: "15%", n: 2, k: 0 }]], ["two", [{ was: "Open in June and close in May", now: "Open in June and close in April", n: 1, k: 0 }]]]);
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
