---
name: sheets
description: Build and change spreadsheets in OpenRender while the user edits the same sheet. Use for a sheet, spreadsheet, budget, tracker, model with formulas, chart or pivot table, comments on a cell, or an Excel or CSV file in or out.
---

# Sheets in OpenRender

A sheet is a workbook of tabs, each a grid of cells with formulas the server works out. Every write is a small change applied to the latest files, so the user can type elsewhere in the sheet while you work.

## The loop

Follow the openrender skill's loop; read with `get_sheet`, write with `set_cells`, `format_cells` and `edit_sheet`. `get_sheet {id}` shows the used range as the user sees it, values worked out; add `formulas: true` for formulas and `formats: true` for formats and cell types. Pass the `base` it prints on to your next write: when someone moved or sorted rows in between, the write is refused and nothing lands in the wrong row; read again and write to where the cells are now.

## Writing cells

`set_cells {id, sheet?, at: "A1", values: [[...], ...]}` writes a block from `at`, row by row.

- A string that starts with `=` is a formula: `"=SUM(B2:B9)"`, `"=B2*C2"`, `"=VLOOKUP(A2,Prices!A:B,2,FALSE)"`.
- Other text is read as the user would type it: `"12%"` is 0.12 shown as a percent, `"$1,200"` a currency, `"1,200"` a number with a thousands separator, `"2026-12-10"` a date, `"TRUE"` a boolean. `raw: true` keeps text as text.
- Numbers and `true` or `false` stay what they are; `null` clears a cell.
- The answer shows the cells as they are now, and any cell elsewhere your write gave an error. Fix those before you go on.

Prefer formulas over numbers you worked out yourself: a total is `=SUM(B2:B9)`, not 1,240, so it stays right when the user changes a value.

A file the user has goes in whole, not typed over: `import_sheet {path}` makes a sheet from an Excel, CSV or TSV file, with `id` it adds tabs to that one (`sheet` fills an empty tab). A CSV is read as typed, so 7.50 becomes 7.5 and =1+2 a formula (a code like 007 stays as it is): `text: true` keeps every field as written. Tell the user what the answer says didn't come in.

## Protected cells

`get_sheet` lists them. The user locked them so nobody changes them by mistake: a write that touches one, or takes protection off, is refused with the cells named. Work around them, or ask; `over: true` only when the user said so.

## Formulas

References are `A1`, `$A$1` (fixed when copied), `A1:C9`, whole columns `B:B` and rows `2:2`, another tab `Sheet2!A1` or `'My data'!A1:B4`, and named ranges. Operators: `+ - * / ^ &` (joins text), `= <> < > <= >=`, `%`.

The functions: ABS, AND, AVERAGE, AVERAGEIF, CHOOSE, COLUMN(S), CONCAT(ENATE), COUNT, COUNTA, COUNTBLANK, COUNTIF(S), DATE, DATEDIF, DAY, EDATE, EOMONTH, EXACT, EXP, FALSE, FILTER, FIND, FV, HLOOKUP, IF, IFERROR, IFNA, IFS, INDEX, INT, IPMT, IRR, ISBLANK, ISERROR, ISNA, ISNUMBER, ISTEXT, LARGE, LEFT, LEN, LN, LOG10, LOWER, MATCH, MAX, MEDIAN, MID, MIN, MOD, MONTH, NA, NETWORKDAYS, NOT, NOW, NPER, NPV, OR, PI, PIVOT, PMT, POWER, PPMT, PRODUCT, PROPER, PV, RATE, REPT, RIGHT, ROUND(DOWN, UP), ROW(S), SEARCH, SEQUENCE, SMALL, SORT, SQRT, SUBSTITUTE, SUM, SUMIF(S), SUMPRODUCT, TEXT, TEXTJOIN, TODAY, TRIM, TRUE, UNIQUE, UPPER, VALUE, VLOOKUP, WEEKDAY, XLOOKUP, XOR, YEAR. Any other name gives `#NAME?`.

FILTER, SORT, UNIQUE, SEQUENCE and PIVOT spill: the result fills the cells below and to the right. Leave those cells empty, or the formula shows `#SPILL!`. Dates are numbers (days since 1899-12-30) with a date format, as in Excel.

