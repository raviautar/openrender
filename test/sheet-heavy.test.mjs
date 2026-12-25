// A sheet heavy to work out on a server others share: 12,000 sums of a whole column written at once go through quickly,
// and a sheet that stays too heavy shows #ERROR! past the server's time and says so, instead of holding everyone up.
process.env.OPENRENDER_SHEET_WORK_MS = "150";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { makeSheetTools } from "../mcp/sheet-tools.mjs";
import { startServer } from "./helpers.mjs";

let S, T;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  const client = { async call(method, p, body) {
    const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }), data = await r.json();
    if (!r.ok) throw new Error(data.error);
    return data;
  } };
  T = { client, ...makeSheetTools({ client, artifactLink: (id) => `${S.url}/a/${id}`, agent: () => "Tester", ToolError: Error }).handlers };
});
after(() => S.stop());

const N = 12000, sum = (n) => (n * (n + 1)) / 2;
const model = () => ({ book: emptyBook(), sheets: { s1: emptySheet() } });

test("12,000 sums of a whole column written in one go, as the server takes them in, are worked out in a moment and stay right", () => {
  const m = model(), e = createEngine(m);
  const values = Array.from({ length: N }, (_, i) => [i + 1, `=SUM(A$1:A$${N})`]);
  let t = Date.now();
  const out = applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "A1", values }], { engine: e });
  for (const [sid, set] of out.changed.cells) e.touch(sid, [...set]);
  const took = Date.now() - t;
  assert.equal(e.show("s1", 0, 1).text, e.show("s1", N - 1, 1).text);
  assert.equal(e.value("s1", N - 1, 1), sum(N));
  assert.ok(took < 4000, `took ${took} ms`);           // 11 s when each written cell looked through all 12,000 sums
  t = Date.now();
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "A1", values: [[2]] }]); e.touch("s1", ["A1"]);
  assert.equal(e.value("s1", 4321, 1), sum(N) + 1);
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: `A${N}`, values: [["none"]] }]); e.touch("s1", [`A${N}`]);
  assert.equal(e.value("s1", 7, 1), sum(N) + 1 - N);
  assert.ok(Date.now() - t < 1500, `edits took ${Date.now() - t} ms`);
});

test("a sum kept for many formulas is worked out again when a cell in its range changes, and not for one beside it", () => {
  const m = model(), e = createEngine(m), n = 200;
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "A1", values: Array.from({ length: n }, (_, i) => [1, `=SUM(A1:A${n})`, `=SUM(A1:A${n - 1})`]) }]);
  e.rebuild();
  assert.deepEqual([e.value("s1", 0, 1), e.value("s1", 0, 2)], [n, n - 1]);
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: `A${n}`, values: [[5]] }]); e.touch("s1", [`A${n}`]);
  assert.deepEqual([e.value("s1", 3, 1), e.value("s1", 3, 2)], [n + 4, n - 1]);
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "A1", values: [["=1/0"]] }]); e.touch("s1", ["A1"]);
  assert.equal(e.show("s1", 9, 1).text, "#DIV/0!");
});

test("numbers that each go by the ones above them in their own column: 40,000 are worked out in about a second", () => {
  const cells = {}, n = 40000;
  for (let i = 1; i <= n; i++) { cells[`A${i}`] = { v: i % 9000 }; cells[`B${i}`] = { f: i > 1 ? `=MAX(B$1:B${i - 1})+1` : "=1" }; cells[`C${i}`] = { f: i > 1 ? `=IF(COUNTIF(A$1:A${i - 1},A${i}),"again","new")` : "=\"new\"" }; cells[`D${i}`] = { f: `=SUM(A$1:A${i})` }; }
  const from = process.cpuUsage().user, e = createEngine({ book: { sheets: [{ id: "s1", name: "S" }], names: {}, locale: "en-US" }, sheets: { s1: { cells } } }), ms = (process.cpuUsage().user - from) / 1000;
  assert.deepEqual([1, 2, 3].map((c) => e.value("s1", n - 1, c)), [n, "again", Array.from({ length: n }, (_, i) => (i + 1) % 9000).reduce((a, b) => a + b)]);
  assert.equal(e.value("s1", 8999, 2), "new");
  assert.ok(ms < 12000, `took ${ms} ms of the processor`);
});

test("past its time, an engine leaves the formulas it hasn't reached as #ERROR! and says which, the ones it worked out keep their value", () => {
  const m = model(), n = 9000;      // (ABS: without it they go by the totals so far, in a moment) seconds of work, against 0.7 s: some are reached on a busy machine too, and never all
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "A1", values: Array.from({ length: n }, (_, i) => [i + 1, i ? `=SUMPRODUCT(--(ABS(B$1:B${i})>0))+1` : "=A1"]) }]);
  const e = createEngine(m, { budget: 700 }), late = e.late();
  assert.ok(late && late.count > 0 && late.count < n, JSON.stringify(late));
  assert.equal(late.first.c, 1);
  assert.equal(e.show("s1", 0, 1).text, "1");
  assert.equal(e.show("s1", n - 1, 1).text, "#ERROR!");
  assert.equal(e.show("s1", late.first.r, 1).text, "#ERROR!");
  assert.notEqual(e.show("s1", late.first.r - 1, 1).text, "#ERROR!");
  // lighter: the formulas go, and nothing is late any more
  applySheetOps(m, [{ op: "cells.clear", sheet: "s1", range: `B2:B${n}` }]);
  e.touch("s1", Array.from({ length: n - 1 }, (_, i) => `B${i + 2}`));
  assert.equal(e.late(), null);
});

test("a formula never reached in time is worked out once what was heavy is gone, though nothing it reads changed", () => {
  const m = model(), n = 3000, opts = { budget: 1 };
  applySheetOps(m, [{ op: "cells.set", sheet: "s1", at: "A1", values: Array.from({ length: n }, (_, i) => [i + 1, i ? `=SUMPRODUCT(--(ABS(B$1:B${i})>0))+1` : "=A1"]) }]);
  const e = createEngine(m, opts);
  assert.equal(e.show("s1", 0, 1).text, "#ERROR!");
  opts.budget = 20000;
  e.follow(applySheetOps(m, [{ op: "cells.clear", sheet: "s1", range: `B2:B${n}` }]).changed);
  assert.equal(e.late(), null);
  assert.equal(e.show("s1", 0, 1).text, "1");
});

test("a write that leaves a sheet too heavy for the server's time is said in a sentence, to the agent too", async () => {
  const id = (await T.client.call("POST", "/api/artifacts", { type: "sheet", title: "Heavy" })).id, n = 3000;
  const values = Array.from({ length: n }, (_, i) => [i + 1, i ? `=SUMPRODUCT(--(ABS(B$1:B${i})>0))+1` : "=A1"]);
  const t = Date.now();
  const said = await T.set_cells({ id, at: "A1", values });
  assert.ok(Date.now() - t < 6000, `took ${Date.now() - t} ms`);
  assert.match(said, /“Sheet1” takes too long to work out here: [\d,]+ formulas, from B\d+ on, show #ERROR! until it is lighter\./);
  // a light write: no sentence
  const light = (await T.client.call("POST", "/api/artifacts", { type: "sheet", title: "Light" })).id;
  assert.doesNotMatch(await T.set_cells({ id: light, at: "A1", values: [[1, "=A1*2"]] }), /too long/);
  const r = await T.client.call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.clear", range: `B2:B${n}` }] });
  assert.equal(r.heavy, undefined);
});
