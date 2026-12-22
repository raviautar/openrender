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
  assert.match(t, /12 points\. Together: highest and last \$28 \(Dec\), lowest \$6 \(Jan\)\. A: .*Target, the line: \$9 all the way\.$/);
  assert.match(chartSays({ type: "stacked" }, { labels: M, series: [s("A", M.map(() => 10)), s("B", M.map((_, i) => -i))] }), /Above zero the bars go up to 10 \(Jan and 11 more\), below zero down to minus 11 \(Dec\)\./);
  assert.match(chartSays({ type: "bar", stacked: "percent" }, { labels: ["x", "y"], series: [s("A", [1, 1]), s("B", [3, 1])] }), /Each is a share of its bar\. x: A 25% and B 75%; y: A 50% and B 50%\./);
  // the invisible bar of a waterfall is neither named nor added up
  const w = chartSays({ type: "stacked" }, { labels: M, series: [s("Base", M.map(() => 70), "", { hidden: true }), s("Costs", M.map(() => 30))] });
  assert.doesNotMatch(w, /Base|Together|100/);
});

test("a pie: its parts and shares, and what isn't in it", () => {
  assert.equal(chartSays({ type: "pie", title: "Spend" }, { labels: ["Rent", "Food", "Refund", "Zero"], series: [s("Spend", [50, 30, -20, 0], "€")] }),
    "Pie chart: Spend. 2 parts, the biggest first. Rent: €50, 63%; Food: €30, 38%. Below zero and not in the picture: Refund: minus €20. One part is zero.");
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
  for (const [n, u, want] of [[1234567, "€", "€1.23 million"], [999999, "", "1 million"], [12345, "", "12,345"], [0.0012, "$", "$0.0012"], [-0.125, "%", "minus 12.5%"], [null, "", "empty"], [0, "", "0"], [12, "kg", "12 kg"], [80, "km/h", "80 km/h"], [21.5, "°C", "21.5 °C"], [5, "US$", "US$5"], [999960000, "€", "€1 billion"]]) assert.equal(sayNumber(n, u), want);
  for (const [t, want] of [["€1.2M", "€1.2 million"], ["▲ 0.6 pp", "up 0.6 percentage points"], ["▼ 12% on last month", "down 12% on last month"], ["-40", "minus 40"], ["(500)", "(500)"], ["(€500)", "minus €500"], ["(1,500)", "minus 1,500"], ["(12%)", "(12%)"], ["2023 – 2024", "2023 to 2024"], ["€5 – €10", "€5 to €10"], ["45 pts", "45 points"], ["B2B", "B2B"], ["5 T-shirts", "5 T-shirts"], ["€-41", "minus €41"], ["-₹500", "minus ₹500"], ["+/-5%", "plus or minus 5%"], ["→ 0%", "unchanged, 0%"], ["1 pp", "1 percentage point"], ["€1.2M-€3M", "€1.2 million-€3 million"], ["$(1.2k)", "minus $1.2 thousand"], ["—", "empty"], ["", "empty"],
    ["0", "0"], ["+12% YoY", "plus 12% YoY"], ["3 apples (12%)", "3 apples (12%)"], ["5 m", "5 m"], ["10-20", "10-20"], ["2024-01-05", "2024-01-05"], ["Jan-Feb", "Jan-Feb"], ["1.2x", "1.2 times"]]) assert.equal(sayShown(t), want, t);
});

test("the numbers as a table", () => {
  assert.deepEqual(chartRows({ type: "bar" }, { labels: ["Jan", "Feb"], series: [s("Sales", [1234567, null], "€"), s("Margin", [-0.125, 0.2], "%")], over: "Month" }),
    { head: ["Month", "Sales", "Margin"], rows: [["Jan", "€1,234,567", "-12.5%"], ["Feb", "", "20%"]] });
});

test("what a cell says is the number that is drawn, and a word in one is told", () => {
  const V = { name: "V", values: [8e8, -41, 15], unit: "", signs: ["€", "€", "%"], cells: ["€800m", "(41€)", "15"] };
  assert.equal(chartSays({ type: "bar" }, { labels: ["A", "B", "C"], series: [V] }), "Bar chart. V. A: €800 million; B: minus €41; C: 1,500%.");
  const late = chartSays({ type: "bar" }, { labels: [...M, "x"], series: [{ ...s("V", [1, 2, null, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]), cells: M.map((_, i) => (i === 2 ? "late" : "1")) }] });
  assert.match(late, /nothing drawn at Mar/);
});

