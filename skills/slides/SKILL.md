---
name: slides
description: Build and change slide decks in OpenRender while the user edits and presents them. Use for slides, a deck, a presentation, a pitch or a talk, comments on a slide, or exporting a deck to PDF, PNG or PowerPoint, or bringing a PowerPoint file in.
---

# Slides in OpenRender

A deck is a row of slides. Each slide is one HTML file, 1920 × 1080 (16:9), 1440 × 1080 (4:3) or, in an imported deck, the file's own shape with 1080 on its short side (`size` in `get_deck`), that loads the deck's `theme.css`. The user types on slides, adds and reorders them, writes notes and presents while you work.

Read the openrender skill as well, before the first write: the loop all types share, what makes a render theirs, and your answer at the end (under 90 words; after a change they asked for, 40 at most).

Follow the loop in the openrender skill. Here you read with `get_deck` (each slide's number, id, layout, words in reading order and notes) before every change, and write with the tools below. `look_at {id, slide}` shows a slide and names words that are cut off, lie on others, or leave it half empty: look at the first one before the others follow its look, then at all of them with `slide: "all"`, and again only at those you changed.

## Layouts

`add_slide {id, layout, text}` fills the layout's placeholders from `text`, by key:

| Layout | Name | Keys |
| --- | --- | --- |
| `title` | Title | `title`, `subtitle` |
| `section` | Section | `eyebrow`, `title` |
| `title-body` | Title + body | `title`, `body` |
| `bullets` | Bullets | `title`, `points` (a list) |
| `two-columns` | Two columns | `title`, `left_title`, `left`, `right_title`, `right` |
| `table` | Table | `title`, `table` (rows of cells; the first row is the header) |
| `numbers` | Big numbers | `title`, `figure1` to `figure4` (a big number: "6 min", "8:15"), `label1` to `label4` (what each counts) |
| `quote` | Quote | `quote`, `by` |
| `image-caption` | Image + caption | `image` (an image's path or URL), `title`, `caption` (a few words beside the picture) |
| `closing` | Closing | `title`, `subtitle` |
| `blank` | Blank | none |

A placeholder you leave out is a grey hint while editing, hidden when presenting and in exports, and `[placeholder: …]` in `get_deck`.

## Your own html

`add_slide {id, html}` takes markup for the slide's body, or a whole HTML file. The slide's `<body class="slide">` is a column with 104 px top and bottom and 128 px left and right padding and 28 px between its parts. The text styles have no space of their own: in a `<div>` of yours the title, the line above it and the line under it touch until the `<div>` has a gap (`display: flex; flex-direction: column; gap: 28px`). A picture in the deck's `assets/` is `<img src="../assets/name.png">`. Place things freely with `position: absolute; left; top; width; height` in slide pixels.

Use the text styles as classes, not font sizes: the user's Style menu shows them, and `theme.css` restyles every slide.

| Style | Class | Size | Weight |
| --- | --- | --- | --- |
| Display | `t-display` | 128 | 700 |
| Heading 1 | `t-h1` | 96 | 700 |
| Heading 2 | `t-h2` | 64 | 700 |
| Heading 3 | `t-h3` | 44 | 600 |
| Lead | `t-lead` | 40 | 400 |
| Eyebrow | `t-eyebrow` | 24 | 700, capitals, accent colour |
| Body | `t-body` | 32 | 400 |
| Caption | `t-caption` | 24 | 400 |

Other classes the theme has: `oa-bullet` (a bullet point on a `<p>`), `oa-cols` with `oa-col` children (columns), `oa-table` (a table), `oa-image` (a picture box), and `data-oa-shape="rect|rounded|ellipse|diamond|arrow-right|arrow-left|arrow-up|arrow-down|line|arrow"` on a `<div>` for a shape. Colours are CSS variables in `theme.css`: `--ink`, `--ink-2`, `--accent`, `--line`, `--soft`.

For Magic move, set `transition: "magic"` on the second of two slides. An element both slides show moves and resizes from where it was (and stays put when its box is the same); the rest fade in. Elements are matched by the same `id`; without one, a text or a table by the same words, and shapes and pictures by the same kind or source in the same order (the second ellipse with the second ellipse). A duplicated slide matches everything, so move what should move.

## Charts

A chart on a slide is a drawn `<svg>` with its numbers beside it in `data-oa-chart`, so it can be read and drawn again: `{type, labels, series: [{name, values}], unit, colours}`. `type` is column or bar (both stand up), bar across, stacked, line, area, pie or scatter. `"values": true` writes each value on the chart: nobody can point at a bar on a projected slide, so use it up to about a dozen bars. A target or a goal is a line over the bars (`"line": true` on its series), not one more bar beside them. To change one, draw a new one from those numbers and keep the attribute up to date. A sheet's chart doesn't come over by itself: read its numbers and draw it here. A dashboard's do, with `turn_into`. A person makes one by hand with Chart under the slide, and changes it with Edit chart (or a double-click); theirs also has `title` and `rows`, the cells as they typed them. When you draw it again, update `rows` too or leave them out; the editor shows the numbers when the cells no longer match.

Numbers that follow a sheet: `"from": {"sheet": "<its id>", "range": "A1:A11, E1:E11"}` in place of labels and series (first row: the names, first column: the labels); when the sheet changes, get_deck says which charts it no longer matches, and the same empty tag draws one again.

A number from a sheet, alone or in a sentence: an element with only it, written empty, <p class="t-display" data-oa-from='{"sheet": "<its id>", "cell": "E11"}'></p> or <span data-oa-from='{"sheet": "<its id>", "sum": "B2:B11"}'></span>; it gets the sheet's number, and get_deck says when the sheet says otherwise (an empty one takes the new number). Once filled or drawn, data-oa-from and data-oa-chart also hold the tab and when the sheet was read, so the cells are followed when rows, columns or tabs move: keep them as they are when you empty one.

## From a PowerPoint file

`import_file {path, title?}` (or `openrender import <file.pptx>`) makes a deck from a .pptx on this computer: ordinary slides, placed as they were, with words, styles, bullets, pictures, shapes, tables, notes, sections, skipped slides, links and transitions. On the hosted site the user imports it: New, Import a PowerPoint.

- Tell the user what the answer lists: what differs from the file, and on which slide.
- `data-oa-missing` marks a place where something couldn't be read; its words say what was there. It shows while editing and is left out of presenting and exports. Make the thing again in that place, or remove the element.
- `href="#slide-<id>"` on a link goes to that slide when presenting; web, mail and phone links open in a tab of their own.
- The file's own layouts stay with the deck: get_deck lists their names (Title Slide, Section Header...). A slide "in their template" is `add_slide` with `layout` set to one of those names and `text` as for a layout here, not a copy of a slide; it goes out to PowerPoint on that layout, and PowerPoint's New Slide offers them all. A new deck "in the look of" such a deck: `duplicate_artifact` it, take its slides out and make the new ones on its layouts, so the PowerPoint that goes out is on that file's own masters; a deck made new only takes its colours and fonts.

## Using a design system

`use_design_system {id, system}` (or `design_system` in `create_artifact`; left out, the user's default if there is one) makes the deck use a design system: its tokens.css loads first in every slide, and the deck takes its ground, ink, accent, lines and body font, found by the tokens' names (`background`, `page`, `ink`, ...) or what their usage starts with ("The page"). Look at the first slide: when it came out white, `deck_ops` with `{"op": "deck.update", "background": "var(--name)"}`. Read it with `get_design_system`, then use `var(--name)` and its type classes in your own html. `get_deck` names it as `designSystem`. Charts drawn before the deck was on it, or in colours it has changed since, keep their colours: the answer says which, and `charts: true` draws them in the system's, one change to take back. Do that when the user asks for the deck in the new look.

## Changing slides

- A few words or a style: `edit_file {id, path: "project/<file>", edits: [{find, replace}]}` on the slide's `file` from `get_deck`; what the user changed elsewhere on it stays.
- `deck_ops {id, ops: [{"op": "slide.html", slide, html}]}` replaces a slide. Read it first with `get_deck {id, slide, html: true}`; when the user changed it since, the write is refused: read again and redo your change on theirs.
- `{"op": "slide.update", slide, notes?, skip?, transition?, section?}`: speaker notes, skip when presenting and exporting, the transition (`none`, `fade`, `push`, `magic`), the section by name (made when new; `""` takes it out).
- A copy to work from: `add_slide {id, copy_of: "3"}` lands after slide 3; `from` names another deck it is in.
- `deck_ops {id, ops}` for many slides at once, all or none, for sections, and for another layout on a slide that is still empty: `[{"op": "section.add", "name": "Results", "slides": ["4", "5"]}, {"op": "section.update", "id": "Intro", "name": "Start"}, {"op": "slide.layout", "slide": "6", "layout": "quote"}, {"op": "slide.update", "slide": "7", "skip": true}]`.
- `deck_ops {id, ops}` moves and removes: `{op: "slide.move", slide, after | to}`, `{op: "slide.remove", slide}`.
- `{"op": "deck.update", size?, background?, theme_css?}`: 16:9, 4:3 or a size like `1728x1080` (placed things move and scale), or the slide background. The fonts, colours and text styles of every slide are `project/theme.css` (`write_file` or `edit_file`); change it for the whole deck rather than one slide's styles.
- `turn_into {id, to: "doc"}` makes a doc with a section per slide: its heading, lists, tables, pictures and drawings, the notes quoted under a bold Notes line, skipped slides last. `to: "design"` makes one board per slide, four to a row. A doc, a whiteboard or a dashboard turned into slides lands here as a first draft: give each slide a heading that says its point, cut what can go in the notes, and look at every slide.

A slide is named by its id, its file or its number (`"3"`).

## A good deck

- Make the theme this talk's first: `{"op": "deck.update", "theme_css": ":root { ... }"}` with `--font` (and its `@import`), `--ink`, `--ink-2`, `--accent` and `--slide-bg` changes those and keeps the rest. The deck starts with a neutral placeholder theme; the openrender skill's "first draft" has examples of choices.

- A heading that says the slide's point as a sentence ("Churn fell by half"), not a label ("Churn").
- Few words on the slide; what you'd say goes in the notes.
- A Title slide first, Section slides between parts, a Closing slide last.
- Fill the slide: a heading over two small lines leaves it empty. Use a number big, two columns, a table, a picture or a drawing in your own html, and keep one look through the deck.
- Shown in a room, a slide is read from the last row: the words that explain its picture (what one dot is, which line is last year) are `t-h2` at least, 64 px; `t-h3` and smaller are for a deck people read on their own screen.
- The same margins and the same heading size on every slide; change `theme.css` for the whole deck, not one slide.
- People go through a slide with Tab, in reading order (rows, left to right, then down). Give a picture that says something an `alt`, and use real headings, lists and tables.

## Comments and export

A comment on a deck has `anchor.slide`, `anchor.slideId`, `anchor.file` and `anchor.element` (`Heading "Q3"`, `Ellipse`, `Picture`, `Table cell "1.2M"`). See the comments skill.

`export_artifact` saves a deck as pdf, pptx, png (one slide), zip (a PNG each) or html (one web page that plays it), without the skipped slides. All but html need Google Chrome or Chromium on the computer that runs OpenRender.

On disk a deck is `project/deck.json` (order, sections, notes, skip, transitions), `project/theme.css` and one `project/slide-<id>.html` per slide.
