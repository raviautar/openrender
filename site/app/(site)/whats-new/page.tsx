import { readFileSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { Doc, PageHero } from "@/components/Blocks";

export const metadata: Metadata = { title: "What's new", description: "Every OpenRender release, newest first." };

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function inline(s: string) {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
}

/** The changelog as HTML: one h2 per release, its bullets below. */
function releasesHtml() {
  let md = "";
  try {
    md = readFileSync(path.join(process.cwd(), "..", "CHANGELOG.md"), "utf8");
  } catch {
    return "<p>The changelog is on GitHub.</p>";
  }
  const out: { title: string; items: string[] }[] = [];
  for (const line of md.split("\n")) {
    if (line.startsWith("## ")) out.push({ title: line.slice(3).trim(), items: [] });
    else if (line.startsWith("- ") && out.length) out[out.length - 1].items.push(line.slice(2));
  }
  return out
    .slice(0, 12)
    .map((r) => `<h2>${esc(r.title === "Unreleased" ? "Coming next" : r.title)}</h2><ul>${r.items.map((it) => `<li>${inline(it)}</li>`).join("")}</ul>`)
    .join("");
}

export default function WhatsNew() {
  return (
    <>
      <PageHero hero={{ eyebrow: "What's new", title: "Shipped", italic: "lately.", sub: "Every release, newest first, straight from the changelog." }} />
      <section style={{ paddingBottom: "clamp(72px, 9vw, 128px)" }}>
        <div className="wrap">
          <Doc html={releasesHtml()} contents="Releases" />
        </div>
      </section>
    </>
  );
}
