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
          title: "Your laptop.",
          italic: "Your rules.",
          sub: "Run OpenRender as one tiny Node process on 127.0.0.1. No account, no npm packages, no phoning home. Every render is a folder of plain files you can read, diff and keep forever.",
          primary: { label: "Install guide", href: "/install" },
          secondary: { label: "View on GitHub", href: GITHUB },
          note: "Node 20 or later · MIT licensed · works on a plane",
          image: { src: "/media/gallery.webp", w: 1440, h: 757, alt: "localhost:4321" },
        }}
      />
      <Blocks
        blocks={[
          { type: "code", eyebrow: "Quick start", title: "Two lines in Claude Code", body: "Then ask for something fun. Your agent replies with a link like localhost:4321/a/5fKq2.", code: "/plugin marketplace add raviautar/openrender\n/plugin install openrender@openrender" },
          {
            type: "grid",
            eyebrow: "Why local",
            title: "Small, quick and",
            italic: "entirely yours",
            cols: 3,
            items: [
              { icon: "file", title: "Plain files", body: "JSON, HTML and Markdown under data/. Back it up, put it in git, print it out if you must." },
              { icon: "plug", title: "Any agent", body: "MCP for Claude Code, Claude Desktop, Cursor and Codex. A CLI and plain HTTP for your scripts." },
              { icon: "bolt", title: "Live", body: "Every write pops up on the open page right away. Even edits straight to the files." },
              { icon: "comment", title: "Comments", body: "Pin a comment, nudge your agent, and it answers right in the thread." },
              { icon: "history", title: "Versions", body: "Every type keeps its history, so a bad idea is one click from undone." },
              { icon: "lock", title: "Nothing leaves", body: "Binds to 127.0.0.1 only. No telemetry, no peeking." },
            ],
          },
          { type: "split", eyebrow: "Whiteboards", title: "Plans your agent", italic: "lays out", body: "Stickies, shapes, sections, arrows, tables, stickers and pictures, on pages and subpages, with a shared timer for good measure.", image: { src: "/media/whiteboard.webp", w: 1440, h: 757, alt: "A whiteboard" } },
          { type: "split", eyebrow: "Sheets", title: "A formula engine,", italic: "in your browser", body: "Tables, filters, charts, pivot tables and conditional formats. Excel and CSV in and out.", image: { src: "/media/sheet.webp", w: 1440, h: 757, alt: "A sheet" }, flip: true },
          { type: "cta", title: "Rather not run a server?", italic: "We'll host it.", body: "Same app, same formats, kept online and only visible to you.", primary: { label: "Start free", href: "/signup" }, secondary: { label: "Hosted vs local", href: "/hosted-vs-local" } },
        ]}
      />
    </>
  );
}
