// OpenRender dashboards on the server: the documents (lib/dash-files.mjs says where each lives), writes in
// batches (all or none, update merging at every depth), uploads, running a dataset's source (lib/dash-sources.mjs),
// saved rows, hand edits to the page's words, what the open page reported back, and versions.
//
//   write(id, writes, {author, client})   writes: [{op: set | update | delete, path, data}]
//       paths: dash/meta, dash/params, dash/look, dash/settings, datasets/<id>, files/<name> (data {text}),
//       data/<collection>/<doc> (a saved row). update merges objects at every depth; {"__delete__": true} removes
//       a key. Nothing is written unless every write is good.
//   run(id, dataset, {params, source?, text?, viewer})   {status, columns, rows, truncated, message, value?}
//   rowWrite(id, {op, path, data}, author)                the page's saves (db.collection(path).add, db.doc().set)
//   pencil(id, {file, edits}, author)                     hand edits from the pencil (viewer/dash-html.js)
//   report(id, {check?, runs?, page?, seq})               what the open page found; waitReport(id, {ms, after})
//   versions(id), version(id, v), restore(id, v, author)  one version a minute, every author named

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { StoreError } from "./store.mjs";
import {
  DASH_DIR, DATASETS_DIR, FILES_DIR, BLOBS_DIR, ROWS_DIR, REPORT_DIR, DASH_DOCS, FILE_NAME, writeAtomic, readDocs, dashKey,
  DRAFTS_DIR, DRAFT_ID, FORMATS, readDrafts,
} from "./dash-files.mjs";
import { writeAll } from "./atomic.mjs";
import { runSource, reachOf, KINDS, DATASET_ID, toCsv, formatOfName } from "./dash-sources.mjs";
import { pencilEdits, PencilError } from "../viewer/dash-html.js";
import { textHash } from "../viewer/board-source.js";

const VERSION_MS = 60 * 1000;
const MAX_VERSIONS = 300;
const MAX_ROWS_READ = 1000;
const ROW_PART = /^[A-Za-z0-9_\-.~:@+]{1,128}$/;
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const rid = (p, n = 8) => p + [...crypto.randomBytes(n)].map((b) => B58[b % 58]).join("");
const now = () => new Date().toISOString();
const readJson = (f, fb = null) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return fb; } };
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

// A viewer's key under data/users/: the person's name or the agent's, as letters and digits.
export const viewerKey = (author) => {
  const base = String(author?.name || "you").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "you";
  return author?.kind === "agent" ? `agent-${base}` : base;
};

// update: objects merge at every depth, {"__delete__": true} removes the key, anything else replaces.
export function deepMerge(base, patch) {
  if (!isObj(patch)) return patch;
  const out = isObj(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(patch)) {
    if (isObj(v) && v.__delete__ === true) { delete out[k]; continue; }
    out[k] = isObj(v) ? deepMerge(out[k], v) : v;
  }
  return out;
}
const dropDeletes = (v) => {
  if (!isObj(v)) return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) { if (isObj(x) && x.__delete__ === true) continue; out[k] = dropDeletes(x); }
  return out;
};

// A document path: {kind, name, rel (file inside the artifact), parts?}
export function docPath(p) {
  if (typeof p !== "string" || !p || p.includes("\0") || p.includes("\\") || p.includes("..")) throw new StoreError(400, `bad path ${JSON.stringify(p)}`);
  const parts = p.replace(/^\/+|\/+$/g, "").split("/");
  const [head, ...rest] = parts;
  // a draft's head, or a document under it: drafts/<id>/files/<name>, drafts/<id>/datasets/<id>, drafts/<id>/dash/params
  if (head === "drafts") {
    if (!rest.length || !DRAFT_ID.test(rest[0])) throw new StoreError(400, `a draft is drafts/<id>: ${JSON.stringify(p)}`);
    if (rest.length === 1) return { kind: "draft", name: rest[0], draft: rest[0], rel: `${DRAFTS_DIR}/${rest[0]}.json`, path: p };
    const inner = docPath(rest.slice(1).join("/"));
    if (!["file", "dataset"].includes(inner.kind) && !(inner.kind === "dash" && inner.name === "params")) throw new StoreError(400, `a draft holds files/<name>, datasets/<id> and dash/params, not ${JSON.stringify(rest.slice(1).join("/"))}`);
    return { ...inner, draft: rest[0], rel: `${DRAFTS_DIR}/${rest[0]}/${inner.rel.replace(/^project\//, "")}`, path: p };
  }
  if (head === "dash" && rest.length === 1 && DASH_DOCS.includes(rest[0])) return { kind: "dash", name: rest[0], rel: `${DASH_DIR}/${rest[0]}.json`, path: p };
  if (head === "datasets" && rest.length === 1) {
    if (!DATASET_ID.test(rest[0])) throw new StoreError(400, `a dataset id is up to 64 letters, digits, _ and -: ${JSON.stringify(rest[0])}`);
    return { kind: "dataset", name: rest[0], rel: `${DATASETS_DIR}/${rest[0]}.json`, path: p };
  }
  if (head === "files" && rest.length === 1) {
    if (!FILE_NAME.test(rest[0])) throw new StoreError(400, `a page file is a name like index.html, app.js or style.css: ${JSON.stringify(rest[0])}`);
    return { kind: "file", name: rest[0], rel: `${FILES_DIR}/${rest[0]}`, path: p };
  }
  if (head === "data") {
    if (parts.length < 2 || !parts.every((x) => ROW_PART.test(x))) throw new StoreError(400, `a saved rows path is parts of letters, digits and _ - . ~ : @ +: ${JSON.stringify(p)}`);
    return { kind: "row", parts, rel: `${ROWS_DIR}/${parts.join("/")}`, path: p };
  }
  throw new StoreError(400, `unknown path ${JSON.stringify(p)}: dash/meta, dash/params, dash/look, dash/settings, datasets/<id>, files/<name>, data/... or drafts/<id>/...`);
}

