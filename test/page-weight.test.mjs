// What a page loads before its first look is what its first look needs: the scripts each kind asks for at once (static
// imports, which the hosted site asks for ahead) hold nothing that only serves something a person opens later. Those files
// are loaded when they are used. And no chart library, 3D library or code editor is asked for by a page without one.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const V = path.join(path.dirname(fileURLToPath(import.meta.url)), "../viewer");
const wants = (f) => [...fs.readFileSync(path.join(V, f), "utf8").matchAll(/^\s*(?:import|export)\b[^"'`;]*?from\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm)].map((m) => m[1] || m[2]);
function atOnce(...entries) {
  const seen = new Map(), left = entries.map((f) => [f, null]);
  while (left.length) {
    const [f, by] = left.shift();
    if (seen.has(f)) continue;
    seen.set(f, by);
    if (f.startsWith("vendor/") || !fs.existsSync(path.join(V, f))) continue;
    for (const w of wants(f)) left.push([w.replace(/^\.\//, ""), f]);
  }
  return seen;
}
const ALL = ["artifact.js", "comments.js", "panel.js", "agent-live.js"];
const KINDS = { design: "design.js", whiteboard: "whiteboard.js", doc: "doc.js", slides: "slides.js", sheet: "sheet.js", data: "dash.js", "design-system": "ds.js" };
// file -> what it serves; the kinds that do need it at once
const LATER = {
  "icon-pick.js": "choosing an icon", "code-diff.js": "what an agent changed in code", "same-part.js": "the same piece on other artboards", "zip-long.js": "sending more than a megabyte",
  "sheet-compare.js": "two versions compared", "sheet-back.js": "an Excel file that came back", "sheet-match.js": "an Excel file that came back", "sheet-said.js": "a formula, a rule or a chart in words", "sheet-why.js": "an error's card",
  "deck-take.js": "a PowerPoint file that came back", "sheet-figures.js": "a slide's numbers from a sheet", "slide-replace.js": "Find and replace in a deck",
};

for (const [kind, entry] of Object.entries(KINDS)) test(`${kind}: nothing asked for at once that only a later step needs`, () => {
  const now = atOnce(...ALL, entry), way = (f) => { const p = [f]; while ((f = now.get(f))) p.push(f); return p.join(" < "); };
  for (const [f, what] of Object.entries(LATER)) assert.ok(!now.has(f), `${way(f)}: only for ${what}`);
  assert.deepEqual([...now.keys()].filter((f) => /vendor\/|three|plotly|^part-/.test(f)).map(way), [], "no library of a chart, a 3D view or an editor");
});

test("a dashboard asks for nothing of a doc's editor, slides nothing of a sheet's", () => {
  const dash = atOnce(...ALL, "dash.js"), deck = atOnce(...ALL, "slides.js");
  assert.deepEqual([...dash.keys()].filter((f) => /^doc-(edits|table-edits|editor|merge)\.js$/.test(f)), []);
  assert.deepEqual([...deck.keys()].filter((f) => /^sheet-/.test(f)), []);
});
