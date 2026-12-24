// Ask agent in a doc: the selection goes to the chat whole, not cut at 80 characters.
import { test } from "node:test";
import assert from "node:assert/strict";
import { askText, ASK_MAX } from "../viewer/doc-ask.js";

test("Ask agent: nothing selected, a few words, a tab", () => {
  assert.equal(askText(""), "About this doc: ");
  assert.equal(askText("", "Budget"), "About this doc, tab “Budget”: ");
  assert.equal(askText("the harbour"), "About “the harbour”: ");
  assert.equal(askText("the harbour", "Plan"), "About “the harbour”, tab “Plan”: ");
});

test("Ask agent: a long selection, lines, a list and a table go along whole as a quote", () => {
  const long = "We open the second shop on the harbour in March, with the same menu and two new breads that sell out by ten.";
  assert.ok(long.length > 80);
  assert.equal(askText(long), `About these words in the doc:\n> ${long}\n\n`);
  const md = "Intro line\n\n- Hire two bakers\n- Order the oven\n\n| Week | Task |\n| --- | --- |\n| 1 | Paint |";
  assert.equal(askText(md), "About these words in the doc:\n> Intro line\n>\n> - Hire two bakers\n> - Order the oven\n>\n> | Week | Task |\n> | --- | --- |\n> | 1 | Paint |\n\n");
});

test("Ask agent: past the limit it stops at a word and says how much more there was", () => {
  const words = Array.from({ length: 1200 }, (_, i) => `word${i}`).join(" ");
  const t = askText(words);
  const quoted = t.split("\n")[1].slice(2);
  assert.ok(quoted.length <= ASK_MAX && words.startsWith(quoted) && /word\d+$/.test(quoted));
  assert.match(t, new RegExp(`… \\(${(words.length - quoted.length).toLocaleString("en")} more characters\\)`));
  assert.ok(t.length < 20000, "under the chat's own limit");
});
