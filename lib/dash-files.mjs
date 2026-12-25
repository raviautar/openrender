// OpenRender dashboards on disk: where each document lives, a new dashboard's files, every document read at
// once, and the gallery's card when no browser can take a picture. lib/dash.mjs has the rest; this part is kept
// apart so the store can use it.
//
//   project/dash/meta.json, params.json, look.json, settings.json   dash/<name>
//   project/datasets/<id>.json                                      datasets/<id>
//   project/files/<name>                                            files/<name> ({text}); index.html is the page
//   project/blobs/<hash>                                            uploaded files, served at /_blob/<hash>
//   project/rows/<collection path>/<doc id>.json                    saved rows (data/...)
//   project/report/check.json, runs.json, page.json                 what an open page reported
//   .dash-history/                                                  versions

import { withoutParts, withoutTags } from "../viewer/tags-out.js";
import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { writeAtomic, readIf } from "./atomic.mjs";
import { DATASET_ID } from "./dash-sources.mjs";
import { dict } from "../viewer/own.js";

export { writeAtomic };

export const DASH_DIR = "project/dash";
export const DATASETS_DIR = "project/datasets";
export const FILES_DIR = "project/files";
export const BLOBS_DIR = "project/blobs";
export const ROWS_DIR = "project/rows";
export const REPORT_DIR = "project/report";
export const DASH_INDEX = "project/files/index.html";
export const DASH_DOCS = ["meta", "params", "look", "settings"];
export const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(html|js|css|json|txt|svg|md)$/;

