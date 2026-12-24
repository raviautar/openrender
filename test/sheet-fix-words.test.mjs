// What a text, a date and a name mean to the sheet, and how they show, as in Excel (or Google Sheets, where Excel has no
// such thing). One block for each thing that was wrong.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sheet, calc, table } from "./sheet-fn.mjs";
import { parseInput, formatValue, toSerial } from "../viewer/sheet-format.js";

const VALUE = "#VALUE!", d = toSerial;
const DAY = d(2026, 12, 10);      // Thursday
// [value, format, locale, how it shows]
const shows = (name, cases) => test(name, () => { for (const [v, f, l, want] of cases) assert.equal(formatValue(v, f, l).text, want, `${v} in ${f}, ${l}`); });

shows("names of months and days are the workbook's language's, or the one the format names", [
  [DAY, "dddd d mmmm yyyy", "nl-NL", "donderdag 10 december 2026"], [DAY, "ddd d mmm", "nl-NL", "do 10 dec"], [d(2026, 3, 1), "mmm yyyy", "nl-NL", "mrt 2026"],
  [d(2026, 3, 3), "d. mmmm yyyy", "de-DE", "3. M\u00e4rz 2026"], [DAY, "ddd, mmm", "de-DE", "Do, Dez"], [DAY, "dddd d mmmm yyyy", "fr-FR", "jeudi 10 d\u00e9cembre 2026"], [d(2026, 7, 14), "mmm", "fr-FR", "juil"],
  [DAY, "dddd d mmmm yyyy", "en-GB", "Thursday 10 December 2026"], [DAY, "ddd mmm mmmmm", "en-US", "Thu Dec D"],
  // Excel writes [$-413] into a file for Dutch, whatever the workbook's own language; F800 is the computer's own
  [DAY, "[$-413]dddd d mmmm yyyy;@", "en-US", "donderdag 10 december 2026"], [DAY, "[$-407]mmmm", "nl-NL", "Dezember"], [DAY, "[$-409]mmmm", "nl-NL", "December"], [DAY, "[$-nl-NL]ddd", "en-US", "do"],
  [DAY, "[$-410]dddd d mmmm", "en-US", "gioved\u00ec 10 dicembre"], [DAY, "[$-F800]mmmm", "nl-NL", "december"], [1234.5, "[$\u20ac-413] #,##0.00", "en-US", "\u20ac 1,234.50"],
  [DAY, "y yy yyy yyyy", "en-US", "26 26 2026 2026"],
]);
table("TEXT writes them in the workbook's language too", [[DAY]], [
  ["=TEXT(A1,\"d mmmm yyyy\")", "10 december 2026"], ["=TEXT(DATE(2026,5,1),\"d mmmm\")", "1 mei"], ["=TEXT(A1,\"[$-409]mmmm\")", "December"], ["=UPPER(TEXT(A1,\"ddd\"))", "DO"],
], { locale: "nl-NL" });
