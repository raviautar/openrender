import Link from "next/link";
import { FinalCta } from "@/components/Blocks";
import { HeroLoop } from "@/components/HeroLoop";
import { CtaLink } from "@/components/Swap";
import { CodeBlock } from "@/components/CodeBlock";
import { Types } from "@/components/Types";
import { HeroField } from "@/components/HeroField";

const claudeAdd = `claude mcp add --transport http openrender \\
  https://openrender-site.vercel.app/api/mcp \\
  --header "Authorization: Bearer ort_your_token"`;

export default function Home() {
  return (
    <>
      {/* 1. The loop: ask, watch it render, comment, it's fixed. */}
      <section className="hero hero-home">
        <HeroField />
        <div className="wrap">
          <h1 className="display fade">
            Your agent makes it.
            <br />
            You watch it <em>render.</em>
          </h1>
          <p className="lead fade" style={{ ["--d" as string]: "0.08s" }}>
            Designs, docs, slides and more, built live on a page you both edit. Pin a comment and your agent fixes it.
          </p>
          <div className="hero-actions fade" style={{ ["--d" as string]: "0.16s" }}>
            <CtaLink className="btn btn-primary" href="/signup">
              Start free <span className="arrow">→</span>
            </CtaLink>
            <Link className="textlink" href="/demo">
              Watch the demo
            </Link>
          </div>
          {/* Starts with the render already in (48% of the run): a first glance never lands on grey cards. */}
          <HeroLoop start={5.8} />
        </div>
      </section>

      {/* 2. What it makes. */}
      <section className="section dark">
        <div className="wrap">
          <div className="section-head center">
            <p className="eyebrow">What it makes</p>
            <h2 className="h2">
              Seven kinds of work, <em>one loop.</em>
            </h2>
          </div>
          <Types />
        </div>
      </section>

      {/* 3. How an agent connects. */}
      <section className="section">
        <div className="wrap connect">
          <div>
            <div className="section-head">
              <p className="eyebrow">Connect your agent</p>
              <h2 className="h2">
                One token, <em>one line.</em>
              </h2>
            </div>
            <ol className="steps-list">
              <li>
                <div>
                  <b>Get your token</b>
                  <span>It acts as you, so your agent sees only your renders.</span>
                </div>
              </li>
              <li>
                <div>
                  <b>Add one line to your agent</b>
                  <span>Claude Code, Cursor, Claude Desktop or any MCP client.</span>
                </div>
              </li>
              <li>
                <div>
                  <b>Ask for something</b>
                  <span>It sends you a link. Open it and watch.</span>
                </div>
              </li>
            </ol>
            <p style={{ marginTop: 32 }}>
              <CtaLink className="textlink" href="/signup?next=/connect">
                Get your agent token <span className="arrow">→</span>
              </CtaLink>
            </p>
          </div>
          <div className="code-stack">
            <p className="code-label">Claude Code</p>
            <CodeBlock code={claudeAdd} label="the Claude Code line" />
            <p className="muted small" style={{ margin: 0 }}>
              Rather run it on your own machine? <Link className="textlink" href="/install">Install it locally</Link>.
            </p>
          </div>
        </div>
      </section>

      {/* 4. One closing call to action. */}
      <FinalCta />
    </>
  );
}
