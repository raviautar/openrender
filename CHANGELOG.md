# Changelog

## Unreleased

- Slides: what you type right after double-clicking a slide's words goes into those words. Typed quickly, End used to jump to the last slide, and Return and a letter could open another slide's title and replace it.
- A dashboard made from a sheet counts every sale once when totals stand above the rows they add up (a grand total on top, a subtotal heading each region) and when a blank row parts the regions: it used to count such totals again, or only the first region.
- Animations: a new kind of render for short pieces made from code, up to 5 minutes. Scenes with text, shapes, pictures, SVG and your own videos move by keyframes, with transitions between scenes, captions and your own sound files. The page has a stage, a timeline you can drag, fields for what is selected, editing a text where it stands, full screen, comments at a time and a place, versions and undo, and works by keyboard and screen reader as designs do. MP4, GIF and PNG are made in your own browser; one HTML file plays by itself. Agents have `get_motion`, `edit_motion`, `write_motion`, `look_at` at chosen times and a skill with three full examples. No made-up voices, no music service, and not on the hosted site yet.
- You and your agents can work in the same render at the same time without losing anything. When an agent is about to write over, empty or delete something you changed since it last looked, or that it never read, nothing is written and it is told what is there now. It can go ahead only by saying so, when you want it gone. That holds for every kind of render, from the tools and the command line alike (`--confirm`).
- Agents pay less for OpenRender in every chat: their tools are described in a sixth fewer words, and near-equal tools are one (a file of any kind comes in with `import_file`). The old names still work.
- "Undo that" takes back the agent's last step instead of everything it did in the last minute, and it is told which of its earlier steps still stand, and how to take those back too. The card's Undo still takes back the whole change.
- What you write among the generated lines of a design system's README moves up into your own part when an agent saves the system, instead of vanishing.
- A render can keep files: photos, PDFs or CSVs people pick or drop in it, for themselves or for everyone who opens it, up to 20 MB each and 1 GB in all. It asks you once. They stay in the render's folder on your computer, and Details, Storage lists them, with Download and Delete. What an agent clears or deletes of a render's files or saved data comes back with one undo, for 30 days.
- A full disk damages nothing: what is refused is not in, a version is put back whole or not at all, a failed import or copy leaves nothing behind, and the server stays up. Everything goes through when there is room again.
- `openrender room` says what takes the room on the disk. `--free cards`, `--free trash` or `--free pictures` gives back what no render, version or comment uses. What a killed server left, and card pictures nobody looked at for a month, are cleared by themselves.
- A page whose connection died while the computer slept notices within seconds and reads what it missed. When the disk with the renders is pulled out, that is what it says, and it goes on when the disk is back.
- Two servers that start at the same moment on one folder: only one gets it. A whiteboard file with another version number keeps its items.
- A server that is up for months holds only the sheets used last in memory.
- What you send looks right to who gets it. The picture that goes with a shared link shows no comments or suggestions. A dashboard's PDF has all of it, with no row or line cut at a page's end, and one saved as a page takes only the sources it uses. Shadows and soft colours are no grey blocks in Preview, Mail and on an iPhone.
- Docs as files: Hebrew and Arabic stand from the right, highlights have their own colour, a wide table fits the page, Word gets every picture, and no link names this computer.
- A CSV with a title above its rows comes in with its columns right. When an agent brings one in, it is told which cells stayed text in a column of numbers, and how to bring in a file that writes its dates and amounts another country's way.
- Sheets as files: a CSV keeps every digit and opens in Excel with its € signs, codes like 0031 come in as they are, a table's filter goes to Excel and back, and what is hidden in the file is said. Designs and whiteboards: pictures have even margins, a design's PDF is twice as sharp, and a small picture no longer takes a minute and a half to fail.
- Nothing typed is lost in more places: a title, a folder's or a tab's name typed while the server is away is kept and saved later; words on a slide somebody just deleted go on a new slide; letters you are still composing in a doc stay when a comment or a save comes in; a render whose record was left blank by a power cut opens again.
- Docs: dictated words and a spell checker's word go in over a selection across paragraphs, an accepted suggestion keeps bold, italic and links, a comment whose words are deleted says so and comes back with Undo, and a deleted tab doesn't come back by itself. While suggesting, adding, naming and deleting tabs wait for Editing.
- Docs: the version list says what each version changed. There is one Outline button, and Escape closes its list. A screen reader hears headings and list items as such.
- A doc's Markdown export is plain Markdown: dates and choices as words, no settings in braces, and one title at the top when there are several tabs. What the file leaves out is said when you download it.
- A doc in full screen keeps its Outline button, so you can still change tabs there.
- Dashboards: numbers are checked harder. A source that was cut says so in Sources, in the check and at the download; the check knows the unit in a column's name and headers of two lines; Sources shows the figure the page shows now; "Data as of" is when the rows were loaded. A semicolon file with a comma in a heading splits right, and long ids in JSON keep their digits.
- A sheet turned into a dashboard leaves total and subtotal rows out of its sums, also when rows are added or deleted later. Ids, rates, prices and amounts in different currencies are not added up, the latest month is the latest whichever way the sheet is sorted, and each row keeps its own sign. Hidden columns stay off the page. It finds its table again when rows or columns are put in around it, and says so when it can't, or when a column's name changed. A number that stands loose in the sheet is found by the words beside or above it, and isn't shown when those are gone or stand in two places. A dashboard you made before says so, and makes its numbers again with one press; it never changes by itself, and Undo brings the page back.
- A dashboard turned into a doc or slides keeps every figure under its own name, also with merged cells and two rows of headings. Arrows, raised numbers and what a filter is set to come along in words.
- Charts in docs, sheets and slides: axis labels say the number they stand at, stacked areas stack, a lone point shows, and dates in a doc's scatter chart stand where they belong. A doc's chart reads decimal commas where a number in the column proves them. PowerPoint and Excel charts keep their currency and percent, a waterfall floats, and a chart that can't show something says so.
- Docs by keyboard and screen reader: a chart, a diagram and a picture say what they are when you get to them, and a chart has its numbers as a plain table (Return, or in the exported page). Table cells say their column and row. Tabs and headings are lists you walk with the arrows, F2 renames a tab, F6 goes round the page, F4 does the last row or column change again, and Option+Shift+Cmd+M hides the comments. Coloured words can be read in light and dark, and the page stays usable at 400% zoom.
- A doc's HTML export has its headings in order, footnotes that lead back, and the numbers under every chart.
- Sheets: undo gives a range back the rows it had, also when two people deleted parts of it, and never reads another tab that took a deleted one's name. The first edit in a copied or older sheet keeps how it was as its first version. Rows frozen stay frozen when someone puts rows in above.
- Sheets: `25:30` is a length of time, `(500)` is a negative amount, `$9,200` shows no cents, a text like `2,5` counts as two and a half in a Dutch, German or French sheet, fractions show as fractions, and months in a pivot table are in the year's order. A filter leaves a table's Total row alone.
- Sheets: tables go out to Excel as tables and come back. A CSV can have up to 500,000 cells. A screen reader hears the cell you are on and what it shows.
- Designs: rectangles and ellipses take a label, any fill and a border colour. A table you drag is as wide as the drag, and a click with the artboard tool makes the size you used last. A bar over a selection stays clear of Chat and the side panel. Resolve can be undone.
- Designs and whiteboards: one click beside the words you type ends the typing. A whiteboard's card on the home page shows its connectors, stickers, tables and videos.
- Slides: changing the slide size and back moves nothing. A show of slides nobody wrote on says why it was blank.
- Chat says when a message waits for your agent, and its button has a mark when an answer came while it was closed.
- New, Duplicate and a design system from code: done again after a lost answer, they don't make a second one; a file that can't be read for a moment doesn't count as deleted; a sync you took back stays taken back.
- For agents: a write to cells whose rows or columns moved since they were read is refused before anything is written (`base` on `set_cells`, `format_cells` and `edit_sheet`); shapes on a design take `text` and `size`.
- An agent brings an Excel, CSV or TSV file from this computer into a sheet (`import_sheet`, or `openrender import`): a new sheet, or new tabs in one you have, never over a tab that holds something. What an Excel file held that didn't come in (comments, pictures, data bars, protection) is now said, to the agent and on the page.
- An agent sees which cells of a sheet you protected, and can't change them or take the protection off unless you asked for it. Taking protection off a part of a protected range works.
- An agent's sort keeps the header row on top, and an agent can copy what formulas show without the formulas and export the tab it means as CSV (`export --sheet`).
- Agents put a comment on the board, slide, words, cell, item or line it is about (`add_comment`), change or take back their own, and open a resolved one again. A comment an agent deleted can come back for 30 days, and one that others answered stays.
- Agents see what is in the trash and bring it back (`restore_artifact`). Deleting for good stays yours.
- Agents save a dashboard as one page, a PDF or a source's CSV, and code as its own file, an SVG or a PNG.
- Agents start a draft of a dashboard in another form or from an earlier version, and look at it and run it before you do. You save it or discard it. They can also try a source before writing it, and read an earlier version.
- "Undo your last change" right after an agent wrote a draft or a suggestion, or set a design system, no longer takes back the change before it: it says how that last write is taken back.
- What an agent clears of a render's saved data can come back for 30 days.
- In docs, agents answer a suggestion, change or take back their own, rename or delete a tab, and read an older version with what it changed. On whiteboards they copy items and pages, set the timer, add and remove rows and columns, and what they move onto a section joins it.
- OpenRender on a phone has one bar at the top instead of two, with Undo and Redo first under ⋯. Comments, the chat and a cell being typed in stay above the keyboard, the comment card is whole, and a comment picked in the list shows its place. Scrolling a sheet leaves your selection and doesn't drag a chart, a tap low on a scrolled sheet picks the cell again, and a double-tap on a sticky opens it and stays open.
- Agents see their own work: `look_at` (`openrender look <id>`) gives a picture of a board, a slide, a sheet with its charts, a dashboard, a doc, a design system or a code render, and names words that are cut off or on top of each other and links that lead nowhere. A dashboard or a web page nobody has open is run by OpenRender itself, so an agent knows whether it works.
- Agents change a part of a file instead of the whole (`edit_file`), undo only their last write or only one board, sticky, item or slide of a change, and see everything they did in the last day. They are told when you typed in between, and when another agent is at the same comments.
- An agent's mistakes get an answer it can act on: an argument under another name is taken as meant or refused before anything happens, words for a slide never get lost, and a text that isn't there comes with the nearest that is. A picture, a font or a data file goes in by its path.
- Agents change many boards, notes or slides in one go, with one undo (`design_ops`, `deck_ops`): line things up, group them, bring them to the front, name and remove sections, give an empty slide another layout. They copy a board, a page or a slide as it is, also from another design or deck with its pictures (`copy_of`), choose the picture on a card, save several boards as one .zip or one tab of a doc, and link to a slide, a tab or an item. What you locked stays as it is until you ask for it to change, also when an agent writes the design's file itself.
- An agent that names a board, a page or a slide that isn't there is told which are, instead of handing you a link that leads nowhere. Undo after a design system was set says how the one before comes back.
- The tools take a quarter fewer words in every chat while there are more of them, and all the skills were rewritten after watching agents use them.
- Sheets: charts from rows, loan and payment functions (PMT, IPMT, PPMT), drop-downs and colour rules in and out of Excel, and an agent is told which cells show an error after its change. Money, percent and dates keep their look through formulas.
- Docs as PDF: headings and table heads stay with what follows, a forced page break, closed toggles are printed, a tall diagram keeps to part of a page, and a wide table's edge shows. Links to headings work in Word.
- A dashboard turned into slides is a deck you can show. A whiteboard turned into a doc says who owns what.
- A design system's page colour is found by what it is for, when its name says nothing, and its contrast counts a see-through ground.
- For agents in code: `check_code` watches a render for 3 seconds (`wait` for longer), so an error just after it loaded counts, and says why when it couldn't run it. `look_at` shows a tall render in parts. In OpenRender's own browser `window.storage` answers with what is saved and keeps nothing.
- Sheets know 508 functions, up from 89: LET, LAMBDA with MAP, REDUCE and BYROW, OFFSET, INDIRECT, the statistics, text, date, lookup, finance, database, logic, array and engineering families, and formulas you give a name. Each has a line of help while you type. They go out to Excel and come back as formulas. A name it doesn't know gives #NAME? and keeps what you wrote, and no formula can hang the page.
- Find and replace in a sheet: this tab, all tabs or the selection, by case, whole cells, in values or formulas, one by one or all at once, as one undo step.
- Filter and sort a sheet just for yourself or for everyone, by several columns, and save what you see as a view with a name. Edits by others and agents land in the right row meanwhile. A CSV can follow the view, and its name says so.
- A total or a chart that counts other rows than you see says so ("everyone's"), with a click to filter for everyone. A saved view that goes out as a file counts its own rows, and the sum in the bottom bar leaves out hidden rows and columns.
- A filter in an Excel file comes in as a filter, so its totals leave out the same rows as in Excel.
- A dashboard can read a sheet's table or named range by its name. It then follows when rows and columns are put in, deleted or moved.
- Group rows or columns and fold them, also from and to Excel, and drag rows and columns by their headers: formulas, merges, charts, tables, rules, comments and frozen rows go along.
- Fill a range from a web address or a file (CSV, TSV or JSON), with a button to refresh it and when that was last done. It asks before it writes over anything else. Private addresses are refused.
- Comments on a cell now stay with it when rows or columns are added, deleted, moved or sorted, and come back when you undo a delete.
- Fixed in sheets: rows a filter hides are no longer deleted, cleared or formatted along with the ones around them, and what you type in a row someone else deletes is told instead of landing in the next row.
- For agents in sheets: `sheet_functions`, `fill_from_source`, `get_sheet` with a view, and ops for all of the above; `openrender sheet-fill`, `sheet-refresh`, `sheet-functions` and `sheet --view`.
- Turn into loses less. A whiteboard's tables, page cards and videos that have arrows to them come along, and votes on text, tables and pictures are told. Slides into a design keep their speaker notes, as a sticky under each board, and a skipped slide says so. Slides into a doc keep the lines of code. A doc's footnotes are whole in the notes, a chart inside a toggle is drawn, and a picture inside a line is named. A dashboard made from a sheet goes on working when its tab is renamed.
- Undo of an agent's change in a doc: a tab you added meanwhile raises no question, and Put back works after you made a new tab. In code you have made another language since, the agent's line goes back where the code is now. Tweaks go back on an open design too, also when an older version is restored.
- A copy of a dashboard no longer carries what each reader saved for themselves, and search shows nobody's. A copy keeps its cover and starts no timer. Search reads web pages with big pictures in them.
- What a render saved has no versions, so an agent or the command line can no longer write over it when it changed since they read it: `storage-set` takes `--base`, `--force` and `--empty`.
- Undo also takes back what an agent set on a doc: its fonts, its width, a tab's name. An agent that undoes something is told what it took back, and undoing a change of kind of a code render asks about the kind.
- An agent or the command line no longer replaces a dashboard's page or dataset, or a design system's logo or font, that it hasn't read: `dash-write` and `ds-upload` take a base or `--force`. Nor does it remove an artboard or a slide you changed since it read it.
- A link to a resolved comment in a doc, from search too, opens the Resolved list on it with its words selected.
- An older version of a doc shows its pictures as they were, for 30 days after one was replaced, and restoring it brings them back.
- A comment's pin stays where its artboard, note or item last was when an undo or an older version takes that away.
- A copy of a design system synced from code no longer says it is synced: the next sync goes to the original. A design system's file written by its path is a version, and tokens.css follows.
- An agent that writes at the very moment OpenRender restarts waits for it, instead of being told the change may or may not be made.
- A copy, an imported file and a render turned into another can go back to how they were made, also when you edit right away.
- A PowerPoint deck turned into a doc or a design keeps the words where a picture or chart couldn't be drawn, with the chart's numbers as a table in the doc, and a table with merged cells keeps every value under its own heading.
- Undo of a design system's first sync from code takes it back whole, so syncing again fills it.
- Full screen for designs, whiteboards, docs, sheets, dashboards and design systems: a button in the page bar, ⇧⌘F, or the ... menu. The bars go, the tools stay. Escape brings you back to where you were. On an iPhone it fills the window. Code renders take the same key.
- A dashboard can load its sources again by itself: every minute, 5, 15 or 30 minutes, hour or day, from the arrow beside "Updated" or Refresh in the ... menu. It says when it last did, rests while the page is hidden, and waits while you are editing. Agents set it in `dash/settings`.
- Renders one agent session made are shown together: an arrow beside the title goes to the others, and on the home page a small mark and "Made together" in a render's menu list them. Only where the agent's tools say which session it is; nothing is guessed.
- Open a Markdown file as a doc: from New, ⌘K, by dropping it on the home page, with `import_doc` or `openrender import <file.md>`. Its first heading is the title and the text stays as it was written. Pictures that lie beside the file are named.
- Install a render as an app: "Install as an app" under Details in the ... menu gives it a window, a name and an icon of its own, opening on that render. Chrome and Edge ask at once; in Safari and on a phone it says where the command is. It gets no notifications and no access to your computer, and nothing runs while it is closed. An open page says plainly when OpenRender has stopped, and goes on by itself when it is back.
- Comment on an area of a slide: with the comment tool on, drag over it, or hold a finger and drag. An agent gets the rectangle and what is in it, as on designs and whiteboards.
- Votes on a whiteboard are counted: a small total on each item with two or more stickers, and ··· Votes lists everything voted on, the most votes first. A thumbs down or a cross counts against. get_whiteboard gives an agent the same list.
- What a link to a render says about it leaves out skipped slides, stickies on a design, a dashboard's saved rows and code.
- A design's HTML export no longer says a web font is missing when it is inside. Agents can export a doc as plain text.
- Docs have charts and diagrams. `/chart` gives a chart with a small table you edit in place: bar, column, stacked, line, area, pie or scatter, a title and a caption. `/diagram` and `/timeline` are Mermaid, with the code a click away and a plain message when it has a mistake. Both resize, take comments and suggestions, copy between docs, follow dark mode, and go out as pictures with alt text in Word and PDF, inline in HTML, and as a fenced block in Markdown that comes back as the same block. An older OpenRender shows them as code and keeps them.
- In a doc `@` puts in a date, a person from the comments, a tab or another render, and `:` an emoji from a small list. Neither gets in the way of an email address, a time or a smiley.
- Docs go out as plain text too. Word files now hold the doc's own pictures.
- A doc's page can be wide, for tables, charts and diagrams. The setting stays with the doc, also in print and PDF.
- Docs keys: headings 1 to 6, ⌥⌘↵ folds a section, F6 goes to the toolbar and back, and ⌘/ opens a list of shortcuts that is true for docs, also while you type.
- For agents in docs: the new blocks work in `write_doc`, `edit_doc` and `suggest_doc`, and a write says when a chart has no numbers or a diagram a mistake; `set_doc_page`, `export_doc`, `openrender doc-export` and `doc-page`.
- Turn a render into another kind, from the ⋯ menu: a doc into slides, a whiteboard into a doc or slides, a sheet into a dashboard that keeps reading the sheet, a dashboard into a doc or slides, and slides into a doc or a design as before. It works offline and leaves the original as it is. The new one says what it's based on, and what had no place in it is in the notes or listed at the end. A doc's charts and diagrams are drawn on its slides, and a plain flow on a whiteboard becomes a diagram you can edit in the doc.
- "Ask the agent to do it", in the same menu, puts the request in the chat for you to change and send.
- Comment on an area of a whiteboard or a design: with the comment tool on, drag over it (on a phone, hold and then drag). The thread shows the area's outline, moves with the item or artboard it sits on, and tells an agent what is inside.
- For agents: `turn_into`, the same as `openrender turn-into`, and areas in `list_comments`.
- Fixed: a whiteboard's picture on its card could come out empty.
- Import a PowerPoint file as a deck: from New, ⌘K, by dropping it on the home page or a deck, with `import_deck` or `openrender import <file.pptx>`. Slides come in at their own size with text and its styles, bullets, pictures with their crop, shapes, groups, tables, charts drawn from their numbers, backgrounds, theme colours and fonts, notes, sections, hidden slides, links and transitions, all ordinary things to edit. What can't be read is a marked place on its slide and a line in a short report. Nothing in the file runs and nothing it points to is fetched.
- A deck exported as PowerPoint and imported again looks the same: exports now keep links, sections, dashed lines and arrowheads, freeform shapes, and a shape with its words as one thing.
- Start a design or a deck on a design system: "With a design system…" in New and ⌘K. Or make one the default for every new design and deck, yours and your agent's, from the system's own menu. The top bar says which one a render uses, with a link. For agents: `design_system` in `create_artifact`, `set_default_design_system`, `openrender new --system` and `ds-default`.
- Bring a design system in from your code with one command, `openrender ds-sync <folder>` or `sync_design_system`: tokens in CSS, SCSS, Tailwind or JSON, fonts, components and logos. Run it again when the code changed. The design system says where it is synced from. What you edited by hand stays, and where the code changed the same thing it asks first. The folder is only read: nothing in it runs.
- A link to a render shows what it is: its title, its first words and a picture, and the browser tab has the icon of its kind. Only for whoever may open it.
- Copying a laptop's renders to the hosted site (`site/scripts/import-local.mjs`) now only looks unless it is told `--copy`. It names what stays behind and why, goes on past a render that doesn't fit, leaves alone what was changed on the site since the last run, goes on where it stopped, and ends by setting the site against the laptop.
- The hosted site does more of this. Start a design or a deck on a design system, or set a default for new ones. Bring in a PowerPoint file or a design's .zip from Your renders too, up to 4 MB. Turn one kind into another, but for a dashboard, which says why not. A doc's diagrams are in its Word and HTML files and on its slides, drawn in your own browser; one that couldn't be drawn says so in the file. The browser tab has the render's title and the icon of its kind.
- The hosted site: an open deck no longer loads every slide anew every few seconds, and Undo of an agent's change shows at once.
- The hosted site: an import or a Turn into asked for again because no answer came is there once, as on your computer. A picture still being saved while its render is deleted for good goes with it.
- A doc exported without Chrome says under a diagram's code that it isn't drawn there, and the export tells you which.
- Links on a slide work while presenting: to another slide, or out to the web in a tab of its own.
- New kind of render: Code. A web page, a React component, an SVG, a Mermaid diagram or a code file in 67 languages, with Preview and Code side by side in one toggle. The editor saves as you type, colours the code, and puts your change and an agent's together when you both edit. Copy, download with the right name, reload, full screen; SVGs and diagrams zoom and download as SVG or PNG.
- React components run offline with the libraries people use in Claude's (Tailwind classes, shadcn/ui, lucide-react, recharts, d3, three, mathjs and more), compiled on your computer.
- An error in a render shows in a panel with its line, and "Ask the agent to fix it" puts it in the chat for you to send.
- Every change to a code render is a version. An older one has a Changes view: what it changed, or how it differs from now.
- The code in a render can't reach OpenRender, your other renders or the page around it, and can't ask other servers for anything. In Chrome and Edge that holds for every kind of connection. Opening a link or saving a file for it asks you first.
- For agents: `create_code`, `get_code`, `write_code`, `edit_code`, `check_code` and `diff_code`, the same from the command line, and a code skill. A write made from an old copy is refused, so it can't replace your edit.
- Renders can do more from their own code, under the names Claude Artifacts uses: ask Claude (`window.claude.complete`, with streaming, answers in a schema, pictures and PDFs), keep data between visits (`window.storage`, personal and shared), take files you pick, and use MCP tools on your computer. You're asked the first time, per render, and asked again if somebody else changes its code. Details has What this render may do, and Storage shows and clears what it saved. Claude runs through Claude Code on your computer, with no tools and no files, on your own usage.
- Dashboards can ask Claude too. For agents: `get_render_storage`, `set_render_storage`, `clear_render_storage`, the same in the CLI (`openrender storage`), and the render-runtime skill.
- See your agent at work, on every type: the top bar says who is writing and where, and what it just changed is outlined for a moment. The sign goes seconds after the last write, also when the agent stops halfway.
- Take back just what the agent did. When it's done a card says "Claude changed this", with Undo and See what changed. Undo takes back that change alone and keeps everything you or anyone else did since, in the same doc, sheet, design or deck too. Where someone edited the same words or cells after it, you're asked what to keep. An undo is a version of its own and can be put back. The list of changes is in the title's menu.
- Agents can do the same: `list_changes` and `undo_change`, `openrender changes <id>` and `openrender undo <id>`. Over HTTP: `/api/artifacts/<id>/agent`.
- A doc can be laid out first: `[[pending: what goes here]]` shows as a quiet dashed box and is filled one at a time (`edit_doc` with `fill`). Placeholders never end up in an export, and you can take one away.
- Safer on your machine: other websites open in your browser can no longer read, change or delete your renders through the local server, and a name pointed at your computer gets no answer. If you reach OpenRender under a name of your own, set `OPENRENDER_PUBLIC_URL` or list it in `OPENRENDER_ALLOWED_HOSTS`.
- `OPENRENDER_ACCESS_TOKEN` (off by default) asks everyone for a token, for a server a proxy puts within others' reach.
- A render's HTML or SVG opened on its own runs in a sandbox, apart from the app. Links that lead out of a render's folder are not followed.
- Dashboard sources refuse private addresses however they are written, and a source's headers don't follow a redirect to another site. Testing a changed source that reads from somewhere new asks you to save it first.
- Search on the home page looks inside your renders: the words in docs, sheets, slides, boards, stickies, dashboards, design systems, comments and chat. Each find shows the words around it with the match marked, and opens the render at that spot.
- One filter and sort panel on the home page: several types at once, pinned, changed today, in 7 or in 30 days, sorted by last used, last opened, last edited or name. It remembers your choice. On a phone it's one button beside the search.
- Folders and an archive for your renders, on your own machine. Drag a card onto a folder, or use its menu. Deleting a folder never deletes the renders in it.
- ⌘K (Ctrl+K) opens a palette from home and from inside a render: jump to a render, search, or make a new one. In a doc ⌘K is still Link, so there it's ⇧⌘K.
- A duplicate says what it's based on, with a link while the original is still there.
- For agents: `search_artifacts`, `list_folders`, `edit_folder`, `organize_artifact`, and `openrender search`, `folders`, `folder`, `move`, `archive` and `unarchive`.
- The hosted site's renders page: search shows the words it found, several types at once, pinned, changed within, last opened, grid or list at any width, and a full menu on each card.
- An agent can't write over what you typed while it was working. Every tool that replaces something whole (a doc's tab, a file, a board, a slide, its notes, a deck's theme, a design system's files) says what it last read, and is refused when that changed since, also after the agent reconnected. Older agents keep working; what they write over stays in the version history. Over HTTP it's `base` (see lib/base.mjs), in the shell `--base`.
- Comments, suggestions and the timer can't be written or deleted as files any more (that lost every comment for good), and a canvas, deck or sheet file is only taken when it is one. A file replaced or deleted by its path is kept for 30 days: `openrender kept <id>` lists them and puts one back.
- A change to a design, a deck or a design system lands whole or not at all, and is on the disk before it counts as saved.
- `openrender doc-write` and `put` no longer write an empty file when nothing came in on stdin, and say so when a word could be a tab or a file.
- Docs, Undo: ⌘Z takes back only your own change. It used to put the whole doc back as it was, so it wiped what an agent or another tab had written since. Each tab has its own Undo.
- Docs save themselves again after a failed save, and words you typed offline or just before closing are there when you open the doc again. When you and an agent change the same paragraph, both stay.
- Docs, two of you in one paragraph: joining or splitting it while someone else edits it no longer doubles its words. Two windows on one doc each keep their own unsaved words, and words written in a tab someone deleted come back in a new tab.
- Suggestions, the doc's title, comments and replies that couldn't be saved stay in your browser and go out later, once. A suggestion the server refuses says so on its card, with Try again. Pausing in the middle of a suggestion no longer starts a second one.
- Suggesting covers all of the doc's text: every command that changes it goes in as a suggestion or says it can't, and suggestions next to each other can be accepted in any order.
- Markdown from elsewhere keeps its shape in a doc: pictures in the middle of a line, nested lists, code and tables in quotes, front matter, HTML and reference links come back as they were.
- Dashboards: Save on a draft keeps what was written to the dashboard meanwhile and asks when both changed; a replaced draft can be brought back.
- Designs export more: the whole design as one PDF (a page of the PDF per page of the design), and several selected boards at once as a .zip of PNGs. PNGs stay at 2x when they fit.
- Designs, smaller things: toasts sit above the bottom tool bar instead of over its tools; the zoom menu's names and keys match the shortcuts (⌘+, ⌘−, Fit artboards ⇧1) and it has Zoom to selection; Move to page has New page; deleting the page you're on opens the one that took its place, not the first; Play on canvas shows only for boards that do something when clicked; Resolve all asks first when there's more than one comment.
- Version history on a design says what changed in each version, under who made it: "2 boards moved · 1 note added, on Home", "page \"Power test\" added", "1 board edited".
- Properties > Board: size and position are fields you can type in (W, H, X, Y), and Size has the common screens a pick away: phone 390 × 844, small phone, tablet, laptop, desktop and wide.
- Previewing an earlier version shows one page bar, the version's own, instead of the live page's stacked above it. When the page you were on wasn't in that version yet, it says so instead of quietly showing the first page.
- Opening a comment on another page of a design (from All comments or a pin) moves the address to that page, so a reload or a copied link lands there. A #comment- link keeps its own address.
- Pasting a board, or moving one to another page, puts it in free space instead of on top of what's there, and the view follows a paste that lands out of sight. Paste from the canvas's right-click menu pastes where you clicked. A right-click on a board's name opens the board's menu again (it opened the canvas menu).
- Find (⌘F) on a design finds boards by their names too, selects the board and shows it. The find bar no longer jumps sideways as its count changes.
- Zoomed out on a design, a board's expand, download and reload icons no longer cover the titles above it or squeeze its name to "...": a board too narrow for both shows its name alone, and one too small for a readable name shows none, so the page's titles read clearly.
- Arrows and lines on a design stick. Draw one from a note or a board to another and its ends hold on: move or resize either and the arrow follows, undo included. Dragging an end onto something else sticks it there; moving an arrow on its own lets go. Copies stick to the copies. Agents can make sticky arrows too: `add_note` takes `from` and `to` ("n:<note id>" or "b:<board file>"), and an agent moving a note carries its arrows.
- Right-drag pans a design on a Mac in the cases it didn't: a Ctrl+drag (the Mac's right-click) pans instead of drawing a selection box and popping the menu, a two-finger press on a trackpad that scrolls no longer opens the menu when you let go, and a right-drag that starts inside a board you're editing or playing pans the design too. A still right-click or Ctrl+click opens the menu as before.
- Send to agent is gone. Comments and chat no longer get queued, sent or marked "waiting for the agent": you write them, and your agent reads them when you ask it to. The Queue for agent box, the Send buttons, the Sent filter and the "Agent listening" chip in Chat are all gone.
- For agents: `wait_for_comments`, `openrender wait`, `/api/comments/wait`, `/api/agents` and the send routes are removed. `list_comments` (and `openrender comments`) is how you read them: `open` lists comments not resolved and chat messages you haven't answered, and each thread's status is `open` (the person spoke last), `answered` (you did) or `resolved`. An agent may resolve any thread once its change is made.
- Threads saved before this keep their old `queued` and `sentAt` fields; nothing reads them.
- Designs, Undo and Redo: ⌘Z takes back only your own change. What an agent or another tab did meanwhile to the same note, board, page or order stays, and so does yours when part of what you move was deleted.
- Designs keep your edits while the server is away (a restart, no connection) and save them when it's back; they used to be dropped with "Not saved". A sticky still being typed is saved when the page closes.
- Deleting a comment thread or a reply in a design asks first. Editing a comment isn't interrupted when someone replies, and words typed while a reply is being sent stay in the box. The pins of a board that was moved and then deleted stay where it last was.
- Designs on a phone: hold a finger on a note, a shape or the empty design for its menu, also on an iPhone. No field zooms the page in. The page list, menus, panels, dialogs and messages stay above the keyboard and Safari's bar, and a turned phone keeps the same spot in the middle.
- Ctrl (⌘) and a mouse wheel zooms a quarter per notch in designs, whiteboards and slides; it jumped 2.7 times. A trackpad's pinch is as it was.
- The Enter that ends a Japanese, Chinese or Korean word no longer saves a name, a value or a comment half typed.
- The hosted site on a phone: the three tabs of your renders fit, and the menu scrolls when the phone is held sideways and closes on a tap.
- A design goes out as one HTML file: an artboard, a page or the whole design. Links between artboards work, pictures and fonts are inside, and it opens from disk with no network. What couldn't come along is listed in the dialog and in the file.
- A design's source comes out as a .zip, and Import a design (home, New or ⌘K) makes the same design from it. A folder of .dc.html artboards zipped by hand works too.
- An artboard or a picture pasted from another design keeps its picture on the hosted site, also in an export, and in an earlier version of the design everywhere.
- A .zip or an Excel file that would unpack to far more than its size is refused before it is unpacked, and says why. An import holds at most 5,000 files and 300 MB (500 files and 40 MB on the hosted site), a workbook about 3 million cells (500,000 there). One that fails leaves nothing behind, not in the trash either.
- Importing a design with thousands of pictures takes a second or two instead of half a minute, and an Excel formula said to fill a whole sheet no longer holds everything up.
- Designs export to PowerPoint: a slide per artboard, text you can edit, notes kept. What PowerPoint can't draw goes in as a picture. Slides gained by it too: gradients, shadows, right-to-left text and pictures stored once.
- Pictures go into a design: drop them, paste them or pick them, beside the artboards or into one. Works on a phone, with its photo library. ⌘Z takes them out.
- When a script in an artboard, a slide or a dashboard breaks, a small panel on it shows the message, with Ask the agent to fix it, which puts the details in the chat for you to send.
- A page saved as a PNG could have empty artboards in it, most often on a big page. It waits for all of them now.
- For agents: `export_artifact` and `import_design`, pictures as notes on a design, and `openrender export` and `openrender import`.
- Dashboards keep what you do to them: words typed with the pencil wait while you're offline or signed out, Undo never goes over an agent's change, and on the hosted site an open dashboard no longer redraws under your typing every few seconds.
- Dashboard numbers: the check reads figures as people write them (€, 1.2M, 12,5, 45%) and says a wrong or empty one; old figures are marked while a filter loads; a top 5 no longer starts with blanks; dividing by a filter in SQLite keeps its decimals; CSV files from Excel on Windows keep their letters, and one cut at 50,000 rows says so.
- A downloaded dashboard holds its brand font and says which filter values it was saved with.
- Sheets: a pasted CSV with Excel's sep= line or blank lines above it lands in the right columns, and a number format like `#,##0 USD` is a number and not a date.
- Dashboards and design systems: a comment you're writing is still there after Escape or a reload, one request that never gets an answer no longer holds up your next edits, Edit file asks before it drops what you typed, and a row saved from a page isn't made twice when the connection drops.
- Design systems: edits go on top of what an agent wrote meanwhile and are sent again when a save fails; a slip in tokens.json never empties it; uploaded fonts load at their own weight, and colours and font names come out in a form a browser reads. A dashboard, deck or copy made with one keeps its look.
- The version history of dashboards, design systems, docs and sheets has one version a minute however steadily you write, so what was written over is still there. A full history thins out the older ones instead of forgetting how it began after a day's work.
- The hosted site: a board shows its uploads, its fonts and its design system's look. A render that loads badly, is deleted and brought back, or is saved by two people at once keeps all of it, and one you edit for hours goes on saving. When the site can't reach its storage it says so within seconds and keeps you signed in. A picture that stops halfway down no longer fails the whole page, an old version never loses its files to a bad connection or comes back as half of itself, a busy moment at sign-in signs nobody out, and while its storage is down the page keeps your edits and sends them when it is back, however long that takes.
- Agents on the hosted site sign with the name you gave their token, so you can tell two of them apart in a render's history and take back one's change without the other's. They are told how to get a file out, and are no longer offered what needs your own computer.
- Renders made before versions were kept get one: right before their first change, what they were is put in Version history as "Earlier edits", so it can be brought back. Their first change used to write over the only copy.
- Slides written with speaker notes in an `<aside>`, before those were notes, show the words in their notes. They would have shown nowhere.
- For agents: when the server restarts, the MCP server waits for it to come back instead of starting one of its own on its port.
- Designs, slides and whiteboards work by keyboard alone. F6 and Shift+F6 go round the parts of the page and back to where you were. On the stage Tab goes to the next artboard, object or item in reading order, Return goes in, Escape or Shift+Return comes out a level, the arrows move, Option+arrow changes the order and Shift+F10 opens the menu. Where the browser keeps F6 for itself, ⌘F6 does the same.
- A screen reader hears what is selected, what kind of thing it is, where it is and how big, and after a move, an undo or someone else's change only what is different. Layers are a tree, the panel's tabs and fields have names, and menus and dialogs give the focus back.
- The list of shortcuts is true for each type: the list and the keys come from one table, and a test presses every key of every list. Keys that did something without being listed are listed now, and turning single keys off also holds on whiteboards and dashboards.
- Fixed on a Mac: Ctrl and a letter typed over a selected text in an artboard.
- Easier to read: small grey words and the ring around what has the focus have enough contrast in light and dark, dialogs and menus fit a page zoomed to 200%, and nothing slides or zooms for someone who asked their computer for less motion.
- Home by keyboard: a link past the sidebar, Shift+F10 on a card or a folder, and a count spoken after a search or a filter.

