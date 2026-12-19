// OpenRender MCP tools for design systems: read one (README first, then a short summary), read one file, write
// many files in one call (all or none), upload a binary (a font, a logo), and say which system a design or a deck
// uses. Every call goes through the server's HTTP API as the agent, so the person's open page redraws at once.

import { GENERATED, TEXT_EXT } from "../viewer/ds-compile.js";
import { contentHash } from "../lib/base.mjs";
import { makeSeen, isStale, staleText, unreadText } from "./seen.mjs";
import { syncFolder, syncLines } from "./ds-sync.mjs";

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
      bases: { type: "object", description: "{\"README.md\": \"<base>\"}: for each text file you replace, the base read_design_system_file printed with it. The write is refused, all of it, when the user changed one since. Left out, they are the ones from your last reads and writes in this session." },
    }, ["id", "files"]),
  },
  {
    name: "upload_design_system_asset",
    description: "Store one binary file in a design system: a font under fonts/ (woff2, woff, ttf or otf; it is added to tokens.json type.fonts when it isn't listed, family guessed from its name unless you give one) or a logo, icon or image under assets/<Group>/ (the group joins the index). Give the bytes as base64.",
    inputSchema: obj({
      id, path: str("Where it goes under project/, e.g. fonts/Brand-Regular.woff2 or assets/Logos/mark.svg."),
      base64: str("The file's bytes as base64."),
      family: str("A font's family name, when the file name doesn't say it. Optional."),
      base: str("Only to replace a file that is there: its base, as read_design_system_file or this tool's refusal gives it. The write is refused when the user changed the file since."),
    }, ["id", "path", "base64"]),
  },
  {
    name: "use_design_system",
    description: "Make a design or a deck use a design system (or none, with system: null): its tokens.css loads first in every board and slide, so var(--name) and its type classes work there, and a deck takes its ground, ink, accent, lines and body font. For a dashboard, write dash/look with edit_dashboard: {\"system\": {\"name\": \"<title>\", \"designSystem\": \"<id>\"}}; the page then takes its colours, fonts and corners and follows later edits to the system.",
    inputSchema: obj({ id: { type: "string", description: "The design's or the deck's id." }, system: { type: ["string", "null"], description: "The design system's id, or null for none." } }, ["id", "system"]),
  },
  {
    name: "set_default_design_system",
    description: "The design system every new design and deck starts on, made by the user or by an agent. Only when the user asks for it. system: its id, or null for none; left out, it only says which one it is now. What exists already doesn't change.",
    inputSchema: obj({ system: { type: ["string", "null"], description: "The design system's id, or null for none." } }),
  },
  {
    name: "sync_design_system",
    description: "Bring a design system in from a code folder on this computer, and again whenever the code changed: colours, type, spacing, radii and shadows from CSS and SCSS variables, a Tailwind config or JSON tokens, plus fonts, components and logos. The folder is only read, never run. The first time it makes a design system marked as synced from that folder; the same call later updates that one. Edits the user made in OpenRender stay. Where the code changed the same thing, nothing is written and the answer says what: ask the user, then call again with edits \"mine\" (keep theirs) or \"code\" (take the code's).",
    inputSchema: obj({
      folder: str("The code folder's path: the app or the package that holds the design system, e.g. ~/code/shop/packages/ui."),
      title: str("The design system's title. The package's own name when left out."),
      id: { type: "string", description: "An existing design system to sync it into. Left out: the one synced from this folder before, else a new one." },
      edits: { type: "string", enum: ["ask", "mine", "code"], description: "Whose change wins where the user and the code both changed the same thing. ask (the default) writes nothing and says which." },
    }, ["folder"]),
  },
];

