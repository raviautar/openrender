// A whiteboard made into a doc and into slides: sections, a flow with its arrows, a table, votes, a second page, and what
// has no place listed at the end. The board stays as it was.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";
import { boardParts } from "../lib/turn-board.mjs";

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

test("a whiteboard into a doc: sections as headings, votes counted, the flow a diagram, what's left at the end", () => {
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
  const code = /```mermaid\n([\s\S]*?)\n```/.exec(md)?.[1];
  assert.ok(code, "a plain flow is a diagram");
  assert.deepEqual(code.split("\n").map((l) => l.trim()), ["flowchart LR", 'n1["Collect ideas"]', 'n2["Vote"]', 'n3["Book it"]', "n1 --> n2", 'n2 -->|"most votes"| n3']);
  assert.deepEqual(r.left, ["a star sticker on no item"]);
  assert.match(md, /### Not in this doc[\s\S]*- A star sticker on no item/);
  assert.equal(JSON.stringify(srv.app.store.readBoard(id).board), was);
});

test("a flow that goes round is drawn as on the board and told in words; one with odd words in it is still a diagram", () => {
  const board = (items, joins) => {
    const b = srv.app.store.create({ type: "whiteboard", title: "Flow" }).id;
    srv.app.store.boardOps(b, [...items.map((it, i) => ({ op: "item.add", id: `i${i}`, item: { kind: "shape", shape: "rect", x: 0, y: i * 200, w: 200, h: 100, ...it } })),
      ...joins.map(([from, to, label], i) => ({ op: "item.add", id: `c${i}`, item: { kind: "connector", from: { item: `i${from}` }, to: { item: `i${to}` }, ...(label ? { label } : {}) } }))]);
    const r = T.turnInto(b, "doc");
    return { r, md: srv.app.docs.readTab(r.id, null).markdown };
  };
  const round = board([{ text: "Plan" }, { text: "Do" }, { text: "Look" }], [[0, 1], [1, 2, "every week"], [2, 0]]);
  assert.doesNotMatch(round.md, /```mermaid/);
  const file = /!\[Drawing: [^\]]*\]\((assets\/drawing-1\.svg)\)/.exec(round.md);
  assert.ok(file, "the flow is drawn");
  const svg = fs.readFileSync(path.join(srv.app.store.rootOf(round.r.id), file[1]), "utf8");
  for (const w of ["Plan", "Do", "Look", "every week"]) { assert.ok(svg.includes(w), w); assert.ok(round.md.includes(w), w); }
  const odd = board([{ text: 'Is it "new"?', shape: "diamond" }, { text: "<b>50%%{x}\n`a` #3;", fill: "green" }], [[0, 1, 'say "yes"']]);
  const code = /```mermaid\n([\s\S]*?)\n```/.exec(odd.md)[1];
  assert.match(code, /^flowchart TD\n {2}n1\{"Is it “new”\?"\}\n/);
  assert.match(code, /n1 -->\|"say “yes”"\| n2/);
  assert.match(code, /style n2 fill:#cfe8c6/);
  assert.doesNotMatch(code, /<b>|%%|`|#3;/, "nothing Mermaid reads as its own");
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

// Boards as they are built by agents, turned into a doc: {left, md}. by: who asks.
const add = (id, item) => ({ op: "item.add", id, item });
const box = (x, y, text, more = {}) => ({ kind: "shape", shape: "rect", x, y, w: 200, h: 100, text, fill: "white", ...more });
const arrow = (from, to, label) => ({ kind: "connector", from: { item: from }, to: { item: to }, ...(label ? { label } : {}) });
const docOf = (title, ops, by) => {
  const b = srv.app.store.create({ type: "whiteboard", title }).id;
  srv.app.store.boardOps(b, ops);
  const r = T.turnInto(b, "doc", by ? { author: by } : {});
  return { left: r.left, md: srv.app.docs.readTab(r.id, null).markdown };
};

test("a flow that snakes over the board reads along its arrows: every step once, branches under their question, loops and joins by name", () => {
  // Down the first column, up the second, then along the top, with a way round for what is missing.
  const at = { a: [0, 0, "Start"], b: [0, 200, "Pack a crate"], c: [0, 400, "Load the van"], d: [300, 400, "Drive"], e: [300, 200, "Unload"], f: [300, 0, "All there?"],
    g: [600, 0, "Plug in"], h: [900, 0, "Done"], i: [600, 200, "Search the van"], j: [900, 200, "Found?"], k: [900, 400, "Lend a spare"] };
  const joins = [["a", "b"], ["b", "c"], ["c", "d"], ["d", "e"], ["e", "f"], ["f", "g", "yes"], ["f", "i", "no"], ["g", "h"], ["i", "j"], ["j", "g", "yes"], ["j", "k", "no"], ["k", "h"], ["e", "c", "too much"]];
  const { md } = docOf("Moving", [...Object.entries(at).map(([k, [x, y, text]]) => add(k, box(x, y, text))), ...joins.map((j, i) => add(`c${i}`, arrow(...j)))]);
  assert.match(md, /!\[Drawing/);
  assert.equal(md.slice(md.indexOf("1. Start")).trim(), [
    "1. Start", "2. Pack a crate", "3. Load the van", "4. Drive", "5. Unload",
    "   - → “All there?”", "   - _too much_ → “Load the van”",
    "6. All there?", "   - _yes_ → “Plug in”", "   - _no:_ Search the van", "     1. Found?", "        - _yes_ → “Plug in”", "        - _no_ → “Lend a spare”",
    "     2. Lend a spare → “Done”", "7. Plug in", "8. Done",
  ].join("\n"));
});

test("every item of a tangled flow is told once and every arrow's label is there", () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let t = 0; t < 300; t++) {
    const n = 2 + rnd(12), items = {}, order = [], joined = new Set(), labels = [];
    for (let i = 0; i < n; i++) { items[`n${i}`] = { ...box(rnd(5) * 300, rnd(5) * 200, `Step${i}.`), page: "p1" }; order.push(`n${i}`); }
    for (let i = 0; i < 1 + rnd(n * 2); i++) { const a = `n${rnd(n)}`, b = `n${rnd(n)}`; if (a === b) continue; items[`c${i}`] = { ...arrow(a, b, `L${i}.`), page: "p1" }; order.push(`c${i}`); joined.add(a).add(b); labels.push(`L${i}.`); }
    let told = "";
    const html = (_ids, { note }) => { told += `${note}\n`; return { type: "html", html: "", h: 1, smallest: 30 }; };
    boardParts({ v: 2, pages: [{ id: "p1", name: "P" }], items, order }, { title: "T", to: "slides", draw: { svg: () => null, src: () => null, html } });
    for (const k of joined) assert.equal(told.split("\n").filter((l) => l.replace(/^\s*- (L\d+\.: )?/, "").split(" ")[0] === items[k].text).length, 1, `${items[k].text}\n${told}`);
    for (const l of labels) assert.equal(told.split(l).length, 2, `${l}\n${told}`);
  }
});

test("a doc an agent makes holds nothing about what was left out, and the answer does; a person's doc lists it", () => {
  const ops = [add("a", { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Pack" }), add("s", { kind: "sticker", x: 4000, y: 0, size: 40, name: "star" })];
  const agent = docOf("Plan", ops, { kind: "agent", name: "Claude" }), person = docOf("Plan", ops);
  assert.deepEqual(agent.left, ["a star sticker on no item"]);
  assert.equal(agent.md.trim(), "- Pack");
  assert.match(person.md, /### Not in this doc[\s\S]*A star sticker/);
});

test("a row of small named boxes says what the colours stand for, where the words don't say it themselves; a doc's title isn't said twice", () => {
  const pill = (x, text, fill) => box(x, 0, text, { shape: "pill", w: 160, h: 60, fill });
  const { left, md } = docOf("Office move", [
    { op: "page.add", page: { id: "it", name: "IT" } },
    add("t", { kind: "text", x: 0, y: 0, w: 900, size: 48, text: "Office move" }),
    add("p1", pill(1000, "Facilities", "blue")), add("p2", pill(1172, "IT", "purple")), add("p3", pill(1344, "Lease", "#f47c74")),
    add("l", { kind: "text", x: 1000, y: 72, w: 600, text: "Blue and purple say who owns it. Red is about the lease, whoever owns it." }),
    add("s", { kind: "section", x: 0, y: 200, w: 500, h: 500, title: "Week 1" }),
    add("w1", box(20, 220, "Facilities: ask three movers", { fill: "blue", parent: "s" })), add("w2", box(20, 340, "Order the line", { fill: "purple", parent: "s" })), add("w3", box(20, 460, "Hand back the keys (lease)", { fill: "#f47c74", parent: "s" })),
    add("o", { kind: "section", x: 600, y: 200, w: 500, h: 300, title: "Who owns what" }),
    add("ot", { kind: "table", x: 620, y: 220, w: 400, h: 144, parent: "o", rows: [["Owner", "Owns"], ["IT", "Screens. See @[IT](page:it)"], ["Van", "Boxes"], ["Keys", "Both"]], fills: { "1,0": "purple", "2,0": "blue", "3,1": "red" } }),
    add("n", { kind: "text", x: 620, y: 420, w: 400, parent: "o", text: "IT has the biggest risk, it is on @[IT](page:it)." }),
    add("it1", { kind: "text", page: "it", x: 0, y: 0, w: 600, size: 40, text: "IT: week by week" }),
    add("it2", { kind: "text", page: "it", x: 0, y: 60, w: 600, text: "The whole move is on @[Page 1](page:p1)." }),
  ]);
  assert.doesNotMatch(md, /^# Office move$/m);
  assert.match(md, /- Facilities _\(blue\)_\n- IT _\(purple\)_\n- Lease _\(red\)_\n/);
  assert.match(md, /- Facilities: ask three movers\n- Order the line _\(IT\)_\n- Hand back the keys \(lease\)\n/);
  assert.match(md, /\| IT \| Screens\. See \[IT\]\(#it-week-by-week\) \|\n\| Van _\(Facilities\)_ \| Boxes \|/);
  assert.match(md, /\nIT has the biggest risk, it is on \[IT\]\(#it-week-by-week\)\./);
  assert.match(md, /on \[Page 1\]\(#week-1\)\./, "a page whose title is the doc's is its first heading");
  // (Another red than the box that means the lease.)
  assert.deepEqual(left, ["the colours of 1 cell in the table under “Who owns what”"]);
});

test("boxes that only happen to be coloured mean nothing, and left says how a board tells its colours", () => {
  const card = (x, y, text, fill) => ({ kind: "sticky", x, y, w: 180, h: 180, text, fill });
  const { left, md } = docOf("Ideas", [add("a", card(0, 0, "Buy milk", "yellow")), add("b", card(200, 0, "Call Ann", "pink")), add("c", card(400, 0, "Fix car", "blue")),
    add("d", card(0, 400, "Paint", "yellow")), add("e", card(200, 400, "Sweep", "pink")), add("f", card(400, 400, "Mow", "blue"))]);
  assert.doesNotMatch(md, /_\(/);
  assert.match(left.join(), /\(yellow, pink, blue\) stand for: it is read from a text like “Blue is Facilities, green is HR”, or from a row of small boxes/);
});

test("a numbered plan right under the board's title stays a numbered list in the doc, not one line of its steps", () => {
  const { md } = docOf("Brainstorm", [
    add("h", { kind: "text", x: 0, y: 0, w: 520, size: 28, bold: true, text: "The plan" }),
    add("l", { kind: "text", x: 0, y: 57, w: 520, list: "number", text: "Buddy finder first\nTide alarm with the webcam\nShowers and lockers" }),
    add("s", { kind: "section", x: 0, y: 400, w: 600, h: 300, title: "People" }),
    add("n", { kind: "sticky", x: 24, y: 440, w: 180, h: 180, text: "Buddy finder", fill: "yellow", parent: "s" }),
  ]);
  assert.match(md, /^1\. Buddy finder first\n2\. Tide alarm with the webcam\n3\. Showers and lockers$/m);
});

test("a group's summary written under it goes under its heading in the doc, and a board by one person and an agent names nobody", () => {
  const card = (x, y, text, author, parent) => ({ kind: "sticky", x, y, w: 180, h: 180, text, fill: "yellow", author, ...(parent ? { parent } : {}) });
  const { md } = docOf("Surf club", [
    add("s1", { kind: "section", x: 0, y: 0, w: 460, h: 260, title: "People" }),
    add("a", card(24, 40, "Buddy finder", "You", "s1")), add("b", card(228, 40, "Group chat", "You", "s1")),
    add("s2", { kind: "section", x: 600, y: 0, w: 460, h: 260, title: "Beach" }),
    add("c", card(624, 40, "Hot showers", "You", "s2")),
    add("m1", { kind: "shape", shape: "rect", x: 0, y: 320, w: 460, h: 120, fill: "green", text: "Summary: buddies first" }),
    add("m2", { kind: "shape", shape: "rect", x: 600, y: 320, w: 460, h: 120, fill: "green", text: "Summary: showers lead" }),
    add("z", card(1400, 600, "Wax comb", "Claude")),
  ]);
  assert.match(md, /## People\n\n- Buddy finder\n- Group chat\n- Summary: buddies first\n/);
  assert.match(md, /## Beach\n\n- Hot showers\n- Summary: showers lead\n/);
  assert.doesNotMatch(md, /\(You\)|\(Claude\)/);
});
