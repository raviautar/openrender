import type { Block, Hero } from "@/components/Blocks";
import { GITHUB, STORY } from "./site";
import { TRASH_DAYS } from "./trash-days.mjs";

// agent: show the line to paste to an agent and Copy page as Markdown under the hero.
export type Page = { title: string; description: string; hero: Hero; blocks: Block[]; agent?: boolean };

// Signed in, this goes straight to /connect (CtaLink follows next=).
const connect = { label: "Make a token", href: "/signup?next=/connect" };
const local = { label: "Run it locally", href: "/local" };

const MCP_URL = "https://openrender-site.vercel.app/api/mcp";
// Each command here was run as written from an empty folder with a throwaway config (Claude Code, Codex).
const claudeAdd = `claude mcp add --transport http \\
  openrender \\
  ${MCP_URL} \\
  -H "Authorization: Bearer ort_your_token"`;
const codexAdd = `export OPENRENDER_TOKEN=ort_your_token
codex mcp add openrender \\
  --url ${MCP_URL} \\
  --bearer-token-env-var OPENRENDER_TOKEN`;
const mcpJson = `{
  "mcpServers": {
    "openrender": {
      "type": "http",
      "url": "${MCP_URL}",
      "headers": { "Authorization": "Bearer ort_your_token" }
    }
  }
}`;

