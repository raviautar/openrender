// OpenRender MCP tools: what an agent can do, as tool definitions and their handlers. Every handler
// talks to the server's HTTP API, so each write goes through the same store as the browser and the CLI,
// and every open page updates live. No dependencies.
//
// makeTools({client, link, agent}) -> {list: [tool definitions], run(name, args) -> MCP content, call(name, args) -> its text}
//   client.call(method, path, body?, {raw?, type?, file?})   the HTTP API (see lib/http.mjs); file: {body, name, left}
//   link(path)                                        a link people can open, e.g. link("/a/<id>")
//   agent()                                           the name replies are signed with (the MCP client's name)

import { selectedNow } from "./selected.mjs";
import { userOn } from "./user-on.mjs";
import crypto from "node:crypto";
import { replacedList } from "../lib/unseen-words.mjs";
import { nothingIn } from "../lib/parts.mjs";
import { AsyncLocalStorage } from "node:async_hooks";
import { isUtf8 } from "node:buffer";
import { shown } from "./show-file.mjs";
import { STICKY_FILLS, NOTE_KINDS, noteSet, newNote, checkNote, ends, changeSet, kindOf as noteKind } from "./notes.mjs";
import { boardIn, pageIn, slideIn, pick, listed } from "./parts.mjs";
import { makeCopier } from "./copy.mjs";
import { OPS_TOOLS, makeOpsTools, noteCanvasWords } from "./ops-tools.mjs";
import { HOW, READS } from "./how.mjs";
import { SKILL_TOOL, SKILL_OF, readSkill, asCall } from "./skill-tool.mjs";
import { nextStep } from "./next-step.mjs";
import { wordsDrawn } from "./words-drawn.mjs";
import { KIND, kindWords, giveLink } from "./kinds.mjs";
import { nearText, spotsOf, looseSpots } from "../viewer/near-text.js";
export { STICKY_FILLS, NOTE_KINDS };
export { downloaded } from "./file-tools.mjs";
import { spawn } from "node:child_process";
import { BOARD_TOOLS, makeBoardTools } from "./board-tools.mjs";
import { DOC_TOOLS, makeDocTools } from "./doc-tools.mjs";
import { CHANGE_TOOLS, makeChangeTools } from "./change-tools.mjs";
import { localTime } from "./when.mjs";
import { SLIDE_TOOLS, makeSlideTools } from "./slide-tools.mjs";
import { TURN_TOOLS, makeTurnTools } from "./turn-tools.mjs";
import { SHEET_TOOLS, makeSheetTools } from "./sheet-tools.mjs";
import { DASH_TOOLS, makeDashTools } from "./dash-tools.mjs";
import { DS_TOOLS, makeDsTools, sheetSystemLine, DASH_ON } from "./ds-tools.mjs";
import { RUNTIME_TOOLS, makeRuntimeTools } from "./runtime-tools.mjs";
import { CODE_TOOLS, makeCodeTools, linesIn } from "./code-tools.mjs";
import { MOTION_TOOLS, makeMotionTools, motionFile, motionBrief, timesToSee, warned } from "./motion-tools.mjs";
import { kindOf } from "../viewer/code-kinds.js";
import { languageOf } from "../viewer/code-langs.js";
import { HOME_TOOLS, makeHomeTools } from "./home-tools.mjs";
import { makeSeen, baseArg, MEANT, isStale, staleText, goneText, unreadText, whoChanged } from "./seen.mjs";
import { readArgs, nearest } from "./args.mjs";
import { say } from "./say.mjs";
import { localFile, mediaIn } from "./local-file.mjs";
import { contentHash } from "../lib/base.mjs";
import { BLANK_BOARD, merge, normalize, pageOfItem } from "../viewer/canvas-ops.js";
import { FILE_TOOLS, makeFileTools } from "./file-tools.mjs";
import { COMMENT_TOOLS, makeCommentTools } from "./comment-tools.mjs";
import { takeUpload } from "./upload.mjs";

export class ToolError extends Error {}

const enc = encodeURIComponent;
// How many versions the artifact keeps (list_versions lists them).
async function versionCount(client, aid) { try { return (await client.call("GET", `/api/artifacts/${enc(aid)}/versions`)).length; } catch { return 0; } }
// When the user last opened it and what changed after that, version by version (by whom, what), so an agent coming to
// it later can say what is new to them without guessing a date.
async function sinceOpened(client, a, when) {
  if (!a.openedAt) return { userOpened: "never" };
  let list = [];
  try { list = await client.call("GET", `/api/artifacts/${enc(a.id)}/versions?read=0`); } catch { return { userOpened: when(a.openedAt) }; }
  const after = list.filter((v) => Date.parse(v.at) > Date.parse(a.openedAt));
  const who = (v) => [...new Set((v.authors?.length ? v.authors : [v.author]).filter(Boolean).map((x) => x.name + (x.kind === "agent" ? " (agent)" : "")))].join(", ");
  return { userOpened: when(a.openedAt), changedSince: after.length ? [...after.slice(0, 8).map((v) => ({ at: when(v.at), by: who(v), ...(v.changes ? { changes: v.changes } : {}) })), ...(after.length > 8 ? [`${after.length - 8} more before those: list_versions`] : [])] : "nothing" };
}
const encPath = (p) => String(p).split("/").map(enc).join("/");
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const shortId = (n = 10) => [...crypto.randomBytes(n)].map((b) => B58[b % 58]).join("");

const TYPES = ["design", "whiteboard", "doc", "slides", "sheet", "data", "design-system", "code", "motion"];
const BOARD_GAP = 80;                         // between boards in a row
const MOTION_PATH = /^(\.?\/)*project\/+motion\.json$/i;
const THEME_CSS = /^(\.?\/)*project\/+theme\.css$/i;
const BOARD_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;

// ---------- schemas

const id = { type: "string" };
const num = (description) => ({ type: "number", description });
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

const px = { type: "number" };
const boardFields = {
  html: str("The screen's markup, its styles in <helmet><style>...</style></helmet>, or a whole board file (<!doctype html>, <script src=\"./support.js\">, <x-dc>)."),
  x: px, y: px,
  w: num("A phone 390, a web page 1280 to 1440."), h: num("A phone 844, a page's first screen 800 to 900."),
  title: str("The name above it."),
  page: str("A page id; else the first."),
  interactive: { type: "boolean", description: "It links to other boards: Play can walk it." },
  radius: px,
};

const noteFields = {
  page: str("A page id; else the first."),
  x: num("Left edge, or where an arrow or line starts."), y: px,
  text: str("sticky, title, and a label in a rect or oval. \"• \" starts a bullet."),
  w: num("sticky: 240."), h: px,
  src: str("image: assets/<name>, put there with write_file."), alt: { type: "string" },
  size: num("The words': sticky 16, title 75, label 20."), maxW: num("title: where it wraps."),
  fill: str(`sticky: ${STICKY_FILLS.join(", ")}. rect, oval: those or a CSS colour.`),
  x2: num("arrow, line: the end; an arrow's head is here."), y2: px,
  from: str("arrow, line: what the start follows: \"n:<note id>\" or \"b:<board file>\"."), to: { type: "string" },
  d: str("pen: an SVG path from (x, y)."),
  color: str("The words', the stroke's, or a shape's border's."), width: px,
  bold: { type: "boolean" }, italic: { type: "boolean" },
};

// What a note can do without.
const OFF = ["fill", "color", "width", "from", "to"];

