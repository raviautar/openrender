// Taking back an agent's change never loses what anyone else wrote: docs, designs, whiteboards, slides, JSON and code.
// The small cases come first, each a way words could go; then random histories with a seed, where every word somebody
// typed is one of a kind and looked for afterwards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { takeDoc, takeLines, takeText, makeAsk, tagFaults } from "../lib/take-back.mjs";
import { stepBack } from "../lib/undo-files.mjs";
import { parseDoc, plainOf } from "../viewer/doc-md.js";
import { applyOps } from "../viewer/canvas-ops.js";
import { applyBoardOps, emptyBoard, normalize } from "../viewer/board-ops.js";
import { applyDeckOps, emptyDeck, normalizeDeck } from "../viewer/deck-ops.js";

const MARKUP = { words: true, html: true };
// cur with the change from was to now taken back: {text, asks}.
const back = (take, was, now, cur, choice = null, ...more) => { const q = makeAsk(choice); const text = take(cur, was, now, q, {}, ...more); return { text, asks: q.open.length }; };
const doc = (...a) => back(takeDoc, ...a);
const markup = (was, now, cur, choice = null) => back(takeLines, was, now, cur, choice, MARKUP);
const lines = (was, now, cur, choice = null) => back(takeLines, was, now, cur, choice);

// ---------- docs

test("a doc: a line rewritten beyond recognition is one line; keep leaves only the edited one, undo only the old one", () => {
  const was = "# Plan\n\nIntro.\n\nRisks to come.\n", now = "# Plan\n\nAn intro by the agent.\n\nTwo risks.\n", cur = now.replace("An intro", "A fine intro");
  assert.equal(doc(was, now, cur).asks, 1);
  assert.equal(doc(was, now, cur, "keep").text, "# Plan\n\nA fine intro by the agent.\n\nRisks to come.\n");
  assert.equal(doc(was, now, cur, "undo").text, was);
});

test("a doc: a paragraph one side moved and the other edited is both, with nothing to ask and nothing twice", () => {
  const [a, b, c] = ["One is here now.", "Two is the second.", "Three comes last."], md = (...x) => x.join("\n\n") + "\n";
  assert.deepEqual(doc(md(a, b, c), md(b, c, a), md(b, c, "One is right here now.")), { text: md("One is right here now.", b, c), asks: 0 });
  assert.deepEqual(doc(md(a, b, c), md("One is agent here now.", b, c), md(b, c, "One is agent here now.")), { text: md(b, c, a), asks: 0 });
  assert.deepEqual(doc(md(a), md(a, "Agent wrote this one."), md("Agent wrote this one.", a)), { text: md(a), asks: 0 });
});

test("a doc: a paragraph the agent split or joined and the person edited", () => {
  const one = "First part here. Second part there.\n", two = "First part here.\n\nSecond part there.\n", mine = (t) => t.replace("part there", "part over there");
  assert.deepEqual(doc(one, two, mine(two)), { text: mine(one), asks: 0 });
  assert.deepEqual(doc(two, one, mine(one)), { text: mine(two), asks: 0 });
});

test("a doc: a piece the agent cut off and nobody touched stays when the rest is kept as it is now", () => {
  const r = doc("Alpha beta gamma. Delta words here.\n", "Alpha beta gamma.\n\nDelta words here.\n", "Delta words here.\n\nMine.\n", "keep");
  assert.match(r.text, /Delta words here/);
});

test("a doc: a paragraph joined onto the agent's one is there again when that one goes", () => {
  const r = doc("Mine from before.\n", "Agent wrote a long line here.\n\nMine from before.\n", "Agent wrote a long line here. Mine from before.\n", "undo");
  assert.match(r.text, /Mine from before/);
  assert.doesNotMatch(r.text, /Agent/);
});

test("a doc: words typed after a heading that had been a toggle stay beside it, never swallowed by the markup", () => {
  const was = "<details><summary>The cost of the week</summary>\n\nInside it.\n\n</details>\n", now = "## Agent title.\n", cur = "## Agent title. Mine\n";
  const r = doc(was, now, cur);
  assert.equal(r.text, `${was}\nMine\n`);
  assert.equal(r.asks, 0);
});

