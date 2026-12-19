// A strict reader for the Excel files we write, for the tests: there is no Excel here, so it checks what makes Excel
// refuse or repair a file.
import assert from "node:assert/strict";
import { unzip } from "../lib/zip.mjs";

// Well formed XML: one declaration at most, one root, tags that nest and close, quoted attributes without repeats,
// only the five named entities and numeric ones, no stray < or &.
export function checkXml(name, text) {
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
export function checkPackage(buf) {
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
  for (const n of names.filter((x) => /worksheets\/[^/]+\.xml$/.test(x))) checkSheet(n, files[n].toString("utf8"), names);
  return files;
}

// A worksheet: its parts in the schema's order, rows and cells in order and each once, array formulas and merges apart,
// and only the error codes a file may hold.
const ORDER = ["dimension", "sheetViews", "sheetFormatPr", "cols", "sheetData", "mergeCells", "pageMargins", "drawing"];
function checkSheet(name, xml, names) {
  const top = [...xml.replace(/^<\?xml[^>]*>\s*/, "").replace(/<sheetData>[\s\S]*<\/sheetData>/, "<sheetData/>").matchAll(/<(dimension|sheetViews|sheetFormatPr|cols|sheetData|mergeCells|pageMargins|drawing)\b/g)].map((m) => ORDER.indexOf(m[1]));
  assert.deepEqual(top, [...top].sort((a, b) => a - b), `${name}: its parts are out of order`);
  const num = (a) => { const m = /^([A-Z]+)(\d+)$/.exec(a); assert.ok(m, `${name}: ${a} is no cell`); return [Number(m[2]), [...m[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)]; };
  const box = (t) => { const [a, b = a] = t.split(":").map(num); return { r1: a[0], c1: a[1], r2: b[0], c2: b[1] }; };
  let lr = 0;
  for (const row of xml.matchAll(/<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    assert.ok(Number(row[1]) > lr, `${name}: row ${row[1]} out of order`); lr = Number(row[1]);
    let lc = 0;
    for (const c of row[2].matchAll(/<c r="([A-Z]+\d+)"/g)) { const [r, k] = num(c[1]); assert.equal(r, lr, `${name}: ${c[1]} in row ${lr}`); assert.ok(k > lc, `${name}: ${c[1]} out of order`); lc = k; }
  }
  const areas = [...xml.matchAll(/<f t="array" ref="([^"]+)"/g), ...xml.matchAll(/<mergeCell ref="([^"]+)"/g)].map((m) => box(m[1]));
  areas.forEach((a, i) => areas.slice(i + 1).forEach((b) => assert.ok(a.r2 < b.r1 || a.r1 > b.r2 || a.c2 < b.c1 || a.c1 > b.c2, `${name}: array formulas or merges overlap`)));
  if (/ cm="/.test(xml)) assert.ok(names.includes("xl/metadata.xml"), `${name}: cm without xl/metadata.xml`);
  for (const m of xml.matchAll(/<c [^>]*t="e"[^>]*>(?:<f[^>]*>[^<]*<\/f>)?<v>([^<]*)<\/v>/g)) assert.match(m[1], /^#(DIV\/0!|REF!|NAME\?|VALUE!|N\/A|NUM!|NULL!)$/, `${name}: ${m[1]} is no error a file holds`);
}