export const TOOLS = [
  {
    name: "list_artifacts",
    description: "The artifacts, last changed first, with links.",
    inputSchema: obj({
      type: { type: "string" },
      folder: str("Id or name."),
      limit: px,
    }),
  },
  {
    name: "create_artifact",
    description: "Make an artifact; give the user its link at once, they see it fill. A web page, React, SVG, Mermaid, 3D part, code file: create_code.",
    inputSchema: obj({
      type: { type: "string", enum: ["design", "whiteboard", "doc", "slides", "sheet", "dashboard", "design-system", "motion"] },
      title: { type: "string" },
      about: str("What it shows, a line."),
      motion: { type: "object", description: "Its first file." },
      design_system: { type: ["string", "null"], description: "Its id; else the user's default; null: none." },
      made_from: { type: "string" },
    }, ["type"]),
    reads: { type: { type: "string", enum: ["design", "whiteboard", "doc", "slides", "sheet", "dashboard", "data", "design-system", "code", "html", "react", "svg", "mermaid", "motion"] }, kind: { type: "string", enum: ["html", "react", "svg", "mermaid", "part", "code"] }, language: { type: "string" } },
  },
  {
    name: "get_artifact",
    description: "An artifact's title, times, folder, files, sizes, parts.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "rename_artifact", also: "organize_artifact",
    description: "Give an artifact a new title.",
    inputSchema: obj({ id, title: { type: "string" } }, ["id", "title"]),
  },
  {
    name: "duplicate_artifact",
    description: "Copy an artifact, a read-only one too, to edit.",
    inputSchema: obj({ id, title: { type: "string" } }, ["id"]),
  },
  {
    name: "delete_artifact",
    description: "Move an artifact to the trash: only when the user asks, or one you made.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "open_url",
    description: "The link to an artifact or part of it.",
    inputSchema: obj({
      id, page: { type: "string" }, board: { type: "string" }, slide: { type: "string" }, tab: { type: "string" }, item: { type: "string" },
      play: { type: "boolean", description: "A board as a prototype." },
      open: { type: "boolean", description: "In the user's browser too." },
    }, ["id"]),
  },
  {
    name: "list_files", also: "get_artifact",
    description: "An artifact's files with their sizes.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "read_file",
    description: "One file of an artifact, with its base. A design's boards: project/<name>.dc.html.",
    inputSchema: obj({ id, path: { type: "string" } }, ["id", "path"]),
  },
  {
    name: "write_file",
    description: "Write a whole file; one that is there, read first. Part of one: edit_file.",
    inputSchema: obj({
      id, path: str("assets/logo.png..."),
      content: { type: "string" },
      encoding: { type: "string", enum: ["utf8", "base64"] },
      from: str("Or a file's path on this computer."),
      base: baseArg("the file", "read_file"),
    }, ["id", "path"]),
  },
  {
    name: "edit_file",
    description: "Find and replace in a text file as it is now; all or none. A board: project/<name>.dc.html, a slide project/<file>, a deck's theme project/theme.css, a dashboard's page project/files/index.html.",
    inputSchema: obj({
      id, path: { type: "string" },
      edits: { type: "array", items: obj({ find: str("Exact, there once unless all."), replace: { type: "string" }, all: { type: "boolean" } }, ["find", "replace"]) },
    }, ["id", "path", "edits"]),
  },
  {
    name: "get_canvas",
    description: "A design's pages, boards and notes.",
    inputSchema: obj({ id, page: str("Only this page.") }, ["id"]),
  },
  {
    name: "add_board", also: "design_ops",
    description: "Add a board (one screen or web page) to a design, right of the last unless you give x and y. Give html, w and h, or copy_of.",
    inputSchema: obj({ id, name: str("Its file name, e.g. Home. Other boards link to it with <a href=\"Home.dc.html\">."), ...boardFields, copy_of: str("The board to copy."), from: str("Its design, if another.") }, ["id", "name"]),
  },
  {
    name: "update_board", also: "design_ops",
    description: "Change a board: only the fields you give, as add_board has them. html replaces the file: read it first. Part of it: edit_file.",
    inputSchema: obj({ id, name: { type: "string" }, ...Object.fromEntries(Object.entries(boardFields).map(([k, { type }]) => [k, { type }])), base: baseArg("the board's file", "read_file") }, ["id", "name"]),
  },
  {
    name: "remove_board", also: "design_ops",
    description: "Remove a board from a design, its file too.",
    inputSchema: obj({ id, name: { type: "string" }, base: str("Only after a refusal, when the user still wants it gone: from read_file.") }, ["id", "name"]),
  },
  {
    name: "add_note", also: "design_ops",
    description: "Add a note to a design: a sticky, a title (above boards), an arrow, a line, a shape, a pen stroke or a picture. design_ops changes and removes them.",
    inputSchema: obj({ id, kind: { type: "string", enum: NOTE_KINDS }, ...noteFields }, ["id", "kind", "x", "y"]),
  },
  {
    name: "update_note", also: "design_ops",
    description: "Change a note: only the fields you give, as add_note has them; null takes one off (a fill, an arrow's from).",
    inputSchema: obj({ id, note: { type: "string" }, ...Object.fromEntries(Object.entries(noteFields).map(([k, { type }]) => [k, { type: OFF.includes(k) ? [type, "null"] : type }])) }, ["id", "note"]),
  },
  {
    name: "remove_note", also: "design_ops",
    description: "Remove a note from a design's canvas.",
    inputSchema: obj({ id, note: { type: "string" } }, ["id", "note"]),
  },
  {
    name: "add_page",
    description: "Add a page to a design or whiteboard, or a copy of one.",
    inputSchema: obj({ id, name: { type: "string" }, parent: str("Whiteboard: the page above."), copy_of: { type: "string" }, from: { type: "string" } }, ["id", "name"]),
  },
  {
    name: "move_page", also: "rename_page",
    description: "Move a page of a design or a whiteboard, with its subpages.",
    inputSchema: obj({
      id, page: { type: "string" }, at: num("Its place among its siblings, from 0."),
      parent: { type: ["string", "null"], description: "Whiteboards: the page to put it under; null for the top level." },
    }, ["id", "page"]),
  },
  {
    name: "rename_page",
    description: "Rename or move a page of a design or whiteboard, or rename a doc's tab.",
    inputSchema: obj({ id, page: { type: "string" }, name: { type: "string" }, at: num("Its place, from 0."), parent: { type: ["string", "null"], description: "Whiteboard: the page above." } }, ["id", "page"]),
  },
  {
    name: "remove_page",
    description: "Remove a page of a design or whiteboard, or a doc's tab: only when the user asks, or one you made.",
    inputSchema: obj({ id, page: { type: "string" }, force: { type: "boolean", description: "With what is on it." }, base: str(`A tab's. ${MEANT}`) }, ["id", "page"]),
  },
  {
    name: "get_tweaks",
    description: "A design's tweaks: your values and the user's.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "set_tweaks",
    description: "Give the user controls over a design (a colour, a radius, dark mode); replaces the list, keeps their values. Each sets --<id> on every board (var(--accent, #2f6bff)); a toggle 1 or 0.",
    inputSchema: obj({ id, tweaks: { type: "array", description: "{id, type: color|number|select|toggle|text, value, label?, min?, max?, options?}" } }, ["id", "tweaks"]),
    reads: {
      tweaks: {
        type: "array",
        items: obj({
          id: { type: "string" }, label: { type: "string" },
          type: { type: "string", enum: ["color", "number", "select", "toggle", "text"] },
          value: { description: "Where it starts." },
          var: str("Another name for the variable."),
          min: px, max: px, step: px, unit: { type: "string" },
          options: { type: "array", description: "select: texts or {label, value}." },
          description: { type: "string" },
        }, ["id", "type", "value"]),
      },
    },
  },
  ...OPS_TOOLS,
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
  ...COMMENT_TOOLS,
  {
    name: "list_comments",
    description: "Comments and chat messages: where each sits, its messages, status (open; answered; asked: the user's turn; resolved), a link. When asked: make the change where each sits, reply_to_comment, and leave the thread for the user to resolve.",
    inputSchema: obj({ id: str("Only this artifact."), status: { type: "string", enum: ["open", "resolved", "all"], description: "open (default): not resolved, and chat not answered yet." } }),
  },
  {
    name: "reply_to_comment",
    description: "Answer a comment or chat message: one or two plain lines on what you changed.",
    inputSchema: obj({ id, thread: { type: "string" }, text: { type: "string" }, resolve: { type: "boolean", description: "only when the user asks you to (text optional); false reopens." } }, ["id", "thread"]),
  },
  {
    name: "resolve_comment", also: "reply_to_comment",
    description: "Resolve a comment if asked, or open it again.",
    inputSchema: obj({ id, thread: { type: "string" }, resolved: { type: "boolean", description: "false opens it again." } }, ["id", "thread"]),
  },
];

// ---------- the handlers

