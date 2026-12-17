import type { Metadata } from "next";
import Link from "next/link";
import { Blocks, PageHero } from "@/components/Blocks";
import { GITHUB } from "@/lib/site";

export const metadata: Metadata = { title: "Pricing", description: "OpenRender is free. Local forever, hosted while in beta." };

const plans = [
  {
    name: "Local",
    price: "Free",
    per: "forever",
    blurb: "On your own machine, MIT licensed.",
    items: ["All seven artifact types", "Any MCP agent, CLI and HTTP", "Plain files on your disk", "Works offline, no account"],
    cta: { label: "Install guide", href: "/install" },
  },
  {
    name: "Hosted",
    badge: "Beta",
    price: "Free",
    per: "while in beta",
    blurb: "Your renders online, only for you.",
    items: ["Sign up with email in seconds", "Your renders, open from anywhere", "Visible only to you", "Same formats as local, export any time"],
    cta: { label: "Start free", href: "/signup" },
    featured: true,
  },
  {
    name: "Teams",
    price: "Soon",
    per: "",
    blurb: "Shared spaces for the whole team.",
    items: ["Shared renders and design systems", "Every agent on the team", "Self-host today, hosted next", "Tell us what you need"],
    cta: { label: "Talk to us", href: `${GITHUB}/issues` },
  },
];

export default function Pricing() {
  return (
    <>
      <PageHero hero={{ eyebrow: "Pricing", title: "Free.", italic: "Really.", sub: "OpenRender is open source. Run it yourself for free forever, or let us host your renders, free while in beta." }} />
      <section className="pad-sm" style={{ paddingTop: 0 }}>
        <div className="wrap plans">
          {plans.map((p, n) => (
            <div key={p.name} className={`plan reveal${p.featured ? " featured" : ""}`} style={{ ["--d" as string]: `${n * 0.08}s` }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <strong style={{ fontSize: 18 }}>{p.name}</strong>
                {p.badge && <span className="badge">{p.badge}</span>}
              </div>
              <div>
                <div className="price">{p.price}</div>
                <div className="muted small">{p.per || "\u00a0"}</div>
              </div>
              <p className="muted" style={{ margin: 0 }}>
                {p.blurb}
              </p>
              <ul>
                {p.items.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
              <Link href={p.cta.href} className={`btn btn-block ${p.featured ? "btn-light" : "btn-primary"}`}>
                {p.cta.label}
              </Link>
            </div>
          ))}
        </div>
      </section>
      <Blocks
        blocks={[
          { type: "faq", title: "Pricing questions.", items: [
            { q: "Will hosted stay free?", a: "It's free while in beta. If that changes we'll say so well ahead, and local OpenRender stays free forever either way." },
            { q: "Is there a catch?", a: "No ads, no tracking, no selling data. The code is public so you can check." },
            { q: "Can I move from hosted to local?", a: "Yes. The formats are the same, so your renders export and open locally." },
          ] },
          { type: "cta", title: "Start free.", italic: "Stay free." },
        ]}
      />
    </>
  );
}
