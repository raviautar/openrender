import Link from "next/link";
import { BigMark, Mark } from "./Logo";
import { Icon } from "./Icon";
import { Swap } from "./Swap";
import { footer, legal, GITHUB } from "@/lib/site";

/** `plain`: the landing page's footer, the brand and the link columns, without the product tiles or the big wordmark. */
export function Footer({ plain = false }: { plain?: boolean } = {}) {
  return (
    <footer className={`footer${plain ? " footer-plain" : ""}`}>
      <div className="wrap">
        {plain && (
          <Link href="/" className="brand footer-brand" aria-label="OpenRender home">
            <Mark />
            <span>OpenRender</span>
          </Link>
        )}
        {!plain && <>
        <div className="footer-cols-head eyebrow">Products</div>
        <div className="products">
          <Swap
            out={<ProductHosted href="/signup" go="Start free ›" />}
            in={<ProductHosted href="/renders" go="Open your renders ›" />}
          />
          <Link href="/local" className="product">
            <span className="tile" style={{ background: "linear-gradient(135deg, #0e1130, #2d58d6)" }}>
              <Icon name="terminal" className="tile-icon" />
            </span>
            <span>
              <strong>OpenRender Local</strong>
              <span className="desc">One Node process on your own laptop. Plain files, no account, no fuss.</span>
              <span className="go">Install it ›</span>
            </span>
          </Link>
        </div>
        </>}
        <div className="footer-cols">
          {footer.map((col) => (
            <div key={col.title}>
              <h4>{col.title}</h4>
              <ul>
                {col.links.map((l) => (
                  <li key={l.href + l.label}>
                    <Link href={l.href}>{l.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {!plain && (
          <div className="wordmark" aria-hidden="true">
            <BigMark />
            <span>OpenRender</span>
          </div>
        )}
        <div className="footer-base">
          <nav aria-label="Legal">
            <span>© 2026 OpenRender · MIT licensed · made by agents, cheered on by humans</span>
            {legal.map((l) => (
              <Link key={l.href} href={l.href}>
                {l.label}
              </Link>
            ))}
          </nav>
          <a href={GITHUB} aria-label="OpenRender on GitHub" style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
            <Icon name="github" />
            GitHub
          </a>
        </div>
      </div>
    </footer>
  );
}

function ProductHosted({ href, go }: { href: string; go: string }) {
  return (
    <Link href={href} className="product">
      <span className="tile" style={{ background: "linear-gradient(135deg, #3d6df2, #7b61ff)" }}>
        <Icon name="cloud" className="tile-icon" />
      </span>
      <span>
        <strong>OpenRender Hosted</strong>
        <span className="desc">Your renders online, wherever you are, for your eyes only.</span>
        <span className="go">{go}</span>
      </span>
      <span className="badge">New</span>
    </Link>
  );
}
