// OpenRender MCP tools for dashboards: read every document, write them in a batch (all or none), upload a file a
// dataset names, run a source for its rows, and read what the open page reported after a change. Every call goes
// through the server's HTTP API as the agent, so the person's open page redraws at once.

import { makeSeen } from "./seen.mjs";
import { isStarterPage, replaces } from "../lib/dash-files.mjs";
import { own } from "../viewer/own.js";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const id = { type: "string", description: "The dashboard's id, as list_artifacts or create_artifact gives it." };

// What a whole replace can lose: the page's files, a dataset, the look.
const WHOLE = /^(drafts\/[^/]+\/)?(files|datasets)\/[^/]+$|^dash\/look$/;
const pathOf = (w) => String(w?.path || "").replace(/^\/+|\/+$/g, "");

// Each write that replaces something, with the base it stands on: the one given, else known(path), what the writer last
// read. With neither, a document that is there already is unread, and one that isn't must still not be there when the
// write lands. read: gives the dashboard as it is, when that is needed.
export async function basedWrites(writes, { known = () => null, read }) {
  let d = null;
  const made = new Set();   // set earlier in this same batch
  const out = [], unread = [];
  for (const w of writes) {
    const p = pathOf(w);
    if (!w || typeof w !== "object" || !replaces(w) || made.has(p)) { out.push(w); continue; }
    made.add(p);
    if (w.base != null) { out.push(w); continue; }
    const h = known(p);
    if (h || !WHOLE.test(p)) { out.push(h ? { ...w, base: h } : w); continue; }
    d ||= await read();
    const now = d.bases?.[p];
    if (!now) { out.push(d.bases ? { ...w, base: "none" } : w); continue; }
    const text = p.startsWith("files/") ? d.files[p.slice(6)] : null;
    if (text != null && (!text.trim() || (p === "files/index.html" && isStarterPage(text)))) { out.push({ ...w, base: now }); continue; }
    unread.push(p);
  }
  return { writes: out, unread };
}

export const DASH_TOOLS = [
  {
    name: "get_dashboard",
    description: "A dashboard as it stands: dash/meta, dash/params (each filter's default), dash/look, every dataset (title, description, source, when it was updated), the page's files (files/index.html and any .js or .css beside it, in full), and what the open page last reported (check, runs). At the end is each document's base, a hash that tells edit_dashboard what you read. Read it before you change one: the person edits the page's words and the look by hand, and saves rows from the page.",
    inputSchema: obj({ id, files: { type: "boolean", description: "Include the files' text (true by default). false lists them with their sizes." }, draft: str("A draft's id (from the Drafts line): show that draft's page, sources and defaults in place of the dashboard's.") }, ["id"]),
  },
  {
    name: "edit_dashboard",
    description: "Write a dashboard's documents in one batch, all or none. writes: [{op: set | update | delete, path, data}]. Paths: dash/meta {title, lang?}, dash/params {name: default}, dash/look {system: {name}, light: {...}, dark: {...}, tweaks?}, datasets/<id> {title, description?, link?, source, fixed?} (id: up to 64 letters, digits, _ and -), files/<name> {text} (files/index.html is the page; other .js and .css files load when it names them), data/<collection>/<doc> (a saved row), and under a draft the person started (get_dashboard lists them) drafts/<draft>/files/<name>, drafts/<draft>/datasets/<id> (a source that is new or changes in the draft) and drafts/<draft>/dash/params: the same documents, seen by nobody until the person presses Save. drafts/<draft> itself is the page's; a write under a draft that is gone (saved or discarded) is refused. The person edits too: a set or delete of a file, a dataset or the look that is already there needs you to have read it with get_dashboard (a write may carry base, the hash get_dashboard or your last write gave for that path, when this connection doesn't remember it), and one that changed since is refused with nothing written: read it again and make your change in that. A draft's write may carry merged, the base of the dashboard's own document, to say it now holds the changes made there after the draft began. Under data/users/ you write only your own rows (data/users/me/...). update merges objects at every depth and {\"__delete__\": true} removes a key; set replaces the document. A source is {kind: \"file\", url, name, format: csv|tsv|json|text} (upload_dashboard_file gives the url), {kind: \"sheet\", artifact, sheet?, range?}, {kind: \"url\", url, format?, headers?}, {kind: \"sqlite\", file, query} or {kind: \"store\", path}; {{name}} in a url, a range or a query is a filter, with source.rules {name: {enum | pattern | type: number with minimum and maximum | items with minItems and maxItems}}. After writing the page, call get_dashboard_report to see how it ran.",
    inputSchema: obj({ id, writes: { type: "array", description: "The writes, e.g. [{\"op\": \"set\", \"path\": \"datasets/sales\", \"data\": {\"title\": \"Sales\", \"source\": {\"kind\": \"file\", \"url\": \"/_blob/…\", \"name\": \"sales.csv\", \"format\": \"csv\"}}}, {\"op\": \"set\", \"path\": \"files/index.html\", \"data\": {\"text\": \"<meta name=\\\"dash-one-writer\\\">…\"}}].", items: { type: "object" } } }, ["id", "writes"]),
  },
  {
    name: "upload_dashboard_file",
    description: "Store a file a dataset can name (CSV, TSV, JSON or text) and get its url (/_blob/<hash>) for {kind: \"file\", url, name, format}. Give text, or base64 for anything else. Uploading only stores it: write the dataset with edit_dashboard to use it.",
    inputSchema: obj({ id, name: str("The file's name, e.g. sales.csv."), text: str("The file's text."), base64: str("The file's bytes as base64, instead of text.") }, ["id", "name"]),
  },
  {
    name: "query_source",
    description: "Run one dataset's source on the server and get the rows the page would get (status, columns, the first rows, truncated, message), to explore data before you draw it. params fills its {{filters}} (else dash/params' defaults); rules are checked first, and a value a rule refuses never runs.",
    inputSchema: obj({ id, dataset: str("The dataset's id."), params: { type: "object", description: "Filter values, e.g. {\"region\": \"EMEA\"}." }, limit: { type: "number", description: "How many rows to show (20 by default, at most 500)." } }, ["id", "dataset"]),
  },
  {
    name: "get_dashboard_report",
    description: "What the open page found after your last write, and which version it describes (showing: the dashboard itself, or drafts/<id> while the person looks at a draft): check (checking, still_loading, passed or failed, with page entries saying what threw or looks wrong and where: the nearest data-draw or id), runs (only while something is wrong: each source's status and message, errors, marks that disagree with their data) and page (the page as it shows: words, ids and data-source, no scripts or styles). wait_s waits for a fresh check, up to that many seconds. Says so when nobody has the page open. Read it before you hand a dashboard over.",
    inputSchema: obj({ id, wait_s: { type: "number", description: "How long to wait for a fresh report, in seconds (20 by default, at most 120)." }, page: { type: "boolean", description: "Include the page as it shows (true by default)." } }, ["id"]),
  },
];

