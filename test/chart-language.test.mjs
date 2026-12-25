// A chart in a Dutch, German, French or British sheet writes numbers, months and days as that sheet's cells do: €1.234,50
// beside an axis that said "€1.5K" reads as one and a half euro there. American English is as it was.
import test from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import { emptyBook, emptySheet, applySheetOps } from "../viewer/sheet-ops.js";
import { chartData, chartSvg, chartWords } from "../viewer/sheet-chart.js";
import { monthName, withUnit } from "../viewer/chart-draw.js";
import { formatValue, LOCALES } from "../viewer/sheet-format.js";

const MONEY = { "nl-NL": "€ #,##0.00", "de-DE": "#,##0.00 €", "fr-FR": "#,##0.00 €" };
const plain = (s) => s.replace(/[\u00a0\u202f]/g, " ");
function said(locale, chart) {
  const m = { book: { ...emptyBook(), locale }, sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Day", "Revenue"], ["2026-01-05", 1234567.5], ["2026-03-05", 850000], ["2026-10-07", 12500.25]] },
    { op: "cells.format", range: "A2:A4", fmt: "yyyy-mm-dd" }, { op: "cells.format", range: "B2:B4", fmt: MONEY[locale] || "$#,##0.00" }]);
  const c = { range: "A1:B4", ...chart }, d = chartData(createEngine(m), "s1", c);
  return { words: chartWords(c, d), texts: [...chartSvg(c, d, { w: 700, h: 320 }).matchAll(/<(?:text|title)[^>]*>([^<]*)/g)].map((x) => plain(x[1])) };
}

test("the months are the ones the sheet writes", () => {
  for (const l of Object.keys(LOCALES)) for (let m = 0; m < 12; m++) assert.equal(monthName(l, m), formatValue(46037 + m * 30.4, "mmm", l).text, `${l} ${m + 1}`);
});

test("Dutch, German and French: months, decimal commas, their own thousands and millions, € where the cells have it", () => {
  const nl = said("nl-NL", { type: "bar", group: "month" });
  assert.ok(["€ 0", "€ 500K", "€ 1 mln", "€ 1,25 mln", "jan 2026", "mrt 2026", "okt 2026"].every((t) => nl.texts.includes(t)), nl.texts.join(" | "));
  assert.ok(nl.texts.some((t) => t.endsWith("jan 2026: € 1,23 mln")));
  assert.match(nl.words, /jan 2026 … okt 2026/);
  const de = said("de-DE", { type: "bar", group: "month" }).texts;
  assert.ok(["0 €", "500 Tsd. €", "1,25 Mio. €", "Mrz 2026", "Okt 2026"].every((t) => de.includes(t)), de.join(" | "));
  const fr = said("fr-FR", { type: "bar", group: "month" }).texts;
  assert.ok(["0 €", "500 k €", "1,25 M €", "janv 2026"].every((t) => fr.includes(t)), fr.join(" | "));
});

test("a day over a scatter: the day first, but for American English", () => {
  const tip = (l) => said(l, { type: "scatter" }).texts.find((t) => /850/.test(t) && /2026/.test(t));
  assert.equal(tip("en-US"), "Mar 5, 2026: $850K");
  assert.equal(tip("en-GB"), "5 Mar 2026: $850K");
  assert.equal(tip("nl-NL"), "5 mrt 2026: € 850K");
  assert.equal(tip("de-DE"), "5. Mrz 2026: 850 Tsd. €");
});

test("a histogram's buckets too, and its count has no halves", () => {
  const nl = said("nl-NL", { type: "histogram", range: "B1:B4" }).texts;
  assert.ok(nl.some((t) => t.includes("€ 750K–€ 1 mln")), nl.join(" | "));
  assert.ok(nl.includes("1") && !nl.includes("0,5"), nl.join(" | "));
});

test("one chart's language doesn't stay for the next", () => {
  said("nl-NL", { type: "bar" });
  assert.equal(withUnit(1234.5, "$"), "$1,234.5");
  const us = said("en-US", { type: "bar", group: "month" }).texts;
  assert.ok(["$1.25M", "Mar 2026", "Oct 2026"].every((t) => us.includes(t)), us.join(" | "));
});
