// Placeholders in docs (viewer/doc-pending.js): [[pending: what comes here]] lines an agent lays out and fills one by
// one. They survive reading and writing, a fill changes nothing else, a person can take one away, and nothing that
// leaves the doc has them. The last part runs the real editor on test/doc-dom.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { parseDoc, serializeDoc, docHtml, plainOf, wordCount, headings } from "../viewer/doc-md.js";
import { merge3, applyEdits, applyEdit, suggestionsForEdits, acceptInto, placeOf, sgParts, describeSuggestion, EditError } from "../viewer/doc-edits.js";
import { withoutPending, pendingIn, fillPending } from "../viewer/doc-pending.js";
import { docx, unzipStored } from "../lib/docx.mjs";
import { DOC_TOOLS, makeDocTools } from "../mcp/doc-tools.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());

async function j(method, p, body) {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let v; try { v = JSON.parse(t); } catch { v = t; }
  return { status: r.status, v };
}
async function newDoc(markdown, title = "Plan") {
  const a = (await j("POST", "/api/artifacts", { type: "doc", title })).v;
  const base = `/api/artifacts/${a.id}/doc`;
  const w = await j("PUT", `${base}/tabs/t1`, { markdown });
  assert.equal(w.status, 200);
  return { id: a.id, base, md: async () => (await j("GET", `${base}/tabs/t1`)).v.markdown, edit: (edits, more = {}) => j("POST", `${base}/tabs/t1/edits`, { edits, as: "agent", name: "Agent", ...more }) };
}
const intents = (md) => pendingIn(parseDoc(md)).map((p) => p.intent);
const fresh = (blocks) => blocks.map((b) => ({ ...b, raw: null }));
const canon = (md) => serializeDoc(fresh(parseDoc(md)));
const refused = (fn, re) => assert.throws(fn, (e) => e instanceof EditError && re.test(e.message));

const PLAN = `# Plan

Intro with  *two* spaces.

## Goals

[[pending: Goals: what we want this quarter]]

## Risks

[[pending: Risks: what could go wrong]]

* a star item
* another

## Dates

[[pending: Dates]]
`;

// ---------- reading and writing

test("a placeholder is a block of its own and comes back the same, whatever is in its intent", () => {
  assert.deepEqual(parseDoc("[[pending: Goals: what we want]]\n").map(({ raw, ...b }) => b), [{ type: "pending", intent: "Goals: what we want", indent: 0 }]);
  const odd = ["", "a ] b", "a]", "]", "]]", "a ]] b", "ends in ]]", "]]]]", "[[toc]]", "[[pending: x]]", "\\", "ends in \\", "\\]", "\\\\]]\\", "C:\\new\\]", "a | b | c", "`code` *star* _x_ <b> & &amp; {align=center}",
    "{header=off}", "[x](y)", "- item", "> quote", "# hash", "1. one", "```", "---", "é 漢字 🎯", "x".repeat(200), "🎯".repeat(200), "\u2028 line"];
  for (const intent of odd) {
    const want = intent.replace(/\s+/g, " ").trim();
    const md = serializeDoc([{ type: "pending", indent: 0, intent }]);
    assert.equal(md.trimEnd().split("\n").length, 1, md);
    const back = parseDoc(md);
    assert.equal(back.length, 1, md);
    assert.equal(back[0].type, "pending", md);
    assert.equal(back[0].intent, want, md);
    assert.equal(serializeDoc(back), md);
    assert.equal(canon(md), md);
    // Between other blocks too, and right under a table.
    const around = `Before.\n\n${md}\nAfter.\n`;
    assert.deepEqual(parseDoc(around).map((b) => b.type), ["p", "pending", "p"], around);
    assert.equal(canon(around), around);
    assert.deepEqual(parseDoc(`| a | b |\n| --- | --- |\n| 1 | 2 |\n${md}`).map((b) => b.type), ["table", "pending"], md);
  }
});

