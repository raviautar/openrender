---
name: sheets
description: Build and change spreadsheets in OpenRender while the user edits the same sheet. Use for a sheet, spreadsheet, budget, tracker, model with formulas, chart or pivot table, comments on a cell, or an Excel or CSV export.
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
- The answer shows what the cells now show. An error like `#NAME?` or `#REF!` means the formula needs fixing.

Prefer formulas over numbers you worked out yourself: a total is `=SUM(B2:B9)`, not 1,240, so it stays right when the user changes a value.

## Formulas

References are `A1`, `$A$1` (fixed when copied), `A1:C9`, whole columns `B:B` and rows `2:2`, another tab `Sheet2!A1` or `'My data'!A1:B4`, and named ranges. Operators: `+ - * / ^ &` (joins text), `= <> < > <= >=`, `%`.

The functions (89): ABS, AND, AVERAGE, AVERAGEIF, CHOOSE, COLUMN, COLUMNS, CONCAT, CONCATENATE, COUNT, COUNTA, COUNTBLANK, COUNTIF, COUNTIFS, DATE, DATEDIF, DAY, EDATE, EOMONTH, EXACT, EXP, FALSE, FILTER, FIND, HLOOKUP, IF, IFERROR, IFNA, IFS, INDEX, INT, ISBLANK, ISERROR, ISNA, ISNUMBER, ISTEXT, LARGE, LEFT, LEN, LN, LOG10, LOWER, MATCH, MAX, MEDIAN, MID, MIN, MOD, MONTH, NA, NETWORKDAYS, NOT, NOW, OR, PI, PIVOT, POWER, PRODUCT, PROPER, REPT, RIGHT, ROUND, ROUNDDOWN, ROUNDUP, ROW, ROWS, SEARCH, SEQUENCE, SMALL, SORT, SQRT, SUBSTITUTE, SUM, SUMIF, SUMIFS, SUMPRODUCT, TEXT, TEXTJOIN, TODAY, TRIM, TRUE, UNIQUE, UPPER, VALUE, VLOOKUP, WEEKDAY, XLOOKUP, XOR, YEAR. A name outside this list gives `#NAME?`.

FILTER, SORT, UNIQUE, SEQUENCE and PIVOT spill: the result fills the cells below and to the right. Leave those cells empty, or the formula shows `#SPILL!`. Dates are numbers (days since 1899-12-30) with a date format, as in Excel.

