// What's new, for people: one plain line per change, newest first. The full developer changelog is CHANGELOG.md on GitHub.

export type News = { date: string; items: string[] };

export const news: News[] = [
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