test("a doc: a list goes on from its own number, a footnote stays while someone points to it, line ends stay", () => {
  assert.equal(doc("5. five apples\n6. six pears\n", "5. five red apples\n6. six pears\n", "5. five red apples today\n6. six pears\n").text, "5. five apples today\n6. six pears\n");
  assert.equal(doc("Text.\n", "Text.\n\nMore agent words.[^1]\n\n[^1]: Agent note.\n", "Text. Mine.[^1]\n\nMore agent words.[^1]\n\n[^1]: Agent note.\n").text, "Text. Mine.[^1]\n\n[^1]: Agent note.\n");
  assert.equal(doc("One.\r\n\r\nTwo.\r\n", "One agent.\r\n\r\nTwo.\r\n", "One agent.\r\n\r\nTwo mine.\r\n").text, "One.\r\n\r\nTwo mine.\r\n");
});

test("a doc: a code block nobody closed doesn't take in what was written after it", () => {
  const r = doc("Top.\n\n```js\nlet a", "Top.\n\n```js\nlet a\nlet b\n```\n", "Top.\n\n```js\nlet a\nlet b\n```\n\nMine after.\n");
  assert.equal(parseDoc(r.text).at(-1).type, "p");
  assert.equal(plainOf(parseDoc(r.text).at(-1)), "Mine after.");
});

test("a table: the agent's row goes, the person's cell and row stay", () => {
  const t = (...rows) => ["| a | b |", "| --- | --- |", ...rows].join("\n") + "\n";
  assert.deepEqual(doc(t("| 1 | 2 |"), t("| 1 | 2 |", "| agent | row |"), t("| 1 | my 2 |", "| agent | row |", "| my | row |")), { text: t("| 1 | my 2 |", "| my | row |"), asks: 0 });
});

test("the same words overlapping in two places are two questions", () => {
  const p = (x, y = x) => `Start of one ${x} end.\n\nA line between them.\n\nStart of one ${y} end.\n`, q = makeAsk(null);
  takeDoc(p("mine"), p("old"), p("agent"), q);
  assert.equal(q.open.length, 2);
  const each = makeAsk({ [q.open[0].key]: "keep", [q.open[1].key]: "undo" });
  assert.equal(takeDoc(p("mine"), p("old"), p("agent"), each), p("mine", "old"));
});

test("a number, a word with an accent or an apostrophe and a picture sign change whole, never in parts", () => {
  for (const [was, now, cur] of [["w 1.5rem x", "w 2.5rem x", "w 2.75rem x"], ["on 2026-12-10 ok", "on 2026-12-15 ok", "on 2027-12-15 ok"], ["so isn't it", "so wasn't it", "so wasn’t it"], ["a 👩‍💻 b", "a 👩‍🚀 b", "a 👨‍🚀 b"], ["le cafe\u0301 a", "le the\u0301 a", "le the\u0300 a"]]) {
    const r = back(takeText, was, now, cur);
    assert.equal(r.text, cur);
    assert.equal(r.asks, 1, cur);
    assert.equal(back(takeText, was, now, cur, "undo").text, was);
  }
});

// ---------- lines and markup

test("lines: a last line without its end is never glued to the next one", () => {
  assert.deepEqual(lines("x\ny", "x\ny\n", "x\ny\nmine\n"), { text: "x\ny\nmine", asks: 0 });
  assert.deepEqual(lines("a\nb\n", "a\r\nB\r\n", "a\r\nB\r\nmine\r\n"), { text: "a\nb\nmine\n", asks: 0 });
});

test("lines: what the agent moved is at one end or the other, never at both and never at none", () => {
  const was = "a1\nb1\nc1\nd1\n", now = "b1\nc1\nd1\na1\n";
  assert.equal(lines(was, now, "b1\nc1\nd1\na1 mine\n", "keep").text, "b1\nc1\nd1\na1 mine\n");
  assert.equal(lines(was, now, "b1\nc1\nd1\na1 mine\n", "undo").text, was);
  assert.match(lines("a1 mine();\nb1\nc1\n", "two\nb1\nc1\nif (x) a1 mine();\n", "two or three\nb1\nc1\nif (x) a1 mine();\n", "keep").text, /a1 mine/, "moved and changed");
  assert.equal(lines(was, now, "b1\nc1\nd1\n").text, "b1\nc1\nd1\n", "deleted since: it doesn't come back");
  assert.equal(lines(was, now, "a1\nb1\nc1\nd1\nmine\n", "keep").text.match(/a1/g).length, 1);
});

