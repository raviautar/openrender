// Hosted OpenRender: the local server's own code (lib/http.mjs) answering for a signed-in person's renders, with
// each render's folder kept in Supabase instead of on their machine. Plain JavaScript, so the tests run it in Node.
//
// Every person gets an OpenRender app of their own over a folder in the temp dir (<tmp>/<user id>/), so one
// person's request never sees another's files. For a request about a render:
//   1. its row is read as that person (row level security: someone else's render is simply not there, 404)
//   2. its folder is written from the row (text files from content.files, the rest from the render-assets
//      bucket), unless this instance already holds that rev
//   3. the OpenRender app answers it, as it would on the laptop
//   4. what the request changed goes back to the row, rev + 1, only if the row is still at the rev it was read at;
//      when someone else wrote in between, the folder is read again and the request runs once more
// A folder the app made (a new artifact, a duplicate, a turn-into) becomes a new row.
//
// Not here (yet): live events across machines (/api/events answers at once and the page reads again every few
// seconds), folders and the archive (no columns for them: refused, not dropped), and exports that need a browser.

import fs, { keepTo, keepAll } from "../../../lib/files.mjs";
import { openZip } from "../../../lib/zip.mjs";
import { talkNames } from "../../../lib/talk.mjs";
import { askPage, hereOf } from "./ask-page.mjs";
import { openSweep } from "./upload-sweep.mjs";
import { makeUploadPass, readUploadPass, uploadUntil, UPLOAD_KEEP_MS, UPLOAD_LIVE, UPLOAD_MAX, UPLOAD_MINUTES } from "./upload-pass.mjs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { promisify } from "node:util";
import { Readable, Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { TRASH_DAYS } from "../trash-days.mjs";
import { openDefaults } from "./host-defaults.mjs";
import { appIconOf, appManifestOf, cantTurnHere, openPageHead } from "./host-page.mjs";
import { firstLook } from "./first-look.mjs";
import { copiesScript } from "./copies.mjs";
import { whoOf } from "./who.mjs";
import { viewerVersion } from "../../../lib/viewer-version.mjs";
import { madeSince, MADE_MAX } from "../../../lib/made.mjs";
import { AsyncLocalStorage } from "node:async_hooks";

export { TRASH_DAYS };

// The folder here is a copy of what the database holds: nothing to flush to the disk, and few kept files to carry.
process.env.OPENRENDER_FSYNC ??= "0";
process.env.OPENRENDER_KEPT_MB ??= "5";

export const BUCKET = "render-assets";
export const KINDS = ["design", "whiteboard", "doc", "slides", "sheet", "data", "design-system"];
const TEXT_MAX = 1024 * 1024;          // a file bigger than this, or not UTF-8 text, goes to the bucket
const TRIES = 7;                        // a save beaten to it by another instance's is made again on the newest row
// How soon an open page asks again for changes made elsewhere: [nothing changed for this long, so long till the next].
// An agent's sign, the window's focus and the page shown again ask at once, whatever this says (viewer/ui.js onEvents).
const RECONNECT_MS = 5000, QUIET = [[15 * 60e3, 30000], [2 * 60e3, 15000]];
const HASH = /^[0-9a-f-]{16,64}$/i;
const NAMES_AT_ONCE = 200;             // files looked for in one query
const RETRY_MS = 10000;                // how soon a file that did not come down is asked for again
const BLOB_PARALLEL = 24;              // binary files fetched at once when a render loads
const HISTORY_IN_ROW = 2 * 1024 * 1024;  // text of old versions a row carries; past it they go to the bucket, all at once
const UPLOAD_PARALLEL = 8;
const UNZIPPED_MAX = 48 << 20;   // what a page may send zipped (a CSV, a big paste), unzipped
const UNZIP_AT_ONCE = 4;         // such bodies held at the same time in one instance, unzipped until the answer is out
const UNZIP_MINE = 2;            // and so many of them one person's, so one can't keep the others' out
const gunzip = promisify(zlib.gunzip);
const TMP_MAX = (Number(process.env.OPENRENDER_TMP_MB) || 256) * 1024 * 1024;   // renders kept in the temp folder; a serverless instance has 512 MB of it
const TMP_FRESH_MS = 30000;            // one used this recently stays: a request may still read it
const CARD_MAX = 60 * 1024;            // the database refuses a card past 64 KB
const CARD_BUDGET_MS = 8000;           // how long Your renders may spend working out missing cards
const CARD_FILL = 8;                   // missing cards worked out on one visit, at most
const ASKS_AT_ONCE = 10;               // old cards whose comments are read in one go (fillAsks)
const CARD_AGAIN_MS = 60 * 60 * 1000;  // a card that couldn't be made is tried again after this
// The file a card of these kinds is drawn from (lib/store.mjs preview).
const INDEX_OF = { design: "project/canvas.json", whiteboard: "whiteboard.json" };
// What an open dashboard's page found (lib/dash.mjs report). No edit, so not in the row: a change of its content moves a
// render up the list, takes the agent's name off its card and has its other pages read it again. The latest one is a file
// of its own in the bucket (keepReport), for an agent that another instance answers.
const REPORT = /^project\/report\/(?:check|runs|page)\.json$/, REPORT_KEPT = ".dash-report.json", REPORTS = /\/dash\/report(\?|$)/;
const BATCHES = ".batches.json";       // which edits are in (lib/batches.mjs)
// The agent a request comes from, by the name its connector sends (site/lib/supabase/agent.mjs); a person's page sends none.
const savedBy = new AsyncLocalStorage();
function agentOf(headers = {}) {
  const v = Object.entries(headers).find(([k]) => k.toLowerCase() === "x-openrender-agent")?.[1];
  if (typeof v !== "string" || !v || v.length > 300) return null;
  let n = v;
  try { n = decodeURIComponent(v); } catch {}
  n = n.replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 60);
  return n || null;
}
const CARD_V = 5;                     // cards' shape: 2 draws pen strokes, 3 the lines of words on stickies and boxes, 4 what an agent asks him, 5 the cover's picture
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SIGN_STATES = new Set(["reading", "did", "asked", "done"]);
const HERE_RE = /^\/api\/artifacts\/[A-Za-z0-9_-]{1,64}\/(selected|viewing)(\?|$)/;
const signSecret = () => process.env.OPENRENDER_TALK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
// The name of a render's signs channel: who, which render and which day (UTC), so a name that leaks is good for a day.
// The channel is public (Supabase Realtime's broadcast without a table), so its name is its only lock.
const DAY_MS = 86400000;
const signTopic = (secret, userId, id, t = Date.now()) => crypto.createHmac("sha256", secret).update(`signs\0${userId}\0${id}\0${Math.floor(t / DAY_MS)}`).digest("base64url").slice(0, 32);
const COLUMNS = "id, kind, title, content, rev, pinned, created_at, updated_at, opened_at";
// artifact.json fields the row's columns own.
const META_FROM_ROW = (row) => ({
  id: row.id, type: row.kind, title: row.title, pinned: !!row.pinned,
  createdAt: row.created_at, updatedAt: row.updated_at, openedAt: row.opened_at ?? null,
});

// What a file brought in may unpack to (lib/zip.mjs, lib/xlsx.mjs): far less than on a laptop, as one instance has 2 GB for
// everybody on it and every file of a design is stored by itself.
export const UPLOADS = {
  // files: a design of 500 pictures with its artboards and its own files, as a PowerPoint file may have 500 pictures.
  zip: { max: 40 << 20, one: 20 << 20, files: 600, times: 40 },
  // While a file is read and stored nobody else on the instance is answered, so it stays to what takes a second or two:
  // 490,000 cells kept others waiting 3.6 s, 200,000 cells 2.5 s (next dev, local Supabase, a quiet Mac).
  xlsx: { max: 64 << 20, one: 64 << 20, files: 2000, cells: 200000, tags: 4e6 },
  // A PowerPoint file (lib/deck-in.mjs). Its parts aren't stored, only its pictures are, so it may have more of them; its
  // slides are text in the row. 285 slides of 7 MB kept others waiting 1.3 s, three of them at once 3.6 s.
  pptx: { files: 4000, nodes: 5e5, slides: 200, all: 25000, html: 6 << 20, pictures: 500, ms: 6000 },
  // A Word file (lib/docx-in.mjs): its text goes in the row, each picture is stored by itself.
  docx: { nodes: 6e5, pictures: 300, comments: 1000, ms: 6000 },
};

export class HostError extends Error {
  constructor(status, message, data = null) { super(message); this.status = status; this.data = data; }
}

// A 502 or 503 is the site's doing and not the edit's: its answer says again (handle), so the page that sent it waits
// and doesn't give the edit up (viewer/save-queue.js). Not when the database or the storage said no to what is in it, or
// the database ran out of time on it (57014).
const itsOwn = ({ code, status, statusCode }) => {
  const n = Number(statusCode) || Number(status) || 0;
  return (code && /^[0-9A-Z]{5}$/.test(code) ? !/^(08|25|40|53|55|57(?!014)|58|XX)/.test(code) : [400, 413, 415, 422].includes(n)) ? { again: false } : null;
};

// A path inside a render, as stored: relative, forward slashes, nothing that climbs out.
export function safePath(rel) {
  if (typeof rel !== "string" || !rel || rel.length > 400 || rel.includes("\0") || rel.includes("\\") || rel.startsWith("/")) return null;
  const parts = rel.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  return rel;
}

