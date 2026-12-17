import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FinalCta } from "@/components/Blocks";
import { Cover } from "@/components/Visuals";
import { postBySlug, posts } from "@/lib/posts";


export function generateStaticParams() {
  return posts.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: PageProps<"/blog/[slug]">): Promise<Metadata> {
  const p = postBySlug((await params).slug);
  return p ? { title: p.title, description: p.dek } : {};
}

export default async function PostPage({ params }: PageProps<"/blog/[slug]">) {
  const { slug } = await params;
  const p = postBySlug(slug);
  if (!p) notFound();
  const seed = posts.indexOf(p);
  return (
    <>
      <article>
        <header className="hero" style={{ paddingBottom: 24 }}>
          <div className="narrow">
            <Link href="/blog" className="tag reveal">
              ← {p.tag}
            </Link>
            <h1 className="h2 reveal" style={{ marginTop: 18, ["--d" as string]: "0.05s" }}>
              {p.title}
            </h1>
            <p className="lead reveal" style={{ ["--d" as string]: "0.1s" }}>
              {p.dek}
            </p>
            <p className="hero-note reveal">
              {p.author} · {p.date} · {p.mins} min read
            </p>
          </div>
        </header>
        <div className="narrow reveal" style={{ position: "relative", aspectRatio: "16 / 8", borderRadius: 22, overflow: "hidden" }}>
          <Cover seed={seed} />
        </div>
        <section className="pad-sm">
          <div className="narrow prose" dangerouslySetInnerHTML={{ __html: p.html }} />
        </section>
      </article>
      <FinalCta title="Ask once." italic="Watch it render." />
    </>
  );
}
