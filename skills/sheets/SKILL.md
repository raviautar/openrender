---
name: sheets
description: Build and change spreadsheets in OpenRender while the user edits the same sheet. Use for a sheet, spreadsheet, budget, tracker, model with formulas, chart or pivot table, comments on a cell, or an Excel or CSV export.
---

# Sheets in OpenRender

A sheet is a workbook of tabs, each a grid of cells with formulas the server works out. Every write is a small change applied to the latest files, so the user can type elsewhere in the sheet while you work.

## The loop

Follow the openrender skill's loop; read with `get_sheet`, write with `set_cells`, `format_cells` and `edit_sheet`. `get_sheet {id}` shows the used range as the user sees it, values worked out; add `formulas: true` for formulas and `formats: true` for formats and cell types.

## Writing cells

`set_cells {id, sheet?, at: "A1", values: [[...], ...]}` writes a block from `at`, row by row.

- A string that starts with `=` is a formula: `"=SUM(B2:B9)"`, `"=B2*C2"`, `"=VLOOKUP(A2,Prices!A:B,2,FALSE)"`.
- Other text is read as the user would type it: `"12%"` is 0.12 shown as a percent, `"$1,200"` a currency, `"1,200"` a number with a thousands separator, `"2026-12-10"` a date, `"TRUE"` a boolean. `raw: true` keeps text as text.
- Numbers and `true` or `false` stay what they are; `null` clears a cell.
- The answer shows what the cells now show. An error like `#NAME?` or `#REF!` means the formula needs fixing.

Prefer formulas over numbers you worked out yourself: a total is `=SUM(B2:B9)`, not 1,240, so it stays right when the user changes a value.

## Formulas

References are `A1`, `$A$1` (fixed when copied), `A1:C9`, whole columns `B:B` and rows `2:2`, another tab `Sheet2!A1` or `'My data'!A1:B4`, and named ranges. Operators: `+ - * / ^ &` (joins text), `= <> < > <= >=`, `%`.

There are 508 functions: Excel's, under their Excel names, and PIVOT. `sheet_functions {search: "XLOOKUP"}` (CLI: `openrender sheet-functions xlookup`) says what one takes and does, and finds them by a word ("date", "regex", "loan"). Not there: FORECAST.ETS, GETPIVOTDATA, IMAGE, STOCKHISTORY, WEBSERVICE, the CUBE functions and Google's QUERY. An unknown name gives `#NAME?` and the formula stays as typed.

- LET names a step, LAMBDA makes a function: `=LET(t, SUM(B2:B9), t/COUNT(B2:B9))`, `=MAP(A2:A9, LAMBDA(x, x*2))`, with REDUCE, SCAN, BYROW, BYCOL and MAKEARRAY.
- `name.set {name: "WithTax", ref: "=LAMBDA(x, x*1.21)"}` gives the workbook a function of its own: `=WithTax(B2)`.
- A formula that gives a block (FILTER, SORT, SORTBY, UNIQUE, SEQUENCE, TEXTSPLIT, VSTACK, GROUPBY, PIVOT) spills: the result fills the cells below and to the right. Leave those cells empty, or it shows `#SPILL!`. `A1#` reads the whole block that starts in A1.
- A formula has a set number of steps to take; one that needs more (a LAMBDA that calls itself without end, a product of huge ranges) gives `#ERROR!` and the rest of the sheet goes on.
- SUBTOTAL and AGGREGATE leave out the rows everyone's filters hide; 109 also the ones hidden by hand or in a closed group.

Dates are numbers (days since 1899-12-30) with a date format, as in Excel.

