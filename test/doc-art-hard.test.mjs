// Charts and diagrams at their edges: text made to hang the page, tables too big or too crooked to draw, names that
// repeat, two people in one title, blocks without an id, and what is left of them where they are plain words.

import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire } from "./doc-dom.mjs";
import { parseDoc, serializeDoc, blockKey, docPage } from "../viewer/doc-md.js";
import { readChart, readDiagram, writeChart, writeArt, readArt, artHtml, artAlt, artProblem, undrawn, csvOf, chartPicture, artAsCode } from "../viewer/doc-art.js";
import { suggestionsForEdits, acceptInto, anchorSpan, locateSpan } from "../viewer/doc-edits.js";
import { merge3 } from "../viewer/doc-merge.js";
import { plainText } from "../viewer/doc-text.js";
import { docx, unzipStored } from "../lib/docx.mjs";
import { takeDoc, makeAsk } from "../lib/take-back.mjs";

const F = "```";
const chart = (o = {}) => { const { type = "bar", title = "Revenue", id = "ab12", rows = "Quarter,2025,2026\nQ1,12,18\nQ2,15,21", more = "" } = o; return `${F}chart\ntype: ${type}\n${title ? `title: ${title}\n` : ""}${id ? `id: ${id}\n` : ""}${more}\n${rows}\n${F}\n`; };
const C = (body, head = "type: bar\ntitle: T") => ({ type: "chart", text: `${head}\n\n${body}` });
const D = (code) => ({ type: "diagram", text: code });
const ids = (list) => list.map((b, i) => ({ ...b, id: b.id || `n${i}` }));
const quick = (what, fn, ms = 1500) => { const t = performance.now(), r = fn(); const took = performance.now() - t; assert.ok(took < ms, `${what}: ${Math.round(took)} ms`); return r; };

test("no text hangs the page, a save or an export", () => {
  const wide = Array.from({ length: 4000 }, () => "a").join("\n") + "\n" + "1,".repeat(6000);
  const hard = {
    "two huge numbers side by side": C("A,B\nx,9007199254740993\ny,9007199254740994"),
    "numbers without an end": C("A,B\nx,1e308\ny,-1e308"),
    "the smallest there are": C("A,B\nx,5e-324\ny,1e-323"),
    "one row with thousands of cells": C(wide),
    "a long run of spaces": C(`A,B\n${" ".repeat(60000)}x,1`),
    "a long run of digits": C(`A,B\nx,${"1".repeat(60000)}!`),
    "a long run of commas in a number": C(`A,B\nx,${"1,".repeat(30000)}`, "type: bar\nunit: $"),
    "a quote that never ends": C(`A,B\n"${"x\n".repeat(30000)}`),
    "a diagram of brackets": D("flowchart LR\n" + "A[".repeat(20000)),
    "a diagram of colons": D("stateDiagram-v2\n" + " :".repeat(30000)),
    "a diagram of dashes": D("flowchart LR\n" + "A" + " -".repeat(30000)),
    "a diagram of settings": D("%% caption: x\n".repeat(5000) + "flowchart LR\nA-->B"),
  };
  for (const [what, b] of Object.entries(hard)) {
    quick(what, () => artHtml(b));
    quick(what + ", its words", () => [artAlt(b), artProblem(b), plainText("T", [b])]);
    quick(what + ", in and out", () => parseDoc(serializeDoc([b])));
  }
});

