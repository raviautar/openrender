---
name: data
description: Build and change data dashboards in OpenRender, where every number shows its source. Use for a dashboard, metrics page, KPI tracker, scorecard, Visual short, Scrollyteller, a chart of a CSV, JSON, sheet, URL or SQLite file, or a remix into a draft.
---

# Data dashboards in OpenRender

A dashboard is a page of numbers, charts and tables drawn from datasets. Each dataset names its source, the page's scripts draw the rows, and every figure is marked with its source and field, so the person can click it and see where it came from.

Read the openrender skill as well, before the first write: the loop all types share, what makes a render theirs, and your answer at the end (under 90 words; after a change they asked for, 40 at most).

## The loop

Follow the openrender skill's loop; read with `get_dashboard`, write with `edit_dashboard`. On top of it:

1. `create_artifact {type: "data", title, about}` before you work anything out, a script over their file included, and give the link: until then they look at nothing. A plain title does ("Branches, June to November"): what you find goes in the page's heading.
2. `upload_dashboard_file {id, from}` for a file they gave you (`from`: its path on this computer), then a `datasets/<id>` per source. Look at the columns and a few rows with `query_source {id, dataset}` before you draw.
3. Write `files/index.html`, with the datasets, the filters' defaults, the title and `dash/look` (this business's colours, below) in the same batch. The first time only its top: the sentence, as its heading, and the chart that leads, some 3,000 characters straight into `edit_dashboard`, so the user has it in front of them within a minute; then the rest with `edit_file`, a part at a time. A page drafted whole in a file leaves them with an empty one until it is finished (one you have in a file anyway goes in with `write_file {id, path: "project/files/index.html", from}`, not typed a second time).
4. `get_dashboard {id, report: true}` runs the page (on the user's open page, or OpenRender's own browser) and says what threw or looks wrong. Fix it until the check passes, also with other filters: `params: {region: "EMEA"}`.
5. `look_at {id}` and `width: 390` for a phone, with `params` once if there are filters, all in one go. A check says nothing of how it looks.

New numbers next week: `upload_dashboard_file` the new file, then `update` `datasets/<id>` with `{"source": {"url": "<the new url>"}}`. Keep the columns' names. An export that adds to the ones before (yesterday's rows, a week's): upload it and add `{url, name}` to the source's `more` (read `source.more` first and write the whole list), with `key` the columns that tell a row apart (`["date", "project"]`): a row sent again, corrected, takes the earlier one's place. Never copy rows into `data/` for this.

## The documents

`edit_dashboard {id, writes: [{op, path, data}]}` writes in one batch, all or none. `set` replaces a document, `update` merges at every depth (`{"__delete__": true}` removes a key), `delete` removes it.

The person edits too. Read with `get_dashboard` what you replace; when it changed since, nothing is written: read again and make your change in what is there now. For part of a page: `edit_file {id, path: "project/files/index.html", edits}`.

