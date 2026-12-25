// Docs over HTTP: tabs, writes with a base hash (409 with the latest on a clash), targeted edits, the three-way merge
// the page uses, versions, suggestions, comments on words, exports and the gallery preview.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, collectEvents, ageLastVersion } from "./helpers.mjs";
import { parseDoc, serializeDoc, plainOf } from "../viewer/doc-md.js";
import { merge3, mergeText, mapOffset, applyEdits, suggestionsFor, suggestionsForEdits, acceptInto, placeOf, locate, anchorIn, anchorSpan, locateSpan, sgParts, describeSuggestion } from "../viewer/doc-edits.js";
import { unzipStored } from "../lib/docx.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());

async function j(method, p, body) {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let v; try { v = JSON.parse(t); } catch { v = t; }
  return { status: r.status, v, headers: r.headers };
}
async function newDoc(title = "Plan") {
  const a = (await j("POST", "/api/artifacts", { type: "doc", title })).v;
  return { a, base: `/api/artifacts/${a.id}/doc` };
}

test("a doc is created with one empty tab", async () => {
  const { a, base } = await newDoc();
  assert.equal(a.type, "doc");
  const info = (await j("GET", base)).v;
  assert.equal(info.title, "Plan");
  assert.deepEqual(info.tabs.map((t) => t.id), ["t1"]);
  const t1 = (await j("GET", `${base}/tabs/t1`)).v;
  assert.equal(t1.markdown, "");
  assert.ok(t1.hash);
});

test("a write with a stale base gets 409 and the latest text", async () => {
  const { base } = await newDoc();
  const t1 = (await j("GET", `${base}/tabs/t1`)).v;
  const w = await j("PUT", `${base}/tabs/t1`, { markdown: "# Goals\n\nShip docs.\n", base: t1.hash });
  assert.equal(w.status, 200);
  const stale = await j("PUT", `${base}/tabs/t1`, { markdown: "Something else.\n", base: t1.hash });
  assert.equal(stale.status, 409);
  assert.equal(stale.v.markdown, "# Goals\n\nShip docs.\n");
  assert.equal(stale.v.hash, w.v.hash);
  const ok = await j("PUT", `${base}/tabs/t1`, { markdown: "# Goals\n\nShip docs today.\n", base: w.v.hash });
  assert.equal(ok.status, 200);
});

test("a write sends a changed event for its tab", async () => {
  const { a, base } = await newDoc();
  const t1 = (await j("GET", `${base}/tabs/t1`)).v;
  const { events } = await collectEvents(S.url, (es) => es.some((e) => e.type === "changed" && e.id === a.id && e.path === "doc/t1.md"));
  await j("PUT", `${base}/tabs/t1`, { markdown: "Hello.\n", base: t1.hash, client: "c1" });
  const got = await events;
  const e = got.find((x) => x.path === "doc/t1.md");
  assert.equal(e.tab, "t1");
  assert.equal(e.client, "c1");
  assert.ok(e.hash);
});

