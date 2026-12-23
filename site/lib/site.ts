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
    title: "Get started",
    links: [
      { label: "Install guide", href: "/install" },
      { label: "Run it locally", href: "/local" },
      { label: "Docs", href: "/docs" },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "Blog", href: "/blog" },
      { label: "What's new", href: "/whats-new" },
      { label: "Support", href: "/support" },
      { label: "Report a security issue", href: "/security" },
    ],
  },
  {
    title: "Project",
    links: [
      { label: "About", href: "/about" },
      { label: "Privacy & security", href: "/privacy" },
    ],
  },
];

export const legal: Link[] = [
  { label: "Terms", href: "/terms" },
  { label: "Privacy", href: "/privacy" },
  { label: "Data controls", href: "/data-controls" },
];
