// OpenRender MCP tools for dashboards: read every document, write them in a batch (all or none), upload a file a
// dataset names, run a source for its rows, and read what the open page reported after a change. Every call goes
// through the server's HTTP API as the agent, so the person's open page redraws at once.

import { makeSeen } from "./seen.mjs";
import { isStarterPage, replaces } from "../lib/dash-files.mjs";
import { own } from "../viewer/own.js";
import { proof, bare } from "../viewer/sheet-read.js";
import { say } from "./say.mjs";
import { nextStep } from "./next-step.mjs";
import { localFile } from "./local-file.mjs";
import { selectedNow } from "./selected.mjs";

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
    description: "A dashboard's documents, datasets, page files and bases. report: how it runs after your last write, what threw or looks wrong; before you hand one over.",
    inputSchema: obj({ id, files: { type: "boolean", description: "false: sizes only." }, draft: { type: "string" }, version: { type: "string" }, report: { type: "boolean" }, params: { type: "object", description: "Filters." }, wait_s: { type: "number", description: "report: 20; 120 at most." }, page: { type: "boolean", description: "report: its markup too." } }, ["id"]),
  },
  {
    name: "edit_dashboard",
    description: "Write a dashboard's documents, all or none: files/index.html {text} (the page), datasets/<id> {title, source: {kind: sheet|file|url|sqlite|store}}, dash/meta, dash/params, dash/look, data/..., drafts/... set replaces, update merges; read what you replace, then get_dashboard with report. All fields: with the first get_dashboard.",
    inputSchema: obj({ id, writes: { type: "array", description: "[{op: set|update|delete, path, data?, base?}]" }, new_draft: { type: "object", description: "{kind}: to propose another form." } }, ["id"]),
    reads: { writes: { type: "array", items: obj({ op: { type: "string", enum: ["set", "update", "delete"] }, path: { type: "string" }, data: { type: "object" }, base: { type: "string" }, merged: { type: "string" } }, ["op", "path"]) } },
  },
  {
    name: "upload_dashboard_file",
    description: "Store a data file and get its url for a dataset's source.",
    inputSchema: obj({ id, name: str("sales.csv..."), text: str("CSV, TSV, JSON or text."), from: str("Or its path here."), base64: str("Or its bytes.") }, ["id"]),
  },
  {
    name: "query_source",
    description: "The rows a dataset gives the page, with its columns.",
    inputSchema: obj({ id, dataset: { type: "string" }, source: { type: "object", description: "To try one first." }, params: { type: "object" }, limit: { type: "number", description: "20; 500 at most." }, offset: { type: "number" } }, ["id", "dataset"]),
  },
  {
    name: "get_dashboard_report", also: "get_dashboard",
    description: "How a dashboard runs after your last write: passed, or what threw or looks wrong and where. Before you hand one over.",
    inputSchema: obj({ id, params: { type: "object", description: "Filters." }, draft: { type: "string" }, wait_s: { type: "number", description: "For a fresh one: 20, at most 120." }, page: { type: "boolean", description: "Its markup as shown too (long)." } }, ["id"]),
  },
];

