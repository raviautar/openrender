// Which number a person leads with: money over a quantity, a total over an average, a count or a percentage last. Shared by
// a dashboard's headline (lib/turn-sheet.mjs) and a chart made from a table (sheet-side.js), so they agree.
//   leadScore({name, unit, by}) -> a number, higher leads; by: "sum" | "last" | "mean" (a dashboard's figure)
//   leadOf(figs) -> the index of the one to lead with
import { TOTAL } from "./sheet-op-parts.js";

export const MONEY = /\b(amount|revenue|sales|turnover|income|profit|cost|costs|spend|spent|value|budget|takings|omzet|bedrag|kosten|winst|umsatz|betrag|gewinn)\b/i;
export const QUANTITY = /\b(qty|quantity|units?|count|aantal|stuks?|pcs|pieces|items|sold|orders|visitors|customers|tickets|nights|verkocht|anzahl|menge|stück)\b/i;
// a price a piece: money, but no sum of anything
export const RATE = /\b(price|prijs|preis|rate|tarief|unit price|per (piece|unit|hour|uur)|stukprijs)\b/i;
// How many and how much: two columns that can't be read on one axis, whatever their size (Items sold and Takings).
export const apart = (a, b) => (QUANTITY.test(a.name) && !MONEY.test(a.name)) !== (QUANTITY.test(b.name) && !MONEY.test(b.name)) && [a, b].some((x) => MONEY.test(x.name) || RATE.test(x.name) || /[$€£¥]/.test(x.unit || ""));
export const leadScore = (m) => ({ sum: 4, last: 2, mean: 0 }[m.by] ?? 0) + (m.unit && "$€£¥".includes(m.unit.trim()) ? 3 : 0) + (MONEY.test(m.name) ? 2 : 0) + (TOTAL.test(m.name) ? 1 : 0) - (QUANTITY.test(m.name) ? 2 : 0) - (m.unit === "%" ? 2 : 0) - (RATE.test(m.name) ? 3 : 0);
export function leadOf(figs) {
  let n = 0; figs.forEach((m, i) => { if (leadScore(m) > leadScore(figs[n])) n = i; });
  return n;
}
