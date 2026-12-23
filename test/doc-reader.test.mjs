// A doc without a screen or a mouse: what a screen reader is given and told (ax.mjs), and where the keys go.

import { test } from "node:test";
import assert from "node:assert/strict";
import { openPage, $, key, focused, heard, until } from "./doc-page.mjs";
import { openDoc, fire, tick, document } from "./doc-dom.mjs";
import { tree, stops, nameOf } from "./ax.mjs";
import { docPage, parseDoc } from "../viewer/doc-md.js";
import { chartPicture } from "../viewer/doc-art.js";

const CHART = "```chart\ntype: column\ntitle: Revenue\n\nMonth,2026\nJan,10\nFeb,\nMar,30\n```";
const press = (d, k, o = {}) => fire(d.root, "keydown", { key: k, code: "", ...o });
const el = (d, i) => d.E.els.get(d.E.blocks[i].id);
const menuRow = (re) => document.querySelectorAll(".menu button").find((b) => re.test(b.textContent));

// ---------- charts, diagrams and pictures

test("the arrows coming to a chart or a picture say what it is and what Return does; F6 there opens its own menu", async () => {
  const d = openDoc(`Words\n\n${CHART}\n\n![](assets/a.png)\n\nEnd\n`);
  d.caret(0, 5);
  let said = await heard(() => press(d, "ArrowRight"));
  assert.equal(said.length, 1, "once");
  assert.match(said[0], /^Bar chart.*: Revenue\. .*Return to change it\.$/);
  press(d, "F6");
  assert.ok(menuRow(/Edit data|Edit|Change/), "the chart's menu, not the bar over picked words");
  assert.ok(d.bars.bar.hidden);
  key("Escape"); await tick(10);
  said = await heard(() => press(d, "ArrowRight"));
  assert.deepEqual(said, ["Picture without a description. Return to describe it."]);
  press(d, "Enter");
  assert.equal(focused(), "Description");
  document.activeElement.value = "A red door"; fire(document.activeElement.closest("form"), "submit");
  assert.match(d.md(), /!\[A red door\]/);
  assert.ok(document.activeElement === d.root, "back in the text");
});

test("a chart's numbers are a table one key away: while suggesting, and in a doc you can only read", async () => {
  const d = openDoc(`Words\n\n${CHART}\n`, { suggest: true });
  d.caret(0, 5);
  const said = await heard(() => press(d, "ArrowRight"));
  assert.match(said[0], /Return for its numbers\.$/);
  press(d, "Enter");
  const box = $("dialog.art-numbers");
  assert.equal(nameOf(box).replace(/\s+/g, " "), "Revenue: the numbers");
  const t = tree(box);
  for (const line of ["columnheader 'Month'", "columnheader '2026'", "rowheader 'Jan'", "cell '10'"]) assert.ok(t.some((x) => x.trim().startsWith(line)), `${line} in\n${t.join("\n")}`);
  box.querySelector(".sh-close").click();
  assert.ok(!$("dialog"));
  assert.equal(d.art.picked(), d.E.blocks[1].id, "the chart is picked again");

  d.E.readOnly = true;
  const b = el(d, 1).querySelector('[data-x="numbers"]');
  assert.ok(stops(d.root).includes("button 'Numbers' [TAB]"));
  b.focus(); b.click();
  $("dialog.art-numbers .sh-close").click();
  assert.equal(focused(), "Numbers");
});

// ---------- tables

test("a cell is called by its column and its row, and says that it is empty", () => {
  const d = openDoc("| City | Sales |\n| --- | --- |\n| North | 12 |\n| South |  |\n");
  const names = () => el(d, 0).querySelectorAll(".cell").map((c) => nameOf(c));
  assert.deepEqual(names(), ["Name of column 1", "Name of column 2", "City, row 1", "Sales, North", "City, row 2", "Sales, South, empty"]);
  d.E.updateBlock(d.E.blocks[0].id, (b) => { b.header = false; });
  assert.equal(names()[3], "Row 2, column 2");
});

