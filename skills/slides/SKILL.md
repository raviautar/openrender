---
name: slides
description: Build and change slide decks in OpenRender while the user edits the same deck and presents it. Use when the user asks for slides, a deck, a presentation, a pitch or a talk in OpenRender, sends comments on a slide, or wants a deck exported to PDF, PNG or PowerPoint.
---

# Slides in OpenRender

A deck is a row of slides. Each slide is one HTML file, 1920 × 1080 (16:9) or 1440 × 1080 (4:3), that loads the deck's `theme.css`. The user edits the same deck in their browser while you work: they type on slides, add text, pictures, tables and shapes, reorder, skip and delete slides, write speaker notes and present. Your changes show on their page at once.

## The loop

1. `create_artifact {type: "slides", title}` and give the user the link straight away.
2. `get_deck {id}` before every change. It gives each slide's number, id, layout, its words in reading order and its notes. The user edits too, so what you read a minute ago is old.
3. Add slides with `add_slide`, from a layout or your own html. One idea per slide.
4. Put what you'd say in the speaker notes (`notes`), not on the slide.
5. Say in a line what you added or changed, and give the link.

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
| `quote` | Quote | `quote`, `by` |
| `image-caption` | Image + caption | `image` (an image's path or URL), `caption` |
| `closing` | Closing | `title`, `subtitle` |
| `blank` | Blank | none |

A placeholder you leave out stays as a grey hint while editing and is hidden when presenting and in exports. `get_deck` shows it as `[placeholder: …]`.

## Your own html

`add_slide {id, html}` takes markup for the slide's body, or a whole HTML file. The slide's `<body class="slide">` is a column with 104 px top and bottom and 128 px left and right padding, so headings and text stack down the page. Place things freely with `position: absolute; left; top; width; height` in slide pixels.

Use the text styles, as classes, rather than font sizes: the user's Style menu shows them, and a change to `theme.css` restyles every slide.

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

## Using a design system

`use_design_system {id, system}` makes the deck use a design system: its tokens.css loads first in every slide, and the deck takes its ground, ink, accent, lines and body font. Read it with `get_design_system`, then use `var(--name)` and its type classes in your own html. `get_deck` names it as `designSystem`.

## Changing slides

- Versions: `get_deck` says how many versions the deck has (a version is its slides, notes, theme and the pictures they use). `list_versions {id}` and `restore_version {id, version}` work on decks; restore only when the user asks.
- `turn_into {id, to: "doc"}` makes a new doc "<deck title> (doc)": a section per slide that isn't skipped, titled by the slide's heading, with its lists, tables and pictures, and the notes quoted under a bold Notes line. `to: "design"` makes "<deck title> (design)", one board per slide at the deck's size, four to a row, titled "Slide n: <title>". The deck is not changed; give the user the new link.
- `write_slide {id, slide, html}` replaces a slide's file. Read it first with `get_deck {id, slide, html: true}`. When the user changed the slide since you read it, the write is refused: read it again and redo your change on their version.
- `update_slide {id, slide, notes?, skip?, transition?, section?}`: speaker notes, skip when presenting and exporting, the transition (`none`, `fade`, `push`, `magic`), the section by name (made when new; `""` takes it out).
- `move_slide {id, slide, after | to}`, `remove_slide {id, slide}` (only when the user asks).
- `set_deck {id, size?, background?, theme_css?}`: 16:9 or 4:3 (placed things move and scale), the slide background, or the whole `theme.css`.

A slide is named by its id, its file or its number (`"3"`).

## A good deck

- One idea per slide, with a heading that says it as a sentence ("Churn fell by half"), not a label ("Churn").
- Few words on the slide; the rest in the notes.
- Start with a Title slide, use Section slides between parts, end with a Closing slide.
- Numbers in a Table or a few large words, not a paragraph.
- Keep the theme's styles and colours; change `theme.css` for the whole deck rather than one slide's styles.

## Comments on slides

A thread from `wait_for_comments` on a deck has `anchor.slide` (its number), `anchor.slideId`, `anchor.file` and `anchor.element` (what the pin sits on: `Heading "Q3"`, `Text "…"`, a shape by its kind such as `Ellipse` or `Arrow right`, `Picture`, `Video`, `Table` or `Table cell "1.2M"`). Read the slide with `get_deck {id, slide, html: true}`, change it with `write_slide` or `update_slide`, then `reply_to_comment` in a line, with `resolve: true` when it's done.

## Export

The user exports from Share ▸ Export: PDF, PNG (this slide, or every slide in a zip) and PowerPoint (with the deck's fonts, with fonts every computer has, or each slide as one picture). Over HTTP it is `GET /api/artifacts/<id>/export?format=pdf|png|zip|pptx&slide=&fonts=current|basic|pictures`. It needs Google Chrome or Chromium on the computer that runs OpenRender. Skipped slides are left out.

## Without MCP

`openrender deck <id>` lists the slides and their words; `openrender deck-ops <id> [file|-]` sends deck ops as JSON (`POST /api/artifacts/<id>/deck/ops`, listed at the top of `viewer/deck-ops.js`). On disk a deck is `project/deck.json` (order, sections, notes, skip, transitions), `project/theme.css` and one `project/slide-<id>.html` per slide.
