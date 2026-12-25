// An agent brings an Excel, CSV or TSV file from this computer into a sheet (import_sheet, `openrender import`), hears what
// came and what didn't, and takes it all back with one undo; and it exports the tab it means.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { downloaded } from "../mcp/file-tools.mjs";
import { zip } from "../lib/zip.mjs";
import { readXlsx } from "../lib/xlsx.mjs";

let S, T, dir, client;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  dir = path.join(S.base, "files");
  fs.mkdirSync(dir);
  client = {
    async call(method, p, body, { type, file } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      return file ? { body: Buffer.from(await res.arrayBuffer()), ...downloaded(res.headers) } : res.json();
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Importer" });
});
after(async () => { await S.stop(); });

const put = (name, data) => { const p = path.join(dir, name); fs.writeFileSync(p, data); return p; };
const ok = (name, args) => T.call(name, args);
const refused = (name, args, ...res) => assert.rejects(T.call(name, args), (e) => { assert.ok(e instanceof ToolError, e.stack); for (const re of res) assert.match(e.message, re); return true; });
const idIn = (s) => /\(([\w-]{8,})\)/.exec(s)[1];
const info = (id) => client.call("GET", `/api/artifacts/${id}/sheet/info`);
const values = async (id, sheet) => (await client.call("GET", `/api/artifacts/${id}/sheet/values?formulas=1${sheet ? `&sheet=${encodeURIComponent(sheet)}` : ""}`));
const artifacts = async () => (await client.call("GET", "/api/artifacts")).length;
const person = (id, ...ops) => client.call("POST", `/api/artifacts/${id}/sheet/ops`, { ops });
function cli(...args) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "", OPENRENDER_AGENT: "Shell" } });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out, err }));
    p.stdin.end();
  });
}

