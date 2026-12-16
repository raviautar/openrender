// OpenRender MCP tools for design systems: read one (README first, then a short summary), read one file, write
// many files in one call (all or none), upload a binary (a font, a logo), and say which system a design or a deck
// uses. Every call goes through the server's HTTP API as the agent, so the person's open page redraws at once.

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const id = { type: "string", description: "The design system's id, as list_artifacts or create_artifact gives it." };

export const DS_TOOLS = [
  {
    name: "get_design_system",
    description: "A design system as an agent reads it: README.md first (the brand book, with the generated \"Consuming this system\" and \"Index\" sections), then a short summary: tokens per family and the themes, type styles, components with their summaries, the cover, asset groups, and every value tokens.json holds that was skipped, with why. Read it before you build with the system or change it; read_design_system_file reads a card (api/components/<Comp>.md, api/tokens.md) or any other file.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "read_design_system_file",
    description: "One file of a design system, by its path under project/: README.md, tokens.json, tokens.css, manifest.json, api/tokens.md, api/components/<Comp>.md, components/<Comp>/preview.html, components/<Comp>/README.md, components/bundle.js, design-system.json, fonts/... Binary files come back as base64.",
    inputSchema: obj({ id, path: str("The path under project/, e.g. api/components/Button.md.") }, ["id", "path"]),
  },
  {
    name: "write_design_system",
    description: "Write a design system's files in one call, all or none: files is {path: text | {\"base64\": \"...\"} | null} (null removes the file). Paths are under project/: design-system.json (the index: {title, namespace, libraries: [{name, version, global, file: \"components/lib/<x>.js\"}], groups: the order of component groups and asset sets, assetGroups: {Group: {name, tile: l|m|s|xs, order}}}), tokens.json (color with themes, type with fonts, families and groups of styles, spacing, radius, shadow, any other {tokens: [...]} family), README.md (the brand book: usage rules that name tokens), further *.md sections, components/<Comp>/README.md (first sentence: the summary) and components/<Comp>/preview.html (line 1: <!-- @dsCard group=\"Actions\" height=88 -->), components/bundle.js (one classic script assigning window.<namespace>), components/bundle.css, components/index.d.ts, components/lib/*.js, components/Cover/preview.html (the cover, 960 wide), fonts/<file> (base64), assets/<Group>/<file>. tokens.css, manifest.json, the api/ cards and the README's generated sections are written for you on every save. The answer lists every value tokens.json holds that the grammar refused, with why: fix those. Refused paths: dot files, node_modules, package.json and other toolchain or agent files, 8.3 names, index.html, SKILL.md, artifact-type/.",
    inputSchema: obj({
      id,
      files: { type: "object", description: "{\"tokens.json\": \"{...}\", \"README.md\": \"...\", \"components/Button/preview.html\": \"<!-- @dsCard group=\\\"Actions\\\" height=88 -->\\n...\", \"fonts/Brand.woff2\": {\"base64\": \"...\"}, \"old.md\": null}" },
      note: str("One line saying what changed, kept with the version. Optional."),
    }, ["id", "files"]),
  },
  {
    name: "upload_design_system_asset",
    description: "Store one binary file in a design system: a font under fonts/ (woff2, woff, ttf or otf; it is added to tokens.json type.fonts when it isn't listed, family guessed from its name unless you give one) or a logo, icon or image under assets/<Group>/ (the group joins the index). Give the bytes as base64.",
    inputSchema: obj({
      id, path: str("Where it goes under project/, e.g. fonts/Brand-Regular.woff2 or assets/Logos/mark.svg."),
      base64: str("The file's bytes as base64."),
      family: str("A font's family name, when the file name doesn't say it. Optional."),
    }, ["id", "path", "base64"]),
  },
  {
    name: "use_design_system",
    description: "Make a design or a deck use a design system (or none, with system: null): its tokens.css loads first in every board and slide, so var(--name) and its type classes work there, and a deck takes its ground, ink, accent, lines and body font. For a dashboard, write dash/look with edit_dashboard: {\"system\": {\"name\": \"<title>\", \"designSystem\": \"<id>\"}}; the page then takes its colours, fonts and corners and follows later edits to the system.",
    inputSchema: obj({ id: { type: "string", description: "The design's or the deck's id." }, system: { type: ["string", "null"], description: "The design system's id, or null for none." } }, ["id", "system"]),
  },
];

