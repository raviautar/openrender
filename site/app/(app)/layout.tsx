import { Suspense } from "react";
import Link from "next/link";
import { Mark } from "@/components/Logo";
import { Account } from "./account";
import "./app.css";

// The signed-in area: a sidebar on a soft canvas, the page in one white sheet that scrolls on its own.
export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="app-shell">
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
          <Link href="/renders" className="app-side-item" aria-current="page">
            <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2" width="5" height="5" rx="1.2" /><rect x="9" y="2" width="5" height="5" rx="1.2" /><rect x="2" y="9" width="5" height="5" rx="1.2" /><rect x="9" y="9" width="5" height="5" rx="1.2" /></svg>
            Your renders
          </Link>
          <form action="/api/renders" method="post">
            <input type="hidden" name="kind" value="design" />
            <button type="submit" className="app-side-item">
              <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="2" /><path d="M8 5.5v5M5.5 8h5" /></svg>
              New design
            </button>
          </form>
          <form action="/api/renders" method="post">
            <input type="hidden" name="kind" value="doc" />
            <button type="submit" className="app-side-item">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h5.5L12 5v8.5H4z" /><path d="M6 8h4M6 10.5h4" /></svg>
              New doc
            </button>
          </form>
        </nav>
        <div className="app-side-card">
          <strong>Point your agent here</strong>
          <span>Your renders open in the same viewer as OpenRender on your laptop.</span>
          <Link href="/local" className="app-side-link">Run it locally too →</Link>
        </div>
      </aside>
      <div className="app-sheet">{children}</div>
    </div>
  );
}
