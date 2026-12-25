#!/usr/bin/env node
// oa: drive OpenRender from a shell or an agent. Talks to the server's HTTP API. No dependencies.

import { replacedList } from "../lib/unseen-words.mjs";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { contentHash } from "../lib/base.mjs";
import { overlapText, stillText } from "../mcp/change-tools.mjs";
import { GENERATED } from "../viewer/ds-compile.js";
import { asMeant } from "../viewer/deck-ops.js";
import { basedWrites } from "../mcp/dash-tools.mjs";
import { syncFolder, syncLines } from "../mcp/ds-sync.mjs";
import { exportUrl, getExport, downloaded, saveAs, leftLines, importUrl, imported } from "../mcp/file-tools.mjs";
import { isSheetFile, isSheetText, importSheet, sheetImported } from "../mcp/sheet-file.mjs";
import { localFile } from "../mcp/local-file.mjs";

// The API is reached at OPENRENDER_URL. Links handed out use OPENRENDER_PUBLIC_URL when set (a proxy, say), else the same
// server written as localhost.
const BASE = (process.env.OPENRENDER_URL || "http://127.0.0.1:4321").replace(/\/+$/, "");
// OPENRENDER_TOKEN: an agent key from the hosted site's Connect page (ort_...), sent as a Bearer token, so the same
// commands work on a hosted account (OPENRENDER_URL=https://openrender-site.vercel.app).
// OPENRENDER_ACCESS_TOKEN: the token of a server of your own that asks for one (lib/gate.mjs).
const TOKEN = (process.env.OPENRENDER_TOKEN || process.env.OPENRENDER_ACCESS_TOKEN || "").trim();
const LINK = ((process.env.OPENRENDER_PUBLIC_URL || "").trim() || BASE.replace("//127.0.0.1", "//localhost")).replace(/\/+$/, "");

const HELP = `openrender: drive OpenRender from the shell (server at ${BASE}, set OPENRENDER_URL to change; links use OPENRENDER_PUBLIC_URL when set;
  for a hosted account set OPENRENDER_URL to the site and OPENRENDER_TOKEN to an agent key from its Connect page)

  openrender help                          this text
  openrender <command> --help              one command; for ops, board-ops, deck-ops and sheet-ops every op there is too
  --confirm <code>                         on any command that writes: go ahead over what the user changed since you read it,
                                           with the code its refusal gave (only when it may go)
  openrender list [--type t] [--json]      every artifact (or of one type): id, type, title, last change
  openrender search <words> [--type doc,slides] [--folder <f>]   find renders by the words inside them, with where each is
  openrender new <design|whiteboard|doc|slides|sheet|dashboard> [title] [--system id|none]   make one; prints its id and
                                           URL (openrender new design-system [title] makes a design system, new motion
                                           [title] an animation; --system is the one a design, a deck or an
                                           animation uses)
  openrender new <html|react|svg|mermaid|part|code> [title] [--language l]   make a web page, a React component, an SVG,
                                           a Mermaid diagram, a 3D part or a code file (--language python, say)
  openrender show <id>                     its details and files
  openrender url <id>                      its page URL
  openrender look <id> [--board f | --slide n | --page p | --sheet s | --times 1.5,0:04] [--part n] [--width px] [--dark] [--tweaks json] [--params json] [--draft d]
                                           a picture of it as the user sees it, to check your work: prints the picture's path,
                                           and on an artboard or a slide which words are cut off or on top of each other
  openrender edit <id> <path> [file|-]     change part of a file (an artboard, a slide, theme.css), from JSON: [{"find": "old",
                                           "replace": "new"}], on what it says now; no base needed
  openrender tools [name] | openrender tool <name> ['<json>' | file | -]   every tool the MCP server has, and running one
  openrender rename <id> <title>           a new title
  openrender pin <id> | openrender unpin <id>      pin to or unpin from the sidebar
  openrender storage <id> [key] [--shared]     what a render saved between visits: its keys and the files it keeps, or one value
  openrender storage-set <id> <key> [file|-] [--shared] [--base b]   save text under a key, as the render's own code would.
                                           Over a key that holds something, give the base storage printed (stderr): saved
                                           data has no versions. --force writes over it, --empty saves an empty text
  openrender storage-clear <id> personal|shared|all [--files] | --undo   delete what it saved (only when the user asks), or with
                                           --files the files it keeps; --undo brings back what was cleared last, within 30 days
  openrender storage-file <id> <file id> [to|-]   save a file it keeps (in Downloads when no path is given; - prints it)
  openrender storage-add <id> <path> [--shared] [--name n]   give it a file to keep; --shared: everyone who opens it sees it
  openrender folders                       the folders on the home page: id, how many are in it, name
  openrender folder new <name> [--in <f>] | folder rename <f> <name> | folder rm <f>   a folder (by id or name); deleting one
                                           never deletes what is in it
  openrender move <id> <folder|->          put a render in a folder (- takes it out)
  openrender archive <id> | openrender unarchive <id>   off the home page, kept and still found by search; or back
  openrender dup <id>                      a copy (a pulled canvas becomes editable); prints the new id and URL
  openrender rm <id>                       move it to the trash
  openrender trash [id]                    what is in the trash; with an id, bring that one back
  openrender room [--free cards|trash|pictures] [--days n]   what takes the room on the disk, and what of it can go without
                                           losing work; --free (only when the user asks) clears card pictures (taken again
                                           when they show), renders in the trash for over 30 days or n, or pictures no
                                           render names any more
  openrender export <id> [format] [--board f | --page p | --slide s | --tab t | --sheet s | --source d | --time 0:04] [--fonts basic|pictures] [--to path]
                                           save it as a file (in Downloads): a design as html (one file that works with no
                                           network), source (.zip), pptx, pdf or png; slides as pdf, pptx, html,
                                           png or zip; a whiteboard as png, svg or pdf; a doc as docx, pdf, html, md or txt;
                                           a sheet as xlsx, csv, tsv or pdf (the last three one tab: --sheet, its id or name;
                                           else the first); a dashboard as html, pdf, png or csv (--source); a design system
                                           as zip or css; code as its own file, svg, png, stl, 3mf or step; an animation as
                                           html (plays by itself), mp4, mov, gif, zip (its frames, clear background), json, srt, vtt or png
                                           (the frame at --time)
  openrender import <file> [title]         a deck from a PowerPoint file (.pptx), a doc from a Word, Markdown or text file
                                           (.txt), a design from a picture or a .zip that export source made, or a design system from a
                                           Figma tokens .json; prints its id, its URL and what didn't come along
  openrender import <file> [title] [--into id] [--sheet s] [--text]   a sheet from an Excel (.xlsx), .csv or .tsv file, or
                                           new tabs in the sheet --into names (--sheet: a CSV into that tab, when it's
                                           empty; --text: its fields stay text, like 7.50)
  openrender files <id>                    its files
  openrender get <id> <path>               print a file, e.g. project/canvas.json
  openrender put <id> <path> [file|-] [--base b]   write a file from a file or stdin (- or nothing). Over a file that is
                                           there, give the base get printed (stderr): refused when it changed since.
                                           --force writes over it, --empty lets an empty one through
  openrender kept <id> [key]               files replaced or deleted by their path, kept for 30 days; with a key, put back
  openrender ops <id> [file|-]             apply canvas edits to a design, from JSON: [{"op": "note.add", ...}]
                                           (openrender ops --help lists them; board.html takes the base
                                           that get printed)
  openrender board <id> [page]             a whiteboard's items, one per line (--json for the whole whiteboard.json)
  openrender board-ops <id> [file|-]       apply edits to a whiteboard, from JSON: [{"op": "item.add", ...}]
                                           (openrender board-ops --help lists them)
  openrender doc <id> [tab]                a doc's tab as Markdown (--json for the tabs and the hash too)
  openrender doc-write <id> [tab] [file|-] [--base b]   replace a tab with Markdown from a file or stdin; give the base
                                           doc printed (stderr), so it is refused when the user changed the tab since
                                           (--tab t names the tab; --force and --empty as for put)
  openrender doc-export <id> [--tab t] [--format md|txt|html|docx|pdf] [-o file]   a doc (or one tab) as another file;
                                           plain text unless the format or the file's name says otherwise
  openrender doc-page <id> --wide|--narrow   how wide the doc's page is, also in print and PDF
  openrender doc-edit <id> [--tab t] [--suggest] [file|-]
                                           targeted edits from JSON: [{"find": "old", "replace": "new"},
                                           {"after_heading": "Risks", "insert": "- more"}, {"replace_section": "Goals",
                                           "markdown": "..."}, {"fill": "Goals", "markdown": "..."} (a placeholder,
                                           [[pending: Goals: ...]]), {"append": "..."}]; --suggest makes them suggestions
  openrender deck <id>                     a deck's slides, one per line: number, id, layout, words (--json for deck.json)
  openrender deck-ops <id> [file|-]        apply edits to a deck, from JSON: [{"op": "slide.add", "layout": "title", ...}]
                                           (openrender deck-ops --help lists them; slide.html takes the base
                                           that get printed)
  openrender versions <id>                 an artifact's versions, newest first: id, when, who (any type)
  openrender restore <id> <version>        bring a version back; it becomes a new version (only when the user asks; a code render needs --base <hash>)
  openrender changes <id> [change]         what agents changed, newest first (writes less than a minute apart are one);
                                           with a change's id, each part before and after
  openrender undo <id> [change] [--last n] [--only a,b] [--keep | --undo-theirs]   take back what OPENRENDER_AGENT's last command wrote, or all of that change, its last n writes,
                                           or only those boards, notes, items or slides, and keep everything done since; it
                                           says what of that agent's still stands. Where someone edited the same place after
                                           it, nothing is written until --keep (leave those parts) or --undo-theirs
  openrender turn-into <id> <type>         a new render of another type made from this one, which stays: slides into doc or
                                           design, doc into slides, whiteboard into doc or slides, sheet into data (a
                                           dashboard), data into doc or slides. Prints its id and URL, and what was left out
  openrender sheet <id> [sheet] [--range A1:F20] [--formulas] [--view v]   a sheet as it shows: values worked out, column letters
                                           and row numbers (--json for the values, formulas and formats)
  openrender sheet-fill <id> <url|file> [--sheet s] [--at A1] [--over]   fill a range from a web address or a .csv, .tsv or
                                           .json file; the sheet remembers where it came from
  openrender sheet-refresh <id> [source] [--file path] [--over]   read it again (one from a file: give the file); --over
                                           writes over cells outside its range that hold something
  openrender sheet-functions [word]        the functions a formula can use, with what they take and do
  openrender sheet-ops <id> [file|-]       apply edits to a sheet, from JSON: [{"op": "cells.set", "at": "A1", "values": [[1]]}]
                                           (openrender sheet-ops --help lists them); --over changes protected cells too,
                                           only when the user asked
  openrender dash <id>                     a dashboard: its meta, filters, look, datasets, files and the last report
                                           (--json for every document; --report waits up to 20 s for a fresh report)
  openrender dash-write <id> [file|-]      write a dashboard's documents in one batch, all or none, from JSON:
                                           [{"op": "set", "path": "datasets/sales", "data": {...}}] (set, update, delete).
                                           One that replaces something takes "base", from bases in dash --json; --force
                                           writes over it
  openrender dash-upload <id> <file>       store a file a dataset can name; prints its url (/_blob/<hash>)
  openrender ds <id> [path]                a design system: its README first, then tokens, components, assets and what was
                                           skipped (--json for every file); with a path, that file under project/
  openrender ds-sync <folder> [--title t] [--id id] [--mine | --code]
                                           bring a design system in from a code folder (tokens in CSS, a Tailwind config or
                                           JSON, fonts, components), and again when the code changed. Edits made here stay;
                                           where both changed the same thing it writes nothing and says what, unless --mine
                                           keeps yours or --code takes the code's
  openrender ds-use <id> <system|none>     the design system a render uses
  openrender ds-default [id|none]          the design system new designs and decks use; prints it, or sets it
  openrender ds-write <id> [file|-]        write a design system's files in one call, all or none, from JSON:
                                           {"README.md": "...", "tokens.json": "{...}", "old.md": null}, or {"files": {...},
                                           "bases": {"README.md": "<the base ds <id> README.md printed>"}}
  openrender ds-upload <id> <file> <path> [--base b | --force]
                                           store a font (fonts/...) or an asset (assets/<Group>/...) in a design system.
                                           One that is there already needs its base (openrender ds <id> <path> prints it) or
                                           --force
  openrender code <id> [--version v]       a code render's text; its kind, version and hash go to stderr
                                           (--json for everything, with any problem found and its last run)
  openrender code-write <id> [file|-] [--base h] [--kind k] [--language l]
                                           replace the text with a file or stdin; --base is the hash it was made from.
                                           A file of another kind is refused unless --kind says what it is
  openrender code-edit <id> [file|-] [--base h]   replace exact text, all or none, from JSON: [{"find": "old", "replace": "new"}]
                                           ("all": true replaces every place it is)
  openrender code-diff <id> [--from v] [--to v]   what changed between two versions (the last change when left out)
  openrender code-check <id> [--wait s]    how it runs, watched for s seconds (3): no errors, or the errors with their lines
                                           (waits up to s seconds, 10 when left out)

  openrender comments [id] [--status open|resolved|all]   comment threads and chat, on one artifact or all
  openrender reply <id> <thread> <text> [--resolve]       answer a thread (and resolve it)
  openrender resolve <id> <thread> [--open]   resolve a thread, or open it again
  openrender comment <id> <text> [--on json]   put a comment on a thing, e.g. --on '{"board": "Home", "x": 40, "y": 60}', '{"cell": "B4"}',
                                           '{"quote": "words in the doc"}'; without --on a message in its chat
  openrender comment-edit <id> <thread> [text] [--message m] [--delete | --undelete]   change, delete or bring back your own words
                                           Replies are signed OPENRENDER_AGENT, or "Agent".

Add --json to any command for machine output. An open page updates live after every change.
A design is project/canvas.json plus one project/<board>.dc.html per board: see skills/design/SKILL.md.
A whiteboard is whiteboard.json, items on pages: see skills/whiteboard/SKILL.md.
A doc is doc.json plus doc/<tab>.md, Markdown per tab: see skills/docs/SKILL.md.
A sheet is project/sheet.json plus project/sheets/<id>.json, cells per sheet: see skills/sheets/SKILL.md.
A dashboard is project/dash, project/datasets and project/files/index.html: see skills/data/SKILL.md.
A design system is project/tokens.json, README.md, components/ and more: see skills/design-system/SKILL.md.
A code render is project/code.json plus one file with the text: see skills/code/SKILL.md.
An animation is project/motion.json, changed with openrender tool edit_motion: see skills/motion/SKILL.md.`;