test("random intents made of brackets, backslashes and pipes come back the same", () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let k = 0; k < 3000; k++) {
    const intent = Array.from({ length: rnd(9) }, () => ["]", "]]", "[", "\\", "|", "a", " ", ":", "[[pending:"][rnd(9)]).join("");
    const md = serializeDoc([{ type: "pending", indent: 0, intent }]), back = parseDoc(md);
    assert.equal(back.length, 1, md);
    assert.equal(back[0].intent, intent.replace(/\s+/g, " ").trim(), md);
    assert.equal(canon(md), md);
  }
});

test("an intent is one line of at most 200 characters", () => {
  assert.equal(parseDoc(serializeDoc([{ type: "pending", indent: 0, intent: "two\nlines" }]))[0].intent, "two lines");
  const long = serializeDoc([{ type: "pending", indent: 0, intent: "word ".repeat(100) }]);
  assert.ok(parseDoc(long)[0].intent.length <= 200);
  assert.equal(canon(long), long);
  assert.equal(parseDoc(`[[pending: ${"y".repeat(300)}]]\n`)[0].intent, "y".repeat(200));
});

test("as an agent may write it: no space, capitals, indented, right under a heading or a line, a lone ] not escaped", () => {
  for (const [line, intent] of [["[[pending:Goals]]", "Goals"], ["[[PENDING: Goals]]", "Goals"], ["  [[pending: Goals]]  ", "Goals"], ["[[pending:]]", ""], ["[[pending: ]]", ""], ["[[pending: a [list] of]]", "a [list] of"], ["[[pending: see [1]]]", "see [1]"]]) {
    for (const md of [`${line}\n`, `## H\n${line}\n`, `Words.\n${line}\nMore.\n`]) {
      assert.deepEqual(intents(md), [intent], md);
      assert.equal(serializeDoc(parseDoc(md)).includes(line.trimEnd()), true, "kept as it was written");
    }
  }
  const under = "- item\n\n    [[pending: under an item]]\n";
  assert.deepEqual(intents(under), ["under an item"]);
});

test("in a code block, in the middle of a line, in a quote or with more on its line it is words", () => {
  for (const md of ["```\n[[pending: x]]\n```\n", "Some [[pending: x]] words\n", "Words, then [[pending: x]]\n", "> [[pending: x]]\n", "[[pending: a]] and [[pending: b]]\n", "`[[pending: x]]`\n", "| [[pending: x]] | b |\n| --- | --- |\n"]) {
    assert.deepEqual(intents(md), [], md);
    assert.equal(serializeDoc(parseDoc(md)), md);
  }
  // Words typed that look like one stay words.
  const typed = serializeDoc([{ type: "p", indent: 0, attrs: {}, inl: [{ text: "[[pending: x]]" }] }]);
  assert.equal(parseDoc(typed)[0].type, "p");
  assert.equal(plainOf(parseDoc(typed)[0]), "[[pending: x]]");
});

test("in a toggle it is inside it, and pendingIn names the heading it is under", () => {
  const md = "Top.\n\n[[pending: lead]]\n\n## More\n\n<details><summary>S</summary>\n\nin\n\n[[pending: inside]]\n\n</details>\n";
  const blocks = parseDoc(md);
  assert.deepEqual(pendingIn(blocks), [{ index: 1, intent: "lead", heading: null }, { index: 5, intent: "inside", heading: "More" }]);
  assert.equal(blocks[5].indent, 1);
  assert.equal(serializeDoc(blocks), md);
  assert.equal(canon(md), md);
  assert.equal(serializeDoc(withoutPending(blocks)), "Top.\n\n## More\n\n<details><summary>S</summary>\n\nin\n\n</details>\n");
});

test("an intent isn't the person's words: not counted, not found, no heading", () => {
  const md = "# One\n\nTwo three.\n\n[[pending: four five six]]\n", blocks = parseDoc(md);
  assert.deepEqual(wordCount(blocks), wordCount(parseDoc("# One\n\nTwo three.\n")));
  assert.equal(wordCount(blocks).words, 3);
  assert.equal(plainOf(blocks[2]), "");
  assert.deepEqual(headings(blocks).map((h) => h.text), ["One"]);
});

