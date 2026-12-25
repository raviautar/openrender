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
          title: "Run it locally",
          sub: "One Node process on 127.0.0.1. No account and no npm dependencies. Every render is a folder of plain files you can read, diff and back up.",
          primary: { label: "Install guide", href: "/install" },
          secondary: { label: "Code on GitHub", href: GITHUB },
          note: "Node 20 or later · MIT licence",
          image: { src: "/media/gallery.webp", w: 1440, h: 757, alt: "localhost:4321" },
        }}
      />
      <Blocks
        blocks={[
          { type: "code", title: "Three commands", body: "Then open localhost:4321. The install guide has the lines that connect Claude Code or Codex to it.", code: "git clone https://github.com/raviautar/openrender\ncd openrender\nnode server.mjs" },
          {
            type: "grid",
            title: "What you get",
            cols: 3,
            items: [
              { title: "Plain files", body: "JSON, HTML and Markdown under ~/.openrender/data." },
              { title: "Any MCP client", body: "The MCP server is mcp/server.mjs. Scripts can use the CLI or plain HTTP." },
              { title: "Stays on your machine", body: "It binds to 127.0.0.1 only and has no telemetry. Its own pages fetch only their fonts, from Google Fonts; a render loads what it names, like a video or a picture at another address." },
            ],
          },
          { type: "compare", title: "Hosted or local", cols: ["Hosted", "Local"], rows: [
            ["Setup", "Sign in", "Node 20 or later and a clone"],
            ["What you can make", "Designs, whiteboards, docs, slides, sheets, dashboards, design systems", "Those, code renders and animations"],
            ["Folders and an archive", "No", "Yes"],
            ["Where renders live", "Your account, private to you", "~/.openrender/data on your disk"],
            ["Open from anywhere", "Yes", "Where OpenRender runs"],
            ["Works offline", "No", "Yes"],
            ["Account", "Yes, with no password", "None"],
            ["Connect your agent", "A token and one command", "The plugin or the local MCP server"],
            ["Price", "Free while in beta", "Free, MIT licence"],
          ] },
        ]}
      />
    </>
  );
}