export const pages: Record<string, Page> = {
  /* ---------------- Get started ---------------- */
  install: {
    title: "Install guide",
    agent: true,
    description: "Connect your agent to OpenRender, hosted or on your own machine.",
    hero: { eyebrow: "Install guide", title: "Connect your agent", sub: "Hosted: make a token and add one MCP server. Local: Node 20 or later and a clone of the repo.", primary: connect, secondary: local },
    blocks: [
      { type: "rows", rows: [
        { eyebrow: "Hosted · 1", title: "Make a token", body: "Sign in and open Connect your agent. The token acts as you and reaches only your renders.", link: { label: "Open Connect your agent", href: "/signup?next=/connect" } },
        { eyebrow: "Hosted · 2", title: "Claude Code", body: "Put your token in place of ort_your_token.", code: claudeAdd },
        { eyebrow: "Hosted · 2", title: "Codex", body: "Codex reads the token from an environment variable, so set OPENRENDER_TOKEN wherever Codex runs.", code: codexAdd },
        { eyebrow: "Hosted · 2", title: "Other MCP clients", body: "An HTTP server at this address with this header. Most clients take it in this shape.", code: mcpJson },
        { eyebrow: "Local", title: "Run it on your machine", body: "One Node process, plain files, no account. Then open localhost:4321. Your renders are kept in ~/.openrender/data.", code: "git clone https://github.com/raviautar/openrender\ncd openrender\nnode server.mjs" },
        { eyebrow: "Local · Claude Code", title: "Connect Claude Code from your clone", body: "In the same folder. It adds the MCP server and the skills, read straight from your clone, so a git pull counts from the next session. claude mcp list then shows openrender ✔ Connected.", code: 'claude plugin marketplace add "$PWD"\nclaude plugin install openrender@openrender' },
        { eyebrow: "Local · Codex", title: "Connect Codex from your clone", body: "In the same folder.", code: 'codex mcp add openrender -- node "$PWD/mcp/server.mjs"' },
        { eyebrow: "Local · without a clone", title: "Or the plugin", body: "In Claude Code. It starts OpenRender on port 4321 when it isn't running, and keeps your renders in ~/.openrender/data too.", code: "/plugin marketplace add raviautar/openrender\n/plugin install openrender@openrender" },
        { eyebrow: "Then", title: "Ask for something", body: "Your agent sends you the link. Open it to watch it fill in, edit it yourself, or pin a comment where something is off and ask your agent to read your comments.", code: "Make a sign-up flow for a running app in OpenRender." },
        { eyebrow: "Asking", title: "What helps", steps: [
          "Name the kind: design, whiteboard, doc, slides, sheet or dashboard.",
          "Say who it's for and what it's for.",
          "Open the link while it builds, and stop it early if it goes the wrong way.",
          "Pin comments where something is off, then ask your agent to read them.",
        ] },
      ] },
    ],
  },

  /* ---------------- Resources ---------------- */
  docs: {
    title: "Docs",
    agent: true,
    description: "OpenRender documentation: hosted MCP, local MCP, the CLI and the HTTP API.",
    hero: { eyebrow: "Docs", title: "Docs", sub: "Four ways to drive OpenRender. The full reference is in the repo, next to the code.", primary: { label: "Open on GitHub", href: GITHUB }, secondary: { label: "Install guide", href: "/install" } },
    blocks: [
      { type: "grid", cols: 4, title: "Ways in", items: [
        { icon: "cloud", title: "Hosted MCP", body: "Your agent talks to /api/mcp with a token from Connect your agent.", href: "/install" },
        { icon: "plug", title: "Local MCP", body: "node mcp/server.mjs, or the Claude Code plugin, on port 4321.", href: `${GITHUB}#readme` },
        { icon: "terminal", title: "CLI", body: "node bin/openrender.mjs help. OPENRENDER_URL points it at another server.", href: `${GITHUB}/blob/main/bin/openrender.mjs` },
        { icon: "code", title: "HTTP", body: "One route per kind for edits, applied in order, all or nothing.", href: `${GITHUB}/blob/main/lib/http.mjs` },
      ] },
      { type: "grid", cols: 3, title: "Also", items: [
        { icon: "layers", title: "Agent skill", body: "What your agent reads first: the loop, and the tools for each kind.", href: `${GITHUB}/blob/main/skills/openrender/SKILL.md` },
        { icon: "chart", title: "Dashboard data", body: "Dashboards read from a file, a sheet, a web address or, on your own machine, a SQLite database.", href: `${GITHUB}/blob/main/lib/dash-sources.mjs` },
        { icon: "history", title: "What's new", body: "What changed, newest first.", href: "/whats-new" },
      ] },
    ],
  },
  support: {
    title: "Support",
    description: "Get help with OpenRender.",
    hero: { eyebrow: "Support", title: "Support", sub: "Check the docs first. For a bug or a question they don't answer, open an issue on GitHub." },
    blocks: [
      { type: "grid", cols: 2, title: "Where to look", items: [
        { icon: "book", title: "Docs", body: "Setup, the tools, and every kind of render.", href: "/docs" },
        { icon: "github", title: "GitHub issues", body: "Bugs and requests, in the open.", href: `${GITHUB}/issues` },
      ] },
      { type: "faq", items: [
        { q: "I can't sign in.", a: "Ask for a new sign-in link and use the newest one: a link works once, within the hour. Still stuck? Open an issue on GitHub. There's no password." },
        { q: "My agent can't see OpenRender.", a: "Hosted: check that the token in your agent's config is one from Connect your agent. Local: check that OpenRender runs on port 4321, or let the Claude Code plugin start it. Then restart your agent." },
        { q: "Can I move renders between hosted and local?", a: "Designs and slides: export a design as a .zip or slides as PowerPoint, then import the file on the other side. A sheet goes by Excel or CSV. The other kinds stay where you made them." },
        { q: "I deleted something by accident.", a: `Deleted renders stay in the Trash for ${TRASH_DAYS} days. Open the Trash in the sidebar of Your renders and press Restore.` },
      ] },
    ],
  },
  security: {
    title: "Report a security issue",
    description: "How to report a vulnerability in OpenRender.",
    hero: { eyebrow: "Security", title: "Report a security issue", sub: "Please report it privately first, through GitHub." },
    blocks: [
      { type: "prose", html: `<h2>How to report</h2><p>Open a private security advisory on <a href="${GITHUB}/security/advisories/new">GitHub</a>. Say what you found, how to reproduce it and what someone could do with it.</p><h2>In scope</h2><ul><li>This website and the hosted renders</li><li>The OpenRender server, MCP server and CLI</li><li>Anything that lets one account read or change another account's renders</li></ul><h2>What we ask</h2><p>Don't touch other people's data, don't try to take the service down, and give us time to fix it before you publish. We credit reporters in the release notes if they want.</p>` },
    ],
  },

  /* ---------------- Project ---------------- */
  about: {
    title: "About",
    description: "What OpenRender is and who makes it.",
    hero: { eyebrow: "About", title: "About OpenRender", sub: "Open source (MIT) designs, whiteboards, docs, slides, sheets and dashboards that your coding agent reads and writes over MCP. It works like Claude Artifacts, with any agent.", primary: { label: "Code on GitHub", href: GITHUB }, secondary: { label: "Read the story", href: STORY } },
    blocks: [
      { type: "prose", html: `<h2>Who makes it</h2><p><a href="https://ravilution.ai">Ravi Autar</a>, with Claude agents writing most of the code.</p><h2>Contributing</h2><p>Issues and pull requests are welcome on <a href="${GITHUB}">GitHub</a>. It needs Node 20 or later and has no npm dependencies; <code>npm test</code> runs the tests.</p><h2>Screenshots</h2><p>The screenshots on this site are OpenRender itself. They're in <a href="${GITHUB}/tree/main/docs/media">docs/media</a> in the repo.</p>` },
    ],
  },

  /* ---------------- Legal ---------------- */
  privacy: {
    title: "Privacy",
    description: "What the hosted OpenRender service keeps, and what it never does.",
    hero: { eyebrow: "Privacy & security", title: "Privacy", sub: "Last updated 17 December 2026. The short version comes first, and each part has a plain note beside it." },
    blocks: [
      { type: "legal", short: "Only you can see your renders. Nothing is sold or tracked, and the only cookies keep you signed in and load your own pictures.", clauses: [
        { title: "What we keep", html: "<p>We store your email address so you can sign in with a link. If you sign in with Google or GitHub, we receive your email address and name from them. We store the renders you make so we can show them back to you.</p>", means: "Your email, maybe your name, and your work." },
        { title: "How it's locked", html: "<p>Every render belongs to one account. Row level security in the database means a request for a render you don't own returns nothing, even with its link. Agent tokens act on your behalf and reach only your renders.</p>", means: "Nobody else can open your renders, not even with the link." },
        { title: "What we don't do", html: "<p>This site runs no analytics, advertising or third-party tracking scripts. It sets cookies to keep you signed in and to let your own renders load their pictures, and no others. We don't sell or share your data.</p>", means: "No tracking, no ads, only the cookies your account needs." },
        { title: "Who processes it", html: "<p>Vercel hosts the site and runs its code. Supabase stores accounts and renders and sends the sign-in emails.</p>", means: "Two companies help run it, and they only touch what that needs." },
        { title: "Open code", html: `<p>The code that runs this site is public on <a href="${GITHUB}">GitHub</a> under the MIT licence.</p>`, means: "You can check all of the above in the code." },
        { title: "Your choices", html: `<p>Every render exports to its own formats. Deleted renders stay in the Trash for ${TRASH_DAYS} days, then they're gone. Delete your account and your renders go with it. Rather keep everything on your own machine? <a href="/local">Run it locally</a>: it binds to 127.0.0.1 and sends nothing anywhere.</p>`, means: "Take your work with you or delete it, any time." },
      ] },
    ],
  },
  terms: {
    title: "Terms",
    description: "Terms of use for the hosted OpenRender service.",
    hero: { eyebrow: "Legal", title: "Terms of use", sub: "Last updated 17 December 2026." },
    blocks: [
      { type: "legal", short: "Make and keep your own work here, and don't misuse it. It's free in beta and comes with no warranty.", clauses: [
        { title: "Using the service", html: "<p>You may use the hosted service to make and keep your own renders. Don't use it to break the law, to harm others or to attack the service.</p>", means: "Use it for your own work, and don't misuse it." },
        { title: "Your content", html: "<p>You own what you make. You give us only the permission we need to store it, process it and show it to you.</p>", means: "It's yours. We store it to show it to you." },
        { title: "Beta, as is", html: "<p>The hosted service is free while in beta and provided as is, without warranty. It may change or be interrupted.</p>", means: "It's free and new, so keep a copy of anything that matters." },
        { title: "The software", html: "<p>OpenRender's code is MIT licensed. These terms cover the hosted service, not your use of the code.</p>", means: "The code has its own licence." },
        { title: "Changes", html: "<p>We may change these terms as the service grows, and we'll update the date at the top.</p>", means: "If the terms change, the date at the top changes." },
      ] },
    ],
  },
  "data-controls": {
    title: "Data controls",
    description: "Export or delete your OpenRender data.",
    hero: { eyebrow: "Legal", title: "Data controls", sub: "Export your renders, or delete them or your whole account, yourself and at once.", primary: { label: "Open your renders", href: "/renders" } },
    blocks: [
      { type: "grid", cols: 3, title: "What you can do", items: [
        { icon: "export", title: "Export", body: "Every render exports to its own formats: HTML, JSON, Markdown, PDF and more.", href: "/renders" },
        { icon: "file", title: "Delete a render", body: `It goes to the Trash for ${TRASH_DAYS} days, then it's gone for good.`, href: "/trash" },
        { icon: "users", title: "Delete your account", body: "Your account, renders, files and agent tokens are deleted together.", href: "/account/delete" },
      ] },
    ],
  },
};

export const pageSlugs = Object.keys(pages);
