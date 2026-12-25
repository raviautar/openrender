<p align="center">
  <img src="docs/media/hero.svg" alt="OpenRender: designs, whiteboards, docs, slides, sheets and dashboards that your agent builds while you watch, on your machine." width="100%">
</p>

<p align="center">
  <b>A free, open-source alternative to Claude Artifacts that runs on your own machine.</b><br>
  Your agent builds the artifact, you watch it appear, edit along, and leave comments it answers.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#what-you-can-make">What you can make</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#for-agents">For agents</a> ·
  <a href="#configuration">Configuration</a>
</p>

<p align="center">
  <img src="docs/media/design.webp" alt="A design in OpenRender: four phone screens of a made-up running app, with a comment thread where the user asks for a bolder headline and the agent answers that it's done." width="100%">
</p>

## Highlights

- **Plain files.** Every artifact is a folder of JSON, HTML and Markdown under `~/.openrender/data`. Read it, back it up, put it in git.
- **Any agent.** An MCP server for Claude Code, Claude Desktop, Cursor, Codex or any other MCP client, plus a CLI and an HTTP API for scripts.
- **Live.** Every write shows up on the open page at once. You and the agent edit at the same time, and neither overwrites the other.
- **Comments reach the agent.** Pin a comment, ask your agent to read them, and it makes the change and answers in the thread.
- **Versions.** Every type keeps its history, with who changed what. A restore becomes a new version, so nothing is lost.
- **Small and local.** One Node process on 127.0.0.1. Node 20 or later, no npm packages, no account, no API key.
- **Or hosted.** The public website and its signed-in renders area live in [site/](site/), a Next.js app. It keeps designs, whiteboards, docs, slides, sheets, dashboards and design systems; code renders, animations, folders and the archive are local only.

## Quick start

**Claude Code, the plugin.** In Claude Code:

```
/plugin marketplace add raviautar/openrender
/plugin install openrender@openrender
```

That adds OpenRender's MCP server and its skills, and two hooks: once a Claude session has used OpenRender, they tell the OpenRender on your computer when you send that session a message and when it stops, so its pages show it at work at once, and with your message they hand the agent which slide or artboard you have in view, on a deck or a design it worked on. Only that a session is at work, nothing of what you type, and only to your own computer; `OPENRENDER_AT_WORK=off` in the environment you start Claude Code from turns them off. Then ask for something: *"Make a sign-up flow for a running app in OpenRender."* The agent answers with a link like `http://localhost:4321/a/5fKq2...`. The MCP server starts OpenRender on port 4321 when none is running. That OpenRender stops when Claude Code does, and its links with it; to keep them open, run `node server.mjs` from a clone.

**From a clone**

```sh
git clone https://github.com/raviautar/openrender
cd openrender
node server.mjs          # http://localhost:4321  (or: node server.mjs 5000)
```

For Claude Code, in another terminal in the same folder:

```sh
claude plugin marketplace add "$PWD"
claude plugin install openrender@openrender
```

That is the same plugin, MCP server and skills, read straight from your clone: after a `git pull` the next Claude Code session runs the new code. To check, run `claude mcp list` in a folder you have opened Claude Code in. It shows:

```
plugin:openrender:openrender: node /…/openrender/mcp/server.mjs - ✔ Connected
```

In a folder Claude Code doesn't trust yet it says "Not checked" instead. For the MCP server alone, without the skills: `claude mcp add --scope user openrender -- node "$PWD/mcp/server.mjs"`.

**Where your renders are.** In `~/.openrender/data`, however you installed it, so the plugin, a clone and the CLI all see the same renders. A clone that already kept renders in its own `data/` keeps using that; nothing is ever moved. `node server.mjs` prints the folder it uses and names any other folder that holds renders, and so does the home page. `OPENRENDER_DATA` picks a folder. Each render is a folder of its own in `artifacts/`: your agent tells you which when you ask, and ··· > Details > Storage copies its path.

**Codex**, in the clone: `codex mcp add openrender -- node "$PWD/mcp/server.mjs"`.

