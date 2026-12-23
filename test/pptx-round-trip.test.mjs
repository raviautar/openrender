// A colleague's PowerPoint brought in and sent back: what goes back is what was there, not what the import added.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chartPart } from "../lib/pptx-chart-out.mjs";
import { sectionsOut } from "../lib/slides-export.mjs";

test("sections made on import from section slides don't go back to PowerPoint, until someone makes or renames one", () => {
  const made = [{ id: "sec-1", name: "Where we stand" }, { id: "sec-2", name: "The new depot" }];
  const out = [{ section: null }, { section: "sec-1" }, { section: "sec-1" }, { section: "sec-2" }];
  assert.deepEqual(sectionsOut({ sections: made, sectionsMade: made }, out), [], "the file had none");
  assert.deepEqual(sectionsOut({ sections: made.slice(1), sectionsMade: made }, out), [], "one taken away: still none");
  const renamed = [made[0], { id: "sec-2", name: "Depot" }];
  assert.deepEqual(sectionsOut({ sections: renamed, sectionsMade: made }, out), [{ name: "Where we stand", slides: [1, 2] }, { name: "Depot", slides: [3] }]);
  const added = [...made, { id: "sec-x", name: "Extra" }];
  assert.equal(sectionsOut({ sections: added, sectionsMade: made }, [...out, { section: "sec-x" }]).length, 3, "one made here: all go");
  assert.deepEqual(sectionsOut({ sections: made }, out), [{ name: "Where we stand", slides: [1, 2] }, { name: "The new depot", slides: [3] }], "a deck's own sections go as always");
});

test("a line chart's points go to PowerPoint as dots, as the slide shows them, and not on a line of more than 40", () => {
  const spec = (n) => ({ type: "line", labels: Array.from({ length: n }, (_, i) => `W${i + 1}`), series: [{ name: "Minutes", values: Array.from({ length: n }, (_, i) => 20 + (i % 7)) }] });
  const few = chartPart(spec(6), { fontPx: 16, when: new Date(2026, 0, 5) }).xml;
  assert.match(few, /<c:marker><c:symbol val="circle"\/><c:size val="5"\/><c:spPr><a:solidFill>/);
  assert.doesNotMatch(few, /<c:symbol val="none"\/>/);
  const many = chartPart(spec(60), { fontPx: 16, when: new Date(2026, 0, 5) }).xml;
  assert.match(many, /<c:marker><c:symbol val="none"\/><\/c:marker>/);
  const combo = chartPart({ type: "bar", labels: ["Jan", "Feb"], series: [{ name: "Rides", values: [5, 6] }, { name: "Trend", values: [5, 7], line: true }] }, { fontPx: 16, when: new Date(2026, 0, 5) }).xml;
  assert.match(combo, /<c:lineChart>.*<c:symbol val="circle"\/>/s, "a line over bars the same");
});

test("a whole board file an agent writes without the board shim gets it, so it can be edited and goes to PowerPoint as words", async () => {
  const { boardHtml } = await import("../mcp/tools.mjs");
  const plain = '<!doctype html><html><head><meta charset="utf-8"><style>p{color:red}</style></head><body><p>Hi</p></body></html>';
  assert.match(boardHtml(plain, 400, 300), /<head><script src="\.\/support\.js"><\/script><meta charset="utf-8">/);
  assert.match(boardHtml("<!doctype html><html><body><p>Hi</p></body></html>", 400, 300), /<html><head><script src="\.\/support\.js"><\/script><\/head><body>/);
  const own = '<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc>Hi</x-dc></body></html>';
  assert.equal(boardHtml(own, 400, 300), own, "one that has it is kept as it is");
});
