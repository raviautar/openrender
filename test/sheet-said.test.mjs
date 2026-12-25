// A chart, a colour rule, the rows to show and a formula asked for in words, without a language model
// (viewer/sheet-said.js): what each sentence makes, checked by what it gives on the rows, and what isn't sure isn't done.
import test from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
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

test("a total, an average and a count in words are the formula that gives them", () => {
  const paid = rows.filter((r) => r.status === "Paid"), north = rows.filter((r) => is(r.region, "north"));
  for (const [text, want] of [
    ["total of amount where status is paid", sum(paid)], ["sum of amount", sum(rows)], ["average amount for east", sum(rows.filter((r) => is(r.region, "east"))) / rows.filter((r) => is(r.region, "east")).length],
    ["total amount in north", sum(north)], ["how many orders from north", north.length], ["number of late orders", 20], ["highest unit price", 12], ["lowest qty in south", 1],
    ["count of paid orders over 100", paid.filter((r) => r.amount > 100).length], ["total of amount where status is paid or sent", sum(rows.filter((r) => /Paid|Sent/.test(r.status)))], ["total amount last month", sum(rows.filter((r) => month(r.day, 1)))],
    ["how many customers", 4], ["how many without e-mail", 9], ["total qty where product is “Filter* paper”", rows.filter((r) => r.product === "Filter* paper").reduce((s, r) => s + r.qty, 0)], ["total sales", sum(rows)],
  ]) {
    const x = ask(text, "formula"); assert.ok(x.f, `${text}: ${x.why}`);
    const m = structuredClone(model); applySheetOps(m, [{ op: "cells.set", at: "M2", values: [[x.f]] }]);
    near(createEngine(m).value(sid, 1, 12), want, `${text} ${x.f}`);
  }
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
    ["top 5 customers by amount", "chart", /shows them all/], ["amount by region for paid orders", "chart", /every row/], ["amount per week", "chart", /by month or by day/], ["qty 3", "filter", /over, under/], ["customer over 100", "filter", /holds words/],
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
