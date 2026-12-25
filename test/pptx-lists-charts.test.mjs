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
    spec("stacked", ["Jan", "Feb", "Mar"], [{ name: "North", values: [120, 140, 150] }, { name: "South", values: [80, 90, 95] }, { name: "Goal", values: [210, 220, 230], line: true }]),
    spec("scatter", ["2026-01-05", "2026-02-01", "2026-03-10"], [{ name: "Rides", values: [3, 5, 4] }]),
  ];
  const items = charts.map((c, i) => ({ kind: "chart", chart: c, x: 100 + i * 400, y: 100, w: 380, h: 300, fontPx: 24, alt: `Chart ${i}` }));
  const buf = pptx({ w: 1920, h: 1080, when, slides: [{ items }] });
  const parts = unzip(buf);
  const slide = parts["ppt/slides/slide1.xml"].toString(), rels = parts["ppt/slides/_rels/slide1.xml.rels"].toString(), types = parts["[Content_Types].xml"].toString();
  assert.equal((slide.match(/<p:graphicFrame>/g) || []).length, charts.length);
  for (let n = 1; n <= charts.length; n++) {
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
  // bars across read top down here, and go in PowerPoint's own order, bottom up, so a viewer that doesn't turn a label
  // axis round (Quick Look) draws them the same way round too
  const across = parts["ppt/charts/chart2.xml"].toString();
  assert.match(across, /<c:barDir val="bar"\/>[\s\S]*<c:catAx>[\s\S]*<c:orientation val="minMax"\/>/);
  assert.deepEqual([...(/<c:cat>([\s\S]*?)<\/c:cat>/.exec(across)[1]).matchAll(/<c:v>([^<]*)<\/c:v>/g)].map((m) => m[1]), [...charts[1].labels].reverse());
  // a line over the bars is a line chart on the same axes
  assert.match(parts["ppt/charts/chart5.xml"].toString(), /<c:barChart>(?:(?!<\/c:barChart>)[\s\S])*<c:v>North<\/c:v>(?:(?!<\/c:barChart>)[\s\S])*<\/c:barChart><c:lineChart>[\s\S]*<c:v>Goal<\/c:v>[\s\S]*<c:axId val="500"\/><c:axId val="501"\/><\/c:lineChart>/);
  // days along the bottom are dates, in the chart and in its workbook
  assert.match(parts["ppt/charts/chart6.xml"].toString(), /<c:xVal>[\s\S]*?<c:formatCode>mmm d, yyyy<\/c:formatCode>[\s\S]*?<c:v>46027<\/c:v>/);
  assert.match(unzip(parts["ppt/embeddings/Microsoft_Excel_Worksheet6.xlsx"])["xl/worksheets/sheet1.xml"].toString(), /<c r="A2" s="1"><v>46027<\/v>/);
  // and back in: the same kinds, labels, numbers and order, the line still a line, the dates still dates
  const back = chartsOf(readPptx(buf).slides[0].html);
  assert.equal(back.length, charts.length);
  back.slice(0, 5).forEach((b, i) => {
    assert.equal(b.type, charts[i].type, charts[i].type);
    assert.deepEqual(b.labels, charts[i].labels, charts[i].type);
    assert.deepEqual(b.series.map((s) => [s.name, s.values, !!s.line]), charts[i].series.map((s) => [s.name, s.values, !!s.line]), charts[i].type);
  });
  const dates = back[5];
  assert.equal(dates.type, "scatter");
  assert.ok(dates.xDays, JSON.stringify(dates));
  assert.deepEqual(dates.series.map((s) => s.values), [[46027, 46054, 46091], [3, 5, 4]]);
});