export function makeDsTools({ client, artifactLink, agent, ToolError }) {
  const as = () => ({ as: "agent", name: agent() || "Agent" });
  const base = (aid) => `/api/artifacts/${enc(aid)}/ds`;
  const dropLine = (d) => `${d.family}${d.name ? ` ${d.name}` : ""}${d.theme ? ` (${d.theme})` : ""}${d.field ? ` ${d.field}` : ""}: ${d.reason}`;

  async function dsOf(aid) {
    if (aid == null || aid === "") throw new ToolError("id is needed");
    const a = await client.call("GET", `/api/artifacts/${enc(aid)}`);
    if (a.type !== "design-system") throw new ToolError(`${aid} is a ${a.type}; this tool works on design systems`);
    return a;
  }

  const handlers = {
    async get_design_system({ id: aid }) {
      const a = await dsOf(aid);
      const text = (await client.call("GET", `${base(aid)}/summary`, null, { raw: true })).toString("utf8");
      return `Design system “${a.title}” (${aid}) · ${artifactLink(aid)}\n\n${text}`;
    },
    async read_design_system_file({ id: aid, path }) {
      await dsOf(aid);
      if (typeof path !== "string" || !path) throw new ToolError("path is needed, e.g. README.md");
      const p = path.replace(/^project\//, "");
      const buf = await client.call("GET", `${base(aid)}/file?path=${enc(p)}`, null, { raw: true });
      if (buf.includes(0) || /\.(woff2?|ttf|otf|ttc|png|jpe?g|gif|webp|avif|mp4|webm|pdf)$/i.test(p)) return `(binary, ${buf.length} bytes, base64)\n${buf.toString("base64")}`;
      return buf.toString("utf8");
    },
    async write_design_system({ id: aid, files, note }) {
      await dsOf(aid);
      if (!files || typeof files !== "object" || Array.isArray(files)) throw new ToolError("files is {path: text | {base64} | null}");
      const r = await client.call("POST", `${base(aid)}/files`, { files, ...(note ? { note } : {}), client: "mcp", ...as() });
      const out = [`Wrote ${r.wrote.length} file${r.wrote.length === 1 ? "" : "s"}${r.removed.length ? `, removed ${r.removed.length}` : ""} · ${artifactLink(aid)}`];
      if (r.wrote.length) out.push(`wrote: ${r.wrote.join(", ")}`);
      if (r.removed.length) out.push(`removed: ${r.removed.join(", ")}`);
      for (const s of r.skipped || []) out.push(`${s.kept ? "note" : "not kept"}: ${s.path}: ${s.reason}`);
      if (r.generated?.length) out.push(`generated: ${r.generated.join(", ")}`);
      out.push(r.drops?.length ? `${r.drops.length} value${r.drops.length === 1 ? "" : "s"} skipped (fix them in tokens.json):` : "Nothing skipped: every value in tokens.json is used.");
      for (const d of r.drops || []) out.push(`- ${dropLine(d)}`);
      for (const n of r.notes || []) out.push(`- note: ${n}`);
      return out.join("\n");
    },
    async upload_design_system_asset({ id: aid, path, base64, family }) {
      await dsOf(aid);
      if (typeof path !== "string" || !path) throw new ToolError("path is needed, e.g. fonts/Brand.woff2");
      if (typeof base64 !== "string" || !base64) throw new ToolError("base64 is needed: the file's bytes");
      const buf = Buffer.from(base64, "base64");
      const q = new URLSearchParams({ path: path.replace(/^project\//, ""), client: "mcp", as: "agent", name: agent() || "Agent", ...(family ? { family } : {}) });
      const r = await client.call("POST", `${base(aid)}/upload?${q}`, buf, { type: "application/octet-stream" });
      const lines = [`Stored ${r.path} (${r.size} bytes) · ${artifactLink(aid)}`];
      if (r.wrote.includes("tokens.json")) lines.push("Added to tokens.json type.fonts; name its family in type.families and the styles that use it.");
      if (r.drops?.length) { lines.push(`${r.drops.length} value${r.drops.length === 1 ? "" : "s"} skipped:`); for (const d of r.drops) lines.push(`- ${dropLine(d)}`); }
      return lines.join("\n");
    },
    async use_design_system({ id: aid, system }) {
      if (aid == null || aid === "") throw new ToolError("id is needed");
      if (system != null) await dsOf(system);
      const a = await client.call("PATCH", `/api/artifacts/${enc(aid)}`, { designSystem: system ?? null });
      return system ? `${a.title} uses the design system ${system} now: its tokens.css loads first in every ${a.type === "slides" ? "slide" : "board"}, so var(--name) works there. Read it with get_design_system ${system}.` : `${a.title} uses no design system now.`;
    },
  };
  return { handlers };
}
