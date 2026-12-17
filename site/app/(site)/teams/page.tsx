import type { Metadata } from "next";
import { Blocks, PageHero } from "@/components/Blocks";
import { GITHUB } from "@/lib/site";

export const metadata: Metadata = { title: "Teams", description: "OpenRender for teams: one design system, every agent, your own infrastructure." };

export default function Teams() {
  return (
    <>
      <PageHero
        hero={{
          eyebrow: "OpenRender for teams",
          title: "Every agent on the team,",
          italic: "one way of working.",
          sub: "Whatever agent each person uses, the artifacts look and behave the same, follow one design system, and live where your team decides.",
          primary: { label: "Talk to us", href: `${GITHUB}/issues` },
          secondary: { label: "Start free", href: "/signup" },
          image: { src: "/media/ds.webp", w: 1440, h: 757, alt: "A team design system" },
        }}
      />
      <Blocks
        blocks={[
          { type: "stats", items: [{ value: "Any", label: "MCP agent, side by side" }, { value: "1", label: "design system everything follows" }, { value: "100%", label: "of the code is yours to audit" }] },
          {
            type: "grid",
            eyebrow: "Why teams pick it",
            title: "No vendor between",
            italic: "you and your work",
            cols: 2,
            items: [
              { icon: "plug", title: "Bring any agent", body: "Claude Code for one, Cursor for another, Codex for a third. They all build the same artifacts." },
              { icon: "palette", title: "One design system", body: "Designs, decks and dashboards take their look from it and follow its edits live." },
              { icon: "cloud", title: "Self-host it", body: "Run the server on your own infrastructure. It's one Node process and plain files." },
              { icon: "history", title: "Who changed what", body: "Versions name every person and agent who edited." },
            ],
          },
          { type: "split", title: "Dashboards your", italic: "whole team trusts", body: "Every number shows where it came from, so a review starts with the data, not an argument about it.", image: { src: "/media/dash.webp", w: 1440, h: 757, alt: "A dashboard" } },
          { type: "faq", title: "Questions from teams.", items: [
            { q: "Is there a team plan?", a: "Not yet. Hosted renders are personal for now. Teams run OpenRender on their own infrastructure, and shared hosted spaces are on the way." },
            { q: "Can we self-host?", a: "Yes. It's MIT licensed, one Node process and plain files. Put the data folder wherever your team keeps things." },
            { q: "Do we need one agent vendor?", a: "No. Any MCP agent works, and the CLI and HTTP API cover scripts and CI." },
          ] },
          { type: "cta", title: "Bring OpenRender", italic: "to your team.", primary: { label: "Talk to us", href: `${GITHUB}/issues` }, secondary: { label: "Start free", href: "/signup" } },
        ]}
      />
    </>
  );
}