export function makeDsTools({ client, artifactLink, agent, ToolError, platform, seen = makeSeen() }) {
  const as = () => ({ as: "agent", name: agent() || "Agent" });
  const base = (aid) => `/api/artifacts/${enc(aid)}/ds`;
  const dropLine = (d) => `${d.family}${d.name ? ` ${d.name}` : ""}${d.theme ? ` (${d.theme})` : ""}${d.field ? ` ${d.field}` : ""}: ${d.reason}`;

  async function dsOf(aid) {
    if (aid == null || aid === "") throw new ToolError("id is needed");
    const a = await client.call("GET", `/api/artifacts/${enc(aid)}`);
    if (a.type !== "design-system") throw new ToolError(`${aid} is a ${a.type}; this tool works on design systems`);
    return a;
  }

  // A file's bytes as they are now, or null when there is none.
  const now = async (aid, p) => { try { return await client.call("GET", `${base(aid)}/file?path=${enc(p)}`, null, { raw: true }); } catch (e) { if (e.status === 404) return null; throw e; } };
  const bytesOf = (b) => Buffer.from(String(b).replace(/^data:[^,]*;base64,/, ""), "base64");
  const there = (p, h) => `${p} is there already, and the user may have put it there (base ${h})`;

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
      const note = `base: ${seen.note(aid, `project/${p}`, contentHash(buf))}`;
      if (buf.includes(0) || /\.(woff2?|ttf|otf|ttc|png|jpe?g|gif|webp|avif|mp4|webm|pdf)$/i.test(p)) return { text: `(binary, ${buf.length} bytes, base64)\n${buf.toString("base64")}`, note };
      return { text: buf.toString("utf8"), note };
    },
    async write_design_system({ id: aid, files, note, bases: given = {} }) {
      await dsOf(aid);
      if (!files || typeof files !== "object" || Array.isArray(files)) throw new ToolError("files is {path: text | {base64} | null}");
      if (!given || typeof given !== "object" || Array.isArray(given)) throw new ToolError("bases is {path: the base read_design_system_file printed}");
      const rel = (p) => String(p).replace(/^\.\//, "").replace(/^project\//, "");
      const bases = Object.fromEntries(Object.entries(given).map(([p, b]) => [rel(p), b]));
      for (const p of Object.keys(files).map(rel)) bases[p] ??= seen.get(aid, `project/${p}`) ?? undefined;
      // Text files replaced with no base: fine when they aren't there, or nobody has written in this system yet.
      const unknown = Object.entries(files).filter(([p]) => bases[rel(p)] == null && TEXT_EXT.test(rel(p)) && !GENERATED(rel(p))).map(([p]) => rel(p));
      const how = "Read it with read_design_system_file";
      if (unknown.length) {
        const now = await client.call("GET", base(aid));
        const there = new Map(now.files.filter((f) => f.text != null).map((f) => [f.path, f.text]));
        const unread = unknown.filter((p) => there.get(p)?.trim() && files[p] !== there.get(p));
        if (unread.length && now.version) throw new ToolError(unreadText(unread.join(", "), how, "write_design_system", "None of the files were written."));
        for (const p of unknown) bases[p] = contentHash(there.has(p) ? there.get(p) : null);
      }
      // A font or a picture replaced or removed with no base: the same, by its bytes.
      const blind = Object.keys(files).filter((p) => bases[rel(p)] == null && !TEXT_EXT.test(rel(p)));
      for (const p of blind) {
        const old = await now(aid, rel(p)).catch(() => null);      // a path that can't be: the write says why
        if (old?.length && !(files[p]?.base64 != null && old.equals(bytesOf(files[p].base64)))) throw new ToolError(`Nothing was written: ${there(rel(p), contentHash(old))}. Give it another path, or, if the user asked for it to be replaced or removed, call write_design_system again with bases: {${JSON.stringify(rel(p))}: "${contentHash(old)}"}. None of the files were written.`);
        if (old) bases[rel(p)] = contentHash(old);
      }
      let r;
      try { r = await client.call("POST", `${base(aid)}/files`, { files, bases, ...(note ? { note } : {}), client: "mcp", ...as() }); } catch (e) {
        if (isStale(e)) throw new ToolError(`${staleText(/^(.*?) changed since/.exec(e.message)[1], how, "write_design_system", "None of the files were written.")}`);
        throw e;
      }
      for (const [p, h] of Object.entries(r.hashes || {})) {
        if (r.wrote.includes(p)) seen.wrote(aid, `project/${p}`, h); else seen.advance(aid, `project/${p}`, r.before?.[p], h);
      }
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
    async upload_design_system_asset({ id: aid, path, base64, family, base: given }) {
      await dsOf(aid);
      if (typeof path !== "string" || !path) throw new ToolError("path is needed, e.g. fonts/Brand.woff2");
      if (typeof base64 !== "string" || !base64) throw new ToolError("base64 is needed: the file's bytes");
      if (/[^A-Za-z0-9+/=_\s-]/.test(base64.replace(/^data:[^,]*;base64,/, ""))) throw new ToolError("base64 is not base64");
      const buf = bytesOf(base64), p = path.replace(/^\.\//, "").replace(/^project\//, "");
      let from = given ?? seen.get(aid, `project/${p}`);
      if (from == null) {
        const old = await now(aid, p);
        if (old?.length && !old.equals(buf)) throw new ToolError(`Nothing was written: ${there(p, contentHash(old))}. To keep both, give another path. If the user asked for this one to be replaced, call upload_design_system_asset again with base: "${contentHash(old)}".`);
        from = contentHash(old);
      }
      const q = new URLSearchParams({ path: p, client: "mcp", as: "agent", name: agent() || "Agent", base: from, ...(family ? { family } : {}) });
      let r;
      try { r = await client.call("POST", `${base(aid)}/upload?${q}`, buf, { type: "application/octet-stream" }); } catch (e) {
        if (isStale(e)) throw new ToolError(staleText(p, "Look at it with read_design_system_file, ask the user which one to keep", "upload_design_system_asset"));
        throw e;
      }
      if (r.hashes?.[p]) seen.wrote(aid, `project/${p}`, r.hashes[p]);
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
    async set_default_design_system({ system } = {}) {
      const d = system === undefined ? await client.call("GET", "/api/defaults") : await client.call("PUT", "/api/defaults", { designSystem: system });
      return d.designSystem ? `New designs and decks use the design system "${d.designSystem.title}" (${d.designSystem.id}) unless create_artifact says otherwise.` : "There is no default design system: new designs and decks start plain.";
    },
    async sync_design_system({ folder, title, id: aid, edits }) {
      if (platform === "hosted") throw new ToolError("a code folder can't be read from here; the user runs this on the computer that has it: openrender ds-sync <folder>");
      let r;
      try { r = await syncFolder({ call: (m, p, b) => client.call(m, p, b), folder, title, id: aid, edits, who: as() }); } catch (e) { throw e instanceof ToolError ? e : new ToolError(e.message); }
      return syncLines(r, artifactLink(r.id), { again: "sync_design_system with the same folder" }).join("\n");
    },
  };
  return { handlers };
}
