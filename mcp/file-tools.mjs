// OpenRender MCP tools for files: a render exported to a file on this computer, a design brought in from a .zip, a deck from PowerPoint and a
// sheet from Excel or a CSV (mcp/sheet-file.mjs).
// Used by mcp/tools.mjs; the CLI's export and import commands use the same parts (bin/openrender.mjs).
//
// On the hosted site there is no disk to write to: export_artifact gives a link the person opens, and the import tools
// say where to import.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { IMPORT_SHEET, SENT, otherTool, importSheet, sheetImported } from "./sheet-file.mjs";
import { sentFile } from "./local-file.mjs";
import { normalize } from "../viewer/canvas-ops.js";
import { boardIn, pageIn, pick } from "./parts.mjs";
import { timeArg } from "./motion-tools.mjs";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

const FORMATS = {
  design: ["html", "source", "pptx", "pdf", "png"], slides: ["pdf", "pptx", "png", "zip"], whiteboard: ["png"],
  doc: ["docx", "pdf", "html", "md", "txt"], sheet: ["xlsx", "csv", "tsv"], "design-system": ["zip", "css"],
  data: ["html", "pdf", "csv"], code: ["file", "svg", "png"],
  motion: ["html", "json", "srt", "vtt", "png"],
};
// Which options a type's export has, and for which formats (null: all). Another one is refused, not dropped.
const OPTIONS = {
  design: { board: ["html", "pptx", "png"], page: ["html", "pptx", "png"], boards: ["png"], fonts: ["pptx"] },
  slides: { slide: ["png"], fonts: ["pptx"] }, whiteboard: { page: null }, doc: { tab: null }, data: { source: ["csv"] }, sheet: { sheet: ["csv", "tsv"], view: ["csv", "tsv"] }, motion: { time: ["png"] },
};
const ASKED = ["board", "boards", "page", "slide", "tab", "fonts", "source", "sheet", "view", "time"];
// These were always taken, and left aside where they do nothing: that is said with the file, not refused.
const LENIENT = new Set(["board", "page", "slide", "fonts"]);

