// OpenRender MCP tools: what an agent can do, as tool definitions and their handlers. Every handler
// talks to the server's HTTP API, so each write goes through the same store as the browser and the CLI,
// and every open page updates live. No dependencies.
//
// makeTools({client, link, agent}) -> {list: [tool definitions], run(name, args) -> MCP content, call(name, args) -> its text}
//   client.call(method, path, body?, {raw?, type?, file?})   the HTTP API (see lib/http.mjs); file: {body, name, left}
//   link(path)                                        a link people can open, e.g. link("/a/<id>")
//   agent()                                           the name replies are signed with (the MCP client's name)

import crypto from "node:crypto";
import { isUtf8 } from "node:buffer";
import { spawn } from "node:child_process";
import { BOARD_TOOLS, makeBoardTools } from "./board-tools.mjs";
import { DOC_TOOLS, makeDocTools } from "./doc-tools.mjs";
import { CHANGE_TOOLS, makeChangeTools } from "./change-tools.mjs";
import { SLIDE_TOOLS, makeSlideTools } from "./slide-tools.mjs";
import { TURN_TOOLS, makeTurnTools } from "./turn-tools.mjs";
import { SHEET_TOOLS, makeSheetTools } from "./sheet-tools.mjs";
import { DASH_TOOLS, makeDashTools } from "./dash-tools.mjs";
import { DS_TOOLS, makeDsTools } from "./ds-tools.mjs";
import { RUNTIME_TOOLS, makeRuntimeTools } from "./runtime-tools.mjs";
import { CODE_TOOLS, makeCodeTools, linesIn } from "./code-tools.mjs";
import { MOTION_TOOLS, makeMotionTools, motionFile, motionBrief, timesToSee, warned } from "./motion-tools.mjs";
import { kindOf } from "../viewer/code-kinds.js";
import { languageOf } from "../viewer/code-langs.js";
import { HOME_TOOLS, makeHomeTools } from "./home-tools.mjs";
import { makeSeen, baseArg, MEANT, isStale, staleText, unreadText } from "./seen.mjs";
import { readArgs, nearest } from "./args.mjs";
import { say } from "./say.mjs";
import { localFile } from "./local-file.mjs";
import { contentHash } from "../lib/base.mjs";
import { BLANK_BOARD, normalize } from "../viewer/canvas-ops.js";
import { FILE_TOOLS, makeFileTools } from "./file-tools.mjs";

export class ToolError extends Error {}

const enc = encodeURIComponent;
// How many versions the artifact keeps (list_versions lists them).
async function versionCount(client, aid) { try { return (await client.call("GET", `/api/artifacts/${enc(aid)}/versions`)).length; } catch { return 0; } }
const encPath = (p) => String(p).split("/").map(enc).join("/");
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const shortId = (n = 10) => [...crypto.randomBytes(n)].map((b) => B58[b % 58]).join("");

export const STICKY_FILLS = ["yellow", "gray", "red", "orange", "green", "teal", "blue", "purple", "pink"];
export const NOTE_KINDS = ["sticky", "title", "arrow", "line", "rect", "oval", "pen", "image"];
const TYPES = ["design", "whiteboard", "doc", "slides", "sheet", "data", "design-system", "code", "motion"];
const BOARD_GAP = 80;                         // between boards in a row
const MOTION_PATH = /^(\.?\/)*project\/+motion\.json$/i;
const BOARD_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;

// ---------- schemas

const id = { type: "string" };
const num = (description) => ({ type: "number", description });
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

const px = { type: "number" };
const boardFields = {
  html: str("The screen's markup (wrapped for you, its styles in <helmet><style>...</style></helmet>), or a whole board file (<!doctype html>, <script src=\"./support.js\">, <x-dc>)."),
  x: px, y: px,
  w: num("390 for a phone, 1280 to 1440 for a web page."), h: num("844 for a phone, 800 to 900 for a web page's first screen."),
  title: str("The name above the board."),
  page: str("A page id; the first when left out."),
  interactive: { type: "boolean", description: "It links to other boards, so Play can walk it." },
  radius: num("Corner radius."),
};

const noteFields = {
  page: str("A page id; the first when left out."),
  x: num("Left edge, or where an arrow or line starts."), y: px,
  text: str("sticky, title; rect, oval: a label in the middle. In a sticky, lines starting with \"• \" are bullets."),
  w: num("sticky (240), rect, oval, image."), h: num("rect, oval, image."),
  src: str("image: assets/<name>, put there with write_file."), alt: str("image: what it shows."),
  size: num("Text size: sticky 16, title 75, label 20."), maxW: num("title: where it wraps."),
  fill: str(`sticky: ${STICKY_FILLS.join(", ")}. rect, oval: those or a CSS colour.`),
  x2: num("arrow, line: the end; an arrow's head is here."), y2: px,
  from: str("arrow, line: what the start sticks to and follows: \"n:<note id>\" or \"b:<board file>\"."), to: str("The same for the end."),
  d: str("pen: an SVG path from (x, y)."),
  color: str("pen: the stroke's colour. rect, oval: the border's."), width: num("Stroke width."),
};

