import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Blocks, PageHero } from "@/components/Blocks";
import { pages, pageSlugs } from "@/lib/pages";
import { AgentBar } from "@/components/AgentBar";
import { agentPrompt, pageMarkdown } from "@/lib/markdown";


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
      {p.agent && (
        <div className="wrap" style={{ marginBottom: 48 }}>
          <AgentBar prompt={agentPrompt} md={pageMarkdown(slug)} />
        </div>
      )}
      <Blocks blocks={p.blocks} />
    </>
  );
}
