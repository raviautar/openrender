// OpenRender dashboards on the server: the documents (lib/dash-files.mjs says where each lives), writes in
// batches (all or none, update merging at every depth), uploads, running a dataset's source (lib/dash-sources.mjs),
// saved rows, hand edits to the page's words, what the open page reported back, and versions.
//
//   write(id, writes, {author, client})   writes: [{op: set | update | delete, path, data}]
//       paths: dash/meta, dash/params, dash/look, dash/settings, datasets/<id>, files/<name> (data {text}),
//       data/<collection>/<doc> (a saved row). update merges objects at every depth; {"__delete__": true} removes
//       a key. Nothing is written unless every write is good. A write may carry base, the hash of what its writer
//       read (read().bases): when the document changed since, the batch is refused (409). One under a draft may carry
//       merged, the hash of the dashboard's own document whose changes it now holds.
//   newDraft, saveDraft, discardDraft, restoreDraft       a draft remembers the dashboard it began from, so Save
//       brings in only what the draft changed, and asks (409) about what changed on both sides
//   run(id, dataset, {params, source?, text?, viewer})   {status, columns, rows, truncated, message, value?}
//   rowWrite(id, {op, path, data}, author)                the page's saves (db.collection(path).add, db.doc().set)
//   pencil(id, {file, edits}, author)                     hand edits from the pencil (viewer/dash-html.js)
//   report(id, {check?, runs?, page?, seq})               what the open page found; waitReport(id, {ms, after}); seqOf(id): the last write's number
//   versions(id), version(id, v), restore(id, v, author)  one version a minute, every author named

import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { alone, marked, named, thin, within } from "./version-mark.mjs";
import { StoreError } from "./store.mjs";
import {
  DASH_DIR, DATASETS_DIR, FILES_DIR, BLOBS_DIR, ROWS_DIR, REPORT_DIR, DASH_DOCS, FILE_NAME, writeAtomic, readDoc as docIn, readDocs, dashKey, replaces,
  DRAFTS_DIR, DRAFT_ID, FORMATS, readDrafts, isStarter,
} from "./dash-files.mjs";
import { writeAll, readIf, readVersionIndex, diskError } from "./atomic.mjs";
import { contentHash, sameBase, NONE } from "./base.mjs";
import { csvFile } from "../viewer/sheet-io.js";
import { runSource, reachOf, KINDS, DATASET_ID, MAX_ROWS, toCsv, formatOfName } from "./dash-sources.mjs";
import { listAt, placeRows, placeCells, restOf } from "./sheet-place.mjs";
import { KEPT_MARK, PARTS_MARK, ABOVE_MARK, keepsOf, countsAgain, dashOf } from "./turn-sheet.mjs";
import { goesOn } from "../viewer/sheet-ops.js";
import { pencilEdits, PencilError } from "../viewer/dash-html.js";
import { textHash } from "../viewer/board-source.js";
import { turns } from "./turns.mjs";
import { own } from "../viewer/own.js";
import { namedLook } from "../viewer/dash-looks.js";
import { cutRows } from "../viewer/dash-page.js";
import { LOOK_NOW } from "../viewer/ds-compile.js";

const VERSION_MS = 60 * 1000;
const MAX_VERSIONS = 300;
const MAX_KEPT = 10;              // drafts discarded or replaced, kept to bring back
const ADDED_ROW = /^[0-9a-z]{8,9}-(?:[0-9a-f]{6}|[0-9a-f]{16})$/;   // the id add gives a saved row: when, then at random
const ROW_PART = /^(?!\.{1,2}$)[A-Za-z0-9_\-.~:@+]{1,128}$/;   // never . or .., which lead out of the folder
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const rid = (p, n = 8) => p + [...crypto.randomBytes(n)].map((b) => B58[b % 58]).join("");
const now = () => new Date().toISOString();
const readJson = (f, fb = null) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return fb; } };
const json = (v) => JSON.stringify(v, null, 2) + "\n";
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

// The same writer: there is one person, whatever they were called then (an email sign-up once had the whole address for
// a name), and an agent goes by its name.
const sameAuthor = (a, b) => a?.kind === b?.kind && (a?.kind === "person" || a?.name === b?.name);
const authorsWith = (list, author) => (list.some((a) => sameAuthor(a, author)) ? list : [...list, { name: author.name, kind: author.kind }]);

// A document as the text its hash is taken of: a file's own text, else its JSON with the keys in order. When a dataset
// was updated, and the sources it had before, aren't part of what it says.
const stable = (v) => (Array.isArray(v) ? v.map(stable) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])])) : v);
class Broken { constructor(bad) { Object.assign(this, bad); } }   // a document whose file can't be read: {text, why}
function docText(p, value) {
  if (value instanceof Broken) return value.text;
  if (value == null && p.kind === "dash" && !p.draft && (p.name === "meta" || p.name === "params")) value = {};
  if (value == null) return null;
  if (p.kind === "file") return typeof value === "string" ? value : value.text;
  if (p.kind === "dataset") { const { updated, earlier, ...rest } = value; value = rest; }
  return JSON.stringify(stable(value));
}
// {path: hash} of every document in docs (readDocs, a version's, or a draft's with its prefix).
function basesOf(docs, prefix = "") {
  const out = {};
  const put = (path, v) => { const t = docText(docPath(prefix + path), v); if (t != null) out[prefix + path] = contentHash(t); };
  for (const k of DASH_DOCS) if (k in docs) put(`dash/${k}`, docs[k]);
  for (const [k, v] of Object.entries(docs.datasets || {})) if (DATASET_ID.test(k)) put(`datasets/${k}`, v);
  for (const [k, v] of Object.entries(docs.files || {})) if (FILE_NAME.test(k)) put(`files/${k}`, v);
  return out;
}

