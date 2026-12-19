// OpenRender MCP tools for files: a render exported to a file on this computer, a design brought in from a .zip and a deck from PowerPoint.
// Used by mcp/tools.mjs; the CLI's export and import commands use the same parts (bin/openrender.mjs).
//
// On the hosted site there is no disk to write to: export_artifact gives a link the person opens, and the import tools
// say where to import.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

const FORMATS = {
  design: ["html", "source", "pptx", "pdf", "png"], slides: ["pdf", "pptx", "png", "zip"], whiteboard: ["png"],
  doc: ["docx", "pdf", "html", "md", "txt"], sheet: ["xlsx", "csv", "tsv"], "design-system": ["zip", "css"],
};

export const FILE_TOOLS = [
  {
    name: "look_at",
    description: "See an artifact as the user sees it, as a picture, to check your own work before you call it done: an artboard, a slide, a whole canvas page, a sheet with its charts, a dashboard, a doc, a design system, a code render. With an artboard or a slide it also says which words are cut off, run past the edge or lie on top of others. Something tall comes in parts.",
    inputSchema: obj({
      id: str("The artifact's id."), board: str("A design: this artboard (Home.dc.html). Without it, the whole page of the canvas."),
      slide: str("Slides: the slide's number or id. The first when left out."), page: str("A design or a whiteboard: the page's id."), sheet: str("A sheet: the tab's name or id."),
      part: { type: "integer", description: "Something tall: which part, from 1." }, width: { type: "integer", description: "A dashboard, a web page: the window's width, e.g. 390 for a phone (1280 by default)." },
      dark: { type: "boolean", description: "A dashboard: in dark." },
    }, ["id"]),
  },
  {
    name: "export_artifact",
    description: "Save an artifact as a file the user can send or open elsewhere, and get its path (on the hosted site: a link the user opens to download it). A design: html (one file that opens with no network, pictures and fonts inside and links between artboards working; the whole design, one page or one board), source (a .zip import_design brings back as the same design), pptx (one slide per artboard, text you can edit, notes in the speaker notes), pdf (a page each) or png (one board or one page). Slides: pdf, pptx, png (one slide) or zip (every slide as PNG). A whiteboard: png. A doc: docx, pdf, html, md or txt (plain text). A sheet: xlsx, csv or tsv. A design system: zip or css. The answer also lists what could not come along: tell the user.",
    inputSchema: obj({
      id: str("The artifact's id."),
      format: { type: "string", enum: [...new Set(Object.values(FORMATS).flat())], description: "The kind of file; which ones depends on the artifact (see above). The first one listed for its type when left out." },
      board: str("A design: only this board file, e.g. \"Home.dc.html\" (html, pptx, png)."),
      page: str("A design or a whiteboard: only this page, by its id (html, pptx, png)."),
      slide: str("Slides, png: the slide's id or file. The first one by default."),
      fonts: { type: "string", enum: ["current", "basic", "pictures"], description: "pptx: the design's own fonts (default), fonts every computer has, or each slide as one picture." },
      path: str("Where to save it: a folder or a file path. The user's Downloads folder by default. A file that is there is never written over; the new one gets a number."),
    }, ["id"]),
  },
  {
    name: "import_design",
    description: "Make a new design from a .zip on this computer: one that export_artifact made with format source, or a folder of .dc.html artboards (with a canvas.json, if it has one) zipped by hand. Its pages, artboards, notes, pictures, tweaks and design system come in; anything that can't is listed.",
    inputSchema: obj({ path: str("The .zip file's path."), title: str("The design's title, when the .zip doesn't have one.") }, ["path"]),
  },
  {
    name: "import_deck",
    description: "Make a deck from a PowerPoint file (.pptx) on this computer. Its slides come in order as ordinary slides to edit: words with their styles, bullets, pictures, shapes, tables, charts drawn from their numbers, backgrounds, theme colours and fonts, speaker notes, sections, hidden slides, links and transitions. The answer lists what differs from the file; where something couldn't be read, the slide has a marked place (data-oa-missing) that presenting and exporting leave out: replace or remove it. Tell the user what is listed.",
    inputSchema: obj({ path: str("The .pptx file's path."), title: str("The deck's title. The file's name when left out.") }, ["path"]),
  },
];

