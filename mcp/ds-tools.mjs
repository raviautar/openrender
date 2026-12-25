// OpenRender MCP tools for design systems: read one (README first, then a short summary), read one file, write
// many files in one call (all or none), upload a binary (a font, a logo), and say which system a design or a deck
// uses. Every call goes through the server's HTTP API as the agent, so the person's open page redraws at once.

import { GENERATED, TEXT_EXT, parseTokens, unwritten } from "../viewer/ds-compile.js";
import { contentHash } from "../lib/base.mjs";
import { makeSeen, isStale, staleText, goneText, unreadText } from "./seen.mjs";
import { syncFolder, syncLines } from "./ds-sync.mjs";
import { allIn, isMedia, localFile } from "./local-file.mjs";
import { shown } from "./show-file.mjs";
import { screenLines } from "../lib/picture-read.mjs";
import { wordsDrawn } from "./words-drawn.mjs";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const id = { type: "string" };

// What a folder brings into a design system in one call at most.
const MANY = 200;
// Is this a design system's tokens.json, and not a file of keys that has the same name?
const isTokens = (text) => { const m = parseTokens(text); return !m.error && !!(m.colors.length || Object.keys(m.type.families).length || m.type.groups.length || m.spacing.length || m.radius.length || m.shadow || m.others.length); };

export const DS_TOOLS = [
  {
    name: "get_design_system",
    description: "A design system in short: README (the brand book), tokens, type styles, components, assets; read it before you build with it. path: one file of it.",
    inputSchema: obj({ id, path: { type: "string" } }, ["id"]),
  },
  {
    name: "read_design_system_file", also: "get_design_system",
    description: "One file of a design system: tokens.json, api/components/<Comp>.md, components/<Comp>/preview.html...",
    inputSchema: obj({ id, path: { type: "string" } }, ["id", "path"]),
  },
  {
    name: "write_design_system",
    description: "Write a design system's files, all or none: {path: text | {\"from\"|\"base64\": \"...\"} | null}: tokens.json, README.md, components/<Comp>/..., fonts/, assets/<Group>/; what each holds: create_artifact's answer, the design-system skill.",
    inputSchema: obj({
      id, files: { type: "object" },
      note: str("What changed."),
      bases: { type: "object", description: "{path: base} of what you replace. Your last reads' when left out." },
    }, ["id", "files"]),
  },
  {
    name: "upload_design_system_asset",
    description: "Put a font (fonts/<file>) or a logo, icon or picture (assets/<Group>/<file>) in a design system.",
    inputSchema: obj({ id, path: { type: "string" }, from: str("Its path on this computer."), base64: str("Its bytes."), family: str("A font's."), base: { type: "string" } }, ["id", "path"]),
  },
  {
    name: "use_design_system",
    description: "Put a render on a design system, so var(--name) and its classes work (no SVG, Mermaid, part or code file). Without id: the one new designs and decks start on; change only if asked.",
    inputSchema: obj({ id, system: { type: ["string", "null"], description: "Its id; null for none." }, charts: { type: "boolean" } }),
  },
  {
    name: "set_default_design_system", also: "use_design_system",
    description: "The design system every new design and deck starts on; without system it says which. Change it only when the user asks.",
    inputSchema: obj({ system: { type: ["string", "null"], description: "Its id; null for none." } }),
  },
  {
    name: "sync_design_system",
    description: "Make a design system from a code folder on this computer (CSS variables, Tailwind, tokens, fonts, components), or bring one up to date. Where the user and the code both changed a thing you get a list: ask, then call with edits.",
    inputSchema: obj({
      folder: { type: "string" }, title: { type: "string" },
      id: str("Else the one from this folder, or new."),
      edits: { type: "string", enum: ["ask", "mine", "code"], description: "mine: the user's; code: the code's." },
    }, ["folder"]),
  },
];

