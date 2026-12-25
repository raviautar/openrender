// The hosted site: a deck's PowerPoint come back, brought in on an instance that never loaded the deck. A deck of 300
// random slides (test/fixtures/deck-fuzz.mjs: the same words all over them, her changes at random, from PowerPoint, from
// another app, and onto an export from before places were kept): what waits is in the row, the same as on a computer;
// each slide taken on a third instance (the page's way: the slide's file, then what couldn't be put in); and on a fourth,
// what isn't sure still waits apart, and nothing taken is in the wrong paragraph. 30 slides in a normal run, all 300 with
// FULL=1 (three minutes). Made-up content (test/fake-supabase.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { hosted as setup } from "./fake-supabase.mjs";
import { rng, makeCase, herFile } from "./fixtures/deck-fuzz.mjs";
import { slideChanges, readBack } from "../lib/deck-back.mjs";
import { edited } from "../viewer/deck-back.js";
import * as B from "../viewer/board-source.js";

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

const PART = process.env.FULL === "1" ? 50 : 5;      // a sixth of the slides

test(`hosted: a PowerPoint of ${6 * PART} random slides come back on another instance: what waits is in the row, taken on a third, what isn't sure still there on a fourth`, { timeout: 600000 }, async (t) => {
  const w = setup(t), ann = w.person("ann");
  const id = await ann.make("slides", "Three hundred slides");
  const rand = rng(2519), modes = [...Array(4 * PART).fill("keyed"), ...Array(PART).fill("ids lost"), ...Array(PART).fill("old")];
  const cases = modes.map((m) => makeCase(rand, m));
  for (let i = 0; i < cases.length; i += 50) {
    const r = await ann.call("POST", `/api/artifacts/${id}/deck/ops`, { ops: cases.slice(i, i + 50).map((c, k) => ({ op: "slide.add", id: `s${i + k}`, html: c.section })) });
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  }
  // it went out as a PowerPoint on some instance: what it said is kept in the row (pptx/back.json, as the export keeps it)
  const sentSlides = cases.map((c, i) => (modes[i] === "old" ? { id: `s${i}`, paras: c.sent.paras } : { id: `s${i}`, paras: c.sent.paras, keys: c.sent.keys, dom: c.sent.dom }));
  const row = w.row(id);
  row.content.files["pptx/back.json"] = JSON.stringify({ v: 1, sent: [{ stamp: "k1", at: new Date().toISOString(), slides: sentSlides }], waiting: [] }) + "\n";
  row.rev += 1;

  // her copy, brought in on Your renders of another instance
  const file = herFile({ source: `${id} k1`, slides: cases.map((c, i) => ({ name: `s${i}`, shapes: c.hers, renumber: modes[i] === "ids lost" })) });
  const back = readBack(file);
  const two = w.newHost();
  const got = await ann.call("POST", "/api/artifacts/import?file=her-copy.pptx&mid=home-drop-0300", file, two);
  assert.equal(got.status, 200, JSON.stringify(got.body).slice(0, 300));
  assert.deepEqual([got.body.id, got.body.back], [id, true], "onto the deck, not a new one");

  // a third instance: the same as a computer works out, slide by slide
  const three = w.newHost();
  const waiting = (await ann.call("GET", `/api/artifacts/${id}/pptx-back`, null, three)).body.waiting;
  const want = cases.map((c, i) => slideChanges(sentSlides[i], back.slides[i]));
  const wordsOf = async (sid, host) => ` ${clean(String((await ann.call("GET", `/api/artifacts/${id}/files/project/slide-${sid}.html`, null, host)).body).replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&"))} `;
  // the deck's line lets go by itself of what is on the slide already (lib/deck-back.mjs waiting)
  const there = (words, l) => { const has = (s) => !s || words.includes(` ${clean(s)} `); return l.every((e) => (e.now ? has(e.now) && !(e.was && has(e.was)) : !has(e.was))); };
  for (const x of waiting) assert.deepEqual(x.edits, want[+x.slide.slice(1)], `slide ${x.slide}`);
  const seen = new Set(waiting.map((x) => x.slide));
  for (const [n, ch] of want.entries()) if (ch.length && !seen.has(`s${n}`)) assert.ok(there(await wordsOf(`s${n}`, three), ch), `s${n}: changed in her copy, and nothing waits`);
  assert.ok(waiting.length > 4 * PART, `${waiting.length} slides wait`);

  // Take it on each (the page's way): the slide's file with what is sure, then what couldn't be put in stays
  const left = new Map(), bad = [];
  let taken = 0, apart = 0;
  for (const x of waiting) {
    const n = +x.slide.slice(1), path = `/api/artifacts/${id}/files/project/slide-${x.slide}.html`;
    const html = String((await ann.call("GET", path, null, three)).body);
    const r = edited(html, x.edits), after = r.edits.length ? B.applyEdits(html, r.edits).text : html;
    if (r.edits.length) { const put = await ann.call("PUT", path, Buffer.from(after), three); assert.ok(put.status < 300, `${x.slide}: ${put.status} ${JSON.stringify(put.body).slice(0, 200)}`); }
    const l = [...r.apart, ...r.gone.map((e) => ({ ...e, apart: "since" }))];
    await ann.call("POST", `/api/artifacts/${id}/pptx-back`, { key: x.key, ...(l.length ? { left: l } : {}) }, three);
    if (l.length) left.set(x.slide, l);
    taken += r.edits.length; apart += l.length;
    for (const b of cases[n].judge(after, l)) bad.push(`${x.slide} (${modes[n]}, ${cases[n].ops.join(", ")}): ${b}`);
  }
  assert.deepEqual(bad, [], "nothing in the wrong paragraph, nothing dropped without a word");
  assert.ok(taken > 0 && apart > 0, JSON.stringify({ taken, apart }));

  // a fourth instance: the slides as taken, and what isn't sure still waits apart (unless its words are on the slide
  // already, which the deck's line lets go of by itself)
  const four = w.newHost();
  const still = new Map((await ann.call("GET", `/api/artifacts/${id}/pptx-back`, null, four)).body.waiting.map((x) => [x.slide, x]));
  for (const [sid, l] of left) {
    const x = still.get(sid);
    if (x) { assert.deepEqual(x.edits.map((e) => [e.was, e.now, e.apart]), l.map((e) => [e.was, e.now, e.apart]), sid); continue; }
    assert.ok(there(await wordsOf(sid, four), l), `${sid}: what stayed apart is gone on another instance`);
  }
  for (const sid of still.keys()) assert.ok(left.has(sid), `${sid} waits, but nothing of it stayed`);
  // one slide taken, as the fourth instance has it
  const one = waiting.find((x) => !left.has(x.slide) && x.edits.some((e) => !e.apart));
  if (one) {
    const html = String((await ann.call("GET", `/api/artifacts/${id}/files/project/slide-${one.slide}.html`, null, four)).body);
    const e = one.edits.find((d) => !d.apart && d.now);
    if (e) assert.ok(clean(html.replace(/<[^>]+>/g, " ")).includes(clean(e.now)), `${one.slide} has "${e.now}" on another instance`);
  }
});
