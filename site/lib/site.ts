export const GITHUB = "https://github.com/raviautar/openrender";
export const STORY = "https://ravilution.ai/blog/openrender";

export type Link = { label: string; href: string };

export const productToggle: Link[] = [
  { label: "Hosted", href: "/" },
  { label: "Local", href: "/local" },
];

export const mainNav: Link[] = [
  { label: "Teams", href: "/teams" },
  { label: "Pricing", href: "/pricing" },
  { label: "Lab", href: "/lab" },
];

export const footer: { title: string; links: Link[] }[] = [
  {
    title: "Get started",
    links: [
      { label: "Pricing", href: "/pricing" },
      { label: "Privacy & security", href: "/privacy" },
      { label: "Watch a demo", href: "/demo" },
      { label: "Why OpenRender", href: "/why-openrender" },
      { label: "Install guide", href: "/install" },
    ],
  },
  {
    title: "Use cases",
    links: [
      { label: "Developers", href: "/developers" },
      { label: "Designers", href: "/designers" },
      { label: "Product managers", href: "/product-managers" },
      { label: "Founders", href: "/founders" },
      { label: "Writers", href: "/writers" },
      { label: "Students & teachers", href: "/students" },
      { label: "Analysts", href: "/analysts" },
      { label: "Accessibility", href: "/accessibility" },
      { label: "Teams", href: "/teams" },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "Showcase", href: "/showcase" },
      { label: "Blog", href: "/blog" },
      { label: "Agent guide", href: "/agent-guide" },
      { label: "Workflows", href: "/workflows" },
      { label: "vs Claude Artifacts", href: "/vs-claude-artifacts" },
      { label: "Hosted vs local", href: "/hosted-vs-local" },
      { label: "What's new", href: "/whats-new" },
      { label: "Vibe designing", href: "/vibe-designing" },
      { label: "Report a security issue", href: "/security" },
      { label: "Support", href: "/support" },
      { label: "Docs", href: "/docs" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About", href: "/about" },
      { label: "Contribute", href: "/contribute" },
      { label: "Trust center", href: "/trust" },
      { label: "Media kit", href: "/media-kit" },
    ],
  },
];

export const legal: Link[] = [
  { label: "Terms", href: "/terms" },
  { label: "Privacy", href: "/privacy-policy" },
  { label: "Data controls", href: "/data-controls" },
];

export const types = [
  { key: "design", label: "Designs", img: "/media/design.webp", w: 1600, h: 857, line: "Artboards with real HTML inside. Click through them as a prototype, edit by hand, or ask for variations." },
  { key: "whiteboard", label: "Whiteboards", img: "/media/whiteboard.webp", w: 1440, h: 757, line: "Stickies, shapes, sections and connectors that follow. Your agent lays out the flow, you move things around." },
  { key: "doc", label: "Docs", img: "/media/doc.webp", w: 1440, h: 757, line: "An editor you and the agent write in at once, with suggestions, tabs, and Word, PDF and Markdown out." },
  { key: "deck", label: "Slides", img: "/media/deck.webp", w: 1440, h: 757, line: "Ten layouts, speaker notes and a presenter view. Export to PDF, PNG or PowerPoint." },
  { key: "sheet", label: "Sheets", img: "/media/sheet.webp", w: 1440, h: 757, line: "A fast grid with 89 functions, tables, charts and pivot tables. Excel and CSV in and out." },
  { key: "dash", label: "Dashboards", img: "/media/dash.webp", w: 1440, h: 757, line: "Every number says where it came from: a file, a sheet, a web address or a database." },
  { key: "ds", label: "Design systems", img: "/media/ds.webp", w: 1440, h: 757, line: "Colours, type and components in one place. Designs, decks and dashboards follow its edits live." },
] as const;
