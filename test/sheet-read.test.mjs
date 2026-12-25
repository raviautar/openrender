// A CSV file's columns: which mark stands before the decimals, which part of a date is the day, what is a negative number.
// Decided for a column, by a cell that proves it; what nothing proves is said, and what can't be told stays text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readColumns, saidOf } from "../viewer/sheet-read.js";
import { parseInput, toSerial, formatValue } from "../viewer/sheet-format.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { parseDelimited, toDelimited, copiedCell, pastedCell } from "../viewer/sheet-io.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { startServer } from "./helpers.mjs";

// the values a column ends with in a sheet, as the import puts them there
const column = (cells, locale = "en-US") => {
  const read = readColumns([["Name"], ...cells.map((v) => [v])], locale);
  return { v: read.rows.slice(1).map(([x]) => (x && typeof x === "object" ? x.v : parseInput(x, locale).v)), said: read.said };
};

test("a decimal comma is read when a cell of the column proves it, in any sheet", () => {
  assert.deepEqual(column(["12,50", "3,125", "7,00", "980"]), { v: [12.5, 3.125, 7, 980], said: [] });
  assert.deepEqual(column(["1.234,50", "2.500", "€ 980"]).v, [1234.5, 2500, 980]);
  assert.deepEqual(column(["0,875", "1,250"]).v, [0.875, 1.25]);
  assert.deepEqual(column(["1 234,50", "12 500"]).v, [1234.5, 12500]);
  assert.deepEqual(column(["12,5 %", "-3,25 %"]).v, [0.125, -0.0325]);
  // and a decimal point in a Dutch one
  assert.deepEqual(column(["21.375", "21.5", "20"], "nl-NL"), { v: [21.375, 21.5, 20], said: [] });
  assert.deepEqual(column(["1,234.50", "2,500"], "de-DE").v, [1234.5, 2500]);
});

test("a semicolon proves nothing, and what nothing proves is read as the sheet's language does, and said", () => {
  const rows = parseDelimited("t;temp\n1;21.375\n2;21.5\n3;20");
  assert.deepEqual(readColumns(rows).rows.map((r) => r[1]), ["temp", "21.375", "21.5", "20"]);
  const a = column(["1.234", "2.500", "980"]);
  assert.deepEqual(a.v, [1.234, 2.5, 980]);
  assert.match(a.said[0], /“Name”: the point in 1\.234 was read as the decimal mark/);
  assert.deepEqual(column(["1.234", "2.500", "980"], "nl-NL").v, [1234, 2500, 980]);
  assert.match(column(["1.234"], "nl-NL").said[0], /as the thousands mark/);
});

test("both marks in one column: what can be read two ways stays text", () => {
  const a = column(["1,5", "2.5", "1.234", "40"]);
  assert.deepEqual(a.v, [1.5, 2.5, "1.234", 40]);
  assert.match(a.said[0], /both 1,5 and 1\.5, so 1\.234/);
  // words with a figure between them prove nothing
  assert.deepEqual(column(["2,5", "see page 4", "none", "n/a"]).v, ["2,5", "see page 4", "none", "n/a"]);
  assert.deepEqual(column(["192.168.100.200", "10.0.0.1", "10.0.0.2"]).v, ["192.168.100.200", "10.0.0.1", "10.0.0.2"]);
});

test("dates: one order for the column, and text when two cells prove the opposite", () => {
  const d = (y, m, day) => toSerial(y, m, day);
  assert.deepEqual(column(["01/02/2026", "13/02/2026", "03/05/2026"]).v, [d(2026, 2, 1), d(2026, 2, 13), d(2026, 5, 3)]);
  assert.deepEqual(column(["01/02/2026", "02/13/2026"], "en-GB").v, [d(2026, 1, 2), d(2026, 2, 13)]);
  const both = column(["01/02/2026", "13/02/2026", "02/13/2026"]);
  assert.deepEqual(both.v, ["01/02/2026", "13/02/2026", "02/13/2026"]);
  assert.match(both.said[0], /stay text/);
  const none = column(["01/02/2026", "03/04/2026"]);
  assert.deepEqual(none.v, [d(2026, 1, 2), d(2026, 3, 4)]);
  assert.match(none.said[0], /01\/02\/2026 was read with the month first/);
  // with points the day always comes first, and a version is no date
  assert.deepEqual(column(["01.02.2026", "10.1.12"]).v, [d(2026, 2, 1), "10.1.12"]);
  assert.equal(parseInput("10.1.12", "de-DE").v, d(2012, 1, 10));
});