// A viewer's key under data/users/: the person's name or the agent's, as letters and digits.
// The sheet a dashboard was made from by Turn into while that still counted the sheet's total rows as rows, or null. Its
// page works the numbers out with files/parts.js as it was written then (lib/turn-sheet.mjs), which one made since has
// otherwise: it leaves the totals out with kept().
export function oldSheet({ files = {}, datasets = {} }) {
  const parts = files["parts.js"] || "";
  if (!parts.startsWith("// The parts this page is drawn with.") || /\bfunction kept\(/.test(parts) || !/<script src="parts\.js">/.test(files["index.html"] || "")) return null;
  return Object.values(datasets).find((d) => d?.source?.kind === "sheet" && typeof d.source.artifact === "string")?.source.artifact || null;
}

export const viewerKey = (author) => {
  const base = String(author?.name || "you").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "you";
  return author?.kind === "agent" ? `agent-${base}` : base;
};

// update: objects merge at every depth, {"__delete__": true} removes the key, anything else replaces.
export function deepMerge(base, patch) {
  if (!isObj(patch)) return patch;
  const out = new Map(isObj(base) ? Object.entries(base) : []);
  for (const [k, v] of Object.entries(patch)) {
    if (isObj(v) && v.__delete__ === true) { out.delete(k); continue; }
    out.set(k, isObj(v) ? deepMerge(out.get(k), v) : v);
  }
  return Object.fromEntries(out);
}
const dropDeletes = (v) => {
  if (!isObj(v)) return v;
  return Object.fromEntries(Object.entries(v).filter(([, x]) => !(isObj(x) && x.__delete__ === true)).map(([k, x]) => [k, dropDeletes(x)]));
};

// A document path: {kind, name, rel (file inside the artifact), parts?}
export function docPath(p) {
  if (typeof p !== "string" || !p || p.includes("\0") || p.includes("\\") || p.includes("..")) throw new StoreError(400, p == null || p === "" ? "path is needed, like files/index.html or datasets/sales" : `bad path ${JSON.stringify(p)}`);
  const parts = p.replace(/^\/+|\/+$/g, "").split("/");
  const [head, ...rest] = parts;
  // a draft's head, or a document under it: drafts/<id>/files/<name>, drafts/<id>/datasets/<id>, drafts/<id>/dash/params
  if (head === "drafts") {
    if (!rest.length || !DRAFT_ID.test(rest[0])) throw new StoreError(400, `a draft is drafts/<id>: ${JSON.stringify(p)}`);
    if (rest.length === 1) return { kind: "draft", name: rest[0], draft: rest[0], rel: `${DRAFTS_DIR}/${rest[0]}.json`, path: p };
    const inner = docPath(rest.slice(1).join("/"));
    if (!["file", "dataset"].includes(inner.kind) && !(inner.kind === "dash" && inner.name === "params")) throw new StoreError(400, `a draft holds files/<name>, datasets/<id> and dash/params, not ${JSON.stringify(rest.slice(1).join("/"))}`);
    return { ...inner, draft: rest[0], inner: inner.path, rel: `${DRAFTS_DIR}/${rest[0]}/${inner.rel.replace(/^project\//, "")}`, path: p };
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
  if (s.columns != null && !(Array.isArray(s.columns) && s.columns.length && s.columns.every((c) => typeof c === "string" && c))) throw new StoreError(400, `datasets/${id}: source.columns is the names of its columns, in order: ["Region", "Sales"]`);
  if (s.labels != null && !(Array.isArray(s.labels) && typeof s.range === "string" && s.labels.every((l) => isObj(l) && typeof l.text === "string" && l.text && [l.at, l.value].every((x) => Array.isArray(x) && x.length === 2 && x.every((n) => Number.isInteger(n) && n >= 0))))) throw new StoreError(400, `datasets/${id}: source.labels needs range and is a list of {text: "Target", at: [0, 0], value: [0, 1]}, with row and column counted from its first cell`);
  if (s.until != null && !["gap", "gaps", "list"].includes(s.until)) throw new StoreError(400, `datasets/${id}: source.until is "gap" (read to the first empty row), "gaps" (on past an empty row between groups of the same rows), "list" (to the first empty row or the total) or left out`);
  if (s.more != null && !(s.kind === "file" && Array.isArray(s.more) && s.more.length <= 1000 && s.more.every((f) => isObj(f) && typeof f.url === "string" && f.url))) throw new StoreError(400, `datasets/${id}: source.more is for a file source: the later files of the same rows, [{url, name, format?}], read after url`);
  if (s.key != null && !(Array.isArray(s.key) && s.key.length && s.key.every((c) => typeof c === "string" && c))) throw new StoreError(400, `datasets/${id}: source.key is the columns that tell a row apart, ["date", "project"]: a later file's row with the same ones takes the earlier one's place`);
  if (s.rules != null && !isObj(s.rules)) throw new StoreError(400, `datasets/${id}: source.rules is {name: rule}`);
  if (d.title != null && typeof d.title !== "string") throw new StoreError(400, `datasets/${id}: title is text`);
}

// systemLook(id, number): a design system's look (lib/ds.mjs lookOf), for a dashboard linked to it with that number of a look.
// Turns for the addresses dashboards read, in this process for everyone it serves (the hosted site): a reading takes 15 s at
// most and holds up to 5 MB of text and its rows, so a few at a time. A page asks for all it shows at once: many may wait.
const addressTurns = turns({ all: 4, mine: 3, allWaiting: 120, mineWaiting: 40, wait: 45000, full: "Too many addresses are being read just now; try again in a minute.", late: "The addresses before this one are slow; try again in a minute." });
export function openDash({ store, sheets, emit = () => {}, user = "You", systemLook = null, maxRows = MAX_ROWS, manyPeople = false }) {
  const pageTurn = {}, pictureTurn = {};       // whose turns: the person's page, and the page the server's own browser takes a picture of
  // The person: the app's own (comments.user, renamed when a hosted request knows them better), or a name.
  const person = user && typeof user === "object" ? user : { name: String(user || "You").slice(0, 60), kind: "person" };
  const seqs = new Map();
  const seen = new Map();           // id -> when an open page last reported
  const waiters = new Map();        // id -> [{after, resolve, timer}]
  const locks = new Map();
  const good = new Map();           // id -> {path: JSON}: each document as it last was, for a version whose file was
                                    // spoilt on disk since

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
  // Each write's number, the clock's time or one more than the last. A version keeps its last write's and its last one by
  // an agent (seq, agentSeq), and so does a draft, so a report from before a restart, or on another server of the hosted
  // site, is still known to be older than what was written since.
  const kept = (dir, k) => Math.max(0, ...[...readIndex(dir), ...draftHeads(dir)].map((v) => Number(v?.[k]) || 0));
  const agentWrote = (id) => kept(store.rootOf(id), "agentSeq");
  const seq = (id) => Math.max(seqs.get(id) || 0, kept(store.rootOf(id), "seq"));
  // prev, with a write's number in its answer and its event: the one before it. A page that hasn't seen that one can't
  // say it shows what this number stands for.
  const next = (id) => Math.max(Date.now(), seq(id) + 1);
  const bump = (id, s = next(id)) => { seqs.set(id, s); return s; };
  const numbered = (author, s) => ({ seq: s, ...(author.kind === "agent" ? { agentSeq: s } : {}) });
  // A file of it written or deleted by its path, past write(): that is a change with a number too, so a check from before
  // it is an old one and an open page draws again. Who may say what the code does stays as it was (signCode).
  // Answers what its event says: {paths, seq, prev}, or null for a file that isn't a document of the page.
  function touched(id, rel, author) {
    const at = /^project\/((?:dash|datasets)\/[^/]+)\.json$|^project\/(files\/[^/]+)$/.exec(rel);
    if (!at) return null;
    const dir = store.rootOf(id), prev = seq(id), s = bump(id), index = readIndex(dir);
    if (index.length) {
      Object.assign(index.at(-1), numbered(author, s));
      writeAll([{ file: path.join(histDir(dir), "index.json"), data: JSON.stringify(index, null, 1) }]);
    }
    return { paths: [at[1] || at[2]], seq: s, prev };
  }
  const draftHeads = (dir) => { try { return fs.readdirSync(path.join(dir, DRAFTS_DIR)).filter((f) => f.endsWith(".json") && !f.startsWith(".")).map((f) => readJson(path.join(dir, DRAFTS_DIR, f))); } catch { return []; } };

  // ---------- reading

  function readReport(dir) {
    const out = {};
    for (const k of ["check", "runs", "page"]) { const v = readJson(path.join(dir, REPORT_DIR, `${k}.json`)); if (v) out[k] = v; }
    return out;
  }

  function read(id) {
    const { dir } = folder(id);
    const d = readDocs(dir);
    noteGood(id, d);
    const hashes = {};
    for (const [k, t] of Object.entries(d.files)) hashes[k] = textHash(t);
    const bases = basesOf(d);
    const drafts = readDrafts(dir);
    for (const [did, x] of Object.entries(drafts)) {
      Object.assign(bases, basesOf({ files: x.files, datasets: x.datasets, ...(x.params ? { params: x.params } : {}) }, `drafts/${did}/`));
      // what changed on the dashboard after the draft began and in the draft too: {path: the dashboard's hash now}
      x.behind = savePlan(dir, x, d).conflicts;
    }
    // what can't be read is no part of bases: a write over it has to say the base it has here
    for (const x of [d, ...Object.values(drafts)]) for (const b of Object.values(x.broken)) b.base = contentHash(b.text);
    for (const p of Object.keys(d.broken)) delete bases[p];
    // checked: whether the report is of the page as an agent last wrote it
    const report = readReport(dir), old = oldOf(id, dir, d);
    return { seq: seq(id), ...d, ...(old ? { old } : {}), hashes, bases, drafts, report, checked: ready(report, agentWrote(id)), version: readIndex(dir).at(-1)?.id || null, user: viewerKey(person) };
  }

  // {sheet, title, gone?, edited?}: the sheet whose totals the page may count double, whether it is still here, and
  // whether the page was changed since it was made. null for every other dashboard.
  function oldOf(id, dir, d) {
    const sheet = oldSheet(d);
    if (!sheet) return countsOf(d, id) || monthsOf(id, dir, d);
    let a = null;
    try { a = store.get(sheet); } catch {}
    return { sheet, title: a?.title || "", ...(a?.type === "sheet" ? {} : { gone: true }), ...(editedOf(dir, d) ? { edited: true } : {}) };
  }
  // Whether the page isn't as it was made or as it was made again (an Undo of that brings the page before it back).
  function editedOf(dir, d) {
    const l = readIndex(dir), was = [...l.filter((x) => x.remade).reverse(), l[0]].map((v) => v && readJson(path.join(histDir(dir), `${v.id}.json`), null)).filter(Boolean);
    return !!was.length && was.every((v) => ["index.html", "parts.js"].some((f) => (v.files?.[f] ?? null) !== (d.files[f] ?? null)));
  }

  // {sheet, title, months: ["Apr"], edited?}: a page Turn into made from a sheet with a column for each month (or year,
  // or week), and its sheet has the next one since, with figures in it. The page names its columns, so it goes on showing
  // the months it was made with. Only when a page made now has them; null for every other one. (worked out as countsOf is)
  // Its columns say first whether there are any (two names in a row with a figure or a month in them): a list of orders
  // isn't read for it.
  const monthed = new Map(), TIMES = /\d|jan|feb|m[aäe]?r|apr|ma?ei|may|mai|jun|jul|aug|sep|o[ck]t|nov|de[cz]/i;
  function monthsOf(id, dir, d) {
    if (!(d.files["parts.js"] || "").startsWith("// The parts this page is drawn with.")) return null;
    const from = Object.values(d.datasets).map((x) => x?.source).filter((s) => s?.kind === "sheet" && typeof s.artifact === "string" && !s.labels && s.columns?.some((n, i) => TIMES.test(n) && TIMES.test(s.columns[i + 1] ?? "")));
    if (!from.length) return null;
    let key = null, got = null;
    try { key = [id, seq(id), ...from.map((s) => `${s.artifact}:${sheets.live(s.artifact).key}`)].join("|"); } catch { return null; }
    if (monthed.has(key)) return monthed.get(key);
    for (const src of from) try {
      const a = store.get(src.artifact);
      if (a?.type !== "sheet") continue;
      const { model, engine } = sheets.live(src.artifact), months = nextMonths(model, engine, src);
      if (!months.length) continue;
      const now = dashOf({ id: src.artifact, title: a.title, model, engine, today: "", taken: [] });
      if (!Object.values(now.datasets).some((x) => months.every((m) => x.source?.columns?.includes(m)))) continue;
      got = { sheet: src.artifact, title: a.title || "", months, ...(editedOf(dir, d) ? { edited: true } : {}) }; break;
    } catch {}
    monthed.set(key, got); if (monthed.size > 500) monthed.delete(monthed.keys().next().value);
    return got;
  }
  // The names in the sheet's row of names that go on after the ones a source reads: Apr after Feb and Mar.
  function nextMonths(model, engine, src) {
    const sid = src.sheet || model.book.sheets[0].id, S = model.sheets[sid], b = engine.bounds(sid), known = new Set(src.columns), wide = Math.min(b.cols, 200);
    const name = (r, c) => String(engine.show(sid, r, c).text ?? "").trim();
    for (let r = 0; r < Math.min(b.rows, 50); r++) {
      const at = Array.from({ length: wide }, (_, c) => c).filter((c) => known.has(name(r, c)));
      if (at.length < 3 || at.length * 2 < known.size) continue;
      const figures = (c) => { for (let k = r + 1; k < Math.min(b.rows, r + 200); k++) if (typeof engine.value(sid, k, c) === "number") return true; return false; }, out = [];
      for (const c of at) for (let k = c + 1; k < wide && name(r, k) && !known.has(name(r, k)) && goesOn(S, r, k, model.book.locale) && figures(k); k++) out.push(name(r, k));
      return out.slice(0, 24);
    }
    return [];
  }

  // {sheet, title, recount: true}: a page Turn into made from a sheet before 22 Dec 2026 whose numbers are off now: a
  // total typed over the rows it adds up counted as a row, or the rows after an empty row between groups left out. Only
  // when counting the sheet as it is now the way a page made today does gives other rows; null for every other one.
  // (worked out once for a page as it is and the sheets it reads as they are: not at every open)
  const counted = new Map();
  function countsOf(d, id) {
    const parts = d.files["parts.js"] || "";
    if (!parts.startsWith("// The parts this page is drawn with.") || !/\nfunction kept\(/.test(parts) || parts.includes(KEPT_MARK)) return null;
    let key = null;
    try { key = [id, seq(id), ...Object.values(d.datasets).map((x) => x?.source).filter((s) => s?.kind === "sheet" && typeof s.artifact === "string").map((s) => `${s.artifact}:${sheets.live(s.artifact).key}`)].join("|"); } catch {}
    if (key && counted.has(key)) return counted.get(key);
    const got = countsNow(d, parts);
    if (key) { counted.set(key, got); if (counted.size > 500) counted.delete(counted.keys().next().value); }
    return got;
  }
  function countsNow(d, parts) {
    const keeps = new Map(keepsOf(d.files["index.html"]).map((k) => [k.dataset, k.keep]));
    for (const [k, x] of Object.entries(d.datasets)) {
      const src = x?.source;
      if (src?.kind !== "sheet" || typeof src.artifact !== "string" || src.labels) continue;
      try {
        if (store.get(src.artifact)?.type !== "sheet") continue;
        const read = (until) => placeRows(sheets.live(src.artifact), (g) => sheets.rows(src.artifact, g), { sheet: src.sheet, range: src.range, ...(src.columns ? { columns: src.columns } : {}), ...(until ? { until } : {}) }).rows;
        const rows = read(src.until), since = parts.includes(ABOVE_MARK);
        if (!since && src.until === "gap" && read("gaps").length > rows.length) return { sheet: src.artifact, title: store.get(src.artifact)?.title || "", recount: true };
        if (keeps.has(k) && countsAgain(rows, keeps.get(k), since, parts.includes(PARTS_MARK))) return { sheet: src.artifact, title: store.get(src.artifact)?.title || "", recount: true };
      } catch {}
    }
    return null;
  }

  // ---------- drafts: a format picked in Properties, or a remix of an earlier version, written beside the page

  const keptDir = (dir) => path.join(dir, ".dash-drafts");
  const written = (d) => Array.isArray(d.head?.authors) && d.head.authors.length > 0;
  function draftFiles(dir, did, { head, files, datasets, params, broken }) {
    const base = path.join(dir, DRAFTS_DIR, did);
    return [
      ...Object.entries(broken || {}).filter(([, b]) => b.text != null).map(([p, b]) => ({ file: path.join(dir, docPath(`drafts/${did}/${p}`).rel), data: b.text })),
      ...Object.entries(files || {}).filter(([n]) => FILE_NAME.test(n)).map(([n, t]) => ({ file: path.join(base, "files", n), data: t })),
      ...Object.entries(datasets || {}).filter(([k]) => DATASET_ID.test(k)).map(([k, d]) => ({ file: path.join(base, "datasets", `${k}.json`), data: json(d) })),
      ...(params ? [{ file: path.join(base, "dash", "params.json"), data: json(params) }] : []),
      { file: path.join(dir, DRAFTS_DIR, `${did}.json`), data: json(head) },
    ];
  }

  // {kind, from?: a version's id, replace?: [ids]}: a new draft; from an earlier version it starts as that version's
  // page. The person's own earlier draft makes way for it, or the agent's: at once when nobody wrote in it, else only
  // when replace names it (and then it is kept, as a discarded one is). Anyone else's draft stays beside it.
  function newDraft(id, { kind = "dashboard", from = null, replace = [] } = {}, author = person) {
    const { dir } = writable(id);
    if (!FORMATS[kind]) throw new StoreError(400, `kind is one of ${Object.keys(FORMATS).join(", ")}`);
    const seed = from ? version(id, from).docs : null;
    const mine = Object.entries(readDrafts(dir)).filter(([, d]) => sameAuthor(d.head?.by, author));
    const unsaved = mine.filter(([did, d]) => written(d) && !(Array.isArray(replace) && replace.includes(did)));
    if (unsaved.length) {
      const names = unsaved.map(([did, d]) => `drafts/${did} (${FORMATS[d.head.kind] || d.head.kind}, written by ${d.head.authors.map((a) => a.name).join(", ")})`).join(" and ");
      const e = new StoreError(409, `No draft was started: ${names} ${unsaved.length > 1 ? "are" : "is"} not saved yet. Write into it, or let the person save or discard it on the page; with replace: ${JSON.stringify(unsaved.map(([did]) => did))} ${unsaved.length > 1 ? "they are" : "it is"} put aside`);
      e.data = { drafts: unsaved.map(([did, d]) => ({ id: did, kind: d.head.kind, at: d.head.updatedAt || d.head.at })) };
      throw e;
    }
    const { files, datasets, params } = readDocs(dir);
    const did = rid("d", 6);
    const head = { kind, format: FORMATS[kind], at: now(), by: { name: author.name, kind: author.kind }, authors: [], ...(from ? { from } : {}), base: basesOf({ files, datasets, params }) };
    const differs = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
    store.noteWrite(id, `${DRAFTS_DIR}/${did}.json`);
    writeAll(draftFiles(dir, did, {
      head, files: seed?.files,
      datasets: Object.fromEntries(Object.entries(seed?.datasets || {}).filter(([k, d]) => differs(d, datasets[k]))),
      params: seed?.params && differs(seed.params, params) ? seed.params : null,
    }));
    for (const [old, d] of mine) dropDraft(id, dir, old, d);
    const prev = seq(id), s = bump(id);
    emit({ type: "changed", id, path: DASH_DIR, paths: [`drafts/${did}`], seq: s, prev });
    return { id: did, path: `drafts/${did}`, ...head, seq: s, prev };
  }
  // keep: the draft as it was, put aside in .dash-drafts/ when somebody wrote in it (the last few).
  function dropDraft(id, dir, did, keep = null) {
    if (keep && written(keep)) {
      const k = keptDir(dir);
      writeAtomic(path.join(k, `${did}.json`), JSON.stringify({ head: keep.head, files: keep.files, datasets: keep.datasets, params: keep.params, broken: keep.broken, dropped: now() }));
      const old = fs.readdirSync(k).filter((f) => f.endsWith(".json") && !f.startsWith(".")).map((f) => [f, readJson(path.join(k, f))?.dropped || ""]).sort((a, b) => (a[1] < b[1] ? 1 : -1)).slice(MAX_KEPT);
      for (const [f] of old) { try { fs.unlinkSync(path.join(k, f)); } catch {} }
    }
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

  // The dashboard's documents when a draft began, {path: hash}. A draft made before drafts kept that has it worked out
  // from the versions; null when they can't tell.
  function baseOf(dir, head, cur) {
    if (isObj(head.base)) return head.base;
    const index = readIndex(dir);
    const at = String(head.at || "");
    const k = index.findLastIndex((v) => v.at <= at);
    if (k === index.length - 1) return basesOf(cur);
    const docs = k >= 0 && (index[k + 1].startedAt || index[k + 1].at) > at ? readJson(path.join(histDir(dir), `${index[k].id}.json`), null) : null;
    return docs ? basesOf(docs) : null;
  }
  // What Save writes: a document only the draft changed is the draft's, one the draft left alone stays the dashboard's,
  // a page file the draft doesn't have goes unless it is new or changed since. conflicts, {path: the dashboard's hash
  // now}: changed on both sides, unless overwrite gives that very hash or the draft says it holds the change (merged).
  function savePlan(dir, d, cur = readDocs(dir), overwrite = {}) {
    const { files, datasets, params } = cur;
    const there = basesOf({ files, datasets, params });
    const mine = basesOf({ files: d.files, datasets: d.datasets, ...(d.params ? { params: d.params } : {}) });
    const base = baseOf(dir, d.head, cur);
    const writes = [], conflicts = {};
    for (const [p, h] of Object.entries(mine)) {
      const at = there[p] ?? NONE;
      const was = d.head.merged?.[p] ?? (base ? base[p] ?? NONE : at === NONE ? NONE : null);
      if (h === at || h === was) continue;
      if (at !== was && overwrite?.[p] !== at) { conflicts[p] = at; continue; }
      const { kind, name } = docPath(p);
      writes.push({ op: "set", path: p, data: kind === "file" ? { text: d.files[name] } : kind === "dataset" ? d.datasets[name] : d.params });
    }
    for (const n of Object.keys(files)) if (!(n in d.files) && base?.[`files/${n}`] === there[`files/${n}`]) writes.push({ op: "delete", path: `files/${n}` });
    return { writes, conflicts };
  }

  // Save: what the draft changed goes into the dashboard, as one version naming everyone who wrote the draft.
  function saveDraft(id, did, author = person, { overwrite } = {}) {
    const { dir } = writable(id);
    const d = draftOf(dir, did);
    if (!d.files["index.html"]) throw new StoreError(409, "the draft has no page yet: the agent writes it to drafts/" + did + "/files/index.html");
    const bad = Object.entries(d.broken)[0];
    if (bad) throw unreadable(id, `drafts/${did}/${bad[0]}`, bad[1], author);
    const { writes, conflicts } = savePlan(dir, d, undefined, isObj(overwrite) ? overwrite : {});
    const both = Object.keys(conflicts);
    if (both.length) {
      const e = new StoreError(409, `Nothing was saved: ${both.join(", ")} changed on the dashboard after this draft began, and in the draft too. `
        + (author.kind === "agent"
          ? `Call get_dashboard {"id": "${id}", "draft": "${did}"} to see both, then write the draft's with the dashboard's changes in it: edit_dashboard with ${both.map((p) => `{"op": "set", "path": "drafts/${did}/${p}", "merged": "${conflicts[p]}", "data": …}`).join(", ")}. `
          : "Have the agent bring those changes into the draft. ")
        + `Or save with overwrite: ${JSON.stringify(conflicts)} to put the draft's in their place`);
      e.data = { conflicts };
      throw e;
    }
    const prev = seq(id), s = next(id);
    const head = [{ file: path.join(dir, DRAFTS_DIR, `${did}.json`), data: null }];
    let paths = [];
    if (writes.length) {
      const docs = prepare(id, dir, writes, author);
      const others = (d.head.authors || []).filter((a) => !sameAuthor(a, author));
      paths = commit(id, dir, docs, versionFiles(id, dir, author, s, docs, { draft: d.head.kind, others, restored: !!d.head.from, ...(author.kind !== "agent" && d.head.agentSeq ? { agentSeq: d.head.agentSeq } : {}) }), head);
    }
    dropDraft(id, dir, did);
    store.touch(id);
    bump(id, s);
    const nv = readIndex(dir).at(-1)?.id || null;
    emit({ type: "changed", id, path: DASH_DIR, paths: [...paths, `drafts/${did}`], seq: s, prev, version: nv });
    return { saved: did, kind: d.head.kind, version: nv, seq: s, prev, paths };
  }
  function discardDraft(id, did) {
    const { dir } = writable(id);
    const d = draftOf(dir, did);
    dropDraft(id, dir, did, d);
    const prev = seq(id), s = bump(id);
    emit({ type: "changed", id, path: DASH_DIR, paths: [`drafts/${did}`], seq: s, prev });
    return { discarded: did, kept: written(d), seq: s, prev };
  }
  // A draft that was discarded, or that a newer one replaced, back as it was.
  function restoreDraft(id, did) {
    const { dir } = writable(id);
    if (!DRAFT_ID.test(String(did || ""))) throw new StoreError(400, "a draft's id is letters, digits, _ and -");
    const f = path.join(keptDir(dir), `${did}.json`);
    const d = readJson(f);
    if (!d?.head) throw new StoreError(404, `That draft is no longer kept (${did})`);
    store.noteWrite(id, `${DRAFTS_DIR}/${did}.json`);
    writeAll([...draftFiles(dir, did, d), { file: f, data: null }]);
    const prev = seq(id), s = bump(id);
    emit({ type: "changed", id, path: DASH_DIR, paths: [`drafts/${did}`], seq: s, prev });
    return { id: did, path: `drafts/${did}`, kind: d.head.kind, seq: s, prev };
  }

  // ---------- writing

  function readDoc(dir, p) {
    if (p.kind === "file") { const buf = readIf(path.join(dir, p.rel)); return buf == null ? undefined : { text: buf.toString("utf8") }; }
    const { value, ...bad } = docIn(path.join(dir, p.kind === "row" ? p.rel + ".json" : p.rel));
    return bad.why ? new Broken(bad) : value;
  }
  function noteGood(id, d) {
    const was = good.get(id) || {}, is = {};
    for (const k of DASH_DOCS) is[`dash/${k}`] = d[k];
    for (const [k, v] of Object.entries(d.datasets)) is[`datasets/${k}`] = v;
    for (const p of Object.keys(d.broken)) is[p] = was[p];
    good.set(id, is);
    if (good.size > 200) good.delete(good.keys().next().value);
  }
  // A change to a document whose file can't be read would lose what the file holds.
  function unreadable(id, p, { text, why }, author) {
    const draft = /^drafts\/([^/]+)\//.exec(p)?.[1];
    return new StoreError(text == null ? 500 : 409, `Nothing was written: ${p} is there but can't be read: ${why}. `
      + (text == null ? "Try again in a moment" : p.startsWith("data/") ? "Set the whole row in its place" : author.kind === "agent"
        ? `Call get_dashboard {"id": "${id}"${draft ? `, "draft": "${draft}"` : ""}} for its text and its base, and set the whole document put right, with that base`
        : "Ask your agent to fix it."));
  }

  // A look linked to a design system (system.designSystem) is stored with the system's colours, fonts and corners as
  // they are now: the page follows the system, and has these once it can't be read. A new link has to lead to one; a
  // link that was there when its system went stays, with the colours it had.
  function linkedLook(value, before, where) {
    const link = value.system?.designSystem;
    if (link == null || !systemLook) return value;
    // system.look: by which rules it takes the system's look (dash-looks.js LOOK_NOW): today's for a new link, and kept while
    // the link is the same. 1: as before they were counted, for a link put back as it was.
    const number = value.system.look ?? (before?.system?.designSystem === link ? before.system.look : LOOK_NOW), kept = number >= 2 ? { look: number } : {};
    let look = null;
    try { if (typeof link === "string") look = systemLook(link, number); } catch {}
    // system.classes: its type styles' and components' classes too, for a page made on the system. A page linked to one
    // without them has classes of its own, which may have the same names.
    if (look) {
      const { light, dark, fonts, corners, fontFaces, names, classes, ...own } = value, { classes: theirs, ...rest } = look, on = value.system.classes === true;
      return { ...own, ...rest, system: { ...rest.system, ...kept, ...(on ? { classes: true } : {}) }, ...(on && theirs ? { classes: theirs } : {}) };
    }
    if (before?.system?.designSystem !== link) throw new StoreError(400, `${where}: there is no design system ${JSON.stringify(link)}: system.designSystem is one's id, as list_artifacts gives it`);
    const { system, tweaks, ...had } = before;
    return { ...had, ...value };
  }

  function prepare(id, dir, writes, author) {
    if (!Array.isArray(writes) || !writes.length) throw new StoreError(400, "writes is a list: [{op: \"set\", path: \"datasets/sales\", data: {...}}]");
    if (writes.length > 500) throw new StoreError(400, "at most 500 writes at once");
    const docs = new Map();      // rel -> {p, value (undefined: delete), merged?}
    const changed = new Map();   // path -> p: changed since its writer read it
    const cur = (p) => (docs.has(p.rel) ? docs.get(p.rel).value : readDoc(dir, p));
    writes.forEach((w, i) => {
      const where = `write ${i + 1}`;
      if (!isObj(w)) throw new StoreError(400, `${where} is {op, path, data}`);
      const op = w.op || "set";
      if (!["set", "update", "delete"].includes(op)) throw new StoreError(400, `${where}: op is set, update or delete`);
      let p;
      try { p = docPath(w.path); } catch (e) { throw e instanceof StoreError ? new StoreError(e.status, `${where}: ${e.message}`) : e; }
      const there = cur(p);
      if (there instanceof Broken && (there.text == null || op === "update" || (p.kind !== "row" && !author.restoring && (w.base == null || !sameBase(w.base, there.text))))) throw unreadable(id, w.path, there, author);
      if (w.base != null && p.kind !== "draft" && !sameBase(w.base, docText(p, readDoc(dir, p)))) changed.set(w.path, p);
      if (p.kind === "draft") throw new StoreError(400, `${where}: drafts/${p.name} is the draft's head, which the page keeps; write the draft's page to drafts/${p.name}/files/index.html`);
      if (p.draft && !fs.existsSync(path.join(dir, DRAFTS_DIR, `${p.draft}.json`))) throw new StoreError(409, `${where}: there is no draft ${p.draft}: it was saved, discarded or replaced. Nothing was written; new_draft starts another`);
      if (p.kind === "row" && p.parts.length % 2 === 0) throw new StoreError(400, `${where}: ${w.path} names a collection; a saved row is a collection and a document id`);
      let merged = null;
      if (w.merged != null) {
        if (!p.draft) throw new StoreError(400, `${where}: merged goes with a write under a draft: the hash of the dashboard's own document whose changes it holds`);
        const q = docPath(p.inner);
        const text = docText(q, readDoc(dir, q));
        if (sameBase(w.merged, text)) merged = contentHash(text);
        else changed.set(p.inner, q);
      }
      if (op === "delete") { docs.set(p.rel, { p, value: undefined, merged }); return; }
      if (!isObj(w.data)) throw new StoreError(400, `${where}: ${w.path} takes data: ${p.kind === "file" ? '{"text": "<the whole file>"}' : 'an object, like {"title": "Sales"}'}`);
      let value = op === "update" ? deepMerge(cur(p), w.data) : dropDeletes(w.data);
      if (p.kind === "file") {
        if (typeof value.text !== "string") throw new StoreError(400, `${where}: ${w.path} takes data: {"text": "<the whole file>"}`);
        if (value.text.length > 4 << 20) throw new StoreError(400, `${where}: a page file is at most 4 MB`);
        value = { text: value.text };
      }
      if (p.kind === "dataset") {
        if (!author.restoring) checkDataset(value, p.name);
        const before = there instanceof Broken ? undefined : there;
        if (!author.restoring) value = grows(before, value);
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
      if (p.kind === "dash" && p.name === "settings" && value.refresh != null && !author.restoring) {
        const n = isObj(value.refresh) ? value.refresh.minutes : null;
        if (!Number.isInteger(n) || n < 0 || n > 1440) throw new StoreError(400, `${where}: dash/settings refresh is {minutes}: whole minutes from 1 to 1440 between two loads while the page is open, or 0 for only when it opens`);
      }
      if (p.kind === "dash" && p.name === "look" && !author.restoring) {
        // (An undo puts back what was there, also a look from before there were names to check.)
        if (author.kind === "agent" && !author.undoing) { const r = namedLook(value, w.data); if (r.problem) throw new StoreError(400, `${where}: ${r.problem}`); value = r.value; }
        value = linkedLook(value, there instanceof Broken ? null : there, where);
      }
      if (p.kind === "row") value = { ...value };
      if (JSON.stringify(value).length > 8 << 20) throw new StoreError(413, `${where} is too large`);
      docs.set(p.rel, { p, value, merged });
    });
    if (changed.size) {
      const names = [...changed.keys()].join(", ");
      const draft = [...changed.values()].find((p) => p.draft)?.draft;
      const e = new StoreError(409, `Nothing was written: ${names} changed since it was read. `
        + (author.kind === "agent" ? `Call get_dashboard {"id": "${id}"${draft ? `, "draft": "${draft}"` : ""}}, make your change in what is there now, and write again with the base it lists for it` : "Read it again and make the change on top"));
      e.data = { changed: Object.fromEntries([...changed].map(([k, p]) => [k, contentHash(docText(p, readDoc(dir, p)))])) };
      throw e;
    }
    return docs;
  }

  // Every document, the version and what else goes with them (more), as one change: all of it, or none when the disk
  // refuses any.
  function commit(id, dir, docs, version = [], more = []) {
    const list = [];
    const paths = [];
    for (const [rel, { p, value }] of docs) {
      const r = p.kind === "row" ? rel + ".json" : rel;
      const file = path.join(dir, r);
      // one written over a file that can't be read: that is kept (openrender kept <id>)
      if (p.kind !== "file" && readDoc(dir, p) instanceof Broken) store.keepFile(id, r, value === undefined ? "deleted" : "replaced");
      store.noteWrite(id, r);
      paths.push(p.path);
      if (value === undefined) { if (fs.existsSync(file)) list.push({ file, data: null }); }
      else list.push({ file, data: p.kind === "file" ? value.text : json(value) });
    }
    try { writeAll([...list, ...more, ...version]); } catch (e) {
      const disk = diskError(e);
      throw Object.assign(new StoreError(disk?.status || 500, `Nothing was written: ${disk?.message || `the disk refused it (${e.code || e.message})`}`), { cause: e });
    }
    const known = good.get(id);
    if (known) for (const { p, value } of docs.values()) if (!p.draft && (p.kind === "dash" || p.kind === "dataset")) known[p.path] = value;
    return paths;
  }

  // A saved row's write with data/users/me as the writer's own place, and nobody else's.
  function ownRow(w, author) {
    if (!isObj(w) || typeof w.path !== "string") return w;
    const parts = rowsPath(w.path.replace(/^\/+|\/+$/g, "").split("/"), author);
    if (parts[0] !== "data") return w;
    if (parts[1] === "users" && parts.length >= 3 && parts[2] !== viewerKey(author)) throw new StoreError(403, "Nothing was written: under data/users/ each viewer writes only their own rows");
    return { ...w, path: parts.join("/") };
  }

  function write(id, writes, { author = person, client, extra = {} } = {}) {
    const { dir } = writable(id);
    if (Array.isArray(writes)) writes = writes.map((w) => ownRow(w, author));
    if (Array.isArray(writes) && writes.some((w) => typeof w?.path === "string" && ownPath(w.path.split("/"), author))) adoptRows(id, dir, author);
    const docs = prepare(id, dir, writes, author);
    const said = new Set(Array.isArray(writes) ? writes.filter((w) => w?.base != null).map((w) => docPath(w.path).rel) : []);
    store.asksDocs?.(id, [...docs].flatMap(([rel, { p, value }]) => { const cur = readDoc(dir, p); return cur instanceof Broken ? [] : [{ rel: p.rel.replace(/^project\//, "").replace(/\.json$/, (x) => (p.kind === "file" ? x : "")), was: cur, is: value, based: said.has(rel) }]; }));
    // a draft's documents are no change to the dashboard: no version until the draft is saved
    const was = codeHash(dir);
    const content = [...docs.values()].some(({ p }) => p.kind !== "row" && !p.draft);
    const drafted = new Set([...docs.values()].map(({ p }) => p.draft).filter(Boolean));
    // each draft written keeps who wrote it, for the version its Save makes, and which of the dashboard's changes it holds
    const heads = [], prev = seq(id), s = next(id);
    for (const did of drafted) {
      const f = path.join(dir, DRAFTS_DIR, `${did}.json`);
      const head = readJson(f, null);
      if (!head) continue;
      const merged = { ...head.merged };
      for (const { p, merged: h } of docs.values()) if (p.draft === did && h) merged[p.inner] = h;
      heads.push({ file: f, data: json({ ...head, authors: authorsWith(Array.isArray(head.authors) ? head.authors : [], author), ...(Object.keys(merged).length ? { merged } : {}), updatedAt: now(), ...numbered(author, s) }) });
    }
    // what each document was and is now, as hashes: the next write's base
    const hashed = [...docs.values()].filter(({ p }) => p.kind !== "row");
    const before = Object.fromEntries(hashed.map(({ p }) => [p.path, contentHash(docText(p, readDoc(dir, p)))]));
    const bases = Object.fromEntries(hashed.map(({ p, value }) => [p.path, contentHash(docText(p, value))]));
    // an agent writing over something whole: what the person did in the last minute stays a version of its own
    const apart = author.kind === "agent" && writes.some((w) => replaces(w) && before[w.path] && before[w.path] !== NONE && before[w.path] !== bases[w.path]);
    // saved rows have no versions: one an agent replaces or deletes whole is kept a while (openrender kept <id>)
    const over = [];
    if (author.kind === "agent") for (const { p, value } of docs.values()) {
      if (p.kind !== "row") continue;
      const rel = `${p.rel}.json`, was = readJson(path.join(dir, rel), null);
      if (was && JSON.stringify(was) !== JSON.stringify(value)) { store.keepFile(id, rel, value == null ? "deleted" : "replaced"); if (value != null && replaces(writes.find((w) => w.path === p.path))) over.push(p.path); }
    }
    const paths = commit(id, dir, docs, content ? versionFiles(id, dir, author, s, docs, { apart, ...extra }) : [], heads);
    const version = content ? readIndex(dir).at(-1)?.id || null : null;
    store.touch(id);
    bump(id, s);
    nameAfter(id, docs);
    emit({ type: "changed", id, path: DASH_DIR, paths, seq: s, prev, version, ...(client ? { client } : {}) });
    return { seq: s, prev, paths, version, before, bases, ...(over.length ? { over } : {}), code: { before: was, after: codeHash(dir) }, hashes: Object.fromEntries([...docs.values()].filter(({ p, value }) => p.kind === "file" && value).map(({ p, value }) => [p.name, textHash(value.text)])) };
  }

  // dash/meta's title is the artifact's title, after a write and after a restore.
  function nameAfter(id, docs) {
    const title = docs.get(`${DASH_DIR}/meta.json`)?.value?.title;
    if (typeof title !== "string" || !title.trim() || title === store.get(id).title) return;
    try { const a = store.update(id, { title }); emit({ type: "renamed", id, title: a.title }); } catch {}
  }

  // The artifact's title changed by hand or by an agent: dash/meta follows.
  function syncTitle(id) {
    try {
      const { a, dir } = folder(id);
      const f = path.join(dir, DASH_DIR, "meta.json");
      const { value: m = {}, why } = docIn(f);
      if (why || m.title === a.title) return;
      m.title = a.title;
      store.noteWrite(id, `${DASH_DIR}/meta.json`);
      writeAtomic(f, JSON.stringify(m, null, 2) + "\n");
    } catch {}
  }

  // ---------- uploads: project/blobs/<hash>, named /_blob/<hash>

  // An Excel, Numbers or OpenDocument file, by its first bytes: a zip, or the older Excel's.
  const sheetFile = (buf) => ["504b0304", "d0cf11e0"].includes(buf.subarray(0, 4).toString("hex"));

  function upload(id, name, buf) {
    const { dir } = writable(id);
    if (!Buffer.isBuffer(buf) || !buf.length) throw new StoreError(400, "the file is empty");
    if (sheetFile(buf)) throw new StoreError(400, `${name || "This file"} is a spreadsheet file, which a dataset can't read. Save the sheet you need as CSV and upload that, or import the file into a sheet here and use {"kind": "sheet", "artifact": "<its id>"} as the source`);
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

  // Where the person's own rows were kept under the names they had before: every folder in data/users/ but this one and
  // the agents', since there is one person, whatever they were called then (sameAuthor).
  function olderKeys(dir, viewer) {
    if (viewer?.kind === "agent") return [];
    const key = viewerKey(viewer);
    let names = [];
    try { names = fs.readdirSync(path.join(dir, ROWS_DIR, "data", "users"), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch {}
    return names.filter((n) => n !== key && !n.startsWith("agent-") && !n.startsWith(".")).sort();
  }
  const ownPath = (parts, viewer) => parts[0] === "data" && parts[1] === "users" && parts.length > 3 && parts[2] === viewerKey(viewer);
  // Before the person's own rows are written, the older ones move in beside them; a row saved again since stays, and the
  // older one of the two is kept (openrender kept <id>).
  function adoptRows(id, dir, viewer) {
    const users = path.join(dir, ROWS_DIR, "data", "users");
    const list = [];
    for (const old of olderKeys(dir, viewer)) {
      for (const f of fs.readdirSync(path.join(users, old), { recursive: true })) {
        if (!f.endsWith(".json") || path.basename(f).startsWith(".")) continue;
        const from = path.join(users, old, f), to = path.join(users, viewerKey(viewer), f);
        if (!fs.existsSync(to) && !list.some((x) => x.file === to)) list.push({ file: to, data: fs.readFileSync(from) });
        else store.keepFile(id, path.relative(dir, from).split(path.sep).join("/"), "replaced");
        list.push({ file: from, data: null });
      }
    }
    for (const { file } of list) store.noteWrite(id, path.relative(dir, file).split(path.sep).join("/"));
    if (list.length) writeAll(list);
  }

  // A saved row as a source gives it: id is the one it is saved under, which update and delete take. An id field of its
  // own is there as _id.
  const asRow = (id, v) => ({ id, ...v, ...(v && "id" in v && v.id !== id ? { _id: v.id } : {}), id });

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
      const rows = v ? [asRow(parts.at(-1), v)] : [];
      return { columns: rows.length ? Object.keys(rows[0]) : ["id"], rows, truncated: false };
    }
    const at = new Map();   // row id -> its file
    for (const b of bases) { try { for (const f of fs.readdirSync(b)) if (f.endsWith(".json") && !f.startsWith(".") && !at.has(f.slice(0, -5))) at.set(f.slice(0, -5), path.join(b, f)); } catch {} }
    let names = [...at.keys()].sort();
    const truncated = names.length > maxRows;
    if (truncated) {
      // more than a source gives: the rows added first are left out, the newest are there
      const first = new Set(names.filter((n) => ADDED_ROW.test(n)).slice(0, names.length - maxRows));
      names = names.filter((n) => !first.has(n)).slice(-maxRows);
    }
    const rows = names.map((n) => asRow(n, readJson(at.get(n), {})));
    const columns = new Set(["id"]);
    for (const r of rows) for (const k of Object.keys(r)) columns.add(k);
    return { columns: [...columns], rows, truncated };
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
      // once: the page's own mark for this row. Sent again after its answer was lost, it is the row that is there.
      const once = typeof body.once === "string" && /^[0-9a-f]{16}$/.test(body.once) ? body.once : null, kept = path.join(dir, ROWS_DIR, ...parts);
      if (once && parts.every((x) => ROW_PART.test(x) && !/^\.+$/.test(x))) {
        let names = [];
        try { names = fs.readdirSync(kept); } catch {}
        const was = names.find((n) => n.endsWith(`-${once}.json`) && ADDED_ROW.test(n.slice(0, -5)));
        if (was) return { seq: seq(id), prev: seq(id), id: was.slice(0, -5), path: [...parts, was.slice(0, -5)].join("/") };
      }
      parts = [...parts, `${Date.now().toString(36)}-${once || crypto.randomBytes(3).toString("hex")}`];
    }
    if (!["add", "set", "update", "delete"].includes(op)) throw new StoreError(400, "op is add, set, update or delete");
    const r = write(id, [{ op: op === "add" ? "set" : op, path: parts.join("/"), data: body.data }], { author, client: body.client });
    return { ...r, id: parts.at(-1), path: parts.join("/") };
  }

  // ---------- running a source

  // A dataset as it is, or as that version or draft has it.
  function setOf(id, dir, d, dsId, from) {
    const draft = String(from || "").startsWith("draft:");
    const other = from ? (draft ? readDrafts(dir)[String(from).slice(6)] : version(id, String(from)).docs) : null;
    const ds = (other?.datasets && Object.hasOwn(other.datasets, dsId) ? other.datasets[dsId] : null) || (Object.hasOwn(d.datasets, dsId) ? d.datasets[dsId] : null);
    return { ds, other, draft };
  }
  // Whether running it asks a web address (the hosted site doesn't hold the render's turn for that).
  function asksAddress(id, dsId, { source = null, from = null } = {}) {
    try { const { dir } = folder(id); return (source || setOf(id, dir, readDocs(dir), dsId, from).ds?.source)?.kind === "url"; } catch { return false; }
  }

  // Only what the dashboard holds runs. from: the saved source of a version's id or of "draft:<id>" (a page shown as it
  // was, a draft beside the page), where it has its own. source: one being edited, to test before it is saved: it may
  // ask differently, but reach only what a saved source of this dashboard already does. Anything new is saved first,
  // where it is seen, named and kept, so a request alone can't make this server read a sheet or an address for it.
  // begun: from the hosted site, called when all of the dashboard's own is read and only an address is waited for. There
  // (manyPeople) each reading takes its turn with the others, addressTurns; a picture's never those of the open page.
  async function run(id, dsId, { params = {}, source = null, text = null, viewer = person, from = null, begun = null } = {}) {
    const { dir } = folder(id);
    const d = readDocs(dir), { ds, other, draft } = setOf(id, dir, d, dsId, from);
    // the filters' defaults are that version's too; a draft with none of its own has the dashboard's
    const defaults = other ? other.params || (draft ? d.params : {}) : d.params;
    if (source) {
      const saved = [d, ...Object.values(readDrafts(dir))].flatMap((x) => Object.values(x?.datasets || {})).flatMap((x) => [x?.source, ...(Array.isArray(x?.earlier) ? x.earlier.map((e) => e?.source) : [])]);
      const to = reachOf(source);
      if (to && !saved.some((s) => reachOf(s) === to)) throw new StoreError(403, "This reads from somewhere the dashboard doesn't read from yet. Save it first, then it can be tested.");
    }
    const spoilt = (p) => !other && d.broken[p] && { status: "error", columns: [], rows: [], truncated: false, message: `${p} can't be read: ${d.broken[p].why}` };
    if (!ds && !source) return spoilt(`datasets/${dsId}`) || { status: "missing", columns: [], rows: [], truncated: false, message: `no dataset ${dsId}` };
    const src = source || ds.source;
    if (spoilt("dash/params") && JSON.stringify(src)?.includes("{{")) return spoilt("dash/params");
    const r = await runSource(src, {
      params: isObj(params) ? params : {}, defaults: defaults || {},
      readBlob: (url) => blobOf(dir, url),
      readText: text,
      ...(manyPeople ? { address: (read) => { begun?.(); return addressTurns.run(begun ? pageTurn : pictureTurn, read); } } : {}),
      sheetRows: async (artifact, q) => {
        if (!sheets) throw new Error("sheets can't be read here");
        let a;
        try { a = store.get(artifact); } catch { throw new Error(`no sheet with the id ${JSON.stringify(artifact)}: artifact is a sheet's id, its tab goes in sheet`); }
        if (a.type !== "sheet") throw new Error(`${artifact} is a ${a.type}, not a sheet`);
        // place: which cells of the sheet the rows are, for a number on the page to name the ones it comes from
        // rest: how many rows of the list stand under the address it reads, and are left out
        try { const rest = q.labels || q.columns || q.until ? 0 : restOf(sheets.live(artifact), q); const r = q.labels ? placeCells(sheets.live(artifact), q) : q.columns || q.until ? placeRows(sheets.live(artifact), (g) => sheets.rows(artifact, g), q) : sheets.rows(artifact, q); return r.place ? { ...r, place: { artifact, ...r.place, ...(rest ? { rest } : {}) }, ...(rest ? { message: [r.message, `the list goes on under ${q.range}: ${rest.toLocaleString("en-US")} more row${rest === 1 ? " isn't" : "s aren't"} in here`].filter(Boolean).join("; ") } : {}) } : r; } catch (e) { throw new Error(e.message); }
      },
      storeRows: async (p) => storeRows(dir, p, viewer),
    });
    // came: when a file's rows came in (the dataset was last written) or the sheet last changed, for "numbers up to ..., came in ..."
    let came = !source && src.kind === "file" ? ds?.updated?.at : null;
    if (src.kind === "sheet" && r.status === "ok") try { came = store.get(String(src.artifact)).updatedAt; } catch {}
    return { ...r, ...emptied(id, dsId, src, r), at: now(), ...(came ? { came } : {}) };
  }
  // A source saved over exactly the whole of a list reads on as the list grows (lib/sheet-place.mjs listAt); its range
  // changed later, and the names it was given here not, it is looked at again.
  function grows(before, value) {
    const was = before?.source, now = value.source;
    if (now.kind !== "sheet" || !sheets || typeof now.range !== "string" || now.labels || JSON.stringify(now) === JSON.stringify(was)) return value;
    const again = was?.until === "list" && was.range !== now.range && JSON.stringify(was.columns) === JSON.stringify(now.columns), { columns, until, ...bare } = now;
    if (!again && (columns || (until && until !== "list"))) return value;
    let l = null; try { l = listAt(sheets.live(now.artifact), now, until === "list" && !again); } catch {}
    return l || again ? { ...value, source: { ...bare, ...l } } : value;
  }
  // A sheet that gives a source no rows says so, and how many it gave before when it did here: every number a dash and
  // nothing said is how a block made a table went unseen. Others (a query, a file) may well have none.
  const hadRows = new Map();
  function emptied(id, dsId, src, r) {
    if (src?.kind !== "sheet" || r.status !== "ok" || r.value !== undefined || src.labels) return {};
    const k = `${id} ${dsId}`, n = Array.isArray(r.rows) ? r.rows.length : 0;
    if (n) { hadRows.set(k, n); return {}; }
    let where = src.range ? String(src.range) : "";
    try { const m = sheets.live(String(src.artifact)).model, t = m.book.sheets.find((x) => x.id === src.sheet || x.name === src.sheet) || (src.sheet ? null : m.book.sheets[0]); if (t) where = `${where ? `${where} of ` : ""}“${t.name}”`; } catch {}
    const had = hadRows.get(k), cols = Array.isArray(src.columns) && src.columns.length ? `under ${src.columns.slice(0, 4).map((c) => `“${c}”`).join(", ")}${src.columns.length > 4 ? " …" : ""} ` : "";
    const said = `${where || "the sheet"} gives no rows ${cols}now${had ? `, where it gave ${had.toLocaleString("en-US")} before` : ""}: the cells may have moved, been emptied or had their names changed`;
    return { message: [r.message, said].filter(Boolean).join("; ") };
  }

  async function csvOf(id, dsId, opts) {
    const r = await run(id, dsId, opts);
    if (r.status !== "ok") throw new StoreError(400, r.message || "the source didn't load");
    return { body: csvFile(toCsv(r.columns, r.rows)), left: r.truncated ? [cutRows(dsId, r.rows.length)] : [] };
  }

  // ---------- the pencil: hand edits to the page's words

  function pencil(id, { file = "index.html", edits, page = null } = {}, author = person, client) {
    const { dir } = writable(id);
    if (!FILE_NAME.test(file)) throw new StoreError(400, "file is a page file, like index.html");
    let text;
    try { text = fs.readFileSync(path.join(dir, FILES_DIR, file), "utf8"); } catch { throw new StoreError(404, `no file ${file}`); }
    let out;
    try { out = pencilEdits(text, edits, page); } catch (e) { if (e instanceof PencilError) { const err = new StoreError(409, e.message); err.data = { hash: textHash(text), ...(e.lost ? { lost: e.lost } : {}) }; throw err; } throw e; }
    if (out.text === text) return { hash: textHash(text), outers: out.outers, unchanged: true };
    const r = write(id, [{ op: "set", path: `files/${file}`, data: { text: out.text } }], { author, client });
    return { ...r, hash: textHash(out.text), outers: out.outers };
  }

  // ---------- what the page reported

  function report(id, body = {}) {
    const { dir } = folder(id);
    const server = body.by === "server";      // the server's own browser ran it: nobody has it open
    if (!server) seen.set(id, Date.now());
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
        const v = { ...body[k], showing, ...(server ? { by: "server" } : {}), seq: Number(body.seq) || 0, at: body[k].at || now() };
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
    return { ...rep, fresh, open, waitedFor: agentWrote(id), seq: seq(id) };
  }
  function waitReport(id, { ms = 0, after = null, signal } = {}) {
    const { dir } = folder(id);
    const want = after ?? agentWrote(id);
    const rep = readReport(dir);
    if (ready(rep, want)) return Promise.resolve(answer(id, rep, true));
    if (!(ms > 0)) return Promise.resolve(answer(id, rep, false));
    return new Promise((resolve, reject) => {
      const w = { after: want, resolve, timer: null };
      const list = waiters.get(id) || [];
      list.push(w);
      waiters.set(id, list);
      const done = () => {
        const l = waiters.get(id) || [], k = l.indexOf(w);
        if (k < 0) return;                  // answered already
        l.splice(k, 1);
        try { resolve(answer(id, readReport(dir), false)); } catch (e) { reject(e); }      // (deleted meanwhile)
      };
      w.timer = setTimeout(done, ms);
      signal?.addEventListener("abort", () => { clearTimeout(w.timer); done(); });
    });
  }

  // ---------- versions: .dash-history/index.json and one snapshot per version (the documents, not rows or reports)

  const histDir = (dir) => path.join(dir, ".dash-history");
  const readIndex = (dir) => readVersionIndex(path.join(histDir(dir), "index.json"), histDir(dir), { live: true });
  // A document whose file can't be read is in it as it last was when that is known, and in broken as it is.
  function snapshot(id, dir) {
    const { meta, params, look, settings, datasets, files, broken } = readDocs(dir);
    const out = { meta, params, look, settings, datasets, files };
    for (const [p, b] of Object.entries(broken)) {
      if (b.text == null) throw new StoreError(500, `Nothing was written: ${p} can't be read: ${b.why}. Try again in a moment`);
      const was = good.get(id)?.[p], known = was && Object.keys(was).length > 0, [, k] = p.split("/");
      if (known) (p.startsWith("dash/") ? out : datasets)[k] = was;
      (out.broken ||= {})[p] = { text: b.text, ...(known ? { known } : {}) };
    }
    return JSON.stringify(out);
  }

  // The files that keep the dashboard as it is and start a version (or join the last, when it began under a minute ago), for commit to
  // write with the change itself; the index comes last.
  function versionFiles(id, dir, author, s, docs, { others = [], apart = false, restored = false, ...extra } = {}) {
    extra = marked(store, extra);
    const index = readIndex(dir);
    const last = index.at(-1);
    const t = now();
    const copy = (v) => path.join(histDir(dir), `${v.id}.json`);
    const out = [];
    const byPerson = (v) => (v.authors?.length ? v.authors : [v.author]).some((a) => a && a.kind !== "agent");
    if (last && !(apart && byPerson(last)) && !alone(extra) && !alone(last) && !extra.draft && !last.draft && within(Date.now(), last.startedAt || last.at, VERSION_MS)) {
      Object.assign(last, { at: t }, numbered(author, s));
      last.authors = authorsWith(Array.isArray(last.authors) && last.authors.length ? last.authors : [last.author], author);
    } else {
      // a dashboard with no versions yet (a copy of another, say) keeps what it held too, but a new one's empty page
      if (!last && !isStarter(readDocs(dir))) {
        const at = store.get(id).updatedAt || t;
        index.push({ id: rid("v", 6), at, startedAt: at, author: { name: person.name, kind: person.kind }, authors: [{ name: person.name, kind: person.kind }] });
      }
      if (index.length) out.push({ file: copy(index.at(-1)), data: snapshot(id, dir) });
      index.push({ id: rid("v", 6), at: t, startedAt: t, author: { name: author.name, kind: author.kind }, authors: [author, ...others].map((a) => ({ name: a.name, kind: a.kind })), ...numbered(author, s), ...extra });
      for (const v of thin(index, MAX_VERSIONS)) if (fs.existsSync(copy(v))) out.push({ file: copy(v), data: null });
    }
    signCode(dir, index, docs, [...others.toReversed(), author], restored || !!extra.undoOf);
    out.push({ file: path.join(histDir(dir), "index.json"), data: JSON.stringify(index, null, 1) });
    return out;
  }

  // Who wrote the page's code, for what a render is allowed (lib/runtime.mjs). Each write through here signs the newest
  // version with the code's hash after it and its writers; a hash that isn't the signed one was changed some other way (a
  // file written on disk or through the file route), by nobody we know.
  const OUTSIDE = { name: "Edited on disk", kind: "file" };
  const hashFiles = (files) => crypto.createHash("sha256").update(JSON.stringify(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)))).digest("hex").slice(0, 32);
  const codeHash = (dir) => hashFiles(readDocs(dir).files);
  // index: the versions about to be written with docs, as one change.
  function signCode(dir, index, docs, by, restored) {
    const files = { ...readDocs(dir).files }, before = hashFiles(files);
    for (const { p, value } of docs.values()) if (p.kind === "file" && !p.draft) { if (value === undefined) delete files[p.name]; else files[p.name] = value.text; }
    const hash = hashFiles(files), was = index.toReversed().find((x) => x.code)?.code;
    const known = !!was && was.hash === before;
    index.at(-1).code = hash === before ? (known ? was : { hash, by: [OUTSIDE] })       // the write left the code alone
      : { hash, by: [...by.map((a) => ({ name: a.name, kind: a.kind })), ...(known ? [] : [OUTSIDE])], ...(restored ? { restored: true } : {}) };
  }
  function code(id) {
    const { dir } = folder(id);
    const hash = codeHash(dir), signed = readIndex(dir).at(-1)?.code;
    if (!signed || signed.hash !== hash) return { hash, author: OUTSIDE, authors: [OUTSIDE], restored: false };
    return { hash, author: signed.by[0], authors: signed.by, restored: !!signed.restored };
  }

  // A name for a version, or none ("").
  function nameVersion(id, vid, name) {
    const { dir } = folder(id), index = readIndex(dir), v = named(index, vid, name, (status, words) => { throw new StoreError(status, words); });
    writeAtomic(path.join(histDir(dir), "index.json"), JSON.stringify(index, null, 1));
    emit({ type: "versions", id, version: vid });
    return { id: vid, ...(v.name ? { name: v.name } : {}) };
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
    // one that version had only as a file nobody could read stays as it is now
    const unknown = (p) => old.broken?.[p] && !old.broken[p].known;
    for (const k of DASH_DOCS) {
      if (old[k] && Object.keys(old[k]).length) writes.push({ op: "set", path: `dash/${k}`, data: old[k] });
      else if ((cur[k] || cur.broken[`dash/${k}`]) && !unknown(`dash/${k}`)) writes.push({ op: "delete", path: `dash/${k}` });
    }
    for (const [k, d] of Object.entries(old.datasets || {})) writes.push({ op: "set", path: `datasets/${k}`, data: d });
    for (const p of [...Object.keys(cur.datasets).map((k) => `datasets/${k}`), ...Object.keys(cur.broken).filter((p) => p.startsWith("datasets/"))]) if (!own(old.datasets, p.slice(9)) && !unknown(p)) writes.push({ op: "delete", path: p });
    for (const [k, t] of Object.entries(old.files || {})) writes.push({ op: "set", path: `files/${k}`, data: { text: t } });
    for (const k of Object.keys(cur.files)) if (!(k in (old.files || {}))) writes.push({ op: "delete", path: `files/${k}` });
    const docs = prepare(id, dir, writes, { ...author, restoring: true });
    const prev = seq(id), s = next(id);
    // a restore keeps each dataset as it was, updated times included
    for (const [k, d] of Object.entries(old.datasets || {})) { const e = docs.get(`${DATASETS_DIR}/${k}.json`); if (e) e.value = d; }
    const paths = commit(id, dir, docs, versionFiles(id, dir, author, s, docs, { restoredFrom: vid, restored: true }));
    store.touch(id);
    bump(id, s);
    nameAfter(id, docs);
    const nv = readIndex(dir).at(-1)?.id || null;
    emit({ type: "changed", id, path: DASH_DIR, paths, seq: s, prev, version: nv });
    return { restored: vid, version: nv, seq: s, prev };
  }

  return {
    person, authorOf, seqOf: seq, touched, read, write, syncTitle, upload, blobFile, run, asksAddress, csvOf, rowWrite, pencil, report, waitReport, newDraft, saveDraft, discardDraft, restoreDraft,
    versions, version, nameVersion, restore, code, viewerKey, seq, key: (id) => dashKey(folder(id).dir),
    lastAgentWrite: agentWrote,
  };
}
