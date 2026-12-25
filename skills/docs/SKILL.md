---
name: docs
description: Write and edit OpenRender docs while the user writes in the same doc. Use for a doc, letter, checklist, report or a guide for people, not a project's own files or a plan for code, or for suggestions the user can accept or reject.
---

# Docs in OpenRender

A doc is text in tabs, written in Markdown. The user types in it while you work: every write goes to the latest text on the server, and their page merges it block by block, so their words stay.

Read the openrender skill as well, before the first write: the loop all types share, what makes a render theirs, and your answer at the end (under 90 words; after a change they asked for, 40 at most).

## Which tool

- `edit_doc` for the part you mean. This is the default. Read first (`get_doc`), edit, and look at what comes back.
- `edit_doc` with `suggest: true` when the user wrote the words, or asked for suggestions.
- `write_doc` only for a new doc or a new tab, or when the user asked for a rewrite. Never rewrite a tab they're writing in.

When the answer has `changedSinceYouRead`, the user (or another agent) wrote in the tab since your last read or write: it says where, and the new words. Their words win: work with them, and read the tab again before you replace a part it names. It's said once, in whichever answer comes first: `get_doc` has it at its top, above the text, so don't skip that.

## Lay out first

For a doc with more than a couple of parts, put the outline up first, so the user can steer:

1. `write_doc` with the headings and, under each, a line of its own: `[[pending: Goals: what we want this quarter]]`. A few plain words (200 characters at most), each its own. A chart still to come gets one too: `[[pending: Chart: signups by month]]`.
2. Fill them one by one: `edit_doc {id, edits: [{fill: "Goals", markdown: "..."}]}`. The heading above is kept, so `markdown` can start with it or not. Two that say the same are told apart with `under: "Costs"`, their heading.
3. `stillToCome` in the result lists what is left. Never leave one behind: fill it, or take it out with `markdown: ""`.

The user sees a dashed "Still to come" box and can remove it. If a fill is refused because it's gone, they didn't want that part: leave it out. Placeholders are in no export or copy.

## Its look

A fact only they know (an amount, a name) stands as a marked blank in the sentence that needs it, `up to [amount]{bg=yellow} without asking`, not in a table of blanks.

A letter, notes, a proposal or a report stays plain: the words do it, and the figure that is the point stands large on a line of its own near the top (`[€12,960 a year]{size=28}`), not only in a table's last row. What gets hung on a wall, handed round or welcomes someone (house rules, a guide for new staff, a programme, a recipe) gets a look from its subject:

- `set_doc_page {id, fonts: {headings, body}}`: serif, sans, mono, Arial, Courier New, Georgia, Helvetica, Times New Roman or Verdana. On a design system (`create_artifact` with `design_system`) it takes that one's faces and colours.
- One drawing or picture at the top, wide and low: an SVG of their actual thing you draw (`write_file {path: "assets/top.svg"}`, then `![what it shows](assets/top.svg)`), 1200 by about 260.
- One colour, used for a word or two and the callout, not for every heading. Two tables that belong together have the same columns.
- Something to fill in by pen has room for a hand: an empty table cell, not a row of underscores. A bare row is 9 mm high, enough for a word; a cell where somebody signs or describes something gets a `<br>` (15 mm). A box to tick is `[☐]{size=18}`, 5 mm: in letter size it is 3 mm.

## Edits

The forms are in `edit_doc`'s schema. What to know besides:

- Moving a part is `{move_section: "Calendar", before: "Tools"}` (or `after`), never a cut and paste from an older read: it takes the words as they are now, the user's newest included. A suggestion can't be a move; ask, then move it.
- `{replace_section}` replaces whatever is there now. For a few words in a section, `{find, replace}` is safer.
- A failed edit says why and changes nothing. Read again and retry.
- Tabs: `write_doc {tab: "new", title}` adds one, `rename_page {id, page: "t2", name}` renames it, `remove_page {id, page: "t2"}` deletes it: only when the user asks, and refused when it changed since you read it. `undo_change` brings it back, with the suggestions in it.
- `get_doc {id, version}` (from `list_versions`) reads an earlier version and what it changed. To bring one lost paragraph back, take it from there and put it in with `edit_doc`; `restore_version` would lose what came after.

## The format

CommonMark with GitHub task lists and tables, plus:

