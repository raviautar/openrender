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
2. Fill them one by one: `edit_doc {id, edits: [{fill: "Goals", markdown: "..."}]}`. `fill` is the intent or the start of it. The rest of the doc stays as it is, also while the user types in it or another agent fills another part. The heading above is kept, so `markdown` can start with it or not.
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

Headings go to three levels (`#`, `##`, `###`). Indent nested list items by the width of their marker. Colours by name: gray, red, orange, yellow, green, blue, purple, pink.

## Suggestions

- `get_doc {id, suggestions: true}` lists the open suggestions, the user's and yours, with the section each is in.
- Suggestions are kept in `doc/suggestions.json`, never in the Markdown, so `get_doc` shows the text without them.

## Comments on words

The user selects words and comments on them. Change them with `edit_doc` or `suggest_doc`; the comments skill has the anchor fields and the loop.

## On disk

A doc is `doc.json` (the title and the tabs) and `doc/<tab>.md`. A file written there shows on the user's page too, but `edit_doc` is safer while they type.
