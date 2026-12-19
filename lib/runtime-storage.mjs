// OpenRender: what a render saves between visits. No dependencies.
//
//   <artifact>/.runtime/storage/shared/<hash>.json            {key, value, at}  the same for everyone
//   <artifact>/.runtime/storage/personal/<who>/<hash>.json    each reader's own; who is "me" on this computer, or a
//                                                             visitor of the public address
//
// One file per key, named by the key's hash, so a key never becomes a path and a write touches one file. The folder
// starts with a dot: the file routes never serve it, the watcher ignores it, and a duplicate
// takes only the shared part (copyShared), never anyone's personal data.
// Values are text, as on Claude: at most 5 MB each, 100 MB for a render over both scopes.
// Saved data has no versions, so a write that carries base (the hash of the value it was made from, lib/base.mjs) is
// refused when the value changed since. The agent's tools and the CLI send it; a render's own code writes as it likes.

import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { StoreError } from "./store.mjs";
import { contentHash, sameBase } from "./base.mjs";

export const KEY_MAX = 200;
export const VALUE_MAX = 5 << 20;
export const TOTAL_MAX = 100 << 20;
export const VISITORS_TOTAL = 80 << 20;    // a visitor of the public address can't fill the rest: that stays the person's
export const KEYS_MAX = 5000;
export const DIR = ".runtime";
const VISITORS_MAX = 500;

const bytes = (s) => Buffer.byteLength(s, "utf8");
const fileFor = (key) => crypto.createHash("sha256").update(key).digest("hex").slice(0, 40) + ".json";

function coded(status, code, message) {
  const e = new StoreError(status, message);
  e.data = { code };
  return e;
}