// ---------- filling

test("a fill replaces that one placeholder and keeps the rest byte for byte", () => {
  const out = applyEdits(PLAN, [{ fill: "Risks: what could go wrong", markdown: "- scope\n- people\n\nTime, *mostly*.\n" }]);
  assert.equal(out, PLAN.replace("[[pending: Risks: what could go wrong]]", "- scope\n- people\n\nTime, *mostly*."));
  // Several in one call, in any order.
  const all = applyEdits(PLAN, [{ fill: "Dates", markdown: "@2026-12-10" }, { fill: "Goals", markdown: "Ship." }, { fill: "Risks", markdown: "Time." }]);
  assert.deepEqual(intents(all), []);
  assert.equal(all, PLAN.replace("[[pending: Goals: what we want this quarter]]", "Ship.").replace("[[pending: Risks: what could go wrong]]", "Time.").replace("[[pending: Dates]]", "@2026-12-10"));
  // Blocks are the same objects, and what was passed in isn't changed.
  const blocks = parseDoc(PLAN), n = blocks.length, next = fillPending(blocks, "Dates", parseDoc("x"));
  assert.equal(blocks.length, n);
  assert.ok(blocks.every((b, i) => b.type === "pending" && b.intent === "Dates" ? next[i] !== b : next[i] === b));
  assert.equal(applyEdit(PLAN, { fill: "Dates", markdown: "" }), PLAN.replace("\n[[pending: Dates]]\n", ""));
  assert.equal(applyEdit("A.\n\n[[pending: odd ]] \\ | one]]\n".replace("]] \\", "\\]\\] \\\\"), { fill: "odd ]] \\ | one", markdown: "B." }), "A.\n\nB.\n");
});

