// What the tests of the sheets' functions share: a sheet from rows of values, and tables of [formula, what it must give].
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { addr } from "../viewer/sheet-formula.js";

export const NOW = Date.UTC(2026, 11, 10, 12);     // Thursday 10 December 2026, noon

// rows of values: a formula starts with =, null is an empty cell, {v, fmt} or {f, fmt} is a cell as it is stored
export function sheet(rows, locale = "en-US") {
  const cells = {};
  rows.forEach((row, r) => row.forEach((x, c) => {
    if (x == null) return;
    cells[addr(r, c)] = typeof x === "object" ? x : typeof x === "string" && x.startsWith("=") ? { f: x } : { v: x };
  }));
  return createEngine({ book: { sheets: [{ id: "s1", name: "Sheet1" }], names: {}, locale, words: locale, timeZone: "UTC" }, sheets: { s1: { cells } } }, { now: () => NOW });
}
const plain = (v) => (v && v.error ? v.error : v);
// A formula's whole result, worked out in a cell far from the data: a value, or its rows when it spills; errors by code.
export function calc(e, f) {
  const v = e.evalAll(f, "s1", 5000, 50);
  return Array.isArray(v) ? v.map((row) => row.map(plain)) : plain(v);
}
const near = (got, want, within) => (typeof got === "number" && typeof want === "number" ? Math.abs(got - want) <= within * Math.max(1, Math.abs(want))
  : Array.isArray(got) && Array.isArray(want) ? got.length === want.length && got.every((x, i) => near(x, want[i], within)) : got === want);

// cases: [formula, want] or [formula, want, within] (how far off it may be, when the source rounds). within: for all.
export function table(name, rows, cases, { locale, within = 1e-9 } = {}) {
  test(name, () => {
    const e = sheet(rows, locale), bad = [];
    for (const [f, want, w = within] of cases) { const got = calc(e, f); if (!near(got, want, w)) bad.push(`${f}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); }
    assert.equal(bad.length, 0, "\n" + bad.join("\n"));
  });
}