Errors: `#DIV/0!`, `#REF!` (a reference to a deleted row, column or tab), `#NAME?`, `#VALUE!`, `#N/A` (a lookup found nothing), `#NUM!`, `#SPILL!`, `#CYCLE!` (a formula that leads back to itself) and `#ERROR!` (a formula that can't be read).

## Formatting

`format_cells {id, range, ...}` on a range like `A1:D1`, `B:B` or `2:2`:

- `fmt`: `0.00`, `#,##0`, `0%`, `0.0%`, `$#,##0.00`, `yyyy-mm-dd`, `mmm d, yyyy`, `h:mm AM/PM`, `@` (plain text) or `General`.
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
| `cells.copy` | `from`, `to`, `fromSheet?`, `cut?`: formulas move with the block; after a cut, references to the cut cells follow them |
| `sheet.add`, `sheet.rename`, `sheet.move`, `sheet.duplicate`, `sheet.hide`, `sheet.protect`, `sheet.delete` | `name`, `sheet`, `to`, `hidden`, `on` |
| `freeze` | `rows?`, `cols?` |
| `merge`, `unmerge` | `range` |
| `table.add`, `table.update`, `table.remove` | `range`, `name?`, `table`, `header?` |
| `sort` | `table` or `range`, `by: [{col: "B", desc?}]`, `header?`. Last rows that add up the rows above (a total) stay at the bottom. |
| `filter.set`, `filter.clear` | `table`, `col: "B"`, `values` (the ones to show) or `test` (gt, lt, gte, lte, eq, ne, between, contains, empty, notEmpty) with `value`, `value2`; `query` shows rows holding a text |
| `chart.add`, `chart.update`, `chart.remove` | `type` (bar, column, stacked, line, area, pie, scatter), `range`, `title?`, `at?`, `w?`, `h?`; `chart` for the others |
| `pivot.add` | `from: "Sheet1!A1:D9"` (the data, header row first), `rows: ["Day"]`, `cols?: ["Sport"]` (one), `values: [{field: "km", by: "sum"}]`, `filters?: [{field, keep: [values]} or {field, match: ">=2"}]`, `at?` ("Sheet2!F1"; left out, a new sheet "Pivot table" after the data's) |
| `pivot.update` | `sheet`, `at?` (A1), and any of `from`, `rows`, `cols`, `values`, `filters`; what is left out stays |
| `name.set`, `name.remove` | `name`, `ref: "Sheet1!B2:B9"` |
| `cf.add`, `cf.remove` | `range`, `rule`: `{kind: "scale"}` or `{kind: gt, lt, between, contains or eq, value, value2?, fill?, color?}`; `id` |
| `protect.range` | `range`, `on` |
| `book.update` | `locale?` (en-US, en-GB, nl-NL, de-DE or fr-FR), `timeZone?` (like Europe/Amsterdam; TODAY and NOW follow it) |

The full list with every field is at the top of `viewer/sheet-ops.js`.

A header typed over rows becomes a table, with filters on each column. Put totals in the row under a table: sorting keeps them at the bottom. A chart left without `at` sits one empty column right of its data. Its `range` may name another tab (`Data!A1:C9`) and leave columns out (`A1:A9,C1:C9`).

## Pivot tables

A pivot table sums up data by the values in one or two of its columns. It is one formula in its top-left cell that spills, so it follows its data:

```
=PIVOT(colField, "rows", Sheet1!$A$1:$A$9, "sum", Sheet1!$C$1:$C$9, ...)
```

The first argument is the column field's range, or empty. Then pairs of a kind and a range, header row included: `"rows"` (a row field; several nest in order), `"sum"`, `"count"`, `"counta"`, `"countunique"`, `"average"`, `"min"`, `"max"`, `"percent"` (of the total) for values, and `"filter"`. After a field come its settings as pairs: `"order","desc"` and `"heading","text"` on a row field, `"sort","asc"|"desc"` and `"heading"` on a value, `"keep",{"Run","Swim"}` or `"match",">=2"` on a filter. The result has a header row ("Sum of km"), a bold Total row, then one row per value with blanks where nothing falls. With a column field, only the first value shows.

Build one with `pivot.add` rather than typing the formula: it finds fields by header text (or column letter), checks them, and puts the pivot on its own sheet. Change it with `pivot.update`. `get_sheet` on that sheet lists each pivot under "Pivot tables" with where it sits, what it spills over, its data, fields and formula. In Excel a pivot goes out as its values; a file with a PIVOT formula opens as a working pivot.

## Into a dashboard

`turn_into {id, to: "data"}` makes a dashboard that reads this sheet live: the totals of the main table against the period before or with the highest, the sheet's own charts (or one its columns ask for), filters on columns whose words repeat, every row, and loose cells at the end. It needs a row of names over each table. Then check that the sentence at the top says what matters, and change it with the data skill when it doesn't.

## Good to know

- A comment's anchor has `anchor.sheet` (the tab's id), `anchor.sheetName`, `anchor.cell` (like `B6`), and the cell's shown `anchor.value` and `anchor.formula`. Read around it with `get_sheet {id, sheet, range, formulas: true}`; the rest is the comments skill.
- The user exports to Excel (every tab, formulas and charts kept) and CSV (one tab, as shown), and imports both.
- HTTP with no MCP tool: `GET /api/artifacts/<id>/sheet/values?sheet=&range=&formulas=1&formats=1`, `GET /api/artifacts/<id>/sheet/export?format=xlsx|csv&sheet=`, and `POST /api/artifacts/<id>/sheet/import?format=csv|xlsx&sheet=&name=` with the file as the body.
- On disk a sheet is `project/sheet.json` (tabs, locale, time zone, named ranges) and one `project/sheets/<id>.json` per tab, one cell per line.