test("rows and columns: said, the caret ends in one, and F4 or ⌥⌘Y does the last one again as a step of its own", async () => {
  const d = openDoc("| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n"), b = d.E.blocks[0], cell = () => d.E.getSel().a.cell;
  d.E.caret(b.id, 0, [1, 0]);
  press(d, "F4");
  assert.deepEqual(d.said(), ["Add or delete a row or a column first, then this does it again"]);
  press(d, "F6");
  assert.deepEqual(await heard(() => menuRow(/Add row/).click()), ["Row added, 4 rows"]);
  assert.deepEqual(cell(), [2, 0]);
  press(d, "F4");
  assert.deepEqual([b.rows.length, cell()], [5, [3, 0]]);
  press(d, "Y", { code: "KeyY", metaKey: true, altKey: true });
  assert.equal(d.E.blocks[0].rows.length, 6);
  d.E.undo();
  assert.equal(d.E.blocks[0].rows.length, 5, "one Undo for each");

  // Deleting the last row or column leaves the caret in the one before it.
  const id = d.E.blocks[0].id;
  d.E.caret(id, 0, [4, 1]);
  assert.deepEqual(await heard(() => d.E.tableAct(id, "rowDel", [4, 1])), ["Row deleted, 4 rows"]);
  assert.deepEqual(cell(), [3, 1]);
  d.E.tableAct(id, "colDel", [3, 1]);
  assert.deepEqual(cell(), [3, 0]);
  d.E.tableAct(id, "colDel", [3, 0]);
  assert.deepEqual(d.said(), ["A table keeps one column"]);
});

// ---------- tabs and the outline

const TABS = { md: { t1: "# Intro\n\nWords\n\n## Numbers\n\nMore\n", t2: "# Second\n\nx\n" }, names: { t1: "One", t2: "Two" } };
const openList = () => { $("#doc-outline-btn").focus(); $("#doc-outline-btn").click(); };

test("tabs are tabs: one stop, arrows, Home and End; Return opens one, and the typing goes there", async () => {
  const p = await openPage(TABS);
  assert.equal(nameOf($("#doc-outline-btn")), "Tabs and outline, One");
  openList();
  const card = $(".outline-card");
  assert.equal(nameOf(card), "Tabs and outline");
  assert.deepEqual(tree(card.querySelector('[role="tablist"]')).filter((l) => /tab /.test(l)).map((l) => l.trim()), ["tab 'One' [selected=true, TAB]", "tab 'Two' [selected=false, tab=-1]"]);
  assert.equal(focused(), "One");
  key("ArrowDown"); assert.equal(focused(), "Two");
  key("ArrowDown"); assert.equal(focused(), "One");
  key("End"); assert.equal(focused(), "Two");
  assert.deepEqual(await heard(() => document.activeElement.click()), ["Tab Two"]);
  assert.equal(p.currentTab(), "t2");
  assert.ok(document.activeElement === p.E.root);
  assert.equal(nameOf($("#doc-outline-btn")), "Tabs and outline, Two");
});

test("the headings of the open tab are a list of their own, and Return puts the caret and the typing there", async () => {
  const p = await openPage(TABS);
  openList();
  const list = $(".outline-card ul");
  assert.equal(nameOf(list), "Headings in One");
  assert.deepEqual(list.querySelectorAll("button").map((b) => nameOf(b)), ["Intro, level 1", "Numbers, level 2"]);
  key("Tab"); assert.equal(focused(), "Intro, level 1");
  key("ArrowDown"); document.activeElement.click(); await tick(20);
  assert.ok(document.activeElement === p.E.root);
  assert.equal(p.E.getSel().a.bid, p.E.blocks.find((b) => b.type === "h2").id);
});

test("F2 names a tab, Shift+F10 opens its menu, and the focus stays on that tab through all of it", async () => {
  const p = await openPage(TABS);
  openList(); key("End"); key("F2");
  assert.equal(focused(), "Name of the tab");
  // Someone else writes meanwhile: the name being typed is left alone.
  document.activeElement.value = "Sec";
  p.S.md.t1 += "\nEnd\n";
  await p.onChange("doc/t1.md", { hash: "other" }); await tick(400);
  assert.equal(document.activeElement.value, "Sec");
  key("Enter"); await until(() => focused() === "Sec", "the focus back on the tab");
  key("F10", { shiftKey: true });
  assert.ok(menuRow(/Rename/) && menuRow(/Delete/) && menuRow(/Show headings/));
  key("Escape"); assert.equal(focused(), "Sec");
  key("Escape"); assert.equal(document.activeElement.id, "doc-outline-btn", "Escape closes the card, back on its button");
});

