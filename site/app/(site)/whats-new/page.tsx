import type { Metadata } from "next";
import { PageHero } from "@/components/Blocks";
import { news } from "@/lib/news";
import { GITHUB } from "@/lib/site";

export const metadata: Metadata = { title: "What's new", description: "What changed in OpenRender, newest first, a line each." };

export default function WhatsNew() {
  return (
    <>
      <PageHero hero={{ eyebrow: "What's new", title: "Shipped", italic: "lately.", sub: "The good stuff we shipped, newest first, one line each." }} />
      <section style={{ paddingBottom: "clamp(72px, 9vw, 128px)" }}>
        <div className="wrap news">
          {news.map((n) => (
            <section key={n.date} className="news-day">
              <h2 className="news-date">{n.date}</h2>
              <ul>
                {n.items.map((it) => (
                  <li key={it}>{it}</li>
                ))}
              </ul>
            </section>
          ))}
          <p className="muted small">
            Want every nut and bolt? The full changelog is <a className="textlink" href={`${GITHUB}/blob/main/CHANGELOG.md`}>on GitHub</a>.
          </p>
        </div>
      </section>
    </>
  );
}