test("negatives: brackets, a printed minus sign; a note and an area code stay text", () => {
  assert.equal(parseInput("\u2212300").v, -300);
  assert.equal(parseInput("\u22125%").v, -0.05);
  for (const t of ["(020)", "(1)", "500-", "1.234,567", "0,875"]) assert.equal(parseInput(t).v, t);
  assert.deepEqual(column(["700", "(5)", "1,200", "(500)"]).v, [700, -5, 1200, -500]);
  assert.deepEqual(column(["see (1)", "(1)", "(2)"]).v, ["see (1)", "(1)", "(2)"]);
  assert.deepEqual(column(["(020)", "(030)"]).v, ["(020)", "(030)"]);
  const a = column(["500-", "20"]); assert.deepEqual(a.v, [-500, 20]); assert.match(a.said[0], /500- was read as a negative number/);
});

test("our own formats with brackets come back from our own CSV", () => {
  const fmts = ["$#,##0.00;($#,##0.00)", "#,##0;(#,##0)"], values = [-1234.57, 20, -5, 900];
  for (const f of fmts) {
    const text = toDelimited([["n"], ...values.map((v) => [formatValue(v, f).text])]), got = column(parseDelimited(text).slice(1).map((r) => r[0]));
    assert.deepEqual(got.v, f.includes("$") ? values : [-1235, 20, -5, 900]);
  }
});

test("an import says what it could not be sure of, and a filled range reads its columns the same way", async () => {
  const S = await startServer({ watch: false, browser: null });
  try {
    const { id } = await (await fetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "sheet", title: "In" }) })).json();
    const r = S.app.sheets.importFile(id, Buffer.from("Shop;Price;Date\nA;12,50;13/02/2026\nB;3,125;01/02/2026\nC;7,00;02/02/2026\n"), { format: "csv", name: "in.csv" });
    // nothing it wasn't sure of; a new sheet takes the file's decimal comma
    assert.equal(r.note, "The sheet now writes numbers the way the file does: 1.234,50.");
    assert.equal(S.app.sheets.info(id).locale, "nl-NL");
    const rows = S.app.sheets.rows(id, { sheet: r.sheet }).rows;
    assert.deepEqual(rows.map((x) => [x.Price, x.Date]), [[12.5, "13/02/2026"], [3.125, "01/02/2026"], [7, "02/02/2026"]]);   // the way the file writes them
    assert.match(S.app.sheets.importFile(id, Buffer.from("a,b\n1,1.234\n2,2.500\n"), { format: "csv", name: "b.csv" }).note, /“b”: the point in 1\.234/);
  } finally { await S.stop(); }
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  const { results } = applySheetOps(m, [{ op: "source.add", at: "B2", kind: "file", name: "p.csv", values: [["Price", "Day"], ["12.50", "01/02/2026"], ["3.125", "03/04/2026"]] }]);
  const e = createEngine(m);
  assert.deepEqual([e.value("s1", 2, 1), e.value("s1", 3, 1)], [12.5, 3.125]);
  assert.match(saidOf(results[0].said), /Column B: 01\/02\/2026 was read with the month first/);
  // the cell's own look stays when it is filled again
  applySheetOps(m, [{ op: "cells.format", range: "B3:B4", fmt: "$#,##0.00" }, { op: "source.fill", source: results[0].id, values: [["Price", "Day"], ["1,5", "x"], ["2,5", "y"]] }]);
  assert.deepEqual([m.sheets.s1.cells.B3.fmt, m.sheets.s1.cells.B3.v], ["$#,##0.00", 1.5]);
});