export function makeDashTools({ client, artifactLink, agent, ToolError, seen = makeSeen() }) {
  const as = () => ({ as: "agent", name: agent() || "Agent" });
  const base = (aid) => `/api/artifacts/${enc(aid)}/dash`;
  const pretty = (x) => JSON.stringify(x, null, 2);

  async function dashOf(aid) {
    if (aid == null || aid === "") throw new ToolError("id is needed");
    const a = await client.call("GET", `/api/artifacts/${enc(aid)}`);
    if (a.type !== "data") throw new ToolError(`${aid} is a ${a.type}; this tool works on dashboards`);
    return a;
  }

  function reportText(r, { page = true } = {}) {
    const out = [];
    const c = r.check;
    if (!c) out.push(r.open ? "No report yet: the page is open but hasn't finished a check." : "No report: nobody has the page open. Ask the person to open the link, then call get_dashboard_report again.");
    else {
      out.push(`showing: ${c.showing && c.showing !== "published" ? c.showing : "the dashboard itself"}`);
      out.push(`check: ${c.state}${c.at ? ` at ${c.at}` : ""}${r.fresh ? "" : r.open ? " (not after your last write yet: the page is still working)" : " (from before your last write; nobody has the page open now)"}`);
      for (const e of c.page || []) out.push(`  - ${e.what}${e.where ? ` (where: ${e.where})` : ""}`);
      if (c.loading?.length) out.push(`  still loading: ${c.loading.join(", ")}`);
    }
    if (r.runs) {
      out.push("runs:");
      for (const [k, s] of Object.entries(r.runs.sources || {})) out.push(`  ${k}: ${s.status}${s.rows != null ? `, ${s.rows} rows` : ""}${s.message ? ` (${s.message})` : ""}`);
      for (const e of r.runs.errors || []) out.push(`  error: ${e.what}${e.where ? ` (where: ${e.where})` : ""}`);
      for (const m of r.runs.marks || []) out.push(`  mark: ${m.where ? `${m.where}: ` : ""}${m.problem}`);
    }
    if (page && r.page?.html) out.push("", `page (as it shows, ${r.page.width || "?"} px wide${r.page.filters && Object.keys(r.page.filters).length ? `, filters ${JSON.stringify(r.page.filters)}` : ""}):`, r.page.html);
    return out.join("\n");
  }

  const readCall = (aid, p) => { const m = /^drafts\/([^/]+)\//.exec(p); return `get_dashboard ${JSON.stringify({ id: aid, ...(m ? { draft: m[1] } : {}) })}`; };

  async function based(aid, writes) {
    const { writes: out, unread } = await basedWrites(writes, { known: (p) => seen.get(aid, p), read: () => client.call("GET", base(aid)) });
    if (unread.length) throw new ToolError(`Nothing was written: ${unread.join(", ")} ${unread.length > 1 ? "are" : "is"} there already and you haven't read ${unread.length > 1 ? "them" : "it"} on this connection, so the user's own changes could be lost. Call ${readCall(aid, unread[0])}, make your change in what it shows, and write again with the base it lists for ${unread.length > 1 ? "each" : "it"}: {"op": "set", "path": "${unread[0]}", "base": "…", "data": …}`);
    return out;
  }

  // A draft whose dashboard changed under it: what to do so that Save loses nothing.
  const behind = (k, changed) => Object.entries(changed || {}).map(([p, h]) => `  ${p} changed on the dashboard after this draft began: put those changes into drafts/${k}/${p} and write it with merged: "${h}", or Save asks the person which one to keep`);

  const handlers = {
    async get_dashboard({ id: aid, files = true, draft = null }) {
      const a = await dashOf(aid);
      const d = await client.call("GET", base(aid));
      // what is shown in full is read: its base is remembered, and listed at the end
      const bases = [];
      const read = (p, text, h = d.bases?.[p]) => { if (h) { seen.note(aid, p, h); bases.push(`${p} ${h}`); } return text; };
      const out = [`Dashboard “${a.title}” (${aid}) · ${artifactLink(aid)}`, ""];
      const says = (k, text) => out.push(d.broken?.[`dash/${k}`] ? `dash/${k}: (can't be read, see below)` : read(`dash/${k}`, `dash/${k}: ${text}`));
      says("meta", JSON.stringify(d.meta));
      says("params", JSON.stringify(d.params));
      says("look", `${d.look ? JSON.stringify(d.look) : "(none: the default look)"}`);
      if (d.look?.system?.designSystem) out.push(`Uses the design system ${d.look.system.name || ""} (${d.look.system.designSystem}): ${artifactLink(d.look.system.designSystem)}. The page takes its colours, fonts and corners, and follows edits to it. Read it with get_design_system ${d.look.system.designSystem}.`);
      if (d.settings) out.push(read("dash/settings", `dash/settings: ${JSON.stringify(d.settings)}`));
      const ds = Object.entries(d.datasets);
      out.push("", ds.length ? `Datasets (${ds.length}):` : "Datasets: none yet");
      for (const [k, v] of ds) out.push(read(`datasets/${k}`, `- datasets/${k}: ${JSON.stringify(v)}`));
      out.push("", `Files: ${Object.keys(d.files).map((f) => `files/${f} (${d.files[f].length} chars)`).join(", ") || "none"}`);
      if (files) for (const [f, t] of Object.entries(d.files)) out.push("", `--- files/${f} ---`, read(`files/${f}`, t));
      // a document whose file can't be read: its text and base, to set it put right
      const broken = (x, pre = "") => { for (const [p, b] of Object.entries(x.broken || {})) out.push("", `${pre}${p} can't be read: ${b.why}.${b.text == null ? " Try again in a moment." : ` Nothing writes into it until it is put right: set the whole document with edit_dashboard and this base. Its file holds:`}`, ...(b.text == null ? [] : [read(pre + p, b.text, b.base)])); };
      broken(d);
      const drafts = Object.entries(d.drafts || {});
      if (drafts.length) {
        out.push("", `Drafts (${drafts.length}), each written beside the page and shown to the person in its place until Save or Discard:`);
        for (const [k, x] of drafts) out.push(`- drafts/${k}: ${x.head?.format || x.head?.kind} by ${x.head?.by?.name || "someone"}${x.head?.from ? `, a remix of versions/${x.head.from}` : ""}; ${x.files?.["index.html"] ? `page written (${Object.keys(x.files).map((f) => `drafts/${k}/files/${f}`).join(", ")})` : "no page yet"}${Object.keys(x.datasets || {}).length ? `; its own sources: ${Object.keys(x.datasets).join(", ")}` : ""}${x.params ? "; its own filter defaults" : ""}`, ...behind(k, x.behind));
      }
      if (draft) {
        const x = own(d.drafts, draft);
        if (!x) out.push("", `No draft ${draft}: it was saved, discarded or replaced. Tell the person; they can pick a format in Properties again.`);
        else {
          out.push("", `--- drafts/${draft} (${x.head?.format || x.head?.kind}) ---`, `head: ${JSON.stringify({ ...x.head, base: undefined, merged: undefined })}`);
          for (const [k, v] of Object.entries(x.datasets || {})) out.push(read(`drafts/${draft}/datasets/${k}`, `drafts/${draft}/datasets/${k}: ${JSON.stringify(v)}`));
          if (x.params) out.push(read(`drafts/${draft}/dash/params`, `drafts/${draft}/dash/params: ${JSON.stringify(x.params)}`));
          broken(x, `drafts/${draft}/`);
          for (const [f, t] of Object.entries(x.files || {})) out.push("", `--- drafts/${draft}/files/${f} ---`, files ? read(`drafts/${draft}/files/${f}`, t) : `(${t.length} chars)`);
        }
      }
      if (d.report?.check) out.push("", "Last report:", reportText({ ...d.report, fresh: true, open: true }, { page: false }));
      if (bases.length) out.push("", `Bases, for edit_dashboard's base: ${bases.join(", ")}`);
      out.push("", "Saved rows are read with query_source on a store dataset.");
      return out.join("\n");
    },

    async edit_dashboard({ id: aid, writes }) {
      await dashOf(aid);
      if (!Array.isArray(writes) || !writes.length) throw new ToolError("writes is a list with at least one write, e.g. [{\"op\": \"set\", \"path\": \"dash/meta\", \"data\": {\"title\": \"Sales\"}}]");
      const r = await client.call("POST", `${base(aid)}/write`, { writes: await based(aid, writes), client: "mcp", ...as() });
      // a whole write is what this agent knows now; an update only when it was made on what it had read
      for (const [p, h] of Object.entries(r.bases || {})) {
        if (writes.filter((w) => pathOf(w) === p).some(replaces)) seen.wrote(aid, p, h);
        else seen.advance(aid, p, r.before?.[p], h);
      }
      const page = writes.some((w) => /^(drafts\/[^/]+\/)?(files|datasets)\//.test(w?.path || ""));
      return pretty({ written: r.paths, version: r.version, ...(Object.keys(r.bases || {}).length ? { bases: r.bases } : {}), url: artifactLink(aid), next: page ? "get_dashboard_report {wait_s: 20} says how the page ran" : "get_dashboard shows the result" });
    },

    async upload_dashboard_file({ id: aid, name, text, base64 }) {
      await dashOf(aid);
      if (typeof name !== "string" || !name.trim()) throw new ToolError("name is the file's name, e.g. sales.csv");
      let buf;
      if (typeof text === "string") buf = Buffer.from(text, "utf8");
      else if (typeof base64 === "string") buf = Buffer.from(base64, "base64");
      else throw new ToolError("give text or base64");
      const r = await client.call("POST", `${base(aid)}/upload?name=${enc(name)}`, buf, { type: "application/octet-stream" });
      return pretty({ ...r, use: `{"kind": "file", "url": "${r.url}", "name": "${r.name}", "format": "${r.format}"} as a dataset's source` });
    },

    async query_source({ id: aid, dataset, params, limit = 20 }) {
      await dashOf(aid);
      if (typeof dataset !== "string" || !dataset) throw new ToolError("dataset is a dataset's id");
      const r = await client.call("POST", `${base(aid)}/source/${enc(dataset)}`, { params: params || {}, ...as() });
      const n = Math.max(1, Math.min(500, Number(limit) || 20));
      const out = { status: r.status, ...(r.message ? { message: r.message } : {}), columns: r.columns, rows: r.rows.length, truncated: r.truncated };
      if (r.status === "ok") {
        out.first = r.rows.slice(0, n);
        if (r.value !== undefined) out.value = typeof r.value === "string" ? r.value.slice(0, 4000) : r.value;
        if (r.value !== undefined && !r.rows.length) out.note = "The answer isn't rows: add dash.loader(id, {fn}) in the page to make rows of it.";
      }
      return pretty(out);
    },

    async get_dashboard_report({ id: aid, wait_s = 20, page = true }) {
      await dashOf(aid);
      const s = Math.max(0, Math.min(120, Number(wait_s) || 0));
      const r = await client.call("GET", `${base(aid)}/report?wait=${s}`, null, { ms: (s + 60) * 1000 });
      return reportText(r, { page });
    },
  };
  return { handlers };
}
