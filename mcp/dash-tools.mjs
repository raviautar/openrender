// OpenRender MCP tools for dashboards: read every document, write them in a batch (all or none), upload a file a
// dataset names, run a source for its rows, and read what the open page reported after a change. Every call goes
// through the server's HTTP API as the agent, so the person's open page redraws at once.

import { makeSeen } from "./seen.mjs";
import { isStarterPage, replaces } from "../lib/dash-files.mjs";
import { own } from "../viewer/own.js";
import { say } from "./say.mjs";
import { localFile } from "./local-file.mjs";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const id = { type: "string" };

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

const LONG = 400;

export const DASH_TOOLS = [
  {
    name: "get_dashboard",
    description: "A dashboard as it stands: its documents (dash/meta, dash/params, dash/look), datasets, the page's files, how it last ran, and each document's base. Read it before you change one: the person edits its words and look, and saves rows.",
    inputSchema: obj({ id, files: { type: "boolean", description: "false: the files' sizes only, so none counts as read." }, draft: str("A draft's id (the Drafts line): its page, sources and defaults too."), version: str("An earlier version's documents instead, from list_versions.") }, ["id"]),
  },
  {
    name: "edit_dashboard",
    description: "Write a dashboard's documents, all or none. Paths and their data:\nfiles/index.html {text}: the page; .js and .css files beside it load when it names them (edit_file changes part of one: project/files/index.html)\ndatasets/<id> {title, description?, link?, source}: source is {kind: \"file\", url, name, format: csv|tsv|json|text} (upload_dashboard_file gives the url), {kind: \"sheet\", artifact, sheet?, range?}, {kind: \"url\", url, format?, headers?}, {kind: \"sqlite\", file, query} or {kind: \"store\", path}. {{name}} in a url, range or query is a filter, with source.rules {name: {enum | pattern | type: number, minimum?, maximum? | items, minItems?, maxItems?}}\ndash/meta {title, lang?}, dash/params {name: default}, dash/look {system: {name: Harbor|Iris|Sky|Default look}, tweaks?: {chartColors, pageColor, font, corners, textSize}}\ndata/<collection>/<doc>: a saved row; under data/users/ only data/users/me/...\ndrafts/<draft>/files|datasets|dash/params: the same in a draft, which the person sees in the page's place and saves or discards; new_draft starts one, and paths without drafts/ then go into it\nset replaces a document, update merges at every depth ({\"__delete__\": true} takes a key off). The person edits too: read with get_dashboard what you replace; when it changed since, nothing is written. Then get_dashboard_report says how the page ran.",
    inputSchema: obj({ id, writes: { type: "array", items: obj({ op: { type: "string", enum: ["set", "update", "delete"] }, path: { type: "string" }, data: { type: "object" }, base: str("The document's base from get_dashboard, when another connection read it."), merged: str("In a draft: the base of the dashboard's own document whose changes this one now holds.") }, ["op", "path"]) },
      new_draft: { type: "object", description: "{kind: dashboard, scrollyteller, visual-short or visual-analysis, from?: a version to remix}. To propose another form, or a big change, and leave the page as it is." } }, ["id"]),
  },
  {
    name: "upload_dashboard_file",
    description: "Store a data file and get its url for a dataset's source; write the dataset with edit_dashboard.",
    inputSchema: obj({ id, name: str("E.g. sales.csv."), text: str("A CSV, TSV, JSON or text file."), from: str("Instead of text: the file's path on this computer."), base64: str("Any other file's bytes.") }, ["id"]),
  },
  {
    name: "query_source",
    description: "The rows a dataset gives the page, with its columns, to look at the data before you draw it.",
    inputSchema: obj({ id, dataset: { type: "string" }, source: { type: "object", description: "Try this source instead of the saved one, before you write it." }, params: { type: "object", description: "Filters, e.g. {\"region\": \"EMEA\"}; their defaults when left out." }, limit: { type: "number", description: "Rows to show (20, at most 500)." }, offset: { type: "number", description: "Rows to skip." } }, ["id", "dataset"]),
  },
  {
    name: "get_dashboard_report",
    description: "How the dashboard runs after your last write: passed, or what threw or looks wrong and where (the nearest data-draw or id), sources that failed, marks that disagree with their data. With nobody's page open, OpenRender's own browser runs it. Use it before you hand one over; look_at shows it.",
    inputSchema: obj({ id, params: { type: "object", description: "Run it with these filters, e.g. {\"region\": \"EMEA\"}." }, draft: { type: "string", description: "Run this draft instead." }, wait_s: { type: "number", description: "Seconds to wait for a fresh report (20, at most 120)." }, page: { type: "boolean", description: "The page's markup as it shows too (long)." } }, ["id"]),
  },
];

