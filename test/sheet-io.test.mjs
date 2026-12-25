// Sheets in and out: the xlsx writer and reader (our own zip and XML), CSV and tab-separated text, and import and
// export through the API.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { sniff, parseDelimited, toDelimited } from "../viewer/sheet-io.js";
import { isDateFormat, formatValue } from "../viewer/sheet-format.js";
import { followOps } from "../viewer/sheet-follow.js";
import { chartSvg as drawChart } from "../viewer/chart-draw.js";
import { startServer } from "./helpers.mjs";

function sample() {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(m, [
    { op: "cells.set", at: "A1", values: [["Item", "Price", "When", "Done"], ["Tea & <cake>", 3.5, "2026-12-10", true], ["Total", "=SUM(B2:B2)", null, false]] },
    { op: "cells.format", range: "B2:B3", fmt: "$#,##0.00" },
    { op: "cells.format", range: "A1:D1", style: { b: true, fill: "#e8f0fe", color: "#1f2937" } },
    { op: "cells.borders", range: "A1:D3", kind: "all" },
    { op: "merge", range: "E1:F1" },
    { op: "freeze", rows: 1 },
    { op: "cols.resize", at: "A", size: 150 },
    { op: "sheet.add", name: "Other's", id: "s2" },
    { op: "cells.set", sheet: "s2", at: "A1", values: [["=Sheet1!B3*2", "Ünïcødé ✓"]] },
    { op: "name.set", name: "Prices", ref: "Sheet1!B2:B3" },
  ]);
  return m;
}

test("the xlsx writer and reader keep values, formulas, formats, styles, merges, freeze, widths, sheets and names", () => {
  const m = sample();
  const e = createEngine(m);
  const buf = xlsx(m, { value: e.value });
  assert.equal(buf.subarray(0, 2).toString(), "PK");
  const back = readXlsx(buf);
  assert.deepEqual(back.book.sheets.map((s) => s.name), ["Sheet1", "Other's"]);
  assert.equal(back.book.names.Prices.replace(/\$/g, ""), "Sheet1!B2:B3");
  const [a, b] = back.book.sheets.map((s) => back.sheets[s.id]);
  assert.equal(a.cells.A2.v, "Tea & <cake>");
  assert.equal(a.cells.B2.v, 3.5);
  assert.equal(a.cells.B2.fmt, "$#,##0.00");
  assert.equal(a.cells.C2.v, 46366);
  assert.match(a.cells.C2.fmt, /yy/);
  assert.equal(a.cells.D2.v, true);
  assert.equal(a.cells.D3.v, false);
  assert.equal(a.cells.B3.f, "=SUM(B2:B2)");
  assert.equal(a.cells.A1.s.b, true);
  assert.equal(a.cells.A1.s.fill, "#e8f0fe");
  assert.ok(a.cells.A3.s.bt);
  assert.deepEqual(a.merges, ["E1:F1"]);
  assert.equal(a.frozen.rows, 1);
  assert.ok(Math.abs((a.cols.A.w ?? a.cols.A) - 150) <= 2);
  assert.equal(b.cells.A1.f, "=Sheet1!B3*2");
  assert.equal(b.cells.B1.v, "Ünïcødé ✓");
  // the book read back works out the same numbers
  const e2 = createEngine(back);
  assert.equal(e2.value(back.book.sheets[1].id, 0, 0), 7);
});

test("another zip tool reads the xlsx file as sound", (t) => {
  const which = spawnSync("unzip", ["-v"], { encoding: "utf8" });
  if (which.status !== 0) { t.skip("no unzip on this machine"); return; }
  const m = sample();
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "oa-xlsx-"));
  const file = path.join(dir, "book.xlsx");
  fs.writeFileSync(file, xlsx(m, { value: createEngine(m).value }));
  const list = spawnSync("unzip", ["-l", file], { encoding: "utf8" }).stdout;
  for (const n of ["[Content_Types].xml", "xl/workbook.xml", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]) assert.ok(list.includes(n), n);
  assert.equal(spawnSync("unzip", ["-tq", file], { encoding: "utf8" }).status, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the reader refuses what is not an Excel file", () => {
  assert.throws(() => readXlsx(Buffer.from("hello")), /not an Excel file/);
});

