export type Post = { slug: string; tag: string; title: string; author: string; date: string; mins: number; dek: string; html: string };

export const posts: Post[] = [
  {
    slug: "hosted-renders",
    tag: "Product updates",
    title: "Hosted renders: your agent's work, online and only yours",
    author: "OpenRender team",
    date: "Dec 17, 2026",
    mins: 4,
    dek: "Sign in, point your agent at OpenRender, and what it makes lives on the web instead of on one laptop.",
    html: `<p>OpenRender started as a folder on your own disk. That's still the heart of it, and it isn't going anywhere. But a lot of people asked the same thing: <em>can I open what my agent made from my phone, or from the other laptop, without leaving a server running at home?</em></p>
<h2>What's new</h2>
<p>Now you can sign in and keep your renders hosted. Every design, doc and whiteboard you make while signed in is stored for you, and only you can see it. Nobody else can list it, open it or guess its link.</p>
<ul><li>Sign in with Google or a link by email, and you're in. No password to remember.</li><li>Your renders are listed in one place, newest first.</li><li>Open one and it's the same OpenRender page you know: live, editable, with comments and versions.</li></ul>
<h2>What stays the same</h2>
<p>Local OpenRender is still one Node process, no account, no npm packages. The file formats are the same in both, so a render can move between your disk and your account.</p>
<p>It's free while it's in beta. <a href="/signup">Start here</a>.</p>`,
  },
  {
    slug: "rebuilt-by-claude",
    tag: "Company",
    title: "OpenRender: Claude Artifacts, rebuilt by Claude",
    author: "Ravi Autar",
    date: "Dec 15, 2026",
    mins: 6,
    dek: "Why it exists, how agents built it in about two weeks, and what it can do.",
    html: `<p>OpenRender is a free, open-source alternative to Claude Artifacts. Agents built it by studying how Claude Artifacts behaves and writing their own version from scratch, one artifact type at a time.</p>
<h2>Why</h2>
<p>Artifacts are a great way to iterate: ask for a design, a whiteboard or a deck, and a minute later it's a page you can click, comment on and refine. The catch is depending on one vendor for all of it. When the tokens run out you can't iterate, and only one agent can work on what you've made.</p>
<p>OpenRender keeps the way of working and drops the lock-in. Any agent that speaks MCP can build in it, and the work is plain files.</p>
<h2>How it was built</h2>
<p>Each cycle started in a browser: an agent walked one artifact type and drew the journeys a person takes through it. Developer agents built the same thing in OpenRender's own code, and a reviewing agent clicked through the build until it matched. The first commit landed on 2 December; by 15 December all seven types were in.</p>
<p>Read the full story on <a href="https://ravilution.ai/blog/openrender">ravilution.ai</a>.</p>`,
  },
  {
    slug: "comments-reach-the-agent",
    tag: "Insights",
    title: "Stop describing the bug: pin a comment and let the agent fix it",
    author: "OpenRender team",
    date: "Dec 11, 2026",
    mins: 5,
    dek: "Why feedback on the thing itself beats a paragraph in a chat box.",
    html: `<p>The slowest part of working with an agent on something visual is explaining <em>where</em>. "The second card, no, the one under the heading, make the button…" It's a game of telephone.</p>
<h2>Point at it instead</h2>
<p>In OpenRender a comment sits on the screen, the element or the sticky it's about. Queue a few, send them, and the agent reads each one where it sits, makes the change, answers in the thread and resolves it.</p>
<h2>On the agent's side</h2>
<p>These are plain MCP tools: wait for comments, reply, resolve. Nothing special about any one agent, so Claude Code, Cursor and Codex all get the same loop.</p>
<p>Every change is a version, named for whoever made it, person or agent. If a fix goes sideways, restore the one before.</p>`,
  },
  {
    slug: "plain-files",
    tag: "Insights",
    title: "Why your artifacts should be plain files",
    author: "OpenRender team",
    date: "Dec 6, 2026",
    mins: 4,
    dek: "JSON, HTML and Markdown you can read, diff and keep.",
    html: `<p>Every OpenRender artifact is a folder: JSON for the structure, HTML for designs, Markdown for docs. That choice does a lot of quiet work.</p>
<h2>You can read it</h2>
<p>Open the folder in any editor. There's no database to export from and no format to reverse-engineer.</p>
<h2>You can keep it</h2>
<p>Back it up, put it in git, diff two versions. If OpenRender disappeared tomorrow, your work wouldn't.</p>
<h2>Any agent can write it</h2>
<p>An agent that can't speak MCP can still write files. The server sees direct writes and the page updates.</p>`,
  },
];

export const postBySlug = (slug: string) => posts.find((p) => p.slug === slug);
