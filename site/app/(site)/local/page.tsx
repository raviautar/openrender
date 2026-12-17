import type { Metadata } from "next";
import { Blocks, PageHero } from "@/components/Blocks";
import { GITHUB } from "@/lib/site";

export const metadata: Metadata = {
  title: "Run it locally",
  description: "OpenRender on your own machine: one Node process, no account, plain files on your disk.",
};

export default function Local() {
  return (
    <>
      <PageHero
        hero={{
          eyebrow: "OpenRender · local",
          title: "Your machine.",
          italic: "Your files.",
          sub: "Run OpenRender as one Node process on 127.0.0.1. No account, no npm packages, no network. Every artifact is a folder of plain files you can read, diff and keep.",
          primary: { label: "Install guide", href: "/install" },
          secondary: { label: "View on GitHub", href: GITHUB },
          note: "Node 20 or later · MIT licensed · works offline",
          image: { src: "/media/gallery.webp", w: 1440, h: 757, alt: "localhost:4321" },
        }}
      />
      <Blocks
        blocks={[
          { type: "code", eyebrow: "Quick start", title: "Two lines in Claude Code", body: "Then ask for something. The agent answers with a link like localhost:4321/a/5fKq2.", code: "/plugin marketplace add raviautar/openrender\n/plugin install openrender@openrender" },
          {
            type: "grid",
            eyebrow: "Why local",
            title: "Small and",
            italic: "entirely yours",
            cols: 3,
            items: [
              { icon: "file", title: "Plain files", body: "JSON, HTML and Markdown under data/. Back it up, put it in git." },
              { icon: "plug", title: "Any agent", body: "MCP for Claude Code, Claude Desktop, Cursor and Codex. A CLI and HTTP for scripts." },
              { icon: "bolt", title: "Live", body: "Every write shows up on the open page at once. The server sees direct file writes too." },
              { icon: "comment", title: "Comments", body: "Pin a comment, ask your agent to read them, and it answers in the thread." },
              { icon: "history", title: "Versions", body: "Every type keeps its history with who changed what." },
              { icon: "lock", title: "Nothing leaves", body: "Binds to 127.0.0.1 only. No telemetry." },
            ],
          },
          { type: "split", eyebrow: "Whiteboards", title: "Plans the agent", italic: "lays out", body: "Stickies, shapes, sections, connectors, tables, stickers and pictures, on pages and subpages, with a shared timer.", image: { src: "/media/whiteboard.webp", w: 1440, h: 757, alt: "A whiteboard" } },
          { type: "split", eyebrow: "Sheets", title: "A formula engine,", italic: "in your browser", body: "Tables, filters, charts, pivot tables and conditional formats. Excel and CSV in and out.", image: { src: "/media/sheet.webp", w: 1440, h: 757, alt: "A sheet" }, flip: true },
          { type: "cta", title: "Prefer not to run a server?", italic: "Use it hosted.", body: "Same app, same formats, kept online and only visible to you.", primary: { label: "Start free", href: "/signup" }, secondary: { label: "Hosted vs local", href: "/hosted-vs-local" } },
        ]}
      />
    </>
  );
}
