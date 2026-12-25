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

test("a column left empty to be filled in has room for a name; one of short marks doesn't take it", () => {
  const cols = (rows) => rows[0].map((_, c) => rows.map((r) => r[c])), px = (rows, page) => columnShares(cols(rows), page).map((x) => (x * page * 7.6) / 100);
  const jobs = [["Job", "What it involves", "When", "Name"], ["Invites", "Flyer through every door, collects replies and allergies", "3 weeks before", ""], ["Set-up", "Barriers, tables, chairs, bunting", "12 to 2 pm", ""], ["Clear-up", "Bins, recycling, sweeping, road reopened", "6 to 7 pm", ""]];
  assert.ok(px(jobs, 84)[3] >= 115, `${px(jobs, 84)}`);
  const some = structuredClone(jobs); some[1][3] = "Ada";
  assert.ok(px(some, 84)[3] >= 115, "still so with one name in it");
  for (const r of some.slice(1)) r[3] = "Ada";
  assert.ok(px(some, 84)[3] < 60, "full, it follows its words");
  const marks = [["Feature", "Free", "Team"], ["Unlimited renders in one place", "x", "x"], ["Support by phone", "", "x"], ["Sign-on for a whole company", "", ""]];
  assert.ok(px(marks, 84)[1] < 70, `${px(marks, 84)}`);
  const week = [["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], ...["Kitchen", "Bathroom", "Windows"].map((x) => [x, "", "", "", "", "", "", ""])];
  const w = px(week, 84);
  assert.ok(w[0] >= 80 && Math.max(...w.slice(1)) - Math.min(...w.slice(1)) < 1, `${w}`);
});

test("words held together by a hard space count as one: they don't break inside", () => {
  const page = 46, w = columnShares([["Job", "First aid and road"], ["What it involves", "First aid kit, watches the barriers"], ["When", "12\u00a0to\u00a02\u00a0pm"]], page);
  assert.ok((w[2] * page) / 100 >= 13, `${w}`);
});