// The columns of text that are mostly numbers, some of which + can't read: ["amount: 1 of 3 isn't a plain number, like
// \"1,200\", so + gives NaN for it"].
const LOOKS = /^[-+−(]?\s*(?:\p{Sc}|[A-Z]{3}\s)?\s*[-−]?\d[\d.,'\s\u00a0]*\s*(?:%|\p{Sc}|[A-Z]{3})?\s*[)-]?$/u;
export function oddNumbers(columns = [], rows = []) {
  const out = [];
  for (const c of columns) {
    let plain = 0, odd = 0, other = 0, like = null;
    for (const r of rows) {
      const v = r[c];
      if (v == null || v === "") continue;
      if (typeof v === "number" || (typeof v === "string" && v.trim() && Number.isFinite(Number(v)))) plain++;
      else if (typeof v === "string" && LOOKS.test(v.trim()) && !/^\d{1,4}([.\s])\d{1,2}\1\d{1,4}$/.test(v.trim())) { odd++; like ??= v; }
      else other++;
    }
    if (odd && other <= plain + odd) out.push(`${c}: ${odd.toLocaleString("en-US")} of ${(plain + odd + other).toLocaleString("en-US")} ${odd === 1 ? "isn't a plain number" : "aren't plain numbers"}, like ${JSON.stringify(like)}, so + gives NaN for ${odd === 1 ? "it" : "them"}`);
  }
  return out;
}

export function makeDashTools({ platform, client, artifactLink, agent, ToolError, seen = makeSeen() }) {
  const as = () => ({ as: "agent", name: agent() || "Agent" });
  const base = (aid) => `/api/artifacts/${enc(aid)}/dash`;
  const pretty = say;

  async function dashOf(aid) {
    if (aid == null || aid === "") throw new ToolError("id is needed");
    const a = await client.call("GET", `/api/artifacts/${enc(aid)}`);
    if (a.type !== "data") throw new ToolError(`${aid} is a ${a.type}; this tool works on dashboards`);
    return a;
  }

  function reportText(r, { page = false } = {}) {
    const out = [];
    const c = r.check;
    // a check of the page as it was before the last write says nothing of the page now
    if (c && !r.fresh) {
      const why = r.open ? "the page is open and still working" : r.running ? "OpenRender's own browser is still running it" : "nobody has the page open";
      return `check: not checked since your last write (${why}). Call get_dashboard_report${r.seen ? "" : " again"}.${["passed", "failed"].includes(c.state) ? ` The check before that write${c.at ? `, at ${c.at},` : ""} ${c.state}.` : ""}${c.showing && c.showing !== "published" ? `\nshowing: ${c.showing}` : ""}`;
    }
    if (!c) out.push(r.open ? "No report yet: the page is open but hasn't finished a check." : "No report: nobody has the page open, and OpenRender has no browser of its own here to run it. Ask the person to open the link, then call get_dashboard_report again.");
    else {
      out.push(`showing: ${c.showing && c.showing !== "published" ? c.showing : "the dashboard itself"}`);
      out.push(`check${r.draft ? ` of drafts/${r.draft}` : ""}: ${c.state}${c.at ? ` at ${c.at}` : ""}${r.draft && !r.params ? ", run in OpenRender's own browser" : r.params ? `, with ${JSON.stringify(r.params)}, run in OpenRender's own browser` : c.by === "server" ? ", run in OpenRender's own browser (nobody has the page open)" : ""}`);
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
    async get_dashboard({ id: aid, files = true, draft = null, version = null }) {
      const a = await dashOf(aid);
      if (version) {
        const v = await client.call("GET", `${base(aid)}/versions/${enc(version)}`), { files: f = {}, ...docs } = v.docs;
        const out = [`Dashboard “${a.title}” (${aid}) as it was in version ${version}${v.current ? ", which is how it is now" : ""}. To bring something of it back, write it with edit_dashboard; restore_version brings back all of it.`, ""];
        for (const k of ["meta", "params", "look"]) if (docs[k]) out.push(`dash/${k}: ${JSON.stringify(docs[k])}`);
        for (const [k, x] of Object.entries(docs.datasets || {})) out.push(`- datasets/${k}: ${JSON.stringify(x)}`);
        for (const [k, t] of Object.entries(f)) out.push("", `--- files/${k} ---`, files ? t : `(${t.length} chars)`);
        return out.join("\n");
      }
      const d = await client.call("GET", `${base(aid)}?read=${enc(JSON.stringify({ files: !!files, ...(draft ? { draft } : {}) }))}`);
      // what is shown in full is read: its base is remembered, and listed at the end
      const bases = [];
      const read = (p, text, h = d.bases?.[p]) => { if (h) { seen.note(aid, p, h); bases.push(`${p} ${h}`); } return text; };
      const out = [`Dashboard “${a.title}” (${aid}) · ${artifactLink(aid)}`, ""];
      if (d.old) out.push(`Its totals may be too high: an older OpenRender made this page from the sheet ${d.old.sheet}${d.old.title ? ` (“${d.old.title}”)` : ""} and could count its total rows twice. ${d.old.gone ? "That sheet is gone." : `Tell the person: the page has “Make the numbers again” for them. Or turn_into ${JSON.stringify({ id: d.old.sheet, to: "dashboard" })} makes a new one beside it.`}`, "");
      const says = (k, text) => out.push(d.broken?.[`dash/${k}`] ? `dash/${k}: (can't be read, see below)` : read(`dash/${k}`, `dash/${k}: ${text}`));
      says("meta", JSON.stringify(d.meta));
      says("params", JSON.stringify(d.params));
      says("look", `${d.look ? JSON.stringify(d.look) : "(none: the default look)"}`);
      if (d.look?.system?.designSystem) out.push(`Uses the design system ${d.look.system.name || ""} (${d.look.system.designSystem}): ${artifactLink(d.look.system.designSystem)}. The page takes its colours, fonts and corners, and follows edits to it. Read it with get_design_system ${d.look.system.designSystem}.`);
      if (d.settings) out.push(read("dash/settings", `dash/settings: ${JSON.stringify(d.settings)}`));
      const ds = Object.entries(d.datasets);
      out.push("", ds.length ? `Datasets (${ds.length}):` : "Datasets: none yet");
      for (const [k, v] of ds) out.push(read(`datasets/${k}`, `- datasets/${k}: ${JSON.stringify(v)}`));
      out.push("", `Files: ${Object.keys(d.files).map((f) => `files/${f} (${d.files[f].length} chars)`).join(", ") || "none"}${files || !Object.keys(d.files).length ? "" : " (not read: to replace one, call get_dashboard without files: false first, or the write is refused)"}`);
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
      if (d.report?.check) out.push("", "Last report:", reportText({ ...d.report, fresh: d.checked !== false, seen: true }));
      if (bases.length) out.push("", `Bases, for edit_dashboard's base: ${bases.join(", ")}`);
      out.push("", "Saved rows are read with query_source on a store dataset.");
      return out.join("\n");
    },

    async edit_dashboard({ id: aid, writes, new_draft: fresh }) {
      await dashOf(aid);
      let draft = null;
      if (fresh) {
        for (const w of writes || []) if (!/^(files|datasets)\/|^dash\/params$/.test(w?.path || "")) throw new ToolError(`Nothing was written: with new_draft a path is files/..., datasets/... or dash/params, which go into the new draft, not ${JSON.stringify(w?.path)}`);
        const { kind = "dashboard", from, replace } = typeof fresh === "object" ? fresh : { kind: String(fresh) };
        try { draft = (await client.call("POST", `${base(aid)}/drafts`, { kind, ...(from ? { from } : {}), ...(replace ? { replace } : {}), ...as() })).id; } catch (e) {
          if (e?.data?.drafts) throw new ToolError(`${e.message}${e.message.includes("replace:") ? " (inside new_draft)" : ""}`);
          throw e;
        }
        writes = (writes || []).map((w) => ({ ...w, path: `drafts/${draft}/${w.path}` }));
        const about = { draft: `drafts/${draft}`, url: artifactLink(aid), next: "The person sees it in the page's place and saves or discards it; tell them. Write into it with edit_dashboard paths under it" };
        if (!writes.length) return pretty(about);
        try { await client.call("POST", `${base(aid)}/write`, { writes, client: "mcp", ...as() }).then((r) => { for (const [p, h] of Object.entries(r.bases || {})) seen.wrote(aid, p, h); }); } catch (e) {
          throw new ToolError(`The draft drafts/${draft} was started, but nothing was written into it: ${e.message}. Write into it with edit_dashboard`);
        }
        return pretty({ ...about, written: writes.map((w) => w.path) });
      }
      if (!Array.isArray(writes) || !writes.length) throw new ToolError("writes is a list with at least one write, e.g. [{\"op\": \"set\", \"path\": \"dash/meta\", \"data\": {\"title\": \"Sales\"}}]");
      const r = await client.call("POST", `${base(aid)}/write`, { writes: await based(aid, writes), client: "mcp", ...as() });
      // a whole write is what this agent knows now; an update only when it was made on what it had read
      for (const [p, h] of Object.entries(r.bases || {})) {
        if (writes.filter((w) => pathOf(w) === p).some(replaces)) seen.wrote(aid, p, h);
        else seen.advance(aid, p, r.before?.[p], h);
      }
      const page = writes.some((w) => /^(drafts\/[^/]+\/)?(files|datasets)\//.test(w?.path || ""));
      return pretty({ written: r.paths, version: r.version, ...(Object.keys(r.bases || {}).length ? { bases: r.bases } : {}), ...(r.over?.length ? { replaced: `${r.over.join(", ")} held a saved row already, maybe the person's; undo_change brings it back` } : {}), url: artifactLink(aid), next: page ? "get_dashboard_report {wait_s: 20} says how the page ran" : "get_dashboard shows the result" });
    },

    async upload_dashboard_file({ id: aid, name, text, base64, from }) {
      await dashOf(aid);
      if (from != null && !name) name = String(from).split(/[\\/]/).pop();
      if (typeof name !== "string" || !name.trim()) throw new ToolError("name is the file's name, e.g. sales.csv");
      let buf;
      if (from != null) buf = localFile(from, { hosted: platform === "hosted", kind: "data", ToolError });
      else if (typeof text === "string") buf = Buffer.from(text, "utf8");
      else if (typeof base64 === "string") buf = Buffer.from(base64, "base64");
      else throw new ToolError("give from (the file's path on this computer), text or base64");
      const r = await client.call("POST", `${base(aid)}/upload?name=${enc(name)}`, buf, { type: "application/octet-stream" });
      return pretty({ ...r, use: `{"kind": "file", "url": "${r.url}", "name": "${r.name}", "format": "${r.format}"} as a dataset's source` });
    },

    async query_source({ id: aid, dataset, params, source, limit = 20, offset = 0 }) {
      await dashOf(aid);
      if (typeof dataset !== "string" || !dataset) throw new ToolError("dataset is a dataset's id");
      const r = await client.call("POST", `${base(aid)}/source/${enc(dataset)}?read=${Math.max(1, Math.min(500, Number(limit) || 20))}`, { params: params || {}, ...(source ? { source } : {}), ...as() });
      if (r.status === "missing") {
        const there = Object.keys((await client.call("GET", base(aid))).datasets || {});
        throw new ToolError(`no dataset ${dataset}; ${there.length ? `the datasets are ${there.join(", ")}` : "there is none yet: edit_dashboard writes one"}`);
      }
      const n = Math.max(1, Math.min(500, Number(limit) || 20)), skip = Math.max(0, Math.floor(Number(offset) || 0));
      // Long cells are cut so that many rows fit; asked for one by one they come whole.
      const cut = (v) => (n > 1 && typeof v === "string" && v.length > LONG ? `${v.slice(0, LONG)}… (${v.length} characters; limit 1 shows it whole)` : v);
      const out = { status: r.status, ...(r.message ? { message: r.message } : {}), columns: r.columns, rows: r.rows.length, truncated: r.truncated };
      if (r.status === "ok") {
        out[skip ? `from_row_${skip + 1}` : "first"] = r.rows.slice(skip, skip + n).map((x) => (Array.isArray(x) ? x.map(cut) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, cut(v)])) : cut(x)));
        if (Number(limit) > 500) out.note = "at most 500 rows at a time: offset shows the next, export_artifact with format csv saves them all";
        const odd = oddNumbers(r.columns, r.rows);
        if (odd.length) out.numbers = odd;
        if (r.value !== undefined) out.value = typeof r.value === "string" ? r.value.slice(0, 4000) : r.value;
        if (r.value !== undefined && !r.rows.length) out.note = "The answer isn't rows: add dash.loader(id, {fn}) in the page to make rows of it.";
      }
      return pretty(out);
    },

    async get_dashboard_report({ id: aid, wait_s = 20, page = false, params, draft }) {
      await dashOf(aid);
      const s = Math.max(0, Math.min(120, Number(wait_s) || 0));
      const r = await client.call("GET", `${base(aid)}/report?wait=${s}${params && Object.keys(params).length ? `&params=${enc(JSON.stringify(params))}` : ""}${draft ? `&draft=${enc(draft)}` : ""}`, null, { ms: (s + 60) * 1000 });
      return reportText(r, { page });
    },
  };
  return { handlers };
}