class CliError extends Error {}

// The longest one call may take: a PDF of a long deck needs its time, a server that hangs doesn't get for ever.
const CALL_MS = Number(process.env.OPENRENDER_CALL_MS) > 0 ? Number(process.env.OPENRENDER_CALL_MS) : 300000;
const LOCAL = ["127.0.0.1", "localhost", "[::1]"].includes((() => { try { return new URL(BASE).hostname; } catch { return ""; } })());

// Every command is a process of its own, so the agent it works for is told by what runs it: what one command read, the next
// one may write over, and what somebody changed in between it may not (lib/unseen.mjs). Only a hash of it is sent.
const CALL = crypto.randomUUID();
const AGENT_OF = [process.env.OPENRENDER_SESSION, process.env.CLAUDE_CODE_SESSION_ID, process.env.CODEX_THREAD_ID].find(Boolean);
// A shell that names no agent session is told from another one, but what it makes isn't said to be made together: shell-.
const SESSION = `${AGENT_OF ? "c" : "shell-"}${crypto.createHash("sha256").update(AGENT_OF || process.env.TERM_SESSION_ID || `shell ${os.userInfo().username}`).digest("hex").slice(0, 20)}`;
const flagOf = (argv, name) => { const i = argv.indexOf(name); return i < 0 ? null : argv[i + 1] || ""; };
let confirm = null, force = false;      // --confirm <code>: what a refusal gave, to go ahead; --force goes ahead over anything

async function call(method, p, body, { raw = false, type, file = false } = {}) {
  // call: what one command writes is one write to openrender undo.
  const ask = method !== "GET" ? `${p}${p.includes("?") ? "&" : "?"}call=${CALL}${confirm ? `&confirm=${encodeURIComponent(confirm)}` : ""}` : p;
  try { return await callOnce(method, ask, body, { raw, type, file }); } catch (e) {
    const code = method !== "GET" && e.data?.confirm;
    if (!code) throw e;
    if (force) { const r = await callOnce(method, `${p}${p.includes("?") ? "&" : "?"}call=${CALL}&confirm=${code}`, body, { raw, type, file }); process.stderr.write(`(--force wrote over: ${e.data.unseen.map((x) => `${x.part}${x.now ? ` (“${x.now}”)` : ""}`).join("; ")})\n`); return r; }
    throw new CliError(e.message.replace(/send the same again with confirm: "(.*?)"/, "run the same again with --confirm $1"));
  }
}
async function callOnce(method, p, body, { raw = false, type, file = false } = {}) {
  const at = p.split(/[?#]/)[0];
  if (new URL(p, "http://x").pathname !== at) throw new CliError(`bad id or path in ${at.replace(/^\/api\/artifacts\//, "")}: no "." or ".." parts`);
  if (TOKEN && !LOCAL && BASE.startsWith("http:")) throw new CliError(`OPENRENDER_TOKEN would go to ${BASE} unencrypted; use its https address`);
  let res;
  try {
    res = await fetch(BASE + p, {
      method,
      headers: { "x-openrender-session": SESSION, ...(body == null ? {} : { "content-type": type || "application/json" }), ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}) },
      body: body == null ? undefined : (type ? body : JSON.stringify(body)),
      signal: AbortSignal.timeout(CALL_MS),
    });
  } catch (e) {
    if (e.name === "TimeoutError") throw new CliError(`OpenRender at ${BASE} gave no answer in ${Math.round(CALL_MS / 1000)} seconds${method === "GET" ? "" : "; the change may or may not have been made, so look before you repeat it"}`);
    if (method !== "GET" && !/^(ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH)$/.test(e.cause?.code || "")) throw new CliError(`the connection to OpenRender at ${BASE} was lost (${e.cause?.code || e.message}); the change may or may not have been made, so look before you repeat it`);
    throw new CliError(`cannot reach OpenRender at ${BASE} (${e.cause?.code || e.message}); ${LOCAL ? "start it with: node server.mjs (or openrender)" : "check OPENRENDER_URL and your connection"}`);
  }
  if (!res.ok) {
    let data = null, msg = `${res.status} ${res.statusText}`;
    try { data = await res.json(); if (data.error) msg = data.error; } catch {}
    if (res.status === 413 && !data?.error) msg = "that is more than the server takes at once (about 4 MB on the hosted site)";
    throw Object.assign(new CliError(msg), { status: res.status, data });
  }
  if (file) return { body: Buffer.from(await res.arrayBuffer()), ...downloaded(res.headers) };
  if (raw) return Buffer.from(await res.arrayBuffer());
  const r = await res.json();
  if (Array.isArray(r?.replaced)) process.stderr.write(`(this replaced something you hadn't read, or that changed between two reads: ${replacedList(r.replaced)}; openrender undo brings it back)\n`);
  return r;
}

const enc = encodeURIComponent;
const encPath = (p) => p.split("/").map(enc).join("/");
const out = (s) => process.stdout.write(s.endsWith("\n") ? s : s + "\n");
const pageUrl = (a) => LINK + (a.url || `/a/${enc(a.id)}`);

function need(args, n, usage) {
  if (args.length < n) throw new CliError(`usage: ${usage}`);
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks);
}

// The bytes to write, from a file or stdin (-). Nothing at all is a mistake more often than a wish (an agent's shell
// has an empty stdin, a command before the pipe failed), so it is refused unless --empty says it is meant.
async function input(from, { empty = false } = {}) {
  let buf;
  if (from === "-") buf = await readStdin();
  else {
    try { buf = fs.readFileSync(from); } catch (e) { throw new CliError(`cannot read ${from}: ${e.code || e.message}`); }
  }
  if (!buf.length && !empty) throw new CliError(`${from === "-" ? "nothing came in on stdin" : `${from} is empty`}, so nothing was written; name a file, pipe the text in, or add --empty to write it empty`);
  return buf;
}

// A file's bytes now, or null when there is none.
async function fileBytes(id, p) {
  try { return await call("GET", `/api/artifacts/${enc(id)}/files/${encPath(p)}`, null, { raw: true }); } catch (e) {
    if (e instanceof CliError && /^no file /.test(e.message)) return null;
    throw e;
  }
}

// A design system's file now, or null when there is none.
async function dsFile(id, p) {
  try { return await call("GET", `/api/artifacts/${enc(id)}/ds/file?path=${enc(p)}`, null, { raw: true }); } catch (e) {
    if (e instanceof CliError && /^no file /.test(e.message)) return null;
    throw e;
  }
}

// An op that writes a whole board, slide or a slide's notes over says what it was made from, as put does.
async function knowsWhat(id, list, kind) {
  if (!Array.isArray(list)) return;
  if (kind === "deck") list = list.map(asMeant);
  const deck = kind === "deck" && list.some((o) => o?.op === "slide.html" || o?.op === "slide.update") ? (await call("GET", `/api/artifacts/${enc(id)}/deck`)).deck : null;
  const made = new Set(list.filter((o) => o?.op === "board.add").map((o) => o.file));
  for (const o of list) {
    const s = deck?.slides.find((x) => [x.id, x.file].includes(o?.slide ?? o?.file));
    if (s && o.op === "slide.update" && "notes" in o && s.notes && s.notes !== o.notes && o.notesBase == null) {
      throw new CliError(`nothing was written: slide ${s.id} has notes, and the user may have changed them. Read them with: openrender deck ${id} --json, and add "notesBase": "${contentHash(s.notes)}" to the op when they read: ${JSON.stringify(s.notes.slice(0, 200))}. --force writes over them`);
    }
    const file = o?.op === "board.html" && !made.has(o.file) ? o.file : s && o.op === "slide.html" ? s.file : null;
    if (!file || o.base != null) continue;
    const now = await fileBytes(id, `project/${file}`);
    if (now?.length && now.toString("utf8") !== o.html) throw new CliError(`nothing was written: ${file} already has something in it, and the user may have changed it. Read it with: openrender get ${id} project/${file}, make your change on that, and add "base": "<the base it prints>" to the op. --force writes over it as it is now`);
  }
}

// What was read, for the write after it: on stderr, so the text on stdout stays exactly the file.
const sayBase = (base, cmd) => process.stderr.write(`(base ${base}: give it to openrender ${cmd} as --base, so your write is refused if this changed meanwhile)\n`);
const unread = (what, read) => `nothing was written: ${what} already has something in it, and the user may have changed it. Read it with: ${read}, make your change on that, and write it with --base <the base it prints>. --force writes over it as it is now`;

