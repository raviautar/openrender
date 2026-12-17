import type { Block, Hero } from "@/components/Blocks";
import { GITHUB, STORY } from "./site";

// agent: show the line to paste to an agent and Copy page as Markdown under the hero.
export type Page = { title: string; description: string; hero: Hero; blocks: Block[]; agent?: boolean };

// Signed in, this goes straight to /connect (CtaLink follows next=).
const connect = { label: "Get your agent token", href: "/signup?next=/connect" };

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

export const pages: Record<string, Page> = {
  install: {
    title: "Install",
    description: "Connect your agent to OpenRender in a minute, hosted or on your own machine.",
    hero: { eyebrow: "Install", title: "Connect your agent", italic: "in a minute.", sub: "Hosted needs a token and one line. Local needs Node 20 and one command.", primary: connect },
    blocks: [
      { type: "rows", rows: [
        { eyebrow: "Hosted · 1", title: "Get your token", body: "Sign in and open Connect your agent. The token acts as you, so your agent only sees your renders.", link: { label: "Open Connect your agent", href: "/signup?next=/connect" } },
        { eyebrow: "Hosted · 2", title: "Add it to Claude Code", body: "Paste your token in place of ort_your_token.", code: claudeAdd },
        { eyebrow: "Hosted · or", title: "Any other MCP client", body: "Cursor, Claude Desktop and the rest: add this to the client's MCP config.", code: mcpJson },
        { eyebrow: "Local", title: "Run it on your machine", body: "One Node process, plain files, no account. Then open localhost:4321.", code: "git clone https://github.com/raviautar/openrender\ncd openrender\nnode server.mjs" },
        { eyebrow: "Local · Claude Code", title: "Or as a plugin", body: "It uses the server on port 4321, and starts one when none is running.", code: "/plugin marketplace add raviautar/openrender\n/plugin install openrender@openrender" },
        { eyebrow: "Then", title: "Ask for something", body: "Your agent gives you a link. Open it and watch.", code: "Make a sign-up flow for a running app in OpenRender." },
      ] },
    ],
  },
  "agent-guide": {
    title: "Agent guide",
    agent: true,
    description: "Connect your agent, then four habits for great renders.",
    hero: { eyebrow: "Agent guide", title: "Ask better,", italic: "get better.", sub: "Connect once. Then four habits turn a vague ask into a render you keep.", primary: connect },
    blocks: [
      { type: "rows", rows: [
        { eyebrow: "First", title: "Connect your agent", body: "Get a token on Connect your agent, then add one line. Your agent builds in your renders and sees only yours.", code: claudeAdd },
        { eyebrow: "Habits", title: "Four that help", steps: [
          "Name the type: design, whiteboard, doc, slides, sheet or dashboard.",
          "Say who it's for. \"For the board\" changes everything.",
          "Open the link first and watch it build.",
          "Pin comments where it's wrong, then send them together.",
        ] },
        { eyebrow: "Example", title: "A good first ask", body: "Short, typed, with an audience and a structure.", code: "Make a whiteboard in OpenRender for our Q1 launch.\nThree sections: Now, Next, Later.\nOne sticky per task from the notes below.\nGive me the link before you start." },
      ] },
    ],
  },
  docs: {
    title: "Docs",
    agent: true,
    description: "OpenRender documentation: hosted MCP, local MCP, the CLI and the HTTP API.",
    hero: { eyebrow: "Docs", title: "The", italic: "docs.", sub: "Four ways in. The full reference lives with the code on GitHub.", primary: { label: "Open on GitHub", href: GITHUB } },
    blocks: [
      { type: "grid", cols: 4, items: [
        { icon: "cloud", title: "Hosted MCP", body: "Your agent talks to /api/mcp with a token from Connect your agent.", href: "/install" },
        { icon: "plug", title: "Local MCP", body: "node mcp/server.mjs, or the Claude Code plugin, on port 4321.", href: `${GITHUB}#readme` },
        { icon: "terminal", title: "CLI", body: "node bin/openrender.mjs help. OPENRENDER_URL points it elsewhere.", href: `${GITHUB}/blob/main/bin/openrender.mjs` },
        { icon: "code", title: "HTTP", body: "One route per type for edits, applied in order, all or none.", href: `${GITHUB}/blob/main/lib/http.mjs` },
      ] },
      { type: "grid", cols: 4, items: [
        { icon: "spark", title: "Agent guide", body: "Connect once, then four habits for better renders.", href: "/agent-guide" },
        { icon: "book", title: "Install", body: "Hosted with a token, or local with one command.", href: "/install" },
        { icon: "layers", title: "Agent skill", body: "What your agent reads first: the loop and the tools for each type.", href: `${GITHUB}/blob/main/skills/openrender/SKILL.md` },
        { icon: "history", title: "What's new", body: "What changed, newest first.", href: "/whats-new" },
      ] },
    ],
  },
  about: {
    title: "About",
    description: "Why OpenRender exists and who makes it.",
    hero: { eyebrow: "About", title: "Built by agents,", italic: "for your agent.", sub: "OpenRender is a free, open-source place where any agent makes designs, docs and more while you watch and edit." },
    blocks: [
      { type: "prose", html: `<h2>Why it exists</h2><p>Working with an agent on a live artifact is the best way to iterate. Depending on one vendor for all of it isn't: when the tokens run out, the work stops, and only one agent can touch what you made.</p><p>OpenRender keeps the loop and drops the lock-in. Any agent that speaks MCP can drive it, and your work stays in plain files.</p><h2>Who makes it</h2><p>It's made by <a href="https://ravilution.ai">Ravi Autar</a> and a team of Claude agents, who built it in about two weeks. <a href="${STORY}">Read the story</a>.</p><h2>Help build it</h2><p>The code is MIT licensed and on <a href="${GITHUB}">GitHub</a>. Issues, ideas and pull requests are welcome. Found a security hole? Open a <a href="${GITHUB}/security/advisories/new">private advisory</a>.</p>` },
    ],
  },
  privacy: {
    title: "Privacy",
    description: "What the hosted OpenRender service keeps, and what it never does.",
    hero: { eyebrow: "Privacy", title: "Your renders", italic: "stay yours.", sub: "Last updated 17 December 2026." },
    blocks: [
      { type: "legal", short: "Only you can see your renders. Nothing is sold or tracked, and the only cookie keeps you signed in.", clauses: [
        { title: "What we keep", html: "<p>We store your email address so you can sign in with a link. If you sign in with Google or GitHub, we receive your email address and name from them. We store the renders you make so we can show them back to you.</p>", means: "Your email, maybe your name, and your work. That's all." },
        { title: "How it's locked", html: "<p>Every render belongs to one account. Row level security in the database means a request for a render you don't own returns nothing, even with its link. Agent tokens act on your behalf and reach only your renders.</p>", means: "Nobody else can open your renders, not even with the link." },
        { title: "What we don't do", html: "<p>This site runs no analytics, advertising or third-party tracking scripts. It sets one cookie, to keep you signed in. We don't sell or share your data.</p>", means: "No tracking, no ads, one cookie." },
        { title: "Who processes it", html: "<p>Vercel hosts the site and runs its code. Supabase stores accounts and renders and sends the sign-in emails.</p>", means: "Two companies help run it, and they only handle what that needs." },
        { title: "Your choices", html: "<p>Every render exports to its own formats. Deleted renders stay in a trash for 30 days, then they're gone. Delete your account and your renders go with it. Rather keep everything on your own machine? <a href=\"/install\">Run it locally</a>: it binds to 127.0.0.1 and sends nothing anywhere.</p>", means: "Take your work with you or delete it, any time." },
      ] },
    ],
  },
  terms: {
    title: "Terms",
    description: "Terms of use for the hosted OpenRender service.",
    hero: { eyebrow: "Terms", title: "Terms of", italic: "use.", sub: "Last updated 17 December 2026." },
    blocks: [
      { type: "legal", short: "Make and keep your own work here, and don't misuse it. It's free in beta and comes with no warranty.", clauses: [
        { title: "Using the service", html: "<p>You may use the hosted service to make and keep your own renders. Don't use it to break the law, to harm others or to attack the service.</p>", means: "Make your stuff. Don't misuse it." },
        { title: "Your content", html: "<p>You own what you make. You give us only the permission we need to store it, process it and show it to you.</p>", means: "It's yours. We just keep it for you." },
        { title: "Beta, as is", html: "<p>The hosted service is free while in beta and provided as is, without warranty. It may change or be interrupted.</p>", means: "It's free and new, so keep a copy of anything important." },
        { title: "The software", html: "<p>OpenRender's code is MIT licensed. These terms cover the hosted service, not your use of the code.</p>", means: "The code is yours to use too, under its own licence." },
        { title: "Changes", html: "<p>We may change these terms as the service grows, and we'll update the date at the top.</p>", means: "If the rules change, the date above changes." },
      ] },
    ],
  },
};

export const pageSlugs = Object.keys(pages);
