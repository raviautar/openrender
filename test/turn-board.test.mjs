// A whiteboard made into a doc and into slides: sections, a flow with its arrows, a table, votes, a second page, and what
// has no place listed at the end. The board stays as it was.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";

let srv, T, id, was;
before(async () => {
  srv = await startServer({ watch: false });
  T = makeTurnInto({ store: srv.app.store, docs: srv.app.docs });
  id = srv.app.store.create({ type: "whiteboard", title: "Team offsite" }).id;
  const ops = [], add = (k, item) => ops.push({ op: "item.add", id: k, item });
  add("t", { kind: "text", x: 0, y: -120, w: 700, text: "Where should we go?", size: 48 });
  [["Seaside", ["Cheap in March", "Windy, bring a coat"]], ["Mountains", ["Two hours by train", "Skiing if the snow holds"]]].forEach(([name, list], i) => {
    add("s" + i, { kind: "section", x: i * 520, y: 0, w: 480, h: 300, title: name });
    list.forEach((text, k) => add(`n${i}${k}`, { kind: "sticky", x: i * 520 + 30 + k * 210, y: 60, w: 180, h: 180, text, fill: "yellow" }));
  });
  add("v1", { kind: "sticker", x: 140, y: 80, size: 40, name: "thumbs-up" });
  add("v2", { kind: "sticker", x: 160, y: 130, size: 40, name: "thumbs-up" });
  add("far", { kind: "sticker", x: 4000, y: 60, size: 40, name: "star" });
  add("tb", { kind: "table", x: 0, y: 460, w: 600, h: 150, rows: [["Place", "Cost"], ["Seaside", "€180"], ["Mountains", "€240"]] });
  ops.push({ op: "page.add", page: { id: "p2", name: "How we decide" } });
  [["a", "Collect ideas", 0], ["b", "Vote", 300], ["c", "Book it", 600]].forEach(([k, text, x]) => add("q" + k, { kind: "shape", page: "p2", x, y: 0, w: 200, h: 110, text, shape: "rect", fill: "white" }));
  add("c1", { kind: "connector", page: "p2", from: { item: "qa" }, to: { item: "qb" } });
  add("c2", { kind: "connector", page: "p2", from: { item: "qb" }, to: { item: "qc" }, label: "most votes" });
  srv.app.store.boardOps(id, ops);
  was = JSON.stringify(srv.app.store.readBoard(id).board);
});
after(async () => { await srv?.stop(); });

test("a whiteboard into a doc: sections as headings, votes counted, the flow drawn and in words, what's left at the end", () => {
  const r = T.turnInto(id, "doc");
  assert.equal(r.title, "Team offsite (doc)");
  const md = srv.app.docs.readTab(r.id, null).markdown;
  assert.match(md, /# Where should we go\?/);
  assert.match(md, /## Seaside\n\n- Cheap in March _\(2 thumbs-ups\)_\n- Windy, bring a coat/);
  assert.match(md, /## Mountains\n\n- Two hours by train\n- Skiing if the snow holds/);
  assert.match(md, /\| Place \| Cost \|/);
  assert.match(md, /\| Mountains \| €240 \|/);
  assert.match(md, /# How we decide/);
  assert.match(md, /most votes/);
  const file = /!\[Drawing: [^\]]*\]\((assets\/drawing-1\.svg)\)/.exec(md);
  assert.ok(file, "the flow is drawn");
  const svg = fs.readFileSync(path.join(srv.app.store.rootOf(r.id), file[1]), "utf8");
  for (const w of ["Collect ideas", "Vote", "Book it", "most votes"]) assert.ok(svg.includes(w), w);
  assert.deepEqual(r.left, ["a star sticker on no item"]);
  assert.match(md, /### Not in this doc[\s\S]*- A star sticker on no item/);
  assert.equal(JSON.stringify(srv.app.store.readBoard(id).board), was);
});

test("a whiteboard into slides: every word of the board is in the deck, the flow as boxes that can be edited", () => {
  const r = T.turnInto(id, "slides");
  assert.equal(r.type, "slides");
  const { deck } = srv.app.store.readDeck(r.id);
  const html = deck.slides.map((s) => fs.readFileSync(srv.app.store.slideFile(r.id, s.file), "utf8"));
  const all = html.join("\n");
  for (const w of ["Where should we go?", "Seaside", "Cheap in March", "Windy, bring a coat", "Mountains", "Skiing if the snow holds", "€240", "How we decide", "Collect ideas", "Book it", "most votes"]) assert.ok(all.includes(w), w);
  assert.ok(html.some((h) => />Vote</.test(h) && /<svg/.test(h)), "boxes are words on the slide, arrows a drawing");
  assert.equal(deck.slides.at(-1).skip, true);
  assert.match(html.at(-1), /Not on these slides[\s\S]*A star sticker on no item/);
  assert.equal(JSON.stringify(srv.app.store.readBoard(id).board), was);
});

test("an empty whiteboard makes nothing, and leaves nothing half made", () => {
  const e = srv.app.store.create({ type: "whiteboard" }).id, n = srv.app.store.list().length;
  assert.throws(() => T.turnInto(e, "doc"), (x) => x.status === 400 && /empty/.test(x.message));
  assert.equal(srv.app.store.list().length, n);
});
