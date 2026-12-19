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
// seconds) and exports that need a browser.

import fs, { keepTo, keepAll } from "../../../lib/files.mjs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { Readable, Writable } from "node:stream";
import { pathToFileURL } from "node:url";

export const BUCKET = "render-assets";
export const KINDS = ["design", "whiteboard", "doc", "slides", "sheet", "data", "design-system"];
const TEXT_MAX = 1024 * 1024;          // a file bigger than this, or not UTF-8 text, goes to the bucket
const RECONNECT_MS = 5000;             // how soon a page asks again for changes made elsewhere
const BLOB_PARALLEL = 24;              // binary files fetched at once when a render loads
const CARD_BUDGET_MS = 8000;           // how long Your renders may spend working out missing cards
export const TRASH_DAYS = 30;          // a deleted render can be brought back this long
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const COLUMNS = "id, kind, title, content, rev, pinned, created_at, updated_at, opened_at";
// artifact.json fields the row's columns own.
const META_FROM_ROW = (row) => ({
  id: row.id, type: row.kind, title: row.title, pinned: !!row.pinned,
  createdAt: row.created_at, updatedAt: row.updated_at, openedAt: row.opened_at ?? null,
});

export class HostError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// A path inside a render, as stored: relative, forward slashes, nothing that climbs out.
export function safePath(rel) {
  if (typeof rel !== "string" || !rel || rel.length > 400 || rel.includes("\0") || rel.includes("\\") || rel.startsWith("/")) return null;
  const parts = rel.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  return rel;
}

// What the storage server takes as a name.
const STORABLE = /^(\w|\/|!|-|\.|\*|'|\(|\)| |&|\$|@|=|;|:|\+|,|\?)*$/;

// One person's part of the bucket: whatever client asks (the service key's is held back by nothing), a name outside
// <owner>/ goes nowhere. download and upload put the name into an address, so there it must also be one no address
// reads as another (%2e%2e, or a dot, a tab and a dot, is ".."); list and remove send it as it is.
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

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

export function isText(buf) {
  if (buf.length > TEXT_MAX || buf.includes(0)) return false;
  return Buffer.from(buf.toString("utf8"), "utf8").equals(buf);
}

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

// Each app's secret: the app answers nothing without it, on its port or here. Only this file and the proxy the app's own
// export browser goes through (lib/egress.mjs) have it.
const SECRET_HEADER = "x-openrender-secret";
const secrets = new WeakMap();
const newSecret = () => crypto.randomBytes(32).toString("base64url");

async function runApp(app, method, url, headers, body) {
  const req = nodeRequest(method, url, { ...headers, [SECRET_HEADER]: secrets.get(app) }, body);
  const res = new CapturedResponse();
  app.server.emit("request", req, res);
  await res.done;
  return { status: res.statusCode, headers: res.headers, body: res.body() };
}

const jsonOut = (status, obj, extra = {}) => ({ status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra }, body: Buffer.from(JSON.stringify(obj)) });

// ---------- the host

