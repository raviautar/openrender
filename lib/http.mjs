// OpenRender HTTP app: pages, artifact files, the JSON API and live events. No dependencies.
//
// Pages
//   /                              the home page (the gallery)
//   /trash                         the home page showing the trash
//   /a/<id>                        an artifact's page
//   /viewer/*                      the pages' own files
// Files
//   /a/<id>/files/<path>           an artifact's file; any support.js is the board shim (viewer/dc-shim.js)
//   /a/<id>?version=<v>            the page showing a version, read-only (designs, whiteboards, decks)
//   /a/<id>/v/<v>/files/<path>     a file as it was in version <v> (else the current one)
//   /c/<canvas>/<path>             a pulled canvas's file, as before
//   /_blob/<asset id>              an image a board names by its asset id
// API (JSON)
//   GET    /api/artifacts                    the list, with a preview for designs
//   POST   /api/artifacts                    {type, title?}  design or whiteboard
//   GET    /api/artifacts/<id>               one artifact
//   PATCH  /api/artifacts/<id>               {title?, pinned?, thumbnail?}  thumbnail: the board the gallery card shows
//   DELETE /api/artifacts/<id>               moves it to the trash: {id, deleted, trashId}
//   GET    /api/trash                        what's in the trash, newest first: [{trashId, id, type, title, deletedAt}]
//   POST   /api/trash/<trashId>/restore      brings it back (under a new id if its own is taken); the artifact
//   DELETE /api/trash/<trashId>              deletes it for good
//   POST   /api/artifacts/<id>/duplicate     a copy, always editable
//   POST   /api/artifacts/<id>/opened        {viewer?, visitor?}  marks it opened now and counts one view (only the
//                                            page sends it; a visitor is a browser on the public address)
//   GET    /api/artifacts/<id>/activity      {viewers, views, days: [{date, views}] (the last 30), people: [{name, views, last}]}
//   GET    /api/artifacts/<id>/storage       {total, parts: [{label, bytes}]}  what its folder holds on disk
//   GET    /api/artifacts/<id>/files         the artifact's files
//   GET    /api/artifacts/<id>/files/<path>  a file
//   PUT    /api/artifacts/<id>/files/<path>  writes a file (the body, as is)
//   DELETE /api/artifacts/<id>/files/<path>  removes a file
//   GET    /api/artifacts/<id>/canvas        a design's canvas.json as {rev, seq, canvas}
//   GET    /api/artifacts/<id>/canvas/backgrounds   each board's background colour, read from its file
//   POST   /api/artifacts/<id>/canvas/ops    {ops, base?, client?}  edits, applied in order, all or none
//                                            (viewer/canvas-ops.js lists them); one changed event
//   GET    /api/artifacts/<id>/board         a whiteboard as {rev, seq, board} (a v1 file reads as v2)
//   POST   /api/artifacts/<id>/board/ops     {ops, base?, client?}  whiteboard edits, applied in order, all or
//                                            none (viewer/board-ops.js lists them); one changed event
//   GET    /api/artifacts/<id>/system           the design system a design or a deck uses: {designSystem, href, vars}
//                                            (href: its tokens.css; vars: a deck's mapped ground, ink, accent...)
//   GET    /api/artifacts/<id>/thumbs?page=  the page's board thumbnails {available, thumbs: {file: url}}; queues
//                                            the missing ones (lib/thumbs.mjs)
//   GET    /api/artifacts/<id>/tweaks        a design's tweaks {tweaks, values} (viewer/tweaks.js)
//   PUT    /api/artifacts/<id>/tweaks        {tweaks}  the agent's list
//   PATCH  /api/artifacts/<id>/tweaks        {values?, reset?}  what the person turned them to
//   POST   /api/artifacts/<id>/export        {board?, rect?} or {page?}  a PNG (lib/export.mjs); rect {x, y, w, h};
//                                            {pdf: true}: a design, every page, as one PDF; {boards: [file]}: a .zip of PNGs
//                                            takes a part of the board (an element); 501 without a browser
//   GET    /api/artifacts/<id>/deck          a deck of slides as {rev, seq, deck, hashes, theme, w, h}
//   POST   /api/artifacts/<id>/deck/ops      {ops, base?, client?}  slide and deck edits, applied in order, all or none
//                                            (viewer/deck-ops.js lists them); one changed event with the slide files
//   GET    /api/artifacts/<id>/export?format=pdf|png|zip|pptx&slide=&fonts=current|basic|pictures
//                                            a deck as PDF, one slide as PNG, every slide as PNGs in a .zip, or
//                                            PowerPoint (lib/slides-export.mjs); 501 without a browser
//   GET    /api/artifacts/<id>/timer         the shared timer {timer, now} (lib/timer.mjs)
//   POST   /api/artifacts/<id>/timer         {action: start | pause | reset | add | set, ms?}; a timer event follows
//   GET    /api/info                         {version, export, publicUrl, local}
//   GET    /api/artifacts/<id>/versions      any artifact's versions, newest first: {id, at, author, authors, current, ...}
//   GET    /api/artifacts/<id>/versions/<v>  one version; on a design, whiteboard or deck with its canvas, board or deck
//   GET    /api/artifacts/<id>/versions/<v>/canvas|board|deck   that part alone, in the live shape
//   POST   /api/artifacts/<id>/versions/<v>/restore   {as?, name?}  brings it back as a new version (lib/versions.mjs
//                                            for designs, whiteboards and decks); 403 when read-only
//   POST   /api/artifacts/<id>/turn-into     {to: doc | design}  a new artifact from a deck (lib/turn-into.mjs); 201
// Writes to a design, a whiteboard or a deck (ops, tweaks, files) take as: "agent" and name (in the body, or ?as=&name=
// on a file PUT), so the version they make names who made it.
// Comments and chat (lib/comments.mjs). A body with as: "agent" and name writes as that agent, else as the person.
//   GET    /api/artifacts/<id>/comments                        {user, threads}
//   POST   /api/artifacts/<id>/comments                        {text, anchor?, page?, kind?: "chat"}
//   POST   /api/artifacts/<id>/comments/resolve-all
//   PATCH  /api/artifacts/<id>/comments/<thread>               {resolved}
//   DELETE /api/artifacts/<id>/comments/<thread>               the whole thread (its author only)
//   POST   /api/artifacts/<id>/comments/<thread>/messages      {text, resolve?}  a reply
//   PATCH  /api/artifacts/<id>/comments/<thread>/messages/<m>  {text}  (its author only)
//   DELETE /api/artifacts/<id>/comments/<thread>/messages/<m>
//   GET    /api/comments?status=open|resolved|all&id=          threads across artifacts, as the agent reads them
// Docs (lib/docs.mjs). A body with as: "agent" and name writes as that agent, else as the person.
//   GET    /api/artifacts/<id>/doc                       {title, fonts, tabs: [{id, title, hash, words, chars, headings}]}
//   PATCH  /api/artifacts/<id>/doc                       {fonts: {headings?, body?}}
//   POST   /api/artifacts/<id>/doc/tabs                  {title?}  a new tab
//   GET    /api/artifacts/<id>/doc/tabs/<tab>            {tab, title, markdown, hash, tabs}
//   PUT    /api/artifacts/<id>/doc/tabs/<tab>            {markdown, base?, client?}  base: the hash it was made from;
//                                                        409 {markdown, hash} when the tab changed since
//   PATCH  /api/artifacts/<id>/doc/tabs/<tab>            {title}
//   DELETE /api/artifacts/<id>/doc/tabs/<tab>
//   POST   /api/artifacts/<id>/doc/tabs/<tab>/edits      {edits, suggest?}  targeted edits (viewer/doc-edits.js)
//   GET    /api/artifacts/<id>/doc/versions              newest first, the first is current
//   GET    /api/artifacts/<id>/doc/versions/<v>          {tabs, md, previous}
//   POST   /api/artifacts/<id>/doc/versions/<v>/restore  a new version with that text
//   GET    /api/artifacts/<id>/doc/suggestions?tab=&describe=1
//   POST   /api/artifacts/<id>/doc/suggestions           {tab, kind, ...}
//   PATCH  /api/artifacts/<id>/doc/suggestions/<s>       {quote?, text?, before?, after?}  (its author only)
//   POST   /api/artifacts/<id>/doc/suggestions/<s>/accept | reject | replies {text}
//   GET    /api/artifacts/<id>/doc/export?format=md|html|docx|pdf&tab=
//   GET    /api/artifacts/<id>/doc/assets                the doc's images and videos
// Sheets (lib/sheets.mjs). A body with as: "agent" and name writes as that agent, else as the person.
//   GET    /api/artifacts/<id>/sheet?sheets=s1,s2        {seq, book, sheets: {id: sheet}}  the files, as they are
//   POST   /api/artifacts/<id>/sheet/ops                 {ops, client?}  sheet ops (viewer/sheet-ops.js), in order, all or none
//   GET    /api/artifacts/<id>/sheet/values?sheet=&range=&formulas=1&formats=1   the shown values, as the engine works them out
//   GET    /api/artifacts/<id>/sheet/info                the sheets with their used ranges
//   GET    /api/artifacts/<id>/sheet/history?sheet=&cell=   a cell's values in the versions
//   GET    /api/artifacts/<id>/sheet/versions            newest first; /versions/<v> one; POST /versions/<v>/restore
//   GET    /api/artifacts/<id>/sheet/export?format=xlsx|csv&sheet=
//   POST   /api/artifacts/<id>/sheet/import?format=csv|xlsx&sheet=&name=   the file as the body
// Dashboards (lib/dash.mjs). A body (or the query) with as: "agent" and name writes as that agent, else as the person.
//   GET    /api/artifacts/<id>/dash                      every document: {seq, meta, params, look, settings, datasets, files, hashes, report, version, user}
//   POST   /api/artifacts/<id>/dash/write                {writes: [{op: set|update|delete, path, data}], client?}  all or none
//   POST   /api/artifacts/<id>/dash/upload?name=         the file as the body; answers {url: "/_blob/<hash>", hash, name, size, format}
//   GET    /api/artifacts/<id>/dash/source/<dataset>?params=<json>&format=csv   runs the source: {status, columns, rows,
//                                                        truncated, message, value?}; format=csv downloads its rows
//   POST   /api/artifacts/<id>/dash/source/<dataset>     {params?, source?, text?}  the same, with a draft source or file text (Test)
//   POST   /api/artifacts/<id>/dash/rows                 {op: add|set|update|delete, path, data}  a saved row from the page
//   POST   /api/artifacts/<id>/dash/pencil               {file?, edits: [{n, old, inner}]}  hand edits to the page's words
//   POST   /api/artifacts/<id>/dash/report               {check?, runs?, page?, seq} or {hello: true}  what the open page found
//   GET    /api/artifacts/<id>/dash/report?wait=<s>&after=<seq>   waits for a check after the agent's last write
//   GET    /api/artifacts/<id>/dash/versions             newest first; /versions/<v> one with its documents; POST /versions/<v>/restore
//   POST   /api/artifacts/<id>/dash/drafts               {kind: dashboard|scrollyteller|visual-short|visual-analysis, from?: version}  a new draft
//   POST   /api/artifacts/<id>/dash/drafts/<d>/save      the draft becomes the page (one version); /discard drops it
//   GET    /a/<id>/_blob/<hash>                          an uploaded file
// Design systems (lib/ds.mjs). A body (or the query) with as: "agent" and name writes as that agent, else as the person.
//   GET    /api/artifacts/<id>/ds                        {seq, version, title, index, files: [{path, size, kind, what, text?}], drops, notes, libraries, static}
//   GET    /api/artifacts/<id>/ds/summary                README first, then tokens, components, assets and drops, as text
//   GET    /api/artifacts/<id>/ds/file?path=             one file under project/
//   POST   /api/artifacts/<id>/ds/files                  {files: {path: text | {base64} | null}, note?, client?}  all or none, the index last
//   POST   /api/artifacts/<id>/ds/upload?path=           the file as the body (fonts/ are added to type.fonts)
//   GET    /api/artifacts/<id>/ds/look                   the system as a dashboard look
//   GET    /api/artifacts/<id>/ds/tokens.css             tokens.css with the fonts named from the root, for artboards and slides
//   GET    /api/artifacts/<id>/ds/export?format=zip|css  the files as a .zip, or tokens.css
//   GET    /api/artifacts/<id>/ds/versions               newest first; /versions/<v> one with its files; POST /versions/<v>/restore
//   GET    /a/<id>/files/project/components/<C>/preview.html?frame=<theme>   the preview in the frame it runs in
// Code renders: a web page, a React component, an SVG, a Mermaid diagram or a code file (lib/code.mjs). A body (or the
// query) with as: "agent" and name writes as that agent, else as the person.
//   GET    /api/artifacts/<id>/code?version=             {kind, language, file, text, hash, version, author, problem?, external?, run?}
//   PUT    /api/artifacts/<id>/code                      {text?, base?, kind?, language?, client?}  the whole text; base: the hash it
//                                                        was made from, 409 {hash} when it changed since; an agent must send it
//   POST   /api/artifacts/<id>/code/edits                {edits: [{find, replace, all?}], base?}  exact text replaced, all or none
//   GET    /api/artifacts/<id>/code/diff?from=&to=       the changes between two versions (to: now, from: the one before it)
//   GET    /api/artifacts/<id>/code/download?version=    the file, named for the render
//   POST   /api/artifacts/<id>/code/report               {hash, errors}  what the open page found when it ran
//   GET    /api/artifacts/<id>/code/report?wait=<s>      {ran, ok, errors}  of the text as it is now
//   GET    /a/<id>/run/?v=<version>&theme=dark           the document it runs in, for a sandboxed frame only (lib/code-frame.mjs)
// What a render can do from inside its frame: Claude, saved data, MCP servers, and what the person allowed
//   /api/artifacts/<id>/runtime/...                      listed at the top of lib/runtime.mjs
//   GET    /api/events                       Server-Sent Events: created, deleted, renamed, changed
//                                            (a canvas edit adds rev, seq, files and the editor's client id),
//                                            comments {id, thread, change}, thumb {id, file, url},
//                                            timer {id, timer, now}
//   GET    /thumbs/<name>                    a thumbnail
//   GET    /api/canvases                     the pulled canvases (kept for old links)

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { openStore, StoreError, safeRel } from "./store.mjs";
import { createHub, watchArtifacts } from "./events.mjs";
import { openComments } from "./comments.mjs";
import { openThumbs } from "./thumbs.mjs";
import { sizeCap } from "../viewer/ds-compile.js";
import { openExport } from "./export.mjs";
import { cssOf } from "../viewer/tweaks.js";
import { textHash } from "../viewer/board-source.js";
import { groundVars, isDarkColour } from "../viewer/slide-layouts.js";
import { timerNow, applyTimer, TimerError } from "./timer.mjs";
import { openDocs } from "./docs.mjs";
import { openSlidesExport } from "./slides-export.mjs";
import { openSheets } from "./sheets.mjs";
import { openDash } from "./dash.mjs";
import { openDs } from "./ds.mjs";
import { openCode } from "./code.mjs";
import { pageCsp } from "./code-frame.mjs";
import { readCodeFile } from "./code-files.mjs";
import { KINDS } from "../viewer/code-kinds.js";
import { openActivity } from "./activity.mjs";
import { openVersions, VERSIONED } from "./versions.mjs";
import { openRuntime } from "./runtime.mjs";

