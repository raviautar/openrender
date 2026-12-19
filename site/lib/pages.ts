import type { Block, Hero } from "@/components/Blocks";
import { GITHUB, STORY } from "./site";
import { TRASH_DAYS } from "./trash-days.mjs";

// agent: show the line to paste to an agent and Copy page as Markdown under the hero.
export type Page = { title: string; description: string; hero: Hero; blocks: Block[]; agent?: boolean };

const img = {
  design: { src: "/media/design.webp", w: 1600, h: 857, alt: "A design with four phone screens and a comment" },
  whiteboard: { src: "/media/whiteboard.webp", w: 1440, h: 757, alt: "A whiteboard with stickies in Now, Next and Later" },
  doc: { src: "/media/doc.webp", w: 1440, h: 757, alt: "A doc with tabs and suggestions" },
  deck: { src: "/media/deck.webp", w: 1440, h: 757, alt: "A deck with a purple title slide" },
  sheet: { src: "/media/sheet.webp", w: 1440, h: 757, alt: "A sheet of weekly runs with a bar chart" },
  dash: { src: "/media/dash.webp", w: 1440, h: 757, alt: "A dashboard where every number shows its source" },
  ds: { src: "/media/ds.webp", w: 1440, h: 757, alt: "A design system with colours, type and components" },
  gallery: { src: "/media/gallery.webp", w: 1440, h: 757, alt: "The OpenRender home page, with every render" },
};

const start = { label: "Start free", href: "/signup" };
// Signed in, this goes straight to /connect (CtaLink follows next=).
const connect = { label: "Get your agent token", href: "/signup?next=/connect" };
const local = { label: "Run it locally", href: "/local" };
const cta = (title: string, italic?: string, body?: string): Block => ({ type: "cta", title, italic, body });

const MCP_URL = "https://openrender-site.vercel.app/api/mcp";
const claudeAdd = `claude mcp add --transport http openrender \\
  ${MCP_URL} \\
  --header "Authorization: Bearer ort_your_token"`;
const mcpJson = `{
  "mcpServers": {
    "openrender": {
      "type": "http",
      "url": "${MCP_URL}",
      "headers": { "Authorization": "Bearer ort_your_token" }
    }
  }
}`;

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
    { type: "grid", eyebrow: "Go on, try one", title: "Things to ask", italic: "your agent", cols: 3, items: prompts.map((p) => ({ icon: "spark", ...p })) },
    cta("Ask once.", "Watch it render.", "Free to start. Your renders are yours and nobody else's."),
  ],
});

