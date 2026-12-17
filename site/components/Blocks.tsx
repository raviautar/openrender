import Link from "next/link";
import { Icon } from "./Icon";
import { Cover } from "./Visuals";
import { CtaLink } from "./Swap";
import { CodeBlock } from "./CodeBlock";

export type Cta = { label: string; href: string };

export type Hero = { eyebrow: string; title: string; italic?: string; sub: string; primary?: Cta };

export type Row = { eyebrow?: string; title: string; body?: string; code?: string; steps?: string[]; link?: Cta };

export type Block =
  | { type: "rows"; rows: Row[] }
  | { type: "grid"; cols?: 2 | 3 | 4; items: { icon?: string; title: string; body: string; href?: string }[] }
  | { type: "prose"; html: string }
  | { type: "legal"; short: string; clauses: { title: string; html: string; means: string }[] };

export function Title({ title, italic, as = "h2", className = "h2" }: { title: string; italic?: string; as?: "h1" | "h2"; className?: string }) {
  const T = as;
  return (
    <T className={className}>
      {title}
      {italic && (
        <>
          {" "}
          <em>{italic}</em>
        </>
      )}
    </T>
  );
}

/** A page's opening: left-aligned in the same container as the rest of the page. */
export function PageHero({ hero }: { hero: Hero }) {
  return (
    <section className="page-hero">
      <div className="wrap">
        <p className="eyebrow">{hero.eyebrow}</p>
        <Title as="h1" className="display" title={hero.title} italic={hero.italic} />
        <p className="lead">{hero.sub}</p>
        {hero.primary && (
          <div style={{ marginTop: 8 }}>
            <CtaLink className="btn btn-primary" href={hero.primary.href}>
              {hero.primary.label} <span className="arrow">→</span>
            </CtaLink>
          </div>
        )}
      </div>
    </section>
  );
}

export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <section style={{ paddingBottom: "clamp(72px, 9vw, 128px)" }}>
      <div className="wrap" style={{ display: "grid", gap: 56 }}>
        {blocks.map((b, i) => (
          <BlockView key={i} b={b} />
        ))}
      </div>
    </section>
  );
}

function BlockView({ b }: { b: Block }) {
  switch (b.type) {
    case "rows":
      return (
        <div className="rows">
          {b.rows.map((r) => (
            <div key={r.title} className="code-row">
              <div>
                {r.eyebrow && <p className="eyebrow" style={{ marginBottom: 8 }}>{r.eyebrow}</p>}
                <h2 className="h3">{r.title}</h2>
                {r.body && <p>{r.body}</p>}
                {r.link && (
                  <p>
                    <CtaLink className="textlink" href={r.link.href}>
                      {r.link.label} <span className="arrow">→</span>
                    </CtaLink>
                  </p>
                )}
              </div>
              {r.code && <CodeBlock code={r.code} label={r.title} />}
              {r.steps && (
                <ol className="steps-list">
                  {r.steps.map((s) => (
                    <li key={s}>
                      <span style={{ color: "var(--ink-2)", paddingTop: 6 }}>{s}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ))}
        </div>
      );
    case "grid":
      return (
        <div className={`grid grid-${b.cols ?? 3}`}>
          {b.items.map((it) => {
            const inner = (
              <>
                {it.icon && (
                  <div className="icon">
                    <Icon name={it.icon} />
                  </div>
                )}
                <h3 className="h3">{it.title}</h3>
                <p>{it.body}</p>
              </>
            );
            if (!it.href) return <div key={it.title} className="card">{inner}</div>;
            return it.href.startsWith("http") ? (
              <a key={it.title} href={it.href} className="card">
                {inner}
              </a>
            ) : (
              <Link key={it.title} href={it.href} className="card">
                {inner}
              </Link>
            );
          })}
        </div>
      );
    case "prose":
      return <Doc html={b.html} />;
    case "legal":
      return <Legal short={b.short} clauses={b.clauses} />;
  }
}

const slug = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .toLowerCase()
    .replace(/&[a-z]+;/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Long text: a contents column built from the h2s beside a readable column, both in the page container. */
export function Doc({ html, contents = "On this page" }: { html: string; contents?: string }) {
  const heads: { id: string; text: string }[] = [];
  const withIds = html.replace(/<h2>(.*?)<\/h2>/g, (_, inner: string) => {
    const id = slug(inner);
    heads.push({ id, text: inner.replace(/<[^>]+>/g, "") });
    return `<h2 id="${id}">${inner}</h2>`;
  });
  return (
    <div className="doc">
      <nav className="doc-aside" aria-label={contents}>
        {heads.length > 1 && (
          <>
            <p className="eyebrow">{contents}</p>
            {heads.map((h) => (
              <a key={h.id} href={`#${h.id}`}>
                {h.text}
              </a>
            ))}
          </>
        )}
      </nav>
      <div className="prose" dangerouslySetInnerHTML={{ __html: withIds }} />
    </div>
  );
}

/** Privacy and terms: the short version first, then each clause with a plain What it means note beside it. */
function Legal({ short, clauses }: { short: string; clauses: { title: string; html: string; means: string }[] }) {
  return (
    <div className="doc doc-legal">
      <nav className="doc-aside" aria-label="On this page">
        <p className="eyebrow">On this page</p>
        {clauses.map((c) => (
          <a key={c.title} href={`#${slug(c.title)}`}>
            {c.title}
          </a>
        ))}
      </nav>
      <div>
        <div className="short-box">
          <p className="eyebrow">The short version</p>
          <p>{short}</p>
        </div>
        {clauses.map((c) => (
          <section key={c.title} className="clause" id={slug(c.title)}>
            <div className="prose">
              <h2>{c.title}</h2>
              <div dangerouslySetInnerHTML={{ __html: c.html }} />
            </div>
            <aside className="means">
              <p className="means-label">What it means</p>
              <p>{c.means}</p>
            </aside>
          </section>
        ))}
      </div>
    </div>
  );
}

/** The one closing call to action. */
export function FinalCta({ title = "Ask once.", italic = "Watch it render." }: { title?: string; italic?: string }) {
  return (
    <section className="final">
      <div className="wrap">
        <Title title={title} italic={italic} />
        <p className="lead">Free to start. Your renders stay yours.</p>
        <CtaLink className="btn btn-primary" href="/signup">
          Start free <span className="arrow">→</span>
        </CtaLink>
      </div>
    </section>
  );
}

export function PostCard({ href, tag, title, meta, seed }: { href: string; tag: string; title: string; meta: string; seed: number }) {
  return (
    <Link href={href} className="post">
      <div className="thumb">
        <Cover seed={seed} />
      </div>
      <span className="tag">{tag}</span>
      <h3>{title}</h3>
      <span className="meta">{meta}</span>
    </Link>
  );
}
