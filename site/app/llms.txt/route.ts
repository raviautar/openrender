import { pageMarkdown, SITE } from "@/lib/markdown";
import { pages } from "@/lib/pages";

const GITHUB = "https://github.com/raviautar/openrender";

// /llms.txt: what OpenRender is, the docs an agent should read, and the steps to connect itself. Static.
export function GET() {
  const doc = (slug: string) => `- [${pages[slug].title}](${SITE}/${slug}): ${pages[slug].description}`;
  const body = `# OpenRender

> Designs, whiteboards, docs, slides, sheets, dashboards and design systems that an agent builds live while a person watches and edits in the browser. Free and open source, hosted at ${SITE} or run locally.

## For the agent: connect yourself

1. Ask the person for an OpenRender token. They make one at ${SITE}/connect after signing in (Google or an emailed link, no password). The token acts as them and reaches only their renders.
2. Add the hosted MCP server. In Claude Code:

\`\`\`
claude mcp add --scope user --transport http openrender ${SITE}/api/mcp \\
  --header "Authorization: Bearer <their token>"
\`\`\`

   Other MCP clients: an HTTP server at ${SITE}/api/mcp with the header \`Authorization: Bearer <their token>\`.
3. Rather run it on their machine? \`git clone ${GITHUB} && cd openrender && node server.mjs\`, and leave it running. No account, no token. Then, in the same folder, for Claude Code: \`claude plugin marketplace add "$PWD" && claude plugin install openrender@openrender\` (the tools and the skills); for other MCP clients: the server \`node <the clone>/mcp/server.mjs\`.
4. Before you build, read the skill: ${GITHUB}/blob/main/skills/openrender/SKILL.md. Give the person the link before you start and again when you're done.

## Docs

${["install", "docs"].map(doc).join("\n")}
- [Agent skill](${GITHUB}/blob/main/skills/openrender/SKILL.md): the loop and the tools, then one skill per type.
- [What's new](${SITE}/whats-new): every release, newest first.

## Optional

${["about", "privacy", "terms"].map(doc).join("\n")}

---

${pageMarkdown("install")}`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
