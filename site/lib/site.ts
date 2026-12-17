export const GITHUB = "https://github.com/raviautar/openrender";
export const STORY = "https://ravilution.ai/blog/openrender";

export type Link = { label: string; href: string };

export const mainNav: Link[] = [
  { label: "Install", href: "/install" },
  { label: "Docs", href: "/docs" },
  { label: "Blog", href: "/blog" },
];

export const footer: { title: string; links: Link[] }[] = [
  {
    title: "Product",
    links: [
      { label: "Install", href: "/install" },
      { label: "Watch the demo", href: "/demo" },
      { label: "What's new", href: "/whats-new" },
    ],
  },
  {
    title: "Learn",
    links: [
      { label: "Docs", href: "/docs" },
      { label: "Agent guide", href: "/agent-guide" },
      { label: "Blog", href: "/blog" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About", href: "/about" },
      { label: "GitHub", href: GITHUB },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
    ],
  },
];

export const types = [
  { key: "design", label: "Designs", img: "/media/design.webp", w: 1600, h: 857, line: "Screens with real HTML inside. Click through them as a prototype, or ask for variations." },
  { key: "whiteboard", label: "Whiteboards", img: "/media/whiteboard.webp", w: 1440, h: 757, line: "Stickies, shapes and connectors. Your agent lays out the flow, you move things around." },
  { key: "doc", label: "Docs", img: "/media/doc.webp", w: 1440, h: 757, line: "One editor you and the agent write in at once, with suggestions and tabs." },
  { key: "deck", label: "Slides", img: "/media/deck.webp", w: 1440, h: 757, line: "Layouts, speaker notes and a presenter view. Out to PDF or PowerPoint." },
  { key: "sheet", label: "Sheets", img: "/media/sheet.webp", w: 1440, h: 757, line: "A fast grid with formulas, charts and pivot tables. Excel and CSV in and out." },
  { key: "dash", label: "Dashboards", img: "/media/dash.webp", w: 1440, h: 757, line: "Every number says where it came from: a file, a sheet or a database." },
  { key: "ds", label: "Design systems", img: "/media/ds.webp", w: 1440, h: 757, line: "Colours, type and components in one place. Everything else follows its edits." },
] as const;
