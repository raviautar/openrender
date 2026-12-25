// OpenRender title menu, shared parts: Hand off to an agent (a prompt to paste into a coding agent) and
// Details › (Activity, Storage, Hide header for session, Hide comment pins, Hide bottom toolbar).
//
// Activity counts page opens on this server (POST /api/artifacts/<id>/opened, made by the artifact's page only:
// an agent's reads never count): viewers are the distinct names (or share-link visitors), views every open, and a
// dotted line shows the views per day over the last 30 days. Storage is what the artifact's folder holds.

import { icon, esc, toast, store, confirmDialog } from "./ui.js";
import { K, pressed } from "./keys.js";
import { keptCount, many, runtimeInfo } from "./render-call.js";

const enc = encodeURIComponent;

let infoP = null;
const info = () => (infoP ||= fetch("/api/info").then((r) => r.json()).catch(() => ({})));

export function sizeText(n) {
  if (!(n > 0)) return "0 B";
  if (n < 1000) return `${n} B`;
  const u = ["KB", "MB", "GB", "TB"];
  let v = n, i = -1;
  do { v /= 1000; i++; } while (v >= 1000 && i < u.length - 1);
  return `${v < 10 ? Math.round(v * 10) / 10 : Math.round(v)} ${u[i]}`;
}

// ---------- the viewer: a name (the person's, or one this browser was given) or this browser as a visitor

function visitorId() {
  let v = store("oa-visitor");
  if (!v || !/^[A-Za-z0-9]{8,32}$/.test(v)) {
    const b = new Uint8Array(12);
    crypto.getRandomValues(b);
    v = [...b].map((x) => (x % 36).toString(36)).join("");
    store("oa-visitor", v);
  }
  return v;
}

// The page was opened: one view, counted by the server.
export function countView(id) {
  const body = { visitor: visitorId() };
  const name = store("oa-viewer-name");
  if (name) body.viewer = name;
  return fetch(`/api/artifacts/${enc(id)}/opened`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null);
}

// ---------- Hand off to an agent

const HANDOFF = {
  design: {
    what: "design",
    prompt: (link, id) => `Implement this design in this codebase: ${link}\n\nIt is an OpenRender design (id ${id}). Read it with the OpenRender tools: get_canvas {"id": "${id}"} lists its pages and boards, and read_file {"id": "${id}", "path": "project/<board>.dc.html"} gives each board's HTML. Match how it looks, using this codebase's own components and conventions.`,
  },
  slides: {
    what: "deck",
    prompt: (link, id) => `Build this deck in this codebase: ${link}\n\nIt is an OpenRender deck (id ${id}). Read it with the OpenRender tools: get_deck {"id": "${id}"} lists its slides, notes and theme, and read_file {"id": "${id}", "path": "project/<slide>.html"} gives each slide's HTML (project/theme.css holds its fonts, colours and text styles). Keep the slides' words, order and look, using this codebase's own components and conventions.`,
  },
  doc: {
    what: "doc",
    prompt: (link, id) => `Work from this doc in this codebase: ${link}\n\nIt is an OpenRender doc (id ${id}). Read it with the OpenRender tools: get_doc {"id": "${id}"} gives a tab as Markdown and the list of its tabs (with "tab" for each of the others), and list_comments {"id": "${id}"} what people said on it. Do what it asks of this codebase, following this codebase's own conventions, and answer its open comments when you are done.`,
  },
  data: {
    what: "dashboard",
    prompt: (link, id) => `Build this dashboard in this codebase: ${link}\n\nIt is an OpenRender dashboard (id ${id}). Read it with the OpenRender tools: get_dashboard {"id": "${id}"} gives its datasets, their sources and the page's files, query_source gives a source's rows, and read_file {"id": "${id}", "path": "project/files/index.html"} the page itself. Keep every number drawn from its data, using this codebase's own components, data access and conventions.`,
  },
  code: {
    what: "render",
    prompt: (link, id) => `Use this render in this codebase: ${link}\n\nIt is an OpenRender code render (id ${id}). Read it with the OpenRender tools: get_code {"id": "${id}"} gives its kind (a web page, a React component, an SVG, a Mermaid diagram or a code file) and its whole text. Put it where this codebase keeps such things, with its own components and styles.`,
  },
  // a Markdown file: words, no part of a program
  file: {
    what: "file",
    prompt: (link, id) => `Work from this file: ${link}\n\nIt is an OpenRender render (id ${id}), a Markdown file. Read it with the OpenRender tools: get_code {"id": "${id}"} gives its whole text, and edit_code changes it.`,
  },
  motion: {
    what: "animation",
    prompt: (link, id) => `Build this animation in this codebase: ${link}\n\nIt is an OpenRender animation (id ${id}). Read it with the OpenRender tools: get_motion {"id": "${id}", "whole": true} gives its scenes, elements, keyframes and captions, look_at {"id": "${id}", "times": [1, 3]} shows its frames, and export_render {"id": "${id}", "format": "html"} gives one web page that plays it by itself.`,
  },
  "design-system": {
    what: "design system",
    prompt: (link, id) => `Use this design system in this codebase: ${link}\n\nIt is an OpenRender design system (id ${id}). Read it with the OpenRender tools: get_design_system {"id": "${id}"} gives its README, tokens, type, components and assets, and get_design_system {"id": "${id}", "path": "..."} any one file (tokens.css holds the compiled tokens). Bring its tokens, fonts and components into this codebase's own styles and components, following its usage notes.`,
  },
};

