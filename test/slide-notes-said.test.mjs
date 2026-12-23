// Speaker notes from a doc (lib/turn-deck.mjs, viewer/slide-said.js): sentences to read aloud, no list marks; and when
// the slide's words change (a person or an agent), the notes panel says so with one click to take the new words in,
// never writing over notes somebody typed.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { deckOf } from "../lib/turn-deck.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { slideLines, spoken, notesChanged, takeNewWords, keepNotes } from "../viewer/slide-said.js";
import { applyDeckOps, emptyDeck } from "../viewer/deck-ops.js";
import { startServer } from "./helpers.mjs";
import { openDeck, until, sleep } from "./deck-page.mjs";

const MD = `# Ride plan

We ride to the coast in May if the bikes are ready by then.

## Steps

1. Pick the route
2. Check the bikes
3. Ask the riders

## Risks

- Rain on the day, and the coast road floods.
- Flat tyres on the gravel part.

## Who helps

The club lends six bikes for the day. Noor asks the shop on Monday; if they can't, we borrow from the school.
`;
const blocksOf = (md) => { const d = parseDoc(md); return Array.isArray(d) ? d : d.blocks; };
const ops = () => deckOf({ title: "Ride plan", parts: [{ title: "Ride plan", blocks: blocksOf(MD) }], points: true }).ops;
const titled = (list, t) => list.find((o) => new RegExp(`<h[12][^>]*>${t}<`).test(o.html));
const withLine = (html, after, line) => html.replace(`${after}</p>`, `${after}</p>\n  <p class="t-body oa-bullet" style="margin-left: 38px;">${line}</p>`);

test("a doc's deck has notes in sentences to read aloud: no dashes or numbers before them, each with an end", () => {
  const list = ops();
  const risks = titled(list, "Risks"), steps = titled(list, "Steps");
  assert.equal(risks.notes, "Rain on the day, and the coast road floods. Flat tyres on the gravel part.");
  assert.equal(steps.notes, "First: Pick the route. Second: Check the bikes. Third: Ask the riders.");
  for (const o of list) assert.doesNotMatch(o.notes || "", /^\s*([-*•]|\d+\.)\s/m, o.notes);
  // what they were made from: the slide's lines as the page reads them, and the notes as made
  assert.deepEqual(risks.notesFrom.lines.map((x) => x.w), slideLines(risks.html).map((x) => x.w));
  assert.equal(risks.notesFrom.made, risks.notes);
  assert.equal(spoken("- Rain"), "Rain.");
  assert.equal(spoken("12. Done!"), "Then: Done!");
});

test("an agent adds a risk: the notes say the slide changed, and taking the new words in says all three", () => {
  const r = titled(ops(), "Risks");
  const s = { notes: r.notes, notesFrom: r.notesFrom };
  assert.equal(notesChanged(s, r.html), null, "nothing changed yet");
  const html = withLine(r.html, "Flat tyres on the gravel part", "No shop open on Sunday");
  const c = notesChanged(s, html);
  assert.equal(c.typed, false);
  assert.deepEqual(c.added, ["No shop open on Sunday"]);
  const t = takeNewWords(s, html);
  assert.equal(t.notes, "Rain on the day, and the coast road floods. Flat tyres on the gravel part. No shop open on Sunday.");
  assert.equal(notesChanged({ notes: t.notes, notesFrom: t.notesFrom }, html), null, "told once, then quiet");
});

