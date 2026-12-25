---
name: sheets
description: Build and change spreadsheets in OpenRender. Use for a sheet, budget, shift plan, schedule, tracker, model with formulas, chart or pivot table, comments on a cell, or an Excel or CSV file in or out.
---

# Sheets in OpenRender

A sheet is a workbook of tabs, each a grid of cells with formulas the server works out. Every write is a small change applied to the latest files, so the user can type elsewhere in the sheet while you work.

Read the openrender skill as well, before the first write: the loop all types share, what makes a render theirs, and your answer at the end (under 90 words; after a change they asked for, 40 at most).

## The loop

Follow the openrender skill's loop; read with `get_sheet`, write with `set_cells` and `edit_sheet`. `get_sheet {id}` shows the used range as the user sees it, values worked out; add `formulas: true` for formulas and `formats: true` for formats and cell types. Pass the `base` it prints on to your next write: when someone moved or sorted rows in between, the write is refused and nothing lands in the wrong row; read again and write to where the cells are now.

## Writing cells

`set_cells {id, sheet?, at: "A1", values: [[...], ...]}` writes a block from `at`, row by row.

- A string that starts with `=` is a formula: `"=SUM(B2:B9)"`, `"=B2*C2"`, `"=VLOOKUP(A2,Prices!A:B,2,FALSE)"`.
- Other text is read as the user would type it: `"12%"` is 0.12 shown as a percent, `"$1,200"` a currency, `"1,200"` a number with a thousands separator, `"2026-12-10"` a date, `"TRUE"` a boolean. `raw: true` keeps text as text.
- Numbers and `true` or `false` stay what they are; `null` clears a cell.
- The answer shows the cells as they are now, and any cell elsewhere your write gave an error. Fix those before you go on.

Prefer formulas over numbers you worked out yourself: a total is `=SUM(B2:B9)`, not 1,240, so it stays right when the user changes a value.

A file the user has goes in whole, not typed over: `import_file {path}` makes a sheet from an Excel, CSV or TSV file, with `id` it adds tabs to that one, with `sheet` too it puts next month's rows into the list on that tab, without those it has. A CSV is read as typed, so 7.50 is the number 7.5 (a column with two decimals all through shows them) and =1+2 a formula (a code like 007 stays as it is): `text: true` keeps every field as written. Tell the user what the answer says didn't come in.

## Protected cells

`get_sheet` lists them. The user locked them so nobody changes them by mistake: a write that touches one, or takes protection off, is refused with the cells named. Work around them, or ask; `over: true` only when the user said so.

## Formulas

References are `A1`, `$A$1` (fixed when copied), `A1:C9`, whole columns `B:B` and rows `2:2`, `A2:A` (to the end of the column), a table's cells `Costs[Amount]`, another tab `Sheet2!A1` or `'My data'!A1:B4`, and named ranges. Operators: `+ - * / ^ &` (joins text), `= <> < > <= >=`, `%`.

There are 536 functions: Excel's, under their Excel names, Google's own (QUERY, ISBETWEEN, TO_DATE, COUNTUNIQUEIFS) and PIVOT. `sheet_functions {search: "XLOOKUP"}` (CLI: `openrender sheet-functions xlookup`) says what one takes and does, and finds them by a word ("date", "regex", "loan"). Not there: FORECAST.ETS, IMAGE, STOCKHISTORY, GOOGLEFINANCE, IMPORTRANGE, WEBSERVICE and the CUBE functions. An unknown name gives `#NAME?` and the formula stays as typed.

- LET names a step, LAMBDA makes a function: `=LET(t, SUM(B2:B9), t/COUNT(B2:B9))`, `=MAP(A2:A9, LAMBDA(x, x*2))`, with REDUCE, SCAN, BYROW, BYCOL and MAKEARRAY.
- `name.set {name: "WithTax", ref: "=LAMBDA(x, x*1.21)"}` gives the workbook a function of its own: `=WithTax(B2)`.
- A formula that gives a block (FILTER, SORT, SORTBY, UNIQUE, SEQUENCE, TEXTSPLIT, VSTACK, GROUPBY, PIVOT) spills: the result fills the cells below and to the right. Leave those cells empty, or it shows `#SPILL!`. `A1#` reads the whole block that starts in A1.
- A formula has a set number of steps to take; one that needs more (a LAMBDA that calls itself without end, a product of huge ranges) gives `#ERROR!` and the rest of the sheet goes on.
- SUBTOTAL and AGGREGATE leave out the rows everyone's filters hide; 109 also the ones hidden by hand or in a closed group. A filter just for one person or a view doesn't change them: `get_sheet` with a view works them out over the view's rows and says what they are in the sheet.