// A workbook as another program writes one. sheets: {name: {xml: the worksheet's inside, rels: {type: [target, xml]}}}
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", NS = `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"`;
function workbook(sheets, { names = "", strings = "", wbRels = "" } = {}) {
  const list = Object.entries(sheets), parts = [];
  list.forEach(([, s], i) => {
    parts.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: `<worksheet ${NS}>${s.xml}</worksheet>` });
    if (!s.rels) return;
    parts.push({ name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, data: `<Relationships>${Object.entries(s.rels).map(([type, [target]], k) => `<Relationship Id="r${k}" Type="${R}/${type}" Target="${target}"/>`).join("")}</Relationships>` });
    for (const [target, data] of Object.values(s.rels)) parts.push({ name: `xl/${target.replace("../", "")}`, data });
  });
  return zip([
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: "_rels/.rels", data: `<Relationships><Relationship Id="r1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<workbook ${NS}><sheets>${list.map(([n, s], i) => `<sheet name="${n}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ""} r:id="r${i + 1}"/>`).join("")}</sheets><definedNames>${names}</definedNames></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<Relationships>${list.map((_, i) => `<Relationship Id="r${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="t" Type="${R}/sharedStrings" Target="sharedStrings.xml"/>${wbRels}</Relationships>` },
    { name: "xl/sharedStrings.xml", data: `<sst ${NS}>${strings}</sst>` },
    ...parts,
  ]);
}
const rows = (...list) => `<sheetData>${list.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => { const a = `r="${String.fromCharCode(65 + c)}${i + 1}"`; return typeof v === "number" ? `<c ${a}><v>${v}</v></c>` : v.startsWith("=") ? `<c ${a}><f>${v.slice(1)}</f><v>9</v></c>` : `<c ${a} t="inlineStr"><is><t>${v}</t></is></c>`; }).join("")}</row>`).join("")}</sheetData>`;
const PLAIN = { Plan: { xml: rows(["Item", "Cost"], ["Tea", 3], ["Total", "=SUM(B2:B2)"]) }, Prices: { xml: rows(["P"], ["=Plan!B2*2"]) }, Old: { xml: rows(["x"]), hidden: true } };

test("a CSV becomes a new sheet named after the file, typed as a person would type it", async () => {
  const said = await ok("import_sheet", { path: put("July runs.csv", "Day,Km,Share\n2026-07-01,7.5,12%\n007,=1+2,\"a, b\"\n") }), id = idIn(said);
  assert.match(said, /^Made the sheet "July runs" \([\w-]+\) from July runs\.csv, 3 rows\n\/a\//);
  assert.match(said, /Tab: s1 “July runs” A1:C3/);
  assert.doesNotMatch(said, /Tell the user|undo_change/);
  const v = await values(id);
  assert.deepEqual(v.rows.slice(1), [["2026-07-01", "7.5", "12%"], ["007", "3", "a, b"]]);
  assert.deepEqual(v.formulas, { B3: "=1+2" });
  assert.equal((await client.call("GET", `/api/artifacts/${id}/sheet/versions`))[0].author.name, "Importer");
});

test("cells that stayed text among numbers are named, and a file from another country is told how to come in right", async () => {
  const few = put("few.csv", "Item,Amount,Phone\nRent,12.50,06-1234\nBikes,-  3,06-1235\nTax,n/a,06-1236\nTea,2,06-1237\nJam,4,06-1238\nOil,5,06-1239\nBell,6,06-1240\nTyre,7,06-1241\n");
  const said = await ok("import_sheet", { path: few });
  assert.match(said, /so a sum leaves them out: B3 “-  3”, B4 “n\/a”\./);
  assert.doesNotMatch(said, /country/);
  const plain = await ok("import_sheet", { path: put("plain.csv", "Item,Amount\nRent,1\nTotal,n/a\n") });
  assert.doesNotMatch(plain, /leaves|country/);

  // A Dutch file in a sheet of the US: its columns prove the day first (18/01) and the decimal comma (1.875,50), so it
  // comes in right as it is (viewer/sheet-read.js), and there is nothing to tell.
  const dutch = put("dutch.csv", "Export workshop\nDate;Item;Amount\n03/01/2026;Rent;-1.250,00\n18/01/2026;Bikes;1.875,50\n22/01/2026;Tea;22,10\n30/01/2026;Jam;1.412,75\n");
  const first = await ok("import_sheet", { path: dutch }), id = idIn(first);
  assert.doesNotMatch(first, /country|leaves/);
  await ok("edit_sheet", { id, ops: [{ op: "book.update", locale: "nl-NL" }] });
  const again = await ok("import_sheet", { path: dutch, id });
  assert.doesNotMatch(again, /country|leaves/);
  const tabs = Object.values((await client.call("GET", `/api/artifacts/${id}/sheet`)).sheets).map((s) => ["A3", "C3", "C4"].map((a) => s.cells[a].v));
  assert.deepEqual(tabs, [[46025, -1250, 1875.5], [46025, -1250, 1875.5]]);      // the 3rd of January
  // Kept as text because it was asked for: nothing to say.
  assert.doesNotMatch(await ok("import_sheet", { path: dutch, text: true }), /country|leaves/);
});

test("text: true keeps every field as it is written", async () => {
  const id = idIn(await ok("import_sheet", { path: put("codes.tsv", "Code\tNote\n007\t=1+2\n12%\t'=SUM(A1)\n"), text: true, title: "Codes" }));
  const v = await values(id);
  assert.deepEqual(v.rows, [["Code", "Note"], ["007", "=1+2"], ["12%", "=SUM(A1)"]]);
  assert.deepEqual(v.formulas, {});
  assert.equal((await client.call("GET", `/api/artifacts/${id}`)).title, "Codes");
});

test("rows somebody moves after the file came in, or after a first write, are noticed at the next write", async () => {
  const move = (id) => client.call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "rows.insert", at: 2 }], client: "page" });
  const late = (id, more = {}) => refused("set_cells", { id, at: "B3", values: [[99]], ...more }, /^Nothing was written: rows or columns/);
  const said = await ok("import_sheet", { path: put("stock.csv", "Item,Qty\nTea,3\nJam,9\n") }), id = idIn(said), base = /^base: (\S+)$/m.exec(said)[1];
  await move(id);
  await late(id);
  await late(id, { base });
  const { id: own } = JSON.parse(await ok("create_artifact", { type: "sheet", title: "Own" }));
  await ok("set_cells", { id: own, at: "A1", values: [["Item", "Qty"], ["Tea", 3], ["Jam", 9]] });
  await move(own);
  await ok("edit_sheet", { id: own, ops: [{ op: "sheet.add", name: "More" }] });      // names no cell, and isn't a read either
  await late(own);
  await ok("get_sheet", { id: own });
  await ok("set_cells", { id: own, at: "B4", values: [[99]] });
});

test("into a sheet that is there: an empty tab is filled, one that holds something never is", async () => {
  const { id } = JSON.parse(await ok("create_artifact", { type: "sheet", title: "Book" }));
  const a = put("a.csv", "A\n1\n"), b = put("Sheet1.csv", "B\n2\n");
  assert.match(await ok("import_sheet", { path: a, id, sheet: "Sheet1" }), /Added to "Book" .*a\.csv, 2 rows\n.*\nTab: s1 “Sheet1” A1:A2/);
  const said = await ok("import_sheet", { path: b, id, sheet: "Sheet1" });
  assert.match(said, /“Sheet1” holds something, so the file has a tab of its own/);
  assert.match(said, /tab “Sheet1” is now “Sheet1 2”/);
  assert.match(said, /To take it back: undo_change\./);
  assert.deepEqual((await info(id)).sheets.map((s) => [s.name, s.used]), [["Sheet1", "A1:A2"], ["Sheet1 2", "A1:A2"]]);
  assert.deepEqual((await values(id, "Sheet1")).rows, [["A"], ["1"]]);
  // a tab with no cells in it, but formats by rule or protection, is somebody's too
  await person(id, { op: "sheet.add", name: "Mine" }, { op: "protect.range", sheet: "Mine", range: "A1:B2" });
  assert.match(await ok("import_sheet", { path: a, id, sheet: "Mine" }), /“Mine” holds something/);
});

test("an Excel file's tabs go after the ones there, what has a taken name gets another, and one undo takes all of it back", async () => {
  const { id } = JSON.parse(await ok("create_artifact", { type: "sheet", title: "Budget" }));
  await person(id, { op: "sheet.rename", sheet: "Sheet1", name: "Plan" }, { op: "cells.set", sheet: "Plan", at: "A1", values: [["Mine"]] }, { op: "name.set", name: "Costs", ref: "Plan!A1:A1" });
  const before = await client.call("GET", `/api/artifacts/${id}/sheet`);
  const file = put("plan.xlsx", workbook(PLAIN, { names: '<definedName name="Costs">Plan!$B$2:$B$2</definedName><definedName name="Rate">0.21</definedName>' }));
  const said = await ok("import_sheet", { path: file, id });
  assert.match(said, /Tabs:\n- \w+ “Plan 2” A1:B3\n- \w+ “Prices” A1:A2\n- \w+ “Old” A1 \(hidden\)|A1:A1 \(hidden\)/);
  assert.match(said, /tab “Plan” is now “Plan 2”, name “Costs” is now “Costs_2”/);
  assert.match(said, /Tell the user:\n- The name “Rate”: only a name for a range/);
  assert.deepEqual((await values(id, "Prices")).formulas, { A2: "='Plan 2'!B2*2" });
  assert.deepEqual((await values(id, "Plan")).rows, [["Mine"]]);
  const [c] = (await client.call("GET", `/api/artifacts/${id}/agent`)).changes;
  assert.deepEqual([c.agent.name, c.writes], ["Importer", 1]);
  await ok("undo_change", { id });
  const now = await client.call("GET", `/api/artifacts/${id}/sheet`);
  assert.deepEqual([now.book, now.sheets], [before.book, before.sheets]);
});

test("tabs that read each other, and that a formula asked for before they were there, go back in one undo too", async () => {
  const { id } = JSON.parse(await ok("create_artifact", { type: "sheet", title: "Budget" }));
  await person(id, { op: "cells.set", sheet: "Sheet1", at: "A1", values: [["Mine", "=Data!A1"]] });
  const before = await client.call("GET", `/api/artifacts/${id}/sheet`);
  const file = put("both.xlsx", workbook({
    Summary: { xml: `<sheetData><row r="1"><c r="A1"><f>Data!A1*2</f><v>6</v></c><c r="B1"><v>1</v></c></row></sheetData>` },
    Data: { xml: `<sheetData><row r="1"><c r="A1"><v>3</v></c><c r="B1"><f>Summary!B1+1</f><v>2</v></c></row></sheetData>` },
  }));
  await ok("import_sheet", { path: file, id });
  assert.equal(String((await values(id, "Summary")).rows[0][0]), "6");
  await ok("undo_change", { id });
  const now = await client.call("GET", `/api/artifacts/${id}/sheet`);
  assert.deepEqual([now.book, now.sheets], [before.book, before.sheets]);
});

test("an Excel file takes the place of one empty tab, and its name", async () => {
  const id = idIn(await ok("import_sheet", { path: put("My plan.xlsx", workbook(PLAIN)) }));
  assert.equal((await client.call("GET", `/api/artifacts/${id}`)).title, "My plan");
  assert.deepEqual((await info(id)).sheets.map((s) => s.name), ["Plan", "Prices", "Old"]);
});

const FULL = workbook({
  Data: {
    xml: `${rows(["Item", "Qty"], ["Tea", 3], ["Jam", "=[2]Other!A1"])}<sheetProtection sheet="1" objects="1"/><autoFilter ref="A1:B3"/>
      <conditionalFormatting sqref="B2:B3"><cfRule type="dataBar" priority="1"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar></cfRule></conditionalFormatting>
      <conditionalFormatting sqref="A2:A3"><cfRule type="iconSet" priority="2"><iconSet><cfvo type="percent" val="0"/></iconSet></cfRule><cfRule type="aboveAverage" priority="3" stdDev="1"/></conditionalFormatting>
      <conditionalFormatting sqref="B2"><cfRule type="cellIs" operator="greaterThan" priority="4"><formula>2</formula></cfRule></conditionalFormatting>
      <dataValidations count="2"><dataValidation type="whole" sqref="B2:B3"><formula1>1</formula1></dataValidation><dataValidation type="list" sqref="C2"><formula1>"a,b"</formula1></dataValidation></dataValidations>
      <hyperlinks><hyperlink ref="A2" r:id="x"/></hyperlinks>`,
    rels: {
      table: ["../tables/table1.xml", `<table ${NS} id="1" name="T" displayName="Stock" ref="A1:B3"><tableColumns count="2"><tableColumn id="1" name="Item"/><tableColumn id="2" name="Qty"/></tableColumns></table>`],
      comments: ["../comments1.xml", `<comments ${NS}><commentList><comment ref="A2" authorId="0"><text><t>hi</t></text></comment></commentList></comments>`],
      drawing: ["../drawings/drawing1.xml", `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"><xdr:oneCellAnchor><xdr:pic/></xdr:oneCellAnchor><xdr:oneCellAnchor><xdr:sp macro=""/></xdr:oneCellAnchor></xdr:wsDr>`],
      pivotTable: ["../pivotTables/pivotTable1.xml", `<pivotTableDefinition ${NS}><location ref="F1:G4"/></pivotTableDefinition>`],
    },
  },
}, { strings: "<si><r><t>a </t></r><r><rPr><b/></rPr><t>bold</t></r></si>", wbRels: `<Relationship Id="v" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/>` });

