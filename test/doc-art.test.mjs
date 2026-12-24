// Chart and diagram blocks in docs: their text in the Markdown (also as an older OpenRender reads it), merging, Undo,
// suggestions and comments on them, and editing them in the page (the real editor and panel on the fake DOM).

import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire, tick } from "./doc-dom.mjs";
import { parseDoc, serializeDoc, plainOf, docPage, blockKey } from "../viewer/doc-md.js";
import { readChart, writeChart, readDiagram, setArt, cellNumber, chartNumbers, chartPicture, artAlt, artProblem, diagramError, diagramKind, freshArt, artAsCode, newArtId, EXAMPLES, CHART_KINDS } from "../viewer/doc-art.js";
import { suggestionsForEdits, acceptInto, sgParts, describeSuggestion, anchorSpan, locateSpan, placeOf, EditError, applyEdits } from "../viewer/doc-edits.js";
import { merge3, revert } from "../viewer/doc-merge.js";

const F = "```";
const CHART = `${F}chart\ntype: bar\ntitle: Revenue\nid: ab12\n\nQuarter,2025,2026\nQ1,12,18\nQ2,15,21\n${F}\n`;
const FLOW = `${F}mermaid\n%% id: d7k2\n%% caption: How an order moves\nflowchart LR\n  A[Order] --> B{In stock?}\n${F}\n`;
const DOC = `# Plan\n\nBefore.\n\n${CHART}\nBetween.\n\n${FLOW}\nAfter.\n`;

// ---------- the file

test("a doc with both blocks comes back byte for byte, and blocks know what they are", () => {
  const b = parseDoc(DOC);
  assert.deepEqual(b.map((x) => x.type), ["h1", "p", "chart", "p", "diagram", "p"]);
  assert.equal(serializeDoc(b), DOC);
  assert.equal(serializeDoc(b.map((x) => ({ ...x, raw: null }))), DOC);
});

test("old docs stay as they are: code blocks of other languages, fences with more on their line, unclosed ones", () => {
  for (const md of [`${F}js\nchart()\n${F}\n`,  `${F}\nchart\n${F}\n`]) {
    assert.ok(!parseDoc(md).some((b) => b.type === "chart" || b.type === "diagram"), md);
    assert.equal(serializeDoc(parseDoc(md)), md);
  }
  const cut = (l) => serializeDoc(parseDoc(`${F}${l}\ntype: bar\n`));
  assert.equal(parseDoc(`${F}chart\ntype: bar\n`)[0].type, "code", "a fence nobody closed yet is still being written");
  assert.equal(cut("chart"), cut("js").replace("js", "chart"));
  // More on the fence line (GitHub's way to say something to its own reader) stays there when the block is edited.
  const more = parseDoc(`${F}mermaid title="x"\nflowchart LR\n${F}\n`)[0];
  assert.equal(serializeDoc([{ ...more, text: "graph TD", raw: null }]), `${F}mermaid title="x"\ngraph TD\n${F}\n`);
  // One that was written as code before charts were drawn is kept to the letter until someone edits it.
  const odd = `~~~~mermaid\n\n  graph TD\n  A-->B  \n~~~~\n`;
  assert.equal(serializeDoc(parseDoc(odd)), odd);
});