// The address that exports an artifact: {url, format}. a: {id, type}. Throws a plain message for a format it doesn't have.
export function exportUrl(a, { format, board, page, slide, fonts } = {}) {
  const has = FORMATS[a.type];
  if (!has) throw new Error(`a ${{ data: "dashboard", code: "code render" }[a.type] || a.type} can't be exported to a file; look_at shows it as a picture${a.type === "data" ? ", and turn_into makes a doc or slides of it" : a.type === "code" ? ", and get_code gives its text" : ""}`);
  format = String(format || has[0]).toLowerCase();
  if (!has.includes(format)) throw new Error(`a ${a.type} exports as ${has.join(", ")}, not ${format}`);
  const q = new URLSearchParams();
  if (format !== "png" || a.type === "slides") q.set("format", format);
  if (a.type === "design" && ["source", "pdf"].includes(format) && (board || page)) throw new Error(`${format} is always the whole design; html, pptx and png take a board or a page`);
  if (board && a.type === "design") q.set("board", board);
  if (page && (a.type === "design" || a.type === "whiteboard")) q.set("page", page);
  if (slide && a.type === "slides") q.set("slide", slide);
  if (fonts && format === "pptx") q.set("fonts", fonts);
  const sub = { doc: "doc/", sheet: "sheet/", "design-system": "ds/" }[a.type] || "";
  return { url: `/api/artifacts/${enc(a.id)}/${sub}export?${q}`, format };
}

// What came with a download: {name, left}. headers: a fetch answer's.
export function downloaded(headers) {
  const d = headers.get("content-disposition") || "", star = /filename\*=UTF-8''([^;]+)/i.exec(d);
  let name = "export", left = [];
  try { if (star) name = decodeURIComponent(star[1]); else name = /filename="([^"]+)"/.exec(d)?.[1] || name; } catch {}
  try { left = JSON.parse(decodeURIComponent(headers.get("x-openrender-left-out") || "%5B%5D")); } catch {}
  return { name: path.basename(name.replace(/[\/\\:\x00-\x1f]+/g, "_")) || "export", left: Array.isArray(left) ? left : [] };
}
export const leftLines = (left) => left.map((l) => `${l.what}: ${l.why}${l.boards?.length ? ` (${l.boards.join(", ")}${l.more ? ` and ${l.more} more` : ""})` : ""}.`);

// Write it: at a file path, in a folder, or in Downloads. Never over a file that is there. -> the path
export function saveAs(buf, name, to = null) {
  const home = os.homedir();
  let dir, file = name;
  if (to) {
    const p = path.resolve(String(to).replace(/^~(?=$|\/)/, home));
    let folder = /[\/\\]$/.test(to);
    try { folder = fs.statSync(p).isDirectory(); } catch {}
    if (folder) dir = p;
    else {
      dir = path.dirname(p);
      const ext = path.extname(name);
      file = path.basename(p);
      if (ext && path.extname(file).toLowerCase() !== ext.toLowerCase()) file += ext;
    }
    if (folder) fs.mkdirSync(dir, { recursive: true });
  } else { dir = path.join(home, "Downloads"); if (!fs.existsSync(dir)) dir = home; }
  const ext = path.extname(file), base = file.slice(0, file.length - ext.length);
  for (let n = 1; ; n++) {
    const at = path.join(dir, n === 1 ? file : `${base} (${n})${ext}`);
    try { fs.writeFileSync(at, buf, { flag: "wx" }); return at; } catch (e) { if (e.code !== "EEXIST" || n > 500) throw new Error(`cannot write ${at}: ${e.code || e.message}`); }
  }
}

