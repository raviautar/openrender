import type { Metadata } from "next";
import Link from "next/link";
import { Blocks, PageHero } from "@/components/Blocks";
import { CtaLink } from "@/components/Swap";
import { GITHUB } from "@/lib/site";

export const metadata: Metadata = { title: "Pricing", description: "OpenRender is free. Local forever, hosted while in beta." };

const plans = [
  {
    name: "Local",
    sticker: { text: "Yours forever", bg: "#d9e8ff", rot: -4 },
    eyebrow: "On your own machine",
    price: "Free",
    per: "forever",
    blurb: "On your own machine, MIT licensed.",
    items: ["All seven artifact types", "Any MCP agent, CLI and HTTP", "Plain files on your disk", "Works offline, no account"],
    cta: { label: "Install guide", href: "/install" },
  },
  {
    name: "Hosted",
    sticker: { text: "Beta", bg: "#e7e1ff", rot: 3 },
    eyebrow: "Online, only for you",
    price: "Free",
    per: "while in beta",
    blurb: "Your renders online, only for you.",
    items: ["Sign up with email in seconds", "Your renders, open from anywhere", "Visible only to you", "Same formats as local, export any time"],
    cta: { label: "Start free", href: "/signup" },
    featured: true,
  },
  {
    name: "Teams",
    sticker: { text: "Coming soon", bg: "#ffd9b8", rot: -3 },
    eyebrow: "For the whole team",
    price: "Soon",
    per: "",
    blurb: "Shared spaces for the whole team.",
    items: ["Shared renders and design systems", "Every agent on the team", "Self-host today, hosted next", "Tell us what you need"],
    cta: { label: "Talk to us", href: `${GITHUB}/issues` },
  },
];

const compare: { group: string; rows: [string, ...(string | boolean)[]][] }[] = [
  {
    group: "Making things",
    rows: [
      ["Designs, whiteboards, docs", true, true, true],
      ["Slides, sheets, dashboards", true, true, true],
      ["Design systems", true, true, true],
      ["Comments and versions", true, true, true],
      ["Export to Word, PDF, PowerPoint, Excel", true, true, true],
    ],
  },
  {
    group: "Where it lives",
    rows: [
      ["Plain files on your disk", true, false, true],
      ["Open from any device", false, true, true],
      ["Works offline", true, false, "Self-hosted"],
      ["Account needed", false, true, true],
    ],
  },
  {
    group: "Agents",
    rows: [
      ["Any MCP agent", true, "Soon", "Soon"],
      ["CLI and HTTP API", true, "Soon", "Soon"],
      ["Start a design or doc by hand", true, true, true],
    ],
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
              <span className="sticker" style={{ background: p.sticker.bg, transform: `rotate(${p.sticker.rot}deg)` }}>
                {p.sticker.text}
              </span>
              <div className="plan-eyebrow">{p.eyebrow}</div>
              <strong style={{ fontSize: 22 }}>{p.name}</strong>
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
              <CtaLink href={p.cta.href} className={`btn btn-block ${p.featured ? "btn-light" : "btn-primary"}`}>
                {p.cta.label}
              </CtaLink>
              {p.featured && <div className="plan-tab">Where most people start</div>}
            </div>
          ))}
        </div>
      </section>
      <section className="pad">
        <div className="wrap">
          <div className="center stack" style={{ marginBottom: 40 }}>
            <h2 className="h2">
              Compare <em>side by side.</em>
            </h2>
          </div>
          <div className="cmp">
            <div className="cmp-head">
              <div className="cmp-head-title">
                <span>
                  Start rendering <em>today</em>
                </span>
                <CtaLink href="/signup" className="btn btn-primary btn-sm">
                  Start free
                </CtaLink>
              </div>
              {plans.map((p) => (
                <span key={p.name} className="sticker" style={{ background: p.sticker.bg, transform: `rotate(${p.sticker.rot}deg)` }}>
                  {p.name}
                </span>
              ))}
            </div>
            {compare.map((g) => (
              <div key={g.group} className="cmp-group">
                <div className="cmp-group-title">{g.group}</div>
                {g.rows.map((r) => (
                  <div key={r[0]} className="cmp-row">
                    <span>{r[0]}</span>
                    {r.slice(1).map((c, n) => (
                      <span key={n} className="cmp-cell">
                        {c === true ? <b className="yes">✓</b> : c === false ? <span className="no">–</span> : c}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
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