## 0.16.0, 16 December 2026

- Open Artifacts is now OpenRender. The repo is github.com/raviautar/openrender; the old address forwards there.
- The plugin is `openrender@openrender`. To move over: `/plugin uninstall open-artifacts@open-artifacts`, then `/plugin marketplace add raviautar/openrender` and `/plugin install openrender@openrender`. Your artifacts stay where they were: an installed plugin keeps using `~/.open-artifacts/data` until `~/.openrender` exists.
- The command line is `openrender` (was `oa`), the server `openrender-server` and the MCP server `openrender-mcp`. The skill is `openrender`.
- Environment variables start with `OPENRENDER_` instead of `OA_`: `OPENRENDER_DATA`, `OPENRENDER_URL`, `OPENRENDER_PUBLIC_URL`, `OPENRENDER_AGENT` and the rest.

## 0.15.0, 15 December 2026

- Designs, whiteboards and decks keep versions, like docs, sheets and dashboards. Versions on these three types are our own addition. Version history in the title menu lists them; edits less than a minute apart make one version, which names everyone who made them, you and your agent alike.
- Pick a version to see it read-only under a bar with Back to current and Restore this version. A design or a whiteboard shows its canvas, which you can pan and zoom; a deck shows its slides and notes. Restore makes a new version, so the one you had is kept too.
- A design's version is the whole project: the canvas, every board file, the tweaks and the pictures its boards use. Files that don't change between versions are stored once. Every version of the last day is kept, then one an hour for a week, then one a day; the panel says so.
- A design, whiteboard or deck made before this version starts its history at its first change.
- Turn into in a deck's title menu makes a doc or a design from the deck and opens it, leaving the deck as it was. The doc has a section per slide (skipped slides left out) with its lists, tables and pictures, and the speaker notes under each. The design has a board per slide at the deck's size, four to a row, named "Slide 1: <title>" and so on.
- Playing a design: Play ▾ lists the prototypes (the first with ⌘↩) and the static artboards. Play mode opens one board at `#play-<board>`, with ← back to the canvas, a Screens menu, full screen, Fill or Fit, reload, tweaks, comments and Share. Links between boards open the next board in play mode, and the browser's back and forward walk the screens. It replaces the full-size view.
- A board's name on the canvas now shows its buttons: download, reload, play and full window on an interactive board; expand and download on a static one.
- Title menus follow the same order on every type: when it was updated, Version history, Export, Edit and View, then Pin, Rename, Duplicate and the rest, then Delete.
- In a narrow window (a phone), the bottom toolbar stays on screen with Ask agent as its icon, the zoom control moves above it, and the page picker keeps its name. A sheet's bottom toolbar puts borders, table, chart and the cell type buttons under ···. A Visual short's controls are no longer covered by the toolbar, and the draft bar's Save looks disabled until there is a page to save.
- For agents: `list_versions` and `restore_version` take every type; `get_canvas`, `get_whiteboard` and `get_deck` say how many versions there are; the tools sign the agent's writes so versions name it. `turn_into {id, to}` turns a deck into a doc or a design, and `open_url` takes `play: true` for a board's play link. The CLI has `oa versions <id>`, `oa restore <id> <version>` and `oa turn-into <id> doc|design`.

