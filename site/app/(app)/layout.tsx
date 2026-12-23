import type { Viewport } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Instrument_Serif } from "next/font/google";
import { Mark } from "@/components/Logo";
import { Account } from "./account";
import { SideLink } from "./side-link";
import { NewRender } from "./new-render";
import { FreshOnBack } from "./fresh-on-back";
import { PaletteKey } from "./palette-key";
import "./app.css";
import "./wide.css";

// Headlines in the signed-in area only: the public pages don't load it.
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-serif", display: "swap" });

export const viewport: Viewport = { themeColor: "#f5f8ff" };

// The signed-in area: a sidebar on a soft canvas, the page in one white sheet that scrolls on its own.
export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className={`app-shell ${serif.variable}`}>
      <header className="app-top">
        <Link href="/" className="brand app-brand"><Mark /> OpenRender</Link>
        <div className="app-top-right">
          <Suspense fallback={<span className="app-avatar app-avatar-ghost" aria-hidden="true" />}>
            <Account />
          </Suspense>
        </div>
      </header>
      <aside className="app-side" aria-label="Your space">
        <p className="app-micro">Your space</p>
        <nav className="app-side-nav">
          <SideLink href="/renders">
            <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2" width="5" height="5" rx="1.2" /><rect x="9" y="2" width="5" height="5" rx="1.2" /><rect x="2" y="9" width="5" height="5" rx="1.2" /><rect x="9" y="9" width="5" height="5" rx="1.2" /></svg>
            Your renders
          </SideLink>
          <SideLink href="/connect">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.5 9.5l3-3" /><path d="M7.5 4.5l1-1a2.5 2.5 0 013.5 3.5l-1 1" /><path d="M8.5 11.5l-1 1A2.5 2.5 0 014 9l1-1" /></svg>
            Connect your agent
          </SideLink>
          <NewRender kind="design" className="app-side-item">
              <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="2" /><path d="M8 5.5v5M5.5 8h5" /></svg>
              New design
          </NewRender>
          <NewRender kind="doc" className="app-side-item">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h5.5L12 5v8.5H4z" /><path d="M6 8h4M6 10.5h4" /></svg>
              New doc
          </NewRender>
          <SideLink href="/trash">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" /></svg>
            Trash
          </SideLink>
        </nav>
        <div className="app-side-card">
          <strong>Connect your agent</strong>
          <span>Give it a token and it works right here, just like OpenRender on your own computer.</span>
          <Link href="/local" className="app-side-link">Or run it locally →</Link>
        </div>
      </aside>
      <div className="app-sheet">{children}</div>
      <FreshOnBack />
      <PaletteKey />
    </div>
  );
}
