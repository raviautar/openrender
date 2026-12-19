// What is said about a chart (viewer/chart-say.js): the kind, over what, highest, lowest, last, from the numbers that are
// drawn. Nothing that isn't in the picture, and nothing said as zero that is empty.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chartSays, sayNumber, sayShown, chartRows } from "../viewer/chart-say.js";

const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const s = (name, values, unit = "", more = {}) => ({ name, values, unit, ...more });

test("a few values are all said, an empty one as empty", () => {
  assert.equal(chartSays({ type: "bar", title: "Revenue" }, { labels: M.slice(0, 3), series: [s("Sales", [10, null, 30], "€")], over: "Month" }),
    "Bar chart: Revenue. Sales by Month. Jan: €10; Feb: empty; Mar: €30.");
  assert.equal(chartSays({ type: "line" }, { labels: [], series: [] }), "Line chart. No numbers in it.");
  assert.match(chartSays({ type: "bar" }, { labels: ["2024"], series: [s("V", [5], "", { cells: ["5"] }), s("Note", [null], "", { cells: ["late"] })] }), /2024: 5/);
});

test("many values: highest, lowest, last and how many are empty", () => {
  assert.equal(chartSays({ type: "line" }, { labels: M, series: [s("Profit", [10, 20, 5, -3, 8, null, 40, 12, 9, 9, 10, 22], "€"), s("Costs", M.map((_, i) => i + 1), "€")] }),
    "Line chart. Profit and Costs, Jan to Dec, 12 points. Profit: highest €40 (Jul), lowest minus €3 (Apr), last €22 (Dec); empty at Jun. Costs: highest and last €12 (Dec), lowest €1 (Jan).");
  // bars that are no row of time have no last one
  const shops = M.map((m) => `Shop ${m}`);
  assert.equal(chartSays({ type: "column" }, { labels: [...shops, "Shop X"], series: [s("Sales", [...M.map((_, i) => i + 1), 2])] }),
    "Bar chart, the bars lie across. Sales, 13 bars. Highest 12 (Shop Dec), lowest 1 (Shop Jan).");
  assert.match(chartSays({ type: "line" }, { labels: [...M, "Jan 27"], series: [s("", Array(13).fill(3))] }), /3 all the way/);
});

test("stacked: each part, and what they come to together; below zero apart; shares as shares", () => {
  const up = { labels: M, series: [s("A", M.map((_, i) => i + 1), "$"), s("B", M.map((_, i) => 5 + i), "$"), s("Target", M.map(() => 9), "$", { line: true })] };
  const t = chartSays({ type: "stacked" }, up);
  assert.match(t, /^Stacked bar chart with a line\./);
  assert.match(t, /Target, the line: \$9 all the way\. Together: highest and last \$28 \(Dec\), lowest \$6 \(Jan\)\.$/);
  assert.match(chartSays({ type: "stacked" }, { labels: M, series: [s("A", M.map(() => 10)), s("B", M.map((_, i) => -i))] }), /Above zero the bars go up to 10 \(Jan and 11 more\), below zero down to minus 11 \(Dec\)\.$/);
  assert.match(chartSays({ type: "bar", stacked: "percent" }, { labels: ["x", "y"], series: [s("A", [1, 1]), s("B", [3, 1])] }), /Each is a share of its bar\. x: A 25% and B 75%; y: A 50% and B 50%\./);
  // the invisible bar of a waterfall is neither named nor added up
  const w = chartSays({ type: "stacked" }, { labels: M, series: [s("Base", M.map(() => 70), "", { hidden: true }), s("Costs", M.map(() => 30))] });
  assert.doesNotMatch(w, /Base|Together|100/);
});

test("a pie: its parts and shares, and what isn't in it", () => {
  assert.equal(chartSays({ type: "pie", title: "Spend" }, { labels: ["Rent", "Food", "Refund", "Zero"], series: [s("Spend", [50, 30, -20, 0], "€")] }),
    "Pie chart: Spend. 2 parts, the biggest first: Rent €50, 63%; Food €30, 38%. Below zero and not in the picture: Refund minus €20. One part is zero.");
});

test("a scatter goes by its x, not by the order of its rows", () => {
  assert.equal(chartSays({ type: "scatter" }, { labels: ["1", "2", "3"], xNumbers: [3, 1, 2], series: [s("Height", [3, 1, 2]), s("Weight", [60, 50, 55])] }),
    "Scatter chart. Weight against Height: 3 points, Height from 1 to 3, Weight from 50 to 60.");
  assert.match(chartSays({ type: "scatter" }, { labels: ["2026-01-05", "2026-01-02", "2026-03-01"], series: [s("W", [60, 50, 55])] }), /from 2 January 2026 to 1 March 2026/);
});

test("ties, the same label twice, two units, more series than anyone can follow", () => {
  assert.match(chartSays({ type: "bar" }, { labels: [...M, "x"], series: [s("V", [9, 1, 9, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2])] }), /Highest 9 \(Jan and Mar\)/);
  assert.match(chartSays({ type: "bar" }, { labels: [...M, "Jan"], series: [s("V", [9, 1, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2])] }), /Highest 9 \(Jan, number 1\)/);
  assert.match(chartSays({ type: "line" }, { labels: M, series: [s("Sales", M.map((_, i) => 1000 + i), "€"), s("Margin", M.map((_, i) => i / 100), "%")] }), /one scale, though their units differ/);
  const many = chartSays({ type: "line" }, { labels: M, series: Array.from({ length: 6 }, (_, k) => s(`S${k}`, M.map((_, i) => i + k * 10))) });
  assert.match(many, /Highest of all: 61 \(S5, Dec\)\. Lowest: 0 \(S0, Jan\)\./);
});

test("numbers and figures as a person says them", () => {
  for (const [n, u, want] of [[1234567, "€", "€1.23 million"], [999999, "", "1 million"], [12345, "", "12,345"], [0.0012, "$", "$0.0012"], [-0.125, "%", "minus 12.5%"], [null, "", "empty"], [0, "", "0"], [12, "kg", "12 kg"]]) assert.equal(sayNumber(n, u), want);
  for (const [t, want] of [["€1.2M", "€1.2 million"], ["▲ 0.6 pp", "up 0.6 percentage points"], ["▼ 12% on last month", "down 12% on last month"], ["-40", "minus 40"], ["(500)", "minus 500"], ["$(1.2k)", "minus $1.2 thousand"], ["—", "empty"], ["", "empty"],
    ["0", "0"], ["+12% YoY", "plus 12% YoY"], ["3 apples (12%)", "3 apples (12%)"], ["5 m", "5 m"], ["10-20", "10-20"], ["2024-01-05", "2024-01-05"], ["Jan-Feb", "Jan-Feb"], ["1.2x", "1.2 times"]]) assert.equal(sayShown(t), want, t);
});

test("the numbers as a table", () => {
  assert.deepEqual(chartRows({ type: "bar" }, { labels: ["Jan", "Feb"], series: [s("Sales", [1234567, null], "€"), s("Margin", [-0.125, 0.2], "%")], over: "Month" }),
    { head: ["Month", "Sales", "Margin"], rows: [["Jan", "€1,234,567", "-12.5%"], ["Feb", "", "20%"]] });
});
