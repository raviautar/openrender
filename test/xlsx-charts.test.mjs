// Charts and pivot tables in the Excel file: each chart goes out as a native Excel chart (DrawingML parts, rels and
// content types, anchored where it sits) and comes back as ours; a pivot table goes out as its values with a note,
// and a PIVOT formula in an uploaded file opens as a working pivot. No Excel here, so a strict reader checks the
// file: the zip opens, every part a relationship or a content type names exists, and every XML part is well formed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { xlsx, readXlsx } from "../lib/xlsx.mjs";
import { chartFrom } from "../lib/xlsx-charts.mjs";
import { zip, unzip } from "../lib/zip.mjs";
import { CHART_TYPES } from "../viewer/sheet-ops.js";

// ---------- a strict reader

// Well formed XML: one declaration at most, one root, tags that nest and close, quoted attributes without repeats,
// only the five named entities and numeric ones, no stray < or &.
function checkXml(name, text) {
  let s = text;
  if (s.startsWith("﻿")) s = s.slice(1);
  let i = 0;
  const fail = (m) => assert.fail(`${name}: ${m} near ${JSON.stringify(s.slice(Math.max(0, i - 40), i + 40))}`);
  const stack = [];
  let roots = 0;
  const NAME = /^[A-Za-z_][\w.\-]*(?::[A-Za-z_][\w.\-]*)?/;
  const text0 = (t) => { if (/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(t)) fail("a bare &"); if (t.includes("<")) fail("a bare <"); };
  if (s.startsWith("<?xml")) { const e = s.indexOf("?>"); if (e < 0) fail("an open declaration"); i = e + 2; }
  while (i < s.length) {
    const lt = s.indexOf("<", i);
    const chunk = lt < 0 ? s.slice(i) : s.slice(i, lt);
    if (chunk.trim() && !stack.length) fail("text outside the root");
    text0(chunk);
    if (lt < 0) break;
    i = lt;
    if (s.startsWith("<!--", i)) { const e = s.indexOf("-->", i); if (e < 0) fail("an open comment"); i = e + 3; continue; }
    if (s.startsWith("<![CDATA[", i)) { const e = s.indexOf("]]>", i); if (e < 0) fail("open CDATA"); i = e + 3; continue; }
    if (s.startsWith("<?", i)) fail("a processing instruction after the start");
    const gt = s.indexOf(">", i);
    if (gt < 0) fail("an open tag");
    const tag = s.slice(i + 1, gt);
    i = gt + 1;
    if (tag.startsWith("/")) {
      const n = tag.slice(1).trim();
      if (stack.pop() !== n) fail(`</${n}> closes nothing open`);
      continue;
    }
    const selfClose = tag.endsWith("/");
    const body = selfClose ? tag.slice(0, -1) : tag;
    const m = NAME.exec(body);
    if (!m) fail("a tag without a name");
    const rest = body.slice(m[0].length);
    const seen = new Set();
    const attrRe = /\s+([A-Za-z_][\w.\-:]*)\s*=\s*("([^"<]*)"|'([^'<]*)')/y;
    let k = 0;
    while (k < rest.length) {
      if (/^\s*$/.test(rest.slice(k))) break;
      attrRe.lastIndex = k;
      const a = attrRe.exec(rest);
      if (!a) fail(`a bad attribute in <${m[0]}>`);
      if (seen.has(a[1])) fail(`${a[1]} twice in <${m[0]}>`);
      seen.add(a[1]);
      text0(a[3] ?? a[4]);
      k = attrRe.lastIndex;
    }
    if (!stack.length) { roots++; if (roots > 1) fail("two roots"); }
    if (!selfClose) stack.push(m[0]);
  }
  if (stack.length) fail(`<${stack.at(-1)}> never closes`);
  if (roots !== 1) fail("no root");
}

// The package: every XML part well formed, every relationship's target there, every part with a content type, and
// every override naming a part that exists.
function checkPackage(buf) {
  const files = unzip(buf);
  const names = Object.keys(files);
  for (const n of names) if (/\.(xml|rels)$/.test(n)) checkXml(n, files[n].toString("utf8"));
  const types = files["[Content_Types].xml"].toString("utf8");
  const defaults = [...types.matchAll(/<Default Extension="([^"]+)"/g)].map((m) => m[1]);
  const overrides = [...types.matchAll(/<Override PartName="\/([^"]+)"/g)].map((m) => m[1]);
  for (const o of overrides) assert.ok(names.includes(o), `content type for a missing part ${o}`);
  for (const n of names) if (n !== "[Content_Types].xml") assert.ok(overrides.includes(n) || defaults.includes(n.split(".").pop()), `${n} has no content type`);
  for (const n of names.filter((x) => x.endsWith(".rels"))) {
    const dir = n.replace(/_rels\/[^/]*\.rels$/, "");
    for (const m of files[n].toString("utf8").matchAll(/<Relationship\b[^>]*\bTarget="([^"]+)"[^>]*>/g)) {
      if (/TargetMode="External"/.test(m[0])) continue;
      const parts = (m[1].startsWith("/") ? m[1].slice(1) : dir + m[1]).split("/");
      const out = [];
      for (const p of parts) { if (p === "..") out.pop(); else if (p && p !== ".") out.push(p); }
      assert.ok(names.includes(out.join("/")), `${n} names ${m[1]}, which isn't in the file`);
    }
  }
  return files;
}