// design-system.json as a new system starts with it: nobody's work is in it, so a first cut may replace it unread.
// A tokens.json with no token and no type style in it (the one a new system has, or that and the fonts put in): nothing to lose.
function bareTokens(text) {
  try {
    const j = JSON.parse(text), any = (x) => Array.isArray(x?.tokens) && x.tokens.length > 0;
    return !Object.values(j).some(any) && !(j.type?.groups || []).some((g) => g?.styles?.length) && !Object.keys(j.type?.families || {}).length;
  } catch { return false; }
}
// (a group that is only the folder of pictures an agent put in was written by that upload, not by anybody's hand)
function untouchedIndex(text, paths = []) {
  try { const j = JSON.parse(text); return !j.libraries?.length && (j.groups || []).every((g) => j.lastChange?.via === "agent" && paths.some((p) => p.startsWith(`assets/${g}/`))) && !Object.keys(j.assetGroups || {}).length && Object.keys(j).every((k) => ["v", "layout", "title", "namespace", "libraries", "groups", "assetGroups", "lastChange"].includes(k)); } catch { return false; }
}

// A screenshot put in a system: what it is made of, for the tokens written next. Not a logo or an icon.
const screens = (list) => { try { return screenLines(list.filter(([p, b]) => /\.png$/i.test(p) && !/^assets\/(logos?|icons?)\//i.test(p) && Buffer.isBuffer(b)).map(([p, b]) => [p.split("/").pop(), b])); } catch { return []; } };
// What a dashboard on a system has of it.
export const DASH_ON = "its page takes the system's colours, fonts and corners, and the system's own names work in it: write var(--name), never a value copied from it, and its type styles' and components' classes, so the page follows the system. The names: get_design_system with path api/tokens.md.";
// What an agent needs of the system a sheet is on: its colours as the sheet takes them. "" when it is on none.
export async function sheetSystemLine(client, aid) {
  let s = null;
  try { s = await client.call("GET", `/api/artifacts/${encodeURIComponent(aid)}/system`); } catch {}
  if (!s?.designSystem || !s.sheet) return "";
  return `It uses the design system “${s.title}” (${s.designSystem}): the cells are in its font and the charts in its colours by themselves. Give a fill or a text colour as the system's #hex; it follows when the system changes: ${s.sheet.colors.slice(0, 40).map((c) => `${c.name} ${c.value}`).join(", ")}.`;
}

export const noFontLine = (list) => `no font file here for ${list.join(" and ")}: ${list.length === 1 ? "it comes" : "they come"} from Google Fonts where it has ${list.length === 1 ? "it" : "them"} (no @import needed), else the next font of the family shows. upload_design_system_asset puts a file in (fonts/<file>)`;

export function makeDsTools({ client, artifactLink, agent, ToolError, platform, person, seen = makeSeen(), olderCharts = async () => "" }) {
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
  // A font file of the kit for a logo's words (lib/letters.mjs): the family's cut nearest to the weight, from the files of
  // this call or the ones there.
  const kitFont = (aid, files) => {
    let fonts = null;
    return async (family, weight, italic) => {
      const text = (v) => (typeof v === "string" ? v : v?.length ? v.toString("utf8") : "{}");
      fonts ||= Promise.all([files["tokens.json"], await now(aid, "tokens.json").catch(() => null)].map((v) => { try { return JSON.parse(text(v)).type?.fonts || []; } catch { return []; } })).then((x) => x.flat());
      const cuts = (await fonts).filter((f) => f?.file && String(f.family).toLowerCase() === family.toLowerCase() && (f.style === "italic") === italic).sort((a, b) => Math.abs((Number(a.weight) || 400) - weight) - Math.abs((Number(b.weight) || 400) - weight));
      if (!cuts.length) return null;
      const f = cuts[0], here = files[f.file]?.base64;
      return { buf: here != null ? bytesOf(here) : await now(aid, f.file), weight: Number(f.weight) || 400 };
    };
  };
  const bytesOf = (b) => Buffer.from(String(b).replace(/^data:[^,]*;base64,/, ""), "base64");
  const there = (p, h) => `${p} is there already, and the user may have put it there (base ${h})`;

  const handlers = {
    async get_design_system({ id: aid, path }) {
      if (path != null) return handlers.read_design_system_file({ id: aid, path });
      const a = await dsOf(aid);
      const text = (await client.call("GET", `${base(aid)}/summary`, null, { raw: true })).toString("utf8");
      // The README is in it whole, at the top: read here, it can be written over.
      const readme = await now(aid, "README.md").catch(() => null), whole = readme?.length && text.startsWith(readme.toString("utf8").trim());
      return `Design system “${a.title}” (${aid}) · ${artifactLink(aid)}${whole ? `\nREADME.md's base: ${seen.note(aid, "project/README.md", contentHash(readme))}` : ""}\n\n${text}`;
    },
    async read_design_system_file({ id: aid, path }) {
      await dsOf(aid);
      if (typeof path !== "string" || !path) throw new ToolError("path is needed, e.g. README.md");
      const p = path.replace(/^project\//, "");
      const buf = await client.call("GET", `${base(aid)}/file?path=${enc(p)}`, null, { raw: true }).catch((e) => { if (e.status === 404) seen.note(aid, `project/${p}`, null); throw e; });
      const note = `base: ${seen.note(aid, `project/${p}`, contentHash(buf))}`;
      return shown(buf, note, "export_artifact with format zip saves every file");
    },
    async write_design_system({ id: aid, files, note, bases: given = {} }) {
      await dsOf(aid);
      if (!files || typeof files !== "object" || Array.isArray(files)) throw new ToolError("files is {path: text | {base64} | null}");
      if (!given || typeof given !== "object" || Array.isArray(given)) throw new ToolError("bases is {path: the base get_design_system printed for it}");
      const rel = (p) => String(p).replace(/^\.\//, "").replace(/^project\//, "");
      // {from}: files on this computer, all in the one call; a folder there: every file in it, under the path given
      const left = [];
      files = Object.fromEntries(Object.entries(files).flatMap(([p, v]) => {
        if (!v || typeof v !== "object" || v.from == null) return [[p, v]];
        const no = (why) => new ToolError(`Nothing was written: ${rel(p).replace(/^\.?\/?$/, "") ? `${rel(p)}: ` : ""}${why}`), hosted = platform === "hosted";
        const read = (to, from) => { const text = TEXT_EXT.test(to), buf = localFile(from, { hosted, kind: text ? "file" : "media", tokens: to === "tokens.json" ? isTokens : null, ToolError }); return [to, text ? buf.toString("utf8") : { base64: buf.toString("base64") }]; };
        try {
          const all = hosted ? null : allIn(v.from, (n) => TEXT_EXT.test(n) || isMedia(n), MANY);
          if (!all) return [read(rel(p), v.from)];
          if (!all.names.length) throw new ToolError(`${all.at} holds nothing a design system takes`);
          if (all.names.length > MANY) throw new ToolError(`${all.at} holds more than ${MANY} files: give the folders in it that belong to the design system, each as its own path`);
          const into = rel(p).replace(/^\.?\/*$/, "").replace(/([^/])\/*$/, "$1/"), made = all.names.filter((n) => GENERATED(into + n));
          left.push(...all.others.map((n) => into + n));
          return all.names.filter((n) => !made.includes(n)).map((n) => read(into + n, `${all.at}/${n}`));
        } catch (e) { throw no(e.message); }
      }));
      files = Object.fromEntries(Object.entries(files).map(([p, v]) => [rel(p), v]));
      const words = await wordsDrawn(files, { who: person?.(), own: kitFont(aid, files) });
      files = words.files;
      let fonts = null;
      const bases = Object.fromEntries(Object.entries(given).map(([p, b]) => [rel(p), b]));
      for (const p of Object.keys(files).map(rel)) bases[p] ??= seen.get(aid, `project/${p}`) ?? undefined;
      // Text files replaced with no base: fine when they aren't there, or nobody has written in this system yet.
      const unknown = Object.entries(files).filter(([p]) => bases[rel(p)] == null && TEXT_EXT.test(rel(p)) && !GENERATED(rel(p))).map(([p]) => rel(p));
      const how = "Read it with get_design_system and its path";
      if (unknown.length) {
        const now = await client.call("GET", base(aid));
        const there = new Map(now.files.filter((f) => f.text != null).map((f) => [f.path, f.text]));
        const unread = unknown.filter((p) => there.get(p)?.trim() && files[p] !== there.get(p) && !(p === "design-system.json" && untouchedIndex(there.get(p), now.files.map((f) => f.path))) && !(p === "README.md" && unwritten(there.get(p))) && !(p === "tokens.json" && bareTokens(there.get(p))));
        if (unread.length && now.version) throw new ToolError(unreadText(unread.join(", "), how, "write_design_system", "None of the files were written."));
        for (const p of unknown) bases[p] = contentHash(there.has(p) ? there.get(p) : null);
        // the fonts put in before stay listed when the tokens written now don't say anything of fonts
        const key = Object.keys(files).find((p) => rel(p) === "tokens.json");
        if (unknown.includes("tokens.json") && typeof files[key] === "string") try {
          const had = JSON.parse(there.get("tokens.json") || "{}").type?.fonts, now = JSON.parse(files[key]);
          if (had?.length && now && typeof now === "object" && now.type?.fonts === undefined) { now.type = { ...now.type, fonts: had }; files[key] = JSON.stringify(now, null, 2) + "\n"; fonts = had.map((f) => f.family); }
        } catch {}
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
        const p = isStale(e) && /^(.*?) changed since/.exec(e.message)[1];
        if (p && files[p] !== null && (await now(aid, p).catch(() => "")) == null) { seen.note(aid, `project/${p}`, null); throw new ToolError(goneText(p, "write_design_system", "None of the files were written.")); }
        if (p) throw new ToolError(staleText(p, how, "write_design_system", "None of the files were written."));
        throw e;
      }
      for (const p of r.removed || []) seen.note(aid, `project/${p}`, null);
      for (const [p, h] of Object.entries(r.hashes || {})) {
        if (r.wrote.includes(p)) seen.wrote(aid, `project/${p}`, h); else seen.advance(aid, `project/${p}`, r.before?.[p], h);
      }
      const out = [`Wrote ${r.wrote.length} file${r.wrote.length === 1 ? "" : "s"}${r.removed.length ? `, removed ${r.removed.length}` : ""} · ${artifactLink(aid)}`];
      if (r.wrote.length) out.push(`wrote: ${r.wrote.join(", ")}`);
      if (r.removed.length) out.push(`removed: ${r.removed.join(", ")}`);
      if (left.length) out.push(`not taken from the folder: ${left.slice(0, 12).join(", ")}${left.length > 12 ? ` and ${left.length - 12} more` : ""}`);
      // (a call to the hosted site remembers nothing of this one, and its next write of these files needs them)
      const next = platform === "hosted" ? Object.fromEntries(Object.entries(r.hashes || {}).filter(([p]) => r.wrote.includes(p) && !GENERATED(p) || p === "README.md")) : {};
      if (Object.keys(next).length) out.push(`bases, to write them again: ${JSON.stringify(next)}`);
      for (const s of r.skipped || []) out.push(`${s.kept ? "note" : "not kept"}: ${s.path}: ${s.reason}`);
      if (r.generated?.length) out.push(`generated: ${r.generated.join(", ")}`);
      out.push(r.drops?.length ? `${r.drops.length} value${r.drops.length === 1 ? "" : "s"} skipped (fix them in tokens.json):` : "Nothing skipped: every value in tokens.json is used.");
      for (const d of r.drops || []) out.push(`- ${dropLine(d)}`);
      for (const n of r.notes || []) out.push(`- note: ${n}`);
      if (fonts) out.push(`- note: tokens.json keeps the fonts put in before (type.fonts: ${[...new Set(fonts)].join(", ")}); name them in type.families`);
      out.push(...screens((r.wrote || []).map((p) => { const v = Object.entries(files).find(([k]) => rel(k) === p)?.[1]; return [p, v?.base64 != null ? bytesOf(v.base64) : null]; })));
      for (const l of words.lines) out.push(`- ${l}`);
      if (r.noFont?.length) out.push(`- note: ${noFontLine(r.noFont)}`);
      const tall = typeof files["components/Cover/preview.html"] === "string" ? Number(/height\s*=\s*"?(\d+)/.exec(files["components/Cover/preview.html"].split("\n", 1)[0])?.[1]) : 0;
      if (tall > 360 || (tall && tall < 240)) out.push(`- note: the cover is shown 240 to 360 high: its ${tall} became ${tall > 360 ? 360 : 240}, so ${tall > 360 ? "what is below that is cut off" : "there is empty space under it"}`);
      return out.join("\n");
    },
    async upload_design_system_asset({ id: aid, path, base64, from: file, family, base: given }) {
      await dsOf(aid);
      if (typeof path !== "string" || !path) throw new ToolError("path is needed, e.g. fonts/Brand.woff2");
      if (file == null && (typeof base64 !== "string" || !base64)) throw new ToolError("from is needed (the file's path on this computer), or base64: its bytes");
      if (file == null && /[^A-Za-z0-9+/=_\s-]/.test(base64.replace(/^data:[^,]*;base64,/, ""))) throw new ToolError("base64 isn't the file's bytes in base64: give from, the file's path on this computer");
      if (file != null && platform !== "hosted" && allIn(file, () => true, 0)) return this.write_design_system({ id: aid, files: { [`${path.replace(/\/*$/, "")}/`]: { from: file } } });
      const buf = file != null ? localFile(file, { hosted: platform === "hosted", ToolError }) : bytesOf(base64), p = path.replace(/^\.\//, "").replace(/^project\//, "");
      let from = given ?? seen.get(aid, `project/${p}`);
      if (from == null) {
        const old = await now(aid, p);
        if (old?.length && !old.equals(buf)) throw new ToolError(`Nothing was written: ${there(p, contentHash(old))}. To keep both, give another path. If the user asked for this one to be replaced, call upload_design_system_asset again with base: "${contentHash(old)}".`);
        from = contentHash(old);
      }
      const q = new URLSearchParams({ path: p, client: "mcp", as: "agent", name: agent() || "Agent", base: from, ...(family ? { family } : {}) });
      let r;
      try { r = await client.call("POST", `${base(aid)}/upload?${q}`, buf, { type: "application/octet-stream" }); } catch (e) {
        if (isStale(e) && (await now(aid, p).catch(() => "")) == null) { seen.note(aid, `project/${p}`, null); throw new ToolError(goneText(p, "upload_design_system_asset")); }
        if (isStale(e)) throw new ToolError(staleText(p, "Look at it with get_design_system and its path, ask the user which one to keep", "upload_design_system_asset"));
        throw e;
      }
      if (r.hashes?.[p]) seen.wrote(aid, `project/${p}`, r.hashes[p]);
      const lines = [`Stored ${r.path} (${r.size} bytes) · ${artifactLink(aid)}`, ...screens([[p, buf]])];
      if (r.wrote.includes("tokens.json")) lines.push("Added to tokens.json type.fonts; name its family in type.families and the styles that use it.");
      if (r.drops?.length) { lines.push(`${r.drops.length} value${r.drops.length === 1 ? "" : "s"} skipped:`); for (const d of r.drops) lines.push(`- ${dropLine(d)}`); }
      return lines.join("\n");
    },
    async use_design_system({ id: aid, system, charts }) {
      if (aid == null || aid === "") return this.set_default_design_system({ system });
      if (system === undefined) throw new ToolError("system is needed: a design system's id, or null for none");
      if (system != null && (await client.call("GET", `/api/artifacts/${enc(system)}`)).type !== "design-system") throw new ToolError(`${system} is not a design system: list_artifacts {type: "design-system"} lists them`);
      const now = await client.call("GET", `/api/artifacts/${enc(aid)}`), was = now.designSystem ?? now.uses?.id ?? null;
      const a = await client.call("PATCH", `/api/artifacts/${enc(aid)}`, { designSystem: system ?? null, ...as() });
      const kept = system && was === system && now.uses?.before ? " It was on it already and keeps the look it had there; only the person changes that, in its ··· menu: Use the system’s new look." : "";
      const back = was === (system ?? null) ? kept : ` It had ${was ? `${was} before` : "none before"}; ${a.type === "data" ? `undo_change takes this back${was ? "" : ", with the look it had"}.` : `undo_change doesn't take this back, use_design_system with system: ${was ? `"${was}"` : "null"} does.`}`;
      if (system && a.type === "doc") return `${a.title} uses the design system ${system} now: its headings and words are in the system's fonts and its links in its accent, and a change to the system reaches the open doc. Its Markdown stays as it is.${back}`;
      if (system && a.type === "data") return `${a.title} uses the design system ${system} now: ${DASH_ON}${back}`;
      if (system && a.type === "sheet") return `${a.title}: ${await sheetSystemLine(client, aid)}${back}`;
      if (system && a.type === "whiteboard") return `${a.title} uses the design system ${system} now: a fill or color can be var(--name) of its colours, and a change to the system reaches the board; its words are in the system's font. Put var(--name) in place of colours you copied from it.${back}`;
      if (system && a.type === "code") return `${a.title} uses the design system ${system} now: its tokens come first in the page, so var(--name) and its type classes work, and a change to the system reaches the open page. Use them in place of colours of its own. Its font files don't load in a page; a font it only names comes from Google Fonts there too.${back}`;
      if (system && a.type === "motion") return `${a.title} uses the design system ${system} now: var(--name) and its fonts work in it. A name in the animation's own theme still wins, so take those out with edit_motion: doc.set {set: {theme: null}}.${back}`;
      const drawn = system && a.type === "slides" && !kept ? await olderCharts(aid, charts === true) : "";
      return (system ? `${a.title} uses the design system ${system} now: its tokens.css loads first in every ${a.type === "slides" ? "slide" : "board"}, so var(--name), its type classes and its components' classes work there. Read it with get_design_system ${system}, and a component's markup with path api/components/<Comp>.md.` : `${a.title} uses no design system now.`) + drawn + back;
    },
    async set_default_design_system({ system } = {}) {
      const d = system === undefined ? await client.call("GET", "/api/defaults") : await client.call("PUT", "/api/defaults", { designSystem: system });
      return d.designSystem ? `New designs and decks use the design system "${d.designSystem.title}" (${d.designSystem.id}) unless create_artifact says otherwise.` : "There is no default design system: new designs and decks start plain.";
    },
    async sync_design_system({ folder, title, id: aid, edits }) {
      if (platform === "hosted") throw new ToolError("a code folder can't be read from here; the user runs this on the computer that has it: openrender ds-sync <folder>");
      let r;
      try { r = await syncFolder({ call: (m, p, b) => client.call(m, p, b), folder, title, id: aid, edits, who: as() }); } catch (e) { throw e instanceof ToolError ? e : new ToolError(e.message); }
      // What it wrote is this agent's own: it can go on from there without reading each file first.
      for (const [p, h] of Object.entries(r.hashes || {})) if (r.wrote?.includes(p)) seen.wrote(r.id, `project/${p}`, h);
      return syncLines(r, artifactLink(r.id), { again: "sync_design_system with the same folder" }).join("\n");
    },
  };
  return { handlers };
}