test("a title above the rows of a CSV doesn't decide what separates its cells", () => {
  assert.equal(sniff("Export 2026\nDate;Amount;By\n03/01;-1,50;Bank\n04/01;2,25;Card\n"), ";");
  assert.equal(sniff("Export 2026\r\n\r\nDate\tAmount\r\n1\t2\r\n"), "\t");
  // One column of words or amounts stays one column.
  assert.equal(sniff("Notes\nbread; butter\nmilk"), ",");
  assert.equal(sniff("Notes\nbread; butter"), ",");
  assert.equal(sniff("one"), ",");
  assert.equal(sniff("\n\na;b"), ";");
});

test("CSV and tab-separated text: quotes, line breaks, delimiters and the byte order mark", () => {
  assert.equal(sniff("a;b;c\n1;2;3"), ";");
  assert.equal(sniff("a\tb,c"), "\t");
  assert.equal(sniff("a,b\n"), ",");
  assert.deepEqual(parseDelimited("﻿name,note\r\n\"Smith, J\",\"said \"\"hi\"\"\nthen left\"\r\nx,\n"), [["name", "note"], ["Smith, J", "said \"hi\"\nthen left"], ["x", ""]]);
  assert.deepEqual(parseDelimited("a;b\n1;2"), [["a", "b"], ["1", "2"]]);
  const rows = [["a,b", "q\"uote", "line\nbreak", " pad", 12]];
  assert.equal(toDelimited(rows), "\"a,b\",\"q\"\"uote\",\"line\nbreak\",\" pad\",12\r\n");
  assert.deepEqual(parseDelimited(toDelimited(rows)), [["a,b", "q\"uote", "line\nbreak", " pad", "12"]]);
  assert.equal(toDelimited([["a", "b"], ["1", "2"]], "\t"), "a\tb\n1\t2");
});

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