test("an artboard on one line: two edits in different elements ask nothing", () => {
  const was = '<x-dc><h1 style="color:#111">Hello there</h1><p>Second line</p><p>Third</p></x-dc>';
  const now = was.replace("#111", "#f00").replace("<p>Third", "<p>Agent</p><p>Third");
  const r = markup(was, now, now.replace("Second line", "Second line of mine").replace("</x-dc>", "<p>Mine</p></x-dc>"));
  assert.deepEqual(r, { text: was.replace("Second line", "Second line of mine").replace("</x-dc>", "<p>Mine</p></x-dc>"), asks: 0 });
});

test("an artboard: a box the agent put round things goes, and what the person put in it stays; its tags close either way", () => {
  const was = "<x-dc>\n  <h2>Title</h2>\n  <p>Text</p>\n</x-dc>\n", now = '<x-dc>\n  <div class="box">\n    <h2>Agent title</h2>\n  </div>\n  <p>Text</p>\n</x-dc>\n';
  const inside = markup(was, now.replace("Agent title", "Title"), now.replace("Agent title", "Title").replace("</h2>\n", "</h2>\n    <p>Mine</p>\n"));
  assert.equal(inside.asks, 0);
  assert.match(inside.text, /Mine/);
  assert.doesNotMatch(inside.text, /box/);
  for (const choice of ["keep", "undo"]) {
    const r = markup(was, now, now.replace("Agent title", "Agent title, mine").replace("Text", "Text and mine"), choice);
    assert.equal(tagFaults(r.text), 0, r.text);
    assert.match(r.text, /Text and mine/);
    if (choice === "keep") assert.match(r.text, /Agent title, mine/);
  }
});

// ---------- files

const J = (x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x, null, 2) + "\n");
const files = (o) => new Map(Object.entries(o).map(([k, v]) => [k, J(v)]));
const eq = (a, b) => (a == null || b == null ? a == null && b == null : Buffer.compare(a, b) === 0);
const between = (was, now) => Object.fromEntries([...new Set([...was.keys(), ...now.keys()])].filter((k) => !eq(was.get(k), now.get(k))).map((k) => [k, { was: was.get(k) ?? null, now: now.get(k) ?? null }]));
function undo(type, steps, cur, choice = null) {
  const disk = new Map(cur), q = makeAsk(choice), notes = [];
  for (const s of steps.slice().reverse()) stepBack(type, s, { get: (k) => disk.get(k) ?? null, set: (k, v) => (v == null ? disk.delete(k) : disk.set(k, v)) }, q, notes);
  return { disk, q, notes, json: (k) => JSON.parse(disk.get(k)), text: (k) => disk.get(k)?.toString() ?? null };
}
const step = (type, was, now, cur, choice) => undo(type, [between(files(was), files(now))], files(cur), choice);

test("JSON keeps its own layout and its long numbers; a list that was put in another order loses nothing", () => {
  const f = "project/a.json", go = (was, now, cur, choice) => step("data", { [f]: was }, { [f]: now }, { [f]: cur }, choice);
  assert.equal(go('{"a":1,"id":12345678901234567890}', '{"a":9,"id":12345678901234567890}', '{"a":9,"id":12345678901234567890,"m":1}').text(f), '{"a":1,"id":12345678901234567890,"m":1}');
  assert.equal(go('[\n  "a"\n]\n', '[\n  "a",\n  "agent"\n]\n', '[\n  "a",\n  "agent",\n  "mine"\n]\n').text(f), '[\n  "a",\n  "mine"\n]\n');
  const r = go({ c: ["one", "mine"] }, { c: ["mine", "one"] }, { c: ["mine", "mine too"] }, "keep");
  assert.ok(r.json(f).c.includes("mine") && r.json(f).c.includes("mine too"), r.text(f));
});

const DECK = "project/deck.json", slide = (id, more = {}) => ({ id, file: `${id}.html`, notes: "", ...more });
const deck = (slides, sections = []) => ({ ...emptyDeck(), sections, slides });

test("slides: a section the person named is asked about; a removed slide never writes over a new one with its file's name", () => {
  const was = { [DECK]: deck([slide("a")]), "project/a.html": "<p>A</p>" };
  const named = (n) => ({ ...was, [DECK]: deck([slide("a")], [{ id: "s", name: n }]) });
  assert.equal(step("slides", was, named("Agent"), named("Mine")).q.open.length, 1);
  assert.equal(step("slides", was, named("Agent"), named("Mine"), "keep").json(DECK).sections[0].name, "Mine");
  const r = step("slides", was, { [DECK]: deck([]) }, { [DECK]: deck([{ ...slide("z"), file: "a.html" }]), "project/a.html": "<p>Mine</p>" });
  assert.equal(r.text("project/a.html"), "<p>Mine</p>");
  assert.equal(r.json(DECK).slides.length, 2);
  for (const s of r.json(DECK).slides) assert.ok(r.disk.has(`project/${s.file}`), s.file);
});