Errors: `#DIV/0!`, `#REF!` (a reference to a deleted row, column or tab), `#NAME?`, `#VALUE!`, `#N/A` (a lookup found nothing), `#NUM!`, `#SPILL!`, `#CYCLE!` (a formula that leads back to itself) and `#ERROR!` (a formula that can't be read).

## Formatting

`format_cells {id, range, ...}` on a range like `A1:D1`, `B:B` or `2:2`:

- `fmt`: `0.00`, `#,##0`, `0%`, `0.0%`, `$#,##0.00`, `€#,##0`, `yyyy-mm-dd`, `mmm d, yyyy`, `h:mm AM/PM`, `@` (plain text) or `General`.
- `bold`, `italic`, `underline`, `strike`, `color`, `fill`, `align` (left, center, right), `valign`, `wrap` (wrap, overflow, clip), `size` (points; 10 is the default).
- `borders` (all, outer, inner, top, bottom, left, right, none) with `borderColor` and `borderStyle`.
- `type`: `checkbox`, `dropdown` (with `options`, as text or `{label, color}`), `date` or `person`; `null` takes the type off.

## Everything else: edit_sheet

`edit_sheet {id, ops: [...]}` applies ops in order, all or none; the error says why. Name a tab by id or name (`sheet`); leave it out for the first tab.

| Op | Fields |
| --- | --- |
| `rows.insert`, `rows.delete` | `at` (row number), `count?`. Every formula in the workbook follows. |
| `cols.insert`, `cols.delete` | `at` ("C" or a number), `count?` |
| `rows.resize`, `cols.resize`, `rows.hide`, `cols.hide` | `at`, `count?`, `size` or `hidden` |
| `cells.clear` | `range`, `what?`: all, contents or formats |
| `cells.fill` | `from`, `to`: the fill handle, a series (numbers, dates, weekdays, months, "Item 1") or copies, formulas moving |
| `cells.copy` | `from`, `to`, `fromSheet?`, `cut?`: formulas move with the block; after a cut, references to the cut cells follow them; `values: true` copies what they show, without formulas |
| `sheet.add`, `sheet.rename`, `sheet.move`, `sheet.duplicate`, `sheet.hide`, `sheet.protect`, `sheet.delete` | `name`, `sheet`, `to`, `hidden`, `on` |
| `freeze` | `rows?`, `cols?`. A long title in a frozen column is cut at its edge: freeze only rows, or wrap it. |
| `merge`, `unmerge` | `range` |
| `table.add`, `table.update`, `table.remove` | `range`, `name?`, `table`, `header?` |
| `sort` | `table` or `range`, `by: [{col: "B", desc?}]`, `header?`: true keeps the first row of a range on top (done by itself over numbers or dates; the answer says). Last rows that add up the rows above (a total) stay at the bottom. |
| `filter.set`, `filter.clear` | `table`, `col: "B"`, `values` (the ones to show) or `test` (gt, lt, gte, lte, eq, ne, between, contains, empty, notEmpty) with `value`, `value2`; `query` shows rows holding a text |
| `chart.add`, `chart.update`, `chart.remove` | `type` (bar, column, stacked, line, area, pie, scatter), `range`, `title?`, `at?`, `w?`, `h?`, `legend?`, `byRows?`; `chart` for the others |
| `pivot.add` | `from: "Sheet1!A1:D9"` (the data, header row first), `rows: ["Day"]`, `cols?: ["Sport"]` (one), `values: [{field: "km", by: "sum"}]`, `filters?: [{field, keep: [values]} or {field, match: ">=2"}]`, `at?` ("Sheet2!F1"; left out, a new sheet "Pivot table" after the data's) |
| `pivot.update` | `sheet`, `at?` (A1), and any of `from`, `rows`, `cols`, `values`, `filters`; what is left out stays |
| `name.set`, `name.remove` | `name`, `ref: "Sheet1!B2:B9"` |
| `cf.add`, `cf.remove` | `range`, `rule`: `{kind: "scale"}` or `{kind: gt, lt, between, contains or eq, value, value2?, fill?, color?}`; `id` |
| `protect.range` | `range`, `on` (false also for a part of a protected range) |
| `book.update` | `locale?` (en-US, en-GB, nl-NL, de-DE or fr-FR), `timeZone?` (like Europe/Amsterdam; TODAY and NOW follow it) |

A header typed over rows becomes a table, with filters on each column. Put totals in the row under a table: sorting keeps them at the bottom. A chart left without `at` sits one empty column right of its data. Its `range` holds the names and labels too, may name another tab (`Data!A1:C9`) and leave columns out (`A1:A9,C1:C9`). Series in rows work as well: the header row and the rows you want (`A3:M3,A7:M7,A12:M12`). The answer says what the chart plots; check that it's what you meant.

## Pivot tables

`pivot.add` sums up data by one or two of its columns, on a sheet of its own; it finds fields by header text or column letter. Change it with `pivot.update`. It is one `=PIVOT(...)` formula that spills from its top-left cell and follows its data; `get_sheet` on its sheet lists it under "Pivot tables". With a column field only the first value shows. In Excel it goes out as its values.

## Make it read well

A header row that stands out (bold, a light fill), frozen when there's much below it; totals bold with a line above; one number format per column, with its unit; inputs apart from what is worked out from them. A chart goes beside or under its data, never over it. Then `look_at {id, sheet}`: text cut off at a column's edge, a chart on top of cells, a legend nobody can read. Fix what you see.

## Into a dashboard

`turn_into {id, to: "data"}` makes a dashboard that reads this sheet live: the totals of the main table against the period before or with the highest, the sheet's own charts (or one its columns ask for), filters on columns whose words repeat, every row, and loose cells at the end. It needs a row of names over each table. Then check that the sentence at the top says what matters, and change it with the data skill when it doesn't.

## Good to know

- A comment's anchor has `anchor.sheet` (the tab's id), `anchor.sheetName`, `anchor.cell` (like `B6`), and the cell's shown `anchor.value` and `anchor.formula`. Read around it with `get_sheet {id, sheet, range, formulas: true}`; the rest is the comments skill.
- `export_artifact` saves it as Excel (every tab, formulas, charts, tables, drop-downs and conditional colours; the answer lists what Excel can't hold) or CSV (one tab, as shown).
- On disk a sheet is `project/sheet.json` (tabs, locale, time zone, named ranges) and one `project/sheets/<id>.json` per tab, one cell per line.