## 0.14.0, 15 December 2026

- Pivot tables in sheets. Pick "Pivot table" from a cell's menu on a block of data: a new "Pivot table" sheet opens with the pivot and its panel. Set the data range, Rows, Columns, Values (Sum, Count, Distinct count, Average, Smallest, Largest, % of total, with a sort) and Filters (keep chosen values, or values that match a condition). Each change is one undo step. Click a pivot cell to open the panel again.
- A pivot is one `=PIVOT(...)` formula: a bold header and Total row, then a row per value, with blanks where nothing falls. It follows its data as you type. Pivot formulas written by Claude's sheets open as working pivots.
- Excel export now writes charts as Excel charts (bar, column, stacked, line, area, pie and scatter, with titles, series names, legends and our colours), and importing the file brings them back as ours. A pivot goes out as its values, with a note naming its data.
- Dashboards have formats. Properties lists Dashboard, Scrollyteller, Visual short and Visual analysis: picking one starts a draft and asks the agent in chat to rewrite the page in that format. The draft shows in place of the page with Save and Discard, and nobody else sees it until you save. Save makes one version naming everyone who wrote it.
- Remix in version history makes a draft from an earlier version.
- A Visual short plays: the title at rest, Play and Pause, chapter buttons, captions that build, space and the arrow keys, your own speed, and no motion when your system asks for less. A Scrollyteller reveals its sections as you scroll, with the figure in view beside them on a wide screen.
- Listen reads a page's marked text aloud, a paragraph at a time, when your browser has a voice for its language. It skips tables and controls, reads charts by their labels, and stops when you leave.
- For agents: `pivot.add` and `pivot.update` in `edit_sheet`, pivots in `get_sheet`; drafts in `get_dashboard`, `drafts/<id>/...` paths in `edit_dashboard`, and `showing` in `get_dashboard_report`. The sheets and data skills describe them.
- Not here yet: a Visual short's voice doesn't follow its captions, and a pivot can't have more than one value with a column field.

