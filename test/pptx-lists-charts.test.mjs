// A deck that goes out to PowerPoint and comes back: a list stays one box with real bullets, a chart goes as a
// PowerPoint chart with its numbers (and comes back with them, the same way round), capitals from the style go as a
// style. The writer alone, then a real slide measured in a browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pptx } from "../lib/pptx.mjs";
import { unzip } from "../lib/zip.mjs";
import { readPptx } from "../lib/pptx-read.mjs";
import { chartSvg } from "../viewer/sheet-chart.js";
import { findBrowser } from "../lib/thumbs.mjs";
import { startServer } from "./helpers.mjs";

const when = new Date(2026, 0, 1);
const run = (text, more = {}) => ({ runs: [{ text, font: "Public Sans", size: 32, ...more }] });
const spec = (type, labels, series, more = {}) => ({ type, labels, series, ...more });
const chartsOf = (html) => [...html.matchAll(/data-oa-chart="([^"]*)"/g)].map((m) => JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&")));
const shapes = (xml) => (xml.match(/<p:sp>/g) || []).length;

test("a list goes as one text box, a paragraph each with its own bullet, indent and room above", () => {
  const list = { kind: "text", column: true, x: 100, y: 200, w: 800, h: 300, size: 32, align: "left", bullet: null, pad: [0, 0, 0, 0], valign: "start", paras: [
    { ...run("Tyres for every bike"), bullet: "disc", indent: 0, size: 32 },
    { ...run("Front and back", { size: 28 }), bullet: "circle", indent: 40, size: 28, before: 8 },
    { ...run("Brakes next"), bullet: "disc", indent: 0, size: 32, before: 12 },
    { ...run("Own mark"), bullet: '"– "', indent: 0, size: 32, before: 12 },
  ] };
  const steps = { kind: "text", column: true, x: 100, y: 600, w: 800, h: 200, size: 32, align: "left", bullet: null, pad: [0, 0, 0, 0], valign: "start", paras: [
    { ...run("One"), bullet: "decimal", start: 1, indent: 0 },
    { ...run("Two"), bullet: "decimal", start: 2, indent: 0, before: 6 },
    { ...run("Four"), bullet: "decimal", start: 4, indent: 0, before: 6 },
  ] };
  const s = unzip(pptx({ w: 1920, h: 1080, when, slides: [{ items: [list, steps] }] }))["ppt/slides/slide1.xml"].toString();
  assert.equal(shapes(s), 2, "two lists, two boxes");
  const box = s.slice(0, s.indexOf("</p:sp>"));
  assert.equal((box.match(/<a:p>/g) || []).length, 4);
  assert.equal((box.match(/<a:buChar char="•"\/>/g) || []).length, 2);
  assert.match(box, /<a:buChar char="◦"\/>/);
  assert.match(box, /<a:buChar char="–"\/>/, "a marker of its own stays that marker");
  assert.match(box, /<a:pPr lvl="1"[^>]*marL="\d+" indent="-\d+"/, "the item further in is a level down, as PowerPoint's Tab makes it");
  assert.match(box, /<a:spcBef><a:spcPts val="400"\/><\/a:spcBef>/, "8 px above it is 4 pt");
  assert.match(box, /sz="1400"[\s\S]*<a:t>Front and back<\/a:t>/);
  const nums = s.slice(s.indexOf("</p:sp>"));
  assert.equal((nums.match(/<a:buAutoNum type="arabicPeriod"\/>/g) || []).length, 2, "one and two count on by themselves");
  assert.match(nums, /<a:buAutoNum type="arabicPeriod" startAt="4"\/>/, "a number that skips says where it starts");
});

test("capitals from the style go as a style: the words stay as written", () => {
  const s = unzip(pptx({ w: 1920, h: 1080, when, slides: [{ items: [
    { kind: "text", x: 0, y: 0, w: 800, h: 80, size: 32, paras: [{ runs: [{ text: "Where we stand", font: "Public Sans", size: 32, caps: true }] }] },
  ] }] }))["ppt/slides/slide1.xml"].toString();
  assert.match(s, /<a:rPr[^>]* cap="all"[^>]*>[\s\S]*<a:t>Where we stand<\/a:t>/);
  assert.doesNotMatch(s, /WHERE WE STAND/);
});

