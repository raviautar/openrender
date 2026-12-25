// What's new, for people: one plain line per change, newest first. The full developer changelog is CHANGELOG.md on GitHub.

export type News = { date: string; items: string[] };

export const news: News[] = [
  {
    date: "25 December 2026",
    items: [
      "In a sheet, Return after a tab's new name emptied the cell you had picked. It no longer does. If one of yours went that way, look in the version history: in an older version, select the cell, then Put these cells back.",
      "Totals in a sheet count what you add. A SUM takes in a row right under the names and a column for a new month; a total written as =B2+B3+B4 takes in a line put between its lines or right before it. Some left it out without a word.",
      "Words you type while an agent or somebody else changes the same text, or while the connection is gone, are kept in designs, slides and dashboards. They could get lost.",
      "On a phone, a double tap on a design's words brings the keyboard, as one tap does on a new slide's title, and Return in a sheet goes on to the next cell. The keyboard didn't come, or it closed after every cell.",
      "New: a dashboard starts from a file or a sheet without an agent, and next month's file, pasted under a list or dropped on it, goes in under the right names after one question.",
      "Renders open faster. On a slow phone you see the title after 0.7 seconds, with a doc's first lines or a sheet's first rows under it. It was a white page for 3.6 to 5 seconds. (Measured on a copy of this site.)",
      "If Google's font server is slow or blocked, a render opens without its fonts after about 2 seconds and takes them when they come. It didn't open at all before.",
      "Big sheets stay quick. In a sheet of 40,000 rows, a cell you type is saved in 1 to 1.4 seconds; it took 5 to 14 (on the same copy). Sorting and filling no longer stop the page. A CSV can have 500,000 cells, an Excel file 200,000.",
      "Send a sheet as Excel or a deck as PowerPoint, let a colleague change it, and drop their file on Your renders: their changes wait on your own render, to take or leave. A change that could belong in two places is listed apart. For files you download from today on. A doc sent as Word comes back the same way, as suggestions.",
      "One design system for designs, whiteboards, docs, decks, sheets and dashboards. Change a colour in the system, and it changes wherever it's used.",
      "Search on Your renders looks inside them: words in docs, cells, slides, artboards, comments and chat, also by a day (“last week”). And you can pick several at once to open them together, pin them or delete them.",
      "When your agent is done, a card says what it changed, with Undo. If you changed something it hasn't seen yet, its write there is stopped and it's shown what you wrote.",
      "In a sheet, ask for a formula, a filter or a chart in plain words (“total of cost where status is paid”). When the words are clear it's made at once, without an agent.",
      "Right-click a result in a sheet, then Follow the numbers and Where it comes from: every part of it with its name and value, down to what somebody typed.",
      "In the local app: web pages, React, diagrams and 3D parts, animations with your own voice and music, folders and an archive. That's OpenRender on your own computer, free, see Install.",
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
