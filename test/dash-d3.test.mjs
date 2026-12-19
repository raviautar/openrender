// The dashboards' own d3-compatible module (viewer/dash-d3.js): scales, ticks, formats, time, arrays, shapes, colour,
// and selections with data joins and axes on a fake DOM. The expected values are d3's documented behaviour.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { makeWindow } from "./fake-dom.mjs";
import { ROOT } from "./helpers.mjs";

const FILE = path.join(ROOT, "viewer", "dash-d3.js");
const dom = makeWindow();
dom.load(FILE);
const d3 = dom.win.d3;
const plain = (v) => JSON.parse(JSON.stringify(v));

test("ticks and linear scales: nice, ticks, tickFormat, invert, clamp", () => {
  assert.deepEqual(plain(d3.ticks(0, 1, 10)), [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);
  assert.deepEqual(plain(d3.ticks(0, 35, 5)), [0, 5, 10, 15, 20, 25, 30, 35]);
  assert.deepEqual(plain(d3.ticks(-1, 1, 5)), [-1, -0.5, 0, 0.5, 1]);
  assert.equal(d3.tickStep(0, 100, 5), 20);
  const y = d3.scaleLinear().domain([0, 34]).nice().range([210, 10]);
  assert.deepEqual(plain(y.domain()), [0, 35]);
  assert.equal(y(35), 10);
  assert.equal(y.invert(110), 17.5);
  assert.deepEqual(plain(y.ticks(5)), [0, 5, 10, 15, 20, 25, 30, 35]);
  assert.equal(y.tickFormat(5)(10), "10");
  const c = d3.scaleLinear([0, 10], [0, 100]).clamp(true);
  assert.equal(c(20), 100);
  assert.equal(c(-5), 0);
  assert.equal(d3.scaleLinear([0, 10], [0, 100]).copy()(5), 50);
  assert.equal(d3.scaleLinear().domain([0, 1]).range(["#000000", "#ffffff"])(0.5), "rgb(128, 128, 128)");
});

test("log, sqrt, band, point, ordinal and sequential scales", () => {
  const l = d3.scaleLog().domain([1, 1000]).range([0, 3]);
  assert.equal(Math.round(l(100) * 1000) / 1000, 2);
  assert.ok(l.ticks().includes(10) && l.ticks().includes(100));
  assert.equal(d3.scaleSqrt().domain([0, 100]).range([0, 10])(25), 5);
  const b = d3.scaleBand().domain(["a", "b", "c"]).range([0, 300]).padding(0.2);
  assert.equal(Math.round(b("b")), 113);
  assert.equal(Math.round(b.bandwidth()), 75);
  assert.equal(b("z"), undefined);
  const p = d3.scalePoint().domain(["a", "b", "c"]).range([0, 100]);
  assert.deepEqual(["a", "b", "c"].map(p), [0, 50, 100]);
  const o = d3.scaleOrdinal(["red", "blue"]);
  assert.equal(o("x"), "red");
  assert.equal(o("y"), "blue");
  assert.equal(o("z"), "red");
  assert.deepEqual(plain(o.domain()), ["x", "y", "z"]);
  const s = d3.scaleSequential([0, 10], d3.interpolateBlues);
  assert.match(s(5), /^rgb\(/);
});

test("time and utc scales: ticks by week, tickFormat, nice", () => {
  const t = d3.scaleUtc().domain([new Date("2026-10-05"), new Date("2026-11-09")]).range([0, 600]);
  assert.deepEqual(plain(t.ticks(5).map((d) => d.toISOString().slice(0, 10))), ["2026-10-11", "2026-10-18", "2026-10-25", "2026-11-01", "2026-11-08"]);
  assert.equal(t.tickFormat()(new Date("2026-10-11")), "Oct 11");
  assert.equal(t(new Date("2026-10-05")), 0);
  assert.equal(t.invert(600).toISOString().slice(0, 10), "2026-11-09");
  const m = d3.scaleUtc().domain([new Date("2026-01-15"), new Date("2026-12-10")]).nice();
  assert.equal(m.domain()[0].toISOString().slice(0, 10), "2026-01-01");
});

test("format: d3's specifiers", () => {
  assert.equal(d3.format(",")(1234567.891), "1,234,567.891");
  assert.equal(d3.format(",")(-1234), "−1,234");
  assert.equal(d3.format(".2s")(1234), "1.2k");
  assert.equal(d3.format("~s")(1500), "1.5k");
  assert.equal(d3.format("$,.2f")(1234.5), "$1,234.50");
  assert.equal(d3.format(".0%")(0.123), "12%");
  assert.equal(d3.format("+.1f")(3), "+3.0");
  assert.equal(d3.format(".3r")(0.0012345), "0.00123");
  assert.equal(d3.format("05d")(42), "00042");
  assert.equal(d3.format(",d")(1e6), "1,000,000");
  assert.equal(d3.format("")(0.1 + 0.2), "0.3");
  assert.equal(d3.format(".1f")(NaN), "NaN");
  assert.equal(d3.formatPrefix(",.0", 1e3)(1500), "2k");
  assert.throws(() => d3.format("bogus!"));
});

test("time: format, parse and intervals", () => {
  assert.equal(d3.utcFormat("%b %d")(new Date("2026-10-05")), "Oct 05");
  assert.equal(d3.utcFormat("%Y-%m-%d %H:%M")(new Date(Date.UTC(2026, 0, 2, 3, 4))), "2026-01-02 03:04");
  assert.equal(d3.utcFormat("%A %-d %B")(new Date("2026-10-05")), "Monday 5 October");
  assert.equal(d3.utcParse("%Y-%m-%d")("2026-10-05").toISOString(), "2026-10-05T00:00:00.000Z");
  assert.equal(d3.utcParse("%d/%m/%Y")("05/10/2026").toISOString().slice(0, 10), "2026-10-05");
  assert.equal(d3.utcParse("%Y-%m-%d")("nope"), null);
  assert.equal(d3.timeFormat("%Y")(d3.timeParse("%Y")("1999")), "1999");
  assert.equal(d3.utcWeek.floor(new Date("2026-10-07")).toISOString().slice(0, 10), "2026-10-04");
  assert.equal(d3.utcMonth.range(new Date("2026-01-15"), new Date("2026-04-01")).length, 2);
  assert.equal(d3.utcDay.offset(new Date("2026-10-05"), 3).toISOString().slice(0, 10), "2026-10-08");
  assert.equal(d3.utcYear.floor(new Date("2026-06-01")).toISOString().slice(0, 10), "2026-01-01");
  assert.equal(d3.utcDay.count(new Date("2026-01-01"), new Date("2026-01-11")), 10);
  assert.equal(d3.timeDay.count(new Date(2026, 0, 1), new Date(2026, 0, 11)), 10);
});

test("arrays: summaries, grouping, bins, bisect", () => {
  assert.equal(d3.sum([1, "2", null, 3]), 6);
  assert.equal(d3.mean([1, 2, 3, null]), 2);
  assert.equal(d3.median([3, 1, 2]), 2);
  assert.equal(d3.quantile([1, 2, 3, 4], 0.25), 1.75);
  assert.equal(Math.round(d3.deviation([1, 2, 3, 4]) * 1000) / 1000, 1.291);
  assert.deepEqual(plain(d3.extent([3, 1, 2])), [1, 3]);
  assert.equal(d3.max([{ v: 2 }, { v: 5 }], (d) => d.v), 5);
  assert.equal(d3.min([]), undefined);
  const rows = [{ k: "a", v: 1 }, { k: "b", v: 2 }, { k: "a", v: 3 }];
  assert.equal(d3.group(rows, (d) => d.k).get("a").length, 2);
  assert.deepEqual(plain(d3.rollups(rows, (v) => d3.sum(v, (d) => d.v), (d) => d.k)), [["a", 4], ["b", 2]]);
  assert.equal(d3.rollup(rows, (v) => v.length, (d) => d.k).get("b"), 1);
  assert.equal(d3.index(rows.slice(0, 2), (d) => d.k).get("b").v, 2);
  assert.deepEqual(plain(d3.groups(rows, (d) => d.k).map(([k, v]) => [k, v.length])), [["a", 2], ["b", 1]]);
  assert.deepEqual(plain(d3.bin()([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).map((b) => b.length)), [1, 2, 2, 2, 3]);
  assert.deepEqual(plain(d3.range(0, 1, 0.25)), [0, 0.25, 0.5, 0.75]);
  assert.deepEqual(plain(Array.from(d3.cumsum([1, 2, 3]))), [1, 3, 6]);
  assert.equal(d3.bisector((d) => d.x).left([{ x: 1 }, { x: 3 }], 2), 1);
  assert.equal(d3.bisectRight([1, 2, 2, 3], 2), 3);
  assert.equal(d3.least([3, 1, 2]), 1);
  assert.equal(d3.greatest([{ v: 1 }, { v: 5 }], (d) => d.v).v, 5);
  assert.deepEqual(plain(d3.sort([3, 1, 2])), [1, 2, 3]);
  assert.deepEqual(plain([3, 1, 2].sort(d3.descending)), [3, 2, 1]);
});

test("shapes: line, area, arc, pie, stack, curves", () => {
  assert.equal(d3.line()([[0, 0], [10, 5], [20, 0]]), "M0,0L10,5L20,0");
  assert.equal(d3.line().curve(d3.curveMonotoneX)([[0, 0], [10, 5], [20, 0]]), "M0,0C3.333,2.5,6.667,5,10,5C13.333,5,16.667,2.5,20,0");
  assert.equal(d3.line().curve(d3.curveStep)([[0, 0], [10, 10]]), "M0,0L5,0L5,10L10,10");
  assert.equal(d3.line().defined((d) => d != null).x((d, i) => i).y((d) => d)([1, null, 3, 4]), "M0,1ZM2,3L3,4");
  assert.equal(d3.area().x((d, i) => i * 10).y0(0).y1((d) => d)([1, 2, 3]), "M0,1L10,2L20,3L20,0L10,0L0,0Z");
  assert.equal(d3.arc().innerRadius(0).outerRadius(10)({ startAngle: 0, endAngle: Math.PI }), "M0,-10A10,10,0,1,1,0,10L0,0Z");
  const pie = d3.pie()([1, 2, 3]);
  assert.equal(pie[2].startAngle, 0);
  assert.equal(Math.round(pie[0].endAngle * 100) / 100, Math.round(Math.PI * 2 * 100) / 100);
  const st = d3.stack().keys(["a", "b"])([{ a: 1, b: 2 }, { a: 3, b: 4 }]);
  assert.deepEqual(plain(st.map((s) => s.map((p) => [p[0], p[1]]))), [[[0, 1], [0, 3]], [[1, 3], [3, 7]]]);
  assert.equal(st[1].key, "b");
});

test("colour", () => {
  assert.equal(d3.rgb("steelblue").formatHex(), "#4682b4");
  assert.equal(d3.color("#3d6df2").brighter() + "", "rgb(87, 156, 255)");
  assert.equal(d3.color("var(--x)"), null);
  assert.equal(d3.hsl("#ff0000").h, 0);
  assert.equal(d3.interpolate("red", "blue")(0.5), "rgb(128, 0, 128)");
  assert.equal(d3.interpolateNumber(0, 10)(0.25), 2.5);
  assert.equal(d3.interpolate({ a: 0 }, { a: 10 })(0.5).a, 5);
  assert.equal(d3.schemeTableau10.length, 10);
});

test("selections: append, attr, data joins with keys, enter/update/exit, order, on, transition", () => {
  const root = dom.document.createElement("div");
  dom.document.body.appendChild(root);
  const svg = d3.select(root).append("svg").attr("width", 100);
  assert.equal(svg.node().namespaceURI, "http://www.w3.org/2000/svg");
  const draw = (data) => svg.selectAll("rect").data(data, (d) => d.k).join(
    (enter) => enter.append("rect").attr("class", "new"),
    (update) => update.attr("class", "kept"),
    (exit) => exit.remove(),
  ).attr("x", (d) => d.x);
  draw([{ k: "a", x: 1 }, { k: "b", x: 2 }]);
  assert.deepEqual(plain(svg.selectAll("rect").nodes().map((n) => n.getAttribute("class"))), ["new", "new"]);
  draw([{ k: "b", x: 5 }, { k: "c", x: 9 }]);
  const rects = svg.selectAll("rect").nodes();
  assert.deepEqual(plain(rects.map((n) => [n.getAttribute("class"), n.getAttribute("x")])), [["kept", "5"], ["new", "9"]]);
  assert.equal(svg.selectAll("rect").size(), 2);
  assert.deepEqual(plain(svg.selectAll("rect").data().map((d) => d.k)), ["b", "c"]);
  const t = svg.selectAll("rect").transition().duration(300).attr("y", 7);
  assert.equal(rects[0].getAttribute("y"), "7");
  assert.equal(typeof t.end, "function");
  let clicked = null;
  svg.selectAll("rect").on("click", (e, d) => { clicked = d.k; });
  rects[1].dispatchEvent(new dom.win.Event("click"));
  assert.equal(clicked, "c");
  d3.select(root).selectAll("p").data([3, 1, 2]).enter().append("p").text((d) => d);
  d3.select(root).selectAll("p").sort(d3.ascending);
  assert.deepEqual(plain(d3.select(root).selectAll("p").nodes().map((n) => n.textContent)), ["1", "2", "3"]);
  d3.select(root).selectAll("p").filter((d) => d > 1).classed("big", true);
  assert.equal(root.querySelectorAll("p.big").length, 2);
  assert.equal(d3.zoom, undefined, "what isn't there is undefined");
});

test("axes: ticks, tickFormat, tickSize and a band scale centred as d3 does (half the band less the offset)", () => {
  const root = dom.document.createElement("div");
  dom.document.body.appendChild(root);
  const g = d3.select(root).append("svg").append("g");
  g.call(d3.axisBottom(d3.scaleLinear([0, 10], [0, 100])).ticks(5).tickFormat(d3.format(".1f")).tickSizeOuter(0));
  const ticks = g.selectAll(".tick").nodes();
  assert.equal(ticks.length, 6);
  assert.equal(ticks[1].querySelector("text").textContent, "2.0");
  assert.equal(ticks[1].getAttribute("transform"), "translate(20.5,0)");
  assert.equal(g.select(".domain").attr("d"), "M0.5,0.5H100.5");
  const l = d3.select(root).append("svg").append("g");
  l.call(d3.axisLeft(d3.scaleBand(["a", "b"], [0, 100])).tickSize(0).tickPadding(6));
  const lt = l.selectAll(".tick").nodes();
  assert.equal(lt[0].getAttribute("transform"), "translate(0,25)");
  assert.equal(lt[0].querySelector("text").getAttribute("x"), "-6");
});

test("sort, least and greatest with blanks: the blanks go last, so a top 5 is the top 5", () => {
  const rows = [5, 3, null, 9, undefined, 4, NaN, 2].map((v) => ({ v }));
  const vs = (list) => plain(list.map((d) => d.v)).filter((v) => v != null);
  assert.deepEqual(vs(d3.sort(rows, (d) => d.v)), [2, 3, 4, 5, 9]);
  assert.deepEqual(plain(d3.sort(rows, (d) => -d.v).slice(0, 3).map((d) => d.v)), [9, 5, 4]);
  assert.deepEqual(plain(d3.sort([5, 3, null, 9, 4, 2])), [2, 3, 4, 5, 9, null]);
  assert.deepEqual(plain(d3.sort([5, 3, null, 9, 4, 2], d3.descending)), [9, 5, 4, 3, 2, null]);
  assert.deepEqual(plain(d3.sort([{ a: 1, b: 2 }, { a: null, b: 0 }, { a: 1, b: 1 }], (d) => d.a, (d) => d.b).map((d) => d.b)), [1, 2, 0]);
  assert.deepEqual(plain(d3.sort([{ v: 3 }, { v: 1 }], (d = {}) => d.v)), [{ v: 1 }, { v: 3 }]);
  const blankFirst = [{ v: null }, { v: 4 }, { v: 9 }, { v: 1 }];
  assert.equal(d3.least(blankFirst, (d) => d.v).v, 1);
  assert.equal(d3.greatest(blankFirst, (d) => d.v).v, 9);
  assert.equal(d3.greatest([{ v: null }], (d) => d.v), undefined);
});

test("a point scale takes padding, copies and draws an axis", () => {
  const p = d3.scalePoint().domain(["Jan", "Feb"]).range([0, 100]).padding(0.5);
  assert.deepEqual(["Jan", "Feb"].map(p), [25, 75]);
  assert.equal(p.padding(), 0.5);
  assert.deepEqual(["Jan", "Feb"].map(p.copy()), [25, 75]);
  assert.equal(p.paddingInner, undefined);
  const g = d3.select(dom.document.body).append("svg").append("g").call(d3.axisBottom(p));
  assert.equal(g.selectAll(".tick").size(), 2);
});

test("log axis labels are short, also below zero; a histogram of equal values holds them all", () => {
  const s = d3.scaleLog([1, 1e5], [0, 1]);
  assert.deepEqual(plain(s.ticks(5).map(s.tickFormat(5)).filter(Boolean)), ["1", "10", "100", "1k", "10k", "100k"]);
  assert.equal(s.tickFormat(10, ".1f")(10), "10.0");
  const n = d3.scaleLog([-9, -2], [0, 1]).nice();
  assert.deepEqual(plain(n.domain()), [-10, -1]);
  assert.equal(n.ticks().length, 10);
  for (const list of [[5, 5, 5], [0, 0, 0], [7, 7, null]]) assert.deepEqual(plain(d3.bin()(list).map((b) => [b.x0, b.x1, b.length])), [[list[0], list[0], list.filter((v) => v != null).length]]);
  assert.equal(d3.quantileSorted(["10", "20", "30", "40"], 0.5), 25);
  assert.equal(d3.quantileSorted([{ v: 1 }, { v: 3 }], 0.5, (d) => d.v), 2);
});

test("time: weeks, quarters and microseconds both ways; a date that can't be read never throws", () => {
  const f = (spec, day) => d3.utcFormat(spec)(new Date(day));
  assert.equal(f("%G-W%V", "2024-12-30"), "2025-W01");
  assert.equal(f("%G-W%V", "2021-01-03"), "2020-W53");
  assert.equal(f("%g %W %f", "2024-12-30"), "25 53 000000");
  const p = (spec, text) => d3.utcParse(spec)(text)?.toISOString().slice(0, 10);
  assert.equal(p("%G-W%V", "2024-W10"), "2024-03-04");
  assert.equal(p("%G-W%V-%u", "2024-W10-7"), "2024-03-10");
  assert.equal(p("%G-W%V", "2025-W01"), "2024-12-30");
  assert.equal(p("%Y-%W", "2024-10"), "2024-03-04");
  assert.equal(p("%Y-%U", "2024-10"), "2024-03-10");
  assert.equal(p("%Y-Q%q", "2024-Q3"), "2024-07-01");
  for (const spec of ["%b %d", "%A %-d %B", "%a %H:%M", "%G-W%V", "%x", "%j %U %W %q"]) assert.equal(typeof d3.timeFormat(spec)(new Date("nope")), "string");
});