test("a number without a format goes out whole: to an agent, in a CSV and from one sheet to another", async () => {
  const S = await startServer({ watch: false, browser: null });
  try {
    const { id } = await (await fetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "sheet", title: "Big" }) })).json();
    S.app.sheets.ops(id, [{ op: "cells.set", at: "A1", values: [[123456789012, 1234567.891234, "=0.1+0.2", { v: 19.6, fmt: "$#,##0" }, "x", true]] }], { author: { name: "t", email: "t@x" } });
    const want = ["123456789012", "1234567.891234", "0.3", "$20", "x", "TRUE"];
    assert.deepEqual(S.app.sheets.values(id, {}).rows[0], want);
    assert.equal(String(S.app.sheets.exportFile(id, "csv").body).trim(), want.join(","));
  } finally { await S.stop(); }
});

test("copied cells carry their values beside what they show", () => {
  const cell = (v, fmt) => copiedCell(v, fmt);
  for (const [v, fmt] of [[19.6, "$#,##0"], [123456789012, undefined], ["007", undefined], ["=A1", undefined], [true, undefined]]) {
    const td = cell(v, fmt), a = Object.fromEntries([...td.matchAll(/ data-or-(v|f)="([^"]*)"/g)].map((m) => [m[1], m[2].replace(/&quot;/g, '"').replace(/&amp;/g, "&")]));
    assert.deepEqual(pastedCell(a.v ?? null, a.f ?? null), fmt ? { v, fmt } : { v });
  }
  assert.equal(copiedCell(null), "");
  for (const bad of [null, "", "{}", "[1]", "x", "1e999"]) assert.equal(pastedCell(bad, "0"), null);
});

test("dates no cell of their column tells the order of are asked about, and kept the way the file writes them", async () => {
  const csv = Buffer.from("Day,Shop,Total\n03-04-2026,  Utrecht ,10\n05-06-2026,Utrecht,20\n");
  // a column read whole: 13-04 proves the day comes first, so 03-04 is 3 April, shown as the file writes it
  const proven = readColumns([["Day"], ["03-04-2026"], ["13-04-2026"]], "en-US");
  assert.deepEqual([proven.rows[1][0], proven.unsure], [{ v: toSerial(2026, 4, 3), fmt: "dd-mm-yyyy" }, []]);
  // nothing proves it: unsure, and read the way it was asked
  const open = readColumns([["Day"], ["03-04-2026"], ["05-06-2026"]], "en-US");
  assert.deepEqual(open.unsure, [{ column: "“Day”", example: "03-04-2026" }]);
  assert.deepEqual(readColumns([["Day"], ["03-04-2026"]], "en-US", { order: "dmy" }).rows[1][0], { v: toSerial(2026, 4, 3), fmt: "dd-mm-yyyy" });
  assert.deepEqual(readColumns([["Day"], ["03-04-2026"]], "en-US", { order: "mdy" }).rows[1][0], { v: toSerial(2026, 3, 4), fmt: "mm-dd-yyyy" });
  const S = await startServer({ watch: false, browser: null });
  try {
    const { id } = await (await fetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "sheet", title: "In" }) })).json();
    // the page asks first: nothing comes in until it knows
    const asked = await (await fetch(`${S.url}/api/artifacts/${id}/sheet/import?format=csv&name=in.csv&ask=1`, { method: "POST", body: csv })).json();
    assert.deepEqual(asked, { ask: { dates: [{ column: "“Day”", example: "03-04-2026" }] } });
    assert.equal(S.app.sheets.rows(id).rows.length, 0);
    const r = await (await fetch(`${S.url}/api/artifacts/${id}/sheet/import?format=csv&name=in.csv&order=dmy`, { method: "POST", body: csv })).json();
    const rows = S.app.sheets.rows(id, { sheet: r.sheet }).rows;
    // a person's import keeps the stray space: the page offers to take it off (viewer/sheet-tidy.js)
    assert.deepEqual(rows.map((x) => [x.Day, x.Shop]).map(([d, s]) => [d, s.trim()]), [["03-04-2026", "Utrecht"], ["05-06-2026", "Utrecht"]]);
    assert.ok(rows.some((x) => x.Shop !== x.Shop.trim()), "the space is still there");
    assert.doesNotMatch(r.note || "", /taken off|first/);
    // an agent's takes it off, so it's one shop, and says so
    const a = await (await fetch(`${S.url}/api/artifacts/${id}/sheet/import?format=csv&file=in.csv&order=dmy&as=agent&name=Bot`, { method: "POST", body: csv })).json();
    assert.deepEqual(S.app.sheets.rows(id, { sheet: a.sheet }).rows.map((x) => x.Shop), ["Utrecht", "Utrecht"]);
    assert.match(a.note, /Spaces before or after the words in 1 cell were taken off/);
  } finally { await S.stop(); }
});

