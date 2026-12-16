---
name: openrender
description: Make and change artifacts in OpenRender, the local, open-source alternative to Claude Artifacts, while the user watches in their browser. Use when the user asks for a design, mockup, screens, a clickable prototype, a whiteboard, a doc, slides, a sheet, a dashboard, a design system or an artifact, mentions OpenRender, or pastes a link with /a/<id> in it. For how to lay out and write a design, see the design skill; for whiteboards, the whiteboard skill; for docs, the docs skill; for decks, the slides skill; for spreadsheets, the sheets skill; for dashboards, the data skill; for design systems, the design-system skill.
---

# OpenRender

OpenRender keeps designs, whiteboards, docs, slide decks, sheets, dashboards and design systems as plain files on the user's machine and shows them in the browser. You build with the tools; the user's open page updates the moment you write. So the loop is: make or find the artifact, give the user the link, build, then say what changed.

## The loop

1. `list_artifacts` to find one, or `create_artifact {type: "design"}` (or `"whiteboard"`, `"doc"`, `"slides"`, `"sheet"`, `"data"` for a dashboard or `"design-system"`) to make one. Both give you the link.
2. Give the user the link right away, before you build. They watch the boards appear.
3. Build with the design, whiteboard, doc, slide, sheet or dashboard tools (see those skills). Every call shows up live.
4. When you're done, say in a line or two what you added or changed, and give the link again (`open_url` links straight to a page or a board).

## Read before you write

The user edits too, by hand on the canvas, and other agents may. They move and resize boards, add stickies, text, shapes and arrows, draw new artboards, rename, lock and delete things, and add pages, often while you work. Before you change a design, read it again: `get_canvas` for the layout, `read_file` for a board's markup. Before you change a whiteboard, `get_whiteboard`; a doc, `get_doc`; a deck, `get_deck`; a sheet, `get_sheet`; a dashboard, `get_dashboard`; a design system, `get_design_system`. Don't work from what you saw ten minutes ago, and don't move or delete boards and notes you didn't make unless they ask.

Your canvas tools send only what they change, so the user's edits made at the same moment stay. A board or note with `locked: true` can't be moved, resized or removed: leave it be, or ask. Boards the user drew have `handmade: true` and start as an empty white page; when they ask you to fill one, `update_board` it with `html` and keep its place and size.

## The tools

| Tool | What it does |
| --- | --- |
| `list_artifacts`, `get_artifact` | Find artifacts; one artifact's details, files, pages and counts. |
| `create_artifact`, `rename_artifact`, `duplicate_artifact`, `delete_artifact` | Make, rename, copy, trash. Delete only when the user asks. |
| `open_url` | The link, to a page or a board too; with `board` and `play: true`, the board in play mode (`#play-<board>`). `open: true` also opens it on macOS. |
| `get_canvas` | A design's layout, and how many versions it has. |
| `get_tweaks`, `set_tweaks` | A design's tweaks: controls that set CSS variables on every board (see the design skill). |
| `add_page`, `rename_page`, `move_page`, `remove_page` | Pages, on designs and whiteboards; on a whiteboard a page can sit under another (`parent`). `remove_page` refuses a page that holds things unless `force`; only when the user asks. |
| `add_board`, `update_board`, `remove_board` | Screens and web pages: the board file and its place on the canvas. |
| `add_note`, `update_note`, `remove_note` | Stickies, titles, arrows, lines, rectangles, ovals, pen strokes on a design. |
| `get_whiteboard` | A whiteboard's pages and the items on one page. |
| `add_items`, `update_items`, `remove_items`, `connect` | Stickies, text, shapes, sections, connectors, stickers and pictures on a whiteboard; placed for you without x, y. |
| `whiteboard_ops` | Raw board ops, in one batch that lands whole or not at all. |
| `get_doc`, `write_doc` | A doc's tab as Markdown; replace a tab or add one. |
| `edit_doc`, `suggest_doc` | Find and replace, insert under a heading, replace a section, append; as a change or as suggestions the user accepts or rejects. |
| `list_versions`, `restore_version` | Any artifact's versions, newest first, with who made each; bring one back as a new version (only when the user asks). |
| `turn_into` | A new doc or design made from a deck (`to: "doc"` or `"design"`); the deck stays as it was. |
| `get_deck` | A deck's slides: number, id, layout, words, notes, skip; with `html: true` each slide's file. |
| `add_slide`, `write_slide` | A slide from a layout with its placeholders filled, or from your html; replace a slide's file (refused if the user changed it since you read it). |
| `update_slide`, `move_slide`, `remove_slide`, `set_deck` | Notes, skip, transition and section; order; remove; the deck's size, background and theme.css. |
| `get_sheet` | A sheet as it shows, values worked out; its formulas and formats when asked. |
| `set_cells`, `format_cells` | Write values and formulas from a cell; format a range (number format, style, borders, cell type). |
| `edit_sheet` | Any sheet op, all or none: rows, columns, tabs, merges, freeze, tables, sorts, filters, charts, named ranges. |
| `get_dashboard` | A dashboard's documents: meta, filters, look, datasets, the page's files and the last report. |
| `edit_dashboard`, `upload_dashboard_file` | Write datasets, filters and the page in one batch, all or none; store a file a dataset names. |
| `query_source`, `get_dashboard_report` | A source's rows as the page gets them; what the open page found after your write (read it before you hand over). |
| `get_design_system`, `read_design_system_file` | A design system: its README first, then a summary; one file or card. |
| `write_design_system`, `upload_design_system_asset` | Write its files in one call, all or none (the answer lists every value skipped, with why); store a font or a logo. |
| `use_design_system` | Make a design or a deck use a design system: its tokens.css loads first in every board and slide. |
| `list_files`, `read_file`, `write_file` | Any file in the artifact, e.g. an image in `assets/`. |
| `wait_for_comments`, `list_comments` | Comments and chat messages the user sent you, with where each sits. |
| `reply_to_comment`, `resolve_comment` | Answer a thread; resolve one that was sent to you. |

