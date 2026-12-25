// A chart, a colour rule, the rows to show and a formula asked for in words, without a language model
// (viewer/sheet-said.js): what each sentence makes, checked by what it gives on the rows, and what isn't sure isn't done.
import test from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { emptyBook, emptySheet, applySheetOps, filterTest } from "../viewer/sheet-ops.js";
import { parseRange, addr } from "../viewer/sheet-formula.js";
import { toSerial, todayIn } from "../viewer/sheet-format.js";
import { chartData } from "../viewer/sheet-chart.js";
import { readTable, said } from "../viewer/sheet-said.js";

const today = todayIn(), R = ["North", "South", "East", "West"], St = ["Paid", "Late", "Open", "Sent"], P = ["Coffee beans 1 kg", "Tea", "Mug (white)", "Filter* paper"], N = ["Ann", "Bo", "Cy", "Di Smith"];
// 80 orders up to today, four days apart; one word in another spelling and one with a space behind it, as an export has them
const rows = Array.from({ length: 80 }, (_, i) => ({ no: 1000 + i, day: today - i * 4 + (i % 7 === 0 ? 0.5 : 0), who: N[i % 4], mail: i % 9 ? `${i}@example.com` : null, region: i === 5 ? "north " : i === 6 ? "NORTH" : R[(i * 7) % 4], product: P[(i >> 1) % 4], qty: 1 + (i % 5), price: [4.5, 3, 12, 2][i % 4], amount: (1 + (i % 5)) * [4.5, 3, 12, 2][i % 4] * (i % 20 === 7 ? -1 : 100), status: St[(i * 3) % 4] }));
const model = { book: emptyBook(), sheets: {} }, sid = model.book.sheets[0].id;
model.sheets[sid] = emptySheet();
applySheetOps(model, [{ op: "cells.set", at: "A1", values: [["Order no.", "Order date", "Customer", "E-mail", "Region", "Product", "Qty", "Unit price", "Amount", "Status"], ...rows.map((r) => Object.values(r))], raw: true }, { op: "cells.format", range: "B2:B81", fmt: "yyyy-mm-dd" }, { op: "cells.format", range: "H2:I81", fmt: '"€" #,##0.00' }, { op: "sheet.rename", name: "Orders" }]);
const engine = createEngine(model), T = readTable(engine, model, sid, parseRange("A1:J81"));
const ask = (text, want, o = {}) => said(text, T, { want, today, ...o });
const is = (a, b) => a.trim().toLowerCase() === b.toLowerCase(), sum = (list) => list.reduce((s, r) => s + r.amount, 0), near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m}: ${a}, not ${b}`);

// what each filter leaves, and each rule colours, are the rows that fit
const month = (d, k = 0) => { const n = new Date(Date.UTC(1899, 11, 30) + d * 864e5), t = new Date(Date.UTC(1899, 11, 30) + today * 864e5); return (t.getUTCFullYear() - n.getUTCFullYear()) * 12 + t.getUTCMonth() - n.getUTCMonth() === k; };
const WHICH = [
  ["status is paid", (r) => r.status === "Paid"], ["paid", (r) => r.status === "Paid"], ["paid orders over 100", (r) => r.status === "Paid" && r.amount > 100],
  ["north", (r) => is(r.region, "north")], ["from north", (r) => is(r.region, "north")], ["east or west", (r) => is(r.region, "east") || is(r.region, "west")], ["region is not north", (r) => !is(r.region, "north")],
  ["not paid", (r) => r.status !== "Paid"], ["status is not paid or sent", (r) => r.status !== "Paid" && r.status !== "Sent"], ["region east, amount above 500", (r) => is(r.region, "east") && r.amount > 500],
  ["last month", (r) => month(r.day, 1)], ["orders from last month", (r) => month(r.day, 1)], ["this month", (r) => month(r.day)], ["last 30 days", (r) => r.day >= today - 29 && r.day < today + 1], ["older than 90 days", (r) => r.day < today - 90],
  ["without an e-mail", (r) => !r.mail], ["missing e-mail", (r) => !r.mail], ["has an e-mail", (r) => !!r.mail], ["customer is di smith", (r) => r.who === "Di Smith"], ["di smith's orders", (r) => r.who === "Di Smith"],
  ["qty between 2 and 4", (r) => r.qty >= 2 && r.qty <= 4], ["qty from 3 to 5", (r) => r.qty >= 3 && r.qty <= 5], ["qty at least 4", (r) => r.qty >= 4], ["negative amounts", (r) => r.amount < 0], ["unit price at most € 3", (r) => r.price <= 3], ["amount more than 1k", (r) => r.amount > 1000],
  ["order no. is 1005", (r) => r.no === 1005], ["tea and qty over 2", (r) => r.product === "Tea" && r.qty > 2], ["product contains paper", (r) => /paper/.test(r.product)], ["product is “Filter* paper”", (r) => r.product === "Filter* paper"], ["order date before today", (r) => r.day < today],
];
// with an or: what one column may be; between two columns only a colour can say it
WHICH.push(["amount over 500 or under 0", (r) => r.amount > 500 || r.amount < 0], ["amount under 10 or over 500, from north", (r) => (r.amount < 10 || r.amount > 500) && is(r.region, "north")], ["paid, amount over 500 or below 5", (r) => r.status === "Paid" && (r.amount > 500 || r.amount < 5)],
  ["last month or this month", (r) => month(r.day, 1) || month(r.day)], ["order no. is 1005 or 1007", (r) => r.no === 1005 || r.no === 1007], ["qty is 1 or at least 5", (r) => r.qty === 1 || r.qty >= 5], ["e-mail is empty or contains 11", (r) => !r.mail || /11/.test(r.mail)],
  ["from north or south in the last 30 days", (r) => (is(r.region, "north") || is(r.region, "south")) && r.day >= today - 29 && r.day < today + 1]);
test("each sentence shows, and colours, the rows it means and no others", () => {
  for (const [text, fits] of WHICH) {
    const want = rows.map((r, i) => (fits(r) ? i : -1)).filter((i) => i >= 0);
    const f = ask(text, "filter");
    assert.ok(f.filters, `${text}: ${f.why}`);
    const tests = f.filters.map(([c, x]) => [c, filterTest(x)]);
    assert.deepEqual(rows.map((_, i) => i).filter((i) => tests.every(([c, t]) => { const s = engine.show(sid, i + 1, c); return t(s.value, s.text); })), want, `filter: ${text} (${f.say})`);
    const r = ask(text, "rule");
    assert.ok(r.rule, `${text}: ${r.why}`);
    const m = structuredClone(model); applySheetOps(m, [{ op: "cells.set", at: "M2", values: [[r.rule.value]] }, { op: "cells.fill", from: "M2", to: "M2:M81" }]);
    const e = createEngine(m);
    assert.deepEqual(rows.map((_, i) => i).filter((i) => e.value(sid, i + 1, 12) === true), want, `rule: ${text} ${r.rule.value}`);
    applySheetOps(m, [{ op: "cf.add", range: r.range, rule: r.rule }]);
  }
});

test("one of two columns: a colour says it, a filter doesn't, and what can be read two ways isn't guessed", () => {
  const x = ask("north or amount over 500", "rule"), m = structuredClone(model);
  assert.equal(x.say, "Rows where Region is North or Amount is over 500");
  applySheetOps(m, [{ op: "cells.set", at: "M2", values: [[x.rule.value]] }, { op: "cells.fill", from: "M2", to: "M2:M81" }]);
  const e = createEngine(m); rows.forEach((r, i) => assert.equal(e.value(sid, i + 1, 12) === true, is(r.region, "north") || r.amount > 500, `${i}`));
  assert.match(ask("north or amount over 500", "filter").why, /within one column/);
  for (const t of ["paid and north or amount over 500", "north or amount over 500 and paid", "not paid or not sent", "north or", "amount over 100 or 200"]) for (const w of ["rule", "filter"]) assert.ok(ask(t, w).left != null, `${w}: ${t}: ${ask(t, w).say}`);
});

test("the ten largest, however it is said", () => {
  const v = rows.map((r) => r.amount).sort((a, b) => b - a);
  for (const t of ["top 10 amount", "ten largest amounts", "the 10 highest amount", "largest ten amount", "10 biggest by amount"]) { const f = ask(t, "filter"); assert.deepEqual(f.filters?.[0]?.[1], { op: "gte", value: v[9] }, `${t}: ${f.why}`); }
  assert.deepEqual(ask("three lowest amounts", "filter").filters[0][1], { op: "lte", value: v.at(-3) });
  const c = ask("amount by customer, the three largest", "chart"); assert.deepEqual([c.type, c.group, c.top, c.say], ["bar", "label", 3, "Column chart of Amount by Customer, the 3 largest"]);
  assert.equal(ask("bar chart of the 5 largest products by amount", "chart").top, 5);
  assert.equal(ask("pie of the two smallest regions by qty", "chart").top, -2);
});

test("a total, an average and a count in words are the formula that gives them", () => {
  const paid = rows.filter((r) => r.status === "Paid"), north = rows.filter((r) => is(r.region, "north"));
  for (const [text, want] of [
    ["total of amount where status is paid", sum(paid)], ["sum of amount", sum(rows)], ["average amount for east", sum(rows.filter((r) => is(r.region, "east"))) / rows.filter((r) => is(r.region, "east")).length],
    ["total amount in north", sum(north)], ["how many orders from north", north.length], ["number of late orders", 20], ["highest unit price", 12], ["lowest qty in south", 1],
    ["count of paid orders over 100", paid.filter((r) => r.amount > 100).length], ["total of amount where status is paid or sent", sum(rows.filter((r) => /Paid|Sent/.test(r.status)))], ["total amount last month", sum(rows.filter((r) => month(r.day, 1)))],
    ["how many customers", 4], ["how many without e-mail", 9], ["total qty where product is “Filter* paper”", rows.filter((r) => r.product === "Filter* paper").reduce((s, r) => s + r.qty, 0)], ["total sales", sum(rows)],
    ["total amount over 500 or under 10", sum(rows.filter((r) => r.amount > 500 || r.amount < 10))], ["how many orders with amount over 100 or qty over 3", rows.filter((r) => r.amount > 100 || r.qty > 3).length], ["total amount for paid or sent orders from north or east", sum(rows.filter((r) => /Paid|Sent/.test(r.status) && (is(r.region, "north") || is(r.region, "east"))))],
    ["count of orders in the last 30 days or this month", rows.filter((r) => (r.day >= today - 29 && r.day < today + 1) || month(r.day)).length], ["how many orders without e-mail or qty over 4", rows.filter((r) => !r.mail || r.qty > 4).length],
  ]) {
    const x = ask(text, "formula"); assert.ok(x.f, `${text}: ${x.why}`);
    const m = structuredClone(model); applySheetOps(m, [{ op: "cells.set", at: "M2", values: [[x.f]] }]);
    near(createEngine(m).value(sid, 1, 12), want, `${text} ${x.f}`);
  }
});

test("a column called Total, Number or Count beside it: the first word still says what to do", () => {
  const m = { book: emptyBook(), sheets: {} }, s1 = m.book.sheets[0].id;
  m.sheets[s1] = emptySheet();
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Who", "Price", "Number", "Total", "Number of seats"], ["Ann", 4, 3, 12, 1], ["Bo", 5, 2, 10, 2], ["Ann", 2, 9, 18, 4]] }]);
  const T2 = readTable(createEngine(m), m, s1, parseRange("A1:E4")), f = (text) => said(text, T2, { want: "formula", today }).f ?? null;
  for (const [text, want] of [["total of total where who is ann", '=SUMIFS(D2:D4,A2:A4,"Ann")'], ["total of number", "=SUM(C2:C4)"], ["total price", "=SUM(B2:B4)"], ["sum of total", "=SUM(D2:D4)"], ["highest total", "=MAX(D2:D4)"], ["total number of seats", "=SUM(E2:E4)"], ["average number of seats", "=AVERAGE(E2:E4)"]]) assert.equal(f(text), want, text);
  // nothing says what to do with it: the agent's
  for (const text of ["total where who is ann", "number of seats"]) assert.equal(f(text), null, text);
});

test("a chart in words adds up what it says", () => {
  const d = (text) => { const x = ask(text, "chart"); assert.ok(x.range, `${text}: ${x.why}`); return { ...x, d: chartData(engine, sid, x, null, model.sheets[sid]) }; };
  const a = d("amount by region");
  assert.equal(a.type, "bar"); assert.equal(a.say, "Column chart of Amount by Region"); assert.equal(a.d.labels.length, 4);
  near(a.d.series[0].values[a.d.labels.indexOf("North")], sum(rows.filter((r) => is(r.region, "north"))), "North");
  const b = d("line of amount over time");
  assert.equal(b.type, "line"); assert.equal(b.group, "month"); near(b.d.series[0].values.at(-1), sum(rows.filter((r) => month(r.day))), "this month");
  assert.equal(d("total sales by region as a pie").type, "pie"); assert.deepEqual(d("qty and amount per product").d.series.map((s) => s.name), ["Qty", "Amount"]);
  assert.equal(d("histogram of unit price").type, "histogram"); assert.equal(d("stacked columns of amount by month").type, "stacked");
});

test("what isn't sure isn't done: it says which word, and the agent gets it", () => {
  for (const [text, want, why] of [
    ["purple cows", "filter", /purple/], ["status is shipped", "filter", /shipped.*Status/], ["overdue", "rule", /which date/], ["orders per month", "chart", /doesn't count/], ["average amount by region", "chart", /adds up/],
    ["amount by region for paid orders", "chart", /every row/], ["amount per week", "chart", /by month or by day/], ["qty 3", "filter", /over, under/], ["customer over 100", "filter", /holds words/],
    ["total of margin", "formula", /margin/], ["total of customer", "formula", /holds words/], ["amount is paid", "filter", /./], ["paid and late", "filter", /./], ["", "filter", /^$/],
  ]) {
    const x = ask(text, want);
    if (text === "paid and late") { assert.deepEqual(x.filters?.[0][1].values, ["paid", "late"].map((v) => v[0].toUpperCase() + v.slice(1))); continue; }       // people say and for or
    assert.ok(x.left != null, `${text}: ${JSON.stringify(x)}`); assert.match(x.why, why, text);
  }
});

test("in the cell someone stands in, and highest or newest first", () => {
  assert.equal(ask("over 3", "rule", { col: 6 }).range, "G2:G81"); assert.equal(ask("over 3", "rule").range, "I2:I81"); assert.equal(ask("rows where amount is over 3", "rule").range, "A2:J81");
  assert.deepEqual(ask("paid, highest first", "filter", { col: 9 }).sort, [{ c: 8, desc: true }]); assert.deepEqual(ask("newest first", "filter").sort, [{ c: 1, desc: true }]);
  const top = ask("top 10 amount", "filter"), ten = [...rows].sort((a, b) => b.amount - a.amount)[9].amount;
  assert.deepEqual(top.filters, [[8, { op: "gte", value: ten }]]); assert.match(ask("late in red", "rule").rule.fill, /^#fde2e1$/);
});

test("a chart that is there is changed in words, and what they don't speak of stays", () => {
  const col = (n) => T.cols.find((c) => c.name === n), amount = col("Amount"), qty = col("Qty"), region = col("Region"), day = col("Order date");
  const was = { type: "bar", label: region, numbers: [amount], group: "label" }, to = (text, w = was) => { const { say, kind, ...x } = ask(text, "chart", { was: w }); return x; };
  assert.deepEqual(to("as a line"), { type: "line", group: "label" });
  assert.deepEqual(to("make it a pie"), { type: "pie", group: "label" });
  assert.deepEqual(to("only the ten largest"), { type: "bar", group: "label", top: 10 });
  assert.deepEqual(to("the 3 smallest as a bar", { ...was, top: 10 }).top, -3);
  assert.deepEqual(to("all of them", { ...was, top: 10 }), { type: "bar", group: "label" });
  assert.deepEqual(to("by month"), { type: "bar", range: "B1:B81,I1:I81", group: "month" });
  assert.deepEqual(to("by customer"), { type: "bar", range: "C1:C81,I1:I81", group: "label" });
  assert.deepEqual(to("qty"), { type: "bar", range: "E1:E81,G1:G81", group: "label" });
  assert.deepEqual(to("add qty"), { type: "bar", range: "E1:E81,I1:I81,G1:G81", group: "label" });
  assert.deepEqual(to("qty by customer as a pie"), { type: "pie", range: "C1:C81,G1:G81", group: "label" });
  // a chart of each row stays one; the month of one by month stays
  assert.deepEqual(to("as an area", { type: "line", label: day, numbers: [amount] }), { type: "area" });
  assert.deepEqual(to("qty", { type: "line", label: day, numbers: [amount], group: "month" }), { type: "line", range: "B1:B81,G1:G81", group: "month" });
  assert.match(ask("make it nicer", "chart", { was }).left, /nicer/);
  assert.match(ask("make it", "chart", { was }).why, /what to change/);
  assert.match(ask("add qty as a pie", "chart", { was }).why, /one column/);
});

// Five orders of 207 together, with what an export puts between them: a subtotal after each region, or an empty row.
const five = [["North", "Paid", 100, "x"], ["North", "Late", 50, null], ["South", "Paid", 30, "y"], ["South", "Paid", 20, null], ["East", "Open", 7, null]], NAMES = ["Region", "Status", "Amount", "Note"];
function table(list) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } };
  list.forEach((row, r) => row.forEach((v, c) => { if (v != null) m.sheets.s1.cells[addr(r, c)] = typeof v === "string" && v[0] === "=" ? { f: v } : { v }; }));
  const e = createEngine(m), t = readTable(e, m, "s1", { r1: 0, c1: 0, r2: list.length - 1, c2: 3 });
  return { ask: (text, want) => said(text, t, { want, today }), gives: (text) => { const x = said(text, t, { want: "formula", today }); return x.f ? e.evalText(x.f, "s1", 0, 9) : x; } };
}

test("with subtotals among the rows a formula or a colour rule in words is the agent\x27s: it would count them twice (407 for 207); a chart, a filter and a total under the rows go on", () => {
  for (const list of [
    [NAMES, five[0], five[1], ["North total", null, 150, null], five[2], five[3], ["South total", null, 50, null], five[4]],
    [NAMES, five[0], five[1], ["Subtotal", null, "=SUM(C2:C3)", null], five[2], five[3], ["Subtotal", null, "=SUM(C5:C6)", null], five[4], ["Total", null, "=C4+C7+C8", null]],
  ]) {
    const t = table(list);
    for (const text of ["total of amount", "average amount", "highest amount", "number of rows", "how many regions", "total amount where status is paid", "count where amount under 60"]) assert.match(t.ask(text, "formula").why || JSON.stringify(t.ask(text, "formula")), /^row 4 adds up other rows/, text);
    for (const text of ["amount above average", "highest 2 amounts", "region repeated", "amount over 40"]) assert.match(t.ask(text, "rule").why || JSON.stringify(t.ask(text, "rule")), /^row 4 adds up other rows/, text);
    // a scale leaves subtotals out by itself, and so do a filter and a chart: by hand 207 / 5 = 41.4
    assert.ok(t.ask("colour scale in amount", "rule").rule);
    assert.deepEqual(t.ask("amount above average", "filter").filters, [[2, { op: "gt", value: 41.4 }]]);
    assert.ok(t.ask("amount by region", "chart").range);
  }
  const under = table([NAMES, ...five, ["Total", null, "=SUM(C2:C6)", null]]);
  assert.equal(under.gives("total of amount"), 207); assert.equal(under.gives("number of rows"), 5); assert.equal(under.gives("how many regions"), 3); assert.ok(under.ask("amount above average", "rule").rule);
});

test("an empty row between the rows is no row and no region", () => {
  const t = table([NAMES, five[0], five[1], [], five[2], five[3], [], five[4]]);
  for (const [text, want] of [["total of amount", 207], ["average amount", 41.4], ["number of rows", 5], ["how many regions", 3], ["count where region is not north", 3], ["count where note is empty", 3], ["count where status is paid", 3]]) { const x = t.gives(text); assert.equal(x, want, `${text}: ${JSON.stringify(x)}`); }
  // with no column filled in on every row it counts the rows, or asks when there are empty ones between
  const holes = [["a", null, 1, null], [null, "b", 2, null], ["c", "d", null, null]];
  assert.equal(table([NAMES, ...holes]).gives("number of rows"), 3);
  assert.match(table([NAMES, holes[0], [], holes[1], holes[2]]).gives("number of rows").why, /empty rows between/);
});