test("slides and designs: what the agent wrote in something the person had just made is taken back too", () => {
  const A = { "project/y.html": "<p>Mine</p>\n" }, B = { "project/y.html": "<p>Mine agent</p>\n" };
  const r = undo("slides", [{ ...between(files({ [DECK]: deck([]) }), files({ [DECK]: deck([slide("x")]), "project/x.html": "<p>X</p>" })), ...between(files(A), files(B)) }],
    files({ [DECK]: deck([slide("x"), slide("y")]), "project/x.html": "<p>X</p>", ...B }));
  assert.equal(r.text("project/y.html"), "<p>Mine</p>\n");
  assert.deepEqual(r.json(DECK).slides.map((s) => s.id), ["y"]);
});

test("a whiteboard: a page of the agent's stays for the person's page under its subpage; an arrow's end is one thing", () => {
  const W = "whiteboard.json", P = (pages, items = {}) => ({ [W]: { v: 2, pages, items, order: Object.keys(items) } });
  const p1 = { id: "p1", name: "One" }, a = { id: "a", name: "A" }, b = { id: "b", name: "B", parent: "a" }, m = { id: "m", name: "Mine", parent: "b" };
  assert.deepEqual(step("whiteboard", P([p1]), P([p1, a, b]), P([p1, a, b, m])).json(W).pages, [p1, a, b, m]);
  const items = (to) => ({ s: { kind: "sticky", x: 0, y: 0, w: 9, h: 9, text: "", page: "p1" }, t: { kind: "sticky", x: 50, y: 0, w: 9, h: 9, text: "", page: "p1" }, c: { kind: "connector", page: "p1", from: { x: 1, y: 1 }, to } });
  for (const [choice, to] of [["keep", { x: 1, y: 5 }], ["undo", { item: "s" }]]) assert.deepEqual(step("whiteboard", P([p1], items({ item: "s" })), P([p1], items({ x: 1, y: 2 })), P([p1], items({ x: 1, y: 5 })), choice).json(W).items.c.to, to);
});

test("code of another kind goes back with its file; another file the person changed meanwhile stays", () => {
  const C = "project/code.json";
  const was = { [C]: { file: "a.js" }, "project/a.js": "one\n", "project/data.txt": "x\ny\nz\n" }, now = { [C]: { file: "a.py" }, "project/a.py": "two\n", "project/data.txt": "X\ny\nz\n" };
  const r = step("code", was, now, { ...now, "project/data.txt": "X\ny\nmine\n" });
  assert.deepEqual([r.json(C).file, r.text("project/a.js"), r.text("project/a.py"), r.text("project/data.txt")], ["a.js", "one\n", null, "x\ny\nmine\n"]);
});

test("long ones stay quick: a 5,000-paragraph doc and a 2 MB artboard on one line", () => {
  const r = rng(1), words = "the plan of work for next week we will ship budget team risks low cost high".split(" "), some = (n) => Array.from({ length: n }, () => words[Math.floor(r() * words.length)]).join(" ");
  const time = (fn) => { const t = process.cpuUsage(); fn(); return process.cpuUsage(t).user / 1000; };
  const was = Array.from({ length: 5000 }, () => some(15) + "."), now = was.map((p, i) => (i % 40 ? p : "Agent " + p)), cur = now.map((p, i) => (i % 70 === 3 ? p + " Mine." : p));
  const el = Array.from({ length: 17000 }, (_, i) => `<div class="c${i % 7}" style="left:${i}px"><p>${some(14)}</p></div>`), en = el.map((e, i) => (i % 100 ? e : e.replace("<p>", "<p>Agent "))), ec = en.map((e, i) => (i % 900 === 5 ? e.replace("</p>", " mine</p>") : e));
  const md = (x) => x.join("\n\n") + "\n", page = (x) => `<x-dc>${x.join("")}</x-dc>`;
  assert.ok(page(ec).length > 1.8e6);
  assert.ok(time(() => { const x = doc(md(was), md(now), md(cur)); assert.equal(x.asks, 0); assert.doesNotMatch(x.text, /Agent/); assert.equal(x.text.match(/Mine/g).length, 72); }) < 2000);
  assert.ok(time(() => { const x = markup(page(el), page(en), page(ec)); assert.equal(x.asks, 0); assert.doesNotMatch(x.text, /Agent/); assert.equal(x.text.match(/mine/g).length, 19); }) < 2000);
});