test("the outline kept on the page is drawn again by someone else's change without the focus falling out of it", async () => {
  const p = await openPage(TABS);
  p.setOutlineShown(true);
  $('.doc-outline-pinned .ol-h[data-slug="numbers"]').focus();
  p.S.md.t1 = p.S.md.t1.replace("More", "More and\n\n## Last");
  await p.onChange("doc/t1.md", { hash: "other" });
  await until(() => $('.doc-outline-pinned .ol-h[data-slug="last"]'), "the new heading");
  assert.equal(focused(), "Numbers, level 2");
});

// ---------- comments and suggestions

const CLAUDE = { name: "Claude", kind: "agent" };
const OLD = { id: "s1", tab: "t1", kind: "text", before: "with ", quote: "old words", after: " here", text: "new words", author: CLAUDE, replies: [] };
const COMMENTED = { md: { t1: "Intro with old words here\n\nMore\n\nEnd\n" }, comments: [{ id: "c1", quote: "More", text: "More what?" }], suggestions: [OLD] };
const caretIn = (p, i, off) => { p.E.root.focus(); p.E.caret(p.E.blocks[i].id, off); };

test("the caret coming into a comment or a suggestion says so in one line, once", async () => {
  const p = await openPage(COMMENTED);
  assert.deepEqual(await heard(() => caretIn(p, 1, 2)), ["Comment by Ana: More what?"]);
  assert.deepEqual(await heard(() => caretIn(p, 1, 3), { ms: 350 }), [], "not again in the same one");
  assert.deepEqual(await heard(() => caretIn(p, 0, 13)), ["Claude suggests: delete “old words”, add “new words”"]);
  const t = tree(p.E.root).join("\n");
  assert.match(t, /mark\b/); assert.match(t, /deletion/); assert.match(t, /insertion/);
});

test("⌥⌘M in commented words goes to the comment, Escape comes back; nothing is left without the focus", async () => {
  const p = await openPage(COMMENTED);
  caretIn(p, 1, 2);
  fire(p.E.root, "keydown", { key: "µ", code: "KeyM", metaKey: true, altKey: true });
  assert.equal(focused(), "Reply");
  assert.equal(nameOf(document.activeElement.closest(".mcard")), "Comment by Ana on “More”");
  key("Escape");
  assert.ok(document.activeElement === p.E.root);
  assert.equal(p.E.getSel().a.bid, p.E.blocks[1].id);

  // A suggestion accepted from its card: on to the next one, or back to the text.
  caretIn(p, 0, 13);
  fire(p.E.root, "keydown", { key: "µ", code: "KeyM", metaKey: true, altKey: true });
  assert.match(focused(), /^Claude suggests: delete/);
  const ok = $(".mc-accept"); ok.focus();
  assert.deepEqual(await heard(() => ok.click()), ["Accepted"]);
  assert.ok(document.activeElement === p.E.root);
});

test("the comments panel: Return on a comment goes to its reply box, Escape closes the panel and gives the focus back", async () => {
  await openPage(COMMENTED);
  const b = $("#comments-btn"); b.focus(); b.click();
  const it = $(".dp-item"); it.focus();
  key("Enter"); await tick(10);
  assert.equal(focused(), "Reply");
  it.isConnected ? it.focus() : $(".dp-item").focus();
  key("Escape");
  assert.ok(!$(".doc-panel"));
  assert.ok(document.activeElement === b);
});

test("⇧⌥⌘M hides the comments and their marks and says so; it is kept, and shows them again", async () => {
  const p = await openPage(COMMENTED), hide = () => fire(p.E.root, "keydown", { key: "Â", code: "KeyM", metaKey: true, altKey: true, shiftKey: true });
  const marks = () => p.E.root.querySelectorAll(".dm.cm").length;
  assert.equal(marks(), 1);
  assert.deepEqual(await heard(hide), ["Comments hidden"]);
  assert.deepEqual([marks(), $(".doc-margin").hidden, localStorage.getItem("oa-doc-hide-margin")], [0, true, "1"]);
  assert.deepEqual(await heard(hide), ["Comments shown"]);
  assert.equal(marks(), 1);
});

// ---------- round the page

