import type { Metadata } from "next";
import { PageHero, PostCard } from "@/components/Blocks";
import { posts } from "@/lib/posts";

export const metadata: Metadata = { title: "Blog", description: "Product updates and ideas from OpenRender." };

export default function Blog() {
  return (
    <>
      <PageHero hero={{ eyebrow: "Blog", title: "Blog", sub: "Posts about OpenRender: what changed, and how it works." }} />
      <section className="pad-sm">
        <div className="wrap grid grid-3">
          {posts.map((p, n) => (
            <PostCard key={p.slug} href={`/blog/${p.slug}`} tag={p.tag} title={p.title} meta={`${p.author} · ${p.date} · ${p.mins} min`} seed={n} />
          ))}
        </div>
      </section>
    </>
  );
}