export const canHandOff = (type) => !!HANDOFF[type];

// as: what it is handed off as, when its type doesn't say it (a Markdown file is a "file", not code).
export function handoffItem(A, as = null) {
  if (!HANDOFF[A.type]) return null;
  return { label: "Hand off to an agent", icon: "terminal", onSelect: () => openHandoff(A, as) };
}

export async function openHandoff(A, as = null) {
  const h = HANDOFF[as || A.type];
  if (!h) return;
  const base = (await info()).publicUrl || location.origin;
  const link = `${base}/a/${enc(A.id)}`;
  // The comments still open go along: somebody who hands it over means those too.
  const list = await fetch(`/api/artifacts/${enc(A.id)}/comments`).then((r) => (r.ok ? r.json() : null)).catch(() => null), open = (list?.threads || (Array.isArray(list) ? list : [])).filter((t) => t.kind !== "chat" && !t.resolved).length;
  const prompt = h.prompt(link, A.id) + (open && A.type !== "doc" ? `\n\nIt has ${open} open comment${open === 1 ? "" : "s"}: list_comments {"id": "${A.id}"} gives ${open === 1 ? "it" : "them"}. Answer ${open === 1 ? "it" : "each"} when it is done.` : "");
  const d = document.createElement("dialog");
  d.className = "oa-dialog oa-handoff";
  d.setAttribute("aria-labelledby", "handoff-title");
  d.innerHTML = `<div class="ho-head"><h2 id="handoff-title">Hand off to an agent</h2><button type="button" class="icon-btn ho-close" aria-label="Close">${icon("x", 16)}</button></div>
    <p class="ho-sub">Open your coding agent and paste in this prompt.</p>
    <pre class="ho-prompt" tabindex="0" aria-label="The prompt">${esc(prompt)}</pre>
    <textarea class="ho-more" rows="2" placeholder="Add instructions (optional)" aria-label="Add instructions (optional)"></textarea>
    <div class="actions"><button type="button" class="btn primary ho-copy">${icon("copy", 15)}Copy prompt</button></div>`;
  document.body.append(d);
  const more = d.querySelector(".ho-more");
  const full = () => (more.value.trim() ? `${prompt}\n\n${more.value.trim()}` : prompt);
  d.querySelector(".ho-close").addEventListener("click", () => d.close());
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.querySelector(".ho-copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(full()); toast("Prompt copied"); d.close(); } catch {
      // No clipboard (an insecure page): select the words to copy by hand.
      const r = document.createRange();
      r.selectNodeContents(d.querySelector(".ho-prompt"));
      getSelection().removeAllRanges();
      getSelection().addRange(r);
      toast("Select and copy the prompt", { error: true });
    }
  });
  more.addEventListener("keydown", (e) => e.stopPropagation());
  d.addEventListener("close", () => d.remove());
  d.showModal();
  more.focus();
}

// ---------- Activity

export async function openActivity(A) {
  let j = null;
  try { const r = await fetch(`/api/artifacts/${enc(A.id)}/activity`); if (r.ok) j = await r.json(); } catch {}
  j ||= { viewers: 0, views: 0, days: [] };
  const d = document.createElement("dialog");
  d.className = "oa-dialog oa-activity";
  d.setAttribute("aria-labelledby", "activity-title");
  d.innerHTML = `<div class="ho-head"><h2 id="activity-title">Activity</h2><button type="button" class="icon-btn ho-close" aria-label="Close">${icon("x", 16)}</button></div>
    <div class="act-row">
      <div class="act-n"><b>${j.viewers}</b><span>viewer${j.viewers === 1 ? "" : "s"}</span></div>
      <div class="act-n"><b>${j.views}</b><span>view${j.views === 1 ? "" : "s"}</span></div>
      <div class="act-line">${sparkline(j.days)}</div>
    </div>
    ${j.people?.length ? `<ul class="act-people">${j.people.slice(0, 8).map((p) => `<li><span>${esc(p.name)}</span><span>${p.views} view${p.views === 1 ? "" : "s"}</span></li>`).join("")}</ul>` : ""}`;
  document.body.append(d);
  d.querySelector(".ho-close").addEventListener("click", () => d.close());
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.addEventListener("close", () => d.remove());
  d.showModal();
}