test("a table too big to draw says so, is kept as it is, and never grows on a save", () => {
  const rows = "Month,People\n" + Array.from({ length: 5000 }, (_, i) => `m${i},${i}`).join("\n"), md = chart({ rows });
  const b = parseDoc(md)[0], c = readChart(b.text);
  assert.ok(c.big);
  assert.match(artProblem(b), /too big/i);
  assert.equal(serializeDoc([{ ...b, raw: null }]), md);
  // Crooked: one long row doesn't pad all the others.
  const crooked = C(Array.from({ length: 1500 }, () => "a").join("\n") + "\n" + "1,".repeat(3000));
  assert.ok(serializeDoc([{ ...crooked, text: writeChart(readChart(crooked.text)) }]).length < 3 * crooked.text.length);
  const txt = plainText("T", [b]), xml = unzipStored(docx("T", [b]))["word/document.xml"].toString();
  for (const t of [txt, xml]) assert.ok(t.includes("m0") && t.includes("m4999"));
  // Two people: a setting here, a row there. A row on both sides: both charts, whole.
  const ttl = parseDoc(md.replace("Revenue", "Sales")), row = parseDoc(md.replace("m7,7\n", "m7,77\n"));
  const one = merge3(ids(parseDoc(md)), ids(ttl), row).blocks;
  assert.equal(serializeDoc(one), md.replace("Revenue", "Sales").replace("m7,7\n", "m7,77\n"));
  const two = serializeDoc(merge3(ids(parseDoc(md)), ids(parseDoc(md.replace("m9,9\n", "m9,99\n"))), row).blocks);
  assert.ok(two.includes("m9,99\n") && two.includes("m7,77\n"));
  const q = makeAsk("keep"), cur = md.replace("m9,9\n", "m9,99\n"), now = md.replace("m7,7\n", "m7,77\n").replace("m9,9\n", "m9,99\n");
  assert.ok(quick("taking an agent's change back", () => takeDoc(now, md, md.replace("m7,7\n", "m7,77\n"), q, {})).includes("m9,99\n"), cur.length);
});

test("accepting a suggestion keeps every other thing the person changed in the block since", () => {
  const md = chart(), [s] = suggestionsForEdits(md, [{ find: "Q2,15,21", replace: "Q2,15,24" }]);
  const cur = parseDoc(chart({ title: "Income", rows: "Quarter,2025,2026\nQ1,12,19\nQ2,16,30\nQ3,1,2" }));
  acceptInto(cur, s);
  assert.equal(serializeDoc(cur), chart({ title: "Income", rows: "Quarter,2025,2026\nQ1,12,19\nQ2,16,24\nQ3,1,2" }));
  const [t] = suggestionsForEdits(md, [{ find: "title: Revenue", replace: "title: Turnover" }]);
  const other = parseDoc(chart({ title: "Income", rows: "Quarter,2025,2026\nQ1,99,18\nQ2,15,21" }));
  acceptInto(other, t);
  assert.equal(serializeDoc(other), chart({ title: "Turnover", rows: "Quarter,2025,2026\nQ1,99,18\nQ2,15,21" }));

  const flow = (...l) => `${F}mermaid\n%% id: d1\nflowchart LR\n${l.map((x) => "  " + x).join("\n")}\n${F}\n`;
  const [f] = suggestionsForEdits(flow("A[Order] --> B[Pay]", "B --> C[Ship]"), [{ find: "B --> C[Ship]", replace: "B --> C[Send]" }]);
  const mine = parseDoc(flow("A[Order placed] --> B[Pay]", "B --> C[Ship it]", "C --> E[Done]"));
  acceptInto(mine, f);
  const got = serializeDoc(mine);
  for (const w of ["A[Order placed] --> B[Pay]", "C --> E[Done]", "Send"]) assert.ok(got.includes(w), got);
});

test("charts without an id: a suggestion and a comment go to the one they were made on, or say they can't", () => {
  const bare = (o) => chart({ id: "", title: "", ...o }), a = bare(), doc = `# 2025\n\n${a}\n# 2026\n\n${a}`;
  const [s] = suggestionsForEdits(doc, [{ replace_section: "2026", markdown: bare({ rows: "Quarter,2025,2026\nQ1,12,18\nQ2,15,99" }) }]);
  const b = parseDoc(`Intro.\n\nMore.\n\n${doc}`);
  acceptInto(b, s);
  const nums = b.filter((x) => x.type === "chart").map((x) => readChart(x.text).rows[2][2]);
  assert.deepEqual(nums, ["21", "99"], "two alike: the one under the same heading");
  // The chart is gone; another one by the side of where it was is not it.
  const [g] = suggestionsForEdits(a, [{ find: "Q2,15,21", replace: "Q2,15,24" }]);
  const gone = parseDoc(bare({ rows: "Town,People\nDelft,100\nLeiden,120" })), was = serializeDoc(gone);
  assert.throws(() => acceptInto(gone, g));
  assert.equal(serializeDoc(gone), was);
  const withId = parseDoc(chart()), an = anchorSpan(withId, 0, 0, 0, 0);
  assert.equal(locateSpan(parseDoc(chart({ id: "", rows: "Quarter,2025,2026\nQ1,1,2\nQ2,3,4" })), an), null);
  assert.equal(locateSpan(parseDoc(`New.\n\n${chart({ id: "" })}`), an)?.bi, 1, "only its id was taken out");
});

