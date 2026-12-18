import Image from "next/image";
import Link from "next/link";
import { Icon } from "./Icon";
import { Faq } from "./Widgets";
import { Cover } from "./Visuals";
import { CtaLink } from "./Swap";
import { CodeBlock } from "./CodeBlock";

export type Cta = { label: string; href: string };

export type Hero = {
  eyebrow: string;
  title: string;
  italic?: string;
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
  | { type: "split"; eyebrow?: string; title: string; italic?: string; body: string; bullets?: string[]; image: { src: string; w: number; h: number; alt: string }; flip?: boolean; cta?: Cta }
  | { type: "grid"; eyebrow?: string; title: string; italic?: string; sub?: string; cols?: 2 | 3 | 4; tone?: "night" | "sky"; items: { icon?: string; title: string; body: string; href?: string }[] }
  | { type: "steps"; eyebrow?: string; title: string; italic?: string; items: { title: string; body: string }[] }
  | { type: "stats"; title?: string; items: { value: string; label: string }[] }
  | { type: "compare"; eyebrow?: string; title: string; italic?: string; cols: [string, string]; rows: [string, string, string][] }
  | { type: "code"; eyebrow?: string; title: string; body?: string; code: string }
  | { type: "prose"; html: string }
  | { type: "faq"; title?: string; items: { q: string; a: string }[] }
  | { type: "quote"; text: string; by: string }
  | { type: "cta"; title: string; italic?: string; body?: string; primary?: Cta; secondary?: Cta };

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

export function PageHero({ hero }: { hero: Hero }) {
  return (
    <section className="hero">
      <div className="wrap">
        <div className="eyebrow reveal">{hero.eyebrow}</div>
        <div className="reveal" style={{ ["--d" as string]: "0.06s" }}>
          <Title as="h1" className="display" title={hero.title} italic={hero.italic} />
        </div>
        <p className="lead reveal" style={{ ["--d" as string]: "0.12s" }}>
          {hero.sub}
        </p>
        {(hero.primary || hero.secondary) && (
          <div className="hero-ctas reveal" style={{ ["--d" as string]: "0.18s" }}>
            {hero.primary && (
              <CtaLink className="btn btn-primary" href={hero.primary.href}>
                {hero.primary.label} <span className="arrow">→</span>
              </CtaLink>
            )}
            {hero.secondary && (
              <CtaLink className="btn btn-ghost" href={hero.secondary.href} signedIn={null}>
                {hero.secondary.label}
              </CtaLink>
            )}
          </div>
        )}
        {hero.note && <p className="hero-note reveal">{hero.note}</p>}
      </div>
      {hero.image && (
        <div className="window reveal" style={{ ["--d" as string]: "0.24s" }}>
          <div className="window-bar">
            <span className="dots">
              <i />
              <i />
              <i />
            </span>
            <span className="url">openrender · {hero.image.alt}</span>
            <span className="live">Live</span>
          </div>
          <div className="window-body">
            <Image src={hero.image.src} width={hero.image.w} height={hero.image.h} alt={hero.image.alt} priority sizes="(max-width: 1100px) 100vw, 1100px" />
          </div>
        </div>
      )}
    </section>
  );
}

function Head({ eyebrow, title, italic, sub, center = true }: { eyebrow?: string; title: string; italic?: string; sub?: string; center?: boolean }) {
  return (
    <div className={`${center ? "center " : ""}stack reveal`} style={{ marginBottom: 48 }}>
      {eyebrow && <div className="eyebrow">{eyebrow}</div>}
      <Title title={title} italic={italic} />
      {sub && <p className="lead">{sub}</p>}
    </div>
  );
}

export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => (
        <BlockView key={i} b={b} i={i} />
      ))}
    </>
  );
}