test("F6 goes round the parts of the page, Shift+F6 the other way, from the title and a comment being written too", async () => {
  const p = await openPage(COMMENTED);
  const where = () => document.activeElement === p.E.root ? "text" : document.activeElement.closest(".topbar, .subbar, .doc-margin, .doc-panel, .doc-dock, .doc-outline-pinned")?.className.split(" ")[0];
  p.setOutlineShown(true);
  caretIn(p, 2, 1);
  assert.match(p.E.root.getAttribute("aria-description"), /F6 leaves the text/);
  const go = [];
  for (let i = 0; i < 7; i++) { key("F6"); go.push(where()); }
  assert.deepEqual(go, ["doc-margin", "doc-dock", "topbar", "subbar", "doc-outline-pinned", "text", "doc-margin"]);
  key("F6", { shiftKey: true }); assert.equal(where(), "text");
  assert.deepEqual([p.E.getSel().a.bid, p.E.getSel().a.off], [p.E.blocks[2].id, 1], "the caret where it was");
  key("F6", { shiftKey: true }); assert.equal(where(), "doc-outline-pinned");
  $(".doc-title").focus(); key("F6"); assert.equal(where(), "doc-margin");
});

test("in a table F6 opens its menu, and pressed again there goes on", async () => {
  const p = await openPage({ md: { t1: "| a | b |\n| --- | --- |\n| 1 | 2 |\n" } });
  p.E.root.focus(); p.E.caret(p.E.blocks[0].id, 1, [1, 1]);
  key("F6"); assert.ok(menuRow(/Add row/));
  key("F6"); assert.ok(!$(".menu"));
  assert.ok(document.activeElement.closest(".doc-dock"));
});

test("a doc you can only read is no box to write in, and its sections and toggles open by key", async () => {
  const p = await openPage({ md: { t1: "# One\n\n- [ ] task\n\n<details><summary>More</summary>\n\nInside\n\n</details>\n" }, readOnly: true });
  const root = p.E.root;
  assert.deepEqual([root.getAttribute("role"), root.getAttribute("aria-multiline"), root.getAttribute("tabindex")], ["document", null, "0"]);
  assert.equal($(".doc-title").getAttribute("contenteditable"), "false");
  const fold = root.querySelector(".hfold");
  fold.focus(); key("Enter");
  assert.equal(root.querySelector(".hfold").getAttribute("aria-expanded"), "false");
  assert.ok(document.activeElement === root.querySelector(".hfold"), "the focus stays on it");
  key(" ");
  assert.equal(root.querySelector(".hfold").getAttribute("aria-expanded"), "true");
});

// ---------- what leaves the page

test("an exported doc: a chart's numbers stand under it as a table, lists nest, notes lead back, and no language is claimed", () => {
  const holder = document.createElement("div");
  const page = docPage("Plan", parseDoc(`[[toc]]\n\n# One\n\n- a\n  - b\n- c\n\n- [x] done\n\n> [!TIP]\n> Try it\n\nText[^a]\n\n${CHART}\n\n[^a]: Note\n`));
  assert.match(page, /<html>/);
  holder.innerHTML = page.slice(page.indexOf("<body"));
  const t = tree(holder).map((l) => l.trim());
  for (const want of ["navigation 'Contents'", "note 'Tip'", "checkbox 'To-do' [checked, disabled]", "link 'Footnote 1' [TAB]", "link 'Back to the text' [TAB]", "rowheader 'Jan'"]) assert.ok(t.includes(want), `${want} in\n${t.join("\n")}`);
  assert.equal(holder.querySelector("details.nums summary").textContent, "The numbers of “Revenue”");
  assert.deepEqual([...holder.querySelectorAll("ul").find((u) => !u.closest("nav")).children].map((x) => x.tagName), ["LI", "LI"]);
  assert.ok(t.some((l) => /^img 'Bar chart.*Highest|^img 'Bar chart.*Jan: 10/.test(l)));
});