// Whether a write puts something whole in the place of what is there: a set, a delete, and an update of a page file too,
// which has nothing in it but its text.
export const replaces = (w) => w?.op !== "update" || /^\/*(drafts\/[^/]+\/)?files\//.test(String(w.path || ""));

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// (a new dashboard made before 25 Dec 2026 has the second line)
const HINT = "Nothing is drawn here yet. Start from a file or a sheet, or ask your agent to build this dashboard.";
const HINTS = [HINT, "No data yet. Add a CSV or JSON file under Sources, or ask your agent to build this dashboard."];
export function starterPage(title) {
  return `<meta name="dash-one-writer">
<meta name="dash-form" content="dashboard">
<style>
.oa-start{max-width:560px;margin:14vh auto 0;text-align:center;display:grid;gap:var(--cds-gap-md)}
.oa-start h1{font-family:var(--font-anthropic-serif);font-weight:400;font-size:var(--cds-font-size-title);margin:0}
.oa-start p{color:var(--color-fg-muted);margin:0}
</style>
<div class="oa-start" id="start">
<h1 id="title">${esc(title)}</h1>
<p id="lede" data-dash-hint>${HINT}</p>
</div>
`;
}

// A dashboard nobody has touched: the page a new one starts with (whatever its title), no data and no look.
const untitled = (html) => HINTS.reduce((t, h) => t.replace(`data-dash-hint>${h}</p>`, "data-dash-hint></p>"), String(html).replace(/(<h1 id="title">)[^<]*(<\/h1>)/, "$1$2"));
export const isStarterPage = (html) => untitled(html) === untitled(starterPage(""));
export const isStarter = (d) => unwritten(d) && !Object.keys(d.datasets).length && !d.look;
// Its page is the new one's still, whatever was added under Sources.
export const unwritten = (d) => Object.keys(d.files).join() === "index.html" && isStarterPage(d.files["index.html"]);

export function writeNewDash(dir, title) {
  writeAtomic(path.join(dir, DASH_DIR, "meta.json"), JSON.stringify({ title }, null, 2) + "\n");
  writeAtomic(path.join(dir, DASH_DIR, "params.json"), "{}\n");
  writeAtomic(path.join(dir, DASH_INDEX), starterPage(title));
}

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

// A document's file: {value}, its JSON object; {} when there is none, or nothing in it; {text, why} when it is there but
// can't be read (half written, a slip in a hand edit; text null when the disk refuses it), so nobody takes it for one that
// isn't there and writes over it.
export function readDoc(file) {
  let text;
  try { text = readIf(file)?.toString("utf8"); } catch (e) { return { text: null, why: `the disk refuses it (${e.code || e.message})` }; }
  if (!text?.trim()) return {};
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? { value } : { text, why: "it isn't a JSON object" };
  } catch (e) { return { text, why: `it isn't valid JSON (${e.message})` }; }
}

// Every document but the saved rows and the report: {meta, params, look, settings, datasets: {id: doc}, files: {name: text},
// broken: {path: {text, why}}}. broken: the documents whose file can't be read.
export function readDocs(dir) {
  const out = { meta: {}, params: {}, look: null, settings: null, datasets: dict({}), files: {}, broken: {} };
  const take = (rel, p, put) => { const { value, ...bad } = readDoc(path.join(dir, rel)); if (value) put(value); else if (bad.why) out.broken[p] = bad; };
  for (const k of DASH_DOCS) take(`${DASH_DIR}/${k}.json`, `dash/${k}`, (v) => { out[k] = v; });
  try {
    for (const f of fs.readdirSync(path.join(dir, DATASETS_DIR)).sort()) {
      if (!f.endsWith(".json") || !DATASET_ID.test(f.slice(0, -5))) continue;
      const k = f.slice(0, -5);
      take(`${DATASETS_DIR}/${f}`, `datasets/${k}`, (v) => { out.datasets[k] = v; });
    }
  } catch {}
  try {
    for (const f of fs.readdirSync(path.join(dir, FILES_DIR)).sort()) {
      if (f.startsWith(".") || !FILE_NAME.test(f)) continue;
      try { out.files[f] = fs.readFileSync(path.join(dir, FILES_DIR, f), "utf8"); } catch (e) { out.broken[`files/${f}`] = { text: null, why: `the disk refuses it (${e.code || e.message})` }; }
    }
  } catch {}
  return out;
}

// Drafts: project/drafts/<id>.json is a draft's head ({kind, at, by, authors, from?, base, merged?}:
// base is {path: hash} of the dashboard it began from, merged the same of later changes it took in); its page files, the sources it
// adds or changes and its filters' defaults live under project/drafts/<id>/ as they do for the dashboard itself.
export const DRAFTS_DIR = "project/drafts";
export const DRAFT_ID = /^(?!__proto__$)[A-Za-z0-9_-]{1,40}$/;
export const FORMATS = dict({ dashboard: "Dashboard", scrollyteller: "Scrollyteller", "visual-short": "Visual short", "visual-analysis": "Visual analysis", letter: "Letter" });

// {id: {head, files: {name: text}, datasets: {id: doc}, params: object | null, broken: as in readDocs}}
export function readDrafts(dir) {
  const out = dict({});
  let names = [];
  try { names = fs.readdirSync(path.join(dir, DRAFTS_DIR)).filter((f) => f.endsWith(".json") && !f.startsWith(".")); } catch {}
  for (const f of names.sort()) {
    const id = f.slice(0, -5);
    if (!DRAFT_ID.test(id)) continue;
    const head = readJson(path.join(dir, DRAFTS_DIR, f));
    if (!head || typeof head !== "object") continue;
    const base = path.join(dir, DRAFTS_DIR, id);
    const d = { head, files: {}, datasets: dict({}), params: null, broken: {} };
    const take = (rel, p, put) => { const { value, ...bad } = readDoc(path.join(base, rel)); if (value) put(value); else if (bad.why) d.broken[p] = bad; };
    try { for (const n of fs.readdirSync(path.join(base, "files")).sort()) if (!n.startsWith(".") && FILE_NAME.test(n)) { try { d.files[n] = fs.readFileSync(path.join(base, "files", n), "utf8"); } catch {} } } catch {}
    try { for (const n of fs.readdirSync(path.join(base, "datasets")).sort()) if (n.endsWith(".json") && DATASET_ID.test(n.slice(0, -5))) take(`datasets/${n}`, `datasets/${n.slice(0, -5)}`, (v) => { d.datasets[n.slice(0, -5)] = v; }); } catch {}
    take("dash/params.json", "dash/params", (v) => { d.params = v; });
    out[id] = d;
  }
  return out;
}

// What decides the gallery's picture: the documents' sizes and times.
export function dashKey(dir) {
  const parts = [];
  for (const sub of [DASH_DIR, DATASETS_DIR, FILES_DIR]) {
    try { for (const f of fs.readdirSync(path.join(dir, sub)).sort()) { if (f.startsWith(".")) continue; const st = fs.statSync(path.join(dir, sub, f)); parts.push(f, st.mtimeMs, st.size); } } catch {}
  }
  return crypto.createHash("sha1").update(parts.join(":")).digest("hex").slice(0, 16);
}

const strip = (html) => withoutTags(withoutParts(String(html), ["script", "style"]))
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

// The card when no picture can be taken: the page's title, its first sentence and how many cards, charts and tables.
export function dashPreview(dir) {
  const d = readDocs(dir);
  const html = d.files["index.html"] || "";
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const p = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html);
  const charts = (html.match(/data-draw="[^"]*"[^>]*data-source|data-source="[^"]*"[^>]*data-draw/g) || []).length;
  const tables = (html.match(/<table\b/gi) || []).length;
  const figures = (html.match(/data-field=/g) || []).length;
  return {
    dash: true, title: h1 ? strip(h1[1]).slice(0, 80) : d.meta.title || "", lede: p ? strip(p[1]).slice(0, 140) : "",
    datasets: Object.keys(d.datasets).length, charts, tables, figures,
  };
}
