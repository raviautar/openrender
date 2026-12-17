import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Blocks, PageHero } from "@/components/Blocks";
import { pages, pageSlugs } from "@/lib/pages";


export function generateStaticParams() {
  return pageSlugs.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const p = pages[slug];
  return p ? { title: p.title, description: p.description } : {};
}

export default async function Page({ params }: PageProps<"/[slug]">) {
  const { slug } = await params;
  const p = pages[slug];
  if (!p) notFound();
  return (
    <>
      <PageHero hero={p.hero} />
      <Blocks blocks={p.blocks} />
    </>
  );
}
