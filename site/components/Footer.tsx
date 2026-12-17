import Link from "next/link";
import { Mark } from "./Logo";
import { footer } from "@/lib/site";

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap">
        <div className="footer-top">
          <div>
            <Link href="/" className="brand" aria-label="OpenRender home">
              <Mark />
              <span>OpenRender</span>
            </Link>
            <p>Your agent makes it, you watch it render and change it together.</p>
          </div>
          {footer.map((col) => (
            <div key={col.title}>
              <h4>{col.title}</h4>
              <ul>
                {col.links.map((l) => (
                  <li key={l.href}>
                    {l.href.startsWith("http") ? <a href={l.href}>{l.label}</a> : <Link href={l.href}>{l.label}</Link>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="footer-base">
          <span>© 2026 OpenRender · MIT licensed</span>
          <span>Made with agents, for agents and the people they work with.</span>
        </div>
      </div>
    </footer>
  );
}
