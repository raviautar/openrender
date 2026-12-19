// OpenRender MCP tools for files: a render exported to a file on this computer, a design brought in from a .zip and a deck from PowerPoint.
// Used by mcp/tools.mjs; the CLI's export and import commands use the same parts (bin/openrender.mjs).
//
// On the hosted site there is no disk to write to: export_artifact gives a link the person opens, and the import tools
// say where to import.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { timeArg } from "./motion-tools.mjs";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

const FORMATS = {
  design: ["html", "source", "pptx", "pdf", "png"], slides: ["pdf", "pptx", "png", "zip"], whiteboard: ["png"],
  doc: ["docx", "pdf", "html", "md", "txt"], sheet: ["xlsx", "csv", "tsv"], "design-system": ["zip", "css"],
  motion: ["html", "json", "srt", "vtt", "png"],
};

export const FILE_TOOLS = [
  {
    name: "look_at",
    description: "See an artifact as the user sees it, as a picture, to check your work before you call it done: a board, a slide, a canvas page, a sheet with its charts, a dashboard, a doc, a code render, an animation at some times. For a board or a slide it also names words that are cut off, run past the edge or lie on others, and links between boards that lead nowhere.",
    inputSchema: obj({
      id: { type: "string" }, board: str("A design: one board; the whole page without it."),
      slide: str("Its number or id; the first when left out."), page: str("A design or a whiteboard: the page's id."), sheet: str("The tab's name or id."),
      tweaks: { type: "object", description: "With board: tweaks at other values, for this picture only, e.g. {\"theme\": \"dark\"}." },
      part: { type: "integer", description: "Of something tall, or a sheet bigger than one picture, from 1." }, width: { type: "integer", description: "A dashboard, a web page: the window's width (1280; a phone 390)." },
      params: { type: "object", description: "A dashboard with these filters, e.g. {\"region\": \"EMEA\"}." },
      times: { type: "array", items: {}, description: "An animation: seconds or \"0:04\", up to 12 in one picture." },
      dark: { type: "boolean", description: "A dashboard, or a design system's previews, in dark." },
    }, ["id"]),
  },
  {
    name: "export_artifact",
    description: "Save an artifact as a file to send or open elsewhere, and get its path. A design: html (one file that works offline), source (a .zip for import_design), pptx, pdf, png. Slides: pdf, pptx, png (one slide), zip (a PNG each). A whiteboard: png. A doc: docx, pdf, html, md, txt. A sheet: xlsx, csv, tsv. A design system: zip, css. An animation: html (plays by itself), json, srt, vtt, png (one frame); MP4 and GIF the user makes in their browser, with Export on its page. Tell the user what the answer says didn't come along. To look at something yourself: look_at.",
    inputSchema: obj({
      id: { type: "string" },
      format: { type: "string", enum: [...new Set(Object.values(FORMATS).flat())], description: "The first for its type when left out." },
      board: str("A design: only this board."), page: str("A design or a whiteboard: only this page."), slide: str("png: the slide's number or id."), time: str("An animation's png: seconds."),
      fonts: { type: "string", enum: ["current", "basic", "pictures"], description: "pptx: the design's own fonts, ones every computer has, or a picture of each slide." },
      path: str("A folder or a file; the Downloads folder when left out. A file there is never written over."),
    }, ["id"]),
  },
  {
    name: "import_design",
    description: "Make a design from a .zip on this computer: one export_artifact made with format source, or a folder of .dc.html boards. Says what couldn't come in.",
    inputSchema: obj({ path: { type: "string" }, title: { type: "string" } }, ["path"]),
  },
  {
    name: "import_deck",
    description: "Make a deck from a PowerPoint file (.pptx) on this computer: ordinary slides, with words, pictures, shapes, tables, charts, notes and transitions. The answer lists what differs (tell the user); what couldn't be read has a marked place (data-oa-missing) on its slide, to replace or remove.",
    inputSchema: obj({ path: { type: "string" }, title: { type: "string" } }, ["path"]),
  },
  {
    name: "import_doc",
    description: "Make a doc from a Markdown file (.md) on this computer, to show it as a page and edit it there. The text stays as it is written; its first heading becomes the title. Pictures that lie beside the file don't come along and are named: tell the user.",
    inputSchema: obj({ path: str("The .md file's path."), title: str("The doc's title. The file's own when left out.") }, ["path"]),
  },
];

