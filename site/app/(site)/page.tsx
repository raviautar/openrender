import Link from "next/link";
import { Rotator, Steps, TypeTabs, Faq } from "@/components/Widgets";
import { AskScene, BuildScene, CommentScene } from "@/components/Visuals";
import { FinalCta, PostCard } from "@/components/Blocks";
import { HeroLoop } from "@/components/HeroLoop";
import { CtaLink } from "@/components/Swap";
import { FeatureList } from "@/components/FeatureList";
import { Sweep, type SweepCard } from "@/components/Sweep";
import { Icon } from "@/components/Icon";
import { posts } from "@/lib/posts";
import { GITHUB } from "@/lib/site";
import { TRASH_DAYS } from "@/lib/trash-days.mjs";
import { AccountGone } from "@/components/AccountGone";

const agents = ["Claude Code", "Claude Desktop", "Cursor", "Codex", "Windsurf", "Zed", "Any MCP client", "A shell script", "Plain HTTP"];

const sweep: SweepCard[] = [
  { kind: "Design", title: "Stride sign-up", prompt: "Make a sign-up flow for a running app. Four screens.", facts: [["4", "screens"], ["2", "comments fixed"]], color: "#d9e8ff", href: "/designers" },
  { kind: "Slides", title: "Seed deck", prompt: "Make a 10-slide seed deck from this one-pager.", facts: [["10", "slides"], ["0", "all-nighters"]], color: "#7b61ff", ink: "#fff", href: "/founders" },
  { kind: "Whiteboard", title: "Q1 launch plan", prompt: "Lay out the launch as Now, Next and Later.", facts: [["3", "sections"], ["18", "stickies"]], color: "#e7e1ff", href: "/product-managers" },
  { kind: "Dashboard", title: "Weekly KPIs", prompt: "One tile per KPI from this CSV, with sources.", facts: [["5", "tiles"], ["1", "source each"]], color: "#4fb3f6", href: "/analysts" },
  { kind: "Doc", title: "Sessions RFC", prompt: "Draft an RFC for moving sessions to the edge, with a risks tab.", facts: [["3", "tabs"], ["6", "suggestions"]], color: "#121a33", ink: "#e8ecff", href: "/developers" },
];

const faq = [
  { q: "So what is OpenRender?", a: "A free, open-source alternative to Claude Artifacts. Your agent builds designs, whiteboards, docs, slides, sheets, dashboards and design systems while you watch in the browser, and you can jump in and edit any time." },
  { q: "Hosted or local, what's the difference?", a: "Hosted keeps your renders in your own private account, so you can open them anywhere. Local runs one Node process on your machine and keeps everything as files on your disk. Same app, same formats, different home." },
  { q: "I'm not a developer. Can I still use it?", a: "Absolutely. Sign in, start a design or a doc from Your renders and play. When you want an agent to build for you, Claude Desktop works without any coding, and the install guide holds your hand." },
  { q: "Who can see my renders?", a: "Just you. Hosted renders are locked to your account right down in the database, so even someone holding the link sees nothing." },
  { q: "Which agents work with it?", a: "Anything that speaks MCP: Claude Code, Claude Desktop, Cursor, Codex and friends. Scripts can use the CLI or plain HTTP." },
  { q: "Does it cost anything?", a: "Local is free forever under the MIT licence. Hosted is free while it's in beta. No card, no catch." },
  { q: "Is this made by Anthropic?", a: "Nope. Claude agents built it by studying how Claude Artifacts behaves and writing their own version from scratch. None of it is Anthropic's code." },
  { q: "Can I take my work with me?", a: "Any time. Every type exports to the usual formats, and underneath it's all plain JSON, HTML and Markdown." },
  { q: "Oops, I deleted something.", a: `Breathe. Deleted renders hang out in the trash for ${TRASH_DAYS} days, so you can bring them back from the Trash, right under Your renders.` },
];