test("which one: the whole intent first, then the start of only one, in either case", () => {
  const md = "[[pending: Goals]]\n\n[[pending: Goals for next year]]\n\n[[pending: Risks: all]]\n";
  assert.deepEqual(intents(applyEdit(md, { fill: "Goals", markdown: "G" })), ["Goals for next year", "Risks: all"]);
  assert.deepEqual(intents(applyEdit(md, { fill: "goals for", markdown: "G" })), ["Goals", "Risks: all"]);
  assert.deepEqual(intents(applyEdit(md, { fill: "  risks ", markdown: "G" })), ["Goals", "Goals for next year"]);
  refused(() => applyEdit(md, { fill: "goal", markdown: "G" }), /2 placeholders start with “goal”: “Goals”, “Goals for next year”/);
  refused(() => applyEdit(md, { fill: "", markdown: "G" }), /fill is the placeholder's intent.*“Goals”/);
  refused(() => applyEdit(md, { fill: "Goals" }), /markdown is needed with fill/);
  refused(() => applyEdit("## A\n\n[[pending: same]]\n\n## B\n\n[[pending: same]]\n", { fill: "same", markdown: "x" }), /2 placeholders say “same”: “same” \(under “A”\), “same” \(under “B”\)/);
  assert.equal(applyEdit("A\n\n[[pending:]]\n", { fill: "", markdown: "B" }), "A\n\nB\n");
});

test("one that isn't there any more is refused, and says which still are", () => {
  refused(() => applyEdits(PLAN, [{ fill: "Dates", markdown: "x" }, { fill: "Dates", markdown: "y" }]), /^edit 2: no placeholder “Dates” here any more \(the user may have removed it.*still to come: “Goals: what we want this quarter” \(under “Goals”\), “Risks: what could go wrong” \(under “Risks”\)/);
  refused(() => applyEdit("Just words.\n", { fill: "Goals", markdown: "x" }), /nothing else is still to come/);
});

test("the heading above isn't doubled; another heading stays", () => {
  const at = "[[pending: Goals: what we want this quarter]]";
  for (const h of ["## Goals", "# goals", "### Goals:"]) assert.equal(applyEdit(PLAN, { fill: "Goals", markdown: `${h}\n\nShip.` }), PLAN.replace(at, "Ship."));
  assert.equal(applyEdit(PLAN, { fill: "Goals", markdown: "### First\n\nShip." }), PLAN.replace(at, "### First\n\nShip."));
  assert.equal(applyEdit("## Goals\n\nIn short.\n\n[[pending: g]]\n", { fill: "g", markdown: "## Goals\n\nShip." }), "## Goals\n\nIn short.\n\nShip.\n");
  assert.equal(applyEdit("[[pending: g]]\n", { fill: "g", markdown: "## Goals\n\nShip." }), "## Goals\n\nShip.\n");
});

test("in a toggle the new blocks are in the toggle", () => {
  const md = "<details><summary>S</summary>\n\n[[pending: inside]]\n\nlast\n\n</details>\n\nAfter.\n";
  assert.equal(applyEdit(md, { fill: "inside", markdown: "one\n\n- two" }), "<details><summary>S</summary>\n\none\n\n- two\n\nlast\n\n</details>\n\nAfter.\n");
});

test("as a suggestion a fill is one card, accepted in place of the placeholder", () => {
  const found = suggestionsForEdits(PLAN, [{ fill: "Goals", markdown: "## Goals\n\nShip.\n\n- docs" }]);
  assert.equal(found.length, 1);
  const blocks = parseDoc(PLAN);
  assert.equal(serializeDoc(acceptInto(blocks, found[0])), PLAN.replace("[[pending: Goals: what we want this quarter]]", "Ship.\n\n- docs"));
  assert.deepEqual(sgParts(found[0]), [["Take out placeholder", "Goals: what we want this quarter"], ["Add", "Ship.\ndocs"]]);
  assert.match(describeSuggestion(found[0]), /take out the placeholder “Goals: what we want this quarter”; add blocks:\nShip\./);
  // The person removed it meanwhile: nothing to accept it onto, and no other block goes instead.
  const gone = withoutPending(parseDoc(PLAN));
  assert.throws(() => acceptInto(gone, found[0]), EditError);
  assert.equal(placeOf(gone, { kind: "del", ...found[0].parts.find((p) => p.kind === "del") }), null);
  refused(() => suggestionsForEdits(PLAN, [{ fill: "Nowhere", markdown: "x" }]), /no placeholder “Nowhere”/);
});

// ---------- at the same time

test("over HTTP: two agents fill two placeholders at once, and one the person removed is refused with nothing written", async () => {
  const d = await newDoc(PLAN);
  const [a, b] = await Promise.all([d.edit([{ fill: "Goals", markdown: "Ship." }]), d.edit([{ fill: "Risks", markdown: "Time." }], { name: "Other" })]);
  assert.equal(a.status, 200, JSON.stringify(a.v));
  assert.equal(b.status, 200, JSON.stringify(b.v));
  const both = PLAN.replace("[[pending: Goals: what we want this quarter]]", "Ship.").replace("[[pending: Risks: what could go wrong]]", "Time.");
  assert.equal(await d.md(), both);
  // Two fills of the same one: the first is in, the second is refused.
  const twice = await Promise.all([d.edit([{ fill: "Dates", markdown: "one" }]), d.edit([{ fill: "Dates", markdown: "two" }])]);
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 400]);

  const p = await newDoc(PLAN);
  const removed = serializeDoc(parseDoc(PLAN).filter((x) => x.intent !== "Dates"));
  await j("PUT", `${p.base}/tabs/t1`, { markdown: removed });
  const versions = (await j("GET", `${p.base}/versions`)).v;
  const r = await p.edit([{ fill: "Goals", markdown: "Ship." }, { fill: "Dates", markdown: "Soon." }]);
  assert.equal(r.status, 400);
  assert.match(r.v.error, /no placeholder “Dates” here any more/);
  assert.equal(await p.md(), removed, "all or none");
  assert.deepEqual((await j("GET", `${p.base}/versions`)).v, versions);
});