test("what an Excel file held that didn't come in is all said, with where it was", async () => {
  const said = await ok("import_sheet", { path: put("full.xlsx", FULL) });
  for (const re of [/The formula on “Data” \(B3\): only the last value came in/, /The pivot table on “Data” \(F1:G4\)/, /The protection on “Data”/,
    /The icons by value on “Data” \(A2:A3\)/, /Some conditional formats on “Data” \(A2:A3\)/, /The check on what a cell may hold on “Data” \(B2:B3\)/, /The link on “Data” \(A2\)/,
    /The picture on “Data”/, /The shape on “Data”/, /The macros/]) assert.match(said, re);
  const { left, sheets } = readXlsx(FULL);
  assert.equal(left.length, 10, JSON.stringify(left, null, 1));      // and nothing that did come in: the colour rule, the bars, the dropdown, the comment, the table with its filter, words in their own style (test/sheet-looks.test.mjs)
  assert.deepEqual([sheets.s1.cf.map((f) => f.rule.show || f.rule.kind), sheets.s1.cells.A2.note], [["gt", "bars"], "hi"]);
  assert.deepEqual(sheets.s1.tables, [{ id: "t1", range: "A1:B3", header: true, name: "Stock" }]);
  assert.equal(sheets.s1.cells.C2.type, "dropdown");
  assert.deepEqual(readXlsx(workbook(PLAIN)).left, []);
});

