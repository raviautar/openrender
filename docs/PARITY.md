# Parity with Claude Artifacts

What Claude Artifacts can do, written from walking it in the browser and from the data formats, and how far
OpenRender has come. OpenRender copies the behaviour and the layout, never the code, in its own blue and
purple theme. An agent can drive nearly all of it as well as a person (see [AGENTS.md](../AGENTS.md)); what it has no tool
or command for is under Agents.

Status: ✅ done · 🟡 partly · ⬜ not yet

## Home (the Artifacts gallery)

| Feature | Status |
| --- | --- |
| Gallery with your renders and, once there are pulled canvases, the ones you can only look at (a filter). Shared with you | 🟡 nothing is shared on the hosted site yet |
| Search by title | ✅ |
| Pinned as a filter | ✅ |
| Folders for renders, inside another folder or in none | 🟡 on your own machine. Shared folders that give access, and folders on the hosted site, aren't there yet |
| Search from anywhere with ⌘K (Ctrl+K) | ✅ ours finds renders, folders and what to make, from home and from inside a render on your own machine; in a doc ⌘K stays Link and ⇧⌘K opens it |
| "Based on" with a link on a copy, while the original is there | ✅ on a duplicate. Copying someone else's needs sharing first |
| "Make something new" tiles: Docs, Slides, Sheets, Design, Data, Whiteboard, Code | ✅ and Animation, ours; Code opens a menu of its kinds |
| The + menu (new artifact of a type) | ✅ |
| Cards with a preview, title, type and time; a row per artifact in list view | ✅ |
| A menu per artifact: open, rename, duplicate, pin, copy link, delete | ✅ on the hosted site too |
| Pinned and recent artifacts in the sidebar | ✅ |

Ours, not a match for anything Claude documents (no public page says whether Claude has it):

| Feature | Status |
| --- | --- |
| Search finds the words inside every type of render, and in comments and chat, with a snippet, the match marked, opening at the match | ✅ a sheet whose formulas take over 0.2 s to work out is searched by what is typed in it; on the hosted site it reads the 100 newest renders that can hold the words, and needs the accents as written |
| Filters: several types at once, changed today, in 7 or in 30 days. Sort by last used, last opened, last edited or name. The choice is kept | ✅ |
| Grid or list, kept | ✅ on the hosted site too |
| Archive: off the home page, kept, still found by search | 🟡 on your own machine; the hosted site needs a column first |
| Deleting a folder never deletes the renders in it | ✅ |
| Agents search, file, archive and pin: `search_artifacts`, `list_folders`, `edit_folder`, `organize_artifact`, and the same in the CLI | ✅ search on the hosted site too; folders and archive are refused there in words |

## An artifact's page

