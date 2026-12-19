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
  // counted: 0-2 holds the 1, 2-4 the 2 and 3, and so on; 10-12 holds the 10
  assert.deepEqual(plain(d3.bin()([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).map((b) => b.length)), [1, 2, 2, 2, 2, 1]);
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

const bars = (b) => b.map((x) => `${x.x0}-${x.x1}: ${x.length}`).join(", ");

test("a histogram's top value on a round number has a bar of its own", () => {
  // counted by hand: three fours, two fives
  assert.equal(bars(d3.bin()([1, 2, 2, 3, 4, 4, 4, 5, 5])), "1-2: 1, 2-3: 2, 3-4: 1, 4-5: 3, 5-6: 2");
  assert.deepEqual(plain(d3.bin().thresholds(12)(d3.range(1, 13)).map((b) => b.length)), Array(12).fill(1));
  const scores = d3.bin().thresholds(10)([5, 15, 25, 35, 45, 55, 65, 75, 85, 95, 100, 100, 100]);
  assert.equal(bars(scores.slice(-2)), "90-100: 1, 100-110: 3");
  // steps below one, and a top of zero: as d3 gives them
  assert.equal(bars(d3.bin().thresholds(5)([0.1, 0.2, 0.3, 0.4, 0.5, 0.5])), "0.1-0.2: 1, 0.2-0.3: 1, 0.3-0.4: 1, 0.4-0.5: 1, 0.5-0.6: 2");
  assert.equal(bars(d3.bin()([-5, -4, -4, -1, 0, 0]).slice(-2)), "-1-0: 1, 0-1: 2");
  // a top between two steps needs no bar more
  assert.equal(bars(d3.bin()([1, 2, 2, 3, 4.5])), "1-2: 1, 2-3: 2, 3-4: 1, 4-5: 1");
  // in a domain or with thresholds of the page's own the top stays in the last bar
  assert.equal(bars(d3.bin().domain([0, 20]).thresholds(2)([5, 15, 20, 20])), "0-10: 1, 10-20: 3");
  assert.equal(bars(d3.bin().thresholds([0, 10, 20])([0, 15, 20])), "0-10: 1, 10-20: 2");
  assert.equal(d3.bin()([]).length, 0);
});

test("a histogram's bars are equally wide, and blanks don't decide how many there are", () => {
  // as d3 gives it; counted by hand: 6 7 | 16 | 22 24 | 32 34
  assert.equal(bars(d3.bin().thresholds(4)([6, 7, 16, 22, 24, 32, 34])), "0-10: 2, 10-20: 1, 20-30: 2, 30-40: 2");
  const list = [1, 2, 3, 4.5];
  assert.equal(bars(d3.bin()([...list, ...Array(60).fill(null)])), bars(d3.bin()(list)));
});

test("a date in another format is null, as d3 gives it, so the next format can be tried", () => {
  const p = (spec, text) => d3.utcParse(spec)(text)?.toISOString() ?? null;
  for (const [spec, text] of [["%Y%m%d", "2024-01-05"], ["%Y%m%d", "2024-12-31"], ["%Y%m", "2024-01"], ["%Y %m %d", "2024-01-05"], ["%b %d %Y", "May 2024"],
    ["%s", "2024-01-05"], ["%Q", "2024-01-05"], ["%Y-W%V", "2024-W54"], ["%Y-W%V", "2024-W00"], ["%Y-%m-%d", "2024--1-05"]]) assert.equal(p(spec, text), null, `${spec} on ${text}`);
  const either = (s) => (d3.utcParse("%Y%m%d")(s) || d3.utcParse("%Y-%m-%d")(s)).toISOString().slice(0, 10);
  assert.deepEqual(["20240105", "2024-01-05"].map(either), ["2024-01-05", "2024-01-05"]);
  assert.equal(p("%b %d %Y", "Jan  5 2024"), "2024-01-05T00:00:00.000Z");
  assert.equal(p("%d %B %Y", "5\u00a0January 2024"), "2024-01-05T00:00:00.000Z");
  // 1,704,412,800 seconds after 1970 is 5 January 2024; a day before 1970 is 31 December 1969
  assert.equal(p("%s", "1704412800"), "2024-01-05T00:00:00.000Z");
  assert.equal(p("%s.%L", "1704412800.250"), "2024-01-05T00:00:00.250Z");
  assert.equal(p("%Q", "-86400000"), "1969-12-31T00:00:00.000Z");
});

test("a date with a week and a day's name, a short zone, or the locale's own form is read as d3 reads it", () => {
  const p = (spec, text) => d3.utcParse(spec)(text)?.toISOString() ?? null;
  // from a calendar: week 1 of 2024 from Monday is 1 to 7 January, from Sunday 7 to 13 January
  assert.equal(p("%Y %W %a", "2024 1 Sun"), "2024-01-07T00:00:00.000Z");
  assert.equal(p("%Y %W %a", "2024 1 Mon"), "2024-01-01T00:00:00.000Z");
  assert.equal(p("%Y %U %A", "2024 1 Saturday"), "2024-01-13T00:00:00.000Z");
  assert.equal(p("%a %Y-%m-%d", "Fri 2024-01-05"), "2024-01-05T00:00:00.000Z");
  // ten o'clock two hours east of Greenwich is eight there
  assert.equal(p("%Y-%m-%d %H:%M%Z", "2024-01-05 10:00+02"), "2024-01-05T08:00:00.000Z");
  assert.equal(p("%Y-%m-%d %H:%M%Z", "2024-01-05 10:00-03:30"), "2024-01-05T13:30:00.000Z");
  assert.equal(p("%x", "1/5/2024"), "2024-01-05T00:00:00.000Z");
  assert.equal(p("%c", "1/5/2024, 1:05:06 PM"), "2024-01-05T13:05:06.000Z");
  assert.equal(p("%H %X", "1 1:05:06 AM"), "1900-01-01T01:05:06.000Z");
  assert.equal(p("%g-W%V", "24-W02"), "2024-01-08T00:00:00.000Z");
  assert.equal(p("%%x %Y", "%x 2024"), "2024-01-01T00:00:00.000Z");
});

test("a tick count of null is the default of 10, on every scale and on an axis", () => {
  const day = (m, d) => new Date(Date.UTC(2024, m, d));
  const scales = [d3.scaleLinear([0, 2e6], [200, 0]), d3.scaleLog([1, 1000], [0, 1]), d3.scaleUtc([day(0, 3), day(10, 3)], [0, 1]), d3.scaleTime([day(0, 3), day(10, 3)], [0, 1]), d3.scaleSequential([0, 50], String)];
  for (const s of scales) {
    assert.ok(s.ticks(null).length > 5);
    assert.deepEqual(plain(s.ticks(null)), plain(s.ticks(10)));
    assert.deepEqual(plain(s.ticks(10).map(s.tickFormat(null))), plain(s.ticks(10).map(s.tickFormat(10))));
    assert.deepEqual(plain(s.copy().nice(null).domain()), plain(s.copy().nice(10).domain()));
  }
  assert.deepEqual(plain(d3.scaleLinear([3, 97], [0, 1]).nice(null).domain()), [0, 100]);
  const g = d3.create("svg").append("g").call(d3.axisLeft(scales[0]).ticks(null, "s"));
  assert.deepEqual(plain(g.selectAll("text").nodes().map((n) => n.textContent)), ["0.0M", "0.2M", "0.4M", "0.6M", "0.8M", "1.0M", "1.2M", "1.4M", "1.6M", "1.8M", "2.0M"]);
  g.call(d3.axisLeft(scales[0]).ticks(null, "s").tickValues([1.5e6]));
  assert.equal(g.select("text").text(), "1.5M");
});

test("a log scale is read backwards at every spot, not only at whole powers", () => {
  const l = d3.scaleLog([1e3, 1e6], [0, 300]);
  // half way between 10^3 and 10^6 is 10^4.5
  assert.equal(Math.round(l.invert(150) * 10) / 10, 31622.8);
  assert.deepEqual([0, 100, 200, 300].map(l.invert), [1e3, 1e4, 1e5, 1e6]);
  for (const v of [1234, 50000, 987654]) assert.ok(Math.abs(l.invert(l(v)) / v - 1) < 1e-9);
  const below = d3.scaleLog([-1e6, -1e3], [0, 300]);
  assert.equal(Math.round(below.invert(150) * 10) / 10, -31622.8);
});

test("profit and loss stack away from zero, each on its own side", () => {
  const pairs = (st) => plain(st.map((s) => s.map((p) => [p[0], p[1]])));
  const rows = [{ profit: 10, cost: -4, tax: -1 }, { profit: 0, cost: 3, tax: 2 }];
  const s = d3.stack().keys(["profit", "cost", "tax"]);
  s.offset(d3.stackOffsetDiverging);
  // by hand: 10 up from zero; 4 down from zero, then 1 more. Second row: nothing, 3 up, 2 more
  assert.deepEqual(pairs(s(rows)), [[[0, 10], [0, 0]], [[-4, 0], [0, 3]], [[-5, -4], [3, 5]]]);
  assert.equal(s(rows)[1][0].data, rows[0]);
  assert.deepEqual(pairs(d3.stack().keys(["profit", "cost"]).order([1, 0]).offset(d3.stackOffsetDiverging)([{ profit: -2, cost: -3 }])), [[[-5, -3]], [[-3, 0]]]);
  assert.deepEqual(pairs(d3.stack().keys([]).offset(d3.stackOffsetDiverging)(rows)), []);
});

test("a setter given undefined sets it and never answers with the old value, so a missing name isn't passed over", () => {
  const s = d3.stack().keys(["a"]);
  assert.equal(s.offset(d3.noSuchOffset), s);
  assert.throws(() => s([{ a: 1 }]));
  assert.throws(() => s.order(d3.noSuchOrder));
  assert.equal(d3.stack().keys(["a"]).offset(null).order(null)([{ a: 1 }])[0][0][1], 1);
  assert.throws(() => d3.scaleLinear().domain(undefined));
  assert.throws(() => d3.scaleOrdinal().domain(undefined));
  // as d3 gives it: no sort at all is the order of the rows
  assert.deepEqual(plain(d3.pie().sort(undefined)([1, 2, 3]).map((a) => a.index)), [0, 1, 2]);
  const ax = d3.axisLeft(d3.scaleLinear());
  assert.equal(ax.tickFormat(undefined).tickValues(undefined), ax);
  // a curve that isn't here is drawn straight, through the same points
  const pts = [[0, 0], [10, 5], [20, 0]];
  assert.equal(d3.line().curve(d3.curveNatural)(pts), "M0,0L10,5L20,0");
  assert.equal(d3.area().curve(d3.curveNatural).y0(0)(pts), d3.area().y0(0)(pts));
});

test("a text that counts up to another ends as that text", () => {
  const end = (a, b) => d3.interpolate(a, b)(1);
  for (const [a, b] of [["$1,050", "$2,050"], ["$1,050", "$1,050"], ["3.50", "3.50"], ["$0", "$1,050"], ["", "2,050"], ["$1,200", "$2,050"], ["3.40", "3.50"]]) assert.equal(end(a, b), b, `${a} to ${b}`);
  assert.equal(d3.interpolate("$1,050", "$3,050")(0.5), "$2,050");
  assert.equal(d3.interpolate("a 10 b 20", "a 20 b 20 c 5")(0.5), "a 15 b 20 c 5");
  assert.equal(d3.interpolateString("translate(0,0)", "translate(10,20)")(0.5), "translate(5,10)");
});

test("line and area: defined may answer with any value, not only true and false", () => {
  const rows = [5, 6, null, 7, 8].map((v) => ({ v }));
  const x = (d, i) => i * 10, v = (d) => d.v;
  assert.equal(d3.line().defined(v).x(x).y(v)(rows), "M0,5L10,6M30,7L40,8");
  assert.equal(d3.area().defined(v).x(x).y0(0).y1(v)(rows), "M0,5L10,6L10,0L0,0ZM30,7L40,8L40,0L30,0Z");
});