const j = async (method, p, body, type = "application/json") => {
  const res = await fetch(S.url + p, { method, headers: body != null ? { "content-type": type } : {}, body: body == null ? undefined : type === "application/json" ? JSON.stringify(body) : body });
  const text = Buffer.from(await res.arrayBuffer());
  let data; try { data = JSON.parse(text.toString("utf8")); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
};

test("CSV import fills an empty sheet; export gives the shown values back", async () => {
  const a = (await j("POST", "/api/artifacts", { type: "sheet", title: "Budget" })).data;
  const csv = "Item,Cost,Paid\r\nRent,\"1,200\",TRUE\r\nFood,350.5,FALSE\r\n\"Gym, monthly\",40,TRUE\r\n";
  const imp = await j("POST", `/api/artifacts/${a.id}/sheet/import?format=csv&sheet=s1&name=budget.csv`, csv, "text/csv");
  assert.equal(imp.status, 200, JSON.stringify(imp.data));
  assert.equal(imp.data.rows, 4);
  const v = (await j("GET", `/api/artifacts/${a.id}/sheet/values?range=A1:C4`)).data;
  assert.deepEqual(v.rows[1], ["Rent", "1,200", "TRUE"]);
  assert.equal(v.sheets.length, 1);
  await j("POST", `/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A5", values: [["Total", "=SUM(B2:B4)"]] }] });
  const out = await j("GET", `/api/artifacts/${a.id}/sheet/export?format=csv`);
  assert.equal(out.status, 200);
  assert.match(out.headers.get("content-type"), /text\/csv/);
  assert.match(out.headers.get("content-disposition"), /Budget\.csv/);
  const text = out.data.toString("utf8").replace(/^﻿/, "");
  // a total takes the format of the numbers it adds up (1,200 was typed with a thousands separator)
  assert.deepEqual(parseDelimited(text)[4], ["Total", "1,591", ""]);
  assert.deepEqual(parseDelimited(text)[3], ["Gym, monthly", "40", "TRUE"]);
  // importing again into a sheet that is not empty makes a new sheet
  const again = await j("POST", `/api/artifacts/${a.id}/sheet/import?format=csv&sheet=s1&name=more.csv`, "x,y\n1,2\n", "text/csv");
  assert.notEqual(again.data.sheet, "s1");
  const info = (await j("GET", `/api/artifacts/${a.id}/sheet/info`)).data;
  assert.deepEqual(info.sheets.map((s) => s.name), ["Sheet1", "more"]);
});

test("a CSV with more rows than a call takes arguments comes in, and one with too many cells is refused in words", async () => {
  const a = (await j("POST", "/api/artifacts", { type: "sheet", title: "Long" })).data, N = 130000;
  const up = (csv) => j("POST", `/api/artifacts/${a.id}/sheet/import?format=csv&sheet=s1&name=long.csv`, csv, "text/csv");
  const imp = await up("n\n" + "1\n".repeat(N));
  assert.deepEqual([imp.status, imp.data.rows, imp.data.cols], [200, N + 1, 1], JSON.stringify(imp.data));
  const many = await up("1\n".repeat(1000001));
  assert.deepEqual([many.status, many.data.error], [413, "the file has more than 1,000,000 cells. Split it into smaller files."]);
});

test("a CSV of over half a million cells comes in whole, as one step", async () => {
  const a = (await j("POST", "/api/artifacts", { type: "sheet", title: "Export" })).data, rows = 75000, cols = 7;
  const csv = `${Array.from({ length: cols }, (_, c) => `col ${c}`).join(",")}\n` + Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => r * 10 + c).join(",")).join("\n") + "\n";
  const seq = async () => (await j("GET", `/api/artifacts/${a.id}/sheet`)).data.seq, was = await seq();
  assert.ok(Number.isInteger(was));
  const imp = await j("POST", `/api/artifacts/${a.id}/sheet/import?format=csv&sheet=s1&name=export.csv`, csv, "text/csv");
  assert.deepEqual([imp.status, imp.data.rows, imp.data.cols], [200, rows + 1, cols], JSON.stringify(imp.data).slice(0, 300));
  assert.equal(await seq(), was + 1, "one step, so one Undo");
  const out = String((await j("GET", `/api/artifacts/${a.id}/sheet/export?format=csv`)).data).replace(/^\ufeff/, "").replace(/\r\n/g, "\n");
  assert.ok(out.trim() === csv.trim(), `every cell where it was: ${out.length} and ${csv.length}`);
});

test("xlsx export and import through the API: a fresh book takes the file's sheets", async () => {
  const a = (await j("POST", "/api/artifacts", { type: "sheet", title: "Source" })).data;
  await j("POST", `/api/artifacts/${a.id}/sheet/ops`, { ops: [
    { op: "cells.set", at: "A1", values: [["n", "sq"], [3, "=A2*A2"], [4, "=A3*A3"]] },
    { op: "cells.format", range: "A1:B1", style: { b: true } },
    { op: "sheet.add", name: "Notes" },
    { op: "cells.set", sheet: "Notes", at: "A1", values: [["=SUM(Sheet1!B2:B3)"]] },
  ] });
  const x = await j("GET", `/api/artifacts/${a.id}/sheet/export?format=xlsx`);
  assert.equal(x.status, 200);
  assert.match(x.headers.get("content-type"), /spreadsheetml/);
  const b = (await j("POST", "/api/artifacts", { type: "sheet", title: "Copy" })).data;
  const imp = await j("POST", `/api/artifacts/${b.id}/sheet/import?format=xlsx&name=Source.xlsx`, x.data, "application/octet-stream");
  assert.equal(imp.status, 200, JSON.stringify(imp.data));
  const info = (await j("GET", `/api/artifacts/${b.id}/sheet/info`)).data;
  assert.deepEqual(info.sheets.map((s) => s.name), ["Sheet1", "Notes"]);
  const notes = (await j("GET", `/api/artifacts/${b.id}/sheet/values?sheet=Notes&formulas=1`)).data;
  assert.deepEqual(notes.rows, [["25"]]);
  assert.equal(notes.formulas.A1, "=SUM(Sheet1!B2:B3)");
  const bad = await j("POST", `/api/artifacts/${b.id}/sheet/import?format=xlsx`, Buffer.from("nope"), "application/octet-stream");
  assert.equal(bad.status, 400);
});

test("an Excel file whose tab or name the book has already keeps its own formulas and charts together", async () => {
  const s = await startServer({ watch: false });
  try {
    const send = (p, body) => fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    const make = async (v) => {
      const a = await send("/api/artifacts", { type: "sheet", title: "T" });
      await send(`/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "sheet.rename", sheet: "s1", name: "Data" }, { op: "cells.set", sheet: "s1", at: "A1", values: [["k", "v"], ["a", v], ["b", v]] }, { op: "name.set", name: "Total", ref: "Data!B2:B3" },
        { op: "sheet.add", id: "s2", name: "Sum" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["=SUM(Total)+Data!B2"]] }, { op: "chart.add", sheet: "s2", type: "bar", range: "Data!A1:B3" }] });
      return a.id;
    };
    const one = await make(1), two = await make(100);
    const file = Buffer.from(await (await fetch(`${s.url}/api/artifacts/${two}/sheet/export?format=xlsx`)).arrayBuffer());
    const r = await (await fetch(`${s.url}/api/artifacts/${one}/sheet/import?format=xlsx&name=x.xlsx`, { method: "POST", body: file })).json();
    assert.deepEqual(r.sheets.map((x) => x.name), ["Data 2", "Sum 2"]);
    const shown = async (sheet) => (await (await fetch(`${s.url}/api/artifacts/${one}/sheet/values?sheet=${encodeURIComponent(sheet)}`)).json());
    assert.equal((await shown("Sum")).rows[0][0], "3");
    const sum2 = await shown("Sum 2");
    assert.equal(sum2.rows[0][0], "300");
    assert.match(sum2.charts[0].range, /^'Data 2'!A1:B3$/);
  } finally { await s.stop(); }
});

