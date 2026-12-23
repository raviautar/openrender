/**
 * Agents that speak MCP, each shown with its maker's own logo file, unchanged (public/logos/). A logo that already
 * spells the product's name stands alone; a bare mark gets the name beside it in plain text (the image's alt
 * carries it for screen readers). `h` is the height the
 * file is shown at, so the marks look even next to each other (some files carry their own clear space).
 */
const agents: { name: string; src: string; w: number; h: number; label?: boolean }[] = [
  { name: "Claude Code", src: "/logos/claude-code.svg", w: 14552, h: 2000 },
  { name: "Claude Desktop", src: "/logos/claude-spark.svg", w: 94, h: 94, label: true },
  { name: "Codex", src: "/logos/codex.svg", w: 1638, h: 611 },
  { name: "Grok Build", src: "/logos/grok.svg", w: 34, h: 32, label: true },
  { name: "Devin Desktop", src: "/logos/devin.svg", w: 71, h: 80, label: true },
  { name: "Zed", src: "/logos/zed.svg", w: 95, h: 32 },
  { name: "MCP", src: "/logos/mcp.svg", w: 1338, h: 195 },
];

const shown: Record<string, number> = { "Claude Code": 21, "Claude Desktop": 22, Codex: 38, "Grok Build": 22, "Devin Desktop": 21, Zed: 24, MCP: 32 };

export function AgentLogos() {
  return (
    <ul className="agent-logos" aria-label="Works with agents that speak MCP">
      {agents.map((a) => {
        const h = shown[a.name];
        return (
          <li key={a.name}>
            <img src={a.src} alt={a.name} width={Math.round((a.w / a.h) * h)} height={h} style={{ ["--h" as string]: `${h}px` }} />
            {a.label && <span aria-hidden="true">{a.name}</span>}
          </li>
        );
      })}
    </ul>
  );
}