| Feature | Status |
| --- | --- |
| Top bar: home, type icon, title, the ... menu (export, edit details, duplicate, pin, refresh, delete), Hand off to an agent, Details (Activity, Storage, hide the header, comment pins or the bottom toolbar) | ✅ |
| The page as it is sent has the render's own title, first words, picture and a tab icon of its kind, so a tab, a bookmark and a pasted link show them | ✅ on your own machine; someone without access gets none of it. The icon goes by kind until you or your agent pick an emoji for the render; that one shows on home, in search and in the tabs too, hosted as well. On the hosted site: title, icon and picture, for the owner signed in; no words, and nothing at all for anybody signed out, since nobody else can open it until sharing is there |
| Second bar: page picker; Play, tweaks, comments and Share on the right | ✅ |
| Chat with the agent beside the artifact | 🟡 a chat panel. The agent reads it when you ask it to, and answers there; a message doesn't wake it |
| Share and a share link | 🟡 copy link and export; no invites (a local app) |
| Versions (go back to an earlier state) | ✅ on every type: docs, sheets, dashboards and code as on Claude, and also designs, whiteboards and decks (Claude has none there), one a minute naming every author, read-only view, a name for the ones that matter (named ones are never thinned out), restore as a new version |
| See the agent working | ✅ on every type: who is writing and where in the top bar, gone seconds after its last write, and what it just changed outlined for a moment (a doc's block, cells, a slide, an artboard, note or item, a dashboard's figure, a design system's row) |
| Take back just what the agent did | ✅ on every type: one card per burst of writes, Undo of that alone with everything done since kept, "See what changed" with each part before and after, a question where someone edited the same place since, Put back, and the same for agents (`list_changes`, `undo_change`) |
| By keyboard and screen reader: F6 between areas, Tab, Return and Escape on the stage, Option+arrow for the order, what is selected read out, and a list of shortcuts that is true for the type | ✅ designs, slides and whiteboards; docs have their own way in and out of the toolbar, sheets and dashboards their own keys. Not walked in a browser yet, nor with a screen reader |
| A doc laid out first and filled after | ✅ placeholders with a short intent, filled one at a time, never in an export, removable by hand |
| Full screen | ✅ on every type, by button, ⇧⌘F and the ... menu, back with Escape at the same place. Where a page can't (an iPhone) it fills the window. Decks present, code and a played design show the render alone. Claude documents it for presenting only |
| Several renders made in one chat, and going from one to another | ✅ on your own machine: an arrow beside the title, and a page of them from home, by the session the MCP tools send. One made from the command line or by hand has none. Claude's is a dropdown in its desktop app |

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
| Comments pinned to an artboard, a point or an area you drag over, threads, resolve, send to the agent | 🟡 all but the sending: the agent reads them when you ask it to. An area's thread shows its outline, and the agent reads what is inside |
| Undo and redo | ✅ |
| Export as one HTML file: an artboard, a page or the whole design, with links between artboards, pictures and fonts inside, working with no network | ✅ the dialog and the file say what couldn't come along |
| Export the source as a .zip, and import it back as the same design | ✅ from home, New, ⌘K, an agent or the CLI; up to 5,000 files and 300 MB unpacked, 600 and 40 MB on the hosted site |
| Import a PowerPoint file as a deck you can edit | ✅ from home, New, ⌘K, by dropping it, an agent or the CLI: text, pictures, shapes, tables, charts, notes, hidden slides, links and theme; what can't be read is a marked place on its slide and a line in a report. Animations, video links and drawings made with a pen don't come along. On the hosted site too, up to 4 MB a file, from New, ⌘K and Your renders |
| Export as PowerPoint, a slide per artboard, with text you can edit and notes | ✅ what PowerPoint can't draw goes in as a picture; no Google Slides |
| Drop, paste or pick a picture onto a design or into an artboard | ✅ up to 20 MB (4 MB on the hosted site, larger ones are made smaller) |
| A broken artboard says so, with Ask your agent to fix it | ✅ slides and dashboards too; never in Play, Present or an export |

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
| Comments (on a spot or an area), a shared timer, votes with stickers | ✅ votes are counted on the board: a total on the item, a list by votes under ···, and the same list for the agent |
| Export to PNG, SVG or PDF, all of a page or what is selected | ✅ also copied as a picture; the SVG has every item and needs no browser on the server |

## Later types

| Type | Status |
| --- | --- |
| Docs | ✅ editor, tabs, comments on words, suggestions, versions, charts and diagrams (Mermaid, also timelines), `@` for dates, people, tabs and renders, `:` for emoji, headings 1 to 6, a wide page, its own shortcuts list, export to Word, PDF, HTML, Markdown and plain text. On the hosted site the page you export from draws the diagrams, and a link alone asks the function with a browser; one that can't be drawn is its code, and the file says so |
| Slides | ✅ eleven layouts (one of big numbers), charts by hand, text styles, notes, grid with sections, Play with fade, push and Magic move and a presenter window, links that work while presenting, comments on a thing or an area, export to PDF, PNG and PowerPoint, PowerPoint import |
| Sheets | ✅ formulas (536 functions, with LET, LAMBDA and names for formulas; spills), find and replace, fill handle, formats and cell types, tables with sort and filter for everyone or just for you, saved views, groups that fold, rows and columns moved by dragging, charts, pivot tables (from the cell menu or an agent), comments on cells that go along with their rows and columns, ranges that fill from a web address or a file with a refresh button, where a number comes from and what uses it step by step, sliders to try other numbers without changing the sheet, a guided tour of a big sheet given by your agent, version history, Excel and CSV import and export (charts, tables, dropdowns and colour rules go out as Excel's own and come back; pivots as values), an agent writing beside you |
| Data (dashboards) | ✅ file, sheet, web address, SQLite and saved-row sources; filters with rules; calcs; every figure shows its source; Sources panel; the pencil for words; three looks, light and dark; comments on figures, cells and charts; history and restore; print, HTML, CSV and a picture of the page or of one part (copied or saved); embedded cards; loaded again when it opens, when asked, and on an interval you pick while the page is open and showing, never over something being edited, with the time of the last refresh; the page reports back to the agent; the Dashboard, Scrollyteller, Visual short, Visual analysis and Letter formats (Claude names letters and doesn't describe them; this one is our own) tried as a draft first (Save or Discard), remix from an earlier version, Listen reads the page aloud. Not here: live sources through claude.ai connectors |
| Turn one kind into another | ✅ slides into a doc or a design, a doc into slides, a whiteboard or a dashboard into a doc or slides, a sheet into a dashboard. Made on your computer from what is there, without Claude; "Ask your agent to do it" writes the request for you to send. Claude hands it to a chat. A Markdown file into a doc. Not from a design, a design system or other code. On the hosted site too, but for a dashboard: its page needs a browser on the server, so there it's the agent's |
| A Markdown file shown as a page | ✅ it opens as a doc, which is Markdown here, so it can be edited and commented on at once; Claude describes editing a Markdown document as it does a doc. Pictures beside the file don't come along. A Markdown file of a job stays a file: words picked on its page or in its source take a comment or a request, several go to the agent in one line; it goes out as Word, PDF or a web page and turns into a doc |
| Design systems | ✅ brand book and cover, colours in themes with contrast checks and a picker, type with uploaded fonts, spacing, radii, shadows and other token families, components with live previews in each theme, assets, the Files panel, comments, version history, export as .zip or tokens.css; designs, decks, docs, sheets, dashboards, whiteboards, animations and web pages take a system's look and follow its edits live, and a deck's older charts take its colours with one press. Ours also keeps versions, which Claude's design systems don't show |
| Start a design or a deck on a design system, or set one for every new one | ✅ "With a design system…" in New and ⌘K, "Use for new designs and decks" on the system itself, `create_artifact` and `openrender new` for agents. The render says which one it uses. With no default, nothing changes. On the hosted site too |
| Bring a design system in from a code folder, and again when the code changed | ✅ `sync_design_system` or `openrender ds-sync <folder>`: tokens from CSS, SCSS, Tailwind 3 and 4 and JSON, fonts, components, logos. Marked as synced from that folder. Hand edits stay, and it asks before the code replaces one. Component previews are made afterwards; configs made by code, Less and JS themes aren't read |

## Code

Today Claude makes one kind here: a custom artifact, which is one self-contained HTML page. React components, SVGs,
Mermaid diagrams and code files are its older kinds, which it no longer makes but still shows. OpenRender has all five.
This section is written from Anthropic's public docs, not from walking Claude, and the page hasn't been walked in a
browser yet.

| Feature | Status |
| --- | --- |
| Web pages: one HTML file, up to 23 MB, run in a sandbox that can't reach OpenRender, its storage or the page around it, and can't ask other servers for anything | ✅ scripts and styles from the hosts Claude's docs list (cdnjs, jsdelivr, unpkg, code.jquery.com, cdn.tailwindcss.com, cdn.plot.ly), fonts from Google Fonts. On your computer they are kept beside the page the first time it is opened, so it opens without a connection after that |
| React components: one default export, JSX or TypeScript, Tailwind v3 classes | ✅ the libraries are kept here, so they work offline: lucide-react, recharts, d3, chart.js, plotly, three, lodash, mathjs, papaparse, xlsx, mammoth, tone, tensorflow and shadcn/ui |
| SVGs and Mermaid diagrams, with pan, zoom and fit | ✅ download as SVG or PNG |
| Code files in any language, with colours | ✅ over 60 languages; any other is kept as plain text |
| A switch between Preview and Code, copy the code, download the file | ✅ the code can be edited there and saves as you type (ours: Claude's docs show no editor for its pages) |
| Errors shown on the page with their line, and a button that puts them in the chat | ✅ "Ask your agent to fix it" fills the message in; the person sends it |
| The agent learns how its code ran | ✅ ours: `get_code` with `run: true` reads what the open page reported, or runs it in OpenRender's own browser and watches for a few seconds |
| Links and files a render wants to open or save ask the person first | ✅ |
| Comments on a spot in the preview or on a line of the code | ✅ |
| Versions, read-only view, restore | ✅ every agent write is a version of its own |
| Changes between versions | ✅ ours (Claude's docs name none): in the page, and as a unified diff for agents |
| A write made from an old copy is refused, so nobody's edit is lost | ✅ |
| Full screen, reload, change the kind | ✅ |
| Create, read, edit, check and compare by an agent | ✅ MCP tools, CLI and the code skill |
| Claude, storage, files and connectors inside a page | ✅ see below |
| Point at a part of the page and ask for a change there | 🟡 a comment on that spot, which the agent reads when asked |
| A link to one spot of a page, `#name` | ✅ |
| Code renders on the hosted site | ⬜ it says so when you try to make one |
| Install as an app | 🟡 on your own machine, any render: Details in the ... menu installs it in Chrome and Edge and says how in Safari and on a phone. Its own window, name and icon, opening on it. Notices when your agent is done, once you turn them on (Details, in a browser's tab too, hosted as well); nothing on the computer, nothing in the background, as no service worker is used: opened while OpenRender is stopped, the browser shows its own page that it can't be reached. Claude's can ask for access to the computer |
| Embed code and a public link | ⬜ a local app |

## Motion

Short animations made from code. This section says what OpenRender does, and wasn't written from walking Claude.

| Feature | Status |
| --- | --- |
| An animation made by an agent from words: scenes, text, shapes, pictures, video, drawn lines, counters, captions and sounds in one file that is drawn the same every time | ✅ up to 300 s, 80 scenes, 60 frames a second |
| Read, change a part, write whole and look at frames by an agent | ✅ `get_motion`, `edit_motion`, `write_motion`, `look_at` with `times`, and the motion skill; a change to something the person changed, or the agent never read, is refused and says what is there now; everything else is put together |
| Stage, play and pause, scrubbing, full screen, a timeline with scenes and a row for each element | ✅ |
| Drag a scene's edge (with Alt it is stretched), a whole scene, an element, a keyframe, a caption, a sound | ✅ they hold on to frames and to one another |
| Edit a text where it stands; move and size things on the stage; fields for what is selected, with keyframes | ✅ a phone edits words, scrubs, watches and comments |
| By keyboard and screen reader: Tab along the things in a scene, the scenes, captions and sounds on the timeline, what is selected read out | ✅ as in designs |
| Comments at a time and a place, versions, undo, search, folders, trash, a card picture | ✅ |
| Your own pictures, videos (with their sound) and sound files | ✅ as files of the render, up to 50 MB each |
| Recording the screen, a camera or a voice in the page | ✅ Add, Record: a voice up to 5 minutes, a video up to 2 |
| Music and effects without a file | ✅ made by code: six moods as long as the animation, twelve effects, or an agent's own notes; changed later beside the sound |
| Copy, duplicate and split a sound or a caption | ✅ |
| Captions from an SRT or VTT file, and out as one | ✅ |
| Captions from a text, timed to a recorded voice | ✅ by the voice's pauses and how long each line is; the words are the person's or the agent's, nothing listens to them |
| Warnings before anyone watches: text past the edge, too small, too brief, on top of other text, a colour or a file that isn't there | ✅ |
| Out as a page that plays by itself, the file, the captions or one frame as PNG | ✅ `export_artifact` or `openrender export` |
| MP4, MOV and GIF, and PNG frames with a clear background, all of it or one scene | ✅ made in the person's own browser, from Export on the page, with progress and a way to stop; for an agent in this computer's Chrome, `export_artifact`, all of it |
| A made-up voice, or video from a model | ⬜ not planned: record your own, or give it the files |
| Turn an animation into something else, or something else into one | ⬜ ask an agent: it reads the one and makes the other |
| Animations on the hosted site | ⬜ New and ⌘K don't offer one there, and an agent is told that they work on your own computer |

## What a render's own code can do

| Feature | Status |
| --- | --- |
| Ask Claude: `window.claude.complete`, and `fetch` to the Anthropic API's address with no key | ✅ through Claude Code on this computer, on the person's own usage; ours adds streaming, an answer in a schema, files and a conversation |
| Keep data between visits: `window.storage` get, set, delete and list, personal and shared, 5 MB a value, 100 MB a render | ✅ in the render's folder; Details › Storage shows and clears it. The document store `claude.use("db")` is on dashboards only |
| Take files the person picks and pass text, pictures and PDFs to Claude | ✅ |
| Keep uploaded files with the render, 20 MB a file, 5,000 files, 1 GB | ✅ `openrender.files`: each person's own or shared, with small pictures, after one yes; they stay in the render's folder, and Details › Storage lists, saves and deletes them. Search finds the render, not what is in its files. Not on dashboards, not on the hosted site |
| Use MCP servers, each server and tool after a yes | 🟡 servers on this computer that the person lists in a file; no page to add one, no servers on the web, none of claude.ai's connectors |
| Permission the first time, remembered for that render, taken back in Details | ✅ ours ends when somebody else changes the code; Claude documents that only for installed apps |
| Duplicating a render's saved data and files | ✅ what is shared comes along, what is personal never (Claude copies what the person could see) |
| Agents read, load and clear what a render saved, its data and its files | ✅ MCP tools and the CLI; a write over what the person changed since is refused, and what an agent clears or deletes comes back with one undo for 30 days |
| On dashboards | 🟡 Claude only, next to their own saved rows |

## Agents

| Feature | Status |
| --- | --- |
| Every change an agent makes shows up on the open page at once | ✅ |
| MCP connector: artifacts, files, boards, notes and pages as tools | ✅ |
| Claude Code plugin with skills | ✅ |
| A command line for scripts (`openrender`) | ✅ |
| Export and import by an agent | ✅ `export_artifact` and `import_file` (PowerPoint, Word, Markdown, plain text, Excel, CSV, TSV, a design's .zip, a Figma tokens .json), or `openrender export` and `import` |
| Comments and chat that reach the agent | 🟡 the agent reads them when you ask (list_comments), then replies, resolves or opens it again, and puts its own question on the spot (`add_comment`); nothing sends them to it yet |
| Everything a person can do | ✅ by tool, and with `openrender tool` from a shell, as the same change with the same Undo, save a few small things: fit a sheet's row to its text, one cell's history, one chart or one element as a picture, tidying a whiteboard, renaming a design system's file. Yours alone, on purpose: what a render may ask Claude or a server for, deleting for good, accepting a suggestion, saving or discarding a draft you see, the values you turned a tweak to |
