// The functions of a sheet in two halves: the common ones the page opens with (viewer/sheet-funcs.js) and all of them
// (viewer/sheet-fns.js), which a sheet that calls a rarer one waits for (asksMore).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { asksMore, FUNCS } from "../viewer/sheet-funcs.js";

const common = Object.keys(FUNCS);
const book = (cells, sheet = {}, more = {}) => ({ book: { sheets: [{ id: "s1", name: "One" }], names: {}, ...more }, sheets: { s1: { cells: Object.fromEntries(Object.entries(cells).map(([a, f]) => [a, typeof f === "string" && f[0] === "=" ? { f } : { v: f }])), tables: [], ...sheet } } });

test("every function's file is in sheet-fns.js, and the common ones are the ones most sheets are made of", async () => {
  const dir = new URL("../viewer/", import.meta.url), text = fs.readFileSync(new URL("sheet-fns.js", dir), "utf8");
  assert.deepEqual(fs.readdirSync(dir).filter((f) => /^sheet-fn-.*\.js$/.test(f) && !text.includes(`"./${f}"`)), []);
  const { FUNC_NAMES } = await import("../viewer/sheet-fns.js");
  assert.ok(FUNC_NAMES.length > 500 && common.length < 100, `${common.length} of ${FUNC_NAMES.length}`);
  for (const n of ["SUM", "AVERAGE", "COUNTIF", "SUMIFS", "IF", "IFERROR", "ROUND", "VLOOKUP", "XLOOKUP", "INDEX", "MATCH", "TEXT", "TODAY", "DATE", "FILTER", "SORT", "UNIQUE", "PIVOT"]) assert.ok(common.includes(n), n);
});

test("a sheet asks for the rest when a formula, a name or a rule of it calls another function, wherever that stands", () => {
  for (const x of [book({ A1: 3, B1: "=SUM(A1:A9)*2" }), book({ A1: "=IF(A2>1,ROUND(XLOOKUP(A2,B:B,C:C),2),\"none\")" }), book({ A1: "XIRR(1) is only text" }), book({ A1: "=A2/A3" })]) assert.equal(asksMore(x), false, JSON.stringify(x.sheets));
  for (const f of ["=SUBTOTAL(9,A2:A9)", "=ROUND(xirr(A1:A2,B1:B2),2)", "=IFERROR(QUERY(A1:B9,\"select A\"),0)", "=LET(x,1,x+1)", "=STDEV.S(A2:A9)", "=SUM(OFFSET(A1,1,0))", "=Twice(3)"]) assert.equal(asksMore(book({ A1: "=SUM(B1:B2)", C9: f })), true, f);
  assert.equal(asksMore(book({}, {}, { names: { Rate: "=EFFECT(0.05,12)" } })), true);
  assert.equal(asksMore(book({}, { cf: [{ id: "f1", range: "A1:A9", rule: { kind: "formula", formula: "=ISODD(A1)", fill: "#eee" } }] })), true);
});