## 0.13.0, 15 December 2026

- Whiteboard pages can have subpages. Hover a page in the picker and press + to add one; it opens with its name selected, so you can type a new one. Subpages are indented under their page, and the chevron folds them (the fold is remembered for you).
- Every page on a design or a whiteboard has a ··· menu (or right-click the row): Rename page, Duplicate page, Copy link to page, Move up or down, Add subpage on whiteboards, and Delete page. A page moves with its subpages. Deleting a page that holds things asks first, and its subpages go with it. ⌘Z brings it back.
- Duplicating a page copies everything on it. On a design the copied boards get their own files, and links between them point at the copies.
- The page picker shows how many pages there are when there are two or more.
- Point at a page from a whiteboard: type "@" in a sticky, a text, a shape or a table cell, pick a page (type to filter, arrows and Return), and choose Mention for a chip, Link for a link, or Card for a card with a picture of the page under the item. Your last choice is remembered. A click opens the page, on a share link too. Renaming a page renames every chip, link and card; a deleted page shows "Deleted page".
- Hand off to an agent, under Export in the title menu of designs, decks, dashboards and design systems: it copies a prompt for your coding agent that says where the artifact is and how to read it. Add your own instructions first if you like.
- Details now has Activity (viewers, views and a dotted line of the last 30 days; an agent's reads don't count) and Storage (what the artifact takes on disk, by part). It also hides the header for the session, hides comment pins, and hides the bottom toolbar (⌥⌘.), which stays hidden for you until you bring it back.
- For agents: `add_page` takes `parent` on whiteboards, `move_page` moves a page or puts it under another, and `get_whiteboard` lists each page's parent and shows mentions as `@Page name (page <id>)`. Write that form, or `[Page name] (page <id>)` for a link, in `add_items` and `update_items`. A page card is the `pagecard` item, with `target` naming its page. The ops have `page.move`, and `page.add` and `page.update` take `parent`.
- Older whiteboards and designs open as they were.