// ---------- random histories

function rng(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Agent and person in turns. write(who, state, tools) gives the next state; same(a, b) says nobody wrote in between.
function history(seed, start, write) {
  const r = rng(seed), int = (n) => Math.floor(r() * n), pick = (a) => a[int(a.length)];
  let n = 0;
  const t = { r, int, pick, id: (who) => `${who}${++n}x` };
  const base = start(t), steps = [];
  let cur = base, people = false;
  for (let i = 0; i < 1 + int(3); i++) {
    const now = write("agent", cur, t), last = steps.at(-1);
    if (last && last.now === cur) last.now = now; else steps.push({ was: cur, now });
    cur = now;
    if (r() < 0.75) { const next = write("mine", cur, t); people ||= next !== cur; cur = next; }
  }
  return { base, steps, cur, people };
}
const marks = (text, who) => [...new Set(text.match(new RegExp(`${who}\\d+x`, "g")) || [])];
// What must hold, whatever happened: run(choice) -> {text, q} the undo of every step, newest first.
function holds(name, h, curText, baseText, run, read = (x) => x) {
  const q0 = run(null).q, keep = run("keep"), undone = run("undo"), k = read(keep.text), u = read(undone.text);
  const told = JSON.stringify(undone.q.used.filter((o) => o.choice === "undo"));
  for (const m of marks(read(curText), "mine")) {
    assert.ok(k.includes(m), `${name}: keep lost ${m}`);
    assert.ok(u.includes(m) || told.includes(m), `${name}: undo lost ${m} without asking`);
  }
  if (!h.people) { assert.equal(q0.open.length, 0, `${name}: asked though nobody wrote since`); assert.equal(keep.text, baseText, `${name}: not what it was`); }
  assert.equal(new Set(q0.open.map((o) => o.key)).size, q0.open.length, `${name}: two questions with one key`);
  return { keep, undone };
}
const through = (take, h, ...more) => (choice) => { const q = makeAsk(choice); let text = h.cur; for (const s of h.steps.slice().reverse()) text = take(text, s.was, s.now, q, {}, ...more); return { text, q }; };

test("random docs: no word of the person's is ever lost without being asked about", () => {
  const VOC = "the plan of work for next week we will ship budget team risks low cost high".split(" ");
  const say = (who, t) => Array.from({ length: 1 + t.int(8) }, () => (who !== "base" && t.r() < 0.5 ? t.id(who) : t.pick(VOC))).join(" ") + (who === "base" ? "" : " " + t.id(who)) + t.pick([".", "!", ""]);
  const block = (who, t) => t.pick([
    (s) => s(), (s) => s(), (s) => s(), (s) => `## ${s()}`, (s) => `- ${s()}\n- ${s()}\n  - ${s()}`, (s) => `1. ${s()}\n2. ${s()}`, (s) => `- [ ] ${s()}`,
    (s) => `| ${t.id(who)} | b |\n| --- | --- |\n| ${s()} | c |`, (s) => "```js\n" + s() + "\n" + s() + "\n```", (s) => `<details><summary>${s()}</summary>\n\n${s()}\n\n</details>`, (s) => `> [!note] ${s()}`, (s) => `[[pending: ${s()}]]`,
  ])(() => say(who, t));
  const write = (who, md, t) => {
    if (who === "agent" && t.r() < 0.05) return block(who, t) + "\n\n" + block(who, t) + "\n";
    const b = md.trim() ? md.trim().split(/\n\n(?![^<]*<\/details>)/) : [];
    for (let i = 0; i < 1 + t.int(3); i++) {
      const at = t.int(b.length), k = t.int(9);
      if (!b.length || k < 3) b.splice(t.int(b.length + 1), 0, block(who, t));
      else if (k < 6) b[at] = b[at].replace(/[a-z0-9]{2,}(?= [a-z])/g, (w) => (t.r() < 0.25 && !/details|pending|summary/.test(w) ? t.pick([t.id(who), `${w} ${t.id(who)}`]) : w));
      else if (k === 6) b.splice(at, 1);
      else if (k === 7) b.splice(t.int(b.length), 0, ...b.splice(at, 1));
      else if (/^[a-z]/.test(b[at])) b[at] = t.r() < 0.5 ? b[at].replace(" ", "\n\n") : b[at] + " " + (/^[a-z]/.test(b[at + 1] || "") ? b.splice(at + 1, 1)[0] : t.id(who));
    }
    return b.join("\n\n") + "\n";
  };
  const read = (md) => parseDoc(md).map((b) => `${plainOf(b)} ${b.intent || ""}`).join("\n");
  for (let seed = 0; seed < 350; seed++) {
    const h = history(seed, (t) => Array.from({ length: t.int(6) }, () => block("base", t)).join("\n\n") + "\n", write);
    holds(`doc ${seed}`, h, h.cur, h.base, through(takeDoc, h), read);
  }
});

test("random code and markup: nothing lost, no two lines made one, every tag closed", () => {
  const line = (who, t) => t.pick([() => "}", () => "", () => `  ${t.id(who)}(${t.int(9)});`, () => `  ${t.id(who)}("${t.id(who)}");`])();
  const code = (who, text, t) => {
    const l = text.replace(/\n$/, "").split("\n"), end = text.endsWith("\n") !== t.r() < 0.1;
    for (let i = 0; i < 1 + t.int(3); i++) { const k = t.int(5), at = t.int(l.length); if (k < 2) l.splice(at, 0, line(who, t), line(who, t)); else if (k === 2) l.splice(at, 1); else if (k === 3) l.splice(t.int(l.length), 0, ...l.splice(at, 2)); else l[at] += ` // ${t.id(who)}`; }
    return l.join("\n") + (end ? "\n" : "");
  };
  const el = (who, t) => t.pick([`<p>${t.id(who)} text here</p>`, `<div class="${t.id(who)}"><h2 style="left: ${t.int(99)}px">${t.id(who)} title</h2><p>${t.id(who)}</p></div>`]);
  for (let seed = 0; seed < 500; seed++) {
    const c = history(seed, (t) => Array.from({ length: 1 + t.int(9) }, () => line("base", t)).join("\n") + t.pick(["\n", ""]), code);
    const r = holds(`code ${seed}`, c, c.cur, c.base, through(takeLines, c));
    for (const l of r.keep.text.split("\n")) assert.ok((l.match(/\(/g) || []).length < 2, `code ${seed}: two lines in one: ${l}`);
    const nl = seed % 2 ? "\n" : "";
    const html = (who, text, t) => {
      const b = text.slice(6 + nl.length, text.lastIndexOf("</x-dc>")).split(/\n|(?<=<\/p>|<\/div>)(?=<p>|<div class="(?:base|agent|mine))/).filter(Boolean);
      for (let i = 0; i < 1 + t.int(3); i++) { const k = t.int(6), at = t.int(b.length); if (k < 2 || !b.length) b.splice(at, 0, el(who, t)); else if (k === 2) b.splice(at, 1); else if (k === 3) b.splice(t.int(b.length), 0, ...b.splice(at, 1)); else if (k === 4) b[at] = b[at].replace(/ (text|title)/, ` ${t.id(who)} $1`); else b[at] = `<div class="${t.id(who)}">${b[at]}</div>`; }
      return `<x-dc>${nl}${b.map((x) => x + nl).join("")}</x-dc>${nl}`;
    };
    const m = history(seed + 9000, (t) => `<x-dc>${nl}${Array.from({ length: 1 + t.int(5) }, () => el("base", t) + nl).join("")}</x-dc>${nl}`, html);
    const w = holds(`markup ${seed}`, m, m.cur, m.base, through(takeLines, m, MARKUP));
    assert.equal(tagFaults(w.keep.text) + tagFaults(w.undone.text), 0, `markup ${seed}: ${w.keep.text}`);
  }
});

test("random designs, whiteboards and decks: nothing lost, nothing points to what isn't there, the undo taken back is exact", () => {
  const H = (who, t) => `<x-dc>\n<p>${t.id(who)} text</p>\n<h1>${t.id(who)} title</h1>\n</x-dc>\n`;
  const more = (html, who, t) => String(html).replace(t.pick([/ text/, / title/]), (m) => ` ${t.id(who)}${m}`);
  const kinds = {
    design: {
      at: "project/canvas.json", empty: { pages: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }], boards: {}, order: [], notes: {}, noteOrder: [] },
      apply: (c, op) => { const o = applyOps(c, [op]); return [o.canvas, [...o.files.write], [...o.files.remove]]; },
      op(who, c, disk, t) {
        const B = Object.keys(c.boards), N = Object.keys(c.notes), page = t.pick(c.pages).id, b = t.pick(B), n = t.pick(N), id = t.id(who);
        return t.pick([
          { op: "note.add", id, note: { page, x: 1, y: t.int(99), text: `${id} said` } }, { op: "board.add", file: `${id}.dc.html`, entry: { page, x: t.int(99), y: 0, w: 9, h: 9, title: id }, html: H(who, t) },
          { op: "note.add", id, note: { kind: "arrow", page, x: 1, y: 1, x2: 5, y2: 5, text: id, ...(b ? { to: `b:${b}` } : {}) } }, { op: "note.update", id: n, set: t.pick([{ text: id }, { x: t.int(99) }, { fill: id }, { page }]) }, { op: "note.remove", id: n },
          { op: "board.update", file: b, set: t.pick([{ title: id }, { x: t.int(99) }, { page }, { group: id }]) }, { op: "board.html", file: b, html: b ? more(disk.get(`project/${b}`), who, t) : "" }, { op: "board.remove", file: b },
          { op: "page.add", page: { id, name: id }, at: t.int(3) }, { op: "page.update", id: page, set: { name: id } }, { op: "page.remove", id: page, force: true }, { op: "order.set", order: B.reverse(), noteOrder: N.reverse() },
        ]);
      },
      whole(c) {
        for (const x of [...Object.values(c.boards), ...Object.values(c.notes)]) assert.ok(c.pages.some((p) => p.id === x.page), "a page that isn't there");
        assert.deepEqual([...c.order].sort(), Object.keys(c.boards).sort());
        assert.deepEqual([...c.noteOrder].sort(), Object.keys(c.notes).sort());
        return Object.keys(c.boards);
      },
    },
    whiteboard: {
      at: "whiteboard.json", empty: emptyBoard(),
      apply: (c, op) => [applyBoardOps(c, [op]).board, [], []],
      op(who, c, disk, t) {
        const I = Object.keys(c.items), page = t.pick(c.pages).id, i = t.pick(I), id = t.id(who), of = (k) => I.filter((x) => (c.items[x].kind === "section") === k && c.items[x].kind !== "connector"), sec = t.pick(of(true)), it = t.pick(of(false));
        return t.pick([
          { op: "item.add", id, item: { kind: "sticky", page, x: 1, y: 1, w: 9, h: 9, text: id, ...(sec ? { parent: sec } : {}) } }, { op: "item.add", id, item: { kind: "section", page, x: 0, y: 0, w: 99, h: 99, title: id } },
          { op: "item.add", id, item: { kind: "connector", from: { x: 1, y: 1 }, to: { item: it, side: "left" }, label: id } }, { op: "item.add", id, item: { kind: "table", page, x: 0, y: 0, w: 9, h: 9, rows: [[id, "b"], ["1", "2"]] } },
          { op: "item.update", id: it, set: c.items[it]?.rows ? { rows: [...c.items[it].rows, [id, "n"]] } : t.pick([{ text: id }, { x: t.int(99) }, { fill: id }, { page }]) }, { op: "item.update", id: sec, set: { title: id } }, { op: "item.remove", id: i },
          { op: "page.add", page: { id, name: id, ...(t.r() < 0.5 ? { parent: page } : {}) } }, { op: "page.update", id: page, set: { name: id } }, { op: "page.remove", id: page, force: true }, { op: "group", ids: I.slice(0, 2), group: id }, { op: "order.set", order: I.reverse() },
        ]);
      },
      whole(c) {
        assert.deepEqual(normalize(JSON.parse(JSON.stringify(c))), normalize(c));
        for (const [id, x] of Object.entries(c.items)) applyBoardOps(c, [{ op: "item.update", id, set: { locked: !x.locked } }]);
        for (const p of c.pages) assert.ok(p.parent == null || c.pages.some((q) => q.id === p.parent), "a page under one that isn't there");
        assert.deepEqual([...c.order].sort(), Object.keys(c.items).sort());
        return [];
      },
    },
    slides: {
      at: DECK, empty: emptyDeck(),
      apply: (c, op, disk) => { const o = applyDeckOps(c, [op], { read: (f) => disk.get(`project/${f}`)?.toString() ?? null }); return [o.deck, [...o.files.write], o.files.remove]; },
      op(who, c, disk, t) {
        const s = t.pick(c.slides), id = t.id(who), sec = t.pick(c.sections)?.id;
        return t.pick([
          { op: "slide.add", id, html: H(who, t), index: t.int(4), notes: `${id} notes`, ...(sec ? { section: sec } : {}) }, { op: "slide.add", id, html: H(who, t) }, { op: "slide.update", slide: s?.id, notes: `${s?.notes} ${id}` }, { op: "slide.update", slide: s?.id, skip: t.r() < 0.5 },
          { op: "slide.html", slide: s?.id, html: s ? more(disk.get(`project/${s.file}`), who, t) : "" }, { op: "slide.remove", slide: s?.id }, { op: "slide.move", slide: s?.id, index: t.int(3) }, { op: "section.add", id, name: id, slides: s ? [s.id] : [] }, { op: "section.update", id: sec, name: id }, { op: "section.remove", id: sec }, { op: "deck.update", background: `#${100 + t.int(800)}` },
        ]);
      },
      whole(c) { assert.deepEqual(normalizeDeck(c), c); return c.slides.map((s) => s.file); },
    },
  };
  const all = (disk) => [...disk].map(([k, v]) => `${k}\n${v}`).sort().join("\n");
  for (const [type, K] of Object.entries(kinds)) for (let seed = 0; seed < 260; seed++) {
    const write = (who, disk, t) => {
      for (let i = 0; i < 1 + t.int(4); i++) {
        const c = JSON.parse(disk.get(K.at));
        let done;
        try { done = K.apply(c, JSON.parse(JSON.stringify(K.op(who, c, disk, t))), disk); } catch { continue; }       // an op that can't be done here
        disk = new Map([...disk, [K.at, J(done[0])], ...done[1].map(([f, h]) => [`project/${f}`, J(h)])]);
        for (const f of done[2]) disk.delete(`project/${f}`);
      }
      return disk;
    };
    const h = history(seed, (t) => write("base", write("base", files({ [K.at]: K.empty }), t), t), write);
    const steps = h.steps.map((s) => between(s.was, s.now)), name = `${type} ${seed}`;
    const run = (choice) => { const r = undo(type, steps, h.cur, choice); return { ...r, text: all(r.disk) }; };
    // (An arrow may name a thing its owner took away long before.)
    const { keep, undone } = holds(name, h, all(h.cur).replace(/"b:[^"]*"/g, ""), all(h.base), run);
    for (const r of [keep, undone]) assert.deepEqual([...r.disk.keys()].filter((k) => k !== K.at).sort(), K.whole(r.json(K.at)).map((f) => `project/${f}`).sort(), `${name}: files`);
    assert.equal(all(undo(type, [between(h.cur, keep.disk)], keep.disk).disk), all(h.cur), `${name}: the undo taken back`);
  }
});

test("a long list an agent put into one paragraph, or cut one into, taken back after he typed on: at once, and his line stays", () => {
  const W = "Rent for the shop in Leiden goes up this year and the lamps are paid by the owner".split(" "), line = (i, n) => Array.from({ length: n }, (_, k) => W[(i * 7 + k * 5) % W.length]).join(" "), T = (l) => `${l.join("\n\n")}\n`;
  const list = Array.from({ length: 2500 }, (_, i) => `${line(i, 2)} ${i}`), long = Array.from({ length: 1400 }, (_, i) => line(i, 12)).join(" "), like = Array.from({ length: 9000 }, (_, i) => ["To be agreed.", "Yes, that is fine", "No"][(i * i) % 3]);
  for (const [what, was, now] of [["a paragraph over a list", list, [long]], ["cut into a list", [list.join(" ")], list], ["lines that read the same, a third taken out", like, like.filter((_, i) => i < 3000 || i > 6000)]]) {
    const t0 = process.cpuUsage().user, out = takeDoc(T([...now, "His own line"]), T(was), T(now), () => "undo"), ms = (process.cpuUsage().user - t0) / 1000;
    assert.ok(ms < 2000, `${what}: ${Math.round(ms)} ms`);
    assert.equal(out.split("His own line\n").length, 2, `${what}: his line is there once`);
    assert.equal(T(out.trim().split("\n\n").filter((x) => x !== "His own line")), T(was), what);
  }
});