// Every file of the artifact, and what its cells show.
async function stateOf(id) {
  const files = {}, walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files[path.relative(S.dataDir, p)] = fs.readFileSync(p, "utf8"); } };
  walk(path.join(S.dataDir, "artifacts", id));
  const shown = [];
  for (const s of ["s1", "s2"]) shown.push((await j("GET", `/api/artifacts/${id}/sheet/values?sheet=${s}`)).data.rows);
  return { files, shown };
}

test("a list of ops refused at its end, or one that can't be written, leaves the files and the numbers as they were", async () => {
  const { data: a } = await j("POST", "/api/artifacts", { type: "sheet", title: "Whole or not at all" }), on = (ops, more) => j("POST", `/api/artifacts/${a.id}/sheet/ops`, { ops, ...more });
  await on([{ op: "cells.set", sheet: "s1", at: "A1", values: [["Item", "n"], ["a", 1], ["b", 2], ["sum", "=SUM(B2:B3)"]] }, { op: "sheet.add", id: "s2", name: "Two" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["=Sheet1!B4*2"]] }, { op: "name.set", name: "All", ref: "Sheet1!B2:B3" }]);
  const was = await stateOf(a.id);
  const much = [{ op: "rows.insert", sheet: "s1", at: 2, count: 3 }, { op: "cells.set", sheet: "s1", at: "B2", values: [[50]] }, { op: "rows.move", sheet: "s1", at: 6, to: 1 }, { op: "sheet.rename", sheet: "s2", name: "New" }, { op: "sort", sheet: "s1", range: "A1:A7", by: [{ col: "A" }] },      // (one that moves what a formula reads is refused itself)
    { op: "rows.group", sheet: "s1", at: 2, count: 2 }, { op: "sheet.duplicate", sheet: "s1" }, { op: "name.remove", name: "All" }, { op: "source.add", sheet: "s1", at: "F1", kind: "file", name: "x.csv", values: [["h"], ["1"]] }, { op: "sheet.delete", sheet: "s2" }];
  const one = [{ op: "cells.set", sheet: "s1", at: "B2", values: [[7]] }, { op: "cells.set", sheet: "s2", at: "B2", values: [[7]] }];
  for (const author of [undefined, "agent"]) for (let n = 1; n <= much.length; n++) {
    const r = await on([...much.slice(0, n), { op: "merge", sheet: "s1", range: "A1" }], { author });
    assert.equal(r.status, 400, `the first ${n}`);
    assert.match(r.data.error, /merge two or more cells/, `the first ${n}: every op before the last is fine`);
  }
  assert.deepEqual(await stateOf(a.id), was);
  // the second of two files can't be written
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => { if (String(to).endsWith("s2.json")) throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" }); return rename(from, to); };
  try { assert.ok((await on(one)).status >= 400); } finally { fs.renameSync = rename; }
  const is = await stateOf(a.id), project = (files) => Object.fromEntries(Object.entries(files).filter(([f]) => /[\\/]project[\\/]/.test(f)));
  assert.deepEqual([project(is.files), is.shown], [project(was.files), was.shown]);
  assert.equal((await on(one)).status, 200);
});