Dates are numbers (days since 1899-12-30) with a date format, as in Excel.

Errors: `#DIV/0!`, `#REF!` (a reference to a deleted row, column or tab), `#NAME?`, `#VALUE!`, `#N/A` (a lookup found nothing), `#NUM!`, `#CALC!` (an empty result, or a LAMBDA nobody called), `#SPILL!`, `#CYCLE!` (a formula that leads back to itself) and `#ERROR!` (a formula that can't be read, or takes too long).

## Formatting

`edit_sheet` with `{"op": "cells.format", range, ...}` on a range like `A1:D1`, `B:B` or `2:2`:

- `fmt`: `0.00`, `#,##0`, `0%`, `0.0%`, `$#,##0.00`, `€#,##0`, `yyyy-mm-dd`, `mmm d, yyyy`, `h:mm AM/PM`, `@` (plain text) or `General`.
- `bold`, `italic`, `underline`, `strike`, `color`, `fill`, `align` (left, center, right), `valign`, `wrap` (wrap, overflow, clip), `size` (points; 10 is the default).
- Borders are their own op: `{"op": "cells.borders", range, kind}`, kind all, outer, inner, top, bottom, left, right or none, with `color` and `style`.
- `type`: `checkbox`, `dropdown` (with `options`, as text or `{label, color}`), `date` or `person`; `null` takes the type off.
- `note`: a remark on one cell (where a figure comes from, what was assumed), shown when the pointer rests on it; the cell's value stays as it is. `link`: where the cell leads, a web address, a mail address or a place in the sheet (`#Prices!B4`). `null` takes either off.

## Everything else: edit_sheet

`edit_sheet {id, ops: [...]}` applies ops in order, all or none; the error says why. Name a tab by id or name (`sheet`); leave it out for the first tab.

| Op | Fields |
| --- | --- |
| `rows.insert`, `rows.delete` | `at` (row number), `count?`. Every formula in the workbook follows. |
| `cols.insert`, `cols.delete` | `at` ("C" or a number), `count?`; insert takes `widen: true`: put in right before each row's total, the totals, charts and colours over the columns before it count it |
| `rows.move`, `cols.move` | `at`, `count?`, `to` (the row or column they go in front of). Formulas, merges, charts, tables, rules, sizes and the frozen line go along. A move that would split a merged cell, or take a table's rows from its header, is refused. |
| `rows.group`, `cols.group`, `rows.ungroup`, `cols.ungroup` | `at`, `count?`: a group to fold; one over another is a level deeper, ungroup takes a level off |
| `rows.fold`, `cols.fold` | `closed`, and `at` (the innermost group there) or `group` (its id or range); with neither, every group |
| `rows.resize`, `cols.resize`, `rows.hide`, `cols.hide` | `at`, `count?`, `size` or `hidden` |
| `cells.clear` | `range`, `what?`: all, contents or formats |
| `cells.fill` | `from`, `to`: the fill handle, a series (numbers, dates, weekdays, months, "Item 1") or copies, formulas moving |
| `cells.copy` | `from`, `to`, `fromSheet?`, `cut?`: formulas move with the block; after a cut, references to the cut cells follow them; `values: true` copies what they show, without formulas |
| `cells.replace` | `find`, `replace`, `all?: true` (every tab), `range?`, `matchCase?`, `whole?` (only cells that are all of it), `in?`: values, formulas or both. Answers how many it changed; a formula that would break stays and is listed in `kept`. |
| `sheet.add`, `sheet.rename`, `sheet.move`, `sheet.duplicate`, `sheet.hide`, `sheet.protect`, `sheet.color`, `sheet.delete` | `name`, `sheet`, `to`, `hidden`, `on`, `color` (its tab's: "#2f9e5b" or null) |
| `sheet.print` | `landscape` (true, false, or null: as fits best), `fit` (`page`: all on one page; `width`: as wide as the page; null); its PDF, print and Excel follow them |
| `freeze` | `rows?`, `cols?`. |
| `merge`, `unmerge` | `range` |
| `table.add`, `table.update`, `table.remove` | `range`, `name?`, `table`, `header?` |
| `sort` | `table` or `range`, `by: [{col: "B", desc?}]`, `header?`: true keeps the first row of a range on top (done by itself over numbers or dates; the answer says). Last rows that add up the rows above (a total) stay at the bottom. |
| `filter.set`, `filter.clear` | `table`, `col: "B"`, `values` (the ones to show) or `test` (gt, lt, gte, lte, eq, ne, between, contains, empty, notEmpty) with `value`, `value2`, or `test: "either"` with `tests: [{test, value}, …]` for one of several; `query` shows rows holding a text |
| `view.add`, `view.update`, `view.remove`, `view.apply` | `name`, `table?`, `filters?: [{col, values or test, value?}]`, `sort?: [{col, desc?}]`, `query?`; `view` (id or name) for the others |
| `chart.add`, `chart.update`, `chart.remove` | `type` (column or bar: standing; bar across; stacked, line, area, pie, donut, combo, waterfall, histogram, radar, scatter), `range`, `title?`, `at?`, `w?`, `h?`, `legend?`, `values?` (`true`: each value written on the chart, for one that is printed or presented), `byRows?`, `group?` (`"label"`: one bar per label, summed, for thousands of rows of a few regions; `"month"`: days summed by month), `top?` (10: the ten largest only, -10: the smallest), `auto?` (the title follows the data); `chart` for the others |
| `pivot.add` | `from: "Sheet1!A1:D9"` (the data, header row first), `rows: ["Day"]`, `cols?: ["Sport"]` (one; a field of dates can be `{field: "Day", group: "month"}`, or "quarter" or "year"), `values: [{field: "km", by: "sum"}]`, `filters?: [{field, keep: [values]} or {field, match: ">=2"}]`, `at?` ("Sheet2!F1"; left out, a new sheet "Pivot table" after the data's) |
| `pivot.update` | `sheet`, `at?` (A1), and any of `from`, `rows`, `cols`, `values`, `filters`; what is left out stays |
| `name.set`, `name.remove` | `name`, `ref: "Sheet1!B2:B9"`, or a formula |
| `cf.add`, `cf.remove` | `range`, `rule`: `{kind: "scale", colors?}` (two or three, lowest to highest), `{kind: "bars", color?}` (a bar as long as the number), `{kind: "icons", icons?}` (3Arrows, 3TrafficLights1, 3Symbols, 3Flags, 3Stars, 5Rating) or `{kind: gt, lt, between, contains or eq, value, value2?, fill?, color?, bold?}`, or `{kind: formula, value: "=$G2=\"No\""}`: a formula written for the range's first cell, true where it colours (a `$` before the column colours whole rows); `{kind: "check", holds: whole, number, date, time, length or formula, op: "between", value: 1, value2: 100, refuse?: true, words?}` colours nothing and says what the cells may hold: what doesn't fit is marked red, or with `refuse` isn't taken when a person types it (`op`: between, not between, =, <>, >, <, >=, <=); `id` |
| `protect.range` | `range`, `on` (false also for a part of a protected range) |
| `book.update` | `locale?` (en-US, en-GB, nl-NL, de-DE or fr-FR), `timeZone?` (like Europe/Amsterdam; TODAY and NOW follow it) |

A header typed over rows becomes a table that shows nothing (no filter buttons) until someone filters or sorts it; `table.add` makes one that shows. Put totals in the row under a table: sorting keeps them at the bottom. A chart left without `at` sits one empty column right of its data. Its `range` holds the names and labels too, may name another tab (`Data!A1:C9`) and leave columns out (`A1:A9,C1:C9`). Series in rows work as well: the header row and the rows you want (`A3:M3,A7:M7,A12:M12`). The answer says what the chart plots; check that it's what you meant.

## For everyone, or a view

`sort` and `filter.set` change the sheet for everyone who has it open. When the user asks to see only some rows, or an order for a moment, make a view instead: `view.add` keeps a filter and an order under a name, moves no row, and shows only for who opens it (the button at the bottom right of the sheet). `view.apply` turns it into what everyone sees.

The user can filter and sort just for themselves too. You don't see that, and it doesn't change where your writes land: rows keep their numbers. `get_sheet {view: "Open tasks"}` reads the rows a view shows, in its order, each with its own row number; `view: "shared"` the rows everyone's filters show; without it you get every row.

## Data from a web address or a file

`fill_from_source {id, url, at}` (or `path` for a file on this computer; CLI `openrender sheet-fill <id> <url|file> --at A1`) fills a range with a CSV, a TSV, or JSON that is a list of objects: the columns' names first, then the rows. The sheet remembers where it came from, and the user gets a refresh button beside the range. Use it rather than `set_cells` when the data will change.

- Refresh with `fill_from_source {id, source}` (the id or range `get_sheet` lists under "Filled from elsewhere"; for a file give `path` again; CLI `openrender sheet-refresh <id> [source]`). It is read when someone asks. One from a web address can also be read by itself while the sheet is open: `source.update` with `every` (minutes, 0 for only when asked), in `edit_sheet`.
- A refresh replaces what is in its range, also what someone typed there, and keeps the formats. Put your formulas beside or above the range, not in it.
- When it would write over cells outside the range, or rows or columns put inside it, nothing is written and you are told which. Ask the user before `over: true`.
- Private and local addresses are refused unless the user listed the host in `OPENRENDER_DATA_HOSTS`. Never put a key or password in an address: everyone who can open the sheet sees it.
- Text from outside never becomes a formula. CSV is read as typed (`12%` is a percent); text in JSON stays text.
- `source.update {source, url}` and `source.remove {source}` in `edit_sheet`; after a remove the cells stay.

## Pivot tables

`pivot.add` sums up data by one or two of its columns, on a sheet of its own; it finds fields by header text or column letter. A row or column field of dates adds up by month, quarter or year with `group`. Change it with `pivot.update`. It is one `=PIVOT(...)` formula that spills from its top-left cell and follows its data; `get_sheet` on its sheet lists it under "Pivot tables". With a column field only the first value shows. In Excel it goes out as its values.

## Make it read well

A header row that stands out (bold, a light fill), frozen when there's much below it; totals bold with a line above; one number format per column, with its unit; inputs apart from what is worked out from them. A chart goes beside or under its data, never over it.

A sheet someone keeps using (a budget, dues, a rota, a tracker):

- What they open it for stands at the top left, larger than the rest, with its label: what is still owed, what is left under the maximum, who is short a shift. A phone shows about three columns, so it goes in A to C, and the amount comes right after the name, before categories and notes.
- Every cell they type in has the same light fill, also the ones they fill in each month, and one line at the top says so. The rest is worked out.
- Nothing yet looks like nothing: a format such as `#,##0.00;-#,##0.00;` keeps a page of 0.00 away, and a status is a word ("paid up", "paid ahead", "nothing due yet"), not a minus sign.
- Prices or amounts that are your guess say so beside the total, not only in the chat.

The sheet opens on its first tab, so the answer goes there; the list or the imported file it adds up comes after it (`sheet.move`, `to: 0`).
Then `look_at {id, sheet}`: text cut off at a column's edge, a chart on top of cells, a legend nobody can read. Fix what you see.

## A guided tour

"Walk me through this sheet", "what is all this?": show it on the page, step by step, with the cells lit up and the rest pale. Nothing is written into the sheet.

`add_comment {id, text, on: {tour: [step, ...]}}`, a step being `{title, text, cells, change?, from?}`:

- `cells`: the block it is about, `"Costs!A1:D9"`, `"'My data'!A1:C20"`, a tab's name for all of it, or a chart's id; a hidden tab too. `change`: every cell in it the user types in (what isn't named looks off limits). `from`: where the block's figures come from. Both may name several, with commas.
- Read every tab with `formulas: true` first: what is typed and what is worked out decides `change` and `from`. A formula in `change`, an empty block or a tab that isn't there is refused, with what is wrong.
- Start with the answer the sheet gives, then the way there: where the figures come from, what to type and where, what to leave alone. A step for each tab or block that matters, five to eight for most sheets, at most 20; the same cells may come back in a later step. A good last step is one to try ("make it 20 more here and see To pay"), with all the cells to type in as its `change`.
- `text`: one to three plain sentences about this block (500 characters at most), with what follows from changing it. The user reads it on a small card beside the cells, so don't repeat the addresses. Say what looks wrong or unused where you come past it.

It starts by itself in the open sheet; else give the user the `link` from the answer. It stays in the chat, and its cells go along when rows move. After a change to the sheet that makes it untrue, give a new one.

## Into a dashboard

`turn_into {id, to: "data"}` makes a dashboard that reads this sheet live: the totals of the main table against the period before or with the highest, the sheet's own charts (or one its columns ask for), filters on columns whose words repeat, every row, and loose cells at the end. It needs a row of names over each table. Then check that the sentence at the top says what matters, and change it with the data skill when it doesn't.

## Good to know

- A comment's anchor has `anchor.sheet` (the tab's id), `anchor.sheetName`, `anchor.cell` (like `B6`), and the cell's shown `anchor.value` and `anchor.formula`. Read around it with `get_sheet {id, sheet, range, formulas: true}`; the rest is the comments skill. A comment goes along when its row or column moves or is sorted. `gone: true` means its row or column was deleted.
- `export_artifact` saves it as Excel (every tab, formulas, charts, tables, drop-downs and conditional colours; the answer lists what Excel can't hold) or as CSV, TSV or PDF (one tab: `sheet`; only the rows of a saved view: `view`, whose name is in the file's). That Excel file, changed by somebody and brought in with `import_file`, comes back onto this sheet, for the user to take or leave.
- On disk a sheet is `project/sheet.json` (tabs, locale, time zone, named ranges) and one `project/sheets/<id>.json` per tab, one cell per line.