// browser: {path, ready()} for a Chromium the person's app starts for PNG and PDF exports and board pictures (ready()
// resolves once it can run, e.g. unpacked), or null for none. With one, each person's app also listens on 127.0.0.1,
// so the browser can open their boards as it does on the laptop.
// offersExport: what /api/info tells the viewer when exports run somewhere else (another function); default: browser.
export function createHost({ repoRoot, tmpRoot = path.join(os.tmpdir(), "openrender-host"), browser = null, offersExport = !!browser } = {}) {
  if (!repoRoot) throw new Error("createHost needs repoRoot: the OpenRender checkout with lib/ and viewer/");
  // What a request may touch on this machine (lib/files.mjs): a person's own folder and the one exports are made in, and to
  // read, OpenRender's own code. What runs outside a person's request: this host's folder.
  const made = path.join(os.tmpdir(), "openrender-export");
  const read = [path.join(repoRoot, "viewer"), path.join(repoRoot, "lib"), path.join(repoRoot, "package.json")];
  keepAll({ own: [tmpRoot, made], read });
  const folderOf = (userId) => {
    const name = String(userId).replace(/[^A-Za-z0-9-]/g, "");
    if (!name) throw new HostError(401, "no such person");
    return path.join(tmpRoot, name);
  };
  const keeps = new Map();     // a person's id -> {own, read}
  const keepOf = (userId) => {
    if (!keeps.has(userId)) keeps.set(userId, { own: [userId == null ? path.join(tmpRoot, "_anon") : folderOf(userId), made], read });
    return keeps.get(userId);
  };
  const as = (user, fn) => keepTo(keepOf(user?.id ?? null), fn);
  let httpMod = null;
  const loadHttp = async () => (httpMod ||= await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(repoRoot, "lib", "http.mjs")).href));
  const people = new Map();   // user id -> {app, dataDir, loaded: Map<id, {rev, snap: Map<rel, hash>}>}
  const chains = new Map();   // "<user>/<render>" -> the tail of the work queued for it

  const starting = new Map();   // user id -> the person's app being made
  async function personOf(user) {
    const p = people.get(user.id);
    if (p) return p;
    if (!starting.has(user.id)) starting.set(user.id, (async () => {
      const dataDir = folderOf(user.id);
      fs.rmSync(dataDir, { recursive: true, force: true });   // a fresh instance starts from what Supabase holds
      fs.mkdirSync(path.join(dataDir, "artifacts"), { recursive: true });
      const { createApp } = await loadHttp();
      const secret = newSecret();
      const app = createApp({ root: repoRoot, dataDir, secret, canvasesDir: path.join(dataDir, "no-canvases"), watch: false, browser: browser?.path || null, keep: keepOf(user.id), user: user.name || user.email || "You" });
      secrets.set(app, secret);
      if (browser) await new Promise((resolve, reject) => { app.server.once("error", reject); app.server.listen(0, "127.0.0.1", resolve); });
      const made = { app, dataDir, loaded: new Map(), thumbsSeen: null, thumbsSent: new Set() };
      people.set(user.id, made);
      return made;
    })().finally(() => starting.delete(user.id)));
    return starting.get(user.id);
  }

  // ---------- board pictures: taken by the browser in this instance, kept in the person's bucket folder
  // (<owner>/.thumbs/<name>, a name being a hash of what the picture shows), so another instance never takes one again.

  const THUMB_NAME = /^[0-9a-f]{16}-\d{1,5}x\d{1,5}\.jpg$/;
  const thumbDir = (p) => path.join(p.dataDir, "cache", "thumbs");

  // The pictures the bucket holds, as empty files here: the app then hands out their addresses instead of taking them
  // again, and /thumbs/<name> fetches one the first time it's asked for.
  async function seedThumbs(supabase, user, p) {
    if (p.thumbsSeen && Date.now() - p.thumbsSeen < 60000) return;
    p.thumbsSeen = Date.now();
    fs.mkdirSync(thumbDir(p), { recursive: true });
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await ownBucket(supabase, user.id).list(`${user.id}/.thumbs`, { limit: 1000, offset });
      if (error || !data) return;
      for (const e of data) {
        if (!THUMB_NAME.test(e.name)) continue;
        p.thumbsSent.add(e.name);
        const f = path.join(thumbDir(p), e.name);
        if (!fs.existsSync(f)) fs.writeFileSync(f, "");
      }
      if (data.length < 1000) return;
    }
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
    if (!data) { if (size === 0) fs.rmSync(f, { force: true }); return; }
    fs.mkdirSync(thumbDir(p), { recursive: true });
    fs.writeFileSync(f, Buffer.from(await data.arrayBuffer()));
  }

  // After a response: lets the pictures queued for it be taken (up to waitMs), then keeps the new ones in the bucket.
  async function settle(supabase, user, waitMs = 50000) {
    const p = people.get(user?.id);
    if (!p || !browser) return;
    const until = Date.now() + waitMs;
    // Each picture goes up as soon as it's taken: its address is already out.
    const send = async () => {
      let names = [];
      try { names = fs.readdirSync(thumbDir(p)).filter((n) => THUMB_NAME.test(n) && !p.thumbsSent.has(n)); } catch {}
      for (const name of names) {
        let buf;
        try { buf = fs.readFileSync(path.join(thumbDir(p), name)); } catch { continue; }
        if (!buf.length) continue;
        p.thumbsSent.add(name);
        const { error } = await ownBucket(supabase, user.id).upload(`${user.id}/.thumbs/${name}`, buf, { upsert: true, contentType: "image/jpeg" });
        if (error) { p.thumbsSent.delete(name); console.error("renders: thumb", error.message); }
      }
    };
    do {
      await send();
      if (p.app.thumbs.pending > 0) await new Promise((r) => setTimeout(r, 500));
    } while (p.app.thumbs.pending > 0 && Date.now() < until);
    await send();
  }

  // Requests that start the browser: they wait for it to be ready (a serverless Chromium unpacks on first use).
  const NEEDS_BROWSER = /^\/api\/artifacts\/[^/]+\/(export|thumbs|doc\/export)(\/|$)/;

  // One request at a time per render in this instance.
  function serial(key, fn) {
    const prev = chains.get(key) || Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => {});
    chains.set(key, tail);
    tail.then(() => { if (chains.get(key) === tail) chains.delete(key); });
    return run;
  }

  async function fetchRow(supabase, user, id) {
    const { data, error } = await supabase.from("renders").select(COLUMNS).eq("id", id).eq("owner_id", user.id).is("deleted_at", null).maybeSingle();
    if (error) throw new HostError(502, `could not read the render: ${error.message}`);
    return data;
  }

  // Just the rev: enough to know this instance's copy is current, without moving the whole content (a big design's
  // row is megabytes) on every request.
  async function fetchHead(supabase, user, id) {
    const { data, error } = await supabase.from("renders").select("id, rev, kind").eq("id", id).eq("owner_id", user.id).is("deleted_at", null).maybeSingle();
    if (error) throw new HostError(502, `could not read the render: ${error.message}`);
    return data;
  }

  // Binary files from the bucket into a render's folder, BLOB_PARALLEL at a time: a big design has hundreds, and one
  // by one takes minutes.
  async function download(supabase, user, id, dir, rels) {
    let next = 0;
    const worker = async () => {
      while (next < rels.length) {
        const rel = rels[next++];
        const { data, error } = await ownBucket(supabase, user.id).download(`${user.id}/${id}/${rel}`);
        if (error || !data) continue;   // a missing asset shows as missing, the render still opens
        const f = path.join(dir, rel);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, Buffer.from(await data.arrayBuffer()));
      }
    };
    await Promise.all(Array.from({ length: Math.min(BLOB_PARALLEL, rels.length) }, worker));
  }

  // The render's folder in this instance, current with its row. A version's binary files (.versions/) wait until a
  // request needs them (full): opening a design reads none of them, and a big one has hundreds.
  async function ensureLoaded(supabase, user, p, id, { full = true } = {}) {
    const head = await fetchHead(supabase, user, id);
    if (!head) { drop(p, id); return null; }
    const have = p.loaded.get(id);
    const dir = path.join(p.dataDir, "artifacts", id);
    if (have && have.rev === head.rev && fs.existsSync(dir)) {
      if (full && have.skipped?.size) {
        await download(supabase, user, id, dir, [...have.skipped.keys()]);
        p.loaded.set(id, { rev: have.rev, snap: snapshot(dir), skipped: new Map() });
      }
      return head;
    }
    const row = await fetchRow(supabase, user, id);
    if (!row) { drop(p, id); return null; }
    await hydrate(supabase, user, p, row, { full });
    return row;
  }

  async function hydrate(supabase, user, p, row, { full = true } = {}) {
    const dir = path.join(p.dataDir, "artifacts", row.id);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const content = row.content || {};
    for (const [rel, text] of Object.entries(content.files || {})) {
      if (!safePath(rel) || typeof text !== "string") continue;
      const f = path.join(dir, rel);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, text);
    }
    const skipped = new Map();
    const rels = [];
    for (const [rel, info] of Object.entries(content.blobs || {})) {
      if (!safePath(rel)) continue;
      if (!full && rel.startsWith(".versions/")) skipped.set(rel, info);
      else rels.push(rel);
    }
    await download(supabase, user, row.id, dir, rels);
    let meta = {};
    try { meta = JSON.parse(content.files?.["artifact.json"] || "{}") || {}; } catch {}
    fs.writeFileSync(path.join(dir, "artifact.json"), JSON.stringify({ ...meta, ...META_FROM_ROW(row) }, null, 2) + "\n");
    p.loaded.set(row.id, { rev: row.rev, snap: snapshot(dir), skipped });
  }

  function snapshot(dir) {
    const out = new Map();
    for (const [rel, buf] of readFolder(dir)) out.set(rel, sha(buf));
    return out;
  }

  // The folder as a row's content; binary and big files uploaded to the bucket.
  async function pack(supabase, user, id, dir, prevSnap) {
    const files = {}, blobs = {}, snap = new Map();
    for (const [rel, buf] of readFolder(dir)) {
      const h = sha(buf);
      snap.set(rel, h);
      if (isText(buf)) { files[rel] = buf.toString("utf8"); continue; }
      blobs[rel] = { size: buf.length, hash: h };
      if (prevSnap?.get(rel) === h) continue;
      const { error } = await ownBucket(supabase, user.id).upload(`${user.id}/${id}/${rel}`, buf, { upsert: true, contentType: "application/octet-stream" });
      if (error) throw new HostError(502, `could not store ${rel}: ${error.message}`);
    }
    let meta = {};
    try { meta = JSON.parse(files["artifact.json"] || "{}") || {}; } catch {}
    return { content: { files, blobs }, meta, snap };
  }

  const changed = (a, b) => {
    if (!a || a.size !== b.size) return true;
    for (const [k, v] of b) if (a.get(k) !== v) return true;
    return false;
  };

  // Writes what the request changed back to the row. false: the row moved on meanwhile (nothing written).
  async function flush(supabase, user, p, id) {
    const have = p.loaded.get(id);
    const dir = path.join(p.dataDir, "artifacts", id);
    if (!have || !fs.existsSync(dir)) return true;
    if (!changed(have.snap, snapshot(dir))) return true;
    const { content, meta, snap } = await pack(supabase, user, id, dir, have.snap);
    // Version files this instance never fetched are still the render's: they stay in the row and the bucket.
    const skipped = new Map();
    for (const [rel, info] of have.skipped || []) {
      if (rel in content.files || rel in content.blobs) continue;
      content.blobs[rel] = info;
      skipped.set(rel, info);
    }
    const patch = { content, rev: have.rev + 1 };
    if (typeof meta.title === "string") patch.title = meta.title.slice(0, 300);
    if (typeof meta.pinned === "boolean") patch.pinned = meta.pinned;
    if (meta.openedAt) patch.opened_at = meta.openedAt;
    const { data, error } = await supabase.from("renders").update(patch).eq("id", id).eq("rev", have.rev).select("rev");
    if (error) throw new HostError(502, `could not save the render: ${error.message}`);
    if (!data?.length) return false;
    // Blobs no longer in the folder leave the bucket.
    const gone = [...have.snap.keys()].filter((rel) => !snap.has(rel) && !(rel in content.files)).map((rel) => `${user.id}/${id}/${rel}`);
    if (gone.length) await ownBucket(supabase, user.id).remove(gone);
    p.loaded.set(id, { rev: have.rev + 1, snap, skipped });
    await saveCard(supabase, p, id);
    return true;
  }

  // The render a request made (create, duplicate and turn-into answer 201 with its id) becomes a row of its own. Only
  // ever that one: any other folder without a row loaded is another request's, still being written.
  async function adoptNew(supabase, user, p, r) {
    if (r.status !== 201) return;
    let id = null;
    try { id = JSON.parse(r.body.toString()).id; } catch {}
    if (typeof id !== "string" || !ID_RE.test(id) || p.loaded.has(id)) return;
    const dir = path.join(p.dataDir, "artifacts", id);
    if (!fs.existsSync(path.join(dir, "artifact.json"))) return;
    const { content, meta, snap } = await pack(supabase, user, id, dir, null);
    const kind = KINDS.includes(meta.type) ? meta.type : null;
    if (!kind) { fs.rmSync(dir, { recursive: true, force: true }); return; }
    const { data, error } = await supabase.from("renders")
      .insert({ id, kind, title: String(meta.title || "").slice(0, 300), content, pinned: !!meta.pinned })
      .select("rev").single();
    if (error) { fs.rmSync(dir, { recursive: true, force: true }); throw new HostError(502, `could not save the new render: ${error.message}`); }
    p.loaded.set(id, { rev: data.rev, snap, skipped: new Map() });
    await saveCard(supabase, p, id);
  }

  // The renders list in the shape the viewer's /api/artifacts gives.
  // The live renders, newest first. Renders in the trash for more than TRASH_DAYS go for good on the way.
  async function list(supabase, user) {
    if (user) await purgeOld(supabase, user).catch((e) => console.error("renders: purge", e.message));
    const cols = "id, kind, title, summary, pinned, created_at, updated_at, opened_at";
    const read = (c) => supabase.from("renders").select(c).is("deleted_at", null).order("updated_at", { ascending: false });
    let { data, error } = await read(cardsOff ? cols : `${cols}, card`);
    if (error && !cardsOff && /card/.test(error.message)) { cardsOff = true; ({ data, error } = await read(cols)); }
    if (error) throw new HostError(502, error.message);
    if (user && !cardsOff) await fillCards(supabase, user, data.filter((r) => r.card == null));
    return data.map((r) => ({ id: r.id, type: r.kind, title: r.title, summary: r.summary || "", pinned: r.pinned, createdAt: r.created_at, updatedAt: r.updated_at, openedAt: r.opened_at, url: `/a/${encodeURIComponent(r.id)}`, card: r.card ?? null }));
  }

  // Cards not worked out yet (renders made before cards, or brought in by the import): a few at a time, within a few
  // seconds, so the list never waits long; the rest come on a later visit.
  async function fillCards(supabase, user, rows) {
    if (!rows.length) return;
    const p = await personOf(user);
    const until = Date.now() + CARD_BUDGET_MS;
    await Promise.all(rows.slice(0, 8).map((r) => serial(`${user.id}/${r.id}`, async () => {
      if (Date.now() > until) return;
      try {
        if (!(await ensureLoaded(supabase, user, p, r.id, { full: false }))) return;
        const card = await cardOf(p, r.id);
        if (!card) return;
        r.card = card;
        const { error } = await supabase.from("renders").update({ card }).eq("id", r.id);
        if (error) console.error("renders: card", error.message);
      } catch (e) { console.error("renders: card", e.message); }
    })));
  }

  async function purgeOld(supabase, user) {
    const before = new Date(Date.now() - TRASH_DAYS * 86400000).toISOString();
    const { data } = await supabase.from("renders").select("id").not("deleted_at", "is", null).lt("deleted_at", before);
    for (const r of data || []) await purge(supabase, user, people.get(user.id), r.id);
  }

  // Into the trash: out of the list and not found at once, back with restore() for TRASH_DAYS.
  async function trash(supabase, user, p, id) {
    const { data, error } = await supabase.from("renders").update({ deleted_at: new Date().toISOString() }).eq("id", id).is("deleted_at", null).select("id");
    if (error) throw new HostError(502, error.message);
    if (!data?.length) throw new HostError(404, `no artifact ${id}`);
    if (p) {
      fs.rmSync(path.join(p.dataDir, "artifacts", id), { recursive: true, force: true });
      p.loaded.delete(id);
    }
  }

  async function restore(supabase, user, id) {
    const { data, error } = await supabase.from("renders").update({ deleted_at: null }).eq("id", id).not("deleted_at", "is", null).select("id");
    if (error) throw new HostError(502, error.message);
    if (!data?.length) throw new HostError(404, `no artifact ${id} in the trash`);
  }

  // For good: the row and its files.
  async function purge(supabase, user, p, id) {
    const { data, error } = await supabase.from("renders").delete().eq("id", id).select("id, content");
    if (error) throw new HostError(502, error.message);
    if (!data?.length) throw new HostError(404, `no artifact ${id}`);
    const blobs = Object.keys(data[0].content?.blobs || {}).map((rel) => `${user.id}/${id}/${rel}`);
    if (blobs.length) await ownBucket(supabase, user.id).remove(blobs);
    if (p) {
      fs.rmSync(path.join(p.dataDir, "artifacts", id), { recursive: true, force: true });
      p.loaded.delete(id);
    }
  }

  // A new render of a kind, made by OpenRender's own store so its files are what the laptop would make.
  async function create(supabase, user, { kind, title } = {}) {
    const p = await personOf(user);
    const r = await runApp(p.app, "POST", "/api/artifacts", { "content-type": "application/json", host: "localhost" }, Buffer.from(JSON.stringify({ type: kind, ...(title ? { title } : {}) })));
    if (r.status !== 201) throw new HostError(r.status, JSON.parse(r.body.toString() || "{}").error || "could not make it");
    await adoptNew(supabase, user, p, r);
    return JSON.parse(r.body.toString());
  }

  let cardsOff = false;
  const drop = (p, id) => {
    fs.rmSync(path.join(p.dataDir, "artifacts", id), { recursive: true, force: true });
    p.loaded.delete(id);
  };

  // A render's card for Your renders: what the laptop's home shows for it (lib/store.mjs list: preview and thumbnail),
  // worked out by the person's own app from the folder this instance holds.
  async function cardOf(p, id) {
    const r = await runApp(p.app, "GET", "/api/artifacts", { host: "localhost" }, null);
    let a = null;
    try { a = JSON.parse(r.body.toString()).find((x) => x.id === id); } catch {}
    if (!a) return null;
    const card = { preview: a.preview ?? null, thumbnail: null };
    if (a.thumbnail && typeof a.thumbnail === "object") { const { url, ...t } = a.thumbnail; card.thumbnail = t; }
    return card;
  }

  // Saves a render's card; a database without the column (migration 20261218170000) just has no cards.
  async function saveCard(supabase, p, id) {
    if (cardsOff) return;
    try {
      const card = await cardOf(p, id);
      if (!card) return;
      const { error } = await supabase.from("renders").update({ card }).eq("id", id);
      if (error && /card/.test(error.message)) cardsOff = true;
      else if (error) console.error("renders: card", error.message);
    } catch (e) { console.error("renders: card", e.message); }
  }

  // Another of the person's renders, loaded (not saved back) because this request reads it: a design system that a
  // design or deck uses, or one it's being linked to.
  async function loadAlso(supabase, user, p, id) {
    if (typeof id !== "string" || !ID_RE.test(id)) return;
    await serial(`${user.id}/${id}`, () => ensureLoaded(supabase, user, p, id, { full: false }));
  }

  // The design systems a request about a render needs: the one it uses now, and one a PATCH links it to.
  function systemsFor(p, id, body) {
    const out = new Set();
    try { const s = JSON.parse(fs.readFileSync(path.join(p.dataDir, "artifacts", id, "artifact.json"), "utf8")).designSystem; if (s) out.add(s); } catch {}
    if (body?.length && body.length < 64 * 1024) {
      try { const s = JSON.parse(body.toString()).designSystem; if (typeof s === "string") out.add(s); } catch {}
    }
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

  // A request about one render: load, answer, save; once more if someone else saved in between.
  async function forRender(supabase, user, id, method, url, headers, body) {
    const p = await personOf(user);
    return serial(`${user.id}/${id}`, async () => {
      for (let attempt = 0; ; attempt++) {
        // Reads leave a version's files in the bucket; a write, or anything about versions, gets them all.
        // An export (a POST that only reads) doesn't need them either.
        const reads = method === "GET" || method === "HEAD" || /\/export(\/measured)?(\?|$)/.test(url);
        const full = !reads || /\/(versions|v)(\/|$|\?)/.test(url);
        const row = await ensureLoaded(supabase, user, p, id, { full });
        if (!row) throw new HostError(404, `no artifact ${id}`);
        for (const sys of systemsFor(p, id, body)) await loadAlso(supabase, user, p, sys);
        const r = await runApp(p.app, method, url, headers, body);
        const ok = await flush(supabase, user, p, id);
        await adoptNew(supabase, user, p, r);
        if (ok) return r;
        p.loaded.delete(id);   // stale: read the row again
        if (method === "GET" || method === "HEAD") return r;
        if (attempt >= 1) return jsonOut(409, { error: "This render changed somewhere else meanwhile. Reload to see it." });
      }
    });
  }

  // ---------- a render's page gets going at once: its scripts preloaded (the kind's whole module graph, instead of
  // one import after another) and its first reads already on their way (window.__orPre, taken by the viewer).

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
  const KIND_MODULE = { design: "design.js", whiteboard: "whiteboard.js", slides: "slides.js", doc: "doc.js", sheet: "sheet.js", data: "dash.js", "design-system": "ds.js" };

  function withHeadStart(r, id, kind, q) {
    if (q.has("version") || q.has("export") || q.has("embed")) return r;
    const mods = [...new Set([...moduleGraph("artifact.js"), ...(KIND_MODULE[kind] ? moduleGraph(KIND_MODULE[kind]) : [])])];
    const base = `/api/artifacts/${encodeURIComponent(id)}`;
    const reads = { meta: base, ...(kind === "design" ? { canvas: `${base}/canvas`, backgrounds: `${base}/canvas/backgrounds` } : {}) };
    const start = `<script>window.__orPre=(function(u){var o={},k;for(k in u){o[k]=fetch(u[k]).then(function(r){if(!r.ok)throw new Error(String(r.status));return r.json()});o[k].catch(function(){})}return o})(${JSON.stringify(reads).replace(/</g, "\\u003c")})</script>`;
    const links = mods.map((m) => `<link rel="modulepreload" href="${m}">`).join("");
    const html = r.body.toString("utf8");
    const at = html.indexOf("</head>");
    if (at < 0) return r;
    const body = Buffer.from(html.slice(0, at) + start + links + html.slice(at));
    const headers = { ...r.headers, "content-length": body.length };
    delete headers.etag;
    return { ...r, headers, body };
  }

  // One open of a render's page: a view in its activity and opened_at, in one statement (public.record_view), without
  // touching its content, so other instances keep their copy.
  async function opened(supabase, user, id, method, body) {
    if (method !== "POST") return jsonOut(405, { error: "use POST" });
    let b = {};
    try { b = JSON.parse(body?.toString() || "{}") || {}; } catch {}
    const viewer = typeof b.viewer === "string" && b.viewer.trim() ? b.viewer : user.name || "You";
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
  // or null. Answers {status, headers, body}.
  async function handle({ method, url, headers = {}, body = null }, { supabase, user }) {
    const u = new URL(url, "http://localhost");
    const p = u.pathname, pathAndQuery = p + u.search;
    const h = { host: u.host, ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])) };
    try {
      if (p.startsWith("/viewer/")) {
        const app = user ? (await personOf(user)).app : await anonApp();
        return await runApp(app, method, pathAndQuery, h, body);
      }
      if (!user) return jsonOut(401, { error: "You're signed out. Sign in again to save your changes.", signedOut: true });
      if (p === "/api/events") {
        // No live stream across serverless instances: say hello and close; the page reads again when it reconnects.
        return { status: 200, headers: { "content-type": "text/event-stream", "cache-control": "no-store" }, body: Buffer.from(`retry: ${RECONNECT_MS}\nevent: hello\ndata: {}\n\n`) };
      }
      if (p === "/api/info") {
        const r = await runApp((await personOf(user)).app, method, pathAndQuery, h, body);
        try { const j = JSON.parse(r.body.toString()); return jsonOut(200, { ...j, export: !!offersExport, browser: !!offersExport, local: false, hosted: true, home: "/renders" }); } catch { return r; }
      }
      if (p === "/api/artifacts") {
        if (method === "GET") return jsonOut(200, await list(supabase, user));
        if (method === "POST") {
          let b = {};
          try { b = JSON.parse(body?.toString() || "{}"); } catch {}
          return jsonOut(201, await create(supabase, user, { kind: b.type, title: b.title }));
        }
        return jsonOut(405, { error: "use GET or POST" });
      }
      let m = p.match(/^\/api\/artifacts\/([^/]+)(\/.*)?$/) || p.match(/^\/a\/([^/]+)(\/.*)?$/);
      if (m) {
        const id = decodeURIComponent(m[1]);
        if (!ID_RE.test(id)) return jsonOut(404, { error: `no artifact ${id}` });
        if (p.startsWith("/api/") && !m[2] && method === "DELETE") {
          await trash(supabase, user, people.get(user.id), id);
          return jsonOut(200, { ok: true, id });
        }
        // The page itself is the same for every render: say it's there and send it, the render loads while its
        // scripts do.
        if (p.startsWith("/a/") && (!m[2] || m[2] === "/") && (method === "GET" || method === "HEAD")) {
          const head = await fetchHead(supabase, user, id);
          if (!head) return jsonOut(404, { error: `no artifact ${id}` });
          const r = await runApp((await personOf(user)).app, method, pathAndQuery, h, body);
          return method === "GET" && r.status === 200 ? withHeadStart(r, id, head.kind, u.searchParams) : r;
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
        if (browser && NEEDS_BROWSER.test(p)) {
          try { await browser.ready(); } catch (e) { console.error("renders: browser", e.message); }
          if (/\/thumbs$/.test(p)) await seedThumbs(supabase, user, await personOf(user));
        }
        const r = await forRender(supabase, user, id, method, pathAndQuery, h, body);
        if (p.startsWith("/api/") && m[2] === "/storage" && r.status === 200) return withSkipped(r, people.get(user.id)?.loaded.get(id));
        return r;
      }
      if (p === "/api/comments") {
        const person = await personOf(user);
        await loadForComments(supabase, user, person, u.searchParams.get("id"));
        return await runApp(person.app, method, pathAndQuery, h, body);
      }
      if (p.startsWith("/_blob/")) return await runApp((await personOf(user)).app, method, pathAndQuery, h, body);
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
      const status = e instanceof HostError ? e.status : 500;
      if (status === 500) console.error(e);
      return jsonOut(status, { error: e.message });
    }
  }

  let anon = null;
  async function anonApp() {
    if (anon) return anon;
    const dataDir = path.join(tmpRoot, "_anon");
    fs.mkdirSync(path.join(dataDir, "artifacts"), { recursive: true });
    const { createApp } = await loadHttp();
    const secret = newSecret();
    anon = createApp({ root: repoRoot, dataDir, secret, canvasesDir: path.join(dataDir, "no-canvases"), watch: false, browser: null, keep: keepOf(null) });
    secrets.set(anon, secret);
    return anon;
  }

  async function close() {
    for (const p of people.values()) { await p.app.close?.(); if (p.app.server.listening) p.app.server.close(); }
    if (anon) await anon.close?.();
    people.clear();
  }

  // A deleted account: drop the person's app and the copy of their renders in the temp dir.
  async function forget(userId) {
    keeps.delete(userId);
    const p = people.get(userId);
    people.delete(userId);
    for (const key of chains.keys()) if (key.startsWith(`${userId}/`)) chains.delete(key);
    if (p) { await p.app.close?.(); if (p.app.server.listening) p.app.server.close(); fs.rmSync(p.dataDir, { recursive: true, force: true }); }
  }

  return {
    // The site's way in and everything else that acts for a person: each kept in that person's folder.
    handle: (request, ctx) => as(ctx.user, () => handle(request, ctx)),
    list: (supabase, user) => as(user, () => list(supabase, user)),
    create: (supabase, user, o) => as(user, () => create(supabase, user, o)),
    settle: (supabase, user, ms) => as(user, () => settle(supabase, user, ms)),
    restore: (supabase, user, id) => as(user, () => restore(supabase, user, id)),
    remove: (supabase, user, id) => as(user, () => trash(supabase, user, people.get(user.id), id)),
    purge: (supabase, user, id) => as(user, () => purge(supabase, user, people.get(user.id), id)),
    close, people, forget,
  };
}