| Block | Markdown |
| --- | --- |
| Callout | `> [!note] text` (also tip, important, warning, caution); it has no title line, so start with **bold words** for one |
| Toggle | `<details><summary>Title</summary>` then the inside, then `</details>`; `<details open>` starts it open |
| Footnote | `words[^1]` and, at the end, `[^1]: the note` |
| Table of contents | `[[toc]]` on its own line; `[[toc: 2]]` lists the headings down to `##` only (1 to 6), for a long doc |
| Page break | `<!-- pagebreak -->` on its own line: a new page in print, PDF and Word, a quiet dashed line on the page |
| Placeholder | `[[pending: Goals: what we want]]` on its own line; a `]` or `\` in it gets a `\` before it |
| Date | `@2026-12-10` |
| Dropdown | `[[select: Draft \| *Review \| Done]]`; the `*` marks the chosen one |
| Picture, video | `![alt](assets/x.png)`, `![video](assets/clip.mp4)`; put the file there with `write_file` |
| Picture with a size | `<img src="assets/x.png" alt="What it shows" width="60%">` on its own line: a share of the page's width. `align="left"` or `"right"` lets the words run beside it |
| A heading in this tab | `[Roles](#roles)`: the heading in lower case, punctuation dropped, spaces as dashes ("What we don't repair" is `#what-we-dont-repair`; a second one of the same name ends in `-1`) |
| Alignment, spacing, indent | ` {align=center spacing=1.5 indent=1}` at the end of a block |
| Coloured words | `[words]{color=red bg=yellow font=Georgia size=14}` |
| Table options | a line after the table: `{header=off}` for one without a header row, `{borders=rows}` or `{borders=none}`; `{width=full}` makes it wider than the text, for many columns only |
| Chart | a ` ```chart ` block, below |
| Diagram | a ` ```mermaid ` block, below |
| Equation | LaTeX between a line `$$` and the next line `$$` (or `$$ E = mc^2 $$` alone on a line): drawn as maths on the page and in the PDF, an equation in Word. Fractions, sub and superscripts, roots, Greek, sums and integrals with limits, `\left( \right)`, `\text{}`, accents, `pmatrix`, `cases` and `aligned`; get_doc's check names a command it doesn't know |
| A person | `[@Sam Lee](#person=Sam%20Lee)`; nobody is told, it only names them |
| Another tab, another render | `[Budget](#tab=t2)`, `[Launch deck](/a/<id>)` |

PNG, JPG, GIF, WebP and SVG all show on the page and in PDF and HTML. Word takes PNG, JPG and GIF; another one is its description in words there. A line in italics right under a picture is its caption: the two stay on one page.

Headings go to six levels. Indent nested list items by the width of their marker. Colours by name: gray, red, orange, yellow, green, blue, purple, pink.

Comments and the user's own open changes find a chart or a diagram by its `id` line: keep it, and give a new one an id of your own.

## Charts

````
```chart
type: line
title: Signups by month
caption: From the sign-up form, spam taken out
alt: Signups grow from 40 in January to 95 in April
id: signups

Month,Signups,Paid
Jan,40,4
Feb,60,9
Mar,71,11
Apr,95,18
```
````

Settings first, an empty line, then the numbers as CSV: labels in the first column, one series per column after it.

- `type` is column or bar (both stand up), bar across (for long names), stacked, line, area, pie or scatter. A pie shows the first series. In a scatter the first column is x: numbers, or dates as 2026-01-31.
- `values: yes` writes each value on its bar, point or slice: for a chart of up to a dozen or so, and for a doc that gets printed.
- `line: Target` draws that column as a line over the bars (bar and stacked): a target, last year. Several: `line: Target, Last year`.
- Put the point in the title ("Signups doubled since January"), the source in the caption. `alt` is what a screen reader and Word say first: the point, in a sentence. Highest, lowest and last are always read after it from the numbers, so leave those out.
- Write numbers plainly: `1200`, `$1200`, `12%`. A name or a number with a comma in it goes in quotes (`"1,200"`). The first row names every column, the labels' too.
- A chart has one scale: percents beside amounts lie flat on zero, so give them a chart of their own. Nor can a pie show a number below zero.
- `width: 60` makes it 60% of the page's width. About 16 names along the bottom all show (at a slant when they're long); of more, some are left out, never the first or the last.
- At most 2,000 rows and 100 columns. More than that is kept but not drawn: put the numbers in a sheet, or the ones that matter here.