test("the lines of a chart in a doc differ in their dashes too, in the picture and in its key", () => {
  const { svg } = chartPicture("type: line\n\nQ,A,B,C\n1,1,2,3\n2,2,3,4");
  assert.equal(new Set([...svg.matchAll(/stroke-dasharray="([^"]+)"/g)].map((m) => m[1])).size, 2);
  assert.equal([...svg.matchAll(/stroke-dasharray/g)].length, 4);
});

// ---------- the small things

test("the title is called by its words, and Title only while it is empty", async () => {
  await openPage();
  const t = $(".doc-title");
  assert.deepEqual([nameOf(t), t.getAttribute("aria-description")], ["Plan", "The doc’s title"]);
  t.textContent = ""; fire(t, "input");
  assert.equal(nameOf(t), "Title");
});

test("to-dos, toggles, callouts, placeholders and footnotes say what they are", () => {
  const d = openDoc("- [ ] Buy milk\n\n> [!WARNING]\n> Mind the gap\n\n[[pending: Risks and owners]]\n\nText[^a]\n\n[^a]: Note\n");
  const t = tree(d.root).map((l) => l.trim());
  assert.ok(t.some((l) => l.startsWith("checkbox 'Buy milk' [checked=false")), t.join("\n"));
  assert.ok(t.includes("note 'Warning'"), t.join("\n"));
  assert.ok(t.some((l) => /Still to come: Risks and owners\. Remove this placeholder/.test(l)), t.join("\n"));
  assert.equal(d.root.querySelector(".fnref").textContent, "Footnote 1");
});

test("⌥↵ opens the date or the dropdown the caret is next to, with the keys in it", () => {
  const d = openDoc("Due @2026-03-04 [[select: *Open | Done]]\n");
  d.E.caret(d.E.blocks[0].id, 5);
  press(d, "Enter", { altKey: true });
  assert.equal(focused(), "Date");
  key("Escape");
  assert.ok(document.activeElement === d.root);
  d.E.caret(d.E.blocks[0].id, 7);
  press(d, "Enter", { altKey: true });
  assert.ok(document.activeElement.closest(".menu") && menuRow(/Done/));
  key("Escape");
});

test("what a key did is said in a word or two", async () => {
  const d = openDoc("# One\n\na\n\nb\n\n- [ ] task\n");
  const says = async (fn, want) => assert.deepEqual(await heard(fn), [want]);
  d.caret(0, 1);
  await says(() => press(d, "Enter", { metaKey: true, altKey: true }), "Folded, 3 parts hidden");
  await says(() => press(d, "Enter", { metaKey: true, altKey: true }), "Unfolded");
  d.caret(3, 1);
  await says(() => press(d, "Enter", { metaKey: true }), "Done");
  await says(() => press(d, "z", { metaKey: true }), "Undone");
  d.caret(1, 1);
  await says(() => press(d, "2", { code: "Digit2", metaKey: true, altKey: true }), "Heading 2");
});

test("Saved is said after a save that failed, and only then; a person's change elsewhere is said once for a run", async () => {
  const p = await openPage({ md: { t1: "Words\n" } });
  const type = () => p.E.updateBlock(p.E.blocks[0].id, (b) => { b.inl[0].text += "x"; });
  const saved = () => until(() => !p.unsaved(), "the save");
  assert.ok(!(await heard(async () => { type(); await saved(); }, { ms: 200 })).includes("Saved"));
  p.S.fail = 507;
  assert.match((await heard(async () => { type(); await until(() => $(".doc-saved").textContent === "Not saved", "the miss"); })).join(), /^Not saved/);
  p.S.fail = 0;
  assert.deepEqual(await heard(async () => { type(); await saved(); }), ["Saved"]);

  const other = async (by) => { p.S.md.t1 += "\nMore\n"; await p.onChange("doc/t1.md", { hash: `h${p.S.md.t1.length}`, by }); };
  assert.deepEqual(await heard(() => other("agent"), { ms: 200 }), [], "an agent's is said by agent-live.js");
  assert.deepEqual(await heard(() => other("person")), ["Changed by someone else"]);
  assert.deepEqual(await heard(() => other("person"), { ms: 200 }), []);
});

test("an earlier version says what was added and what was removed", async () => {
  const p = await openPage();
  const get = globalThis.fetch;
  globalThis.fetch = async (u, o) => (/versions\/v1/.test(u) ? { ok: true, status: 200, json: async () => ({ tabs: [{ id: "t1", title: "One" }], md: { t1: "New\n" }, previous: { md: { t1: "Old\n" } } }) } : /versions$/.test(u) ? { ok: true, status: 200, json: async () => [{ id: "v1", at: new Date().toISOString(), author: CLAUDE }] } : get(u, o));
  await p.openHistory();
  assert.match((await heard(() => $(".dp-item.ver").click())).join(), /1 added, 1 removed since the version before/);
  assert.match($(".doc-version").textContent, /Added: New/);
  assert.match($(".doc-version").textContent, /Removed: Old/);
});