## 0.12.0, 15 December 2026

- Design systems work now. Make one from + New and ask your agent to build it from your brand: a brand book, colours in each theme, type styles and fonts, spacing, corners, shadows, components with live previews, a cover and your logos and icons. It is all files, so it travels with you.
- One long page, with the sections on the left following as you scroll. The Overview shows the cover and the brand book; edit the brand book in place, with Markdown shortcuts (⌘/ lists them).
- Colors are grouped by name, one column per theme. Click a swatch for the picker: drag, type a hex, set the alpha, or link it to another colour. A text colour shows its contrast on the grounds its usage names, with a warning below 4.5:1 (3:1 for large text). Add, rename and delete colours and add a theme; an alias follows a rename.
- Typography shows each style on a sample line, with its font and size. Add a style and set its family, size, line height, weight and letter spacing; upload font files. Spacing, corner radius, shadows and any other family have their own tables.
- Components show live previews, in any of the system's themes, with their usage notes a click away. Every edit to a token reaches the previews and the cover at once.
- Assets come in sets of tiles. Drop files anywhere on the page: fonts go to Typography, a folder becomes a set, the rest goes to Assets. Preview, download, rename and delete them.
- Search finds tokens, styles, components and assets by name and usage. Files lists every file with what it is and where it shows. Comment on any row, component or section and send it to the agent. Version history keeps one version a minute, naming who edited, with Restore. Export the system as a .zip, or tokens.css alone.
- Use a system elsewhere: a design or a deck picks one in Properties, and its tokens and fonts load in every board and slide. A dashboard picks one in Properties, beside the looks, takes its colours, fonts and corners, and follows later edits to it.
- A design system made for Claude opens as it is: the same files, tokens and preview markers.
- For agents: `create_artifact {type: "design-system"}`, `get_design_system` (README first, then a summary), `read_design_system_file`, `write_design_system` (every file in one call, all or none, with every value it skipped and why), `upload_design_system_asset` and `use_design_system`. `get_canvas`, `get_deck` and `get_dashboard` name the system in use. The CLI has `oa ds`, `oa ds-write` and `oa ds-upload`. A new design-system skill describes the files, the tokens grammar, previews and how to build a system from a brand's real sources.
- Not here yet: a preview that needs a library the system doesn't carry shows without its scripts, and the page says why.

