// A doc's table on a phone: a figure or a word never breaks inside its column while there is room for all of them
// ("Savin g", "12,96 0" beside a wide column that had room to spare).
import { test } from "node:test";
import assert from "node:assert/strict";
import { columnShares } from "../viewer/doc-columns.js";

const COSTS = [["", "Per parcel", "Per month", "Per year"], ["Today, three companies", "6.80", "8,160", "97,920"], ["Norrland only", "5.90", "7,080", "84,960"], ["Saving", "0.90", "1,080", "12,960"]];
const least = (cells) => Math.max(...cells.flatMap((t) => t.split(/\s+/).map((x) => x.length + 0.16 * (x.match(/\d/g) || []).length))) + 3;

test("every column has room for its longest word, on every width where all of them fit", () => {
  for (const cols of [COSTS, [["Shift", "1"], ["Focus", "Tour, menu, hygiene, allergens"], ["By the end you can", "Find everything, and say who to ask about allergens"]], [["a"], ["b"]]]) {
    const need = cols.reduce((n, c) => n + least(c), 0);
    for (let page = Math.ceil(need); page < 140; page++) {
      const w = columnShares(cols, page);
      assert.ok(Math.abs(w.reduce((a, x) => a + x, 0) - 100) < 1e-6, `${page}: ${w}`);
      cols.forEach((c, i) => assert.ok(w[i] * page / 100 >= least(c) - 1e-6, `${page} characters: “${c[0]}” has ${(w[i] * page / 100).toFixed(1)}, needs ${least(c)}`));
    }
    assert.equal(columnShares(cols, Math.ceil(need) - 1), null, "too narrow for its words: it scrolls");
  }
});

test("with room for all, the shares follow the words as before", () => {
  assert.deepEqual(columnShares([["ten letter", "x"], ["twenty letters in all"]], 100).map(Math.round), [32, 68]);
});

test("a figure's digits count wider than letters: 97,920 in bold broke in two on a phone, at the width of its six characters", () => {
  const page = 350 / 7.6, w = columnShares([["", "Price per parcel", "Per month, 1,200 parcels", "Per year, 14,400 parcels"], ["Now", "6.80", "8,160", "97,920"], ["Norrland", "5.90", "7,080", "84,960"], ["We save", "0.90", "1,080", "12,960"]], page);
  for (const x of w.slice(1)) assert.ok((x * 350) / 100 >= 70, `${(x * 350) / 100} px for 48 px of figures, 20 px of room round them and a line`);
});