// Views per day as a dotted line: a dot each day, joined where there were views.
export function sparkline(days = []) {
  const W = 240, H = 34, n = Math.max(1, days.length);
  const max = Math.max(1, ...days.map((x) => x.views));
  const x = (i) => (n === 1 ? W : 3 + (i * (W - 6)) / (n - 1));
  const y = (v) => H - 4 - ((H - 10) * v) / max;
  const pts = days.map((dd, i) => [x(i), y(dd.views)]);
  const line = pts.length > 1 ? `<path d="M${pts.map((p) => p.map((v) => Math.round(v * 10) / 10).join(" ")).join("L")}" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="1.5 2.5" stroke-linecap="round" opacity=".55"/>` : "";
  const dots = days.map((dd, i) => (dd.views ? `<circle cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="2.2"><title>${esc(dd.date)}: ${dd.views} view${dd.views === 1 ? "" : "s"}</title></circle>` : "")).join("");
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Views per day, last ${n} days">${line}<g fill="currentColor">${dots}</g></svg>`;
}

// ---------- Storage: fetched ahead, so the menu shows it at once

const storage = new Map();   // id -> {total, parts}
export function loadStorage(id) {
  return fetch(`/api/artifacts/${enc(id)}/storage`).then((r) => (r.ok ? r.json() : null)).then(async (j) => {
    const files = j?.parts?.find((p) => p.label === "Files");
    if (files) { const f = (await runtimeInfo(id)).files; files.count = keptCount(f); files.listed = !!f?.personal; }   // a visitor learns of the shared ones only, and has no list
    if (j) storage.set(id, j);
    return j;
  }).catch(() => null);
}

function storageItem(A) {
  const s = storage.get(A.id);
  loadStorage(A.id);
  const parts = s?.parts?.length ? s.parts : [{ label: "Nothing yet", bytes: 0 }];
  const has = (label) => !A.readOnly && parts.some((p) => p.label === label);
  const list = has("Files") && parts.some((p) => p.listed);
  const files = () => import("./files-panel.js").then((m) => m.openFiles({ id: A.id, changed: () => loadStorage(A.id) }));
  const more = [...(s?.folder ? [{ label: "Copy its folder's path", icon: "copy", onSelect: () => copyFolder(s.folder) }] : []), ...(list ? [{ label: "Show the files it keeps", icon: "doc", onSelect: files }] : []), ...(has("Saved data") ? [{ label: "Clear saved data", icon: "trash", danger: true, onSelect: () => clearSaved(A) }] : [])];
  return {
    label: "Storage", icon: "storage", hint: s ? sizeText(s.total) : "…",
    items: [
      ...parts.map((p) => ({ label: p.label, hint: `${p.count ? `${p.count.toLocaleString("en-US")}, ` : ""}${sizeText(p.bytes)}`, onSelect: p.label === "Files" && list ? files : () => {} })),
      ...(more.length ? ["-", ...more] : []),
    ],
  };
}

// Where its files are, for whoever sits at this computer (the server says it to nobody else): to paste in Finder's Go to
// Folder, a terminal or a backup. Said in the toast too, so it can be read without pasting.
async function copyFolder(folder) {
  try { await navigator.clipboard.writeText(folder); toast(`Copied: ${folder}`); }
  catch { toast(`Its files are in ${folder}`); }
}