test("a table that can't be one here is said, and so is what a filter was set to show", () => {
  const table = (ref, more = "") => workbook({ Data: { xml: rows(["Item", "Qty"], ["Tea", 3], ["Jam", 4]), rels: { table: ["../tables/table1.xml", `<table ${NS} id="1" name="T" displayName="Stock" ref="${ref}">${more}<tableColumns count="2"><tableColumn id="1" name="Item"/><tableColumn id="2" name="Qty"/></tableColumns></table>`] } } });
  const said = (f) => readXlsx(f).left.map((l) => `${l.what}: ${l.why}`);
  assert.deepEqual(said(table("A1:B3", '<autoFilter ref="A1:B3"/>')), []);
  assert.deepEqual(said(table("A1:B1")), ["The table “Stock” on “Data” (A1:B1): its cells came in as plain cells"]);
  assert.match(said(table("A1:B3", '<autoFilter ref="A1:B3"><filterColumn colId="0"><filters><filter val="Tea"/></filters></filterColumn></autoFilter>'))[0], /^What the filter of the table “Stock” on “Data” \(A1:B3\) was set to show: rows it hid/);
  const own = (more) => workbook({ Data: { xml: `${rows(["Item", "Qty"], ["Tea", 3])}<autoFilter ref="A1:B2">${more}</autoFilter>` } });
  assert.deepEqual(said(own("")), []);
  assert.match(said(own('<filterColumn colId="1"><filters><filter val="3"/></filters></filterColumn>'))[0], /^What the filter on “Data” \(A1:B2\) was set to show/);
});