Errors: `#DIV/0!`, `#REF!` (a reference to a deleted row, column or tab), `#NAME?`, `#VALUE!`, `#N/A` (a lookup found nothing), `#NUM!`, `#CALC!` (an empty result, or a LAMBDA nobody called), `#SPILL!`, `#CYCLE!` (a formula that leads back to itself) and `#ERROR!` (a formula that can't be read, or takes too long).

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
| `rows.move`, `cols.move` | `at`, `count?`, `to` (the row or column they go in front of). Formulas, merges, charts, tables, rules, sizes and the frozen line go along. A move that would split a merged cell, or take a table's rows from its header, is refused. |
| `rows.group`, `cols.group`, `rows.ungroup`, `cols.ungroup` | `at`, `count?`: a group to fold; one over another is a level deeper, ungroup takes a level off |
| `rows.fold`, `cols.fold` | `closed`, and `at` (the innermost group there) or `group` (its id or range); with neither, every group |
| `rows.resize`, `cols.resize`, `rows.hide`, `cols.hide` | `at`, `count?`, `size` or `hidden` |
| `cells.clear` | `range`, `what?`: all, contents or formats |
| `cells.fill` | `from`, `to`: the fill handle, a series (numbers, dates, weekdays, months, "Item 1") or copies, formulas moving |
| `cells.copy` | `from`, `to`, `fromSheet?`, `cut?`: formulas move with the block; after a cut, references to the cut cells follow them |
| `cells.replace` | `find`, `replace`, `all?: true` (every tab), `range?`, `matchCase?`, `whole?` (only cells that are all of it), `in?`: values, formulas or both. Answers how many it changed; a formula that would break stays and is listed in `kept`. |
| `sheet.add`, `sheet.rename`, `sheet.move`, `sheet.duplicate`, `sheet.hide`, `sheet.protect`, `sheet.delete` | `name`, `sheet`, `to`, `hidden`, `on` |
| `freeze` | `rows?`, `cols?` |
| `merge`, `unmerge` | `range` |
| `table.add`, `table.update`, `table.remove` | `range`, `name?`, `table`, `header?` |
| `sort` | `table` or `range`, `by: [{col: "B", desc?}]`, `header?`. Last rows that add up the rows above (a total) stay at the bottom. |
| `filter.set`, `filter.clear` | `table`, `col: "B"`, `values` (the ones to show) or `test` (gt, lt, gte, lte, eq, ne, between, contains, empty, notEmpty) with `value`, `value2`; `query` shows rows holding a text |
| `view.add`, `view.update`, `view.remove`, `view.apply` | `name`, `table?`, `filters?: [{col, values or test, value?}]`, `sort?: [{col, desc?}]`, `query?`; `view` (id or name) for the others |
| `chart.add`, `chart.update`, `chart.remove` | `type` (bar, column, stacked, line, area, pie, scatter), `range`, `title?`, `at?`, `w?`, `h?`; `chart` for the others |
| `pivot.add` | `from: "Sheet1!A1:D9"` (the data, header row first), `rows: ["Day"]`, `cols?: ["Sport"]` (one), `values: [{field: "km", by: "sum"}]`, `filters?: [{field, keep: [values]} or {field, match: ">=2"}]`, `at?` ("Sheet2!F1"; left out, a new sheet "Pivot table" after the data's) |
| `pivot.update` | `sheet`, `at?` (A1), and any of `from`, `rows`, `cols`, `values`, `filters`; what is left out stays |
| `name.set`, `name.remove` | `name`, `ref: "Sheet1!B2:B9"`, or a formula |
| `cf.add`, `cf.remove` | `range`, `rule`: `{kind: "scale"}` or `{kind: gt, lt, between, contains or eq, value, value2?, fill?, color?}`; `id` |
| `protect.range` | `range`, `on` |
| `book.update` | `locale?` (en-US, en-GB, nl-NL, de-DE or fr-FR), `timeZone?` (like Europe/Amsterdam; TODAY and NOW follow it) |

The full list with every field is at the top of `viewer/sheet-ops.js`.

A header typed over rows becomes a table, with filters on each column. Put totals in the row under a table: sorting keeps them at the bottom. A chart left without `at` sits one empty column right of its data. Its `range` may name another tab (`Data!A1:C9`) and leave columns out (`A1:A9,C1:C9`).

## For everyone, or a view

`sort` and `filter.set` change the sheet for everyone who has it open. When the user asks to see only some rows, or an order for a moment, make a view instead: `view.add` keeps a filter and an order under a name, moves no row, and shows only for who opens it (the button at the bottom right of the sheet). `view.apply` turns it into what everyone sees.

The user can filter and sort just for themselves too. You don't see that, and it doesn't change where your writes land: rows keep their numbers. `get_sheet {view: "Open tasks"}` reads the rows a view shows, in its order, each with its own row number; `view: "shared"` the rows everyone's filters show; without it you get every row.

## Data from a web address or a file

`fill_from_source {id, url, at}` (or `path` for a file on this computer; CLI `openrender sheet-fill <id> <url|file> --at A1`) fills a range with a CSV, a TSV, or JSON that is a list of objects: the columns' names first, then the rows. The sheet remembers where it came from, and the user gets a refresh button beside the range. Use it rather than `set_cells` when the data will change.

- Refresh with `fill_from_source {id, source}` (the id or range `get_sheet` lists under "Filled from elsewhere"; for a file give `path` again; CLI `openrender sheet-refresh <id> [source]`). Nothing is read unless someone asks.
- A refresh replaces what is in its range, also what someone typed there, and keeps the formats. Put your formulas beside or above the range, not in it.
- When it would write over cells outside the range, or rows or columns put inside it, nothing is written and you are told which. Ask the user before `over: true`.
- Private and local addresses are refused unless the user listed the host in `OPENRENDER_DATA_HOSTS`. Never put a key or password in an address: everyone who can open the sheet sees it.
- Text from outside never becomes a formula. CSV is read as typed (`12%` is a percent); text in JSON stays text.
- `source.update {source, url}` and `source.remove {source}` in `edit_sheet`; after a remove the cells stay.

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

- A comment's anchor has `anchor.sheet` (the tab's id), `anchor.sheetName`, `anchor.cell` (like `B6`), and the cell's shown `anchor.value` and `anchor.formula`. Read around it with `get_sheet {id, sheet, range, formulas: true}`; the rest is the comments skill. A comment goes along when its row or column moves or is sorted. `gone: true` means its row or column was deleted.
- The user exports to Excel (every tab and every row, with formulas, charts and groups) and CSV (one tab: every row, or the rows of a view), and imports both. `export_artifact {format: "csv", sheet, view}` does the same; the view's name is in the file's.
- HTTP with no MCP tool: `GET /api/artifacts/<id>/sheet/values?sheet=&range=&formulas=1&formats=1&view=`, `GET /api/artifacts/<id>/sheet/export?format=xlsx|csv&sheet=&view=`, and `POST /api/artifacts/<id>/sheet/import?format=csv|xlsx&sheet=&name=` with the file as the body.
- On disk a sheet is `project/sheet.json` (tabs, locale, time zone, named ranges) and one `project/sheets/<id>.json` per tab, one cell per line.
