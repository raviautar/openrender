// A sheet with odd values in it: a number format that isn't text, a size that isn't a number. An op that writes one is
// refused in words, and a file that has one already opens, shows and goes out to Excel and CSV all the same.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { checkPackage } from "./xlsx-strict.mjs";
import { normalizeSheet } from "../viewer/sheet-ops.js";

let S;
before(async () => { S = await startServer({ watch: false }); });
after(() => S.stop());

async function api(method, url, body) {
  const r = await fetch(S.url + "/api/" + url, { method, ...(body !== undefined ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const buf = Buffer.from(await r.arrayBuffer());
  let data = null;
  try { data = JSON.parse(buf.toString("utf8")); } catch {}
  return { status: r.status, data, buf };
}
const make = async () => (await api("POST", "artifacts", { type: "sheet" })).data.id;
const fileOf = (id, name) => path.join(S.dataDir, "artifacts", id, "project", name);
const write = (id, name, v) => fs.writeFileSync(fileOf(id, name), JSON.stringify(v));
async function exported(id, what = "") {
  const x = await api("GET", `artifacts/${id}/sheet/export?format=xlsx`);
  assert.equal(x.status, 200, `xlsx ${x.data?.error} ${what}`);
  const c = await api("GET", `artifacts/${id}/sheet/export?format=csv`);
  assert.equal(c.status, 200, `csv ${c.data?.error} ${what}`);
  let files;
  try { files = checkPackage(x.buf); } catch (e) { assert.fail(`${e.message} ${what}`); }
  return { csv: c.buf.toString("utf8").replace(/^\ufeff/, ""), part: (n) => files[n]?.toString("utf8") ?? "", sheet: files["xl/worksheets/sheet1.xml"].toString("utf8") };
}

test("an op with a field of the wrong type is refused in words, and nothing is written", async () => {
  const id = await make(), ops = (...list) => api("POST", `artifacts/${id}/sheet/ops`, { ops: list });
  const bad = [
    [{ fmt: 5 }, /fmt/], [{ fmt: { a: 1 } }, /fmt/], [{ v: {} }, /v is/], [{ v: [1] }, /v is/], [{ s: "bold" }, /s is/], [{ s: [] }, /s is/],
    [{ s: { size: "big" } }, /size/], [{ s: { size: {} } }, /size/], [{ s: { color: 5 } }, /color/], [{ s: { fill: ["#fff"] } }, /fill/],
    [{ s: { font: 1 } }, /font/], [{ s: { al: {} } }, /al/], [{ s: { wrap: true } }, /wrap/], [{ s: { bt: 1 } }, /bt/], [{ s: { b: "yes" } }, /\bb\b/],
    [{ type: "email" }, /type is one of/], [{ type: {} }, /type is one of/], [{ options: "a,b" }, /options/], [{ options: [null] }, /options/], [{ options: [{ label: {} }] }, /options/],
  ];
  for (const [cell, re] of bad) {
    for (const op of [{ op: "cells.set", at: "B2", values: [[cell]] }, { op: "cells.put", cells: { B2: cell } }, { op: "undo.sheet", was: { cells: { B2: cell } }, now: { cells: { B2: null } } }]) {
      const r = await ops(op);
      assert.equal(r.status, 400, `${op.op} ${JSON.stringify(cell)} ${JSON.stringify(r.data)}`);
      assert.match(r.data.error, re, op.op);
      assert.match(r.data.error, /B2/, "it says which cell");
    }
    if (cell.s && !Array.isArray(cell.s) && typeof cell.s === "object") {
      // (a style's wrap: true is wrap, there)
      const r = await ops({ op: "cells.format", range: "B2", style: cell.s.wrap === true ? { wrap: "yes" } : cell.s });
      assert.equal(r.status, 400, JSON.stringify(cell));
      assert.match(r.data.error, re);
    }
  }
  for (const op of [
    { op: "cells.borders", range: "A1", color: 5 }, { op: "cells.format", range: "A1", type: "dropdown", options: [null] },
    { op: "cf.add", range: "A1", rule: { kind: "gt", value: {} } }, { op: "cf.add", range: "A1", rule: { kind: "gt", value: 1, fill: 5 } },
  ]) assert.equal((await ops(op)).status, 400, JSON.stringify(op));
  assert.deepEqual(JSON.parse(fs.readFileSync(fileOf(id, "sheets/s1.json"), "utf8")).cells, {});
  // what can be read is taken: a size as text, yes and no as 1 and 0
  assert.equal((await ops({ op: "cells.put", cells: { A1: { v: 1, s: { size: "14", b: 1, i: 0 } } } })).status, 200);
  assert.deepEqual((await api("GET", `artifacts/${id}/sheet`)).data.sheets.s1.cells.A1, { v: 1, s: { size: 14, b: true } });
});

test("a file with odd values opens, and goes out to Excel and CSV with what can be read", async () => {
  const id = await make();
  write(id, "sheets/s1.json", {
    cells: {
      A1: { v: 1, fmt: 5 }, B1: { v: 2, fmt: { a: 1 } }, C1: { v: 3, fmt: "0.00" }, D1: { v: { text: "Kept" } }, E1: { v: [1, 2] },
      A2: { v: "a", s: { size: "14", color: 5, al: {}, bt: 7, b: 1 } }, B2: { v: "b", s: "bold" }, C2: { f: 5 }, D2: { f: "SUM(A1:C1)" }, E2: { v: "x", type: "email", options: "a" },
      A3: { v: "y", type: "dropdown", options: ["y", { label: "z", color: 5 }, null, 7] }, B3: 5, C3: [1], D3: { f: {}, v: 9 },
    },
    cols: { A: null, B: 120, C: { w: "80" }, D: { w: {} }, ZZZZZ: { w: 9 } }, rows: { 1: null, 2: "x", 3: { h: "30", hidden: 1 }, 0: { h: 9 }, "1.5": { h: 9 } },
    frozen: { rows: 1.5, cols: 1e9 }, merges: ["A5:B6", 5, {}, "x"], tables: [5, { range: "A1:B3", name: {}, query: 5, filters: "no" }, { range: 7 }],
    charts: [{ type: {}, range: "A1:C1", at: 5, title: { a: 1 }, w: "x" }, { type: "bar", range: 5 }, 7], cf: [{ range: "A1", rule: 5 }, { range: "A1", rule: { kind: "gt", value: {} } }], protectedRanges: 5,
  });
  const x = await exported(id);
  assert.equal(x.csv.split("\n")[0].trim(), '1,2,3.00,"{""text"":""Kept""}","[1,2]"');
  assert.equal(x.csv.split("\n")[1].trim(), "a,b,,6.00,x");
  assert.match(x.sheet, /<col min="2" max="2" width="16\.43"/, "a column's width given bare");
  assert.match(x.sheet, /<row r="3" ht="22\.5" customHeight="1" hidden="1">/);
  assert.match(x.part("xl/styles.xml"), /<b\/><sz val="14"\/>/);
  assert.doesNotMatch([...Object.values(x)].join(""), /NaN|undefined|\[object/);
  for (const u of ["sheet", "sheet/values", "sheet/values?formats=1", "thumb"]) assert.notEqual((await api("GET", `artifacts/${id}/${u}`)).status, 500, u);
  // and it can be worked in
  assert.equal((await api("POST", `artifacts/${id}/sheet/ops`, { ops: [{ op: "rows.insert", at: 1 }, { op: "cells.set", at: "A1", values: [["Top"]] }] })).status, 200);
  assert.equal((await exported(id)).csv.split("\n")[0].trim(), "Top,,,,");
});

test("a sheet with nothing odd in it is read as it is", () => {
  const s = {
    cells: { A1: { v: 1, fmt: "0.00", s: { b: true, size: 12, color: "#fff", bt: "thin #000", wrap: "wrap" } }, A2: { f: "=A1" }, A3: { v: "x", type: "dropdown", options: [{ label: "x", color: "red" }], protected: true }, A4: { v: false, type: "checkbox" } },
    cols: { A: { w: 80 }, C: { hidden: true } }, rows: { 2: { h: 30 } }, frozen: { rows: 1, cols: 0 }, merges: ["B1:C2"],
    tables: [{ id: "t1", range: "A1:A4", header: true, name: "T", filters: { 0: { values: ["1"] } }, query: "x" }],
    charts: [{ id: "c1", type: "line", range: "A1:A4", at: "D2", dx: 0, dy: 3, w: 400, h: 240, title: "T", legend: false, head: true }],
    cf: [{ id: "f1", range: "A1:A4", rule: { kind: "gt", value: 1, fill: "#fff" } }], protectedRanges: ["A1:A2"], groups: [{ id: "g1", range: "2:3" }], views: [], sources: [],
  };
  assert.deepEqual(normalizeSheet(JSON.parse(JSON.stringify(s))), s);
});

test("a name cut in the middle of an emoji still names the downloaded file", async () => {
  const id = await make();
  const name = "x".repeat(99) + "😀";        // a sheet's name is cut at 100
  assert.equal((await api("POST", `artifacts/${id}/sheet/ops`, { ops: [{ op: "sheet.add", name: "Two" }] })).status, 200);
  const book = JSON.parse(fs.readFileSync(fileOf(id, "sheet.json"), "utf8"));
  write(id, "sheet.json", { ...book, sheets: book.sheets.map((s, i) => (i ? s : { ...s, name })) });
  await exported(id);
  assert.equal((await api("PATCH", `artifacts/${id}`, { title: "x".repeat(119) + "😀" })).status, 200);      // a file's at 120
  await exported(id);
});

test("a formula that could spill keeps its merged cell", async () => {
  const id = await make();
  const r = await api("POST", `artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["a", 1], ["b", 2]] }, { op: "cells.set", at: "D1", values: [['=XLOOKUP("b",A:A,B:B)']] }, { op: "merge", range: "D1:E2" }] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const { sheet } = await exported(id);
  assert.match(sheet, /<mergeCell ref="D1:E2"/);
  assert.match(sheet, /<c r="D1"[^>]*><f>[^<]*XLOOKUP[^<]*<\/f><v>2<\/v>/);
});

// ---------- whatever is in the files

// The same numbers every run (mulberry32).
function random(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const ODD = [null, true, false, 0, 1, 5, -3, 1.5, 1e9, 1e300, "", "x", "5", "=", "=A1", "=SUM(", "constructor", "__proto__", "#REF!", "<b>&\"'", "\u0000\u0007", "\ud800", "a;b;c;d;e", "0.00", "yyyy", "[", "\"", "\\", "[$", "A1", "A1:B2", "B:B", "Z9:A1", "'", "no!A1", "'s", "red", "#fff", "thin", "thin #000", "é☑😀", [], {}, [1], [[]], [null], { a: 1 }, { v: 1 }, { error: "#N/A" }, { error: 5 }, { w: "x" }, { label: 1 }, { length: 3 }];
test("whatever a sheet's files hold, it exports", async () => {
  const id = await make();
  for (let seed = 1; seed <= 80; seed++) {
    const rnd = random(seed), pick = (list) => list[Math.floor(rnd() * list.length)], odd = () => pick(ODD);
    // mostly right, sometimes anything at all
    const or = (...good) => (rnd() < 0.5 ? pick(good) : odd());
    const some = (n, fn) => (rnd() < 0.08 ? odd() : Array.from({ length: Math.floor(rnd() * n) }, fn));
    const obj = (fields) => { if (rnd() < 0.08) return odd(); const o = {}; for (const [k, fn] of Object.entries(fields)) if (rnd() < 0.5) o[k] = fn(); return o; };
    const map = (n, key, fn) => (rnd() < 0.05 ? odd() : Object.fromEntries(Array.from({ length: Math.floor(rnd() * n) }, () => [rnd() < 0.9 ? key() : String(odd()), fn()])));
    const a1 = () => pick(["A", "B", "C", "D"]) + pick([1, 2, 3, 4, 5]);
    const range = () => or(`${a1()}:${a1()}`, "A1:C5", "B:B", "2:3");
    const style = () => obj(Object.fromEntries(["b", "i", "u", "st", "al", "va", "color", "fill", "size", "wrap", "font", "bt", "bb", "bl", "br", "zz"].map((k) => [k, () => or(true, "center", "#ff0000", 12, "medium #333333")])));
    const cell = () => obj({
      v: () => or(1, 2.5, "text", true, 45000), f: () => or("=A1+B2", "=SUM(A1:C3)", "=SEQUENCE(2,2)", "=N1", "=PIVOT(A1:C5,\"a\",\"\",\"b\",\"sum\")", "=s2!A1", "=XLOOKUP(1,A:A,B:B)"), fmt: () => or("0.00", "#,##0", "m/d/yyyy", "@", "General"), s: style,
      type: () => or("checkbox", "dropdown", "date", "person"), options: () => some(3, () => or("a", { label: "b", color: "red" })), protected: odd,
    });
    const size = () => obj({ w: () => or(80, 120), h: () => or(20, 40), hidden: () => or(true) });
    const sheet = () => obj({
      cells: () => map(12, a1, cell), cols: () => map(4, () => pick(["A", "B", "XFD"]), size), rows: () => map(4, () => pick(["1", "2", "1048576"]), size), frozen: () => obj({ rows: () => or(1, 2), cols: () => or(1) }),
      merges: () => some(3, range), protectedRanges: () => some(2, range),
      tables: () => some(3, () => obj({ id: () => or("t1"), range, name: () => or("Table"), header: odd, query: odd, filters: () => map(2, () => pick(["0", "1"]), () => obj({ values: () => some(2, odd), op: () => or("gt", "between", "contains"), value: odd, value2: odd })) })),
      charts: () => some(4, () => obj({ id: () => or("c1"), type: () => or("bar", "line", "stacked", "column", "area", "pie", "scatter"), range: () => or("A1:C5", "A1:A5,C1:C5", "Two!A1:B5"), at: () => or("D2", "XFD1048576"), dx: odd, dy: odd, w: () => or(400), h: () => or(240), title: odd, legend: odd, stacked: odd, head: odd, labels: odd, byRows: odd })),
      cf: () => some(2, () => obj({ id: odd, range, rule: () => obj({ kind: () => or("gt", "scale"), value: odd, fill: odd }) })),
    });
    const book = obj({
      v: odd, sheets: () => [{ id: "s1", name: or("One", "History") }, obj({ id: () => or("s2"), name: () => or("Two", "One"), hidden: odd, protected: odd }), ...(rnd() < 0.3 ? [odd()] : [])],
      locale: () => or("nl-NL"), timeZone: () => or("Europe/Amsterdam"), names: () => map(3, () => pick(["N1", "Rate", "r1c1"]), () => or("One!A1", "One!A1:B2", "'One'!$A$1")),
    });
    const s1 = sheet(), s2 = sheet();
    write(id, "sheet.json", book); write(id, "sheets/s1.json", s1); write(id, "sheets/s2.json", s2);
    const what = `seed ${seed}: ${JSON.stringify({ book, s1, s2 })}`;
    await exported(id, what);
    for (const u of ["sheet", "sheet/values?formats=1", "thumb"]) { const r = await api("GET", `artifacts/${id}/${u}`); assert.notEqual(r.status, 500, `${u} ${r.data?.error} ${what}`); }
    const r = await api("POST", `artifacts/${id}/sheet/ops`, { ops: [{ op: "rows.insert", at: 2 }, { op: "cols.delete", at: "B" }, { op: "sheet.duplicate" }] });
    assert.notEqual(r.status, 500, `ops ${r.data?.error} ${what}`);
  }
});
