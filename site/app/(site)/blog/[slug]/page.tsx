import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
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
    <article className="hm-article">
      <header className="hm-hero hm-col hm-article-head">
        <Link href="/blog" className="hm-back">
          ← Blog
        </Link>
        <h1 className="hm-h1 hm-h1-post">{p.title}</h1>
        <p className="hm-lead">{p.dek}</p>
        <p className="hm-note">
          {p.author} · {p.date} · {p.mins} min read
        </p>
      </header>
      <div className="hm-col hm-article-art">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/art/covers/cover-${seed % 4}.svg`} alt="" />
      </div>
      <div className="hm-col">
        <div className="hm-prose" dangerouslySetInnerHTML={{ __html: p.html }} />
        <Link href="/blog" className="hm-textlink hm-article-end">
          All posts
        </Link>
      </div>
    </article>
  );
}
