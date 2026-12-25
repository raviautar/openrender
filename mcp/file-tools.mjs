// OpenRender MCP tools for files: a render exported to a file on this computer, a design brought in from a .zip, a deck from PowerPoint and a
// sheet from Excel or a CSV (mcp/sheet-file.mjs).
// Used by mcp/tools.mjs; the CLI's export and import commands use the same parts (bin/openrender.mjs).
//
// On the hosted site there is no disk to write to: export_artifact gives a link the person opens, and the import tools
// say where to import.

import { userOn } from "./user-on.mjs";
import { selectedNow } from "./selected.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { IMPORT_SHEET, SENT, otherTool, importSheet, isSheetText, sheetImported } from "./sheet-file.mjs";
import { sentFile, localFile, gaveOut } from "./local-file.mjs";
import { uploadAddress, takeUpload } from "./upload.mjs";
import { normalize } from "../viewer/canvas-ops.js";
import { boardIn, pageIn, pick } from "./parts.mjs";
import { timeArg } from "./motion-tools.mjs";
import { kindWords } from "./kinds.mjs";
import { oldFigures } from "./old-figures.mjs";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

const FORMATS = {
  design: ["html", "source", "pptx", "pdf", "png"], slides: ["pdf", "pptx", "png", "zip", "html"], whiteboard: ["png", "svg", "pdf"],
  doc: ["docx", "pdf", "html", "md", "txt"], sheet: ["xlsx", "csv", "tsv", "pdf"], "design-system": ["zip", "css"],
  data: ["html", "pdf", "csv", "png"], code: ["file", "svg", "png", "docx", "pdf", "html", "stl", "3mf", "step"],
  motion: ["html", "mp4", "mov", "gif", "zip", "png", "srt", "vtt", "json"],
};
// Which options a type's export has, and for which formats (null: all). Another one is refused, not dropped.
const OPTIONS = {
  design: { board: ["html", "pptx", "png", "pdf"], page: ["html", "pptx", "png"], boards: ["png"], fonts: ["pptx"] },
  slides: { slide: ["png"], fonts: ["pptx"] }, whiteboard: { page: ["png", "svg"] }, doc: { tab: null }, data: { source: ["csv"] }, sheet: { sheet: ["csv", "tsv", "pdf"], view: ["csv", "tsv", "pdf"] }, motion: { time: ["png"] },
};
const ASKED = ["board", "boards", "page", "slide", "tab", "fonts", "source", "sheet", "view", "time"];
// These were always taken, and left aside where they do nothing: that is said with the file, not refused.
const LENIENT = new Set(["board", "page", "slide", "fonts"]);