export const pages: Record<string, Page> = {
  /* ---------------- Get started ---------------- */
  "why-openrender": {
    title: "Why OpenRender",
    description: "Keep the fun way of working with agents, skip the lock-in.",
    hero: { eyebrow: "Why OpenRender", title: "Keep the magic.", italic: "Lose the lock-in.", sub: "Watching an agent build something live is the best way to work with one. We kept that bit, let any agent do it, and left your work in files you actually own.", primary: start, secondary: { label: "Compare with Claude Artifacts", href: "/vs-claude-artifacts" } },
    blocks: [
      { type: "grid", title: "Four reasons", italic: "folks switch", cols: 2, items: [
        { icon: "plug", title: "Bring any agent", body: "Claude Code, Claude Desktop, Cursor, Codex, or anything that speaks MCP. A shell script works too. We don't judge." },
        { icon: "history", title: "Undo for everything", body: "Designs, whiteboards and decks keep their history, with who changed what. Go back any time." },
        { icon: "file", title: "Plain old files", body: "JSON, HTML and Markdown. Read them, back them up, put them in git. No mystery formats." },
        { icon: "globe", title: "Online or on your laptop", body: "Sign in and keep renders online, or run one Node process at home. Same app either way." },
      ] },
      { type: "quote", text: "Sometimes the quickest way off a tool is to have that tool build its own replacement.", by: "From the OpenRender story" },
      cta("Give it", "a spin."),
    ],
  },
  install: {
    title: "Install guide",
    agent: true,
    description: "Hook your agent up to OpenRender in about a minute, hosted or on your own machine.",
    hero: { eyebrow: "Install guide", title: "Up and running", italic: "before your coffee cools.", sub: "Hosted: grab a token, paste one line, done. Local: Node 20 and one command. Pick whichever makes you happier.", primary: connect, secondary: { label: "Hosted or local?", href: "/hosted-vs-local" } },
    blocks: [
      { type: "rows", rows: [
        { eyebrow: "Hosted · 1", title: "Grab your token", body: "Sign in and open Connect your agent. The token acts as you, so your agent only ever sees your own renders.", link: { label: "Open Connect your agent", href: "/signup?next=/connect" } },
        { eyebrow: "Hosted · 2", title: "Tell Claude Code about it", body: "Swap ort_your_token for the real thing and paste.", code: claudeAdd },
        { eyebrow: "Hosted · or", title: "Any other MCP client", body: "Cursor, Claude Desktop and friends: drop this in the client's MCP config.", code: mcpJson },
        { eyebrow: "Local", title: "Run it on your machine", body: "One Node process, plain files, no account. Then open localhost:4321.", code: "git clone https://github.com/raviautar/openrender\ncd openrender\nnode server.mjs" },
        { eyebrow: "Local · Claude Code", title: "Or grab the plugin", body: "It finds OpenRender on port 4321, and starts it if nobody's home.", code: "/plugin marketplace add raviautar/openrender\n/plugin install openrender@openrender" },
        { eyebrow: "Then", title: "Ask for something fun", body: "Your agent hands you a link. Open it, grab a snack, watch.", code: "Make a sign-up flow for a running app in OpenRender." },
      ] },
      cta("Your agent,", "your renders."),
    ],
  },

  /* ---------------- Use cases ---------------- */
  developers: persona("Developers", "Architecture you can", "actually click.", "Ask your coding agent for a system diagram, a spec or a test dashboard, and it shows up next to your code, live.", [
    { title: "Diagrams that", italic: "don't go stale", body: "Your agent already knows the codebase. Have it draw the services or the request path on a whiteboard, then redraw it when the code moves.", bullets: ["Arrows that follow along", "A section per service", "A version for every change"], image: "whiteboard" },
    { title: "Specs your agent", italic: "can edit", body: "Write the design doc together. The agent suggests changes to your words instead of steamrolling them.", bullets: ["Suggesting mode", "A tab per component", "Markdown out for the repo"], image: "doc" },
  ], [
    { title: "Map the request path", body: "Draw how a sign-in request moves through this repo, one section per service." },
    { title: "Write the RFC", body: "Draft an RFC for moving sessions to the edge, with a risks tab." },
    { title: "Chart the slow tests", body: "Make a dashboard of test run times from this CSV." },
  ]),
  designers: persona("Designers", "Ten screen ideas", "before lunch.", "Ask for a flow, get artboards with real HTML inside, pin comments right on the pixels, and watch them get fixed.", [
    { title: "Real HTML,", italic: "real prototypes", body: "Every artboard is HTML, so it clicks through like the real thing and you can tweak it by hand.", bullets: ["Click-through prototypes", "Takes side by side", "Hand edits the agent respects"], image: "design" },
    { title: "One system,", italic: "everywhere", body: "Put your colours, type and components in a design system. Designs, decks and dashboards follow every change live.", bullets: ["Tokens and components", "Live updates", "Shared across every type"], image: "ds" },
  ], [
    { title: "Three moods", body: "Give me three versions of this onboarding screen: calm, bold and a bit silly." },
    { title: "Make the system", body: "Turn these screens into a design system with tokens for colour, type and spacing." },
    { title: "Fix my notes", body: "Read my pinned comments and make the changes." },
  ]),
  "product-managers": persona("Product managers", "From napkin to plan", "before standup.", "Roadmaps on a whiteboard, the PRD in a doc, the numbers on a dashboard, all built while you sip something.", [
    { title: "Plans that", italic: "lay themselves out", body: "Ask for Now, Next and Later. The agent fills it with signed stickies, then reshuffles when you drag things around.", bullets: ["Sections and stickies", "A shared timer", "Comments straight to the agent"], image: "whiteboard" },
    { title: "Numbers with", italic: "receipts", body: "Every number on a dashboard says where it came from: a file, a sheet, a web address or a database.", bullets: ["A source on every number", "Sheets with pivots", "Excel and CSV in"], image: "dash" },
  ], [
    { title: "Plan the quarter", body: "Lay out next quarter as Now, Next and Later from these notes." },
    { title: "Write the PRD", body: "Write a PRD for saved searches with a tab for open questions." },
    { title: "Weekly numbers", body: "Build a dashboard of sign-ups and churn from this sheet." },
  ]),
  founders: persona("Founders", "The pitch, the plan", "and the numbers.", "A deck for Monday, a model for the board and a landing page sketch, made by your agent and kept in files you own.", [
    { title: "Decks that", italic: "present nicely", body: "Ten layouts, speaker notes and a presenter view. PDF or PowerPoint when the investor asks.", bullets: ["Presenter view", "Speaker notes", "PDF, PNG, PowerPoint"], image: "deck" },
    { title: "A model you", italic: "can trust", body: "A real formula engine with 508 functions, tables, charts and pivots. No mystery maths.", bullets: ["508 functions", "Charts and pivots", "Excel in and out"], image: "sheet" },
  ], [
    { title: "Seed deck", body: "Make a 10-slide seed deck from this one-pager." },
    { title: "Runway model", body: "Build a runway sheet with three hiring scenarios." },
    { title: "Landing sketch", body: "Design a landing page for this product in two directions." },
  ]),
  writers: persona("Writers", "An agent that", "respects your words.", "Drafts, outlines and edits in a doc you both type in. It suggests, you decide. Always.", [
    { title: "Suggestions,", italic: "not overwrites", body: "When the agent wants to change your words, it asks nicely. Accept or reject, line by line.", bullets: ["Suggesting mode", "Notes in the margin", "Versions to go back to"], image: "doc" },
    { title: "Outline on", italic: "a whiteboard", body: "Chapters as stickies. Drag them around, then have the agent turn the board into a doc.", bullets: ["A sticky per scene", "A section per act", "Board to doc"], image: "whiteboard" },
  ], [
    { title: "Trim it", body: "Suggest cuts to make this essay 20% shorter without losing the argument." },
    { title: "Outline the book", body: "Put these chapter ideas on a whiteboard in three acts." },
    { title: "Ship it", body: "Export the final draft to Word." },
  ]),
  students: persona("Students & teachers", "Study notes that", "draw themselves.", "Turn a lecture into a doc, a topic into a mind map and a project into a deck. Free, and open source.", [
    { title: "Concept maps,", italic: "fast", body: "Ask for the causes of the French Revolution as a map. The arrows follow as you rearrange.", bullets: ["Stickies and arrows", "A page per topic", "A shared timer for study sprints"], image: "whiteboard" },
    { title: "Present", italic: "without the nerves", body: "Build the deck, write speaker notes, then present with a proper presenter view.", bullets: ["Speaker notes", "Presenter view", "PDF export"], image: "deck" },
  ], [
    { title: "Map a topic", body: "Make a concept map of photosynthesis for a 10th-grade class." },
    { title: "Science report", body: "Turn these measurements into a sheet with a chart and a short doc." },
    { title: "Class deck", body: "Make a 6-slide deck on the water cycle with speaker notes." },
  ]),
  analysts: persona("Analysts", "Dashboards that", "show their work.", "Every number says where it came from. Sheets with real formulas. Your agent does the plumbing.", [
    { title: "A source on", italic: "every number", body: "Dashboards read from a file, a sheet, a web address or, on your own machine, a SQLite database, and say so on each tile.", bullets: ["Files, sheets, URLs", "Live when the source changes", "Comments on a tile"], image: "dash" },
    { title: "A sheet that", italic: "keeps up", body: "Tables, filters, pivots and conditional formats, with Excel and CSV in and out.", bullets: ["508 functions", "Pivot tables", "Conditional formats"], image: "sheet" },
  ], [
    { title: "Weekly KPIs", body: "Build a dashboard of these five KPIs from the CSV, one tile each." },
    { title: "Pivot it", body: "Pivot sales by region and month, and chart it." },
    { title: "Explain it", body: "Write a one-page doc on what changed this week, in plain words." },
  ]),
  accessibility: {
    title: "Accessibility",
    description: "Make things just by asking. OpenRender works with voice, keyboards and screen readers.",
    hero: { eyebrow: "Accessibility", title: "Make things", italic: "just by asking.", sub: "When dragging boxes is a pain, describing them isn't. Your agent builds the design, the board or the deck, and you steer with words.", primary: start, secondary: local },
    blocks: [
      { type: "grid", title: "Built to be", italic: "reachable", cols: 3, items: [
        { icon: "mic", title: "Pairs with dictation", body: "Talk to your agent with any dictation app and watch the thing appear as you speak." },
        { icon: "terminal", title: "Keyboard first", body: "Every editor has shortcuts, and the agent can do anything the mouse can." },
        { icon: "comment", title: "Roughly right is fine", body: "Pin a comment more or less where you mean. The agent works out the rest." },
      ] },
      cta("Ask once.", "Watch it render."),
    ],
  },

  /* ---------------- Resources ---------------- */
  showcase: {
    title: "Showcase",
    description: "Things people and their agents made in OpenRender.",
    hero: { eyebrow: "Showcase", title: "Look what", italic: "we made.", sub: "Every one of these was built by an agent while someone watched, then polished with a comment or two.", primary: start, secondary: local },
    blocks: [
      { type: "split", eyebrow: "Design", title: "Stride: a running app", body: "Four sign-up screens, two rounds of comments, one much bolder headline.", image: img.design, bullets: ["Four artboards", "Comments answered in place", "Every change a version"] },
      { type: "split", eyebrow: "Whiteboard", title: "Q1 launch plan", body: "Now, Next and Later, with stickies the agent signed and arrows that keep up.", image: img.whiteboard, flip: true, bullets: ["Three sections", "Signed stickies", "Pages and subpages"] },
      { type: "split", eyebrow: "Sheet", title: "Weekly runs", body: "A training log with formulas, a colour scale and a bar chart. Legs not included.", image: img.sheet, bullets: ["508 functions on tap", "Colour scale", "Bar chart"] },
      { type: "split", eyebrow: "Slides", title: "A seed deck", body: "A purple title slide and the whole story in nine more.", image: img.deck, flip: true, bullets: ["Ten layouts", "Speaker notes", "PowerPoint export"] },
      cta("Make the", "next one."),
    ],
  },
  "agent-guide": {
    title: "Agent guide",
    agent: true,
    description: "Connect your agent, then four little habits for great renders.",
    hero: { eyebrow: "Agent guide", title: "Ask better,", italic: "get better.", sub: "Connect once. Then four tiny habits turn a vague ask into something you'll actually keep.", primary: connect, secondary: { label: "Workflows", href: "/workflows" } },
    blocks: [
      { type: "rows", rows: [
        { eyebrow: "First", title: "Connect your agent", body: "Grab a token on Connect your agent, then paste one line. Your agent builds in your renders and only ever sees yours.", code: claudeAdd },
        { eyebrow: "Habits", title: "Four that help", steps: [
          "Name the type: design, whiteboard, doc, slides, sheet or dashboard.",
          "Say who it's for. \"For the board\" and \"for my nan\" get very different slides.",
          "Open the link first and watch it build. Stopping early beats fixing late.",
          "Pin comments where it's off, then send them all at once.",
        ] },
        { eyebrow: "Example", title: "A good first ask", body: "Short, typed, with an audience and a shape.", code: "Make a whiteboard in OpenRender for our Q1 launch.\nThree sections: Now, Next, Later.\nOne sticky per task from the notes below.\nGive me the link before you start." },
      ] },
      cta("Try it", "now."),
    ],
  },
  workflows: {
    title: "Workflows",
    description: "Loops people run every day with OpenRender and their agent.",
    hero: { eyebrow: "Workflows", title: "Loops that", italic: "just work.", sub: "Little routines people use every day with OpenRender and their agent. Steal freely.", primary: start, secondary: { label: "Agent guide", href: "/agent-guide" } },
    blocks: [
      { type: "grid", cols: 3, title: "Pick", italic: "a loop", items: [
        { icon: "layers", title: "Design review", body: "The agent makes three takes, you comment on each, it mashes the best bits together." },
        { icon: "book", title: "Doc to deck", body: "Write the doc together, then ask for a deck that follows its headings." },
        { icon: "chart", title: "Sheet to dashboard", body: "Tidy the data in a sheet, then build a dashboard that reads from it." },
        { icon: "palette", title: "System first", body: "Make a design system once, and every design and deck falls in line." },
        { icon: "comment", title: "Comment sweep", body: "Collect comments all afternoon, send them in one go, read the replies with tea." },
        { icon: "history", title: "Brave experiments", body: "Try the wild idea. If it flops, restore the version before. No harm done." },
      ] },
      cta("Start", "a loop."),
    ],
  },
  "vs-claude-artifacts": {
    title: "OpenRender vs Claude Artifacts",
    description: "How OpenRender compares with Claude Artifacts.",
    hero: { eyebrow: "Compare", title: "OpenRender vs", italic: "Claude Artifacts", sub: "Claude Artifacts set the bar, and we're fans. OpenRender copies the behaviour, not the code, and lets any agent play.", primary: start, secondary: { label: "Why OpenRender", href: "/why-openrender" } },
    blocks: [
      { type: "compare", title: "Side by", italic: "side", cols: ["OpenRender", "Claude Artifacts"], rows: [
        ["Where the work lives", "Your account here, or plain files on your disk", "On claude.ai"],
        ["Who can build", "Any MCP agent, a CLI, or plain HTTP", "Claude"],
        ["Offline", "Yep, run it locally", "Needs a connection"],
        ["Versions", "On every type", "Not on designs, whiteboards or decks"],
        ["Price", "Free and open source (MIT)", "Part of a Claude plan"],
        ["Code", "Public on GitHub", "Closed"],
      ] },
      { type: "prose", html: "<p>We love Claude Artifacts, and Claude built OpenRender. This isn't a breakup with the big labs. It's about keeping your own work moving, whatever model or plan you're on today.</p>" },
      cta("Try them", "side by side."),
    ],
  },
  "hosted-vs-local": {
    title: "Hosted vs local",
    description: "Which OpenRender suits you.",
    hero: { eyebrow: "Compare", title: "Hosted or", italic: "local?", sub: "Same app, same files. The only question is where they live.", primary: start, secondary: local },
    blocks: [
      { type: "compare", title: "Pick what", italic: "fits", cols: ["Hosted", "Local"], rows: [
        ["Setup", "Sign in, done", "Node 20, one command"],
        ["Where renders live", "Your private account", "A folder on your disk"],
        ["Open from anywhere", "Yes", "Wherever OpenRender runs"],
        ["Works offline", "No", "Yes"],
        ["Account", "Google or an emailed link, no password", "None at all"],
        ["Connect your agent", "A personal token and one line", "The plugin or a local MCP server"],
        ["Price", "Free in beta", "Free forever"],
      ] },
      cta("Start hosted,", "go local any time."),
    ],
  },
  "vibe-designing": {
    title: "Vibe designing",
    description: "Describe the feel, watch the screens arrive, steer with comments.",
    hero: { eyebrow: "Vibe designing", title: "Describe the vibe.", italic: "Point at the details.", sub: "No need to draw a single box. Say how it should feel, watch it land, and point at whatever's off.", primary: start, secondary: { label: "See the demo", href: "/demo" }, image: img.design },
    blocks: [
      { type: "steps", title: "The", italic: "loop", items: [
        { title: "Say the vibe", body: "\"Calm, loads of white space, one loud colour.\"" },
        { title: "Watch it land", body: "Artboards pop up on the page you have open." },
        { title: "Point and comment", body: "Pin what's off. Hit send." },
        { title: "Keep the best", body: "Every take is a version, so nothing's ever lost." },
      ] },
      cta("Go vibe", "something."),
    ],
  },
  security: {
    title: "Report a security issue",
    description: "How to report a vulnerability in OpenRender.",
    hero: { eyebrow: "Security", title: "Found a hole?", italic: "Tell us first.", sub: "OpenRender is open source and we take every report seriously, even on a Friday. Please report it privately first." },
    blocks: [
      { type: "prose", html: `<h2>How to report</h2><p>Open a private security advisory on <a href="${GITHUB}/security/advisories/new">GitHub</a>. Tell us what you found, how to reproduce it and what a baddie could do with it.</p><h2>What's in scope</h2><ul><li>This website and the hosted renders</li><li>The OpenRender server, MCP server and CLI</li><li>Anything that lets one account peek at another's renders</li></ul><h2>What we ask</h2><p>Don't touch other people's data, don't try to knock the service over, and give us a fair chance to fix it before you publish. We'll happily credit you in the release notes.</p>` },
    ],
  },
  support: {
    title: "Support",
    description: "Get help with OpenRender.",
    hero: { eyebrow: "Support", title: "Stuck?", italic: "We've got you.", sub: "Most answers live in the docs or the FAQ. For anything else, open an issue and a human (or a very polite agent) will look." },
    blocks: [
      { type: "grid", cols: 3, title: "Where to", italic: "look", items: [
        { icon: "book", title: "Docs", body: "Setup, the tools, and every kind of render.", href: "/docs" },
        { icon: "github", title: "GitHub issues", body: "Bugs and wishes, out in the open.", href: `${GITHUB}/issues` },
        { icon: "spark", title: "Agent guide", body: "Get more out of every ask.", href: "/agent-guide" },
      ] },
      { type: "faq", items: [
        { q: "I can't sign in.", a: "Check the inbox you used and ask for a fresh link: they expire after a while. Still stuck? Open an issue on GitHub and we'll dig in. No password ever needed." },
        { q: "My agent can't see OpenRender.", a: "Hosted: check the token in your agent's config is the one on Connect your agent. Local: make sure OpenRender is running on port 4321, or let the Claude Code plugin start it. Then restart your agent." },
        { q: "Can I move renders between hosted and local?", a: "Designs and slides, yep: export a design as a .zip or slides as PowerPoint, then import the file on the other side. A sheet goes by Excel or CSV. The other kinds stay where you made them, for now." },
        { q: "I deleted something by accident.", a: `Phew moment: deleted renders wait in the Trash for ${TRASH_DAYS} days. Open the Trash (in the sidebar of Your renders) and press Restore.` },
      ] },
    ],
  },
  docs: {
    title: "Docs",
    agent: true,
    description: "OpenRender documentation: hosted MCP, local MCP, the CLI and the HTTP API.",
    hero: { eyebrow: "Docs", title: "The", italic: "docs.", sub: "Four ways in. The full reference lives with the code on GitHub, and it's friendlier than it sounds.", primary: { label: "Open on GitHub", href: GITHUB }, secondary: { label: "Install guide", href: "/install" } },
    blocks: [
      { type: "grid", cols: 4, title: "Start", italic: "here", items: [
        { icon: "cloud", title: "Hosted MCP", body: "Your agent talks to /api/mcp with a token from Connect your agent.", href: "/install" },
        { icon: "plug", title: "Local MCP", body: "node mcp/server.mjs, or the Claude Code plugin, on port 4321.", href: `${GITHUB}#readme` },
        { icon: "terminal", title: "CLI", body: "node bin/openrender.mjs help. OPENRENDER_URL points it elsewhere.", href: `${GITHUB}/blob/main/bin/openrender.mjs` },
        { icon: "code", title: "HTTP", body: "One route per type for edits, applied in order, all or nothing.", href: `${GITHUB}/blob/main/lib/http.mjs` },
      ] },
      { type: "grid", cols: 4, title: "Then", italic: "these", items: [
        { icon: "spark", title: "Agent guide", body: "Connect once, then four habits for better renders.", href: "/agent-guide" },
        { icon: "book", title: "Install", body: "Hosted with a token, or local with one command.", href: "/install" },
        { icon: "layers", title: "Agent skill", body: "What your agent reads first: the loop and the tools for each type.", href: `${GITHUB}/blob/main/skills/openrender/SKILL.md` },
        { icon: "history", title: "What's new", body: "What changed lately, newest first.", href: "/whats-new" },
      ] },
    ],
  },

  /* ---------------- Company ---------------- */
  about: {
    title: "About",
    description: "Why OpenRender exists and who makes it.",
    hero: { eyebrow: "About", title: "Built by agents,", italic: "for everyone's agents.", sub: "OpenRender is a free, open-source alternative to Claude Artifacts. Claude agents built it in about two weeks by watching how Artifacts behaves and writing their own version.", primary: { label: "Read the story", href: STORY }, secondary: start },
    blocks: [
      { type: "stats", items: [
        { value: "7", label: "kinds of render" },
        { value: "2 wks", label: "from first commit to all seven" },
        { value: "0", label: "npm packages in the core" },
        { value: "MIT", label: "licence, so go wild" },
      ] },
      { type: "prose", html: `<h2>Why it exists</h2><p>Building things live with an agent is a joy. Leaning on one vendor for all of it isn't: when the tokens run out the work stops, and only one agent can touch what you made.</p><p>OpenRender keeps the joy and drops the lock-in. It's made by <a href="https://ravilution.ai">Ravi Autar</a> and a small crew of very hard-working agents.</p>` },
      cta("Come build", "with us."),
    ],
  },
  contribute: {
    title: "Contribute",
    description: "Help build OpenRender.",
    hero: { eyebrow: "Contribute", title: "Open source,", italic: "door's open.", sub: "OpenRender is MIT licensed and built in the open. Issues, ideas and pull requests all very welcome.", primary: { label: "Open GitHub", href: GITHUB }, secondary: { label: "About", href: "/about" } },
    blocks: [
      { type: "grid", cols: 3, title: "Ways to", italic: "help", items: [
        { icon: "spark", title: "Report a bug", body: "Something off? An issue with steps to reproduce is pure gold." },
        { icon: "code", title: "Send a pull request", body: "npm test runs the whole suite. No npm packages, Node 20 or later." },
        { icon: "heart", title: "Show off", body: "Share what your agent made. We love seeing it." },
      ] },
    ],
  },
  trust: {
    title: "Trust center",
    description: "How OpenRender looks after your work.",
    hero: { eyebrow: "Trust center", title: "Trust, but", italic: "check.", sub: "The code is public, so you don't have to take our word for it. Here's how the hosted service is set up.", primary: { label: "Privacy", href: "/privacy" }, secondary: { label: "Data controls", href: "/data-controls" } },
    blocks: [
      { type: "grid", cols: 2, title: "How it's", italic: "set up", items: [
        { icon: "lock", title: "Row level security", body: "Every render has an owner. The database only hands rows to the person who owns them." },
        { icon: "cloud", title: "Hosting", body: "The site runs on Vercel; accounts and renders live with Supabase." },
        { icon: "eye", title: "No trackers", body: "No analytics, ads or third-party scripts here. Promise." },
        { icon: "github", title: "Open code", body: "Everything that runs here is on GitHub under MIT." },
      ] },
    ],
  },
  "media-kit": {
    title: "Media kit",
    description: "OpenRender logos, colours and screenshots.",
    hero: { eyebrow: "Media kit", title: "Logos, colours", italic: "and shots.", sub: "Writing about OpenRender? Lovely. Help yourself, and please keep the mark's shape and colours as they are." },
    blocks: [
      { type: "grid", cols: 4, title: "The", italic: "colours", items: [
        { title: "Blue #3D6DF2", body: "The mark and the main links." },
        { title: "Purple #7B61FF", body: "The agent, and little accents." },
        { title: "Sky #4FB3F6", body: "Highlights and charts." },
        { title: "Baby blue #D9E8FF", body: "Backgrounds and soft fills." },
      ] },
      { type: "split", title: "Screenshots", body: "Every screenshot on this site is OpenRender itself. Grab them from the repo's docs/media folder.", image: img.gallery, cta: { label: "Open docs/media", href: `${GITHUB}/tree/main/docs/media` } },
    ],
  },

  /* ---------------- Legal ---------------- */
  privacy: {
    title: "Privacy",
    description: "What the hosted OpenRender service keeps, and what it never does.",
    hero: { eyebrow: "Privacy & security", title: "Your renders", italic: "stay yours.", sub: "Last updated 17 December 2026. The short version comes first, and each bit has a plain note beside it." },
    blocks: [
      { type: "legal", short: "Only you can see your renders. Nothing is sold or tracked, and the only cookies keep you signed in and load your own pictures.", clauses: [
        { title: "What we keep", html: "<p>We store your email address so you can sign in with a link. If you sign in with Google or GitHub, we receive your email address and name from them. We store the renders you make so we can show them back to you.</p>", means: "Your email, maybe your name, and your work. That's it." },
        { title: "How it's locked", html: "<p>Every render belongs to one account. Row level security in the database means a request for a render you don't own returns nothing, even with its link. Agent tokens act on your behalf and reach only your renders.</p>", means: "Nobody else can open your renders, not even with the link." },
        { title: "What we don't do", html: "<p>This site runs no analytics, advertising or third-party tracking scripts. It sets cookies to keep you signed in and to let your own renders load their pictures, and no others. We don't sell or share your data.</p>", means: "No tracking, no ads, just the cookies your account needs (not the tasty kind)." },
        { title: "Who processes it", html: "<p>Vercel hosts the site and runs its code. Supabase stores accounts and renders and sends the sign-in emails.</p>", means: "Two companies help run it, and they only touch what that needs." },
        { title: "Your choices", html: `<p>Every render exports to its own formats. Deleted renders stay in the Trash for ${TRASH_DAYS} days, then they're gone. Delete your account and your renders go with it. Rather keep everything on your own machine? <a href="/local">Run it locally</a>: it binds to 127.0.0.1 and sends nothing anywhere.</p>`, means: "Take your work with you or delete it, any time." },
      ] },
    ],
  },
  terms: {
    title: "Terms",
    description: "Terms of use for the hosted OpenRender service.",
    hero: { eyebrow: "Legal", title: "Terms of", italic: "use.", sub: "Last updated 17 December 2026. Short, we promise." },
    blocks: [
      { type: "legal", short: "Make and keep your own work here, and don't misuse it. It's free in beta and comes with no warranty.", clauses: [
        { title: "Using the service", html: "<p>You may use the hosted service to make and keep your own renders. Don't use it to break the law, to harm others or to attack the service.</p>", means: "Make cool stuff. Don't be a menace." },
        { title: "Your content", html: "<p>You own what you make. You give us only the permission we need to store it, process it and show it to you.</p>", means: "It's yours. We just keep it safe for you." },
        { title: "Beta, as is", html: "<p>The hosted service is free while in beta and provided as is, without warranty. It may change or be interrupted.</p>", means: "It's free and new, so keep a copy of anything precious." },
        { title: "The software", html: "<p>OpenRender's code is MIT licensed. These terms cover the hosted service, not your use of the code.</p>", means: "The code's yours to use too, under its own licence." },
        { title: "Changes", html: "<p>We may change these terms as the service grows, and we'll update the date at the top.</p>", means: "If the rules change, the date up top changes." },
      ] },
    ],
  },
  "data-controls": {
    title: "Data controls",
    description: "Export or delete your OpenRender data.",
    hero: { eyebrow: "Legal", title: "Your data,", italic: "your call.", sub: "Take it with you, tidy it up, or wave it all goodbye. No forms, no waiting.", primary: { label: "Open your renders", href: "/renders" } },
    blocks: [
      { type: "grid", cols: 3, title: "What you", italic: "can do", items: [
        { icon: "export", title: "Export", body: "Every render exports to its own formats: HTML, JSON, Markdown, PDF and more.", href: "/renders" },
        { icon: "file", title: "Delete a render", body: `It goes to the Trash for ${TRASH_DAYS} days in case you change your mind, then it's gone for good.`, href: "/trash" },
        { icon: "users", title: "Delete your account", body: "Your account, renders, files and agent tokens all go together. Sad, but your call.", href: "/account/delete" },
      ] },
    ],
  },
};

export const pageSlugs = Object.keys(pages);
