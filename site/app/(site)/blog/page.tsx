import type { Metadata } from "next";
import { PageHero, PostCards } from "@/components/Blocks";
import { posts } from "@/lib/posts";

export const metadata: Metadata = { title: "Blog", description: "Product updates and ideas from OpenRender." };

export default function Blog() {
  return (
    <>
      <PageHero hero={{ title: "Blog", sub: "Posts about OpenRender: what changed, and how it works." }} />
      <section className="hm-sec hm-sec-tight hm-col">
        <PostCards list={posts} />
      </section>
    </>
  );
}