test("over HTTP: a fill as a suggestion leaves the text, and accepting it fills", async () => {
  const d = await newDoc(PLAN);
  const r = await d.edit([{ fill: "Dates", markdown: "Soon." }], { suggest: true });
  assert.equal(r.status, 200, JSON.stringify(r.v));
  assert.equal(await d.md(), PLAN);
  const ok = await j("POST", `${d.base}/suggestions/${r.v.suggestions[0].id}/accept`, {});
  assert.equal(ok.status, 200, JSON.stringify(ok.v));
  assert.equal(await d.md(), PLAN.replace("[[pending: Dates]]", "Soon."));
});

test("the page's merge: what the person does and what the agent fills both stay, nothing comes twice", () => {
  const merge = (base, mine, theirs) => { const m = merge3(parseDoc(base), parseDoc(mine), parseDoc(theirs)); return [serializeDoc(fresh(m.blocks)), m.conflicts.length]; };
  const base = "## Goals\n\nShort intro.\n\n[[pending: one]]\n\n[[pending: two]]\n\nThe end.\n";
  const fill = (ref, text, md = base) => applyEdit(md, { fill: ref, markdown: text });
  const both = (mine, theirs, want, clashes = 0) => assert.deepEqual(merge(base, mine, theirs), [want, clashes]);
  // Typing in a paragraph elsewhere, and in the one right beside it.
  both(base.replace("The end", "The very end"), fill("one", "A.\n\nB."), fill("one", "A.\n\nB.").replace("The end", "The very end"));
  both(base.replace("Short", "A short"), fill("one", "A.\n\nB."), fill("one", "A.\n\nB.").replace("Short", "A short"));
  both(base.replace("The end", "The very end"), fill("two", "A.\n\nB."), fill("two", "A.\n\nB.").replace("The end", "The very end"));
  // A new line typed right above or right under it.
  both(base.replace("[[pending: one]]", "Mine.\n\n[[pending: one]]"), fill("one", "A."), fill("one", "Mine.\n\nA."));
  both(base.replace("[[pending: one]]", "[[pending: one]]\n\nMine."), fill("one", "A."), fill("one", "A.\n\nMine."));
  // Removing one while the one next to it is filled.
  both(fill("one", ""), fill("two", "A.\n\nB."), fill("two", "A.\n\nB.", fill("one", "")));
  both(fill("two", ""), fill("one", "A."), fill("one", "A.", fill("two", "")));
  // My window has a fill it hasn't told the server about (undo, say), the server another.
  both(fill("one", "A."), fill("two", "B."), fill("two", "B.", fill("one", "A.")));
  // Removed here as the fill landed: the words stay (the agent can't be told any more), the placeholder doesn't.
  both(fill("one", ""), fill("one", "A."), fill("one", "A."));
  // The same placeholder written over on both sides: both are kept.
  const [text] = merge(base, fill("one", "Mine."), fill("one", "Theirs."));
  assert.deepEqual(intents(text), ["two"]);
  assert.ok(text.includes("Mine.") && text.includes("Theirs."));
  // A real clash beside it doesn't bring the filled one back.
  const [t2] = merge(base, base.replace("Short intro.", "Een."), fill("one", "A.").replace("Short intro.", "Uno."));
  assert.deepEqual(intents(t2), ["two"], t2);
});

// ---------- ways out

const OUT = `[[pending: SECRET first]]

# Report

Kept words.

1. one

[[pending: SECRET between ]]

2. two

<details><summary>More</summary>

[[pending: SECRET in a toggle]]

kept inside

</details>

\`\`\`
[[pending: code stays]]
\`\`\`

## End

[[pending: SECRET last]]
`;