export const TOOLS = [
  {
    name: "list_artifacts",
    description: "The artifacts, the latest changed first: id, type (and a code render's kind), title, last change, folder, whether archived or read-only, link. madeIn is the same for what one agent session made. To find one by what it says: search_artifacts.",
    inputSchema: obj({
      type: str("design, whiteboard, doc, slides, sheet, data (a dashboard), design-system, code or motion (an animation)."),
      folder: str("A folder's id or name."),
      limit: px,
    }),
  },
  {
    name: "create_artifact",
    description: "Make an artifact and get its id and link. Give the user the link right away: they watch it fill. Types: design (artboards on a canvas: screens, web pages), whiteboard, doc (Markdown in tabs), slides (one HTML file each), sheet (cells and formulas), dashboard (numbers, charts and tables over datasets), design-system (a brand's tokens, components and assets, which others can use), code (a web page, React component, SVG, Mermaid diagram or code file; create_code makes and writes it in one call), motion (a short animation made of scenes).",
    inputSchema: obj({
      type: { type: "string", enum: ["design", "whiteboard", "doc", "slides", "sheet", "dashboard", "data", "design-system", "code", "html", "react", "svg", "mermaid", "motion"], description: "data is dashboard; html, react, svg and mermaid are code of that kind." },
      title: { type: "string" },
      kind: { type: "string", enum: ["html", "react", "svg", "mermaid", "code"], description: "code: its kind." },
      language: str("code: a code file's language (python, .py)."),
      motion: { type: "object", description: "motion: the file to start with, as in write_motion." },
      design_system: { type: ["string", "null"], description: "design, slides, motion: the design system to use. The user's default when left out; null for none." },
    }, ["type"]),
  },
  {
    name: "get_artifact",
    description: "One artifact's type, title, times, files, and how many pages, boards, notes or items it has.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "rename_artifact",
    description: "Give an artifact a new title.",
    inputSchema: obj({ id, title: { type: "string" } }, ["id", "title"]),
  },
  {
    name: "duplicate_artifact",
    description: "Copy an artifact. The copy can always be edited, also of a read-only one.",
    inputSchema: obj({ id, title: { type: "string" } }, ["id"]),
  },
  {
    name: "delete_artifact",
    description: "Move an artifact to the trash. Only when the user asks, or for one you made yourself and don't need.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "open_url",
    description: "The link to an artifact, or to one page or board of it.",
    inputSchema: obj({
      id, page: { type: "string" }, board: { type: "string" },
      play: { type: "boolean", description: "With board: the link plays it as a prototype, full size." },
      open: { type: "boolean", description: "Also open it in the user's browser (macOS)." },
    }, ["id"]),
  },
  {
    name: "list_files",
    description: "An artifact's files with their sizes.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "read_file",
    description: "Read one file of an artifact, with its base. A design: project/canvas.json and project/<name>.dc.html for each board; pictures in assets/. Read before you write: the user may have changed it.",
    inputSchema: obj({ id, path: { type: "string" } }, ["id", "path"]),
  },
  {
    name: "write_file",
    description: "Write a whole file of an artifact, new or over the old one (read it first: the write is refused when it changed since). To change part of one: edit_file. Boards, notes and comments have their own tools.",
    inputSchema: obj({
      id, path: str("E.g. assets/logo.png."),
      content: { type: "string" },
      encoding: { type: "string", enum: ["utf8", "base64"], description: "base64 for pictures and other binary files." },
      from: str("Instead of content: a picture, font, sound or video on this computer, by its path."),
      base: baseArg("the file", "read_file"),
    }, ["id", "path"]),
  },
  {
    name: "edit_file",
    description: "Change parts of a text file by find and replace, on the file as it is now, so the user's edits elsewhere in it stay. All or none. For a board (project/Home.dc.html), a slide (project/<file> from get_deck), a deck's project/theme.css, a dashboard's project/files/index.html, a design system's project/README.md.",
    inputSchema: obj({
      id, path: { type: "string" },
      edits: { type: "array", items: obj({ find: str("Exact text from the file, there once unless all."), replace: { type: "string" }, all: { type: "boolean", description: "Every place it is." } }, ["find", "replace"]) },
    }, ["id", "path", "edits"]),
  },
  {
    name: "get_canvas",
    description: "A design's canvas: pages, boards (file name -> place, size, title, page), notes, and how many versions it keeps. Read it before changing a design.",
    inputSchema: obj({ id, page: str("Only what is on this page.") }, ["id"]),
  },
  {
    name: "add_board",
    description: "Add a board (one screen or web page) to a design. Without x and y it goes 80 px right of the page's last one.",
    inputSchema: obj({ id, name: str("Its file name, e.g. Home. Other boards link to it with <a href=\"Home.dc.html\">."), ...boardFields }, ["id", "name", "html", "w", "h"]),
  },
  {
    name: "update_board",
    description: "Change a board: only the fields you give. html replaces the whole file (read it first with read_file; edit_file changes part of one).",
    inputSchema: obj({ id, name: { type: "string" }, ...boardFields, base: baseArg("the board's file", "read_file") }, ["id", "name"]),
  },
  {
    name: "remove_board",
    description: "Remove a board from a design, its file too.",
    inputSchema: obj({ id, name: { type: "string" }, base: str("Only after a refusal because the board changed, when the user still wants it gone: the base read_file prints.") }, ["id", "name"]),
  },
  {
    name: "add_note",
    description: "Add a note to a design's canvas: a sticky, a title (big text above a row of boards), an arrow, a line, a shape, a pen stroke or a picture.",
    inputSchema: obj({ id, kind: { type: "string", enum: NOTE_KINDS }, ...noteFields }, ["id", "kind", "x", "y"]),
  },
  {
    name: "update_note",
    description: "Change a note: only the fields you give, as add_note has them.",
    inputSchema: obj({ id, note: { type: "string" }, ...Object.fromEntries(Object.entries(noteFields).map(([k, { type }]) => [k, { type }])) }, ["id", "note"]),
  },
  {
    name: "remove_note",
    description: "Remove a note from a design's canvas.",
    inputSchema: obj({ id, note: { type: "string" } }, ["id", "note"]),
  },
  {
    name: "add_page",
    description: "Add a page to a design or a whiteboard, after the others.",
    inputSchema: obj({ id, name: { type: "string" }, parent: str("Whiteboards: the page it goes under.") }, ["id", "name"]),
  },
  {
    name: "move_page",
    description: "Move a page of a design or a whiteboard, with its subpages.",
    inputSchema: obj({
      id, page: { type: "string" }, at: num("Its place among its siblings, from 0."),
      parent: { type: ["string", "null"], description: "Whiteboards: the page to put it under; null for the top level." },
    }, ["id", "page"]),
  },
  {
    name: "rename_page",
    description: "Rename a page of a design or a whiteboard.",
    inputSchema: obj({ id, page: { type: "string" }, name: { type: "string" } }, ["id", "page", "name"]),
  },
  {
    name: "remove_page",
    description: "Remove a page from a design or a whiteboard. Only when the user asks, or for one you made yourself.",
    inputSchema: obj({ id, page: { type: "string" }, force: { type: "boolean", description: "Also when there is something on it, which goes too." } }, ["id", "page"]),
  },
  {
    name: "get_tweaks",
    description: "A design's tweaks (set_tweaks), with your values and what the user turned them to.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "set_tweaks",
    description: "Give the user controls over a design (a brand colour, a radius, density, dark mode): this list replaces the old one. Each sets the CSS variable --<id> on every board, used as var(--accent, #2f6bff); a toggle sets 1 or 0, and data-<id>=\"true\" or \"false\" on <html>. The user's values stay.",
    inputSchema: obj({
      id,
      tweaks: {
        type: "array",
        items: obj({
          id: { type: "string" }, label: str("As the user sees it."),
          type: { type: "string", enum: ["color", "number", "select", "toggle", "text"] },
          value: { description: "Where it starts." },
          var: str("Another name for the variable."),
          min: px, max: px, step: px, unit: { type: "string" },
          options: { type: "array", description: "select: texts or {label, value}.", items: {} },
          description: { type: "string" },
        }, ["id", "type", "value"]),
      },
    }, ["id", "tweaks"]),
  },
  ...BOARD_TOOLS,
  ...DOC_TOOLS,
  ...CHANGE_TOOLS,
  ...SLIDE_TOOLS,
  ...TURN_TOOLS,
  ...SHEET_TOOLS,
  ...DASH_TOOLS,
  ...DS_TOOLS,
  ...RUNTIME_TOOLS,
  ...CODE_TOOLS,
  ...MOTION_TOOLS,
  ...HOME_TOOLS,
  ...FILE_TOOLS,
  {
    name: "list_comments",
    description: "Comments the user pinned on artifacts, and chat messages: each with where it sits, its messages, its status (open; answered: your reply was last; resolved) and a link. Read them when the user asks: for each, read where it sits, make the change, then reply_to_comment.",
    inputSchema: obj({ id: str("Only this artifact; every one when left out."), status: { type: "string", enum: ["open", "resolved", "all"], description: "open when left out: not resolved, and chat not answered yet." } }),
  },
  {
    name: "reply_to_comment",
    description: "Answer a comment or a chat message: one or two plain lines on what you changed.",
    inputSchema: obj({ id, thread: { type: "string" }, text: { type: "string" }, resolve: { type: "boolean", description: "Also resolve it, once its change is made." } }, ["id", "thread", "text"]),
  },
  {
    name: "resolve_comment",
    description: "Resolve a comment once its change is made.",
    inputSchema: obj({ id, thread: { type: "string" } }, ["id", "thread"]),
  },
];

// ---------- the handlers