test("targeted edits: find, after_heading, replace_section, append", async () => {
  const { base } = await newDoc();
  const t1 = (await j("GET", `${base}/tabs/t1`)).v;
  await j("PUT", `${base}/tabs/t1`, { markdown: "# Goals\n\nShip docs.\n\n## Risks\n\nTime.\n\n## Later\n\nMore.\n", base: t1.hash });
  const e = await j("POST", `${base}/tabs/t1/edits`, {
    edits: [
      { find: "Ship docs.", replace: "Ship docs this week." },
      { after_heading: "Risks", insert: "- scope" },
      { replace_section: "Later", markdown: "Nothing later." },
      { append: "The end." },
    ], as: "agent", name: "Agent",
  });
  assert.equal(e.status, 200, JSON.stringify(e.v));
  const md = (await j("GET", `${base}/tabs/t1`)).v.markdown;
  assert.match(md, /Ship docs this week\./);
  assert.match(md, /## Risks\n\n- scope\n\nTime\./);
  assert.match(md, /## Later\n\nNothing later\./);
  assert.ok(md.trimEnd().endsWith("The end."));
  const bad = await j("POST", `${base}/tabs/t1/edits`, { edits: [{ find: "not there", replace: "x" }] });
  assert.equal(bad.status, 400);
  assert.equal((await j("GET", `${base}/tabs/t1`)).v.markdown, md, "a failed edit changes nothing");
});

test("three-way merge: both sides' blocks kept, a clash keeps both and is flagged", () => {
  const base = parseDoc("One.\n\nTwo.\n\nThree.\n");
  const mine = parseDoc("One, mine.\n\nTwo.\n\nThree.\n");
  const theirs = parseDoc("One.\n\nTwo.\n\nThree, theirs.\n");
  const m = merge3(base, mine, theirs);
  assert.equal(serializeDoc(m.blocks.map((b) => ({ ...b, raw: null }))), "One, mine.\n\nTwo.\n\nThree, theirs.\n");
  assert.equal(m.conflicts.length, 0);
  // The same words changed two ways: both kept, one under the other.
  const clash = merge3(base, parseDoc("Uno.\n\nTwo.\n\nThree.\n"), parseDoc("Een.\n\nTwo.\n\nThree.\n"));
  const words = clash.blocks.map(plainOf);
  assert.ok(words.includes("Uno.") && words.includes("Een."), words.join(" | "));
  assert.equal(clash.conflicts.length, 1);
  const inserts = merge3(base, parseDoc("One.\n\nMine new.\n\nTwo.\n\nThree.\n"), parseDoc("One.\n\nTwo.\n\nThree.\n\nTheirs new.\n"));
  assert.deepEqual(inserts.blocks.map(plainOf), ["One.", "Mine new.", "Two.", "Three.", "Theirs new."]);
});

test("three-way merge: two windows typing in one paragraph keep one paragraph with both sides' words", () => {
  const base = parseDoc("Intro.\n\nWe ship the *phone* site first.\n\nEnd.\n");
  // Different places in the paragraph.
  const m = merge3(base, parseDoc("Intro.\n\nWe ship the *phone* site first, today.\n\nEnd.\n"), parseDoc("Intro.\n\nSo we ship the *phone* site first.\n\nEnd.\n"));
  assert.deepEqual(m.blocks.map(plainOf), ["Intro.", "So we ship the phone site first, today.", "End."]);
  assert.equal(m.conflicts.length, 0);
  assert.match(serializeDoc(m.blocks.map((b) => ({ ...b, raw: null }))), /[*_]phone[*_]/, "marks are kept");
  // The same place (both typing at the end): theirs first, then mine, still one paragraph.
  const same = merge3(base, parseDoc("Intro.\n\nWe ship the *phone* site first. B\n\nEnd.\n"), parseDoc("Intro.\n\nWe ship the *phone* site first. A\n\nEnd.\n"));
  assert.deepEqual(same.blocks.map(plainOf), ["Intro.", "We ship the phone site first. A B", "End."]);
  // The block keeps my id, so the editor keeps the caret in it.
  const mine = parseDoc("Intro.\n\nWe ship the *phone* site first!\n\nEnd.\n").map((b, i) => ({ ...b, id: "m" + i }));
  const kept = merge3(base, mine, parseDoc("Intro.\n\nNow we ship the *phone* site first.\n\nEnd.\n"));
  assert.equal(kept.blocks[1].id, "m1");
  assert.equal(plainOf(kept.blocks[1]), "Now we ship the phone site first!");
  // A caret after "first" stays after "first" when words land before it.
  assert.equal(mapOffset("We ship the phone site first!", "Now we ship the phone site first!", 28), 32);
  assert.equal(mergeText("abc", "abXc", "aYbc"), "aYbXc");
  assert.equal(mergeText("one two", "one 2", "one deux"), null);
});

test("the page's 409 path: merge onto the latest, then write with its hash", async () => {
  const { base } = await newDoc();
  const t1 = (await j("GET", `${base}/tabs/t1`)).v;
  const start = "# Plan\n\nOpening.\n\n# Notes\n\nFirst note.\n";
  const w = (await j("PUT", `${base}/tabs/t1`, { markdown: start, base: t1.hash })).v;
  await j("POST", `${base}/tabs/t1/edits`, { edits: [{ after_heading: "Plan", insert: "Agent line." }], as: "agent", name: "Agent" });
  const mine = "# Plan\n\nOpening.\n\n# Notes\n\nFirst note.\n\nTyped by the person.\n";
  const clash = await j("PUT", `${base}/tabs/t1`, { markdown: mine, base: w.hash });
  assert.equal(clash.status, 409);
  const merged = merge3(parseDoc(start), parseDoc(mine), parseDoc(clash.v.markdown));
  const out = serializeDoc(merged.blocks.map((b) => ({ ...b, raw: null })));
  const ok = await j("PUT", `${base}/tabs/t1`, { markdown: out, base: clash.v.hash });
  assert.equal(ok.status, 200);
  const md = (await j("GET", `${base}/tabs/t1`)).v.markdown;
  assert.match(md, /Agent line\./);
  assert.match(md, /Typed by the person\./);
});

test("tabs: add, rename, delete; the last one stays", async () => {
  const { base } = await newDoc();
  const t = await j("POST", `${base}/tabs`, { title: "Notes" });
  assert.equal(t.status, 201);
  assert.equal((await j("PATCH", `${base}/tabs/${t.v.tab}`, { title: "Ideas" })).status, 200);
  let info = (await j("GET", base)).v;
  assert.deepEqual(info.tabs.map((x) => x.title), ["Tab 1", "Ideas"]);
  assert.equal((await j("DELETE", `${base}/tabs/${t.v.tab}`)).status, 200);
  info = (await j("GET", base)).v;
  assert.equal(info.tabs.length, 1);
  assert.equal((await j("DELETE", `${base}/tabs/t1`)).status, 400);
});

test("versions: edits less than a minute apart make one version naming everyone; restore makes a new one", async () => {
  const { a, base } = await newDoc();
  let h = (await j("GET", `${base}/tabs/t1`)).v.hash;
  for (const md of ["One.\n", "One. Two.\n", "One. Two. Three.\n"]) h = (await j("PUT", `${base}/tabs/t1`, { markdown: md, base: h })).v.hash;
  await j("POST", `${base}/tabs/t1/edits`, { edits: [{ append: "Agent words." }], as: "agent", name: "Agent" });
  h = (await j("GET", `${base}/tabs/t1`)).v.hash;
  h = (await j("PUT", `${base}/tabs/t1`, { markdown: "One. Two. Three.\n\nAgent words.\n\nMine again.\n", base: h })).v.hash;
  let vs = (await j("GET", `${base}/versions`)).v;
  assert.equal(vs.length, 1, "a person and an agent writing within a minute make one version");
  assert.equal(vs[0].current, true);
  assert.deepEqual(vs[0].authors.map((x) => x.kind), ["person", "agent"]);
  // a minute later the next write starts a new version
  ageLastVersion(S.dataDir, a.id, "doc/.history");
  await j("PUT", `${base}/tabs/t1`, { markdown: "Rewritten.\n", base: h });
  vs = (await j("GET", `${base}/versions`)).v;
  assert.equal(vs.length, 2);
  assert.deepEqual(vs[0].authors.map((x) => x.kind), ["person"]);
  const v = (await j("GET", `${base}/versions/${vs[1].id}`)).v;
  assert.equal(v.md.t1, "One. Two. Three.\n\nAgent words.\n\nMine again.\n");
  const r = await j("POST", `${base}/versions/${vs[1].id}/restore`, {});
  assert.equal(r.status, 200);
  assert.equal((await j("GET", `${base}/tabs/t1`)).v.markdown, "One. Two. Three.\n\nAgent words.\n\nMine again.\n");
  const after = (await j("GET", `${base}/versions`)).v;
  assert.ok(after[0].restoredFrom, "the restore is a version of its own");
  assert.equal(after.length, 3);
  // and the write right after a restore is a version of its own too
  h = (await j("GET", `${base}/tabs/t1`)).v.hash;
  await j("POST", `${base}/tabs/t1/edits`, { edits: [{ append: "After." }], as: "agent", name: "Agent" });
  assert.equal((await j("GET", `${base}/versions`)).v.length, 4);
});

test("suggestions: stored beside the Markdown; accept applies, reject drops", async () => {
  const { base } = await newDoc();
  const h = (await j("GET", `${base}/tabs/t1`)).v.hash;
  await j("PUT", `${base}/tabs/t1`, { markdown: "# Risks\n\nTime.\n\nMoney.\n", base: h });
  const s1 = await j("POST", `${base}/tabs/t1/edits`, { edits: [{ find: "Time.", replace: "Time and focus." }], suggest: true, as: "agent", name: "Agent" });
  assert.equal(s1.status, 200, JSON.stringify(s1.v));
  const s2 = await j("POST", `${base}/tabs/t1/edits`, { edits: [{ find: "Money.", replace: "" }], suggest: true, as: "agent", name: "Agent" });
  assert.equal((await j("GET", `${base}/tabs/t1`)).v.markdown, "# Risks\n\nTime.\n\nMoney.\n", "suggesting leaves the text alone");
  const list = (await j("GET", `${base}/suggestions`)).v.items;
  assert.equal(list.length, 2);
  assert.equal(list[0].author.kind, "agent");
  const desc = (await j("GET", `${base}/suggestions?describe=1`)).v;
  assert.ok(JSON.stringify(desc).includes("Risks"), "described with its section");
  assert.equal((await j("POST", `${base}/suggestions/${s1.v.suggestions[0].id}/accept`, {})).status, 200);
  assert.equal((await j("POST", `${base}/suggestions/${s2.v.suggestions[0].id}/reject`, {})).status, 200);
  assert.equal((await j("GET", `${base}/tabs/t1`)).v.markdown, "# Risks\n\nTime and focus.\n\nMoney.\n");
  assert.equal((await j("GET", `${base}/suggestions`)).v.items.length, 0);
});

test("an agent's suggestions: one per edit, a replacement in place, an insert under its heading", async () => {
  const { base } = await newDoc();
  const h = (await j("GET", `${base}/tabs/t1`)).v.hash;
  const md = "# Goals\n\n- Run three times\n- Swim twice\n\n# Notes\n\nOld words.\n";
  await j("PUT", `${base}/tabs/t1`, { markdown: md, base: h });
  const r = await j("POST", `${base}/tabs/t1/edits`, { edits: [
    { find: "Run three times", replace: "Run four times" },
    { after_heading: "Goals", insert: "Two of the runs are short." },
  ], suggest: true, as: "agent", name: "Agent" });
  assert.equal(r.status, 200, JSON.stringify(r.v));
  assert.equal(r.v.suggestions.length, 2, JSON.stringify(r.v));
  const items = (await j("GET", `${base}/suggestions`)).v.items;
  const rep = items.find((s) => s.kind === "text"), add = items.find((s) => s.kind === "add");
  assert.deepEqual([rep.quote, rep.text], ["three", "four"], "the replacement is one in-place suggestion of the changed words");
  assert.equal(add.markdown, "Two of the runs are short.\n");
  assert.equal(add.after.text, "Goals", "the insert sits right under the heading");
  assert.deepEqual(sgParts(rep), [["Delete", "three"], ["Add", "four"]], "the card names both");
  // Accept the replacement, reject the insert: the replacement is in, nothing else changed.
  assert.equal((await j("POST", `${base}/suggestions/${rep.id}/accept`, {})).status, 200);
  assert.equal((await j("GET", `${base}/tabs/t1`)).v.markdown, md.replace("three", "four"));
  assert.equal((await j("POST", `${base}/suggestions/${add.id}/reject`, {})).status, 200);
  assert.equal((await j("GET", `${base}/tabs/t1`)).v.markdown, md.replace("three", "four"));
  // Accept an insert alone: under the heading, above the list.
  await j("POST", `${base}/tabs/t1/edits`, { edits: [{ after_heading: "Goals", insert: "Two of the runs are short." }], suggest: true, as: "agent" });
  const add2 = (await j("GET", `${base}/suggestions`)).v.items[0];
  await j("POST", `${base}/suggestions/${add2.id}/accept`, {});
  assert.equal((await j("GET", `${base}/tabs/t1`)).v.markdown, "# Goals\n\nTwo of the runs are short.\n\n- Run four times\n- Swim twice\n\n# Notes\n\nOld words.\n");
  // replace_section and append: one suggestion each, accepted and rejected as one.
  const cur = (await j("GET", `${base}/tabs/t1`)).v.markdown;
  const r2 = await j("POST", `${base}/tabs/t1/edits`, { edits: [
    { replace_section: "Notes", markdown: "New words.\n\n> [!tip] And a callout.\n" },
    { append: "One more.\n\nAnd another." },
  ], suggest: true, as: "agent" });
  assert.equal(r2.v.suggestions.length, 2, JSON.stringify(r2.v));
  const [sec, app] = (await j("GET", `${base}/suggestions`)).v.items;
  assert.equal(sec.kind, "group");
  assert.equal(app.kind, "add");
  assert.deepEqual(sgParts(app), [["Add", "One more.\nAnd another."]], "blocks in an Add card keep a line break between them");
  assert.deepEqual(sgParts({ kind: "add", markdown: "&#9;Monday\t9 to 5\n\nTuesday\t9 to 5&#9;\n" }), [["Add", "\tMonday\t9 to 5\nTuesday\t9 to 5\t"]], "a tab a line begins or ends with stays on its card");
  const desc = (await j("GET", `${base}/suggestions?describe=1`)).v;
  assert.ok(desc.every((d) => d.section === "Notes" && !d.gone), JSON.stringify(desc));
  assert.equal((await j("POST", `${base}/suggestions/${sec.id}/accept`, {})).status, 200);
  assert.equal((await j("GET", `${base}/tabs/t1`)).v.markdown, cur.replace("Old words.\n", "New words.\n\n> [!tip] And a callout.\n"));
  await j("POST", `${base}/suggestions/${app.id}/accept`, {});
  assert.match((await j("GET", `${base}/tabs/t1`)).v.markdown, /And a callout\.\n\nOne more\.\n\nAnd another\.\n$/);
  // An edit that changes what another edit in the same call adds says why.
  const bad = await j("POST", `${base}/tabs/t1/edits`, { edits: [{ append: "Fresh line." }, { find: "Fresh line.", replace: "x" }], suggest: true, as: "agent" });
  assert.equal(bad.status, 400);
  assert.match(bad.v.error, /edit 2: .*as it is now/);
});

test("suggestion helpers: a group is placed and accepted as one; whole words", () => {
  const md = "# A\n\nOne.\n\nTwo.\n\nThree.\n";
  const [g] = suggestionsForEdits(md, [{ replace_section: "A", markdown: "Uno.\n\n```\ncode\n```\n\nThree.\n" }]);
  assert.equal(g.kind, "group");
  assert.ok(placeOf(parseDoc(md), g));
  assert.deepEqual(acceptInto(parseDoc(md), g).map(plainOf), ["A", "Uno.", "code", "Three."]);
  const [w] = suggestionsForEdits("We run daily.\n", [{ find: "run", replace: "runs" }]);
  assert.deepEqual([w.quote, w.text], ["run", "runs"], "a change inside a word takes the whole word");
  assert.equal(describeSuggestion(g).split("; ").length, g.parts.length);
});

test("a person's suggestion: typed words, then a reply", async () => {
  const { base } = await newDoc();
  const h = (await j("GET", `${base}/tabs/t1`)).v.hash;
  await j("PUT", `${base}/tabs/t1`, { markdown: "A first paragraph.\n", base: h });
  const blocks = parseDoc("A first paragraph.\n");
  const an = anchorIn(blocks, 0, 18, 18);
  const s = await j("POST", `${base}/suggestions`, { tab: "t1", kind: "text", ...an, text: " Suggested words." });
  assert.equal(s.status, 201, JSON.stringify(s.v));
  assert.equal(s.v.author.kind, "person");
  const p = await j("PATCH", `${base}/suggestions/${s.v.id}`, { text: " Suggested words, more." });
  assert.equal(p.status, 200);
  const r = await j("POST", `${base}/suggestions/${s.v.id}/replies`, { text: "Why?" });
  assert.equal(r.v.replies.length, 1);
  await j("POST", `${base}/suggestions/${s.v.id}/accept`, {});
  assert.equal((await j("GET", `${base}/tabs/t1`)).v.markdown, "A first paragraph. Suggested words, more.\n");
});

test("suggestion helpers: diff to suggestions, locate an anchor, accept into blocks", () => {
  const old = "Alpha beta gamma.\n\nSecond.\n";
  const sgs = suggestionsFor(old, "Alpha BETA gamma.\n\nSecond.\n\nThird.\n");
  assert.ok(sgs.some((s) => s.kind === "text" && s.text.includes("BETA")));
  assert.ok(sgs.some((s) => s.kind === "add" && s.markdown.includes("Third.")));
  const blocks = parseDoc(old);
  let out = blocks;
  for (const s of sgs) out = acceptInto(out, s);
  assert.deepEqual(out.map(plainOf), ["Alpha BETA gamma.", "Second.", "Third."]);
  const at = locate(parseDoc("Zero.\n\nAlpha beta gamma.\n"), { quote: "beta", before: "Alpha ", after: " gamma" });
  assert.deepEqual([at.bi, at.start, at.end], [1, 6, 10]);
});

test("a comment on a short word stays near its place: deleted or retyped words do not jump to the same word far away", () => {
  const filler = Array.from({ length: 8 }, (_, k) => `Filler ${k} about other things.`);
  const md = (line) => ["# Goals", line, "Make docs fast", ...filler, "They ship faster the phone so cleaner local.", ""].join("\n\n");
  const blocks = parseDoc(md("Ship the phone site"));
  const an = anchorIn(blocks, 1, 5, 8);
  assert.equal(an.quote, "the");
  assert.deepEqual(locateSpan(blocks, an), { bi: 1, start: 5, bi2: 1, end: 8 });
  // The line retyped with more words: the comment stays on its own "the", not the one at the end of the doc.
  const retyped = parseDoc(md("Ship the hosted phone site"));
  assert.deepEqual(locateSpan(retyped, an), { bi: 1, start: 5, bi2: 1, end: 8 });
  // Typing on right after the word ("the" to "they") keeps the comment there.
  const typedOn = parseDoc(md("Ship they phone site"));
  assert.deepEqual(locateSpan(typedOn, an), { bi: 1, start: 5, bi2: 1, end: 8 });
  // The words gone: no place, rather than the "the" eleven paragraphs down whose next words happen to match.
  const gone = parseDoc(md("Ship it"));
  assert.equal(locateSpan(gone, an), null);
  // A long quote is found anywhere, and a short one with the words around it on both sides still moves with its block.
  const moved = parseDoc(["# Goals", ...filler, "Make docs fast", "Ship the phone site", ""].join("\n\n"));
  const at = locateSpan(moved, an);
  assert.deepEqual([at.bi, at.start], [10, 5]);
});

test("a comment over whole paragraphs: anchorSpan and locateSpan hold both ends through edits", () => {
  const blocks = parseDoc("# Plan\n\nFirst paragraph here.\n\nMiddle one.\n\nLast paragraph, ends here.\n\nAfter.\n");
  // From the start of the first paragraph to the end of the last: three whole paragraphs.
  const an = anchorSpan(blocks, 1, 0, 3, plainOf(blocks[3]).length);
  assert.equal(an.quote, "First paragraph here.\nMiddle one.\nLast paragraph, ends here.");
  assert.equal(an.head, "First paragraph here.");
  assert.equal(an.to.quote, "Last paragraph, ends here.");
  assert.deepEqual(locateSpan(blocks, an), { bi: 1, start: 0, bi2: 3, end: 26 });
  // A paragraph added above and one in the middle: the comment still spans from the first to the last.
  const edited = parseDoc("# Plan\n\nNew intro.\n\nFirst paragraph here.\n\nMiddle one.\n\nAnother.\n\nLast paragraph, ends here.\n\nAfter.\n");
  assert.deepEqual(locateSpan(edited, an), { bi: 2, start: 0, bi2: 5, end: 26 });
  // Part of one paragraph into part of the next.
  const part = anchorSpan(blocks, 1, 6, 2, 6);
  assert.equal(part.quote, "paragraph here.\nMiddle");
  assert.deepEqual(locateSpan(blocks, part), { bi: 1, start: 6, bi2: 2, end: 6 });
  // Words in one block stay a plain anchor.
  const one = anchorSpan(blocks, 2, 0, 2, 6);
  assert.equal(one.to, undefined);
  assert.deepEqual(locateSpan(blocks, one), { bi: 2, start: 0, bi2: 2, end: 6 });
});

test("a comment over several paragraphs is kept and found by the server", async () => {
  const { a, base } = await newDoc();
  const h = (await j("GET", `${base}/tabs/t1`)).v.hash;
  const md = "# Goals\n\nShip docs this week.\n\nThen the phone site.\n";
  await j("PUT", `${base}/tabs/t1`, { markdown: md, base: h });
  const blocks = parseDoc(md);
  const anchor = { tab: "t1", ...anchorSpan(blocks, 1, 0, 2, plainOf(blocks[2]).length) };
  const cm = await j("POST", `/api/artifacts/${a.id}/comments`, { text: "Both of these", anchor, page: "t1" });
  assert.equal(cm.status, 201, JSON.stringify(cm.v));
  assert.equal(cm.v.anchor.head, "Ship docs this week.");
  assert.equal(cm.v.anchor.to.quote, "Then the phone site.");
  const read = (await j("GET", `/api/comments?id=${a.id}&as=agent`)).v.find((t) => t.thread === cm.v.id);
  assert.equal(read.anchor.quote, "Ship docs this week.\nThen the phone site.");
  assert.equal(read.anchor.section, "Goals");
  assert.equal(read.anchor.gone, undefined, "the words are found");
});

test("applyEdits is all or nothing", () => {
  const md = "# A\n\nOne.\n";
  assert.throws(() => applyEdits(md, [{ find: "One.", replace: "Two." }, { find: "missing", replace: "x" }]));
  assert.equal(applyEdits(md, [{ find: "One.", replace: "Two." }]), "# A\n\nTwo.\n");
});

test("a comment on words carries its tab, quote and section to the agent", async () => {
  const { a, base } = await newDoc();
  const h = (await j("GET", `${base}/tabs/t1`)).v.hash;
  await j("PUT", `${base}/tabs/t1`, { markdown: "# Goals\n\nShip docs this week.\n", base: h });
  const cm = await j("POST", `/api/artifacts/${a.id}/comments`, { text: "Too vague", anchor: { tab: "t1", quote: "this week", before: "Ship docs ", after: "." }, page: "t1" });
  assert.equal(cm.status, 201, JSON.stringify(cm.v));
  const read = (await j("GET", "/api/comments?as=agent")).v.find((t) => t.thread === cm.v.id || t.id === cm.v.id);
  assert.equal(read.anchor.tab, "t1");
  assert.equal(read.anchor.quote, "this week");
  assert.equal(read.anchor.section, "Goals");
  assert.deepEqual(read.page, { id: "t1", name: "Tab 1" }, "the page is the tab, by its title");
  // After the tab is renamed.
  await j("PATCH", `${base}/tabs/t1`, { title: "Training" });
  const got = (await j("GET", `/api/comments?id=${a.id}&as=agent`)).v.find((t) => t.thread === cm.v.id);
  assert.deepEqual(got.page, { id: "t1", name: "Training" });
  assert.equal(got.anchor.tabTitle, "Training");
});

test("exports: Markdown, HTML, Word; PDF says why without a browser", async () => {
  const { base } = await newDoc("Report");
  const h = (await j("GET", `${base}/tabs/t1`)).v.hash;
  await j("PUT", `${base}/tabs/t1`, { markdown: "# Intro\n\n**Bold** words.\n\n- [ ] task\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n", base: h });
  const md = await fetch(`${S.url}${base}/export?format=md`);
  assert.equal(md.status, 200);
  const mdText = await md.text();
  assert.ok(mdText.startsWith("# Report\n\n# Intro\n\n**Bold** words."), "the Markdown export starts with the doc's title, as the others do");
  assert.equal((await j("GET", `${base}/tabs/t1`)).v.markdown.startsWith("# Intro"), true, "the tab's own Markdown has no title");
  const html = await fetch(`${S.url}${base}/export?format=html`);
  assert.match(await html.text(), /<h1[^>]*>Intro<\/h1>/);
  const dx = await fetch(`${S.url}${base}/export?format=docx`);
  assert.equal(dx.status, 200);
  assert.match(dx.headers.get("content-disposition"), /Report\.docx/);
  const files = unzipStored(Buffer.from(await dx.arrayBuffer()));
  assert.ok(files["word/document.xml"]);
  assert.match(files["word/document.xml"].toString(), /<w:b\/>/);
  const pdf = await j("GET", `${base}/export?format=pdf`);
  assert.equal(pdf.status, 501);
  assert.match(pdf.v.error, /Chrome|Chromium/);
});

test("the gallery preview shows the top of the first tab", async () => {
  const { a, base } = await newDoc("Preview");
  const h = (await j("GET", `${base}/tabs/t1`)).v.hash;
  await j("PUT", `${base}/tabs/t1`, { markdown: "# Heading\n\nFirst words.\n", base: h });
  const item = (await j("GET", "/api/artifacts")).v.find((x) => x.id === a.id);
  assert.equal(item.preview.doc, true);
  assert.deepEqual(item.preview.lines.map((l) => [l.k, l.t]), [["h1", "Heading"], ["p", "First words."]]);
});

test("the gallery preview numbers a numbered list as the doc does, and shows a title once", async () => {
  const { a, base } = await newDoc("Gaps");
  const h = (await j("GET", `${base}/tabs/t1`)).v.hash;
  await j("PUT", `${base}/tabs/t1`, { markdown: "# Gaps\n\n## Theirs\n\n1. one\n2. two\n\n## Ours\n\n3. three\n4. four\n\n- a\n\n1. again\n", base: h });
  const item = (await j("GET", "/api/artifacts")).v.find((x) => x.id === a.id);
  assert.deepEqual(item.preview.lines.map((l) => [l.k, l.num ?? null, l.t]), [
    ["h2", null, "Theirs"], ["number", 1, "one"], ["number", 2, "two"], ["h2", null, "Ours"], ["number", 3, "three"], ["number", 4, "four"],
    ["bullet", null, "a"], ["number", 1, "again"],
  ]);
});

test("exports show a title once when the tab starts with it as a # heading", async () => {
  const { base } = await newDoc("Gaps to discuss");
  const h = (await j("GET", `${base}/tabs/t1`)).v.hash;
  await j("PUT", `${base}/tabs/t1`, { markdown: "# Gaps to discuss\n\nWords.\n", base: h });
  const md = await (await fetch(`${S.url}${base}/export?format=md`)).text();
  assert.equal(md, "# Gaps to discuss\n\nWords.\n");
  const html = await (await fetch(`${S.url}${base}/export?format=html`)).text();
  assert.equal(html.match(/Gaps to discuss<\/h1>/g).length, 1);
  const files = unzipStored(Buffer.from(await (await fetch(`${S.url}${base}/export?format=docx`)).arrayBuffer()));
  assert.equal(files["word/document.xml"].toString().match(/Gaps to discuss/g).length, 1);
});

test("a short anchor whose own words were rewritten doesn't land on the same word in the next paragraph", async () => {
  const { locate } = await import("../viewer/doc-edits.js");
  const { parseDoc } = await import("../viewer/doc-md.js");
  const an = { quote: "the", before: "Cut ", after: " cord", hint: 1, blockText: "Cut the cord now." };
  assert.equal(locate(parseDoc("Intro.\n\nCut the cord now.\n\nKeep the line here.\n"), an)?.bi, 1);
  assert.equal(locate(parseDoc("Intro.\n\nSnip it now.\n\nKeep the line here.\n"), an), null);
});

test("a short anchor stays found when Return splits its paragraph right before it", async () => {
  const { locate } = await import("../viewer/doc-edits.js");
  const { parseDoc } = await import("../viewer/doc-md.js");
  const an = { quote: "The plan", before: "We agreed on this. ", after: " works for now.", hint: 0, blockText: "We agreed on this. The plan works for now." };
  const at = locate(parseDoc("We agreed on this.\n\nThe plan works for now.\n"), an);
  assert.equal(at?.bi, 1);
  assert.equal(at?.start, 0);
});

test("an earlier version without a tab: that tab's suggestions are away with it, and there again when it comes back", async () => {
  const { a, base } = await newDoc(), open = async () => (await j("GET", `${base}/suggestions`)).v.items.map((s) => s.text);
  await j("PUT", `${base}/tabs/t1`, { markdown: "One.\n" });
  ageLastVersion(S.dataDir, a.id, "doc/.history");
  await j("POST", `${base}/tabs`, { title: "Second" });
  await j("PUT", `${base}/tabs/t2`, { markdown: "Two there.\n" });
  await j("POST", `${base}/tabs/t2/edits`, { edits: [{ find: "there", replace: "here" }], suggest: true, as: "agent", name: "Agent" });
  const [now, ...older] = (await j("GET", `${base}/versions`)).v;
  await j("POST", `${base}/versions/${older.at(-1).id}/restore`, {});
  assert.deepEqual([(await j("GET", base)).v.tabs.length, await open()], [1, []]);
  await j("POST", `${base}/versions/${now.id}/restore`, {});
  assert.deepEqual([(await j("GET", base)).v.tabs.length, await open()], [2, ["here"]]);
});

test("an agent's find that starts or ends inside a bold mark is refused, and a find with the whole mark or inside it is fine", async () => {
  const { applyEdit, EditError } = await import("../viewer/doc-edits.js");
  const md = "# Team\n\nThe **Brindlewood Analytics** team and Brindlewood staff.\n";
  assert.throws(() => applyEdit(md, { find: "Brindlewood Analytics** team", replace: "Q" }), (e) => e instanceof EditError && /inside a \*\*bold\*\* mark/.test(e.message));
  assert.throws(() => applyEdit("Run `npm test` now.\n", { find: "test` now", replace: "it" }), /inside a `code` mark/);
  assert.equal(applyEdit(md, { find: "**Brindlewood Analytics** team", replace: "**Q** team" }), "# Team\n\nThe **Q** team and Brindlewood staff.\n");
  assert.equal(applyEdit(md, { find: "Analytics", replace: "Data" }), "# Team\n\nThe **Brindlewood Data** team and Brindlewood staff.\n");
  assert.equal(applyEdit(md, { find: "Brindlewood", replace: "Q", all: true }), "# Team\n\nThe **Q Analytics** team and Q staff.\n");
});

test("an agent's append goes in before the footnotes at the end, and its own footnotes after them", async () => {
  const { applyEdit } = await import("../viewer/doc-edits.js");
  assert.equal(applyEdit("Text[^1].\n\n[^1]: Note.\n", { append: "## More\n\nNew words[^2].\n\n[^2]: Second." }), "Text[^1].\n\n## More\n\nNew words[^2].\n\n[^1]: Note.\n\n[^2]: Second.\n");
  assert.equal(applyEdit("Text[^1].\n\n[^1]: Note.\n", { append: "[^1]: Note again." }), "Text[^1].\n\n[^1]: Note.\n\n[^1]: Note again.\n");
  assert.equal(applyEdit("Text.\n", { append: "More." }), "Text.\n\nMore.\n");
});
