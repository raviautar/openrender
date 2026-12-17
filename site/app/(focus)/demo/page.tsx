import type { Metadata } from "next";
import Link from "next/link";
import { Mark } from "@/components/Logo";
import { DemoPlayer } from "@/components/DemoPlayer";
import { CtaLink } from "@/components/Swap";

export const metadata: Metadata = { title: "Demo", description: "Watch an agent build a design, a whiteboard and a doc in OpenRender, then fix a comment." };

/** Focus mode: no nav, no footer, just the run. */
export default function Demo() {
  return (
    <main>
      <header className="wrap demo-top">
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
          <h1 className="h2">
            Watch an agent <em>render it.</em>
          </h1>
          <DemoPlayer />
          <div className="hero-actions">
            <CtaLink className="btn btn-primary" href="/signup">
              Try it yourself <span className="arrow">→</span>
            </CtaLink>
          </div>
        </div>
      </section>
    </main>
  );
}
