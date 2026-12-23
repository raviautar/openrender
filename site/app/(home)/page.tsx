import Link from "next/link";
import { HomeHero } from "@/components/HomeHero";
import { CtaLink } from "@/components/Swap";
import { BigMark } from "@/components/Logo";
import { AccountGone } from "@/components/AccountGone";
import { AgentLogos } from "@/components/AgentLogos";
import { posts } from "@/lib/posts";
import { GITHUB } from "@/lib/site";

// The ask from the install guide, and the link an agent sent back for it on a fresh clone.
const ASK = "Make a sign-up flow for a running app in OpenRender.";
const LINK = "http://localhost:4321/a/KJw3Ah64N1vB";

const MCP_URL = "https://openrender-site.vercel.app/api/mcp";

// Only the ways in that are switched on, as the sign-in card shows them (components/AuthForm.tsx).
const WAYS = [
  process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "on" && "Google",
  process.env.NEXT_PUBLIC_GITHUB_SIGNIN === "on" && "GitHub",
  process.env.NEXT_PUBLIC_EMAIL_LINKS === "on" && "an emailed link",
].filter(Boolean) as string[];
const SIGN_IN = !WAYS.length
  ? "Sign-in isn't open yet."
  : `Sign in with ${WAYS.length > 1 ? `${WAYS.slice(0, -1).join(", ")} or ${WAYS.at(-1)}` : WAYS[0]}.`;

export default function Home() {
  return (
    <>
      <AccountGone />
      <HomeHero />

      {/* ---------- how it works ---------- */}
      <section className="hm-sec hm-col hm-split">
        <div className="hm-text">
          <h2 className="hm-h2">How it works</h2>
          <p>
            You ask your agent for something. It makes it in OpenRender and sends you the link. Open it to watch it fill in, edit it yourself, or pin a comment for the agent.
          </p>
        </div>
        <figure className="hm-askcard" aria-label="An ask, and the link the agent sends back">
          <p className="hm-askcard-ask">{ASK}</p>
          <p className="hm-askcard-link">↳ {LINK}</p>
        </figure>
      </section>

      {/* ---------- connect ---------- */}
      <section className="hm-sec hm-col">
        <h2 className="hm-h2">Connect your agent</h2>
        <p>Works with agents that speak MCP. Scripts can use the CLI or plain HTTP.</p>
        <AgentLogos />
        <pre className="hm-code hm-code-light" aria-label="Connect Claude Code to hosted OpenRender">
          <code>
            <span className="hm-code-note"># Claude Code, with a token from</span>
            <span className="hm-code-note"># your Connect page</span>
            <span className="hm-cmd">claude mcp add --transport http \</span>
            <span>{"  "}openrender \</span>
            <span>{"  "}{MCP_URL} \</span>
            <span>{"  "}-H &quot;Authorization: Bearer ort_your_token&quot;</span>
          </code>
        </pre>
        <Link className="hm-textlink" href="/install">
          Other clients and the local setup: install guide
        </Link>
      </section>

      {/* ---------- hosted or local ---------- */}
      <section className="hm-sec">
        <div className="hm-col">
          <h2 className="hm-h2 hm-h2-gap">Hosted or local</h2>
        </div>
        <div className="hm-homes">
          <div className="hm-home hm-home-hosted">
            <h3>Hosted</h3>
            <p>{SIGN_IN} Your renders are private to your account. Free while in beta.</p>
            <CtaLink className="hm-btn hm-btn-ink" href="/signup">
              Sign up
            </CtaLink>
          </div>
          <div className="hm-home hm-home-local">
            <h3>Local</h3>
            <p>One Node process on your machine. Your renders are plain files on your disk, and there&apos;s no account.</p>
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
        <h2 className="hm-h2 hm-h2-gap">Blog</h2>
        <div className="hm-posts">
          {posts.slice(0, 3).map((p, n) => (
            <Link key={p.slug} href={`/blog/${p.slug}`} className="hm-post">
              <span className="hm-post-art">
                <img src={`/art/covers/cover-${n % 4}.svg`} alt="" />
              </span>
              <h3>{p.title}</h3>
              <span className="hm-post-meta">
                {p.date} · {p.mins} min
              </span>
            </Link>
          ))}
        </div>
        <Link className="hm-textlink" href="/blog">
          All posts
        </Link>
      </section>

      {/* ---------- get started ---------- */}
      <section className="hm-try">
        <div className="hm-col hm-try-in">
          <div>
            <h2 className="hm-try-h">Get started</h2>
            <p>Sign up for the hosted version, or clone the repo and run it yourself. MIT licence.</p>
            <div className="hm-ctas">
              <CtaLink className="hm-btn hm-btn-cream" href="/signup">
                Sign up
              </CtaLink>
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