## Diagrams and timelines

````
```mermaid
%% id: review
%% caption: How a change gets in
graph LR
  A[Draft] --> B{Review}
  B -->|fine| C[Merged]
  B -->|not yet| A
```
````

Any Mermaid: flowchart, sequence, state, class, entity, gantt, `timeline`, mindmap, pie. A timeline in a doc is Mermaid's `timeline`, or `gantt` when things have a length. `%% id:`, `%% caption:`, `%% alt:` and `%% width:` on top are the doc's. Keep it to what fits a page: about 12 boxes, no more than 5 or 6 in a row across (`graph LR`) and about 8 one under another (`graph TD`). On paper a diagram is at most 60% of the page high; with `%% width: 80` it is that share of the biggest that fits. `problems` says when its words come out under 7 pt there. No links or clicks: a diagram is a picture.

`problems` in an answer names charts with nothing to draw or with numbers that don't come out as meant, diagrams Mermaid can't read (with the line), pictures that aren't there and links to a heading or tab that isn't there. Fix those before you say it's done. For numbers the user will keep working on, make a sheet and link it; a chart in a doc has its own copy.

## Page and files

- `set_doc_page {id, wide: true}` when wide tables, charts or diagrams need the room; print and PDF follow. `fonts: {headings, body}` too. `get_doc` says both at its top.
- Word, PDF, HTML, Markdown and text files: `export_artifact {id, format: "docx"}` (`pdf`, `html`, `md`, `txt`); in a terminal `openrender doc-export <id> --format pdf -o <file>`. In Word and PDF charts and diagrams are pictures with their alt text; in Markdown they are the blocks above and come back as the same ones. The Markdown file is for other readers: dates and dropdowns are words in it, and `[[toc]]`, colours and `{...}` settings are left out. To read a doc with its marks use `get_doc`; `get_doc {plain: true}` is the plain words.
- In print a heading keeps with what follows, a table says its header row again on every page, and rows, pictures, charts and callouts stay whole. Put a page break only where a part must start on its own page (something to pin up).
- A picture or a chart that doesn't fit what is left of a page moves to the next one whole and leaves that space white. Make it smaller (a picture's `width="60%"`, a chart's `width: 60`) or put it after the paragraph that follows.
- Length: a page holds about 600 words of plain paragraphs, on a wide page and the usual one alike. With headings, tables and some pictures, as in a handbook, it's about 300: ten pages are some 3,000 words. A table row takes the room of one and a half lines, a full-width picture or chart 40% of a page. Plan with that. Over 1,500 words `write_doc` and `edit_doc` say the `length` (words and about how many pages); the PDF export says it exactly.

## Suggestions

`get_doc {id, suggestions: true}` lists the open ones, the user's and yours, with the section each is in. They are kept in `doc/suggestions.json`, never in the Markdown, so the text `get_doc` shows is without them.

`answer_suggestion {id, suggestion, reply: "..."}` answers on its card; read the `replies` there before you go on. To take up what the user says about one of yours, put another edit in its place: `{suggestion, edit: {find, replace}}`, made on the tab as it is now, like the first. `{suggestion, withdrawn: true}` takes yours back (`false` brings it back); `undo_change` doesn't. Only the user accepts or rejects one, with a click on its card, also when they ask you to: tell them so.

## Comments on words

The user selects words and comments on them. Change them with `edit_doc` (with `suggest: true` for suggestions); the comments skill has the anchor fields and the loop.

## Into slides

`turn_into {id, to: "slides"}` makes a deck from a doc: a slide per heading, its text cut to points (a sentence each, a list inside a sentence a point each) as large as the fullest slide lets them be, each slide's whole text in its notes, a table on one slide where it fits, long parts over several slides, charts and diagrams drawn (their numbers and code in the notes). `left` names a diagram nothing could draw: its slide has the code. For a talk that has to persuade, write the slides yourself (the slides skill) and take the doc as the source.

## On disk

A doc is `doc.json` (the title, the tabs, the fonts and whether the page is wide) and `doc/<tab>.md`. A file written there shows on the user's page too, but `edit_doc` is safer while they type.
