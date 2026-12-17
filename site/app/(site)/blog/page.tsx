import type { Metadata } from "next";
import { PageHero, PostCard } from "@/components/Blocks";
import { posts } from "@/lib/posts";

export const metadata: Metadata = { title: "Blog", description: "Product updates and ideas from OpenRender." };

export default function Blog() {
  return (
    <>
      <PageHero hero={{ eyebrow: "Blog", title: "Notes from", italic: "the render loop.", sub: "Product updates, how we build, and working with agents." }} />
      <section style={{ paddingBottom: "clamp(72px, 9vw, 128px)" }}>
        <div className="wrap grid grid-3" style={{ rowGap: 48 }}>
          {posts.map((p, n) => (
            <PostCard key={p.slug} href={`/blog/${p.slug}`} tag={p.tag} title={p.title} meta={`${p.author} · ${p.date} · ${p.mins} min`} seed={n} />
          ))}
        </div>
      </section>
    </>
  );
}
