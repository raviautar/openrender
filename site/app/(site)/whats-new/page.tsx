import { readFileSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { PageHero } from "@/components/Blocks";

export const metadata: Metadata = { title: "What's new", description: "Every OpenRender release, newest first." };

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function inline(s: string) {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
}

function releases() {
  let md = "";
  try {
    md = readFileSync(path.join(process.cwd(), "..", "CHANGELOG.md"), "utf8");
  } catch {
    return [];
  }
  const out: { title: string; items: string[] }[] = [];
  for (const line of md.split("\n")) {
    if (line.startsWith("## ")) out.push({ title: line.slice(3).trim(), items: [] });
    else if (line.startsWith("- ") && out.length) out[out.length - 1].items.push(line.slice(2));
  }
  return out.slice(0, 12);
}

export default function WhatsNew() {
  const rel = releases();
  return (
    <>
      <PageHero hero={{ eyebrow: "What's new", title: "Shipped", italic: "lately.", sub: "Every release, the day it's walked. Straight from the changelog." }} />
      <section className="pad-sm">
        <div className="narrow prose">
          {rel.map((r) => (
            <div key={r.title} className="reveal">
              <h2>{r.title === "Unreleased" ? "Coming next" : r.title}</h2>
              <ul>
                {r.items.map((it, n) => (
                  <li key={n} dangerouslySetInnerHTML={{ __html: inline(it) }} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
