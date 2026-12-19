// What's new, for people: one plain line per change, newest first. The full developer changelog is CHANGELOG.md on GitHub.

export type News = { date: string; items: string[] };

export const news: News[] = [
  {
    date: "17 December 2026",
    items: [
      "Your renders can live online now. Sign in and open them from any device, for your eyes only.",
      "Sign in with Google or a sign-in link by email. No password to forget.",
      "Hook up your agent with one personal token and one line, on Connect your agent.",
      "Deleted renders chill in the Trash for 30 days, and there's an Undo right after you delete.",
      "Comments wait for your agent until you ask it to read them, instead of being queued and sent.",
    ],
  },
  {
    date: "16 December 2026",
    items: ["Open Artifacts is now OpenRender. New name for the plugin and the command line, same old work right where you left it."],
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
      "Sheets work: a fast grid with formulas, charts and number formats.",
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