// ---------- the sheet

function training() {
  const model = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(model, [
    { op: "cells.set", at: "A1", values: [["Week", "Run km", "Swim km"], ["Oct 5", 22, 4], ["Oct 12", 28, 5], ["Oct 19", 25, 6], ["Total", "=SUM(B2:B4)", "=SUM(C2:C4)"]] },
    { op: "cols.resize", at: "B", size: 140 },
  ]);
  return model;
}

test("the strict reader catches what Excel would refuse", () => {
  assert.throws(() => checkXml("x", "<a><b></a></b>"), /closes nothing open/);
  assert.throws(() => checkXml("x", "<a x='1' x='2'/>"), /twice/);
  assert.throws(() => checkXml("x", "<a>R&D</a>"), /bare &/);
  assert.throws(() => checkXml("x", "<a/><b/>"), /two roots/);
  const bad = zip([{ name: "[Content_Types].xml", data: '<Types xmlns="x"><Default Extension="xml" ContentType="a"/><Default Extension="rels" ContentType="b"/></Types>' }, { name: "_rels/.rels", data: '<Relationships xmlns="x"><Relationship Id="r" Type="t" Target="xl/missing.xml"/></Relationships>' }]);
  assert.throws(() => checkPackage(bad), /isn't in the file/);
});

test("two charts go out as Excel charts, anchored where they sit, with titles, series names, legends and our colours", () => {
  const m = training();
  applySheetOps(m, [
    { op: "chart.add", type: "bar", range: "A1:C4", title: "Kilometres a week", at: "E2", dx: 6, dy: 4, w: 480, h: 260, id: "ch1" },
    { op: "chart.add", type: "line", range: "A1:B4", at: "E20", legend: false, id: "ch2" },
  ]);
  const e = createEngine(m);
  const files = checkPackage(xlsx(m, { value: e.value, engine: e }));
  for (const n of ["xl/drawings/drawing1.xml", "xl/drawings/_rels/drawing1.xml.rels", "xl/charts/chart1.xml", "xl/charts/chart2.xml", "xl/worksheets/_rels/sheet1.xml.rels"]) assert.ok(files[n], n);
  const sheet = files["xl/worksheets/sheet1.xml"].toString();
  assert.match(sheet, /<drawing r:id="rId1"\/><\/worksheet>$/);
  const c1 = files["xl/charts/chart1.xml"].toString();
  assert.match(c1, /<c:barChart><c:barDir val="col"\/><c:grouping val="clustered"\/>/);
  assert.match(c1, /<a:t>Kilometres a week<\/a:t>/);
  assert.match(c1, /<c:tx><c:strRef><c:f>Sheet1!\$B\$1<\/c:f>.*<c:v>Run km<\/c:v>/);
  assert.match(c1, /<c:cat><c:strRef><c:f>Sheet1!\$A\$2:\$A\$4<\/c:f>/);
  assert.match(c1, /<c:val><c:numRef><c:f>Sheet1!\$C\$2:\$C\$4<\/c:f>.*<c:v>6<\/c:v>/);
  assert.match(c1, /<a:srgbClr val="3D6DF2"\/>.*<a:srgbClr val="F08C3A"\/>/);
  assert.match(c1, /<c:legend>/);
  assert.doesNotMatch(files["xl/charts/chart2.xml"].toString(), /<c:legend>/);
  const d = files["xl/drawings/drawing1.xml"].toString();
  assert.match(d, /<xdr:from><xdr:col>4<\/xdr:col><xdr:colOff>57150<\/xdr:colOff><xdr:row>1<\/xdr:row><xdr:rowOff>38100<\/xdr:rowOff><\/xdr:from>/);
  assert.match(d, /<a:ext cx="4572000" cy="2476500"\/>/);
  const types = files["[Content_Types].xml"].toString();
  assert.match(types, /drawingml\.chart\+xml/);
  assert.match(types, /officedocument\.drawing\+xml/);
});

test("each chart type goes out and comes back as itself", () => {
  const m = training();
  const ops = CHART_TYPES.map((type, i) => ({ op: "chart.add", type, range: type === "pie" ? "A1:B4" : "A1:C4", at: `E${2 + i * 15}`, title: `A ${type} chart`, id: `c${i}`, ...(type === "area" ? { stacked: true } : {}) }));
  ops.push({ op: "chart.add", type: "column", range: "A1:C4", stacked: true, at: "M2", id: "cs" });
  applySheetOps(m, ops);
  const e = createEngine(m);
  const buf = xlsx(m, { value: e.value, engine: e });
  checkPackage(buf);
  const back = readXlsx(buf).sheets.s1.charts;
  assert.equal(back.length, CHART_TYPES.length + 1);
  for (const ch of m.sheets.s1.charts) {
    const b = back.find((x) => x.id === ch.id);
    assert.ok(b, ch.id);
    for (const k of ["type", "range", "at", "dx", "dy", "w", "h", "title", "legend", "stacked"]) assert.deepEqual(b[k], ch[k], `${ch.type}.${k}`);
  }
});

test("a chart part another program wrote reads as ours", () => {
  // a chart part as another program writes it: a two-cell anchor, a stacked bar across, no frame size of ours
  const ch = chartFrom('<c:chartSpace><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>Hours</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:barChart><c:barDir val="bar"/><c:grouping val="stacked"/><c:ser><c:tx><c:strRef><c:f>\'Log book\'!$B$1</c:f></c:strRef></c:tx><c:cat><c:strRef><c:f>\'Log book\'!$A$2:$A$9</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>\'Log book\'!$B$2:$B$9</c:f></c:numRef></c:val></c:ser></c:barChart></c:plotArea><c:legend/></c:chart></c:chartSpace>');
  assert.deepEqual(ch, { type: "column", stacked: true, range: "A1:B9", title: "Hours" });
});

test("a pivot table goes out as its values, bold where it is bold, with a note naming its data", () => {
  const m = training();
  const e = createEngine(m);
  applySheetOps(m, [{ op: "pivot.add", from: "Sheet1!A1:C4", rows: ["Week"], values: ["Run km"], id: "pv" }], { values: () => e.value });
  e.rebuild();
  const buf = xlsx(m, { value: e.value, engine: e });
  const files = checkPackage(buf);
  assert.doesNotMatch(files["xl/worksheets/sheet2.xml"].toString(), /PIVOT/);
  const back = readXlsx(buf).sheets.s2.cells;
  assert.deepEqual(back.A1, { s: { b: true }, v: "Week" });
  assert.deepEqual(back.B2, { s: { b: true }, v: 75 });
  assert.deepEqual(back.A3, { v: "Oct 12" });
  assert.equal(back.A7.v, "Pivot table of Sheet1!A1:C4");
});

test("a PIVOT formula in an uploaded file (as Claude's sheets write one) opens as a working pivot", () => {
  const m = training();
  m.book.sheets.push({ id: "p", name: "Pivot table" });
  m.sheets.p = emptySheet();
  // the formula with its last values in the cells it spilled into, as a file holds them
  m.sheets.p.cells = { A1: { f: '=PIVOT(,"rows",Sheet1!$A$1:$A$4,"sum",Sheet1!$C$1:$C$4)' }, B1: { v: "Sum of Swim km" }, A2: { v: "Total" }, B2: { v: 15 }, A3: { v: "Oct 12" }, B3: { v: 5 }, A4: { v: "Oct 19" }, B4: { v: 6 }, A5: { v: "Oct 5" }, B5: { v: 4 } };
  const plain = createEngine({ book: m.book, sheets: { s1: m.sheets.s1, p: emptySheet() } });
  const buf = xlsx(m, { value: plain.value });   // no engine: the formula goes out as it is
  const files = checkPackage(buf);
  assert.match(files["xl/worksheets/sheet2.xml"].toString(), /<f>PIVOT\(,&quot;rows&quot;,Sheet1!\$A\$1:\$A\$4/);
  const back = readXlsx(buf);
  assert.deepEqual(Object.keys(back.sheets.s2.cells), ["A1"]);
  const e = createEngine(back);
  assert.equal(e.show("s2", 1, 1).text, "15");
  assert.equal(e.show("s2", 4, 0).text, "Oct 5");
  // _xludf. (Excel's mark on a function it doesn't know) is dropped
  const files2 = unzip(buf);
  files2["xl/worksheets/sheet2.xml"] = Buffer.from(files2["xl/worksheets/sheet2.xml"].toString().replace("<f>PIVOT(", "<f>_xludf.PIVOT("));
  const back2 = readXlsx(zip(Object.entries(files2).map(([name, data]) => ({ name, data }))));
  assert.match(back2.sheets.s2.cells.A1.f, /^=PIVOT\(/);
});