test("a column that proves nothing is read the way the file's other columns write numbers", () => {
  // a Dutch file: prices with a decimal comma, and a count column where 1.234 means one thousand two hundred and thirty-four
  const rows = [["Product", "Aantal", "Prijs", "Totaal"], ["Lamp", "1.234", "12,50", "15.425,00"], ["Stoel", "3", "45,00", "135,00"], ["Tafel", "12", "2.000", "24.000"]];
  const read = readColumns(rows, "en-US");
  assert.deepEqual(read.rows.slice(1).map((r) => r[1]?.v ?? r[1]), [1234, 3, 12]);
  assert.deepEqual(read.rows.slice(1).map((r) => r[2]?.v ?? r[2]), [12.5, 45, 2000]);
  assert.match(read.said.join(" "), /Aantal.*1\.234.*decimal comma/);
  // an English file reads the same column the other way
  const en = readColumns([["Item", "Weight", "Price"], ["Box", "1.234", "12.50"], ["Bag", "3", "1,045.00"]], "nl-NL");
  assert.deepEqual(en.rows.slice(1).map((r) => r[1]?.v ?? r[1]), [1.234, 3]);
  // a file whose columns disagree proves nothing: the sheet's own language reads it, and says so
  const mixed = readColumns([["A", "B", "C"], ["x", "1.234", "12,50"], ["y", "3", "1.5"]], "en-US");
  assert.equal(mixed.rows[1][1], "1.234");          // left for the cell to read, as the sheet's language does
  assert.match(mixed.said.join(" "), /nothing in the column says which/i);
});

test("a Dutch file in a new sheet shows as the file writes it (€ 1.234,50, 03-01-2026); into a sheet with cells, the sheet's own way stays", async () => {
  const S = await startServer({ watch: false, browser: null });
  try {
    const make = () => S.app.store.create({ type: "sheet", title: "Orders" }).id;
    const csv = Buffer.from("Bestelling;Datum;Bedrag\nA-1;03-01-2026;€ 1.234,50\nA-2;16-01-2026;€ 12,50\n");
    const id = make(), r = S.app.sheets.importFile(id, csv, { format: "csv", name: "orders.csv" });
    assert.equal(S.app.sheets.info(id).locale, "nl-NL");
    assert.match(r.note, /^The sheet now writes numbers the way the file does: 1\.234,50/);
    const v = S.app.sheets.values(id, { sheet: r.sheet, range: "B2:C3" });
    assert.deepEqual(v.rows, [["03-01-2026", "€ 1.234,50"], ["16-01-2026", "€ 12,50"]]);
    assert.deepEqual(S.app.sheets.rows(id, { sheet: r.sheet }).rows.map((x) => x.Bedrag), [1234.5, 12.5]);
    // a sheet that has cells keeps its own language; the numbers still read right
    const other = make();
    S.app.sheets.ops(other, [{ op: "cells.set", at: "A1", values: [["kept"]] }]);
    const r2 = S.app.sheets.importFile(other, csv, { format: "csv", name: "orders.csv" });
    assert.equal(S.app.sheets.info(other).locale, "en-US");
    assert.deepEqual(S.app.sheets.values(other, { sheet: r2.sheet, range: "C2:C3" }).rows, [["€ 1,234.50"], ["€ 12.50"]]);
    // French spacing proves French; dates with dots German
    const fr = make(); S.app.sheets.importFile(fr, Buffer.from("a;b\nx;1 234,50\ny;2,5\n"), { format: "csv", name: "f.csv" });
    const de = make(); S.app.sheets.importFile(de, Buffer.from("a;b\n03.01.2026;2,5\n04.01.2026;3,25\n"), { format: "csv", name: "d.csv" });
    assert.deepEqual([S.app.sheets.info(fr).locale, S.app.sheets.info(de).locale], ["fr-FR", "de-DE"]);
  } finally { await S.stop(); }
});

