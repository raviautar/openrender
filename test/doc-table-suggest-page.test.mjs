// A suggestion on a table shows where it is (viewer/doc-side.js, doc-editor.js): a cell's words struck and put in in
// that cell, a row struck, a row put in under the one it follows, a column struck; the doc itself unchanged.
// Made-up numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestionsForEdits } from "../viewer/doc-edits.js";
import { openDoc, tick } from "./doc-dom.mjs";
import { parseDoc } from "../viewer/doc-md.js";

const TABLE = "| Quarter | Sales | Cost |\n| --- | --- | --- |\n| Q1 | 21 | 10 |\n| Q2 | 30 | 12 |\n| Q3 | 28 | 11 |";
const MD = `## Numbers\n\nThe year so far.\n\n${TABLE}\n\nMore below.\n`;
const swap = (from, to) => [{ find: from, replace: to }];

test("the page shows each where it is: the cell's words, a row struck, a row put in", async () => {
  const d = openDoc(MD);
  const sgs = [...suggestionsForEdits(MD, swap("| Q1 | 21 | 10 |", "| Q1 | 24 | 10 |")), ...suggestionsForEdits(MD, swap("| Q2 | 30 | 12 |\n", "")), ...suggestionsForEdits(MD, swap("| Q3 | 28 | 11 |", "| Q3 | 28 | 11 |\n| Q4 | 33 | 14 |"))];
  d.S.items.push(...sgs.map((s, k) => ({ id: `s${k + 1}`, tab: "t1", ...s, author: { name: "Claude", kind: "agent" }, at: new Date().toISOString(), replies: [] })));
  d.side.refresh();
  await tick(20);
  const t = d.E.root.querySelector(".blk table");
  assert.equal(t.querySelector('.cell[data-r="1"][data-c="1"] .dm.sg-del').textContent, "21");
  assert.equal(t.querySelector('.cell[data-r="1"][data-c="1"] ins.sg').textContent, "24");
  assert.ok(t.querySelector('tr.dm.sg-del[data-sg="s2"]'), "Q2's row struck");
  const added = t.querySelector('tr.sg-rowin[data-sg="s3"]');
  assert.equal(added.textContent, "Q433" + "14");
  assert.equal(added.previousElementSibling.querySelector(".cell").textContent, "Q3", "under Q3");
  assert.equal(d.md(), MD, "the doc itself is as it was");
});

test("a figure or a row he changed since: the card says what is there now, and the cell shows hers beside his", async () => {
  const sgs = [...suggestionsForEdits(MD, swap("| Q1 | 21 | 10 |", "| Q1 | 24 | 10 |")), ...suggestionsForEdits(MD, swap("| Q2 | 30 | 12 |\n", "")), ...suggestionsForEdits(MD, swap("| Q3 | 28 | 11 |", "| Q3 | 28 | 19 |"))];
  const d = openDoc(MD.replace("| Q1 | 21 |", "| Q1 | 121 |").replace("| Q2 | 30 |", "| Q2 | 31 |").replace("| Q3 | 28 | 11 |", "| Q3 | 28 | |"));
  d.S.items.push(...sgs.map((s, k) => ({ id: `s${k + 1}`, tab: "t1", ...s, author: { name: "Claude", kind: "agent" }, at: new Date().toISOString(), replies: [] })));
  d.side.refresh();
  await tick(20);
  const note = (id) => [...document.querySelectorAll(".mcard.sg")].map((c) => c.querySelector(".mc-note")?.textContent || "").find((t) => t.includes(id)) || "";
  assert.match(note("“121”"), /It says “121” here now.*Accept puts it in over them\. Accept all leaves it/);
  assert.match(note("Q2"), /It says “Q2 · 31 · 12” here now.*Accept takes it out even so/);
  assert.match(note("empty"), /It is empty here now.*Accept all leaves it/);
  const cell = d.E.root.querySelector('.blk table .cell[data-r="1"][data-c="1"]');
  assert.deepEqual([cell.querySelector(".dm.sg-del").textContent, cell.querySelector("ins.sg").textContent], ["121", "24"]);
  assert.equal(parseDoc(d.md()).find((b) => b.type === "table").rows[1][1][0].text, "121", "the doc itself is as it was");
});