// Where a render's binary file lives in the bucket: under a name nobody else writes to or takes away (info.key), or,
// without one, under its path. info.twin: under both, as big text files were stored for a while; read, and not written.
// A person writes their own row, so what it names is checked: the name goes into an address, which reads %2e%2e, or a dot,
// a tab and a dot, as "..", and the file pass asks with the service key. null: no place of this render.
// STORABLE: what the storage server takes as a name, and the client sends as it is (it cuts one off at a "?").
const STORABLE = /^(\w|\/|!|-|\.|\*|'|\(|\)| |&|\$|@|=|;|:|\+|,)*$/;
const BLOB_KEY = /^\.blobs\/[0-9a-f]{16,128}-[0-9a-f]{8}$/;
const underPath = (userId, id, rel) => (safePath(rel) && STORABLE.test(rel) ? `${userId}/${id}/${rel}` : null);
const blobPath = (userId, id, rel, info) => (info?.key ? (BLOB_KEY.test(info.key) ? `${userId}/${id}/${info.key}` : null) : underPath(userId, id, rel));
const blobPlaces = (userId, id, blobs) => Object.entries(blobs || {}).flatMap(([rel, info]) => [...new Set([blobPath(userId, id, rel, info), ...(info?.twin ? [underPath(userId, id, rel)] : [])])]).filter(Boolean);

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

export function isText(buf) {
  if (buf.length > TEXT_MAX || buf.includes(0)) return false;
  return Buffer.from(buf.toString("utf8"), "utf8").equals(buf);
}

// Old versions, what agents changed and kept files: in the bucket, fetched only for a request that needs them.
// Not their lists, nor a sheet's moves.json (lib/sheets.mjs): it counts the sheet's writes, and every read of the sheet says
// the count. Without it a page was told of write 0, took it for an old answer and asked again, at once and without end.
// So are a sheet's copies as it was sent out and the files come back to it (SENT): READS_SENT are what reads those.
const HISTORY = /^\.sheet-(sent|back)\/|(^|\/)\.(versions|([a-z]+-)?history)\/(?!(index|moves)\.json$)/;
const ASIDE = /^\.kept\/|^\.sheet-(sent|back)\/|(^|\/)\.(versions|([a-z]+-)?history)\/(?!(index|moves)\.json$)/;
const SENT = /^\.sheet-(sent|back)\//, READS_SENT = /^\/api\/artifacts\/[^/?]+\/sheet\/(back(\/|\?|$)|export\?(.*&)?format=xlsx(&|$))/;
// A doc's copies as it was sent out as Word (lib/docs.mjs keepSent), each up to 16 MB: the files stay in the bucket for a
// write too, and come down only when a Word file comes back (BACK_WORD); their lists come with an export that adds one
// (SENDS_WORD). One whose .json is gone goes too (flush): the app takes both out, and has only the .json here.
const SENT_WORD = /^doc\/\.sent-history\/[^/]+\.docx$/, SENT_LIST = /^doc\/\.sent-history\/[^/]+\.json$/;
const SENDS_WORD = /^\/api\/artifacts\/[^/?]+\/doc\/export\?(.*&)?format=docx(&|$)/, BACK_WORD = /^\/api\/artifacts\/(import|[^/?]+\/doc\/word)(\?|$)/;
const SHEET_PULL = /^\/api\/artifacts\/[^/?]+\/sheet\/pull(\?|$)/;
const SHEET_FILL = /^\/api\/artifacts\/[^/?]+\/sheet\/sources(\/[^/?]+\/refresh)?(\?|$)/;
const DASH_SOURCE = /^\/api\/artifacts\/[^/?]+\/dash\/source\/([^/?]+)(\?|$)/;
// (how many versions there are, versions?count=1, is in their index, which is always here: COUNTS)
const COUNTS = /^\/api\/artifacts\/[^/?]+\/versions\?count=1$/;
// Sent as a write but writing nothing an old version is needed for: a dashboard's page reading its numbers (unless it is
// an old version's own it shows: from in the body) and saying what it drew, a page saying what he has selected or in view.
const onlyReads = (url, body) => HERE_RE.test(url) || REPORTS.test(url) || (DASH_SOURCE.test(url) && !/"from"\s*:\s*"(?!draft:)/.test(body?.toString() || ""));
const READS_ASIDE = /\/(versions(?!\?count=1$)|v|history|changes)(\/|$|\?)|[?&](kept|restore|version|from)=/;
// What a render is made of, big or small: without one of these the app would take it for empty and save that.
const WRITTEN = /\.(json|md|html|css|js)$/;
const isLive = (rel) => WRITTEN.test(rel) && (!rel.split("/").some((x) => x.startsWith(".")) || (/\/(index|moves)\.json$/.test(rel) && !rel.startsWith(".kept/")));
// Reads that need none of a render's pictures but the one they name: what a design's page asks for as it opens, its
// boards and their files (storage counts the ones still in the bucket). A big design's pictures (hundreds, 73 MB) came down before its first answer; now each when it is asked for.
// Pictures of its boards (thumbs without peek), exports and the rest still get them all first.
const LIGHT_READS = /^\/(?:api\/artifacts|a)\/[^/]+(?:\/(?:canvas(?:\/backgrounds)?|tweaks|board|comments|agent|activity|storage|files\/.+))?\/?$/;
const lightRead = (method, url) => {
  if (HERE_RE.test(url)) return true;      // (said or asked: neither needs a picture)
  if (method !== "GET" && method !== "HEAD") return false;
  if (COUNTS.test(url)) return true;
  const u = new URL(url, "http://localhost");
  return LIGHT_READS.test(u.pathname) || (/^\/api\/artifacts\/[^/]+\/thumbs$/.test(u.pathname) && u.searchParams.has("peek")) || (/^\/api\/artifacts\/[^/]+\/files$/.test(u.pathname) && u.searchParams.has("times"));
};
// What may wait for its turn on a light read: a picture, a video, a sound or a font, outside the hidden folders.
const MEDIA = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg|mp4|webm|mov|m4v|mp3|wav|ogg|m4a|woff2?|ttf|otf)$/i;
const waits = (rel) => MEDIA.test(rel) && !rel.split("/").some((x) => x.startsWith("."));
// The file a light read names: /a/<id>/files/<rel> or /api/artifacts/<id>/files/<rel>.
// The pictures a request of the host's own brings down first, the rest waiting as on a light read: the small pictures of
// some boards need only what those boards show. A symbol, so no request from outside can say it.
const PICTURES = Symbol("pictures");
// Of the pictures still in the bucket (later), those the boards named show: their names are in the board's file, or in
// a style sheet or script of the design's own that it links. -> [rel]
function picturesOf(files, later) {
  const names = [...later];
  if (!names.length || !files.length) return [];
  const texts = [];
  const read = (f) => { try { const t = fs.readFileSync(f, "utf8"); texts.push(t); return t; } catch { return ""; } };
  for (const f of files) {
    const t = read(f);
    for (const m of t.matchAll(/(?:href|src)\s*=\s*["']([^"'#?]+\.(?:css|js|mjs))["']/gi)) if (!/^[a-z]+:|^\/\//i.test(m[1])) read(path.resolve(path.dirname(f), m[1]));
  }
  return names.filter((rel) => { const base = rel.split("/").pop(); return texts.some((t) => t.includes(base)); });
}
const fileOf = (url) => { const m = /^\/(?:api\/artifacts|a)\/[^/]+\/files\/([^?#]+)/.exec(url); try { return m ? decodeURIComponent(m[1]) : null; } catch { return null; } };

// Search (the words themselves are lib/search.mjs's, as on the laptop): how much of the database one search reads.
const SEARCH_ROWS = 100;               // renders read for one search, newest first; ones read before don't count
const SEARCH_BATCH = 10;
const SEARCH_MS = 8000;                // and how long it may go on reading
const SEARCH_KEPT = 64 * 1024 * 1024;  // bytes of read renders kept in this instance, so typing on reads nothing again
// About what a render's passages weigh in memory: each text and its folded copy, and where each piece and cell is.
const weigh = (passages) => passages.reduce((n, p) => n + 300 + 4 * p.text.length + 120 * (p.cells?.length || 0), 500);
// One letter is in nearly every render, so on its own it looks in names only. One Chinese, Japanese or Korean
// character is a word.
const ONE_LETTER = /^(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])[\p{L}\p{N}]$/u;
const NO_FOLDERS = "Folders and the archive aren't on the hosted site yet.";

// A row's text files the way lib/search.mjs reads a render's folder: no old versions, and no binary files (they're in
// the bucket, not the row).
const rowFiles = (files) => ({
  list: () => Object.keys(files).filter((rel) => !rel.split("/").some((part) => part.startsWith("."))),
  read: (rel, max = Infinity) => (Object.hasOwn(files, rel) && typeof files[rel] === "string" && files[rel].length <= max ? files[rel] : null),
});

// Every file under dir as rel -> bytes, skipping the store's half-written temp files.
export function readFolder(dir) {
  const out = new Map();
  const walk = (d, pre) => {
    let list;
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (e.name.startsWith(".oa-tmp-")) continue;
      const rel = pre ? `${pre}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), rel);
      else if (e.isFile()) out.set(rel, fs.readFileSync(path.join(d, e.name)));
    }
  };
  walk(dir, "");
  return out;
}

// About what a value takes in the database, where a short number is bigger than its digits.
export function jsonbSize(v) {
  if (v == null || typeof v === "boolean") return 4;
  if (typeof v === "string") return 4 + Buffer.byteLength(v);
  if (typeof v === "number") return 12 + Math.ceil(String(v).length / 2);
  return (Array.isArray(v) ? v : Object.entries(v)).reduce((n, x) => n + (Array.isArray(v) ? jsonbSize(x) : 4 + Buffer.byteLength(x[0]) + jsonbSize(x[1])), 8);
}

// How a render lies in its row and the bucket (pack, below), for site/scripts/import-lib.mjs, which writes rows of its own.
export const ROW = { history: HISTORY, historyMax: HISTORY_IN_ROW, storable: STORABLE, max: 20 * 1024 * 1024, fileMax: 50 * 1024 * 1024 };

// Every file under dir as rel -> its hash. memo (rel -> {stamp, hash, size}) is what was read before: a file whose size
// and times are the same is not read again, so a request on a design with hundreds of pictures reads only what changed.
export function hashFolder(dir, memo = new Map()) {
  const out = new Map();
  const walk = (d, pre) => {
    let list;
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (e.name.startsWith(".oa-tmp-")) continue;
      const rel = pre ? `${pre}/${e.name}` : e.name, f = path.join(d, e.name);
      if (e.isDirectory()) { walk(f, rel); continue; }
      if (!e.isFile()) continue;
      const st = fs.statSync(f, { bigint: true }), stamp = `${st.size} ${st.mtimeNs} ${st.ctimeNs} ${st.ino}`;
      let m = memo.get(rel);
      if (m?.stamp !== stamp) memo.set(rel, (m = { stamp, hash: sha(fs.readFileSync(f)), size: Number(st.size) }));
      out.set(rel, m.hash);
    }
  };
  walk(dir, "");
  for (const rel of memo.keys()) if (!out.has(rel)) memo.delete(rel);
  return out;
}

// ---------- Node's req and res, for a web Request, so lib/http.mjs can answer it

function nodeRequest(method, url, headers, body) {
  const req = Readable.from(body && body.length ? [body] : []);
  req.method = method;
  req.url = url;
  req.headers = headers;
  req.socket = { remoteAddress: "127.0.0.1", setTimeout() {} };
  return req;
}

class CapturedResponse extends Writable {
  constructor() {
    super();
    this.statusCode = 200;
    this.headers = {};
    this.chunks = [];
    this.headersSent = false;
    this.done = new Promise((resolve) => { this.on("finish", resolve); this.on("close", resolve); });
  }
  setHeader(k, v) { this.headers[k.toLowerCase()] = v; }
  getHeader(k) { return this.headers[k.toLowerCase()]; }
  removeHeader(k) { delete this.headers[k.toLowerCase()]; }
  writeHead(status, a, b) {
    this.statusCode = status;
    const h = typeof a === "object" && a ? a : b;
    if (h) for (const [k, v] of Object.entries(h)) if (v != null) this.headers[k.toLowerCase()] = v;
    this.headersSent = true;
    return this;
  }
  _write(chunk, enc, cb) { this.headersSent = true; this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, enc)); cb(); }
  body() { return Buffer.concat(this.chunks); }
}

// Each app's secret: the app answers nothing without it, on its port or here (lib/gate.mjs). Only this file and the
// proxy the app's own export browser goes through (lib/egress.mjs) have it.
const SECRET_HEADER = "x-openrender-secret";
const secrets = new WeakMap();
const newSecret = () => crypto.randomBytes(32).toString("base64url");

const HEAD = Symbol("a render's head, read for this request already");

// ahead: a sheet's address read beside the render's turn (forRender). On the request itself, where no caller can write it.
async function runApp(app, method, url, headers, body, ahead = null) {
  const req = nodeRequest(method, url, { ...headers, [SECRET_HEADER]: secrets.get(app) }, body);
  req.ahead = ahead;
  const res = new CapturedResponse();
  app.server.emit("request", req, res);
  await res.done;
  return { status: res.statusCode, headers: res.headers, body: res.body() };
}

const jsonOut = (status, obj, extra = {}) => ({ status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra }, body: Buffer.from(JSON.stringify(obj)) });

// ---------- for good

// A trashed render on its way out carries this date: it can't be restored and isn't listed any more, and it stays in
// the table until its files are out of the bucket, so a failure there is tried again instead of losing their names.
const GOING = "1971-01-01T00:00:00Z", GOING_AT = "1970-01-01T00:00:00Z";

// Every file under a folder of the bucket, however deep. Folders come back from list() without an id, and the
// storage server may hand their names back in lower case.
export async function filesUnder(storage, prefix) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await storage.list(prefix, { limit: 1000, offset });
    if (error) throw error;
    for (const e of data) {
      const p = `${prefix}/${e.name}`;
      if (e.id) out.push(p);
      else out.push(...(await filesUnder(storage, p)));
    }
    if (data.length < 1000) break;
  }
  return out;
}

// Where a render's files are in the bucket, from its row's content.blobs.
export const blobPaths = blobPlaces;

// One person's part of the bucket: whatever client asks (the service key's is held back by nothing), a name outside
// <owner>/ goes nowhere. download and upload put the name into an address, so there it must also be one no address
// reads as another; list and remove send it as it is.
export function ownBucket(supabase, owner) {
  const bucket = supabase.storage.from(BUCKET), no = { data: null, error: { message: "Invalid key" } };
  const mine = (name) => typeof name === "string" && !!owner && (name === owner || name.startsWith(`${owner}/`));
  const plain = (name) => mine(name) && !!safePath(name) && STORABLE.test(name);
  return {
    list: async (name, o) => (mine(name) ? bucket.list(name, o) : no),
    download: async (name) => (plain(name) ? bucket.download(name) : no),
    upload: async (name, data, o) => (plain(name) ? bucket.upload(name, data, o) : no),
    remove: async (names) => (names.every(mine) ? bucket.remove(names) : no),
  };
}

// A board's picture in the bucket: <owner>/.thumbs/<name>, the name a hash of what it shows. Which render it was taken of
// is a mark in that render's own folder, <owner>/<render>/.thumbs/<name> (settle), so it goes when the render goes for good.
const THUMB_NAME = /^[0-9a-f]{16}-\d{1,5}x\d{1,5}\.jpg$/;
// The pictures of a render, from its marks; not one that is the cover of another of theirs now (a copy looks the same). A
// picture another one shows on its boards is taken again there when it's looked at.
async function picturesOnly(supabase, ownerId, id, files) {
  const at = `${ownerId}/${id}/.thumbs/`, names = files.filter((f) => f.startsWith(at)).map((f) => f.slice(at.length)).filter((n) => THUMB_NAME.test(n));
  if (!names.length) return [];
  const { data, error } = await supabase.from("renders").select("id, cover:card->thumbnail->>url").eq("owner_id", ownerId).neq("id", id);
  if (error) return [];
  const covers = new Set(data.map((r) => r.cover));
  return names.filter((n) => !covers.has(`/thumbs/${n}`)).map((n) => `${ownerId}/.thumbs/${n}`);
}

// A render, its files and then its row. false: it isn't there (or, trashedOnly, not in the trash; before: not trashed
// before that time, so one restored a moment ago, or restored and deleted again, stays). Once the row is marked going it
// is out of the Trash for good, so a failure after that says so (gone: true): what's left is finished next time.
export async function purgeRow(supabase, ownerId, id, { trashedOnly = false, before = null } = {}) {
  let q = supabase.from("renders").update({ deleted_at: GOING_AT }).eq("id", id).eq("owner_id", ownerId);
  if (before) q = q.lt("deleted_at", before);
  else if (trashedOnly) q = q.not("deleted_at", "is", null);
  const { data, error } = await q.select("id, blobs:content->blobs");
  if (error) throw new HostError(502, error.message);
  if (!data?.length) return false;
  const storage = ownBucket(supabase, ownerId);
  const under = await filesUnder(storage, `${ownerId}/${id}`);
  const all = new Set([...(await picturesOnly(supabase, ownerId, id, under)), ...blobPaths(ownerId, id, data[0].blobs), ...under]);
  const list = [...all];
  for (let i = 0; i < list.length; i += 500) {
    const { error: left } = await storage.remove(list.slice(i, i + 500));
    if (left) throw new HostError(502, `its files are still there: ${left.message}`, { gone: true });
  }
  const { error: stays } = await supabase.from("renders").delete().eq("id", id).eq("owner_id", ownerId).lt("deleted_at", GOING);
  if (stays) throw new HostError(502, stays.message, { gone: true });
  return true;
}

// Every render in the trash for more than TRASH_DAYS (one person's, or with ownerId null everyone's, for the daily
// job with the service key), for good; one that fails is logged and left for the next time. Answers their ids.
export async function purgeExpired(supabase, ownerId = null, { limit = 200, until = Infinity } = {}) {
  const before = new Date(Date.now() - TRASH_DAYS * 86400000).toISOString();
  let q = supabase.from("renders").select("id, owner_id").lt("deleted_at", before);
  if (ownerId) q = q.eq("owner_id", ownerId);
  const { data, error } = await q.order("deleted_at", { ascending: false }).limit(limit);
  if (error) throw new HostError(502, error.message);
  const gone = [];
  for (const r of data || []) {
    if (Date.now() > until) break;
    try { if (await purgeRow(supabase, r.owner_id, r.id, { before })) gone.push(r.id); } catch (e) { console.error("renders: purge", r.id, e.message); }
  }
  return gone;
}

// ---------- the host

// browser: {path, ready()} for a Chromium the person's app starts for PNG and PDF exports and board pictures (ready()
// resolves once it can run, e.g. unpacked), or null for none. With one, each person's app also listens on 127.0.0.1,
// so the browser can open their boards as it does on the laptop; it answers only that browser, which in turn reaches
// nothing on this machine or its network but that one app (lib/egress.mjs).
// hashedFiles: new binary files are stored under a name of their own (blobPath) instead of their path, so two instances
// saving one file at once can't mix their bytes. Reading such a row always works here, but a version of this code from
// before it can't, so it's switched on only once that version is no longer what a rollback would bring back. A big text
// file (a whiteboard, a sheet, a doc past 1 MB) always has a name of its own: two people's edits of it are both kept.
// offersExport: what /api/info tells the viewer when exports run somewhere else (another function); default: browser.
export function createHost({ repoRoot, tmpRoot = path.join(os.tmpdir(), "openrender-host"), browser = null, offersExport = !!browser, hashedFiles = false } = {}) {
  if (!repoRoot) throw new Error("createHost needs repoRoot: the OpenRender checkout with lib/ and viewer/");
  // A folder of this host's own: a process can hold more than one (pages and the API each get their copy of this file),
  // and two must not clear or write each other's. Folders whose process is gone go.
  try { keepTo({ own: [tmpRoot], read: [] }, () => {
    for (const name of fs.readdirSync(tmpRoot)) {
      const pid = /^(\d+)-[0-9a-f]{8}$/.exec(name)?.[1];
      if (!pid || Number(pid) === process.pid) continue;
      try { process.kill(Number(pid), 0); } catch (e) { if (e.code === "ESRCH") fs.rmSync(path.join(tmpRoot, name), { recursive: true, force: true }); }
    }
  }); } catch {}
  tmpRoot = path.join(tmpRoot, `${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
  // What a request may touch on this machine (lib/files.mjs): a person's own folder, exports and all, and to read,
  // OpenRender's own code. What runs outside a person's request: this host's folder.
  const read = [path.join(repoRoot, "viewer"), path.join(repoRoot, "lib"), path.join(repoRoot, "package.json")];
  keepAll({ own: [tmpRoot], read });
  const folderOf = (userId) => {
    const name = String(userId).replace(/[^A-Za-z0-9-]/g, "");
    if (!name) throw new HostError(401, "no such person");
    return path.join(tmpRoot, name);
  };
  const keeps = new Map();     // a person's id -> {own, read}
  const keepOf = (userId) => {
    if (!keeps.has(userId)) {
      const dir = userId == null ? path.join(tmpRoot, "_anon") : folderOf(userId);
      keeps.set(userId, { own: [dir], read, exports: path.join(dir, "exports") });
    }
    return keeps.get(userId);
  };
  const as = (user, fn) => keepTo(keepOf(user?.id ?? null), fn);
  let httpMod = null;
  const loadHttp = async () => (httpMod ||= await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(repoRoot, "lib", "http.mjs")).href));
  let searchMod = null;
  let storeMod = null;
  let commentsMod = null;
  const loadStore = async () => (storeMod ||= await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(repoRoot, "lib", "store.mjs")).href));
  const loadComments = async () => (commentsMod ||= await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(repoRoot, "lib", "comments.mjs")).href));
  const loadSearch = async () => (searchMod ||= await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(repoRoot, "lib", "search.mjs")).href));
  let zipMod = null;
  const loadZip = async () => (zipMod ||= await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(repoRoot, "lib", "zip.mjs")).href));
  let funcsMod = null;
  const loadFuncs = async () => (funcsMod ||= await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(repoRoot, "viewer", "sheet-funcs.js")).href));
  // The render a Word, Excel or PowerPoint file was sent from (its custom properties name it: lib/docx.mjs SOURCE_PROP,
  // lib/xlsx-back.mjs, lib/pptx.mjs DECK_PROP), or null. Only that one small part of the file is read.
  async function cameFrom(buf) {
    if (!buf || buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) return null;
    try {
      const f = (await loadZip()).openZip(buf).find((x) => x.name.replace(/^\//, "").toLowerCase() === "docprops/custom.xml");
      const m = f && /name="OpenRender (?:doc|sheet|deck)"[^>]*>\s*<(?:\w+:)?lpwstr>\s*([\w-]{4,64})/.exec(f.read().toString("utf8"));
      return m && ID_RE.test(m[1]) ? m[1] : null;
    } catch { return null; }
  }
  const defaults = openDefaults({ bucketOf: ownBucket, HostError }), titled = openPageHead({ repoRoot, picture: !!offersExport });
  const people = new Map();   // user id -> {app, dataDir, loaded: Map<id, {rev, snap: Map<rel, hash>}>}
  const chains = new Map();   // "<user>/<render>" -> the tail of the work queued for it

  const starting = new Map();   // user id -> the person's app being made
  // The person's own name and photo (user.name, user.avatar) when the request knows them: a session does; a file pass
  // or an agent token doesn't (name null), and leaves what an earlier request set. Comments, chat and versions written
  // from then on carry them.
  const knows = (user) => typeof user?.name === "string" && !!user.name.trim();
  async function personOf(user) {
    const p = await personApp(user);
    if (knows(user)) p.app.comments.setUser({ name: user.name, avatar: user.avatar ?? null });
    return p;
  }
  async function personApp(user) {
    const p = people.get(user.id);
    if (p) return p;
    if (!starting.has(user.id)) starting.set(user.id, (async () => {
      const dataDir = folderOf(user.id);
      fs.rmSync(dataDir, { recursive: true, force: true });   // a fresh instance starts from what Supabase holds
      fs.mkdirSync(path.join(dataDir, "artifacts"), { recursive: true });
      const { createApp } = await loadHttp();
      const secret = newSecret();
      const app = createApp({ root: repoRoot, dataDir, secret, uploads: UPLOADS, codeRenders: false, remembers: false, canvasesDir: path.join(dataDir, "no-canvases"), watch: false, browser: browser?.path || null, keep: keepOf(user.id), user: { name: (knows(user) && user.name) || user.email || "You", avatar: (knows(user) && user.avatar) || null } });
      secrets.set(app, secret);
      if (browser) await new Promise((resolve, reject) => { app.server.once("error", reject); app.server.listen(0, "127.0.0.1", resolve); });
      const made = { id: user.id, app, dataDir, loaded: new Map(), loading: new Set(), memos: new Map(), reports: new Map(), thumbsSeen: null, thumbsSent: new Set(), picturesDue: new Map(), signs: [], taken: new Set(), takenOf: new Map(), cardsSeen: new Set() };
      // What the app says to its own pages of an agent at work (lib/http.mjs readSign): kept for the route to send (signs)
      // A picture taken here (lib/thumbs.mjs): the render it is of, so its card can name it once it is in the bucket (settle).
      const tell = app.hub.emit;
      app.hub.emit = (evt) => {
        if (evt?.type === "agent" && SIGN_STATES.has(evt.state) && typeof evt.id === "string" && made.signs.length < 20) made.signs.push({ ...evt, at: Date.now() });
        if (evt?.type === "thumb" && typeof evt.id === "string" && ID_RE.test(evt.id) && made.taken.size < 200) {
          made.taken.add(evt.id);
          const name = String(evt.url || "").slice("/thumbs/".length);
          if (THUMB_NAME.test(name)) made.takenOf.set(name, (made.takenOf.get(name) || new Set()).add(evt.id));
        }
        return tell(evt);
      };
      people.set(user.id, made);
      return made;
    })().finally(() => starting.delete(user.id)));
    return starting.get(user.id);
  }

  // ---------- board pictures: taken by the browser in this instance, kept in the person's bucket folder
  // (<owner>/.thumbs/<name>, a name being a hash of what the picture shows), so another instance never takes one again.

  const thumbDir = (p) => path.join(p.dataDir, "cache", "thumbs");

  // The pictures the bucket holds, as empty files here: the app then hands out their addresses instead of taking them
  // again, and /thumbs/<name> fetches one the first time it's asked for.
  // All their names once, then the newest until one an earlier look had: after some months they are thousands, and an
  // open design has them looked at every minute.
  async function seedThumbs(supabase, user, p) {
    if (p.thumbsSeen && Date.now() - p.thumbsSeen < 60000) return;
    p.thumbsSeen = Date.now();
    fs.mkdirSync(thumbDir(p), { recursive: true });
    const had = p.thumbsListed, listed = new Set(had), limit = had ? 100 : 1000;
    for (let offset = 0; ; offset += limit) {
      const { data, error } = await ownBucket(supabase, user.id).list(`${user.id}/.thumbs`, { limit, offset, sortBy: { column: "created_at", order: "desc" } });
      if (error || !data) return;
      for (const e of data) {
        if (!THUMB_NAME.test(e.name)) continue;
        listed.add(e.name);
        p.thumbsSent.add(e.name);
        const f = path.join(thumbDir(p), e.name);
        if (!fs.existsSync(f)) fs.writeFileSync(f, "");
      }
      if (data.length < limit || (had && data.some((e) => had.has(e.name)))) break;
    }
    p.thumbsListed = listed;      // (only of a look that got to its end)
  }

  async function thumbFile(supabase, user, p, name) {
    if (!THUMB_NAME.test(name)) return;
    const f = path.join(thumbDir(p), name);
    let size = -1;
    try { size = fs.statSync(f).size; } catch {}
    if (size > 0) return;
    // Just taken in another instance: it lands in the bucket a moment after its address went out.
    let data = null;
    for (let i = 0; i < 4 && !data; i++) {
      if (i) await new Promise((r) => setTimeout(r, 800));
      const got = await ownBucket(supabase, user.id).download(`${user.id}/.thumbs/${name}`);
      if (!got.error) data = got.data;
    }
    // not there (gone with the render it was taken of): it is taken again when it's looked at
    if (!data) { if (size === 0) fs.rmSync(f, { force: true }); p.thumbsSent.delete(name); p.thumbsListed?.delete(name); return; }
    fs.mkdirSync(thumbDir(p), { recursive: true });
    fs.writeFileSync(f, Buffer.from(await data.arrayBuffer()));
  }

  // After a response: lets the pictures queued for it be taken (up to waitMs), then keeps the new ones in the bucket.
  async function settle(supabase, user, waitMs = 50000) {
    const p = people.get(user?.id);
    if (!p || !browser) return;
    const until = Date.now() + waitMs;
    // A page's missing pictures, answered as missing already: the pictures its boards show come here and the browser
    // starts, then they're queued (the first answer doesn't wait for either).
    for (const [k, d] of [...p.picturesDue]) {
      p.picturesDue.delete(k);
      try {
        await loadCopied(supabase, user, d.id, d.path, "/thumbs");
        await browser.ready();
        // Only the pictures the boards to take show come down for them (a big design has hundreds, 73 MB): which
        // boards, asked first without queueing any.
        const q = new URL(d.url, "http://localhost");
        q.searchParams.set("peek", "1");
        let files = [];
        try { files = JSON.parse((await forRender(supabase, user, d.id, "GET", q.pathname + q.search, d.headers, null)).body.toString()).missing || []; } catch {}
        const later = p.loaded.get(d.id)?.later || new Set();
        const pictures = picturesOf(files.map((f) => { try { return p.app.store.boardFile(d.id, f); } catch { return null; } }).filter(Boolean), later);
        await forRender(supabase, user, d.id, "GET", d.url, { ...d.headers, [PICTURES]: pictures }, null);
      } catch (e) { console.error("renders: pictures", e.message); }
    }
    // Each picture goes up as soon as it's taken: its address is already out.
    const send = async () => {
      let names = [];
      try { names = fs.readdirSync(thumbDir(p)).filter((n) => THUMB_NAME.test(n) && !p.thumbsSent.has(n)); } catch {}
      for (const name of names) {
        let buf;
        try { buf = fs.readFileSync(path.join(thumbDir(p), name)); } catch { continue; }
        if (!buf.length) continue;
        p.thumbsSent.add(name);
        const bucket = ownBucket(supabase, user.id), of = [...(p.takenOf.get(name) || [])];
        const [{ error }] = await Promise.all([
          bucket.upload(`${user.id}/.thumbs/${name}`, buf, { upsert: true, contentType: "image/jpeg" }),
          ...of.map((id) => bucket.upload(`${user.id}/${id}/.thumbs/${name}`, Buffer.from("1"), { upsert: true, contentType: "text/plain" })),      // its mark (picturesOnly)
        ]);
        p.takenOf.delete(name);
        if (error) { p.thumbsSent.delete(name); console.error("renders: thumb", error.message); }
      }
      // A picture sent before and taken again for another render: only its mark goes up; and the names it has stay few.
      for (const [name, ids] of p.takenOf) {
        if (!p.thumbsSent.has(name)) continue;
        p.takenOf.delete(name);
        const bucket = ownBucket(supabase, user.id);
        await Promise.all([...ids].map((id) => bucket.upload(`${user.id}/${id}/.thumbs/${name}`, Buffer.from("1"), { upsert: true, contentType: "text/plain" }))).catch((e) => console.error("renders: thumb mark", e.message));
      }
      while (p.takenOf.size > 200) p.takenOf.delete(p.takenOf.keys().next().value);
    };
    do {
      await send();
      if (p.app.thumbs.pending > 0) await new Promise((r) => setTimeout(r, 500));
    } while (p.app.thumbs.pending > 0 && Date.now() < until);
    await send();
    // The renders whose pictures were taken: a card shows its cover's picture from now on, not the live board.
    for (const id of [...p.taken]) {
      p.taken.delete(id);
      await pictureOnCard(supabase, user, p, id).catch((e) => console.error(`renders: picture on the card of ${id}`, e.message));
    }
  }

  // Requests that start the browser: they wait for it to be ready (a serverless Chromium unpacks on first use).
  const NEEDS_BROWSER = /^\/api\/artifacts\/[^/]+\/(export|thumbs|look|turn-into|doc\/export|sheet\/export|doc\/tabs\/[^/]+\/check)(\/|$)/;

  // One request at a time per render in this instance.
  function serial(key, fn) {
    const prev = chains.get(key) || Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => {});
    chains.set(key, tail);
    tail.then(() => { if (chains.get(key) === tail) chains.delete(key); });
    return run;
  }

  // Only ever the person's own row: a file pass comes with a client that row level security doesn't hold back.
  async function fetchRow(supabase, user, id) {
    const { data, error } = await supabase.from("renders").select(COLUMNS).eq("id", id).eq("owner_id", user.id).is("deleted_at", null).maybeSingle();
    if (error) throw new HostError(502, `could not read the render: ${error.message}`);
    return data;
  }

  // Just the rev: enough to know this instance's copy is current, without moving the whole content (a big design's
  // row is megabytes) on every request.
  // (one just read for the same page counts: firstAnswers)
  async function fetchHead(supabase, user, id, cols = "id, rev, kind, updated_at") {
    if (user[HEAD]?.id === id) return user[HEAD];
    const read = (c) => supabase.from("renders").select(c).eq("id", id).eq("owner_id", user.id).is("deleted_at", null).maybeSingle();
    const bare = cols.replace(/, \w+:card->[^,]+/g, "");
    let { data, error } = await read(cardsOff ? bare : cols);
    if (error && cols !== bare && noCards(error)) { cardsOff = true; ({ data, error } = await read(bare)); }
    if (error) throw new HostError(502, `could not read the render: ${error.message}`);
    return data;
  }

  // Binary files from the bucket into a render's folder, BLOB_PARALLEL at a time: a big design has hundreds, and one
  // by one takes minutes.
  // Answers the ones it couldn't get, [rel, info]: they're still the render's.
  // A file's bytes from the bucket, or null.
  async function fetchBlob(supabase, user, id, rel, info) {
    const bucket = ownBucket(supabase, user.id);
    // a connection that breaks off inside a file is thrown, not answered
    const get = async (name) => { if (!name) return null; try { const { data, error } = await bucket.download(name); return error || !data ? null : Buffer.from(await data.arrayBuffer()); } catch { return null; } };
    let buf = await get(blobPath(user.id, id, rel, info));
    if (!buf && info?.twin) { buf = await get(underPath(user.id, id, rel)); if (buf && sha(buf) !== info.hash) buf = null; }
    return buf;
  }
  async function download(supabase, user, id, dir, blobs) {
    const missing = [];
    let next = 0;
    const worker = async () => {
      while (next < blobs.length) {
        const [rel, info] = blobs[next++];
        const buf = await fetchBlob(supabase, user, id, rel, info);
        if (!buf) { missing.push([rel, info]); continue; }   // a picture shows as missing, the render still opens
        const f = path.join(dir, rel);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, buf);
      }
    };
    await Promise.all(Array.from({ length: Math.min(BLOB_PARALLEL, blobs.length) }, worker));
    return missing;
  }

  // The render's folder in this instance, current with its row. A version's binary files (.versions/) wait until a
  // request needs them (full): opening a design reads none of them, and a big one has hundreds.
  async function ensureLoaded(supabase, user, p, id, opts) {
    try { return await load(supabase, user, p, id, opts); } finally { const have = p.loaded.get(id); if (have) have.used = Date.now(); trim(); }
  }
  // light: a read that needs no pictures (lightRead): they wait in the bucket (later) until one is asked for, or a
  // request that isn't light comes.
  async function load(supabase, user, p, id, { full = true, light = false } = {}) {
    const head = await fetchHead(supabase, user, id);
    if (!head) { drop(p, id); return null; }
    const have = p.loaded.get(id);
    const dir = path.join(p.dataDir, "artifacts", id);
    if (have && have.rev === head.rev && fs.existsSync(dir)) {
      // A picture that didn't come down last time is asked for again, on a read at most every RETRY_MS; one that waits
      // for its turn (later) comes down for anything but a light read.
      const later = have.later || new Set();
      const again = [...(have.skipped || [])].filter(([rel]) => !SENT_WORD.test(rel) && (full || (later.has(rel) ? !light : Date.now() > have.retryAt && !ASIDE.test(rel))));
      if (again.length) {
        const skipped = new Map(have.skipped), left = new Set(later);
        for (const [rel] of again) { skipped.delete(rel); left.delete(rel); }
        const missing = await download(supabase, user, id, dir, again);
        for (const [rel, info] of missing) skipped.set(rel, info);
        p.loaded.set(id, { ...have, snap: snapshot(p, id), skipped, later: left, retryAt: Date.now() + RETRY_MS });
      }
      return head;
    }
    for (let tries = 0; ; tries++) {
      const t0 = Date.now(), had = fs.existsSync(dir) ? snapshot(p, id) : new Map();      // (what is here already isn't fetched)
      const row = await fetchRow(supabase, user, id);
      if (!row) { drop(p, id); return null; }
      const t1 = Date.now();
      const missing = await hydrate(supabase, user, p, row, { full, light });
      // Where a render's first load in an instance spends its time (a big design's took 4 s): said in the site's log.
      const b = Object.entries(row.content?.blobs || {}).filter(([rel, x]) => !SENT_WORD.test(rel) && (full || !(ASIDE.test(rel) || (light && waits(rel)))) && had.get(rel) !== x?.hash).map(([, x]) => x);
      console.log(`renders: loaded ${id} in ${Date.now() - t0} ms: row ${t1 - t0} ms (${row.content?.files ? Object.keys(row.content.files).length : 0} text files), files ${Date.now() - t1} ms (${b.length} from the bucket, ${Math.round(b.reduce((n, x) => n + (x?.size || 0), 0) / 1e5) / 10} MB)${full ? "" : light ? ", versions and pictures aside" : ", versions aside"}`);
      if (!missing) return row;
      // Perhaps a save elsewhere just took it away: its row names the new one.
      if (tries >= 2) { console.error(`renders: ${id} did not load`, missing); throw new HostError(503, "Part of this render didn't load just now. Nothing was changed; try again in a moment."); }
      await pause(400);
    }
  }

  // One picture that waited in the bucket (later), now that it is asked for. got: its bytes, fetched already while
  // the render's other requests had their turn (pictures come down side by side; only putting them in waits its turn).
  function fetchEarly(supabase, user, p, id, method, url) {
    const rel = lightRead(method, url) && fileOf(url), info = rel && p.loaded.get(id)?.later?.has(rel) && p.loaded.get(id).skipped.get(rel);
    return info ? { rel, info, buf: fetchBlob(supabase, user, id, rel, info) } : null;
  }
  async function fetchLater(supabase, user, p, id, rel, got = null) {
    const have = p.loaded.get(id);
    if (!have?.later?.has(rel)) return;
    const info = have.skipped.get(rel);
    let buf = got?.rel === rel && got.info.hash === info?.hash ? await got.buf : null;
    if (buf && info?.hash && sha(buf) !== info.hash) buf = null;
    buf ||= await fetchBlob(supabase, user, id, rel, info);
    if (!buf) return;   // it shows as missing; a request that isn't light asks for it again
    // (read again after the wait: another picture may have come in meanwhile, or the render been read again)
    const now = p.loaded.get(id);
    if (!now?.later?.has(rel) || now.skipped.get(rel)?.hash !== info?.hash) return;
    const f = path.join(p.dataDir, "artifacts", id, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, buf);
    const skipped = new Map(now.skipped), later = new Set(now.later);
    skipped.delete(rel); later.delete(rel);
    p.loaded.set(id, { ...now, snap: snapshot(p, id), skipped, later });
  }

  // Some of the pictures waiting in the bucket, side by side (BLOB_PARALLEL at once), each put in as it comes.
  async function fetchSome(supabase, user, p, id, rels) {
    const have = p.loaded.get(id), todo = rels.filter((rel) => have?.later?.has(rel));
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const rel = todo[next++], info = p.loaded.get(id)?.skipped.get(rel);
        if (info) await fetchLater(supabase, user, p, id, rel, { rel, info, buf: fetchBlob(supabase, user, id, rel, info) });
      }
    };
    await Promise.all(Array.from({ length: Math.min(BLOB_PARALLEL, todo.length) }, worker));
  }

  // Some of what a read leaves in the bucket (ASIDE), for a request that reads those.
  async function fetchAside(supabase, user, p, id, which) {
    const have = p.loaded.get(id), rels = [...(have?.skipped?.keys() || [])].filter((rel) => which.test(rel));
    if (!rels.length) return;
    p.loaded.set(id, { ...have, later: new Set([...(have.later || []), ...rels]) });
    await fetchSome(supabase, user, p, id, rels);
  }

  async function hydrate(supabase, user, p, row, { full = true, light = false } = {}) {
    p.loading.add(row.id);
    try { return await unpack(supabase, user, p, row, { full, light }); } finally { p.loading.delete(row.id); }
  }

  // Answers the name of a file the render can't do without that didn't come down: then nothing is loaded.
  async function unpack(supabase, user, p, row, { full, light = false }) {
    const dir = path.join(p.dataDir, "artifacts", row.id);
    p.loaded.delete(row.id);
    const content = row.content || {};
    // A row from before has a report in it, or a site of before put one there since: the later one counts.
    const said = reportHere(dir), stays = said && said >= saidAt(content.files?.["project/report/check.json"]), sent = (rel) => stays && REPORT.test(rel);
    if (said && !stays) { p.reports.delete(row.id); fs.rmSync(path.join(dir, "project/report"), { recursive: true, force: true }); }
    // Files from the bucket that are here already, byte for byte, stay: someone else's small edit brings none of them again.
    const here = fs.existsSync(dir) ? snapshot(p, row.id) : new Map();
    for (const [rel, h] of here) if (!content.blobs?.[rel]?.hash || content.blobs[rel].hash !== h) { fs.rmSync(path.join(dir, rel), { force: true }); here.delete(rel); }
    clearEmpty(dir);
    fs.mkdirSync(dir, { recursive: true });
    for (const [rel, text] of Object.entries(content.files || {})) {
      if (!safePath(rel) || typeof text !== "string") continue;
      const f = path.join(dir, rel);
      if (sent(rel)) continue;
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, text);
    }
    const skipped = new Map(), later = new Set();
    const now = [];
    for (const [rel, info] of Object.entries(content.blobs || {})) {
      if (!safePath(rel) || here.has(rel) || sent(rel)) continue;
      if ((!full && ASIDE.test(rel)) || SENT_WORD.test(rel)) skipped.set(rel, info);
      else if (!full && light && waits(rel)) { skipped.set(rel, info); later.add(rel); }
      else now.push([rel, info]);
    }
    for (const [rel, info] of await download(supabase, user, row.id, dir, now)) {
      if (isLive(rel)) return rel;
      skipped.set(rel, info);
    }
    let meta = {};
    try { meta = JSON.parse(content.files?.["artifact.json"] || "{}") || {}; } catch {}
    fs.writeFileSync(path.join(dir, "artifact.json"), JSON.stringify({ ...meta, ...META_FROM_ROW(row) }, null, 2) + "\n");
    p.loaded.set(row.id, { rev: row.rev, snap: snapshot(p, row.id), meta: metaKey(dir), skipped, later, blobs: content.blobs || {}, saves: Array.isArray(content.saves) ? content.saves : [], retryAt: Date.now() + RETRY_MS });
    return null;
  }

  // Folders nothing is in any more: a file may take such a name now.
  function clearEmpty(dir) {
    let left = 0;
    for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) if (!e.isDirectory() || clearEmpty(path.join(dir, e.name))) left++;
    if (!left) fs.rmSync(dir, { recursive: true, force: true });
    return left;
  }

  function snapshot(p, id) {
    if (!p.memos.has(id)) p.memos.set(id, new Map());
    const all = hashFolder(path.join(p.dataDir, "artifacts", id), p.memos.get(id));
    for (const rel of all.keys()) if (REPORT.test(rel)) all.delete(rel);
    return all;
  }

  // When the report in this folder was made, by its page's clock; 0: there is none.
  const saidAt = (text) => { try { return Date.parse(JSON.parse(text).at) || 1; } catch { return 0; } };
  const reportHere = (dir) => { try { return saidAt(fs.readFileSync(path.join(dir, "project/report/check.json"), "utf8")); } catch { return 0; } };
  // The report the page just sent this instance, for the others. (One that only says a check is on its way stays here.)
  async function keepReport(supabase, user, p, id, body) {
    try { if (JSON.parse(body?.toString() || "{}").check?.state === "checking") return; } catch { return; }
    const dir = path.join(p.dataDir, "artifacts", id), out = { kept: Date.now() };
    for (const k of ["check", "runs", "page"]) try { out[k] = JSON.parse(fs.readFileSync(path.join(dir, `project/report/${k}.json`), "utf8")); } catch {}
    if (!out.check) return;
    p.reports.set(id, out.kept);
    const { error } = await ownBucket(supabase, user.id).upload(`${user.id}/${id}/${REPORT_KEPT}`, Buffer.from(JSON.stringify(out)), { upsert: true, contentType: "application/json" }).then((r) => r, (e) => ({ error: e }));
    if (error) console.error(`renders: what the page of ${id} found stayed here`, error.message);
  }
  // Before an agent reads it: the one another instance was sent later than what is here.
  async function takeReport(supabase, user, p, id) {
    let got = null;
    try { const { data } = await ownBucket(supabase, user.id).download(`${user.id}/${id}/${REPORT_KEPT}`); got = data && JSON.parse(Buffer.from(await data.arrayBuffer()).toString("utf8")); } catch {}
    // (one that came with the row, from a site of before, has no time but its page's)
    const at = path.join(p.dataDir, "artifacts", id), dir = path.join(at, "project/report"), known = p.reports.get(id);
    if (!got?.check || !(known ? got.kept > known : (Date.parse(got.check.at) || 1) > reportHere(at))) return;
    fs.mkdirSync(dir, { recursive: true });
    for (const k of ["check", "runs", "page"]) { const f = path.join(dir, `${k}.json`); if (got[k]) fs.writeFileSync(f, JSON.stringify(got[k])); else fs.rmSync(f, { force: true }); }
    p.reports.set(id, got.kept);
  }

  // The folder as a row's content; binary and big files uploaded to the bucket, and old versions once there is much of
  // them: a row has a size it can't grow past, and it all moves with every save.
  async function pack(supabase, user, p, id, prevSnap, prevBlobs = {}) {
    const dir = path.join(p.dataDir, "artifacts", id);
    const files = {}, blobs = {}, snap = snapshot(p, id);
    const keys = new Map(Object.values(prevBlobs).filter((b) => b?.key && b.hash).map((b) => [b.hash, b.key]));   // the same bytes again: the same file
    const up = [], history = [], made = [];     // made: new names in the bucket, nobody's until the row has them
    let aside = 0;
    const store = (rel, buf, h) => {
      const info = (blobs[rel] = { size: buf.length, hash: h });
      if (hashedFiles || !STORABLE.test(rel) || (WRITTEN.test(rel) && !rel.startsWith(".kept/"))) {
        if (keys.has(h)) { info.key = keys.get(h); return; }
        keys.set(h, (info.key = `.blobs/${h}-${crypto.randomBytes(4).toString("hex")}`));
        made.push(blobPath(user.id, id, rel, info));
      }
      up.push([blobPath(user.id, id, rel, info), buf, rel]);
    };
    for (const [rel, seen] of snap) {
      if (!safePath(rel) && rel.startsWith(".kept/")) continue;      // a copy of a deleted file, its name longer than the file's
      if (!safePath(rel)) throw new HostError(400, `Nothing was saved: the name ${rel.slice(0, 80)}${rel.length > 80 ? "…" : ""} is too long or has characters a file's name can't have here`);
      if (prevSnap?.get(rel) === seen && prevBlobs[rel]) { blobs[rel] = { ...prevBlobs[rel], hash: seen }; continue; }
      const buf = fs.readFileSync(path.join(dir, rel)), h = sha(buf);
      snap.set(rel, h);
      if (!isText(buf) || rel.startsWith(".kept/")) { store(rel, buf, h); continue; }
      files[rel] = buf.toString("utf8");
      if (HISTORY.test(rel)) { aside += buf.length; history.push([rel, buf, h]); }
    }
    if (aside > HISTORY_IN_ROW) for (const [rel, buf, h] of history) { delete files[rel]; store(rel, buf, h); }
    let next = 0;
    const worker = async () => {
      while (next < up.length) {
        const [name, buf, rel] = up[next++];
        const { error } = await ownBucket(supabase, user.id).upload(name, buf, { upsert: true, contentType: "application/octet-stream" });
        if (error) { next = up.length; throw new HostError(502, `could not store ${rel}: ${error.message}`, itsOwn(error)); }
      }
    };
    // what is still on its way lands before it is taken away again
    const no = (await Promise.allSettled(Array.from({ length: Math.min(UPLOAD_PARALLEL, up.length) }, worker))).find((r) => r.status === "rejected");
    if (no) { await unpacked(supabase, user, made); throw no.reason; }
    let meta = {};
    try { meta = JSON.parse(files["artifact.json"] || "{}") || {}; } catch {}
    return { content: { files, blobs }, meta, snap, made };
  }
  // A save that didn't land: the files it brought are nobody's.
  async function unpacked(supabase, user, made) {
    if (!made.length) return;
    const { error } = await ownBucket(supabase, user.id).remove(made).then((r) => r, (e) => ({ error: e }));
    if (error) console.error("renders: new files stayed", error.message);
  }

  // A write that got no answer may have arrived all the same: said to have failed, the person does it again and has it
  // twice. The database's own refusals carry a code.
  // The last saves' marks are in the row (content.saves), so one is found there also when somebody saved after it.
  const SAVES = 20;
  const marked = (content, before = []) => { const mark = crypto.randomBytes(6).toString("hex"); content.saves = [...before, mark].slice(-SAVES); return mark; };
  // Answers the row's number then, or null: it isn't there.
  async function arrived(supabase, id, error, mark) {
    if (error.code) return null;
    // (The question may get lost like the save's answer: asked a few times before it counts as a no.)
    for (const ms of [300, 600, 1200]) {
      await pause(ms);
      const { data, error: lost } = await supabase.from("renders").select("rev, saves:content->saves").eq("id", id).maybeSingle().then((r) => r, (e) => ({ error: e }));
      if (!lost) return Array.isArray(data?.saves) && data.saves.includes(mark) ? data.rev : null;
    }
    return null;
  }
  const refused = (error, what) => (/renders_content_size/.test(error.message)
    ? new HostError(413, "This wasn't saved: the render is at 20 MB of text, the most the site can keep in one. Take something out of it, or go on in a copy with less in it.")
    : new HostError(502, `could not save ${what}: ${error.message}`, itsOwn(error)));
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  const changed = (a, b) => {
    if (!a || a.size !== b.size) return true;
    for (const [k, v] of b) if (a.get(k) !== v) return true;
    return false;
  };

  // artifact.json without what the row has columns for and no edit changes: the same before and after a pin.
  function metaKey(dir) {
    try {
      const { pinned, openedAt, ...rest } = JSON.parse(fs.readFileSync(path.join(dir, "artifact.json"), "utf8"));
      return JSON.stringify(rest);
    } catch { return null; }
  }
  // Only pinned or opened since it was loaded: columns of the row, so its content stays out of the save and the
  // database doesn't count it as an edit (updated_at).
  function onlyPinned(have, snap, dir) {
    if (!have.meta || have.snap.size !== snap.size) return false;
    for (const [rel, h] of snap) if (rel !== "artifact.json" && have.snap.get(rel) !== h) return false;
    return metaKey(dir) === have.meta;
  }

  // Writes what the request changed back to the row. false: the row moved on meanwhile (nothing written).
  async function flush(supabase, user, p, id) {
    const have = p.loaded.get(id);
    const dir = path.join(p.dataDir, "artifacts", id);
    if (!have || !fs.existsSync(dir)) return true;
    const now = snapshot(p, id);
    if (!changed(have.snap, now)) return true;
    // An edit still noted as being made (lib/batches.mjs: "doing"): it went wrong, and so did saying that. Only this copy
    // of the files tells whether it is in, so none of it is saved, and it is sent again.
    if (have.snap.get(BATCHES) !== now.get(BATCHES) && fs.readFileSync(path.join(dir, BATCHES), "utf8").includes('"doing":{')) throw new HostError(503, "This couldn't be saved just now. Nothing was changed; try again in a moment.");
    if (onlyPinned(have, now, dir)) {
      const m = JSON.parse(fs.readFileSync(path.join(dir, "artifact.json"), "utf8"));
      const { data, error } = await supabase.from("renders").update({ rev: have.rev + 1, pinned: !!m.pinned }).eq("id", id).eq("rev", have.rev).select("rev");
      if (error) throw new HostError(502, `could not save the render: ${error.message}`);
      if (!data?.length) return false;
      p.loaded.set(id, { ...have, rev: have.rev + 1, snap: now });
      return true;
    }
    const { content, meta, snap, made } = await pack(supabase, user, p, id, have.snap, have.blobs);
    // Files this instance never fetched (versions it had no need of, one that did not come down) are still the render's: they stay in the row and the bucket.
    const skipped = new Map();
    for (const [rel, info] of have.skipped || []) {
      if (rel in content.files || rel in content.blobs) continue;
      const list = SENT_WORD.test(rel) && rel.replace(/docx$/, "json");
      if (list && !(list in content.files || list in content.blobs || have.skipped.has(list))) continue;
      content.blobs[rel] = info;
      skipped.set(rel, info);
    }
    const mark = marked(content, have.saves), patch = { content, rev: have.rev + 1 };
    if (typeof meta.title === "string") patch.title = meta.title.slice(0, 300);
    if (typeof meta.pinned === "boolean") patch.pinned = meta.pinned;
    const { data, error } = await supabase.from("renders").update(patch).eq("id", id).eq("rev", have.rev).select("rev, deleted_at");
    const at = error ? await arrived(supabase, id, error, mark) : have.rev + 1;
    if (error && !at) { if (error.code) await unpacked(supabase, user, made); throw refused(error, "the render"); }
    if (!error && (!data?.length || goingFor(data[0]))) {
      await unpacked(supabase, user, made);
      await clearGone(supabase, user, id).catch((e) => console.error("renders: files of a deleted one stayed", e.message));
      return false;
    }
    // somebody saved on top of it already: what is here is old, and which files the row names is theirs to say
    if (at !== have.rev + 1) { drop(p, id); return true; }
    // Files the row no longer names leave the bucket.
    const kept = new Set(blobPlaces(user.id, id, content.blobs));
    const gone = blobPlaces(user.id, id, have.blobs).filter((f) => !kept.has(f));
    if (gone.length) {
      const { error: left } = await ownBucket(supabase, user.id).remove([...new Set(gone)]);
      if (left) console.error("renders: old files stayed", left.message);   // gone with the render (purge reads the folder)
    }
    p.loaded.set(id, { rev: have.rev + 1, snap, meta: metaKey(dir), skipped, later: new Set([...(have.later || [])].filter((rel) => skipped.has(rel))), blobs: content.blobs, saves: content.saves, retryAt: have.retryAt, used: Date.now() });
    await saveCard(supabase, p, id);
    return true;
  }

  // A save that lands while its render is deleted for good: what it just put in the bucket came after the files were
  // listed there (purgeRow), and nobody would look again.
  const goingFor = (row) => !!row.deleted_at && Date.parse(row.deleted_at) < Date.parse(GOING);
  async function clearGone(supabase, user, id) {
    const { data, error } = await supabase.from("renders").select("id, deleted_at").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data || goingFor(data)) await clearFiles(supabase, user, id);
  }
  async function clearFiles(supabase, user, id) {
    const bucket = ownBucket(supabase, user.id), left = await filesUnder(bucket, `${user.id}/${id}`);
    for (let i = 0; i < left.length; i += 500) {
      const { error } = await bucket.remove(left.slice(i, i + 500));
      if (error) throw new HostError(502, error.message);
    }
  }

  // The render a request made (create, duplicate, turn-into answer 201 with its id) becomes a row of its own. Only ever
  // that one: any other folder without a row loaded is another request's, still being written, and neither to store nor
  // to clear away.
  async function adoptNew(supabase, user, p, r) {
    if (r.status !== 201) return;
    let id = null;
    try { id = JSON.parse(r.body.toString()).id; } catch {}
    if (typeof id !== "string" || !ID_RE.test(id) || p.loaded.has(id) || p.loading.has(id)) return;
    const dir = path.join(p.dataDir, "artifacts", id);
    if (!fs.existsSync(path.join(dir, "artifact.json"))) return;
    try {
      const { content, meta, snap, made } = await pack(supabase, user, p, id, null);
      if (!KINDS.includes(meta.type)) { await unpacked(supabase, user, made); throw new HostError(400, `no such kind ${meta.type}`); }
      const mark = marked(content);
      const { data, error } = await supabase.from("renders")
        .insert({ id, kind: meta.type, title: String(meta.title || "").slice(0, 300), content, pinned: !!meta.pinned })
        .select("rev").single();
      if (error && !(await arrived(supabase, id, error, mark))) { if (error.code) await unpacked(supabase, user, made); throw refused(error, "the new render"); }
      p.loaded.set(id, { rev: data?.rev ?? 1, snap, meta: metaKey(dir), skipped: new Map(), blobs: content.blobs, saves: content.saves, retryAt: 0, used: Date.now() });
    } catch (e) { drop(p, id); throw e; }
    await saveCard(supabase, p, id);
  }

  // What an import made before it failed: its row, if it got one, and the files already in the bucket.
  async function unmake(supabase, user, p, id) {
    drop(p, id);
    if (!(await purgeRow(supabase, user.id, id))) await clearFiles(supabase, user, id);
  }

  // A doc's first line as it reads, without its Markdown ("**10:00 to 14:00**"): from its card, else the row's own line.
  const firstWords = (r) => (r.summary && r.card?.preview?.lines?.find((l) => l.t)?.t)
    || (r.summary || "").replace(/(?: ?\{(?:(?:align|spacing|indent|style)=[\w.]+ ?)+\})+\s*$/, "").replace(/\[([^\]]*)\](?:\([^)]*\)|\{[^}]*\})/g, "$1").replace(/\*\*|__|~~|==|`/g, "");

  // The renders list in the shape the viewer's /api/artifacts gives.
  // The live renders, newest first. Renders in the trash for more than TRASH_DAYS go for good on the way.
  async function list(supabase, user) {
    if (user) await purgeOld(supabase, user).catch((e) => console.error("renders: purge", e.message));
    const cols = "id, kind, title, summary, pinned, created_at, updated_at, opened_at";
    const read = (c) => supabase.from("renders").select(c).is("deleted_at", null).order("updated_at", { ascending: false });
    let { data, error } = await read(cardsOff ? cols : `${cols}, card`);
    if (error && !cardsOff && noCards(error)) { cardsOff = true; ({ data, error } = await read(cols)); }
    if (error) throw new HostError(502, error.message);
    if (user && !cardsOff) await fillCards(supabase, user, data.filter(staleCard));
    if (user && !cardsOff) await fillAsks(supabase, data.filter((r) => r.card && !staleCard(r) && (!(r.card.v >= 4) || typeof r.card.maker !== "string")));
    return data.map((r) => ({ id: r.id, type: r.kind, title: r.title, summary: firstWords(r), pinned: r.pinned, createdAt: r.created_at, updatedAt: r.updated_at, openedAt: r.opened_at, url: `/a/${encodeURIComponent(r.id)}`, card: r.card ?? null }));
  }

  // What tells Your renders, looking again while it is shown, that its list is another one: how many there are and when
  // the newest changed, without their cards (a list of 200 is some 50 KB; this, well under one).
  // Whether a design's .zip (openrender.json in it) is called what one of the person's renders is called.
  async function namedAlready(supabase, user, buf) {
    let title = null;
    try {
      if (buf.readUInt32LE(0) !== 0x04034b50) return false;
      const f = openZip(buf, UPLOADS.zip).find((x) => x.name === "openrender.json");
      if (!f || f.size > 64 * 1024) return false;
      title = JSON.parse(f.read().toString("utf8"))?.title;
    } catch { return false; }
    if (typeof title !== "string" || !title.trim()) return false;
    const { data, error } = await supabase.from("renders").select("id").eq("owner_id", user.id).is("deleted_at", null).eq("title", title.replace(/\s+/g, " ").trim().slice(0, 200)).limit(1);
    return !error && !!data?.length;
  }

  async function stamp(supabase, user) {
    const live = () => supabase.from("renders").select("id", { count: "exact", head: true }).eq("owner_id", user.id).is("deleted_at", null);
    const [n, last] = await Promise.all([live(), supabase.from("renders").select("updated_at").eq("owner_id", user.id).is("deleted_at", null).order("updated_at", { ascending: false }).limit(1)]);
    if (n.error || last.error) throw new HostError(502, (n.error || last.error).message);
    return { n: n.count ?? null, at: last.data?.[0]?.updated_at ?? null };
  }

  // ---------- search: the laptop's GET /api/search, over the rows. Row level security keeps it to the person's own.

  const kept = new Map();     // "<user>/<render>" -> {stamp, passages, size}: renders already read, oldest use first
  let keptSize = 0;
  const reading = new Map();  // the same key and stamp -> a read on its way, so two searches at once share it
  const unkeep = (key) => { const e = kept.get(key); if (e) { kept.delete(key); keptSize -= e.size; } };
  function keep(key, e) {
    unkeep(key);
    kept.set(key, e);
    keptSize += e.size;
    for (const old of kept.keys()) { if (keptSize <= SEARCH_KEPT || old === key) break; unkeep(old); }
  }

  // A query that stops when the page that asked has gone (other words typed): supabase-js hands the signal to fetch.
  const heeding = (query, signal) => (signal ? query.abortSignal(signal) : query);
  // What a database error becomes: the search the page dropped is said as stopped (and not logged as the site's own
  // failing), any other as the database's.
  const failed = (error, signal) => (signal?.aborted ? new HostError(499, "The search stopped: other words were asked for.") : new HostError(502, error.message));

  // A word as the database can look for it in a row's raw files: its longest run of letters and digits (the rest may
  // be written another way there: &amp;, \", **), so never a wildcard of the person's own. A letter typed with an
  // accent matches any one character, since the word may be there without it (a Korean or Japanese letter has none, and
  // stays). null: nothing to look for.
  function narrowing(word) {
    const run = (word.normalize("NFC").match(/[\p{L}\p{N}]+/gu) || []).sort((a, b) => b.length - a.length)[0];
    return run ? [...run].map((c) => (/[\u0300-\u036f]/.test(c.normalize("NFD")) ? "_" : c)).join("") : null;
  }

  // Your live renders that hold every word typed, in the title, the type's name or anywhere inside:
  // {q, total, results: [{id, type, title, updatedAt, openedAt, pinned, url, titleMarks, hits, more}]}, the best match
  // first, then the newest. Titles and types are matched here, from a short read of every row; the database narrows
  // down which rows can hold the other words, and only those are read.
  // What it can miss: a word typed without the accent it has inside a render (cafe for café; titles are fine), words a
  // raw file holds in pieces (half of one in bold), a formula's result that is text, files in the bucket, and, for
  // words that very many renders hold, renders past the newest SEARCH_ROWS: unread says how many those are.
  // A day in the words ("what did I do on tuesday", "yesterday", "last week"), as on the laptop (lib/search.mjs dayIn):
  // the renders made, changed or opened then, the last first, then any that has the words themselves ("Tuesday
  // stand-up"); with other words ("rye on tuesday"), those words in what was touched then, or anywhere when nothing then
  // has them (the day's word was just a word). offset: the person's clock (the browser's getTimezoneOffset), since this
  // server's days are UTC's. The days a render was opened (activity.days) are kept as UTC days, so an open within
  // those hours of midnight may count for the day next to it.
  // signal: the request's, so a search the page dropped (other words typed) stops between the database's answers.
  async function search(supabase, q, { types = null, limit = 50, user = null, offset = null, signal = null } = {}) {
    const { wordsOf, dayIn, namedSo } = await loadSearch();
    q = String(q ?? "").slice(0, 200).replace(/\s+/g, " ").trim();
    if (!wordsOf(q).length) return { q, total: 0, results: [] };
    const day = dayIn(q, Date.now(), offset ?? 0);
    if (!day) return searchWords(supabase, q, { types, limit, user, near: true, signal });
    const touchedRows = (cols) => {
      let query = supabase.from("renders").select(cols).is("deleted_at", null);
      if (types?.length) query = query.in("kind", types);
      return heeding(query.order("updated_at", { ascending: false }), signal);
    };
    let { data, error } = await touchedRows("id, kind, title, pinned, created_at, updated_at, opened_at, days:activity->days");
    // no activity column (migration 20261218150000 not run): the days opened aren't known, the rest is
    if (error && !signal?.aborted) ({ data, error } = await touchedRows("id, kind, title, pinned, created_at, updated_at, opened_at"));
    if (error) throw failed(error, signal);
    const on = (t) => { const x = Date.parse(t || ""); return x >= day.from && x < day.to; };
    const namedFirst = (list) => {
      const so = list.filter((x) => namedSo(x.title, q));
      return { ...(so.length ? { named: so.length } : {}), results: [...so.map((x) => ({ ...x, named: true })), ...list.filter((x) => !so.includes(x))].slice(0, Math.max(1, limit)) };
    };
    const touched = data.filter((r) => on(r.updated_at) || on(r.created_at) || on(r.opened_at) || day.keys.some((k) => r.days?.[k]));
    if (wordsOf(day.rest).length) {
      // One pass over the renders: the other words in that day's, and all the words as typed in the rest ("Monday
      // delivery plan" from weeks ago), after them. One that has all the words has the other words too, so that day's
      // need only those. Any named so comes first.
      const r = await searchWords(supabase, q, { types, limit, user, signal, then: { ids: new Set(touched.map((x) => x.id)), q: day.rest } });
      if (r.within) return { ...r, q, day: day.said, ...namedFirst(r.results) };
      return r.total ? r : { ...r, q, day: day.said };
    }
    const words = await searchWords(supabase, q, { types, limit, user, signal });
    const had = new Set(touched.map((r) => r.id)), marks = new Map(words.results.map((x) => [x.id, x]));
    const both = [
      ...touched.map((r) => ({ id: r.id, type: r.kind, title: r.title || "", updatedAt: r.updated_at, openedAt: r.opened_at ?? null, pinned: !!r.pinned, url: `/a/${encodeURIComponent(r.id)}`, titleMarks: [], hits: [], more: 0, ...(namedSo(r.title, q) ? marks.get(r.id) : null), day: day.said, then: true })),
      ...words.results.filter((x) => !had.has(x.id)),
    ];
    return { q, total: touched.length + words.results.filter((x) => !had.has(x.id)).length, ...(words.unread ? { unread: words.unread } : {}), ...(touched.length || !both.length ? { day: day.said } : {}), ...namedFirst(both) };
  }

  // then: {ids, q}: those renders (a day's) need only the words q, and come first, each marked then; within says how
  // many. near: when nothing has the words as typed, names a slip away ("sordough", "croisant", "loaves" for "loaf"),
  // each said as near, as on the laptop. signal: as for search.
  async function searchWords(supabase, q, { types = null, limit = 50, user = null, then = null, near = false, signal = null } = {}) {
    const { wordsOf, fold, passagesOf, commentPassages, searchPassages, nearName, colourPassage } = await loadSearch();
    const want = wordsOf(q), wantThen = then ? wordsOf(then.q) : null;
    if (!want.length) return { q, total: 0, results: [] };
    const isThen = (r) => !!then?.ids.has(r.id);
    const wantOf = (r) => (isThen(r) ? wantThen : want), qOf = (r) => (isThen(r) ? then.q : q);
    // A phrase is looked for by its longest word: a raw file may hold it in pieces. A word as typed first (with its
    // accents), so a day's other words, written without them, find it as well.
    const pattern = new Map();
    for (const [text, words] of [[q, want], ...(then ? [[then.q, wantThen]] : [])]) {
      const typed = text.split(" ");
      for (const w of words) if (!pattern.has(w)) pattern.set(w, narrowing(typed.find((t) => fold(t) === w) || w.split(" ").sort((a, b) => b.length - a.length)[0]));
    }
    const live = (cols) => {
      const query = supabase.from("renders").select(cols).is("deleted_at", null);
      return heeding(types?.length ? query.in("kind", types) : query, signal);
    };
    const heads = (more) => live(`id, rev, kind, title, pinned, updated_at, opened_at${more}`).order("updated_at", { ascending: false });
    let { data: rows, error } = await heads(cardsOff ? "" : ICON + COLOURS);
    if (error && !cardsOff && noCards(error) && !signal?.aborted) { cardsOff = true; ({ data: rows, error } = await heads("")); }
    if (error) throw failed(error, signal);

    // What each render must hold inside: the words that aren't in its title, its type or its colours (kept on its card at
    // its last save). A sheet shows its numbers as formats and formulas make them, so a number is never looked for in its
    // raw cells. A colour's name can be an ordinary word too ("peach", "rose"): one found by its colours is still read when
    // its text holds the word, for where that is; if not, its colours are what is shown.
    const as = (r) => ({ id: r.id, type: r.kind, title: r.title || "" });
    const shown = (r) => colourPassage(r.colours);
    const groups = new Map();
    for (const r of rows) {
      const words = wantOf(r);
      if (words.every((w) => ONE_LETTER.test(w))) continue;
      const inside = (known) => words.filter((w) => pattern.get(w) && !(r.kind === "sheet" && /\p{N}/u.test(w)) && !searchPassages(as(r), known, w)).map((w) => pattern.get(w));
      let need = inside(shown(r));
      if (!need.length && r.colours) need = inside([]);
      const key = need.join(" ");
      if (!groups.has(key)) groups.set(key, { need, ids: [] });
      groups.get(key).ids.push(r.id);
    }
    const may = new Set();       // renders to read
    await Promise.all([...groups.values()].sort((a, b) => b.ids.length - a.ids.length).map(async ({ need, ids }, i) => {
      if (need.length && i < 8) {
        let query = live("id");
        if (ids.length <= 100) query = query.in("id", ids);
        for (const p of need) query = query.ilike("content->>files", `%${p}%`);
        const { data, error } = await query;
        if (error) throw failed(error, signal);
        const held = new Set(data.map((r) => r.id));
        ids = ids.filter((id) => held.has(id));
      }
      for (const id of ids) may.add(id);
    }));

    const keyOf = (r) => `${user?.id || ""}/${r.id}`;
    const stampOf = (r) => `${r.rev} ${r.updated_at}`;
    const known = new Map();     // id -> its passages, for this search
    const due = [];
    for (const r of rows) {
      if (!may.has(r.id)) continue;
      const e = kept.get(keyOf(r));
      if (e?.stamp === stampOf(r)) { known.set(r.id, e.passages); keep(keyOf(r), e); }
      else due.push(r);
    }
    const until = Date.now() + SEARCH_MS;
    let done = 0;
    while (done < Math.min(due.length, SEARCH_ROWS) && Date.now() < until) {
      if (signal?.aborted) throw failed(null, signal);
      const batch = due.slice(done, Math.min(done + SEARCH_BATCH, SEARCH_ROWS));
      done += batch.length;
      const tag = (r) => `${keyOf(r)} ${stampOf(r)}`;
      const mine = batch.filter((r) => !user || !reading.has(tag(r)));
      const got = mine.length ? read(mine) : Promise.resolve(new Map());
      if (user) for (const r of mine) reading.set(tag(r), got);
      try {
        const from = await Promise.all(batch.map((r) => (mine.includes(r) ? got : reading.get(tag(r)))));
        batch.forEach((r, i) => known.set(r.id, from[i].get(r.id) || []));
      } finally { if (user) for (const r of mine) reading.delete(tag(r)); }
    }
    async function read(some) {
      const { data, error } = await heeding(supabase.from("renders").select("id, files:content->files").is("deleted_at", null).in("id", some.map((r) => r.id)), signal);
      if (error) throw failed(error, signal);
      const out = new Map();
      for (const got of data) {
        const r = some.find((x) => x.id === got.id);
        let passages = [];
        try { passages = passagesOf(as(r), rowFiles(got.files || {})); } catch (e) { console.error(`renders: search ${r.id}`, e.message); }
        passages = passages.concat(commentPassages(got.files?.["comments.json"]));
        out.set(r.id, passages);
        if (user) keep(keyOf(r), { stamp: stampOf(r), passages, size: weigh(passages) });
        await new Promise((next) => setImmediate(next));   // other requests get a turn
      }
      return out;
    }

    const found = [];
    for (const r of rows) {
      const hit = searchPassages(as(r), known.get(r.id) || shown(r), qOf(r));
      if (hit) found.push({ r, hit, then: isThen(r) });
    }
    if (!found.length && near) for (const r of rows) if (nearName(r.title || "", want)) found.push({ r, hit: { rank: 0, near: true, titleMarks: [], hits: [], more: 0 }, then: false });
    found.sort((a, b) => b.then - a.then || b.hit.rank - a.hit.rank);          // rows are newest first, and sort keeps that
    return {
      q, total: found.length,
      ...(then ? { within: found.filter((x) => x.then).length } : {}),
      ...(due.length > done ? { unread: due.length - done } : {}),
      results: found.slice(0, Math.max(1, limit)).map(({ r, hit: { rank, ...hit }, then: t }) => ({
        ...as(r), ...(r.icon ? { icon: r.icon } : {}), updatedAt: r.updated_at, openedAt: r.opened_at ?? null, pinned: !!r.pinned, url: `/a/${encodeURIComponent(r.id)}`, ...hit, ...(t ? { then: true } : {}),
      })),
    };
  }

  // A copy's page names what it was made from. The app only knows the renders this instance holds, so the original is
  // looked up: its title and address as they are now, and no address once it's gone.
  async function withOriginal(supabase, r) {
    let a;
    try { a = JSON.parse(r.body.toString()); } catch { return r; }
    const from = a.basedOn?.id || a.origin?.duplicatedFrom;
    if (typeof from !== "string" || !ID_RE.test(from)) return r;
    const { data, error } = await supabase.from("renders").select("id, title").eq("id", from).is("deleted_at", null).maybeSingle();
    if (error || (!data && !a.basedOn)) return r;
    const basedOn = data ? { id: from, title: data.title || a.basedOn?.title || "", url: `/a/${encodeURIComponent(from)}` } : { ...a.basedOn, url: null };
    return jsonOut(200, { ...a, basedOn });
  }

  // A render's Related list (lib/http.mjs /related), from the rows: the app here holds only the renders it was asked
  // about. What it was made from (origin.duplicatedFrom in its artifact.json), what was made from it since, what its agent
  // session made the same day or so (session: the hosted MCP names one per conversation, x-openrender-made-in). Each look
  // reads artifact.json out of the person's other rows, so it is narrowed by when they were made and kept a minute.
  const relatedKept = new Map();     // "<user>/<render>" -> {at, out}
  const RELATED_MS = 60000, RELATED_MAX = 30, USED_MAX = 100;
  async function related(supabase, user, id, fresh = false) {
    const key = `${user.id}/${id}`, kept = relatedKept.get(key);
    if (kept && !fresh && Date.now() - kept.at < RELATED_MS) return kept.out;
    const { data: me, error } = await supabase.from("renders").select('id, kind, created_at, meta:content->files->>"artifact.json"').eq("id", id).eq("owner_id", user.id).is("deleted_at", null).maybeSingle();
    if (error) throw new HostError(502, error.message);
    if (!me) throw new HostError(404, `no artifact ${id}`);
    let a = {};
    try { a = JSON.parse(me.meta || "{}") || {}; } catch {}
    const more = cardsOff ? "" : ICON, card = (r) => ({ id: r.id, type: r.kind, title: r.title, ...(r.icon ? { icon: r.icon } : {}), url: `/a/${encodeURIComponent(r.id)}` });
    const holding = (k, v) => `%"${k}": "${v.replace(/[\\%_]/g, (c) => "\\" + c)}"%`;
    const rows = (k, v, from, to) => {
      let q = supabase.from("renders").select(`id, kind, title, created_at${more}`).eq("owner_id", user.id).is("deleted_at", null).neq("id", id).gte("created_at", from);
      if (to) q = q.lte("created_at", to);
      return q.ilike('content->files->>"artifact.json"', holding(k, v)).order("created_at", { ascending: true }).limit(RELATED_MAX);
    };
    const made = Date.parse(me.created_at) || Date.now(), DAY = 86400000, iso = (t) => new Date(t).toISOString();
    const fromId = typeof a.origin?.duplicatedFrom === "string" && ID_RE.test(a.origin.duplicatedFrom) ? a.origin.duplicatedFrom : null;
    const session = typeof a.session === "string" && /^[\w-]{4,64}$/.test(a.session) ? a.session : null;
    // on a design system: what uses it (a dashboard names it in its look)
    const using = (kinds, file) => supabase.from("renders").select(`id, kind, title, created_at${more}`).eq("owner_id", user.id).is("deleted_at", null).in("kind", kinds)
      .ilike(`content->files->>"${file}"`, `%"designSystem":%"${id.replace(/[\\%_]/g, (c) => "\\" + c)}"%`).order("created_at", { ascending: true }).limit(USED_MAX);
    const none = { data: [] }, system = me.kind === "design-system";
    const [src, kids, mates, users, dashes] = await Promise.all([
      fromId ? supabase.from("renders").select(`id, kind, title${more}`).eq("id", fromId).is("deleted_at", null).maybeSingle() : { data: null },
      rows("duplicatedFrom", id, me.created_at),
      session ? rows("session", session, iso(made - DAY), iso(made + DAY)) : none,
      system ? using(["design", "slides", "whiteboard", "doc"], "artifact.json") : none,
      system ? using(["data"], "project/dash/look.json") : none,
    ]);
    for (const r of [src, kids, mates, users, dashes]) if (r.error) throw new HostError(502, r.error.message);
    const from = !fromId ? null : src.data ? card(src.data) : a.origin.title ? { id: fromId, title: String(a.origin.title), type: null, url: null } : null;
    const out = { from, made: kids.data.map(card), together: mates.data.map((r) => ({ ...card(r), createdAt: r.created_at })), ...(system ? { used: [...users.data, ...dashes.data].sort((x, y) => String(x.created_at).localeCompare(String(y.created_at))).map(card) } : {}) };
    if (relatedKept.size > 500) relatedKept.delete(relatedKept.keys().next().value);
    relatedKept.set(key, { at: Date.now(), out });
    return out;
  }

  // What the person's agents made since then (lib/made.mjs), from the rows: those made after it whose artifact.json names
  // an agent session. Asked by an open page each time it reads again (every few seconds while it is shown), so it is
  // one narrow query. Times are the database's own (created_at), not this instance's clock: without since, now is when
  // the person's newest render was made; after, the newest one read.
  async function madeLately(supabase, user, since) {
    const t = Date.parse(since || "");
    if (!Number.isFinite(t)) {
      const { data, error } = await supabase.from("renders").select("created_at").eq("owner_id", user.id).order("created_at", { ascending: false }).limit(1);
      if (error) throw new HostError(502, error.message);
      return { now: data[0]?.created_at || new Date(0).toISOString(), made: [] };
    }
    // The time as the page was given it (Postgres keeps microseconds; a Date has milliseconds, and the render made at
    // "…22.916185" would be after "…22.916" and said again as new), else as a Date writes it.
    const at = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?(Z|[+-]\d\d:\d\d)$/.test(since) ? since : new Date(t).toISOString();
    const { data, error } = await supabase.from("renders").select('id, kind, title, created_at, meta:content->files->>"artifact.json"')
      .eq("owner_id", user.id).is("deleted_at", null).gt("created_at", at).ilike('content->files->>"artifact.json"', '%"session": "%')
      .order("created_at", { ascending: true }).limit(MADE_MAX);
    if (error) throw new HostError(502, error.message);
    const { made } = madeSince(new Date(0).toISOString(), data.map((r) => {
      let m = {};
      try { m = JSON.parse(r.meta || "{}") || {}; } catch {}
      return { id: r.id, type: r.kind, title: r.title, createdAt: r.created_at, ...(typeof m.session === "string" ? { session: m.session } : {}), ...(typeof m.agent === "string" ? { agent: m.agent } : {}), ...(typeof m.origin?.duplicatedFrom === "string" ? { origin: { duplicatedFrom: m.origin.duplicatedFrom } } : {}) };
    }));
    return { now: data.at(-1)?.created_at || at, made, ...(data.length === MADE_MAX ? { more: true } : {}) };
  }

  // The trash, last deleted first: what can still come back, and the day it goes for good.
  async function trashed(supabase, user) {
    if (user) await purgeOld(supabase, user).catch((e) => console.error("renders: purge", e.message));
    const { data, error } = await supabase.from("renders").select("id, kind, title, updated_at, deleted_at").gt("deleted_at", GOING).order("deleted_at", { ascending: false });
    if (error) throw new HostError(502, error.message);
    // editedAt: when it was last changed, so two of one name ("Kite day map") are told apart there, as their cards are
    return data.map((r) => ({ id: r.id, type: r.kind, title: r.title, editedAt: r.updated_at, deletedAt: r.deleted_at, goesAt: new Date(new Date(r.deleted_at).getTime() + TRASH_DAYS * 86400000).toISOString() }));
  }

  // Cards not worked out yet (renders made before cards, or brought in by the import): one at a time, within a few
  // seconds, so the list never waits long; the rest come on a later visit. A design's or a whiteboard's card is worked
  // out from its one file that holds the boards (cardFromIndex): a big design's row is megabytes, and reading it whole,
  // with all its pictures, for a card took the database past its time limit. One whose card couldn't be made is left
  // alone for CARD_AGAIN_MS, so it doesn't hold up and fail every visit.
  const cardFailed = new Map();       // "<user>/<render>" -> when to try again
  async function fillCards(supabase, user, rows) {
    const now = Date.now();
    for (const [k, at] of cardFailed) if (at < now) cardFailed.delete(k);
    rows = rows.filter((r) => !cardFailed.has(`${user.id}/${r.id}`));
    if (!rows.length) return;
    const until = now + CARD_BUDGET_MS;
    let p = null;
    for (const r of rows.slice(0, CARD_FILL)) {
      if (Date.now() > until) return;
      try {
        // Made again for a list, not for a save: whoever lists them (an agent too) didn't change them, so the card keeps the
        // name of the agent that last saved it, if one did, and gets no new one.
        let card = await savedBy.run(null, async () => {
          let c = INDEX_OF[r.kind] ? await cardFromIndex(supabase, user, r) : undefined;
          if (c === undefined) {
            p ||= await personOf(user);
            await seedThumbs(supabase, user, p);
            c = await serial(`${user.id}/${r.id}`, async () => ((await ensureLoaded(supabase, user, p, r.id, { full: false })) ? cardOf(p, r.id) : null));
          }
          return c;
        });
        if (!card) continue;
        if (r.card?.by && typeof r.card.by.name === "string") card = { ...card, by: r.card.by };
        r.card = card;
        const { error } = await supabase.from("renders").update({ card }).eq("id", r.id);
        if (error) throw new Error(error.message);
      } catch (e) {
        cardFailed.set(`${user.id}/${r.id}`, Date.now() + CARD_AGAIN_MS);
        console.error(`renders: card of ${r.id}`, e.message);
      }
    }
  }

  // A design's or a whiteboard's card from artifact.json and the file with its boards, read on their own out of the row
  // (the rest of a big design isn't moved): the preview lib/store.mjs draws, and the board chosen as its picture, as
  // lib/http.mjs gives them in the list. undefined: not one of these (an older design that names another index file),
  // and the app works it out.
  async function cardFromIndex(supabase, user, r) {
    const want = INDEX_OF[r.kind];
    const { data, error } = await supabase.from("renders").select(`id, meta:content->files->>"artifact.json", index:content->files->>"${want}", threads:content->files->>"comments.json"`).eq("id", r.id).eq("owner_id", user.id).is("deleted_at", null).maybeSingle();
    if (error) throw new HostError(502, `could not read the render: ${error.message}`);
    if (!data) return null;
    let meta = {}, index = {};
    try { meta = JSON.parse(data.meta || "{}") || {}; } catch {}
    if (r.kind === "design" && typeof meta.index === "string" && meta.index !== want) return undefined;
    try { index = JSON.parse(data.index || "{}") || {}; } catch {}
    const { computePreview, boardAsCanvas } = await loadStore();
    const card = { v: CARD_V, preview: r.kind === "design" ? computePreview(index) : computePreview(boardAsCanvas(index)), thumbnail: null };
    const file = r.kind === "design" && typeof meta.thumbnail === "string" ? meta.thumbnail : null, b = file && index.boards?.[file];
    if (b) card.thumbnail = { board: file, w: Math.round(b.w), h: Math.round(b.h), src: `/a/${encodeURIComponent(r.id)}/files/${("project/" + file).split("/").map(encodeURIComponent).join("/")}` };
    const asks = await asksOf(data.threads);
    if (asks) card.asks = asks;
    return fitCard(card);
  }
  // What an agent asks him and waits for his answer (lib/comments.mjs stateOf: asked): how many threads, and the newest
  // one, with the agent's name and its first words, so Your renders says so and goes straight to it. In the card, which
  // every save writes again (a comment is a save too), so his answer takes it off; nothing more is read for the list.
  async function asksOf(text) {
    let threads = [];
    try { threads = JSON.parse(text || "{}")?.threads; } catch {}
    if (!Array.isArray(threads) || !threads.length) return null;
    const { stateOf } = await loadComments();
    const asked = threads.filter((t) => t && typeof t.id === "string" && Array.isArray(t.messages) && t.messages.length && stateOf(t) === "asked");
    if (!asked.length) return null;
    const when = (t) => Date.parse(t.messages.at(-1)?.at || t.createdAt || "") || 0;
    const t = asked.reduce((a, b) => (when(b) > when(a) ? b : a));
    const last = t.messages.at(-1);
    return { n: asked.length, thread: t.id.slice(0, 64), by: String(last.author?.name || "Your agent").slice(0, 60), text: String(last.text || "").replace(/\s+/g, " ").trim().slice(0, 140) };
  }
  // A card from before it said what an agent asks (CARD_V 4), or who made it (maker): only the comments and artifact.json
  // of those rows are read, once, and put in,
  // a few at a time within CARD_BUDGET_MS (a row's comments may be megabytes); one that can't be read or written is left
  // alone for CARD_AGAIN_MS, as fillCards does, so it neither stops the others nor is read again on every look.
  async function fillAsks(supabase, rows) {
    const now = Date.now(), until = now + CARD_BUDGET_MS;
    for (const [k, at] of cardFailed) if (at < now) cardFailed.delete(k);
    rows = rows.filter((r) => !cardFailed.has(`asks/${r.id}`));
    for (let i = 0; i < rows.length && Date.now() < until; i += ASKS_AT_ONCE) {
      const some = rows.slice(i, i + ASKS_AT_ONCE);
      // (the comments, which may be large, only when one of these has to say what is asked)
      const cols = some.some((r) => !(r.card.v >= 4)) ? 'id, threads:content->files->>"comments.json", meta:content->files->>"artifact.json"' : 'id, meta:content->files->>"artifact.json"';
      const { data, error } = await supabase.from("renders").select(cols).in("id", some.map((r) => r.id));
      if (error) { console.error("renders: asks", error.message); for (const r of some) cardFailed.set(`asks/${r.id}`, Date.now() + CARD_AGAIN_MS); continue; }
      const of = new Map(data.map((d) => [d.id, d]));
      for (const r of some) {
        if (!of.has(r.id)) continue;
        const d = of.get(r.id);
        let card = { ...r.card, maker: makerIn(d.meta) };
        if (!(r.card.v >= 4)) {
          const asks = await asksOf(d.threads);
          const { asks: _, ...rest } = card;
          card = { ...rest, v: 4, ...(asks ? { asks } : {}) };   // what 4 brings, and only that: a later shape still works out the rest
        }
        const { error: e } = await supabase.from("renders").update({ card }).eq("id", r.id);
        if (e) { console.error("renders: asks", e.message); cardFailed.set(`asks/${r.id}`, Date.now() + CARD_AGAIN_MS); continue; }
        r.card = card;
      }
    }
  }
  // Who made a render, as its artifact.json says (lib/store.mjs madeBy: an agent's session, and its name if it gave one):
  // the agent's name, "Agent" for one without, "" for the person.
  function makerIn(meta) {
    let m = null;
    try { m = typeof meta === "string" ? JSON.parse(meta) : meta; } catch {}
    return typeof m?.agent === "string" && m.agent.trim() ? m.agent.trim().slice(0, 60) : typeof m?.session === "string" ? "Agent" : "";
  }
  // A very busy drawing: every other mark until it fits, rather than no picture.
  function fitCard(card) {
    while (card.preview && jsonbSize(card) > CARD_MAX) {
      const long = Object.entries(card.preview).filter(([, v]) => Array.isArray(v) && v.length > 1);
      if (!long.length) { card.preview = null; break; }
      card.preview = { ...card.preview, ...Object.fromEntries(long.map(([k, v]) => [k, v.filter((_, i) => i % 2 === 0)])) };
    }
    return card;
  }

  async function purgeOld(supabase, user) {
    for (const id of await purgeExpired(supabase, user.id)) forgetCopy(user.id, id);
  }

  // Into the trash: out of the list and not found at once, back with restore() for TRASH_DAYS.
  async function trash(supabase, user, id) {
    const { data, error } = await supabase.from("renders").update({ deleted_at: new Date().toISOString() }).eq("id", id).is("deleted_at", null).select("id");
    if (error) throw new HostError(502, error.message);
    if (!data?.length) throw new HostError(404, `no artifact ${id}`);
    forgetCopy(user.id, id);
  }
  // In its turn: a load still running would otherwise go on into the folder it was taken from, and count it as whole.
  const forgetCopy = (userId, id) => { const p = people.get(userId); if (p) serial(`${userId}/${id}`, async () => drop(p, id)); };

  async function restore(supabase, user, id) {
    const { data, error } = await supabase.from("renders").update({ deleted_at: null }).eq("id", id).gt("deleted_at", GOING).select("id");
    if (error) throw new HostError(502, error.message);
    if (!data?.length) throw new HostError(404, `no artifact ${id} in the trash`);
  }

  // For good: the row and its files.
  // before: only if it went in the Trash before then (the time the Trash page showed), so one put back in since stays.
  async function purge(supabase, user, id, { trashedOnly = false, before = null } = {}) {
    if (!(await purgeRow(supabase, user.id, id, { trashedOnly, before }))) throw new HostError(404, `no artifact ${id}`);
    forgetCopy(user.id, id);
  }

  // A new render of a kind, made by OpenRender's own store so its files are what the laptop would make.
  // designSystem: the one a design or a deck starts on, null for none; left out, the person's default.
  // madeIn: the agent conversation it is made in (x-openrender-made-in, for its Related list), when an agent makes it.
  // about: what it will show, in a line, by that agent: its page says it until something is there.
  async function create(supabase, user, { kind, title, about, designSystem, timeZone, madeIn = null, agent = null, from = null, mid = null } = {}) {
    const p = await personOf(user);
    const there = loadMade(supabase, user, p, mid);      // asked for again as no answer came: the one made then
    there.catch(() => {});
    if (designSystem === undefined && (kind === "design" || kind === "slides")) {
      designSystem = await defaults.get(supabase, user).then((d) => d.designSystem?.id ?? null, (e) => { console.error("renders: default", e.message); return null; });
    }
    if (designSystem) await loadAlso(supabase, user, p, designSystem);
    // What it is made from (a whiteboard a design comes out of) is read in, so the app names it; one that isn't the
    // person's, or is gone, makes it without.
    if (typeof from !== "string" || !ID_RE.test(from)) from = null;
    else await loadAlso(supabase, user, p, from).catch(() => { from = null; });
    await there;
    const r = await runApp(p.app, "POST", "/api/artifacts", { "content-type": "application/json", host: "localhost", ...(typeof madeIn === "string" ? { "x-openrender-made-in": madeIn } : {}), ...(typeof agent === "string" ? { "x-openrender-agent": agent } : {}) }, Buffer.from(JSON.stringify({ type: kind, ...(title ? { title } : {}), ...(typeof about === "string" ? { about } : {}), ...(designSystem === undefined ? {} : { designSystem }), ...(typeof timeZone === "string" && timeZone ? { timeZone } : {}), ...(from ? { from } : {}), ...(typeof mid === "string" ? { mid } : {}) })));
    if (r.status !== 201) throw new HostError(r.status, JSON.parse(r.body.toString() || "{}").error || "Couldn't make it just now. Try again.");
    await adoptNew(supabase, user, p, r);
    return JSON.parse(r.body.toString());
  }

  let cardsOff = false;
  const ICON = ", icon:card->icon";      // a render's own icon, from its card (cardOf)
  const COLOURS = ", colours:card->>colours";      // the words for its colours, from its card (cardOf)
  const noCards = (error) => /card/.test(error.message) && /does not exist|schema cache/.test(error.message);
  const drop = (p, id) => {
    as(p, () => fs.rmSync(path.join(p.dataDir, "artifacts", id), { recursive: true, force: true }));   // trim drops other people's too
    p.loaded.delete(id);
    p.memos.delete(id);
    p.reports.delete(id);
  };

  // The temp folder has an end: past TMP_MAX, the renders used longest ago leave it (never one being worked on) and
  // come back from Supabase when they're asked for.
  function trim() {
    const all = [];
    let total = 0;
    for (const [userId, p] of people) for (const [id, have] of p.loaded) {
      let bytes = 0;
      for (const m of p.memos.get(id)?.values() || []) bytes += m.size;
      total += bytes;
      all.push({ p, id, bytes, used: have.used || 0, busy: chains.has(`${userId}/${id}`) });
    }
    if (total <= TMP_MAX) return;
    for (const x of all.sort((a, b) => a.used - b.used)) {
      if (total <= TMP_MAX) return;
      if (x.busy || Date.now() - x.used < TMP_FRESH_MS) continue;
      drop(x.p, x.id);
      total -= x.bytes;
    }
  }

  // A render's card for Your renders: what the laptop's home shows for it (lib/store.mjs list: preview and thumbnail),
  // worked out by the person's own app from the folder this instance holds.
  // A card to work out again: none yet, or a design's or whiteboard's from before cards took their present shape (CARD_V:
  // pen strokes, the lines of words), so a drawing or a brainstorm made earlier stops looking blank. Each is redone once,
  // a few a visit.
  // A cover from before cards named its picture (5) is worked out once again too, so it shows the picture already taken.
  function staleCard(r) {
    if (r.card == null) return true;
    if (r.card.thumbnail && !r.card.thumbnail.url && !(r.card.v >= 5)) return true;
    return (r.kind === "whiteboard" || r.kind === "design") && !r.card.thumbnail && !(r.card.v >= 4);
  }

  // The cover's picture goes in the card once it is in the person's bucket folder, so any instance can send it to them;
  // its name is a hash of what it shows, so a board changed since has another name, and its card none until it is taken.
  async function cardOf(p, id) {
    const r = await runApp(p.app, "GET", "/api/artifacts", { host: "localhost" }, null);
    let a = null;
    try { a = JSON.parse(r.body.toString()).find((x) => x.id === id); } catch {}
    if (!a) return null;
    const card = { v: CARD_V, preview: a.preview ?? null, thumbnail: null };
    if (a.icon) card.icon = a.icon;      // its own icon, an emoji: Your renders, search and the page's tab read it here
    if (a.thumbnail && typeof a.thumbnail === "object") {
      const { url, urlDark, ...t } = a.thumbnail;
      const name = typeof url === "string" && url.startsWith("/thumbs/") ? url.slice("/thumbs/".length) : "";
      card.thumbnail = THUMB_NAME.test(name) && p.thumbsSent.has(name) ? { ...t, url } : t;
    }
    // The job it came from (an agent's session), and the agent whose request this save is: Your renders says "Claude"
    // on it, and can pick one job's renders together. Every save writes the card again, so a person's edit after the
    // agent's takes the name off. In the card, so no column is needed for it.
    if (typeof a.session === "string") card.job = a.session;
    card.maker = makerIn(a);
    // the colours it shows, in words, for search ("blue"): read from its files here, where they are, at each save
    try {
      const { coloursIn, folderFiles } = await loadSearch();
      const colours = coloursIn(a, folderFiles(path.join(p.dataDir, "artifacts", id)));
      if (colours) card.colours = colours;
    } catch (e) { console.error(`renders: colours ${id}`, e.message); }
    const by = savedBy.getStore();
    if (by) card.by = { name: by, at: new Date().toISOString() };
    let threads = null;
    try { threads = fs.readFileSync(path.join(p.dataDir, "artifacts", id, "comments.json"), "utf8"); } catch {}
    const asks = await asksOf(threads);
    if (asks) card.asks = asks;
    return fitCard(card);
  }

  // Saves a render's card; a database without the column (migration 20261218170000) just has no cards.
  async function saveCard(supabase, p, id) {
    if (cardsOff) return;
    try {
      await seedThumbs(supabase, { id: p.id }, p);   // the pictures the bucket holds: a cover not changed keeps its picture
      const card = await cardOf(p, id);
      if (!card) return;
      const { error } = await supabase.from("renders").update({ card }).eq("id", id);
      if (error && noCards(error)) cardsOff = true;
      else if (error) console.error("renders: card", error.message);
    } catch (e) { console.error("renders: card", e.message); }
  }

  // A picture just kept in the bucket, on the card of the render it is of, when it is of the render as its row has it now
  // (a save elsewhere since has a card of its own) and is the cover's. Only the card's picture changes.
  async function pictureOnCard(supabase, user, p, id) {
    const have = p.loaded.get(id);
    if (cardsOff || !have) return;
    const { data, error } = await supabase.from("renders").select("rev, card").eq("id", id).eq("owner_id", user.id).is("deleted_at", null).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data?.card || data.rev !== have.rev) return;
    const t = (await cardOf(p, id))?.thumbnail;
    if (!t?.url || data.card.thumbnail?.url === t.url) return;
    const card = { ...data.card, thumbnail: t };
    const { error: no } = await supabase.from("renders").update({ card }).eq("id", id).eq("owner_id", user.id).eq("rev", have.rev);
    if (no) throw new Error(no.message);
  }

  function asksAddress(p, id, method, url, body) {
    let b = {};
    try { if (method === "POST" && body?.length) b = JSON.parse(body.toString()); } catch {}
    let key = DASH_SOURCE.exec(url)[1];
    try { key = decodeURIComponent(key); } catch {}
    return p.app.dash.asksAddress(id, key, { source: b?.source, from: typeof b?.from === "string" ? b.from : null });
  }

  // Another of the person's renders, loaded (not saved back) because this request reads it: a design system that a
  // design or deck uses, or one it's being linked to.
  async function loadAlso(supabase, user, p, id) {
    if (typeof id !== "string" || !ID_RE.test(id)) return;
    await serial(`${user.id}/${id}`, () => ensureLoaded(supabase, user, p, id, { full: false }));
  }

  // The other renders a request about one reads: the design system it uses now, or one the body links it to, and the
  // sheets a dashboard's sources name (saved, in a draft, in the version asked about, or in the body).
  const NAMES = /"(designSystem|artifact)"\s*:\s*"([A-Za-z0-9][A-Za-z0-9._-]{0,63})"/g;
  function alsoFor(p, id, url, body) {
    const out = new Set(), dir = path.join(p.dataDir, "artifacts", id);
    const scan = (text, what) => { for (const m of text.matchAll(NAMES)) if (m[1] === what) out.add(m[2]); };
    const read = (rel) => { try { return fs.readFileSync(path.join(dir, rel), "utf8"); } catch { return ""; } };
    const sent = body?.length && body.length < 1024 * 1024 ? body.toString() : "";
    scan(read("artifact.json"), "designSystem");
    scan(read("project/dash/look.json"), "designSystem");
    scan(sent, "designSystem");
    // A dashboard made from a sheet says whether that sheet is still here, and is made again from it.
    const made = /\/dash(\/remake)?\/?(\?|$)/.test(url) && read("project/files/parts.js").startsWith("// The parts this page is drawn with.");
    if (made || /\/dash\/(source\/|start\/?(\?|$))/.test(url)) {
      for (const folder of ["project/datasets", "project/drafts"]) for (const [rel, buf] of readFolder(path.join(dir, folder))) if (rel.endsWith(".json")) scan(buf.toString("utf8"), "artifact");
      const from = new URL(url, "http://localhost").searchParams.get("from") || /"from"\s*:\s*"([\w-]{1,40})"/.exec(sent)?.[1];
      if (from && /^[\w-]{1,40}$/.test(from)) scan(read(`.dash-history/${from}.json`), "artifact");
      scan(sent, "artifact");
    }
    // A deck made from a doc sees what changed in the doc (lib/turn-into.mjs docChanges): the doc too.
    if (/\/deck\/doc\/?(\?|$)/.test(url)) { const doc = /"doc"\s*:\s*"([A-Za-z0-9][A-Za-z0-9._-]{0,63})"/.exec(read(".from-doc.json"))?.[1]; if (doc) out.add(doc); }
    out.delete(id);
    return [...out];
  }

  // Every open thread across the person's renders (/api/comments): the renders that have comments are loaded first,
  // and ones that went to the trash or were removed elsewhere leave this instance, so the list is all of them.
  async function loadForComments(supabase, user, p, id) {
    if (id) return loadAlso(supabase, user, p, id);
    const { data, error } = await supabase.from("renders")
      .select('id, rev, threads:content->files->>"comments.json"').is("deleted_at", null);
    if (error) throw new HostError(502, `could not read the renders: ${error.message}`);
    const live = new Set(data.map((r) => r.id));
    for (const have of [...p.loaded.keys()]) if (!live.has(have)) await serial(`${user.id}/${have}`, async () => drop(p, have));
    for (const r of data) {
      if (!r.threads || p.loaded.get(r.id)?.rev === r.rev) continue;
      await loadAlso(supabase, user, p, r.id);
    }
  }

  // Something asked for again because its answer never came (viewer/asked-once.js), an import or a Turn into: what was
  // made the first time, maybe by another instance, is loaded here, so the app finds it and makes no second one.
  async function loadMade(supabase, user, p, mid) {
    if (typeof mid !== "string" || !/^[\w-]{8,64}$/.test(mid)) return;
    const { data, error } = await supabase.from("renders").select("id").eq("owner_id", user.id).is("deleted_at", null)
      .gt("created_at", new Date(Date.now() - 86400000).toISOString()).ilike('content->files->>"artifact.json"', `%"made": "${mid.replace(/_/g, "\\_")}"%`).limit(5);
    if (error) throw new HostError(502, `could not read the renders: ${error.message}`);
    for (const r of data) await loadAlso(supabase, user, p, r.id);
  }

  // Files another one of the person's renders holds, found by their id (a hash, as in assets/<id>.png and /_blob/<id>): a
  // board or a picture copied from another design names them, and the app finds them in any render of this person's that
  // is here (lib/http.mjs). The render that holds each is loaded; only ever this person's. What is asked for while one
  // search runs goes into the next, all in one query, so a page with many broken pictures waits for two searches and not
  // for one after another; and a name nobody had a moment ago isn't searched again.
  // Only the search waits its turn: each name then waits for its own render, so a busy or broken one holds up or fails
  // no other's picture.
  const finding = new WeakMap();       // person -> {missed: id -> when, going: id -> its answer, asked: [id, answer] for the next search, next, last}
  function loadNamed(supabase, user, p, names) {
    if (!finding.has(p)) finding.set(p, { missed: new Map(), going: new Map(), asked: [], next: null, last: Promise.resolve() });
    const F = finding.get(p);
    return Promise.all(names.map((n) => {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(n) || Date.now() - (F.missed.get(n) || 0) < RETRY_MS) return null;
      if (F.going.has(n)) return F.going.get(n);
      const answer = new Promise((found, failed) => F.asked.push([n, found, failed])).finally(() => F.going.delete(n));
      F.going.set(n, answer);
      F.next ||= F.last = F.last.then(() => pause(20)).then(async () => {     // a page's pictures come within a moment of each other
        const all = F.asked;
        F.asked = []; F.next = null;
        for (let k = 0; k < all.length; k += NAMES_AT_ONCE) await searchNamed(supabase, user, p, F, all.slice(k, k + NAMES_AT_ONCE));
      });
      return answer;
    }));
  }
  // Which renders hold them, then each name's loaded until it is here. Pictures are in the bucket, named in blobs; a small
  // SVG is one of the row's text files.
  async function searchNamed(supabase, user, p, F, asked) {
    const held = new Map(asked.map(([n]) => [n, []]));
    try {
      const short = (n) => (HASH.test(n) ? n.slice(0, 16) : n.replace(/\./g, "\\."));       // enough of a hash, so the address stays short
      for (const where of ["blobs", "files"]) {
        for (let before = Infinity; ;) {
          const left = [...held].filter(([, ids]) => !ids.length).map(([n]) => n), max = where === "blobs" ? 200 : Math.min(30, 3 * left.length);
          if (!left.length || left.length >= before) break;
          before = left.length;
          // As the name of a file in the row, not just a word in a board that shows it.
          const named = `"(assets|project/blobs)/(${left.map(short).join("|")})[^"/\\\\]*":`;
          const { data, error } = await supabase.from("renders").select(where === "blobs" ? "id, blobs:content->blobs" : "id")
            .eq("owner_id", user.id).is("deleted_at", null).filter(`content->>${where}`, "match", named).order("updated_at", { ascending: false }).limit(max);
          if (error) throw new HostError(502, `could not read the renders: ${error.message}`);
          if (where === "files") { for (const n of left) held.get(n).push(...data.map((r) => r.id)); break; }   // in one of these
          // the render changed last that has it, or the next one when it doesn't come down from there
          for (const r of data) for (const rel of Object.keys(r.blobs || {})) if (/^(assets|project\/blobs)\/[^/]+$/.test(rel)) { const ids = held.get(path.basename(rel).replace(/\.[^.]+$/, "")); if (ids && ids.length < 3) ids.push(r.id); }
          if (data.length < max) break;
        }
      }
    } catch (e) { for (const [, , failed] of asked) failed(e); return; }
    const loads = new Map(), waiting = [];
    let free = 4;
    const load = (id) => {
      if (!loads.has(id)) loads.set(id, (async () => {
        if (!free) await new Promise((go) => waiting.push(go)); else free--;
        try { await loadAlso(supabase, user, p, id); } finally { const go = waiting.shift(); if (go) go(); else free++; }
      })());
      return loads.get(id);
    };
    const here = (n) => !!(HASH.test(n) ? p.app.store.sharedBlob(n) : p.app.store.findBlob(n));
    if (F.missed.size > 5000) F.missed.clear();
    for (const [n, found, failed] of asked) (async () => {
      let no = null;
      for (const id of held.get(n)) {
        try { await load(id); } catch (e) { no = e; continue; }
        if (here(n)) return;
      }
      if (no) throw no;
      F.missed.set(n, Date.now());
    })().then(found, failed);
  }

  // Before a request that shows pictures a design doesn't hold itself: one of them, or all, for an export or thumbnails,
  // which read them without asking here. Not in the design's own turn (serial): two designs with each other's pictures
  // would wait for each other for good.
  const ASSET = /^(?:\/v\/[A-Za-z0-9_-]{1,40})?\/files\/assets\/([0-9a-f]{32}\.[a-z0-9]{1,5})$/, SHOWS_ALL = /^\/(export|thumbs)\/?$/;
  async function loadCopied(supabase, user, id, pathname, rest) {
    const one = pathname.startsWith("/a/") && ASSET.exec(rest || "")?.[1];
    if (!one && !(pathname.startsWith("/api/") && SHOWS_ALL.test(rest || ""))) return;
    const p = await personOf(user), dir = path.join(p.dataDir, "artifacts", id);
    const here = (file) => fs.existsSync(path.join(dir, "assets", file)) || !!p.app.store.sharedBlob(file.split(".")[0]);
    // A picture of its own that waits in the bucket (later) isn't one copied from elsewhere: it comes down in its turn.
    const later = p.loaded.get(id)?.later, waits = new Set([...(later || [])].map((rel) => /^assets\/([0-9a-f]{32})\./.exec(rel)?.[1]).filter(Boolean));
    if (one && (here(one) || (!/^\/v\//.test(rest) && later?.has(`assets/${one}`)))) return;
    // for one picture the design only has to be here, so many asked for at once don't each read it again
    const known = () => one && p.loaded.has(id);
    // (light: only to read the names of the pictures it shows; its own pictures come in its turn, those of the boards
    // to take for small pictures only, an export's all)
    if (!known() && ID_RE.test(id)) await serial(`${user.id}/${id}`, async () => { if (!known()) await ensureLoaded(supabase, user, p, id, { full: false, light: true }); });
    if (!p.loaded.has(id)) return;             // not this person's, or gone: the answer is a 404
    if (one) { if (!here(one)) await loadNamed(supabase, user, p, [one.split(".")[0]]); return; }
    const names = new Set(), at = p.app.store.sharedBlobs();
    for (const [rel, buf] of readFolder(path.join(dir, "project"))) {
      if (!/\.(html|json|css|js|svg)$/i.test(rel) || /(^|\/)\./.test(rel)) continue;
      for (const m of buf.toString("utf8").matchAll(/(?:\/_blob\/([0-9a-f]{32})|assets\/([0-9a-f]{32})\.[a-z0-9]{1,5})(?![\w-])/g)) names.add(m[1] || m[2]);
    }
    await loadNamed(supabase, user, p, [...names].filter((n) => !at(n) && !waits.has(n)).slice(0, 1000));
  }

  // A render's own answer (GET /api/artifacts/<id>) with its time as the row has it, when that is later: a suggestion, a
  // comment or a file come back moves it there (any change to its files does) and not in the app's copy, whose
  // updatedAt only its edits move. The hosted page reads the render again every few seconds and takes it up when this
  // time moved (viewer/artifact.js), so an agent's suggestion shows within one read, not after a reload.
  function rowTime(r, method, url, row) {
    if (method !== "GET" || r.status !== 200 || !row?.updated_at || !/^\/api\/artifacts\/[^/?]+(\?|$)/.test(url)) return r;
    try {
      const j = JSON.parse(r.body.toString());
      if (!j || typeof j !== "object" || Date.parse(row.updated_at) <= Date.parse(j.updatedAt || 0)) return r;
      const body = Buffer.from(JSON.stringify({ ...j, updatedAt: new Date(Date.parse(row.updated_at)).toISOString() }));
      const headers = { ...r.headers, "content-length": body.length };
      delete headers.etag;
      return { ...r, headers, body };
    } catch { return r; }
  }

  // GET /api/events. No live stream across serverless instances: it says hello and closes, and the page's browser asks
  // again after `retry`. of: the render the page shows. Then the hello says which revision that is at and which other
  // renders of the person's changed last, so a page with nothing new to read asks for nothing more (viewer/known.js).
  // The browser sends the last id back by itself: since when all of it has been the same. next: retry, which the browser
  // keeps to itself, for the page to notice a visit that got no answer (viewer/ui.js onEvents).
  async function hello(supabase, user, id, last) {
    const say = (retry, data = {}, mark = "") => ({ status: 200, headers: { "content-type": "text/event-stream", "cache-control": "no-store" }, body: Buffer.from(`retry: ${retry}\n${mark ? `id: ${mark}\n` : ""}event: hello\ndata: ${JSON.stringify({ ...data, next: retry })}\n\n`) });
    if (!id || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return say(RECONNECT_MS);
    const mine = (cols) => supabase.from("renders").select(cols).eq("owner_id", user.id).is("deleted_at", null);
    const [here, there] = await Promise.all([mine("rev").eq("id", id).maybeSingle(), mine("id, updated_at").neq("id", id).order("updated_at", { ascending: false }).limit(5)]);
    if (here.error || there.error) return say(RECONNECT_MS);      // not told, the page reads everything
    const data = { rev: here.data?.rev ?? null, others: Object.fromEntries(there.data.map((r) => [r.id, r.updated_at])) };
    const now = Date.now(), same = sha(JSON.stringify(data)).slice(0, 16), was = /^([0-9a-f]{16})-(\d{1,15})$/.exec(last || "");
    const since = was && was[1] === same && Number(was[2]) <= now ? Number(was[2]) : now;
    return say(QUIET.find(([ms]) => now - since >= ms)?.[1] ?? RECONNECT_MS, data, `${same}-${since}`);
  }

  // A request about one render: load, answer, save; again on the newest row when someone else saved in between, a few
  // times: an agent sends its writes side by side, and each may reach an instance of its own. The answer says which
  // revision it was made on and which it left (x-openrender-rev), so a page knows its own saves from others'.
  async function forRender(supabase, user, id, method, url, headers, body) {
    const p = await personOf(user);
    if (method === "GET" && HERE_RE.test(url)) await hearPage(supabase, user, id, p);
    // What an address or a file says (POST sheet/pull, a page's Refresh or its timer): the address may take its 15 s and
    // nothing is written, so only loading the render takes its turn; the reading runs beside the turns, and the person's
    // edits of the sheet don't wait for the address. (Loaded within TMP_FRESH_MS, it isn't trimmed meanwhile.)
    if (method === "POST" && SHEET_PULL.test(url)) {
      const row = await serial(`${user.id}/${id}`, () => ensureLoaded(supabase, user, p, id, { full: false, light: false }));
      if (!row) throw new HostError(404, `no artifact ${id}`, { gone: true });
      return later(await runApp(p.app, method, url, headers, body, "turn"));
    }
    // What a dashboard reads from an address (dash/source/<dataset>), all of its page's at once: the render's turn is held
    // while the app reads what the dashboard says, and let go of once only the address is waited for. (One loaded here whose
    // source is a sheet or a file goes on below, without another look at the row.)
    if (DASH_SOURCE.test(url) && (!p.loaded.has(id) || asksAddress(p, id, method, url, body))) {
      const reading = await serial(`${user.id}/${id}`, async () => {
        const row = await ensureLoaded(supabase, user, p, id, { full: !onlyReads(url, body) || READS_ASIDE.test(url), light: false });
        if (!row) throw new HostError(404, `no artifact ${id}`, { gone: true });
        if (!asksAddress(p, id, method, url, body)) return null;
        let begun; const asked = new Promise((go) => { begun = go; }), answer = runApp(p.app, method, url, headers, body, begun);
        await Promise.race([asked, answer]);
        return { answer };
      });
      if (reading) return later(await reading.answer);
    }
    // An agent's refresh of a range that fills from an address, or a new one: the same, and the write takes its turn with
    // what was read (also when it has to go again because somebody saved in between), which is let go of after it.
    let held;
    if (method === "POST" && SHEET_FILL.test(url)) {
      const row = await serial(`${user.id}/${id}`, () => ensureLoaded(supabase, user, p, id, { full: true, light: false }));
      if (!row) throw new HostError(404, `no artifact ${id}`, { gone: true });
      const r = later(await runApp(p.app, method, url, headers, body, "read"));
      try { held = JSON.parse(r.body.toString()).held; } catch {}
      if (held === undefined) return r;      // refused, or read a moment ago by the open page: said as it is
    }
    if (method === "POST" && /\/turn-into(\?|$)/.test(url)) {
      let mid = null;
      try { mid = JSON.parse(body?.toString() || "{}")?.mid; } catch {}
      await loadMade(supabase, user, p, mid);
    }
    // The renders this one reads are loaded before its turn, not in it: two that name each other would wait for each
    // other for good. One it turns out to name only then, or one that is
    // being read again when the turn comes, sends it back for that.
    const seen = new Map();       // a render it names -> whether it was there
    try {
      for (let k = 0; ; k++) {
        const r = await inTurn(supabase, user, p, id, method, url, headers, body, p.loaded.has(id) ? alsoFor(p, id, url, body) : [], seen, k < 4, held);
        if (r) return r;
      }
    } finally { if (held) p.app.sheets.letGo(held); }
  }
  // What he has selected and in view on the render's open page, for an agent (GET selected, viewing): another instance
  // may have been told, so the page is asked (ask-page.mjs) and its answer told to this one's app as the page would.
  // One question answers both, for a moment; no page, no Realtime or no answer in time: this instance's own, as before.
  // Asked only of a render this instance has loaded for its person (the agent read it just before: it is theirs and is
  // there), and one question at a time a person: a made-up id, or many, opens no socket.
  const heard = new Map(), asking = new Set();
  function hearPage(supabase, user, id, person) {
    const k = `${user.id}/${id}`, had = heard.get(k);
    if (had && Date.now() - had.at < 1500) return had.p;
    if (!person?.loaded?.has(id) || asking.has(user.id)) return null;
    const secret = signSecret(), url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!secret || !url || !key) return null;
    if (heard.size > 200) heard.clear();
    asking.add(user.id);
    const p = (async () => {
      const answers = await askPage({ url, key, topic: signTopic(secret, user.id, id) }).catch(() => null).finally(() => asking.delete(user.id));
      if (!answers) return;
      // (no page open: what one told this instance is over, as its page's pagehide may have told another)
      const { selected, viewing } = answers.length ? hereOf(answers) : { selected: { items: [] }, viewing: null }, h = { "content-type": "application/json" }, out = (o) => Buffer.from(JSON.stringify(o));
      try {
        if (selected) await forRender(supabase, user, id, "PUT", `/api/artifacts/${id}/selected`, h, out(selected));
        if (viewing) await forRender(supabase, user, id, "POST", `/api/artifacts/${id}/viewing`, h, out(viewing));
      } catch (e) { if (!(e instanceof HostError)) console.error("renders: what the page has", e.message); }
    })();
    heard.set(k, { at: Date.now(), p });
    return p;
  }
  // The app's own "the disk is full" or "busy": this instance's disk, not the request's doing.
  function later(r) {
    if (r.status !== 503 && r.status !== 507) return r;
    try { return jsonOut(r.status, { again: true, ...JSON.parse(r.body.toString()) }); } catch { return r; }
  }
  async function inTurn(supabase, user, p, id, method, url, headers, body, also, seen, goBack, ahead = null) {
    for (const x of also) { await loadAlso(supabase, user, p, x); seen.set(x, p.loaded.has(x)); }
    const early = fetchEarly(supabase, user, p, id, method, url);
    return serial(`${user.id}/${id}`, async () => {
      for (let attempt = 0; ; attempt++) {
        // Reads leave a version's files in the bucket; a write, or anything about versions, gets them all.
        // An export (a POST that only reads) doesn't need them either.
        const reads = onlyReads(url, body) || method === "GET" || method === "HEAD" || /\/export(\/measured)?(\?|$)/.test(url);
        // Without a browser here a page's pictures are only looked up, never taken: that needs no picture either.
        const pictures = headers?.[PICTURES];
        const full = !reads || READS_ASIDE.test(url), light = !full && (!!pictures || lightRead(method, url) || (!browser && method === "GET" && /^\/api\/artifacts\/[^/]+\/thumbs(\?|$)/.test(url)));
        const row = await ensureLoaded(supabase, user, p, id, { full, light });
        if (!row) throw new HostError(404, `no artifact ${id}`, { gone: true });
        if (light && fileOf(url)) await fetchLater(supabase, user, p, id, fileOf(url), early);
        if (light && pictures?.length) await fetchSome(supabase, user, p, id, pictures);
        if (READS_SENT.test(url)) await fetchAside(supabase, user, p, id, SENT);
        if (SENDS_WORD.test(url) || BACK_WORD.test(url)) await fetchAside(supabase, user, p, id, SENT_LIST);
        if (BACK_WORD.test(url)) await fetchAside(supabase, user, p, id, SENT_WORD);
        const reported = REPORTS.test(url);
        if (method === "GET" && (reported || (agentOf(headers) && /\/dash(\?|$)/.test(url)))) await takeReport(supabase, user, p, id);
        if (goBack && alsoFor(p, id, url, body).some((x) => !seen.has(x) || (seen.get(x) && !p.loaded.has(x)))) return null;
        const before = p.loaded.get(id)?.rev, r = rowTime(later(await runApp(p.app, method, url, headers, body, ahead)), method, url, row);
        let ok;
        // Said to have failed, so it must not be saved after all by a later request: this copy goes, the row is read again.
        try { ok = await flush(supabase, user, p, id); } catch (e) { drop(p, id); throw e; }
        if (ok && reported && method === "POST" && r.status === 200) await keepReport(supabase, user, p, id, body);
        await adoptNew(supabase, user, p, r);
        const after = p.loaded.get(id)?.rev;
        if (ok) return before && after ? { ...r, headers: { ...r.headers, "x-openrender-rev": `${before}-${after}` } } : r;
        p.loaded.delete(id);   // stale: read the row again
        // (a sheet sent as Excel, a doc sent as Word, keeps a copy of itself as it went out: once more, so that is saved too)
        if ((method === "GET" || method === "HEAD") && (attempt >= 1 || !(READS_SENT.test(url) || SENDS_WORD.test(url)))) return r;
        if (attempt < TRIES) { await pause(Math.random() * 120 * (attempt + 1)); continue; }
        return jsonOut(409, { error: "This render changed somewhere else meanwhile. Reload to see it.", again: true });
      }
    });
  }

  // An agent waiting for what the open page found (GET dash/report?wait=): asked again every second, so the page's
  // answer and the person's own saves get in between, and an answer another instance stored is seen.
  async function waitForReport(supabase, user, id, u, headers) {
    const s = Math.min(120, Math.max(0, Number(u.searchParams.get("wait")) || 0));
    const now = new URLSearchParams(u.searchParams);
    now.set("wait", "0");
    // With a browser in this instance, a page nobody has open is run once by it, which takes longer than an open page.
    if (s && browser) { try { await browser.ready(); now.set("run", "1"); } catch (e) { console.error("renders: browser", e.message); } }
    const until = Date.now() + (now.has("run") ? Math.max(s, 45) : s) * 1000;
    for (;;) {
      const r = await forRender(supabase, user, id, "GET", `${u.pathname}?${now}`, headers, null);
      now.delete("run");
      let fresh = true;
      try { fresh = JSON.parse(r.body.toString()).fresh !== false; } catch {}
      if (r.status !== 200 || fresh || Date.now() >= until) return r;
      await new Promise((next) => setTimeout(next, Math.min(1000, Math.max(50, until - Date.now()))));
    }
  }

  // ---------- a render's page gets going at once: its scripts preloaded (the kind's whole module graph, instead of
  // one import after another) and, at its end, the answers to its first reads (firstAnswers below). Its scripts and
  // styles come from /of/<the viewer's version>/viewer/, kept by the browser for good (site/next.config.ts):
  // the next open asks for none of them. A module imports the others by ./name, so they all come from there.

  const graphs = new Map();   // entry -> the /viewer/ modules it imports, itself included
  function moduleGraph(entry) {
    if (graphs.has(entry)) return graphs.get(entry);
    const seen = new Set();
    const walk = (f) => {
      if (seen.has(f) || !/^[\w-]+\.js$/.test(f)) return;
      let src;
      try { src = fs.readFileSync(path.join(repoRoot, "viewer", f), "utf8"); } catch { return; }
      seen.add(f);
      // Static imports only: what loads before the page can do anything.
      for (const m of src.matchAll(/^\s*(?:import|export)\b[^"'`;]*?from\s*["']\.\/([\w-]+\.js)["']|^\s*import\s*["']\.\/([\w-]+\.js)["']/gm)) walk(m[1] || m[2]);
    };
    walk(entry);
    const out = [...seen].map((f) => `/viewer/${f}`);
    graphs.set(entry, out);
    return out;
  }
  // What the page loads once it is quiet (viewer/later.js: later("./x.js", { first: true })), part by part in the page's
  // order, each with every file it brings beyond the first look: "a.js b.js | c.js || d.js", those with first before the "||".
  const lates = new Map();
  function laterThan(mods) {
    const key = mods.join(" ");
    if (lates.has(key)) return lates.get(key);
    const at = new Set(mods), parts = new Map(), left = [...mods];
    while (left.length) {
      let src;
      try { src = fs.readFileSync(path.join(repoRoot, left.shift()), "utf8"); } catch { continue; }
      for (const [line] of src.matchAll(/^(?!\s*\/\/).*$/gm)) for (const [, f, how = ""] of line.matchAll(/\blater\("\.\/([\w-]+\.js)"(?:, \{([^}]*)\})?\)/g)) {
        if (parts.has(f) || /\brare: true/.test(how)) continue;
        const files = moduleGraph(f).filter((g) => !at.has(g));
        parts.set(f, { turn: /\bfirst: true/.test(how) ? 0 : /\bnext: true/.test(how) ? 1 : /\blast: true/.test(how) ? 3 : 2, files });
        left.push(...files);
      }
    }
    const said = (turns) => [...parts.values()].filter((p) => turns.includes(p.turn) && p.files.length).sort((x, y) => x.turn - y.turn).map((p) => p.files.map((g) => g.slice("/viewer/".length)).join(" ")).join(" | ");
    const names = `${said([0])} || ${said([1, 2, 3])}`;
    lates.set(key, names);
    return names;
  }
  // The styles a kind's first look takes, beside its own: those of every page. The page names the others where they stand,
  // without an address (data-href), and gives them one later (viewer/later.js): those its own later parts are drawn with
  // (NEAR_STYLES: data-near) with the first of those, the rest at the end. It ends with all of them, in the order
  // viewer/artifact.html has.
  const STYLES = ["theme", "artifact", "comments", "phone-bar", "tabs"];
  const KIND_STYLES = { whiteboard: ["whiteboard"], slides: ["slides"], doc: ["doc", "doc-art"], sheet: ["sheet"], data: ["dash"], "design-system": ["ds", "doc"] };
  const NEAR_STYLES = { design: ["panel"], whiteboard: ["panel"], slides: ["panel"], doc: ["dash"], sheet: ["doc", "dash"], data: ["doc", "sheet"], "design-system": ["dash", "sheet"] };
  const laterStyles = (html, kind) => html.replace(/<link rel="stylesheet" href="([^"]*\/viewer\/([\w-]+)\.css)"/g, (link, url, name) => (STYLES.includes(name) || KIND_STYLES[kind]?.includes(name) ? link
    : `<link rel="stylesheet"${name === "agent-live" || NEAR_STYLES[kind]?.includes(name) ? " data-near" : ""} data-href="${url}"`));
  const DASH_TEXTS = [...fs.readFileSync(path.join(repoRoot, "viewer/dash.js"), "utf8").matchAll(/^const FRAME_TEXTS = \[([^\]]*)\]/gm)].flatMap((m) => m[1].match(/[\w-]+/g) || []);
  const KIND_MODULE = { design: "design.js", whiteboard: "whiteboard.js", slides: "slides.js", doc: "doc.js", sheet: "sheet.js", data: "dash.js", "design-system": "ds.js" };

  function withHeadStart(r, head, q, more) {
    const kind = head.kind;
    let kept = null;
    try { kept = `/of/${viewerVersion(path.join(repoRoot, "viewer"))}/viewer/`; } catch (e) { console.error("viewer version:", e.message); }
    const fromKept = (m) => (kept ? kept + m.slice("/viewer/".length) : m);
    let html = r.body.toString("utf8");
    if (kept) html = html.replace(/(<script\b[^>]*?\ssrc="|<link rel="stylesheet" href=")\/viewer\//g, `$1${kept}`);
    const headers = { ...r.headers };
    delete headers.etag;
    delete headers["content-length"];
    // An older version of it, an export and a card's small picture (embed) read what they show themselves; their files
    // are of one version all the same, also in the minutes two versions of the site answer.
    if (q.has("version") || q.has("export") || q.has("embed")) return { ...r, headers, body: Buffer.from(html) };
    const mods = [...new Set([...moduleGraph("artifact.js"), ...(KIND_MODULE[kind] ? moduleGraph(KIND_MODULE[kind]) : [])])];
    // (a dashboard's own page is put together from scripts read as text, dash.js libs: asked for with the others, not after them)
    const texts = kind === "data" ? DASH_TEXTS : [];
    const links = mods.map((m) => `<link rel="modulepreload" href="${fromKept(m)}">`).join("") + texts.map((f) => `<link rel="preload" as="fetch" crossorigin href="${fromKept(`/viewer/${f}.js`)}">`).join("") + `<script>${copiesScript(head.who)}</script>` + `<meta name="oa-later" content="${laterThan(mods)}">`;
    if (KIND_MODULE[kind]) html = laterStyles(html, kind);
    const at = html.indexOf("</head>");
    if (at < 0) return r;
    html = firstLook(html.slice(0, at) + links + html.slice(at), head);
    const end = html.lastIndexOf("</body>");
    if (end < 0) return { ...r, headers, body: Buffer.from(html) };
    return { ...r, headers, body: Buffer.from(html.slice(0, end)), more: more(fromKept).then((x) => Buffer.from(x + html.slice(end)), (e) => { console.error("renders: first answers", e.message); return Buffer.from(html.slice(end)); }) };
  }

  // What a render's page asks as it opens, one after the other and some of it more than once, is answered here and sent
  // along at the page's end (viewer/first-answers.js hands it out): one request in place of a dozen, and on a phone's
  // line a trip less for each that waited for another. The page itself doesn't wait for it: it goes ahead, and this when
  // it is there, at most FIRST_MS later. What isn't in it (too big, too late, not found) the page asks for as anywhere, and
  // what says the server's time or who is at work (a whiteboard's timer, agent) always: this is read a while later. (What
  // agents changed before a design is opened is asked by itself, as agent?opening=1: design.js waitsFor.)
  const FIRST = { design: ["/canvas", "/canvas/backgrounds", "/files?times=1", "/tweaks", "/agent?opening=1"], whiteboard: ["/board"], doc: ["/doc", "/doc/suggestions"], slides: ["/deck", "/deck/doc", "/pptx-back", "/thumbs"], sheet: ["/sheet", "/sheet/back"], data: ["/dash"], "design-system": ["/ds"] };
  const FIRST_MS = 1200, FIRST_EACH = 3e5, FIRST_ALL = 8e5, BIG = 1e6;
  async function firstAnswers(ctx, id, head, headers, fromKept) {
    const base = `/api/artifacts/${encodeURIComponent(id)}`, answers = {}, end = Date.now() + FIRST_MS;
    // All of it is read as of the one look at the row the page took.
    const as = { supabase: ctx.supabase, user: { ...ctx.user, [HEAD]: head } };
    const h = Object.fromEntries(Object.entries(headers).filter(([k]) => !/^(if-|range$|accept|sec-|content-)/.test(k)));
    let room = FIRST_ALL, rev = null, closed = false, ahead = "";
    const get = async (url) => {
      if (closed || room <= 0) return null;
      return keep(url, await handle({ method: "GET", url, headers: h }, as).catch(() => null));
    };
    const keep = (url, r) => {
      if (closed || r?.status !== 200) return null;
      const text = r.body.toString("utf8"), type = String(r.headers["content-type"] || "");
      if (r.body.length > FIRST_EACH || r.body.length > room) return null;
      // A page's pictures still to be taken: the page's own question gets that going.
      if (/\/thumbs$/.test(url) && JSON.parse(text).pending) return null;
      room -= r.body.length;
      const was = Number(/^(\d+)-/.exec(r.headers["x-openrender-rev"] || "")?.[1]);
      if (was) rev = rev == null ? was : Math.min(rev, was);
      answers[url] = { type, body: text };
      return text;
    };
    const all = (async () => {
      await get(base);
      const main = FIRST[head.kind]?.[0], p = await personOf(ctx.user), dir = path.join(p.dataDir, "artifacts", id);
      // A sheet of thousands of rows is megabytes: not put together here only to be left out.
      const size = (d) => { try { return fs.readdirSync(d, { recursive: true }).reduce((n, f) => n + fs.statSync(path.join(d, f)).size, 0); } catch { return 0; } };
      const big = head.kind === "sheet" && size(path.join(dir, "project")) > BIG;
      const got = main && !big ? await get(base + main) : null;
      let then = [], slides = [];
      try {
        const j = JSON.parse(got || "null");
        // (a sheet that asks for a rarer function waits for all of them, sheet.js FNS: they are on their way with the rest)
        if (head.kind === "sheet" && j && (await loadFuncs()).asksMore(j)) { const at = moduleGraph("sheet.js"); ahead = moduleGraph("sheet-fns.js").filter((m) => !at.includes(m)).map((m) => `<link rel="modulepreload" href="${fromKept(m)}">`).join(""); }
        if (head.kind === "doc") then = (j.tabs || []).slice(0, 1).map((t) => `/doc/tabs/${encodeURIComponent(t.id)}`);
        if (head.kind === "slides") slides = j.deck.slides.map((s) => `${base}/files/project/${s.file.split("/").map(encodeURIComponent).join("/")}`);
      } catch {}
      const rest = ["/comments", ...(FIRST[head.kind] || []).slice(1), "/storage", "/related", "/signs"];
      for (const x of then) await get(base + x);
      await Promise.all([...rest.map((x) => base + x), "/api/info"].map((x) => get(x)));
      // A deck's slides, in one turn: they are only files of a render that is here, and there can be a hundred.
      if (slides.length) await serial(`${ctx.user.id}/${id}`, async () => {
        // (no more once the page has its answer or the room is used: the render's turn isn't held for nothing)
        for (const url of slides) {
          if (closed || room <= 0 || p.loaded.get(id)?.rev !== rev) break;
          keep(url, await runApp(p.app, "GET", url, h, null));
        }
      });
    })();
    let timer = null;
    await Promise.race([all.catch((e) => console.error("renders: first answers", e.message)), new Promise((next) => { timer = setTimeout(next, end - Date.now()); })]);
    clearTimeout(timer);
    closed = true;
    const js = (x) => JSON.stringify(x).replace(/</g, "\\u003c");
    return `${ahead}<script>window.__orFirst={rev:${js(rev)},answers:${js(answers)}}</script>`;
  }

  // One open of a render's page: a view in its activity and opened_at, in one statement (public.record_view), without
  // touching its content, so other instances keep their copy.
  async function opened(supabase, user, id, method, body) {
    if (method !== "POST") return jsonOut(405, { error: "use POST" });
    let b = {};
    try { b = JSON.parse(body?.toString() || "{}") || {}; } catch {}
    // A render opens only for its owner here, so the name is theirs: not whatever a request says, which would grow the list.
    const viewer = (knows(user) && user.name) || people.get(user.id)?.app.comments.user.name || "You";
    const { data, error } = await supabase.rpc("record_view", { render_id: id, viewer });
    if (error) {
      // Views aren't counted where the database doesn't keep them yet (migration 20261218150000); the page opens anyway.
      console.error("renders: record_view", error.message);
      if (!(await fetchHead(supabase, user, id))) return jsonOut(404, { error: `no artifact ${id}` });
      return jsonOut(200, { ok: false, id });
    }
    if (!data) return jsonOut(404, { error: `no artifact ${id}` });
    return jsonOut(200, { ok: true, id, openedAt: new Date().toISOString(), views: data.views | 0 });
  }

  // A render's storage counts the version files this instance hasn't fetched too (they're in the bucket all the same),
  // sorted the way lib/activity.mjs sorts them.
  function withSkipped(r, have) {
    if (!have?.skipped?.size) return r;
    let j;
    try { j = JSON.parse(r.body.toString()); } catch { return r; }
    const parts = new Map((j.parts || []).map((x) => [x.label, x.bytes]));
    for (const [rel, info] of have.skipped) {
      const label = /(^|\/)blobs\//.test(rel) ? "Pictures and media" : "Settings";
      parts.set(label, (parts.get(label) || 0) + (Number(info?.size) || 0));
    }
    const known = ["Pictures and media", "Fonts", "Versions", "Comments", "Settings"];
    const order = [(j.parts || []).find((x) => !known.includes(x.label))?.label, ...known];
    const out = [...parts].map(([label, bytes]) => ({ label, bytes })).sort((x, y) => order.indexOf(x.label) - order.indexOf(y.label));
    return jsonOut(200, { ...j, total: out.reduce((n, x) => n + x.bytes, 0), parts: out });
  }

  // The site's way in. request: a web Request; supabase: a client acting as the person; user: {id, email, name?}
  // or null. signal: the request's, aborted when the page drops it (a search stops then). Answers {status, headers, body}.
  let unzipping = 0;
  const unzippingBy = new Map();     // user id -> how many of theirs
  async function handle(req, ctx) {
    const slot = { user: null };
    try { return await handleIn(req, ctx, slot); } finally {
      if (slot.user) { unzipping--; const n = unzippingBy.get(slot.user) - 1; if (n > 0) unzippingBy.set(slot.user, n); else unzippingBy.delete(slot.user); }
    }
  }
  async function handleIn({ method, url, headers = {}, body = null, signal = null }, { supabase, user }, slot) {
    const u = new URL(url, "http://localhost");
    const p = u.pathname, pathAndQuery = p + u.search;
    const h = { host: u.host, ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])) };
    try {
      if (p.startsWith("/viewer/")) {
        const app = user ? (await personOf(user)).app : await anonApp();
        return await runApp(app, method, pathAndQuery, h, h["x-oa-zip"] ? null : body);
      }
      if (!user) return jsonOut(401, { error: "You're signed out. Sign in again to save your changes.", signedOut: true });
      // A long CSV or paste, zipped by the page to fit one request (viewer/zip-long.js): only for someone signed in (a
      // few KB of zeros unzip to the 48 MB), and a few at once an instance and fewer of one person's, held until the answer
      // is out (handle), so they can't fill its memory together or keep everybody else's out.
      if (body?.length && h["x-oa-zip"] === "gzip") {
        if (unzipping >= UNZIP_AT_ONCE || (unzippingBy.get(user.id) || 0) >= UNZIP_MINE) return jsonOut(503, { again: true, error: "Busy with other big pastes just now. Try again in a moment." });
        unzipping++; unzippingBy.set(user.id, (unzippingBy.get(user.id) || 0) + 1); slot.user = user.id;
        try { body = await gunzip(body, { maxOutputLength: UNZIPPED_MAX }); } catch (e) { return e.code === "ERR_BUFFER_TOO_LARGE" ? jsonOut(413, { error: `That's too big: at most ${UNZIPPED_MAX >> 20} MB at once here` }) : jsonOut(400, { error: "What was sent can't be read. Try again." }); }
        delete h["content-length"];
      }
      if (p === "/api/events") {
        return await hello(supabase, user, u.searchParams.get("of"), h["last-event-id"]);
      }
      // A file an agent is handed, sent with a pass of its own (upload-pass.mjs, app/api/files): given out,
      // taken by import_file (the bytes, as this person: their own folder), and then left empty, so it is used.
      if (p === "/api/uploads") {
        if (method !== "POST") return jsonOut(405, { error: "use POST" });
        const secret = signSecret();
        if (!secret) return jsonOut(503, { error: "This site can't take a file sent to it: send it in the call, as content (a text file) or base64, with name; up to 3 MB." });
        let name = "";
        try { name = String(JSON.parse(body?.toString() || "{}").name || ""); } catch {}
        const bucket = ownBucket(supabase, user.id), dir = `${user.id}/.incoming`, t = Date.now();
        // What waited past its time goes now; and a person has at most UPLOAD_LIVE in their time at once (counted by what
        // was sent: a pass nothing was sent with leaves nothing).
        const { data: here } = await bucket.list(dir, { limit: 1000 }).catch(() => ({ data: [] }));
        const old = (here || []).filter((f) => f.id && uploadUntil(f.name) + UPLOAD_KEEP_MS < t).map((f) => `${dir}/${f.name}`);
        if (old.length) bucket.remove(old.slice(0, 1000)).catch(() => {});
        if ((here || []).filter((f) => f.id && uploadUntil(f.name) > t && (f.metadata?.size ?? 1) > 0).length >= UPLOAD_LIVE) return jsonOut(429, { error: `${UPLOAD_LIVE} files sent in the last ${UPLOAD_MINUTES} minutes wait to come in: bring those in with import_file first, or wait a few minutes.` });
        sweep().soon();      // everybody's, past their time, a few at a time, after this answer's work
        return jsonOut(200, { ...makeUploadPass(secret, user.id, name), max: UPLOAD_MAX, minutes: UPLOAD_MINUTES });
      }
      const upload = /^\/api\/uploads\/([^/]{1,400})$/.exec(p);
      if (upload) {
        let u = null;
        try { u = readUploadPass(signSecret(), decodeURIComponent(upload[1])); } catch {}
        if (!u || u.userId !== user.id) return jsonOut(404, { error: "That pass isn't one this site gave you: ask import_file for a new one." });
        if (Date.now() > u.until + UPLOAD_KEEP_MS) return jsonOut(410, { error: "That pass is old: ask import_file for a new one and send the file again." });
        const bucket = ownBucket(supabase, user.id);
        if (method === "DELETE") { const { error } = await bucket.upload(u.key, Buffer.alloc(0), { upsert: true, contentType: "application/octet-stream" }); return error ? jsonOut(503, { error: "Try again." }) : jsonOut(200, { ok: true }); }
        if (method !== "GET") return jsonOut(405, { error: "use GET or DELETE" });
        const { data, error } = await bucket.download(u.key);
        if (error || !data) return jsonOut(409, { error: Date.now() > u.until ? "Nothing was sent with that pass in its 10 minutes: ask import_file for a new one." : `Nothing was sent with that pass yet: run the curl command first (the file "${u.name}").` });
        const buf = Buffer.from(await data.arrayBuffer());
        if (!buf.length) return jsonOut(409, { error: "That pass was used already: what was sent with it came in then. For another file, ask import_file for a new one." });
        return { status: 200, headers: { "content-type": "application/octet-stream", "cache-control": "no-store" }, body: buf };
      }
      // An agent at work on this render, for its open page (viewer/artifact.js listenSigns): where to hear it.
      const signs = /^\/api\/artifacts\/([A-Za-z0-9_-]{1,64})\/signs$/.exec(p);
      if (signs) {
        if (method !== "GET") return jsonOut(405, { error: "use GET" });
        const secret = signSecret(), url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (!secret || !url || !key) return jsonOut(200, { via: "none" });
        // ttl: when the page asks again for the next day's name
        return jsonOut(200, { via: "realtime", url, key, topic: signTopic(secret, user.id, signs[1]), ttl: DAY_MS - (Date.now() % DAY_MS) });
      }
      // A deck's talk channels, for its presenter and the same person's phone (viewer/talk.js): Supabase Realtime's
      // broadcast, which needs no table, on names only this person's pages can get (lib/talk.mjs talkNames: an HMAC of
      // who and which deck, with the server's secret): the lobby's a new one each day, each talk's its own, taken for its
      // ticket for a day at most. Without the secret or the project's address the page offers no remote.
      const talk = /^\/api\/artifacts\/([A-Za-z0-9_-]{1,64})\/talk$/.exec(p);
      if (talk) {
        if (method !== "GET") return jsonOut(405, { error: "use GET" });
        const secret = process.env.OPENRENDER_TALK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY, url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (!secret || !url || !key) return jsonOut(200, { via: "none" });
        const n = talkNames(secret, `${user.id}\0${talk[1]}`, { start: u.searchParams.get("start") === "1", ticket: u.searchParams.get("ticket") });
        if (!n) return jsonOut(410, { error: "that talk is over" });
        return jsonOut(200, { via: "realtime", url, key, ...n });
      }
      if (p === "/api/info") {
        const r = await runApp((await personOf(user)).app, method, pathAndQuery, h, body);
        // user: whose account answers, so a page left open can tell that another one was signed in since.
        try { const j = JSON.parse(r.body.toString()); return jsonOut(200, { ...j, user: { id: user.id, email: user.email || null }, export: !!offersExport, browser: !!offersExport, local: false, hosted: true, home: "/renders" }); } catch { return r; }
      }
      if (p === "/api/search") {
        if (method !== "GET" && method !== "HEAD") return jsonOut(405, { error: "use GET" });
        if (u.searchParams.has("folder") || u.searchParams.has("archived")) return jsonOut(400, { error: NO_FOLDERS });
        let types;
        try { types = (await loadSearch()).typesOf(u.searchParams.get("type")); } catch (e) { return jsonOut(400, { error: e.message }); }
        const limit = Math.min(200, Number(u.searchParams.get("limit")) || 50);
        const tz = u.searchParams.get("tz"), offset = tz != null && /^-?\d{1,4}$/.test(tz) && Math.abs(+tz) <= 900 ? +tz : null;
        return jsonOut(200, await search(supabase, u.searchParams.get("q"), { types, limit, user, offset, signal }));
      }
      if (/^\/api\/folders(\/|$)/.test(p)) return jsonOut(404, { error: NO_FOLDERS });
      if (p === "/api/defaults") {
        if (method === "GET" || method === "HEAD") return jsonOut(200, await defaults.get(supabase, user));
        if (method !== "PUT") return jsonOut(405, { error: "use GET or PUT" });
        let b = null;
        try { b = JSON.parse(body?.toString() || "null"); } catch {}
        return jsonOut(200, await defaults.set(supabase, user, b));
      }
      if (p === "/api/made") {
        if (method !== "GET" && method !== "HEAD") return jsonOut(405, { error: "use GET" });
        return jsonOut(200, await madeLately(supabase, user, u.searchParams.get("since")));
      }
      if (p === "/api/artifacts") {
        if (method === "GET") return jsonOut(200, await list(supabase, user));
        if (method === "POST") {
          let b = {};
          try { b = JSON.parse(body?.toString() || "{}"); } catch {}
          return jsonOut(201, await create(supabase, user, { kind: b.type, title: b.title, about: b.about, designSystem: b.designSystem, timeZone: b.timeZone, madeIn: h["x-openrender-made-in"], agent: h["x-openrender-agent"], from: b.from, mid: b.mid }));
        }
        return jsonOut(405, { error: "use GET or POST" });
      }
      // A design from a .zip: made by the person's own app, like a new one.
      if (p === "/api/artifacts/import") {
        const person = await personOf(user);
        await loadMade(supabase, user, person, u.searchParams.get("mid"));
        // A Word, Excel or PowerPoint file sent from one of the person's renders, come back (dropped on Your renders, or
        // an agent's import_file): it goes onto that render, so the render is loaded first and saved after, as with any
        // request about it. Run without it, this instance had no copy (a second render) or a stale one, and what came
        // back stayed in this instance's copy, never in the row. Not theirs, or gone: brought in as any file is.
        const from = u.searchParams.get("new") === "1" ? null : await cameFrom(body);
        if (from) {
          try { return await forRender(supabase, user, from, method, pathAndQuery, h, body); }
          catch (e) { if (!(e instanceof HostError && e.status === 404)) throw e; }
        }
        // A design's .zip whose name inside is one the person has already: the app names it "(imported)". (The app
        // holds only the renders a request needs, so it is told; one small read of an id.)
        const there = !u.searchParams.get("title") && body?.length ? await namedAlready(supabase, user, body) : false;
        const r = await runApp(person.app, method, there ? `${pathAndQuery}&there=1` : pathAndQuery, h, body);
        // The design system that came with it first, so the design's row never names one that isn't there.
        const sys = r.status === 201 ? JSON.parse(r.body.toString()).designSystem : null;
        try {
          if (sys) await adoptNew(supabase, user, person, { status: 201, body: Buffer.from(JSON.stringify({ id: sys })) });
          await adoptNew(supabase, user, person, r);
        } catch (e) {
          for (const id of JSON.parse(r.body.toString()).made || []) await unmake(supabase, user, person, id).catch((x) => console.error("renders: import", id, x.message));
          throw e;
        }
        return r;
      }
      let m = p.match(/^\/api\/artifacts\/([^/]+)(\/.*)?$/) || p.match(/^\/a\/([^/]+)(\/.*)?$/);
      if (m) {
        const id = decodeURIComponent(m[1]);
        if (!ID_RE.test(id)) return jsonOut(404, { error: `no artifact ${id}` });
        if (p.startsWith("/api/") && !m[2] && method === "DELETE") {
          await trash(supabase, user, id);
          return jsonOut(200, { ok: true, id });
        }
        // Said, not dropped: an agent that files a render away must know it wasn't.
        if (p.startsWith("/api/") && !m[2] && method === "PATCH") {
          let b = null;
          try { b = JSON.parse(body?.toString() || "null"); } catch {}
          if (b && typeof b === "object" && ("folder" in b || "archived" in b)) return jsonOut(400, { error: NO_FOLDERS });
        }
        // A render as an app of its own (its page names this, lib/page-head.mjs): for its owner only, like the page.
        if (p.startsWith("/a/") && m[2] === "/app.webmanifest" && method === "GET") {
          const head = await fetchHead(supabase, user, id, `id, kind, title${ICON}`);
          if (!head) return jsonOut(404, { error: `no artifact ${id}` });
          const out = Buffer.from(JSON.stringify(await appManifestOf(repoRoot, head)));
          return { status: 200, headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "no-cache", "content-length": out.length }, body: out };
        }
        if (p.startsWith("/a/") && m[2] === "/app-icon.svg" && method === "GET") {
          const head = await fetchHead(supabase, user, id, `id, kind${ICON}`), svg = head && await appIconOf(repoRoot, head);
          if (!svg) return jsonOut(404, { error: head ? "it has its kind's icon" : `no artifact ${id}` });
          const out = Buffer.from(svg);
          return { status: 200, headers: { "content-type": "image/svg+xml", "cache-control": "no-cache", "content-length": out.length }, body: out };
        }
        // The page itself is the same for every render: say it's there and send it, the render loads while its
        // scripts do.
        if (p.startsWith("/a/") && (!m[2] || m[2] === "/") && (method === "GET" || method === "HEAD")) {
          const head = await fetchHead(supabase, user, id, `id, rev, kind, title, updated_at${ICON}, look:card->preview, cover:card->thumbnail->>url`);
          if (!head) return jsonOut(404, { error: `no artifact ${id}` });
          const r = await titled(await runApp((await personOf(user)).app, method, pathAndQuery, h, body), head, url);
          return method === "GET" && r.status === 200 ? withHeadStart(r, { ...head, who: whoOf(user.id) }, u.searchParams, (kept) => firstAnswers({ supabase, user }, id, head, h, kept)) : r;
        }
        if (p.startsWith("/api/") && m[2] === "/opened") return await opened(supabase, user, id, method, body);
        if (p.startsWith("/api/") && m[2] === "/activity" && method === "GET") {
          let { data, error } = await supabase.from("renders").select("activity").eq("id", id).is("deleted_at", null).maybeSingle();
          if (error) {   // no activity column yet (migration 20261218150000): no views to show
            console.error("renders: activity", error.message);
            data = (await fetchHead(supabase, user, id)) && { activity: {} };
          }
          if (!data) return jsonOut(404, { error: `no artifact ${id}` });
          const person = await personOf(user);
          fs.mkdirSync(path.join(person.dataDir, "activity"), { recursive: true });
          fs.writeFileSync(path.join(person.dataDir, "activity", `${id}.json`), JSON.stringify(data.activity || {}));
        }
        // Whether a doc's deck has news (lib/turn-into.mjs docChanges): while the doc's row is as it was when the deck last
        // looked (docAt), nothing is loaded, two small reads.
        if (p.startsWith("/api/") && m[2] === "/deck/doc" && method === "GET") {
          const { data: d, error } = await supabase.from("renders").select('id, kind, f:content->files->>".from-doc.json"').eq("id", id).eq("owner_id", user.id).is("deleted_at", null).maybeSingle();
          if (error) throw new HostError(502, error.message);
          let f = null;
          try { f = JSON.parse(d?.f || "null"); } catch {}
          if (d?.kind === "slides" && typeof f?.doc === "string" && ID_RE.test(f.doc) && typeof f.docAt === "string") {
            const { data: doc, error: e2 } = await supabase.from("renders").select("id, updated_at").eq("id", f.doc).eq("owner_id", user.id).is("deleted_at", null).maybeSingle();
            if (e2) throw new HostError(502, e2.message);
            if (!doc || doc.updated_at === f.docAt) return jsonOut(200, { changes: null });
          }
        }
        if (p.startsWith("/api/") && m[2] === "/related") {
          if (method !== "GET") return jsonOut(405, { error: "use GET" });
          return jsonOut(200, await related(supabase, user, id, u.searchParams.has("fresh")));
        }
        if (p.startsWith("/api/") && m[2] === "/turn-into" && method === "POST") {
          const head = await fetchHead(supabase, user, id), no = head && cantTurnHere(head.kind, body);
          if (no) return jsonOut(501, { error: no });
          // a doc's diagrams are drawn where this function has a browser (the MCP's)
          if (browser && head?.kind === "doc") await browser.ready().catch((e) => console.error("renders: browser", e.message));
        }
        // A page's pictures: answered at once with the ones there are. Copying the pictures its boards show and starting
        // the browser to take the missing ones wait until after the answer (settle): a first open never waits on them.
        if (browser && p.startsWith("/api/") && m[2] === "/thumbs" && method === "GET" && !u.searchParams.has("peek")) {
          const person = await personOf(user);
          await seedThumbs(supabase, user, person);
          const q = new URLSearchParams(u.search);
          q.set("peek", "1");
          const r = await forRender(supabase, user, id, method, `${p}?${q}`, h, body);
          let due = 0;
          try { due = r.status === 200 ? JSON.parse(r.body.toString()).pending : 0; } catch {}
          if (due > 0) person.picturesDue.set(`${id}${u.search}`, { id, path: p, url: pathAndQuery, headers: h });
          // A card made before it could name its cover's picture, or by another instance before the picture was kept:
          // looked at once here, after the answer (settle).
          if (!person.cardsSeen.has(id) && person.cardsSeen.size < 1000) { person.cardsSeen.add(id); person.taken.add(id); }
          return r;
        }
        // (without a browser here a page's pictures are only looked up: the pictures on its boards aren't needed)
        if (browser || !/^\/thumbs\/?$/.test(m[2] || "")) await loadCopied(supabase, user, id, p, m[2]);
        // (a whiteboard as SVG is made without one)
        if (browser && NEEDS_BROWSER.test(p) && !(m[2] === "/export" && u.searchParams.get("format") === "svg")) {
          try { await browser.ready(); } catch (e) { console.error("renders: browser", e.message); }
          if (/\/thumbs$/.test(p)) await seedThumbs(supabase, user, await personOf(user));
        }
        if (p.startsWith("/api/") && m[2] === "/dash/report" && method === "GET" && u.searchParams.has("wait")) return await waitForReport(supabase, user, id, u, h);
        const r = await forRender(supabase, user, id, method, pathAndQuery, h, body);
        if (p.startsWith("/api/") && m[2] === "/storage" && r.status === 200) return withSkipped(r, people.get(user.id)?.loaded.get(id));
        if (p.startsWith("/api/") && !m[2] && method === "GET" && r.status === 200) return await withOriginal(supabase, r);
        return r;
      }
      // The trash for an agent, as on one's own computer: what is in it, and back out. For good is only the page's.
      if (p === "/api/trash" && method === "GET") return jsonOut(200, (await trashed(supabase, user)).map((x) => ({ trashId: x.id, ...x })));
      const back = method === "POST" && /^\/api\/trash\/([A-Za-z0-9_-]{1,64})\/restore$/.exec(p);
      if (back) {
        const x = (await trashed(supabase, user)).find((r) => r.id === back[1]);
        if (!x) throw new HostError(404, `no artifact ${back[1]} in the trash`);
        await restore(supabase, user, back[1]);
        return jsonOut(200, { id: x.id, type: x.type, title: x.title, url: `/a/${encodeURIComponent(x.id)}` });
      }
      if (p === "/api/comments") {
        const person = await personOf(user);
        await loadForComments(supabase, user, person, u.searchParams.get("id"));
        return await runApp(person.app, method, pathAndQuery, h, body);
      }
      if (p.startsWith("/_blob/")) {
        const person = await personOf(user);
        const name = p.slice("/_blob/".length).split("/")[0];
        if (!person.app.store.findBlob(name)) await loadNamed(supabase, user, person, [name]);
        return await runApp(person.app, method, pathAndQuery, h, body);
      }
      if (p.startsWith("/thumbs/")) {
        const person = await personOf(user);
        await thumbFile(supabase, user, person, p.slice("/thumbs/".length));
        const r = await runApp(person.app, method, pathAndQuery, h, body);
        // A picture's name is a hash of what it shows: the same name is always the same picture, for this person.
        if (r.status === 200) r.headers["cache-control"] = "private, max-age=31536000, immutable";
        return r;
      }
      return jsonOut(404, { error: "not on the hosted site" });
    } catch (e) {
      const disk = ["ENOSPC", "EDQUOT", "EMFILE", "ENFILE", "EBUSY", "EIO", "EAGAIN"].includes(e.code), status = e instanceof HostError ? e.status : disk ? 503 : 500;
      if (!(e instanceof HostError)) console.error(e);
      // One the site couldn't answer is said in its log, with why (a 502's cause was otherwise nowhere to read).
      else if (status >= 500) console.error(`renders: ${method} ${p} answered ${status}: ${e.message}`);
      return jsonOut(status, { error: disk ? "OpenRender has no room to work just now. Nothing was changed; try again in a moment." : e.message, ...(status === 502 || status === 503 ? { again: true } : {}), ...(e.data || {}) });
    }
  }

  let anon = null;
  async function anonApp() {
    if (anon) return anon;
    const dataDir = path.join(tmpRoot, "_anon");
    fs.mkdirSync(path.join(dataDir, "artifacts"), { recursive: true });
    const { createApp } = await loadHttp();
    const secret = newSecret();
    anon = createApp({ root: repoRoot, dataDir, secret, codeRenders: false, remembers: false, canvasesDir: path.join(dataDir, "no-canvases"), watch: false, browser: null, keep: keepOf(null) });
    secrets.set(anon, secret);
    return anon;
  }

  async function close() {
    for (const p of people.values()) { await p.app.close?.(); if (p.app.server.listening) p.app.server.close(); }
    if (anon) await anon.close?.();
    people.clear();
    // (a browser an export started may still be writing its own folder as it closes)
    fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    kept.clear();
    keptSize = 0;
  }

  // A deleted account: drop the person's app and the copy of their renders in the temp dir.
  async function forget(userId) {
    keeps.delete(userId);
    const p = people.get(userId);
    people.delete(userId);
    for (const key of [...kept.keys()]) if (key.startsWith(`${userId}/`)) unkeep(key);
    for (const key of chains.keys()) if (key.startsWith(`${userId}/`)) chains.delete(key);
    if (p) { await p.app.close?.(); if (p.app.server.listening) p.app.server.close(); fs.rmSync(p.dataDir, { recursive: true, force: true }); }
  }

  // Files sent with a pass and never brought in, of everybody (upload-sweep.mjs): when someone asks for a pass, and a
  // while after an instance starts.
  let sweeper = null;
  const sweep = () => (sweeper ||= openSweep({ url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY, bucket: BUCKET }));
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) setTimeout(() => sweep().soon(), 60000).unref?.();

  // ---------- an agent at work, on the open page. The app says it to its own pages (an agent read this render, did
  // something: lib/http.mjs readSign, at most once in 4 s an agent session a render); the site has no event stream, so
  // it goes over Supabase Realtime's broadcast, which needs no table, on a name only this person's pages get (an HMAC of
  // who and which render, as the deck's talk). The MCP route sends it after the agent's answer went (next/server after):
  // an agent's call never waits for it, and one that can't be sent is only missing on the page.
  async function sendSigns(userId, list) {
    const secret = signSecret(), url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!secret || !url || !key || !list?.length) return;
    const messages = list.map((e) => ({ topic: signTopic(secret, userId, e.id), event: "agent", payload: { type: "agent", id: e.id, state: e.state, ...(e.where ? { where: e.where } : {}), agent: { name: e.agent?.name || "Agent", kind: "agent" } } }));
    try {
      const r = await fetch(`${url}/realtime/v1/api/broadcast`, { method: "POST", headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ messages }), signal: AbortSignal.timeout(3000) });
      if (!r.ok) console.error("renders: agent signs", r.status);
    } catch (e) { console.error("renders: agent signs", e.message); }
  }

  return {
    takeSigns: (userId) => (people.get(userId)?.signs?.splice(0) || []).filter((e) => Date.now() - e.at < 30000),
    sendSigns,
    // The site's way in and everything else that acts for a person: each kept in that person's folder.
    handle: (request, ctx) => as(ctx.user, () => savedBy.run(agentOf(request.headers), () => handle(request, ctx))),
    list: (supabase, user) => as(user, () => list(supabase, user)),
    stamp: (supabase, user) => as(user, () => stamp(supabase, user)),
    trashed: (supabase, user) => as(user, () => trashed(supabase, user)),
    search: (supabase, q, o) => as(o?.user, () => search(supabase, q, o)),
    create: (supabase, user, o) => as(user, () => create(supabase, user, o)),
    settle: (supabase, user, ms) => as(user, () => settle(supabase, user, ms)),
    restore: (supabase, user, id) => as(user, () => restore(supabase, user, id)),
    remove: (supabase, user, id) => as(user, () => trash(supabase, user, id)),
    purge: (supabase, user, id, o) => as(user, () => purge(supabase, user, id, o)),
    close, people, forget,
  };
}