export function makeFileTools({ client, link, agent, platform, ToolError }) {
  const hosted = platform === "hosted";
  async function bring(from, title, what, item) {
    if (hosted) throw new ToolError(`a file can't be read from here; the user imports it on their OpenRender page: New, Import ${item}`);
    if (!from) throw new ToolError(`path is needed: ${what}`);
    let buf;
    try { buf = fs.readFileSync(path.resolve(String(from).replace(/^~(?=$|\/)/, os.homedir()))); } catch (e) { throw new ToolError(`cannot read ${from}: ${e.code || e.message}`); }
    const r = await client.call("POST", importUrl(title, from, agent() || "Agent"), buf, { type: "application/zip" });
    return imported(r, link(r.url));
  }
  return {
    handlers: {
      async look_at({ id, board, slide, page, sheet, part, width, dark }) {
        if (!id) throw new ToolError("id is needed");
        const q = new URLSearchParams(Object.entries({ board, slide, page, sheet, part, width, theme: dark ? "dark" : null }).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)]));
        const r = await client.call("GET", `/api/artifacts/${enc(id)}/look?${q}`);
        const text = [`${r.what[0].toUpperCase()}${r.what.slice(1)}${r.parts > 1 ? `, part ${r.part} of ${r.parts}` : ""}, ${r.w} × ${r.h}`, ...(r.notes.length ? ["To put right:", ...r.notes.map((n) => `- ${n}`)] : [])].join("\n");
        return { content: [{ type: "image", data: r.image, mimeType: r.type }, { type: "text", text }], text };
      },
      async export_artifact({ id, path: to, ...opt }) {
        if (!id) throw new ToolError("id is needed");
        const a = await client.call("GET", `/api/artifacts/${enc(id)}`);
        let x;
        try { x = exportUrl(a, opt); } catch (e) { throw new ToolError(e.message); }
        if (hosted) return `Give the user this link; it downloads "${a.title}" as ${x.format} (they must be signed in):\n${link(x.url)}`;
        const r = await client.call("GET", x.url, null, { file: true, ms: 600000 });
        let at;
        try { at = saveAs(r.body, r.name, to); } catch (e) { throw new ToolError(e.message); }
        return [`Saved "${a.title}" as ${at} (${Math.max(1, Math.round(r.body.length / 1024))} KB)`, ...(a.type === "slides" && x.format === "png" && !opt.slide ? ["Only the first slide: slide takes another, format zip takes them all."] : []), ...(r.left.length ? ["What did not come along as it is:", ...leftLines(r.left).map((l) => `- ${l}`)] : [])].join("\n");
      },
      import_design: ({ path: from, title }) => bring(from, title, "the .zip file", "a design"),
      import_deck: ({ path: from, title }) => bring(from, title, "the PowerPoint file", "a PowerPoint"),
    },
  };
}
export const importUrl = (title, from, name) => `/api/artifacts/import?${new URLSearchParams({ ...(title ? { title } : {}), file: path.basename(String(from)), as: "agent", name })}`;
const n = (k, what) => `${k} ${what}${k === 1 ? "" : "s"}`;
// What an import made, for an agent: a deck says how its slides differ from the file, and where.
export const imported = (r, url) => (r.type === "slides"
  ? [`Made the deck "${r.title}" (${r.id}): ${n(r.slides, "slide")}`, url, ...(r.skipped.length ? ["What differs from the file (a marked place on the slide where something is missing). Tell the user:", ...r.skipped.map((s) => `- ${s}`)] : ["Everything in the file came in."])]
  : [`Made the design "${r.title}" (${r.id}): ${n(r.boards, "artboard")} on ${n(r.pages, "page")}`, url, ...(r.skipped.length ? ["Left out:", ...r.skipped.map((s) => `- ${s}`)] : [])]).join("\n");