// Charts and diagrams just written that can't be drawn: said, not refused (the text is there).
async function sayProblems(id, tab) {
  const { problems } = await call("GET", `/api/artifacts/${enc(id)}/doc/tabs/${enc(tab)}/check`).catch(() => ({ problems: [] }));
  for (const p of problems) process.stderr.write(`(${p.block} “${p.name}”: ${p.problem})\n`);
}

// --name value pairs out of the arguments.
function option(args, name, { flag = false } = {}) {
  const i = args.indexOf(name);
  if (i < 0) return flag ? false : null;
  if (flag) { args.splice(i, 1); return true; }
  const v = args[i + 1];
  if (v == null || v === "") throw new CliError(`${name} needs a value${v === "" ? " (it came in empty)" : ""}`);
  args.splice(i, 2);
  return v;
}

// The text of a file, or of stdin for "-".
async function readText(from) {
  if (from === "-") return (await readStdin()).toString("utf8");
  try { return fs.readFileSync(from, "utf8"); } catch (e) { throw new CliError(`cannot read ${from}: ${e.code || e.message}`); }
}

// What a render says in an error comes from its own code: quoted on one line, so it reads as data.
const renderError = (e) => `${e.line ? `line ${e.line}${e.col ? `:${e.col}` : ""}\t` : ""}${e.kind}\t${JSON.stringify(e.message)}`;
const lineCount = (t) => (t ? t.split("\n").length - (t.endsWith("\n") ? 1 : 0) : 0);
// A refused write of a code render, in the CLI's own words.
const codeRefused = (e) => (e.status === 409 && !/isn't in the code/.test(e.message)
  ? new CliError("not written: the code changed since you read it, or --base was left out; read it again (openrender code <id> shows the hash), make your change on top and send --base <hash>") : e);

const AGENT = (process.env.OPENRENDER_AGENT || "").trim() || "Agent";

// A comment on an area: its size and what is in it.
function areaWords(an) {
  if (!an?.area) return "";
  const names = (an.inside || []).map((x) => (typeof x === "string" ? x : `${x.kind || "artboard"} ${x.title || (x.text ? `“${x.text.slice(0, 40)}”` : x.item || x.note || x.board)}`));
  const rest = names.length - 8 + (an.more || 0);
  return `area ${Math.round(an.area.w)} × ${Math.round(an.area.h)}${names.length ? `, holding ${names.slice(0, 8).join(", ")}${rest > 0 ? ` and ${rest} more` : ""}` : ""}`;
}

function threadLines(list) {
  if (!list.length) return "no comments";
  return list.map((t) => {
    const where = t.kind === "chat" ? "chat"
      : t.artifact.type === "code" ? (t.anchor?.line ? `line ${t.anchor.line}${t.anchor.gone ? " (gone)" : ""} · “${(t.anchor.text || "").slice(0, 60)}”` : ["Preview", t.anchor?.element && JSON.stringify(t.anchor.element)].filter(Boolean).join(" · "))
      : t.anchor?.quote != null ? [t.anchor.tabTitle || t.anchor.tab, t.anchor.section, `“${t.anchor.quote.slice(0, 60)}”`].filter(Boolean).join(" · ")
      : [t.page?.name, t.anchor?.title || t.anchor?.board || (t.anchor?.note ? `${t.anchor.kind || "note"} ${t.anchor.note}`
        : t.anchor?.item ? `${t.anchor.kind || "item"} ${t.anchor.item}${t.anchor.text ? ` “${t.anchor.text.split("\n")[0].slice(0, 40)}”` : ""}` : "canvas"), areaWords(t.anchor)].filter(Boolean).join(" · ");
    const head = `${t.artifact.id}  ${t.thread}  [${t.status}]  ${t.artifact.title} · ${where}`;
    const msgs = t.messages.map((m) => `    ${m.from}${m.kind === "agent" ? " (agent)" : ""}: ${m.text.replace(/\n/g, "\n      ")}`);
    return [head, ...msgs, `    ${LINK}${t.link}`].join("\n");
  }).join("\n\n");
}

// One command's lines out of HELP; for the commands that take ops, every op there is too, as the file that applies them
// lists them, so nobody has to read the source.
const OPS_IN = { ops: "canvas-ops.js", "board-ops": "board-ops.js", "deck-ops": "deck-ops.js", "sheet-ops": "sheet-ops.js" };
async function helpFor(cmd) {
  const lines = HELP.split("\n"), got = [];
  let on = false;
  for (const l of lines) {
    if (/^  openrender /.test(l)) on = new RegExp(`(^  |\\| )openrender ${cmd.replace(/[^\w-]/g, "")}( |$)`).test(l);
    else if (!/^ {10,}/.test(l)) on = false;
    if (on) got.push(l);
  }
  if (!got.length) throw new CliError(`no command ${cmd}; openrender help lists them`);
  if (OPS_IN[cmd]) {
    const head = /^(?:\/\/.*\n)+/.exec(fs.readFileSync(new URL(`../viewer/${OPS_IN[cmd]}`, import.meta.url), "utf8"))[0];
    got.push("", head.replace(/^\/\/ ?/gm, "").replace(/^[\s\S]*?\n\n/, "").trimEnd());
  }
  return got.join("\n");
}

// The MCP server's own tools, run from the shell: what has no command of its own is reached this way.
async function toolbox() {
  const { makeTools } = await import("../mcp/tools.mjs");
  return makeTools({ client: { call: (m, p, b, o = {}) => call(m, p, b, o) }, link: (p) => LINK + p, agent: () => AGENT });
}
async function runTool(name, args) {
  let parts;
  try { parts = await (await toolbox()).run(name, args); } catch (e) { throw e instanceof CliError ? e : new CliError(e.message); }
  const lines = [];
  for (const c of parts) {
    if (c.type === "text") { lines.push(c.text); continue; }
    const at = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "openrender-look-")), `picture.${c.mimeType === "image/png" ? "png" : "jpg"}`);
    fs.writeFileSync(at, Buffer.from(c.data, "base64"));
    lines.push(at);
  }
  return lines.join("\n");
}

// A moment as this computer's clock has it: 2026-12-25 12:45. (The API's own times are UTC; --json gives those.)
const clock = (t) => { const d = new Date(t || NaN); return Number.isNaN(+d) ? "" : new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace("T", " "); };

