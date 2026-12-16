# OpenRender

A free, open-source alternative to Claude Artifacts. Your designs, whiteboards, docs, slide decks, sheets, dashboards and design systems live on your machine, and any agent can work on them with you.

You ask your agent for a design, it gives you a link, you open it, and you watch the screens show up while it builds. Everything is plain files in a folder on your disk.

## Why

I was inspired by the launch of [Freefall](https://github.com/walidboulanouar/freefall), an open-source alternative to OpenAI's Skydive that works with any model, because I had the same pain with Claude Artifacts. I love them for iterating on designs and architecture. What I didn't like was depending on them completely: when my tokens run out, I can't iterate anymore, and everything I've made is locked to one vendor.

I'm on a journey to become more self-sufficient. That isn't a move away from the frontier labs: their models are excellent, Claude built this whole project, and I keep using them every day. I just want my own work to keep moving, whatever model or plan I'm on. So I took Claude Artifacts as the inspiration and set out to make an open-source alternative. That's the soul of this repo: keep the way of working, drop the lock-in.

The story of how it was built: [OpenRender: Claude Artifacts, Rebuilt by Claude](https://ravilution.ai/blog/openrender).

- **Your files.** Every artifact is a folder of JSON, HTML and Markdown in `data/`. Open it in an editor, back it up, put it in git.
- **Any agent.** Claude Code with the plugin, or any MCP client, including ones that run open models. Scripts use the CLI or the HTTP API.
- **Works offline.** One Node process on 127.0.0.1. No account, no cloud, no API key. Without a connection the pages fall back to system fonts.
- **Nothing to install.** Node 20 or later, zero npm packages.

## Quick start

### As a Claude Code plugin

```
/plugin marketplace add raviautar/openrender
/plugin install openrender@openrender
```

From a clone instead, point the marketplace at the folder:

```
/plugin marketplace add /path/to/openrender
/plugin install openrender@openrender
```

Then ask for something, like "make a sign-up flow for a running app in OpenRender". The agent hands you a link like `http://localhost:4321/a/5fKq2...`; open it.

The plugin's MCP server uses OpenRender on port 4321 when it's already running, and starts it otherwise, so there's nothing else to run.

### Standalone

```sh
git clone https://github.com/raviautar/openrender
cd openrender
node server.mjs            # or: node server.mjs 5000 for another port
```

Open <http://localhost:4321>. Make a design, a whiteboard, a doc, slides, a sheet or a dashboard from the tiles, or let an agent do it.

### As an MCP connector in other clients

Any MCP client that runs local (stdio) servers works: Claude Desktop, Cursor, Codex and others. Add this to its MCP config (Codex takes the same command and args in its own config format):

```json
{
  "mcpServers": {
    "openrender": {
      "command": "node",
      "args": ["/path/to/openrender/mcp/server.mjs"]
    }
  }
}
```

## Working together

1. The agent makes an artifact and gives you its link.
2. You open it. The agent adds boards, stickies and arrows, and each one shows up on your page the moment it's written.
3. You look around and edit too: move and resize things, add stickies, text, shapes, arrows and new artboards, rename and lock them, add pages. You can edit the files yourself as well, in any editor; the page picks that up.
4. You pin comments where you want a change: press C (or the bubble in the bar under the title) and click a board, a sticky, a shape or empty canvas. Tick "Queue for agent" on each, then send them together, or press "Send to agent" on one.
5. Your agent runs the comments loop: it waits for what you send, reads where each comment sits, makes the change and answers in the thread in a line or two. You see the change land and the answer appear. It resolves the comments it handled; the others stay yours.
6. For anything that isn't about one spot, open Chat (top right) and write to the agent there. "Ask agent" in the bottom bar starts a message about what you have selected.
7. To change one thing in a board yourself, double-click it: the words, the colour, the size, the spacing. The change is written into the board's file, where the agent reads it.

You and the agent can edit at the same time: each edit is sent as a small change, so neither overwrites the other. When no agent has listened for two minutes, the chat panel says so: ask yours to run the comments loop ("work through my OpenRender comments").

## What works today

- **Gallery:** search, filter by type, grid or list, pin, rename, duplicate, delete to the trash, recent and pinned artifacts in the sidebar.
- **Design:** pages of boards (each a real HTML page in a sandbox), stickies in nine colours, text, arrows, lines, rectangles, ovals, pen strokes. Pan and zoom, fit to page, links between boards, Play.
- **Playing a design:** Play ▾ lists the prototypes (boards marked interactive; the first with ⌘↩) and then the static artboards. Play mode opens one board live at `#play-<board>`: ← goes back to the canvas, the screen's name opens a Screens menu of the boards on its page, and the bar has full screen, Fill or Fit, reload, tweaks, comments and Share. Fit shows the board centred at its own width and the full height; Fill gives it the whole area, and the bottom toolbar keeps only Ask agent. A link in the board to another board (`href="Detail.dc.html"` or `href="#Detail"`) opens that board in play mode, and the browser's back and forward walk the screens. On the canvas, an interactive board's name has download, reload, play and full window; a static one's has expand and download.
- **Editing a design by hand:** the tools in the bottom bar (select, hand, text, artboard, sticky, pen, rectangle, ellipse, line, arrow), with the same keys as Claude's canvas. Select, move, resize, nudge and delete; a bar above the selection for size, bold, italic, colours, borders, stroke weight and lock. Right-click for copy, paste, duplicate, lock, move to page, rename, play on canvas and delete. Copy and paste work between designs. Undo and redo with ⌘Z and ⇧⌘Z. Pages can be added, renamed, duplicated (boards, links between them and notes too), moved up and down and deleted from each page's ··· menu, which also copies a link to the page.
- **Editing inside a board:** double-click an element for a blue outline and a bar above it (text style, bold, italic, underline, colour, list, alignment, link, lock, comment). Double-click again or press Return to type in it. Click picks another element of the board; Escape goes to its parent, then out. The sliders button opens the side panel: Properties (the layers of the page, opened to the element, then alignment, Text, Size, Layout, Appearance and Link), Code (the element's words and CSS, which apply on blur or ⌘Enter, and what it gets from the elements around it) and Tweaks. Each change is written into the board's `.dc.html` with the rest of the file kept as it was; if the agent changed the file meanwhile, the change is applied to the new file. ⌘Z and ⇧⌘Z undo and redo it. On a read-only canvas the panel offers "Duplicate to edit"; an element a script made says so and offers "Ask agent". A comment on an element tells the agent which one it is.
- **Tables and the element menu:** the Table tool (⇧T) puts a 3 by 3 table into the board where you click, a real `<table>` in the file, and opens its first cell for typing. Tab and ⇧Tab go from cell to cell; Tab past the last one adds a row. Round + buttons add a column and a row, handles select one, and the right-click menu inserts, moves and deletes rows and columns, switches the header row and deletes the table. Right-click any element for cut, copy, paste (between boards too, as HTML), paste here, duplicate, lock, copy as PNG, SVG or HTML, copy and paste properties, group, ungroup, wrap in a flex or grid, scale, flip, swap fill and border, remove fill, the order (front, forward, backward, back) and delete, each with its shortcut.
- **Moving inside a board:** drag an element to move it among its siblings in a flex or grid parent (a blue line shows where it goes), or to move it in a parent that places its elements absolutely. Handles on the corners and sides resize it to fixed pixels. Arrow keys move it by 1 px (⇧ by 10) or one place in a flex. It snaps to its siblings' edges and centres, with thin guides. A drag is one undo step.
- **View and keys:** the title menu's View has the zoom, Fit artboards (⇧1), 100% (⌘0), Layout guides (⇧G) and Keyboard shortcuts (⌘/), which lists every key and has a switch for single-key shortcuts. N and ⇧N (or Page Down and Page Up) go to the next and the previous board, ⇧2 zooms to the selection, ⌘\ hides the bars, ⌘↵ plays, Z held zooms, and Space held or a drag with the right mouse button pans. Details ▸ Hide comment pins. A board's menu has Copy as PNG or HTML and Set as thumbnail (the gallery card shows that board), and a board that runs a script has a ↻ button that runs it again. The undo list survives a reload in the same tab.
- **Tweaks:** controls the agent defines for a design (a colour, a number, a choice, a switch, a text) that change every board at once through CSS variables. Your values are kept in `project/tweaks.json`; Reset goes back to the agent's.
- **Find and export:** ⌘F finds words on every page, in a design's titles, notes and boards, or in a whiteboard's items, says which page each match is on and goes there. The title menu has Export (the selected board or the page as PNG, and the board's HTML file) and Edit (Undo, Redo, Find). The download button on a board's name exports that board. PNGs are taken by the server's Chrome or Chromium, at 2x when the picture stays within 8000 px. Share shows the link and who can open it.
- **Comments:** pins on boards, notes and empty canvas, on your own designs and on read-only ones. Reply, edit, delete, resolve and reopen, copy a link to a comment. "All comments" lists them by page, filtered by open, resolved or sent to the agent.
- **Chat:** a panel beside the artifact for messages to and from your agent.
- **Speed:** only the boards in and near the view keep a live frame. Smaller boards show a thumbnail, which the server takes with Google Chrome or Chromium in the background when one is installed (kept in `data/cache/thumbs/`, taken again when a board changes). Without a browser, the boards in view load live a few at a time once the canvas rests. Add `?perf` to an artifact's link to see frames per second and how many boards are live.
- **Whiteboard:** a white board with a faint grid and pages. Stickies (180 square, in eight colours, signed with your name), text, nine shapes with words in them, sections that carry what they hold, connectors with elbow or straight routes that follow the items, freehand drawing with a pen, marker, highlighter and eraser, 24 stickers including a vote dot with your initial, and pictures you pick, drop or paste. Drag the dot on a side of a selected item to draw a connector; drop it on empty board and a box of the same kind appears where you let go: click it or press Return to make it.
- **Editing a whiteboard:** select, Shift-click, drag an area, move, resize (stickies stay square; Shift keeps a shape's proportions), nudge, duplicate, copy and paste (between whiteboards too), group, lock, undo and redo. A bar above the selection sets the shape, text size, bold, italic, underline, colours, border, alignment, a connector's route, heads, dash and label. Right-click for a link to the item, Bring to front, Send to back, Tidy up and Connect to; drag with the right mouse button, or hold Space, to pan. Stickies, shapes and texts take bulleted and numbered lists and a link.
- **Tables, video and a timer on a whiteboard:** Media ▸ Table adds rows and columns of short words, the first row bold; double-click a cell to type, Tab and Return move on, + adds rows and columns, and the bar fills a cell, turns the header row off and shows a column as a heat map. Media ▸ Video (or a video dropped on the board) keeps the file with the artifact and plays it in place, with a poster. Queue and person shapes join the other nine. The clock in the page bar is a timer everyone on the board shares: + and − a minute, start, pause, reset, a bar for the time left; the server keeps it, so it survives a reload.
- **Versions of designs, whiteboards and decks:** Version history in the title menu. Edits less than a minute apart make one version, which names everyone who made them, you and the agent alike. Pick one to see it read-only (a design or a whiteboard as its canvas, pannable and zoomable; a deck with its slides and notes) under a bar with Back to current and Restore this version; Restore makes a new version, so nothing is lost. A design's version is the whole project: the canvas, every board file, the tweaks and the assets its boards name, kept once and shared between versions. Every version of the last day is kept, then one an hour for a week, then one a day. A design, whiteboard or deck made before 0.15 starts its history at its first change.
- **Comments on a whiteboard:** a pin on an item moves with it, and the agent reads what the item is and what it says.
- **Pages that nest and link on a whiteboard:** a page can have subpages, indented under it and folded with the chevron; + on a page adds one and names it in place. Each page's ··· menu renames, duplicates, copies a link, moves it up or down among its siblings (its subpages go with it) and deletes it (with its subpages, after asking). Type "@" in a sticky, a text, a shape or a table cell to point at a page: Mention puts a chip, Link the page's name as a link, Card a page card with a picture of the page under the item. A click opens the page, on a share link too. Renaming a page renames them all; a deleted page shows "Deleted page".
- **Hand off and Details:** a design, a deck, a dashboard or a design system has Hand off to an agent in its title menu, under Export: a prompt to paste into your coding agent, with your own instructions added. Details › Activity shows viewers and views and a dotted line of the last 30 days, counted by the server when the page opens (an agent's reads don't count); Storage shows what the artifact takes on disk, by part. Details also hides the header for the session, hides comment pins, and hides the bottom toolbar (⌥⌘.), which stays hidden for you until you bring it back.
- **Docs:** a calm page with a serif title and headings and sans body text. Type Markdown as you go (`# `, `- `, `1. `, `[] `, `> `, ` ``` `, `---`), or press "/" for a menu you can filter: headings, tables, dropdowns, lists, callouts, checklists, code blocks, dates, dividers, footnotes, pictures and videos, quotes, a table of contents, toggles, alignment and indent. Select words for a bar with the text style (Body, Heading 1 to 3, a font and a size), bold, italic, underline, strikethrough, inline code, colour, highlight, lists, line spacing, alignment, link and comment. The bottom bar inserts tables, media, lists and the rest, counts the words and has Ask agent. Tab and ⇧Tab indent, a handle beside each block drags it or opens its menu (a table's borders and width among them), headings fold and copy a link to themselves, and ⌘Z undoes. Copy gives rich text and Markdown; paste takes either.
- **Docs with your agent:** the agent edits the same tab while you type, through `edit_doc`, and you keep every word: the page saves a moment after you stop, and when the agent wrote in between it merges block by block, keeping both versions of a block you both changed. Select words and comment: the agent gets the words and where they sit, answers in the margin and resolves. Switch Editing ▾ to Suggesting and your typing becomes suggestions (outlined in green, deletions struck through, each with a card to accept, reject or reply); the agent's `suggest_doc` shows the same way. Tabs with an outline you can pin to the left, Version history (edits less than a minute apart make one version, which names everyone who edited it; each shown with its changes marked, Restore), Files, find across tabs, and Export to Word, PDF (through the server's Chrome), Markdown and HTML.
- **Slides:** a strip of slides on the left, the slide in the middle, speaker notes below. A new deck asks for a first slide (Title, Bullets, Image + caption or Blank); + Add slide offers ten layouts (Title, Section, Title + body, Bullets, Two columns, Table, Quote, Image + caption, Closing, Blank), and an untouched slide shows a row of layouts to switch to. Type on the slide where the grey placeholders are. The toolbar adds text, a picture or a video (or a link to one), a table and ten shapes, by a click or a drag. Select anything for the bar above it: the text style (Display, Heading 1 to 3, Lead, Eyebrow, Body, Caption, or Custom), bold, italic, colour, lists, alignment, link, lock and comment; drag and resize it, and the side panel has the rest, with the deck's size (16:9 or 4:3), the slide's transition and the background. Drag slides in the strip to reorder; its menu duplicates, copies, skips, moves, links to, deletes a slide and sets the gallery card. View ▾ switches to a grid with named sections. Turn into ▸ Doc or Design in the title menu makes a new artifact from the deck and opens it, leaving the deck as it was: a doc with a section per slide (skipped slides left out, lists, tables and pictures kept, the notes under each), or a design with a board per slide, four to a row.
- **Presenting:** Play full screen (⌘↵), in this window, or in a new window with a presenter view (this slide, the next, your notes and a timer). Arrows, Space and the number keys move; transitions fade, push, or do Magic move, where what two slides share moves and resizes into place.
- **Slides with your agent:** the agent builds slides from layouts or its own HTML while you edit another, answers comments pinned to a slide, and writes notes. Your edits are never lost: a slide the agent rewrites is refused if you changed it since it read it. Export to PDF, PNG (one slide, or all in a zip) and PowerPoint, with the deck's fonts, with fonts every computer has, or each slide as a picture; the file is written here, through the server's Chrome.
- **Sheets:** a grid with column letters and row numbers, a formula bar with the cell's name, and sheet tabs at the bottom. Type and press Tab or Return to move on; a value is read as you'd mean it ("12%", "$1,200", "2026-12-10" become a percent, a currency, a date). Formulas start with "=": as you type, the functions that match show with their arguments, and each reference gets its own colour, in the bar and as an outline on the grid. Click or drag cells to put their reference in. 89 functions, among them SUM, AVERAGE, the IF family, COUNTIF and SUMIFS, VLOOKUP, XLOOKUP, INDEX and MATCH, the text and date functions, FILTER, SORT, UNIQUE and SEQUENCE, which spill into the cells below, and PIVOT. Errors show as #DIV/0!, #REF! and the like, and a formula that leads back to itself as #CYCLE!.
- **Editing a sheet:** drag the corner of the selection to fill a series (numbers, dates, weekdays, months, "Item 1") or copy formulas, which move with it. Insert and delete rows and columns from the headers' menu, and every formula follows. Copy, cut and paste within a sheet, between sheets and from a web page or another spreadsheet; ⇧⌘V pastes values only. The bar at the bottom sets bold, italic, underline, colours, borders, alignment, wrap, the number format (with decimals, currency and percent at a click, and your own pattern) and the cell type: a checkbox, a dropdown with coloured options, a date with a picker, or a person. "@" in an empty cell offers today's date, a dropdown or a person. Merge cells, freeze rows and columns, resize, hide, colour scales and rules for conditional formatting, named ranges, protected ranges and View ▸ Show formulas. A selection shows its sum at the bottom right, with average, count, min and max a click away. ⌘Z undoes.
- **Tables, charts and comments in a sheet:** a header typed with rows under it, or a block pasted, becomes a table; a table has a tinted header, a filter mark on each column (by value or by a condition such as "greater than"), a search, and sorts that keep a total row at the bottom. Charts (bar, column, stacked, line, area, pie and scatter) sit on the grid, follow the cells as they change, leave out filtered rows, and drag to move and resize; their panel sets the type, the range and the title. Comment on a cell: the agent gets the cell, its value and its formula, answers and resolves. Version history makes one version of edits less than a minute apart, naming everyone who made them,, with Restore, and a cell's own history is in its menu. Export to Excel and CSV, and import both (into an empty sheet, or as a new one). Charts go out as Excel charts and come back as ours; a pivot table goes out as its values with a note naming its data.
- **Pivot tables:** pick "Pivot table" from a cell menu on a block of data and a new "Pivot table" sheet opens with the pivot and its panel: the data range, Rows, Columns, Values (Sum, Count, Distinct count, Average, Smallest, Largest, % of total, sorted if you like) and Filters (keep chosen values, or values that match a condition). The pivot is one `=PIVOT(...)` formula in A1: a bold header and Total row, then a row per value, and it follows its data as you type. Click a pivot cell to open the panel again.
- **Sheets with your agent:** the agent writes cells with `set_cells` and changes the rest with `edit_sheet` while you type in another part of the same sheet. Each edit is a small change applied on the server in order, so neither of you loses work. `get_sheet` gives the agent the same numbers you see. 10,000 rows of formulas scroll and recalculate without lag.
- **Data dashboards:** a page of figures, charts and tables drawn from datasets: a file you attach (CSV, TSV, JSON), an OpenRender sheet, a URL or a SQLite file, or rows people save from the page. Every number shows where it came from: open Sources and click a figure, a table cell or a chart to see its source, the value and the field, a preview of the rows, and for a worked-out number its formula and result. Edit a file in place and the page follows; a sheet's edits show up as you type. Filters re-run only the sources that use them, and a value a rule doesn't allow never runs.
- **Editing a dashboard:** the pencil marks the words you can change, and you type over them in place, with bold, italic and undo; numbers drawn from data stay as they are. Properties sets the look (Harbor, Iris, Sky or one the agent made), the chart colours, the page colour, the font, the corners and the text size, in light and dark. Comment on a figure, a cell or a chart and the agent gets its source, field, row and value. Version history shows any version on today's data, with Restore, and Remix makes a draft from one. Print or save as PDF, download the page as HTML with its data, download a source as CSV, and show one card inside another artifact with `#card-id`.
- **Formats and drafts:** Properties has a Format section: Dashboard, Scrollyteller, Visual short and Visual analysis. Picking one starts a draft and asks the agent in chat to rewrite the page in that format. The draft shows in place of the page with Save and Discard; nobody else sees it until you save, and Save makes one version naming everyone who wrote it. A Visual short plays like a short film: the title at rest, Play and Pause, chapter buttons, captions building, space and the arrow keys, your own speed, and no motion when you ask your system for less. A Scrollyteller reveals its sections as you scroll, with its figure staying in view on a wide screen. A page that marks its text with `data-read` gets a Listen button when your browser has a voice for its language: it reads a paragraph at a time and marks where it is.
- **Dashboards with your agent:** the agent adds datasets and writes the page with `edit_dashboard`, looks at rows with `query_source`, and after each write reads what your open page found with `get_dashboard_report`: whether it passed, which drawing threw and where, which figure disagrees with its data.
- **Design systems:** a brand book and its tokens on one long page: the cover and the README (edited in place, with Markdown shortcuts), further sections, Colors (grouped by name, one column per theme, a picker with an alias link and alpha, contrast on the grounds a colour is used on), Typography (styles with a sample, families, fonts you upload), Spacing, Corner radius, Shadows and any other family, Components (live previews in each theme, usage notes) and Assets (sets of logos and icons; drop files or a folder anywhere). Search, Files, comments on any row, Version history with Restore, and export as a .zip or tokens.css. Every edit writes the files, and the previews follow at once.
- **Design systems with your agent:** the agent builds one from your brand's real sources with `write_design_system` (all files in one call, every value it can't use listed with why), reads one README first with `get_design_system`, and makes a design or a deck use it with `use_design_system`: its tokens and fonts load in every board and slide. A dashboard picks one in Properties and follows its later edits. A design system made for Claude opens as it is.
- **Not built yet:** sharing with accounts; sparklines and macros in sheets.

The full list, feature by feature against Claude Artifacts, is in [docs/PARITY.md](docs/PARITY.md).

## Tools

The MCP server (`mcp/server.mjs`) gives the agent these tools. Every write goes through the same store as the browser, so open pages update live. The canvas tools send small changes (canvas ops), so what the user does in the browser at the same time is kept.

| Tool | What it does |
| --- | --- |
| `list_artifacts` | Every artifact with its id, type, title and link. |
| `create_artifact` | A new design, whiteboard, doc, deck of slides, sheet, dashboard or design system; returns its id and link. |
| `get_artifact` | One artifact's details, files, pages and counts. |
| `rename_artifact`, `duplicate_artifact`, `delete_artifact` | Rename, copy (a copy is always editable), move to the trash. |
| `open_url` | The link to an artifact, a page or a board (with `play: true`, the board in play mode); on macOS it can open the browser too. |
| `list_files`, `read_file`, `write_file` | Any file in an artifact, text or base64. |
| `get_canvas` | A design's layout: pages, boards, notes, and how many versions it has. |
| `add_board`, `update_board`, `remove_board` | A screen or web page: its HTML file and its place. Left without a place, a board goes 80 px right of the last one. |
| `add_note`, `update_note`, `remove_note` | Stickies, titles, arrows, lines, rectangles, ovals, pen strokes. |
| `get_whiteboard` | A whiteboard's pages, and the items on one page with their ids, boxes, words and ends. |
| `add_items` | Stickies, text, shapes, sections, connectors, stickers, pictures, videos, tables and strokes in one go. Left without a place, they go right of what is there, in a row, a column, a grid or a flow along their connectors. |
| `update_items`, `remove_items` | Change or remove items. Moving a section moves what is in it; removing an item removes its connectors. |
| `connect` | A connector from one item to another. |
| `whiteboard_ops` | Raw board ops, in one batch that lands whole or not at all. |
| `get_doc`, `write_doc` | A doc's tab as Markdown, with its tabs (and its suggestions when asked); replace a tab or add one. |
| `edit_doc` | Change part of a tab: find and replace, insert under a heading, replace a section, append. Applied to the latest text, so the user's typing stays. |
| `suggest_doc` | The same edits as suggestions the user accepts or rejects. |
| `list_versions`, `restore_version` | Any artifact's versions, newest first, with who made each; bring one back as a new version (only when the user asks). |
| `turn_into` | A new doc or design made from a deck; the deck stays as it was. |
| `get_deck` | A deck's slides: number, id, layout, words in reading order, notes, skip; with `html: true` each slide's file. |
| `add_slide` | A slide from a layout with its placeholders filled, or from the agent's HTML; after a slide or at the end. |
| `write_slide` | A slide's whole file. Refused when the user changed the slide since the agent read it. |
| `update_slide`, `move_slide`, `remove_slide` | Notes, skip, transition and section; the order; remove a slide. |
| `set_deck` | The deck's size (16:9 or 4:3), background or whole theme.css. |
| `get_sheet` | A sheet as it shows, values worked out, as a table with column letters and row numbers; with its formulas, formats, tables, charts, merges and named ranges when asked. |
| `set_cells` | A block of values and formulas from one cell, read as the user would type them. Answers with what the cells now show. |
| `format_cells` | A number format, bold, italic, colours, alignment, wrap, size, borders or a cell type (checkbox, dropdown, date, person) on a range. |
| `edit_sheet` | Any sheet op, in one batch that lands whole or not at all: rows and columns, sheets, merges, freeze, tables, sorts, filters, charts, pivot tables (`pivot.add`, `pivot.update`), named ranges, conditional formats. |
| `get_dashboard` | A dashboard's title, filters, look, datasets, the page's files, its drafts and what the open page last reported. |
| `edit_dashboard` | Writes datasets, filters, the look and the page in one batch that lands whole or not at all; `drafts/<id>/...` paths write into a draft. |
| `upload_dashboard_file` | Stores a CSV, TSV, JSON or text file a dataset can name. |
| `query_source` | Runs one dataset's source on the server and shows the rows the page gets, with its filters filled in. |
| `get_dashboard_report` | What the open page found after the agent's last write: passed or failed, what threw or disagrees with its data and where, and the page as it shows. |
| `get_design_system` | A design system's README first, then a summary: tokens per family and theme, type styles, components, the cover, asset sets, and every value skipped with why. |
| `read_design_system_file` | One file of a design system, or a card under `api/`. |
| `write_design_system` | Writes a design system's files in one call that lands whole or not at all; lists what it skipped. |
| `upload_design_system_asset` | Stores a font (added to the type tokens) or a logo, icon or picture. |
| `use_design_system` | Makes a design or a deck use a design system. |
| `get_tweaks`, `set_tweaks` | A design's tweaks: controls that set CSS variables on every board, and the values the user picked. |
| `add_page`, `rename_page`, `move_page`, `remove_page` | Pages of a design or a whiteboard; on a whiteboard a page can sit under another. A page that still holds things is only removed with `force`. |
| `wait_for_comments` | Waits until the user sends comments or chat messages, then returns them with where each sits. Returns `[]` after `timeout_s` (300, at most 1800). |
| `list_comments` | Threads on one artifact or all: open, sent (waiting for the agent), resolved or all. |
| `reply_to_comment` | Answers a thread or a chat message, and can resolve it. |
| `resolve_comment` | Resolves a thread that was sent to the agent. The others are the user's to resolve. |

Replies are signed with the MCP client's name ("Claude Code", say), or `OPENRENDER_AGENT`.

## Skills

The plugin brings nine skills, in `skills/`:

- `openrender`: the loop (make it, give the user the link, build, say what changed) and the tools. Read before you write, because the user edits too.
- `design`: pages, board sizes, the board file format, notes, layout and what makes a design good.
- `whiteboard`: whiteboard items, the layouts (flow charts too) and the whiteboard tools.
- `docs`: the doc Markdown, edits, suggestions, comments on words and versions.
- `slides`: the deck format, the layouts and text styles, the slide tools and how to build a good deck.
- `sheets`: the sheet format, formulas and functions, the sheet tools and ops, and how to build a sheet people can use.
- `data`: dashboards: datasets and sources, filters and their rules, the page's runtime and marks, the report, and how to build a dashboard people can use.
- `design-system`: design systems: the files, the tokens grammar and what it skips, previews and their marker, the cover, building one from a brand's real sources, and using one elsewhere.
- `comments`: the comments loop: wait for what the user sends, read where it sits, change it, answer in a line or two, resolve, wait again.

## On disk

```
data/artifacts/<id>/artifact.json               id, type, title, times, pinned, thumbnail (kept by the server)
data/artifacts/<id>/project/canvas.json         a design's pages, boards and notes
data/artifacts/<id>/project/<name>.dc.html      one file per board
data/artifacts/<id>/project/tweaks.json         a design's tweaks and the values the user picked
data/artifacts/<id>/assets/                     images and videos (on a whiteboard they are named by their content)
data/artifacts/<id>/whiteboard.json             a whiteboard's pages (with their parents) and items
data/artifacts/<id>/timer.json                  a whiteboard's shared timer
data/artifacts/<id>/doc.json                    a doc's title and tabs
data/artifacts/<id>/doc/<tab>.md                one Markdown file per tab
data/artifacts/<id>/doc/suggestions.json        open suggestions, kept beside the Markdown
data/artifacts/<id>/doc/.history/               a doc's versions
data/artifacts/<id>/project/deck.json           a deck's slides in order, sections, notes, skip, transitions
data/artifacts/<id>/project/theme.css           a deck's fonts, colours and text styles
data/artifacts/<id>/project/slide-<id>.html     one file per slide
data/artifacts/<id>/project/sheet.json          a sheet's tabs, locale, time zone and named ranges
data/artifacts/<id>/project/sheets/<id>.json    one tab: cells (one per line), sizes, freeze, merges, tables, charts
data/artifacts/<id>/.sheet-history/             a sheet's versions
data/artifacts/<id>/project/dash/               a dashboard's title, filters, look and settings
data/artifacts/<id>/project/datasets/<id>.json  one dataset: its title and source
data/artifacts/<id>/project/files/index.html    the dashboard's page
data/artifacts/<id>/project/blobs/, rows/       uploaded files and saved rows
data/artifacts/<id>/project/drafts/<id>.json    a draft's format and authors; its files, datasets and params in drafts/<id>/
data/artifacts/<id>/project/design-system.json  a design system's index: title, namespace, libraries, groups, asset sets
data/artifacts/<id>/project/README.md           its brand book; tokens.json, components/, fonts/, assets/ beside it
data/artifacts/<id>/project/tokens.css, api/    generated on every save
data/artifacts/<id>/.ds-history/                a design system's versions
data/artifacts/<id>/.versions/                  a design's, whiteboard's or deck's versions: index.json, v/<version>.json, blobs/
data/activity/<id>.json                         views by day and by viewer (outside the artifact's folder)
data/artifacts/<id>/comments.json               comments and chat
data/overlay/<name>/comments.json               comments on a pulled canvas (its own folder is never written)
data/cache/thumbs/                              board thumbnails, safe to delete
data/trash/                                     deleted artifacts
```

A clone keeps its data in `data/`. A plugin installed from a marketplace keeps its data in `~/.openrender/data`, since its own folder is replaced on every update. `OPENRENDER_DATA` sets the folder in both cases.

## CLI and HTTP API

`bin/openrender.mjs` does from a shell what the tools do: `openrender list`, `openrender new design "Sign-up"`, `openrender show <id>`, `openrender get <id> project/canvas.json`, `openrender put <id> project/Home.dc.html Home.html`, `openrender wait` and `openrender reply <id> <thread> <text>` for comments, `openrender doc <id>` and `openrender doc-edit <id> edits.json` for docs, `openrender deck <id>` and `openrender deck-ops <id> ops.json` for slides, `openrender sheet <id>` and `openrender sheet-ops <id> ops.json` for sheets, `openrender dash <id>`, `openrender dash-write <id> writes.json` and `openrender dash-upload <id> data.csv` for dashboards, `openrender ds <id>`, `openrender ds-write <id> files.json` and `openrender ds-upload <id> logo.svg assets/Logos/logo.svg` for design systems, `openrender versions <id>` and `openrender restore <id> <version>` for any artifact's versions, `openrender turn-into <id> doc|design` for a deck, and more in `openrender help`. Run it as `node bin/openrender.mjs`, or `npm link` once to get `openrender`, `openrender-server` (the server) and `openrender-mcp` on your path.

Underneath is plain HTTP and JSON: `/api/artifacts` and `/api/events` (Server-Sent Events). The routes are listed at the top of `lib/http.mjs`. Changes to a design go to `POST /api/artifacts/<id>/canvas/ops` as a list of operations, applied in order and all or none; `viewer/canvas-ops.js` lists them, and `openrender ops <id>` sends them from a shell. Whiteboards work the same way through `POST /api/artifacts/<id>/board/ops`, `viewer/board-ops.js` and `openrender board-ops <id>`; `openrender board <id>` lists a whiteboard's items. A design's tweaks are at `/api/artifacts/<id>/tweaks` (GET, PUT the list, PATCH the values), a PNG comes from `POST /api/artifacts/<id>/export` with `{board}` (and `rect` for a part of it) or `{page}`, a whiteboard's timer is at `/api/artifacts/<id>/timer`, and `/api/info` says whether export works and where links point. A doc's tabs, edits, versions, suggestions and exports are under `/api/artifacts/<id>/doc`. A deck is read at `GET /api/artifacts/<id>/deck`, changed through `POST /api/artifacts/<id>/deck/ops` (`viewer/deck-ops.js` lists the ops) and exported with `GET /api/artifacts/<id>/export?format=pdf|png|zip|pptx`. A dashboard's documents are read at `GET /api/artifacts/<id>/dash` and written through `POST /api/artifacts/<id>/dash/write`, all or none; its sources run at `/api/artifacts/<id>/dash/source/<dataset>`. A design system is read at `GET /api/artifacts/<id>/ds` and written through `POST /api/artifacts/<id>/ds/files`, all or none, and `POST /api/artifacts/<id>/ds/upload?path=`; its compiled tokens are at `/api/artifacts/<id>/ds/tokens.css`. Every artifact's versions are listed at `GET /api/artifacts/<id>/versions` and brought back with `POST /api/artifacts/<id>/versions/<version>/restore`; a deck becomes a doc or a design through `POST /api/artifacts/<id>/turn-into` with `{to}`.

| Setting | What it does |
| --- | --- |
| `PORT` | The server's port (4321). |
| `OPENRENDER_DATA` | The data folder. |
| `OPENRENDER_CANVASES` | Where pulled canvases live (`canvases/`). |
| `OPENRENDER_URL` | The server the CLI and the MCP server talk to (`http://127.0.0.1:4321`). |
| `OPENRENDER_PUBLIC_URL` | The base of every link the CLI and the tools give out, when people open it through a proxy. |
| `OPENRENDER_USER` | Your name on comments and chat (`You`). |
| `OPENRENDER_AGENT` | The name the CLI and the MCP server sign replies with (the MCP client's name, else `Agent`). |
| `OPENRENDER_BROWSER` | The browser the server takes thumbnails and PNG exports with (found by itself), or `none`. |
| `OPENRENDER_THUMB_WORKERS` | How many thumbnails the server takes at once (`2`). |
| `OPENRENDER_DATA_HOSTS` | Hosts a dashboard's url sources may reach although they are private or local, comma-separated (`127.0.0.1,intranet.lan:8080`). Others are refused. |
| `OPENRENDER_DATA_SQL_DIR` | The folder a dashboard's sqlite sources may read from. Without it, sqlite sources are refused. |

The server only listens on 127.0.0.1. To reach it from other devices, put a reverse proxy in front and set `OPENRENDER_PUBLIC_URL` to its address. The pages use relative links and the event stream isn't buffered, so live updates work through the proxy.

## Import a canvas from Claude Design

A Claude Design canvas can come along as a read-only design. A Claude session with the Artifact tool reads its files into a staging folder (`node scripts/pull.mjs paths <staging>/project/canvas.json` lists what to read), then:

```sh
node scripts/pull.mjs put <staging> --name my-design --url <the canvas link> --version <its version>
```

checks that every board and image is there and puts it in `canvases/my-design/`. Duplicate it to edit a copy. Only the data format is read; none of the code comes from claude.ai.

## Tests

```sh
npm test
```

The store, the canvas ops, the HTTP API, comments and thumbnails, docs (the Markdown round trip, the merge, versions, suggestions, the Word writer), slides (the deck ops, the layouts, the PowerPoint writer, the exports), sheets (every function in the formula engine, errors, spills, cycles, references that follow inserted and deleted rows, the ops all or none, the Excel writer and reader, CSV in and out), dashboards (sources and their refusals, writes all or none, saved rows, the pencil, versions, the report, the d3 module and the page's runtime), design systems (the tokens grammar and every reason it skips a value, the CSS compiler, the cards, writes all or none, uploads, previews, versions, export, the tools), versions of designs, whiteboards and decks (blobs shared between versions, thinning, restore, authors), Turn into, play mode, the CLI and the MCP server over stdio, with Node's own test runner.

## Not affiliated

OpenRender isn't made by or affiliated with Anthropic. "Claude" and "Claude Artifacts" are named only to say what this is an alternative to.

## License

MIT, see [LICENSE](LICENSE).