const VERSION = (() => {
  try { return JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version; } catch { return null; }
})();

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".avif": "image/avif", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".mp4": "video/mp4",
  ".webm": "video/webm", ".mov": "video/quicktime", ".m4v": "video/mp4", ".ogv": "video/ogg", ".pdf": "application/pdf", ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8",
};
const JSON_TYPE = MIME[".json"];
const MAX_JSON = 1 << 20;          // 1 MB for API bodies
const MAX_FILE = 50 << 20;         // 50 MB for a file
const MAX_CODE_BODY = 48 << 20;    // a code render's whole text as JSON (23 MB of text, its quotes escaped)
const MAX_OPS_BODY = 20 << 20;     // 20 MB for a batch of canvas ops (pasted boards carry their files)
// Board frames are sandboxed (scripts only, opaque origin), so their requests are cross-origin.
const OPEN = { "access-control-allow-origin": "*" };

function inside(base, rel) {
  const p = path.resolve(base, "." + path.sep + rel);
  return p === base || p.startsWith(base + path.sep) ? p : null;
}

function send(res, status, body, type = "text/plain; charset=utf-8", extra = {}) {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...extra });
  res.end(body);
}
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), JSON_TYPE);
const fail = (res, status, message) => json(res, status, { error: message });

// Files are revalidated on every use (an ETag from size and time, so an unchanged board or image costs a 304,
// not a download) unless extra sets its own cache-control. API answers are never cached.
//
// An artifact's page (HTML, SVG, XML) is code somebody wrote: opened by its own address it would run as this app, with
// the person's permissions (lib/runtime.mjs). It is answered sandboxed, so it has an origin of its own wherever it is
// opened. Only our own pages (ours) and the server's own headless browser, which lays out slides to print, go without.
const SANDBOXED = "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock allow-presentation";
const headless = (req) => /headless/i.test(req?.headers["user-agent"] || "");
const runs = (type) => /^(text\/html|image\/svg\+xml|application\/xhtml|(application|text)\/xml)/i.test(type);

function sendFile(res, file, { ours = false, ...extra } = {}, head = false, req = null) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, "not found");
    const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const type = extra["content-type"] || MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
    const headers = { "cache-control": "no-cache", etag, ...(!ours && runs(type) && !headless(req) ? { "content-security-policy": SANDBOXED } : {}), ...extra };
    if (req && req.headers["if-none-match"] === etag) {
      res.writeHead(304, headers);
      return res.end();
    }
    // A part of the file (a video seeks this way): bytes=start-end.
    const range = req && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
      let end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
      if (start >= st.size || start > end) {
        res.writeHead(416, { "content-range": `bytes */${st.size}`, ...headers });
        return res.end();
      }
      res.writeHead(206, { "content-type": type, "content-length": end - start + 1, "content-range": `bytes ${start}-${end}/${st.size}`, "accept-ranges": "bytes", ...headers });
      if (head) return res.end();
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { "content-type": type, "content-length": st.size, "accept-ranges": "bytes", ...headers });
    if (head) return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

