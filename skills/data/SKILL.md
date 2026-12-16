---
name: data
description: Build and change data dashboards in OpenRender, where every number shows where it came from. Use when the user asks for a dashboard, a metrics page, a KPI tracker, a scorecard, a recurring report, a Visual short, a Scrollyteller or a chart of their data in OpenRender, gets a chat message to remix a dashboard into a draft, attaches a CSV or JSON to chart, points at a sheet, a URL or a SQLite file to report on, or sends comments on a figure, a cell or a chart of a dashboard.
---

# Data dashboards in OpenRender

A dashboard is a page of numbers, charts and tables drawn from datasets. Each dataset names its source; the page's scripts read the rows and draw them; every figure on the page is marked with the source and field it came from, so the person clicks it and sees its source. The person edits the page's words by hand (the pencil), changes the look, saves rows from the page and comments. You build it through the tools, and the open page tells you how it ran.

## The loop

1. `create_artifact {type: "data", title}` and give the user the link straight away. Ask them to keep it open: the page reports back only while someone has it open.
2. Add the data: `upload_dashboard_file {id, name, text}` for a file they gave you, then `edit_dashboard` with a `datasets/<id>` for each source. `query_source {id, dataset}` shows you the rows the page will get: look at the columns and a few rows before you draw anything.
3. Write the page: `edit_dashboard` with `files/index.html` (and the datasets, the filters' defaults and the title, in the same batch).
4. `get_dashboard_report {id, wait_s: 20}`. Fix what it says threw or looks wrong, and read it again until the check passes.
5. Say in a line what the dashboard shows, and give the link.

Before every change, `get_dashboard {id}`: the person edits the words, the look and the rows too.

## The documents

`edit_dashboard {id, writes: [{op, path, data}]}` writes them in one batch, all or none. `set` replaces a document, `update` merges into it at every depth (`{"__delete__": true}` removes a key), `delete` removes it.

| Path | What it holds |
| --- | --- |
| `dash/meta` | `{title, lang?}`. The title is the artifact's title. |
| `dash/params` | `{filter: default}`, each a plain value or a list of them. |
| `dash/look` | `{system: {name}}` (Harbor, Iris or Sky; none is the default look), or `{system: {name, designSystem: "<id>"}}` to take a design system's colours, fonts and corners and follow its later edits, and the person's `tweaks`. Leave it alone unless they ask. |
| `datasets/<id>` | `{title, description?, link?, source, fixed?}`. id: up to 64 letters, digits, `_` and `-`. |
| `files/index.html` | `{text}`: the page. Other `.js` and `.css` files load when the page names them (`<script src="chart.js">`). |
| `data/<collection>/<doc>` | A saved row. People add these from the page; you seldom write them. |

## Sources

| kind | Fields | Notes |
| --- | --- | --- |
| `file` | `url, name, format` (csv, tsv, json, text) | `upload_dashboard_file` gives the url (`/_blob/<hash>`). CSV splits on whichever of comma, semicolon or tab the header line has most; cells come as text, an empty cell as null. |
| `sheet` | `artifact, sheet?, range?` | Live rows from an OpenRender sheet, values worked out: the first row names the columns, numbers stay numbers. Follows the sheet as people type in it. |
| `url` | `url, format?` (json, csv), `headers?` | Fetched on the server: http and https only, 15 s, 5 MB, no redirect to another scheme. Private and local addresses are refused unless the user lists the host in `OPENRENDER_DATA_HOSTS`. JSON rows are a list of flat objects, bare or under `rows`, `data` or `results`; anything else loads as a value for a loader. |
| `sqlite` | `file, query` | A read-only query on a file under `OPENRENDER_DATA_SQL_DIR`: one statement, `SELECT` or `WITH` only. Needs Node 22.13 or newer. |
| `store` | `path` | Saved rows: `notes` for everyone's, `users/me/notes` for each reader's own. |

At most 50,000 rows come back; more is cut and marked `truncated`.

### Filters

`{{name}}` in a url, a sheet's range or a query is a filter: the page fills it with the view's value, else `dash/params`' default. Give each one a rule in `source.rules`: `{region: {enum: ["EMEA", "APAC"]}}`, `{month: {pattern: "^\\d{4}-\\d{2}$"}}`, `{n: {type: "number", minimum: 1, maximum: 50}}`, or a list with `type: "array"`, `items` and `minItems`. A value a rule refuses never runs: the source shows as an error saying why. A filter with no rule takes only plain values, no quotes or backslashes. In a query a value is bound, never pasted in; in a url it is percent-encoded.

## The page

Start the page with `<meta name="dash-one-writer">`. One writer per part: words you know when you write go in the HTML, where the person can change them with the pencil; scripts write only inside `data-draw` elements. Never let a script rewrite a heading or a paragraph.

Scripts get `d3` and `dash`:

- `dash.data(id)` gives `{status, data, columns, message, refreshing, truncated}`. status is `ok`, `loading`, `error` or `missing`. Draw each state: a skeleton while loading, the message on an error.
- `dash.calc(id, {inputs: [ids], fn(...inputs), title, description})` works out a value once per change of its inputs; `dash.data(id)` reads it like a dataset, and Sources lists it with its code. Put every number you work out in a calc, not inline in a drawing, so the person can see how it was made.
- `dash.loader(id, {description, fn(value)})` makes rows of an answer that isn't rows.
- `dash.draw(name, fn(el) | {mount, update, unmount})` fills each `data-draw="name"` element. It reruns when what it read changes, when filters change and when the element's width changes. A drawing in a `hidden` part waits until it is shown.
- `dash.onData(fn)` runs before the drawings on every load. `dash.colors` is the look's eight chart colours as `var(--dash-chart-N)`; use them, and the `--color-*` tokens, so the person's look applies.
- `dash.params()`, `dash.setParams({region: "APAC"})`, `dash.resetParams()` read and set filters; the sources that use them run again. `dash.refresh(id)` loads a source again. `dash.setLink(name)` sets the part a link points at.
- `claude.use("db")` saves rows: `db.collection("notes").add(row)`, `db.doc("notes/x").set(row)`, `.update(row)`, `.delete()`. `claude.use("user")` gives `user.id()`.

`d3` is OpenRender' own small module with d3's names: selections and data joins, the common scales, axes, line, area, arc, pie and stack, the array helpers, `d3.format`, time formats and intervals, and colour. zoom, drag, brush, geo, hierarchy and force are not there. The full list is at the top of `viewer/dash-d3.js`.

### Colours, spacing and fonts

Style the page with the look's tokens, never fixed colours, so light, dark and the person's look all work:

| Use | Tokens |
| --- | --- |
| Page and text | `--color-bg`; text `--color-fg`, quieter text `--color-fg-muted` |
| Cards | background `--color-panel`, a 1px `--color-border-line` border, corners `--cds-radius`, padding `--cds-pad-lg` |
| Good, warning, bad | `--color-ok`, `--color-warn`, `--color-bad` |
| Spacing | `--cds-gap-xs` to `--cds-gap-xl` and `--cds-pad-xs` to `--cds-pad-xl` (xs, sm, md, lg, xl) |
| Type | `--font-sans`, `--font-serif` (`--font-anthropic-sans` and `--font-anthropic-serif` work too); sizes `--cds-font-size-caption`, `-body`, `-heading`, `-title` |
| Charts | series `var(--dash-chart-1)` to `var(--dash-chart-8)` (`dash.colors`); grid lines `--cds-chart-grid`, axes `--cds-chart-axis`, muted marks `--cds-chart-muted` |

A card: `.card{background:var(--color-panel);border:1px solid var(--color-border-line);border-radius:var(--cds-radius);padding:var(--cds-pad-lg)}`.

### Marks

Mark every number the page shows, or the person can't see where it came from and the check can't test it:

- A figure: `data-source="sales" data-field="amount"`, plus `data-row="0"` or `data-where="region=EMEA"` to name the row. A calc's figure needs only `data-source="total"`.
- A chart: `data-source` on its container.
- A table: `data-source` and `data-row-key="region"` on the `<table>`, `data-field` on each `<th>`. The cells are marked for you.
- `data-embeddable` and an `id` on a card lets another artifact show that card alone by `#id`.
- `class="dash-skeleton"` on a mark shows a placeholder until its data loads.

The check compares each marked figure with its data, allowing rounding, thousands separators, percentages and dates written another way. A figure that disagrees is reported with where it is.

## Building one people can use

- Under the title, one sentence that says what the data shows, from the data itself ("Run volume is up 12% on last month"). Write it after you've looked at the rows, and mark its number.
- Then the headline figures, three to five, each with a comparison: last period, a target, the average.
- Then the charts that explain them, then the detail table. One idea per chart, a title that says the finding, units on the axes.
- Filters at the top when the data has an obvious cut (region, sport, month), with the default the person most likely wants.
- Read the report before you hand over. A failed check names what threw and where: the nearest `data-draw` or `id`; for a throw inside a drawing, calc, loader or `onData`, also the line in index.html (or the .js file) when the browser's stack gives one; for an error at a script's top level, its line and the last `id` before that script.

## Formats and drafts

Properties has a Format section with four formats. When the person picks one, the app makes a draft beside the page and sends you a chat message like "Remix this dashboard as a Visual short (request: remix, format: visual-short, draft: drafts/dX1y2Z3)". The person sees the draft in place of the page, with Save and Discard. A remix of an earlier version (Remix in its history bar) sends the same message with that version, and the draft starts as its copy.

- `get_dashboard {id}` lists the drafts; `get_dashboard {id, draft}` shows one with its files.
- Write the draft with `edit_dashboard` under its paths: `drafts/<draft>/files/index.html` (and other files), `drafts/<draft>/datasets/<id>` only for a source that is new or changes, and `drafts/<draft>/dash/params`. These writes make no version, and nobody else sees them.
- The draft's page replaces the whole page on Save, so write it whole, from the published page and its datasets. Keep the marks: every number still shows where it came from.
- `get_dashboard_report` says `showing: drafts/<draft>` while the person looks at the draft; read it after each write, as for the page.
- Save is the person's: it makes the draft the page in one version that names everyone who wrote it. Discard drops it. A write to a draft that was saved, discarded or replaced is refused; say so in chat.

| Format | What it is |
| --- | --- |
| Dashboard | The page as described above: a sentence, headline figures, charts, a table. `<meta name="dash-form" content="dashboard">`. |
| Scrollyteller | A story told as the reader scrolls: steps of words beside one figure that changes with them. |
| Visual short | A short that plays: chapters with captions, a minute or two, made to be watched. `<meta name="dash-form" content="freeform">`. |
| Visual analysis | One question answered in depth: the finding first, then the evidence, the caveats and what to do. |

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

- One `.vs-cap` per `.vs-ch`, in the same order; `data-label` names the chapter button (or write your own `.vs-mk` buttons, one per chapter, in a `.vs-controls`). The Play button, the speed and the progress bar are added for you.
- The first chapter is the title: it rests, whole, until the person presses Play or a chapter. Each chapter then plays for a second per 15 characters of its caption, plus one; `.vs-s` sentences show in turn.
- Nothing in a chapter takes focus: no links, buttons or inputs.
- Moves go in `dash.scenes = [fn, fn, ...]`, one per chapter: `fn(t, {el, i, cue, reduced})` styles the chapter at `t` seconds (`Infinity` is whole, shown at rest, in the pencil, in print and with reduced motion). `cue("doubled")` is the moment the caption reaches that word. Set styles from `t` alone, so any moment can be drawn.
- A caption is never hidden with `display` or `visibility`: the player fades it, so it can still be read aloud.

### A Scrollyteller

`<div class="scrolly"><div class="scrolly-figure" data-draw="map"></div><div class="scrolly-steps"><section class="scrolly-step">...</section>...</div></div>`. Two or more steps and one figure. Each step fades in as it scrolls into view; `.scrolly` gets `data-step="<i>"` and a `scrolly:step` event (`detail: {i, el}`), so a drawing can read `el.closest(".scrolly").dataset.step` or listen for the event. On a wide screen the figure stays in view beside the steps; on a narrow one it stacks above them.

### Read aloud

Mark the words to read with `data-read` on one element (an `<article>` around the text, say) and give the page its language with `lang`. When the person's browser has a voice for that language, a Listen button shows above it: it reads a paragraph at a time and tints the one it is reading, with Pause, Resume and Stop. Tables, buttons and hidden parts are skipped, and a chart is read by its `aria-label`, so give every `<svg>` or `role="img"` a label that says what it shows. `data-read-step` on a block reads it as one part.

The check in the report covers the formats' markup too: chapters and captions that don't pair up, a focusable element in a chapter, a hidden caption, a Scrollyteller without steps or a figure, more than one `data-read`.

## Good to know

- Comments on a figure, a cell or a chart reach you with the dataset, the field, the row and the value. Answer in the thread (see the comments skill).
- The person can print, save as PDF, download the page as HTML (with the data in it) and download a source as CSV. Versions are kept a minute apart with every author named: `list_versions` and `restore_version` work on dashboards (restore only when the user asks).
- A dashboard is files on disk under `artifacts/<id>/project/`: `dash/*.json`, `datasets/<id>.json`, `files/`, `blobs/`, `rows/` and `drafts/`.
- Not built here: live connector queries (Claude's `kind: call`) and `read.*` connectors inside loaders. A Visual short's voice doesn't follow its captions; Listen reads the page's `data-read` text.