test("a title changed by both: words from both, or both charts; nobody's words go without a trace", () => {
  const go = (b, m, t) => serializeDoc(merge3(ids(parseDoc(chart({ title: b }))), ids(parseDoc(chart({ title: m }))), parseDoc(chart({ title: t }))).blocks);
  assert.equal(go("Revenue by quarter", "Revenue by quarter, Europe", "Net revenue by quarter"), chart({ title: "Net revenue by quarter, Europe" }));
  const both = go("Revenue", "Income of the shop", "Costs of the van");
  assert.ok(both.includes("Income of the shop") && both.includes("Costs of the van"), both);
  // Settings this version doesn't know.
  const more = (m) => chart({ more: m }), m = serializeDoc(merge3(ids(parseDoc(more("stack: yes\n"))), ids(parseDoc(more("stack: yes\ncolor: red\n"))), parseDoc(more("stack: yes\nlegend: off\n"))).blocks);
  for (const l of ["stack: yes", "color: red", "legend: off"]) assert.equal(m.split(l).length, 2, m);
});

test("what is written in a block is never lost by reading and writing it", () => {
  const twice = `type: bar\ntitle: One\ntitle: Two\nwidth: 420px\nid: a1\n\nA,B\nx,1`, c = readChart(twice);
  assert.equal(c.title, "One");
  const out = writeChart({ ...c, rows: c.rows });
  for (const l of ["title: Two", "width: 420px"]) assert.ok(out.includes(l), out);
  assert.deepEqual(readChart(`type: bar\n\nA,B\n"Line one\nline two",1\nx,2`).rows, [["A", "B"], ["Line one line two", "1"], ["x", "2"]], "a break in a quoted cell is part of the cell");
  assert.equal(readChart(`type: bar\n\nA,B\n"Delft" and more,1`).rows[1][0], "Delft and more");
  assert.deepEqual(readChart(`type: bar\n\n| A | B |\n|---|---|\n| x | 1 |\n| - | - |\n| y | 2 |`).rows, [["A", "B"], ["x", "1"], ["-", "-"], ["y", "2"]]);
  const d = `%% id: d1\n%% caption: One\n%% caption: Two\nflowchart LR\n  A --> B`;
  assert.equal(readDiagram(d).caption, "One");
  const w = writeArt("diagram", { ...readArt({ type: "diagram", text: d }), alt: "Said" });
  assert.ok(w.includes("caption: One") && w.includes("caption: Two") && w.includes("alt: Said"), w);
});

test("a chart's whole title and every name are on the page, also where the picture has no room for them", () => {
  const title = "A very long title that goes on about revenue by quarter and by country, " .repeat(4).trim();
  const b = parseDoc(chart({ title }))[0], svg = chartPicture(b.text, 700).svg || "";
  assert.ok(svg.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").includes("by country"), "the title is in lines");
  const names = "Town,People\n" + Array.from({ length: 12 }, (_, i) => `A rather long name of a place number ${i},${i + 1}`).join("\n");
  const n = parseDoc(chart({ type: "bar", rows: names }))[0], page = artHtml(n);
  for (let i = 0; i < 12; i++) assert.ok(page.includes(`place number ${i}`), String(i));
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(artHtml(parseDoc(chart({ rows: `A,B\n${"😀".repeat(80)},1` }))[0])), "no emoji is cut in half");
  assert.equal(typeof undrawn(readArt(n)), "string");
});

test("as plain text a chart is its table and a diagram its description and its code", () => {
  const code = "flowchart LR\n  A[Order] --> B{In stock?}\n  B -->|no| C[Wait]", t = plainText("Plan", [...parseDoc(chart()), D(`%% caption: How it moves\n${code}`)]);
  for (const w of ["Revenue", "Q2", "21", "How it moves", "A[Order] --> B{In stock?}", "B -->|no| C[Wait]"]) assert.ok(t.includes(w), t);
});