export const FILE_TOOLS = [
  {
    name: "look_at",
    description: "See an artifact or a local page (url) as the user does before calling it done; on boards and slides also cut-off or overlapping words, dead links.",
    inputSchema: obj({
      id: { type: "string" }, url: { type: "string" }, board: str("Else the whole page."),
      slide: str("Else the first; \"all\": every slide, what is wrong on each."), page: { type: "string" }, sheet: { type: "string" },
      tweaks: { type: "object", description: "With board: at other values." },
      part: { description: "Of a big one, from 1." }, width: { description: "1280; a phone 390." },
      params: { type: "object" },
      draft: { type: "string" },
      times: { type: "array", items: {}, description: "Animation frames, in seconds; 12 at most." },
      dark: { type: "boolean" },
      steps: { type: "array", description: "First: {click}, {type, into}, {press}, {wait}" },
    }, []),
  },
  {
    name: "export_artifact",
    description: "Save as a file, get its path; say what didn't come along. Formats (default first): design html|source|pptx|pdf|png, slides pdf|pptx|png|zip|html, whiteboard png|svg|pdf, doc docx|pdf|html|md|txt, sheet xlsx|csv|tsv|pdf, design system zip|css, dashboard html|pdf|csv|png, code file|svg|png|stl|3mf|step, animation html|mp4|mov|gif|zip|png|srt|vtt.",
    inputSchema: obj({
      id: { type: "string" },
      format: { type: "string" },
      board: { type: "string" }, boards: { type: "array", items: { type: "string" }, description: "PNGs in a .zip." }, tab: { type: "string" }, page: { type: "string" }, slide: { type: "string" }, time: str("Seconds."),
      fonts: { type: "string", enum: ["current", "basic", "pictures"], description: "pptx." },
      source: str("csv: the dataset."), sheet: { type: "string" }, view: { type: "string" },
      path: str("A folder, or a file name (a new folder ends in /); else Downloads. Nothing is written over."),
    }, ["id"]),
    reads: { format: { type: "string", enum: [...new Set(Object.values(FORMATS).flat())] } },
  },
  {
    name: "import_file",
    description: "Bring a file in: .pptx a deck, .md, .txt, .docx a doc, .xlsx, .csv, .tsv a sheet (with id: new tabs in it), .zip a design, Figma tokens .json a design system, .html, .jsx code; a file sent from here goes back onto its render. Give its path, or the file itself as content or base64 with name. Tell the user what didn't come in.",
    inputSchema: obj({ path: { type: "string" }, ...SENT, title: { type: "string" }, id: str("A sheet's."), sheet: str("CSV: an empty tab."), text: { type: "boolean", description: "CSV: 7.50 and =1+2 as text." } }),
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
    description: "Make a doc from a Markdown (.md) or Word (.docx) file on this computer, a Word file's pictures and comments too. Tell the user what didn't come along.",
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
  if (!has.includes(format)) throw new Error(`${kindWords(a.type)} exports as ${has.join(", ")}, not ${format}`);
  const q = new URLSearchParams();
  if (format !== "png" || ["slides", "data", "code"].includes(a.type)) q.set("format", format);
  if (a.type === "design" && (format === "source" ? board || page : format === "pdf" && page)) throw new Error(format === "pdf" ? "pdf is the whole design, or one board as a page its own size (board); html, pptx and png take a page" : "source is always the whole design; html, pptx and png take a board or a page");
  for (const k of ASKED.filter((x) => opt[x] != null && opt[x] !== "")) {
    const takes = OPTIONS[a.type] || {}, name = { data: "dashboard", code: "code render" }[a.type] || a.type;
    const why = !Object.hasOwn(takes, k) ? `${k} does nothing for a ${name}${Object.keys(takes).length ? `, which takes ${Object.keys(takes).join(", ")}` : ""}`
      : k === "sheet" && format === "xlsx" ? "xlsx always has every tab; csv, tsv and pdf take one, with sheet"
      : takes[k] && !takes[k].includes(format) ? `${k} goes with ${takes[k].join(", ")}, not ${format}` : null;
    if (!why) { if (k !== "boards") q.set(k, opt[k]); } else if (LENIENT.has(k)) aside.push(`${why}: it was left aside.`); else throw new Error(why);
  }
  if (boards && (board || page)) throw new Error("boards goes without board and page");
  if (a.type === "motion" && format === "png") return { url: `/api/artifacts/${enc(a.id)}/look?${new URLSearchParams({ format, width: 1600, ...(opt.time == null || opt.time === "" ? {} : { times: timeArg(opt.time, Error) }) })}`, format, aside, still: true };
  for (const b of boards || []) q.append("boards", b);
  const sub = a.type === "code" && /^(docx|pdf|html)$/.test(format) ? "doc/" : { doc: "doc/", sheet: "sheet/", "design-system": "ds/", motion: "motion/" }[a.type] || "";
  return { url: `/api/artifacts/${enc(a.id)}/${sub}export?${q}`, format, aside };
}

const NO_BROWSER = new Set(["source", "md", "txt", "docx", "xlsx", "csv", "tsv", "css"]);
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
    try { fs.writeFileSync(at, buf, { flag: "wx" }); return at; } catch (e) { if (e.code !== "EEXIST" || n > 500) throw new Error(e.code === "ENOENT" ? `there is no folder ${dir}: give path as "${dir}/" and it is made, or name one that is there` : `cannot write ${at}: ${e.code || e.message}`); }
  }
}

