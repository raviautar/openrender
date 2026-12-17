import Link from "next/link";
import { Mark } from "@/components/Logo";
import "./app.css";

// The signed-in area's own chrome: the mark, Your renders, sign out.
export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="app-shell">
      <header className="app-top">
        <Link href="/" className="brand"><Mark /> OpenRender</Link>
        <nav className="app-nav">
          <Link href="/renders">Your renders</Link>
          <form action="/api/auth/signout" method="post">
            <button type="submit" className="app-link">Sign out</button>
          </form>
        </nav>
      </header>
      {children}
    </div>
  );
}
