import type { Block, Hero } from "@/components/Blocks";
import { GITHUB, STORY } from "./site";

export type Page = { title: string; description: string; hero: Hero; blocks: Block[] };

const img = {
  design: { src: "/media/design.webp", w: 1600, h: 857, alt: "A design with four phone screens and a comment thread" },
  whiteboard: { src: "/media/whiteboard.webp", w: 1440, h: 757, alt: "A whiteboard with stickies in Now, Next and Later" },
  doc: { src: "/media/doc.webp", w: 1440, h: 757, alt: "A doc with tabs and suggestions" },
  deck: { src: "/media/deck.webp", w: 1440, h: 757, alt: "A slide deck with a purple title slide" },
  sheet: { src: "/media/sheet.webp", w: 1440, h: 757, alt: "A sheet of weekly runs with a bar chart" },
  dash: { src: "/media/dash.webp", w: 1440, h: 757, alt: "A dashboard where every number shows its source" },
  ds: { src: "/media/ds.webp", w: 1440, h: 757, alt: "A design system with colours, type and components" },
  gallery: { src: "/media/gallery.webp", w: 1440, h: 757, alt: "The OpenRender gallery of artifacts" },
};

const start = { label: "Start free", href: "/signup" };
// Signed in, this goes straight to /connect (CtaLink follows next=).
const connect = { label: "Get your agent token", href: "/signup?next=/connect" };
const local = { label: "Run it locally", href: "/local" };
const cta = (title: string, italic?: string, body?: string): Block => ({ type: "cta", title, italic, body });

const persona = (
  who: string,
  title: string,
  italic: string,
  sub: string,
  splits: { title: string; italic?: string; body: string; bullets: string[]; image: keyof typeof img }[],
  prompts: { title: string; body: string }[],
): Page => ({
  title: `OpenRender for ${who.toLowerCase()}`,
  description: sub,
  hero: { eyebrow: `OpenRender for ${who.toLowerCase()}`, title, italic, sub, primary: start, secondary: local, image: img[splits[0].image] },
  blocks: [
    ...splits.map((s, n): Block => ({ type: "split", ...s, image: img[s.image], flip: n % 2 === 1 })),
    { type: "grid", eyebrow: "Try asking", title: "Things to ask", italic: "your agent", cols: 3, items: prompts.map((p) => ({ icon: "spark", ...p })) },
    cta("Ask once.", "Watch it render.", "Free to start. Your renders stay yours."),
  ],
});