export default function Home() {
  return (
    <>
      <AccountGone />
      {/* ---------- hero ---------- */}
      <section className="hero">
        <span className="orbit" style={{ left: "6%", top: "36%", ["--tilt" as string]: "-6deg" }}>
          <i style={{ background: "var(--blue)" }} /> Designs
        </span>
        <span className="orbit" style={{ left: "11%", top: "60%", animationDelay: "-2s", ["--tilt" as string]: "4deg" }}>
          <i style={{ background: "var(--sky)" }} /> Whiteboards
        </span>
        <span className="orbit" style={{ right: "7%", top: "32%", animationDelay: "-4s", ["--tilt" as string]: "5deg" }}>
          <i style={{ background: "var(--purple)" }} /> Slides
        </span>
        <span className="orbit" style={{ right: "10%", top: "58%", animationDelay: "-1s", ["--tilt" as string]: "-4deg" }}>
          <i style={{ background: "#2a52c2" }} /> Dashboards
        </span>
        <div className="wrap">
          <div className="hello reveal">
            <span className="hello-dot" /> Free, open source, and a little bit fun
          </div>
          <h1 className="display reveal" style={{ ["--d" as string]: "0.06s" }}>
            Ask for{" "}
            <em>
              <Rotator words={["a design.", "a whiteboard.", "a doc.", "a deck.", "a dashboard."]} />
            </em>
            <br />
            Watch it <span className="squiggle">render.</span>
          </h1>
          <p className="lead reveal" style={{ ["--d" as string]: "0.12s" }}>
            Your agent builds it while you watch. You poke at it, it fixes things, and it all stays online, just for you. Think Claude Artifacts, but free, open and happy with any agent.
          </p>
          <div className="hero-ctas reveal" style={{ ["--d" as string]: "0.18s" }}>
            <CtaLink className="btn btn-primary" href="/signup">
              Start free <span className="arrow">→</span>
            </CtaLink>
            <CtaLink className="btn btn-ghost" href="/demo" signedIn={{ href: "/demo", label: "Watch it go" }}>
              Watch it go
            </CtaLink>
          </div>
          <p className="hero-note reveal">Works with Claude Code, Cursor, Codex and any MCP agent · MIT licensed · no credit card, ever</p>
        </div>
        {/* Starts with the render already in, so a first glance never lands on grey cards. */}
        <HeroLoop start={5.8} />
      </section>

      {/* ---------- agents marquee ---------- */}
      <section className="night band pad-sm" style={{ marginTop: 40 }}>
        <div className="eyebrow center" style={{ marginBottom: 26 }}>
          Plays nicely with the agents you already use
        </div>
        <div className="marquee">
          <div className="marquee-track">
            {[...agents, ...agents].map((a, n) => (
              <span key={n} className="marquee-item" aria-hidden={n >= agents.length}>
                <Icon name={n % 3 === 0 ? "terminal" : n % 3 === 1 ? "plug" : "code"} />
                {a}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- types ---------- */}
      <section className="violet band pad" style={{ marginTop: -28 }}>
        <div className="wrap">
          <div className="center stack reveal">
            <div className="eyebrow">Seven kinds of stuff</div>
            <h2 className="h2">
              One link, <em>whatever you need.</em>
            </h2>
            <p className="lead">Ask in plain words. Your agent grabs the right tools, and you get a page you can click, edit and come back to from anywhere.</p>
          </div>
          <TypeTabs />
        </div>
      </section>

      {/* ---------- how it works ---------- */}
      <section className="pad">
        <div className="wrap">
          <div className="center stack reveal" style={{ marginBottom: 24 }}>
            <div className="eyebrow">How it works</div>
            <h2 className="h2">
              Ask, watch, <em>point at it.</em>
            </h2>
          </div>
          <Steps
            items={[
              { title: "Ask your agent", body: "Say what you want in your own words, in Claude Desktop, Claude Code, Cursor or any MCP agent. It hands you a link before it starts. Not a coder? Start a design or a doc yourself from Your renders.", visual: <AskScene /> },
              { title: "Watch it render", body: "Open the link and the page fills in as the agent works. Jump in whenever you like: your edits and its edits never bump heads.", visual: <BuildScene /> },
              { title: "Point, and it's fixed", body: "Pin a comment where something's off. The agent reads it right there, makes the change, says so and ticks it off.", visual: <CommentScene /> },
            ]}
          />
        </div>
      </section>

      {/* ---------- features ---------- */}
      <section className="pad sky band">
        <div className="wrap">
          <div className="center stack" style={{ marginBottom: 24 }}>
            <div className="eyebrow">Made for the back and forth</div>
            <h2 className="h2">
              Built around how <em>you and your agent</em> actually work.
            </h2>
          </div>
          <FeatureList />
        </div>
      </section>

      {/* ---------- privacy ---------- */}
      <section className="pad">
        <div className="wrap split">
          <div className="stack reveal">
            <div className="eyebrow">Private by default</div>
            <h2 className="h2">
              Your renders <em>stay yours.</em>
            </h2>
            <p className="lead">Hosted renders are locked to your account, right down in the database. No trackers here, nothing sold, no funny business. Want it all on your own machine instead? Run it locally, no account at all.</p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 26 }}>
              <Link className="btn btn-ghost" href="/privacy">
                How we keep it private <span className="arrow">→</span>
              </Link>
              <Link className="btn btn-ghost" href="/local">
                Run it locally
              </Link>
            </div>
          </div>
          <div className="reveal tilt-card" style={{ ["--d" as string]: "0.1s" }}>
            <div className="card" style={{ padding: 0, overflow: "hidden" }}>
              {[
                ["Stride sign-up flow", "Design", "2 min ago"],
                ["Q1 launch plan", "Whiteboard", "Yesterday"],
                ["Seed deck", "Slides", "Mon"],
                ["Weekly runs", "Sheet", "Dec 9"],
              ].map(([t, k, d], n) => (
                <div key={t} style={{ display: "flex", alignItems: "center", gap: 14, padding: "16px 20px", borderTop: n ? "1px solid var(--line)" : 0 }}>
                  <div className="icon" style={{ width: 34, height: 34, borderRadius: 10 }}>
                    <Icon name={["layers", "spark", "book", "chart"][n]} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600 }}>{t}</div>
                    <div className="small muted">{k}</div>
                  </div>
                  <span className="small muted">{d}</span>
                  <Icon name="lock" className="" />
                </div>
              ))}
              <div style={{ padding: "12px 20px", background: "#f8faff", borderTop: "1px solid var(--line)" }} className="small muted">
                Your renders · for your eyes only
              </div>
            </div>
            <span className="sticker sticker-note" aria-hidden="true">
              only you 🔒
            </span>
          </div>
        </div>
      </section>

      {/* ---------- under the hood ---------- */}
      <section className="night band pad">
        <div className="wrap">
          <div className="center stack reveal" style={{ marginBottom: 56 }}>
            <div className="eyebrow">Under the hood</div>
            <h2 className="h2">
              Small, open, <em>and yours to run.</em>
            </h2>
            <p className="lead">One Node process. Zero npm packages in the core. An MCP server, a CLI and an HTTP API, all out in the open under MIT.</p>
          </div>
          <div className="grid grid-4">
            {[
              ["7", "kinds of render, from designs to design systems"],
              ["98", "functions in the sheet formula engine"],
              ["0", "npm packages in the local core"],
              ["2 wks", "from first commit to all seven types"],
            ].map(([v, l], n) => (
              <div key={l} className="card reveal" style={{ ["--d" as string]: `${n * 0.07}s` }}>
                <div className="stat" style={{ color: "#fff" }}>
                  {v}
                </div>
                <p style={{ marginTop: 10 }}>{l}</p>
              </div>
            ))}
          </div>
          <div className="center reveal" style={{ marginTop: 40 }}>
            <a className="btn btn-light" href={GITHUB}>
              Peek at the code on GitHub <span className="arrow">→</span>
            </a>
          </div>
        </div>
      </section>

      {/* ---------- example renders ---------- */}
      <section className="violet band" style={{ marginTop: -40, paddingTop: "clamp(72px, 10vw, 140px)" }}>
        <div className="wrap center stack">
          <div className="eyebrow">Made with OpenRender</div>
          <h2 className="h2">
            One ask each, <em>zero pixel pushing.</em>
          </h2>
          <p className="lead">Example renders, each from a single ask and a comment or two.</p>
        </div>
        <Sweep cards={sweep} />
      </section>

      {/* ---------- faq ---------- */}
      <section className="pad">
        <div className="wrap">
          <div className="stack reveal" style={{ marginBottom: 40 }}>
            <div className="eyebrow">Questions, answered</div>
            <h2 className="h2">
              Good <em>to know.</em>
            </h2>
          </div>
          <div className="reveal">
            <Faq items={faq} />
          </div>
        </div>
      </section>

      {/* ---------- blog ---------- */}
      <section className="pad-sm">
        <div className="wrap">
          <div className="reveal" style={{ display: "flex", justifyContent: "space-between", alignItems: "end", gap: 20, marginBottom: 32, flexWrap: "wrap" }}>
            <h2 className="h2">
              Fresh from <em>the blog</em>
            </h2>
            <Link href="/blog" className="btn btn-ghost btn-sm">
              All posts <span className="arrow">→</span>
            </Link>
          </div>
          <div className="grid grid-3 home-posts">
            {posts.slice(0, 3).map((p, n) => (
              <PostCard key={p.slug} href={`/blog/${p.slug}`} tag={p.tag} title={p.title} meta={`${p.author} · ${p.date} · ${p.mins} min`} seed={n} />
            ))}
          </div>
        </div>
      </section>

      <FinalCta title="Your agent's work," italic="online and all yours." body="Sign in with a click. Make renders, keep them, open them from anywhere. Bring snacks." />
    </>
  );
}
