---
name: docs
description: Write and edit OpenRender docs while the user writes in the same doc. Use when the user asks for a doc, a document, a write-up, a plan, notes or a report in OpenRender, or wants suggestions they can accept or reject.
---

# Docs in OpenRender

A doc is text in tabs, written in Markdown. The user types in it while you work. Every write goes to the latest text on the server, and their page merges your change block by block, so their words stay. The openrender skill has the shared loop; read with `get_doc {id}` before every change.

## Which tool

- `edit_doc` for the part you mean. This is the default.
- `suggest_doc` when the user wrote the words, or asked for suggestions. It takes the same edits and lands each as a suggestion they accept or reject, made on the tab as it is now.
- `write_doc` only for a new doc or a new tab, or when the user asked for a rewrite. Never rewrite a tab they're writing in. It takes the `base` that `get_doc` printed, and is refused when the tab changed since: read it again and redo your change on that.

## Lay out first

For a doc with more than a couple of parts, put the outline up before you write, so the user sees where it's going and can steer:

1. `write_doc` with the headings and, under each, one placeholder on a line of its own: `[[pending: Goals: what we want this quarter]]`. The intent says what comes there, in a few plain words (one line, 200 characters at most). Give each its own.
2. Fill them one by one: `edit_doc {id, edits: [{fill: "Goals", markdown: "..."}]}`. `fill` is the intent or the start of it. The rest of the doc stays as it is, also while the user types in it or another agent fills another part. The heading above is kept, so `markdown` can start with it or not. A chart or a diagram still to come gets one too: `[[pending: Chart: signups by month]]`, filled with the block.
3. The result lists what is left in `stillToCome`. Never leave one behind at the end: fill it, or take it out with `markdown: ""`.

The user sees a dashed "Still to come" box and can remove it. If your fill is refused because the placeholder isn't there, they didn't want that part: leave it out. Placeholders show in the doc and its version history, never in an export or a copy.

## Edits

`edit_doc {id, tab?, edits}` applies a list in order, all or none:

- `{find, replace}`: exact text from the Markdown `get_doc` gave you. It must be there once, unless `all: true`. `replace: ""` removes it.
- `{after_heading, insert}`: Markdown put right under that heading.
- `{replace_section, markdown}`: everything under that heading, up to the next heading of its level or above. Start `markdown` with the heading to change the heading too.
- `{fill, markdown}`: the placeholder with that intent, replaced by the Markdown.
- `{append}`: Markdown at the end of the tab.

A failed edit says why and changes nothing. Read again and retry.

`tab` is a tab's id (`t1`) or its title; leave it out for the first tab. `write_doc {id, tab: "new", title, markdown}` adds a tab. Delete a tab only when the user asks.

## The format

CommonMark with GitHub task lists and tables, plus:

| Block | Markdown |
| --- | --- |
| Callout | `> [!note] text` (also tip, important, warning, caution) |
| Toggle | `<details><summary>Title</summary>` then the inside, then `</details>`; `<details open>` starts it open |
| Footnote | `words[^1]` and, at the end, `[^1]: the note` |
| Table of contents | `[[toc]]` on its own line |
| Placeholder | `[[pending: Goals: what we want]]` on its own line; a `]` or `\` in it gets a `\` before it |
| Date | `@2026-12-10` |
| Dropdown | `[[select: Draft \| *Review \| Done]]`; the `*` marks the chosen one |
| Picture, video | `![alt](assets/x.png)`, `![video](assets/clip.mp4)`; put the file there with `write_file` |
| Alignment, spacing, indent | ` {align=center spacing=1.5 indent=1}` at the end of a block |
| Coloured words | `[words]{color=red bg=yellow font=Georgia size=14}` |
| Table options | a line after the table: `{header=off borders=rows width=full}` |
| Chart | a ` ```chart ` block, below |
| Diagram | a ` ```mermaid ` block, below |
| A person | `[@Sam Lee](#person=Sam%20Lee)`; nobody is told, it only names them |
| Another tab, another render | `[Budget](#tab=t2)`, `[Launch deck](/a/<id>)` |

Headings go to six levels. Indent nested list items by the width of their marker. Colours by name: gray, red, orange, yellow, green, blue, purple, pink.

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

- `type` is bar (upright), column (bars across, for long names), stacked, line, area, pie or scatter. A pie shows the first series. In a scatter the first column is x.
- Put the point in the title ("Signups doubled since January"), the source in the caption. `alt` is what a screen reader and Word say; leave it out and the numbers are read.
- Write numbers plainly: `1200`, `$1200`, `12%`. A name with a comma goes in quotes.
- `width: 60` makes it 60% of the page's width.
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

Any Mermaid: flowchart, sequence, state, class, entity, gantt, `timeline`, mindmap, pie. A timeline in a doc is Mermaid's `timeline`, or `gantt` when things have a length. `%% id:`, `%% caption:`, `%% alt:` and `%% width:` on top are the doc's. Keep it to what fits across a page, about 12 boxes. No links or clicks: a diagram is a picture.

## Changing a chart or a diagram

- Change the part you mean with `edit_doc`, as with words: `{find: "Apr,95,18", replace: "Apr,98,18"}`. Same with `suggest_doc`; the user sees the chart before and after.
- Keep the `id` line as it is. Comments and the user's own open changes find the block by it. Give a new one an id of your own (`id: signups`), so it stays the same block when its numbers and title change.
- `write_doc` and `edit_doc` answer with `problems` when a chart has nothing to draw or Mermaid can't read a diagram, with the line. Fix those before you say it's done.
- For numbers the user will keep working on, make a sheet and link it; a chart in a doc has its own copy of the numbers.

## Page and files

- `set_doc_page {id, wide: true}` when wide tables, charts or diagrams need the room; print and PDF follow.
- `export_doc {id, tab?}` gives the doc as plain text. For files: `openrender doc-export <id> --format md|txt|html|docx|pdf -o <file>`. In Word and PDF charts and diagrams are pictures with their alt text; in Markdown they are the blocks above and come back as the same ones. The Markdown file is for other readers: dates and dropdowns are words in it, and `[[toc]]`, colours and `{...}` settings are left out. To read a doc with its marks, use `get_doc`.

## Suggestions

- `get_doc {id, suggestions: true}` lists the open suggestions, the user's and yours, with the section each is in.
- Suggestions are kept in `doc/suggestions.json`, never in the Markdown, so `get_doc` shows the text without them.

## Comments on words

The user selects words and comments on them. Change them with `edit_doc` or `suggest_doc`; the comments skill has the anchor fields and the loop.

## Into slides

`turn_into {id, to: "slides"}` makes a deck from a doc: a slide per heading, long parts over several slides, full sentences kept in the notes, charts and diagrams drawn (their numbers and code in the notes). For a talk that has to persuade, write the slides yourself (the slides skill) and take the doc as the source.

## On disk

A doc is `doc.json` (the title, the tabs, the fonts and whether the page is wide) and `doc/<tab>.md`. A file written there shows on the user's page too, but `edit_doc` is safer while they type.