test("an older OpenRender reads a new block as code: its fence line is one word, and nothing in the block ends the fence", () => {
  const OLD = /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)\s*$/;
  const tricky = { type: "chart", text: writeChart({ type: "pie", title: "A ``` in it", rows: [["```", "n"], ["x", "1"]] }), indent: 0 };
  for (const md of [DOC, serializeDoc([tricky])]) {
    const lines = md.split("\n");
    let open = null, blocks = 0;
    for (const l of lines) {
      const m = OLD.exec(l);
      if (!open) { if (m) { open = m[1]; blocks++; } else assert.ok(!/^ {0,3}```/.test(l), `a fence it can't read: ${l}`); }
      else if (m && !m[2] && m[1][0] === open[0] && m[1].length >= open.length) open = null;
    }
    assert.equal(open, null);
    assert.equal(blocks, md === DOC ? 2 : 1);
  }
  const back = parseDoc(serializeDoc([tricky]));
  assert.deepEqual(readChart(back[0].text).rows, [["```", "n"], ["x", "1"]]);
});

test("a chart's table: CSV with quotes, tabs, a Markdown table, units, and what is no number", () => {
  const rows = (t) => readChart(`type: bar\n\n${t}`).rows;
  assert.deepEqual(rows('a,"b, c"\n"x ""y""",2'), [["a", "b, c"], ['x "y"', "2"]]);
  assert.deepEqual(rows("a\tb\n1\t2"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(rows("| a | b |\n|---|--:|\n| x | 2 |"), [["a", "b"], ["x", "2"]]);
  for (const [s, n, unit] of [["$1,200", 1200, "$"], ["12%", 0.12, "%"], ["1.5M", 1.5e6, ""], ["(3)", -3, ""], ["−4", -4, ""], ["€ 1.234,50", 1234.5, "€"]]) assert.deepEqual(cellNumber(s), { n, unit }, s);
  for (const s of ["", "n/a", "12 apples", "2026-01-02", "1.2.3"]) assert.equal(cellNumber(s), null, s);
  const c = readChart("title: T\nid: zz\n\nM,Cost,Note\nJan,$5,ok\nFeb,$7,late");
  assert.deepEqual(chartNumbers(c).ys.map((s) => [s.name, s.values, s.unit]), [["Cost", [5, 7], "$"]]);
  assert.deepEqual(readChart(writeChart({ ...c, rows: [["", ""], ["", ""]] })).rows, [["", ""], ["", ""]]);
  assert.match(readChart("type: radar\n\na,b\nx,1").problem, /isn't a kind of chart/);
  assert.match(writeChart(readChart("type: radar\n\na,b\nx,1")), /^type: radar\n/);
  assert.match(artProblem({ type: "chart", text: "type: bar\n\na,b\nx,y" }), /values are numbers/);
});

test("every kind draws, at any width, with words escaped and no number left out of the description", () => {
  for (const k of CHART_KINDS) {
    const p = chartPicture(`type: ${k}\ntitle: <b>&"x\n\nq,<i>a,b\n1,2,3\n2,4,-1`, { w: 320 });
    assert.ok(p.h > 150 && p.w === 320, k);
    assert.ok(!/<b>|<i>a|NaN|undefined/.test(p.svg), k);
  }
  const b = parseDoc(CHART)[0];
  assert.equal(artAlt(b), "Column chart: Revenue. 2025 and 2026 by Quarter. Q1: 2025 12 and 2026 18; Q2: 2025 15 and 2026 21.");
  assert.equal(artAlt({ ...b, text: setArt(b, { alt: "Up all year" }) }), `Up all year. ${artAlt(b)}`, "typed words first, then what the numbers are now");
});

test("a diagram's kind, its settings and Mermaid's errors in plain words", () => {
  assert.deepEqual(EXAMPLES.map(([, code]) => diagramKind(code)), ["Flowchart", "Timeline", "Gantt chart", "Sequence diagram", "Mind map", "State diagram"]);
  assert.equal(readDiagram("%% width: 60\n%% a note\nflowchart LR\n A-->B").code, "%% a note\nflowchart LR\n A-->B");
  const code = "%%{init: {}}%%\n%% a note\nflowchart LR\n  A --> B\n  B -->";
  assert.deepEqual(diagramError("Parse error on line 3:\n...B -->", code), { message: "Line 5 doesn't read as part of a flowchart: “B -->”.", line: 5 });
  assert.match(diagramError("No diagram type detected matching given configuration", "hello\nworld").message, /“hello” isn't a kind of diagram/);
});

test("in HTML: a picture with its alt text; hostile words and code stay words", () => {
  const evil = `${F}chart\ntitle: </svg><script>x()</script>\n\na,b\n"<img src=x onerror=y>",1\n${F}\n\n${F}mermaid\nflowchart LR\n  A["</code><script>z()</script>"]\n${F}\n`;
  const html = docPage("T", parseDoc(evil), {});
  assert.ok(!/<script>(x|z)\(\)/.test(html) && !/<img src=x/.test(html));
  assert.match(docPage("T", parseDoc(DOC), {}), /<svg role="img" aria-label="Column chart: Revenue\. /);
  const pictures = new Map([["flowchart LR\n  A[Order] --> B{In stock?}", { svg: "<svg onload='a()'/>", w: 300, h: 80 }]]);
  const drawn = docPage("T", parseDoc(DOC), { art: { pictures } });
  assert.match(drawn, /<img src="data:image\/svg\+xml[^"]+" width="300" height="80" alt="Flowchart: Order; In stock\?">/);
  assert.ok(!/<svg onload/.test(drawn));
});

test("where nothing draws them they are code, and the file doesn't change", () => {
  const b = artAsCode(parseDoc(DOC));
  assert.deepEqual(b.filter((x) => x.type === "code").map((x) => x.lang), ["chart", "mermaid"]);
  assert.equal(serializeDoc(b), DOC);
  assert.equal(serializeDoc(b.map((x) => ({ ...x, raw: null }))), DOC);
});

// ---------- two writers

const ids = (list) => list.map((b, i) => ({ ...b, id: b.id || `n${i}` }));
const swap = (md, ...pairs) => pairs.reduce((s, [a, b]) => { assert.ok(s.includes(a), a); return s.replace(a, b); }, md);

test("both change one chart: cells, settings and rows from both sides; the same cell changed both ways is a conflict", () => {
  const mine = ids(parseDoc(swap(DOC, ["Q1,12,18", "Q1,13,18"], ["title: Revenue", "title: Income"])));
  const m = merge3(parseDoc(DOC), mine, parseDoc(swap(DOC, ["Q2,15,21", "Q2,15,24\nQ3,9,9"], ["type: bar", "type: line"])));
  assert.equal(m.conflicts.length, 0);
  assert.equal(m.blocks[2].id, mine[2].id);
  assert.deepEqual(readChart(m.blocks[2].text).rows, [["Quarter", "2025", "2026"], ["Q1", "13", "18"], ["Q2", "15", "24"], ["Q3", "9", "9"]]);
  assert.deepEqual([readChart(m.blocks[2].text).type, readChart(m.blocks[2].text).title, readChart(m.blocks[2].text).id], ["line", "Income", "ab12"]);
  const c = merge3(parseDoc(DOC), ids(parseDoc(swap(DOC, ["Q1,12", "Q1,13"]))), parseDoc(swap(DOC, ["Q1,12", "Q1,14"])));
  assert.ok(c.conflicts.length);
  assert.ok(["Q1,13", "Q1,14"].every((w) => serializeDoc(c.blocks).includes(w)), "both are kept");
  // A diagram, line by line.
  const d = merge3(parseDoc(DOC), ids(parseDoc(swap(DOC, ["A[Order]", "A[An order]"]))), parseDoc(swap(DOC, ["B{In stock?}", "B{In stock?}\n  B --> C[Send]"], ["How an order moves", "Orders"])));
  assert.equal(d.conflicts.length, 0);
  assert.equal(readDiagram(d.blocks[4].text).code, "flowchart LR\n  A[An order] --> B{In stock?}\n  B --> C[Send]");
  assert.equal(readDiagram(d.blocks[4].text).caption, "Orders");
});

test("Undo of my cell keeps the cell an agent changed since", () => {
  const was = ids(parseDoc(DOC)), did = ids(parseDoc(swap(DOC, ["Q1,12", "Q1,99"]))), now = ids(parseDoc(swap(DOC, ["Q1,12", "Q1,99"], ["Q2,15,21", "Q2,15,40"])));
  assert.equal(serializeDoc(revert(was, did, now).blocks.map((b) => ({ ...b, raw: null }))), swap(DOC, ["Q2,15,21", "Q2,15,40"]));
});

// ---------- suggestions and comments

test("a suggested number: said in words, accepted onto the chart as it is then, its id kept", () => {
  const [s] = suggestionsForEdits(DOC, [{ find: "Q2,15,21", replace: "Q2,15,24" }]);
  assert.equal(describeSuggestion(s), "change the chart “Revenue”: Q2, 2026: 21 is now 24");
  assert.deepEqual(sgParts(s), [["Change the chart Revenue", "Q2, 2026: 21 is now 24"]]);
  // The person has changed another cell, the title and the place since.
  const now = parseDoc(swap(DOC, ["Q1,12,18", "Q1,13,18"], ["title: Revenue", "title: Income"], ["Before.", "Before, and more.\n\nA new line."]));
  acceptInto(now, s);
  const c = readChart(now.find((b) => b.type === "chart").text);
  assert.deepEqual([c.title, c.id, c.rows[1], c.rows[2]], ["Income", "ab12", ["Q1", "13", "18"], ["Q2", "15", "24"]]);
  assert.equal(now.filter((b) => b.type === "chart").length, 1);
  // The same cell changed meanwhile: the person accepted the suggestion, so its number goes in.
  const other = parseDoc(swap(DOC, ["Q2,15,21", "Q2,15,30"]));
  acceptInto(other, s);
  assert.equal(readChart(other[2].text).rows[2][2], "24");
  assert.throws(() => acceptInto(parseDoc("Nothing here.\n"), s), EditError);
});

test("an older page accepts the same suggestion as a block out and a block in", () => {
  const [s] = suggestionsForEdits(DOC, [{ find: "Q2,15,21", replace: "Q2,15,24" }]);
  const old = { ...s, parts: s.parts.map(({ swap, swapped, ...p }) => p) };
  const b = parseDoc(DOC);
  acceptInto(b, old);
  assert.equal(serializeDoc(b), swap(DOC, ["Q2,15,21", "Q2,15,24"]));
});

test("a suggested new chart, one taken out, and a suggestion over a chart and the words beside it", () => {
  const [add] = suggestionsForEdits("One.\n", [{ find: "One.", replace: `One.\n\n${CHART.trim()}` }]);
  const b = parseDoc("One.\n"); acceptInto(b, add);
  assert.deepEqual(b.map((x) => x.type), ["p", "chart"]);
  const [del] = suggestionsForEdits(DOC, [{ find: CHART, replace: "" }]);
  const d = parseDoc(DOC); acceptInto(d, del);
  assert.ok(!d.some((x) => x.type === "chart"));
  const both = suggestionsForEdits(DOC, [{ find: `Q2,15,21\n${F}\n\nBetween.`, replace: `Q2,15,22\n${F}\n\nIn between.` }]);
  const e = parseDoc(DOC); for (const s of both) acceptInto(e, s);
  assert.equal(serializeDoc(e), swap(DOC, ["Q2,15,21", "Q2,15,22"], ["Between.", "In between."]));
});

test("a comment on a chart finds it by its id after edits and moves, and never a copy of it", () => {
  const b = parseDoc(DOC), an = JSON.parse(JSON.stringify(anchorSpan(b, 2, 0, 2, 0)));
  assert.deepEqual(an.art, { type: "chart", id: "ab12" });
  assert.equal(an.quote, "Revenue");
  const moved = parseDoc(`New.\n\n${swap(CHART, ["ab12", "zz99"])}\n${swap(CHART, ["Revenue", "Sales"], ["12,18", "1,2"], ["15,21", "3,4"])}`);
  assert.equal(locateSpan(moved, an).bi, 2);
  assert.equal(locateSpan(parseDoc("Revenue\n"), an), null, "words that happen to read the same are not it");
  // Without ids (written by hand): the one that reads most like it.
  const bare = swap(CHART, ["id: ab12\n", ""]), c = parseDoc(`${bare}\n${swap(bare, ["Revenue", "Costs"], ["12,18", "70,80"])}`), an2 = anchorSpan(c, 1, 0, 1, 0);
  assert.equal(locateSpan([c[1], c[0]], an2).bi, 0);
  assert.equal(placeOf(b, { kind: "text", ...an }), null);
});

// ---------- in the page

const P = (d) => d.stage.querySelector(".art-panel");
const cellIn = (d, r, c) => P(d).querySelector(`.ap-grid input[data-r="${r}"][data-c="${c}"]`);
const write = (el, v) => { el.value = v; fire(el, "input"); };

test("page: the numbers typed in the panel are the chart's, and Cmd+Z takes them back, one step for a pause", () => {
  const d = openDoc(DOC), id = d.E.blocks[2].id;
  d.art.open(id);
  assert.equal(cellIn(d, 1, 1).value, "12");
  write(cellIn(d, 1, 1), "1"); write(cellIn(d, 1, 1), "19");
  write(P(d).querySelector('[data-f="title"]'), "Income ");
  assert.equal(d.md(), swap(DOC, ["Q1,12", "Q1,19"], ["title: Revenue", "title: Income"]));
  assert.equal(d.E.blocks[2].id, id);
  assert.ok(d.D.saves >= 2);
  fire(cellIn(d, 1, 1), "keydown", { key: "z", metaKey: true });
  assert.equal(d.md(), DOC);
  assert.equal(cellIn(d, 1, 1).value, "12", "the panel shows what Undo brought back");
  fire(cellIn(d, 1, 1), "keydown", { key: "z", metaKey: true, shiftKey: true });
  assert.equal(readChart(d.E.blocks[2].text).rows[1][1], "19");
});

test("page: rows and columns added and taken out, a pasted table, another kind", () => {
  const d = openDoc(DOC);
  d.art.open(d.E.blocks[2].id);
  const tool = (t) => fire(P(d).querySelector(`[data-t="${t}"]`), "click");
  cellIn(d, 2, 1).focus(); tool("row+");
  assert.equal(readChart(d.E.blocks[2].text).rows.length, 4);
  cellIn(d, 1, 2).focus(); tool("col-");
  assert.deepEqual(readChart(d.E.blocks[2].text).rows[0], ["Quarter", "2025"]);
  fire(cellIn(d, 3, 0), "paste", { clipboardData: { getData: () => "Q3\t7\t8\nQ4\t9\t10\n" } });
  assert.deepEqual(readChart(d.E.blocks[2].text).rows, [["Quarter", "2025", ""], ["Q1", "12", ""], ["Q2", "15", ""], ["Q3", "7", "8"], ["Q4", "9", "10"]]);
  fire(P(d).querySelector('[data-kind="line"]'), "click");
  assert.match(d.E.blocks[2].text, /^type: line\n/);
  fire(P(d).querySelector(".ap-done"), "click");
  assert.equal(P(d), null);
});

test("page: an agent writes in the chart while its panel is open: both changes are there, and it closes when the chart goes", () => {
  const d = openDoc(DOC);
  d.art.open(d.E.blocks[2].id);
  write(cellIn(d, 1, 1), "13");
  const theirs = parseDoc(swap(DOC, ["Q2,15,21", "Q2,15,24\nQ3,1,2"]));
  d.E.replaceKeepingCaret(merge3(parseDoc(DOC), d.E.blocks, theirs).blocks);
  assert.equal(cellIn(d, 1, 1).value, "13");
  assert.equal(cellIn(d, 2, 2).value, "24");
  assert.equal(cellIn(d, 3, 0).value, "Q3");
  write(cellIn(d, 3, 1), "5");
  assert.equal(d.md(), swap(DOC, ["Q1,12", "Q1,13"], ["Q2,15,21", "Q2,15,24\nQ3,5,2"]));
  // My Undo leaves theirs.
  d.E.undo();
  assert.equal(d.md(), swap(DOC, ["Q2,15,21", "Q2,15,24\nQ3,1,2"]));
  d.E.replaceKeepingCaret(d.E.blocks.filter((b) => b.type !== "chart"));
  assert.equal(P(d), null);
});

test("page: picked with the arrows, Enter edits, a letter does nothing, Backspace twice from the line under it deletes", () => {
  const d = openDoc(DOC);
  d.caret(1, 7); d.key("ArrowRight");
  assert.equal(d.art.picked(), d.E.blocks[2].id);
  assert.ok(d.key("x").defaultPrevented && d.input("insertText", "x").defaultPrevented);
  assert.equal(d.md(), DOC);
  d.key("Enter"); assert.ok(P(d));
  fire(P(d), "keydown", { key: "Escape" }); assert.equal(P(d), null);
  d.key("ArrowDown"); assert.equal(d.E.getSel().a.bid, d.E.blocks[3].id);
  d.caret(3, 0); d.back();
  assert.equal(d.E.blocks.length, 6, "the first Backspace picks it");
  assert.equal(d.art.picked(), d.E.blocks[2].id);
  d.key("Backspace");
  assert.deepEqual(d.E.blocks.map((b) => b.type), ["h1", "p", "p", "diagram", "p"]);
  d.E.undo(); assert.equal(d.md(), DOC);
});

test("page: copied whole, pasted beside itself with an id of its own, and cut and pasted with the same one", () => {
  const d = openDoc(DOC), kept = {}, cd = { setData: (k, v) => { kept[k] = v; }, getData: (k) => kept[k] || "", files: [] };
  const id = () => d.E.blocks.filter((b) => b.type === "chart").map((b) => readChart(b.text).id);
  d.E.setSel({ bid: d.E.blocks[2].id, off: 0 });
  fire(d.root, "copy", { clipboardData: cd });
  assert.equal(kept["text/plain"], CHART.trim());
  assert.match(kept["text/html"], /<table><tr><th>Quarter/);
  d.caret(5, 6); fire(d.root, "paste", { clipboardData: cd });
  assert.equal(id().length, 2); assert.equal(id()[0], "ab12"); assert.match(id()[1], /^[a-z0-9]{6}$/);
  const e = openDoc(DOC);
  e.E.setSel({ bid: e.E.blocks[2].id, off: 0 }); fire(e.root, "cut", { clipboardData: cd });
  e.caret(4, 6); fire(e.root, "paste", { clipboardData: cd });
  assert.deepEqual(e.E.blocks.filter((b) => b.type === "chart").map((b) => readChart(b.text).id), ["ab12"]);
});

test("page: a comment on a chart is posted on the chart, marked there, and follows it through edits", async () => {
  const d = openDoc(DOC), id = d.E.blocks[2].id;
  d.side.startComment(id);
  assert.ok(d.E.els.get(id).querySelector('.art-mark[data-thread="draft"]'));
  const ta = d.margin.querySelector("textarea"); write(ta, "Why so low?");
  fire(ta, "keydown", { key: "Enter" }); await tick(5);
  assert.equal(d.posted.length, 1);
  assert.deepEqual(d.posted[0].anchor.art, { type: "chart", id: "ab12" });
  d.art.open(id); write(P(d).querySelector('[data-f="title"]'), "Income"); write(cellIn(d, 1, 1), "77");
  assert.ok(d.E.els.get(id).querySelector('.art-mark[data-thread="c1"]'), "still marked while it is edited");
  d.E.moveBlock(id, 6);
  assert.ok(d.E.els.get(id).querySelector('.art-mark[data-thread="c1"]'));
});

test("page: a suggested change shows as the chart now and the chart after it; suggesting never changes a chart", () => {
  const d = openDoc(DOC), [s] = suggestionsForEdits(DOC, [{ find: "Q2,15,21", replace: "Q2,15,24" }]);
  d.theirs({ ...s, text: undefined, quote: undefined });
  const ghosts = d.root.querySelectorAll(".ghost");
  assert.equal(ghosts.length, 1);
  assert.ok(ghosts[0].querySelector(".art.chart"));
  assert.ok(d.E.els.get(d.E.blocks[2].id).querySelector(".art-mark.sg-del"));
  const e = openDoc(DOC, { suggest: true });
  e.art.open(e.E.blocks[2].id); assert.equal(P(e), null);
  e.E.setSel({ bid: e.E.blocks[2].id, off: 0 }); e.key("Backspace");
  assert.equal(e.md(), DOC);
  assert.ok(e.said().some((t) => /Switch to Editing/.test(t)));
});

test("page: put in from the menu with its panel open, duplicated, and headings 4 to 6", () => {
  const d = openDoc("Words.\n\n\n");
  d.caret(0, 6); d.bars.run("chart");
  assert.deepEqual(d.E.blocks.map((b) => b.type).slice(0, 2), ["p", "chart"]);
  assert.ok(P(d)); assert.equal(artProblem(d.E.blocks[1]), null);
  d.art.duplicate(d.E.blocks[1].id);
  const two = d.E.blocks.filter((b) => b.type === "chart").map((b) => readChart(b.text).id);
  assert.equal(new Set(two).size, 2);
  d.E.undo(); assert.equal(d.E.blocks.filter((b) => b.type === "chart").length, 1);
  const h = openDoc("Words.\n"); h.caret(0, 2);
  h.key("5", { metaKey: true, altKey: true, code: "Digit5" });
  assert.equal(h.md(), "##### Words.\n");
  h.key("0", { metaKey: true, altKey: true, code: "Digit0" });
  assert.equal(h.md(), "Words.\n");
});

test("an agent's edits: whole blocks and one number, ids kept, two charts told apart", () => {
  const two = `${CHART}\n${swap(CHART, ["ab12", "cd34"], ["Revenue", "Costs"])}`;
  const r = applyEdits(two, [{ find: `id: cd34\n\nQuarter,2025,2026\nQ1,12,18`, replace: `id: cd34\n\nQuarter,2025,2026\nQ1,40,18` }]);
  const md = r.markdown ?? r.md ?? r;
  assert.deepEqual(parseDoc(md).map((b) => [readChart(b.text).id, readChart(b.text).rows[1][1]]), [["ab12", "12"], ["cd34", "40"]]);
  assert.equal(new Set(Array.from({ length: 200 }, newArtId)).size, 200);
  const copy = freshArt(parseDoc(CHART), parseDoc(CHART));
  assert.notEqual(readChart(copy[0].text).id, "ab12");
  assert.ok(blockKey(parseDoc(CHART)[0]) !== blockKey(parseDoc(FLOW)[0]) && plainOf(parseDoc(CHART)[0]).startsWith("Revenue\n"));
});