test("a sheet of formulas that would take minutes answers, for a person, an agent and an export, and keeps them", async () => {
  const { data: a } = await j("POST", "/api/artifacts", { type: "sheet", title: "Heavy" }), t = process.cpuUsage();
  const heavy = ["=SUM(MAP(SEQUENCE(1000),LAMBDA(a,SUM(MAP(SEQUENCE(1000),LAMBDA(b,SUM(MAP(SEQUENCE(1000),LAMBDA(c,a+b+c)))))))))", "=SEQUENCE(300,10)&REPT(\"x\",30000)", '=REPT("ab",1E9)', "=SUM(INDIRECT(\"A\"&ROW()))"];
  assert.equal((await j("POST", `/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", sheet: "s1", at: "A1", values: [heavy.slice(0, 3), ["", "", "", heavy[3]]] }] })).status, 200);
  assert.equal((await j("POST", `/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", sheet: "s1", at: "F1", values: [["=1+2"]] }] })).status, 200);
  const r = await j("GET", `/api/artifacts/${a.id}/sheet/values?sheet=s1&range=A1:F3`);
  assert.deepEqual([r.data.rows[0][0], r.data.rows[0][5]], ["#ERROR!", "3"]);
  const back = readXlsx((await j("GET", `/api/artifacts/${a.id}/sheet/export?format=xlsx`)).data).sheets.s1.cells;
  assert.deepEqual([back.A1.f, back.F1.f, back.B1.f ?? "", back.C1.f], [heavy[0], "=1+2", back.B1.f ? heavy[1] : "", heavy[2]]);
  const cells = JSON.parse(fs.readFileSync(path.join(S.dataDir, "artifacts", a.id, "project/sheets/s1.json"), "utf8")).cells;
  assert.deepEqual([cells.A1.f, cells.B1.f, cells.C1.f], heavy.slice(0, 3));
  const took = process.cpuUsage(t);
  assert.ok(took.user + took.system < 25e6, `${(took.user + took.system) / 1e6} s`);
});

test("a pasted CSV: Excel's sep= line, blank lines above and a header with a line break say which delimiter it is", () => {
  assert.deepEqual(parseDelimited("sep=;\r\na;b,c\r\n1;2"), [["a", "b,c"], ["1", "2"]]);
  assert.deepEqual(parseDelimited("\n\na;b\n1;2").slice(2), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(parseDelimited('"x\ny, z";b\n1;2'), [["x\ny, z", "b"], ["1", "2"]]);
  assert.deepEqual(parseDelimited("sep=;\na;b", ","), [["sep=;"], ["a;b"]], "one that was told its delimiter is read as it is");
});

test("words in a number's format without quotes are words, not a date", () => {
  for (const [f, shown] of [["#,##0 USD", "1,235 USD"], ["#,##0.00 CHF;-#,##0.00 CHF", "1,234.50 CHF"], ["0 days", "1235 days"], ["0.00 m", "1234.50 m"], ["0.00E+00", "1.23E+03"]]) {
    assert.equal(isDateFormat(f), false, f);
    assert.equal(formatValue(1234.5, f).text, shown);
  }
  for (const f of ["yyyy-mm-dd hh:mm:ss.000", "mm:ss.0", "ss.00", "[h]:mm", "d", "h:mm AM/PM"]) assert.equal(isDateFormat(f), true, f);
});

// Last, and without the server: it would hang up on a process this busy.
test("a block that long, on its way while someone else put in a row or a column, and a chart of it", () => {
  const N = 130000, values = Array.from({ length: N }, () => [1]), book = { sheets: [{ id: "s1", name: "Sheet1" }] };
  for (const axis of ["rows", "cols"]) assert.equal(followOps([{ op: "cells.set", sheet: "s1", at: "B2", values }], [{ sheet: "s1", axis, at: 0, count: 1 }], book).ops.length, 1);
  assert.equal(followOps([{ op: "cells.set", sheet: "s1", at: "B2", values }], [{ sheet: "s1", axis: "cols", at: 1, count: -1 }], book).gone.length, N);
  const labels = values.map(() => "x");
  assert.match(drawChart({ type: "bar" }, { labels, series: [{ name: "n", values: labels.map(() => 1) }] }, { w: 400, h: 200 }), /^<svg/);
});
