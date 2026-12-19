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
import { kindOf } from "../viewer/code-kinds.js";
import { languageOf } from "../viewer/code-langs.js";
import { HOME_TOOLS, makeHomeTools } from "./home-tools.mjs";
import { makeSeen, baseArg, isStale, staleText, unreadText } from "./seen.mjs";
import { readArgs } from "./args.mjs";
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
const TYPES = ["design", "whiteboard", "doc", "slides", "sheet", "data", "design-system", "code"];
const BOARD_GAP = 80;                         // between boards in a row
const BOARD_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;

// ---------- schemas

const id = { type: "string", description: "The artifact's id, as list_artifacts or create_artifact gives it." };
const num = (description) => ({ type: "number", description });
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

const boardFields = {
  html: str("The board file. Either a whole board file (<!doctype html> ... with <script src=\"./support.js\">, <x-dc> and the text/x-dc block), or just the screen's markup, which is wrapped in that skeleton for you. Styles go in <helmet><style>...</style></helmet>."),
  x: num("Left edge on the canvas, in pixels at 100%. Leave x and y out to place the board 80 px right of the last board on its page."),
  y: num("Top edge on the canvas, in pixels at 100%."),
  w: num("Width in pixels: 390 for a phone, 1280 to 1440 for a web page."),
  h: num("Height in pixels: 844 for a phone, about 800 to 900 for a web page's first screen."),
  title: str("The name shown above the board. Defaults to the board's name."),
  page: str("The page id the board sits on (see get_canvas). Defaults to the first page."),
  interactive: { type: "boolean", description: "True when the board links to other boards (<a href=\"Other.dc.html\">), so Play can walk it as a prototype." },
  radius: num("Corner radius in pixels (0 by default)."),
};

const noteFields = {
  page: str("The page id. Defaults to the first page."),
  x: num("Left edge (or the start point of an arrow or line), in canvas pixels."),
  y: num("Top edge (or the start point of an arrow or line)."),
  text: str("sticky and title: the text. In a sticky, lines starting with \"• \" become a bulleted list."),
  w: num("sticky: width (240 by default). rect, oval, image: width."),
  h: num("rect, oval, image: height."),
  src: str("image: a picture file of this artifact, \"assets/<name>.png\" (write_file puts it there)."),
  alt: str("image: what it shows, for a person who can't see it."),
  size: num("sticky: text size (16 by default). title: text size (75 by default)."),
  maxW: num("title: the widest it may get before it wraps."),
  fill: str(`sticky: one of ${STICKY_FILLS.join(", ")} (yellow by default). rect, oval: one of those names or a CSS colour (light gray by default).`),
  x2: num("arrow, line: the end point's x (an arrow's head is here)."),
  y2: num("arrow, line: the end point's y."),
  from: str("arrow, line: what the start (x, y) sticks to, \"n:<note id>\" or \"b:<board file>\". That end then follows it when it moves or is resized."),
  to: str("arrow, line: what the end (x2, y2) sticks to, \"n:<note id>\" or \"b:<board file>\"."),
  d: str("pen: an SVG path, relative to (x, y), e.g. \"M0 0 L120 40 L200 10\"."),
  color: str("rect, oval: the border colour. pen: the stroke colour. A CSS colour."),
  width: num("arrow, line, pen, rect, oval: stroke width in pixels."),
};