test("half a year: the highest and the last before the list; a line that stops early; close together is about the same", () => {
  assert.equal(chartSays({ type: "line" }, { labels: M.slice(0, 6), series: [s("", [1, 9, 3, 4, 5, 6])] }), "Line chart. Highest 9 (Feb), lowest 1 (Jan), last 6 (Jun). Jan: 1; Feb: 9; Mar: 3; Apr: 4; May: 5; Jun: 6.");
  assert.match(chartSays({ type: "line" }, { labels: [...M, "Jan 2027", "Feb 2027"], series: [s("V", [...M.map((_, i) => i), null, null])] }), /empty from Jan 2027 on/);
  assert.match(chartSays({ type: "line" }, { labels: [...M, "x"], series: [s("V", [...M.map((_, i) => 1234300 - i), 1230500])] }), /About 1\.23 million all the way/);
  assert.match(chartSays({ type: "line" }, { labels: [...M, "x"], series: [s("V", [0.1 + 0.2, ...Array(12).fill(0.3)])] }), /0\.3 all the way/);
});

test("two units among many series, a series without numbers, and how many of them are drawn", () => {
  const t = chartSays({ type: "line" }, { labels: M, series: [...Array.from({ length: 5 }, (_, k) => s(`S${k}`, M.map((_, i) => i + k * 10), "€")), s("P", M.map((_, i) => i / 10), "%"), s("B", M.map(() => null))] });
  assert.match(t, /In €, highest of all: €51 \(S4, Dec\)\. Lowest: €0 \(S0, Jan\)\. In %, highest of all: 110% \(P, Dec\)/);
  assert.match(t, /one scale, though their units differ\. B has no numbers\.$/);
  assert.match(chartSays({ type: "pie" }, { labels: ["A", "B"], series: [s("V", [1, null])], of: 40 }), /Only 2 of the 40 are drawn\. V, one part, all of it\. A: 1\. One part is empty\./);
  assert.match(chartSays({ type: "bar" }, { labels: [...M, "x"], series: [s("A", Array.from({ length: 13 }, (_, i) => i)), s("B", Array(13).fill(1))] }), /A and B, 13 places\./);
});

test("bars over time have a last one, also over days and into the next year", () => {
  for (const l of [["Nov", "Dec", "Jan", "Feb", "Mar", "Apr"], ["1 Jan 2025", "5 Jan 2025", "1 Feb 2025", "2 Feb 2025", "3 Feb 2025", "4 Mar 2025"], ["Jan 1, 2025", "Jan 5, 2025", "Feb 1, 2025", "Feb 2, 2025", "Feb 3, 2025", "Mar 4, 2025"]])
    assert.match(chartSays({ type: "bar" }, { labels: l, series: [s("V", [1, 9, 3, 4, 5, 6])] }), /, last 6 \(/, l[0]);
  for (const l of [["2025-03-01", "2025-03-02", "2025", "2026", "2027", "2028"], ["Jan", "May", "Feb", "Dec", "Mar", "Apr"]]) assert.doesNotMatch(chartSays({ type: "bar" }, { labels: l, series: [s("V", [1, 9, 3, 4, 5, 6])] }), /last/);
});

test("a cloud: its edges, which way it goes when that is plain, and rows without a point", () => {
  const xs = [1, 2, 3, 4, 5, 6];
  assert.match(chartSays({ type: "scatter" }, { labels: xs.map(String), xNumbers: xs, series: [s("Ads", xs), s("Orders", [2, 4, 5, 8, 11, 12])] }), /Orders from 2 to 12, mostly rising from left to right\./);
  const t = chartSays({ type: "scatter" }, { labels: xs.map(String), xNumbers: xs, series: [s("Ads", xs), s("Orders", [2, 9, null, 1, 8, 3])] });
  assert.match(t, /5 points/); assert.doesNotMatch(t, /rising|falling/); assert.match(t, /1 row has no point\./);
});

test("a title that is what it shows isn't said again, and what isn't one of our kinds has values, not bars", () => {
  assert.equal(chartSays({ type: "bar", title: "Sales by Month" }, { labels: ["Jan", "Feb"], series: [s("Sales", [1, 2])], over: "Month" }), "Bar chart: Sales by Month. Jan: 1; Feb: 2.");
  assert.match(chartSays({ type: "bubbles", title: "Shops" }, { labels: Array.from({ length: 14 }, (_, i) => `Shop ${i}`), series: [s("Sales", Array.from({ length: 14 }, (_, i) => i))] }), /^Chart: Shops\. Sales, 14 values\./);
});
