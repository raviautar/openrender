// A formula in plain words is told from a formula (viewer/sheet-fix.js): only then the sheet offers to ask the agent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { plainWords } from "../viewer/sheet-fix.js";

const known = (n) => ["vat", "sales", "q1", "north"].includes(n.toLowerCase());
test("plain words after = are plain words", () => {
  for (const t of ["=total of north column", "=sum of column B", "=how many are late?", "=average price", "=add up B2 to B9", "=B2:B9 total", "=SUM of B2:B9", "=wie viel ist offen", "=price without vat", "= the biggest number in C "])
    assert.equal(plainWords(t, known), t.trim().slice(1).trim(), t);
});
test("a formula, half typed or with its own spaces, isn't", () => {
  for (const t of ["", "total of north", "=", "=total", "=B2 * (1 + vat)", "=SUM(B2:B9", "=SUM (B2:B9)", "=A1:B9 B2:C3", "=Sales Q1", "=North Q1", '=IF(A1 = "in stock now", 1, 0)', "='Stock list'!B2 + 1", "=Orders[Net amount] * 2", "=IF(TRUE, 1, FALSE )", "=A B", '="hello there', "=$A$1 + B2", "=LET(x, 5, x + 1)", "=SUM(\n  B2:B9,\n  C2:C9)", "=B2:B9 C2"])
    assert.equal(plainWords(t, known), null, t);
});
