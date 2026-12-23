import type { Metadata } from "next";
import { PageHero } from "@/components/Blocks";
import { news } from "@/lib/news";
import { GITHUB } from "@/lib/site";

export const metadata: Metadata = { title: "What's new", description: "What changed in OpenRender, newest first, a line each." };

export default function WhatsNew() {
  return (
    <>
      <PageHero hero={{ title: "What's new", sub: "What changed, newest first, one line each." }} />
      <section className="hm-sec hm-sec-tight hm-col hm-news">
        {news.map((n) => (
          <section key={n.date} className="hm-news-day">
            <h2>{n.date}</h2>
            <ul>
              {n.items.map((it) => (
                <li key={it}>{it}</li>
              ))}
            </ul>
          </section>
        ))}
        <a className="hm-textlink" href={`${GITHUB}/blob/main/CHANGELOG.md`}>
          The full changelog on GitHub
        </a>
      </section>
    </>
  );
}