export function makeFileTools({ client, link, agent, platform, ToolError, sheetMade = () => {}, seen = null }) {
  const hosted = platform === "hosted";
  // args: {path} or the file itself ({content | base64, name}, sentFile).
  async function bring({ path: from, title, [TAKEN]: up, ...file }, what, tool) {
    const sent = up ? { buf: up.buf, file: up.file } : sentFile({ path: from, ...file }, { hosted, ToolError });
    if (!sent && !from) throw new ToolError(`path is needed: ${what}`);
    const no = otherTool(sent ? sent.file : from, tool);
    if (no) throw new ToolError(no);
    if (sent && !{ import_design: /\.zip$/i, import_deck: /\.(pptx|ppsx|potx|pptm|ppsm|potm)$/i, import_doc: /\.(md|markdown|docx|txt)$/i, import_tokens: /\.(json|tokens)$/i, import_code: CODE }[tool].test(sent.file)) throw new ToolError(`${tool} takes ${what.replace(/^the /, "a ")}, not ${sent.file}`);
    let buf = sent?.buf;
    if (!sent) try { buf = fs.readFileSync(path.resolve(String(from).replace(/^~(?=$|\/)/, os.homedir()))); } catch (e) { throw new ToolError(e.code === "ENOENT" ? `there is no file ${from}` : `cannot read ${from}: ${e.code || e.message}`); }
    const r = await client.call("POST", importUrl(title, sent ? sent.file : from, agent() || "Agent"), buf, { type: "application/zip" });
    // A design system it made is this agent's own: it writes on without reading each file first. (A call to the site
    // remembers nothing, so the answer has what the next write needs.)
    if (r.type === "design-system") for (const [p, h] of Object.entries(r.hashes || {})) seen?.wrote(r.id, `project/${p}`, h);
    return imported(r, link(r.url)) + (hosted && r.type === "design-system" ? `\nbases, to write them again: ${JSON.stringify(r.hashes || {})}` : "");
  }
  // The parts an export names, by the names the other tools know them by; and what a picture leaves out.
  async function named(a, opt) {
    const fail = (m) => { throw new ToolError(m); }, at = `/api/artifacts/${enc(a.id)}`, more = [];
    if (a.type === "doc" && opt.tab) opt.tab = pick(opt.tab, (await client.call("GET", `${at}/doc`)).tabs, "tab", fail, (t) => [t.id, t.title]).id;
    if (a.type !== "design" && a.type !== "whiteboard") return more;
    const picture = a.type === "whiteboard" ? String(opt.format).toLowerCase() !== "pdf" : String(opt.format).toLowerCase() === "png";
    if (!opt.board && !opt.boards && !opt.page && !picture) return more;
    const c = a.type === "design" ? normalize(JSON.parse((await client.call("GET", `${at}/files/${(a.index || "project/canvas.json").split("/").map(enc).join("/")}`, null, { raw: true })).toString("utf8"))) : (await client.call("GET", `${at}/board`)).board;
    if (a.type === "design" && opt.board) opt.board = boardIn(c, opt.board, fail);
    if (a.type === "design" && opt.boards) { if (!opt.boards.length) fail("boards lists the boards to save"); opt.boards = [...new Set(opt.boards.map((b) => boardIn(c, b, fail)))]; }
    if (opt.page) opt.page = pageIn(c.pages, opt.page, fail);
    else if (picture && !opt.board && !opt.boards && c.pages.length > 1) more.push(`Only one page of ${c.pages.length}: page takes another.`);
    return more;
  }
  // A look's answer, for the agent: the picture, then what it is and what to put right.
  function picture(r) {
    const text = [`${r.what[0].toUpperCase()}${r.what.slice(1)}${r.parts > 1 ? `, part ${r.part} of ${r.parts}` : ""}, ${r.w} × ${r.h}`, ...(r.aside ? [r.aside] : []), ...(r.notes.length ? [r.what.startsWith("the sheet") ? "Worth knowing:" : "To put right:", ...r.notes.map((n) => `- ${n}`)] : [])].join("\n");
    gaveOut(r.image);
    return { content: [{ type: "image", data: r.image, mimeType: r.type }, { type: "text", text }], text };
  }
  return {
    handlers: {
      async look_at({ id, url, board, slide, page, sheet, part, width, dark, tweaks, params, times, draft, steps }) {
        if (url != null) {
          if (hosted) throw new ToolError("url works with OpenRender on your own computer, not on the hosted site");
          if (id) throw new ToolError("id or url, not both");
          const q = new URLSearchParams(Object.entries({ url, part, width, steps: steps == null ? null : typeof steps === "string" ? steps : JSON.stringify(steps) }).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)]));
          return picture(await client.call("GET", `/api/look?${q}`));
        }
        if (!id) throw new ToolError("id is needed, or url: a page on this computer");
        if (times?.length) {
          const { type } = await client.call("GET", `/api/artifacts/${enc(id)}`);
          if (type !== "motion") throw new ToolError(`times go with an animation; ${id} is ${kindWords(type)}`);
          if (times.length > 12) throw new ToolError("at most 12 times in one picture");
          times = times.map((t) => timeArg(t, ToolError)).join(",");
        } else times = null;
        const q = new URLSearchParams(Object.entries({ board, slide, page, sheet, part, width, times, theme: dark ? "dark" : null, tweaks: tweaks ? JSON.stringify(tweaks) : null, params: params ? JSON.stringify(params) : null, draft, steps: steps == null ? null : typeof steps === "string" ? steps : JSON.stringify(steps) }).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)]));
        const r = await client.call("GET", `/api/artifacts/${enc(id)}/look?${q}`), on = [await userOn(client, id), (await selectedNow(client, id)).selected].filter(Boolean).join("\n");
        return picture(on ? { ...r, aside: [r.aside, on].filter(Boolean).join("\n") } : r);
      },
      async export_artifact({ id, path: to, ...opt }) {
        if (!id) throw new ToolError("id is needed");
        const a = await client.call("GET", `/api/artifacts/${enc(id)}`);
        let x;
        try { exportUrl(a, opt); } catch (e) { throw new ToolError(e.message); }
        const more = [...(await named(a, opt)), ...(await oldFigures(client.call, a))];     // figures a sheet has changed since: told, never asked
        try { x = exportUrl(a, opt); } catch (e) { throw new ToolError(e.message); }
        const first = a.type === "slides" && x.format === "png" && !opt.slide ? ["Only the first slide: slide takes another, format zip takes them all."] : [];
        const lost = (left) => (left.length ? ["What did not come along as it is:", ...leftLines(left).map((l) => `- ${l}`)] : []);
        // On the hosted site the user downloads it. One that needs no browser is made here once all the same: what can't be
        // exported is said to the agent then, not to the user behind the link, and so is what doesn't come along.
        if (hosted) {
          const left = NO_BROWSER.has(x.format) ? (await getExport(client.call, a, x)).left : [];
          return [`Give the user this link; it downloads "${a.title}" as ${x.format} (they must be signed in):`, link(x.url), ...first, ...x.aside, ...more, ...lost(left)].join("\n");
        }
        const r = await getExport(client.call, a, x, { ms: 600000 });
        let at;
        try { at = saveAs(r.body, r.name, to); } catch (e) { throw new ToolError(e.message); }
        const asName = to && !/[\/\\]$/.test(to) && !path.extname(String(to)) && path.dirname(at) !== path.resolve(String(to).replace(/^~(?=$|\/)/, os.homedir()));
        return [`Saved "${a.title}" as ${at} (${Math.max(1, Math.round(r.body.length / 1024))} KB${r.pages ? `, ${r.pages} page${r.pages === 1 ? "" : "s"}` : ""})`, ...(asName ? [`"${path.basename(String(to))}" was taken as the file's name; a path ending in / is made as a folder.`] : []), ...first, ...x.aside, ...more, ...lost(r.left)].join("\n");
      },
      async import_file({ path: from, title, name, content, base64, upload, ...more }) {
        // The hosted site: a file too big to type into the call is sent to an address it gives (mcp/upload.mjs).
        if (hosted && upload != null) {
          if (from != null || content != null || base64 != null) throw new ToolError("upload goes alone: the file is what was sent to it");
          const up = await takeUpload(client, upload, ToolError), tool = importerOf(up.file, up.buf, more);
          if (!tool) throw new ToolError(`${up.file} goes into an artifact with write_file (id, path, upload), not import_file`);
          const r = await this[tool]({ title, ...more, [TAKEN]: up });
          await up.used();
          return r;
        }
        if (hosted && content == null && base64 == null && (from || name)) {
          const of = String(from || name).split(/[\\/]/).pop(), same = [title != null && "title", ...Object.keys(more).filter((k) => more[k] != null)].filter(Boolean);
          if (MEDIA.test(of)) return uploadAddress(client, link, from || name, `write_file with id, path: "assets/${of}" and`);
          if (CODE.test(of)) throw new ToolError(`A web page, component or diagram file comes in only in OpenRender on the user's own computer. Read ${of} and make a design or a dashboard from it here.`);
          if (!importerOf(of)) throw new ToolError(otherTool(of, "") || `import_file takes .pptx, .md, .txt, .docx, .xlsx, .csv, .tsv, .zip, .html, .jsx and a Figma tokens .json, not ${of}`);
          return uploadAddress(client, link, from || name, `import_file with${same.length ? ` the same ${same.join(", ")} and` : ""}`);
        }
        const file = { path: from, name, content, base64 };
        const sent = sentFile(file, { hosted, ToolError });      // what is missing or can't be, said first
        const of = String((content != null || base64 != null ? name : from) || "").trim();
        // a plain text file is a doc or a sheet by what is in it: read here, once
        const txt = !/\.txt$/i.test(of) ? null : sent || { buf: localFile(from, { kind: "sheet", arg: "path", ToolError }), file: path.basename(of) };
        const tool = importerOf(of, txt?.buf, more);
        if (!tool) throw new ToolError(otherTool(of, "") || `import_file takes .pptx, .md, .txt, .docx, .xlsx, .csv, .tsv, .zip, .html, .jsx and a Figma tokens .json, not ${path.basename(of)}; a picture, font, sound or video goes into an artifact with write_file${hosted ? " (content, base64)" : " {from}"}`);
        const odd = tool === "import_sheet" ? null : Object.keys(more).find((k) => more[k] != null);
        if (odd) throw new ToolError(`${odd} goes with an Excel, CSV or TSV file: a ${path.extname(of)} always makes a new ${{ import_deck: "deck", import_doc: "doc", import_design: "design", import_tokens: "design system", import_code: "code render" }[tool]}, so leave ${odd} out`);
        return this[tool]({ ...(txt ? { [TAKEN]: txt } : file), title, ...more });
      },
      import_design: (args) => bring(args, "the .zip file", "import_design"),
      import_deck: (args) => bring(args, "the PowerPoint file", "import_deck"),
      async import_sheet({ path: from, name, content, base64, [TAKEN]: up, ...args }) {
        const sent = up ? { buf: up.buf, file: up.file } : sentFile({ path: from, name, content, base64 }, { hosted, ToolError });
        const r = await importSheet({ ...args, path: from, sent, call: (method, p, body, type) => client.call(method, p, body, type ? { type } : undefined), name: agent() || "Agent", Err: ToolError });
        sheetMade(r.id, r);
        return sheetImported(r, link(r.url));
      },
      import_doc: (args) => bring(args, "the Markdown, Word or plain text file", "import_doc"),
      import_tokens: (args) => bring(args, "the tokens file", "import_tokens"),
      import_code: (args) => bring(args, "the web page, component or diagram file", "import_code"),
    },
  };
}
// Which import takes a file, by its ending; a plain text file by what is in it too (buf) and what was asked with it.
const importerOf = (of, buf = null, more = {}) => { const ext = /\.([a-z0-9]+)$/i.exec(String(of))?.[1].toLowerCase(); return /^(xlsx|csv|tsv)$/.test(ext) ? "import_sheet" : ext === "txt" ? (buf && isSheetText(buf, more) ? "import_sheet" : "import_doc") : /^(pptx|ppsx|potx|pptm|ppsm|potm)$/.test(ext) ? "import_deck" : /^(md|markdown|docx)$/.test(ext) ? "import_doc" : /^(json|tokens)$/.test(ext) ? "import_tokens" : ext === "zip" ? "import_design" : CODE.test(String(of)) ? "import_code" : null; };
const CODE = /\.(html?|jsx|tsx|mermaid|mmd)$/i;       // a code render: in the local app only
const MEDIA = /\.(png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|ttc|mp3|wav|ogg|m4a|mp4|webm|mov|pdf)$/i;
const TAKEN = Symbol("sent to the site's address");     // what import_file took from it, for the import it goes to
export const importUrl = (title, from, name) => `/api/artifacts/import?${new URLSearchParams({ ...(title ? { title } : {}), file: path.basename(String(from)), as: "agent", name })}`;
const n = (k, what) => `${k} ${k === 1 ? what : `${what.replace(/([^aeiou])y$/, "$1ie")}s`}`;
// What an import made, for an agent: a deck says how its slides differ from the file, and where.
const q = (s) => `"${String(s).slice(0, 80)}"`;
export const imported = (r, url) => (r.back && r.type === "slides"
  ? [`It came back onto the deck "${r.title}" (${r.id}), the one it was sent from. ${r.edits ? `${r.by.join(", ") || "Its writer"} changed words on ${n(r.slides, "slide")}, waiting there for the user to take or leave: ${r.list.map((x) => `slide ${x.slide}: ${x.edits.map((e) => (e.was && e.now ? `${q(e.was)} -> ${q(e.now)}` : e.now ? `added ${q(e.now)}` : `took out ${q(e.was)}`)).join(", ")}`).join("; ")}.` : "No words changed in it."}${r.comments ? ` ${n(r.comments, "new comment")} on their slides.` : ""} Nothing on the slides changed: take them in yourself (edit_file) only if the user asks.`, url, ...r.notes.map((s) => `Tell the user: ${s}`)]
  : r.back
  ? [r.already ? `It came back onto "${r.title}" (${r.id}) before: its tracked changes and comments wait there already, nothing was made again.` : `It came back onto "${r.title}" (${r.id}), the doc it was sent from: ${[r.suggestions ? `${n(r.suggestions, r.untracked ? "change" : "tracked change")} as suggestions by ${r.by.join(", ") || "its writer"}${r.untracked ? ` (${r.untracked} of them made in Word without tracking)` : ""}${r.unsure ? `, ${r.unsure} of them where the words changed here since it went out: the user looks at those first, Accept all leaves them` : ""}` : "", r.comments ? n(r.comments, "new comment") : "", r.replies ? `${n(r.replies, "reply")} under the doc's own comments` : "", r.resolved ? `${n(r.resolved, "comment")} marked resolved in Word (said under it; still open here)` : ""].filter(Boolean).join(", ") || "nothing to take"}.${r.notes?.length ? ` ${r.notes.join(" ")}` : ""} The doc's words are as they were. Suggestions wait for the user's Accept or Reject on the page: you can't accept them, and typing them in yourself leaves them open, so tell the user, even when they asked you to put them in.`, url]
  : r.type === "doc"
  ? [`Made the doc "${r.title}" (${r.id}): ${n(r.words, "word")}${r.comments ? `, ${n(r.comments, "comment")} (list_comments shows them)` : ""}`, url, ...r.skipped.map((s) => `Tell the user: ${s}`)]
  : r.type === "slides"
  ? [`Made the deck "${r.title}" (${r.id}): ${n(r.slides, "slide")}`, url, ...(r.skipped.length ? ["What differs from the file (a marked place on the slide where something is missing). Tell the user:", ...r.skipped.map((s) => `- ${s}`)] : ["Everything in the file came in."])]
  : r.type === "design-system"
  ? [`Made the design system "${r.title}" (${r.id}): ${[["colour", r.found.colors], ["text style", r.found.type], ["spacing step", r.found.spacing], ["corner size", r.found.radius], ["shadow", r.found.shadow]].filter(([, k]) => k).map(([w, k]) => n(k, w)).join(", ") || "its fonts"}`, url, ...r.skipped.map((s) => `- ${s}`),
    "Its values are in tokens.json as the file has them, references, sums and changed colours worked out. Next, with write_design_system: README.md in the user's words, the components (components/bundle.css and a preview each) and the cover. No fonts came along: ask the user for their files."]
  : r.type === "code"
  ? [`Made the ${{ html: "web page", react: "React component", mermaid: "diagram" }[r.kind] || "code render"} "${r.title}" (${r.id}) from the file as it stands; look_at shows it, edit_code changes it`, url, ...r.skipped.map((s) => `Tell the user: ${s}`)]
  : [`Made the design "${r.title}" (${r.id}): ${n(r.boards, "artboard")} on ${n(r.pages, "page")}`, url, ...(r.skipped.length ? ["Left out:", ...r.skipped.map((s) => `- ${s}`)] : [])])
  .concat(r.type === "slides" ? [] : (r.notes || []).map((s) => `Good to know: ${s}`)).join("\n");