// A path that climbs out ("..", "//") would reach another artifact once the address is worked out.
function checkedClient(client) {
  return { ...client, call(method, p, ...rest) {
    const at = p.split(/[?#]/)[0];
    if (new URL(p, "http://x").pathname !== at) throw new ToolError(`bad id or path in ${at.replace(/^\/api\/artifacts\//, "")}: no "." or ".." parts`);
    return client.call(method, p, ...rest);
  } };
}

export function makeTools({ client, link, agent = () => "Agent", platform = process.platform, opener = defaultOpener }) {
  client = checkedClient(client);
  const seen = makeSeen();
  const artifactLink = (aid, hash = "") => link(`/a/${enc(aid)}`) + hash;
  const pretty = say;

  async function getArtifact(aid) {
    need(aid, "id");
    return client.call("GET", `/api/artifacts/${enc(aid)}`);
  }

  async function readText(aid, p) {
    return (await client.call("GET", `/api/artifacts/${enc(aid)}/files/${encPath(p)}`, null, { raw: true })).toString("utf8");
  }

  async function writeBytes(aid, p, body, base) {
    const q = new URLSearchParams({ as: "agent", name: agent() || "Agent", base });
    return client.call("PUT", `/api/artifacts/${enc(aid)}/files/${encPath(p)}?${q}`, body, { type: "application/octet-stream" });
  }
  // The edits made on text, in order. Text that is there but for its spaces and line breaks is found too.
  // Where a text that isn't there nearly is: the place that starts or ends as it does, as it reads now.
  function nearText(text, find) {
    const most = (has) => { let lo = 0, hi = find.length; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (has(mid)) lo = mid; else hi = mid - 1; } return lo; };
    const head = most((n) => text.includes(find.slice(0, n))), tail = most((n) => text.includes(find.slice(find.length - n)));
    if (Math.max(head, tail) < 8) return "";
    const long = Math.min(240, find.length + 40);
    const at = head >= tail ? text.indexOf(find.slice(0, head)) : Math.max(0, text.indexOf(find.slice(find.length - tail)) + tail - long);
    return text.slice(at, at + long).trim();
  }
  function spotsOf(text, find) {
    const out = [];
    for (let i = text.indexOf(find); i >= 0; i = text.indexOf(find, i + find.length)) out.push([i, i + find.length]);
    return out;
  }
  // The same but for spaces and line breaks, whose number doesn't count: the one place or wording that is there. Spaces
  // at the ends of find count too, or it could be found inside a word; when the file has none there, both go.
  function looseSpots(text, find, replace) {
    const at = [];
    let flat = "";
    for (let i = 0; i < text.length; i++) {
      const gap = /\s/.test(text[i]);
      if (gap && flat.endsWith(" ")) continue;
      flat += gap ? " " : text[i]; at.push(i);
    }
    const end = (k) => (k < at.length ? at[k] : text.length);
    const look = (w) => spotsOf(flat, w).map(([a, b]) => [at[a], end(b)]);
    let want = find.replace(/\s+/g, " "), spots = look(want);
    if (!spots.length && want !== want.trim()) {
      want = want.trim(); replace = replace.trim();
      const word = (c) => c != null && /[\p{L}\p{N}_-]/u.test(c);
      spots = look(want).filter(([a, b]) => !(word(want[0]) && word(text[a - 1])) && !(word(want.at(-1)) && word(text[b])));
    }
    // A run of spaces after the last word stays with what follows.
    if (!/\s$/.test(want)) spots = spots.map(([a, b]) => { while (b > a && /\s/.test(text[b - 1])) b--; return [a, b]; });
    const texts = new Set(spots.map(([a, b]) => text.slice(a, b)));
    return { spots: texts.size > 1 ? [] : spots, replace };
  }
  function replaceIn(text, edits, path, since = "") {
    let places = 0;
    edits.forEach((e, i) => {
      const at = edits.length > 1 ? `edit ${i + 1}: ` : "";
      if (typeof e?.find !== "string" || !e.find.trim()) throw new ToolError(`${at}find is needed: the exact text to replace`);
      if (typeof e.replace !== "string") throw new ToolError(`${at}replace is needed: the new text ("" removes it)`);
      let spots = spotsOf(text, e.find), replace = e.replace;
      if (!spots.length) { const l = looseSpots(text, e.find, replace); spots = l.spots; replace = l.replace; }
      const n = spots.length, said = JSON.stringify(e.find.length > 120 ? e.find.slice(0, 119) + "…" : e.find);
      const near = n ? "" : nearText(text, e.find.trim());
      if (!n) throw new ToolError(`Nothing was changed. ${at}${said} isn't in ${path} as it is now${i ? " (after the edits before it)" : ""}. ${since}${near ? `The nearest there is ${JSON.stringify(near)}.` : "Read it with read_file"} ${near ? "Copy" : "and copy"} the text exactly.`);
      if (n > 1 && !e.all) throw new ToolError(`Nothing was changed. ${at}${said} is in ${path} ${n} times: give more of the text around it, or all: true for every place.`);
      places += n;
      // A file whose lines end in CRLF keeps them.
      if (/\r\n/.test(text) && !/[^\r]\n/.test(text)) replace = replace.replace(/\r?\n/g, "\r\n");
      let out = "", from = 0;
      for (const [a, b] of spots) { out += text.slice(from, a) + replace; from = b; }
      text = out + text.slice(from);
    });
    return { text, places };
  }
  // A file's bytes, or null when there is none.
  async function readBytes(aid, p) {
    try { return await client.call("GET", `/api/artifacts/${enc(aid)}/files/${encPath(p)}`, null, { raw: true }); } catch (e) {
      if (/^no file /.test(e.message)) return null;
      throw e;
    }
  }
  // A page written as a loose file is in the design's folder and nowhere the user sees it.
  async function unshown(aid, path) {
    if (!/\.html?$/i.test(path)) return {};
    const a = await getArtifact(aid);
    if (a.type === "slides") {
      const { deck } = await client.call("GET", `/api/artifacts/${enc(aid)}/deck`);
      return deck.slides.some((x) => `project/${x.file}` === path) ? {} : { note: "Nobody sees this file: it isn't a slide. add_slide {html} makes one." };
    }
    if (a.type !== "design") return {};
    const { c, dir } = await loadCanvas(aid, { write: false });
    return Object.keys(c.boards).some((f) => dir + f === path) ? {} : { note: "The user doesn't see this file: it isn't a board on the canvas. add_board {name, w, h, html} puts a screen or a page there." };
  }
  // A path that isn't there, with the one that was probably meant.
  async function noFile(aid, p) {
    const all = (await client.call("GET", `/api/artifacts/${enc(aid)}/files`).catch(() => [])).map((f) => f.path ?? f), name = String(p).split("/").pop();
    const same = all.filter((f) => f.split("/").pop() === name), near = same.length === 1 ? same[0] : same.length ? null : nearest(p, all);
    return `no file ${p} in ${aid}${same.length > 1 ? `; there are ${same.slice(0, 5).join(", ")}` : near ? `; did you mean ${near}?` : "; list_files shows its files"}`;
  }

  // A design's canvas, for changing: refuses read-only canvases and other types with a plain message.
  async function loadCanvas(aid, { write = true } = {}) {
    const a = await getArtifact(aid);
    if (a.type !== "design") throw new ToolError(`${aid} is a ${a.type}; this tool works on designs`);
    if (write && a.readOnly) throw new ToolError(`${aid} is a pulled canvas and read-only; duplicate_artifact makes an editable copy`);
    const index = a.index || "project/canvas.json";
    let c, raw;
    try { c = JSON.parse(raw = await readText(aid, index)); } catch (e) {
      if (e instanceof ToolError) throw e;
      throw new ToolError(`${index} in ${aid} is not valid JSON: ${e.message}`);
    }
    c = normalize(c);
    const dir = index.includes("/") ? index.slice(0, index.lastIndexOf("/") + 1) : "";
    return { a, c, dir, index, raw };
  }

  // Changes go to the server as canvas ops (viewer/canvas-ops.js): it applies them to the latest canvas.json,
  // so edits the user makes in the browser meanwhile are kept.
  function ops(aid, list) {
    return client.call("POST", `/api/artifacts/${enc(aid)}/canvas/ops`, { ops: list, client: "mcp", as: "agent", name: agent() || "Agent" });
  }

  function pageName(name) {
    need(name, "name");
    const n = String(name).replace(/\s+/g, " ").trim();
    if (!n) throw new ToolError("name must not be empty");
    return n;
  }

  function pageFor(c, page) {
    if (page == null) return c.launch?.page && c.pages.some((p) => p.id === c.launch.page) ? c.launch.page : c.pages[0].id;
    if (!c.pages.some((p) => p.id === page)) {
      throw new ToolError(`no page ${JSON.stringify(page)}; the pages are ${c.pages.map((p) => `${p.id} (${p.name})`).join(", ")}`);
    }
    return page;
  }
  const pageOf = (c, item) => item.page ?? c.pages[0]?.id;

  function boardsOn(c, pageId) {
    const seen = new Set();
    const files = c.order.filter((f) => c.boards[f] && !seen.has(f) && seen.add(f))
      .concat(Object.keys(c.boards).filter((f) => !seen.has(f)));
    return files.filter((f) => pageOf(c, c.boards[f]) === pageId).map((f) => ({ file: f, b: c.boards[f] }));
  }

  // 80 px right of the right-most board on the page, level with the last board added.
  function freeSpot(c, pageId) {
    const on = boardsOn(c, pageId).filter(({ b }) => isNum(b.x) && isNum(b.y) && isNum(b.w));
    if (!on.length) return { x: 0, y: 0 };
    const right = Math.max(...on.map(({ b }) => b.x + b.w));
    return { x: right + BOARD_GAP, y: on[on.length - 1].b.y };
  }

  function boardFile(name) {
    need(name, "name");
    const base = String(name).trim().replace(/\.dc\.html$/i, "");
    if (!BOARD_NAME.test(base)) throw new ToolError(`bad board name ${JSON.stringify(name)}: use letters, digits, dot, dash or underscore, e.g. Home or Sign-up`);
    return base + ".dc.html";
  }

  function boardPatch(args, b) {
    for (const k of ["x", "y", "w", "h", "radius"]) {
      if (args[k] == null) continue;
      if (!isNum(args[k])) throw new ToolError(`${k} must be a number`);
      if ((k === "w" || k === "h") && args[k] <= 0) throw new ToolError(`${k} must be more than 0`);
      b[k] = args[k];
    }
    if (args.title != null) b.title = String(args.title);
    if (args.interactive != null) b.is_interactive = !!args.interactive;
    return b;
  }

  function noteFromArgs(kind, args, n = {}) {
    const set = (k, v) => { if (v != null) n[k] = v; };
    for (const k of ["x", "y", "w", "h", "x2", "y2", "size", "maxW", "width"]) {
      if (args[k] != null && !isNum(args[k])) throw new ToolError(`${k} must be a number`);
    }
    set("x", args.x); set("y", args.y);
    const css = () => (n.css = n.css && typeof n.css === "object" ? n.css : {});
    if (kind === "sticky") {
      set("text", args.text); set("w", args.w); set("size", args.size);
      if (args.fill != null) {
        if (!STICKY_FILLS.includes(args.fill)) throw new ToolError(`a sticky's fill is one of ${STICKY_FILLS.join(", ")}`);
        n.fill = args.fill;
      }
    } else if (kind === "title1") {
      set("text", args.text); set("size", args.size); set("maxW", args.maxW);
    } else if (kind === "arrow" || kind === "line") {
      set("x2", args.x2); set("y2", args.y2);
      for (const k of ["from", "to"]) if (args[k] != null) n[k] = String(args[k]);
      if (args.width != null) css()["stroke-width"] = String(args.width);
    } else if (kind === "rect" || kind === "oval") {
      set("w", args.w); set("h", args.h); set("fill", args.fill); set("text", args.text); set("size", args.size);
      if (args.color != null) css().stroke = String(args.color);
      if (args.width != null) css()["stroke-width"] = String(args.width);
    } else if (kind === "image") {
      set("w", args.w); set("h", args.h); set("src", args.src); set("alt", args.alt);
    } else if (kind === "pen") {
      set("d", args.d);
      if (args.color != null) css().stroke = String(args.color);
      if (args.width != null) css()["stroke-width"] = String(args.width);
    }
    return n;
  }

  function checkNote(kind, n) {
    const miss = (keys) => keys.filter((k) => n[k] == null || n[k] === "");
    const want = { sticky: ["x", "y", "text"], title1: ["x", "y", "text"], arrow: ["x", "y", "x2", "y2"], line: ["x", "y", "x2", "y2"],
      rect: ["x", "y", "w", "h"], oval: ["x", "y", "w", "h"], pen: ["x", "y", "d"], image: ["x", "y", "w", "h", "src"] }[kind];
    const m = miss(want);
    if (m.length) throw new ToolError(`${kind === "image" || kind === "oval" || kind === "arrow" ? "an" : "a"} ${kind === "title1" ? "title" : kind} needs ${m.join(", ")}`);
  }

  const has = (name) => typeof name === "string" && Object.hasOwn(handlers, name);
  const handlers = {
    async list_artifacts({ type, folder, limit } = {}) {
      let list = await client.call("GET", "/api/artifacts");
      const all = list.length;
      if (type) {
        const want = { dashboard: "data", deck: "slides", slide: "slides", spreadsheet: "sheet", document: "doc", animation: "motion" }[String(type).toLowerCase()] || String(type).toLowerCase().replace(/[\s_]+/g, "-");
        if (!TYPES.includes(want)) throw new ToolError(`no type ${JSON.stringify(type)}; the types are ${TYPES.join(", ")}`);
        list = list.filter((a) => a.type === want);
      }
      if (folder) {
        const f = (await client.call("GET", "/api/folders")).find((x) => x.id === folder || x.name.toLowerCase() === String(folder).toLowerCase());
        if (!f) throw new ToolError(`no folder ${JSON.stringify(folder)}; list_folders lists them`);
        list = list.filter((a) => a.folder === f.id);
      }
      if (limit > 0 && list.length > limit) list = [...list].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, limit);
      if (!list.length) return all ? `None of the ${all} artifacts here are that.` : "No artifacts yet: create_artifact makes one.";
      return pretty(list.map((a) => ({
        id: a.id, type: a.type, title: a.title, updatedAt: a.updatedAt, pinned: a.pinned,
        ...(a.type === "code" ? { kind: a.kind, language: a.language } : {}),
        ...(a.session ? { madeIn: a.session } : {}), ...(a.folder ? { folder: a.folder } : {}), ...(a.archivedAt ? { archived: true } : {}),
        ...(a.readOnly ? { readOnly: true } : {}), url: artifactLink(a.id),
      })));
    },

    async create_artifact({ type, title, kind, language, motion, design_system: system }) {
      need(type, "type");
      if (type === "animation") type = "motion";
      if (motion != null && type !== "motion") throw new ToolError("motion goes with type motion");
      const file = motion == null ? null : motionFile(motion, ToolError);      // a file that isn't right makes nothing
      const isCode = type === "code" || !!kindOf(type);
      if (!isCode && (kind != null || language != null)) throw new ToolError("kind and language go with type code");
      if (language != null && !languageOf(language)) throw new ToolError(`unknown language ${JSON.stringify(language)}; give a name or an extension, like python or .py`);
      let a = await client.call("POST", "/api/artifacts", { type, ...(title == null ? {} : { title }), ...(kind == null ? {} : { kind }), ...(language == null ? {} : { language }), ...(system === undefined ? {} : { designSystem: system }) });
      if (a.type === "code") {
        const c = await client.call("GET", `/api/artifacts/${enc(a.id)}/code`);
        return pretty({ id: a.id, type: a.type, kind: c.kind, language: c.language, title: a.title, hash: c.hash, url: artifactLink(a.id), tell: "Give the user this link; the page updates live while you work. Write its text with write_code and this hash as base." });
      }
      if (a.type === "motion") {
        let m = await client.call("GET", `/api/artifacts/${enc(a.id)}/motion`);
        if (file) {
          try { m = await client.call("PUT", `/api/artifacts/${enc(a.id)}/motion`, { motion: file, base: m.hash, as: "agent", name: agent() || "Agent", client: "mcp" }); } catch (e) { throw new ToolError(`Made ${a.id} (${artifactLink(a.id)}), but its file wasn't written: ${e.message}. Write it with write_motion.`); }
        }
        return pretty({ id: a.id, type: a.type, title: a.title, base: seen.wrote(a.id, "project/motion.json", m.hash), ...(file ? { length: m.length, scenes: m.scenes } : {}), ...(m.warnings ? { warnings: warned(m.warnings) } : {}), ...(file ? { look_at_times: timesToSee(file) } : {}), ...(a.designSystem ? { designSystem: a.designSystem, build_with: "Its colours and type come from this design system: var(--ground), var(--ink), var(--muted), var(--accent), fonts heading and body, and every other name get_motion lists." } : {}), url: artifactLink(a.id), tell: `Give the user this link; the page updates live while you work. ${file ? `${m.warnings ? "Put the warnings right, then look" : "Nothing looks wrong on paper. Look"} at it: look_at with these times.` : "Write it with write_motion; the motion skill says how."}` });
      }
      if (system && a.designSystem !== system) a = await client.call("PATCH", `/api/artifacts/${enc(a.id)}`, { designSystem: system });      // a server that makes renders its own way
      return pretty({ id: a.id, type: a.type, title: a.title, url: artifactLink(a.id), ...(a.designSystem ? { designSystem: a.designSystem, build_with: `It uses this design system${system === undefined ? ", the user's default for new ones" : ""}: read it with get_design_system ${a.designSystem} and build with its var(--name) tokens and type classes.` } : {}), tell: "Give the user this link; the page updates live while you work." });
    },

    async get_artifact({ id: aid }) {
      const a = await getArtifact(aid);
      const files = await client.call("GET", `/api/artifacts/${enc(aid)}/files`);
      const out = { ...a, url: artifactLink(aid), files };
      if (a.type === "design" && a.index) {
        try {
          const c = JSON.parse(await readText(aid, a.index));
          out.canvas = {
            pages: (c.pages || []).map((p) => ({ id: p.id, name: p.name, boards: Object.values(c.boards || {}).filter((b) => (b.page ?? c.pages?.[0]?.id) === p.id).length })),
            boards: Object.keys(c.boards || {}).length, notes: Object.keys(c.notes || {}).length,
          };
        } catch {}
      }
      if (a.type === "doc") {
        try {
          const d = await client.call("GET", `/api/artifacts/${enc(aid)}/doc`);
          out.doc = { tabs: d.tabs.map((t) => ({ id: t.id, title: t.title, words: t.words, headings: t.headings.map((h) => h.text) })) };
        } catch {}
      }
      if (a.type === "slides") {
        try {
          const d = await client.call("GET", `/api/artifacts/${enc(aid)}/deck`);
          out.deck = { size: d.deck.size, slides: d.deck.slides.length, sections: d.deck.sections.map((s) => s.name), read: "get_deck lists each slide's words" };
        } catch {}
      }
      if (a.type === "code") {
        try {
          const c = await client.call("GET", `/api/artifacts/${enc(aid)}/code`);
          out.code = { kind: c.kind, language: c.language, lines: linesIn(c.text), hash: c.hash, version: c.version, read: "get_code gives the text" };
        } catch {}
      }
      if (a.type === "motion") {
        try { out.motion = motionBrief(await client.call("GET", `/api/artifacts/${enc(aid)}/motion`)); } catch {}
      }
      if (a.type === "sheet") {
        try { out.sheet = { ...(await client.call("GET", `/api/artifacts/${enc(aid)}/sheet/info`)), read: "get_sheet shows a sheet's values" }; } catch {}
      }
      if (a.type === "whiteboard") {
        try {
          const { board: b } = await client.call("GET", `/api/artifacts/${enc(aid)}/board`);
          out.whiteboard = { pages: b.pages.map((p) => ({ id: p.id, name: p.name, items: Object.values(b.items).filter((it) => (it.page ?? b.pages[0].id) === p.id).length })), items: Object.keys(b.items).length };
        } catch {}
      }
      return pretty(out);
    },

    async rename_artifact({ id: aid, title }) {
      need(aid, "id"); need(title, "title");
      const a = await client.call("PATCH", `/api/artifacts/${enc(aid)}`, { title });
      return pretty({ id: a.id, title: a.title, url: artifactLink(a.id) });
    },

    async duplicate_artifact({ id: aid, title }) {
      need(aid, "id");
      let a = await client.call("POST", `/api/artifacts/${enc(aid)}/duplicate`);
      if (title) a = await client.call("PATCH", `/api/artifacts/${enc(a.id)}`, { title });
      return pretty({ id: a.id, type: a.type, title: a.title, url: artifactLink(a.id) });
    },

    async delete_artifact({ id: aid }) {
      need(aid, "id");
      await client.call("DELETE", `/api/artifacts/${enc(aid)}`);
      return `Moved ${aid} to the trash.`;
    },

    async open_url({ id: aid, page, board, play, open }) {
      const a = await getArtifact(aid);
      let hash = "";
      if (play && !board) throw new ToolError("play needs a board: the board to play");
      if (board && play) {
        if (a.type !== "design") throw new ToolError(`${aid} is a ${a.type}; play links are for a design's boards`);
        hash = `#play-${enc(boardFile(board).replace(/\.dc\.html$/, ""))}`;
      } else if (board) hash = `#artboard-${enc(boardFile(board))}`;
      else if (page) hash = `#page-${enc(page)}`;
      const url = artifactLink(a.id, hash);
      if (!open) return url;
      if (platform !== "darwin") return `${url}\n(Opening a browser from here works on macOS only; give the user the link.)`;
      try { opener(url); } catch (e) { return `${url}\n(Could not open the browser: ${e.message})`; }
      return `${url}\nOpened in the browser.`;
    },

    async list_files({ id: aid }) {
      need(aid, "id");
      return pretty(await client.call("GET", `/api/artifacts/${enc(aid)}/files`));
    },

    async read_file({ id: aid, path }) {
      need(aid, "id"); need(path, "path");
      let buf = await readBytes(aid, path);
      // a design system's files are named without project/ everywhere else
      if (buf == null && !path.startsWith("project/") && (await getArtifact(aid)).type === "design-system") { buf = await readBytes(aid, `project/${path}`); if (buf != null) path = `project/${path}`; }
      if (buf == null) throw new ToolError(await noFile(aid, path));
      const note = `base: ${seen.note(aid, path, contentHash(buf))}`;
      // Text that isn't UTF-8 would come back changed: as bytes, like a picture.
      if (buf.includes(0) || !isUtf8(buf)) {
        // A picture is shown, not spelled out: its bytes as text would fill a chat and say nothing.
        // (By its first bytes: one that isn't what its name says would make the chat refuse the whole answer.)
        const kind = buf.length < 64 ? null : buf.readUInt32BE(0) === 0x89504e47 ? "png" : buf.readUInt16BE(0) === 0xffd8 ? "jpeg" : /^GIF8/.test(buf.toString("latin1", 0, 4)) ? "gif" : /^RIFF....WEBP/s.test(buf.toString("latin1", 0, 12)) ? "webp" : null;
        if (kind && buf.length <= 4 << 20) return { content: [{ type: "image", data: buf.toString("base64"), mimeType: `image/${kind}` }, { type: "text", text: `(a picture, ${buf.length} bytes)` }, { type: "text", text: note }] };
        if (buf.length > 64 << 10) return { text: `(binary, ${buf.length} bytes: too much to read here; export_artifact saves the whole artifact as files)`, note };
        return { text: `(binary, ${buf.length} bytes, base64)\n${buf.toString("base64")}`, note };
      }
      return { text: buf.toString("utf8"), note };
    },

    async write_file({ id: aid, path, content, encoding = "utf8", from: local, base }) {
      need(aid, "id"); need(path, "path");
      if (local == null && typeof content !== "string") throw new ToolError("content is needed: the file's text, or from: a picture's path on this computer");
      if (local != null && content != null) throw new ToolError("give content or from, not both");
      if (MOTION_PATH.test(path) && (await getArtifact(aid)).type === "motion") throw new ToolError("Nothing was written: an animation is changed with edit_motion, or written whole with write_motion, which keep the user's edits. write_file puts its pictures, sounds and fonts in assets/");
      if (encoding !== "utf8" && encoding !== "base64") throw new ToolError(`encoding is utf8 or base64, not ${JSON.stringify(encoding)}`);
      const body = local != null ? localFile(local, { hosted: platform === "hosted", ToolError }) : encoding === "base64" ? fromBase64(content, "content") : Buffer.from(content, "utf8");
      const how = `Read it with read_file (path: ${JSON.stringify(path)})`;
      let from = base ?? seen.get(aid, path);
      if (from == null) {
        const cur = await readBytes(aid, path);
        if (cur?.length && !cur.equals(body)) throw new ToolError(unreadText(path, how, "write_file", /^assets\//.test(path) ? "A new picture can take a name of its own instead." : ""));
        from = contentHash(cur);
      }
      let r;
      try { r = await writeBytes(aid, path, body, from); } catch (e) {
        if (isStale(e)) throw new ToolError(staleText(path, how, "write_file"));
        throw e;
      }
      const { hash, ...rest } = r;
      return pretty({ ...rest, base: seen.wrote(aid, path, hash || contentHash(body)), ...(await unshown(aid, path)), url: artifactLink(aid) });
    },

    async edit_file({ id: aid, path, edits }) {
      need(aid, "id"); need(path, "path");
      if (!Array.isArray(edits) || !edits.length) throw new ToolError('edits is a list with at least one edit, e.g. [{"find": "old words", "replace": "new words"}]');
      const a = await getArtifact(aid);
      if (a.type === "doc" && /\.md$/.test(path)) throw new ToolError("a doc's text is changed with edit_doc");
      if (a.type === "code") throw new ToolError("a code render is changed with edit_code");
      if (a.type === "motion" && MOTION_PATH.test(path)) throw new ToolError("an animation is changed with edit_motion");
      if (a.type === "design-system" && !path.startsWith("project/")) path = `project/${path}`;
      for (let tries = 0; ; tries++) {
        const cur = await readBytes(aid, path);
        if (cur == null) throw new ToolError(await noFile(aid, path));
        if (cur.includes(0) || !isUtf8(cur)) throw new ToolError(`${path} isn't text; write_file replaces it`);
        const read = seen.get(aid, path), changed = read != null && read !== contentHash(cur);
        const was = cur.toString("utf8"), { text: now, places } = replaceIn(was, edits, path, changed ? "Somebody changed the file after you read it (list_changes says which agent, if it was one). " : ""), body = Buffer.from(now, "utf8");
        if (now === was) return pretty({ path, changed: 0, note: "it says that already" });
        try { await writeBytes(aid, path, body, contentHash(cur)); } catch (e) {
          if (isStale(e) && tries < 4) continue;       // the user wrote in between: the edits go on what it says now
          throw e;
        }
        seen.advance(aid, path, contentHash(cur), contentHash(body));
        const board = a.type === "design" && /([^/]+\.dc\.html)$/.exec(path)?.[1];
        return pretty({ path, changed: places, base: contentHash(body), url: artifactLink(aid, board ? `#artboard-${enc(board)}` : "") });
      }
    },

    async get_canvas({ id: aid, page }) {
      const { c, a, index, raw } = await loadCanvas(aid, { write: false });
      const sys = await systemNote(a);
      // versions: how many the design keeps (list_versions lists them); not part of canvas.json
      const versions = a.readOnly ? 0 : await versionCount(client, aid);
      const head = sys ? sys + "\n" : "";
      if (page == null) return head + pretty({ versions, base: seen.note(aid, index, contentHash(raw)), ...c });
      const p = pageFor(c, page);
      const boards = Object.fromEntries(Object.entries(c.boards).filter(([, b]) => pageOf(c, b) === p));
      const notes = Object.fromEntries(Object.entries(c.notes).filter(([, n]) => n && pageOf(c, n) === p));
      return head + pretty({ versions, ...c, boards, notes, order: c.order.filter((f) => boards[f]), noteOrder: c.noteOrder.filter((k) => notes[k]) });
    },

    async add_board(args) {
      const file = boardFile(args.name);
      if (typeof args.html !== "string" || !args.html.trim()) throw new ToolError("html is needed: the board's markup");
      for (const k of ["w", "h"]) if (!isNum(args[k]) || args[k] <= 0) throw new ToolError(`${k} is needed: a number of pixels`);
      const { c, a, dir } = await loadCanvas(args.id);
      // "HOME" is "Home" on a Mac's disk, and a file nobody placed on the canvas may be there too.
      const same = Object.keys(c.boards).find((f) => f.toLowerCase() === file.toLowerCase());
      if (same) throw new ToolError(`board ${same} is already there. If you made it, update_board or edit_file changes it; if not (you weren't told of it, or another agent just added it), it is somebody's: look at it first, or give yours another name`);
      if ((await readBytes(args.id, dir + file))?.length) throw new ToolError(`${dir + file} is already there, though not on the canvas; read it with read_file, or pick another name`);
      const page = pageFor(c, args.page);
      const spot = freeSpot(c, page);
      const b = boardPatch({ ...args, x: args.x ?? spot.x, y: args.y ?? spot.y }, { page });
      if (b.title == null) b.title = file.replace(/\.dc\.html$/, "");
      const html = boardHtml(args.html, b.w, b.h);
      await ops(a.id, [{ op: "board.add", file, entry: b, html }]);
      seen.wrote(a.id, dir + file, contentHash(html));
      return pretty({ board: file, ...b, base: contentHash(Buffer.from(html, "utf8")), url: artifactLink(a.id, `#artboard-${enc(file)}`), ...(html.includes("support.js") ? {} : { note: "this file does not load ./support.js, so <helmet> and links between boards will not work in it" }) });
    },

    async update_board(args) {
      const file = boardFile(args.name);
      const { c, a, dir } = await loadCanvas(args.id);
      const b = c.boards[file];
      if (!b) throw new ToolError(`no board ${file}; the boards are ${Object.keys(c.boards).join(", ") || "none yet"}`);
      const set = boardPatch(args, {});
      if (args.page != null) set.page = pageFor(c, args.page);
      const list = [];
      const path = dir + file, how = `Read it with read_file (path: ${JSON.stringify(path)})`;
      let html = null;
      if (Object.keys(set).length) list.push({ op: "board.update", file, set });
      if (args.html != null) {
        if (typeof args.html !== "string" || !args.html.trim()) throw new ToolError("html must be the board's markup");
        html = boardHtml(args.html, set.w ?? b.w, set.h ?? b.h);
        let from = args.base ?? seen.get(a.id, path);
        if (from == null) {
          const cur = await readBytes(a.id, path);
          if (cur?.length && cur.toString("utf8") !== BLANK_BOARD) throw new ToolError(unreadText(`board ${file}`, how, "update_board"));
          from = contentHash(cur ?? "");
        }
        list.push({ op: "board.html", file, html, base: from });
      }
      if (!list.length) throw new ToolError("nothing to change: give html, x, y, w, h, title, page, interactive or radius");
      try { await ops(a.id, list); } catch (e) {
        if (isStale(e)) throw new ToolError(staleText(`board ${file}`, how, "update_board"));
        throw e;
      }
      const base = html != null ? seen.wrote(a.id, path, contentHash(html)) : null;
      return pretty({ board: file, ...b, ...set, ...(base ? { base } : {}), url: artifactLink(a.id, `#artboard-${enc(file)}`) });
    },

    async remove_board(args) {
      const file = boardFile(args.name);
      const { c, dir, a } = await loadCanvas(args.id);
      if (!c.boards[file]) throw new ToolError(`no board ${file}`);
      const base = args.base ?? seen.get(a.id, dir + file);
      try { await ops(a.id, [{ op: "board.remove", file, ...(base != null ? { base } : {}) }]); } catch (e) {
        if (isStale(e)) throw new ToolError(`Nothing was removed: the user changed board ${file} since you read it. Read it with read_file, ask whether it can still go, then call remove_board with the base that read prints.`);
        throw e;
      }
      return `Removed ${file}.`;
    },

    async add_note(args) {
      const kind = args.kind === "title" ? "title1" : args.kind;
      if (!NOTE_KINDS.includes(args.kind)) throw new ToolError(`kind is one of ${NOTE_KINDS.join(", ")}`);
      const { c, a } = await loadCanvas(args.id);
      const page = pageFor(c, args.page);
      const n = noteFromArgs(kind, args, kind === "sticky" ? { page } : { kind, page });
      if (kind === "sticky") { n.w ??= 240; n.size ??= 16; }
      if (kind === "title1") n.size ??= 75;
      checkNote(kind, n);
      let nid;
      do nid = "n" + shortId(); while (c.notes[nid]);
      await ops(a.id, [{ op: "note.add", id: nid, note: n }]);
      return pretty({ note: nid, ...n, url: artifactLink(a.id, `#page-${enc(page)}`) });
    },

    async update_note(args) {
      need(args.note, "note");
      const { c, a } = await loadCanvas(args.id);
      const n = c.notes[args.note];
      if (!n) throw new ToolError(`no note ${args.note}`);
      const kind = n.kind || "sticky";
      const set = noteFromArgs(kind, args, {});
      if (set.css) set.css = { ...(n.css || {}), ...set.css };
      if (args.page != null) set.page = pageFor(c, args.page);
      if (!Object.keys(set).length) throw new ToolError("nothing to change");
      const merged = { ...n, ...set };
      checkNote(kind, merged);
      await ops(a.id, [{ op: "note.update", id: args.note, set }]);
      return pretty({ note: args.note, ...merged });
    },

    async remove_note(args) {
      need(args.note, "note");
      const { c, a } = await loadCanvas(args.id);
      if (!c.notes[args.note]) throw new ToolError(`no note ${args.note}`);
      await ops(a.id, [{ op: "note.remove", id: args.note }]);
      return `Removed note ${args.note}.`;
    },

    async add_page(args) {
      const name = pageName(args.name);
      if (await isBoard(args.id)) return board.pages.add(args.id, name, args.parent);
      if (args.parent != null) throw new ToolError("a design's pages don't nest; parent works on whiteboards");
      const { a } = await loadCanvas(args.id);
      const r = await ops(a.id, [{ op: "page.add", page: { name } }]);
      const pid = r.results[0].id;
      return pretty({ page: pid, name, url: artifactLink(a.id, `#page-${enc(pid)}`) });
    },

    async rename_page(args) {
      need(args.page, "page");
      const name = pageName(args.name);
      if (await isBoard(args.id)) return board.pages.rename(args.id, args.page, name);
      const { c, a } = await loadCanvas(args.id);
      pageFor(c, args.page);
      await ops(a.id, [{ op: "page.update", id: args.page, set: { name } }]);
      return pretty({ page: args.page, name, url: artifactLink(a.id, `#page-${enc(args.page)}`) });
    },

    async move_page(args) {
      need(args.page, "page");
      if (args.at == null && args.parent === undefined) throw new ToolError("give at, parent or both");
      if (args.at != null && !isNum(args.at)) throw new ToolError("at is a number, from 0");
      if (await isBoard(args.id)) return board.pages.move(args.id, args.page, args.at, args.parent);
      if (args.parent !== undefined) throw new ToolError("a design's pages don't nest; parent works on whiteboards");
      const { c, a } = await loadCanvas(args.id);
      pageFor(c, args.page);
      await ops(a.id, [{ op: "page.move", id: args.page, at: args.at }]);
      const { c: after } = await loadCanvas(args.id);
      return pretty({ page: args.page, pages: after.pages.map((p) => ({ id: p.id, name: p.name })), url: artifactLink(a.id, `#page-${enc(args.page)}`) });
    },

    async remove_page(args) {
      need(args.page, "page");
      if (await isBoard(args.id)) return board.pages.remove(args.id, args.page, args.force);
      const { c, a } = await loadCanvas(args.id);
      pageFor(c, args.page);
      const r = await ops(a.id, [{ op: "page.remove", id: args.page, ...(args.force ? { force: true } : {}) }]);
      const n = r.results[0].removed;
      return `Removed page ${args.page}${n ? ` and everything on it (${n} board${n === 1 ? "" : "s"} and notes)` : ""}.`;
    },
  };

  const board = makeBoardTools({ client, artifactLink, agent, ToolError });
  Object.assign(handlers, board.handlers);
  Object.assign(handlers, makeDocTools({ client, artifactLink, agent, ToolError, seen }).handlers);
  Object.assign(handlers, makeChangeTools({ client, artifactLink, agent, ToolError }).handlers);
  Object.assign(handlers, makeSlideTools({ client, artifactLink, agent, ToolError, seen }).handlers);
  Object.assign(handlers, makeTurnTools({ client, artifactLink, agent, ToolError }).handlers);
  Object.assign(handlers, makeSheetTools({ client, artifactLink, agent, ToolError }).handlers);
  Object.assign(handlers, makeDashTools({ platform, client, artifactLink, agent, ToolError, seen }).handlers);
  Object.assign(handlers, makeHomeTools({ client, link, ToolError }).handlers);
  Object.assign(handlers, makeFileTools({ client, link, agent, platform, ToolError }).handlers);
  Object.assign(handlers, makeDsTools({ client, artifactLink, agent, ToolError, platform, seen }).handlers);
  Object.assign(handlers, makeRuntimeTools({ client, artifactLink, ToolError }).handlers);
  Object.assign(handlers, makeCodeTools({ client, artifactLink, agent, ToolError }).handlers);
  Object.assign(handlers, makeMotionTools({ client, artifactLink, agent, ToolError, seen }).handlers);
  async function isBoard(aid) { return (await getArtifact(aid)).type === "whiteboard"; }
  // The design system an artifact uses, in a line an agent reads first.
  async function systemNote(a) {
    if (!a?.designSystem) return "";
    let t = a.designSystem;
    try { t = `“${(await client.call("GET", `/api/artifacts/${enc(a.designSystem)}`)).title}” (${a.designSystem})`; } catch {}
    return `Uses the design system ${t}: ${artifactLink(a.designSystem)}. Its tokens.css loads first in every ${a.type === "slides" ? "slide" : "board"}: use var(--name) and its type classes. Read it with get_design_system ${a.designSystem}.`;
  }

  // A thread as the agent gets it, with a link people can open.
  const withLink = (t) => ({ ...t, link: link(t.link) });
  const as = () => ({ as: "agent", name: agent() || "Agent" });

  Object.assign(handlers, {
    async get_tweaks({ id: aid }) {
      need(aid, "id");
      const t = await client.call("GET", `/api/artifacts/${enc(aid)}/tweaks`);
      return pretty({ tweaks: t.tweaks, values: t.values, url: artifactLink(aid) });
    },

    async set_tweaks({ id: aid, tweaks }) {
      need(aid, "id");
      if (!Array.isArray(tweaks)) throw new ToolError("tweaks is needed: a list, [] to remove them all");
      const t = await client.call("PUT", `/api/artifacts/${enc(aid)}/tweaks`, { tweaks, client: "mcp", as: "agent", name: agent() || "Agent" });
      const kept = Object.keys(t.values || {});
      return pretty({
        tweaks: t.tweaks.map((x) => `${x.id} (${x.type}) -> var(--${x.var})`),
        ...(kept.length ? { user_values_kept: t.values } : {}),
        note: `Boards pick a tweak up with var(--name, fallback); toggles and selects also set data-name on <html>.${t.tweaks.some((x) => x.var === "theme" && x.type === "select") ? " theme switches the themes of the design system the design uses, with nothing in the boards." : ""} look_at with tweaks shows a board at another value.`,
      });
    },

    async list_comments({ id: aid, status = "open" }) {
      const q = new URLSearchParams({ status, as: "agent" });
      if (aid) q.set("id", aid);
      const list = await client.call("GET", `/api/comments?${q}`);
      // Two agents on the same comments do everything twice, or over each other.
      const me = as().name, busy = [];
      for (const a of [...new Set(list.map((t) => t.artifact?.id ?? t.artifact).filter(Boolean))].slice(0, 6)) {
        const c = (await client.call("GET", `/api/artifacts/${enc(a)}/agent`).catch(() => null))?.changes?.find((x) => (x.mine === false || (x.mine == null && x.agent.name !== me)) && x.agent.kind === "agent" && Date.now() - Date.parse(x.at) < 3 * 60000);
        if (c) busy.push(`${c.agent.name} is changing ${a} too (${c.summary || "something"}, ${Math.max(1, Math.round((Date.now() - Date.parse(c.at)) / 1000))} s ago): its comments may be in hand. Ask the user, or check each thread again right before you start on it.`);
      }
      return busy.length ? { text: pretty(list.map(withLink)), note: busy.join("\n") } : pretty(list.map(withLink));
    },

    async reply_to_comment({ id: aid, thread, text, resolve }) {
      need(aid, "id"); need(thread, "thread");
      if (typeof text !== "string" || !text.trim()) throw new ToolError("text is needed: the reply");
      const t = await client.call("POST", `/api/artifacts/${enc(aid)}/comments/${enc(thread)}/messages`, { text, ...(resolve ? { resolve: true } : {}), ...as() });
      return pretty({ thread: t.id, resolved: t.resolved, messages: t.messages.length, link: artifactLink(aid, t.kind === "chat" ? "#chat" : `#comment-${enc(t.id)}`) });
    },

    async resolve_comment({ id: aid, thread }) {
      need(aid, "id"); need(thread, "thread");
      const t = await client.call("PATCH", `/api/artifacts/${enc(aid)}/comments/${enc(thread)}`, { resolved: true, ...as() });
      return `Resolved thread ${t.id}.`;
    },
  });

  // What a tool answers, as MCP content: its text, and for a read also the base of what it read, in a part of its own
  // so the text stays exactly what is in the file.
  const byName = new Map(TOOLS.map((t) => [t.name, t]));
  async function run(name, args = {}) {
    const h = has(name) ? handlers[name] : null;
    if (!h) throw new ToolError(`no tool ${name}`);
    if (args == null || typeof args !== "object" || Array.isArray(args)) throw new ToolError("arguments must be an object");
    const given = readArgs(byName.get(name), args, ToolError);
    const r = await seen.call(() => h(given));
    if (r?.content) return r.content;
    return typeof r === "string" ? [{ type: "text", text: r }] : [{ type: "text", text: r.text }, { type: "text", text: r.note }];
  }
  // The first part alone, as text.
  const call = async (name, args) => (await run(name, args)).find((c) => c.type === "text").text;

  return { list: platform === "hosted" ? HOSTED : LIST, call, run, has };
}

// The tools as a client gets them, in as few words: an argument a tool doesn't have is taken as meant or refused by
// readArgs, so the schemas don't each say that there are no others.
const lean = (s) => {
  if (Array.isArray(s)) return s.map(lean);
  if (!s || typeof s !== "object") return s;
  return Object.fromEntries(Object.entries(s).filter(([k, v]) => !(k === "additionalProperties" && v === false && s.type === "object") && !(k === "required" && Array.isArray(v) && !v.length)).map(([k, v]) => [k, lean(v)]));
};
const LIST = TOOLS.map((t) => ({ ...t, inputSchema: lean(t.inputSchema) }));
// Each call to the hosted site stands alone, so nothing is remembered of what was read: the base always goes along.
// And there are no files of the person's computer to take.
const HOSTED = JSON.parse(JSON.stringify(LIST).replaceAll(MEANT, "Always give it.").replaceAll("Your last reads' when left out.", "Always give them.")).map((t) => { if (["write_file", "upload_dashboard_file", "upload_design_system_asset"].includes(t.name)) delete t.inputSchema.properties.from; return t; });

// ---------- board files

// A whole board file is kept as it is; a fragment of markup is put in the skeleton the board shim runs.
export function boardHtml(html, w, h) {
  if (/<!doctype\s|<html[\s>]/i.test(html)) return html;
  const inner = /<x-dc[\s>]/i.test(html) ? html.trim()
    : `<x-dc>\n<helmet><style>html,body{margin:0}body{background:#fff}</style></helmet>\n${html.trim()}\n</x-dc>`;
  const props = JSON.stringify({ $preview: { width: w, height: h } }).replace(/'/g, "&#39;");
  return `<!doctype html>
<html><head><meta charset="utf-8"><script src="./support.js"></script></head>
<body>
${inner}
<script type="text/x-dc" data-dc-script data-props='${props}'>
class Component extends DCLogic { renderVals() { return {}; } }
</script>
</body></html>
`;
}

// The bytes of a base64 text (the web's alphabet too); anything else is refused rather than stored as a broken file.
function fromBase64(text, name) {
  const t = text.replace(/^data:[^,]*;base64,/, "").replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (!t || /[^A-Za-z0-9+/]/.test(t) || t.length % 4 === 1) throw new ToolError(`${name} is not base64`);
  return Buffer.from(t, "base64");
}

function need(v, name) {
  if (v == null || v === "") throw new ToolError(`${name} is needed`);
}

function isNum(v) { return typeof v === "number" && Number.isFinite(v); }

function defaultOpener(url) {
  const p = spawn("open", [url], { detached: true, stdio: "ignore" });
  p.on("error", () => {});
  p.unref();
}