function checkDataset(d, id) {
  if (!isObj(d)) throw new StoreError(400, `datasets/${id} is an object: {title, description?, source}`);
  const s = d.source;
  if (!isObj(s)) throw new StoreError(400, `datasets/${id} needs a source: {kind: ${KINDS.join(" | ")}, ...}`);
  if (!KINDS.includes(s.kind)) throw new StoreError(400, `datasets/${id}: source.kind is one of ${KINDS.join(", ")}, not ${JSON.stringify(s.kind)}`);
  const need = { file: ["url"], sheet: ["artifact"], url: ["url"], sqlite: ["file", "query"], store: ["path"] }[s.kind];
  for (const k of need) if (typeof s[k] !== "string" || !s[k]) throw new StoreError(400, `datasets/${id}: a ${s.kind} source needs ${k}`);
  if (s.rules != null && !isObj(s.rules)) throw new StoreError(400, `datasets/${id}: source.rules is {name: rule}`);
  if (d.title != null && typeof d.title !== "string") throw new StoreError(400, `datasets/${id}: title is text`);
}

export function openDash({ store, sheets, emit = () => {}, user = "You" }) {
  // The person: the app's own (comments.user, renamed when a hosted request knows them better), or a name.
  const person = user && typeof user === "object" ? user : { name: String(user || "You").slice(0, 60), kind: "person" };
  const seqs = new Map();
  const agentWrote = new Map();     // id -> seq of the agent's last write
  const seen = new Map();           // id -> when an open page last reported
  const waiters = new Map();        // id -> [{after, resolve, timer}]
  const locks = new Map();

  function folder(id) {
    const a = store.get(id);
    if (a.type !== "data") throw new StoreError(400, `${id} is a ${a.type}; this works on dashboards`);
    return { a, dir: store.rootOf(id) };
  }
  function writable(id) {
    const r = folder(id);
    if (r.a.readOnly) throw new StoreError(403, `${id} is read-only; duplicate it to edit`);
    return r;
  }
  function authorOf(body = {}) {
    if (body.as === "agent") return { name: typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : "Agent", kind: "agent" };
    return { ...person };
  }
  const seq = (id) => seqs.get(id) || 0;
  const bump = (id) => { const s = seq(id) + 1; seqs.set(id, s); return s; };

  // ---------- reading

  function readReport(dir) {
    const out = {};
    for (const k of ["check", "runs", "page"]) { const v = readJson(path.join(dir, REPORT_DIR, `${k}.json`)); if (v) out[k] = v; }
    return out;
  }

  function read(id) {
    const { dir } = folder(id);
    const d = readDocs(dir);
    const hashes = {};
    for (const [k, t] of Object.entries(d.files)) hashes[k] = textHash(t);
    return { seq: seq(id), ...d, hashes, drafts: readDrafts(dir), report: readReport(dir), version: readIndex(dir).at(-1)?.id || null, user: viewerKey(person) };
  }

  // ---------- drafts: a format picked in Properties, or a remix of an earlier version, written beside the page

  // {kind, from?: a version's id}: a new draft (it replaces this person's earlier ones); from an earlier version it
  // starts as that version's page.
  function newDraft(id, { kind = "dashboard", from = null } = {}, author = person) {
    const { dir } = writable(id);
    if (!FORMATS[kind]) throw new StoreError(400, `kind is one of ${Object.keys(FORMATS).join(", ")}`);
    let seed = null;
    if (from) {
      const v = version(id, from);
      seed = v.docs;
    }
    for (const [did, d] of Object.entries(readDrafts(dir))) {
      if (d.head?.by?.name === author.name && d.head?.by?.kind === author.kind) dropDraft(id, dir, did);
    }
    const did = rid("d", 6);
    const head = { kind, format: FORMATS[kind], at: now(), by: { name: author.name, kind: author.kind }, authors: [], ...(from ? { from } : {}) };
    store.noteWrite(id, `${DRAFTS_DIR}/${did}.json`);
    writeAtomic(path.join(dir, DRAFTS_DIR, `${did}.json`), JSON.stringify(head, null, 2) + "\n");
    if (seed) {
      const cur = readDocs(dir);
      const base = path.join(dir, DRAFTS_DIR, did);
      for (const [n, t] of Object.entries(seed.files || {})) if (FILE_NAME.test(n)) writeAtomic(path.join(base, "files", n), t);
      for (const [k, d] of Object.entries(seed.datasets || {})) if (DATASET_ID.test(k) && JSON.stringify(d) !== JSON.stringify(cur.datasets[k])) writeAtomic(path.join(base, "datasets", `${k}.json`), JSON.stringify(d, null, 2) + "\n");
      if (seed.params && JSON.stringify(seed.params) !== JSON.stringify(cur.params)) writeAtomic(path.join(base, "dash", "params.json"), JSON.stringify(seed.params, null, 2) + "\n");
    }
    const s = bump(id);
    emit({ type: "changed", id, path: DASH_DIR, paths: [`drafts/${did}`], seq: s });
    return { id: did, path: `drafts/${did}`, ...head, seq: s };
  }
  function dropDraft(id, dir, did) {
    store.noteWrite(id, `${DRAFTS_DIR}/${did}.json`);
    try { fs.unlinkSync(path.join(dir, DRAFTS_DIR, `${did}.json`)); } catch {}
    try { fs.rmSync(path.join(dir, DRAFTS_DIR, did), { recursive: true, force: true }); } catch {}
  }
  function draftOf(dir, did) {
    if (!DRAFT_ID.test(String(did || ""))) throw new StoreError(400, "a draft's id is letters, digits, _ and -");
    const d = readDrafts(dir)[did];
    if (!d) throw new StoreError(404, `no draft ${did}: it was saved, discarded or replaced`);
    return d;
  }
  // Save: the draft's page becomes the dashboard's (its old page files go), with the sources and defaults the draft
  // changed; one version, naming everyone who wrote the draft.
  function saveDraft(id, did, author = person) {
    const { dir } = writable(id);
    const d = draftOf(dir, did);
    if (!d.files["index.html"]) throw new StoreError(409, "the draft has no page yet: the agent writes it to drafts/" + did + "/files/index.html");
    const cur = readDocs(dir);
    const writes = [];
    for (const [n, t] of Object.entries(d.files)) writes.push({ op: "set", path: `files/${n}`, data: { text: t } });
    for (const n of Object.keys(cur.files)) if (!(n in d.files)) writes.push({ op: "delete", path: `files/${n}` });
    for (const [k, v] of Object.entries(d.datasets)) writes.push({ op: "set", path: `datasets/${k}`, data: v });
    if (d.params) writes.push({ op: "set", path: "dash/params", data: d.params });
    const docs = prepare(dir, writes, author);
    const others = (d.head.authors || []).filter((a) => !(a.name === author.name && a.kind === author.kind));
    startVersion(dir, author, { draft: d.head.kind, others })();
    const { paths } = apply(id, dir, docs);
    dropDraft(id, dir, did);
    store.touch(id);
    const s = bump(id);
    const nv = readIndex(dir).at(-1)?.id || null;
    emit({ type: "changed", id, path: DASH_DIR, paths: [...paths, `drafts/${did}`], seq: s, version: nv });
    return { saved: did, kind: d.head.kind, version: nv, seq: s, paths };
  }
  function discardDraft(id, did) {
    const { dir } = writable(id);
    draftOf(dir, did);
    dropDraft(id, dir, did);
    const s = bump(id);
    emit({ type: "changed", id, path: DASH_DIR, paths: [`drafts/${did}`], seq: s });
    return { discarded: did, seq: s };
  }

  // ---------- writing

  function prepare(dir, writes, author) {
    if (!Array.isArray(writes) || !writes.length) throw new StoreError(400, "writes is a list: [{op: \"set\", path: \"datasets/sales\", data: {...}}]");
    if (writes.length > 500) throw new StoreError(400, "at most 500 writes at once");
    const docs = new Map();   // rel -> {p, value (undefined: delete)}
    const cur = (p) => {
      if (docs.has(p.rel)) return docs.get(p.rel).value;
      if (p.kind === "file") { try { return { text: fs.readFileSync(path.join(dir, p.rel), "utf8") }; } catch { return undefined; } }
      return readJson(path.join(dir, p.kind === "row" ? p.rel + ".json" : p.rel), undefined) ?? undefined;
    };
    writes.forEach((w, i) => {
      const where = `write ${i + 1}`;
      if (!isObj(w)) throw new StoreError(400, `${where} is {op, path, data}`);
      const op = w.op || "set";
      if (!["set", "update", "delete"].includes(op)) throw new StoreError(400, `${where}: op is set, update or delete`);
      const p = docPath(w.path);
      if (p.kind === "draft") throw new StoreError(400, `${where}: drafts/${p.name} is the draft's head, which the page keeps; write the draft's page to drafts/${p.name}/files/index.html`);
      if (p.draft && !fs.existsSync(path.join(dir, DRAFTS_DIR, `${p.draft}.json`))) throw new StoreError(409, `${where}: there is no draft ${p.draft}: it was saved, discarded or replaced. Nothing was written; the person can pick a format in Properties again`);
      if (p.kind === "row" && p.parts.length % 2 === 0) throw new StoreError(400, `${where}: ${w.path} names a collection; a saved row is a collection and a document id`);
      if (op === "delete") { docs.set(p.rel, { p, value: undefined }); return; }
      if (!isObj(w.data)) throw new StoreError(400, `${where}: data is an object${p.kind === "file" ? " ({text})" : ""}`);
      let value = op === "update" ? deepMerge(cur(p), w.data) : dropDeletes(w.data);
      if (p.kind === "file") {
        if (typeof value.text !== "string") throw new StoreError(400, `${where}: a file is {text}`);
        if (value.text.length > 4 << 20) throw new StoreError(400, `${where}: a page file is at most 4 MB`);
        value = { text: value.text };
      }
      if (p.kind === "dataset") {
        checkDataset(value, p.name);
        const before = cur(p);
        // the sources it had before stay with it when a writer leaves them out
        if (before?.earlier && !("earlier" in w.data) && !author.restoring) value = { ...value, earlier: before.earlier };
        if (JSON.stringify(before?.source) !== JSON.stringify(value.source) && !w.data.updated && !author.restoring) {
          value = { ...value, updated: { at: now(), by: author.name } };
          // a source saved over by hand keeps the last few it replaced, for Restore
          if (before?.source && author.kind === "person" && before.source.kind !== "file") value.earlier = [{ at: before.updated?.at || now(), by: before.updated?.by || null, source: before.source }, ...(before.earlier || [])].slice(0, 8);
        }
      }
      if (p.kind === "dash" && p.name === "params") for (const [k, v] of Object.entries(value)) {
        const okv = v == null || ["string", "number", "boolean"].includes(typeof v) || (Array.isArray(v) && v.every((x) => x == null || ["string", "number", "boolean"].includes(typeof x)));
        if (!okv) throw new StoreError(400, `${where}: a filter's default is text, a number, true/false, null or a list of those (${k})`);
      }
      if (p.kind === "dash" && p.name === "meta" && value.title != null && typeof value.title !== "string") throw new StoreError(400, `${where}: dash/meta title is text`);
      if (p.kind === "row") value = { ...value };
      if (JSON.stringify(value).length > 8 << 20) throw new StoreError(413, `${where} is too large`);
      docs.set(p.rel, { p, value });
    });
    return docs;
  }

  function apply(id, dir, docs) {
    const paths = [];
    let rows = false;
    for (const [rel, { p, value }] of docs) {
      const file = path.join(dir, p.kind === "row" ? rel + ".json" : rel);
      store.noteWrite(id, p.kind === "row" ? rel + ".json" : rel);
      if (value === undefined) { try { fs.unlinkSync(file); } catch {} }
      else if (p.kind === "file") writeAtomic(file, value.text);
      else writeAtomic(file, JSON.stringify(value, null, 2) + "\n");
      paths.push(p.path);
      if (p.kind === "row") rows = true;
    }
    return { paths, rows };
  }

  // A saved row's write with data/users/me as the writer's own place, and nobody else's.
  function ownRow(w, author) {
    if (!isObj(w) || typeof w.path !== "string") return w;
    const parts = rowsPath(w.path.replace(/^\/+|\/+$/g, "").split("/"), author);
    if (parts[0] !== "data") return w;
    if (parts[1] === "users" && parts.length >= 3 && parts[2] !== viewerKey(author)) throw new StoreError(403, "Nothing was written: under data/users/ each viewer writes only their own rows");
    return { ...w, path: parts.join("/") };
  }

  function write(id, writes, { author = person, client } = {}) {
    const { dir } = writable(id);
    if (Array.isArray(writes)) writes = writes.map((w) => ownRow(w, author));
    if (Array.isArray(writes) && writes.some((w) => typeof w?.path === "string" && ownPath(w.path.split("/"), author))) adoptRows(id, dir, author);
    const docs = prepare(dir, writes, author);
    // a draft's documents are no change to the dashboard: no version until the draft is saved
    const content = [...docs.values()].some(({ p }) => p.kind !== "row" && !p.draft);
    const drafted = new Set([...docs.values()].map(({ p }) => p.draft).filter(Boolean));
    const start = content ? startVersion(dir, author) : null;
    start?.();
    const { paths } = apply(id, dir, docs);
    // each draft written keeps who wrote it, for the version its Save makes
    for (const did of drafted) {
      const f = path.join(dir, DRAFTS_DIR, `${did}.json`);
      const head = readJson(f, null);
      if (!head) continue;
      const list = Array.isArray(head.authors) ? head.authors : [];
      if (!list.some((a) => a.name === author.name && a.kind === author.kind)) list.push({ name: author.name, kind: author.kind });
      writeAtomic(f, JSON.stringify({ ...head, authors: list, updatedAt: now() }, null, 2) + "\n");
    }
    const version = content ? readIndex(dir).at(-1)?.id || null : null;
    store.touch(id);
    const s = bump(id);
    if (author.kind === "agent" && (content || drafted.size)) agentWrote.set(id, s);
    // dash/meta's title is the artifact's title
    const meta = docs.get(`${DASH_DIR}/meta.json`);
    if (meta?.value?.title && meta.value.title.trim() && meta.value.title !== store.get(id).title) {
      try { const a = store.update(id, { title: meta.value.title }); emit({ type: "renamed", id, title: a.title }); } catch {}
    }
    emit({ type: "changed", id, path: DASH_DIR, paths, seq: s, version, ...(client ? { client } : {}) });
    return { seq: s, paths, version, hashes: Object.fromEntries([...docs.values()].filter(({ p, value }) => p.kind === "file" && value).map(({ p, value }) => [p.name, textHash(value.text)])) };
  }

  // The artifact's title changed by hand or by an agent: dash/meta follows.
  function syncTitle(id) {
    try {
      const { a, dir } = folder(id);
      const f = path.join(dir, DASH_DIR, "meta.json");
      const m = readJson(f, {}) || {};
      if (m.title === a.title) return;
      m.title = a.title;
      store.noteWrite(id, `${DASH_DIR}/meta.json`);
      writeAtomic(f, JSON.stringify(m, null, 2) + "\n");
    } catch {}
  }

  // ---------- uploads: project/blobs/<hash>, named /_blob/<hash>

  function upload(id, name, buf) {
    const { dir } = writable(id);
    if (!Buffer.isBuffer(buf) || !buf.length) throw new StoreError(400, "the file is empty");
    const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 32);
    const file = path.join(dir, BLOBS_DIR, hash);
    if (!fs.existsSync(file)) { store.noteWrite(id, `${BLOBS_DIR}/${hash}`); writeAtomic(file, buf); }
    const clean = String(name || "file").replace(/[\\/:*?"<>|\0]+/g, "_").slice(0, 120) || "file";
    return { url: `/_blob/${hash}`, hash, name: clean, size: buf.length, format: formatOfName(clean) || "text" };
  }

  function blobOf(dir, url) {
    const m = /(?:^|\/)_blob\/([0-9a-f]{32})\b/.exec(String(url || ""));
    if (!m) return null;
    try { return fs.readFileSync(path.join(dir, BLOBS_DIR, m[1])); } catch { return null; }
  }
  function blobFile(id, hash) {
    if (!/^[0-9a-f]{32}$/.test(hash)) return null;
    try { const f = path.join(store.rootOf(id), BLOBS_DIR, hash); return fs.existsSync(f) ? f : null; } catch { return null; }
  }

  // ---------- saved rows

  // data/users/me/... is each viewer's own.
  function rowsPath(parts, viewer) {
    if (parts[0] === "data" && parts[1] === "users" && parts.length >= 3) {
      if (parts[2] === "me") return ["data", "users", viewerKey(viewer), ...parts.slice(3)];
    }
    return parts;
  }

  // Where the person's own rows were kept under the whole address an email sign-up once had for a name: data/users/
  // jane-example-com for who is jane now. A key is cut at 40 characters, so a long one may lack its end.
  function olderKeys(dir, viewer) {
    if (viewer?.kind === "agent") return [];
    const key = viewerKey(viewer);
    let names = [];
    try { names = fs.readdirSync(path.join(dir, ROWS_DIR, "data", "users"), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch {}
    return names.filter((n) => n.startsWith(`${key}-`) && (n.length >= 39 || /^[a-z0-9-]+-[a-z]{2,}$/.test(n.slice(key.length + 1)))).sort();
  }
  const ownPath = (parts, viewer) => parts[0] === "data" && parts[1] === "users" && parts.length > 3 && parts[2] === viewerKey(viewer);
  // Before the person's own rows are written, the older ones move in beside them; a row saved again since stays.
  function adoptRows(id, dir, viewer) {
    const users = path.join(dir, ROWS_DIR, "data", "users");
    const list = [];
    for (const old of olderKeys(dir, viewer)) {
      for (const f of fs.readdirSync(path.join(users, old), { recursive: true })) {
        if (!f.endsWith(".json") || path.basename(f).startsWith(".")) continue;
        const from = path.join(users, old, f), to = path.join(users, viewerKey(viewer), f);
        if (!fs.existsSync(to) && !list.some((x) => x.file === to)) list.push({ file: to, data: fs.readFileSync(from) });
        list.push({ file: from, data: null });
      }
    }
    for (const { file } of list) store.noteWrite(id, path.relative(dir, file).split(path.sep).join("/"));
    if (list.length) writeAll(list);
  }

  function storeRows(dir, p, viewer) {
    let raw = String(p).replace(/^\/+|\/+$/g, "").split("/");
    if (raw[0] !== "data") raw = ["data", ...raw];
    const parts = rowsPath(raw, viewer);
    if (parts[0] !== "data" || !parts.every((x) => ROW_PART.test(x))) throw new Error(`a saved rows path starts with data/ and has parts of letters, digits and _ - . ~ : @ +`);
    if (parts.length === 3 && parts[1] === "users") throw new Error("data/users/me itself is no source; name a collection under it");
    // the folders it is read from, the first one's row winning
    const bases = [parts, ...(ownPath(parts, viewer) ? olderKeys(dir, viewer).map((k) => [...parts.slice(0, 2), k, ...parts.slice(3)]) : [])].map((x) => path.join(dir, ROWS_DIR, ...x));
    if (parts.length % 2 === 1) {
      const v = bases.map((b) => readJson(b + ".json", null)).find(Boolean);
      const rows = v ? [{ id: parts.at(-1), ...v }] : [];
      return { columns: rows.length ? Object.keys(rows[0]) : ["id"], rows, truncated: false };
    }
    const at = new Map();   // row id -> its file
    for (const b of bases) { try { for (const f of fs.readdirSync(b)) if (f.endsWith(".json") && !f.startsWith(".") && !at.has(f.slice(0, -5))) at.set(f.slice(0, -5), path.join(b, f)); } catch {} }
    const names = [...at.keys()].sort();
    const truncated = names.length > MAX_ROWS_READ;
    const rows = names.slice(0, MAX_ROWS_READ).map((n) => ({ id: n, ...(readJson(at.get(n), {}) || {}) }));
    const columns = ["id"];
    for (const r of rows) for (const k of Object.keys(r)) if (!columns.includes(k)) columns.push(k);
    return { columns, rows, truncated };
  }

  function rowWrite(id, body = {}, author = person) {
    const { dir } = writable(id);
    const op = body.op || "set";
    let parts = String(body.path || "").replace(/^\/+|\/+$/g, "").split("/");
    if (parts[0] !== "data") parts = ["data", ...parts];
    if (parts.length < 2 || !parts[1]) throw new StoreError(400, "a saved row's path is a collection, like notes or users/me/notes");
    parts = rowsPath(parts, author);
    if (op === "add") {
      if (parts.length % 2 !== 0) throw new StoreError(400, "add takes a collection's path, like notes or users/me/notes");
      parts = [...parts, `${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`];
    }
    if (!["add", "set", "update", "delete"].includes(op)) throw new StoreError(400, "op is add, set, update or delete");
    const r = write(id, [{ op: op === "add" ? "set" : op, path: parts.join("/"), data: body.data }], { author, client: body.client });
    return { ...r, id: parts.at(-1), path: parts.join("/") };
  }

  // ---------- running a source

  // Only what the dashboard holds runs. from: the saved source of a version's id or of "draft:<id>" (a page shown as it
  // was, a draft beside the page), where it has its own. source: one being edited, to test before it is saved: it may
  // ask differently, but reach only what a saved source of this dashboard already does. Anything new is saved first,
  // where it is seen, named and kept, so a request alone can't make this server read a sheet or an address for it.
  async function run(id, dsId, { params = {}, source = null, text = null, viewer = person, from = null } = {}) {
    const { dir } = folder(id);
    const d = readDocs(dir);
    const other = from ? (String(from).startsWith("draft:") ? readDrafts(dir)[String(from).slice(6)]?.datasets : version(id, String(from)).docs?.datasets) : null;
    const ds = (other && Object.hasOwn(other, dsId) ? other[dsId] : null) || (Object.hasOwn(d.datasets, dsId) ? d.datasets[dsId] : null);
    if (source) {
      const saved = [d, ...Object.values(readDrafts(dir))].flatMap((x) => Object.values(x?.datasets || {})).flatMap((x) => [x?.source, ...(Array.isArray(x?.earlier) ? x.earlier.map((e) => e?.source) : [])]);
      const to = reachOf(source);
      if (to && !saved.some((s) => reachOf(s) === to)) throw new StoreError(403, "This reads from somewhere the dashboard doesn't read from yet. Save it first, then it can be tested.");
    }
    if (!ds && !source) return { status: "missing", columns: [], rows: [], truncated: false, message: `no dataset ${dsId}` };
    const src = source || ds.source;
    const r = await runSource(src, {
      params: isObj(params) ? params : {}, defaults: d.params || {},
      readBlob: (url) => blobOf(dir, url),
      readText: text,
      sheetRows: async (artifact, q) => {
        if (!sheets) throw new Error("sheets can't be read here");
        let a;
        try { a = store.get(artifact); } catch { throw new Error(`no sheet ${artifact}`); }
        if (a.type !== "sheet") throw new Error(`${artifact} is a ${a.type}, not a sheet`);
        try { return sheets.rows(artifact, q); } catch (e) { throw new Error(e.message); }
      },
      storeRows: async (p) => storeRows(dir, p, viewer),
    });
    return { ...r, at: now() };
  }

  async function csvOf(id, dsId, opts) {
    const r = await run(id, dsId, opts);
    if (r.status !== "ok") throw new StoreError(400, r.message || "the source didn't load");
    return toCsv(r.columns, r.rows);
  }

  // ---------- the pencil: hand edits to the page's words

  function pencil(id, { file = "index.html", edits } = {}, author = person, client) {
    const { dir } = writable(id);
    if (!FILE_NAME.test(file)) throw new StoreError(400, "file is a page file, like index.html");
    let text;
    try { text = fs.readFileSync(path.join(dir, FILES_DIR, file), "utf8"); } catch { throw new StoreError(404, `no file ${file}`); }
    let out;
    try { out = pencilEdits(text, edits); } catch (e) { if (e instanceof PencilError) { const err = new StoreError(409, e.message); err.data = { hash: textHash(text) }; throw err; } throw e; }
    if (out.text === text) return { hash: textHash(text), outers: out.outers, unchanged: true };
    const r = write(id, [{ op: "set", path: `files/${file}`, data: { text: out.text } }], { author, client });
    return { ...r, hash: textHash(out.text), outers: out.outers };
  }

  // ---------- what the page reported

  function report(id, body = {}) {
    const { dir } = folder(id);
    seen.set(id, Date.now());
    if (body.hello) return { ok: true };
    const wrote = [];
    for (const k of ["check", "runs", "page"]) {
      if (!(k in body)) continue;
      const f = path.join(dir, REPORT_DIR, `${k}.json`);
      store.noteWrite(id, `${REPORT_DIR}/${k}.json`);
      if (body[k] == null) { try { fs.unlinkSync(f); } catch {} }
      else {
        // showing: the version the page described: the dashboard itself, or drafts/<id>
        const showing = typeof body.showing === "string" && /^(published|drafts\/[A-Za-z0-9_-]{1,40}|versions\/[A-Za-z0-9_-]{1,40})$/.test(body.showing) ? body.showing : "published";
        const v = { ...body[k], showing, seq: Number(body.seq) || 0, at: body[k].at || now() };
        const t = JSON.stringify(v, null, 1);
        if (t.length > 2 << 20) continue;
        writeAtomic(f, t);
      }
      wrote.push(k);
    }
    const list = waiters.get(id) || [];
    const rep = readReport(dir);
    for (const w of [...list]) if (ready(rep, w.after)) { list.splice(list.indexOf(w), 1); clearTimeout(w.timer); w.resolve(answer(id, rep, true)); }
    return { ok: true, wrote };
  }
  const settled = (c) => c && ["passed", "failed", "still_loading"].includes(c.state);
  const ready = (rep, after) => settled(rep.check) && (rep.check.seq || 0) >= after;
  function answer(id, rep, fresh) {
    const open = Date.now() - (seen.get(id) || 0) < 45000;
    return { ...rep, fresh, open, waitedFor: agentWrote.get(id) || 0, seq: seq(id) };
  }
  function waitReport(id, { ms = 0, after = null, signal } = {}) {
    const { dir } = folder(id);
    const want = after ?? agentWrote.get(id) ?? 0;
    const rep = readReport(dir);
    if (ready(rep, want)) return Promise.resolve(answer(id, rep, true));
    if (!(ms > 0)) return Promise.resolve(answer(id, rep, false));
    return new Promise((resolve) => {
      const w = { after: want, resolve, timer: null };
      const list = waiters.get(id) || [];
      list.push(w);
      waiters.set(id, list);
      const done = () => { const l = waiters.get(id) || []; const k = l.indexOf(w); if (k >= 0) l.splice(k, 1); resolve(answer(id, readReport(dir), false)); };
      w.timer = setTimeout(done, ms);
      signal?.addEventListener("abort", () => { clearTimeout(w.timer); done(); });
    });
  }

  // ---------- versions: .dash-history/index.json and one snapshot per version (the documents, not rows or reports)

  const histDir = (dir) => path.join(dir, ".dash-history");
  const readIndex = (dir) => { const v = readJson(path.join(histDir(dir), "index.json"), []); return Array.isArray(v) ? v : []; };
  const writeIndex = (dir, index) => writeAtomic(path.join(histDir(dir), "index.json"), JSON.stringify(index, null, 1));
  const snapshot = (dir) => { const d = readDocs(dir); return JSON.stringify({ meta: d.meta, params: d.params, look: d.look, settings: d.settings, datasets: d.datasets, files: d.files }); };

  function startVersion(dir, author, extra = {}) {
    const last = readIndex(dir).at(-1);
    const { others = [], ...keep } = extra;
    extra = keep;
    const need = !(last && !extra.restoredFrom && !last.restoredFrom && !extra.draft && !last.draft && Date.now() - Date.parse(last.at) < VERSION_MS);
    const snap = need && last ? snapshot(dir) : null;
    return () => {
      const index = readIndex(dir);
      const t = now();
      fs.mkdirSync(histDir(dir), { recursive: true });
      if (need) {
        const l = index.at(-1);
        if (l && snap) writeAtomic(path.join(histDir(dir), `${l.id}.json`), snap);
        index.push({ id: rid("v", 6), at: t, startedAt: t, author: { name: author.name, kind: author.kind }, authors: [{ name: author.name, kind: author.kind }, ...others.map((a) => ({ name: a.name, kind: a.kind }))], ...extra });
        while (index.length > MAX_VERSIONS) { const old = index.shift(); try { fs.unlinkSync(path.join(histDir(dir), `${old.id}.json`)); } catch {} }
      } else {
        const v = index.at(-1);
        v.at = t;
        const list = Array.isArray(v.authors) && v.authors.length ? v.authors : [v.author];
        if (!list.some((a) => a.name === author.name && a.kind === author.kind)) list.push({ name: author.name, kind: author.kind });
        v.authors = list;
      }
      writeIndex(dir, index);
    };
  }

  function versions(id) {
    const { dir } = folder(id);
    return readIndex(dir).slice().reverse().map((v, k) => ({ ...v, current: k === 0 }));
  }
  function version(id, vid) {
    const { dir } = folder(id);
    const index = readIndex(dir);
    const k = index.findIndex((v) => v.id === vid);
    if (k < 0) throw new StoreError(404, `no version ${vid}`);
    if (k === index.length - 1) { const d = readDocs(dir); return { ...index[k], current: true, docs: d }; }
    const docs = readJson(path.join(histDir(dir), `${vid}.json`), null);
    if (!docs) throw new StoreError(404, `version ${vid} has no saved copy`);
    return { ...index[k], current: false, docs };
  }
  function restore(id, vid, author = person) {
    const { dir } = writable(id);
    const v = version(id, vid);
    if (v.current) return { restored: vid, version: vid, unchanged: true };
    const old = v.docs;
    const cur = readDocs(dir);
    const writes = [];
    for (const k of DASH_DOCS) {
      if (old[k] && Object.keys(old[k]).length) writes.push({ op: "set", path: `dash/${k}`, data: old[k] });
      else if (cur[k]) writes.push({ op: "delete", path: `dash/${k}` });
    }
    for (const [k, d] of Object.entries(old.datasets || {})) writes.push({ op: "set", path: `datasets/${k}`, data: d });
    for (const k of Object.keys(cur.datasets)) if (!old.datasets?.[k]) writes.push({ op: "delete", path: `datasets/${k}` });
    for (const [k, t] of Object.entries(old.files || {})) writes.push({ op: "set", path: `files/${k}`, data: { text: t } });
    for (const k of Object.keys(cur.files)) if (!(k in (old.files || {}))) writes.push({ op: "delete", path: `files/${k}` });
    const docs = prepare(dir, writes, { ...author, restoring: true });
    // a restore keeps each dataset as it was, updated times included
    for (const [k, d] of Object.entries(old.datasets || {})) { const e = docs.get(`${DATASETS_DIR}/${k}.json`); if (e) e.value = d; }
    startVersion(dir, author, { restoredFrom: vid })();
    const { paths } = apply(id, dir, docs);
    store.touch(id);
    const s = bump(id);
    if (author.kind === "agent") agentWrote.set(id, s);
    const nv = readIndex(dir).at(-1)?.id || null;
    emit({ type: "changed", id, path: DASH_DIR, paths, seq: s, version: nv });
    return { restored: vid, version: nv, seq: s };
  }

  return {
    person, authorOf, read, write, syncTitle, upload, blobFile, run, csvOf, rowWrite, pencil, report, waitReport, newDraft, saveDraft, discardDraft,
    versions, version, restore, viewerKey, seq, key: (id) => dashKey(folder(id).dir),
    lastAgentWrite: (id) => agentWrote.get(id) || 0,
  };
}
