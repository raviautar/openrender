// A colour rule that asks something of a whole column (more than once, above the average, the highest ten) works that out
// once for all its cells, on paper and on the grid, not again for each row; and colours the same cells as one by one.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { FUNCS } from "../viewer/sheet-funcs.js";
import { prepareRules, lookOf } from "../viewer/sheet-cf.js";
import { printPage } from "../lib/sheet-print.mjs";
import { openSheet, $, net, until, sleep, fire } from "./sheet-page.mjs";

after(() => setTimeout(() => process.exit(), 50));

const ROWS = 400;
const amounts = (n = ROWS) => [["Amount"], ...Array.from({ length: n }, (_, i) => [((i * 7919) % 5003) % 301])];
const ABOVE = { op: "cf.add", range: `A2:A${ROWS + 1}`, rule: { kind: "formula", value: `=A2>AVERAGE($A$2:$A$${ROWS + 1})`, fill: "#fde2e1" } };
const book = (...ops) => { const m = { book: emptyBook("Orders"), sheets: { s1: emptySheet() } }; applySheetOps(m, ops.map((o) => ({ sheet: "s1", ...o }))); return m; };
// how often the column is read for AVERAGE while fn runs, and how often AVERAGE is asked for
async function reads(fn) {
  const f = FUNCS.AVERAGE, own = f.fn, lists = new Set();
  let asked = 0;
  f.fn = Object.assign((args, X) => { asked++; lists.add(X.kept(args[0])?.cells || {}); return own(args, X); }, own);
  try { await fn(); } finally { f.fn = own; }
  return { read: lists.size, asked };
}

test("on paper the column is read once for all 400 rows, and the right ones are coloured", async () => {
  const m = book({ op: "cells.set", at: "A1", values: amounts() }, ABOVE), e = createEngine(m);
  let html = "";
  assert.deepEqual(await reads(() => { html = printPage(m, e, "s1").html; }), { read: 1, asked: ROWS });
  const list = amounts().slice(1).map(([v]) => v), mean = list.reduce((a, b) => a + b, 0) / list.length;
  assert.equal((html.match(/background:#fde2e1/g) || []).length, list.filter((v) => v > mean).length);
});

test("on the grid once a paint, not once for each row in view", async () => {
  net.gate = null;
  const p = await openSheet([{ op: "cells.set", at: "A1", values: amounts() }, ABOVE]);
  const pen = document.createElement("canvas").getContext("2d"), had = pen.fillText;
  let words = new Set(), seen = new Set();
  pen.fillText = (t) => { words.add(t); };
  try {
    // the rows further down, so what the first paint found for its own cells is of no use here
    const n = await reads(async () => {
      $(".sg-scroll").scrollTop = 4000;
      $(".sg-scroll").dispatchEvent({ type: "scroll" });
      await until(() => words.size > 10, 5000);
      seen = words;
    });
    assert.ok(seen.size > 10, `${seen.size} rows drawn`);
    assert.ok(n.asked > 5 && n.read >= 1 && n.read <= 2, `read ${n.read} times for ${n.asked} rows`);
  } finally { pen.fillText = had; fire("online"); await sleep(100); await p.stop(); }
});

test("the same cells as one by one: more than once, the highest ten, a list so far, words with a star, a hidden row, a cell with an error", () => {
  const range = `$A$2:$A$${ROWS + 1}`;
  const m = book({ op: "cells.set", at: "A1", values: amounts() }, { op: "cells.set", at: "A40", values: [["=1/0"], ["12"], [""], ["paid"], ["Paid late"]] });
  m.sheets.s1.rows = { 60: { hidden: true } };
  const e = createEngine(m), value = (r, c) => e.value("s1", r, c);
  for (const f of [`=COUNTIF(${range},A2)>1`, `=A2>=LARGE(${range},10)`, "=COUNTIF($A$2:A2,A2)>1", "=SUM($A$2:A2)<5000", `=COUNTIF(${range},"paid*")=ROW()-41`, `=A2>SUBTOTAL(101,${range})`, `=A2>IFERROR(AVERAGE(${range}),100)`, `=MATCH(A2,${range},0)<ROW()-1`]) {
    const S = { ...m.sheets.s1, cf: [{ id: "c", range: `A2:A${ROWS + 1}`, rule: { kind: "formula", value: f, at: "A2", fill: "#fde2e1" } }] };
    const rules = prepareRules(S, { value, bounds: e.bounds("s1") });
    const looks = () => Array.from({ length: ROWS }, (_, i) => (lookOf(rules, i + 1, 0, { value, evalAt: (t, r, c) => e.evalText(t, "s1", r, c), text: () => "", mix: () => "" }) ? "x" : ".")).join("");
    const one = looks();
    assert.equal(e.together(looks), one, f);
  }
});
