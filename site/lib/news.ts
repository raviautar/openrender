// What's new, for people: one plain line per change, newest first. The full developer changelog is CHANGELOG.md on GitHub.

export type News = { date: string; items: string[] };

export const news: News[] = [
  {
    date: "25 December 2026",
    items: [
      "Opening: a render shows its title almost at once, with a doc's first lines and, on a phone, a sheet's first rows or a deck's cover. On a slow phone that takes 0.7 seconds; it was a white page for 3.6 to 5 (measured on a copy of this site).",
      "Big sheets: type, sort, fill and insert in 40,000 rows and the page keeps up. A cell typed there is saved in 1 to 1.4 seconds; it took 5 to 14 (measured on the same copy). A CSV of up to 500,000 cells comes in whole.",
      "Files that come back: download a sheet as Excel or a deck as PowerPoint, let a colleague change it, and drop their file on Your renders. Their changes wait on your own render, to take or leave. One that can't be placed for sure is shown apart and never taken for you. For files you download from now on.",
      "Word files come back the same way: what your colleague changed is a suggestion in your doc, their comments are comments, and your words stay as they are until you accept.",
      "Design systems: one system for designs, whiteboards, docs, decks, sheets and dashboards. Change a colour in the system and everything made with it changes too.",
      "Search on Your renders looks inside them: words in docs, cells, slides, artboards, comments and chat. “Last week”, a colour, or a name with a slip in it works too.",
      "Pick several renders at once to open them together, pin them or delete them. Deleted ones stay in the Trash for 30 days.",
      "Your agent can look at a picture of what it made, and is told which words are cut off or on top of each other. It can't write over what you typed while it was working. When it's done a card says what it changed, with Undo.",
      "Sheets: ask for a formula, a filter or a chart in plain words (“total of cost where status is paid”). When the words are clear it's made at once, without an agent. Where it comes from, on a right click, takes a result apart down to the numbers somebody typed.",
      "In the local app: code renders (a web page, React, SVG, Mermaid, a 3D part), animations with your own voice and music, folders and an archive.",
    ],
  },
  {
    date: "24 December 2026",
    items: [
      "Versions: open an older version of a doc, a sheet or a deck and compare it with the one before, with now, or with any other. A sheet marks changed cells (both values on hover) and rows and columns put in or taken out; a deck marks slides new, gone, moved and changed.",
      "Sheets: a range filled from a web address or a file can be read again by itself, every minute to every day, while the sheet is open. The same rows write nothing; fewer rows, other columns or an error keep what is there and say so; one Undo takes a reading back.",
      "Sheets: five more chart kinds: donut, bars with a line, waterfall, histogram and radar. The agent can make them too, and they go out to Excel and come back as themselves.",
      "Code renders: Plotly 3D charts and maps draw, and Tailwind's @apply works in a React render. A Markdown file shows as a page in Preview.",
      "A chart or page in a code render that shows nothing (no height, a field the rows lack, drawn too early) is reported to the agent as not ok, and look_at says why.",
      "Your renders on the hosted site: your renders first, one row for search, filters, order and view, and New with every kind. What your agents are making shows at the bottom, with a filter for what an agent made.",
      "A comment where the agent asked you something and you haven't answered comes first under Asks you, with its own count, and a card on Your renders says so.",
      "Word: a Word file can go into the open doc at the cursor, with one Undo. A doc that came from Word goes back with its headers, footers, sections, heading numbers and comment authors.",
      "Slides: your phone can be the talk's notes and clicker, with the time, Back and Next.",
      "Decks: a Look for the whole deck from Properties, its colours on new charts and links, with one Undo. A picture dropped on a slide stays on it; ⌘D, Tab on a bullet and ⌘K work as in Keynote.",
    ],
  },
  {
    date: "23 December 2026",
    items: [
      "Home takes many files or a whole folder at once, dropped or picked: Word, Excel, CSV, PowerPoint, Markdown, text, pictures and design .zips. A folder stays a folder, one report at the end says what came in and what didn't and why, and one Undo takes it all back. Each file keeps its own size limit.",
      "Word files (.docx) come in as docs, with headings, lists, tables, pictures, links, footnotes and their comments and replies. A doc's Word file has Word's own comments, footnotes, page numbers and contents, and equations go both ways as equations.",
      "A picture comes in as a design with a board its own shape; a .txt comes in as a doc. A PDF can't be read yet, and the import says so.",
      "Docs: LaTeX equations in a line or in their own block, drawn in the page, the HTML, the PDF and Word. Comments on a table row or a picture. Version history compares any two versions, and an agent's change can be taken back one paragraph at a time.",
      "Slides: charts made by hand or drawn from a sheet's range, which say when the sheet's numbers changed. New Big numbers and Image + caption layouts. A deck made from a doc says when the doc changed and takes in its new words, slide by slide.",
      "PowerPoint out is quicker (120 slides: 7.6 s, now 1.7 s), and its lists and charts stay editable in PowerPoint. Slides added to an imported deck follow the file's own layouts and master.",
      "Sheets: a comment can go on a range of cells. Sorting and filling on the page never change a total without saying so. After an import, one line says what looks off in the file (rows twice, stray spaces, numbers kept as text), with a one-click fix.",
      "Dashboards: a comment can go on any area of the page, the headline leads with the figure you would lead with, and total and subtotal rows are counted once.",
      "A render's Related list shows what it was made from, what was made from it, and what the same agent session made.",
      "For agents: export_artifact saves one board of a design as a PDF page its own size. Comment answers leave the thread open for you to resolve. create_code says a page can keep data with window.storage. The local MCP server no longer writes into another OpenRender that answers on port 4321.",
      "On phones and iPads: typing no longer zooms the page on an iPad, two fingers zoom a sheet, and a sheet's Done key saves the cell at once.",
    ],
  },
  {
    date: "17 December 2026",
    items: [
      "Hosted renders: sign in and open your renders from any device. They're private to your account.",
      "Sign in with Google or a link by email. No password.",
      "Connect your agent with a personal token and one command, on Connect your agent.",
      "Deleted renders stay in the Trash for 30 days, and there's an Undo right after you delete.",
      "Comments wait for your agent until you ask it to read them, instead of being queued and sent.",
    ],
  },
  {
    date: "16 December 2026",
    items: ["Open Artifacts is now OpenRender. The plugin and the command line have the new name; your renders stay where they were."],
  },
  {
    date: "15 December 2026",
    items: [
      "Designs, whiteboards and decks keep a version history you can look back on and restore.",
      "Sheets get pivot tables, and Excel files keep their charts in and out.",
      "Dashboards can play as a short visual story or read themselves aloud.",
      "Whiteboard pages can have subpages, and every page can be renamed, duplicated or linked to.",
      "Design systems work: colours, type and components that your designs, decks and dashboards follow.",
      "Dashboards work: every number shows where it came from.",
    ],
  },
  {
    date: "10 December 2026",
    items: [
      "Sheets: a grid with formulas, charts and number formats.",
      "Slides work: ten layouts, speaker notes and a presenter view.",
      "Docs work: you and your agent write in the same doc, and its changes come as suggestions you accept or reject.",
      "Tables, and editing inside a design's screens by hand.",
    ],
  },
  {
    date: "9 December 2026",
    items: [
      "Edit inside a design: click any text or element and change it.",
      "Whiteboards work: stickies, shapes, connectors and drawing.",
      "Pin comments right on the thing you mean, and your agent replies right there.",
      "Move, resize and draw on a design by hand.",
      "A home for everything you make, with search, pins and a trash.",
    ],
  },
];
