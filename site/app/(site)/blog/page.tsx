import type { Metadata } from "next";
import { PageHero, PostCard } from "@/components/Blocks";
import { posts } from "@/lib/posts";

export const metadata: Metadata = { title: "Blog", description: "Product updates and ideas from OpenRender." };

export default function Blog() {
  return (
    <>
      <PageHero hero={{ eyebrow: "Blog", title: "Notes from", italic: "the render loop.", sub: "Product news, behind-the-scenes bits, and ideas for getting the most out of your agent." }} />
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