const browser = findBrowser();
test("a slide measured in a browser: its list is one box, its charts charts, a line over share bars a named picture", { skip: browser ? false : "no Chrome or Chromium here", timeout: 60000 }, async () => {
  const B = await startServer({ watch: false, browser });
  try {
    const post = (p, body) => fetch(B.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    const a = await post("/api/artifacts", { type: "slides", title: "Trip deck" });
    const svg = (c, label) => chartSvg(c, c, { w: 600, h: 360 }).replace("<svg", `<svg aria-label="${label}" data-oa-chart='${JSON.stringify(c).replace(/'/g, "&#39;")}'`);
    const rides = spec("bar", ["Jan", "Feb"], [{ name: "Rides", values: [120, 140] }]);
    const goal = spec("bar", ["Jan", "Feb"], [{ name: "Rides", values: [120, 140] }, { name: "Goal", values: [130, 130], line: true }]);
    const mixed = spec("stacked", ["Jan", "Feb"], [{ name: "North", values: [120, 140] }, { name: "South", values: [60, 70] }, { name: "Goal", values: [0.6, 0.6], line: true }], { stacked: "percent" });
    // a doughnut and a radar, as they come in from PowerPoint: they go out as those charts again
    const ring = spec("donut", ["Bikes", "Repairs", "Passes"], [{ name: "Spend", values: [5, 3, 2] }]);
    const web = spec("radar", ["Speed", "Range", "Comfort"], [{ name: "Model A", values: [4, 2, 5] }]);
    await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [
      { op: "slide.add", id: "list", layout: "bullets", text: { title: "Decisions", points: ["Tyres for all bikes", "A yearly pass", "Two more depots"] } },
      { op: "slide.add", id: "more", html: `<h2 style="text-transform:uppercase">Where we stand</h2>${svg(rides, "Rides")}${svg(goal, "Rides and goal")}${svg(mixed, "Share against goal")}` },
      { op: "slide.add", id: "round", html: `<h2>Spend and models</h2>${svg(ring, "Spend")}${svg(web, "Models")}` },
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
    assert.equal((more.match(/<p:graphicFrame>/g) || []).length, 2, "the plain chart and the one with a line are charts");
    assert.match(parts["ppt/charts/chart2.xml"].toString(), /<c:lineChart>[\s\S]*<c:v>Goal<\/c:v>/);
    assert.equal((parts["ppt/slides/slide3.xml"].toString().match(/<p:graphicFrame>/g) || []).length, 2, "the doughnut and the radar are charts");
    assert.deepEqual(Object.keys(parts).filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k)).sort().map((k) => /<c:(\w+Chart)>/.exec(parts[k].toString())?.[1]), ["barChart", "barChart", "doughnutChart", "radarChart"]);
    const left = JSON.parse(decodeURIComponent(r.headers.get("x-openrender-left-out") || "[]"));
    const pic = left.find((l) => /Charts you can edit/.test(l.what));
    assert.ok(pic, JSON.stringify(left));
    assert.match(pic.what, /"Share against goal"/);
    assert.doesNotMatch(pic.what, /"Rides and goal"/);
    assert.deepEqual(pic.boards, ["slide 2"]);
  } finally { await B.stop(); }
});

test("a doc's numbered list made into slides goes to PowerPoint as one box with a numbered list, and comes back as one", { skip: browser ? false : "no Chrome or Chromium here", timeout: 60000 }, async () => {
  const B = await startServer({ watch: false, browser });
  try {
    const call = (m, p, body) => fetch(B.url + p, { method: m, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }).then((r) => r.json());
    const doc = await call("POST", "/api/artifacts", { type: "doc", title: "Ride plan" });
    const tab = (await call("GET", `/api/artifacts/${doc.id}/doc`)).tabs[0].id;
    await call("PUT", `/api/artifacts/${doc.id}/doc/tabs/${tab}`, { markdown: "# Ride plan\n\nFour steps to the spring ride.\n\n## Steps\n\n1. Pick the route\n2. Check the bikes\n3. Ask the riders\n4. Ride on 3 May\n\n## Risks\n\n- Rain\n- Flat tyres\n" });
    const deck = await call("POST", `/api/artifacts/${doc.id}/turn-into`, { to: "slides" });
    const r = await fetch(`${B.url}/api/artifacts/${deck.id}/export?format=pptx`);
    assert.equal(r.status, 200);
    const buf = Buffer.from(await r.arrayBuffer()), parts = unzip(buf);
    const xml = Object.keys(parts).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).map((k) => parts[k].toString()).find((s) => /Pick the route/.test(s));
    assert.equal(shapes(xml), 2, "the title and one list");
    const box = xml.split("<p:sp>").find((s) => /Pick the route/.test(s));
    assert.match(box, /Pick the route[\s\S]*Check the bikes[\s\S]*Ask the riders[\s\S]*Ride on 3 May/);
    assert.equal((box.match(/<a:buAutoNum type="arabicPeriod"/g) || []).length, 4);
    assert.doesNotMatch(box, /startAt|<a:t>\d\.<\/a:t>/);
    const back = readPptx(buf).slides.find((s) => /Pick the route/.test(s.html)).html;
    const body = back.slice(back.indexOf("<body"));
    assert.equal((body.match(/list-style-type: decimal/g) || []).length, 4);
    assert.equal((body.match(/position: absolute/g) || []).length, 2, "back in as the title and one box");
  } finally { await B.stop(); }
});

// A doughnut comes in as a donut and a radar as a radar (ours has both), and PowerPoint's areas filled, not tinted.
test("a doughnut, a radar and a filled area from PowerPoint", async () => {
  const { chartOf } = await import("../lib/pptx-chart.mjs");
  const { readXml } = await import("../lib/xml-read.mjs");
  const ser = (name, vals) => `<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>${name}</c:v></c:tx><c:cat><c:strLit><c:ptCount val="3"/>${["A", "B", "C"].map((l, i) => `<c:pt idx="${i}"><c:v>${l}</c:v></c:pt>`).join("")}</c:strLit></c:cat><c:val><c:numLit><c:ptCount val="3"/>${vals.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join("")}</c:numLit></c:val></c:ser>`;
  const chart = (inner) => readXml(`<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea>${inner}</c:plotArea><c:legend/></c:chart></c:chartSpace>`);
  const { emptyTheme, mapOf } = await import("../lib/pptx-look.mjs");
  const read = (inner) => chartOf(chart(inner), { scheme: emptyTheme().scheme, map: mapOf(null) });
  const d = read(`<c:doughnutChart><c:varyColors val="1"/>${ser("Spend", [5, 3, 2])}<c:holeSize val="50"/></c:doughnutChart>`);
  assert.equal(d.chart.type, "donut");
  assert.ok(!d.notes?.some?.((n) => /pie/.test(n)));
  const r = read(`<c:radarChart><c:radarStyle val="marker"/>${ser("Skills", [4, 2, 5])}<c:axId val="1"/><c:axId val="2"/></c:radarChart>`);
  assert.deepEqual([r.chart.type, r.data.series[0].values], ["radar", [4, 2, 5]]);
  const a = read(`<c:areaChart><c:grouping val="standard"/>${ser("Visits", [1, 2, 3])}<c:axId val="1"/><c:axId val="2"/></c:areaChart>`);
  assert.deepEqual([a.chart.type, a.chart.solid], ["area", true]);
});