test("a file's column whose numbers all have as many decimals keeps them: 3.20 stays 3.20; a thousand, a mixed column and codes stay as they were", () => {
  const read = (rows, lang = "en-US", places = true) => readColumns(rows, lang, { places }).rows;
  const rows = [["Item", "Price", "Mixed", "People", "Whole"], ["a", "3.20", "1.5", "1,230", "1"], ["b", "-131.25", "2.25", "2,400", "2"], ["c", "", "3", "3,100", "3"]];
  const got = read(rows);
  assert.deepEqual(got.map((r) => r[1]), ["Price", { v: 3.2, fmt: "0.00" }, { v: -131.25, fmt: "0.00" }, ""]);
  assert.deepEqual(got.map((r) => r.slice(2)), rows.map((r) => r.slice(2)));
  assert.deepEqual(read(rows, "en-US", false), rows, "only for a file");
  assert.deepEqual(read([["Prijs"], ["3,20"], ["4,55"]], "nl-NL").slice(1), [[{ v: 3.2, fmt: "0.00" }], [{ v: 4.55, fmt: "0.00" }]]);
});

test("31-12-30 is read as 1930, as Excel reads it, and shows it: a day before 2000 has its year in full, imported or typed", () => {
  const shown = (cells, lang) => readColumns([["Ends"], ...cells.map((x) => [x])], lang).rows.slice(1).map(([c]) => { const x = typeof c === "string" ? parseInput(c, lang) : c; return formatValue(x.v, x.fmt, lang).text; });
  assert.deepEqual(shown(["31-12-30", "31-12-29", "15-06-28"], "nl-NL"), ["31-12-1930", "31-12-29", "15-06-28"]);
  assert.deepEqual(shown(["12/31/30", "12/31/29"], "en-US"), ["12/31/1930", "12/31/29"]);
  assert.deepEqual(shown(["31-Dec-30", "31-Dec-29"], "en-GB"), ["31-Dec-1930", "31-Dec-29"]);
  const typed = (t, lang) => { const x = parseInput(t, lang); return formatValue(x.v, x.fmt, lang).text; };
  assert.deepEqual([typed("31-12-30", "nl-NL"), typed("31-12-30", "en-US"), typed("31-12-29", "en-US"), typed("2-Jan-85", "en-US")], ["31-12-1930", "31-12-1930", "31-12-29", "2-Jan-1985"]);
});

test("times with their zone in a file brought in are the times the file writes, and it says which; of two zones, or from an address, they stay text", () => {
  const read = (list, o = { places: true }) => { const r = readColumns([["id", "created", "amount"], ...list.map((t, i) => [`a${i}`, t, String(i)])], "en-US", o); return { v: r.rows.slice(1).map((x) => (typeof x[1] === "object" && x[1] ? formatValue(x[1].v, x[1].fmt, "en-US").text : x[1])), said: r.said }; };
  assert.deepEqual(read(["2026-01-31T23:30:00Z", "2026-02-01T08:00:00.120Z", ""]), { v: ["2026-01-31 23:30", "2026-02-01 08:00", ""], said: ["“created”: 2026-01-31T23:30:00Z was read as 2026-01-31 23:30, the time in UTC as the file writes it"] });
  // a place's own time, in winter and in summer
  assert.deepEqual(read(["2026-01-31 23:30:00 +0100", "2026-07-01 08:00:00 +0200"]), { v: ["2026-01-31 23:30", "2026-07-01 08:00"], said: ["“created”: 2026-01-31 23:30:00 +0100 was read as 2026-01-31 23:30, the local time as the file writes it"] });
  const two = ["2026-01-31 23:30:00 +0100", "2026-07-01 08:00:00 -0500"];
  assert.deepEqual(read(two), { v: two, said: ["“created” has times of more than one time zone, so they stay text"] });
  // no such date, and words with a time in them
  assert.deepEqual(read(["2026-13-31T23:30:00Z", "2026-07-01T08:00:00Z"]).v, ["2026-13-31T23:30:00Z", "2026-07-01 08:00"]);
  assert.deepEqual(read(["seen 2026-01-31T23:30:00Z", "no"]), { v: ["seen 2026-01-31T23:30:00Z", "no"], said: [] });
  // what a sheet fills from an address keeps what it had
  assert.deepEqual(read(["2026-01-31T23:30:00Z"], {}), { v: ["2026-01-31T23:30:00Z"], said: [] });
});