test("no export has them, and the tab's own text keeps them", async () => {
  const d = await newDoc(OUT, "Report");
  const get = async (f, q = "") => { const r = await fetch(`${S.url}${d.base}/export?format=${f}${q}`); assert.equal(r.status, 200, f); return Buffer.from(await r.arrayBuffer()); };
  const md = (await get("md")).toString();
  assert.equal(md, "# Report\n\nKept words.\n\n1. one\n2. two\n\n<details><summary>More</summary>\n\nkept inside\n\n</details>\n\n```\n[[pending: code stays]]\n```\n\n## End\n");
  // print is the page Chrome makes the PDF from.
  for (const f of ["html", "print"]) {
    const html = (await get(f)).toString();
    assert.ok(!/SECRET|Still to come|pending"/.test(html), f);
    assert.ok(html.includes("kept inside") && html.includes("[[pending: code stays]]"), f);
    assert.equal(html.match(/Report<\/h1>/g).length, 1, "the title once, with a placeholder above the heading that repeats it");
    assert.match(html, /<ol>\n<li>one<\/li>\n<li>two<\/li>\n<\/ol>/);
  }
  const word = unzipStored(await get("docx"));
  for (const [name, data] of Object.entries(word)) assert.ok(!/SECRET|Still to come/.test(data.toString()), name);
  const body = word["word/document.xml"].toString();
  assert.ok(body.includes("kept inside") && body.includes("[[pending: code stays]]"));
  assert.equal(new Set([...body.matchAll(/<w:numId w:val="(\d+)"\/>/g)].map((m) => m[1])).size, 1, "one list, not two");
  // Every tab at once.
  await j("POST", `${d.base}/tabs`, { title: "Second" });
  await j("PUT", `${d.base}/tabs/t2`, { markdown: "Two.\n\n[[pending: SECRET in tab two]]\n" });
  assert.ok(!/SECRET/.test((await get("md")).toString()) && /Two\./.test((await get("md")).toString()));
  assert.ok(!/SECRET/.test((await get("md", "&tab=t2")).toString()));
  assert.equal(await d.md(), OUT);
  // A doc without any comes out as it was written, spacing too.
  const plain = await newDoc("Words.\n\n\n*  odd   spacing\n", "Plain");
  assert.equal((await (await fetch(`${S.url}${plain.base}/export?format=md`)).text()), "# Plain\n\nWords.\n\n\n*  odd   spacing\n");
});

test("lib/docx and docHtml leave them out by themselves", () => {
  assert.ok(!/SECRET/.test(unzipStored(docx("T", parseDoc(OUT)))["word/document.xml"].toString()));
  assert.ok(!/SECRET/.test(docHtml(parseDoc(OUT))));
  assert.equal(docHtml(parseDoc("[[pending: x]]\n")), "");
});

test("the card's picture leaves them out; the counts, the headings and the history are right", async () => {
  const d = await newDoc(OUT, "Report");
  const card = (await j("GET", "/api/artifacts")).v;
  const p = (Array.isArray(card) ? card : card.artifacts).find((a) => a.id === d.id).preview;
  assert.equal(p.doc, true);
  assert.ok(!JSON.stringify(p).includes("SECRET"));
  assert.deepEqual(p.lines.slice(0, 3).map((l) => [l.k, l.t, l.num]), [["p", "Kept words.", undefined], ["number", "one", 1], ["number", "two", 2]]);
  const info = (await j("GET", d.base)).v.tabs[0];
  assert.deepEqual({ words: info.words, chars: info.chars }, wordCount(withoutPending(parseDoc(OUT))));
  assert.deepEqual(info.headings.map((h) => h.text), ["Report", "End"]);
  const v = (await j("GET", `${d.base}/versions`)).v[0];
  assert.equal((await j("GET", `${d.base}/versions/${v.id}`)).v.md.t1, OUT);
});

// ---------- for agents

test("write_doc and edit_doc say what is still to come, and take fill", async () => {
  const calls = { call: async (m, p, body) => { const r = await j(m, p, body); if (r.status >= 400) throw Object.assign(new Error(r.v.error), { status: r.status }); return r.v; } };
  class ToolError extends Error {}
  const { handlers } = makeDocTools({ client: calls, artifactLink: (x) => `/a/${x}`, agent: () => "Test", ToolError });
  const id = (await j("POST", "/api/artifacts", { type: "doc", title: "T" })).v.id;
  const run = async (name, args) => JSON.parse(await handlers[name]({ id, ...args }));
  assert.deepEqual((await run("write_doc", { markdown: PLAN })).stillToCome, ["Goals: what we want this quarter", "Risks: what could go wrong", "Dates"]);
  assert.deepEqual((await run("edit_doc", { edits: [{ fill: "Goals", markdown: "Ship." }] })).stillToCome, ["Risks: what could go wrong", "Dates"]);
  const last = await run("edit_doc", { edits: [{ fill: "Risks", markdown: "Time." }, { fill: "Dates", markdown: "" }] });
  assert.equal("stillToCome" in last, false);
  await assert.rejects(handlers.edit_doc({ id, edits: [{ fill: "Dates", markdown: "x" }] }), /any more/);
  const props = DOC_TOOLS.find((t) => t.name === "edit_doc").inputSchema.properties.edits.items.properties;
  assert.ok(props.fill && props.markdown);
  assert.match(DOC_TOOLS.find((t) => t.name === "write_doc").description, /\[\[pending: /);
});

// ---------- the editor

// (Loaded here, not at the top: it stands in for the browser's globals, fetch too, which the server tests above need.)
const dom = () => import("./doc-dom.mjs");
const box = (d, i) => d.E.els.get(d.E.blocks[i].id);
const X = "button[aria-label=\"Remove this placeholder\"]";

test("in the editor: a box with its intent, and its x takes it out as one Undo step with the caret left alone", async () => {
  const { openDoc, fire } = await dom();
  const md = "One.\n\n[[pending: Goals: <b> & more]]\n\nTwo.\n";
  const d = openDoc(md);
  const el = box(d, 1);
  assert.ok(el.classList.contains("doc-pending"));
  assert.equal(el.dataset.intent, "Goals: <b> & more");
  assert.equal(el.getAttribute("contenteditable") ?? el.contentEditable, "false");
  assert.equal(el.querySelector(".pd-label").textContent, "Still to come");
  assert.equal(el.querySelector(".pd-intent").textContent, "Goals: <b> & more");
  d.caret(2, 2);
  fire(el.querySelector(X), "click", { detail: 1 });
  assert.equal(d.md(), "One.\n\nTwo.\n");
  assert.equal(d.E.getSel().a.bid, d.E.blocks[1].id);
  assert.equal(d.caretAt(), 2);
  d.E.undo();
  assert.equal(d.md(), md);
  d.E.redo();
  assert.equal(d.md(), "One.\n\nTwo.\n");
  // The only block of a doc: a line to type in is left.
  const one = openDoc("[[pending: x]]\n");
  fire(box(one, 0).querySelector(X), "click", { detail: 1 });
  assert.deepEqual(one.E.blocks.map((b) => b.type), ["p"]);
});

test("in the editor: Backspace after it, Delete before it and Backspace over it take it out; typing beside it keeps it", async () => {
  const { openDoc, fire } = await dom();
  const md = "One.\n\n[[pending: a]]\n\nTwo.\n", without = "One.\n\nTwo.\n";
  let d = openDoc(md);
  d.caret(2, 0); d.back();
  assert.equal(d.md(), without);
  d.E.undo(); assert.equal(d.md(), md);
  d = openDoc(md);
  d.caret(0, 4); d.forward();
  assert.equal(d.md(), without);
  d = openDoc(md);
  d.E.setSel({ bid: d.E.blocks[1].id, off: 0 });
  d.back();
  assert.equal(d.md(), without);
  d = openDoc(md);
  d.caret(0, 4); d.input("insertParagraph");
  assert.deepEqual(d.E.blocks.map((b) => b.type), ["p", "p", "pending", "p"]);
});

test("in the editor, by keyboard: Down and Up reach the x, Return or Backspace press it, the arrows go on", async () => {
  const { openDoc, fire } = await dom();
  const md = "One.\n\n[[pending: a]]\n\n[[pending: b]]\n\nTwo.\n";
  const d = openDoc(md), focused = () => globalThis.document.activeElement;
  d.caret(0, 1);
  // In the middle row of a long line (the stand-in page says every line is ten rows high) the arrow is the browser's.
  assert.equal(d.key("ArrowDown").defaultPrevented, false);
  const oneRow = () => { for (const tx of d.root.querySelectorAll(".tx")) tx.getBoundingClientRect = () => ({ top: 100, bottom: 120 }); };
  oneRow();
  assert.equal(d.key("ArrowDown").defaultPrevented, true);
  assert.equal(focused(), box(d, 1).querySelector(X));
  const on = (key) => fire(focused(), "keydown", { key, code: "" });
  on("ArrowDown");
  assert.equal(focused(), box(d, 2).querySelector(X));
  // Tab and Return are the browser's: not an indent, not a new line.
  assert.equal(on("Tab").defaultPrevented, false);
  assert.equal(on("Enter").defaultPrevented, false);
  on("ArrowDown");
  assert.equal(focused(), d.root);
  assert.equal(d.E.getSel().a.bid, d.E.blocks[3].id);
  d.key("ArrowUp");
  assert.equal(focused(), box(d, 2).querySelector(X));
  on("ArrowUp"); on("Backspace");
  assert.equal(d.md(), "One.\n\n[[pending: b]]\n\nTwo.\n");
  assert.equal(focused(), box(d, 1).querySelector(X), "the next one is ready");
  fire(focused(), "click", { detail: 0 });
  assert.equal(d.md(), "One.\n\nTwo.\n");
  assert.equal(focused(), d.root);
});

test("in the editor: while suggesting or reading nothing is removed; a version and a suggestion show it without the x", async () => {
  const { openDoc, fire } = await dom();
  const md = "One.\n\n[[pending: a]]\n";
  const d = openDoc(md, { suggest: true });
  fire(box(d, 1).querySelector(X), "click", { detail: 1 });
  assert.equal(d.md(), md);
  assert.deepEqual(d.said(), ["Switch to Editing to remove it"]);
  d.D.mode = "edit"; d.E.readOnly = true;
  fire(box(d, 1).querySelector(X), "click", { detail: 1 });
  assert.equal(d.md(), md);
  const html = d.E.renderStatic(parseDoc(md));
  assert.match(html, /doc-pending/);
  assert.match(html, /Still to come/);
  assert.ok(!/<button/.test(html));
  assert.match(fs.readFileSync(path.join(ROOT, "viewer", "doc.css"), "utf8"), /\.doc-blocks\[contenteditable="false"\] \.pd-x \{ display: none; \}/);
});

test("in the editor: a copy leaves it behind, on its own it copies as it is written", async () => {
  const { openDoc, fire } = await dom();
  const copy = (d, type = "copy") => { const got = {}; fire(d.root, type, { clipboardData: { setData: (k, v) => { got[k] = v; } } }); return got; };
  const d = openDoc("One.\n\n[[pending: SECRET]]\n\nTwo.\n");
  d.select(0, 0, 2, 4);
  const got = copy(d);
  assert.equal(got["text/plain"], "One.\n\nTwo.");
  assert.equal(got["application/x-oa-doc"], "One.\n\nTwo.\n");
  assert.ok(!JSON.stringify(got).includes("SECRET"));
  d.E.setSel({ bid: d.E.blocks[1].id, off: 0 });
  assert.equal(copy(d)["text/plain"], "[[pending: SECRET]]");
  const c = openDoc("One.\n\n[[pending: SECRET]]\n\nTwo.\n");
  c.select(0, 0, 2, 4);
  assert.ok(!JSON.stringify(copy(c, "cut")).includes("SECRET"));
  assert.equal(c.md().trim(), "");
  c.E.undo();
  assert.equal(c.md(), "One.\n\n[[pending: SECRET]]\n\nTwo.\n");
});
