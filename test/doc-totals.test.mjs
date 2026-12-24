// A table's total row ({total=on}): its last row adds up each column whose cells are all amounts, written the way the
// column writes them (£1,160.50, 1.203,50, (30) for minus); a column with words in it isn't added up; the label stays.
// And the first version's bar says there is nothing before it to compare with. Made-up figures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDoc, serializeDoc, amountOf } from "../viewer/doc-md.js";
import { compareSelect } from "../viewer/versions.js";

const round = (md) => serializeDoc(parseDoc(md));

test("a total row adds up each column of amounts, in the column's own way of writing them", () => {
  assert.match(round("| Item | Cost | Note |\n| --- | --- | --- |\n| Seeds | £40 | spring |\n| Tools | £1,120.50 | |\n| Total | | |\n{total=on}\n"),
    /\| Total \| \*\*£1,160\.50\*\* \| \|\n\{total=on\}/);
  assert.match(round("| A | B |\n| --- | --- |\n| x | 1.200,50 |\n| y | 3 |\n| Total | |\n{total=on}\n"), /\| Total \| \*\*1\.203,50\*\* \|/);
  // (a column with words in it is left as it is)
  assert.match(round("| A | B | C |\n| --- | --- | --- |\n| x | (30) | 4 |\n| y | 100 | 6 |\n| z | some | 1 |\n| Sum | | |\n{total=on}\n"), /\| Sum \| \| \*\*11\*\* \|/);
  // (without total=on nothing is added up, and the row is kept as written)
  const plain = "| A | B |\n| --- | --- |\n| x | 1 |\n| Total | 9 |\n";
  assert.equal(round(plain), plain);
  // (a figure that stops being one: that column's total goes, not left at the sum of figures no longer there)
  assert.match(round("| A | B |\n| --- | --- |\n| x | 9£450 |\n| y | £320 |\n| **Total** | **£770** |\n{total=on}\n"), /\| \*\*Total\*\* \| \|\n\{total=on\}/);
  assert.equal(amountOf("(30)").v, -30);
  assert.equal(amountOf("Seeds"), null);
});

test("the first version is compared with nothing; a later one with the version before", () => {
  const l = [{ id: "a", at: "2026-01-01T00:00:00Z" }, { id: "b", at: "2026-01-02T00:00:00Z" }, { id: "c", at: "2026-01-03T00:00:00Z", current: true }];
  const first = (v) => compareSelect(l, v, "", (x) => x.id).match(/<option[^>]*>([^<]*)/)[1];
  assert.equal(first(l[0]), "Nothing: the first one");
  assert.equal(first(l[1]), "The version before");
});