test("one point of a cut paragraph changes: none of the old paragraph stays in the notes", () => {
  const w = titled(ops(), "Who helps");
  assert.match(w.notes, /Noor asks the shop on Monday; if they can't, we borrow from the school\./);
  const html = w.html.replace("Noor asks", "Kim asks");
  const t = takeNewWords({ notes: w.notes, notesFrom: w.notesFrom }, html);
  assert.doesNotMatch(t.notes, /Noor/);
  assert.match(t.notes, /^The club lends six bikes for the day\. Kim asks the shop on Monday/);
});

test("notes somebody typed are never written over: the new words go at their end, and Keep leaves them be", () => {
  const r = titled(ops(), "Risks");
  const mine = "Say this slowly. Rain is the big one.";
  const s = { notes: mine, notesFrom: r.notesFrom };
  const html = withLine(r.html, "Flat tyres on the gravel part", "No shop open on Sunday");
  assert.equal(notesChanged(s, html).typed, true);
  const t = takeNewWords(s, html);
  assert.equal(t.notes, `${mine}\n\nNo shop open on Sunday.`);
  const k = keepNotes(s, html);
  assert.equal(k.notes, undefined, "Keep doesn't touch the notes");
  assert.equal(notesChanged({ notes: mine, notesFrom: k.notesFrom }, html), null);
  // a line taken out: said, and the typed notes stay as they are
  const less = r.html.replace(/\s*<p[^>]*>Flat tyres on the gravel part<\/p>/, "");
  const c = notesChanged(s, less);
  assert.deepEqual([c.added, c.gone], [[], ["Flat tyres on the gravel part"]]);
  assert.equal(takeNewWords(s, less).notes, mine);
});

test("deck ops keep notesFrom, check its shape, and undo takes it back with the notes", () => {
  const files = new Map();
  const ctx = { text: (f) => files.get(f) ?? null };
  const r = titled(ops(), "Risks");
  let d = applyDeckOps(emptyDeck(), [{ op: "slide.add", id: "r", html: r.html, notes: r.notes, notesFrom: r.notesFrom }], ctx);
  for (const [f, h] of d.files.write) files.set(f, h);
  assert.deepEqual(d.deck.slides[0].notesFrom, r.notesFrom);
  const html = withLine(files.get("slide-r.html"), "Flat tyres on the gravel part", "No shop open on Sunday");
  const t = takeNewWords(d.deck.slides[0], html);
  const u = applyDeckOps(d.deck, [{ op: "slide.update", slide: "r", ...t, undo: true }], ctx);
  assert.equal(u.deck.slides[0].notes, t.notes);
  const back = applyDeckOps(u.deck, u.results[0].undo, ctx);
  assert.equal(back.deck.slides[0].notes, r.notes);
  assert.deepEqual(back.deck.slides[0].notesFrom, r.notesFrom);
  assert.throws(() => applyDeckOps(d.deck, [{ op: "slide.update", slide: "r", notesFrom: { lines: "no" } }], ctx), /notesFrom/);
  assert.equal(applyDeckOps(d.deck, [{ op: "slide.update", slide: "r", notesFrom: null }], ctx).deck.slides[0].notesFrom, undefined);
});

let S = null;
after(async () => { await sleep(200); await S?.stop(); });

test("on the page: after an agent's change the notes panel says it quietly, and one click takes the new words in", async () => {
  S ||= await startServer({ watch: false, browser: null });
  const call = async (m, p, body) => (await fetch(S.url + p, { method: m, headers: { "content-type": "application/json", connection: "close" }, body: body && JSON.stringify(body) })).json();
  const doc = await call("POST", "/api/artifacts", { type: "doc", title: "Ride plan" });
  const tab = (await call("GET", `/api/artifacts/${doc.id}/doc`)).tabs[0].id;
  await call("PUT", `/api/artifacts/${doc.id}/doc/tabs/${tab}`, { markdown: MD });
  const deck = await call("POST", `/api/artifacts/${doc.id}/turn-into`, { to: "slides" });
  const slides = (await call("GET", `/api/artifacts/${deck.id}/deck`)).deck.slides;
  const risks = slides[2];
  const file = await (await fetch(`${S.url}/a/${deck.id}/files/project/${risks.file}`)).text();
  await call("POST", `/api/artifacts/${deck.id}/deck/ops`, { as: "agent", name: "Helper", ops: [{ op: "slide.html", slide: risks.id, html: withLine(file, "Flat tyres on the gravel part", "No shop open on Sunday") }] });

  const p = await openDeck(S.url, deck.id);
  await until(() => p.slides.length >= 4, "the slides");
  p.click(p.all(".strip-item .thumb")[2]);
  await until(() => p.cur?.id === risks.id, "the Risks slide");
  const line = p.$(".notes-changed");
  await until(() => !line.hidden, "the line over the notes");
  assert.match(line.textContent, /The slide changed since these notes were made\./);
  assert.equal(p.$("#slide-notes textarea").value, "Rain on the day, and the coast road floods. Flat tyres on the gravel part.");
  p.click(line.querySelector('[data-do="take"]'));
  await until(() => /No shop open on Sunday\.$/.test(p.cur.notes || ""), "the new words in the notes");
  await until(() => line.hidden, "quiet again");
  assert.equal(p.$("#slide-notes textarea").value, p.cur.notes);
  // another slide's notes say nothing
  p.click(p.all(".strip-item .thumb")[1]);
  await until(() => p.cur?.id === slides[1].id, "the Steps slide");
  await sleep(100);
  assert.ok(line.hidden);
});
