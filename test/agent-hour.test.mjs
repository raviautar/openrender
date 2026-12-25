// What an agent ran into in an hour of real jobs over MCP (a deck from a doc, a sheet with a chart and a dashboard, a design
// from a design system changed after comments), each put right where it happened.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { people } from "./over-cases.mjs";

let S, P;
before(async () => { S = await startServer({ watch: false, browser: null }); P = people(S); });
after(async () => { await S.stop(); });

test("a deck the agent just made from a doc is its own: one batch rewrites its slides without reading them first", async () => {
  const { me } = P, A = P.agent(), doc = await me.make("doc", "Shop plan");
  await me.doc(doc, "# Shop plan\n\n## Why\n\nThe queue is long.\n\n## Where\n\nFerry Street.\n\n## When\n\nJune.\n");
  const made = JSON.parse(await A.run("turn_into", { id: doc, to: "slides" })), deck = (await me.call("GET", `${me.at(made.id)}/deck`)).deck;
  assert.ok(deck.slides.length >= 3);
  const ops = deck.slides.slice(1).map((s, i) => ({ op: "slide.html", slide: s.id, html: `<h2 class="t-h2">Part ${i + 1}</h2>` }));
  const r = await A.run("deck_ops", { id: made.id, ops });
  assert.match(r, /"done": ?\d+/, r);
  // Another agent didn't make it, so it is still asked to read first.
  const B = P.agent({ name: "Other" });
  await assert.rejects(B.run("deck_ops", { id: made.id, ops: [{ op: "slide.html", slide: deck.slides[1].id, html: "<p>x</p>" }] }), /hasn't read it/);
});

test("a chart over hundreds of rows of a few labels says how to sum them, and group does", async () => {
  const { me } = P, A = P.agent(), id = await me.make("sheet", "Sales");
  const items = ["Bread", "Rye", "Buns", "Coffee"], rows = [["Date", "Item", "Revenue"], ...Array.from({ length: 120 }, (_, i) => [`2026-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, items[i % 4], 10 + i])];
  await A.run("set_cells", { id, at: "A1", values: rows });
  const each = await A.run("edit_sheet", { id, ops: [{ op: "chart.add", type: "column", range: "B1:C121", at: "E2" }] });
  assert.match(each, /over 120 labels[^"]*the labels repeat \(4 different\): group: \\?"label\\?" draws one bar each, summed/, each);
  const summed = await A.run("edit_sheet", { id, ops: [{ op: "chart.add", type: "column", range: "B1:C121", at: "E20", group: "label" }] });
  assert.match(summed, /over 4 labels \(Bread … Coffee\)/, summed);
  assert.doesNotMatch(summed, /repeat/);
  const days = await A.run("edit_sheet", { id, ops: [{ op: "chart.add", type: "line", range: "A1:A121,C1:C121", at: "E40" }] });
  assert.match(days, /one a day: group: \\?"month\\?" sums them by month/, days);
  // A few rows, or labels that don't repeat, say nothing more.
  const few = await A.run("edit_sheet", { id, ops: [{ op: "chart.add", type: "column", range: "B1:C9", at: "E60" }] });
  assert.doesNotMatch(few, /group/);
  const tools = (await import("../mcp/tools.mjs")).makeTools({ client: {}, link: (p) => p, agent: () => "x" }).list;
  assert.match(tools.find((t) => t.name === "edit_sheet").description, /chart\.add \{[^}]*group\??: label\|month/);
});

test("list_comments with nothing open says what there is, after the agent's own message too", async () => {
  const { me } = P, A = P.agent(), id = await me.make("doc", "Notes");
  assert.match(await A.run("list_comments", { id }), /^\[\]\nNo comments or chat messages on it yet\.$/);
  await A.run("add_comment", { id, text: "Is this the right title?" });
  assert.match(await A.run("list_comments", { id }), /^\[\]\nNothing open on it: 1 answered \(yours was the last word\)\. status "all" shows them\.$/);
  const all = await A.run("list_comments", { id, status: "all" });
  assert.match(all, /Is this the right title\?/);
  assert.doesNotMatch(all, /Nothing open/);
});

test("get_design_system names its type styles as the classes they are, and its families as variables", async () => {
  const { me } = P, A = P.agent(), id = await me.make("design-system", "Brand");
  await me.ds(id, { "tokens.json": JSON.stringify({ type: { families: { sans: "system-ui, sans-serif" }, groups: [{ name: "Text", family: "sans", styles: [{ name: "display", fontSize: 48 }, { name: "body", fontSize: 16 }] }] } }) });
  assert.match(await A.run("get_design_system", { id }), /Type: 2 styles in 1 group, classes \.display, \.body; families var\(--font-sans\);/);
});
