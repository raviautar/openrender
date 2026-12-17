import type { Metadata } from "next";
import { Blocks, PageHero } from "@/components/Blocks";
import { STORY } from "@/lib/site";

export const metadata: Metadata = { title: "Lab", description: "How OpenRender is built: agents that study, draw, build, walk and ship." };

export default function Lab() {
  return (
    <>
      <PageHero
        hero={{
          eyebrow: "OpenRender Lab",
          title: "Software built",
          italic: "by walking it.",
          sub: "OpenRender is made by teams of agents: one studies how a thing behaves, others build it, another clicks through until it matches. The Lab is where we write that down.",
          primary: { label: "Read the story", href: STORY },
          secondary: { label: "What's new", href: "/whats-new" },
        }}
      />
      <Blocks
        blocks={[
          {
            type: "steps",
            eyebrow: "One cycle",
            title: "Study, draw,",
            italic: "build, walk.",
            items: [
              { title: "Study", body: "An agent walks one artifact type in the browser and notes what it does and how it looks." },
              { title: "Draw", body: "It draws the journeys a person takes through it." },
              { title: "Build", body: "Developer agents build the same thing in OpenRender's own code." },
              { title: "Walk & ship", body: "A reviewing agent clicks through, sends back what doesn't match, and ships it once it does." },
            ],
          },
          { type: "stats", items: [{ value: "Dec 2", label: "first commit" }, { value: "Dec 15", label: "all seven types in" }, { value: "Daily", label: "releases, each walked first" }] },
          {
            type: "grid",
            eyebrow: "Experiments",
            title: "On the",
            italic: "bench",
            cols: 3,
            items: [
              { icon: "cloud", title: "Hosted renders", body: "Your renders online and only yours. Live now, in beta." },
              { icon: "mic", title: "Speak to render", body: "Pairing dictation with agents so you can steer a design out loud." },
              { icon: "users", title: "Shared spaces", body: "Renders a whole team can open, with one design system." },
            ],
          },
          { type: "cta", title: "Try what's", italic: "already shipped." },
        ]}
      />
    </>
  );
}