function BlockView({ b, i }: { b: Block; i: number }) {
  switch (b.type) {
    case "rows":
      return (
        <section className="pad-sm">
          <div className="wrap rows">
            {b.rows.map((r) => (
              <div key={r.title} className="code-row reveal">
                <div>
                  {r.eyebrow && <p className="eyebrow" style={{ marginBottom: 10 }}>{r.eyebrow}</p>}
                  <h2 className="h3">{r.title}</h2>
                  {r.body && <p>{r.body}</p>}
                  {r.link && (
                    <p>
                      <CtaLink className="linkish" href={r.link.href}>
                        {r.link.label} <span className="arrow">→</span>
                      </CtaLink>
                    </p>
                  )}
                </div>
                {r.code && <CodeBlock code={r.code} label={r.title} />}
                {r.steps && (
                  <ol className="steps-list">
                    {r.steps.map((x) => (
                      <li key={x}>
                        <span>{x}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            ))}
          </div>
        </section>
      );
    case "legal":
      return (
        <section className="pad-sm">
          <div className="wrap">
            <Legal short={b.short} clauses={b.clauses} />
          </div>
        </section>
      );
    case "split":
      return (
        <section className="pad-sm">
          <div className={`wrap split${b.flip ? " flip" : ""}`}>
            <div className="stack reveal">
              {b.eyebrow && <div className="eyebrow">{b.eyebrow}</div>}
              <Title className="h3" title={b.title} italic={b.italic} />
              <p className="muted" style={{ fontSize: 17 }}>
                {b.body}
              </p>
              {b.bullets && (
                <ul className="ticks">
                  {b.bullets.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              )}
              {b.cta && (
                <div style={{ marginTop: 24 }}>
                  <CtaLink className="btn btn-ghost" href={b.cta.href}>
                    {b.cta.label} <span className="arrow">→</span>
                  </CtaLink>
                </div>
              )}
            </div>
            <div className="shot reveal" style={{ ["--d" as string]: "0.1s" }}>
              <Image src={b.image.src} width={b.image.w} height={b.image.h} alt={b.image.alt} sizes="(max-width: 860px) 100vw, 640px" />
            </div>
          </div>
        </section>
      );
    case "grid": {
      const tone = b.tone === "night" ? "night band" : b.tone === "sky" ? "sky band" : "";
      return (
        <section className={`pad ${tone}`}>
          <div className="wrap">
            <Head eyebrow={b.eyebrow} title={b.title} italic={b.italic} sub={b.sub} />
            <div className={`grid grid-${b.cols ?? 3}`}>
              {b.items.map((it, n) => {
                const inner = (
                  <>
                    {it.icon && (
                      <div className="icon">
                        <Icon name={it.icon} />
                      </div>
                    )}
                    <h3>{it.title}</h3>
                    <p>{it.body}</p>
                  </>
                );
                const style = { ["--d" as string]: `${(n % 4) * 0.06}s` };
                return it.href ? (
                  <Link key={it.title} href={it.href} className="card reveal" style={style}>
                    {inner}
                  </Link>
                ) : (
                  <div key={it.title} className="card reveal" style={style}>
                    {inner}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      );
    }
    case "steps":
      return (
        <section className="pad">
          <div className="wrap">
            <Head eyebrow={b.eyebrow} title={b.title} italic={b.italic} />
            <div className={`grid grid-${Math.min(b.items.length, 4)}`}>
              {b.items.map((it, n) => (
                <div key={it.title} className="card reveal" style={{ ["--d" as string]: `${n * 0.08}s` }}>
                  <div className="stat" style={{ fontSize: 44, color: "var(--blue)" }}>
                    {n + 1}
                  </div>
                  <h3>{it.title}</h3>
                  <p>{it.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      );
    case "stats":
      return (
        <section className="pad-sm">
          <div className="wrap">
            {b.title && <Head title={b.title} />}
            <div className={`grid grid-${Math.min(b.items.length, 4)}`}>
              {b.items.map((it, n) => (
                <div key={it.label} className="reveal center" style={{ ["--d" as string]: `${n * 0.08}s` }}>
                  <div className="stat">{it.value}</div>
                  <p className="muted">{it.label}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      );
    case "compare":
      return (
        <section className="pad">
          <div className="wrap">
            <Head eyebrow={b.eyebrow} title={b.title} italic={b.italic} />
            <div className="table-scroll reveal">
              <table className="compare">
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
                      <td>{r[0]}</td>
                      <td>{r[1]}</td>
                      <td>{r[2]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      );
    case "code":
      return (
        <section className="pad-sm">
          <div className="narrow stack reveal">
            {b.eyebrow && <div className="eyebrow">{b.eyebrow}</div>}
            <h2 className="h3">{b.title}</h2>
            {b.body && <p className="muted">{b.body}</p>}
            <CodeBlock code={b.code} label={b.title} />
          </div>
        </section>
      );
    case "prose":
      return (
        <section className="pad-sm">
          <div className="narrow prose reveal" dangerouslySetInnerHTML={{ __html: b.html }} />
        </section>
      );
    case "faq":
      return (
        <section className="pad">
          <div className="wrap">
            <Head eyebrow="FAQ" title={b.title ?? "Good to know."} />
            <div className="reveal">
              <Faq items={b.items} />
            </div>
          </div>
        </section>
      );
    case "quote":
      return (
        <section className="pad-sm">
          <figure className="narrow center reveal" style={{ margin: "0 auto" }}>
            <blockquote className="h3" style={{ margin: 0 }}>
              “{b.text}”
            </blockquote>
            <figcaption className="muted" style={{ marginTop: 16 }}>
              {b.by}
            </figcaption>
          </figure>
        </section>
      );
    case "cta":
      return <FinalCta title={b.title} italic={b.italic} body={b.body} primary={b.primary} secondary={b.secondary} seed={i} />;
  }
}

export function FinalCta({
  title,
  italic,
  body,
  primary = { label: "Start free", href: "/signup" },
  secondary = { label: "Sign in", href: "/signin" },
  seed = 0,
}: {
  title: string;
  italic?: string;
  body?: string;
  primary?: Cta;
  secondary?: Cta;
  seed?: number;
}) {
  return (
    <section className="final violet" style={{ marginTop: 40 }}>
      <span className="final-glow" aria-hidden="true" />
      <div className="wrap stack" style={{ position: "relative" }}>
        <Title title={title} italic={italic} />
        {body && (
          <p className="lead" style={{ margin: "18px auto 0" }}>
            {body}
          </p>
        )}
        <div className="hero-ctas" data-seed={seed}>
          <CtaLink className="btn btn-light" href={primary.href}>
            {primary.label} <span className="arrow">→</span>
          </CtaLink>
          <CtaLink className="btn btn-outline-light" href={secondary.href} signedIn={primary.href === "/signup" ? null : undefined}>
            {secondary.label}
          </CtaLink>
        </div>
      </div>
    </section>
  );
}

export function PostCard({ href, tag, title, meta, seed }: { href: string; tag: string; title: string; meta: string; seed: number }) {
  return (
    <Link href={href} className="post reveal" style={{ ["--d" as string]: `${(seed % 3) * 0.08}s` }}>
      <div className="thumb">
        <Cover seed={seed} />
      </div>
      <span className="tag">{tag}</span>
      <h3>{title}</h3>
      <span className="meta">{meta}</span>
    </Link>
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