export const megabytes = (n) => `${+(n / 1048576).toFixed(n % 1048576 ? 1 : 0)} MB`;

// A body over its limit is refused with 413 and a plain sentence, answered before the rest of the body arrives: by
// its Content-Length when it says one, else as soon as it runs over. What is still coming is read and dropped, so the
// sender reads the answer instead of a reset; a sender still going a minute later is cut off.
function readBody(req, limit, message = `A request can be at most ${megabytes(limit)}.`) {
  const tooBig = () => new StoreError(413, message);
  const drop = () => {
    req.resume();
    const t = setTimeout(() => req.destroy(), 60000);
    t.unref();
    req.on("end", () => clearTimeout(t));
    req.on("close", () => clearTimeout(t));
  };
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > limit) { drop(); return Promise.reject(tooBig()); }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0, over = false;
    req.on("data", (c) => {
      if (over) return;
      size += c.length;
      if (size > limit) { over = true; chunks.length = 0; drop(); reject(tooBig()); return; }
      chunks.push(c);
    });
    req.on("end", () => { if (!over) resolve(Buffer.concat(chunks)); });
    req.on("error", reject);
  });
}

async function readJsonBody(req, limit = MAX_JSON, message) {
  const buf = await readBody(req, limit, message);
  if (!buf.length) return {};
  try {
    const v = JSON.parse(buf.toString("utf8"));
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    return v;
  } catch { throw new StoreError(400, "body must be a JSON object"); }
}

