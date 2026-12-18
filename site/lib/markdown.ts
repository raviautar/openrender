import { pages, type Page } from "./pages";

export const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://openrender-site.vercel.app";

/** The one line a person pastes to their agent. */
export const agentPrompt = `Read ${SITE}/llms.txt and connect yourself to OpenRender.`;

const abs = (href: string) => (href.startsWith("/") ? SITE + href : href);

/** Small HTML (the site's own prose) to Markdown: headings, paragraphs, lists, links, code, bold. */
function htmlToMd(html: string) {
  return html
    .replace(/<h2[^>]*>(.*?)<\/h2>/g, "\n## $1\n\n")
    .replace(/<h3[^>]*>(.*?)<\/h3>/g, "\n### $1\n\n")
    .replace(/<li>(.*?)<\/li>/g, "- $1\n")
    .replace(/<\/?(ul|ol)>/g, "\n")
    .replace(/<p>(.*?)<\/p>/g, "$1\n\n")
    .replace(/<a href="([^"]+)">(.*?)<\/a>/g, (_, h: string, t: string) => `[${t}](${abs(h)})`)
    .replace(/<code>(.*?)<\/code>/g, "`$1`")
    .replace(/<(b|strong)>(.*?)<\/\1>/g, "**$2**")
    .replace(/<(em|i)>(.*?)<\/\1>/g, "_$2_")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function pageMarkdown(slug: string, p: Page = pages[slug]) {
  const out = [`# ${p.hero.title}${p.hero.italic ? ` ${p.hero.italic}` : ""}`, "", p.hero.sub, "", `Source: ${SITE}/${slug}`];
  for (const b of p.blocks) {
    if (b.type === "rows")
      for (const r of b.rows) {
        out.push("", `## ${r.eyebrow ? `${r.eyebrow}: ` : ""}${r.title}`);
        if (r.body) out.push("", r.body);
        if (r.link) out.push("", `[${r.link.label}](${abs(r.link.href)})`);
        if (r.code) out.push("", "```", r.code, "```");
        if (r.steps) out.push("", ...r.steps.map((s, n) => `${n + 1}. ${s}`));
      }
    else if (b.type === "grid") {
      if (b.title) out.push("", `## ${b.title}${b.italic ? ` ${b.italic}` : ""}`);
      out.push("", ...b.items.map((it) => `- **${it.href ? `[${it.title}](${abs(it.href)})` : it.title}**: ${it.body}`));
    } else if (b.type === "code") {
      out.push("", `## ${b.eyebrow ? `${b.eyebrow}: ` : ""}${b.title}`);
      if (b.body) out.push("", b.body);
      out.push("", "```", b.code, "```");
    } else if (b.type === "steps") out.push("", `## ${b.title}${b.italic ? ` ${b.italic}` : ""}`, "", ...b.items.map((it, n) => `${n + 1}. **${it.title}**: ${it.body}`));
    else if (b.type === "split") out.push("", `## ${b.title}${b.italic ? ` ${b.italic}` : ""}`, "", b.body, ...(b.bullets ?? []).map((x) => `- ${x}`));
    else if (b.type === "compare") out.push("", `## ${b.title}${b.italic ? ` ${b.italic}` : ""}`, "", `| | ${b.cols[0]} | ${b.cols[1]} |`, "|---|---|---|", ...b.rows.map((r) => `| ${r.join(" | ")} |`));
    else if (b.type === "faq") out.push("", ...b.items.flatMap((it) => [`### ${it.q}`, "", it.a, ""]));
    else if (b.type === "prose") out.push("", htmlToMd(b.html));
    else if (b.type === "legal") {
      out.push("", `> ${b.short}`);
      for (const c of b.clauses) out.push("", `## ${c.title}`, "", htmlToMd(c.html), "", `_What it means: ${c.means}_`);
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
