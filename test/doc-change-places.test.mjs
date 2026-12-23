// "What Claude changed" in a doc: the parts it lists for one write (lib/undo-files.mjs placesOf). A line put in next to
// a changed one is said as added and the changed one as changed, each against its own words; a chart says the rows that
// changed by their names, not its whole code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { placesOf } from "../lib/undo-files.mjs";

const doc = (was, now) => ({ "doc/t1.md": { was: Buffer.from(was), now: Buffer.from(now) } });
const brief = (ps) => ps.map((p) => [p.what, p.shown.before, p.shown.after]);

test("a line put in before a changed one: added, and the changed one against its own old words", () => {
  const was = "# Plan\n\nThe launch is in March.\n\nThe end.\n";
  const now = "# Plan\n\nWe hired two people for the shop.\n\nThe launch is in April.\n\nThe end.\n";
  assert.deepEqual(brief(placesOf("doc", doc(was, now))), [
    ["added", null, "We hired two people for the shop."],
    ["changed", "The launch is in March.", "The launch is in April."],
  ]);
});

test("a line put in after a changed one, and one taken out beside a changed one", () => {
  const was = "Intro.\n\nThe budget is 400 a month.\n\nOld note to drop.\n\nThe end.\n";
  const now = "Intro.\n\nThe budget is 450 a month.\n\nA new line about costs in June and July.\n\nThe end.\n";
  assert.deepEqual(brief(placesOf("doc", doc(was, now))), [
    ["changed", "The budget is 400 a month.", "The budget is 450 a month."],
    ["removed", "Old note to drop.", null],
    ["added", null, "A new line about costs in June and July."],
  ]);
});

test("a line rewritten in other words at the same place is still one change", () => {
  const ps = placesOf("doc", doc("Intro.\n\nThe sky is blue.\n\nEnd.\n", "Intro.\n\nPrices go up in May.\n\nEnd.\n"));
  assert.deepEqual(brief(ps), [["changed", "The sky is blue.", "Prices go up in May."]]);
});

test("a chart: the rows that changed, by their names; its whole code stays in before and after for an agent", () => {
  const chart = (q4) => `# Numbers\n\n\`\`\`chart\ntype: bar\ntitle: Revenue\nid: b1\n\nQuarter,2025,2026\nQ1,12,18\nQ4,19,${q4}\n\`\`\`\n`;
  const [p] = placesOf("doc", doc(chart(31), chart(44)));
  assert.equal(p.what, "changed");
  assert.deepEqual([p.shown.before, p.shown.after], ["Q4: 2025 19, 2026 31", "Q4: 2025 19, 2026 44"]);
  assert.match(p.before, /^```chart\n[\s\S]*Q4,19,31\n```$/);
  const [added] = placesOf("doc", doc("# Numbers\n", chart(44)));
  assert.equal(added.what, "added");
  assert.equal(added.shown.after, "type: bar\ntitle: Revenue\nQuarter,2025,2026\nQ1: 2025 12, 2026 18\nQ4: 2025 19, 2026 44");
});

test("a design: a board is named by its title also when only its file changed, and a change of look says what it is on", () => {
  const canvas = JSON.stringify({ boards: { "s13-end-ride.dc.html": { x: 0, y: 0, w: 390, h: 844, title: "13 End ride" } }, pages: [], order: [] });
  const page = (bg) => `<!doctype html><html><body><header style="background:${bg};color:#fff"><h1>End ride</h1></header></body></html>`;
  const [p] = placesOf("design", { "project/s13-end-ride.dc.html": { was: page("#cf222e"), now: page("#eaeef2") } }, canvas);
  assert.equal(p.label, "13 End ride");
  assert.deepEqual(p.look, { before: "background:#cf222e", after: "background:#eaeef2", at: "header" });
  const added = placesOf("design", { "project/canvas.json": { was: JSON.stringify({ boards: {}, pages: [], order: [] }), now: canvas }, "project/s13-end-ride.dc.html": { was: null, now: page("#fff") } });
  assert.equal(added[0].label, "13 End ride", "an added one by the same name");
});