// The address that exports an artifact: {url, format}. a: {id, type}. Throws a plain message for a format it doesn't have.
// still: it comes as a look at one frame, not as a file (getExport has both).
export function exportUrl(a, { format, board, page, slide, fonts, time } = {}) {
  const has = FORMATS[a.type];
  if (!has) throw new Error(`a ${{ data: "dashboard", code: "code render" }[a.type] || a.type} can't be exported to a file; look_at shows it as a picture${a.type === "data" ? ", and turn_into makes a doc or slides of it" : a.type === "code" ? ", and get_code gives its text" : ""}`);
  format = String(format || has[0]).toLowerCase();
  if (a.type === "motion" && /^(mp4|gif|webm|mov|video)$/.test(format)) throw new Error(`an animation's ${format === "video" ? "video" : format === "gif" ? "GIF" : "MP4"} is made in the user's own browser: they open its page and choose it under Export. From here it goes out as html (plays by itself), json, srt, vtt or png (one frame)`);
  if (a.type === "motion" && format === "png") return { url: `/api/artifacts/${enc(a.id)}/look?${new URLSearchParams({ format, width: 1600, ...(time == null || time === "" ? {} : { times: timeArg(time, Error) }) })}`, format, still: true };
  if (!has.includes(format)) throw new Error(`a ${a.type} exports as ${has.join(", ")}, not ${format}`);
  const q = new URLSearchParams();
  if (format !== "png" || a.type === "slides") q.set("format", format);
  if (a.type === "design" && ["source", "pdf"].includes(format) && (board || page)) throw new Error(`${format} is always the whole design; html, pptx and png take a board or a page`);
  if (board && a.type === "design") q.set("board", board);
  if (page && (a.type === "design" || a.type === "whiteboard")) q.set("page", page);
  if (slide && a.type === "slides") q.set("slide", slide);
  if (fonts && format === "pptx") q.set("fonts", fonts);
  const sub = { doc: "doc/", sheet: "sheet/", "design-system": "ds/", motion: "motion/" }[a.type] || "";
  return { url: `/api/artifacts/${enc(a.id)}/${sub}export?${q}`, format };
}

// The export itself: {body, name, left, pages?}. call: the API, as client.call.
export async function getExport(call, a, x, o = {}) {
  if (!x.still) return call("GET", x.url, null, { file: true, ...o });
  const r = await call("GET", x.url);
  return { body: Buffer.from(r.image, "base64"), name: `${String(a.title).replace(/[\/\\:*?"<>|\x00-\x1f]+/g, "_").slice(0, 80) || "animation"}.png`, left: [] };
}