| Path | What it holds |
| --- | --- |
| `dash/meta` | `{title, lang?}`. The title is the artifact's title. |
| `dash/params` | `{filter: default}`, each a plain value or a list. |
| `dash/look` | `{system: {name}}`: Harbor, Iris, Sky or Default look; or `{system: {name, designSystem: "<id>"}}` to follow a design system's colours, fonts and corners. And `tweaks`: `chartColors` (a list of #hex, this business's own first, or Default, Ocean, Violet, Bright, Muted), `pageColor` (Default, White, Mist, Frost, Lilac, Paper or a #hex), `font` (Public Sans, Source Serif 4, System, Mono), `corners` (0 to 32), `textSize` (12 to 16, 18). A new dashboard starts with this business's colours; after that they are the person's, so change them only when asked, with `update`, so the other tweaks stay. |
| `dash/settings` | `{refresh: {minutes}}`: the open page loads its sources again after that many whole minutes (1 to 1440; 0: only when it opens). The person picks it beside "Updated"; set it, with `update`, only when they ask. The page waits while it is hidden or something on it is being edited. |
| `datasets/<id>` | `{title, description?, link?, source, fixed?}`. id: up to 64 letters, digits, `_` and `-`. |
| `files/index.html` | `{text}`: the page. Other `.js` and `.css` files load when the page names them (`<script src="chart.js">`). |
| `data/<collection>/<doc>` | A saved row. People add these from the page; you seldom write them. |

## Sources

| kind | Fields | Notes |
| --- | --- | --- |
| `file` | `url, name, format` (csv, tsv, json, text), `more?`, `key?` | `upload_dashboard_file` gives the url (`/_blob/<hash>`). `more: [{url, name}]` are later files of the same rows, read after it; with `key`, a later row with the same key takes the earlier one's place, and the source says how many did. Each file is read once, up to 1,000 later files, 16 MB in all and 50,000 rows; what is left out the source names, and its rows are cut. CSV splits on whichever of comma, semicolon or tab the header has most; cells are text, an empty cell null (see Numbers and dates). |
| `sheet` | `artifact, sheet?, range?` | Live rows from an OpenRender sheet, values worked out: the first row names the columns, numbers stay numbers, a date comes as the sheet shows it: give its column the format `yyyy-mm-dd`. `range` is best a table (its name or id) or a named range: those follow when rows or columns come and go. An address of exactly one whole list (A1:H61) follows it too, next month's rows and all: saved, it gets `columns` (the names it is found by) and `until: "list"`. Any other address stays as it is; `labels` does that for loose cells, `[{"text": "Target", "at": [0, 0], "value": [0, 1]}]` counted from the range's first cell. |
| `url` | `url, format?` (json, csv), `headers?` | Fetched on the server: http and https only, 15 s, 5 MB, no redirect to another scheme, and `headers` stay with the host they were written for. Private and local addresses are refused unless the host is in `OPENRENDER_DATA_HOSTS`. JSON rows are a list of flat objects, bare or under `rows`, `data` or `results`; anything else loads as a value for a loader. |
| `sqlite` | `file, query` | Read-only, on a file under `OPENRENDER_DATA_SQL_DIR`: one `SELECT` or `WITH` statement. Needs Node 22.13 or newer. |
| `store` | `path` | Saved rows: `notes` for everyone's, `users/me/notes` for each reader's own. |

At most 50,000 rows come back. When there are more, or a JSON answer says it goes on (`has_more`, a next page), the rows are marked `truncated`: the check fails until the page looks at it and says that some are missing, or the source asks for fewer rows.

### Filters

`{{name}}` in a url, a sheet's range or a query is a filter, filled with the view's value, else the `dash/params` default. Give each a rule in `source.rules`: `{region: {enum: ["EMEA", "APAC"]}}`, `{month: {pattern: "^\\d{4}-\\d{2}$"}}`, `{n: {type: "number", minimum: 1, maximum: 50}}`, or a list with `type: "array"`, `items` and `minItems`. A refused value never runs: the source shows an error saying why. A filter with no rule takes only plain values, no quotes or backslashes. A picker gives text: with `type: "number"`, or a number as default, "10" is 10 in the query. In a query a value is bound, never pasted in; in a url it is percent-encoded.

### Numbers and dates

- **CSV cells are text.** `"9" > "10"` and `"2024" === 2024` is false. `+r.amount` reads `1200` and `12.5`, but `1,200` becomes NaN, which `d3.sum` leaves out without a word, and `parseFloat` makes it 1. Clean the cells in one calc and let the others read that: `rows.map((r) => ({...r, amount: r.amount == null ? null : +r.amount.replace(/,/g, "")}))`. `query_source` says which columns need it. An empty cell is null and `+null` is 0, so leave it out of an average.
- **Make new rows, don't change them.** A calc gets a list of its own, a drawing and `onData` don't: `[...rows].sort()` or `d3.sort(rows, ...)`, and `{...r, n: r.n * 2}`.
- **A date without a time** ("2024-01-01"): use `d3.utcParse("%Y-%m-%d")`, `d3.utcMonth` and `d3.utcFormat`, or cut the text (`r.date.slice(0, 7)`). `new Date("2024-01-01")` with `timeMonth` is December for a reader in New York. `utcWeek` starts on Sunday, `utcMonday` on Monday.

## The page

Start with `<meta name="dash-one-writer">`. The person arranges the page by hand: cards moved, made wider (`grid-column` in their `style`), deleted, and parts added (ids starting `hand`). Keep each card a `<section class="card" id="...">` in its grid, keep their order, sizes and added parts when you change the page, and edit it in place rather than writing it again from scratch. One writer per part: words you know when you write go in the HTML, where the person can change them with the pencil; scripts write only inside `data-draw` elements, never over a heading or a paragraph.

Scripts get `d3` and `dash`:

- `dash.data(id)` gives `{status, data, columns, message, refreshing, truncated, came}`; status is `ok`, `loading`, `error` or `missing`. Draw each: a skeleton while loading, the message on an error. `came` is when a file's rows came in or the sheet last changed (ISO time): say it beside the last day the numbers cover.
- `dash.calc(id, {inputs: [ids], fn(...inputs), title, description})` works out rows or one value once its inputs (datasets, other calcs) are loaded (`fn` gets their `data`), and again when they or the filters `fn` reads change. `dash.data(id).data` is what it gave; Sources lists it with its code. Put every number you work out in a calc, not in a drawing, and name every source it reads in `inputs`.
- `dash.loader(id, {description, fn(value)})` makes rows of an answer that isn't rows. One that nothing reads fails the check.
- `dash.draw(name, fn(el) | {mount, update, unmount})` fills each `data-draw="name"` element. It reruns when what it read, the filters or the element's width change. A drawing in a `hidden` part waits until shown.
- `dash.describe(el, {type, title}, {labels, series: [{name, values, unit}], over})`: call it in every drawing, with the rows as drawn, so a person who can't see the chart gets its numbers. `type` is `bar`, `column`, `stacked`, `line`, `area`, `pie` or `scatter`; `over` is what the labels are ("Month"); a gap is `null`.
- `dash.onData(fn)` runs before the drawings on every load. `dash.colors` is the look's eight chart colours as `var(--dash-chart-N)`.
- `dash.params()`, `dash.setParams({region: "APAC"})`, `dash.resetParams()` read and set filters; the sources that use them run again. `null` takes a filter back to its default, so give "All" a value of its own, like `""`. `dash.refresh(id)` loads a source again. `dash.setLink(name)` sets the part a link points at.
- `claude.use("db")` saves rows: `db.collection("notes").add(row)`, `db.doc("notes/x").set(row)`, `.update(row)`, `.delete()`. `claude.use("user")` gives `user.id()`.
- `claude.complete(prompt, {schema?, files?, onText?})` asks Claude, once the person allows it: on a click, never on load. Pass it the rows it needs (`JSON.stringify(dash.data(id).data)`). The render-runtime skill has the options and the errors.

`d3` is OpenRender's own small module with d3's names: selections and data joins, the common scales, axes, line, area, arc, pie and stack, the array helpers, `d3.format`, time formats and intervals, and colour. No zoom, drag, brush, geo, hierarchy or force. The full list is at the top of `viewer/dash-d3.js`.

### Colours, spacing and fonts

Use the look's tokens, never fixed colours:

| Use | Tokens |
| --- | --- |
| Page and text | `--color-bg`; text `--color-fg`, quieter text `--color-fg-muted` |
| Cards | background `--color-panel`, a 1px `--color-border-line` border, corners `--cds-radius`, padding `--cds-pad-lg` |
| Good, warning, bad | `--color-ok`, `--color-warn`, `--color-bad` |
| Spacing | `--cds-gap-xs` to `--cds-gap-xl` and `--cds-pad-xs` to `--cds-pad-xl` (xs, sm, md, lg, xl) |
| Type | `--font-sans`, `--font-serif`; sizes `--cds-font-size-caption`, `-body`, `-heading`, `-title` |
| Charts | series `var(--dash-chart-1)` to `var(--dash-chart-8)` (`dash.colors`); grid `--cds-chart-grid`, axes `--cds-chart-axis`, muted marks `--cds-chart-muted` |

A card: `.card{background:var(--color-panel);border:1px solid var(--color-border-line);border-radius:var(--cds-radius);padding:var(--cds-pad-lg)}`.

### Marks

Mark every number the page shows, or the check can't test it:

- A figure: `data-source="sales" data-field="amount"`, plus `data-row="0"` or `data-where="region=EMEA"` to name the row. A calc's figure needs only `data-source="total"`.
- A chart: `data-source` on its container.
- A table: `data-source` and `data-row-key="region"` on the `<table>`, `data-field` on each `<th>`. The cells are marked for you. When a row doesn't show its key, or shows another name for it, put it on the `<tr>`: `data-key="EMEA"`. A Total row is no row of the data and isn't checked: mark its figures with a calc (`<td data-source="total">`).
- `data-embeddable` and an `id` on a card lets another artifact show that card alone by `#id`.
- `class="dash-skeleton"` on a mark shows a placeholder until its data loads.

The check compares each marked figure with its data and reports one that disagrees, with where it is. Rounding, units, currencies, arrows, brackets for a minus, short forms (1.2M, €3 mln) and dates written another way all pass. The sign counts: for a shortfall shown as "€24.3k short", mark a value that is worked out as positive, and let the calc, not a typed word, say whether it is up or down. To keep it right:

- A percentage is a share of 1 (0.34 shows as 34%). A column in percents needs a value past 1 or a name that says so (`growth_pct`). A name that ends in its unit (`revenue_k`, `sales_mln`) is held to it: 1200 in `revenue_k` is $1.2M.
- In `1.234` the page's `lang` says whether that is a thousand, so set it in `dash/meta` when the page isn't in English.
- A figure left blank or at "—" while its data has a value is reported.

### For everyone

Some people read the page by ear, by keyboard or without its colours. The report lists what is missing as hints.

- One heading in each card, over its figure or chart. It is the name a screen reader says.
- A `<label>` or `aria-label` on every field. Use a `<select>`, or buttons with `aria-pressed` in a `role="group"` with a name.
- Never colour alone: a sign or a word for good and bad ("▲ 4%", "late"), and a name beside each line or slice.
- No `role="status"` or `role="alert"` of your own: the app says what a filter or a refresh changed.
- Moves of your own stop under `@media (prefers-reduced-motion: reduce)`.

## The shape of a dashboard

The page's heading is one sentence from the rows, large ("Run volume is up 12% on last month"), its number marked; the dashboard's name already stands in the bar above it. When they asked something, that sentence is the answer: who or what, by name with its amount (six clients to chase, not only the total and the first two); for a choice, what each option brings, and what it rests on beside it, not at the foot (your own estimate, a cost the sheet doesn't have). Under it, in a line, what was counted and what was left out: totals, rows that are there twice, other currencies, months without a count. Then the charts. Beside them only what neither the sentence nor a chart says: a few headline figures (none is fine), each with a comparison worked out in a calc and marked, and a table of what somebody looks up or acts on row by row (the eight worst runs, the clients to call), in the few columns that takes (none that says the same in every row), never the charts' numbers over again. It ends with what is to be settled or done, in a line as easy to read as the first ("To settle: what changed at Centrum in the week of 16 November?"): not only in your message. Filters go at the top. Compare like with like: not today's members beside everybody who left since 2021, nor a sum that comes once beside one a year.

So that a person can put it in front of their boss:

- What the sentence says is what the eye meets first. One chart leads: across the whole page, taller than the rest, and named by what it shows ("Wholesale fell from 19 orders a month to 7"), not by its axes, nor by the page's heading in other words: it adds when, or by how much. The amounts stand on its bars or points, so nobody reads them off an axis. When it is about one of them (a shop, a route, a team), the next chart goes into that one ("Centrum's Fridays: 24% late, now 47%"), not over all of them together, where the average hides it. What tells the story in it has the strong colour (`--dash-chart-1`) and the rest `--cds-chart-muted`, with a word at the spot where it turns. A colour for each series only when the series are the point. Several shops, teams or products side by side over time: a small chart each on one scale, the one it is about in the strong colour, not a tangle of lines.
- Few cards, six or so, and none that repeats another's numbers: what is over and what is under the budget is one chart, not a list, a chart and a table of the same. A figure reads as a person says it: 15 h 44, not 944 min; €24k, not 24313.2.
- Its look is the business's own (`dash/look`): colours from their logo, page or goods, else from what stands in their place (the green of the stems, the enamel blue of the tins). Not the default blue, and not a brick or orange red with grey bars on white, which is what every one of them gets, unless their thing is that colour. The page wears it too: `pageColor` a light tint as #hex, `font` the one that suits them.
- A chart is as wide as its element (`el.clientWidth`, with no least width) and its words stay 11 px and up. Drawn at 520 and shrunk to a phone they are 7 px high: leave names out there (every second month), or put the numbers on the bars and drop the axis. `look_at` says which drawings can't be read at 390 px. There the bars keep half the width (a long name goes above its bar), and small cards stand two in a row.
- On a phone (390 px) a table of up to four columns fits: short headings, 6 to 8 px between columns, and only the first column's words wrap. A wider one scrolls in a box of its own (`overflow-x: auto`), the names first, then the columns the question is about; the names stay in place while the rest moves.

A failed check names what threw and where: the nearest `data-draw` or `id`; for a throw in a drawing, calc, loader or `onData`, also the line in index.html (or the .js file) when the stack gives one; for an error at a script's top level, its line and the last `id` before that script.

## Formats and drafts

When the person picks a format in Properties, or remixes an earlier version, the app makes a draft (a copy of that version) and leaves you a chat message like "Remix this dashboard as a Visual short (request: remix, format: visual-short, draft: drafts/dX1y2Z3)". They see the draft in place of the page, with Save and Discard.

To propose another form or a big change yourself: `edit_dashboard {id, new_draft: {kind: "visual-short"}, writes: [{op: "set", path: "files/index.html", data: {text}}]}`. `from: "<version>"` in `new_draft` starts from an earlier one.

- `get_dashboard {id}` lists the drafts; `get_dashboard {id, draft}` shows one with its files.
- Write under its paths with `edit_dashboard`: `drafts/<draft>/files/index.html` (and other files), `drafts/<draft>/datasets/<id>` only for a new or changed source, and `drafts/<draft>/dash/params`. These writes make no version, and nobody else sees them.
- Write the draft's page whole, from the published page and its datasets, marks kept. Save brings in what the draft changed; what changed on the dashboard meanwhile stays, and what changed in both is asked about. `get_dashboard {id, draft}` says when that is so: put those changes into the draft and write it with `merged`, the hash it gives.
- After each write: `get_dashboard {id, draft, report: true}` runs the draft and says how it went, `look_at {id, draft}` shows it, also when nobody has it open.
- Save and Discard are theirs. A write to a draft that was saved, discarded or replaced is refused; say so in chat.

| Format | What it is |
| --- | --- |
| Dashboard | A sentence that answers, the charts that prove it, and the few figures or rows they leave out. `<meta name="dash-form" content="dashboard">`. |
| Scrollyteller | A story told as the reader scrolls: steps of words beside one figure that changes with them. |
| Visual short | A short that plays: chapters with captions, a minute or two. `<meta name="dash-form" content="freeform">`. |
| Visual analysis | One question answered in depth: the finding first, then the evidence, the caveats and what to do. |
| Letter | The numbers told as a letter to one reader or a group: a page of words, the figures in the sentences. `<meta name="dash-form" content="freeform">`. |

### A Visual short

```html
<div class="vs">
  <div class="vs-stage">
    <section class="vs-ch" data-label="Title"><h1>Running took over</h1></section>
    <section class="vs-ch" data-label="Spring"><div class="vs-draw" data-draw="weeks" data-source="weeks"></div></section>
  </div>
  <div class="vs-caps" lang="en">
    <p class="vs-cap">Running took over this year.</p>
    <p class="vs-cap"><span class="vs-s">In spring it doubled.</span> <span class="vs-s">Then it held.</span></p>
  </div>
</div>
```

- One `.vs-cap` per `.vs-ch`, in order; `data-label` names the chapter button (or write your own `.vs-mk` buttons, one per chapter, in a `.vs-controls`). Play, speed and the progress bar are added for you.
- The first chapter is the title and rests, whole, until Play or a chapter is pressed. Each chapter then plays a second per 15 characters of its caption, plus one; `.vs-s` sentences show in turn.
- Nothing in a chapter takes focus: no links, buttons or inputs.
- Moves go in `dash.scenes = [fn, fn, ...]`, one per chapter: `fn(t, {el, i, cue, reduced})` styles the chapter at `t` seconds (`Infinity` is whole: at rest, in the pencil, in print and with reduced motion). `cue("doubled")` is when the caption reaches that word. Set styles from `t` alone, so any moment can be drawn.
- Never hide a caption with `display` or `visibility`: the player fades it, so it can still be read aloud.

### A Scrollyteller

`<div class="scrolly"><div class="scrolly-figure" data-draw="map"></div><div class="scrolly-steps"><section class="scrolly-step">...</section>...</div></div>`. Two or more steps and one figure. Each step fades in as it scrolls into view; `.scrolly` gets `data-step="<i>"` and a `scrolly:step` event (`detail: {i, el}`), so a drawing reads `el.closest(".scrolly").dataset.step` or listens for the event. Wide, the figure stays beside the steps; narrow, it stacks above them.

### A Letter

```html
<article class="letter" id="letter" lang="en" data-read>
  <div class="letter-head"><span>From the garden club</span><span>1 July 2026</span></div>
  <p>Dear members,</p>
  <p>June gave us <b data-draw="june" data-source="harvest" data-row="0" data-field="kilos"></b> kilos, more than any month before it.</p>
  <figure class="letter-fig"><div data-draw="months" data-source="harvest"></div><figcaption>Kilos a month, this year and last.</figcaption></figure>
  <p>In August we need two more people for the watering.</p>
  <p class="letter-sign">Until the shed,<br>Ann</p>
</article>
```

- Write to the reader: a greeting, what happened and why, what comes next or what you ask of them, a name at the end. A page to a page and a half; a few sentences a paragraph; no headline cards, filters or tabs.
- Every number stands in its sentence as a marked value, so it stays right when the data changes. Words that depend on a number ("more than any month before it") are worked out in the drawing too, or left out.
- At most three small figures (`.letter-fig`, 140 to 220 px high), each right after the paragraph it belongs to, with a caption that says what to see.
- Who it is from and to comes from the person. If you don't know, ask, or leave a plain "Dear reader" and say so.
- In print and as a PDF it is the page itself, without a frame. The page draws the sheet's width, margins and type; change them in your own style.

### Read aloud

Put `data-read` on one element (an `<article>` around the text, say) and give the page its `lang`; a Listen button shows when the browser has a voice for it. Tables, buttons and hidden parts are skipped, and a chart is read by what `dash.describe` made of it, so call that, or give the `<svg>` or `role="img"` an `aria-label`. `data-read-step` on a block reads it as one part.

The check covers the formats' markup too: chapters and captions that don't pair up, a focusable element in a chapter, a hidden caption, a Scrollyteller without steps or a figure, a letter without a name under it or with more than three figures, more than one `data-read`.

## From a sheet, and into a doc or slides

- `turn_into {id: <sheet>, to: "data"}` makes a dashboard of a sheet, with `files/parts.js` holding the functions that draw it (`chart`, `figure`, `rowsInto`). Build on it: change what `files/index.html` asks of them, or write your own drawing.
- `turn_into {id, to: "doc" | "slides", params?}` reads this page once its data is in and keeps what it shows: the words, figures, charts (as drawings) and tables, each tab in turn. The numbers are those of that moment. It needs Chrome or Chromium on the computer.

## Good to know

- A comment's `anchor` has `el` (the element's id, or `page`), `source`, `field`, `row`, `value` and `what`. Work it as the comments skill says.
- On disk, under `artifacts/<id>/project/`: `dash/*.json`, `datasets/<id>.json`, `files/`, `blobs/`, `rows/` and `drafts/`.
- Not built here: live connector queries and `read.*` connectors inside loaders. A Visual short's voice doesn't follow its captions; Listen reads the `data-read` text.