Errors come back as a plain sentence that says what to do, e.g. a pulled canvas is read-only, so `duplicate_artifact` makes a copy you can edit.

## Good to know

- Links look like `http://localhost:4321/a/<id>`, or the address the user set in `OPENRENDER_PUBLIC_URL`. Always give the one the tool returns.
- Files live in the data folder: `artifacts/<id>/project/canvas.json` and one `project/<name>.dc.html` per board for a design, `artifacts/<id>/whiteboard.json` for a whiteboard. The user can put that folder in git.
- The user can pin comments and chat beside the artifact, and send them to you. When they say they sent you comments, or want to work that way, run the comments loop (see the comments skill): `wait_for_comments`, make the change, `reply_to_comment`, wait again.
- A deck is `artifacts/<id>/project/deck.json`, `project/theme.css` and one `project/slide-<id>.html` per slide. The user exports it to PDF, PNG and PowerPoint from Share.
- A sheet is `artifacts/<id>/project/sheet.json` and one `project/sheets/<id>.json` per tab. The user exports it to Excel and CSV, and imports both.
- A dashboard is `artifacts/<id>/project/dash/*.json`, `project/datasets/<id>.json` and `project/files/index.html`. Every number on it is marked with its source; the user prints it, downloads it as HTML and a source as CSV.
- A design system is `artifacts/<id>/project/`: README.md, tokens.json, components, fonts and assets. The user exports it as a .zip or tokens.css. A design, a deck or a dashboard can use one.
- Hand off to an agent: the title menu of a design, a deck, a dashboard or a design system has "Hand off to an agent" under Export. It copies a prompt for the user to paste into a coding agent in their own codebase: the artifact's link and id, which tools read it, and their own instructions. When you get such a prompt, read the artifact with those tools first, then build it with that codebase's own components.
- Details › Activity shows the user how many people opened an artifact and how often over the last 30 days, counted by the server when the page opens. Your reads through the tools don't count. Details › Storage shows what the artifact takes on disk.
- Every artifact keeps versions: edits less than a minute apart make one, naming everyone who made them, you too (the tools sign your writes with your name). On a design, a whiteboard and a deck every version of the last day is kept, then one an hour for a week, then one a day. `list_versions {id}` lists them; `restore_version {id, version}` brings one back as a new version, only when the user asks. The user opens them from Version history in the title menu.
- A deck's title menu has Turn into › Doc or Design; `turn_into {id, to}` does the same for you: a new artifact "<deck title> (doc)" or "(design)", with the link in the answer.
- Not built yet, so don't offer them: share links with accounts.
