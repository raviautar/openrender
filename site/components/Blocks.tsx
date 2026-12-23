import Image from "next/image";
import Link from "next/link";
import { CtaLink } from "./Swap";
import { CodeBlock } from "./CodeBlock";

export type Cta = { label: string; href: string };

export type Hero = {
  title: string;
  sub: string;
  primary?: Cta;
  secondary?: Cta;
  note?: string;
  image?: { src: string; w: number; h: number; alt: string };
};

export type Row = { eyebrow?: string; title: string; body?: string; code?: string; steps?: string[]; link?: Cta };

export type Block =
  | { type: "rows"; rows: Row[] }
  | { type: "legal"; short: string; clauses: { title: string; html: string; means: string }[] }
  | { type: "grid"; title: string; cols?: 2 | 3 | 4; items: { title: string; body: string; href?: string }[] }
  | { type: "compare"; title: string; cols: [string, string]; rows: [string, string, string][] }
  | { type: "code"; title: string; body?: string; code: string }
  | { type: "prose"; html: string }
  | { type: "faq"; title?: string; items: { q: string; a: string }[] };

/** The top of a page: a big plain title, one line under it, at most two buttons. */
export function PageHero({ hero }: { hero: Hero }) {
  return (
    <section className="hm-hero hm-page-hero">
      <div className="hm-col">
        <h1 className="hm-h1 hm-h1-page">{hero.title}</h1>
        <p className="hm-lead">{hero.sub}</p>
        {(hero.primary || hero.secondary) && (
          <div className="hm-ctas">
            {hero.primary && (
              <CtaLink className="hm-btn hm-btn-ink" href={hero.primary.href}>
                {hero.primary.label}
              </CtaLink>
            )}
            {hero.secondary && (
              <CtaLink className="hm-btn hm-btn-line" href={hero.secondary.href} signedIn={null}>
                {hero.secondary.label}
              </CtaLink>
            )}
          </div>
        )}
        {hero.note && <p className="hm-note">{hero.note}</p>}
      </div>
      {hero.image && (
        <div className="hm-col">
          <div className="hm-shot">
            <Image src={hero.image.src} width={hero.image.w} height={hero.image.h} alt={hero.image.alt} priority sizes="(max-width: 1240px) 100vw, 1200px" />
          </div>
        </div>
      )}
    </section>
  );
}

export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => (
        <BlockView key={i} b={b} />
      ))}
    </>
  );
}

function BlockView({ b }: { b: Block }) {
  switch (b.type) {
    case "rows":
      return (
        <section className="hm-sec hm-col hm-rows">
          {b.rows.map((r) => (
            <div key={r.title} className="hm-row">
              <div className="hm-row-words">
                {r.eyebrow && <span className="hm-chip">{r.eyebrow}</span>}
                <h2 className="hm-h3">{r.title}</h2>
                {r.body && <p>{r.body}</p>}
                {r.link && (
                  <CtaLink className="hm-textlink" href={r.link.href}>
                    {r.link.label}
                  </CtaLink>
                )}
              </div>
              {r.code && <CodeBlock code={r.code} label={r.title} />}
              {r.steps && (
                <ol className="hm-steps">
                  {r.steps.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ol>
              )}
            </div>
          ))}
        </section>
      );
    case "legal":
      return (
        <section className="hm-sec hm-col">
          <Legal short={b.short} clauses={b.clauses} />
        </section>
      );
    case "grid":
      return (
        <section className="hm-sec hm-col">
          <h2 className="hm-h2 hm-h2-gap">{b.title}</h2>
          <div className={`hm-cards hm-cards-${b.cols ?? 3}`}>
            {b.items.map((it) =>
              it.href ? (
                <Link key={it.title} href={it.href} className="hm-tile hm-tile-link">
                  <h3>{it.title}</h3>
                  <p>{it.body}</p>
                </Link>
              ) : (
                <div key={it.title} className="hm-tile">
                  <h3>{it.title}</h3>
                  <p>{it.body}</p>
                </div>
              ),
            )}
          </div>
        </section>
      );
    case "compare":
      return (
        <section className="hm-sec hm-col">
          <h2 className="hm-h2 hm-h2-gap">{b.title}</h2>
          <div className="hm-table-scroll">
            <table className="hm-table">
              <thead>
                <tr>
                  <th />
                  <th>{b.cols[0]}</th>
                  <th>{b.cols[1]}</th>
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r) => (
                  <tr key={r[0]}>
                    <th scope="row">{r[0]}</th>
                    <td>{r[1]}</td>
                    <td>{r[2]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      );
    case "code":
      return (
        <section className="hm-sec hm-col hm-narrow">
          <h2 className="hm-h2">{b.title}</h2>
          {b.body && <p className="hm-under">{b.body}</p>}
          <CodeBlock code={b.code} label={b.title} />
        </section>
      );
    case "prose":
      return (
        <section className="hm-sec hm-col">
          <div className="hm-prose" dangerouslySetInnerHTML={{ __html: b.html }} />
        </section>
      );
    case "faq":
      return (
        <section className="hm-sec hm-col">
          <h2 className="hm-h2 hm-h2-gap">{b.title ?? "Good to know"}</h2>
          <div className="hm-faq">
            {b.items.map((it) => (
              <details key={it.q}>
                <summary>{it.q}</summary>
                <p>{it.a}</p>
              </details>
            ))}
          </div>
        </section>
      );
  }
}

/** Post cards, as on the home page: the cover, the title, the date. */
export function PostCards({ list }: { list: { slug: string; title: string; date: string; mins: number }[] }) {
  return (
    <div className="hm-posts">
      {list.map((p, n) => (
        <Link key={p.slug} href={`/blog/${p.slug}`} className="hm-post">
          <span className="hm-post-art">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/art/covers/cover-${n % 4}.svg`} alt="" />
          </span>
          <h3>{p.title}</h3>
          <span className="hm-post-meta">
            {p.date} · {p.mins} min
          </span>
        </Link>
      ))}
    </div>
  );
}

const slug = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .toLowerCase()
    .replace(/&[a-z]+;/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Privacy and terms: the short version first, then each clause with a plain What it means note beside it. */
function Legal({ short, clauses }: { short: string; clauses: { title: string; html: string; means: string }[] }) {
  return (
    <div className="hm-legal">
      <nav className="hm-legal-aside" aria-label="On this page">
        <p>On this page</p>
        {clauses.map((c) => (
          <a key={c.title} href={`#${slug(c.title)}`}>
            {c.title}
          </a>
        ))}
      </nav>
      <div>
        <div className="hm-short">
          <span className="hm-chip">The short version</span>
          <p>{short}</p>
        </div>
        {clauses.map((c) => (
          <section key={c.title} className="hm-clause" id={slug(c.title)}>
            <div className="hm-prose">
              <h2>{c.title}</h2>
              <div dangerouslySetInnerHTML={{ __html: c.html }} />
            </div>
            <aside className="hm-means">
              <p className="hm-means-label">What it means</p>
              <p>{c.means}</p>
            </aside>
          </section>
        ))}
      </div>
    </div>
  );
}