test("the route tells the page too, and a person's import is the person's", async () => {
  const { id } = JSON.parse(await ok("create_artifact", { type: "sheet", title: "P" }));
  const r = await client.call("POST", `/api/artifacts/${id}/sheet/import?format=xlsx&name=full.xlsx&sheet=s1`, FULL, { type: "application/octet-stream" });
  assert.equal(r.left.length, 10);
  const c = await client.call("POST", `/api/artifacts/${id}/sheet/import?format=csv&name=run.csv&sheet=${r.sheets[0].id}`, Buffer.from("a\n1\n"), { type: "text/csv" });
  assert.equal((await info(id)).sheets.at(-1).name, "run");
  assert.equal(c.sheet, c.sheets[0].id);
  assert.equal((await client.call("GET", `/api/artifacts/${id}/sheet/versions`))[0].author.kind, "person");
});

test("refused before anything is made: other files, hidden ones, arguments that don't go together", async () => {
  const n = await artifacts(), csv = put("ok.csv", "a\n1\n"), x = put("ok.xlsx", workbook(PLAIN));
  await refused("import_sheet", { path: put("keys.env", "SECRET=1") }, /path takes an Excel \(\.xlsx\), CSV or TSV file, not keys\.env/);
  fs.mkdirSync(path.join(dir, ".secret"));
  await refused("import_sheet", { path: put(".secret/a.csv", "a\n1\n") }, /hidden/);
  fs.symlinkSync(path.join(dir, ".secret", "a.csv"), path.join(dir, "link.csv"));
  await refused("import_sheet", { path: path.join(dir, "link.csv") }, /hidden/);
  await refused("import_sheet", { path: path.join(dir, "none.csv") }, /there is no file/);
  await refused("import_sheet", { path: put("old.xls", "x") }, /save it as an Excel workbook \(\.xlsx\)/);
  await refused("import_sheet", { path: put("empty.csv", "") }, /empty\.csv is empty/);
  await refused("import_sheet", { path: put("deck.pptx", "x") }, /use import_(deck|file)/);
  await refused("import_sheet", { path: put("site.zip", "x") }, /use import_(design|file)/);
  await refused("import_design", { path: x }, /ok\.xlsx is a spreadsheet: use import_(sheet|file)/);
  await refused("import_deck", { path: csv }, /use import_(sheet|file)/);
  await refused("import_design", { path: path.join(dir, "deck.pptx") }, /use import_(deck|file)/);
  await refused("import_sheet", { path: csv, sheet: "Sheet1" }, /id names/);
  await refused("import_sheet", { path: x, text: true }, /an Excel file brings each value as it is stored/);
  const { id } = JSON.parse(await ok("create_artifact", { type: "doc", title: "D" }));
  await refused("import_sheet", { path: csv, id }, /is not a sheet: id names the sheet the file.s tabs go into/);
  // a file that turns out not to be one: the new sheet goes again
  await refused("import_sheet", { path: put("fake.xlsx", "hello") }, /not an Excel file/);
  assert.equal(await artifacts(), n + 1);
  const hosted = makeTools({ client, link: (p) => p, agent: () => "A", platform: "hosted" });
  await assert.rejects(hosted.call("import_sheet", { path: csv }), /can't be read from here: send it in the call/);
});

test("from the shell: import with --into, --sheet and --text, and export of one tab", async () => {
  const made = await cli("import", put("stock.csv", "Code\n007\n"), "The", "stock", "--text");
  assert.equal(made.code, 0, made.err);
  assert.match(made.out, /Made the sheet "The stock"/);
  const id = idIn(made.out);
  const more = await cli("import", put("plan2.xlsx", workbook(PLAIN)), "--into", id);
  assert.match(more.out, /“Prices” A1:A2[\s\S]*openrender undo [\w-]+ --last 1 takes it back/i);
  assert.match((await cli("import", path.join(dir, "stock.csv"), "--into", id, "--sheet", "nope")).err, /nope/);
  assert.match((await cli("import", path.join(dir, "site.zip"), "--into", id)).err, /--into, --sheet and --text are for/);
  const to = await cli("export", id, "csv", "--sheet", "Plan", "--to", path.join(dir, "out.csv"));
  assert.equal(fs.readFileSync(to.out.trim().split("\n")[0], "utf8"), "Item,Cost\r\nTea,3\r\nTotal,3\r\n");
  const saved = await ok("export_artifact", { id, format: "tsv", sheet: "Prices", path: path.join(dir, "p.tsv") });
  assert.match(saved, /p\.tsv/);
  assert.equal(fs.readFileSync(path.join(dir, "p.tsv"), "utf8").trim(), "P\n6");
  await refused("export_artifact", { id, format: "csv", sheet: "Nope" }, /Nope/);
  await refused("export_artifact", { id, format: "xlsx", sheet: "Plan" }, /every tab/);
});

test("notes, links, a tab's colour and how it prints come along, and an agent reads the notes and links", async () => {
  const f = workbook({ Data: {
    xml: `${rows(["Rent", 950])}<hyperlinks><hyperlink ref="A1" r:id="l1"/></hyperlinks><pageSetup orientation="landscape"/>`.replace(/^/, ""),
    rels: { comments: ["../comments1.xml", `<comments ${NS}><commentList><comment ref="B1" authorId="0"><text><t>Up from May.\nAsk Mia</t></text></comment></commentList></comments>`] },
  } });
  const id = idIn(await ok("import_sheet", { path: put("notes.xlsx", f) }));
  await ok("edit_sheet", { id, ops: [{ op: "cells.format", range: "A1", link: "example.com" }, { op: "sheet.color", color: "#2f9e5b" }] });
  const { book } = await client.call("GET", `/api/artifacts/${id}/sheet`);
  assert.deepEqual([book.sheets[0].print, book.sheets[0].color], [{ side: "landscape" }, "#2f9e5b"]);
  const said = await ok("get_sheet", { id });
  assert.match(said, /Notes: B1 “Up from May\. ⏎ Ask Mia”/);
  assert.match(said, /Links: A1 https:\/\/example\.com/);
  assert.doesNotMatch(await ok("get_sheet", { id, range: "C1:D4" }), /Notes:|Links:/);
});

test("next month's CSV into a tab copied from last month's and emptied: its sums and pivot table count it, rows of last month's tab stay out and that is said", async () => {
  const jan = "Day,Shop,Total\n2026-01-28,Market,24\n2026-01-29,Bakery,80\n2026-01-30,Market,135\n", feb = "Day,Shop,Total\n2026-01-30,Market,135\n2026-02-01,market,10\n2026-02-02,Bakery,20\n2026-02-03,Bakery,30\n2026-02-04,Market,40\n";
  const id = idIn(await ok("import_sheet", { path: put("january.csv", jan) })), s1 = (await info(id)).sheets[0];
  await person(id, { op: "sheet.rename", sheet: s1.id, name: "January" }); await person(id, { op: "cells.set", at: "F1", values: [["=SUM(C2:C4)"]] }); await person(id, { op: "pivot.add", from: "January!A1:C4", rows: ["Shop"], values: [{ field: "Total", agg: "sum" }], at: "January!H1" });
  await ok("edit_sheet", { id, ops: [{ op: "sheet.duplicate", sheet: s1.id, id: "feb", name: "February" }, { op: "cells.clear", sheet: "feb", range: "A2:C4", what: "contents" }] });
  const said = await ok("import_sheet", { path: put("february.csv", feb), id, sheet: "February" });
  assert.match(said, /Added 4 rows of february\.csv to the list on “February” of [^\n]+, rows 2 to 5/); assert.match(said, /1 row of it is on “January” already, day and all, and stayed out/); assert.match(said, /“market” is written “Market”/);
  const shows = async (sheet, range) => (await client.call("GET", `/api/artifacts/${id}/sheet/values?range=${range}&sheet=${sheet}`)).rows;
  assert.equal((await shows("feb", "F1:F1"))[0][0], "100"); assert.deepEqual(await shows("feb", "H2:I4"), [["Bakery", "50"], ["Market", "50"], ["Total", "100"]]);
  assert.equal((await shows(s1.id, "F1:F1"))[0][0], "239");
});

test("next month's CSV into the list a tab holds: an agent hears it could, does it with sheet, and is told what to ask", async () => {
  const jan = "Order,Customer,Total\nO-1,Ada Brook,24\nO-2,Ben Castell,80\nO-3,Ada Brook,135\n", feb = "Order,Customer name,Channel,Total\nO-3,Ada Brook,Web,130\nO-4,Ada Brooke,Web,12\nO-5,Ben Castell,Shop,45\nO-2,Ben Castell,Shop,80\n";
  const id = idIn(await ok("import_sheet", { path: put("orders.csv", jan) }));
  await person(id, { op: "cells.set", at: "F1", values: [["=SUM(C2:C4)"]] });
  const s1 = (await info(id)).sheets[0];
  const first = await ok("import_sheet", { path: put("february.csv", feb), id });
  assert.match(first, new RegExp(`Its columns are those of the list on “${s1.name}” \\(A1:C4\\)[^]*sheet "${s1.id}"`));
  await ok("undo_change", { id });
  const said = await ok("import_sheet", { path: put("february.csv", feb), id, sheet: s1.id });
  assert.match(said, /Added 2 rows of february\.csv to the list on “[^”]+” of [^\n]+, rows 5 to 6/);
  assert.match(said, /1 row of it was in the list already/);
  assert.match(said, /row 4 \(O-3\): Total is 135, 130 in the file/);
  assert.match(said, /“Customer name” went in “Customer”/); assert.match(said, /“Channel” is a new column/); assert.match(said, /“Ada Brooke” \(1 row\)[^\n]*ask the user/); assert.match(said, /take the new rows in: [^\n]*!F1/);
  const m = await client.call("GET", `/api/artifacts/${id}/sheet`), c = m.sheets[s1.id].cells;
  assert.deepEqual([c.F1?.f ?? c.G1?.f, c.A5.v, c.B6.v, c.C6.v, c.C4.v, m.book.sheets.length], ["=SUM(C2:C6)", "O-4", "Ben Castell", 45, 135, 1]);
  // read, and nothing brought in: what the page asks with
  const seen = await client.call("POST", `/api/artifacts/${id}/sheet/import?format=csv&look=1`, Buffer.from(feb), { type: "text/csv" });
  assert.deepEqual(seen.tabs[0].rows[1], ["O-3", "Ada Brook", "Web", "130"]);
  assert.equal((await info(id)).sheets.length, 1);
});

test("next month's Excel file into the list a tab holds: heard, done with sheet, the file's other tabs named, one undo", async () => {
  const jan = { Orders: { xml: rows(["Order", "Customer", "Total"], ["O-1", "Ada", 24], ["O-2", "Ben", 80], ["O-3", "Ada", 135]) } };
  // (its names under a title, one new column, one row that was there)
  const feb = { Notes: { xml: rows(["Made by the shop's till"], ["Second line"]) }, February: { xml: rows(["Orders of February"], ["Order", "Customer", "Channel", "Total"], ["O-3", "Ada", "Web", 135], ["O-4", "Cas", "Web", 12], ["O-5", "Ben", "Shop", 45.5]) } };
  const id = idIn(await ok("import_sheet", { path: put("jan.xlsx", workbook(jan)), title: "Orders" })), s1 = (await info(id)).sheets[0];
  await person(id, { op: "sheet.add", name: "Overview" }, { op: "cells.set", sheet: "Overview", at: "A1", values: [["=SUM(Orders!C2:C4)"]] });
  const first = await ok("import_sheet", { path: put("feb.xlsx", workbook(feb)), id });
  assert.match(first, new RegExp(`The columns of its “February” are those of the list on “Orders” \\(A1:C4\\)[^]*sheet "${s1.id}"`));
  await ok("undo_change", { id });
  assert.equal((await info(id)).sheets.length, 2);
  const said = await ok("import_sheet", { path: put("feb.xlsx", workbook(feb)), id, sheet: "Orders" });
  assert.match(said, /Added 2 rows of feb\.xlsx to the list on “Orders” of [^\n]+, rows 5 to 6/);
  assert.match(said, /Only its tab “February” was read: “Notes” stayed out/);
  assert.match(said, /1 row of it was in the list already/); assert.match(said, /“Channel” is a new column/); assert.match(said, /take the new rows in: Overview!A1/);
  const m = await client.call("GET", `/api/artifacts/${id}/sheet`), c = m.sheets[s1.id].cells;
  assert.deepEqual([c.A5.v, c.C6.v, c.D6.v, m.book.sheets.length, Object.values(m.sheets).find((x) => x.cells.A1?.f).cells.A1.f], ["O-4", 45.5, "Shop", 2, "=SUM(Orders!C2:C6)"]);
  await ok("undo_change", { id });
  assert.equal((await client.call("GET", `/api/artifacts/${id}/sheet`)).sheets[s1.id].cells.A5, undefined);
  await refused("import_sheet", { path: put("other.xlsx", workbook(PLAIN)), id, sheet: "Orders" }, /no tab of the file has the columns of a list on “Orders”/);
});