export const pages: Record<string, Page> = {
  /* ---------------- Get started ---------------- */
  privacy: {
    title: "Privacy & security",
    description: "Your renders are visible only to you. Hosted or local, your work stays yours.",
    hero: { eyebrow: "Privacy & security", title: "Your renders", italic: "stay yours.", sub: "Hosted renders are locked to your account at the database level. Local renders never leave your machine. Either way, nothing is sold and nothing is tracked.", primary: start, secondary: { label: "Read the policy", href: "/privacy-policy" } },
    blocks: [
      { type: "grid", title: "Private by", italic: "default", cols: 3, items: [
        { icon: "lock", title: "Only you can see them", body: "Every hosted render belongs to one account. Row level security in the database means a query for someone else's render returns nothing, even with its link." },
        { icon: "eye", title: "No tracking scripts", body: "This site runs no analytics, ads or third-party trackers. The only cookie is the one that keeps you signed in." },
        { icon: "file", title: "Your formats", body: "Renders are the same JSON, HTML and Markdown OpenRender writes on disk. Export them any time and run them locally." },
        { icon: "shield", title: "Secrets stay server-side", body: "Keys live in the host's environment, never in the code. The code is public on GitHub, so you can check that." },
        { icon: "cloud", title: "Or skip the cloud", body: "Local OpenRender binds to 127.0.0.1 only. No account, no network calls, no telemetry." },
        { icon: "heart", title: "Delete means delete", body: "Delete a render and it's gone from your list and our storage. Delete your account and your renders go with it." },
      ] },
      { type: "split", eyebrow: "Local", title: "Need it on", italic: "your own machine?", body: "Run OpenRender locally and the work never leaves your disk. It's the same app, one Node process, no npm packages.", bullets: ["Binds to 127.0.0.1 only", "Plain files under data/", "Works offline"], image: img.gallery, cta: local },
      cta("Private renders,", "free to start."),
    ],
  },
  "why-openrender": {
    title: "Why OpenRender",
    description: "Keep the way of working, drop the lock-in.",
    hero: { eyebrow: "Why OpenRender", title: "Keep the way of working.", italic: "Drop the lock-in.", sub: "Artifacts changed how we iterate with agents. OpenRender keeps that loop and lets any agent drive it, with your work in files you own.", primary: start, secondary: { label: "Compare with Claude Artifacts", href: "/vs-claude-artifacts" } },
    blocks: [
      { type: "grid", title: "Four reasons", italic: "people switch", cols: 2, items: [
        { icon: "plug", title: "Any agent", body: "Claude Code, Claude Desktop, Cursor, Codex or anything that speaks MCP. Or a script over HTTP." },
        { icon: "history", title: "Versions on everything", body: "Designs, whiteboards and decks keep their history too, with who changed what." },
        { icon: "file", title: "Plain files", body: "JSON, HTML and Markdown. Read it, back it up, put it in git." },
        { icon: "globe", title: "Hosted or local", body: "Sign in and keep renders online, or run one Node process on your own machine." },
      ] },
      { type: "quote", text: "The quickest way to stop depending on a tool can be to have that tool build its replacement.", by: "From the OpenRender story" },
      cta("Try it", "in a minute."),
    ],
  },
  install: {
    title: "Install guide",
    description: "Set up OpenRender as a Claude Code plugin, a standalone server, or in any MCP client.",
    hero: { eyebrow: "Install guide", title: "Up and running", italic: "in a minute.", sub: "Hosted: get a token and add one line to your agent, nothing to install. Local: Node 20 or later and one command.", primary: connect, secondary: { label: "Hosted vs local", href: "/hosted-vs-local" } },
    blocks: [
      { type: "code", eyebrow: "Hosted · step 1", title: "Get your token", body: "Sign in and open Connect your agent. It makes a token that acts as you, so your agent only ever sees your own renders.", code: "openrender-site.vercel.app/connect" },
      { type: "code", eyebrow: "Hosted · step 2", title: "Add it to Claude Code", body: "Paste your token in place of ort_your_token.", code: `claude mcp add --transport http openrender https://openrender-site.vercel.app/api/mcp \\
  --header "Authorization: Bearer ort_your_token"` },
      { type: "code", eyebrow: "Hosted · or", title: "Any MCP client that speaks HTTP", body: "Cursor, Claude Desktop and others: add this to the client's MCP config.", code: '{\n  "mcpServers": {\n    "openrender": {\n      "type": "http",\n      "url": "https://openrender-site.vercel.app/api/mcp",\n      "headers": { "Authorization": "Bearer ort_your_token" }\n    }\n  }\n}' },
      { type: "code", eyebrow: "Local · Claude Code", title: "As a plugin", body: "The plugin's MCP server uses the OpenRender server on port 4321, and starts one when none is running.", code: "/plugin marketplace add raviautar/openrender\n/plugin install openrender@openrender" },
      { type: "code", eyebrow: "Local · standalone", title: "Run the server", body: "Then open localhost:4321.", code: "git clone https://github.com/raviautar/openrender\ncd openrender\nnode server.mjs          # http://localhost:4321" },
      { type: "code", eyebrow: "Local · any MCP client", title: "Claude Desktop, Cursor, Codex", body: "Point the client at the local MCP server.", code: '{\n  "mcpServers": {\n    "openrender": { "command": "node", "args": ["/path/to/openrender/mcp/server.mjs"] }\n  }\n}' },
      { type: "code", eyebrow: "Then", title: "Ask for something", code: "Make a sign-up flow for a running app in OpenRender." },
      cta("Your agent,", "your renders."),
    ],
  },

  /* ---------------- Use cases ---------------- */
  developers: persona("Developers", "Architecture you can", "click through.", "Ask your coding agent for a system diagram, a spec doc or an API dashboard, and it lands next to your code, live.", [
    { title: "Diagrams that", italic: "stay current", body: "Your agent already knows the codebase. Have it draw the services, the data flow or the request path on a whiteboard, then update it when the code changes.", bullets: ["Connectors that follow", "Sections per service", "Versions with every change"], image: "whiteboard" },
    { title: "Specs your agent", italic: "can edit", body: "Write the design doc together. The agent suggests changes to your words instead of rewriting them.", bullets: ["Suggestions mode", "Tabs per component", "Markdown out for the repo"], image: "doc" },
  ], [
    { title: "Map the request path", body: "Draw how a sign-in request moves through this repo, one section per service." },
    { title: "Write the RFC", body: "Draft an RFC for moving sessions to the edge, with a risks tab." },
    { title: "Chart the test suite", body: "Make a dashboard of test run times from this CSV." },
  ]),
  designers: persona("Designers", "Iterate on screens", "in minutes.", "Ask for a flow, get artboards with real HTML inside, pin comments on the pixels, and watch them get fixed.", [
    { title: "Real HTML,", italic: "real prototypes", body: "Every artboard is HTML, so it clicks through as a prototype and you can edit it by hand.", bullets: ["Click-through prototypes", "Variations side by side", "Hand edits the agent keeps"], image: "design" },
    { title: "One system,", italic: "everywhere", body: "Put colours, type and components in a design system, and designs, decks and dashboards follow its edits live.", bullets: ["Tokens and components", "Live updates", "Shared across types"], image: "ds" },
  ], [
    { title: "Three takes", body: "Give me three versions of this onboarding screen: calm, bold and playful." },
    { title: "Make the system", body: "Turn these screens into a design system with tokens for colour, type and spacing." },
    { title: "Fix my comments", body: "Read my pinned comments and make the changes." },
  ]),
  "product-managers": persona("Product managers", "From idea to plan", "before the meeting.", "Roadmaps on a whiteboard, the PRD in a doc, the numbers in a dashboard, all built by your agent while you watch.", [
    { title: "Plans that", italic: "lay themselves out", body: "Ask for a Now, Next, Later and the agent fills it with stickies it signs, then reshuffles when you drag.", bullets: ["Sections and stickies", "A shared timer", "Comments to the agent"], image: "whiteboard" },
    { title: "Numbers with", italic: "receipts", body: "Every dashboard number says where it came from: a file, a sheet, a web address or a database.", bullets: ["Sources on every number", "Sheets with pivots", "Excel and CSV in"], image: "dash" },
  ], [
    { title: "Plan the quarter", body: "Lay out next quarter as Now, Next and Later from these notes." },
    { title: "Write the PRD", body: "Write a PRD for saved searches with a tab for open questions." },
    { title: "Weekly numbers", body: "Build a dashboard of sign-ups and churn from this sheet." },
  ]),
  founders: persona("Founders", "The pitch, the plan", "and the numbers.", "A deck for Monday, a model for the board and a landing page sketch, made by your agent and kept in files you own.", [
    { title: "Decks that", italic: "present well", body: "Ten layouts, speaker notes and a presenter view. Export to PDF or PowerPoint when the investor asks.", bullets: ["Presenter view", "Speaker notes", "PDF, PNG, PowerPoint"], image: "deck" },
    { title: "A model you", italic: "can trust", body: "A real formula engine with 89 functions, tables, charts and pivots.", bullets: ["89 functions", "Charts and pivots", "Excel in and out"], image: "sheet" },
  ], [
    { title: "Seed deck", body: "Make a 10-slide seed deck from this one-pager." },
    { title: "Runway model", body: "Build a runway sheet with three hiring scenarios." },
    { title: "Landing sketch", body: "Design a landing page for this product in two directions." },
  ]),
  writers: persona("Writers", "Write with an agent", "that respects your words.", "Drafts, outlines and edits in a doc you both type in. The agent suggests, you decide.", [
    { title: "Suggestions,", italic: "not overwrites", body: "When the agent wants to change your words, it suggests. Accept or reject, line by line.", bullets: ["Suggest mode", "Comments in the margin", "Versions to go back to"], image: "doc" },
    { title: "Outline on", italic: "a whiteboard", body: "Lay out chapters as stickies, drag them around, then have the agent turn the board into a doc.", bullets: ["Stickies per scene", "Sections per act", "Board to doc"], image: "whiteboard" },
  ], [
    { title: "Tighten it", body: "Suggest cuts to make this essay 20% shorter without losing the argument." },
    { title: "Outline the book", body: "Put these chapter ideas on a whiteboard in three acts." },
    { title: "Export", body: "Export the final draft to Word." },
  ]),
  students: persona("Students & teachers", "Study notes that", "draw themselves.", "Turn a lecture into a doc, a topic into a whiteboard map, and a project into a deck. Free, and open source.", [
    { title: "Concept maps,", italic: "fast", body: "Ask for the causes of the French Revolution as a map. Connectors follow as you rearrange.", bullets: ["Stickies and connectors", "Pages per topic", "A shared timer for study blocks"], image: "whiteboard" },
    { title: "Present", italic: "with confidence", body: "Build the deck, write speaker notes, then present with a presenter window.", bullets: ["Speaker notes", "Presenter view", "PDF export"], image: "deck" },
  ], [
    { title: "Map a topic", body: "Make a concept map of photosynthesis for a 10th-grade class." },
    { title: "Lab report", body: "Turn these measurements into a sheet with a chart and a short doc." },
    { title: "Class deck", body: "Make a 6-slide deck on the water cycle with speaker notes." },
  ]),
  analysts: persona("Analysts", "Dashboards with", "receipts.", "Every number shows where it came from. Sheets with real formulas. Your agent does the wiring.", [
    { title: "Sources on", italic: "every number", body: "Dashboards read from a file, a sheet, a web address or a SQLite database, and say so on each tile.", bullets: ["Files, sheets, URLs, SQLite", "Live when the source changes", "Comments on a tile"], image: "dash" },
    { title: "A sheet that", italic: "keeps up", body: "Tables, filters, pivots and conditional formats, with Excel and CSV in and out.", bullets: ["89 functions", "Pivot tables", "Conditional formats"], image: "sheet" },
  ], [
    { title: "Weekly KPIs", body: "Build a dashboard of these five KPIs from the CSV, one tile each." },
    { title: "Pivot it", body: "Pivot sales by region and month, and chart it." },
    { title: "Explain it", body: "Write a one-page doc explaining what changed this week." },
  ]),
  accessibility: {
    title: "Accessibility",
    description: "Make things by asking. OpenRender works with voice, keyboards and screen readers.",
    hero: { eyebrow: "Accessibility", title: "Make things", italic: "by asking.", sub: "When dragging boxes is hard, describing them isn't. Your agent builds the design, the board or the deck, and you steer it in words.", primary: start, secondary: local },
    blocks: [
      { type: "grid", title: "Built to be", italic: "reachable", cols: 3, items: [
        { icon: "mic", title: "Pairs with dictation", body: "Speak to your agent with any dictation app, and the artifact appears as you talk." },
        { icon: "terminal", title: "Keyboard first", body: "Every editor has shortcuts, and the agent can do anything the mouse can." },
        { icon: "comment", title: "Comments instead of precision", body: "Pin a comment roughly where you mean; the agent works out the rest." },
      ] },
      cta("Ask once.", "Watch it render."),
    ],
  },

  /* ---------------- Resources ---------------- */
  showcase: {
    title: "Showcase",
    description: "Things people and their agents made in OpenRender.",
    hero: { eyebrow: "Showcase", title: "Made with", italic: "OpenRender.", sub: "Every one of these was built by an agent while someone watched, then refined with comments.", primary: start, secondary: local },
    blocks: [
      { type: "split", eyebrow: "Design", title: "Stride: a running app", body: "Four sign-up screens, two rounds of comments, one bolder headline.", image: img.design, bullets: ["Four artboards", "Comments answered in thread", "Every change a version"] },
      { type: "split", eyebrow: "Whiteboard", title: "Q1 launch plan", body: "Now, Next and Later, with stickies the agent signed and connectors that follow.", image: img.whiteboard, flip: true, bullets: ["Three sections", "Signed stickies", "Pages and subpages"] },
      { type: "split", eyebrow: "Sheet", title: "Weekly runs", body: "A training log with formulas, a colour scale and a bar chart.", image: img.sheet, bullets: ["89 functions available", "Colour scale", "Bar chart"] },
      { type: "split", eyebrow: "Slides", title: "A seed deck", body: "A purple title slide and the story in nine more.", image: img.deck, flip: true, bullets: ["Ten layouts", "Speaker notes", "PowerPoint export"] },
      cta("Make the next one."),
    ],
  },
  "agent-guide": {
    title: "Agent guide",
    description: "How to ask your agent for great artifacts in OpenRender.",
    hero: { eyebrow: "Agent guide", title: "Ask better,", italic: "get better.", sub: "Connect your agent once, then a few habits turn a vague request into a render you keep.", primary: connect, secondary: { label: "Workflows", href: "/workflows" } },
    blocks: [
      { type: "code", eyebrow: "First · connect your agent", title: "One token, one line", body: "Sign in and open Connect your agent: it makes a personal token and shows the exact line for Claude Code, Cursor or any MCP client. Your agent then builds in your hosted renders, and sees only yours.", code: `claude mcp add --transport http openrender https://openrender-site.vercel.app/api/mcp \\
  --header "Authorization: Bearer ort_your_token"` },
      { type: "steps", title: "Four", italic: "habits", items: [
        { title: "Name the type", body: "Say design, whiteboard, doc, slides, sheet or dashboard. The agent picks the right tools." },
        { title: "Say who it's for", body: "\"For a 10th-grade class\" or \"for the board\" changes everything." },
        { title: "Open the link first", body: "Watch it build. Stopping early beats fixing late." },
        { title: "Comment on the thing", body: "Pin it where it's wrong. Send a few at once." },
      ] },
      { type: "code", eyebrow: "Example", title: "A good first ask", code: "Make a whiteboard in OpenRender for our Q1 launch.\nThree sections: Now, Next, Later.\nOne sticky per task from the notes below, signed by you.\nGive me the link before you start." },
      cta("Try it", "now."),
    ],
  },
  workflows: {
    title: "Workflows",
    description: "Repeatable ways to work with your agent in OpenRender.",
    hero: { eyebrow: "Workflows", title: "Loops that", italic: "work.", sub: "Patterns people use every day with OpenRender and their agent.", primary: start, secondary: { label: "Agent guide", href: "/agent-guide" } },
    blocks: [
      { type: "grid", cols: 3, title: "Pick", italic: "a loop", items: [
        { icon: "layers", title: "Design review", body: "Agent builds three variations, you comment on each, it merges the best parts." },
        { icon: "book", title: "Doc to deck", body: "Write the doc together, then ask for a deck that follows its headings." },
        { icon: "chart", title: "Sheet to dashboard", body: "Clean the data in a sheet, then build a dashboard that reads from it." },
        { icon: "palette", title: "System first", body: "Make a design system, then every design and deck follows it." },
        { icon: "comment", title: "Comment sweep", body: "Queue comments all afternoon, send them once, review the replies." },
        { icon: "history", title: "Safe experiments", body: "Try a bold change; restore the version before if it doesn't land." },
      ] },
      cta("Start a loop."),
    ],
  },
  "vs-claude-artifacts": {
    title: "OpenRender vs Claude Artifacts",
    description: "How OpenRender compares with Claude Artifacts.",
    hero: { eyebrow: "Compare", title: "OpenRender vs", italic: "Claude Artifacts", sub: "Claude Artifacts set the bar. OpenRender copies the behaviour, not the code, and works with any agent.", primary: start, secondary: { label: "Why OpenRender", href: "/why-openrender" } },
    blocks: [
      { type: "compare", title: "Side by", italic: "side", cols: ["OpenRender", "Claude Artifacts"], rows: [
        ["Where the work lives", "Your account here, or plain files on your disk", "On claude.ai"],
        ["Who can build", "Any MCP agent, a CLI, or HTTP", "Claude"],
        ["Offline", "Yes, run it locally", "Needs a connection"],
        ["Versions", "On every type", "Not on designs, whiteboards or decks"],
        ["Price", "Free and open source (MIT)", "Part of a Claude plan"],
        ["Code", "Public on GitHub", "Closed"],
      ] },
      { type: "prose", html: "<p>We love Claude Artifacts, and Claude built OpenRender. This isn't a move away from the frontier labs; it's about keeping your own work moving whatever model or plan you're on.</p>" },
      cta("Try it", "side by side."),
    ],
  },
  "hosted-vs-local": {
    title: "Hosted vs local",
    description: "Which OpenRender is right for you.",
    hero: { eyebrow: "Compare", title: "Hosted or", italic: "local?", sub: "Same app, same files. The difference is where they live.", primary: start, secondary: local },
    blocks: [
      { type: "compare", title: "Pick what", italic: "fits", cols: ["Hosted", "Local"], rows: [
        ["Setup", "Sign up, done", "Node 20, one command"],
        ["Where renders live", "Your private account", "A folder on your disk"],
        ["Open from anywhere", "Yes", "Only where the server runs"],
        ["Works offline", "No", "Yes"],
        ["Account", "Email and password", "None"],
        ["Connect your agent", "A personal token and one line", "The plugin or a local MCP server"],
        ["Price", "Free in beta", "Free forever"],
      ] },
      cta("Start hosted,", "go local any time."),
    ],
  },
  "vibe-designing": {
    title: "Vibe designing",
    description: "Describe the feel, watch the screens arrive, steer with comments.",
    hero: { eyebrow: "Vibe designing", title: "Describe the feel.", italic: "Steer the details.", sub: "You don't need to draw a box to design a screen. Say what it should feel like, watch it arrive, and point at what's off.", primary: start, secondary: { label: "See the demo", href: "/demo" }, image: img.design },
    blocks: [
      { type: "steps", title: "The", italic: "loop", items: [
        { title: "Say the vibe", body: "\"Calm, lots of white space, one bold colour.\"" },
        { title: "Watch it land", body: "Artboards appear on the page you have open." },
        { title: "Point and comment", body: "Pin what's off. Send." },
        { title: "Keep the best", body: "Versions let you go back to any take." },
      ] },
      cta("Vibe", "something."),
    ],
  },
  security: {
    title: "Report a security issue",
    description: "How to report a vulnerability in OpenRender.",
    hero: { eyebrow: "Security", title: "Found a hole?", italic: "Tell us.", sub: "OpenRender is open source and we take reports seriously. Please report privately first." },
    blocks: [
      { type: "prose", html: `<h2>How to report</h2><p>Open a private security advisory on <a href="${GITHUB}/security/advisories/new">GitHub</a>. Include what you found, how to reproduce it and what an attacker could do with it.</p><h2>What's in scope</h2><ul><li>This website and the hosted renders</li><li>The OpenRender server, MCP server and CLI</li><li>Anything that lets one account read another's renders</li></ul><h2>What we ask</h2><p>Don't access other people's data, don't run denial-of-service tests, and give us a reasonable time to fix before you publish. We'll credit you in the release notes if you'd like.</p>` },
    ],
  },
  support: {
    title: "Support",
    description: "Get help with OpenRender.",
    hero: { eyebrow: "Support", title: "How can", italic: "we help?", sub: "Most answers are in the docs or the FAQ. For anything else, open an issue." },
    blocks: [
      { type: "grid", cols: 3, title: "Where to", italic: "look", items: [
        { icon: "book", title: "Docs", body: "Setup, the tools, and every artifact type.", href: "/docs" },
        { icon: "github", title: "GitHub issues", body: "Bugs and feature requests, in the open.", href: `${GITHUB}/issues` },
        { icon: "spark", title: "Agent guide", body: "Get more out of every ask.", href: "/agent-guide" },
      ] },
      { type: "faq", items: [
        { q: "I can't sign in.", a: "Check the email you signed up with and try again. If it still fails, open an issue on GitHub (without your password) and we'll look." },
        { q: "My agent doesn't see OpenRender.", a: "For local use, make sure the server runs on port 4321, or let the Claude Code plugin start it. Then restart your agent so it loads the MCP server." },
        { q: "Can I move renders between hosted and local?", a: "They use the same formats. Export from one and import into the other." },
      ] },
    ],
  },
  docs: {
    title: "Docs",
    description: "OpenRender documentation.",
    hero: { eyebrow: "Docs", title: "The", italic: "docs.", sub: "OpenRender's docs live with the code on GitHub: setup, the MCP tools, the CLI, the HTTP API and every file format.", primary: { label: "Open on GitHub", href: GITHUB }, secondary: { label: "Install guide", href: "/install" } },
    blocks: [
      { type: "grid", cols: 4, title: "Start", italic: "here", items: [
        { icon: "cloud", title: "Hosted MCP", body: "Your agent talks to /api/mcp with a personal token from Connect your agent. It sees only your renders.", href: "/install" },
        { icon: "plug", title: "Local MCP", body: "node mcp/server.mjs, or the Claude Code plugin. Finds the server on port 4321 or starts one." },
        { icon: "terminal", title: "CLI", body: "node bin/openrender.mjs help. OPENRENDER_URL points it at another server." },
        { icon: "code", title: "HTTP", body: "Each type has a route for edits, applied in order, all or none." },
      ] },
    ],
  },

  /* ---------------- Company ---------------- */
  about: {
    title: "About",
    description: "Why OpenRender exists and who makes it.",
    hero: { eyebrow: "About", title: "Built by agents,", italic: "for everyone's agents.", sub: "OpenRender is a free, open-source alternative to Claude Artifacts. Claude agents built it in about two weeks by studying how Artifacts behaves and writing their own version.", primary: { label: "Read the story", href: STORY }, secondary: start },
    blocks: [
      { type: "stats", items: [
        { value: "7", label: "artifact types" },
        { value: "2 wks", label: "from first commit to all seven" },
        { value: "0", label: "npm packages in the core" },
        { value: "MIT", label: "licence" },
      ] },
      { type: "prose", html: `<h2>Why it exists</h2><p>Artifacts are a wonderful way to iterate with an agent. Depending on one vendor for all of it isn't. When the tokens run out, the work stops, and only one agent can touch what you've made.</p><p>OpenRender keeps the loop and drops the lock-in. It's made by <a href="https://ravilution.ai">Ravi Autar</a> and a team of agents.</p>` },
      cta("Come build", "with us."),
    ],
  },
  contribute: {
    title: "Contribute",
    description: "Help build OpenRender.",
    hero: { eyebrow: "Contribute", title: "Open source,", italic: "open door.", sub: "OpenRender is MIT licensed and built in the open. Issues, ideas and pull requests welcome.", primary: { label: "Open GitHub", href: GITHUB }, secondary: { label: "About", href: "/about" } },
    blocks: [
      { type: "grid", cols: 3, title: "Ways to", italic: "help", items: [
        { icon: "spark", title: "Report a bug", body: "Something off? An issue with steps to reproduce is gold." },
        { icon: "code", title: "Send a pull request", body: "npm test runs the whole suite. No npm packages, Node 20 or later." },
        { icon: "heart", title: "Share what you made", body: "Show people what your agent built." },
      ] },
    ],
  },
  trust: {
    title: "Trust center",
    description: "How OpenRender protects your work.",
    hero: { eyebrow: "Trust center", title: "Trust, but", italic: "verify.", sub: "The code is public. Here's how the hosted service is set up, so you can check it yourself.", primary: { label: "Privacy & security", href: "/privacy" }, secondary: { label: "Data controls", href: "/data-controls" } },
    blocks: [
      { type: "grid", cols: 2, title: "How it's", italic: "set up", items: [
        { icon: "lock", title: "Row level security", body: "Every render row has an owner. The database only returns rows whose owner is the signed-in person." },
        { icon: "cloud", title: "Hosting", body: "The site runs on Vercel; accounts and renders are stored with Supabase." },
        { icon: "eye", title: "No trackers", body: "No analytics, ads or third-party scripts on this site." },
        { icon: "github", title: "Open code", body: "Everything that runs here is on GitHub under MIT." },
      ] },
    ],
  },
  "media-kit": {
    title: "Media kit",
    description: "OpenRender logos, colours and screenshots.",
    hero: { eyebrow: "Media kit", title: "Logos, colours", italic: "and shots.", sub: "Writing about OpenRender? Use these. Please don't change the mark's colours or shape." },
    blocks: [
      { type: "grid", cols: 4, title: "The", italic: "colours", items: [
        { title: "Blue #3D6DF2", body: "The mark and primary links." },
        { title: "Purple #7B61FF", body: "The agent, and accents." },
        { title: "Sky #4FB3F6", body: "Highlights and charts." },
        { title: "Baby blue #D9E8FF", body: "Backgrounds and fills." },
      ] },
      { type: "split", title: "Screenshots", body: "Every screenshot on this site is OpenRender itself. Grab them from the repo's docs/media folder.", image: img.gallery, cta: { label: "Open docs/media", href: `${GITHUB}/tree/main/docs/media` } },
    ],
  },

  /* ---------------- Legal ---------------- */
  terms: {
    title: "Terms",
    description: "Terms of use for the hosted OpenRender service.",
    hero: { eyebrow: "Legal", title: "Terms of", italic: "use", sub: "Draft, last updated 17 December 2026. Plain words first." },
    blocks: [
      { type: "prose", html: `<h2>The short version</h2><p>Use the hosted service to make and keep your own renders. Don't use it to harm anyone or break the law. It's free in beta and comes with no warranty.</p><h2>Your content</h2><p>What you make is yours. You give us only the permission we need to store it and show it to you.</p><h2>The software</h2><p>OpenRender's code is MIT licensed. These terms cover the hosted service, not your use of the code.</p><h2>Changes</h2><p>We may change these terms as the service grows, and we'll note the date at the top.</p>` },
    ],
  },
  "privacy-policy": {
    title: "Privacy policy",
    description: "What the hosted OpenRender service collects and why.",
    hero: { eyebrow: "Legal", title: "Privacy", italic: "policy", sub: "Draft, last updated 17 December 2026." },
    blocks: [
      { type: "prose", html: `<h2>What we collect</h2><p>Your email address and a hashed password, so you can sign in. The renders you make, so we can keep them for you.</p><h2>What we don't</h2><p>No analytics, no ad trackers, no selling data. The only cookie is your session.</p><h2>Who processes it</h2><p>Vercel hosts the site. Supabase stores accounts and renders.</p><h2>Your choices</h2><p>See <a href="/data-controls">data controls</a> to export or delete your data.</p>` },
    ],
  },
  "data-controls": {
    title: "Data controls",
    description: "Export or delete your OpenRender data.",
    hero: { eyebrow: "Legal", title: "Data", italic: "controls", sub: "Your renders, your call." },
    blocks: [
      { type: "grid", cols: 3, title: "What you", italic: "can do", items: [
        { icon: "export", title: "Export", body: "Every render exports to its own formats: HTML, JSON, Markdown, PDF and more." },
        { icon: "file", title: "Delete a render", body: "Delete it from Your renders and it's gone from storage." },
        { icon: "users", title: "Delete your account", body: "Your account and every render go together." },
      ] },
    ],
  },
};

export const pageSlugs = Object.keys(pages);