// What the render saved between visits (lib/runtime-storage.mjs): yours and everyone's, cleared after a yes.
async function clearSaved(A) {
  const { clearRuntimeStorage } = await import("./render-host.js");
  const i = await runtimeInfo(A.id), s = i?.storage, kept = keptCount(i?.files);
  if (!s) { toast("Couldn't load the saved data. Try again", { error: true }); return; }
  const n = s.personal.keys + s.shared.keys;
  if (!n) { toast("Nothing is saved"); return; }
  const ok = await confirmDialog({
    title: "Clear saved data?",
    body: `“${A.title}” saved ${n} item${n === 1 ? "" : "s"} (${sizeText(s.personal.bytes + s.shared.bytes)})${s.shared.keys ? ", some of it shared with everyone who opens it" : ""}. This can't be undone.${kept ? ` The ${many(kept, "file")} it keeps ${kept === 1 ? "stays" : "stay"}.` : ""}`,
    confirm: "Clear", danger: true,
  });
  if (!ok) return;
  try { const k = await clearRuntimeStorage(A.id, "all"); loadStorage(A.id); toast(`Cleared ${k} item${k === 1 ? "" : "s"}`); } catch (e) { toast(e.message, { error: true }); }
}

// The types whose code can ask Claude or use tools: what the person allowed, with a way to take it back.
const RUNS = new Set(["code", "data"]);
const permissionsItem = (A) => (RUNS.has(A.type) && !A.readOnly ? [{ label: "What this render may do", icon: "lock", onSelect: () => import("./render-host.js").then((m) => m.openRuntimePermissions(A)) }] : []);

// ---------- the header, hidden until a reload or the menu again

export const headerHidden = () => document.body.classList.contains("oa-noheader");
export function hideHeader(on) {
  document.body.classList.toggle("oa-noheader", on);
  let b = document.querySelector(".oa-showheader");
  if (on && !b) {
    b = document.createElement("button");
    b.type = "button";
    b.className = "oa-showheader";
    b.setAttribute("aria-label", "Show the header");
    b.dataset.tip = "Show header";
    b.dataset.tipPos = "left";
    b.innerHTML = icon("down", 15);
    b.addEventListener("click", () => hideHeader(false));
    document.body.append(b);
  }
  if (!on) b?.remove();
  window.dispatchEvent(new Event("resize"));
}

// ---------- the bottom toolbar, hidden per viewer and type (⌥⌘.)

const tbKey = (type) => `oa-hide-toolbar:${type}`;
export const toolbarHidden = () => document.body.classList.contains("oa-hide-toolbar");
let tbType = null;
export function hideToolbar(on, { quiet = false } = {}) {
  document.body.classList.toggle("oa-hide-toolbar", on);
  if (tbType) store(tbKey(tbType), on ? "1" : "");
  if (!quiet) toast(on ? `Bottom toolbar hidden. ${K("⌥⌘.")} shows it` : "Bottom toolbar shown");
}
// Types with a bottom toolbar: the shortcut, and the choice read back.
export function initToolbarToggle(type) {
  tbType = type;
  if (store(tbKey(type)) === "1") hideToolbar(true, { quiet: true });
  addEventListener("keydown", (e) => {
    if (pressed(type, e).has("toolbar")) { e.preventDefault(); hideToolbar(!toolbarHidden()); }
  });
}

// Details ›. opts: {pins: {hidden(), set(on)}, toolbar: true, header: {hidden(), set(on)}, extra: [items]}.
export function detailsItems(A, opts = {}) {
  const head = opts.header || { hidden: headerHidden, set: hideHeader };
  const items = [
    { label: "Activity", icon: "activity", onSelect: () => openActivity(A) },
    storageItem(A),
    ...permissionsItem(A),
    "-",
    { label: head.hidden() ? "Show header" : "Hide header for session", icon: "header", onSelect: () => head.set(!head.hidden()) },
  ];
  if (opts.pins) items.push({ label: opts.pins.hidden() ? "Show comment pins" : "Hide comment pins", icon: "eyeOff", onSelect: () => opts.pins.set(!opts.pins.hidden()) });
  if (opts.toolbar) items.push({ label: toolbarHidden() ? "Show bottom toolbar" : "Hide bottom toolbar", icon: "toolbarIcon", hint: K("⌥⌘."), onSelect: () => hideToolbar(!toolbarHidden()) });
  if (opts.extra?.length) items.push("-", ...opts.extra);
  const app = A.installItems?.() || [];
  if (app.length) items.push("-", ...app);
  const related = A.related?.() || [];
  if (related.length) items.push("-", { label: "Related", icon: "link", hint: String(A.relatedCount?.() || ""), items: related });
  if (A.uses) items.push("-", { label: `Uses ${A.uses.title}`, icon: "palette", onSelect: () => { location.href = A.uses.url; } });
  if (A.synced) items.push("-", { label: `Synced from ${A.synced.name}`, icon: "refresh", disabled: true });
  if (A.basedOn) items.push("-", { label: `Based on ${A.basedOn.title}`, icon: "copy", disabled: !A.basedOn.url, onSelect: () => { location.href = A.basedOn.url; } });
  return items;
}
