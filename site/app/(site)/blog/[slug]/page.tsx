import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Doc, FinalCta } from "@/components/Blocks";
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
        <header className="page-hero">
          <div className="wrap">
            <Link href="/blog" className="tag">
              ← {p.tag}
            </Link>
            <h1 className="h2">{p.title}</h1>
            <p className="lead">{p.dek}</p>
            <p className="muted small" style={{ margin: 0 }}>
              {p.author} · {p.date} · {p.mins} min read
            </p>
          </div>
        </header>
        <div className="wrap">
          <div className="cover">
            <Cover seed={seed} />
          </div>
          <Doc html={p.html} />
        </div>
      </article>
      <FinalCta />
    </>
  );
}
