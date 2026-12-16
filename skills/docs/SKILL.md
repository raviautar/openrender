---
name: docs
description: Write and edit docs in OpenRender while the user writes in the same doc. Use when the user asks for a doc, a document, a write-up, a plan, notes or a report in OpenRender, sends comments on words in a doc, or asks for suggestions they can accept or reject.
---

# Docs in OpenRender

A doc is a page of text in tabs, written in Markdown. The user types in it in their browser while you work. Your changes show up on their page at once, and their words stay: every write goes to the latest text on the server, and their page merges what you changed block by block.

## The loop

1. `create_artifact {type: "doc", title}` and give the user the link straight away.
2. `get_doc {id}` before every change. The user writes too, so the text you read a minute ago is old.
3. Change the part you mean with `edit_doc`. Use `write_doc` only for a new doc or a new tab, or when the user asked for a rewrite.
4. When the user wrote the words, or asked for suggestions, use `suggest_doc` instead: the same edits land as suggestions they accept (✓) or reject (×), one per edit, each made on the tab as it is now.
5. Say in a line what changed, and give the link.

## Edits

`edit_doc {id, tab?, edits}` applies a list in order, all or none:

- `{find, replace}`: exact text from the Markdown `get_doc` gave you. It must be there once, unless `all: true`. `replace: ""` removes it.
- `{after_heading, insert}`: Markdown put right under that heading.
- `{replace_section, markdown}`: everything under that heading, up to the next heading of its level or above. Start `markdown` with the heading to change the heading too.
- `{append}`: Markdown at the end of the tab.

A failed edit says why and changes nothing. Read again and retry.

`tab` is a tab's id (`t1`) or its title; leave it out for the first tab. `write_doc {id, tab: "new", title, markdown}` adds a tab.

## The format

CommonMark with GitHub task lists and tables, plus:

| Block | Markdown |
| --- | --- |
| Callout | `> [!note] text` (also tip, important, warning, caution) |
| Toggle | `<details><summary>Title</summary>` then the inside, then `</details>`; `<details open>` starts it open |
| Footnote | `words[^1]` and, at the end, `[^1]: the note` |
| Table of contents | `[[toc]]` on its own line |
| Date | `@2026-12-10` |
| Dropdown | `[[select: Draft \| *Review \| Done]]`; the `*` marks the chosen one |
| Picture, video | `![alt](assets/x.png)`, `![video](assets/clip.mp4)`; put the file there with `write_file` |
| Alignment, spacing, indent | ` {align=center spacing=1.5 indent=1}` at the end of a block |
| Coloured words | `[words]{color=red bg=yellow font=Georgia size=14}` |
| Table options | a line after the table: `{header=off borders=rows width=full}` |

Headings go to three levels (`#`, `##`, `###`). Indent nested list items by the width of their marker. Colours by name: gray, red, orange, yellow, green, blue, purple, pink.

## Comments on words

The user selects words and comments on them. A thread from `wait_for_comments` has `anchor.tab`, `anchor.tabTitle`, `anchor.quote` (the words), `anchor.before` and `anchor.after` (a little text on each side, to find the right place when the words repeat) and `anchor.section` (the heading above). `gone: true` means the words are no longer there. Make the change with `edit_doc` or `suggest_doc`, then `reply_to_comment` in a line, with `resolve: true` when it's done. The comments skill has the whole loop.

## Suggestions and versions

- `get_doc {id, suggestions: true}` lists the open suggestions, the user's and yours, with the section each is in.
- Suggestions are kept in `doc/suggestions.json`, never in the Markdown, so `get_doc` shows the text without them.
- `list_versions {id}` lists versions, newest first. Edits less than a minute apart make one version, whoever made them, and it names everyone who edited it. `restore_version {id, version}` brings one back as a new version; only when the user asks. The same two tools work on every other type too.

## Rules

- Read before you write, every time.
- Change the part you mean. Don't rewrite a tab the user is writing in.
- Keep the user's words. When you'd change them, suggest.
- Delete a tab only when the user asks.

## Without MCP

`openrender doc <id> [tab]` prints a tab, `openrender doc-write <id> [tab] [file|-]` replaces it, `openrender doc-edit <id> [--tab t] [--suggest] [file|-]` sends edits as JSON. On disk a doc is `doc.json` (the title and the tabs) and `doc/<tab>.md`; a file written there shows up on the user's page too, but `edit_doc` is safer while they type.
