---
name: sheets
description: Build and change spreadsheets in OpenRender while the user edits the same sheet. Use when the user asks for a sheet, a spreadsheet, a table of numbers, a budget, a tracker, a model with formulas, a chart or a pivot table in OpenRender, sends comments on a cell, or wants a sheet exported to Excel or CSV.
---

# Sheets in OpenRender

A sheet is a workbook of tabs, each a grid of cells with formulas that the server works out. The user types in the same sheet in their browser while you work, often in another part of it. Every write is a small change the server applies to the latest files, in order, so neither of you loses work. Your changes show on their page at once.

## The loop

1. `create_artifact {type: "sheet", title}` and give the user the link straight away.
2. `get_sheet {id}` before every change. It shows the used range as the user sees it, values worked out, with column letters and row numbers. Add `formulas: true` for the formulas and `formats: true` for formats and cell types. The user edits too, so what you read a minute ago is old.
3. Write with `set_cells`, format with `format_cells`, and change the rest with `edit_sheet`.
4. Say in a line what you added or changed, and give the link.

## Writing cells

`set_cells {id, sheet?, at: "A1", values: [[...], ...]}` writes a block from `at`, row by row.

- A string that starts with `=` is a formula: `"=SUM(B2:B9)"`, `"=B2*C2"`, `"=VLOOKUP(A2,Prices!A:B,2,FALSE)"`.
- Other text is read as the user would type it: `"12%"` is 0.12 shown as a percent, `"$1,200"` a currency, `"1,200"` a number with a thousands separator, `"2026-12-10"` a date, `"TRUE"` a boolean. `raw: true` keeps text as text.
- Numbers and `true` or `false` stay what they are; `null` clears a cell.
- The answer shows what the cells now show. Read it: an error like `#NAME?` or `#REF!` means the formula needs fixing.

Prefer formulas over numbers you worked out yourself: a total is `=SUM(B2:B9)`, not 1,240. Then it stays right when the user changes a value.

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

`edit_sheet {id, ops: [...]}` applies ops in order, all or none: if one is wrong, nothing changes and the error says why. Name a tab by its id or its name (`sheet`); leave it out for the first tab.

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

## Pivot tables

A pivot table sums up a block of data by the values in one or two of its columns. It is one formula in its top-left cell, and it spills, so it follows its data as the user types:

```
=PIVOT(colField, "rows", Sheet1!$A$1:$A$9, "sum", Sheet1!$C$1:$C$9, ...)
```

The first argument is the column field's range, or empty. Then pairs of a kind and a range, header row included: `"rows"` (a row field; several nest in order), `"sum"`, `"count"`, `"counta"`, `"countunique"`, `"average"`, `"min"`, `"max"`, `"percent"` (of the total) for values, and `"filter"`. After a field come its settings as pairs: `"order","desc"` and `"heading","text"` on a row field, `"sort","asc"|"desc"` and `"heading"` on a value, `"keep",{"Run","Swim"}` or `"match",">=2"` on a filter. The result has a header row ("Sum of km"), a bold Total row, then one row per value with blanks where nothing falls. With a column field, only the first value shows.

Build one with `pivot.add` rather than typing the formula: it finds fields by their header text (or column letter), checks them, and puts the pivot on its own sheet. Change it with `pivot.update`; the user's panel writes the same formula. `get_sheet` on that sheet lists each pivot under "Pivot tables": where it sits, what it spills over, its data, its fields and its formula. In an Excel file a pivot goes out as its values with a note naming its data; a file with a PIVOT formula opens as a working pivot.

## A sheet people can use

- One table per block: a header row, then one row per thing. Leave a blank row or column between blocks. A header typed over rows becomes a table, with filters on each column.
- Put inputs (prices, rates, dates) in their own cells and refer to them, rather than typing numbers into formulas.
- Totals go in the row under a table, with `=SUM(...)` over the rows above. Sorting keeps them at the bottom.
- Format numbers for what they are: currency, percent, dates. Bold the header and freeze it (`freeze {rows: 1}`) when the table is long.
- A chart says one thing: a line for change over time, a bar or column to compare, a pie only for parts of a whole with few parts. Give it a title that says what to see. Left without `at`, it sits one empty column right of its data.
- Keep what the user made. Don't move, clear or reformat their cells unless they ask.

## Comments on cells

A thread from `wait_for_comments` on a sheet has `anchor.sheet` (the tab's id), `anchor.sheetName`, `anchor.cell` (like `B6`), and the cell's shown `anchor.value` and `anchor.formula`. Read around it with `get_sheet {id, sheet, range, formulas: true}`, make the change, then `reply_to_comment` in a line, with `resolve: true` when it's done.

## Versions, import and export

`list_versions {id}` gives the sheet's versions, newest first; edits less than a minute apart make one version, which names everyone who edited it; `restore_version {id, version}` brings one back as a new version, only when the user asks. The user exports from the title menu: Excel (.xlsx, every tab, with formulas, formats, merges, frozen panes, column widths, named ranges and the charts as Excel charts, which come back as ours) or CSV (one tab, as shown). Over HTTP it is `GET /api/artifacts/<id>/sheet/export?format=xlsx|csv&sheet=` and `POST /api/artifacts/<id>/sheet/import?format=csv|xlsx&sheet=&name=` with the file as the body.

## Without MCP

`openrender sheet <id> [sheet] [--range A1:F20] [--formulas]` prints a tab as it shows; `openrender sheet-ops <id> [file|-]` sends ops as JSON (`POST /api/artifacts/<id>/sheet/ops` with `{ops: [...]}`). `GET /api/artifacts/<id>/sheet/values?sheet=&range=&formulas=1&formats=1` gives the values as JSON. On disk a sheet is `project/sheet.json` (tabs, locale, time zone, named ranges) and one `project/sheets/<id>.json` per tab, one cell per line.
