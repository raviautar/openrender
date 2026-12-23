// A messy export of made-up regional sales, as a walker found it: two title lines, the names on row 4, a Q1 subtotal,
// an empty row, a Q2 subtotal and a TOTAL; a region typed "north", "east" and "WEST", and one day typed as text
// (28-03-2026) among real dates. The seventh sheet for the dashboard, the chart, the pivot and the sort.
// By hand: Jan 179,600, Feb 182,700, Mar 177,760, Apr 177,940, May 176,860, Jun 178,000; Sales 1,072,860, Target 1,116,000.

const D = { jan: 46050, feb: 46081, mar: 46109, apr: 46140, may: 46170, jun: 46201 };
export const MESSY_ROWS = [
  ["Regional sales H1 2026 (export from CRM)"],
  ["Amounts in EUR, excl. VAT. Prelim, June not closed yet!"],
  [],
  ["Month", "Region", "Sales rep", "Sales", "Target", "Notes"],
  [D.jan, "North", "Ana Ruiz", 51000, 50000], [D.jan, "South", "Tom Berg", 40740, 42000], [D.jan, "East", "Lia Chen", 43700, 46000], [D.jan, "West", "Sam Okafor", 44160, 48000],
  [D.feb, "North", "Ana Ruiz", 52500, 50000], [D.feb, "South", "Tom Berg", 42420, 42000], [D.feb, "East", "Lia Chen", 45540, 46000], [D.feb, "West", "Sam Okafor", 42240, 48000],
  [D.mar, "north", "Ana Ruiz", 49500, 50000], [D.mar, "South", "Tom Berg", 42000, 42000], [null, "East", "Lia Chen", 47380, 46000], [D.mar, "West", "Sam Okafor", 38880, 48000, "lost Kappa account"],
  ["Q1 subtotal", null, null, "=SUM(D5:D16)", "=SUM(E5:E16)"],
  [],
  [D.apr, "North", "Ana Ruiz", 52000, 50000], [D.apr, "South", "Tom Berg", 41160, 42000], [D.apr, "east", "Lia Chen", 48300, 46000], [D.apr, "West", "Sam Okafor", 36480, 48000],
  [D.may, "North", "Ana Ruiz", 53000, 50000], [D.may, "South", "Tom Berg", 42840, 42000], [D.may, "East", "Lia Chen", 46460, 46000], [D.may, "WEST", "Sam Okafor", 34560, 48000, "rep on leave 2 wks"],
  [D.jun, "North", "Ana Ruiz", 51500, 50000, "incl. one-off deal"], [D.jun, "South", "Tom Berg", 43680, 42000], [D.jun, "East", "Lia Chen", 49220, 46000], [D.jun, "West", "Sam Okafor", 33600, 48000],
  ["Q2 subtotal", null, null, "=SUM(D19:D30)", "=SUM(E19:E30)"],
  ["TOTAL", null, null, "=D17+D31", "=E17+E31"],
];
// The ops that make it on a new sheet: the rows, its formats, the title merged, the day typed as text kept as text.
export const MESSY_OPS = [
  { op: "cells.set", at: "A1", values: MESSY_ROWS.map((r) => (r.length ? r : [null])) },
  { op: "cells.set", at: "A15", values: [["28-03-2026"]], raw: true },
  { op: "cells.format", range: "A5:A30", fmt: "m/d/yyyy" },
  { op: "cells.format", range: "D5:E32", fmt: '"€" #,##0' },
  { op: "merge", range: "A1:F1" },
];
export const MESSY_FORMATS = { "A5:A30": "m/d/yyyy", "D5:E32": '"€" #,##0' };
