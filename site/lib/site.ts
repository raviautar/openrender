export const GITHUB = "https://github.com/raviautar/openrender";
export const STORY = "https://ravilution.ai/blog/openrender";

export type Link = { label: string; href: string };

export const productToggle: Link[] = [
  { label: "Hosted", href: "/" },
  { label: "Local", href: "/local" },
];

export const mainNav: Link[] = [
  { label: "Install", href: "/install" },
  { label: "Docs", href: "/docs" },
  { label: "Blog", href: "/blog" },
];

export const footer: { title: string; links: Link[] }[] = [
  {
    title: "Get started",
    links: [
      { label: "Install guide", href: "/install" },
      { label: "Watch a demo", href: "/demo" },
      { label: "Why OpenRender", href: "/why-openrender" },
      { label: "Run it locally", href: "/local" },
      { label: "Privacy & security", href: "/privacy" },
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
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "Showcase", href: "/showcase" },
      { label: "Blog", href: "/blog" },
      { label: "Docs", href: "/docs" },
      { label: "Agent guide", href: "/agent-guide" },
      { label: "Workflows", href: "/workflows" },
      { label: "vs Claude Artifacts", href: "/vs-claude-artifacts" },
      { label: "Hosted vs local", href: "/hosted-vs-local" },
      { label: "Vibe designing", href: "/vibe-designing" },
      { label: "What's new", href: "/whats-new" },
      { label: "Support", href: "/support" },
      { label: "Report a security issue", href: "/security" },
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
  { label: "Privacy", href: "/privacy" },
  { label: "Data controls", href: "/data-controls" },
];

export const types = [
  { key: "design", label: "Designs", img: "/media/design.webp", w: 1600, h: 857, line: "Artboards with real HTML inside. Click through them like a prototype, nudge them by hand, or ask for three more takes." },
  { key: "whiteboard", label: "Whiteboards", img: "/media/whiteboard.webp", w: 1440, h: 757, line: "Stickies, shapes and arrows that actually follow along. Your agent lays out the mess, you shuffle it around." },
  { key: "doc", label: "Docs", img: "/media/doc.webp", w: 1440, h: 757, line: "One doc, two writers. Your agent suggests, you accept, and it all goes out as Word, PDF or Markdown." },
  { key: "deck", label: "Slides", img: "/media/deck.webp", w: 1440, h: 757, line: "Ten layouts, speaker notes and a presenter view, so Monday's pitch is done by Sunday lunch." },
  { key: "sheet", label: "Sheets", img: "/media/sheet.webp", w: 1440, h: 757, line: "A quick grid with 508 functions, charts and pivots. Excel and CSV go in and come back out." },
  { key: "dash", label: "Dashboards", img: "/media/dash.webp", w: 1440, h: 757, line: "Every number shows its homework: the file, sheet, web address or database it came from." },
  { key: "ds", label: "Design systems", img: "/media/ds.webp", w: 1440, h: 757, line: "Colours, type and components in one spot. Change the blue once and every design and deck keeps up." },
] as const;