// The columns of text that are mostly numbers, some of which + can't read: ["amount: 1 of 3 isn't a plain number, like
// \"1,200\", so + gives NaN for it"]. And those with 1.234 for a thousand and more, which Number() takes for one and a bit:
// where a cell elsewhere can only have a comma for its decimals ("12,50") and none of the column's own says otherwise.
const LOOKS = /^[-+−(]?\s*(?:\p{Sc}|[A-Z]{3}\s)?\s*[-−]?\d[\d.,'\s\u00a0]*\s*(?:%|\p{Sc}|[A-Z]{3})?\s*[)-]?$/u;
// (a place on the map, a version or a code has points of its own: 52.370, 1.200)
const POINTED = /(^|[^a-z])(lat|latitude|lon|lng|long|longitude|coords?|coordinates?|breedte|lengte|breite|länge|version|versie|ver|code|ip)([^a-z]|$)/i;
export function oddNumbers(columns = [], rows = []) {
  const out = [], mark = (v) => (typeof v === "string" && /^\D{0,5}\d[\d.,'\s]*\D{0,5}$/.test(v.trim()) ? proof(bare(v.trim())) : null);
  let comma = null;
  for (const c of columns) { const r = rows.find((x) => mark(x[c]) === ","); if (r) { comma = { c, like: r[c] }; break; } }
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
    const large = comma && !POINTED.test(c) ? rows.filter((r) => typeof r[c] === "string" && r[c].includes(".") && Number.isFinite(Number(r[c])) && mark(r[c]) === "") : [];
    if (large.length && other <= plain + odd && !rows.some((r) => mark(r[c]) === ".")) out.push(`${c}: ${large.length.toLocaleString("en-US")} of ${(plain + odd + other).toLocaleString("en-US")} ${large.length === 1 ? "is a thousand and more written" : "are thousands written"} with a point, like ${JSON.stringify(large[0][c])}${comma.c === c ? "" : `, as ${comma.c} has a comma for its decimals (${JSON.stringify(comma.like)})`}: Number() reads ${large.length === 1 ? "it" : "them"} as one and a bit, so take the points out first`);
  }
  return out;
}

export function makeDashTools({ when = (t) => t, platform, client, artifactLink, agent, ToolError, seen = makeSeen() }) {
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
      return `check: not checked since your last write (${why}). Call get_dashboard with report: true${r.seen ? "" : " again"}.${["passed", "failed"].includes(c.state) ? ` The check before that write${c.at ? `, at ${when(c.at)},` : ""} ${c.state}.` : ""}${c.showing && c.showing !== "published" ? `\nshowing: ${c.showing}` : ""}`;
    }
    if (!c) out.push(r.open ? "No report yet: the page is open but hasn't finished a check." : "No report: nobody has the page open, and OpenRender has no browser of its own here to run it. Ask the person to open the link, then call get_dashboard_report again.");
    else {
      out.push(`showing: ${c.showing && c.showing !== "published" ? c.showing : "the dashboard itself"}`);
      out.push(`check${r.draft ? ` of drafts/${r.draft}` : ""}: ${c.state}${c.at ? ` at ${when(c.at)}` : ""}${r.draft && !r.params ? ", run in OpenRender's own browser" : r.params ? `, with ${JSON.stringify(r.params)}, run in OpenRender's own browser` : c.by === "server" ? ", run in OpenRender's own browser (nobody has the page open)" : ""}`);
      for (const e of c.page || []) out.push(`  - ${e.what}${e.where ? ` (where: ${e.where})` : ""}`);
      if (c.loading?.length) out.push(`  still loading: ${c.loading.join(", ")}`);
      if (c.hints?.length) out.push("hints (the check doesn't fail on these; they are for whoever can't see the page):", ...c.hints.map((h) => `  - ${h.what}${h.where ? ` (where: ${h.where})` : ""}`));
    }
    if (r.runs) {
      out.push("runs:");
      for (const [k, s] of Object.entries(r.runs.sources || {})) out.push(`  ${k}: ${s.status}${s.rows != null ? `, ${s.rows} rows` : ""}${s.message ? ` (${nextStep(s.message)})` : ""}`);
      for (const e of r.runs.errors || []) out.push(`  error: ${e.what}${e.where ? ` (where: ${e.where})` : ""}`);
      for (const m of r.runs.marks || []) out.push(`  mark: ${m.where ? `${m.where}: ` : ""}${m.problem}`);
    }
    if (page && r.page?.html) out.push("", `page (as it shows, ${r.page.width || "?"} px wide${r.page.filters && Object.keys(r.page.filters).length ? `, filters ${JSON.stringify(r.page.filters)}` : ""}):`, r.page.html);
    return out.join("\n");
  }

  const readCall = (aid, p) => { const m = /^drafts\/([^/]+)\//.exec(p); return `get_dashboard ${JSON.stringify({ id: aid, ...(m ? { draft: m[1] } : {}) })}`; };

  async function based(aid, writes) {
    const { writes: out, unread } = await basedWrites(writes, { known: (p) => seen.get(aid, p), read: () => client.call("GET", base(aid)) });
    if (unread.length) throw new ToolError(`Nothing was written: ${unread.join(", ")} ${unread.length > 1 ? "are" : "is"} there already and you haven't read ${unread.length > 1 ? "them" : "it"} on this connection, so a change made there since (the user's, another agent's, or yours in another chat) could be lost. Call ${readCall(aid, unread[0])}, make your change in what it shows, and write again with the base it lists for ${unread.length > 1 ? "each" : "it"}: {"op": "set", "path": "${unread[0]}", "base": "…", "data": …}`);
    return out;
  }

  // A draft whose dashboard changed under it: what to do so that Save loses nothing.
  const behind = (k, changed) => Object.entries(changed || {}).map(([p, h]) => `  ${p} changed on the dashboard after this draft began: put those changes into drafts/${k}/${p} and write it with merged: "${h}", or Save asks the person which one to keep`);

  const handlers = {
    async get_dashboard({ id: aid, files = true, draft = null, version = null, report, params, wait_s, page }) {
      // How it runs, as get_dashboard_report says.
      if (report) { if (version) throw new ToolError("report goes with the dashboard as it is now, not a version"); return handlers.get_dashboard_report({ id: aid, draft: draft ?? undefined, params, wait_s, page }); }
      if (params != null || wait_s != null || page != null) throw new ToolError("params, wait_s and page go with report: true");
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
      const { selected: picked } = a.readOnly ? {} : await selectedNow(client, aid);
      const out = [`Dashboard “${a.title}” (${aid}) · ${artifactLink(aid)}`, ...(picked ? [`Selected: ${picked}`] : []), ""];
      if (d.old?.months) out.push(`Its sheet ${d.old.sheet} (“${d.old.title}”) has ${d.old.months.map((x) => `“${x}”`).join(", ")} since this page was made; the page shows the months it was made with. To show it, put the name in that dataset's source.columns and wherever the page names the month before it. The person can press “Make it again” on the page instead, which writes it anew.`, "");
      else if (d.old) out.push(`Its totals may be too high: an older OpenRender made this page from the sheet ${d.old.sheet}${d.old.title ? ` (“${d.old.title}”)` : ""} and could count its total rows twice. ${d.old.gone ? "That sheet is gone." : `Tell the person: the page has “Make the numbers again” for them. Or turn_into ${JSON.stringify({ id: d.old.sheet, to: "dashboard" })} makes a new one beside it.`}`, "");
      const says = (k, text) => out.push(d.broken?.[`dash/${k}`] ? `dash/${k}: (can't be read, see below)` : read(`dash/${k}`, `dash/${k}: ${text}`));
      says("meta", JSON.stringify(d.meta));
      says("params", JSON.stringify(d.params));
      says("look", `${d.look ? JSON.stringify({ ...d.look, names: undefined, classes: undefined }) : "(none: the default look)"}`);
      if (d.look?.system?.designSystem) out.push(`Uses the design system ${d.look.system.name || ""} (${d.look.system.designSystem}): ${artifactLink(d.look.system.designSystem)}. The page takes its colours, fonts and corners, and follows edits to it. ${Object.keys(d.look.names?.light || {}).length ? `Its own names work in the page: write ${Object.keys(d.look.names.light).filter((k) => !/^(font|space|radius|border|shadow)/.test(k)).slice(0, 3).map((k) => `var(--${k})`).join(", ") || "var(--name)"}, never a value copied from it${d.look.classes ? ", and its type styles and components by their classes" : ""}. ` : ""}Read it with get_design_system ${d.look.system.designSystem}.`);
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
      return pretty({ written: r.paths, version: r.version, ...(Object.keys(r.bases || {}).length ? { bases: r.bases } : {}), ...(r.over?.length ? { replaced: `${r.over.join(", ")} held a saved row already, maybe the person's; undo_change brings it back` } : {}), url: artifactLink(aid), next: page ? "get_dashboard with report: true says how the page ran" : "get_dashboard shows the result" });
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
      const n = Math.max(1, Math.min(500, Number(limit) || 20)), skip = Math.max(0, Math.floor(Number(offset) || 0));
      const r = await client.call("POST", `${base(aid)}/source/${enc(dataset)}?read=${n}&offset=${skip}&cut=${n > 1 ? LONG : 0}`, { params: params || {}, ...(source ? { source } : {}), ...as() });
      if (r.status === "missing") {
        const there = Object.keys((await client.call("GET", base(aid))).datasets || {});
        throw new ToolError(`no dataset ${dataset}; ${there.length ? `the datasets are ${there.join(", ")}` : "there is none yet: edit_dashboard writes one"}`);
      }
      // Long cells are cut so that many rows fit; asked for one by one they come whole.
      const cut = (v) => (n > 1 && typeof v === "string" && v.length > LONG ? `${v.slice(0, LONG)}… (${v.length} characters; limit 1 shows it whole)` : v);
      const out = { status: r.status, ...(r.message ? { message: nextStep(r.message) } : {}), columns: r.columns, rows: r.rows.length, truncated: r.truncated };
      if (r.status === "ok") {
        // Rows of the columns' fields, each a list in their order: a row a line, at half the words of its fields named.
        const cols = Array.isArray(r.columns) ? r.columns : [], flat = cols.length > 0 && r.rows.every((x) => x && typeof x === "object" && !Array.isArray(x) && Object.keys(x).every((k) => cols.includes(k)));
        out[skip ? `from_row_${skip + 1}` : "first"] = r.rows.slice(skip, skip + n).map((x) => (flat ? cols.map((c) => cut(x[c] ?? null)) : Array.isArray(x) ? x.map(cut) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, cut(v)])) : cut(x)));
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