export function checkKey(key) {
  if (typeof key !== "string" || !key) throw coded(400, "bad_key", "A storage key is a piece of text, at least one character.");
  if (key.length > KEY_MAX) throw coded(400, "bad_key", `A storage key is at most ${KEY_MAX} characters.`);
  if (/[\s/\\'"\u0000-\u001f\u007f]/.test(key)) throw coded(400, "bad_key", "A storage key can't hold spaces, slashes or quotes.");
  if (!key.isWellFormed()) throw coded(400, "bad_key", "A storage key holds broken characters.");
  return key;
}

export function openRuntimeStorage({ store }) {
  const base = (id) => { store.get(id); return path.join(store.rootOf(id), DIR, "storage"); };
  const who = (w) => {
    if (w === "me" || /^v-[A-Za-z0-9]{8,32}$/.test(w || "")) return w;
    throw coded(400, "bad_scope", "No such reader.");
  };
  const dirOf = (id, scope, w) => {
    if (scope === "shared") return path.join(base(id), "shared");
    if (scope === "personal") return path.join(base(id), "personal", who(w));
    throw coded(400, "bad_scope", "The scope is personal or shared.");
  };
  function writable(id) {
    if (store.get(id).readOnly) throw coded(403, "read_only", "This render is read-only, so it can't save anything.");
  }

  // A scope's keys with their sizes, kept while its folder is unchanged.
  const cache = new Map();   // dir -> {mtime, keys: Map(key -> {bytes, at})}
  function index(dir) {
    let mtime;
    try { mtime = fs.statSync(dir).mtimeMs; } catch { cache.delete(dir); return new Map(); }
    const hit = cache.get(dir);
    if (hit && hit.mtime === mtime) return hit.keys;
    const keys = new Map();
    for (const f of fs.readdirSync(dir)) {
      if (!/^[0-9a-f]{40}\.json$/.test(f)) continue;
      const r = readEntry(path.join(dir, f));
      if (r && fileFor(r.key) === f) keys.set(r.key, { bytes: r.size, at: r.at || null });
    }
    if (cache.size > 200) cache.clear();
    cache.set(dir, { mtime, keys });
    return keys;
  }
  const remember = (dir, keys) => { try { cache.set(dir, { mtime: fs.statSync(dir).mtimeMs, keys }); } catch { cache.delete(dir); } };
  function readEntry(file) {
    try {
      const text = fs.readFileSync(file, "utf8"), j = JSON.parse(text);
      return j && typeof j.key === "string" && typeof j.value === "string" ? { ...j, size: bytes(text) } : null;
    } catch { return null; }
  }
  const sum = (keys) => { let n = 0; for (const v of keys.values()) n += v.bytes; return n; };
  const readers = (id) => { try { return fs.readdirSync(path.join(base(id), "personal")).filter((n) => n === "me" || /^v-/.test(n)); } catch { return []; } };
  const total = (id) => sum(index(dirOf(id, "shared"))) + readers(id).reduce((n, w) => n + sum(index(dirOf(id, "personal", w))), 0);

  function get(id, scope, w, key) {
    checkKey(key);
    const r = readEntry(path.join(dirOf(id, scope, w), fileFor(key)));
    return r && r.key === key ? { key, value: r.value, hash: contentHash(r.value), shared: scope === "shared" } : null;
  }
  function fresh(id, scope, w, key, b) {
    if (b == null || sameBase(b, get(id, scope, w, key)?.value ?? null)) return;
    throw coded(409, "changed", `Nothing was written: what is saved under ${key} changed since it was read. Read it again and make your change on what it says now.`);
  }

  function set(id, scope, w, key, value, { visitor = false, base: from = null } = {}) {
    writable(id);
    checkKey(key);
    if (typeof value !== "string") throw coded(400, "bad_value", "A storage value is text: use JSON.stringify for anything else.");
    const size = bytes(value);
    if (size > VALUE_MAX) throw coded(413, "too_big", "A storage value can be at most 5 MB.");
    fresh(id, scope, w, key, from);
    const dir = dirOf(id, scope, w);
    const keys = index(dir);
    const had = keys.get(key);
    if (!had && keys.size >= KEYS_MAX) throw coded(413, "full", `A render can save at most ${KEYS_MAX} keys in each scope.`);
    if (!had && scope === "personal" && w !== "me" && !fs.existsSync(dir) && readers(id).length >= VISITORS_MAX) throw coded(413, "full", "This render holds saved data for as many visitors as it can.");
    const at = new Date().toISOString();
    const text = JSON.stringify({ key, value, at }), n = bytes(text);      // what it takes on disk
    if (total(id) - (had?.bytes || 0) + n > (visitor ? VISITORS_TOTAL : TOTAL_MAX)) throw coded(413, "full", "This render has used its 100 MB of storage.");
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
    try {
      fs.writeFileSync(tmp, text, { mode: 0o600 });
      fs.renameSync(tmp, path.join(dir, fileFor(key)));
    } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
    keys.set(key, { bytes: n, at });
    remember(dir, keys);
    return { key, value, hash: contentHash(value), shared: scope === "shared" };
  }

  function remove(id, scope, w, key, { base: from = null } = {}) {
    writable(id);
    checkKey(key);
    fresh(id, scope, w, key, from);
    const dir = dirOf(id, scope, w);
    const keys = index(dir);
    const had = keys.delete(key);
    fs.rmSync(path.join(dir, fileFor(key)), { force: true });
    remember(dir, keys);
    return { key, deleted: had, shared: scope === "shared" };
  }

  function list(id, scope, w, prefix = "") {
    if (typeof prefix !== "string" || prefix.length > KEY_MAX) throw coded(400, "bad_key", `A prefix is at most ${KEY_MAX} characters.`);
    const keys = [...index(dirOf(id, scope, w))].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return { keys: keys.map(([k]) => k), entries: keys.map(([key, v]) => ({ key, bytes: v.bytes, at: v.at })), ...(prefix ? { prefix } : {}), shared: scope === "shared" };
  }

  // scope: personal (every reader's), shared, or all. keep: what an agent clears lies in .runtime/cleared/ for 30 days (the
  // last one), so it can come back; what the person clears is gone.
  const clearedDir = (id) => path.join(store.rootOf(id), DIR, "cleared");
  function clear(id, scope = "all", { keep = false } = {}) {
    writable(id);
    if (!["personal", "shared", "all"].includes(scope)) throw coded(400, "bad_scope", "The scope is personal, shared or all.");
    const before = summary(id);
    const root = base(id);
    const gone = scope === "all" ? [before.personal, before.shared] : [before[scope]], cleared = gone.reduce((n, p) => n + p.keys, 0);
    if (keep && !cleared) return { cleared, bytes: 0 };       // nothing to clear: what was cleared before it stays
    const aside = clearedDir(id);
    fs.rmSync(aside, { recursive: true, force: true });
    for (const part of scope === "all" ? ["personal", "shared"] : [scope]) {
      if (keep && fs.existsSync(path.join(root, part))) { fs.mkdirSync(aside, { recursive: true }); fs.renameSync(path.join(root, part), path.join(aside, part)); }
      else fs.rmSync(path.join(root, part), { recursive: true, force: true });
    }
    cache.clear();
    return { cleared, bytes: gone.reduce((n, p) => n + p.bytes, 0) };
  }

  // What an agent cleared last, back; a key saved again since keeps what it has now.
  function unclear(id) {
    writable(id);
    const aside = clearedDir(id);
    let at = 0;
    try { at = fs.statSync(aside).mtimeMs; } catch {}
    if (!at || Date.now() - at > 30 * 86400000) throw coded(404, "no_key", "Nothing that was cleared is left to bring back.");
    let back = 0, kept = 0;
    for (const f of fs.readdirSync(aside, { recursive: true, withFileTypes: true })) {
      if (!f.isFile()) continue;
      const from = path.join(f.parentPath ?? f.path, f.name), to = path.join(base(id), path.relative(aside, from));
      if (fs.existsSync(to)) { kept++; continue; }
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to);
      back++;
    }
    fs.rmSync(aside, { recursive: true, force: true });
    cache.clear();
    return { back, kept };
  }

  function copyShared(from, to) {
    const src = path.join(store.rootOf(from), DIR, "storage", "shared");
    if (!fs.existsSync(src)) return 0;
    fs.cpSync(src, path.join(store.rootOf(to), DIR, "storage", "shared"), { recursive: true, filter: (f) => f === src || /^[0-9a-f]{40}\.json$/.test(path.basename(f)) });
    return index(dirOf(to, "shared")).size;
  }

  function summary(id) {
    const part = (list) => ({ keys: list.reduce((n, k) => n + k.size, 0), bytes: list.reduce((n, k) => n + sum(k), 0) });
    return { personal: part(readers(id).map((w) => index(dirOf(id, "personal", w)))), shared: part([index(dirOf(id, "shared"))]), limit: TOTAL_MAX };
  }

  return { get, set, remove, list, clear, unclear, copyShared, summary };
}