test("a chart goes as a PowerPoint chart with its numbers in a workbook, and comes back the same", () => {
  const charts = [
    spec("bar", ["Jan", "Feb", "Mar"], [{ name: "North", values: [12400, 13900, 16100] }, { name: "South", values: [10100, null, 12900] }], { title: "Rides a month" }),
    spec("column", ["Lock", "Lights", "Tyres"], [{ name: "Repairs", values: [41, 96, 412] }]),
    spec("pie", ["Card", "App", "Cash"], [{ name: "Share", values: [52, 33, 15] }]),
    spec("line", ["Q1", "Q2", "Q3"], [{ name: "Minutes", values: [18.5, 19, 21.25] }]),
  ];
  const items = charts.map((c, i) => ({ kind: "chart", chart: c, x: 100 + i * 400, y: 100, w: 380, h: 300, fontPx: 24, alt: `Chart ${i}` }));
  const buf = pptx({ w: 1920, h: 1080, when, slides: [{ items }] });
  const parts = unzip(buf);
  const slide = parts["ppt/slides/slide1.xml"].toString(), rels = parts["ppt/slides/_rels/slide1.xml.rels"].toString(), types = parts["[Content_Types].xml"].toString();
  assert.equal((slide.match(/<p:graphicFrame>[\s\S]*?drawingml\/2006\/chart/g) || []).length, 4);
  for (let n = 1; n <= 4; n++) {
    assert.match(rels, new RegExp(`relationships/chart" Target="../charts/chart${n}.xml"`));
    assert.match(types, new RegExp(`PartName="/ppt/charts/chart${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart\\+xml"`));
    assert.match(parts[`ppt/charts/_rels/chart${n}.xml.rels`].toString(), new RegExp(`relationships/package" Target="../embeddings/Microsoft_Excel_Worksheet${n}.xlsx"`));
    assert.match(parts[`ppt/charts/chart${n}.xml`].toString(), /<c:externalData r:id="rId1">/);
    // Edit Data opens a real workbook with the numbers in it
    const book = unzip(parts[`ppt/embeddings/Microsoft_Excel_Worksheet${n}.xlsx`]);
    assert.ok(book["xl/workbook.xml"] && book["[Content_Types].xml"]);
    for (const v of charts[n - 1].series[0].values.filter((v) => v != null)) assert.match(book["xl/worksheets/sheet1.xml"].toString(), new RegExp(`<v>${v}</v>`));
  }
  assert.match(types, /Extension="xlsx" ContentType="application\/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/);
  assert.match(parts["ppt/charts/chart1.xml"].toString(), /<c:barDir val="col"\/>[\s\S]*<c:v>12400<\/c:v>/);
  assert.match(parts["ppt/charts/chart1.xml"].toString(), /<a:defRPr sz="1200"\/>/, "its words as big as on the slide");
  // bars across read top down, as here
  assert.match(parts["ppt/charts/chart2.xml"].toString(), /<c:barDir val="bar"\/>[\s\S]*<c:catAx>[\s\S]*<c:orientation val="maxMin"\/>/);
  // and back in: the same kinds, labels, numbers and order
  const back = chartsOf(readPptx(buf).slides[0].html);
  assert.equal(back.length, 4);
  back.forEach((b, i) => {
    assert.equal(b.type, charts[i].type, charts[i].type);
    assert.deepEqual(b.labels, charts[i].labels, charts[i].type);
    assert.deepEqual(b.series.map((s) => [s.name, s.values]), charts[i].series.map((s) => [s.name, s.values]), charts[i].type);
  });
});

const browser = findBrowser();
test("a slide measured in a browser: its list is one box, its chart a chart, a bars-and-line chart a named picture", { skip: browser ? false : "no Chrome or Chromium here", timeout: 60000 }, async () => {
  const B = await startServer({ watch: false, browser });
  try {
    const post = (p, body) => fetch(B.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    const a = await post("/api/artifacts", { type: "slides", title: "Trip deck" });
    const svg = (c, label) => chartSvg(c, c, { w: 600, h: 360 }).replace("<svg", `<svg aria-label="${label}" data-oa-chart='${JSON.stringify(c).replace(/'/g, "&#39;")}'`);
    const rides = spec("bar", ["Jan", "Feb"], [{ name: "Rides", values: [120, 140] }]);
    const mixed = spec("bar", ["Jan", "Feb"], [{ name: "Rides", values: [120, 140] }, { name: "Goal", values: [130, 130], line: true }]);
    await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [
      { op: "slide.add", id: "list", layout: "bullets", text: { title: "Decisions", points: ["Tyres for all bikes", "A yearly pass", "Two more depots"] } },
      { op: "slide.add", id: "more", html: `<h2 style="text-transform:uppercase">Where we stand</h2>${svg(rides, "Rides")}${svg(mixed, "Rides against goal")}` },
    ] });
    const r = await fetch(`${B.url}/api/artifacts/${a.id}/export?format=pptx`);
    assert.equal(r.status, 200);
    const parts = unzip(Buffer.from(await r.arrayBuffer()));
    const list = parts["ppt/slides/slide1.xml"].toString();
    const box = list.split("<p:sp>").find((s) => /Tyres for all bikes/.test(s));
    assert.match(box, /Tyres for all bikes[\s\S]*A yearly pass[\s\S]*Two more depots/, "the three points are one box");
    assert.equal((box.match(/<a:buChar /g) || []).length, 3);
    const more = parts["ppt/slides/slide2.xml"].toString();
    assert.match(more, /cap="all"[^>]*>[\s\S]*?<a:t>Where we stand<\/a:t>/);
    assert.equal((more.match(/<p:graphicFrame>/g) || []).length, 1, "the plain chart is a chart");
    assert.ok(parts["ppt/charts/chart1.xml"] && !parts["ppt/charts/chart2.xml"]);
    const left = JSON.parse(decodeURIComponent(r.headers.get("x-openrender-left-out") || "[]"));
    const pic = left.find((l) => /Charts you can edit/.test(l.what));
    assert.ok(pic, JSON.stringify(left));
    assert.match(pic.what, /"Rides against goal"/);
    assert.deepEqual(pic.boards, ["slide 2"]);
  } finally { await B.stop(); }
});
