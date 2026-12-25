// A colleague's PowerPoint brought in and sent back: what goes back is what was there, not what the import added.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chartPart } from "../lib/pptx-chart-out.mjs";
import { sectionsOut } from "../lib/slides-export.mjs";
import { PALETTE } from "../viewer/chart-draw.js";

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

test("a slide's title for PowerPoint is its top heading, else its top words in a title style; its body only when there is one", async () => {
  const { placesOf } = await import("../lib/pptx.mjs");
  const t = (text, more) => ({ kind: "text", x: 100, w: 800, h: 80, paras: [{ runs: [{ text }] }], ...more });
  const h2 = t("The year in numbers", { y: 80, style: "t-h2", head: 2 }), big = t("€412k", { y: 300, style: "t-display" }), note = t("sales, up 31%", { y: 400, style: "t-body" });
  assert.equal(placesOf([big, h2, note]).title, h2, "a heading before a big number in the display style");
  assert.equal(placesOf([big, h2, note]).body, note);
  assert.equal(placesOf([big, h2, note, t("loaves a week", { y: 400, x: 900, style: "t-body" })]).body, null, "two bodies: neither");
  const display = t("Crumb & Co", { y: 100, style: "t-display" });
  assert.equal(placesOf([t("Eyebrow", { y: 40, style: "t-eyebrow" }), display]).title, display, "no heading: the title style");
  assert.deepEqual(placesOf([t("just words", { y: 40 })]), { title: null, body: null });
  assert.equal(placesOf([t("in the master", { y: 10, head: 1, master: "master-1" })]).title, null, "the master's words aren't a slide's title");
});

test("bars side by side keep the colour each series has on the slide, with fewer colours than series or none of their own", () => {
  const names = ["Plan", "Real", "Last year", "Best", "Worst"];
  for (const colours of [undefined, ["#111111", "#222222"], ["#111111", "#222222", "#333333", "#444444", "#555555", "#666666"]]) {
    const { xml } = chartPart({ type: "column", labels: ["North", "South"], series: names.map((name, i) => ({ name, values: [i + 1, i + 2] })), ...(colours ? { colours } : {}) });
    const got = Object.fromEntries([...xml.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)].map((m) => [/<c:tx>[\s\S]*?<c:v>([^<]*)/.exec(m[1])[1], `#${/<a:srgbClr val="(\w+)"/.exec(m[1])[1]}`.toLowerCase()]));
    const all = colours || PALETTE;
    assert.deepEqual(got, Object.fromEntries(names.map((n, i) => [n, all[i % all.length].toLowerCase()])));
  }
});