// What came with a download: {name, left}. headers: a fetch answer's.
export function downloaded(headers) {
  const d = headers.get("content-disposition") || "", star = /filename\*=UTF-8''([^;]+)/i.exec(d);
  let name = "export", left = [];
  try { if (star) name = decodeURIComponent(star[1]); else name = /filename="([^"]+)"/.exec(d)?.[1] || name; } catch {}
  try { left = JSON.parse(decodeURIComponent(headers.get("x-openrender-left-out") || "%5B%5D")); } catch {}
  return { name: path.basename(name.replace(/[\/\\:\x00-\x1f]+/g, "_")) || "export", left: Array.isArray(left) ? left : [], pages: Number(headers.get("x-openrender-pages")) || null };
}
export const leftLines = (left) => left.map((l) => typeof l === "string" ? `${l}.` : `${l.what}: ${l.why}${l.boards?.length ? ` (${l.boards.join(", ")}${l.more ? ` and ${l.more} more` : ""})` : ""}.`);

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
      async look_at({ id, board, slide, page, sheet, part, width, dark, tweaks, params, times }) {
        if (!id) throw new ToolError("id is needed");
        if (times?.length) {
          const { type } = await client.call("GET", `/api/artifacts/${enc(id)}`);
          if (type !== "motion") throw new ToolError(`times go with an animation; ${id} is a ${type}`);
          if (times.length > 12) throw new ToolError("at most 12 times in one picture");
          times = times.map((t) => timeArg(t, ToolError)).join(",");
        } else times = null;
        const q = new URLSearchParams(Object.entries({ board, slide, page, sheet, part, width, times, theme: dark ? "dark" : null, tweaks: tweaks ? JSON.stringify(tweaks) : null, params: params ? JSON.stringify(params) : null }).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)]));
        const r = await client.call("GET", `/api/artifacts/${enc(id)}/look?${q}`);
        const text = [`${r.what[0].toUpperCase()}${r.what.slice(1)}${r.parts > 1 ? `, part ${r.part} of ${r.parts}` : ""}, ${r.w} × ${r.h}`, ...(r.aside ? [r.aside] : []), ...(r.notes.length ? [r.what.startsWith("the sheet") ? "Worth knowing:" : "To put right:", ...r.notes.map((n) => `- ${n}`)] : [])].join("\n");
        return { content: [{ type: "image", data: r.image, mimeType: r.type }, { type: "text", text }], text };
      },
      async export_artifact({ id, path: to, ...opt }) {
        if (!id) throw new ToolError("id is needed");
        const a = await client.call("GET", `/api/artifacts/${enc(id)}`);
        let x;
        try { x = exportUrl(a, opt); } catch (e) { throw new ToolError(e.message); }
        if (hosted) return `Give the user this link; it downloads "${a.title}" as ${x.format} (they must be signed in):\n${link(x.url)}`;
        const r = await getExport(client.call, a, x, { ms: 600000 });
        let at;
        try { at = saveAs(r.body, r.name, to); } catch (e) { throw new ToolError(e.message); }
        return [`Saved "${a.title}" as ${at} (${Math.max(1, Math.round(r.body.length / 1024))} KB${r.pages ? `, ${r.pages} page${r.pages === 1 ? "" : "s"}` : ""})`, ...(a.type === "slides" && x.format === "png" && !opt.slide ? ["Only the first slide: slide takes another, format zip takes them all."] : []), ...(r.left.length ? ["What did not come along as it is:", ...leftLines(r.left).map((l) => `- ${l}`)] : [])].join("\n");
      },
      import_design: ({ path: from, title }) => bring(from, title, "the .zip file", "a design"),
      import_deck: ({ path: from, title }) => bring(from, title, "the PowerPoint file", "a PowerPoint"),
      import_doc: ({ path: from, title }) => bring(from, title, "the Markdown file", "a Markdown file"),
    },
  };
}
export const importUrl = (title, from, name) => `/api/artifacts/import?${new URLSearchParams({ ...(title ? { title } : {}), file: path.basename(String(from)), as: "agent", name })}`;
const n = (k, what) => `${k} ${what}${k === 1 ? "" : "s"}`;
// What an import made, for an agent: a deck says how its slides differ from the file, and where.
export const imported = (r, url) => (r.type === "doc"
  ? [`Made the doc "${r.title}" (${r.id}): ${n(r.words, "word")}`, url, ...r.skipped.map((s) => `Tell the user: ${s}`)]
  : r.type === "slides"
  ? [`Made the deck "${r.title}" (${r.id}): ${n(r.slides, "slide")}`, url, ...(r.skipped.length ? ["What differs from the file (a marked place on the slide where something is missing). Tell the user:", ...r.skipped.map((s) => `- ${s}`)] : ["Everything in the file came in."])]
  : [`Made the design "${r.title}" (${r.id}): ${n(r.boards, "artboard")} on ${n(r.pages, "page")}`, url, ...(r.skipped.length ? ["Left out:", ...r.skipped.map((s) => `- ${s}`)] : [])]).join("\n");
