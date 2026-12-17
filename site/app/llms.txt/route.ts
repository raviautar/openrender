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
claude mcp add --transport http openrender ${SITE}/api/mcp \\
  --header "Authorization: Bearer <their token>"
\`\`\`

   Other MCP clients: an HTTP server at ${SITE}/api/mcp with the header \`Authorization: Bearer <their token>\`.
3. Rather run it on their machine? \`git clone ${GITHUB} && cd openrender && node server.mjs\`, then use the MCP server at \`mcp/server.mjs\`. No account, no token.
4. Before you build, read the skill: ${GITHUB}/blob/main/skills/openrender/SKILL.md. Give the person the link before you start and again when you're done.

## Docs

${["install", "agent-guide", "docs"].map(doc).join("\n")}
- [Agent skill](${GITHUB}/blob/main/skills/openrender/SKILL.md): the loop and the tools, then one skill per type.
- [What's new](${SITE}/whats-new): every release, newest first.

## Optional

${["about", "privacy", "terms"].map(doc).join("\n")}

---

${pageMarkdown("agent-guide")}`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
