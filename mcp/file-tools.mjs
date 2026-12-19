// OpenRender MCP tools for files: a render exported to a file on this computer, and a design brought in from a .zip.
// Used by mcp/tools.mjs; the CLI's export and import commands use the same parts (bin/openrender.mjs).
//
// On the hosted site there is no disk to write to: export_artifact gives a link the person opens, and import_design says
// where to import.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

const FORMATS = {
  design: ["html", "source", "pptx", "pdf", "png"], slides: ["pdf", "pptx", "png", "zip"], whiteboard: ["png"],
  doc: ["docx", "pdf", "html", "md"], sheet: ["xlsx", "csv", "tsv"], "design-system": ["zip", "css"],
};

export const FILE_TOOLS = [
  {
    name: "export_artifact",
    description: "Save an artifact as a file the user can send or open elsewhere, and get its path (on the hosted site: a link the user opens to download it). A design: html (one file that opens with no network, pictures and fonts inside and links between artboards working; the whole design, one page or one board), source (a .zip import_design brings back as the same design), pptx (one slide per artboard, text you can edit, notes in the speaker notes), pdf (a page each) or png (one board or one page). Slides: pdf, pptx, png (one slide) or zip (every slide as PNG). A whiteboard: png. A doc: docx, pdf, html or md. A sheet: xlsx, csv or tsv. A design system: zip or css. The answer also lists what could not come along: tell the user.",
    inputSchema: obj({
      id: str("The artifact's id."),
      format: { type: "string", enum: [...new Set(Object.values(FORMATS).flat())], description: "The kind of file; which ones depends on the artifact (see above). The first one listed for its type when left out." },
      board: str("A design: only this board file, e.g. \"Home.dc.html\" (html, pptx, png)."),
      page: str("A design or a whiteboard: only this page, by its id (html, pptx, png)."),
      slide: str("Slides, png: the slide's id or file. The first one by default."),
      fonts: { type: "string", enum: ["current", "basic", "pictures"], description: "pptx: the design's own fonts (default), fonts every computer has, or each slide as one picture." },
      sheet: str("A sheet as csv or tsv: which tab, by its id or name. The first one by default."),
      view: str("A sheet as csv or tsv: only the rows a saved view shows, in its order, or \"shared\" for what the filters everyone sees show. Every row by default."),
      path: str("Where to save it: a folder or a file path. The user's Downloads folder by default. A file that is there is never written over; the new one gets a number."),
    }, ["id"]),
  },
  {
    name: "import_design",
    description: "Make a new design from a .zip on this computer: one that export_artifact made with format source, or a folder of .dc.html artboards (with a canvas.json, if it has one) zipped by hand. Its pages, artboards, notes, pictures, tweaks and design system come in; anything that can't is listed.",
    inputSchema: obj({ path: str("The .zip file's path."), title: str("The design's title, when the .zip doesn't have one.") }, ["path"]),
  },
];

// The address that exports an artifact: {url, format}. a: {id, type}. Throws a plain message for a format it doesn't have.
export function exportUrl(a, { format, board, page, slide, fonts, sheet, view } = {}) {
  const has = FORMATS[a.type];
  if (!has) throw new Error(`${a.type} can't be exported to a file`);
  format = String(format || has[0]).toLowerCase();
  if (!has.includes(format)) throw new Error(`a ${a.type} exports as ${has.join(", ")}, not ${format}`);
  const q = new URLSearchParams();
  if (format !== "png" || a.type === "slides") q.set("format", format);
  if (a.type === "design" && ["source", "pdf"].includes(format) && (board || page)) throw new Error(`${format} is always the whole design; html, pptx and png take a board or a page`);
  if (board && a.type === "design") q.set("board", board);
  if (page && (a.type === "design" || a.type === "whiteboard")) q.set("page", page);
  if (slide && a.type === "slides") q.set("slide", slide);
  if (a.type === "sheet" && format !== "xlsx") { if (sheet) q.set("sheet", sheet); if (view) q.set("view", view); }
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
  return {
    handlers: {
      async export_artifact({ id, path: to, ...opt }) {
        if (!id) throw new ToolError("id is needed");
        const a = await client.call("GET", `/api/artifacts/${enc(id)}`);
        let x;
        try { x = exportUrl(a, opt); } catch (e) { throw new ToolError(e.message); }
        if (hosted) return `Give the user this link; it downloads "${a.title}" as ${x.format} (they must be signed in):\n${link(x.url)}`;
        const r = await client.call("GET", x.url, null, { file: true, ms: 600000 });
        let at;
        try { at = saveAs(r.body, r.name, to); } catch (e) { throw new ToolError(e.message); }
        return [`Saved "${a.title}" as ${at} (${Math.max(1, Math.round(r.body.length / 1024))} KB)`, ...(r.left.length ? ["What did not come along as it is:", ...leftLines(r.left).map((l) => `- ${l}`)] : [])].join("\n");
      },
      async import_design({ path: from, title }) {
        if (hosted) throw new ToolError("a file can't be read from here; the user imports it on their OpenRender page: New, Import a design");
        if (!from) throw new ToolError("path is needed: the .zip file");
        let buf;
        try { buf = fs.readFileSync(path.resolve(String(from).replace(/^~(?=$|\/)/, os.homedir()))); } catch (e) { throw new ToolError(`cannot read ${from}: ${e.code || e.message}`); }
        const r = await client.call("POST", importUrl(title, from, agent() || "Agent"), buf, { type: "application/zip" });
        return imported(r, link(r.url));
      },
    },
  };
}
export const importUrl = (title, from, name) => `/api/artifacts/import?${new URLSearchParams({ title: title || path.basename(String(from)).replace(/\.zip$/i, ""), as: "agent", name })}`;
export const imported = (r, url) => [`Made the design "${r.title}" (${r.id}): ${r.boards} artboard${r.boards === 1 ? "" : "s"} on ${r.pages} page${r.pages === 1 ? "" : "s"}`, url, ...(r.skipped.length ? ["Left out:", ...r.skipped.map((s) => `- ${s}`)] : [])].join("\n");