// A legend on the right in PowerPoint stays on the right: in the spec, in the drawing (a column beside the plot, which
// gives up its width) and in the chart written back.
test("a legend on the right comes in, is drawn and goes back out on the right", async () => {
  const { chartOf, chartPicture } = await import("../lib/pptx-chart.mjs");
  const { chartPart } = await import("../lib/pptx-chart-out.mjs");
  const { readXml } = await import("../lib/xml-read.mjs");
  const { emptyTheme, mapOf } = await import("../lib/pptx-look.mjs");
  const ser = (i, name, vals) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:v>${name}</c:v></c:tx><c:cat><c:strLit><c:ptCount val="3"/>${["North", "South", "West"].map((l, k) => `<c:pt idx="${k}"><c:v>${l}</c:v></c:pt>`).join("")}</c:strLit></c:cat><c:val><c:numLit><c:ptCount val="3"/>${vals.map((v, k) => `<c:pt idx="${k}"><c:v>${v}</c:v></c:pt>`).join("")}</c:numLit></c:val></c:ser>`;
  const read = (inner, pos) => chartOf(readXml(`<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea>${inner}</c:plotArea><c:legend>${pos}<c:overlay val="0"/></c:legend></c:chart></c:chartSpace>`), { scheme: emptyTheme().scheme, map: mapOf(null) });
  const bars = `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${ser(0, "Plan", [4, 6, 5])}${ser(1, "Actual a long way over its plan this year", [5, 7, 3])}<c:axId val="1"/><c:axId val="2"/></c:barChart>`;
  const c = read(bars, '<c:legendPos val="r"/>');
  assert.equal(c.chart.legend, "right");
  assert.equal(read(bars, '<c:legendPos val="t"/>').chart.legend, "top");
  assert.equal(read(bars, '<c:legendPos val="b"/>').chart.legend, undefined, "along the bottom is ours without a word");
  // drawn: the names stand right of every bar, and the long one is cut
  const svg = chartSvg(c.chart, c.data, { w: 480, h: 260, colours: c.colours });
  const names = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-size="11"[^>]*>([^<]*)<\/text>/g)].filter((m) => /Plan|Actual/.test(m[3]));
  assert.equal(names.length, 2);
  const bar = Math.max(...[...svg.matchAll(/<(?:rect|path)[^>]*\bx="([\d.]+)"[^>]*\bwidth="([\d.]+)"/g)].filter((m) => !/rx="2"/.test(m[0]) && Number(m[2]) < 480).map((m) => Number(m[1]) + Number(m[2])));
  assert.ok(names.every((m) => Number(m[1]) > bar), `names at ${names.map((m) => m[1])} right of the plot (to ${bar})`);
  assert.notEqual(names[0][2], names[1][2], "one name a line");
  assert.match(names[1][3], /…$/);
  assert.ok(Number(names[1][1]) + 120 < 480);
  // a pie with its legend on the right: the pie stays left of the names
  const p = read(`<c:pieChart><c:varyColors val="1"/>${ser(0, "Share", [5, 3, 2])}</c:pieChart>`, '<c:legendPos val="r"/>');
  const pie = chartPicture(p, { w: 600, h: 300, pt: 1, ink: "#000000", muted: "#555555", line: "#dddddd", font: "Arial" });
  const keyX = Math.min(...[...pie.matchAll(/<rect x="([\d.]+)"[^>]*width="9"/g)].map((m) => Number(m[1])));
  const circle = [...pie.matchAll(/M([\d.]+),([\d.]+) L/g)][0], r = /A([\d.]+),/.exec(pie);
  assert.ok(Number(circle[1]) + Number(r[1]) < keyX, "the pie ends before the legend starts");
  // written back: PowerPoint's legend on the right
  const out = chartPart({ ...c.chart, ...c.data, colours: c.colours }, { when });
  assert.match(out.xml, /<c:legend><c:legendPos val="r"\/>/);
  assert.match(chartPart({ ...c.chart, legend: undefined, ...c.data }, { when }).xml, /<c:legendPos val="b"\/>/);
});