test("an older copy's suggestion and this one's find each other's blocks", () => {
  const b = parseDoc(chart())[0], old = artAsCode([b])[0];
  const [del] = suggestionsForEdits(`One.\n\n${chart()}`, [{ find: chart(), replace: "" }]);
  const part = del.parts ? del.parts.find((p) => p.kind === "del") : del;
  assert.equal(part.key, blockKey(old), "named as the code block it is there");
  for (const key of [blockKey(old), blockKey(b)]) {
    const d = parseDoc(`One.\n\n${chart()}`);
    acceptInto(d, { ...part, key });
    assert.equal(serializeDoc(d), "One.\n");
  }
  // The same change as an older page applies it: the parts in their old form, on blocks it reads as code.
  const [s] = suggestionsForEdits(chart(), [{ find: "Q2,15,21", replace: "Q2,15,24" }]);
  const there = artAsCode(parseDoc(chart()));
  acceptInto(there, { ...s, parts: s.parts.map(({ swap, swapped, ...p }) => p) });
  assert.equal(serializeDoc(there), chart({ rows: "Quarter,2025,2026\nQ1,12,18\nQ2,15,24" }));
});

test("odd characters don't break a Word file or a page", () => {
  const b = parseDoc(`Half \ud83d an emoji, \uffff and \ufffe.\n[x](#%E0%A4%A)\n`);
  const xml = unzipStored(docx("T", b))["word/document.xml"].toString();
  assert.ok(!/[\ufffe\uffff]/.test(xml) && xml.includes("an emoji"));
  assert.ok(docPage("T", b).includes("an emoji"));
});

test("a link to something called ^1 is a link, not a footnote", () => {
  for (const text of ["^1", "^note", "!x", "[^1]", "a ^1"]) {
    const b = [{ type: "p", indent: 0, attrs: {}, inl: [{ text: "See " }, { text, link: "/a/x" }, { text: "." }] }], got = parseDoc(serializeDoc(b))[0].inl;
    assert.deepEqual(got.map((r) => [r.text, r.link]), [["See ", undefined], [text, "/a/x"], [".", undefined]]);
  }
});

// ---------- in the page

const P = (d) => d.stage.querySelector(".art-panel");
const write = (el, v) => { el.value = v; fire(el, "input"); };

test("page: a table too long for the grid is its CSV in the panel, right with every quoted cell and setting", () => {
  const rows = [["Month", "People"], ...Array.from({ length: 900 }, (_, i) => [`m${i}, 2026`, String(i)])];
  const md = chart({ more: "stack: yes\n", rows: csvOf(rows).join("\n") }), d = openDoc(md);
  d.art.open(d.E.blocks[0].id);
  const ta = [...P(d).querySelectorAll("textarea")].find((t) => t.value.includes("m899"));
  assert.ok(ta, "a text box, not 1,800 of them");
  assert.equal(ta.value, csvOf(rows).join("\n"));
  write(ta, ta.value.replace('"m5, 2026",5', '"m5, 2026",55'));
  assert.equal(d.md(), md.replace('"m5, 2026",5\n', '"m5, 2026",55\n'));
});

const sel = (d, a, f) => getSelection().setBaseAndExtent(a[0], a[1], f[0], f[1]);
test("page: a triple click on the line above a chart, then typing or Delete, leaves the chart", () => {
  const md = `Before.\n\n${chart()}\nAfter.\n`;
  for (const act of ["type", "delete"]) {
    const d = openDoc(md), tx = d.E.els.get(d.E.blocks[0].id).querySelector(".tx");
    sel(d, [tx, 0], [d.E.els.get(d.E.blocks[1].id), 0]);
    if (act === "type") d.input("insertText", "New"); else d.input("deleteContentBackward");
    assert.equal(d.E.blocks.filter((b) => b.type === "chart").length, 1, act);
    assert.ok(!d.md().includes("Before."), act);
    d.E.undo(); assert.equal(d.md(), md);
  }
});

test("page: everything selected and deleted takes a last chart too", () => {
  const d = openDoc(`Before.\n\n${chart()}`), tx = d.E.els.get(d.E.blocks[0].id).querySelector(".tx"), last = d.E.els.get(d.E.blocks[1].id);
  sel(d, [tx, 0], [last, last.childNodes.length]);
  d.input("deleteContentBackward");
  assert.equal(d.md().trim(), "");
});

test("page: words pasted over a picked chart go under it", () => {
  const d = openDoc(`Before.\n\n${chart()}\nAfter.\n`);
  d.E.setSel({ bid: d.E.blocks[1].id, off: 0 });
  fire(d.root, "paste", { clipboardData: { getData: (k) => (k === "text/plain" ? "Pasted words." : ""), files: [] } });
  assert.equal(d.md(), `Before.\n\n${chart()}\nPasted words.\n\nAfter.\n`);
});