**In any other MCP client** that runs local servers (Claude Desktop; Grok Build and Cursor read it from `~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "openrender": { "command": "node", "args": ["/path/to/openrender/mcp/server.mjs"] }
  }
}
```

**Update.** From a clone: `git pull`, then stop `node server.mjs` (Ctrl+C) and start it again; agents use the new code from their next session. The plugin without a clone:

```sh
claude plugin marketplace update openrender
claude plugin update openrender@openrender
```

**Remove.** The plugin: `claude plugin uninstall openrender@openrender`, then `claude plugin marketplace remove openrender`. Codex: `codex mcp remove openrender`. Then delete the clone. Your renders stay in `~/.openrender/data` until you delete that folder.

## What you can make

<p align="center">
  <img src="docs/media/gallery.webp" alt="The OpenRender gallery: tiles to make a doc, slides, a sheet, a design, a dashboard or a whiteboard, and cards for a demo doc, dashboard, sheet, deck, design system and whiteboard." width="100%">
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/whiteboard.webp" alt="A whiteboard with stickies in three sections, Now, Next and Later, joined by connectors." width="100%"><br>
      <b>Whiteboards.</b> Stickies, shapes, sections, connectors, tables, stickers and pictures, on pages and subpages, with a shared timer.
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/deck.webp" alt="A slide deck with a purple title slide and four more slides in the strip." width="100%"><br>
      <b>Slides.</b> Eleven layouts, text styles, transitions, speaker notes and a presenter view. Export to PDF, PNG, zip, PowerPoint or a web page.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/sheet.webp" alt="A spreadsheet of weekly runs with formulas, a colour scale and a bar chart." width="100%"><br>
      <b>Sheets.</b> A formula engine, tables, filters, charts, pivot tables and conditional formats. Excel and CSV in and out.
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/dash.webp" alt="A dashboard with three figures, an area chart of kilometres per week and a bar chart of runners." width="100%"><br>
      <b>Dashboards.</b> Data from files, sheets, URLs, SQLite or saved rows. Every figure says where it came from and is checked against its data.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/doc.webp" alt="A doc with headings, a bulleted list, a table and a note." width="100%"><br>
      <b>Docs.</b> Markdown tabs with suggestions and comments on words. Export to Markdown, HTML, Word or PDF.
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/ds.webp" alt="A design system's overview page with its name, colours and brand rules." width="100%"><br>
      <b>Design systems.</b> Tokens, components with live previews, fonts and assets, used by designs, slides, docs, sheets, dashboards, whiteboards, animations and web pages.
    </td>
  </tr>
</table>

**Designs** (at the top) are pages of boards, each a real HTML page, with stickies, arrows and shapes around them, a Play mode, tweaks, and export to a single HTML file, PowerPoint, PDF or PNG.

**Code** runs live in a sandbox: a web page, a React component (Tailwind, shadcn/ui, charts and more, all offline), an SVG, a Mermaid diagram, or a 3D part you turn, measure and take out as STL, 3MF or STEP. A file in any language is shown with its colours. Edit it beside the agent, compare versions, and hand an error back to it.

**Motion** is short animations made from a file, not filmed: scenes with moving words, shapes, pictures, counters, captions and sounds, drawn the same every time. An agent writes it and looks at its frames, you change it beside it, record your voice, camera or screen into it, and your browser makes the MP4, the MOV, the GIF, or PNG frames with a clear background to lay over a film; an agent makes them too. Paste what is said and it becomes captions, timed to your voice. Music and effects can be made by code, so a sound file isn't needed.

**Files in and out.** PowerPoint, Word, Markdown, Excel, CSV, TSV and text files, pictures, a design's .zip, Figma tokens and, in the local app, web pages (.html), React components and Mermaid diagrams come in: drop them on the home page, or give an agent the path. An Excel, PowerPoint or Word file you sent out and somebody changed comes back onto the render it was made from. PDF, PNG, PowerPoint and the pictures an agent checks its work by need Google Chrome or Chromium on the computer, which OpenRender finds by itself. Word, Excel, Markdown, a whiteboard's SVG and a design or a deck as a web page don't.

## How it works

```mermaid
flowchart LR
  A["Agent<br/>any MCP client"] -->|"MCP · CLI · HTTP"| S["OpenRender server<br/>127.0.0.1:4321"]
  S -->|"writes"| D[("data/<br/>JSON · HTML · Markdown")]
  S -->|"live updates"| P["The page<br/>in your browser"]
  P -->|"your edits, as small ops"| S
  P -.->|"comments and chat"| S
  A -.->|"list_comments"| S

  classDef agent fill:#EDE9FE,stroke:#7C3AED,color:#2E1065
  classDef server fill:#E0E7FF,stroke:#4F46E5,color:#1E1B4B
  classDef disk fill:#E0F2FE,stroke:#0EA5E9,color:#0C4A6E
  classDef page fill:#F0F9FF,stroke:#38BDF8,color:#0C4A6E
  class A agent
  class S server
  class D disk
  class P page
```

1. The agent makes an artifact and gives you its link.
2. You open it and watch boards, slides, cells or sections appear as they are written.
3. You edit too. Both sides send small changes that the server applies to the latest files, so nothing gets overwritten.
4. You pin comments and ask your agent to read them. It reads them with `list_comments`, makes each change and answers in its thread.

## For agents

- **MCP:** `node mcp/server.mjs`. Tools to make, read and change every type, plus `list_comments` and `reply_to_comment` for comments and chat.
- **Skills:** [`skills/`](skills) holds the loop, one skill per type, and one for comments and chat. The plugin installs them.
- **CLI:** `node bin/openrender.mjs help`, or `npm link` once for `openrender`, `openrender-server` and `openrender-mcp`.

  ```sh
  openrender new design "Sign-up"     # prints its id and link
  openrender list                     # every artifact
  openrender search pricing page      # the ones with those words inside, and where
  openrender comments                 # open comments and chat, on every artifact
  ```

- **HTTP:** JSON under `/api/artifacts`, live events at `/api/events`. Every route is listed at the top of [`lib/http.mjs`](lib/http.mjs).
- **Working on this repo:** [`AGENTS.md`](AGENTS.md).

## Configuration

| Variable | Default | What it sets |
| --- | --- | --- |
| `PORT` | `4321` | The server's port. The MCP server looks for OpenRender there too. |
| `OPENRENDER_DATA` | `~/.openrender/data` (a clone whose `data/` already holds renders keeps that) | Where renders live. |
| `OPENRENDER_URL` | `http://127.0.0.1:4321` | The server the CLI and the MCP server talk to. Set, the MCP server uses it whatever folder it keeps, and when it doesn't answer the agent says so and writes nowhere else (with `OPENRENDER_DATA` set too, it starts one on that folder). Not set, it uses the one on 4321 when that keeps the MCP server's own folder, or when its own folder holds no renders; otherwise another OpenRender there is left alone. The agent is told which folder is which. |
| `OPENRENDER_PUBLIC_URL` | | The base of the links handed out, when people open OpenRender through a proxy. Give the MCP server and the CLI the same variable, or their links stay local. |
| `OPENRENDER_USER` | `You` | Your name on comments, chat and versions; its first letter is your avatar. |
| `OPENRENDER_USER_AVATAR` | none | An `https` address of your photo, shown instead of the letter. |
| `OPENRENDER_AGENT` | the MCP client's name, else `Agent` | The name on the agent's replies. |
| `OPENRENDER_BROWSER` | found by itself | The browser for thumbnails and exports, or `none`. |
| `OPENRENDER_CLAUDE` | `claude`, found by itself | The command a render's questions to Claude go through. |
| `OPENRENDER_MCP_SERVERS` | `<data>/runtime/mcp-servers.json` | The tool servers renders may ask for, in the usual `{"mcpServers": {...}}` shape: programs you start here (`command`) and addresses (`url`). You write it by hand. One with an address can also be added on a render's page: ··· > Details > What this render may do. |
| `OPENRENDER_RUNTIME_PUBLIC` | | `1` lets renders ask Claude and use tools at the public address too. Anyone who can open it then spends your usage. |
| `OPENRENDER_DISK_FREE_MB` | 2 GB, or 5% of a small disk | How much room on the disk the files renders keep must leave alone. |
| `OPENRENDER_ALLOWED_HOSTS` | | More names the server answers to, split by commas (`box.local, box.local:8080`). Otherwise only localhost, 127.0.0.1 and the host of `OPENRENDER_PUBLIC_URL`. |
| `OPENRENDER_TOKEN` | | A token from the hosted site's Connect page. With `OPENRENDER_URL` set to the site, the CLI works on your account there. |
| `OPENRENDER_AT_WORK` | on | `off` turns the plugin's hooks off. |
| `OPENRENDER_ACCESS_TOKEN` | | A token (16 characters or more) everyone has to show. Browsers ask for it once; give the MCP server and the CLI the same variable. |
| `OPENRENDER_DATA_HOSTS`, `OPENRENDER_DATA_SQL_DIR` | | Private hosts and the SQLite folder dashboard sources may read. Anything else is refused. |

The server only listens on 127.0.0.1, and other websites open in your browser can't read or change your renders. To open it from another device, put a reverse proxy in front that keeps the `Host` header (or adds `X-Forwarded-For`), and set `OPENRENDER_PUBLIC_URL`. Without either, a visitor looks like you at your own computer, and renders would ask Claude for them. Whoever reaches that address can read and change everything, so if that is more than you, set `OPENRENDER_ACCESS_TOKEN` too, and use https: over plain http a browser keeps boards from loading their pictures. With a token set, a board's own `fetch()` and module scripts don't load.

## Tests

```sh
npm test
```

Node's own test runner, no packages: the store, every type's operations and file formats, the exports, the HTTP API, the CLI and the MCP server over stdio.

`JOURNEYS=1 npm test` also walks each kind the way a person does, in Chrome on a Mac, one kind at a time (about 7 minutes more).

## License

[MIT](LICENSE). OpenRender isn't made by or affiliated with Anthropic. Claude Artifacts is named only to say what this is an alternative to.
