import Link from "next/link";
import { HomeHero } from "@/components/HomeHero";
import { CtaLink } from "@/components/Swap";
import { Icon } from "@/components/Icon";
import { BigMark } from "@/components/Logo";
import { AccountGone } from "@/components/AccountGone";
import { posts } from "@/lib/posts";
import { GITHUB } from "@/lib/site";

const agents = ["Claude Code", "Claude Desktop", "Cursor", "Codex", "Windsurf", "Zed", "Any MCP client", "A shell script", "Plain HTTP"];

const perks = [
  { icon: "lock", title: "Only you can see it", body: "Hosted renders are locked to your account. Anyone else who opens the link is told it isn't theirs. To show someone, send an export." },
  { icon: "users", title: "Edit at the same time", body: "You and your agent work on the same page at once, and neither one overwrites the other." },
  { icon: "export", title: "Take it with you", body: "Every kind exports to the usual formats. Underneath it's plain JSON, HTML and Markdown." },
  { icon: "heart", title: "Free and open", body: "MIT licensed. Local is free forever, hosted is free while it's in beta. No card, ever." },
];

const steps = [
  "3 sections: Now, Next, Later",
  "5 stickies, one per idea",
  "2 arrows that follow along",
  "1 comment answered and ticked off",
];

export default function Home() {
  return (
    <>
      <AccountGone />
      <HomeHero />

      {/* ---------- how it goes ---------- */}
      <section className="hm-sec hm-col hm-split">
        <div className="hm-text">
          <h2 className="hm-h2">Ask, watch, point at it.</h2>
          <p>
            Say what you want in your own words. Your agent hands you a link before it starts, and the page fills in while you watch. Jump in and edit whenever you like.
          </p>
          <p>Something off? Pin a comment right on it. Your agent reads it there, makes the change and ticks it off.</p>
          <div className="hm-ctas">
            <Link className="hm-btn hm-btn-line" href="/demo">
              Watch the demo
            </Link>
            <Link className="hm-btn hm-btn-line" href="/install">
              Install guide
            </Link>
          </div>
        </div>
        <figure className="hm-term" aria-label="An example: asking an agent for a whiteboard">
          <div className="hm-term-top">
            <span className="hm-eyebrow">An example ask</span>
            <span className="hm-live">
              <i /> live
            </span>
          </div>
          <p className="hm-ask">Make a whiteboard for launch week: Now, Next and Later.</p>
          <p className="hm-reply">
            On it. Here&apos;s your link, open it and watch.
            <span className="hm-link">…/a/5fKq2</span>
          </p>
          <ul>
            {steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </figure>
      </section>

      {/* ---------- agents ---------- */}
      <section className="hm-sec">
        <div className="hm-col hm-head-row">
          <div>
            <h2 className="hm-h2">Plays nicely with your agent.</h2>
            <p>Anything that speaks MCP works. Scripts can use the CLI or plain HTTP.</p>
          </div>
          <Link className="hm-btn hm-btn-line hm-btn-sm" href="/agent-guide">
            Agent guide
          </Link>
        </div>
        <div className="hm-marquee" tabIndex={0} aria-label="Agents that work with OpenRender">
          <ul className="hm-marquee-track">
            {[...agents, ...agents].map((a, n) => (
              <li key={n} className="hm-agent" aria-hidden={n >= agents.length}>
                <Icon name={n % 3 === 0 ? "terminal" : n % 3 === 1 ? "plug" : "code"} />
                {a}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---------- perks ---------- */}
      <section className="hm-sec hm-col">
        <h2 className="hm-h2">Free, private and yours.</h2>
        <div className="hm-perks">
          {perks.map((p) => (
            <div key={p.title} className="hm-perk">
              <span className="hm-perk-icon">
                <Icon name={p.icon} />
              </span>
              <h3>{p.title}</h3>
              <p>{p.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ---------- hosted or local ---------- */}
      <section className="hm-sec">
        <div className="hm-col hm-head-row">
          <h2 className="hm-h2">Online, or on your own laptop.</h2>
          <Link className="hm-btn hm-btn-line hm-btn-sm" href="/hosted-vs-local">
            Hosted vs local
          </Link>
        </div>
        <div className="hm-homes">
          <div className="hm-home hm-home-hosted">
            <div className="hm-home-text">
              <h3>Hosted</h3>
              <p>Sign in with Google, GitHub or an emailed link. No password to remember. Your renders live online, just for you, and open from anywhere.</p>
              <CtaLink className="hm-btn hm-btn-ink" href="/signup">
                Start free
              </CtaLink>
            </div>
            <div className="hm-signin" aria-hidden="true">
              <span className="hm-signin-title">Welcome to OpenRender</span>
              <span className="hm-signin-btn">
                <b className="hm-g">G</b> Continue with Google
              </span>
              <span className="hm-signin-btn">
                <Icon name="github" /> Continue with GitHub
              </span>
              <span className="hm-signin-or">or</span>
              <span className="hm-signin-btn hm-signin-mail">Email me a sign-in link</span>
            </div>
          </div>
          <div className="hm-home hm-home-local">
            <div className="hm-home-text">
              <h3>Local</h3>
              <p>One Node process on your own machine. Plain files on your disk, no account, no npm packages.</p>
              <Link className="hm-btn hm-btn-cream" href="/local">
                Run it locally
              </Link>
            </div>
            <pre className="hm-code" aria-label="Three commands to run OpenRender locally">
              <code>
                <span className="hm-cmd">
                  git clone https://github.com/<wbr />raviautar/openrender
                </span>
                <span className="hm-cmd">cd openrender</span>
                <span className="hm-cmd">node server.mjs</span>
                <span className="hm-code-out">→ http://localhost:4321</span>
              </code>
            </pre>
          </div>
        </div>
      </section>

      {/* ---------- blog ---------- */}
      <section className="hm-sec hm-col">
        <div className="hm-head-row">
          <h2 className="hm-h2">Fresh from the blog.</h2>
          <Link className="hm-btn hm-btn-line hm-btn-sm" href="/blog">
            All posts
          </Link>
        </div>
        <div className="hm-posts">
          {posts.slice(0, 3).map((p, n) => (
            <Link key={p.slug} href={`/blog/${p.slug}`} className="hm-post">
              <span className="hm-post-art">
                <img src={`/art/covers/cover-${n % 4}.svg`} alt="" />
              </span>
              <span className="hm-chip">{p.tag}</span>
              <h3>{p.title}</h3>
              <span className="hm-post-meta">
                {p.date} · {p.mins} min
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* ---------- try it ---------- */}
      <section className="hm-try">
        <div className="hm-col hm-try-in">
          <div>
            <h2 className="hm-try-h">
              Go on, ask for <span className="hm-scribble hm-scribble-light">something.</span>
            </h2>
            <p>Sign in with a click. Your agent does the pixel pushing, you bring the snacks. It's free.</p>
            <div className="hm-ctas">
              <CtaLink className="hm-btn hm-btn-cream" href="/signup">
                Start free
              </CtaLink>
              <Link className="hm-btn hm-btn-ghost" href="/local">
                Run it locally
              </Link>
              <a className="hm-btn hm-btn-ghost" href={GITHUB}>
                Code on GitHub
              </a>
            </div>
          </div>
          <BigMark className="hm-try-mark" />
        </div>
      </section>
    </>
  );
}
