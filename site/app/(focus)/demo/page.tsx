import type { Metadata } from "next";
import Link from "next/link";
import { Mark } from "@/components/Logo";
import { DemoPlayer } from "@/components/DemoPlayer";
import { CtaLink } from "@/components/Swap";

export const metadata: Metadata = { title: "Demo", description: "Watch an agent build a design, a whiteboard and a doc in OpenRender, then fix a comment." };

/** Focus mode: no nav, no footer, just the run. */
export default function Demo() {
  return (
    <main className="demo">
      <header className="demo-top">
        <Link href="/" className="brand" aria-label="OpenRender home">
          <Mark />
          <span>OpenRender</span>
        </Link>
        <Link href="/" className="demo-close" aria-label="Close demo">
          ✕
        </Link>
      </header>
      <section className="hero" style={{ paddingTop: 40 }}>
        <div className="wrap">
          <h1 className="display reveal">
            Sit back. Watch it <em>render.</em>
          </h1>
          <p className="lead reveal" style={{ ["--d" as string]: "0.1s" }}>
            Three little runs, each one ask and one comment. Pick your favourite.
          </p>
        </div>
        <DemoPlayer />
        <div className="hero-ctas reveal" style={{ ["--d" as string]: "0.2s" }}>
          <CtaLink className="btn btn-primary" href="/signup">
            Have a go yourself <span className="arrow">→</span>
          </CtaLink>
          <Link className="btn btn-ghost" href="/install">
            Connect your agent
          </Link>
        </div>
      </section>
    </main>
  );
}