## 0.11.1, 15 December 2026

- Drag with the right mouse button to pan a design or a whiteboard. A right-click that doesn't move still opens the menu.

## 0.11.0, 15 December 2026

- Data dashboards work now. Make one from the Data tile and ask your agent for a dashboard: it adds the data and draws the page while you watch. A dashboard is a page of figures, charts and tables, with a sentence at the top that says what the data shows.
- Data comes from a file you attach (CSV, TSV or JSON), one of your sheets, a web address, a SQLite file, or rows people save from the page. A sheet's edits show up on the dashboard as you type them.
- Every number shows where it came from. Open Sources (the database button, with a count) and click a figure, a table cell or a chart: it gets a blue outline, and the panel shows its source, the value large with its field, and a preview of the rows. A worked-out number shows its formula and its result. Files can be expanded, copied, downloaded as CSV and edited in place: change a value, Test, Save, and the page follows. A web address source shows its request and its filters' rules, and keeps the earlier version when you change it, so you can go back.
- Filters run again only the sources that use them. A value a filter's rule doesn't allow never runs, and the page says why.
- The pencil marks the words you can change, and you type over them on the page, with bold, italic and undo. Numbers drawn from data stay as they are. Your edits and the agent's changes elsewhere on the page both stay.
- Properties sets the look: Harbor, Iris, Sky or a look the agent made for you, then the chart colours, the page colour, the font, the corners and the text size. Light, dark or the app's own appearance, for you alone.
- Comment on a figure, a cell or a chart: the agent gets its source, field, row and value, answers in the thread and resolves it.
- Version history shows any version on today's data, with Restore. "Updated" in the bar says when the data last loaded; click it to load again.
- Print or save as PDF, download the page as HTML with its data in it, download a source as CSV, and show a single card in another artifact with a link ending in `#card-id`. The gallery card shows the dashboard itself.
- For agents: `create_artifact {type: "data"}`, `get_dashboard`, `edit_dashboard` (every document in one batch, all or none), `upload_dashboard_file`, `query_source` (a source's rows, with filters filled in) and `get_dashboard_report` (what the open page found after the last write: passed or failed, what threw or disagrees with its data, and where). `list_versions` and `restore_version` work on dashboards too. The CLI has `oa dash`, `oa dash-write` and `oa dash-upload`, and `oa new dashboard`. A new data skill describes the format, the sources and filters, the page's scripts and marks, and how to build a dashboard people can use.
- Web address sources reach only public addresses unless you list a host in `OA_DATA_HOSTS`; SQLite sources read only from the folder in `OA_DATA_SQL_DIR`, and only read.
- Not here yet: live queries through other apps' connectors, and the scroll story, visual short and visual analysis formats.

## 0.10.0, 10 December 2026

- Sheets work now. Make one from the Sheets tile. A grid with column letters and row numbers, a formula bar with the cell's name, and tabs at the bottom. Type and press Tab or Return to move on. What you type is read as you'd mean it: "12%" is a percent, "$1,200" a currency, "1,200" keeps its thousands separator, "2026-12-10" is a date.
- Formulas start with "=". The functions that match show as you type, with their arguments; each reference gets its own colour, in the bar and as an outline on the grid. Click or drag cells to put their reference in. 88 functions, from SUM, AVERAGE and IF to COUNTIFS, SUMIFS, VLOOKUP, XLOOKUP, INDEX and MATCH, text and date functions, and FILTER, SORT, UNIQUE and SEQUENCE, which spill into the cells below. Errors show as #DIV/0!, #REF!, #N/A and the like, and a formula that leads back to itself as #CYCLE!.
- Drag the corner of a selection to fill a series (numbers, dates, weekdays, months) or copy formulas, which move with it. Insert and delete rows and columns, and every formula follows, on other tabs too. Copy, cut and paste within a sheet, between tabs, and from a web page or another spreadsheet; after a cut, formulas that pointed at the cut cells follow them. ⇧⌘V pastes values only.
- The bar at the bottom sets bold, italic, underline, colours, borders, alignment, wrap and the number format, with decimals, currency and percent a click away and your own pattern. Cell types: a checkbox, a dropdown with coloured options, a date with a picker, a person. "@" in a cell offers today's date, a dropdown or a person. Merge, freeze, resize and hide rows and columns, colour scales and rules, named ranges, protected ranges, and View ▸ Show formulas. A selection shows its sum at the bottom right, or its average, count, min or max.
- A header typed with rows under it, or a block pasted, becomes a table: a tinted header and a filter mark on each column, to show rows by value or by a condition, a search, and sorts that keep the total row at the bottom.
- Charts: bar, column, stacked, line, area, pie and scatter, drawn on the grid from the selected cells. They follow the cells as they change, leave out filtered rows, and drag to move and resize; their panel sets the type, the range and the title.
- Comment on a cell: the agent gets the tab, the cell, its value and its formula, answers in the thread and resolves it. Version history keeps one version of edits less than a minute apart, naming everyone who made them, with Restore; a cell's own history is in its menu.
- Export to Excel (every tab, with formulas, formats, merges, frozen rows and column widths) and CSV; import both, into an empty sheet or as a new tab.
- 10,000 rows of formulas scroll smoothly and an edit recalculates only what depends on it.
- In docs too, edits less than a minute apart now make one version, even when you and the agent both wrote, and the history names you both.
- For agents: `create_artifact {type: "sheet"}`, `get_sheet` (what the user sees, values worked out, with formulas and formats when asked), `set_cells`, `format_cells` and `edit_sheet` (every sheet op, all or none). The agent and the user can type in the same sheet at once and neither loses work. `list_versions` and `restore_version` work on sheets too. The CLI has `oa sheet` and `oa sheet-ops`. A new sheets skill describes the format, the functions, the ops and how to build a sheet people can use.

## 0.9.1, 10 December 2026

- On a slide, click a text and just type, or double-click to put the caret where you clicked. Fast typing keeps every letter.
- ⌘A selects everything on the slide; while you type it selects that text, and in the notes the notes.
- View ▸ Grid shows slides side by side with their notes under them, under a "Describe this section" line you can type in.
- A 4:3 deck shows 4:3 everywhere: the strip, the grid, the presenter view and the gallery card.
- Magic move leaves alone what is the same on both slides and moves only what changed.
- The style menu shows each text style in its own look.
- A comment on a shape tells the agent which shape it is, like "Ellipse".

## 0.9.0, 10 December 2026

- Slides work now. Make a deck from the Slides tile. It opens with "Nothing here yet" and four first slides to pick from: Title, Bullets, Image + caption and Blank. The slides sit in a strip on the left, the slide in the middle, speaker notes below.
- Ten layouts in our theme, with Public Sans and our colours: Title, Section, Title + body, Bullets, Two columns, Table, Quote, Image + caption, Closing and Blank. + Add slide shows them all; a slide you haven't typed on yet shows a row of layouts under it to switch to. Grey placeholders say what goes where and disappear when you present or export.
- Type straight on the slide. The toolbar adds text, a picture or a video (a file, or a link to one), a table and ten shapes; click to place, or drag to size. Select anything for the bar above it: the text style (Styles: Display, Heading 1 to 3, Lead, Eyebrow, Body, Caption; or Custom), bold, italic, colour, lists, alignment, link, lock and comment. Drag, resize and nudge, with the same editing as inside a design board.
- The strip: drag slides to reorder, and its menu (or a right-click) duplicates, copies, pastes, skips, moves, deletes a slide, copies a link to it, adds one after it and sets it as the gallery card. View ▾ has One slide and Grid; the grid groups slides into named sections and shows their notes.
- The side panel (the sliders button) sets the deck's size, 16:9 or 4:3, where whatever is placed by position moves and scales with it; the slide's transition; and the background.
- Play full screen with ⌘↵, in this window, or in a new window with a presenter view: this slide, the next, your notes, a timer and Previous, Next and End. From the beginning is ⇧⌘↵. Arrows, Space, Page Up and Down, Home, End and the number keys move; S shows the notes; Escape ends. Transitions: fade, push, and Magic move, where an element both slides have (the same id or the same words) moves and resizes into place while the rest fades.
- Comments pin to a spot on a slide. The agent gets the slide's number, its file and the element under the pin, answers in the thread and resolves it.
- Export from Share: PDF, PNG (this slide, or every slide in a zip) and PowerPoint in three kinds: with the deck's fonts, with fonts every computer has, or each slide as one picture. The first two stay editable: text boxes, shapes, pictures and tables where they sit, with speaker notes and transitions. Skipped slides are left out. It uses the server's Chrome, like the other exports.
- Keyboard shortcuts for slides are in ⌘/, among them ⌘D to duplicate, ⌃M for a new slide, ⌥⌘L to copy a link to a slide, ⌘' to ask the agent and ⌘\ to hide the slide strip.
- For agents: `create_artifact {type: "slides"}`, `get_deck`, `add_slide` (a layout with its placeholders filled, or your own HTML), `write_slide` (refused when the user changed the slide since you read it), `update_slide` (notes, skip, transition, section), `move_slide`, `remove_slide` and `set_deck` (size, background, theme.css). The CLI has `oa deck` and `oa deck-ops`. A new slides skill describes the format and how to build a good deck.

## 0.8.1, 10 December 2026

- An agent's suggestions now come one per change. A word swap shows right in the line, old words struck and new words outlined in green, and Accept or Reject takes both together.
- Markdown export now starts with the doc's title, like Word, PDF and HTML.
- A checklist typed right under a bulleted list now stays its own list, in the saved file and in every export.

## 0.8.0, 10 December 2026

- Docs work now. Make one from the Docs tile or a + menu. A centred column with a serif title and headings and sans body text; a new doc says "Title" and "Start typing".
- Type Markdown as you go: `# ` to `### ` for headings, `- `, `1. `, `[] ` and `> `, ` ``` ` for code and `---` for a divider. Return on an empty list item ends the list; Tab and ⇧Tab indent.
- "/" opens a menu at the caret that filters as you type ("/callout" then Return): headings, table, dropdown, lists, callout, checklist, code block, date, divider, footnote, image or video, quote, table of contents, toggle list, alignment and indent.
- Select words for a bar above them: the text style with its menu (Styles: Body and Heading 1 to 3 with ⌥⌘0 to ⌥⌘3, and Font styles for the doc's heading and body fonts; Custom: a font and a size), bold, italic, underline, strikethrough, inline code, text colour, highlight, lists, line spacing, alignment, link (⌘K) and comment.
- The bottom bar inserts a table, an image or a video, a list, a code block, a divider, a table of contents, a dropdown, a date or a footnote. "…" counts the words and characters in the tab. Ask agent starts a chat message about the doc or the selected words.
- A handle beside each block drags it to a new place, or opens its menu: Comment, Turn into, Duplicate, Delete, and for a table its width, borders, header row, rows and columns. Headings fold their section and copy a link to themselves. Undo and redo with ⌘Z and ⇧⌘Z. Copy gives rich text and Markdown; paste takes either, and HTML from web pages.
- Your agent edits the same tab while you type. The page saves a moment after you stop; when the agent wrote in between, your changed blocks go onto its text, and a block you both changed is kept twice and flagged. 300 blocks type without lag.
- Tabs: the outline button lists every tab with its headings, makes a new tab, renames and deletes one, and "Show on page" pins the outline on the left. The mark at the left edge shows it on hover.
- Comments on words: the comment button marks the words and opens a card in the margin with "Send to agent" ticked. The agent gets the tab, the words, a little text around them and the heading above; its reply and resolve show at once. The comments button shows all comments or hides them in the margin.
- Version history: one version per author per minute, newest first, with "Current", who and when. Open one to see it read-only with what changed marked, and Restore it, which makes a new version. Files lists the doc's pictures and videos.
- Suggesting: Editing ▾ switches to Suggesting, and what you type is outlined in green and what you delete struck through, each with a card (who, when, Add: or Delete:, ✓, ×, Reply). The agent's suggestions show the same way. They are kept beside the Markdown, never in it.
- Export to Word (a .docx we write ourselves), PDF (through the server's Chrome; without one the dialog says so), Markdown and HTML. ⌘F finds words in every tab. The title menu has Version history, Export, Copy link, Open chat, Edit, View, Rename, Duplicate, Details (Pin, Refresh) and Delete.
- Gallery cards of docs show the top of the first tab.
- For agents: `create_artifact {type: "doc"}`, `get_doc`, `write_doc`, `edit_doc` (`{find, replace}`, `{after_heading, insert}`, `{replace_section, markdown}`, `{append}`), `suggest_doc`, `list_versions` and `restore_version`; comments on a doc carry `anchor.quote` and `anchor.section`. The CLI has `oa doc`, `oa doc-write` and `oa doc-edit`. A new docs skill describes the format.

## 0.7.1, 10 December 2026

- Escape now leaves a table cell or any text you're typing in a board and keeps your words; ⌘Z takes them back.
- Double-click any table cell, empty or not, to type in it. The cell menu's Header row shows ✓ when the table has one, and switches it off and on.
- Pasting into a board keeps links and image addresses exactly as written. A duplicated board lands in free space instead of on top of the next one.

## 0.7.0, 10 December 2026

- Tables in a design. Pick Table (⇧T) and click inside a board: a 3 by 3 table goes into the board's file where you clicked, with a grey header row, and its first cell opens for typing. Tab and ⇧Tab go from cell to cell, and Tab past the last cell adds a row. The round + buttons add a column and a row, the handles select one, and the right-click menu inserts, moves and deletes rows and columns, switches the header row and deletes the table. Clicking outside a board says "Click inside an artboard to add a table."
- Right-click an element inside a board for cut, copy, copy link, paste, paste here, duplicate, lock, copy as PNG, SVG or HTML, copy and paste properties, group, ungroup, wrap in a flex or grid, scale, flip, swap fill and border, remove fill, bring to front, forward, backward, send to back and delete. Each has its shortcut. Copy and paste work between boards, as HTML. Copy as PNG uses the server's Chrome and says so when there is none.
- Move things inside a board. Drag an element to reorder it in a flex or grid parent (a blue line shows where it lands) or to move it where elements are placed absolutely. Corner and side handles resize to fixed pixels. Arrow keys move by 1 px or one place, ⇧ by 10. Edges and centres snap to the siblings, with thin guides. A drag is one undo step.
- A board's menu has Copy as PNG or HTML and Set as thumbnail: the gallery card then shows that board. A board that runs a script gets a ↻ button that runs it again.
- The title menu has View: the zoom with − and +, Fit artboards, 100%, Layout guides and Keyboard shortcuts. Details ▸ Hide comment pins hides the pins.
- Keyboard shortcuts (⌘/) lists the keys that work, with a switch to turn single-key shortcuts off in this browser. New keys: N and ⇧N or Page Down and Page Up for the next and previous board, ⇧2 to zoom to the selection, ⌘\ to hide the bars, ⌘↵ to play, Z held to zoom, Space held to pan, ⌥A, ⌥H, ⌥D, ⌥W, ⌥V and ⌥S to align, and for text ⇧⌘X, ⇧⌘U, ⇧⌘8, ⇧⌘7, ⇧⌘. and ⇧⌘,.
- Whiteboards get tables (Media ▸ Table, or `{type: "table", rows}` from the agent): short words in rows and columns, the first row bold, cells you type in, cell colours, a heat map per column, and + for rows and columns.
- Whiteboards get video: Media ▸ Video, or drop a file. It is kept with the artifact's assets, shows a poster and plays in place.
- Whiteboards get queue and person shapes, and bulleted lists, numbered lists and links for stickies, shapes and text.
- A shared timer on whiteboards: the clock in the page bar opens a card with start, pause, reset, a minute more or less and a bar for the time left. The server keeps it, so everyone on the board sees the same countdown, and it survives a reload. The clock turns blue while it runs.
- Find (⌘F) looks on every page, says which page a match is on and goes there.
- The element bar on a read-only canvas shows the style buttons switched off, instead of a message on each click.
- When a tweak changes, boards drop their old pictures and show the new background straight away.
- Undo keeps its last 100 steps over a reload in the same tab, and drops them if the file changed meanwhile.

## 0.6.0, 9 December 2026

- You can edit inside a board now. Double-click an element for a blue outline with handles and a bar above it: text style, bold, italic, underline, colour, list, alignment, link, lock, comment and the side panel. Double-click again or press Return to type in it. A click picks another element of the same board; Escape goes to the parent, then out of the board.
- The sliders button in the bar under the title opens the side panel. Properties lists the layers of the page (titles, notes, boards and, inside a board, its elements by role: Heading, Text, Button, Image, Row, Column, Frame, List, Link, Input, with their words), opened to what you selected. Below come alignment and the Text, Size, Layout, Appearance and Link sections. On a whiteboard it lists the page's items.
- Code shows the element's words and its CSS. Edit them and they apply when you leave the field or press ⌘Enter. "From <div>" shows what it gets from the elements around it.
- Every change is written into the board's `.dc.html`, with the rest of the file left as it was. If your agent rewrites the board while you have an element selected, the selection follows the element, and a change you make lands on the new file. ⌘Z and ⇧⌘Z undo and redo these changes too.
- A read-only canvas shows what an element is made of and offers "Duplicate to edit". An element a script made says so and offers "Ask agent".
- A comment on an element tells your agent which element it is, as in `Heading "Welcome"`.
- Tweaks: your agent can add controls to a design (a colour, a number, a choice, a switch, a text) that change every board at once. They're in the Tweaks tab; your values are kept in `project/tweaks.json`, and Reset goes back to the agent's.
- Find with ⌘F: words in a design's titles, notes and boards, or in a whiteboard's items. Return and Shift-Return step through them.
- Export from the title menu or Share: the selected board or the whole page as PNG, and the board's HTML file. The download button on a board's name exports that board. The PNG is taken by Google Chrome or Chromium on the computer that runs Open Artifacts, at 2x when it stays within 8000 px; without one, the menu says so. Whiteboard pages export the same way.
- Share shows the link with Copy link, says that anyone who can reach this server can open it, and whether that is only this computer or the address in `OA_PUBLIC_URL`.
- The title menu says when the artifact was last updated and has Edit (Undo, Redo, Find) and Export.
- Whiteboards: connectors that would cross an item go round it, back edges in a flow run below or above the row, and two connectors between the same items take different sides.
- For agents: `get_tweaks` and `set_tweaks` in the MCP server, and `anchor.element` on comments. The design skill says how to write boards people can edit and how tweaks work.
- Steadier: the MCP server waits longer for a server that is starting, a second server on the same data folder stops with a clear message, and the page no longer stalls when you open many artifacts in a row.

## 0.5.0, 9 December 2026

- Whiteboards work now. A white board with a faint grid, pages, and a bar at the bottom: Select (V), Hand (H), Text (T), Section (F), Sticky (S), Draw (P), Shapes (R, the last one used stays on the button), Connector (L), Stickers, Picture and Ask agent.
- A sticky is 180 square, in a soft colour, a little tilted, with your name at the bottom; start typing right after you place it. Shapes come in nine outlines and hold centred text. A section is a frame with a title above it: what you drop in it moves with it.
- Select a sticky, shape, text or section and drag the dot on one of its sides to draw a connector. Let go on another item to join them, or on empty board for a box of the same kind: click it or press Return. Connectors take elbow routes with rounded corners, follow their items, and can be straight, dashed, coloured, labelled and re-attached by their ends.
- Draw with a pen, a marker or a highlighter in five inks; the eraser takes whole strokes. Stickers are our own drawings, 24 of them with search, including a vote dot with your initial. Pick, drop or paste pictures.
- Select, Shift-click and drag an area; move, resize, nudge, duplicate, copy and paste (between whiteboards too), group with ⌘G, lock with ⇧⌘L, undo and redo your own edits. Stickies stay square when you resize them; Shift keeps a shape's proportions. The bar above a selection and the right-click menu hold the rest, including Copy link to item, Tidy up and Connect to.
- Comments on a whiteboard can sit on an item and move with it. The agent gets what the item is, its words and its section.
- For agents: `get_whiteboard`, `add_items`, `update_items`, `remove_items`, `connect` and `whiteboard_ops` in the MCP server, and the page tools work on whiteboards too. `add_items` places items you leave without x, y next to what is there, in a row, a column, a grid or as a flow chart along their connectors. Agent-made stickies carry the agent's name. In the CLI: `oa board` and `oa board-ops`. A new whiteboard skill describes it all.
- With 500 items on a page, panning and zooming hold 60 frames a second. Add `?perf` to the link to see the count.
- Fixed: a queued thread's reply box said "Send 2 to agent" when only that thread was queued. Fixed: with Chat open, the Chat button's tooltip showed as a dark bar under the top bar.
- Not built yet on whiteboards: tables, a shared timer, find, PNG export, video, and pages inside pages.

## 0.4.0, 9 December 2026

- You can pin comments now. Press C or the bubble in the bar under the title, then click a board, a sticky, a shape or empty canvas. A pin on a board or a note moves with it. The comment button above a selected sticky or shape starts one on it.
- Comments reach your agent. Tick "Queue for agent" on the ones you want sent; with some queued, the box reads "Send N to agent" and sends them all with the one you're writing. "Send to agent" on a thread sends just that one.
- Your agent answers in the thread, and you see the answer and the change arrive. A thread says "Sent to agent · waiting" until then. The agent can resolve the threads you sent it, and only those.
- A thread has replies, edit and delete for your own messages, resolve and reopen, and a link to the comment. Resolved threads leave the canvas.
- "All comments" (the ▾ next to the bubble) lists every comment by page, with Resolve all and a filter for open, resolved and sent to agent. Click one to go to it.
- Chat opens a panel beside the artifact for messages to and from your agent. "Ask agent" in the bottom bar starts a message about what you selected. When no agent has listened for two minutes, the panel says so.
- Comments and chat work on read-only canvases and on whiteboards too.
- For agents: `wait_for_comments`, `list_comments`, `reply_to_comment` and `resolve_comment` in the MCP server, and `oa wait`, `oa comments`, `oa reply` and `oa resolve` in the CLI. The comments skill describes the loop.
- A design zoomed out to fit shows its screens in miniature again. With Google Chrome or Chromium installed, the server takes a thumbnail of each board in the background and keeps it until the board changes. Without one, the boards in view load live a few at a time once you stop moving.
- The pen draws a thin 2 px line in the ink colour. The colour and weight pickers still change it.
- Known issue: a page opened against a server older than 0.4.0 shows no comments; restart the server after updating.

## 0.3.0, 9 December 2026

- You can edit a design by hand now. The bar at the bottom has Select, Hand, Text, Artboard, Sticky, Pen and a Shape button for rectangles, ellipses, lines and arrows. Keys: V, H, T, A, S, P, R, O, L and Shift+L. After you place one thing the tool goes back to Select; double-click a tool to keep it.
- Click to select, Shift-click to add, drag on empty canvas to select an area. Drag to move, pull the handles to resize, arrow keys to nudge, Delete to remove. Hold Space to pan with any tool.
- A small bar above what you select sets text size, bold, italic, text colour, sticky colour, fill, border, line colour and weight, and locks it in place.
- Double-click a sticky or a text to type in it. Lines that start with "- " become bullets in a sticky.
- Right-click a board or its name for Copy, Copy link, Paste, Duplicate, Lock, Move to page, Rename, Play on canvas, Open full window and Delete. Notes have their own menu with Bring to front and Send to back. Copy and paste work between designs, boards included.
- ⌘Z and ⇧⌘Z undo and redo your own edits. Your agent's edits stay put.
- The page picker can add, rename and delete pages. Deleting a page that holds things asks first.
- You and your agent can edit at the same time: each edit goes to the server as a small change, so neither overwrites the other.
- Big designs are quicker. Only the boards in and near the view are live, and boards too small to see show as plain boxes in their own colour. Add `?perf` to a link to see the frame rate.
- Pulled canvases stay read-only: the drawing tools say so, and you can still select, copy and open boards.
- Known issue: "Ask agent" and comments come in the next cycle, and a board's contents can't be edited by hand yet.

## 0.2.0, 9 December 2026

- There's a home page now: every artifact in one gallery, with search, a type filter, grid or list, and pinned and recent ones in the sidebar.
- You can make a design or a whiteboard from the tiles or the + menu, and rename, duplicate, pin or delete any artifact. Deleted ones go to a trash folder, not away.
- A design opens in its own page with a top bar and a page bar, in a blue and purple theme that follows your light or dark setting.
- Hook it up to your agent: Open Artifacts is a Claude Code plugin and an MCP connector for any MCP client. The agent makes artifacts, boards, stickies and pages, and you see each change the moment it lands.
- Canvases pulled from Claude Design open read-only. Duplicate one to get a copy you can change.
- Known issue: whiteboards are empty boards for now, and nothing on a design can be edited by hand yet. Both come in the next cycles.