export const FILE_TOOLS = [
  {
    name: "look_at",
    description: "See an artifact as the user sees it, as a picture, to check your work before you call it done. For a board or a slide it also names words that are cut off, run past the edge or lie on others, and links between boards that lead nowhere.",
    inputSchema: obj({
      id: { type: "string" }, board: str("One board; else the whole page."),
      slide: str("Its number or id; else the first. \"all\": every slide small in one picture, with what is wrong on each."), page: str("A design's or a whiteboard's."), sheet: str("Its name or id."),
      tweaks: { type: "object", description: "With board: tweaks at other values, for this picture only." },
      part: { type: "integer", description: "Of something too big for one picture, from 1." }, width: { type: "integer", description: "A dashboard, a web page: the window's (1280; a phone 390)." },
      params: { type: "object", description: "A dashboard's filters, e.g. {\"region\": \"EMEA\"}." },
      draft: { type: "string", description: "A dashboard's draft." },
      times: { type: "array", items: {}, description: "An animation's frames, in seconds, up to 12." },
      dark: { type: "boolean", description: "A dashboard or a design system." },
    }, ["id"]),
  },
  {
    name: "export_artifact",
    description: "Save an artifact as a file to send or open elsewhere, and get its path. A design: html (one file that works offline), source (a .zip for import_file), pptx, pdf, png. Slides: pdf, pptx, png (one slide), zip (a PNG each). A whiteboard: png. A doc: docx, pdf, html, md, txt. A sheet: xlsx, csv, tsv. A design system: zip, css. A dashboard: html, pdf, csv (a source's rows). Code: file (its own text), a diagram also svg and png, an SVG png. An animation: html (plays by itself), json, srt, vtt, png (one frame); MP4 and GIF the user makes with Export on its page. Tell the user what the answer says didn't come along.",
    inputSchema: obj({
      id: { type: "string" },
      format: str("Else the first for its type."),
      board: str("Only this one."), boards: { type: "array", items: { type: "string" }, description: "These as PNGs in one .zip." }, tab: str("Only this one of a doc."), page: str("Only this one."), slide: str("png: its number or id."), time: str("An animation's png: seconds."),
      fonts: { type: "string", enum: ["current", "basic", "pictures"], description: "pptx: its own fonts, ones every computer has, or a picture of each slide." },
      source: str("csv: the dataset."), sheet: str("csv, tsv: the tab; else the first."), view: str("csv, tsv: a saved view's rows in its order, or \"shared\": what everyone's filters show."),
      path: str("A folder or a file; else the Downloads folder. A file there is never written over."),
    }, ["id"]),
    reads: { format: { type: "string", enum: [...new Set(Object.values(FORMATS).flat())] } },
  },
  {
    name: "import_file",
    description: "Bring a file in as a new artifact: .pptx as a deck, .md as a doc, .xlsx, .csv or .tsv as a sheet (with id: into that one, as new tabs), a .zip export_artifact made as source, or of .dc.html boards, as a design. Give its path on this computer, or the file itself as content or base64 with name. Tell the user what the answer says didn't come in; what couldn't be read of a deck has a marked place (data-oa-missing) on its slide, to replace or remove.",
    inputSchema: obj({ path: { type: "string" }, ...SENT, title: { type: "string" }, id: str("A sheet's."), sheet: str("CSV: its empty tab to fill."), text: { type: "boolean", description: "CSV: keep 7.50 and =1+2 as text." } }),
  },
  {
    name: "import_design", also: "import_file",
    description: "Make a design from a .zip on this computer: one export_artifact made with format source, or a folder of .dc.html boards. Says what couldn't come in.",
    inputSchema: obj({ path: { type: "string" }, ...SENT, title: { type: "string" } }),
  },
  {
    name: "import_deck", also: "import_file",
    description: "Make a deck from a PowerPoint file (.pptx) on this computer: ordinary slides. The answer lists what differs (tell the user); what couldn't be read has a marked place (data-oa-missing) on its slide, to replace or remove.",
    inputSchema: obj({ path: { type: "string" }, ...SENT, title: { type: "string" } }),
  },
  {
    name: "import_doc", also: "import_file",
    description: "Make a doc from a Markdown file (.md) on this computer. Its first heading becomes the title. Tell the user which pictures beside the file didn't come along.",
    inputSchema: obj({ path: { type: "string" }, ...SENT, title: { type: "string" } }),
  },
  IMPORT_SHEET,
];