export const TOOLS = [
  {
    name: "list_artifacts",
    description: "List every artifact on this OpenRender server: id, type (design, whiteboard, doc, slides, sheet, data (a dashboard), design-system or code (with its kind: html, react, svg, mermaid or code); pulled canvases are read-only designs), title, last change, its folder (list_folders names them), archived when it is, and the link to open it. To find one by what it says, use search_artifacts.",
    inputSchema: obj({
      type: str("Only this type: design, whiteboard, doc, slides, sheet, data, design-system or code. Optional."),
      folder: str("Only in this folder, by id or name. Optional."),
      limit: num("At most this many, the latest changed first. Optional."),
    }),
  },
  {
    name: "create_artifact",
    description: "Make a new artifact and get its id and the link to open it. Give the user the link right away: they watch it in the browser while you build. Types today: design (pages of boards: screens, web pages), whiteboard (stickies, shapes, sections, connectors, drawings; see get_whiteboard and add_items) doc (a document in tabs of Markdown; see get_doc and write_doc), slides (a deck: one HTML file per slide; see get_deck and add_slide) sheet (a spreadsheet: cells with values and formulas the user sees worked out; see get_sheet and set_cells) dashboard (alias data: a page of numbers, charts and tables drawn from datasets, every number showing where it came from; see get_dashboard and edit_dashboard) design-system (a brand's README, tokens across themes, type, spacing, radii, shadows, components with live previews, and assets, that other artifacts use; see get_design_system and write_design_system) and code (a web page, a React component, an SVG, a Mermaid diagram or a file in any language, run live; the kinds html, react, svg and mermaid work as the type too). For code, create_code makes it and writes it in one call.",
    inputSchema: obj({
      type: { type: "string", enum: ["design", "whiteboard", "doc", "slides", "sheet", "dashboard", "data", "design-system", "code", "html", "react", "svg", "mermaid"], description: "design, whiteboard, doc, slides (a deck), sheet (a spreadsheet), dashboard (data is the same), design-system, or code (html, react, svg and mermaid are code of that kind)." },
      title: str("The title. Optional."),
      kind: { type: "string", enum: ["html", "react", "svg", "mermaid", "code"], description: "With type code: its kind. A code file when left out." },
      language: str("With type code: a code file's language, as a name or an extension (python, .py)."),
      design_system: { type: ["string", "null"], description: "With type design or slides: the id of the design system it uses. Left out, the user's default if they set one; null for none." },
    }, ["type"]),
  },
  {
    name: "get_artifact",
    description: "One artifact's details: type, title, times, pinned, read-only, its files, and how many pages and boards, notes or items it has.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "rename_artifact",
    description: "Give an artifact a new title. Open pages show it at once.",
    inputSchema: obj({ id, title: str("The new title.") }, ["id", "title"]),
  },
  {
    name: "duplicate_artifact",
    description: "Copy an artifact. The copy is always editable, so this is how to edit a read-only pulled canvas.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "delete_artifact",
    description: "Move an artifact to the trash folder in the data folder. Only when the user asks for it.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "open_url",
    description: "The link to an artifact (optionally to one page or one board). With a board and play: true, the link plays that board as the user would (a prototype: its links to other boards open them). With open: true on macOS it also opens it in the default browser.",
    inputSchema: obj({
      id, page: str("A page id, to link straight to that page."), board: str("A board name, to link straight to that board."),
      play: { type: "boolean", description: "With board: a link that plays the board full size (#play-<board>), not one that shows it on the canvas." },
      open: { type: "boolean", description: "macOS: also open the link in the browser." },
    }, ["id"]),
  },
  {
    name: "list_files",
    description: "An artifact's files with their sizes. A design is project/canvas.json plus one project/<name>.dc.html per board, and images in assets/.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "read_file",
    description: "Read one file of an artifact, e.g. project/canvas.json or project/Home.dc.html, with its base (write_file and update_board take it). Read before you write: the user may have changed it in the meantime.",
    inputSchema: obj({ id, path: str("The file's path inside the artifact.") }, ["id", "path"]),
  },
  {
    name: "write_file",
    description: "Write one file of an artifact, whole (made if it is new). To replace a file, read it first (read_file): your write is refused when it changed since, so the user's edits are never lost. Open pages update at once. For boards and notes use add_board, update_board and add_note, not canvas.json by hand; comments have their own tools (reply_to_comment), never a file.",
    inputSchema: obj({
      id, path: str("The file's path inside the artifact, e.g. project/Home.dc.html or assets/logo.png."),
      content: str("The file's content: text, or base64 when encoding is base64."),
      encoding: { type: "string", enum: ["utf8", "base64"], description: "utf8 (default) or base64 for images and other binary files." },
      base: baseArg("the file", "read_file"),
    }, ["id", "path", "content"]),
  },
  {
    name: "edit_file",
    description: "Change parts of a text file of an artifact by exact find and replace: an artboard (project/Home.dc.html), a slide (project/<file> from get_deck), a deck's project/theme.css, a dashboard's project/files/index.html, a design system's README.md. Applied to the file as it is now, so the user's edits elsewhere in it stay, and you don't send the whole file again. All or none.",
    inputSchema: obj({
      id, path: str("The file's path inside the artifact."),
      edits: { type: "array", description: "In order.", items: obj({ find: str("The exact text, copied from the file; there once, unless all is true."), replace: str("What it becomes (\"\" removes it)."), all: { type: "boolean", description: "Replace every place it is." } }, ["find", "replace"]) },
    }, ["id", "path", "edits"]),
  },
  {
    name: "get_canvas",
    description: "A design's canvas.json: its pages, boards (file name -> place, size, title, page) and notes (stickies, titles, arrows, shapes), with versions: how many versions the design keeps (list_versions lists them; it is not part of canvas.json). Read it before changing a design.",
    inputSchema: obj({ id, page: str("Only the boards and notes on this page id. Optional.") }, ["id"]),
  },
  {
    name: "add_board",
    description: "Add a board (one screen or web page) to a design: writes its file and its place on the canvas. Leave x and y out to put it 80 px right of the last board on the page. Returns the board's link.",
    inputSchema: obj({ id, name: str("The board's file name, e.g. Home or Home.dc.html (letters, digits, dot, dash, underscore). Links between boards use it: <a href=\"Home.dc.html\">."), ...boardFields }, ["id", "name", "html", "w", "h"]),
  },
  {
    name: "update_board",
    description: "Change a board: its markup (html), place, size, title, page, interactive flag or corner radius. Only the fields you give change. html replaces the whole file: read it first (read_file, project/<name>.dc.html), since it is refused when the user changed the board since you read it.",
    inputSchema: obj({ id, name: str("The board's file name, e.g. Home.dc.html."), ...boardFields, base: baseArg("the board's file", "read_file") }, ["id", "name"]),
  },
  {
    name: "remove_board",
    description: "Remove a board from a design: its place on the canvas and its file.",
    inputSchema: obj({ id, name: str("The board's file name.") }, ["id", "name"]),
  },
  {
    name: "add_note",
    description: "Add a note to a design's canvas: a sticky (a coloured note with text), a title (big text above a row of boards), an arrow or line between two points, a rect or oval shape, a pen stroke, or an image (a picture stored in the artifact first: write_file to assets/<name>, then src is that path). Returns the note's id.",
    inputSchema: obj({ id, kind: { type: "string", enum: NOTE_KINDS, description: "What to add." }, ...noteFields }, ["id", "kind", "x", "y"]),
  },
  {
    name: "update_note",
    description: "Change a note: move it, change its text, size, colour or end points. Only the fields you give change; the kind stays.",
    inputSchema: obj({ id, note: str("The note's id, from add_note or get_canvas."), ...noteFields }, ["id", "note"]),
  },
  {
    name: "remove_note",
    description: "Remove a note from a design's canvas.",
    inputSchema: obj({ id, note: str("The note's id.") }, ["id", "note"]),
  },
  {
    name: "add_page",
    description: "Add a page to a design or a whiteboard, at the end of its page list. On a whiteboard, parent makes it a subpage of that page (after its other subpages). Returns the page's id and link.",
    inputSchema: obj({ id, name: str("The page's name, e.g. Sign-up flow."), parent: str("Whiteboards: the page id this one goes under, as a subpage. Optional.") }, ["id", "name"]),
  },
  {
    name: "move_page",
    description: "Move a page of a design or a whiteboard: at is its new place among its siblings (from 0; a whiteboard's subpages move with it). On a whiteboard, parent puts it under another page (null: back to the top level); a page can't go under its own subpage.",
    inputSchema: obj({
      id, page: str("The page id."), at: num("The new place among its siblings, from 0. Optional."),
      parent: { type: ["string", "null"], description: "Whiteboards: the page to put it under, or null for the top level. Optional." },
    }, ["id", "page"]),
  },
  {
    name: "rename_page",
    description: "Give a page of a design or a whiteboard a new name.",
    inputSchema: obj({ id, page: str("The page id (see get_canvas)."), name: str("The new name.") }, ["id", "page", "name"]),
  },
  {
    name: "remove_page",
    description: "Remove a page from a design or a whiteboard. Refused while the page holds boards, notes or items, unless force is true: then they go too, board files included. Each keeps at least one page. Only when the user asks.",
    inputSchema: obj({ id, page: str("The page id."), force: { type: "boolean", description: "Also remove what is on the page." } }, ["id", "page"]),
  },
  {
    name: "get_tweaks",
    description: "A design's tweaks: the controls you defined so the user can try variations on every board (a brand colour, a corner radius, density, dark mode), each with your value, and the values the user turned them to.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "set_tweaks",
    description: "Define a design's tweaks; the list you give replaces the old one. Each tweak sets the CSS variable --<var> (var defaults to id) on every board, so a board opts in with var(--accent, #2f6bff). type: color, number (min, max, step, unit), select (options), toggle (sets 1/0 and data-<var>=\"true\"/\"false\" on <html>) or text. The user's values stay unless you change a tweak's type or value. At most 40.",
    inputSchema: obj({
      id,
      tweaks: {
        type: "array",
        description: "The tweaks, in the order the Tweaks tab shows them.",
        items: obj({
          id: str("A name: letters, digits, dash, underscore; starts with a letter."),
          label: str("What the Tweaks tab calls it, e.g. Accent."),
          type: { type: "string", enum: ["color", "number", "select", "toggle", "text"] },
          value: { description: "Your value: a colour (#2f6bff), a number, one of the options, true/false, or text." },
          var: str("The CSS variable, without --. Defaults to id. Optional."),
          min: num("Number: the least. Optional."), max: num("Number: the most. Optional."), step: num("Number: the step. Optional."),
          unit: str("Number: the unit put after it, e.g. px. Optional."),
          options: { type: "array", description: "Select: the choices, as strings or {label, value}.", items: {} },
          description: str("A line shown on hover. Optional."),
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
  ...HOME_TOOLS,
  ...FILE_TOOLS,
  {
    name: "list_comments",
    description: "Comments the user pinned on artifacts, and chat messages: each thread with its artifact, page, where it sits (the board file and title, the note, in a doc the quoted words, their tab and section, in a code render the line and its text or the part of the preview), the messages, a status (open, answered: your reply was last, or resolved) and a link. Without id, across every artifact. status: open (default: comments not resolved, and chat messages not answered yet), resolved, or all. Read them when the user asks you to; for each, read where it sits, make the change, then reply_to_comment.",
    inputSchema: obj({ id: { ...id, description: "Only this artifact. Optional." }, status: { type: "string", enum: ["open", "resolved", "all"], description: "open (default), resolved or all." } }),
  },
  {
    name: "reply_to_comment",
    description: "Answer a comment thread or a chat message. Say in one or two plain lines what you changed. resolve: true also resolves the thread, once its change is made.",
    inputSchema: obj({ id, thread: str("The thread id, from list_comments."), text: str("The reply."), resolve: { type: "boolean", description: "Also resolve the thread." } }, ["id", "thread", "text"]),
  },
  {
    name: "resolve_comment",
    description: "Resolve a comment thread once its change is made.",
    inputSchema: obj({ id, thread: str("The thread id.") }, ["id", "thread"]),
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
  const pretty = (v) => JSON.stringify(v, null, 2);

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
  function replaceIn(text, edits, path) {
    edits.forEach((e, i) => {
      const at = edits.length > 1 ? `edit ${i + 1}: ` : "";
      if (typeof e?.find !== "string" || !e.find.trim()) throw new ToolError(`${at}find is needed: the exact text to replace`);
      if (typeof e.replace !== "string") throw new ToolError(`${at}replace is needed: the new text ("" removes it)`);
      let n = text.split(e.find).length - 1, find = e.find;
      if (!n) {
        const loose = new RegExp(e.find.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), "g"), hits = text.match(loose) || [];
        if (hits.length && hits.every((h) => h === hits[0])) { n = hits.length; find = hits[0]; }
      }
      const said = JSON.stringify(find.length > 120 ? find.slice(0, 119) + "…" : find);
      if (!n) throw new ToolError(`Nothing was changed. ${at}${said} isn't in ${path} as it is now${i ? " (after the edits before it)" : ""}. Read it with read_file and copy the text exactly.`);
      if (n > 1 && !e.all) throw new ToolError(`Nothing was changed. ${at}${said} is in ${path} ${n} times: give more of the text around it, or all: true for every place.`);
      text = text.split(find).join(e.replace);
    });
    return text;
  }
  // A file's bytes, or null when there is none.
  async function readBytes(aid, p) {
    try { return await client.call("GET", `/api/artifacts/${enc(aid)}/files/${encPath(p)}`, null, { raw: true }); } catch (e) {
      if (/^no file /.test(e.message)) return null;
      throw e;
    }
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
      set("w", args.w); set("h", args.h); set("fill", args.fill);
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
        const want = { dashboard: "data", deck: "slides", slide: "slides", spreadsheet: "sheet", document: "doc" }[String(type).toLowerCase()] || String(type).toLowerCase().replace(/[\s_]+/g, "-");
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
        ...(a.folder ? { folder: a.folder } : {}), ...(a.archivedAt ? { archived: true } : {}),
        ...(a.readOnly ? { readOnly: true } : {}), url: artifactLink(a.id),
      })));
    },

    async create_artifact({ type, title, kind, language, design_system: system }) {
      need(type, "type");
      const isCode = type === "code" || !!kindOf(type);
      if (!isCode && (kind != null || language != null)) throw new ToolError("kind and language go with type code");
      if (language != null && !languageOf(language)) throw new ToolError(`unknown language ${JSON.stringify(language)}; give a name or an extension, like python or .py`);
      let a = await client.call("POST", "/api/artifacts", { type, ...(title == null ? {} : { title }), ...(kind == null ? {} : { kind }), ...(language == null ? {} : { language }), ...(system === undefined ? {} : { designSystem: system }) });
      if (a.type === "code") {
        const c = await client.call("GET", `/api/artifacts/${enc(a.id)}/code`);
        return pretty({ id: a.id, type: a.type, kind: c.kind, language: c.language, title: a.title, hash: c.hash, url: artifactLink(a.id), tell: "Give the user this link; the page updates live while you work. Write its text with write_code and this hash as base." });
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

    async duplicate_artifact({ id: aid }) {
      need(aid, "id");
      const a = await client.call("POST", `/api/artifacts/${enc(aid)}/duplicate`);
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
      const buf = await client.call("GET", `/api/artifacts/${enc(aid)}/files/${encPath(path)}`, null, { raw: true });
      const note = `base: ${seen.note(aid, path, contentHash(buf))}`;
      // Text that isn't UTF-8 would come back changed: as bytes, like a picture.
      if (buf.includes(0) || !isUtf8(buf)) return { text: `(binary, ${buf.length} bytes, base64)\n${buf.toString("base64")}`, note };
      return { text: buf.toString("utf8"), note };
    },

    async write_file({ id: aid, path, content, encoding = "utf8", base }) {
      need(aid, "id"); need(path, "path");
      if (typeof content !== "string") throw new ToolError("content must be text");
      if (encoding !== "utf8" && encoding !== "base64") throw new ToolError(`encoding is utf8 or base64, not ${JSON.stringify(encoding)}`);
      const body = encoding === "base64" ? fromBase64(content, "content") : Buffer.from(content, "utf8");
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
      return pretty({ ...rest, base: seen.wrote(aid, path, contentHash(body)), url: artifactLink(aid) });
    },

    async edit_file({ id: aid, path, edits }) {
      need(aid, "id"); need(path, "path");
      if (!Array.isArray(edits) || !edits.length) throw new ToolError('edits is a list with at least one edit, e.g. [{"find": "old words", "replace": "new words"}]');
      const a = await getArtifact(aid);
      if (a.type === "doc" && /\.md$/.test(path)) throw new ToolError("a doc's text is changed with edit_doc");
      if (a.type === "code") throw new ToolError("a code render is changed with edit_code");
      for (let tries = 0; ; tries++) {
        const cur = await readBytes(aid, path);
        if (cur == null) throw new ToolError(`no file ${path} in ${aid}; list_files shows its files`);
        if (cur.includes(0) || !isUtf8(cur)) throw new ToolError(`${path} isn't text; write_file replaces it`);
        const was = cur.toString("utf8"), now = replaceIn(was, edits, path), body = Buffer.from(now, "utf8");
        if (now === was) return pretty({ path, changed: 0, note: "it says that already" });
        try { await writeBytes(aid, path, body, contentHash(cur)); } catch (e) {
          if (isStale(e) && tries < 4) continue;       // the user wrote in between: the edits go on what it says now
          throw e;
        }
        seen.advance(aid, path, contentHash(cur), contentHash(body));
        const board = a.type === "design" && /([^/]+\.dc\.html)$/.exec(path)?.[1];
        return pretty({ path, changed: edits.length, base: contentHash(body), url: artifactLink(aid, board ? `#artboard-${enc(board)}` : "") });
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
      if (same) throw new ToolError(`board ${same} is already there; use update_board to change it`);
      if ((await readBytes(args.id, dir + file))?.length) throw new ToolError(`${dir + file} is already there, though not on the canvas; read it with read_file, or pick another name`);
      const page = pageFor(c, args.page);
      const spot = freeSpot(c, page);
      const b = boardPatch({ ...args, x: args.x ?? spot.x, y: args.y ?? spot.y }, { page });
      if (b.title == null) b.title = file.replace(/\.dc\.html$/, "");
      const html = boardHtml(args.html, b.w, b.h);
      await ops(a.id, [{ op: "board.add", file, entry: b, html }]);
      seen.wrote(a.id, dir + file, contentHash(html));
      return pretty({ board: file, ...b, url: artifactLink(a.id, `#artboard-${enc(file)}`), ...(html.includes("support.js") ? {} : { note: "this file does not load ./support.js, so <helmet> and links between boards will not work in it" }) });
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
      const { c, a } = await loadCanvas(args.id);
      if (!c.boards[file]) throw new ToolError(`no board ${file}`);
      await ops(a.id, [{ op: "board.remove", file }]);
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
  Object.assign(handlers, makeDashTools({ client, artifactLink, agent, ToolError, seen }).handlers);
  Object.assign(handlers, makeHomeTools({ client, link, ToolError }).handlers);
  Object.assign(handlers, makeFileTools({ client, link, agent, platform, ToolError }).handlers);
  Object.assign(handlers, makeDsTools({ client, artifactLink, agent, ToolError, platform, seen }).handlers);
  Object.assign(handlers, makeRuntimeTools({ client, artifactLink, ToolError }).handlers);
  Object.assign(handlers, makeCodeTools({ client, artifactLink, agent, ToolError }).handlers);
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
        note: "Boards pick a tweak up with var(--name, fallback); toggles and selects also set data-name on <html>.",
      });
    },

    async list_comments({ id: aid, status = "open" }) {
      const q = new URLSearchParams({ status, as: "agent" });
      if (aid) q.set("id", aid);
      const list = await client.call("GET", `/api/comments?${q}`);
      return pretty(list.map(withLink));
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

  return { list: TOOLS, call, run, has };
}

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
