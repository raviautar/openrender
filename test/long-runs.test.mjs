// A long run of one sign (spaces and tabs pasted from a file, a line of dots, "[[[[") is read in one pass wherever the
// server reads a text: a pattern that starts over at each sign held it for 5 to 20 seconds at 30 KB, on the hosted site
// for everybody on it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { headingOf } from "../viewer/doc-md.js";
import { parseNumber } from "../viewer/sheet-format.js";
import { readTokensFile } from "../lib/ds-from-code.mjs";
import { readColumns } from "../viewer/sheet-read.js";
import { applySheetOps, emptySheet } from "../viewer/sheet-ops.js";
import { sheetTable } from "../mcp/sheet-tools.mjs";

test("a heading is read as before: its words, without the #s that close it", () => {
  for (const [line, want] of [["## Plan", ["##", "Plan"]], ["# Plan #", ["#", "Plan"]], ["###  Plan  ##  ", ["###", "Plan"]], ["## C#", ["##", "C#"]], ["## a # b", ["##", "a # b"]], ["##", ["##", ""]], ["## ##", ["##", "##"]], ["   #\tPlan\t", ["#", "Plan"]], ["    # Plan", null], ["#Plan", null], ["####### a", null], ["Plan", null]]) {
    const m = headingOf(line);
    assert.deepEqual(m && [m[1], m[2] || ""], want, line);
  }
});

test("a long run of one sign, in a doc, on a whiteboard and in a sheet: saved, shown and turned into something else at once", async (t) => {
  const s = await startServer({ watch: false, browser: null });
  t.after(() => s.stop());
  const call = async (method, p, body) => { const r = await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }); const text = await r.text(); assert.ok(r.status < 300, `${method} ${p}: ${r.status} ${text.slice(0, 200)}`); return text; };
  const make = async (type) => JSON.parse(await call("POST", "/api/artifacts", { type, title: "Long" })).id;
  const took = async (what, fn) => { const at = performance.now(); await fn(); const ms = Math.round(performance.now() - at); assert.ok(ms < 4000, `${what}: ${ms} ms`); };
  for (const [what, sign] of [["spaces", " "], ["tabs", "\t"], ["dots", "."], ["brackets", "["], ["hard spaces", "\u00a0"]]) {
    const run = `a${sign.repeat(30000)}b`, doc = await make("doc"), board = await make("whiteboard");
    await took(`a doc with ${what}, saved`, () => call("PUT", `/api/artifacts/${doc}/doc/tabs/t1`, { markdown: `# Plan\n\n## ${run}\n\n${run}\n\n- ${run}\n` }));
    await took(`a doc with ${what}, into slides`, () => call("POST", `/api/artifacts/${doc}/turn-into`, { to: "slides" }));
    await call("POST", `/api/artifacts/${board}/board/ops`, { ops: [{ op: "item.add", id: "a", item: { kind: "sticky", x: 0, y: 0, w: 200, h: 200, text: run } }] });
    await took(`a board with ${what}, as a picture`, () => call("GET", `/api/artifacts/${board}/export?format=svg`));
    await took(`a board with ${what}, into a doc`, () => call("POST", `/api/artifacts/${board}/turn-into`, { to: "doc" }));
    await took(`a cell with ${what}`, () => { assert.equal(parseNumber(run), null); assert.equal(parseNumber(`${sign.repeat(30000)}x`), null); sheetTable({ range: "A1", rows: [[run]] }, { full: true }); });
  }
});

test("a file with a long run of one sign in a cell comes in at once, the cell as it was written", () => {
  for (const [what, sign] of [["spaces", " "], ["hard spaces", "\u00a0"], ["dollars", "$"], ["euros", "\u20ac "], ["percent", "%"], ["line breaks", "\n"], ["figures", "1"]]) {
    const run = `a${sign.repeat(25000 / sign.length)}b`, model = { book: { v: 1, sheets: [{ id: "s1", name: "Sheet1" }], names: {}, locale: "en-US", timeZone: "UTC" }, sheets: { s1: emptySheet() } }, at = performance.now();
    applySheetOps(model, [{ op: "cells.set", sheet: "s1", at: "A1", values: readColumns([["Name", "Say", "Amount"], ["Ann", run, "\u20ac 5"], ["Cy", run, "\u20ac 1,250"]], "en-US").rows }]);
    const ms = Math.round(performance.now() - at), c = model.sheets.s1.cells;
    assert.ok(ms < 700, `${what}: ${ms} ms`);
    assert.deepEqual([c.B2.v, c.B3.v, c.C2.v, c.C3.v], [run, run, 5, 1250], what);
  }
});

test("a tokens file with a long run of spaces or line breaks in a value is read at once, its other values as before", () => {
  for (const sign of [" ", "\n"]) {
    const at = performance.now(), r = readTokensFile("t.json", JSON.stringify({ color: { ink: { $type: "color", $value: "#112233  !important" }, odd: { $type: "color", $value: `a${sign.repeat(25000)}b` } } }));
    assert.ok(performance.now() - at < 500, `${JSON.stringify(sign)}: ${Math.round(performance.now() - at)} ms`);
    assert.match(r.files["tokens.json"], /#112233/i);
  }
});