export function createApp({ root, dataDir, canvasesDir, watch = true, browser, user, versionClock, codeRenders = true, runtimeOptions = {} } = {}) {
  const VIEWER = path.join(root, "viewer");
  const store = openStore({ dataDir, canvasesDir });
  const hub = createHub();
  // The runtime hears every change as it is made: one by somebody else ends what a render was allowed.
  let runtime = null;
  const emitToPages = hub.emit;
  hub.emit = (evt) => { emitToPages(evt); runtime?.onEvent(evt); };
  let sheets = null;
  const comments = openComments({ store, dataDir, emit: hub.emit, ...(user != null ? { user } : {}), sheetCell: (...a) => sheets?.describeCell(...a) });
  const thumbs = openThumbs({
    store, dataDir, emit: hub.emit, ...(browser !== undefined ? { browser } : {}),
    // a board's picture is of its design system's tokens and fonts too
    extraKey: (id) => { try { const s = store.get(id).designSystem; return s ? `${s}:${ds.cssKey(s)}` : ""; } catch { return ""; } },
    origin: () => `http://127.0.0.1:${server.address()?.port}`,
  });
  const exporter = openExport({ store, browser: thumbs.browser, origin: () => `http://127.0.0.1:${server.address()?.port}` });
  const slidesExport = openSlidesExport({ store, browser: thumbs.browser, origin: () => `http://127.0.0.1:${server.address()?.port}` });
  sheets = openSheets({ store, emit: hub.emit, user: comments.user });
  const dash = openDash({ store, sheets, emit: hub.emit, user: comments.user });
  const ds = openDs({ store, emit: hub.emit, user: comments.user });
  const activity = openActivity({ dataDir, store });
  const docs = openDocs({ store, emit: hub.emit, user: comments.user, browser: thumbs.browser, origin: () => `http://127.0.0.1:${server.address()?.port}` });
  const versions = openVersions({ store, emit: hub.emit, user: comments.user, ...(versionClock ? { now: versionClock } : {}) });
  const code = openCode({ root, store, versions, emit: hub.emit });
  // The code a render runs, for its permissions (lib/runtime.mjs): {hash, author, authors, restored, version}; null for
  // one that runs none. A code render's versions say who wrote what: an agent's every write is one of its own, so every
  // writer after the version `since` is there to find. Code that isn't the newest version's was changed outside.
  function codeOf(id, since = null) {
    const { type } = store.get(id);
    if (type === "data") return dash.code(id);
    if (type !== "code") return null;
    const c = readCodeFile(store.rootOf(id));
    if (!KINDS[c.kind]?.runs) return null;
    const list = versions.list(id);
    if (!list.length || versions.get(id, list[0].id).code.hash !== c.hash) return { hash: c.hash, author: ON_DISK, authors: [ON_DISK], version: null };
    const at = since ? list.findIndex((v) => v.id === since) : 0;
    const later = at < 0 ? [] : list.slice(0, at);
    return {
      hash: c.hash, version: list[0].id, author: list[0].author, restored: later.some((v) => v.restoredFrom),
      authors: at < 0 ? [ON_DISK] : [...later, list[at]].flatMap((v) => v.authors || [v.author]),
    };
  }
  const ON_DISK = { name: "Edited on disk", kind: "file" };
  runtime = openRuntime({ store, dataDir, emit: hub.emit, codeOf, ...runtimeOptions });
  // A design's, a whiteboard's or a deck's version after a write; a failure here never fails the write.
  // Turn a deck into a doc or a design (lib/turn-into.mjs), loaded when first asked for.
  const turnInto = { async turnInto(...a) { return (await import("./turn-into.mjs")).makeTurnInto({ store, docs }).turnInto(...a); } };
  const keepVersion = (id, author) => { try { return versions.record(id, author); } catch (e) { console.error(e); return null; } };
  // Files written straight on disk: one version for a burst of them.
  const diskTimers = new Map();
  const diskVersion = (id) => {
    clearTimeout(diskTimers.get(id));
    diskTimers.set(id, setTimeout(() => { diskTimers.delete(id); locked(id, () => keepVersion(id, ON_DISK)); }, 300));
  };
  const watchers = [];
  if (watch) {
    watchers.push(watchArtifacts(store.artifactsDir, {
      // comments.json written by hand: the pages read it again.
      emit: (evt) => {
        hub.emit(evt);
        if (evt.path === "comments.json") hub.emit({ type: "comments", id: evt.id, thread: null, change: "file" });
      },
      skip: (id, rel) => store.wroteRecently(id, rel),
      onOwnChange: (id, rel) => { store.touch(id); if (rel !== "comments.json" && rel !== "timer.json") diskVersion(id); },
    }));
    if (canvasesDir && fs.existsSync(canvasesDir)) watchers.push(watchArtifacts(canvasesDir, { emit: hub.emit }));
  }

  const withUrl = (a) => ({ ...a, url: `/a/${encodeURIComponent(a.id)}` });
  // In the gallery, the board set as an artifact's thumbnail: its size, its file, and its picture once taken.
  const withCover = (a) => {
    if (a.type === "design-system") {
      const p = a.preview;
      return p?.cover ? { ...a, thumbnail: { board: "Cover", w: 960, h: p.coverH || 288, src: `/a/${encodeURIComponent(a.id)}/files/project/components/Cover/preview.html?frame=${encodeURIComponent(p.theme || "light")}&cover=1` } } : a;
    }
    if (a.type === "data") {
      const url = thumbs.coverDash?.(a.id) || null;
      // The dark picture is taken after the light one; until then a dark home shows the light one.
      const urlDark = url ? thumbs.coverDash?.(a.id, { dark: true }) || null : null;
      return url ? { ...a, thumbnail: { board: "index.html", w: 1280, h: 800, src: `/a/${encodeURIComponent(a.id)}?embed=1`, url, ...(urlDark ? { urlDark } : {}) } } : a;
    }
    if (a.type === "code") {
      const url = thumbs.coverCode?.(a.id) || null;
      return url ? { ...a, thumbnail: { board: "preview", w: 1280, h: 800, src: `/a/${encodeURIComponent(a.id)}?embed=1`, url } } : a;
    }
    if (a.type === "slides") {
      const t = store.thumbnailOf(a.id, a.thumbnail || null);
      const { thumbnail, ...rest } = a;
      return t ? { ...rest, thumbnail: { ...t, url: thumbs.cover(a.id, t.board) } } : rest;
    }
    if (!a.thumbnail) return a;
    const t = store.thumbnailOf(a.id, a.thumbnail);
    if (!t) { const { thumbnail, ...rest } = a; return rest; }
    return { ...a, thumbnail: { ...t, url: thumbs.cover(a.id, a.thumbnail) } };
  };

  // One canvas edit at a time per artifact: each batch reads the latest canvas.json and writes it back before
  // the next one starts.
  const locks = new Map();
  function locked(id, fn) {
    const prev = locks.get(id) || Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => {});
    locks.set(id, tail);
    tail.then(() => { if (locks.get(id) === tail) locks.delete(id); });
    return run;
  }

  async function api(req, res, p) {
    const m = req.method;
    if (p === "/api/artifacts") {
      if (m === "GET") return json(res, 200, store.list().map((a) => withCover(withUrl(a))));
      if (m === "POST") {
        const body = await readJsonBody(req);
        // The hosted site keeps no code renders yet: said here, before one is made and lost.
        if (!codeRenders && ["code", "html", "react", "svg", "mermaid"].includes(body.type)) throw new StoreError(400, "Code renders work in OpenRender on your own computer. The hosted site doesn't keep them yet.");
        const a = store.create({ type: body.type, title: body.title, kind: body.kind, language: body.language });
        hub.emit({ type: "created", id: a.id });
        return json(res, 201, withUrl(a));
      }
      return fail(res, 405, "use GET or POST");
    }
    if (p === "/api/trash") {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, store.listTrash());
    }
    const tm = p.match(/^\/api\/trash\/([^/]+)(\/restore)?$/);
    if (tm) {
      const tid = decodeURIComponent(tm[1]);
      if (tm[2]) {
        if (m !== "POST") return fail(res, 405, "use POST");
        const a = store.restore(tid);
        hub.emit({ type: "created", id: a.id });
        return json(res, 200, withUrl(a));
      }
      if (m !== "DELETE") return fail(res, 405, "use DELETE, or POST .../restore");
      return json(res, 200, store.purge(tid));
    }
    const mm = p.match(/^\/api\/artifacts\/([^/]+)(?:\/(duplicate|opened|activity|storage|files|canvas|board|comments|thumbs|tweaks|export|timer|doc|deck|sheet|dash|ds|code|system|versions|turn-into|runtime)(?:\/(.*))?)?$/);
    if (!mm) return fail(res, 404, "no such route");
    const [, id, sub, rest] = mm;
    if (sub === "runtime") return runtime.handle(req, res, id, rest, { json, readJsonBody });
    if (sub === "comments") return commentsApi(req, res, id, rest);
    if (sub === "doc") return docApi(req, res, id, rest);
    if (sub === "sheet") return sheetApi(req, res, id, rest);
    if (sub === "dash") return dashApi(req, res, id, rest);
    if (sub === "ds") return dsApi(req, res, id, rest);
    if (sub === "code") return codeApi(req, res, id, rest);
    if (sub === "system" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      store.get(id);
      return json(res, 200, systemOf(id));
    }
    if (sub === "timer" && rest == null) {
      if (m === "GET") return json(res, 200, { timer: timerNow(store.readTimer(id)), now: Date.now() });
      if (m !== "POST") return fail(res, 405, "use GET or POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
      const body = await readJsonBody(req);
      let t;
      try { t = applyTimer(store.readTimer(id), body); } catch (e) { if (e instanceof TimerError) throw new StoreError(400, e.message); throw e; }
      store.writeTimer(id, t);
      const out = { timer: timerNow(t), now: Date.now() };
      hub.emit({ type: "timer", id, ...out });
      return json(res, 200, out);
    }
    if (sub === "tweaks" && rest == null) {
      const a = store.get(id);
      if (a.type !== "design") throw new StoreError(400, `${id} is a ${a.type}; tweaks are for designs`);
      if (m === "GET") return json(res, 200, store.readTweaks(id));
      if (m !== "PUT" && m !== "PATCH") return fail(res, 405, "use GET, PUT or PATCH");
      if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
      const body = await readJsonBody(req);
      const client = typeof body.client === "string" ? body.client.slice(0, 64) : undefined;
      const r = m === "PUT" ? store.setTweaks(id, body.tweaks) : store.setTweakValues(id, body);
      keepVersion(id, versions.authorOf(m === "PUT" && body.as == null ? { as: "agent", name: body.name } : body));
      hub.emit({ type: "changed", id, path: r.path, ...(client ? { client } : {}) });
      return json(res, 200, r);
    }
    if (sub === "deck" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, store.readDeck(id));
    }
    if (sub === "deck" && rest === "ops") {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
      const body = await readJsonBody(req, MAX_OPS_BODY);
      if (!Array.isArray(body.ops)) throw new StoreError(400, "ops is a list of operations: {ops: [{op: \"slide.add\", ...}]}");
      const client = typeof body.client === "string" ? body.client.slice(0, 64) : undefined;
      const r = await locked(id, () => { const out = store.deckOps(id, body.ops, { base: body.base }); out.version = keepVersion(id, versions.authorOf(body)); return out; });
      hub.emit({ type: "changed", id, path: r.path, rev: r.rev, seq: r.seq, files: r.files, ...(client ? { client } : {}) });
      nameDeck(id, r.deck);
      return json(res, 200, r);
    }
    if (sub === "export" && rest === "measured") {
      if (m !== "POST") return fail(res, 405, "use POST");
      const body = await readJsonBody(req, MAX_OPS_BODY);
      return json(res, slidesExport.measured(id, body.token, body.data) ? 200 : 404, { ok: true });
    }
    if (sub === "export" && rest == null && store.get(id).type === "slides") {
      if (m !== "POST" && m !== "GET") return fail(res, 405, "use GET or POST");
      const q = new URL(req.url, "http://x").searchParams;
      const body = m === "POST" ? await readJsonBody(req) : {};
      const opt = (k) => body[k] ?? q.get(k) ?? null;
      const r = await slidesExport.run(id, { format: String(opt("format") || "pdf"), slide: opt("slide"), fonts: opt("fonts") });
      return send(res, 200, r.body, r.type, {
        "content-disposition": `attachment; filename="${r.name.replace(/[^\w .,()-]+/g, "_")}"; filename*=UTF-8''${encodeURIComponent(r.name)}`,
      });
    }
    if (sub === "export" && rest == null) {
      if (m !== "POST" && m !== "GET") return fail(res, 405, "use POST");
      const q = new URL(req.url, "http://x").searchParams;
      const body = m === "POST" ? await readJsonBody(req) : {};
      const board = body.board ?? q.get("board"), page = body.page ?? q.get("page");
      const rect = body.rect && typeof body.rect === "object" ? body.rect : null;
      const disp = (name) => ({ "content-disposition": `attachment; filename="${name.replace(/[^\w .,()-]+/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}` });
      // The whole design as one PDF, or several boards as a .zip of PNGs.
      if (body.pdf || q.get("format") === "pdf") { const r = await exporter.designPdf(id); return send(res, 200, r.pdf, "application/pdf", disp(r.name)); }
      if (Array.isArray(body.boards)) { const r = await exporter.boards(id, body.boards); return send(res, 200, r.zip, "application/zip", disp(r.name)); }
      const r = board ? await exporter.board(id, String(board), rect) : await exporter.page(id, page ? String(page) : null);
      return send(res, 200, r.png, "image/png", disp(r.name));
    }
    if (sub === "board" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, store.readBoard(id));
    }
    if (sub === "board" && rest === "ops") {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
      const body = await readJsonBody(req, MAX_OPS_BODY);
      if (!Array.isArray(body.ops)) throw new StoreError(400, "ops is a list of operations: {ops: [{op: \"item.add\", ...}]}");
      const client = typeof body.client === "string" ? body.client.slice(0, 64) : undefined;
      const r = await locked(id, () => { const out = store.boardOps(id, body.ops, { base: body.base }); out.version = keepVersion(id, versions.authorOf(body)); return out; });
      hub.emit({ type: "changed", id, path: r.path, rev: r.rev, seq: r.seq, ...(client ? { client } : {}) });
      return json(res, 200, r);
    }
    if (sub === "thumbs" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, thumbs.forPage(id, new URL(req.url, "http://x").searchParams.get("page")));
    }
    if (sub === "canvas" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, store.readCanvas(id));
    }
    if (sub === "canvas" && rest === "backgrounds") {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, store.boardBackgrounds(id));
    }
    if (sub === "canvas" && rest === "ops") {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);                         // 404 and 403 before reading a body for nothing
      if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
      const body = await readJsonBody(req, MAX_OPS_BODY);
      if (!Array.isArray(body.ops)) throw new StoreError(400, "ops is a list of operations: {ops: [{op: \"note.add\", ...}]}");
      const client = typeof body.client === "string" ? body.client.slice(0, 64) : undefined;
      const r = await locked(id, () => { const out = store.canvasOps(id, body.ops, { base: body.base }); out.version = keepVersion(id, versions.authorOf(body)); return out; });
      hub.emit({ type: "changed", id, path: r.path, rev: r.rev, seq: r.seq, files: r.files, ...(client ? { client } : {}) });
      return json(res, 200, r);
    }
    if (sub === "versions") return versionsApi(req, res, id, rest);
    if (sub === "turn-into" && rest == null) {
      if (m !== "POST") return fail(res, 405, "use POST");
      const a = store.get(id);
      if (a.type !== "slides") throw new StoreError(400, `${id} is a ${a.type}; Turn into works on slides`);
      const body = await readJsonBody(req);
      const author = versions.authorOf(body);
      const r = await turnInto.turnInto(id, body.to, { author });
      keepVersion(r.id, author);
      hub.emit({ type: "created", id: r.id });
      return json(res, 201, r);
    }
    if (!sub) {
      if (m === "GET") return json(res, 200, withUrl(store.get(id)));
      if (m === "PATCH") {
        const body = await readJsonBody(req);
        const before = store.get(id);
        const a = store.update(id, body);
        if ("title" in body && a.title !== before.title) {
          if (a.type === "doc") docs.syncTitle(id);
          if (a.type === "data") dash.syncTitle(id);
          if (a.type === "design-system") ds.syncTitle(id);
          hub.emit({ type: "renamed", id, title: a.title });
        }
        if ("pinned" in body || "thumbnail" in body || "designSystem" in body) hub.emit({ type: "changed", id, path: "artifact.json" });
        return json(res, 200, withUrl(a));
      }
      if (m === "DELETE") {
        const r = store.remove(id);
        hub.emit({ type: "deleted", id });
        return json(res, 200, { id, deleted: true, trashId: r.trashId });
      }
      return fail(res, 405, "use GET, PATCH or DELETE");
    }
    if (sub === "duplicate" && rest == null) {
      if (m !== "POST") return fail(res, 405, "use POST");
      const a = store.duplicate(id);
      // Shared saved data comes along; nobody's personal data and no permission does.
      runtime.storage.copyShared(id, a.id);
      hub.emit({ type: "created", id: a.id });
      return json(res, 201, withUrl(a));
    }
    if (sub === "opened" && rest == null) {
      if (m !== "POST") return fail(res, 405, "use POST");
      const body = await readJsonBody(req).catch(() => ({})) || {};
      const a = store.markOpened(id);
      // One view: by the person (or the name this browser goes by), or by a visitor on the share link.
      const pub = (process.env.OPENRENDER_PUBLIC_URL || "").trim().replace(/\/+$/, "");
      let shared = false;
      try { shared = !!pub && new URL(pub).host === String(req.headers.host || ""); } catch {}
      try { activity.record(id, { viewer: shared ? body.viewer : body.viewer || comments.user.name, visitor: body.visitor, shared }); } catch {}
      hub.emit({ type: "changed", id, path: "artifact.json" });
      return json(res, 200, withUrl(a));
    }
    if (sub === "activity" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, activity.summary(id));
    }
    if (sub === "storage" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, activity.storage(id));
    }
    if (sub === "files") {
      if (!rest) {
        if (m !== "GET") return fail(res, 405, "use GET");
        return json(res, 200, store.listFiles(id));
      }
      if (m === "GET" || m === "HEAD") {
        const { file } = store.readFile(id, rest);
        return sendFile(res, file, {}, m === "HEAD", req);
      }
      // A dashboard's drafts and uploads keep who wrote them and what they hold: they go through their own routes.
      if (/^project\/(drafts|blobs)(\/|$)/i.test(rest) && store.get(id).type === "data") throw new StoreError(400, "a dashboard's drafts and uploaded files aren't written as files: use edit_dashboard (drafts/<id>/files/index.html) or upload_dashboard_file");
      if (m === "PUT") {
        store.get(id);                       // 404 before reading a body for nothing
        if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
        codeFileGuard(id, rest, queryAuthor(req));
        const body = await readBody(req, MAX_FILE);
        const r = await locked(id, () => { const out = store.writeFile(id, rest, body); keepVersion(id, queryAuthor(req)); return out; });
        hub.emit({ type: "changed", id, path: r.path });
        return json(res, 200, r);
      }
      if (m === "DELETE") {
        codeFileGuard(id, rest, queryAuthor(req));
        const r = await locked(id, () => { const out = store.deleteFile(id, rest); keepVersion(id, queryAuthor(req)); return out; });
        hub.emit({ type: "changed", id, path: r.path });
        return json(res, 200, r);
      }
      return fail(res, 405, "use GET, PUT or DELETE");
    }
    return fail(res, 404, "no such route");
  }

  // ---------- docs

  async function docApi(req, res, id, rest) {
    const m = req.method;
    const q = new URL(req.url, "http://x").searchParams;
    const parts = rest ? rest.split("/").filter(Boolean) : [];
    const body = async (limit = MAX_JSON) => {
      const b = m === "GET" || m === "DELETE" ? {} : await readJsonBody(req, limit);
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    const clientOf = (b) => (typeof b.client === "string" ? b.client.slice(0, 64) : undefined);
    const [what, sub, action] = parts;
    if (!what) {
      if (m === "GET") return json(res, 200, docs.info(id));
      if (m === "PATCH") return json(res, 200, docs.setFonts(id, (await body()).fonts));
      return fail(res, 405, "use GET or PATCH");
    }
    if (what === "tabs") {
      if (!sub) {
        if (m !== "POST") return fail(res, 405, "use POST");
        const b = await body();
        return json(res, 201, docs.addTab(id, b, docs.authorOf(b)));
      }
      if (!action) {
        if (m === "GET") return json(res, 200, docs.readTab(id, sub));
        if (m === "PUT") {
          const b = await body(MAX_OPS_BODY);
          return json(res, 200, docs.writeTab(id, sub, b.markdown, { base: b.base ?? null, author: docs.authorOf(b), client: clientOf(b) }));
        }
        if (m === "PATCH") return json(res, 200, docs.renameTab(id, sub, (await body()).title));
        if (m === "DELETE") return json(res, 200, docs.removeTab(id, sub, docs.authorOf(await body())));
        return fail(res, 405, "use GET, PUT, PATCH or DELETE");
      }
      if (action === "edits") {
        if (m !== "POST") return fail(res, 405, "use POST");
        const b = await body(MAX_OPS_BODY);
        return json(res, 200, docs.edit(id, sub, b.edits, { author: docs.authorOf(b), suggest: !!b.suggest, client: clientOf(b) }));
      }
    }
    if (what === "versions") {
      if (!sub) return m === "GET" ? json(res, 200, docs.versions(id)) : fail(res, 405, "use GET");
      if (!action) return m === "GET" ? json(res, 200, docs.version(id, sub)) : fail(res, 405, "use GET");
      if (action === "restore") {
        if (m !== "POST") return fail(res, 405, "use POST");
        return json(res, 200, docs.restore(id, sub, docs.authorOf(await body())));
      }
    }
    if (what === "suggestions") {
      if (!sub) {
        if (m === "GET") return json(res, 200, q.get("describe") ? docs.describeSuggestions(id, q.get("tab") || null) : docs.suggestions(id, q.get("tab") || null));
        if (m === "POST") { const b = await body(MAX_OPS_BODY); return json(res, 201, docs.addSuggestion(id, b, docs.authorOf(b))); }
        return fail(res, 405, "use GET or POST");
      }
      if (!action) {
        if (m === "PATCH") { const b = await body(MAX_OPS_BODY); return json(res, 200, docs.updateSuggestion(id, sub, b, docs.authorOf(b))); }
        return fail(res, 405, "use PATCH");
      }
      if (m !== "POST") return fail(res, 405, "use POST");
      const b = await body();
      if (action === "accept") return json(res, 200, docs.acceptSuggestion(id, sub, docs.authorOf(b)));
      if (action === "reject") return json(res, 200, docs.rejectSuggestion(id, sub));
      if (action === "replies") return json(res, 201, docs.replySuggestion(id, sub, b, docs.authorOf(b)));
    }
    if (what === "export" && !sub) {
      if (m !== "GET" && m !== "POST") return fail(res, 405, "use GET");
      const format = q.get("format") || "md";
      const r = await docs.exportDoc(id, format, { tab: q.get("tab") || null });
      const disp = format === "print" ? {} : { "content-disposition": `attachment; filename="${r.name.replace(/[^\w .,()-]+/g, "_")}"; filename*=UTF-8''${encodeURIComponent(r.name)}` };
      return send(res, 200, r.body, r.type, disp);
    }
    if (what === "assets" && !sub) return m === "GET" ? json(res, 200, docs.assetsOf(id)) : fail(res, 405, "use GET");
    return fail(res, 404, "no such route");
  }

  // ---------- sheets

  async function sheetApi(req, res, id, rest) {
    const m = req.method;
    const q = new URL(req.url, "http://x").searchParams;
    const parts = rest ? rest.split("/").filter(Boolean) : [];
    const [what, sub, action] = parts;
    const jsonBody = async (limit = MAX_JSON) => {
      const b = await readJsonBody(req, limit);
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    if (!what) return m === "GET" ? json(res, 200, sheets.read(id, q.get("sheets") ? q.get("sheets").split(",") : null)) : fail(res, 405, "use GET");
    if (what === "ops" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
      const b = await jsonBody(MAX_OPS_BODY);
      if (!Array.isArray(b.ops)) throw new StoreError(400, "ops is a list of operations: {ops: [{op: \"cells.set\", at: \"A1\", values: [[1]]}]}");
      const client = typeof b.client === "string" ? b.client.slice(0, 64) : undefined;
      return json(res, 200, await locked(id, () => sheets.ops(id, b.ops, { author: sheets.authorOf(b), client })));
    }
    if (what === "values" && !sub) {
      if (m !== "GET") return fail(res, 405, "use GET");
      const flag = (k) => ["1", "true", "yes"].includes(String(q.get(k) || "").toLowerCase());
      return json(res, 200, sheets.values(id, { sheet: q.get("sheet") || null, range: q.get("range") || null, formulas: flag("formulas"), formats: flag("formats"), max: Math.min(20000, Number(q.get("max")) || 4000) }));
    }
    if (what === "info" && !sub) return m === "GET" ? json(res, 200, sheets.info(id)) : fail(res, 405, "use GET");
    if (what === "history" && !sub) return m === "GET" ? json(res, 200, sheets.cellHistory(id, q.get("sheet") || "", q.get("cell") || "")) : fail(res, 405, "use GET");
    if (what === "versions") {
      if (!sub) return m === "GET" ? json(res, 200, sheets.versions(id)) : fail(res, 405, "use GET");
      if (!action) return m === "GET" ? json(res, 200, sheets.version(id, sub)) : fail(res, 405, "use GET");
      if (action === "restore") {
        if (m !== "POST") return fail(res, 405, "use POST");
        const b = await jsonBody();
        return json(res, 200, await locked(id, () => sheets.restore(id, sub, sheets.authorOf(b))));
      }
    }
    if (what === "export" && !sub) {
      if (m !== "GET") return fail(res, 405, "use GET");
      const r = sheets.exportFile(id, q.get("format") || "xlsx", { sheet: q.get("sheet") || null });
      return send(res, 200, r.body, r.type, { "content-disposition": `attachment; filename="${r.name.replace(/[^\w .,()-]+/g, "_")}"; filename*=UTF-8''${encodeURIComponent(r.name)}` });
    }
    if (what === "import" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      const buf = await readBody(req, MAX_FILE);
      const author = q.get("as") === "agent" ? { name: (q.get("name") || "Agent").slice(0, 60), kind: "agent" } : sheets.person;
      return json(res, 200, await locked(id, () => sheets.importFile(id, buf, { format: (q.get("format") || "").toLowerCase(), sheet: q.get("sheet") || null, name: q.get("name") || null, author })));
    }
    return fail(res, 404, "no such route");
  }

  // ---------- dashboards

  async function dashApi(req, res, id, rest) {
    const m = req.method;
    const q = new URL(req.url, "http://x").searchParams;
    const parts = rest ? rest.split("/").filter(Boolean) : [];
    const [what, sub, action] = parts;
    const jsonBody = async (limit = MAX_JSON) => {
      const b = await readJsonBody(req, limit);
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    const clientOf = (b) => (typeof b.client === "string" ? b.client.slice(0, 64) : undefined);
    const download = (body, type, name) => send(res, 200, body, type, { "content-disposition": `attachment; filename="${name.replace(/[^\w .,()-]+/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}` });
    if (!what) return m === "GET" ? json(res, 200, { ...dash.read(id), code: codeOf(id).hash }) : fail(res, 405, "use GET");
    if (what === "write" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is read-only`);
      const b = await jsonBody(MAX_OPS_BODY);
      return json(res, 200, await locked(id, () => dash.write(id, b.writes, { author: dash.authorOf(b), client: clientOf(b) })));
    }
    if (what === "upload" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      const buf = await readBody(req, MAX_FILE);
      return json(res, 201, dash.upload(id, q.get("name") || q.get("file") || "file", buf));
    }
    if (what === "source" && sub && !action) {
      if (m !== "GET" && m !== "POST") return fail(res, 405, "use GET or POST");
      const b = m === "POST" ? await jsonBody(MAX_OPS_BODY) : {};
      let params = b.params;
      if (params == null && q.get("params")) { try { params = JSON.parse(q.get("params")); } catch { throw new StoreError(400, "params is JSON: {\"name\": value}"); } }
      const viewer = dash.authorOf({ as: b.as ?? q.get("as"), name: b.name ?? q.get("name") });
      const opts = { params: params || {}, source: b.source || null, text: typeof b.text === "string" ? b.text : null, viewer };
      if (q.get("format") === "csv") {
        const a = store.get(id);
        return download(await dash.csvOf(id, sub, opts), "text/csv; charset=utf-8", `${a.title.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 80)} - ${sub}.csv`);
      }
      return json(res, 200, await dash.run(id, sub, opts));
    }
    if (what === "rows" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      const b = await jsonBody(MAX_OPS_BODY);
      return json(res, 200, await locked(id, () => dash.rowWrite(id, b, dash.authorOf(b))));
    }
    if (what === "pencil" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      const b = await jsonBody(MAX_OPS_BODY);
      return json(res, 200, await locked(id, () => dash.pencil(id, b, dash.authorOf(b), clientOf(b))));
    }
    if (what === "report" && !sub) {
      if (m === "POST") return json(res, 200, dash.report(id, await jsonBody(4 << 20)));
      if (m !== "GET") return fail(res, 405, "use GET or POST");
      const s = Math.min(120, Math.max(0, Number(q.get("wait")) || 0));
      const ctrl = new AbortController();
      res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });
      req.socket.setTimeout(0);
      const after = q.get("after") != null && q.get("after") !== "" ? Number(q.get("after")) : null;
      const r = await dash.waitReport(id, { ms: s * 1000, after, signal: ctrl.signal });
      if (ctrl.signal.aborted && !res.writable) return;
      return json(res, 200, r);
    }
    if (what === "drafts") {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is read-only`);
      const b = await jsonBody();
      if (!sub) return json(res, 201, await locked(id, () => dash.newDraft(id, { kind: b.kind, from: b.from || null }, dash.authorOf(b))));
      if (action === "save") return json(res, 200, await locked(id, () => dash.saveDraft(id, sub, dash.authorOf(b))));
      if (action === "discard") return json(res, 200, await locked(id, () => dash.discardDraft(id, sub)));
      return fail(res, 404, "no such route");
    }
    if (what === "versions") {
      if (!sub) return m === "GET" ? json(res, 200, dash.versions(id)) : fail(res, 405, "use GET");
      if (!action) return m === "GET" ? json(res, 200, dash.version(id, sub)) : fail(res, 405, "use GET");
      if (action === "restore") {
        if (m !== "POST") return fail(res, 405, "use POST");
        const b = await jsonBody();
        return json(res, 200, await locked(id, () => dash.restore(id, sub, dash.authorOf(b))));
      }
    }
    return fail(res, 404, "no such route");
  }

  // ---------- design systems

  async function dsApi(req, res, id, rest) {
    const m = req.method;
    const q = new URL(req.url, "http://x").searchParams;
    const parts = rest ? rest.split("/").filter(Boolean) : [];
    const [what, sub, action] = parts;
    const jsonBody = async (limit = MAX_JSON) => {
      const b = await readJsonBody(req, limit);
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    const clientOf = (b) => (typeof b.client === "string" ? b.client.slice(0, 64) : undefined);
    const download = (r) => send(res, 200, r.body, r.type, { "content-disposition": `attachment; filename="${r.name.replace(/[^\w .,()-]+/g, "_")}"; filename*=UTF-8''${encodeURIComponent(r.name)}` });
    if (!what) return m === "GET" ? json(res, 200, ds.read(id)) : fail(res, 405, "use GET");
    if (what === "summary" && !sub) return m === "GET" ? send(res, 200, ds.summary(id)) : fail(res, 405, "use GET");
    if (what === "file" && !sub) {
      if (m !== "GET") return fail(res, 405, "use GET");
      const f = ds.readOne(id, q.get("path") || "");
      return send(res, 200, f.buf, f.text != null ? "text/plain; charset=utf-8" : "application/octet-stream");
    }
    if (what === "files" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is read-only`);
      const b = await jsonBody(MAX_OPS_BODY * 4);
      return json(res, 200, await locked(id, () => ds.write(id, b.files, { author: ds.authorOf(b), client: clientOf(b), note: b.note })));
    }
    if (what === "upload" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      // each kind of file has its own limit (an asset 12 MB, a font 15 MB...), said before the bytes are read
      const cap = Math.min(MAX_FILE, sizeCap(String(q.get("path") || "").replace(/^project\//, "")).max);
      const buf = await readBody(req, cap, `A file can be at most ${megabytes(cap)}.`);
      const author = ds.authorOf({ as: q.get("as"), name: q.get("name") });
      return json(res, 201, await locked(id, () => ds.upload(id, q.get("path") || "", buf, { author, client: q.get("client") || undefined, family: q.get("family"), weight: q.get("weight"), style: q.get("style") })));
    }
    if (what === "look" && !sub) return m === "GET" ? json(res, 200, ds.lookOf(id)) : fail(res, 405, "use GET");
    if (what === "tokens.css" && !sub) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return send(res, 200, ds.cssFor(id), MIME[".css"], { ...OPEN, "cache-control": "no-cache" });
    }
    if (what === "export" && !sub) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return download(ds.exportFile(id, q.get("format") || "zip"));
    }
    if (what === "versions") {
      if (!sub) return m === "GET" ? json(res, 200, ds.versions(id)) : fail(res, 405, "use GET");
      if (!action) return m === "GET" ? json(res, 200, ds.version(id, sub)) : fail(res, 405, "use GET");
      if (action === "restore") {
        if (m !== "POST") return fail(res, 405, "use POST");
        const b = await jsonBody();
        return json(res, 200, await locked(id, () => ds.restore(id, sub, ds.authorOf(b))));
      }
    }
    return fail(res, 404, "no such route");
  }

  // ---------- code renders

  // An agent's plain file write would skip the check that a person hasn't edited the text since (code, code/edits).
  function codeFileGuard(id, rel, author) {
    if (author.kind === "agent" && /^project\//.test(rel) && store.get(id).type === "code") throw new StoreError(409, "Write a code render with write_code or edit_code (PUT .../code, POST .../code/edits): they keep the user's edits safe.");
  }

  async function codeApi(req, res, id, rest) {
    const m = req.method;
    const q = new URL(req.url, "http://x").searchParams;
    const [what, more] = rest ? rest.split("/").filter(Boolean) : [];
    if (more) return fail(res, 404, "no such route");
    const jsonBody = async (limit = MAX_JSON, said) => {
      const b = await readJsonBody(req, limit, said);
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    const big = [MAX_CODE_BODY, "A code render can be at most 23 MB."];
    const by = (b) => ({ author: versions.authorOf(b), client: typeof b.client === "string" ? b.client.slice(0, 64) : undefined });
    if (!what) {
      if (m === "GET") return json(res, 200, await code.read(id, { version: q.get("version") || null }));
      if (m !== "PUT") return fail(res, 405, "use GET or PUT");
      store.get(id);
      const b = await jsonBody(...big);
      return json(res, 200, await locked(id, () => code.write(id, b, by(b))));
    }
    if (what === "edits") {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      const b = await jsonBody(...big);
      return json(res, 200, await locked(id, () => code.edit(id, b.edits, { base: b.base, ...by(b) })));
    }
    if (what === "diff") return m === "GET" ? json(res, 200, code.diff(id, { from: q.get("from") || null, to: q.get("to") || null })) : fail(res, 405, "use GET");
    if (what === "download") {
      if (m !== "GET") return fail(res, 405, "use GET");
      const c = await code.read(id, { version: q.get("version") || null });
      const name = code.downloadName(id, c);
      // Always a download, never a page: the text is untrusted and this address is OpenRender's own.
      return send(res, 200, c.text, "application/octet-stream", { "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "content-disposition": `attachment; filename="${name.replace(/[^\w .,()-]+/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}` });
    }
    if (what === "report") {
      if (m === "POST") return json(res, 200, code.report(id, await jsonBody()));
      if (m !== "GET") return fail(res, 405, "use GET or POST");
      const ctrl = new AbortController();
      res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });
      const r = await code.waitReport(id, { ms: Math.min(60, Math.max(0, Number(q.get("wait")) || 0)) * 1000, signal: ctrl.signal });
      return ctrl.signal.aborted ? undefined : json(res, 200, r);
    }
    return fail(res, 404, "no such route");
  }

  // ---------- versions: of every type at one path; a design, a whiteboard or a deck keeps them in lib/versions.mjs,
  // the others under their own paths (doc, sheet, dash, ds), which this hands on to.

  const queryAuthor = (req) => {
    const q = new URL(req.url, "http://x").searchParams;
    return versions.authorOf({ as: q.get("as"), name: q.get("name") });
  };

  async function versionsApi(req, res, id, rest) {
    const m = req.method;
    const a = store.get(id);
    const [vid, action, more] = rest ? rest.split("/").filter(Boolean) : [];
    const own = VERSIONED.includes(a.type);
    const other = { doc: docs, sheet: sheets, data: dash, "design-system": ds }[a.type];
    if (!own && !other) throw new StoreError(400, `a ${a.type} keeps no versions`);
    const bodyOf = async () => {
      const b = await readJsonBody(req);
      const q = new URL(req.url, "http://x").searchParams;
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    if (!vid) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, own ? versions.list(id) : other.versions(id));
    }
    if (!action) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, own ? versions.get(id, vid) : other.version(id, vid));
    }
    if (action === "restore" && !more) {
      if (m !== "POST") return fail(res, 405, "use POST");
      if (a.readOnly) throw new StoreError(403, `${id} is read-only; duplicate it to edit`);
      const b = await bodyOf();
      if (own) return json(res, 200, await locked(id, () => versions.restore(id, vid, versions.authorOf(b))));
      const author = other.authorOf(b);
      if (a.type === "doc") return json(res, 200, docs.restore(id, vid, author));
      return json(res, 200, await locked(id, () => other.restore(id, vid, author)));
    }
    // The artifact as it was, in the shape the live path reads it: canvas, board or deck.
    if (own && !more && ["canvas", "board", "deck", "code"].includes(action)) {
      if (m !== "GET") return fail(res, 405, "use GET");
      const v = versions.get(id, vid);
      const part = v.canvas || v.board || v.deck || v.code;
      if (!v[action]) throw new StoreError(400, `a ${a.type} has no ${action}`);
      return json(res, 200, part);
    }
    return fail(res, 404, "no such route");
  }

  // ---------- comments

  async function commentsApi(req, res, id, rest) {
    const m = req.method;
    const q = new URL(req.url, "http://x").searchParams;
    const body = async () => {
      const b = m === "GET" ? {} : await readJsonBody(req);
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    const parts = rest ? rest.split("/") : [];
    if (!parts.length) {
      if (m === "GET") return json(res, 200, comments.list(id));
      if (m === "POST") return json(res, 201, comments.create(id, await body()));
      return fail(res, 405, "use GET or POST");
    }
    if (parts.length === 1 && parts[0] === "resolve-all") {
      if (m !== "POST") return fail(res, 405, "use POST");
      return json(res, 200, comments.resolveAll(id, await body()));
    }
    const [tid, what, mid] = parts;
    if (parts.length === 1) {
      if (m === "PATCH") return json(res, 200, comments.update(id, tid, await body()));
      if (m === "DELETE") return json(res, 200, comments.removeThread(id, tid, await body()));
      return fail(res, 405, "use PATCH or DELETE");
    }
    if (what === "messages" && parts.length === 2) {
      if (m !== "POST") return fail(res, 405, "use POST");
      return json(res, 201, comments.reply(id, tid, await body()));
    }
    if (what === "messages" && parts.length === 3) {
      if (m === "PATCH") return json(res, 200, comments.editMessage(id, tid, mid, await body()));
      if (m === "DELETE") return json(res, 200, comments.deleteMessage(id, tid, mid, await body()));
      return fail(res, 405, "use PATCH or DELETE");
    }
    return fail(res, 404, "no such route");
  }

  async function handle(req, res) {
    const url = new URL(req.url, "http://localhost");
    let p;
    try { p = decodeURIComponent(url.pathname); } catch { return send(res, 400, "bad path"); }

    if (p === "/api/events") return hub.connect(req, res);
    if (p.startsWith("/api/")) {
      if (p === "/api/comments") {
        if (req.method !== "GET") return fail(res, 405, "use GET");
        const q = url.searchParams;
        return json(res, 200, comments.all({ id: q.get("id") || null, status: q.get("status") || "open" }));
      }
      if (p === "/api/info") {
        const pub = (process.env.OPENRENDER_PUBLIC_URL || "").trim().replace(/\/+$/, "");
        return json(res, 200, { version: VERSION, export: exporter.available, browser: !!thumbs.browser, publicUrl: pub || null, local: !pub });
      }
      if (p === "/api/canvases") {
        return json(res, 200, store.list().filter((a) => a.readOnly).map((a) => ({
          name: a.id, title: a.title, index: store.get(a.id).index, source: a.source,
        })));
      }
      return api(req, res, p);
    }
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "method not allowed");
    const serve = (f, extra = {}) => sendFile(res, f, extra, req.method === "HEAD", req);

    if (p === "/" || p === "/index.html" || p === "/trash") return serve(path.join(VIEWER, "home.html"), { ours: true });
    if (p === "/favicon.ico") return serve(path.join(VIEWER, "favicon.svg"), { ours: true });
    if (p.startsWith("/viewer/")) {
      const f = inside(VIEWER, p.slice("/viewer/".length));
      return f ? serve(f, { ...OPEN, ours: true }) : send(res, 403, "no");
    }
    if (p.startsWith("/thumbs/")) {
      const f = thumbs.file(p.slice("/thumbs/".length));
      // A thumbnail's name is a hash of its board file: the same name is always the same picture.
      return f ? serve(f, { "cache-control": "public, max-age=31536000, immutable" }) : send(res, 404, "no such thumbnail");
    }
    if (p.startsWith("/_blob/")) {
      const f = store.findBlob(p.slice("/_blob/".length).split("/")[0]);
      // Asset ids are content hashes: the same id is always the same bytes.
      return f ? serve(f, { ...OPEN, "cache-control": "public, max-age=31536000, immutable" }) : send(res, 404, "no such asset");
    }
    let m = p.match(/^\/a\/([^/]+)\/?$/);
    if (m) {
      let type = null;
      try { type = store.get(m[1]).type; } catch {}
      return serve(path.join(VIEWER, "artifact.html"), type === "code" ? { "content-security-policy": pageCsp(req.headers.host, m[1]), ours: true } : { ours: true });
    }
    // The document a code render runs in: for a frame, never a page of its own.
    m = p.match(/^\/a\/([^/]+)\/run\/$/);
    if (m) {
      const dest = req.headers["sec-fetch-dest"];
      if (dest && dest !== "iframe") return send(res, 403, "This runs inside its render's page only.");
      const f = await code.frame(m[1], { host: req.headers.host, version: url.searchParams.get("v") || null, dark: url.searchParams.get("theme") === "dark", card: url.searchParams.has("card") });
      return send(res, 200, req.method === "HEAD" ? undefined : f.html, MIME[".html"], f.headers);
    }
    m = p.match(/^\/a\/([^/]+)\/_blob\/([0-9a-f]{32})$/);
    if (m) {
      const f = dash.blobFile(m[1], m[2]);
      return f ? serve(f, { ...OPEN, "cache-control": "public, max-age=31536000, immutable" }) : send(res, 404, "no such file", undefined, OPEN);
    }
    // A file as it was in a version, for a version shown read-only: the shim as always, a file the version doesn't
    // hold (an image it doesn't name) as it is now.
    m = p.match(/^\/a\/([^/]+)\/v\/([A-Za-z0-9_-]{1,40})\/files\/(.+)$/);
    if (m) {
      if (path.posix.basename(m[3]) === "support.js") return serveShim(req, res, m[1]);
      if (!safeRel(m[3])) return send(res, 403, "no", undefined, OPEN);
      const old = versions.fileOf(m[1], m[2], m[3]);
      if (old) {
        const type = MIME[path.extname(m[3]).toLowerCase()] || "application/octet-stream";
        return serve(old, { ...OPEN, "content-type": type, "cache-control": "public, max-age=31536000, immutable" });
      }
      const { file } = store.readFile(m[1], m[3]);
      return serve(file, OPEN);
    }
    m = p.match(/^\/a\/([^/]+)\/files\/(.+)$/);
    if (m) {
      if (path.posix.basename(m[2]) === "support.js") return serveShim(req, res, m[1]);
      if (!safeRel(m[2])) return send(res, 403, "no", undefined, OPEN);
      // A design system's preview in the frame it runs in: tokens, fonts, bundle.css, the carried libraries and
      // bundle.js loaded, data-theme set. Scripts load only from this server.
      if (url.searchParams.has("frame") && /^project\/components\/[^/]+\/preview\.html$/.test(m[2])) {
        const a = store.get(m[1]);
        if (a.type === "design-system") {
          const html = ds.frame(m[1], m[2].slice("project/".length), { theme: url.searchParams.get("frame"), cover: url.searchParams.has("cover") });
          const origin = `http://${req.headers.host || "127.0.0.1"}`;
          return send(res, 200, html, MIME[".html"], { ...OPEN, "content-security-policy": `script-src 'unsafe-inline' 'unsafe-eval' ${origin}${headless(req) ? "" : `; ${SANDBOXED}`}` });
        }
      }
      const { file } = store.readFile(m[1], m[2]);
      return serve(file, OPEN);
    }
    m = p.match(/^\/c\/([^/]+)\/(.*)$/);
    if (m && canvasesDir) {
      const base = inside(canvasesDir, m[1]);
      if (!base) return send(res, 403, "no");
      if (path.basename(m[2]) === "support.js") return serveShim(req, res, null);
      const f = inside(base, m[2]);
      return f ? serve(f, OPEN) : send(res, 403, "no");
    }
    send(res, 404, "not found");
  }

  // A deck still called "Untitled presentation" takes the words of its first slide's heading as its name, once
  // they are there, so the tab, Your renders and the PDF and PPTX are named for it. A name given by hand stays.
  function nameDeck(id, deck) {
    try {
      const a = store.get(id);
      if (a.type !== "slides" || a.title !== "Untitled presentation") return;
      const first = deck?.slides?.[0];
      if (!first) return;
      const text = fs.readFileSync(store.slideFile(id, first.file), "utf8");
      const h = /<(h[1-3])\b[^>]*>([\s\S]*?)<\/\1>/i.exec(text);
      const words = h ? h[2].replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim() : "";
      if (!words) return;
      const na = store.update(id, { title: words.slice(0, 120) });
      hub.emit({ type: "renamed", id, title: na.title });
    } catch {}
  }

  // The board shim, after a line that sets the design's tweaks. Revalidated by a hash of what is sent.
  let shimCache = null;
  // The design system a design or a deck uses, as its boards and slides take it: the tokens.css link, and for a deck
  // the variables it maps from the system (ground, ink, accent, lines, body font) over the deck's own. Every mapped
  // name is there, null when nothing sets it, so a page that sends these to a slide can also take them away.
  const DECK_MAPPED = ["ink", "ink-2", "accent", "line", "soft", "placeholder", "slide-bg", "font"];
  function systemOf(id) {
    const meta = store.get(id);
    const type = meta.type;
    const sysId = (type === "design" || type === "slides") && meta.designSystem ? meta.designSystem : null;
    const out = { designSystem: sysId, href: sysId ? `/api/artifacts/${encodeURIComponent(sysId)}/ds/tokens.css` : null, vars: null };
    if (type === "slides") {
      let vars = store.deckVars(id);
      if (sysId) {
        try {
          const look = ds.lookOf(sysId), p = look.light || {};
          const mapped = { ink: p.text, "ink-2": p.muted, accent: p.charts?.[0], line: p.border, soft: p.card, "slide-bg": p.ground, font: look.fonts?.sans };
          for (const k of Object.keys(mapped)) if (!mapped[k]) delete mapped[k];
          const own = vars?.["slide-bg"];
          vars = { ...(vars || {}), ...mapped, ...(own && !/^#fff(fff)?$/i.test(own) ? { "slide-bg": own } : {}) };
          // The deck's own dark background over a system with dark text: light text after all.
          // Only its text turns light: the system's accent, lines and cards stay.
          if (isDarkColour(vars["slide-bg"]) && (!vars.ink || isDarkColour(vars.ink))) {
            const g = groundVars(vars["slide-bg"]);
            vars = { ...vars, ink: g.ink, "ink-2": g["ink-2"], placeholder: g.placeholder };
          }
        } catch {}
      }
      out.vars = { ...Object.fromEntries(DECK_MAPPED.map((k) => [k, null])), ...(vars || {}) };
    }
    return out;
  }

  function serveShim(req, res, id) {
    const file = path.join(VIEWER, "dc-shim.js");
    let st;
    try { st = fs.statSync(file); } catch { return send(res, 404, "not found", undefined, OPEN); }
    if (!shimCache || shimCache.mtime !== st.mtimeMs) shimCache = { mtime: st.mtimeMs, text: fs.readFileSync(file, "utf8") };
    let tweaks = null, sys = "";
    if (id) {
      try {
        const meta = store.get(id);
        const type = meta.type;
        // The design system a design or a deck uses: its tokens.css first in every board's head, so var(--name) works
        // there and the board's own styles still win. A change to the system reaches open boards as a "ds" message.
        const sy = systemOf(id);
        if (sy.href) {
          sys = `(function(){try{var l=document.createElement("link");l.rel="stylesheet";l.href=${JSON.stringify(sy.href)};l.setAttribute("data-oa-ds","");var h=document.head||document.documentElement;h.insertBefore(l,h.firstChild);}catch(e){}})();\n`;
        }
        if (type === "design") {
          const t = store.readTweaks(id);
          if (t.tweaks.length) tweaks = cssOf(t.tweaks, t.values);
        } else if (type === "slides") {
          // A deck on a design system takes its ground, ink, accent, lines and body font.
          const vars = Object.fromEntries(Object.entries(sy.vars || {}).filter(([, v]) => v != null));
          if (Object.keys(vars).length) tweaks = { vars, attrs: {} };
        }
      } catch {}
    }
    const body = sys + (tweaks ? `window.__OPENRENDER_TWEAKS=${JSON.stringify(tweaks).replace(/</g, "\\u003c")};\n` : "") + shimCache.text;
    const etag = `"${textHash(body)}"`;
    const headers = { ...OPEN, "cache-control": "no-cache", etag };
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, headers); return res.end(); }
    res.writeHead(200, { "content-type": MIME[".js"], ...headers });
    res.end(req.method === "HEAD" ? undefined : body);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      const status = e instanceof StoreError ? e.status : 500;
      if (status === 500) console.error(e);
      if (res.headersSent) return res.end();
      const isApi = req.url.startsWith("/api/");
      if (isApi) json(res, status, { error: e.message, ...(e.data || {}) });
      else send(res, status, e.message, undefined, OPEN);
    });
  });

  const close = () => new Promise((resolve) => {
    for (const w of watchers) w.close();
    runtime.close();
    for (const t of diskTimers.values()) clearTimeout(t);
    thumbs.close();
    hub.close();
    server.close(() => resolve());
    server.closeAllConnections?.();
  });

  return { server, store, hub, comments, thumbs, docs, sheets, dash, ds, code, versions, runtime, close };
}