// A path that climbs out ("..", "//") would reach another artifact once the address is worked out.
// calls: the tool call under way ({confirm, replaced, refused}), for what a write would take away of the user's
// (lib/unseen.mjs): its confirm goes along, and what the server says of it is kept for the answer.
function checkedClient(client, calls) {
  return { ...client, async call(method, p, ...rest) {
    const at = p.split(/[?#]/)[0], c = calls.getStore();
    if (new URL(p, "http://x").pathname !== at) throw new ToolError(`a path starts at assets/ or project/, without "." or ".." in it, like assets/logo.png; ${JSON.stringify(at.includes("/files/") ? at.slice(at.indexOf("/files/") + 7) : at.replace(/^\/api\/artifacts\//, ""))} doesn't. get_artifact lists the files`);
    // call: all a tool writes in one go is one write to undo_change.
    if (c && method !== "GET") p += `${p.includes("?") ? "&" : "?"}call=${c.call}${c.confirm ? `&confirm=${enc(c.confirm)}` : ""}`;
    try {
      const r = await client.call(method, p, ...rest);
      if (c && Array.isArray(r?.replaced)) c.replaced.push(...r.replaced);
      return r;
    } catch (e) {
      if (c && e?.data?.confirm) c.refused = e.message;
      if (e?.data?.gone && /^no artifact \S+$/.test(e.message)) e.message += e.data.trashed ? "; it is in the trash: restore_artifact with this id brings it back, if the user wants it" : e.data.forGood ? "; it was deleted for good" : "; search_artifacts finds one by its words, list_artifacts lists them";
      throw e;
    }
  } };
}

export function makeTools({ client, link, agent = () => "Agent", platform = process.platform, opener = defaultOpener, person = () => "me" }) {
  const calls = new AsyncLocalStorage();
  client = checkedClient(client, calls);
  const seen = makeSeen();
  const when = platform === "hosted" ? (t) => t : localTime; // the site's clock is nobody's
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
  async function readBytes(aid, p, shows = false) {
    try { return await client.call("GET", `/api/artifacts/${enc(aid)}/files/${encPath(p)}${shows ? "?read=1" : ""}`, null, { raw: true }); } catch (e) {
      if (/^no file /.test(e.message)) return null;
      throw e;
    }
  }
  // A folder of this computer as from: its pictures, fonts, sounds and videos, each written as by itself, so one that is
  // there already and wasn't read stays as it is, and is named.
  const MANY = 60;
  let lastFolder = null;
  async function writeFolder(aid, path, { at, names, others }) {
    const into = String(path).trim().replace(/^\.?\/+/, "").replace(/\/*$/, "/");
    if (/\.[a-z0-9]{2,5}\/$/i.test(into)) throw new ToolError(`${at} is a folder: give path as a folder too ("assets/"), or from as one file`);
    // A design's boards, drafted as files: into project/ they go in by folder too, and one that is on no canvas yet is said.
    const boards = others.filter((n) => /\.dc\.html$/.test(n));
    if (boards.length && /^project\/$/.test(into) && (await getArtifact(aid)).type === "design") { names = [...names, ...boards]; others = others.filter((n) => !boards.includes(n)); }
    if (!names.length) throw new ToolError(`${at} holds no picture, font, sound or video${others.length ? ` (it holds ${listed(others.slice(0, 5))}); name a file of another kind by itself` : ""}`);
    if (names.length > MANY) throw new ToolError(`${at} holds ${names.length} pictures, fonts, sounds and videos, more than ${MANY}: name the ones you mean, one by one, or put them in a folder of their own`);
    const wrote = [], not = [];
    for (const n of names) {
      try { await handlers.write_file({ id: aid, path: into + n, from: `${at}/${n}` }); wrote.push(n); } catch (e) {
        if (!(e instanceof ToolError) || (!wrote.length && n === names.at(-1))) throw e;
        not.push(`${n}: ${e.message}`);
      }
    }
    if (!wrote.length) throw new ToolError(not[0].replace(/^[^:]*: /, ""));
    const off = boards.length ? await loadCanvas(aid, { write: false }).then(({ c }) => wrote.filter((n) => boards.includes(n) && !c.boards[n]), () => []) : [];
    const kind = into === "assets/" ? (await getArtifact(aid).catch(() => null))?.type : null;
    return pretty({ written: wrote.length, in: into, files: wrote, ...(not.length ? { not_written: not } : {}), ...(others.length ? { left_out: `${listed(others.slice(0, 8))}: only pictures, fonts, sounds and videos go in by folder` } : {}), ...(off.length ? { not_on_the_canvas: `${listed(off)}: design_ops board.add {name, w, h} without html puts ${off.length === 1 ? "it" : "each"} there` } : {}), ...(kind === "design" ? { in_a_board: '<img src="../assets/<file>">' } : kind === "slides" ? { in_a_slide: '<img src="../assets/<file>">' } : kind === "motion" ? { in_the_animation: '"src": "assets/<file>"' } : {}), url: artifactLink(aid) });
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
    return Object.keys(c.boards).some((f) => dir + f === path) ? {} : { note: "The user doesn't see this file: it isn't a board on the canvas. design_ops board.add {name, w, h, html} puts a screen or a page there." };
  }
  // A path that isn't there, with the one that was probably meant.
  async function noFile(aid, p) {
    const all = (await client.call("GET", `/api/artifacts/${enc(aid)}/files`).catch(() => [])).map((f) => f.path ?? f), name = String(p).split("/").pop();
    const same = all.filter((f) => f.split("/").pop() === name), near = same.length === 1 ? same[0] : same.length ? null : nearest(p, all);
    return `no file ${p} in ${aid}${same.length > 1 ? `; there are ${same.slice(0, 5).join(", ")}` : near ? `; did you mean ${near}?` : "; get_artifact shows its files"}`;
  }

  // A design's canvas, for changing: refuses read-only canvases and other types with a plain message.
  // read: what of it the agent is shown.
  async function loadCanvas(aid, { write = true, read = null } = {}) {
    const a = await getArtifact(aid);
    if (a.type !== "design") throw new ToolError(`${aid} is a ${a.type}; this tool works on designs`);
    if (write && a.readOnly) throw new ToolError(`${aid} is a pulled canvas and read-only; duplicate_artifact makes an editable copy`);
    const index = a.index || "project/canvas.json";
    let c, raw;
    if (read) await client.call("GET", `/api/artifacts/${enc(aid)}/canvas?read=${enc(read)}`);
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

  // 80 px right of the right-most board or note on the page (on none of them), level with the last board added.
  function freeSpot(c, pageId) {
    const on = boardsOn(c, pageId).filter(({ b }) => isNum(b.x) && isNum(b.y) && isNum(b.w));
    if (!on.length) return { x: 0, y: 0 };
    const notes = Object.values(c.notes || {}).filter((n) => n && isNum(n.x) && pageOf(c, n) === pageId).map((n) => Math.max(n.x + (isNum(n.w) ? n.w : 0), isNum(n.x2) ? n.x2 : -Infinity));
    const right = Math.max(...on.map(({ b }) => b.x + b.w), ...notes);
    return { x: right + BOARD_GAP, y: on[on.length - 1].b.y };
  }

  // Where a render's files are on this computer, for a user who asks (an agent that doesn't know makes a copy nobody asked
  // for): {at: {folder}, says: a sentence on it}. Nothing on the hosted site, or on a server elsewhere (lib/http.mjs storage).
  async function placeOf(id) {
    let folder = null;
    if (platform !== "hosted") try { folder = (await client.call("GET", `/api/artifacts/${enc(id)}/storage`)).folder; } catch {}
    return folder ? { at: { folder }, says: " Its files are in folder, if the user asks where it is; change them only with these tools." } : { at: {}, says: "" };
  }

  // The file of a board by its name: "Wrong code" is Wrong-code.dc.html, "Café / 2" is Cafe-2.dc.html; its title is the
  // name as it was given. A path ("../x", "/x") is no name.
  function boardFile(name) {
    need(name, "name");
    const said = String(name).trim().replace(/\.dc\.html$/i, ""), base = BOARD_NAME.test(said) || /^[\/\\]|(^|[\/\\])\.\.([\/\\]|$)/.test(said) ? said : said.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[^A-Za-z0-9]+|-+$/g, "").slice(0, 80);
    if (!BOARD_NAME.test(base)) throw new ToolError(`bad board name ${JSON.stringify(name)}: use letters, digits, dot, dash or underscore, e.g. Home or Sign-up`);
    return base + ".dc.html";
  }

  const boardTitle = (name) => String(name).trim().replace(/\.dc\.html$/i, "");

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

  const copier = makeCopier({ client, agent, ToolError });
  const refuse = (m) => { throw new ToolError(m); };
  // A lock refuses, and says the way on.
  const lockedSays = (e, what, key) => (/ is locked$/.test(e.message) ? new ToolError(`Nothing was changed: ${what} ${key} is locked. Only when the user asks, unlock it: design_ops {ops: [{"op": "${what}.update", "${what === "board" ? "file" : "id"}": "${key}", "set": {"locked": false}}]}`) : e);

  // The part of an artifact a link opens, as its page reads it (fromHash and the like in viewer/): checked to be there, for a
  // link that leads nowhere looks like a good one.
  const PARTS = { design: ["board", "page"], whiteboard: ["item", "page"], slides: ["slide"], doc: ["tab"], sheet: ["tab"] };
  async function hashOf(a, want, play) {
    const given = Object.keys(want).filter((k) => want[k] != null && want[k] !== ""), has = PARTS[a.type] || [], at = `/api/artifacts/${enc(a.id)}`;
    const strange = given.find((k) => !has.includes(k));
    if (strange) throw new ToolError(`${a.id} is ${kindWords(a.type)}, which has no ${strange} to link to${has.length ? `; it takes ${has.join(" or ")}` : ""}`);
    if (!given.length) return "";
    const on = (pages, it, what) => { if (want.page != null && pageIn(pages, want.page, refuse) !== it) throw new ToolError(`that ${what} is on page ${it}, not ${want.page}; leave page out`); };
    if (a.type === "design") {
      const { c } = await loadCanvas(a.id, { write: false });
      if (!want.board) return `#page-${enc(pageIn(c.pages, want.page, refuse))}`;
      const file = boardIn(c, want.board, refuse);
      on(c.pages, pageOfItem(c, c.boards[file]), "board");
      return play ? `#play-${enc(file.replace(/\.dc\.html$/, ""))}` : `#artboard-${enc(file)}`;
    }
    if (a.type === "whiteboard") {
      const { board: b } = await client.call("GET", `${at}/board`);
      if (!want.item) return `#page-${enc(pageIn(b.pages, want.page, refuse))}`;
      if (!Object.hasOwn(b.items, want.item)) throw new ToolError(`no item ${want.item}; get_whiteboard shows them`);
      on(b.pages, b.items[want.item].page ?? b.pages[0].id, "item");
      return `#item-${enc(want.item)}`;
    }
    if (a.type === "slides") return `#slide-${enc(slideIn((await client.call("GET", `${at}/deck`)).deck.slides, want.slide, refuse).id)}`;
    if (a.type === "doc") return `#tab=${enc(pick(want.tab, (await client.call("GET", `${at}/doc`)).tabs, "tab", refuse, (t) => [t.id, t.title]).id)}`;
    const tab = pick(want.tab, (await client.call("GET", `${at}/sheet/info`)).sheets, "tab", refuse);
    if (tab.hidden) throw new ToolError(`the tab ${tab.name} is hidden, so a link can't open it`);
    return `#sheet=${enc(tab.id)}`;
  }

  const has = (name) => typeof name === "string" && Object.hasOwn(handlers, name);
  // The whiteboard this connection worked on last, while nothing else came after: what a new artifact may be made from
  // when the call names none (create_artifact made_from). The server says so (the whiteboard's page, Related) only once
  // the new one holds what the whiteboard is about. The hosted site's calls each stand alone: there an agent names it.
  let onBoard = null;
  const BOARD_TOOLS = new Set(["get_whiteboard", "add_items", "update_items", "whiteboard_ops"]);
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
        id: a.id, type: a.type, title: a.title, ...(a.icon ? { icon: a.icon } : {}), updatedAt: when(a.updatedAt), pinned: a.pinned,
        ...(a.type === "code" ? { kind: a.kind, language: a.language } : {}),
        ...(a.session ? { madeIn: a.session } : {}), ...(a.folder ? { folder: a.folder } : {}), ...(a.archivedAt ? { archived: true } : {}),
        ...(a.readOnly ? { readOnly: true } : {}), url: artifactLink(a.id),
      })));
    },

    async create_artifact({ type, title, about, kind, language, motion, design_system: system, made_from: from }) {
      need(type, "type");
      const guess = from == null && onBoard && Date.now() - onBoard.at < 3600000 ? onBoard.id : null;
      if (type === "animation") type = "motion";
      if (motion != null && type !== "motion") throw new ToolError("motion goes with type motion");
      const makes = [], file = motion == null ? null : motionFile(motion, ToolError, makes);      // a file that isn't right makes nothing
      const isCode = type === "code" || !!kindOf(type);
      if (!isCode && (kind != null || language != null)) throw new ToolError("kind and language are for create_code: a web page, a React component, an SVG, a Mermaid diagram, a 3D part or a code file");
      if (language != null && !languageOf(language)) throw new ToolError(`unknown language ${JSON.stringify(language)}; give a name or an extension, like python or .py`);
      let a = await client.call("POST", "/api/artifacts", { type, ...(title == null ? {} : { title }), ...(typeof about === "string" ? { about } : {}), ...(kind == null ? {} : { kind }), ...(language == null ? {} : { language }), ...(system === undefined ? {} : { designSystem: system }), ...(from == null ? {} : { from }), ...(guess ? { fromGuess: guess } : {}) });
      const place = await placeOf(a.id);
      if (a.type === "code") {
        const c = await client.call("GET", `/api/artifacts/${enc(a.id)}/code`);
        return pretty({ id: a.id, type: a.type, kind: c.kind, language: c.language, title: a.title, hash: c.hash, url: artifactLink(a.id), ...place.at, tell: `${giveLink(artifactLink(a.id))}; the page updates live while you work. Write its text with edit_code {code} and this hash as base.${place.says}` });
      }
      if (a.type === "motion") {
        let m = await client.call("GET", `/api/artifacts/${enc(a.id)}/motion`);
        if (file) {
          try { await animations.bakeAll(a.id, file, makes); m = await client.call("PUT", `/api/artifacts/${enc(a.id)}/motion`, { motion: file, base: m.hash, as: "agent", name: agent() || "Agent", client: "mcp" }); } catch (e) { throw new ToolError(`Made ${a.id} (${artifactLink(a.id)}), but its file wasn't written: ${e.message}. Write it with write_motion.`); }
        }
        return pretty({ id: a.id, type: a.type, title: a.title, base: seen.wrote(a.id, "project/motion.json", m.hash), ...(file ? { length: m.length, scenes: m.scenes } : {}), ...(m.warnings ? { warnings: warned(m.warnings) } : {}), ...(file ? { look_at_times: timesToSee(file) } : {}), ...(a.designSystem ? { designSystem: a.designSystem, build_with: "Its colours and type come from this design system: var(--ground), var(--ink), var(--muted), var(--accent), fonts heading and body, and every other name get_motion lists." } : {}), url: artifactLink(a.id), ...place.at, tell: `${giveLink(artifactLink(a.id))}; the page updates live while you work.${place.says} ${file ? `${m.warnings ? "Put the warnings right, then look" : "Nothing looks wrong on paper. Look"} at it: look_at with these times.` : "Write it with write_motion."}` });
      }
      if (system && a.designSystem !== system) a = await client.call("PATCH", `/api/artifacts/${enc(a.id)}`, { designSystem: system });      // a server that makes renders its own way
      return pretty({ id: a.id, type: a.type, title: a.title, url: artifactLink(a.id), ...place.at, ...(a.designSystem ? { designSystem: a.designSystem, build_with: a.type === "doc" ? "It uses this design system: its headings and words show in the system's fonts and its links in its accent. Write Markdown as usual." : a.type === "sheet" ? await sheetSystemLine(client, a.id) : a.type === "data" ? `It uses this design system: ${DASH_ON}` : a.type === "whiteboard" ? `It uses this design system: a fill or color can be var(--name) of its colours, and its words are in the system's font. Its names: get_design_system ${a.designSystem}.` : `It uses this design system${system === undefined ? ", the user's default for new ones" : ""}: read it with get_design_system ${a.designSystem} and build with its var(--name) tokens, type classes and components' classes (a component's markup: path api/components/<Comp>.md).` } : {}), tell: `${giveLink(artifactLink(a.id))}; the page updates live while you work.${place.says}${a.type === "sheet" ? ` A file of theirs goes into this one: import_file with id ${a.id}.` : ""}` });
    },

    async get_artifact({ id: aid }) {
      need(aid, "id");
      const a = await client.call("GET", `/api/artifacts/${enc(aid)}?read={"title":1}`);
      const files = await client.call("GET", `/api/artifacts/${enc(aid)}/files`);
      const out = { ...a, url: artifactLink(aid), ...(await placeOf(aid)).at, files };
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
      const was = (await getArtifact(aid)).title, a = await client.call("PATCH", `/api/artifacts/${enc(aid)}`, { title, ...as() });
      return pretty({ id: a.id, title: a.title, was, url: artifactLink(a.id) });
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
      return `Moved ${aid} to the trash. restore_artifact {id: "${aid}"} brings it back.`;
    },

    async open_url({ id: aid, play, open, ...want }) {
      const a = await getArtifact(aid);
      if (play && !want.board) throw new ToolError("play needs a board: the board to play");
      const hash = await hashOf(a, want, play);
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
      let buf = await readBytes(aid, path, true);
      // a design system's files are named without project/ everywhere else
      if (buf == null && !path.startsWith("project/") && (await getArtifact(aid)).type === "design-system") { buf = await readBytes(aid, `project/${path}`, true); if (buf != null) path = `project/${path}`; }
      if (buf == null) { seen.note(aid, path, null); throw new ToolError(await noFile(aid, path)); }
      const note = `base: ${seen.note(aid, path, contentHash(buf))}`;
      return shown(buf, note);
    },

    async write_file({ id: aid, path, content, encoding = "utf8", from: local, base, upload }) {
      need(aid, "id"); need(path, "path");
      // the hosted site: a picture or font sent to the address import_file gave (mcp/upload.mjs)
      const folder = platform !== "hosted" && content == null ? mediaIn(local) : null;
      if (folder) return writeFolder(aid, path, folder);
      const up = platform === "hosted" && upload != null ? await takeUpload(client, upload, ToolError) : null;
      if (up && (content != null || local != null)) throw new ToolError("upload goes alone: the file is what was sent to it");
      if (!up && local == null && typeof content !== "string") throw new ToolError("content is needed: the file's text, or from: its path on this computer");
      if (local != null && content != null) throw new ToolError("give content or from, not both");
      if (MOTION_PATH.test(path) && (await getArtifact(aid)).type === "motion") throw new ToolError("Nothing was written: an animation is changed with edit_motion, or written whole with write_motion, which keep the user's edits. write_file puts its pictures, sounds and fonts in assets/");
      if (encoding !== "utf8" && encoding !== "base64") throw new ToolError(`encoding is utf8 or base64, not ${JSON.stringify(encoding)}`);
      const given = up ? up.buf : local != null ? localFile(local, { hosted: platform === "hosted", kind: "file", ToolError }) : encoding === "base64" ? fromBase64(content, "content") : Buffer.from(content, "utf8");
      const at = String(path).replace(/^project\//, ""), words = /\.svg$/i.test(at) ? await wordsDrawn({ [at]: given.toString("utf8") }, { who: person() }) : null;
      const body = words?.lines.length ? Buffer.from(words.files[at], "utf8") : given;
      const how = `Read it with read_file (path: ${JSON.stringify(path)})`;
      let from = base ?? seen.get(aid, path);
      const theme = THEME_CSS.test(path) && (await getArtifact(aid)).type === "slides", old = theme ? await readBytes(aid, path) : null;
      if (from == null) {
        const cur = await readBytes(aid, path);
        if (cur?.length && !cur.equals(body) && !nothingIn((await getArtifact(aid)).type, path, cur.toString("utf8"))) throw new ToolError(unreadText(path, how, "write_file", /^assets\//.test(path) ? "A new picture can take a name of its own instead." : ""));
        from = contentHash(cur);
      }
      let r;
      try { r = await writeBytes(aid, path, body, from); } catch (e) {
        if (isStale(e) && (await readBytes(aid, path).catch(() => "")) == null) { seen.note(aid, path, null); throw new ToolError(goneText(path, "write_file")); }
        if (isStale(e)) throw new ToolError(staleText(path, how, "write_file"));
        throw e;
      }
      if (up) await up.used();
      const { hash, ...rest } = r;
      // A board or a slide is in project/: it names a picture one folder up.
      const kind = /^assets\//.test(path) ? (await getArtifact(aid).catch(() => null))?.type : null;
      const use = kind === "design" ? { in_a_board: `<img src="../${path}">` } : kind === "slides" ? { in_a_slide: `<img src="../${path}">` } : kind === "motion" ? { in_the_animation: `"src": "${path}"` } : {};
      const ground = theme ? await slides.deck.groundOf(aid, old?.toString("utf8") || "", body.toString("utf8")) : {};
      // The second file from the same folder: said once that the rest can go in together (16 drawings took 16 calls).
      const dir = local != null && kind && lastFolder !== true ? String(local).trim().replace(/[^/\\]*$/, "") : null, beside = dir && dir === lastFolder ? mediaIn(dir) : null, more = beside?.names.length > 2 && beside.names.length <= MANY;
      if (dir) lastFolder = more || dir;
      // (an animation has a base of its own, and this file's was taken for it)
      const now = seen.wrote(aid, path, hash || contentHash(body));
      return pretty({ ...rest, ...use, ...(words?.lines.length ? { words: words.lines } : {}), ...(kind === "motion" ? {} : { base: now }), ...ground, ...(more ? { tip: `the ${beside.names.length} pictures and fonts of that folder go in with one call: path "assets/", from: ${JSON.stringify(beside.at)}` } : {}), ...(await unshown(aid, path)), url: artifactLink(aid) });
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
        const was = cur.toString("utf8"), { text: edited, places } = replaceIn(was, edits, path, changed ? "Somebody changed the file after you read it (list_changes says which agent, if it was one). " : "");
        // A slide's empty chart tag is drawn and an empty number from a sheet filled (viewer/chart-from.js, sheet-figures.js), as add_slide and write_slide do.
        const now = a.type === "slides" && /\.html$/.test(path) && /data-oa-(chart|from)/.test(edited) ? await slides.deck.withCharts(aid, (await slides.deck.deckOf(aid)).d, edited) : edited, body = Buffer.from(now, "utf8");
        if (now === was) return pretty({ path, changed: 0, note: "it says that already" });
        try { await writeBytes(aid, path, body, contentHash(cur)); } catch (e) {
          if (isStale(e) && tries < 4) continue;       // the user wrote in between: the edits go on what it says now
          throw e;
        }
        seen.advance(aid, path, contentHash(cur), contentHash(body));
        const board = a.type === "design" && /([^/]+\.dc\.html)$/.exec(path)?.[1];
        const ground = a.type === "slides" && THEME_CSS.test(path) ? await slides.deck.groundOf(aid, was, now) : {};
        return pretty({ path, changed: places, base: contentHash(body), ...ground, url: artifactLink(aid, board ? `#artboard-${enc(board)}` : "") });
      }
    },

    async get_canvas({ id: aid, page }) {
      const { c, a, index, raw } = await loadCanvas(aid, { write: false, read: page == null ? "1" : JSON.stringify({ page }) });
      const sys = await systemNote(a);
      // versions: how many the design keeps (list_versions lists them); not part of canvas.json
      const versions = a.readOnly ? 0 : await versionCount(client, aid);
      const head = sys ? sys + "\n" : "";
      if (page == null) noteCanvasWords(seen, aid, c.notes);
      const opened = a.readOnly ? {} : await sinceOpened(client, a, when);
      const picked = a.readOnly ? {} : await selectedNow(client, aid);
      // where he is looking: the page, and the board in the middle of his view (mcp/user-on.mjs)
      const on = a.readOnly ? null : await userOn(client, aid), looking = on ? { looking: on } : {};
      if (page == null) return head + pretty({ versions, ...opened, ...looking, ...picked, base: seen.note(aid, index, contentHash(raw)), ...c });
      const p = pageFor(c, page);
      const boards = Object.fromEntries(Object.entries(c.boards).filter(([, b]) => pageOf(c, b) === p));
      const notes = Object.fromEntries(Object.entries(c.notes).filter(([, n]) => n && pageOf(c, n) === p));
      noteCanvasWords(seen, aid, notes);
      return head + pretty({ versions, ...opened, ...looking, ...picked, ...c, boards, notes, order: c.order.filter((f) => boards[f]), noteOrder: c.noteOrder.filter((k) => notes[k]) });
    },

    async add_board(args) {
      const file = boardFile(args.name), isCopy = args.copy_of != null || args.from != null;
      if (isCopy ? args.html != null : typeof args.html !== "string" || !args.html.trim()) throw new ToolError(isCopy ? "copy_of copies a board as it is: leave html out, and change the copy after with edit_file" : "html is needed: the board's markup, or copy_of: a board to copy");
      for (const k of ["w", "h"]) if (!(isCopy && args[k] == null) && (!isNum(args[k]) || args[k] <= 0)) throw new ToolError(`${k} is needed: a number of pixels`);
      const { c, a, dir } = await loadCanvas(args.id);
      // "HOME" is "Home" on a Mac's disk, and a file nobody placed on the canvas may be there too.
      const same = Object.keys(c.boards).find((f) => f.toLowerCase() === file.toLowerCase());
      if (same) throw new ToolError(`board ${same} is already there. If you made it, update_board or edit_file changes it; if not (you weren't told of it, or another agent just added it), it is somebody's: look at it first, or give yours another name`);
      if ((await readBytes(args.id, dir + file))?.length) throw new ToolError(`${dir + file} is already there, though not on the canvas; read it with read_file, or pick another name`);
      const copy = isCopy ? await copier.board(a.id, args.copy_of, args.from, { a, c, dir }) : null;
      const page = args.page == null && copy?.entry.page ? copy.entry.page : pageFor(c, args.page);
      const spot = freeSpot(c, page);
      const b = boardPatch({ ...args, x: args.x ?? spot.x, y: args.y ?? spot.y }, { ...copy?.entry, page });
      if (b.title == null) b.title = boardTitle(args.name);
      const html = copy ? await copy.html(file) : boardHtml(args.html, b.w, b.h);
      await ops(a.id, [{ op: "board.add", file, entry: b, html }]);
      seen.wrote(a.id, dir + file, contentHash(html));
      return pretty({ board: file, ...b, base: contentHash(Buffer.from(html, "utf8")), ...(copy?.notes.length ? { notes: copy.notes } : {}), url: artifactLink(a.id, `#artboard-${enc(file)}`), ...(html.includes("support.js") ? {} : { note: "this file does not load ./support.js, so <helmet> and links between boards will not work in it" }) });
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
        throw lockedSays(e, "board", file);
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
        if (!isStale(e)) throw lockedSays(e, "board", file);
        // Changed since by this agent alone (another chat of its, a second connection): its own, so it goes.
        const w = await whoChanged(client, a.id, seen.when(a.id, dir + file), agent() || "Agent");
        if (!w.own) throw new ToolError(`Nothing was removed: ${w.by ? `${w.by} changed board ${file}` : `board ${file} changed`} since you read it. Read it with read_file, ask whether it can still go, then call remove_board with the base that read prints.`);
        try { await ops(a.id, [{ op: "board.remove", file }]); } catch (e2) { throw lockedSays(e2, "board", file); }
      }
      return `Removed ${file}.`;
    },

    async add_note(args) {
      const kind = args.kind === "title" ? "title1" : args.kind;
      if (!NOTE_KINDS.includes(args.kind)) throw new ToolError(`kind is one of ${NOTE_KINDS.join(", ")}`);
      const { c, a } = await loadCanvas(args.id);
      const page = pageFor(c, args.page);
      const { id: _id, kind: _kind, ...given } = args;
      const aside = [], n = { page, ...ends(newNote(kind, given, refuse, [], (m) => aside.push(m)), c, refuse) };
      let nid;
      do nid = "n" + shortId(); while (c.notes[nid]);
      await ops(a.id, [{ op: "note.add", id: nid, note: n }]);
      return pretty({ note: nid, ...n, ...(aside.length ? { left_aside: aside } : {}), url: artifactLink(a.id, `#page-${enc(page)}`) });
    },

    async update_note(args) {
      need(args.note, "note");
      const { c, a } = await loadCanvas(args.id);
      const n = c.notes[args.note];
      if (!n) throw new ToolError(`no note ${args.note}`);
      const { id: _id, note: _note, ...given } = args, aside = [];
      const { kind, set: changed } = changeSet(n, given, refuse, () => [], (m) => aside.push(m)), set = ends(changed, c, refuse);
      if (set.page != null) set.page = pageFor(c, set.page);
      if (!Object.keys(set).length) throw new ToolError(aside.join("; ") || "nothing to change");
      const merged = { ...n };
      merge(merged, set);
      checkNote(kind, merged, refuse);
      try { await ops(a.id, [{ op: "note.update", id: args.note, set }]); } catch (e) { throw lockedSays(e, "note", args.note); }
      return pretty({ note: args.note, ...merged, ...(aside.length ? { left_aside: aside } : {}) });
    },

    async remove_note(args) {
      need(args.note, "note");
      const { c, a } = await loadCanvas(args.id);
      if (!c.notes[args.note]) throw new ToolError(`no note ${args.note}`);
      try { await ops(a.id, [{ op: "note.remove", id: args.note }]); } catch (e) { throw lockedSays(e, "note", args.note); }
      return `Removed note ${args.note}.`;
    },

    async add_page(args) {
      const name = pageName(args.name);
      const isCopy = args.copy_of != null || args.from != null;
      if (await isBoard(args.id)) {
        if (!isCopy) return board.pages.add(args.id, name, args.parent);
        const made = await copier.boardPage(args.id, args.copy_of, args.from, name, args.parent);
        await client.call("POST", `/api/artifacts/${enc(args.id)}/board/ops`, { ops: made.ops, client: "mcp", as: "agent", name: agent() || "Agent" });
        return pretty({ page: made.page, name, ...(made.notes.length ? { notes: made.notes } : {}), url: artifactLink(args.id, `#page-${enc(made.page)}`) });
      }
      if (args.parent != null) throw new ToolError("a design's pages don't nest; parent works on whiteboards");
      const { c, a, dir } = await loadCanvas(args.id);
      if (isCopy) {
        const made = await copier.page(a.id, args.copy_of, args.from, name, { a, c, dir });
        await ops(a.id, made.ops);
        for (const [file, html] of made.files) seen.wrote(a.id, dir + file, contentHash(html));
        return pretty({ page: made.page, name, boards: made.ops.filter((o) => o.op === "board.add").map((o) => o.file), ...(made.notes.length ? { notes: made.notes } : {}), url: artifactLink(a.id, `#page-${enc(made.page)}`) });
      }
      const r = await ops(a.id, [{ op: "page.add", page: { name } }]);
      const pid = r.results[0].id;
      return pretty({ page: pid, name, url: artifactLink(a.id, `#page-${enc(pid)}`) });
    },

    async rename_page(args) {
      need(args.page, "page");
      const moves = args.at != null || args.parent !== undefined;
      if (moves) { const moved = await this.move_page(args); if (args.name == null) return moved; }
      const name = pageName(args.name);
      const type = await typeOf(args.id);
      if (type === "doc") return doc.tabs.rename(args.id, args.page, name);
      if (type === "whiteboard") return board.pages.rename(args.id, args.page, name);
      const { c, a } = await loadCanvas(args.id);
      pageFor(c, args.page);
      await ops(a.id, [{ op: "page.update", id: args.page, set: { name } }]);
      return pretty({ page: args.page, name, url: artifactLink(a.id, `#page-${enc(args.page)}`) });
    },

    async move_page(args) {
      need(args.page, "page");
      if ((await typeOf(args.id)) === "doc") throw new ToolError("a doc's tabs are renamed here, not moved: the user drags them");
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
      const type = await typeOf(args.id);
      if (type === "doc") return doc.tabs.remove(args.id, args.page, args.base);
      if (args.base != null) throw new ToolError("Nothing was removed: base is for a doc's tab");
      if (type === "whiteboard") return board.pages.remove(args.id, args.page, args.force);
      const { c, a } = await loadCanvas(args.id);
      pageFor(c, args.page);
      const r = await ops(a.id, [{ op: "page.remove", id: args.page, ...(args.force ? { force: true } : {}) }]);
      const n = r.results[0].removed;
      return `Removed page ${args.page}${n ? ` and everything on it (${n} board${n === 1 ? "" : "s"} and notes)` : ""}.`;
    },
  };

  const board = makeBoardTools({ client, artifactLink, agent, ToolError });
  Object.assign(handlers, board.handlers);
  const doc = makeDocTools({ when, client, artifactLink, agent, ToolError, seen });
  Object.assign(handlers, doc.handlers);
  Object.assign(handlers, makeChangeTools({ when, client, artifactLink, agent, ToolError }).handlers);
  const slides = makeSlideTools({ client, artifactLink, agent, ToolError, seen });
  Object.assign(handlers, slides.handlers);
  Object.assign(handlers, makeOpsTools({ ToolError, seen, artifactLink, local: platform !== "hosted", who: (aid, path) => whoChanged(client, aid, seen.when(aid, path), agent() || "Agent"), canvas: { loadCanvas, ops, readBytes, boardHtml, boards: { file: boardFile, title: boardTitle, patch: boardPatch, spot: freeSpot, copier } }, deck: slides.deck }).handlers);
  // What turn_into made is this connection's own write: its slides and tabs count as read, so the next write needs no read first.
  const madeHere = async (id, type) => { if (platform === "hosted") return; if (type === "slides") await handlers.get_deck({ id, html: true }); else if (type === "doc") await handlers.get_doc({ id }); };
  Object.assign(handlers, makeTurnTools({ client, artifactLink, agent, ToolError, made: madeHere }).handlers);
  const sheets = makeSheetTools({ when, client, artifactLink, agent, platform, ToolError });
  Object.assign(handlers, sheets.handlers);
  Object.assign(handlers, makeDashTools({ when, platform, client, artifactLink, agent, ToolError, seen }).handlers);
  Object.assign(handlers, makeHomeTools({ when, client, link, agent, ToolError }).handlers);
  Object.assign(handlers, makeFileTools({ client, link, agent, platform, ToolError, sheetMade: sheets.first, seen }).handlers);
  Object.assign(handlers, makeCommentTools({ client, artifactLink, agent, ToolError }).handlers);
  Object.assign(handlers, makeDsTools({ client, artifactLink, agent, ToolError, platform, person, seen, olderCharts: slides.deck.olderCharts }).handlers);
  Object.assign(handlers, makeRuntimeTools({ when, client, artifactLink, agent, platform, ToolError }).handlers);
  Object.assign(handlers, makeCodeTools({ when, client, artifactLink, placeOf, agent, ToolError }).handlers);
  const animations = makeMotionTools({ client, artifactLink, agent, ToolError, seen });
  Object.assign(handlers, animations.handlers);
  async function typeOf(aid) { return (await getArtifact(aid)).type; }
  async function isBoard(aid) { return (await typeOf(aid)) === "whiteboard"; }
  // The design system an artifact uses, in a line an agent reads first.
  async function systemNote(a) {
    if (!a?.designSystem) return "";
    let t = a.designSystem;
    try { t = `“${(await client.call("GET", `/api/artifacts/${enc(a.designSystem)}`)).title}” (${a.designSystem})`; } catch {}
    return `Uses the design system ${t}: ${artifactLink(a.designSystem)}. Its tokens.css loads first in every ${a.type === "slides" ? "slide" : "board"}: use var(--name), its type classes and its components' classes. Read it with get_design_system ${a.designSystem}.`;
  }

  // A thread as the agent gets it, with a link people can open.
  const withLink = (t) => ({ ...t, link: link(t.link) });
  const as = () => ({ as: "agent", name: agent() || "Agent" });

  Object.assign(handlers, {
    async get_tweaks({ id: aid }) {
      need(aid, "id");
      const t = await client.call("GET", `/api/artifacts/${enc(aid)}/tweaks?read=1`);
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
      const me = as().name, busy = [], ago = (at) => Math.max(1, Math.round((Date.now() - Date.parse(at)) / 1000)), lately = (at) => Date.now() - Date.parse(at) < 3 * 60000;
      for (const a of [...new Set(list.map((t) => t.artifact?.id ?? t.artifact).filter(Boolean))].slice(0, 6)) {
        const ch = await client.call("GET", `/api/artifacts/${enc(a)}/agent`).catch(() => null), changes = ch?.changes || [];
        // Another agent, or one of the same name writing right now. One of the same name that has stopped is this agent
        // before it reconnected: its changes are its own.
        const writing = new Set((ch?.writing || []).map((w) => w.change));
        const c = changes.find((x) => (x.mine === false || (x.mine == null && x.agent.name !== me)) && x.agent.kind === "agent" && lately(x.at) && (x.agent.name !== me || writing.has(x.id)));
        if (c) busy.push(`${c.agent.name} is changing ${a} too (${c.summary || "something"}, ${ago(c.at)} s ago): its comments may be in hand. Ask the user, or check each thread again right before you start on it.`);
        // A person who changed it since this agent last did, on this connection or before it reconnected.
        const mine = changes.find((x) => x.mine || x.agent.kind === "agent" && x.agent.name === me && !writing.has(x.id))?.at, v = (await client.call("GET", `/api/artifacts/${enc(a)}/versions`).catch(() => null)) || [];
        const p = Array.isArray(v) && v.find((x) => x.author?.kind === "person" && x.changes !== "First version" && lately(x.at) && (!mine || Date.parse(x.at) > Date.parse(mine)));
        if (p) busy.push(`${p.author.name === "You" ? "The user" : p.author.name} changed ${a} ${ago(p.at)} s ago (${p.changes || "something"}): read what you change again first.`);
      }
      // A deck or a design he has open: the slide or the board in view, which "this one" means.
      for (const a of aid ? [aid] : []) { const on = await userOn(client, a); if (on) busy.push(on); }
      // A whiteboard or a design: what he has picked in it, which "these" and "those two" mean.
      for (const a of aid ? [aid] : []) { const { selected } = await selectedNow(client, a); if (selected) busy.push(`Selected on ${a}: ${selected}`); }
      // A draft he asked for on a dashboard: how it is written.
      for (const t of list) { const d = /\(request: remix, format: ([\w-]+), draft: (drafts\/[\w-]+)/.exec(t.messages?.[0]?.text || ""); if (d && status === "open") busy.push(`The remix: write the page whole to ${d[2]}/files/index.html with edit_dashboard, and ${d[2]}/datasets/<id> only for a source that is new or changes. The data skill describes the ${d[1]} format. The user saves or discards it.`); }
      // Nothing open: what there is besides (an agent that just wrote one sees its own as answered, so not here).
      if (!list.length && status === "open") {
        q.set("status", "all");
        const all = await client.call("GET", `/api/comments?${q}`), done = all.filter((t) => t.status === "resolved").length, answered = all.length - done;
        const where = aid ? "on it" : "anywhere";
        busy.push(all.length ? `Nothing open ${where}: ${[answered ? `${answered} answered (yours was the last word)` : "", done ? `${done} resolved` : ""].filter(Boolean).join(" and ")}. status "all" shows them.` : `No comments or chat messages ${where} yet.`);
      }
      return busy.length ? { text: pretty(list.map(withLink)), note: busy.join("\n") } : pretty(list.map(withLink));
    },

    async reply_to_comment({ id: aid, thread, text, resolve }) {
      need(aid, "id"); need(thread, "thread");
      if (text == null && resolve != null) return this.resolve_comment({ id: aid, thread, resolved: resolve });
      if (resolve === false) throw new ToolError("resolve: false opens a thread again and goes without text: a reply opens it by itself");
      if (typeof text !== "string" || !text.trim()) throw new ToolError("text is needed: the reply");
      const t = await client.call("POST", `/api/artifacts/${enc(aid)}/comments/${enc(thread)}/messages`, { text, ...(resolve ? { resolve: true } : {}), ...as() });
      return pretty({ thread: t.id, resolved: t.resolved, messages: t.messages.length, link: artifactLink(aid, t.kind === "chat" ? "#chat" : `#comment-${enc(t.id)}`) });
    },

    async resolve_comment({ id: aid, thread, resolved = true }) {
      need(aid, "id"); need(thread, "thread");
      const t = await client.call("PATCH", `/api/artifacts/${enc(aid)}/comments/${enc(thread)}`, { resolved, ...as() });
      return `${resolved ? "Resolved" : "Opened"} thread ${t.id}${resolved ? "" : " again"}.`;
    },
  });

  // What a tool answers, as MCP content: its text, and for a read also the base of what it read, in a part of its own
  // so the text stays exactly what is in the file.
  // (on the hosted site import_file and write_file also take upload: an address a file was sent to, mcp/upload.mjs)
  const upload = (t) => (platform === "hosted" && (t.name === "import_file" || t.name === "write_file") ? { ...t, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, upload: { type: "string" } } } } : t);
  const byName = new Map(TOOLS.map((t) => [t.name, upload(t)])), told = new Set();
  if (platform === "hosted") { byName.set(SKILL_TOOL.name, SKILL_TOOL); handlers[SKILL_TOOL.name] = async (a) => readSkill(a, ToolError); }
  async function run(name, args = {}) {
    const h = has(name) ? handlers[name] : null;
    if (!h) throw new ToolError(`no tool ${name}`);
    if (args == null || typeof args !== "object" || Array.isArray(args)) throw new ToolError("arguments must be an object");
    // A refusal may come to any tool that writes, also one whose arguments don't list confirm.
    const { confirm, ...more } = args, def = byName.get(name), given = readArgs(def, "confirm" in def.inputSchema.properties || typeof confirm !== "string" ? (confirm == null ? more : args) : more, ToolError), c = { call: crypto.randomUUID(), confirm, replaced: [], refused: null };
    const r = await calls.run(c, () => seen.call(() => h.call(handlers, given))).catch((e) => {
      if (c.refused) throw new ToolError(c.refused.replace("send the same again with confirm", `call ${name} again as before, with confirm`));
      if (e instanceof ToolError) e.message = otherType(e.message);
      throw e;
    });
    if (typeof given.id === "string") onBoard = BOARD_TOOLS.has(name) ? { id: given.id, at: Date.now() } : null;
    const parts = r?.content ? r.content : typeof r === "string" ? [{ type: "text", text: r }] : [{ type: "text", text: r.text }, { type: "text", text: r.note }];
    // How to build this kind, the first time this connection makes or reads one (on the hosted site, where each call
    // stands alone, when it makes one).
    const kind = name === "create_artifact" ? ({ dashboard: "data", animation: "motion" }[given.type] || given.type) : name === "create_code" ? (["svg", "mermaid", "code"].includes(given.kind) ? null : given.kind === "part" ? "part" : "code") : name === "get_code" && /^.*\bkind: part\b|"kind": "part"/m.test(parts[0]?.text?.slice(0, 400) || "") ? "part" : platform === "hosted" || given.report || given.path != null ? null : READS[name];
    const how = platform === "hosted" && SKILL_OF[kind] ? `${HOW[kind] ? `${asCall(HOW[kind])}\n` : ""}Before you build: read_skill openrender and read_skill ${SKILL_OF[kind]}, once.` : HOW[kind];
    if (how && !told.has(kind)) {
      told.add(kind);
      // What create_artifact and create_code answer is JSON: the how goes in it.
      let made = null;
      if (name === "create_artifact" || name === "create_code") try { made = JSON.parse(parts[0].text); } catch {}
      if (made && typeof made === "object") parts[0] = { type: "text", text: pretty({ ...made, how }) };
      else parts.push({ type: "text", text: how });
    }
    // The write went through, and what it replaced may be the user's newest.
    if (c.replaced.length) parts.push({ type: "text", text: platform === "hosted" ? `This wrote over: ${replacedList(c.replaced)}. If you didn't mean to, undo_change brings it back.` : `This replaced something you hadn't read, or that changed between two reads on this connection: ${replacedList(c.replaced)}. If you didn't mean to, undo_change brings it back.` });
    return parts;
  }
  // The first part alone, as text.
  const call = async (name, args) => (await run(name, args)).find((c) => c.type === "text").text;

  return { list: platform === "hosted" ? HOSTED : LIST, call, run, has };
}

// The tools as a client gets them, in as few words: an argument a tool doesn't have is taken as meant or refused by
// readArgs, so the schemas don't each say that there are no others; and text is what an argument is unless it says
// otherwise (readArgs holds every one to its full definition, so a number for a name is still refused in words).
const lean = (s) => {
  if (Array.isArray(s)) return s.map(lean);
  if (!s || typeof s !== "object") return s;
  return Object.fromEntries(Object.entries(s).filter(([k, v]) => !(k === "additionalProperties" && v === false && s.type === "object") && !(k === "required" && Array.isArray(v) && !v.length)
    && !(k === "type" && v === "string" && !s.enum) && !(k === "items" && v && typeof v === "object" && (!Object.keys(v).length || (v.type === "object" && Object.keys(v).length === 1)))).map(([k, v]) => [k, lean(v)]));
};
// confirm goes along with any tool's call (run takes it), so no listed tool names it: a refusal says when to send it.
const unconfirmed = (t) => { const { confirm, ...properties } = t.inputSchema.properties; return { ...t, inputSchema: { ...t.inputSchema, properties } }; };
// The tools that write into what is there: a refusal of theirs may ask for confirm.
const ASKED = ["rename_artifact", "organize_artifact", "update_board", "remove_board", "update_note", "remove_note", "rename_page", "move_page", "remove_page", "set_tweaks", "design_ops", "deck_ops", "add_items", "update_items", "remove_items", "whiteboard_ops", "set_doc_page",
  "restore_version", "update_slide", "remove_slide", "write_slide", "set_deck", "set_cells", "format_cells", "edit_sheet", "edit_dashboard", "edit_motion", "write_motion"];
for (const t of TOOLS) if (ASKED.includes(t.name)) t.inputSchema.properties.confirm = {};
// What a chat pays for. A tool with also isn't on it: the one also names does the same, and an agent that knows the old name
// may still call it.
const ALL = TOOLS.filter((t) => !t.also).map(({ reads, ...t }) => unconfirmed({ ...t, inputSchema: lean(t.inputSchema) }));
// That a base may be left out is said once, in the server's first words (mcp/server.mjs), not with each of them.
// And a base is what the last read printed: the answers say so, and a refusal says how to read again.
const unbased = (s) => (Array.isArray(s) ? s.map(unbased) : s && typeof s === "object" ? Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === "properties" ? Object.fromEntries(Object.entries(v).map(([p, d]) => [p, /^(base|notes_base)$/.test(p) ? (({ description, ...x }) => x)(d) : unbased(d)])) : unbased(v)])) : s);
const LIST = unbased(JSON.parse(JSON.stringify(ALL).replaceAll(` ${MEANT}`, "").replaceAll(" Your last reads' when left out.", "")));
// Each call to the hosted site stands alone, so nothing is remembered of what was read: the base always goes along.
// And there are no files of the person's computer to take, no code renders and animations, no default design system, and no
// refusal that a confirm would answer.
const NOT_HOSTED = [" A web page, React, SVG, Mermaid, 3D part, code file: create_code.", ", code file|svg|png|stl|3mf|step, animation html|mp4|mov|gif|zip|png|srt|vtt.",
 " Give its path, or the file itself as content or base64 with name.", ", .html, .jsx code;", ", a deck or an animation use", "slide.html {slide, html}"];
const FOR_HOSTED = ["", ".", " Give name (its path if known) for an address to curl it to once, then upload: that address. Small: content or base64 with name.", ";", " or a deck use", "slide.html {slide, html, base: get_deck's with html and slide}"];
const HOSTED = JSON.parse(NOT_HOSTED.reduce((s, x, i) => s.replace(x, FOR_HOSTED[i]), JSON.stringify(ALL).replaceAll(MEANT, "Always give it.").replaceAll("Your last reads' when left out.", "Always give them."))).map((t) => {
  const p = t.inputSchema.properties;
  if (["write_file", "upload_dashboard_file", "upload_design_system_asset"].includes(t.name)) delete p.from;
  // a file too big for a call: sent to an address import_file gives (mcp/upload.mjs)
  if (t.name === "write_file" || t.name === "import_file") p.upload = { type: "string", description: t.name === "write_file" ? "Or the address import_file gave, the file sent to it." : undefined };
  if (t.name === "create_artifact") { delete p.motion; p.type.enum = p.type.enum.filter((x) => !["code", "html", "react", "svg", "mermaid", "motion"].includes(x)); }
  if (t.name === "look_at") { delete p.times; delete p.url; t.inputSchema.required = ["id"]; t.description = t.description.replace(" or a local page (url)", ""); }
  if (t.name === "import_file") delete p.path;
  if (t.name === "export_artifact") delete p.time;
  delete p.confirm;
  return t;
}).concat(SKILL_TOOL);

// A tool used on another type of artifact: what that one is, in words, and the tool that reads it.
const otherType = (m) => nextStep(m).replace(/^(\S+) is an? (data|code|motion|slides|design|whiteboard|doc|sheet|design-system); (this [^.]*)$/, (all, aid, t, rest) => `${aid} is ${t === "motion" ? "an" : "a"} ${KIND[t][0]}; ${rest}. ${KIND[t][1]} reads it`);

// ---------- board files

// A whole board file is kept as it is, the board shim added when it has none (as a slide's is), so the board can be
// edited on the page and goes to PowerPoint as text and boxes, not one picture; a fragment of markup is put in the
// skeleton the board shim runs.
export function boardHtml(html, w, h) {
  if (/<!doctype\s|<html[\s>]/i.test(html)) {
    if (/support\.js/.test(html)) return html;
    if (/<head[\s>]/i.test(html)) return html.replace(/<head(\s[^>]*)?>/i, (m) => `${m}<script src="./support.js"></script>`);
    return html.replace(/<html[^>]*>/i, (m) => `${m}<head><script src="./support.js"></script></head>`);
  }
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