// The address that exports an artifact: {url, format, aside: [what did nothing]}. a: {id, type}. Throws a plain message for a format it doesn't have.
// still: it comes as a look at one frame, not as a file (getExport has both).
export function exportUrl(a, opt = {}) {
  const has = FORMATS[a.type], { board, boards, page } = opt, aside = [];
  if (!has) throw new Error(`a ${{ data: "dashboard", code: "code render" }[a.type] || a.type} can't be exported to a file; look_at shows it as a picture${a.type === "data" ? ", and turn_into makes a doc or slides of it" : a.type === "code" ? ", and get_code gives its text" : ""}`);
  const format = String(opt.format || (boards ? "png" : has[0])).toLowerCase();
  if (a.type === "motion" && /^(mp4|gif|webm|mov|video)$/.test(format)) throw new Error(`an animation's ${format === "video" ? "video" : format === "gif" ? "GIF" : "MP4"} is made in the user's own browser: they open its page and choose it under Export. From here it goes out as html (plays by itself), json, srt, vtt or png (one frame)`);
  if (!has.includes(format)) throw new Error(`a ${{ data: "dashboard", code: "code render" }[a.type] || a.type} exports as ${has.join(", ")}, not ${format}`);
  const q = new URLSearchParams();
  if (format !== "png" || ["slides", "data", "code"].includes(a.type)) q.set("format", format);
  if (a.type === "design" && ["source", "pdf"].includes(format) && (board || page)) throw new Error(`${format} is always the whole design; html, pptx and png take a board or a page`);
  for (const k of ASKED.filter((x) => opt[x] != null && opt[x] !== "")) {
    const takes = OPTIONS[a.type] || {}, name = { data: "dashboard", code: "code render" }[a.type] || a.type;
    const why = !Object.hasOwn(takes, k) ? `${k} does nothing for a ${name}${Object.keys(takes).length ? `, which takes ${Object.keys(takes).join(", ")}` : ""}`
      : k === "sheet" && format === "xlsx" ? "xlsx always has every tab; csv and tsv take one, with sheet"
      : takes[k] && !takes[k].includes(format) ? `${k} goes with ${takes[k].join(", ")}, not ${format}` : null;
    if (!why) { if (k !== "boards") q.set(k, opt[k]); } else if (LENIENT.has(k)) aside.push(`${why}: it was left aside.`); else throw new Error(why);
  }
  if (boards && (board || page)) throw new Error("boards goes without board and page");
  if (a.type === "motion" && format === "png") return { url: `/api/artifacts/${enc(a.id)}/look?${new URLSearchParams({ format, width: 1600, ...(opt.time == null || opt.time === "" ? {} : { times: timeArg(opt.time, Error) }) })}`, format, aside, still: true };
  for (const b of boards || []) q.append("boards", b);
  const sub = { doc: "doc/", sheet: "sheet/", "design-system": "ds/", motion: "motion/" }[a.type] || "";
  return { url: `/api/artifacts/${enc(a.id)}/${sub}export?${q}`, format, aside };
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

export function makeFileTools({ client, link, agent, platform, ToolError, sheetMade = () => {} }) {
  const hosted = platform === "hosted";
  // args: {path} or the file itself ({content | base64, name}, sentFile).
  async function bring({ path: from, title, ...file }, what, tool) {
    const sent = sentFile({ path: from, ...file }, { hosted, ToolError });
    if (!sent && !from) throw new ToolError(`path is needed: ${what}`);
    const no = otherTool(sent ? sent.file : from, tool);
    if (no) throw new ToolError(no);
    if (sent && !{ import_design: /\.zip$/i, import_deck: /\.(pptx|ppsx|potx|pptm|ppsm|potm)$/i, import_doc: /\.(md|markdown)$/i }[tool].test(sent.file)) throw new ToolError(`${tool} takes ${what.replace(/^the /, "a ")}, not ${sent.file}`);
    let buf = sent?.buf;
    if (!sent) try { buf = fs.readFileSync(path.resolve(String(from).replace(/^~(?=$|\/)/, os.homedir()))); } catch (e) { throw new ToolError(`cannot read ${from}: ${e.code || e.message}`); }
    const r = await client.call("POST", importUrl(title, sent ? sent.file : from, agent() || "Agent"), buf, { type: "application/zip" });
    return imported(r, link(r.url));
  }
  // The parts an export names, by the names the other tools know them by; and what a picture leaves out.
  async function named(a, opt) {
    const fail = (m) => { throw new ToolError(m); }, at = `/api/artifacts/${enc(a.id)}`, more = [];
    if (a.type === "doc" && opt.tab) opt.tab = pick(opt.tab, (await client.call("GET", `${at}/doc`)).tabs, "tab", fail, (t) => [t.id, t.title]).id;
    if (a.type !== "design" && a.type !== "whiteboard") return more;
    const picture = a.type === "whiteboard" || String(opt.format).toLowerCase() === "png";
    if (!opt.board && !opt.boards && !opt.page && !picture) return more;
    const c = a.type === "design" ? normalize(JSON.parse((await client.call("GET", `${at}/files/${(a.index || "project/canvas.json").split("/").map(enc).join("/")}`, null, { raw: true })).toString("utf8"))) : (await client.call("GET", `${at}/board`)).board;
    if (a.type === "design" && opt.board) opt.board = boardIn(c, opt.board, fail);
    if (a.type === "design" && opt.boards) { if (!opt.boards.length) fail("boards lists the boards to save"); opt.boards = [...new Set(opt.boards.map((b) => boardIn(c, b, fail)))]; }
    if (opt.page) opt.page = pageIn(c.pages, opt.page, fail);
    else if (picture && !opt.board && !opt.boards && c.pages.length > 1) more.push(`Only one page of ${c.pages.length}: page takes another.`);
    return more;
  }
  return {
    handlers: {
      async look_at({ id, board, slide, page, sheet, part, width, dark, tweaks, params, times, draft }) {
        if (!id) throw new ToolError("id is needed");
        if (times?.length) {
          const { type } = await client.call("GET", `/api/artifacts/${enc(id)}`);
          if (type !== "motion") throw new ToolError(`times go with an animation; ${id} is a ${type}`);
          if (times.length > 12) throw new ToolError("at most 12 times in one picture");
          times = times.map((t) => timeArg(t, ToolError)).join(",");
        } else times = null;
        const q = new URLSearchParams(Object.entries({ board, slide, page, sheet, part, width, times, theme: dark ? "dark" : null, tweaks: tweaks ? JSON.stringify(tweaks) : null, params: params ? JSON.stringify(params) : null, draft }).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)]));
        const r = await client.call("GET", `/api/artifacts/${enc(id)}/look?${q}`);
        const text = [`${r.what[0].toUpperCase()}${r.what.slice(1)}${r.parts > 1 ? `, part ${r.part} of ${r.parts}` : ""}, ${r.w} × ${r.h}`, ...(r.aside ? [r.aside] : []), ...(r.notes.length ? [r.what.startsWith("the sheet") ? "Worth knowing:" : "To put right:", ...r.notes.map((n) => `- ${n}`)] : [])].join("\n");
        return { content: [{ type: "image", data: r.image, mimeType: r.type }, { type: "text", text }], text };
      },
      async export_artifact({ id, path: to, ...opt }) {
        if (!id) throw new ToolError("id is needed");
        const a = await client.call("GET", `/api/artifacts/${enc(id)}`);
        let x;
        try { exportUrl(a, opt); } catch (e) { throw new ToolError(e.message); }
        const more = await named(a, opt);
        try { x = exportUrl(a, opt); } catch (e) { throw new ToolError(e.message); }
        if (hosted) return `Give the user this link; it downloads "${a.title}" as ${x.format} (they must be signed in):\n${link(x.url)}${more.map((m) => `\n${m}`).join("")}`;
        const r = await getExport(client.call, a, x, { ms: 600000 });
        let at;
        try { at = saveAs(r.body, r.name, to); } catch (e) { throw new ToolError(e.message); }
        return [`Saved "${a.title}" as ${at} (${Math.max(1, Math.round(r.body.length / 1024))} KB${r.pages ? `, ${r.pages} page${r.pages === 1 ? "" : "s"}` : ""})`, ...(a.type === "slides" && x.format === "png" && !opt.slide ? ["Only the first slide: slide takes another, format zip takes them all."] : []), ...x.aside, ...more, ...(r.left.length ? ["What did not come along as it is:", ...leftLines(r.left).map((l) => `- ${l}`)] : [])].join("\n");
      },
      async import_file({ path: from, title, name, content, base64, ...more }) {
        const file = { path: from, name, content, base64 };
        sentFile(file, { hosted, ToolError });      // what is missing or can't be, said first
        const of = String((content != null || base64 != null ? name : from) || "").trim();
        const ext = /\.([a-z0-9]+)$/i.exec(of)?.[1].toLowerCase(), tool = /^(xlsx|csv|tsv|txt)$/.test(ext) ? "import_sheet" : /^(pptx|ppsx|potx|pptm|ppsm|potm)$/.test(ext) ? "import_deck" : /^(md|markdown)$/.test(ext) ? "import_doc" : ext === "zip" ? "import_design" : null;
        if (!tool) throw new ToolError(otherTool(of, "") || `import_file takes .pptx, .md, .xlsx, .csv, .tsv and .zip, not ${path.basename(of)}; a picture, font, sound or video goes into an artifact with write_file${hosted ? " (content, base64)" : " {from}"}`);
        const odd = tool === "import_sheet" ? null : Object.keys(more).find((k) => more[k] != null);
        if (odd) throw new ToolError(`${odd} goes with an Excel, CSV or TSV file`);
        return this[tool]({ ...file, title, ...more });
      },
      import_design: (args) => bring(args, "the .zip file", "import_design"),
      import_deck: (args) => bring(args, "the PowerPoint file", "import_deck"),
      async import_sheet({ path: from, name, content, base64, ...args }) {
        const sent = sentFile({ path: from, name, content, base64 }, { hosted, ToolError });
        const r = await importSheet({ ...args, path: from, sent, call: (method, p, body, type) => client.call(method, p, body, type ? { type } : undefined), name: agent() || "Agent", Err: ToolError });
        sheetMade(r.id, r);
        return sheetImported(r, link(r.url));
      },
      import_doc: (args) => bring(args, "the Markdown file", "import_doc"),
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
