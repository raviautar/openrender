# Parity with Claude Artifacts

What Claude Artifacts can do, written from walking it in the browser and from the data formats, and how far
OpenRender has come. OpenRender copies the behaviour and the layout, never the code, in its own blue and
purple theme. Every feature can be driven by an agent as well as by hand (see [AGENTS.md](../AGENTS.md)).

Status: ✅ done · 🟡 partly · ⬜ not yet

## Home (the Artifacts gallery)

| Feature | Status |
| --- | --- |
| Gallery with All, Yours and Shared with you | ✅ |
| Search by title, filter by type, grid or list view | ✅ |
| "Make something new" tiles: Docs, Slides, Sheets, Design, Data, Whiteboard | ✅ |
| The + menu (new artifact of a type) | ✅ |
| Cards with a preview, title, type and time; a row per artifact in list view | ✅ |
| A menu per artifact: open, rename, duplicate, pin, delete | ✅ |
| Pinned and recent artifacts in the sidebar | ✅ |

## An artifact's page

| Feature | Status |
| --- | --- |
| Top bar: home, type icon, title, the ... menu (export, edit details, duplicate, pin, refresh, delete), Hand off to an agent, Details (Activity, Storage, hide the header, comment pins or the bottom toolbar) | ✅ |
| Second bar: page picker; Play, tweaks, comments and Share on the right | ✅ |
| Chat with the agent beside the artifact | ✅ a chat panel that reaches the connected agent |
| Share and a share link | 🟡 copy link and export; no invites (a local app) |
| Versions (go back to an earlier state) | ✅ on every type: docs, sheets and dashboards as on Claude, and also designs, whiteboards and decks (Claude has none there), one a minute naming every author, read-only view, restore as a new version |

## Design

| Feature | Status |
| --- | --- |
| Pages, artboards at their places, titles, stickies, arrows, rectangles, ovals, pen lines, pan and zoom | ✅ |
| Artboards run live in a sandbox, with links between them | ✅ |
| Board name strip with download, reload, play and full-window buttons | ✅ |
| Bottom toolbar: select, hand, text, artboard, sticky, pen, shapes (rectangle, ellipse, line, arrow, table) | ✅ |
| Select, move and resize stickies, titles, shapes and artboards | ✅ |
| Sticky toolbar: text size, bold, italic, text colour, fill, lock, comment | ✅ |
| Artboard menu: copy, copy link, paste, duplicate, lock, copy as, move, rename, set as thumbnail, play, full window, delete | ✅ |
| Page picker: switch pages, new page; the page menu (rename, duplicate, move, copy link, delete) | ✅ |
| Edit text inside an artboard, with a text toolbar | ✅ |
| Properties panel: layers, text, size, layout; Code and Tweaks tabs | ✅ drag, resize and snap inside boards too |
| Play a prototype on the canvas or full window | ✅ Play ▾ lists Prototypes and Static artboards; play mode with Screens, Fill or Fit, links between boards and browser back |
| Comments pinned to an artboard or a point, threads, resolve, send to the agent | ✅ |
| Undo and redo | ✅ |

## Whiteboard

| Feature | Status |
| --- | --- |
| Board with a grid, pages | ✅ subpages to any depth, folded or open; @ mentions, links and cards to pages in stickies, text, shapes and table cells, following renames and marking deleted pages |
| Toolbar: select, hand, text, section, sticky, draw, shapes, media, stickers | ✅ |
| Shapes: rectangle, ellipse, pill, diamond, hexagon, parallelogram, database, queue, document, cloud, person | ✅ |
| Arrows that join items by their sides, with labels and heads | ✅ |
| Sections that hold items | ✅ |
| Tables | ✅ on designs and whiteboards, with a heat map on whiteboards |
| Pictures and video | ✅ |
| Text toolbar: size, bold, italic, underline, colour, list, align, link, lock, comment | ✅ |
| Group, lock, tidy up, find, fit the board | ✅ |
| Comments, a shared timer, votes with stickers | ✅ |
| Export to PNG | ✅ |

## Later types

| Type | Status |
| --- | --- |
| Docs | ✅ editor, tabs, comments on words, suggestions, versions, export to Word, PDF and Markdown |
| Slides | ✅ Turn into a doc or a design (ours: Claude hands the deck to a chat), ten layouts, text styles, notes, grid with sections, Play with fade, push and Magic move and a presenter window, comments, export to PDF, PNG and PowerPoint |
| Sheets | ✅ formulas (89 functions, spills), fill handle, formats and cell types, tables with sort and filter, charts, pivot tables (from the cell menu or an agent), comments on cells, version history, Excel and CSV import and export (charts go out as Excel charts and come back; pivots as values), an agent writing beside you |
| Data (dashboards) | ✅ file, sheet, web address, SQLite and saved-row sources; filters with rules; calcs; every figure shows its source; Sources panel; the pencil for words; three looks, light and dark; comments on figures, cells and charts; history and restore; print, HTML and CSV; embedded cards; the page reports back to the agent; the Dashboard, Scrollyteller, Visual short and Visual analysis formats tried as a draft first (Save or Discard), remix from an earlier version, Listen reads the page aloud. Not here: live sources through claude.ai connectors |
| Design systems | ✅ brand book and cover, colours in themes with contrast checks and a picker, type with uploaded fonts, spacing, radii, shadows and other token families, components with live previews in each theme, assets, the Files panel, comments, version history, export as .zip or tokens.css; dashboards, decks and designs take a system's look and follow its edits live. Ours also keeps versions, which Claude's design systems don't show |

## What a render's own code can do

| Feature | Status |
| --- | --- |
| Ask Claude: `window.claude.complete`, and `fetch` to the Anthropic API's address with no key | ✅ through Claude Code on this computer, on the person's own usage; ours adds streaming, an answer in a schema, files and a conversation |
| Keep data between visits: `window.storage` get, set, delete and list, personal and shared, 5 MB a value, 100 MB a render | ✅ in the render's folder; Details › Storage shows and clears it. The document store `claude.use("db")` is on dashboards only |
| Take files the person picks and pass text, pictures and PDFs to Claude | ✅ |
| Keep uploaded files with the render (Claude: 20 MB a file, 1 GB) | ⬜ a render saves what it needs as text |
| Use MCP servers, each server and tool after a yes | 🟡 servers on this computer that the person lists in a file; no page to add one, no servers on the web, none of claude.ai's connectors |
| Permission the first time, remembered for that render, taken back in Details | ✅ ours ends when somebody else changes the code; Claude documents that only for installed apps |
| Duplicating a render's saved data | ✅ shared data comes along, personal data never (Claude copies what the person could see) |
| Agents read, load and clear what a render saved | ✅ MCP tools and the CLI |
| On dashboards | 🟡 Claude only, next to their own saved rows |

## Agents

| Feature | Status |
| --- | --- |
| Every change an agent makes shows up on the open page at once | ✅ |
| MCP connector: artifacts, files, boards, notes and pages as tools | ✅ |
| Claude Code plugin with skills | ✅ |
| A command line for scripts (`openrender`) | ✅ |
| Comments and chat that reach the agent | 🟡 the agent reads them when you ask (list_comments), then replies and resolves; nothing sends them to it yet |
