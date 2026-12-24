// What people who know Google Sheets and Excel do without thinking, on a sheet, by hand: found walking a weekend's
// cost and signup list from an empty sheet. Made-up words.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, key, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
process.env.OPENRENDER_FSYNC ??= "0";
const X = () => hooks.X;
const at = () => { const { r, c } = X().G.sel; return String.fromCharCode(65 + c) + (r + 1); };
const go = (cell) => { $(".sx-name").value = cell; key($(".sx-name"), "Enter"); };
const sink = () => $(".sx-sink");
// a cell typed as a person does: its first key opens it, the rest go into the editor, then Tab or Enter
function typeIn(text, then) {
  key(sink(), text[0]);
  $(".sx-editor textarea").value = text;
  key($(".sx-editor textarea"), then);
}

test("a row typed with Tab whose last cells are left empty: Enter goes on to the next row where the row began, it doesn't open the empty cell", async () => {
  const p = await openSheet([]);
  try {
    go("A2");
    typeIn("Ana Lopez", "Tab");
    typeIn("45", "Tab");
    key(sink(), "Tab");                        // Notes: nothing for her
    assert.equal(at(), "D2");
    key(sink(), "Enter");
    assert.equal(at(), "A3");
    assert.ok(!X().G.editing, "nothing opened");
    typeIn("Ben Okafor", "Tab");
    assert.equal(X().G.model.sheets.s1.cells.A3.v, "Ben Okafor");
    assert.equal(X().G.model.sheets.s1.cells.D2, undefined);
    // a cell clicked on (no row under way): Enter opens it, as before
    go("B2");
    key(sink(), "Enter");
    assert.ok(X().G.editing);
    key($(".sx-editor textarea"), "Escape");
    await sleep(50);
  } finally { await p.stop(); }
});