async function main(argv) {
  const asJson = argv.includes("--json");
  const args = argv.filter((a) => a !== "--json");
  confirm = flagOf(args, "--confirm") && option(args, "--confirm");
  force = args.includes("--force");
  const cmd = args.shift();
  const show = (obj, plain) => out(asJson ? JSON.stringify(obj, null, 2) : plain);
  if (cmd && cmd !== "help" && args.some((x) => x === "--help" || x === "-h")) return out(await helpFor(cmd));
  if (cmd === "help" && args.length) return out(await helpFor(args[0]));

  switch (cmd) {
    case undefined: case "help": case "-h": case "--help":
      return out(HELP);

    case "list": case "ls": {
      const type = option(args, "--type");
      const list = (await call("GET", "/api/artifacts")).filter((a) => !type || a.type === ({ dashboard: "data", deck: "slides" }[type] || type));
      if (asJson) return out(JSON.stringify(list.map(({ preview, ...a }) => a), null, 2));
      if (!list.length) return out("no artifacts yet; make one with: openrender new design");
      return out(list.map((a) => [a.id, a.type, clock(a.updatedAt),
        a.title + (a.readOnly ? " (read-only)" : "") + (a.pinned ? " (pinned)" : "")].join("\t")).join("\n"));
    }

    case "tools": {
      const all = (await toolbox()).list;
      if (!args.length) return show(all, all.map((t) => `${t.name}\t${t.description.split(/(?<=[.:;]) /)[0].slice(0, 110)}`).join("\n"));
      const want = args.join(",").split(",").filter(Boolean), got = want.map((n) => all.find((t) => t.name === n) || (() => { throw new CliError(`no tool ${n}; openrender tools lists them`); })());
      return show(got, got.map((t) => `${t.name}\n${t.description}\n${JSON.stringify(t.inputSchema)}`).join("\n\n"));
    }

    case "tool": {
      need(args, 1, "openrender tool <name> ['<json>' | file | -]");
      let text = args[1] ?? "{}", given;
      if (!/^\s*\{/.test(text)) text = await readText(text);
      try { given = JSON.parse(text); } catch (e) { throw new CliError(`the arguments aren't valid JSON: ${e.message}`); }
      return out(await runTool(args[0], given));
    }

    case "look": {
      const o = Object.fromEntries(["board", "slide", "page", "sheet", "part", "width", "draft"].map((k) => [k, option(args, `--${k}`)]).filter(([, v]) => v != null));
      if (option(args, "--dark", { flag: true })) o.dark = true;
      const times = option(args, "--times");
      if (times != null) o.times = times.split(",");
      const tweaks = option(args, "--tweaks");
      if (tweaks != null) { try { o.tweaks = JSON.parse(tweaks); } catch { throw new CliError(`--tweaks is JSON, e.g. '{"theme": "dark"}'`); } }
      const params = option(args, "--params");
      if (params != null) { try { o.params = JSON.parse(params); } catch { throw new CliError(`--params is a dashboard's filters as JSON, e.g. '{"region": "EMEA"}'`); } }
      need(args, 1, "openrender look <id> [--board f | --slide n | --page p | --sheet s | --times 1.5,0:04] [--part n] [--width px] [--dark] [--tweaks json] [--params json] [--draft d]");
      return out(await runTool("look_at", { id: args[0], ...o }));
    }

    case "edit": {
      need(args, 2, "openrender edit <id> <path> [file|-]   edits as JSON: [{\"find\": \"old\", \"replace\": \"new\"}]");
      let edits;
      try { edits = JSON.parse(await readText(args[2] || "-")); } catch (e) { throw e instanceof CliError ? e : new CliError(`the edits aren't valid JSON: ${e.message}`); }
      return out(await runTool("edit_file", { id: args[0], path: args[1], edits }));
    }

    case "ds-use":
      need(args, 2, "openrender ds-use <id> <design system id|none>");
      return out(await runTool("use_design_system", { id: args[0], system: args[1] === "none" ? null : args[1] }));

    case "new": {
      const language = option(args, "--language"), system = option(args, "--system") ?? option(args, "--design-system");
      const flag = args.find((x) => /^--\w/.test(x));
      if (flag) throw new CliError(`new has no ${flag}; it takes --language, --system and --json`);
      need(args, 1, "openrender new <design|whiteboard|doc|slides|sheet|dashboard|design-system|motion|html|react|svg|mermaid|part|code> [title] [--language l] [--system id|none]");
      const [type, ...rest] = args;
      const body = { type };
      if (language != null) {
        const { kindOf } = await import("../viewer/code-kinds.js");
        const { languageOf } = await import("../viewer/code-langs.js");
        if (!kindOf(type)) throw new CliError(`--language goes with code: openrender new code [title] --language ${language}`);
        if (!languageOf(language)) throw new CliError(`unknown language ${JSON.stringify(language)}; a name or an extension, like python or .py`);
        body.language = language;
        if (type === "code") body.kind = "code";
      }
      if (rest.length) body.title = rest.join(" ");
      if (system != null) body.designSystem = system === "none" ? null : system;
      let a = await call("POST", "/api/artifacts", body);
      if (body.designSystem && a.designSystem !== body.designSystem) a = await call("PATCH", `/api/artifacts/${enc(a.id)}`, { designSystem: body.designSystem });
      return show({ ...a, url: pageUrl(a) }, `${a.id}\n${pageUrl(a)}`);
    }

    case "show": {
      need(args, 1, "openrender show <id>");
      const a = await call("GET", `/api/artifacts/${enc(args[0])}`);
      const files = await call("GET", `/api/artifacts/${enc(args[0])}/files`);
      const { folder } = await call("GET", `/api/artifacts/${enc(args[0])}/storage`).catch(() => ({}));
      if (asJson) return out(JSON.stringify({ ...a, url: pageUrl(a), ...(folder ? { folder } : {}), files }, null, 2));
      const lines = [
        `id        ${a.id}`, `type      ${a.type}`, `title     ${a.title}`, `url       ${pageUrl(a)}`,
        ...(folder ? [`folder    ${folder}`] : []),
        `created   ${clock(a.createdAt) || "-"}`, `updated   ${clock(a.updatedAt) || "-"}`, `opened    ${clock(a.openedAt) || "-"}`,
        `pinned    ${a.pinned ? "yes" : "no"}`, `read-only ${a.readOnly ? "yes" : "no"}`,
      ];
      if (a.type === "code") {
        try {
          const c = await call("GET", `/api/artifacts/${enc(a.id)}/code`);
          lines.push(`kind      ${c.kind}`, `language  ${c.language}`, `lines     ${lineCount(c.text)}`);
        } catch {}
      }
      if (a.index && a.type === "design") {
        try {
          const c = JSON.parse((await call("GET", `/api/artifacts/${enc(a.id)}/files/${encPath(a.index)}`, null, { raw: true })).toString("utf8"));
          lines.push(`canvas    ${a.index}: ${(c.pages || []).length} pages, ${Object.keys(c.boards || {}).length} boards, ${Object.keys(c.notes || {}).length} notes`);
        } catch {}
      }
      if (a.type === "doc") {
        try {
          const d = await call("GET", `/api/artifacts/${enc(a.id)}/doc`);
          lines.push(`doc       ${d.tabs.length} tab${d.tabs.length === 1 ? "" : "s"}: ${d.tabs.map((t) => `${t.id} “${t.title}” (${t.words} words)`).join(", ")}`);
        } catch {}
      }
      if (a.type === "whiteboard") {
        try {
          const { board: b } = await call("GET", `/api/artifacts/${enc(a.id)}/board`);
          lines.push(`board     whiteboard.json: ${b.pages.length} page${b.pages.length === 1 ? "" : "s"}, ${Object.keys(b.items).length} items`);
        } catch {}
      }
      if (a.source?.url) lines.push(`source    ${a.source.url} (version ${a.source.version || "?"})`);
      lines.push(`files     ${files.length}`);
      for (const f of files.slice(0, 40)) lines.push(`  ${f.path}  ${f.size}`);
      if (files.length > 40) lines.push(`  ... ${files.length - 40} more (openrender files ${a.id})`);
      return out(lines.join("\n"));
    }

    case "files": {
      need(args, 1, "openrender files <id>");
      const files = await call("GET", `/api/artifacts/${enc(args[0])}/files`);
      return show(files, files.map((f) => `${f.path}\t${f.size}`).join("\n") || "(no files)");
    }

    case "url": {
      need(args, 1, "openrender url <id>");
      const a = await call("GET", `/api/artifacts/${enc(args[0])}`);
      return show({ id: a.id, url: pageUrl(a) }, pageUrl(a));
    }

    case "rename": {
      need(args, 2, "openrender rename <id> <title>");
      const [id, ...rest] = args;
      const a = await call("PATCH", `/api/artifacts/${enc(id)}`, { title: rest.join(" "), as: "agent", name: AGENT });
      return show(a, `${a.id}\t${a.title}`);
    }

    case "pin": case "unpin": {
      need(args, 1, `openrender ${cmd} <id>`);
      const a = await call("PATCH", `/api/artifacts/${enc(args[0])}`, { pinned: cmd === "pin" });
      return show(a, `${a.id}\t${a.pinned ? "pinned" : "unpinned"}`);
    }

    case "search": {
      const type = option(args, "--type"), folder = option(args, "--folder"), limit = option(args, "--limit"), inId = option(args, "--in");
      need(args, 1, "openrender search <words> [--type doc,slides] [--folder <folder>] [--limit n]   |   openrender search <any text, a colour, a class> --in <id>");
      if (inId) return out(await runTool("search_artifacts", { query: args.join(" "), id: inId }));
      const r = await call("GET", `/api/search?${new URLSearchParams({ q: args.join(" "), limit: limit || "20", ...(type ? { type } : {}), ...(folder ? { folder } : {}) })}`);
      const { boldHit } = await import("../mcp/home-tools.mjs");
      const bold = process.stdout.isTTY ? ["\x1b[1m", "\x1b[22m"] : ["**", "**"];
      return show(r, (r.total ? r.results.map((a) => [
        `${a.id}\t${a.type}\t${a.title}${a.archivedAt ? " (archived)" : ""}`,
        ...a.hits.map((h) => `    ${[h.kind === "text" ? "" : h.kind, h.where].filter(Boolean).join(" · ")}${h.kind !== "text" || h.where ? ": " : ""}${boldHit(h, ...bold)}\n      ${LINK}${h.url}`),
        ...(a.more ? [`    ${a.more} more`] : []),
      ].join("\n")).join("\n") + (r.total > r.results.length ? `\n${r.total - r.results.length} more renders (--limit)` : "") : "nothing found (only words are looked at: --in <id> looks in one artifact's files, styles and code too)") + (r.unread ? `\n${r.unread} older ones weren't looked into; one more word narrows it down` : ""));
    }

    case "folders": {
      const list = await call("GET", "/api/folders");
      const at = (f) => { const p = list.find((x) => x.id === f.parent); return p ? `${at(p)} / ${f.name}` : f.name; };
      return show(list, list.length ? list.map((f) => `${f.id}\t${f.renders}\t${at(f)}`).sort((a, b) => a.split("\t")[2].localeCompare(b.split("\t")[2])).join("\n") : "no folders yet; make one with: openrender folder new <name>");
    }

    case "folder": {
      const parent = option(args, "--in");
      const usage = "openrender folder new <name> [--in <folder>] | folder rename <folder> <name> | folder rm <folder>";
      need(args, 2, usage);
      const [what, ref, ...rest] = args;
      if (what === "new") { const f = await call("POST", "/api/folders", { name: [ref, ...rest].join(" "), ...(parent ? { parent } : {}) }); return show(f, `${f.id}\t${f.name}`); }
      if (what === "rename") { need(args, 3, usage); const f = await call("PATCH", `/api/folders/${enc(ref)}`, { name: rest.join(" ") }); return show(f, `${f.id}\t${f.name}`); }
      if (what !== "rm") throw new CliError(`usage: ${usage}`);
      const f = await call("DELETE", `/api/folders/${enc([ref, ...rest].join(" "))}`);
      return show(f, `${f.id}\tdeleted; what was in it is kept (${f.renders.length} render${f.renders.length === 1 ? "" : "s"})`);
    }

    case "move": {
      need(args, 2, "openrender move <id> <folder|->");
      const [id, ...to] = args, folder = to.join(" ");
      const a = await call("PATCH", `/api/artifacts/${enc(id)}`, { folder: folder === "-" ? null : folder });
      return show(a, `${a.id}\t${a.folder ? `in ${folder}` : "in no folder"}`);
    }

    case "archive": case "unarchive": {
      need(args, 1, `openrender ${cmd} <id>`);
      const a = await call("PATCH", `/api/artifacts/${enc(args[0])}`, { archived: cmd === "archive" });
      return show(a, `${a.id}\t${a.archivedAt ? "archived" : "back on the home page"}`);
    }

    case "dup": case "duplicate": {
      need(args, 1, "openrender dup <id>");
      const a = await call("POST", `/api/artifacts/${enc(args[0])}/duplicate`);
      return show({ ...a, url: pageUrl(a) }, `${a.id}\n${pageUrl(a)}`);
    }

    case "storage-file": case "storage-add": {
      const shared = option(args, "--shared", { flag: true }), name = option(args, "--name");
      need(args, 2, cmd === "storage-add" ? "openrender storage-add <id> <path> [--shared] [--name n]" : "openrender storage-file <id> <file id> [to|-]");
      const base = `/api/artifacts/${enc(args[0])}/runtime/files`;
      if (cmd === "storage-add") {
        const q = new URLSearchParams({ scope: shared ? "shared" : "personal", name: name || path.basename(args[1]), as: "agent", agent: AGENT });
        const r = await call("POST", `${base}?${q}`, await input(args[1]), { type: "application/octet-stream" });
        return show(r, `${r.id}\t${r.name}\t${r.shared ? "shared" : "personal"}${r.already ? "\twas there already" : ""}`);
      }
      const f = (await call("GET", `${base}?scope=all`)).files.find((x) => x.id === args[1]);
      if (!f) throw new CliError(`no file ${args[1]} here; openrender storage ${args[0]} lists them`);
      const buf = await call("GET", `${base}/${enc(f.id)}`, null, { raw: true });
      if (args[2] === "-") return process.stdout.write(buf);
      let at;
      try { at = saveAs(buf, f.name, args[2] || null); } catch (e) { throw new CliError(e.message); }
      return show({ ...f, path: at }, at);
    }

    case "storage": case "storage-set": case "storage-clear": {
      const from = cmd === "storage-set" ? option(args, "--base") : null;
      const force = cmd === "storage-set" && option(args, "--force", { flag: true }), empty = cmd === "storage-set" && option(args, "--empty", { flag: true });
      const shared = args.includes("--shared"), files = cmd === "storage-clear" && option(args, "--files", { flag: true });
      const a = args.filter((x) => x !== "--shared");
      const base = `/api/artifacts/${enc(a[0] || "")}/runtime/storage`;
      const scope = shared ? "shared" : "personal";
      if (cmd === "storage") {
        need(a, 1, "openrender storage <id> [key] [--shared]");
        if (a[1]) { const r = await call("GET", `${base}?scope=${scope}&key=${enc(a[1])}`); sayBase(r.hash, "storage-set"); return show(r, r.value); }
        const all = shared ? [await call("GET", `${base}?scope=shared`)] : [await call("GET", `${base}?scope=personal`), await call("GET", `${base}?scope=shared`)];
        const rows = all.flatMap((l) => l.entries.map((e) => ({ scope: l.shared ? "shared" : "personal", ...e })));
        const kept = (await call("GET", `${base.replace(/storage$/, "files")}?scope=all`)).files.filter((f) => !shared || f.shared);
        rows.push(...kept.map((f) => ({ scope: f.scope, file: f.id, name: f.name, type: f.type, bytes: f.size, at: f.at, by: f.byName || f.by })));
        return show(rows, rows.length ? rows.map((e) => (e.file ? `${e.scope}\tfile ${e.file}\t${e.name}\t${e.bytes} bytes\t${e.at}\t${e.by}` : `${e.scope}\t${e.key}\t${e.bytes} bytes\t${e.at || ""}`)).join("\n") : "nothing saved");
      }
      if (cmd === "storage-set") {
        need(a, 2, "openrender storage-set <id> <key> [file|-] [--shared]");
        const value = (await input(a[2] || "-", { empty })).toString("utf8");
        const r = await call("PUT", base, { scope, key: a[1], value, ...(force ? {} : { base: from ?? "none" }) }).catch((e) => {
          throw !from && /changed since it was read/.test(e.message) ? new CliError(`not saved: ${a[1]} holds something already, and it would be gone for good. Read it (openrender storage ${a[0]} ${a[1]}${shared ? " --shared" : ""}) and give its base, or add --force`) : e;
        });
        return show(r, `${r.key}\tsaved`);
      }
      if (option(a, "--undo", { flag: true })) {
        need(a, 1, "openrender storage-clear <id> --undo");
        const r = await call("PUT", base.replace(/storage$/, "cleared"), { restore: true });
        return show(r, `brought back ${[...(r.data ? [`${r.data.back} saved entr${r.data.back === 1 ? "y" : "ies"}`] : []), ...(r.files ? [`${r.files.back} file${r.files.back === 1 ? "" : "s"}`] : [])].join(" and ")}${r.data?.kept ? `; ${r.data.kept} saved again since stay as they are` : ""}${r.left ? "; run it again for what was cleared before that" : ""}`);
      }
      need(a, 2, "openrender storage-clear <id> personal|shared|all [--files]");
      if (files) {
        const r = await call("DELETE", `${base.replace(/storage$/, "files")}?${new URLSearchParams({ scope: a[1], keep: "1", as: "agent", agent: AGENT })}`);
        return show(r, `cleared ${r.cleared} file${r.cleared === 1 ? "" : "s"}${r.cleared ? "; storage-clear --undo brings them back, for 30 days" : ""}`);
      }
      const r = await call("DELETE", `${base}?scope=${enc(a[1])}&keep=1`);
      return show(r, `cleared ${r.cleared}`);
    }

    case "room": {
      const what = option(args, "--free"), days = option(args, "--days");
      const size = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1000)} KB`);
      if (what) { const r = await call("POST", "/api/room", { free: what, ...(days != null ? { days: Number(days) } : {}) }); return show(r, r.n ? `${size(r.bytes)} freed: ${r.n} ${{ cards: "card picture", trash: "render from the trash", pictures: "picture" }[r.what]}${r.n === 1 ? "" : r.what === "trash" ? "" : "s"}` : "nothing to free"); }
      const r = await call("GET", "/api/room");
      return show(r, [`${size(r.total)} in all${r.disk ? `; ${size(r.disk.free)} free on the disk` : ""}`, "",
        ...r.parts.map((p) => `${size(p.bytes).padStart(9)}  ${p.what}${p.free ? `   (${size(p.free)} can go: openrender room --free ${p.what})` : ""}`), "", "the biggest renders:",
        ...r.renders.slice(0, 10).map((a) => `${size(a.bytes).padStart(9)}  ${a.title}  ${a.id}${a.versions ? `, ${size(a.versions)} of it versions` : ""}`)].join("\n"));
    }

    case "rm": case "delete": {
      need(args, 1, "openrender rm <id>");
      const r = await call("DELETE", `/api/artifacts/${enc(args[0])}`);
      return show(r, `${r.id}\tmoved to the trash`);
    }

    case "get": {
      need(args, 2, "openrender get <id> <path>");
      const buf = await call("GET", `/api/artifacts/${enc(args[0])}/files/${encPath(args[1])}?read=1`, null, { raw: true });
      process.stdout.write(buf);
      sayBase(contentHash(buf), "put");
      return;
    }

    case "export": {
      const opt = Object.fromEntries(["board", "page", "slide", "fonts", "sheet", "view", "tab", "source", "time", "to"].map((k) => [k, option(args, `--${k}`)]));
      need(args, 1, "openrender export <id> [format] [--board f | --page p | --slide s | --tab t | --sheet s [--view v] | --source d | --time 0:04] [--fonts basic|pictures] [--to path]");
      const a = await call("GET", `/api/artifacts/${enc(args[0])}`);
      let at, r, x;
      try { x = exportUrl(a, { ...opt, format: args[1] }); r = await getExport(call, a, x); at = saveAs(r.body, r.name, opt.to); } catch (e) { throw e instanceof CliError ? e : new CliError(e.message); }
      return show({ id: a.id, path: at, size: r.body.length, left: r.left }, [at, ...(a.type === "slides" && x.format === "png" && !opt.slide ? ["only the first slide; --slide n takes another, zip takes them all"] : []), ...x.aside, ...leftLines(r.left).map((l) => `left out: ${l}`)].join("\n"));
    }

    case "import": {
      const id = option(args, "--into"), sheet = option(args, "--sheet"), text = option(args, "--text", { flag: true });
      need(args, 1, "openrender import <file> [title] [--into id] [--sheet s] [--text]");
      // (a plain text file is a doc of its words, unless it is plainly a table or goes into a sheet)
      const txt = /\.txt$/i.test(args[0]) ? localFile(args[0], { kind: "sheet", arg: "import", ToolError: CliError }) : null;
      if (txt ? isSheetText(txt, { id, sheet, text }) : isSheetFile(args[0])) {
        const r = await importSheet({ call: (method, p, body, type) => call(method, p, body, type ? { type } : undefined), name: AGENT, path: args[0], title: args.slice(1).join(" ") || null, id, sheet, text, Err: CliError });
        return show(r, sheetImported(r, LINK + r.url, { undo: `openrender undo ${r.id} --last 1 takes it back` }));
      }
      if (id || sheet || text) throw new CliError("--into, --sheet and --text are for an Excel, CSV or TSV file");
      let body = txt;
      if (!body) try { body = fs.readFileSync(args[0]); } catch (e) { throw new CliError(`cannot read ${args[0]}: ${e.code || e.message}`); }
      const r = await call("POST", importUrl(args.slice(1).join(" "), args[0], AGENT), body, { type: "application/zip" });
      return show(r, imported(r, LINK + r.url));
    }

    case "kept": {
      need(args, 1, "openrender kept <id> [key]");
      const [id, key] = args;
      if (key) {
        const r = await call("POST", `/api/artifacts/${enc(id)}/files?restore=${enc(key)}&as=agent&name=${enc(AGENT)}`);
        return show(r, `${r.path}\tput back`);
      }
      const list = await call("GET", `/api/artifacts/${enc(id)}/files?kept=1`);
      return show(list, list.map((k) => `${k.key}\t${k.why}\t${clock(k.at)}\t${k.path}\t${k.size}`).join("\n") || "nothing kept");
    }

    case "put": {
      let base = option(args, "--base");
      const force = option(args, "--force", { flag: true }), empty = option(args, "--empty", { flag: true });
      need(args, 2, "openrender put <id> <path> [file|-] [--base b]");
      const [id, p, from = "-"] = args;
      const body = await input(from, { empty });
      if (base == null) {
        const now = await fileBytes(id, p);
        if (now?.length && !now.equals(body) && !force) throw new CliError(unread(p, `openrender get ${id} ${/^[\w./@+-]+$/.test(p) ? p : `'${p.replace(/'/g, "'\\''")}'`}`));
        if (!force) base = contentHash(now);
      }
      const q = new URLSearchParams({ as: "agent", name: AGENT, ...(base ? { base } : {}) });
      const r = await call("PUT", `/api/artifacts/${enc(id)}/files/${encPath(p)}?${q}`, body, { type: "application/octet-stream" });
      return show(r, `${r.id}\t${r.path}\t${r.size} bytes\tbase ${r.hash}`);
    }

    case "ops": {
      const force = option(args, "--force", { flag: true });
      need(args, 1, "openrender ops <id> [file|-] [--force]");
      const [id, from = "-"] = args;
      const text = (await input(from)).toString("utf8");
      let list;
      try { list = JSON.parse(text); } catch { throw new CliError("the ops must be JSON: a list of ops, or {\"ops\": [...]}"); }
      if (!Array.isArray(list)) list = list?.ops;
      if (!force) await knowsWhat(id, list, "canvas");
      const r = await call("POST", `/api/artifacts/${enc(id)}/canvas/ops`, { ops: list, client: "cli", as: "agent", name: AGENT });
      return show(r, `${r.id}\t${list.length} op${list.length === 1 ? "" : "s"} applied\t${JSON.stringify(r.results)}`);
    }

    case "board": {
      need(args, 1, "openrender board <id> [page]");
      const [id, pageId] = args;
      const r = await call("GET", `/api/artifacts/${enc(id)}/board?read=${asJson || !pageId ? "1" : enc(JSON.stringify({ page: pageId }))}`);
      const b = r.board;
      if (asJson) return out(JSON.stringify(b, null, 2));
      const pages = pageId ? b.pages.filter((p) => p.id === pageId) : b.pages;
      if (!pages.length) throw new CliError(`no page ${pageId}; the pages are ${b.pages.map((p) => p.id).join(", ")}`);
      const order = (b.order || []).filter((k) => b.items[k]).concat(Object.keys(b.items).filter((k) => !(b.order || []).includes(k)));
      const lines = [];
      for (const p of pages) {
        const ids = order.filter((k) => (b.items[k].page ?? b.pages[0].id) === p.id);
        lines.push(`${p.id}  ${p.name}  (${ids.length} item${ids.length === 1 ? "" : "s"})`);
        for (const k of ids) {
          const it = b.items[k];
          const end = (e) => (e?.item ? e.item + (e.side ? `:${e.side}` : "") : e ? `(${e.x},${e.y})` : "?");
          const where = it.kind === "connector" ? `${end(it.from)} -> ${end(it.to)}` : `${it.x},${it.y}${it.w ? ` ${it.w}x${it.h ?? ""}` : ""}`;
          const words = it.text || it.title || it.label || it.name || "";
          const kind = it.kind === "shape" ? `shape:${it.shape || "rect"}` : it.kind;
          lines.push(`  ${k}\t${kind}\t${where}${it.parent ? `\tin ${it.parent}` : ""}${words ? `\t${JSON.stringify(words.length > 60 ? words.slice(0, 60) + "…" : words)}` : ""}`);
        }
      }
      return out(lines.join("\n"));
    }

    case "board-ops": {
      need(args, 1, "openrender board-ops <id> [file|-]");
      const [id, from = "-"] = args;
      const text = (await input(from)).toString("utf8");
      let list;
      try { list = JSON.parse(text); } catch { throw new CliError("the ops must be JSON: a list of ops, or {\"ops\": [...]}"); }
      if (!Array.isArray(list)) list = list?.ops;
      const r = await call("POST", `/api/artifacts/${enc(id)}/board/ops`, { ops: list, client: "cli", as: "agent", name: AGENT });
      return show(r, `${r.id}\t${list.length} op${list.length === 1 ? "" : "s"} applied\t${JSON.stringify(r.results)}`);
    }

    case "deck": {
      need(args, 1, "openrender deck <id>");
      const [id] = args;
      const d = await call("GET", `/api/artifacts/${enc(id)}/deck?read=1`);
      if (asJson) return out(JSON.stringify(d, null, 2));
      const { slideParts } = await import("../viewer/slide-layouts.js");
      const lines = [`${d.deck.size} (${d.w} x ${d.h}), background ${d.deck.background}, ${d.deck.slides.length} slide${d.deck.slides.length === 1 ? "" : "s"}`];
      for (const [i, s] of d.deck.slides.entries()) {
        let text = "";
        try { text = (await call("GET", `/api/artifacts/${enc(id)}/files/project/${enc(s.file)}`, undefined, { raw: true })).toString("utf8"); } catch {}
        const words = slideParts(text).filter((p) => p.words).map((p) => p.words.replace(/\s+/g, " ")).join(" | ");
        lines.push(`${i + 1}\t${s.id}\t${s.layout || "-"}${s.skip ? "\tskipped" : ""}\t${words}${s.notes ? `\tnotes: ${s.notes.replace(/\s+/g, " ").slice(0, 80)}` : ""}`);
      }
      return out(lines.join("\n"));
    }

    case "deck-ops": {
      const force = option(args, "--force", { flag: true });
      need(args, 1, "openrender deck-ops <id> [file|-] [--force]");
      const [id, from = "-"] = args;
      const text = (await input(from)).toString("utf8");
      let list;
      try { list = JSON.parse(text); } catch { throw new CliError("the ops must be JSON: a list of ops, or {\"ops\": [...]}"); }
      if (!Array.isArray(list)) list = list?.ops;
      if (!force) await knowsWhat(id, list, "deck");
      const r = await call("POST", `/api/artifacts/${enc(id)}/deck/ops`, { ops: list, client: "cli", as: "agent", name: AGENT });
      return show(r, `${r.id}\t${list.length} op${list.length === 1 ? "" : "s"} applied\t${JSON.stringify(r.results)}`);
    }

    case "versions": {
      need(args, 1, "openrender versions <id>");
      const list = await call("GET", `/api/artifacts/${enc(args[0])}/versions?read=0`);
      const by = (v) => (v.authors?.length ? v.authors : v.author ? [v.author] : []).map((a) => a.name + (a.kind === "agent" ? " (agent)" : "")).join(", ");
      return show(list, list.length ? list.map((v) => `${v.id}\t${v.at}\t${by(v)}${v.current ? "\tcurrent" : ""}${v.restoredFrom ? `\trestored from ${v.restoredFrom}` : v.undid ? `\tundid ${v.undid}'s change` : v.putBack ? `\tput back ${v.putBack}'s change` : ""}`).join("\n") : "no versions yet");
    }

    case "changes": {
      need(args, 1, "openrender changes <id> [change]");
      const [id, c] = args;
      if (c) {
        const one = await call("GET", `/api/artifacts/${enc(id)}/agent/changes/${enc(c)}`);
        return show(one, [`${one.id}\t${one.agent.name}\t${one.at}\t${one.summary}${one.undone ? `\tundone by ${one.undone.by.name}` : ""}`, ...one.parts.map((p) => `\n${p.noun} ${p.what}: ${p.label}${p.before != null ? `\n- ${p.before.replace(/\n/g, "\n- ")}` : ""}${p.after != null ? `\n+ ${p.after.replace(/\n/g, "\n+ ")}` : ""}`), ...(one.overlaps.length ? [`\nedited since: ${one.overlaps.map((o) => o.label).join("; ")}`] : [])].join("\n"));
      }
      const list = (await call("GET", `/api/artifacts/${enc(id)}/agent`)).changes;
      return show(list, list.length ? list.map((x) => `${x.id}\t${x.at}\t${x.agent.name}\t${x.undoes ? `undid ${x.undoes}` : x.summary}${x.undone ? `\tundone by ${x.undone.by.name}` : ""}`).join("\n") : "no agent changed this yet");
    }

    case "undo": {
      const keep = option(args, "--keep", { flag: true }), all = option(args, "--undo-theirs", { flag: true }), last = option(args, "--last"), only = option(args, "--only");
      need(args, 1, "openrender undo <id> [change] [--last n] [--only a,b] [--keep | --undo-theirs]");
      if (last != null && !(Number(last) >= 1)) throw new CliError("--last is how many of the change's last writes to undo, from 1");
      const [id, c = "latest"] = args;
      try {
        const r = await call("POST", `/api/artifacts/${enc(id)}/agent/changes/${enc(c)}/undo`, { as: "agent", name: AGENT, client: "cli", ...(last != null ? { writes: Number(last) } : {}), ...(only ? { only: only.split(",").map((x) => x.trim()).filter(Boolean) } : {}), ...(keep || all ? { overlaps: all ? "undo" : "keep" } : {}) });
        return show(r, [`undone ${r.undone}${r.version ? `: a new version ${r.version}` : ""}${r.change ? ` (openrender undo ${id} ${r.change} puts it back)` : ""}`, ...(r.kept.length ? [`kept as edited since: ${r.kept.join("; ")}`] : []), ...r.notes, ...(r.still ? [`still there: ${stillText(r.still, { all: `openrender undo ${id} ${r.still.change}`, one: `openrender undo ${id}` })}`] : [])].join("\n"));
      } catch (e) {
        if (!e.data?.overlaps) throw e;
        throw new CliError(`${e.message}:\n${overlapText(e.data.overlaps)}\n${e.data.change && c === "latest" ? `openrender undo ${id} ${e.data.change}${e.data.writes ? ` --last ${e.data.writes}` : ""} with ` : ""}--keep leaves those parts as they are now, --undo-theirs undoes them too (ask the user)`);
      }
    }

    case "restore": {
      const base = option(args, "--base");
      need(args, 2, "openrender restore <id> <version> [--base hash]");
      const [id, v] = args;
      const r = await call("POST", `/api/artifacts/${enc(id)}/versions/${enc(v)}/restore`, { as: "agent", name: AGENT, ...(base ? { base } : {}) });
      return show(r, r.unchanged ? `${v} is the current version already` : `restored ${v}: a new version ${r.version}`);
    }

    case "turn-into": {
      need(args, 2, "openrender turn-into <id> doc|slides|design|data");
      const [id, to] = args;
      const r = await call("POST", `/api/artifacts/${enc(id)}/turn-into`, { to: to === "dashboard" ? "data" : to, as: "agent", name: AGENT });
      return show({ ...r, url: LINK + r.url }, [`${r.id}\t${r.title}\t${LINK}${r.url}`, ...(r.left || []).map((t) => `left out: ${t}`)].join("\n"));
    }

    case "sheet": {
      const range = option(args, "--range");
      const formulas = option(args, "--formulas", { flag: true }), view = option(args, "--view");
      need(args, 1, "openrender sheet <id> [sheet] [--range A1:F20] [--formulas] [--view v]");
      const [id, sheet] = args;
      const q = new URLSearchParams({ read: "1", ...(asJson ? {} : { cut: "40" }), formats: "1", ...(sheet ? { sheet } : {}), ...(range ? { range } : {}), ...(view ? { view } : {}), ...(formulas || asJson ? { formulas: "1" } : {}) });
      const v = await call("GET", `/api/artifacts/${enc(id)}/sheet/values?${q}`);
      if (asJson) return out(JSON.stringify(v, null, 2));
      const { sheetTable } = await import("../mcp/sheet-tools.mjs");
      const p = v.protection, locked = p?.sheet ? " · protected, the whole tab" : p?.ranges.length ? ` · protected: ${p.ranges.join(", ")}` : "";
      const lines = [`${v.sheet.name} (${v.sheet.id})${v.sheets.length > 1 ? ` of ${v.sheets.map((x) => x.name).join(", ")}` : ""} · ${v.used ? `used ${v.used}` : "empty"}${locked}`, sheetTable(v)];
      if (formulas && Object.keys(v.formulas || {}).length) lines.push("", ...Object.entries(v.formulas).map(([k, f]) => `${k}\t${f}`));
      return out(lines.join("\n"));
    }

    case "sheet-fill": case "sheet-refresh": {
      const sheet = option(args, "--sheet"), at = option(args, "--at"), file = option(args, "--file"), over = option(args, "--over", { flag: true }), fresh = cmd === "sheet-refresh";
      need(args, fresh ? 1 : 2, fresh ? "openrender sheet-refresh <id> [source] [--file path] [--over]" : "openrender sheet-fill <id> <url|file> [--sheet s] [--at A1] [--over]");
      const { readSource } = await import("../mcp/sheet-tools.mjs");
      const id = args[0], body = { client: "cli", as: "agent", name: AGENT, ...(sheet ? { sheet } : {}), ...(at ? { at } : {}), ...(over ? { over: true } : {}) };
      let to = "";
      if (fresh) {
        let src = args[1];
        if (!src) {
          const list = (await call("GET", `/api/artifacts/${enc(id)}/sheet/values${sheet ? `?sheet=${enc(sheet)}` : ""}`)).sources || [];
          if (list.length !== 1) throw new CliError(list.length ? `say which: ${list.map((x) => `${x.id} (${x.range} from ${x.url || x.name})`).join(", ")}` : "nothing on this sheet fills from an address or a file; --sheet names another sheet");
          src = list[0].id;
        }
        to = `/${enc(src)}/refresh`;
        if (file) Object.assign(body, readSource(file, CliError));
      } else Object.assign(body, /^https?:/i.test(args[1]) ? { url: args[1] } : readSource(args[1], CliError));
      const r = await call("POST", `/api/artifacts/${enc(id)}/sheet/sources${to}`, body);
      return show(r, `${id}\t${r.range}\t${r.rows} row${r.rows === 1 ? "" : "s"}${r.truncated ? " (there were more)" : ""}\t${r.source}${r.note ? `\n${r.note}` : ""}`);
    }

    case "sheet-functions": {
      const { functionHelp } = await import("../mcp/sheet-tools.mjs");
      const list = functionHelp(args.join(" "));
      if (!list.length) throw new CliError(`no function has "${args.join(" ")}" in its name or its line of help`);
      return show(list, list.map((f) => `${f.name}(${f.args})\t${f.about}`).join("\n"));
    }

    case "sheet-ops": {
      const over = option(args, "--over", { flag: true });
      need(args, 1, "openrender sheet-ops <id> [file|-] [--over]");
      const [id, from = "-"] = args;
      const text = (await input(from)).toString("utf8");
      let list;
      try { list = JSON.parse(text); } catch { throw new CliError("the ops must be JSON: a list of ops, or {\"ops\": [...]}"); }
      if (!Array.isArray(list)) list = list?.ops;
      const r = await call("POST", `/api/artifacts/${enc(id)}/sheet/ops`, { ops: list, client: "cli", ...(over ? { over: true } : {}), as: "agent", name: AGENT });
      return show(r, `${id}\t${list.length} op${list.length === 1 ? "" : "s"} applied\t${JSON.stringify(r.results)}`);
    }

    case "dash": {
      const report = option(args, "--report", { flag: true });
      need(args, 1, "openrender dash <id> [--report]");
      const [id] = args;
      const d = await call("GET", `/api/artifacts/${enc(id)}/dash?read=${enc(JSON.stringify({ files: asJson }))}`);
      const r = report ? await call("GET", `/api/artifacts/${enc(id)}/dash/report?wait=20`) : null;
      if (asJson) return out(JSON.stringify(r ? { ...d, report: r } : d, null, 2));
      const lines = [`${d.meta?.title || id} (${id}) · ${LINK}/a/${enc(id)}`];
      lines.push(`filters: ${Object.keys(d.params || {}).length ? JSON.stringify(d.params) : "none"}`, `look: ${d.look?.system?.name || "default"}${d.look?.tweaks ? ` with ${JSON.stringify(d.look.tweaks)}` : ""}`);
      const ds = Object.entries(d.datasets || {});
      lines.push(ds.length ? "datasets:" : "datasets: none");
      for (const [k, v] of ds) lines.push(`  ${k}\t${v.source?.kind || "?"}\t${v.title || ""}${v.updated?.at ? `\tupdated ${clock(v.updated.at)}${v.updated.by ? ` by ${v.updated.by}` : ""}` : ""}`);
      lines.push(`files: ${Object.entries(d.files || {}).map(([k, t]) => `${k} (${t.length} chars)`).join(", ") || "none"}`);
      const rep = r || d.report || {};
      if (rep.check) {
        lines.push((r ? r.fresh : d.checked !== false) ? `check: ${rep.check.state}${rep.check.at ? ` at ${rep.check.at}` : ""}` : `check: not checked since the last write by an agent (before it: ${rep.check.state})`);
        for (const e of (r ? r.fresh : d.checked !== false) ? rep.check.page || [] : []) lines.push(`  - ${e.what}${e.where ? ` (where: ${e.where})` : ""}`);
      } else lines.push(r && !r.open ? "check: none (nobody has the page open)" : "check: none yet");
      return out(lines.join("\n"));
    }

    case "dash-write": {
      const force = option(args, "--force", { flag: true });
      need(args, 1, "openrender dash-write <id> [file|-] [--force]");
      const [id, from = "-"] = args;
      const text = (await input(from)).toString("utf8");
      let list;
      try { list = JSON.parse(text); } catch { throw new CliError("the writes must be JSON: a list of writes, or {\"writes\": [...]}"); }
      if (!Array.isArray(list)) list = list?.writes;
      if (!Array.isArray(list) || !list.length) throw new CliError("the writes are a list: [{\"op\": \"set\", \"path\": \"dash/meta\", \"data\": {\"title\": \"Sales\"}}]");
      if (!force) {
        const { writes, unread } = await basedWrites(list, { read: () => call("GET", `/api/artifacts/${enc(id)}/dash`) });
        if (unread.length) throw new CliError(`nothing was written: ${unread.join(", ")} ${unread.length === 1 ? "is" : "are"} there already, and the user may have changed ${unread.length === 1 ? "it" : "them"}. Read ${unread.length === 1 ? "it" : "them"} with: openrender dash ${id} --json, make your change on that, and add "base": "<its line under bases>" to ${unread.length === 1 ? "the write" : "each write"}. --force writes over ${unread.length === 1 ? "it as it is" : "them as they are"} now`);
        list = writes;
      }
      const r = await call("POST", `/api/artifacts/${enc(id)}/dash/write`, { writes: list, client: "cli", as: "agent", name: AGENT });
      return show(r, `${id}\t${r.paths.length} written: ${r.paths.join(", ")}`);
    }

    case "dash-upload": {
      need(args, 2, "openrender dash-upload <id> <file>");
      const [id, file] = args;
      let buf;
      try { buf = fs.readFileSync(file); } catch (e) { throw new CliError(`cannot read ${file}: ${e.code || e.message}`); }
      const name = file.split(/[\\/]/).pop();
      const r = await call("POST", `/api/artifacts/${enc(id)}/dash/upload?name=${enc(name)}`, buf, { type: "application/octet-stream" });
      return show(r, `${r.url}\t${r.name}\t${r.format}\t${r.size} bytes\nuse it as {"kind": "file", "url": "${r.url}", "name": "${r.name}", "format": "${r.format}"}`);
    }

    case "ds": {
      need(args, 1, "openrender ds <id> [path]");
      const [id, file] = args;
      if (file) {
        const buf = await call("GET", `/api/artifacts/${enc(id)}/ds/file?path=${enc(file.replace(/^project\//, ""))}`, null, { raw: true });
        process.stdout.write(buf);
        process.stderr.write(`(base ${contentHash(buf)}: in openrender ds-write's JSON, {"files": {...}, "bases": {"${file.replace(/^project\//, "")}": "${contentHash(buf)}"}}, so your write is refused if this changed meanwhile)\n`);
        return;
      }
      if (asJson) return out(JSON.stringify(await call("GET", `/api/artifacts/${enc(id)}/ds`), null, 2));
      const a = await call("GET", `/api/artifacts/${enc(id)}`);
      const text = (await call("GET", `/api/artifacts/${enc(id)}/ds/summary`, null, { raw: true })).toString("utf8");
      return out(`${a.title} (${id}) · ${LINK}/a/${enc(id)}\n\n${text}`);
    }

    case "ds-default": {
      const d = args.length ? await call("PUT", "/api/defaults", { designSystem: args[0] === "none" ? null : args[0] }) : await call("GET", "/api/defaults");
      return show(d, d.designSystem ? `${d.designSystem.id}\t${d.designSystem.title}` : "none: new designs and decks start plain");
    }

    case "ds-sync": {
      const title = option(args, "--title"), id = option(args, "--id"), mine = option(args, "--mine", { flag: true }), code = option(args, "--code", { flag: true });
      need(args, 1, "openrender ds-sync <folder> [--title t] [--id id] [--mine | --code]");
      if (mine && code) throw new CliError("--mine or --code, not both");
      let r;
      try { r = await syncFolder({ call, folder: args[0], title, id, edits: mine ? "mine" : code ? "code" : "ask", who: { as: "agent", name: AGENT } }); } catch (e) {
        throw new CliError(String(e.message || e).replace('Sync again with edits "mine" to keep what is here in those places, or "code" to take the code\'s', "Run it again with --mine to keep what is here in those places, or --code to take the code's"));
      }
      return show(r, syncLines(r, LINK + `/a/${r.id}`, { again: `openrender ds-sync ${/^[\w./~-]+$/.test(args[0]) ? args[0] : JSON.stringify(args[0])}` }).join("\n"));
    }

    case "ds-write": {
      const force = option(args, "--force", { flag: true });
      need(args, 1, "openrender ds-write <id> [file|-] [--force]");
      const [id, from = "-"] = args;
      const text = (await input(from)).toString("utf8");
      let files;
      try { files = JSON.parse(text); } catch { throw new CliError("the files must be JSON: {\"README.md\": \"...\", \"old.md\": null}"); }
      const note = files && typeof files.note === "string" ? files.note : undefined;
      const bases = files && typeof files.files === "object" && files.bases && typeof files.bases === "object" ? files.bases : {};
      if (files && typeof files.files === "object" && !Array.isArray(files.files)) files = files.files;
      if (!files || typeof files !== "object" || Array.isArray(files) || !Object.keys(files).length) throw new CliError("the files are {path: text | {\"base64\": \"...\"} | null}");
      if (!force) {
        const now = await call("GET", `/api/artifacts/${enc(id)}/ds`);
        const there = new Set(now.version ? now.files.filter((x) => x.text?.trim()).map((x) => x.path) : []);
        const same = (p) => now.files.find((x) => x.path === p)?.text === files[p];
        const blind = Object.keys(files).filter((p) => bases[p] == null && there.has(p.replace(/^(\.\/|project\/)/, "")) && !same(p) && !GENERATED(p.replace(/^(\.\/|project\/)/, "")));
        // fonts and pictures, by their bytes
        for (const p of Object.keys(files)) {
          const rel = p.replace(/^(\.\/|project\/)/, "");
          if (bases[p] != null || blind.includes(p) || !now.files.some((x) => x.path === rel && x.text == null && x.size)) continue;
          const old = await dsFile(id, rel);
          if (old?.length && !(files[p]?.base64 != null && old.equals(Buffer.from(String(files[p].base64).replace(/^data:[^,]*;base64,/, ""), "base64")))) blind.push(p);
        }
        if (blind.length) throw new CliError(`nothing was written: ${blind.join(", ")} ${blind.length === 1 ? "is" : "are"} already there, and the user may have changed ${blind.length === 1 ? "it" : "them"}. Read each with: openrender ds ${id} <path>, make your change on that, and give the base it prints: {"files": {...}, "bases": {${JSON.stringify(blind[0])}: "<base>"}}. --force writes over ${blind.length === 1 ? "it" : "them"}`);
      }
      const r = await call("POST", `/api/artifacts/${enc(id)}/ds/files`, { files, bases, note, client: "cli", as: "agent", name: AGENT });
      const lines = [`wrote ${r.wrote.length}, removed ${r.removed.length}${r.skipped?.length ? `, not kept ${r.skipped.length}` : ""}`];
      for (const x of r.skipped || []) lines.push(`  ${x.path}: ${x.reason}`);
      lines.push(r.drops?.length ? `${r.drops.length} value${r.drops.length === 1 ? "" : "s"} skipped:` : "nothing skipped");
      for (const d of r.drops || []) lines.push(`  ${d.family}${d.name ? " " + d.name : ""}${d.theme ? ` (${d.theme})` : ""}: ${d.reason}`);
      if (r.noFont?.length) lines.push(`no font file here for ${r.noFont.join(" and ")}: from Google Fonts where it has it; openrender ds-upload <id> <file> fonts/<name> puts one in`);
      if (Object.keys(r.hashes || {}).length) lines.push(`bases for the next ds-write: ${JSON.stringify(r.hashes)}`);
      return show(r, lines.join("\n"));
    }

    case "ds-upload": {
      let base = option(args, "--base");
      const force = option(args, "--force", { flag: true });
      need(args, 3, "openrender ds-upload <id> <file> <path> [--base b | --force]");
      const [id, file] = args, to = args[2].replace(/^\.\//, "").replace(/^project\//, "");
      let buf;
      try { buf = fs.readFileSync(file); } catch (e) { throw new CliError(`cannot read ${file}: ${e.code || e.message}`); }
      if (base == null && !force) {
        const old = await dsFile(id, to);
        if (old?.length && !old.equals(buf)) throw new CliError(`nothing was written: ${to} is there already, and the user may have put it there. Give it another path, or look at it (openrender ds ${id} ${to} > file) and add --base <the base it prints>. --force writes over it as it is now`);
        base = contentHash(old);
      }
      const q = new URLSearchParams({ path: to, client: "cli", as: "agent", name: AGENT, ...(base != null ? { base } : {}) });
      const r = await call("POST", `/api/artifacts/${enc(id)}/ds/upload?${q}`, buf, { type: "application/octet-stream" });
      return show(r, `${r.path}\t${r.size} bytes${r.wrote.includes("tokens.json") ? "\tadded to type.fonts" : ""}`);
    }

    case "code": {
      const version = option(args, "--version");
      need(args, 1, "openrender code <id> [--version v]");
      const c = await call("GET", `/api/artifacts/${enc(args[0])}/code${version ? `?version=${enc(version)}` : ""}`);
      if (asJson) return out(JSON.stringify(c, null, 2));
      process.stdout.write(c.text);
      process.stderr.write(`(${c.kind}, ${c.language}, version ${c.version || "none yet"}, ${version ? "an earlier version" : `hash ${c.hash}`})\n${c.problem ? `it doesn't run: ${renderError(c.problem)}\n` : ""}`);
      return;
    }

    case "code-write": {
      const base = option(args, "--base"), kind = option(args, "--kind"), empty = option(args, "--empty", { flag: true });
      let language = option(args, "--language");
      need(args, 1, "openrender code-write <id> [file|-] [--base h] [--kind k] [--language l]");
      const [id, from = "-"] = args;
      const text = (await input(from, { empty })).toString("utf8");
      let note = "";
      const { guessKind, KINDS, kindOf } = await import("../viewer/code-kinds.js");
      const { languageOf } = await import("../viewer/code-langs.js");
      // What the file's name says it is; "text" when it says nothing.
      const file = from === "-" ? { kind: "code", language: "text" } : guessKind("", from);
      if (file.language !== "text" && kind != null) {
        if (language == null && [file.kind, "code"].includes(kindOf(kind))) language = file.language;
      } else if (file.language !== "text") {
        // Another kind than the render has: never changed, or written over, without being asked.
        const now = await call("GET", `/api/artifacts/${enc(id)}/code`);
        const name = from.split(/[\\/]/).pop(), asFile = languageOf(language ?? file.language)?.id;
        const a = (w) => `${/^(SVG|HTML|XML|[AEIO])/.test(w) ? "an" : "a"} ${w}`;
        if (file.kind !== now.kind && !(now.kind === "code" && asFile === now.language)) {
          throw new CliError(`not written: ${name} looks like ${a(file.kind === "code" ? `${languageOf(file.language).name} file` : KINDS[file.kind].one)}, and this render is ${a(KINDS[now.kind].one)}. Add --kind ${file.kind}${file.kind === "code" ? ` --language ${file.language}` : ""} to change the render, or --kind ${now.kind} to keep its kind`);
        }
        if (language == null && file.kind === now.kind && asFile !== now.language) note = `\tkept as ${now.language} (--language ${asFile} changes it)`;
      }
      let r;
      try { r = await call("PUT", `/api/artifacts/${enc(id)}/code`, { text, ...(base != null ? { base } : {}), ...(kind != null ? { kind } : {}), ...(language != null ? { language } : {}), client: "cli", as: "agent", name: AGENT }); } catch (e) { throw codeRefused(e); }
      return show(r, `${id}\t${r.unchanged ? "unchanged" : "written"}\t${r.kind}\t${r.language}\t${r.lines} line${r.lines === 1 ? "" : "s"}\tversion ${r.version}\thash ${r.hash}${note}${r.problem ? `\nit doesn't run: ${renderError(r.problem)}` : ""}`);
    }

    case "code-edit": {
      const base = option(args, "--base");
      need(args, 1, "openrender code-edit <id> [file|-] [--base h]");
      const [id, from = "-"] = args;
      const text = await readText(from);
      let list;
      try { list = JSON.parse(text); } catch { throw new CliError("the edits must be JSON: a list of edits, or {\"edits\": [...]}"); }
      if (!Array.isArray(list)) list = list?.edits;
      let r;
      try { r = await call("POST", `/api/artifacts/${enc(id)}/code/edits`, { edits: list, ...(base != null ? { base } : {}), client: "cli", as: "agent", name: AGENT }); } catch (e) { throw codeRefused(e); }
      return show(r, `${id}\t${r.unchanged ? "unchanged" : `${list.length} edit${list.length === 1 ? "" : "s"} applied`}\tversion ${r.version}\thash ${r.hash}${r.problem ? `\nit doesn't run: ${renderError(r.problem)}` : ""}`);
    }

    case "code-diff": {
      const from = option(args, "--from"), to = option(args, "--to");
      need(args, 1, "openrender code-diff <id> [--from v] [--to v]");
      const d = await call("GET", `/api/artifacts/${enc(args[0])}/code/diff?${new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) })}`);
      return show(d, d.unified || "no lines changed");
    }

    case "code-check": {
      const wait = option(args, "--wait") ?? "3";
      need(args, 1, "openrender code-check <id> [--wait s]");
      if (!(Number(wait) >= 0)) throw new CliError("--wait is a number of seconds, 60 at most");
      const at = `/api/artifacts/${enc(args[0])}/code`;
      const c = await call("GET", at);
      if (c.kind === "code") return show({ runs: false }, "a code file is shown as text; there is nothing to run");
      const r = c.problem ? { ran: false, ok: false, errors: [c.problem] } : await call("GET", `${at}/report?wait=${enc(Math.min(60, Number(wait)))}`);
      const errors = (r.errors || []).map((e) => `  ${renderError(e)}`);
      return show(r, [c.problem ? "it doesn't compile:" : r.why ? `not run just now, because ${r.why}: try again` : !r.ran ? "not run: no open page has run this text; give the user the link" : !errors.length ? `ran without errors${r.watched == null ? "" : ` (watched ${r.watched} s)`}` : r.ok ? "ran, with something blocked:" : "ran with errors:", ...errors].join("\n"));
    }

    case "doc": {
      need(args, 1, "openrender doc <id> [tab]");
      const [id, tab] = args;
      const info = await call("GET", `/api/artifacts/${enc(id)}/doc?read=1`);
      const t = tab ? (info.tabs.find((x) => x.id === tab || x.title.toLowerCase() === tab.toLowerCase()) || null) : info.tabs[0];
      if (!t) throw new CliError(`no tab ${tab}; the tabs are ${info.tabs.map((x) => `${x.id} (${x.title})`).join(", ")}`);
      const r = await call("GET", `/api/artifacts/${enc(id)}/doc/tabs/${enc(t.id)}`);
      if (asJson) return out(JSON.stringify(r, null, 2));
      process.stdout.write(r.markdown);
      if (info.tabs.length > 1) process.stderr.write(`(tab ${r.tab} of ${info.tabs.map((x) => x.id).join(", ")})\n`);
      sayBase(r.hash, "doc-write");
      return;
    }

    // A doc's text as another file, and the width of its page.
    case "doc-export": {
      const format = option(args, "--format") || option(args, "-f"), to = option(args, "-o") || option(args, "--out"), tab = option(args, "--tab");
      need(args, 1, "openrender doc-export <id> [--tab t] [--format md|txt|html|docx|pdf] [-o file]");
      const f = (format || /\.(md|txt|html|docx|pdf)$/i.exec(to || "")?.[1] || "txt").toLowerCase();
      if (!to && /^(docx|pdf)$/.test(f)) throw new CliError(`a ${f} isn't text: say where it goes with -o file.${f}`);
      const { body, left } = await call("GET", `/api/artifacts/${enc(args[0])}/doc/export?format=${enc(f)}${tab ? `&tab=${enc(tab)}` : ""}`, null, { file: true });
      for (const l of leftLines(left)) process.stderr.write(`${l}\n`);      // what the file leaves out, beside the file itself
      if (!to || to === "-") { process.stdout.write(body); return; }
      fs.writeFileSync(to, body);
      return show({ file: to, format: f, size: body.length }, `${to}\t${f}\t${body.length} bytes`);
    }

    case "doc-page": {
      const wide = option(args, "--wide", { flag: true }), narrow = option(args, "--narrow", { flag: true });
      need(args, 1, "openrender doc-page <id> --wide | --narrow");
      if (wide === narrow) throw new CliError("say --wide or --narrow");
      const r = await call("PATCH", `/api/artifacts/${enc(args[0])}/doc`, { wide: !!wide, as: "agent", name: AGENT });
      return show(r, `${args[0]}\t${r.wide ? "wide" : "narrow"} page`);
    }

    case "doc-write": {
      const usage = "openrender doc-write <id> [tab] [file|-] [--tab t] [--base b]";
      let tab = option(args, "--tab");
      const base = option(args, "--base");
      const force = option(args, "--force", { flag: true }), empty = option(args, "--empty", { flag: true });
      need(args, 1, usage);
      const [id, ...rest] = args;
      if (rest.length > (tab == null ? 2 : 1)) throw new CliError(`too many words; usage: ${usage}`);
      // The tab is settled first, so a word that is neither a tab nor a file says so instead of waiting on stdin.
      const info = await call("GET", `/api/artifacts/${enc(id)}/doc`);
      const tabOf = (name) => info.tabs.find((x) => x.id === name || x.title.toLowerCase() === String(name).toLowerCase());
      const tabs = info.tabs.map((x) => `${x.id} (${x.title})`).join(", ");
      let from = "-";
      if (tab != null) from = rest[0] ?? "-";
      else if (rest.length === 2) [tab, from] = rest;
      else if (rest.length === 1 && rest[0] !== "-") {
        const isTab = !!tabOf(rest[0]), isFile = fs.existsSync(rest[0]);
        if (isTab && isFile) throw new CliError(`${rest[0]} is a tab of this doc and a file here; say which: --tab ${JSON.stringify(rest[0])} writes into that tab, and <tab> <file> takes the text from a file`);
        if (!isTab && !isFile) throw new CliError(`${rest[0]} is neither a tab of this doc nor a file here; the tabs are ${tabs}`);
        if (isTab) tab = rest[0]; else from = rest[0];
        if (isFile && info.tabs.length > 1) throw new CliError(`which tab does ${rest[0]} go in? The tabs are ${tabs}: openrender doc-write ${id} <tab> ${rest[0]}`);
      }
      const t = tab ? tabOf(tab) : info.tabs[0];
      if (!t) throw new CliError(`no tab ${tab}; the tabs are ${tabs}`);
      const text = (await input(from, { empty })).toString("utf8");
      const now = await call("GET", `/api/artifacts/${enc(id)}/doc/tabs/${enc(t.id)}`);
      if (base == null && !force && now.markdown.trim() && now.markdown !== text) throw new CliError(unread(`tab ${t.id}`, `openrender doc ${id} ${t.id}`));
      const r = await call("PUT", `/api/artifacts/${enc(id)}/doc/tabs/${enc(t.id)}`, { markdown: text, base: base ?? (force ? undefined : now.hash), client: "cli", as: "agent", name: AGENT });
      await sayProblems(id, t.id);
      return show(r, `${id}\t${t.id}\t${r.unchanged ? "unchanged" : "written"}\tbase ${r.hash}`);
    }

    case "doc-edit": {
      const tab = option(args, "--tab");
      const suggest = option(args, "--suggest", { flag: true });
      need(args, 1, "openrender doc-edit <id> [--tab t] [--suggest] [file|-]");
      const [id, from = "-"] = args;
      const text = (await input(from)).toString("utf8");
      let list;
      try { list = JSON.parse(text); } catch { throw new CliError("the edits must be JSON: a list of edits, or {\"edits\": [...]}"); }
      if (!Array.isArray(list)) list = list?.edits;
      const info = await call("GET", `/api/artifacts/${enc(id)}/doc`);
      const t = tab ? info.tabs.find((x) => x.id === tab || x.title.toLowerCase() === tab.toLowerCase()) : info.tabs[0];
      if (!t) throw new CliError(`no tab ${tab}; the tabs are ${info.tabs.map((x) => x.id).join(", ")}`);
      const r = await call("POST", `/api/artifacts/${enc(id)}/doc/tabs/${enc(t.id)}/edits`, { edits: list, suggest, client: "cli", as: "agent", name: AGENT });
      if (!suggest) await sayProblems(id, t.id);
      return show(r, suggest ? `${id}\t${t.id}\t${r.suggestions.length} suggestion${r.suggestions.length === 1 ? "" : "s"}` : `${id}\t${t.id}\t${r.changed ? "changed" : "unchanged"}`);
    }

    case "comments": {
      const status = option(args, "--status") || "open";
      const q = new URLSearchParams({ status, as: "agent" });
      if (args[0]) q.set("id", args[0]);
      const list = await call("GET", `/api/comments?${q}`);
      return show(list.map((t) => ({ ...t, link: LINK + t.link })), threadLines(list));
    }

    case "reply": {
      const resolve = option(args, "--resolve", { flag: true });
      need(args, 3, "openrender reply <id> <thread> <text> [--resolve]");
      const [id, thread, ...words] = args;
      const t = await call("POST", `/api/artifacts/${enc(id)}/comments/${enc(thread)}/messages`, { text: words.join(" "), as: "agent", name: AGENT, ...(resolve ? { resolve: true } : {}) });
      return show(t, `${t.id}\treplied${t.resolved ? " and resolved" : ""}`);
    }

    case "resolve": {
      const open = option(args, "--open", { flag: true });
      need(args, 2, "openrender resolve <id> <thread> [--open]");
      const t = await call("PATCH", `/api/artifacts/${enc(args[0])}/comments/${enc(args[1])}`, { resolved: !open, as: "agent", name: AGENT });
      return show(t, `${t.id}\t${open ? "open again" : "resolved"}`);
    }

    case "comment": {
      const on = option(args, "--on");
      let place;
      if (on != null) { try { place = JSON.parse(on); } catch { throw new CliError(`--on is JSON, e.g. '{"cell": "B4"}'`); } }
      need(args, 2, "openrender comment <id> <text> [--on json]");
      return out(await runTool("add_comment", { id: args[0], text: args.slice(1).join(" "), ...(place ? { on: place } : {}) }));
    }

    case "comment-edit": {
      const message = option(args, "--message"), gone = option(args, "--delete", { flag: true }), back = option(args, "--undelete", { flag: true });
      need(args, 2, "openrender comment-edit <id> <thread> [text] [--message m] [--delete | --undelete]");
      const text = args.slice(2).join(" ");
      return out(await runTool("edit_comment", { id: args[0], thread: args[1], ...(message ? { message } : {}), ...(text ? { text } : {}), ...(gone || back ? { deleted: !!gone } : {}) }));
    }

    case "trash":
      return out(await runTool("restore_artifact", args[0] ? { id: args[0] } : {}));

    default:
      throw new CliError(`unknown command ${JSON.stringify(cmd)}; see: openrender help`);
  }
}

main(process.argv.slice(2)).catch((e) => {
  process.stderr.write(`openrender: ${e instanceof CliError ? e.message : e.stack || e}\n`);
  process.exitCode = 1;
});
