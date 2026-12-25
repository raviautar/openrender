// What a page loads before its first look is what its first look needs: the scripts each kind asks for at once (static
// imports, which the hosted site asks for ahead) hold nothing that only serves something a person opens later. Those files
// are loaded when they are used. And no chart library, 3D library or code editor is asked for by a page without one.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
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
const ALL = ["artifact.js"];
const KINDS = { design: "design.js", whiteboard: "whiteboard.js", doc: "doc.js", slides: "slides.js", sheet: "sheet.js", data: "dash.js", "design-system": "ds.js" };
// How much a kind asks for at once, in KB zipped, each script without its comments and indentation (a tenth more
// than the hosted build sends). On a slow phone 18 KB is a tenth of a second. More than this: is it needed to read and to type the first
// word? If not, viewer/later.js loads it after that; if so, raise the number with what it buys.
// (slides, 213 to 214: a save or a read that went out on a dead line is noticed and goes again, save-queue.js, save-wait.js)
// (a doc, 314 to 316: words from while the line was away are there once, whichever window sends them: doc-sync.js)
// (a design system, 290 to 291: two people in one line at once, both changes in it: word-merge.js, doc-merge.js)
const MOST = { design: 238, whiteboard: 200, doc: 316, slides: 214, sheet: 318, data: 167, "design-system": 291 };
const weight = (f) => zlib.gzipSync(fs.readFileSync(path.join(V, f), "utf8").replace(/^[ \t]*\/\/.*\n/gm, "").replace(/^[ \t]+/gm, ""), { level: 6 }).length / 1024;
// file -> what it serves; no kind needs it at once
const LATER = {
  "inspect-text.js": "the menus for words",
  "arrange.js": "lining things up and their order", "edge-pan.js": "a drag held at the window's edge", "snap.js": "something dragged",
  "icon-pick.js": "choosing an icon", "toast-place.js": "a message shown", "code-diff.js": "what an agent changed in code", "same-part.js": "the same piece on other artboards", "zip-long.js": "sending more than a megabyte",
  "sheet-compare.js": "two versions compared", "sheet-versions.js": "two versions compared", "sheet-back.js": "an Excel file that came back", "sheet-match.js": "an Excel file that came back", "sheet-said.js": "a formula, a rule or a chart in words", "sheet-why.js": "an error's card",
  "deck-take.js": "a PowerPoint file that came back", "sheet-figures.js": "a slide's numbers from a sheet", "slide-replace.js": "Find and replace in a deck",
  "artifact-more.js": "the ··· menu", "details.js": "the ··· menu", "share.js": "sharing and export", "design-files.js": "files brought in", "import-many.js": "files brought in", "agent-live.js": "what an agent did",
  "tell-selected.js": "telling the agent what is selected", "comments.js": "comments", "panel.js": "the side panel", "chat.js": "the chat", "find.js": "Find", "versions.js": "the version history", "broken.js": "what doesn't work in an artboard",
  "sheet-menus.js": "a sheet's menus", "sheet-side.js": "a sheet's comments and side panels", "sheet-chart.js": "a sheet's charts", "sheet-sort.js": "sorting", "sheet-try.js": "trying values out", "sheet-trace.js": "where a number comes from",
  "sheet-check-window.js": "the Data validation window", "sheet-autosum.js": "a sum by its key", "sheet-f4.js": "F4 in a formula", "sheet-fns.js": "the rarer functions", "sheet-read.js": "a table from elsewhere", "sheet-fn-math.js": "the rarer functions", "sheet-fn-stats.js": "the rarer functions", "sheet-paste.js": "Paste special", "dash-cells.js": "the cells a dashboard's number comes from",
  "present.js": "presenting", "slides-more.js": "presenting and charts on a slide", "slide-chart.js": "charts on a slide", "doc-panels.js": "a doc's comment list, versions and export", "doc-beside.js": "two docs side by side", "emoji.js": "emoji",
};

for (const [kind, entry] of Object.entries(KINDS)) test(`${kind}: nothing asked for at once that only a later step needs`, () => {
  const now = atOnce(...ALL, entry), way = (f) => { const p = [f]; while ((f = now.get(f))) p.push(f); return p.join(" < "); };
  for (const [f, what] of Object.entries(LATER)) assert.ok(!now.has(f), `${way(f)}: only for ${what}`);
  const kb = [...now.keys()].filter((f) => !f.startsWith("vendor/")).reduce((t, f) => t + weight(f), 0);
  assert.ok(kb <= MOST[kind], `${kb.toFixed(0)} KB asked for at once, at most ${MOST[kind]}; the heaviest: ${[...now.keys()].sort((a, b) => weight(b) - weight(a)).slice(0, 5).join(", ")}`);
  assert.deepEqual([...now.keys()].filter((f) => /vendor\/|three|plotly|^part-/.test(f)).map(way), [], "no library of a chart, a 3D view or an editor");
});

test("a dashboard asks for nothing of a doc's editor, slides nothing of a sheet's", () => {
  const dash = atOnce(...ALL, "dash.js"), deck = atOnce(...ALL, "slides.js");
  assert.deepEqual([...dash.keys()].filter((f) => /^doc-(edits|table-edits|editor|merge)\.js$/.test(f)), []);
  assert.deepEqual([...deck.keys()].filter((f) => /^sheet-/.test(f)), []);
});

// The first look of a sheet has the common functions alone (sheet-funcs.js); with those the server would answer #NAME? to
// =XIRR(…), save it so and say so to an agent. What the server is made of takes every function.
test("the server has every function of a sheet, not the page's first ones", () => {
  const root = path.join(V, ".."), files = ["lib", "mcp"].flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith(".mjs")).map((f) => `${d}/${f}`));
  const bad = files.filter((f) => { const s = fs.readFileSync(path.join(root, f), "utf8"); return /viewer\/sheet-funcs\.js/.test(s) || (/viewer\/sheet-engine\.js";/.test(s) && !/viewer\/sheet-fns\.js";/.test(s)); });
  assert.deepEqual(bad, []);
  assert.ok(files.some((f) => /viewer\/sheet-fns\.js/.test(fs.readFileSync(path.join(root, f), "utf8"))));
});

// A name in a render's page that no file has would be asked for and never come (viewer/later.js later("./x.js")).
test("every later part is a file of the viewer", () => {
  const names = fs.readdirSync(V).filter((f) => f.endsWith(".js") && f !== "later.js").flatMap((f) => [...fs.readFileSync(path.join(V, f), "utf8").matchAll(/\blater\("\.\/([\w-]+\.js)"/g)].map((m) => m[1]));
  assert.ok(names.length > 20);
  assert.deepEqual(names.filter((f) => !fs.existsSync(path.join(V, f))), []);
});
