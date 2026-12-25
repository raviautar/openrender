// OpenRender dashboard page: the bars around a dashboard, the sandboxed frame its page runs in, and what the
// person does with it: Sources (every figure's source, a file's rows, a live request with its filters and rules, a
// calculation's code), the pencil (the page's words edited in place), Properties (a look and style tweaks),
// comments, version history, print, download and embed.
//
// The frame (viewer/dash-runtime.js) has no origin of its own, so it never calls the server: it asks this page for a
// dataset, this page runs the source on the server and sends the rows in. A write by the agent comes in as a changed
// event: the page's files rebuild the frame (the new one is built out of sight and swapped in when ready), a
// dataset's source loads again, a look restyles at once, saved rows reload every source that reads them.

import { LINK_DROP_SAID } from "./link-drop.js";
import { askName, nameButton, nameLine, nameNow, noVersions, verLabel } from "./version-name.js";
import { icon, esc, decoded, toast, say, openDialogOrMenu, openMenu, relTime, confirmDialog, TYPES, openNewMenu, api, shownBottom, menuButton, menuJustLeft, touchOnly } from "./ui.js";
import { preparePage, sourceRight, plainError } from "./dash-html.js";
import { lookCss, BASE_CSS, FONT_LINK, LOOKS, DEFAULT_LOOK, CHART_PALETTES, PAGE_COLORS, FONTS, TEXT_SIZES, resolveLook, lookName, LOOK_NOW } from "./dash-looks.js";
import { avatarColor, initial, face, shown, shortTime, statusOf } from "./threads.js";
import { K, pressed } from "./keys.js";
import { attachRuntime } from "./render-host.js";
import { webHref } from "./links.js";
import { own } from "./own.js";
import { saveDraft as saveAsking, startDraft } from "./dash-drafts.js";
import { partAt, cutOf, lastPart, without, withFilter, handPlan, firstFilter, isWide, widened, sized, WIDE } from "./dash-hand.js";
import { saveOn, savePencil as sendPencil, pageView, placeEdits, saveFile } from "./dash-saves.js";
import { keepAside } from "./file-parts.js";
import { later, lineBack } from "./later.js";
import { leftHere } from "./left-here.js";
import { save as saveBlob } from "./save-file.js";
import { decodeText, freeId, withFonts, pageErrors, sourceNote, cutRows, docsToSend, frameScript } from "./dash-page.js";
import { initAreas, keepFocus, alongChoices, frameKeys } from "./dash-keys.js";
import { keepTrying, isLater, down, checkFile, jsonFrom } from "./save-wait.js";
import { draftStore, keepTyping, leftOver } from "./comment-drafts.js";
import { hideToolbar, toolbarHidden } from "./page-first.js";
import { dataAge, keepFresh, minutesOf, everyText, INTERVALS } from "./dash-refresh.js";

const $ = (s) => document.querySelector(s);
const enc = encodeURIComponent;
const CLIENT = "page-" + Math.random().toString(36).slice(2, 10);
const ROW_WAIT = 17000;     // what a page's own save may take: dash-runtime.js stops waiting after 20 s
const BLANK = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
const LIVE = new Set(["url", "sqlite", "sheet"]);
const PAGE = "files/index.html";
const CELLS = later("./dash-cells.js", { plain: true });      // where a number picked in Sources comes from
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// What this page writes: how many are on their way, and how many there were.
const writes = { open: 0, sent: 0 };
async function req(method, url, body, type, limit) {
  if (method === "GET" || /\/dash\/(report|source\/[^/]+)$/.test(url)) return ask(method, url, body, type);
  writes.open++; writes.sent++;
  try { return await ask(method, url, body, type, limit); } finally { writes.open--; }
}
const sentAs = async (body, type) => {
  if (body == null) return { headers: {} };
  let sent = type ? body : JSON.stringify(body), zip = {};
  if ((sent.size ?? sent.length) > 1e6) ({ body: sent, headers: zip } = await (await import("./zip-long.js")).zipLong(sent));    // a long CSV, on the hosted site
  return { headers: { "content-type": type || "application/json", ...zip }, body: sent };
};
// a source takes as long as where it reads from, three minutes at most; everything else less
const ask = async (method, url, body, type, limit) => jsonFrom(url, {
  method, ...(await sentAs(body, type)),
  limit: /\/dash\/source\/[^/]+$/.test(url) ? 180000 : limit,
});

// What the page's frame runs, read as text. (site/lib/supabase/host.mjs reads their names here and asks for them ahead.)
const FRAME_TEXTS = ["dash-d3", "dash-runtime", "dash-formats", "render-bridge", "chart-say", "dash-read", "dash-trace"];
let LIBS = null;
function libs() {
  if (!LIBS) LIBS = Promise.all(FRAME_TEXTS.map((f) => new URL(`./${f}.js`, import.meta.url).href).map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`${u} didn't load`); return r.text(); })))
    .then(([d3, runtime, formats, bridge, say, read, trace]) => [d3, frameScript(say, runtime, read, trace), formats, bridge])
    .catch((e) => { LIBS = null; throw e; });
  return LIBS;
}

export function blanksOf(source) {
  const out = new Set();
  const scan = (s) => { if (typeof s === "string") for (const m of s.matchAll(BLANK)) out.add(m[1]); };
  if (!source || typeof source !== "object") return [];
  if (source.kind === "url") { scan(source.url); for (const v of Object.values(source.headers || {})) scan(v); }
  else if (source.kind === "sheet") { scan(source.range); scan(source.sheet); }
  else if (source.kind === "sqlite") scan(source.query);
  return [...out];
}

const safeJson = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
const noClose = (t) => String(t).replace(/<\/script/gi, "<\\/script");

// A look linked to a design system (look.system.designSystem) follows it: the system's current look, read from the
// server, with the person's tweaks on top. What dash/look stores is the look as it was when picked, used until then.
// system.look: by which rules (dash-looks.js LOOK_NOW); without one it looks as it did before they were counted, until the
// system changes. system.classes: the system's own classes too.
const SYS_LOOKS = new Map();
const sysLook = (look) => { const id = look?.system?.designSystem; const l = id && SYS_LOOKS.get(id); if (!l) return look; const { classes, ...rest } = l, { look: number, classes: on } = look.system; return { ...rest, system: { ...l.system, ...(number ? { look: number } : {}), ...(on ? { classes: true } : {}) }, ...(on && classes ? { classes } : {}), ...(look.tweaks ? { tweaks: look.tweaks } : {}) }; };

// The frame's whole document: the look, the libraries, what the page needs to start, and the page.
// The same to draw with: on the hosted site a frame can't read a font from its address (it is nobody there), so the page
// reads it and the look holds it. Never saved: what is saved comes from sysLook.
const FONTS_IN = new Map();    // a look's font rules -> {rules: the same with the fonts in them, all: none is missing}
const drawLook = (look) => { const l = sysLook(look), f = FONTS_IN.get(l?.fontFaces); return f ? { ...l, fontFaces: f.rules } : l; };
const readFont = async (url) => { const r = await fetch(url); return r.ok ? dataUrl(await r.blob()) : null; };
async function dataUrl(blob) {
  const b = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return `data:${blob.type || "font/woff2"};base64,${btoa(s)}`;
}

export function buildSrcdoc(docs, { d3, runtime, formats = "", bridge = "", theme = "light", mode = "select", params = {}, user = "you", userName = "You", embed = null, hash = null, results = null, key = null, readOnly = false, look = drawLook(docs.look) }) {
  const files = docs.files || {};
  const prep = preparePage(files["index.html"] || "", files);
  const init = {
    datasets: Object.fromEntries(Object.entries(docs.datasets || {}).map(([k, v]) => [k, { title: v.title || k }])),
    defaults: docs.params || {}, params, user, userName, theme, mode, embed, hash, static: !!results, scripts: [], key: key || undefined,
    // the filters each source uses, the dashboard's keys, and in a downloaded copy each source's rows
    filters: Object.fromEntries(Object.entries(docs.datasets || {}).map(([k, v]) => [k, blanksOf(v.source)]).filter(([, v]) => v.length)), keys: frameKeys(readOnly),
    ...(results ? { results } : {}),
  };
  const lang = String(docs.meta?.lang || "en").replace(/[^A-Za-z0-9-]/g, "") || "en";
  const head = `<!doctype html>\n<html lang="${lang}" data-theme="${theme}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<link rel="stylesheet" href="${FONT_LINK}">\n<style id="dash-base">${BASE_CSS}</style>\n<style id="dash-look">${lookCss(look)}</style>\n<script>window.__DASH=@@INIT@@;</script>\n<script>\n${noClose(d3)}\n</script>\n<script>\n${noClose(runtime)}\n</script>\n${formats ? `<script>\n${noClose(formats)}\n</script>\n` : ""}${bridge ? `<script>\n${noClose(bridge)}\n</script>\n` : ""}</head>\n<body>\n<div id="dash-root">`;
  const lines = head.split("\n").length - 1;
  init.scripts = prep.scripts.map((s) => ({ ...s, line: s.line + lines }));
  return { html: head.replace("@@INIT@@", () => safeJson(init)) + prep.html + "</div>\n</body>\n</html>\n", prep };
}

const fmtShort = (v) => {
  if (v == null) return "—";
  if (typeof v === "number") return Math.abs(v) >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 1 }) : String(Math.abs(v) < 0.1 ? Number(v.toPrecision(3)) : Math.round(v * 1000) / 1000);
  if (typeof v === "string") return v.length > 18 ? v.slice(0, 17) + "…" : v;
  if (Array.isArray(v)) return `${v.length} row${v.length === 1 ? "" : "s"}`;
  if (typeof v === "object") return "1 row";
  return String(v);
};
const cellText = (v) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
const bytes = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
function day(iso) {
  const d = new Date(iso), n = new Date();
  const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === n.toDateString()) return `Today at ${t}`;
  const y = new Date(n); y.setDate(n.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Yesterday at ${t}`;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) })} at ${t}`;
}
// the formats a draft can take, as Properties lists them (lib/dash-files.mjs has the same)
const FORMATS = { dashboard: "Dashboard", scrollyteller: "Scrollyteller", "visual-short": "Visual short", "visual-analysis": "Visual analysis", letter: "Letter" };
const fsvg = (d) => `<svg class="i" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const FI = {
  dashboard: fsvg('<rect x="4" y="4.5" width="16" height="15" rx="2"/><path d="M4 10h16M10.5 10v9.5"/>'),
  scrollyteller: fsvg('<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8h7M8.5 11.5h7M8.5 15h4"/>'),
  "visual-short": fsvg('<circle cx="12" cy="12" r="8"/><path d="m10.2 8.8 5 3.2-5 3.2z"/>'),
  "visual-analysis": fsvg('<path d="M4.5 4.5v15h15"/><path d="m7.5 15 3.5-4 3 2.5 4.5-6"/>'),
  letter: fsvg('<path d="M6 3.5h12v17H6z"/><path d="M9 7.5h3M9 11h6M9 14h6M12.5 17.5H15"/>'),
};
const ago = (iso) => { const r = relTime(iso); return r === "now" ? "now" : r; };
const DI = {
  db: '<svg class="i" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="6" rx="7" ry="2.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5 6v6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12v6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  file: '<svg class="i" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z M14 3.5V8h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  fx: '<svg class="i" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4.5c-2 0-2.8 1.2-3.2 3.4L9.4 18.6c-.4 2-1.3 2.9-3 2.9M7.5 10h7M14 13l5 5m0-5-5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  live: '<svg class="i" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h3l2.5-6 5 12 2.5-6h3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  rows: '<svg class="i" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 6.5h15M4.5 12h15M4.5 17.5h15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  info: '<svg class="i" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 11v5M12 8v.01" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  expand: '<svg class="i" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4.5h5.5V10M10 19.5H4.5V14M19.5 4.5 13.5 10.5M4.5 19.5l6-6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  warn: '<svg class="i" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5 21 19.5H3z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 10v4.5M12 17v.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  print: '<svg class="i" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V4.5h10V9M7 16.5H5.5a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1h13a1 1 0 0 1 1 1v5.5a1 1 0 0 1-1 1H17M7 13.5h10v6H7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
};

export async function startDash(A, ctx = {}) {
  const base = `/api/artifacts/${enc(A.id)}/dash`;
  const bare = !!ctx.bare;
  const threads = ctx.threads || null;
  document.body.classList.add("is-dash");
  if (bare) document.body.classList.add("dx-bare");
  for (const s of ["#stage", "#zoom", "#empty"]) { const el = $(s); if (el) el.hidden = true; }

  const S = {
    docs: await req("GET", base),
    setVals: {}, tool: "select", panel: null, frame: null, next: null, versionFrame: null, cache: new Map(), results: new Map(), panelAsked: new Map(),
    calcs: [], report: null, pick: null, undo: [], redo: [], printing: false, finds: new Map(), embed: null, pinsHidden: false,
  };
  let [d3, runtime, formats, bridge] = await libs();
  async function followSystem(send = true) {
    const id = S.docs.look?.system?.designSystem;
    if (!id) return;
    try { SYS_LOOKS.set(id, await req("GET", `/api/artifacts/${enc(id)}/ds/look${S.docs.look.system.look >= 2 ? "" : "?before=1"}`)); } catch { return; }
    fontsIn(id);
    if (send) { sendLook(); renderProps(); }
  }
  async function fontsIn(id) {
    const look = SYS_LOOKS.get(id), rules = look?.fontFaces;
    if (!ctx.hosted?.() || !rules || FONTS_IN.get(rules)?.all) return;
    // A font that doesn't load now is asked for the next time the system is read.
    let all = true;
    const got = await withFonts(look, async (url) => { const d = await readFont(url).catch(() => null); all &&= !!d; return d; });
    FONTS_IN.set(rules, { rules: got.fontFaces, all });
    if (S.docs.look?.system?.designSystem === id) sendLook();
  }
  await followSystem(false);
  const H = new URLSearchParams(location.search);
  // ?take=<filters as JSON>: the server's browser reads out what the page shows, for Turn into (lib/turn-page.mjs). What
  // the frame answers is put on this page as text, and nothing the dashboard does then is saved.
  const taking = bare && H.has("take");
  // ?run=1: the server's browser opens the page when nobody else has, so it can say how it ran (lib/look.mjs).
  const running = bare && H.has("run");
  // With &params=<filters as JSON> it opens with those filters, and what it reports is put on this page: it is no report
  // on the dashboard as it opens. &draft=<id>: that draft in the page's place, the same way.
  const drafted = running ? H.get("draft") : null;
  // &steps=1: the page is used first (look_at steps): what it reports stays on this page too, and a row it saves is kept
  // here only (window.openRenderKept, which lib/look.mjs reads out), never sent.
  const stepping = running && H.has("steps");
  const asked = running && (H.has("params") || !!drafted || stepping);
  const kept = stepping ? (window.openRenderKept = { rows: new Map() }).rows : null;
  if (H.has("params") && asked) { try { const v = JSON.parse(H.get("params")); if (v && typeof v === "object" && !Array.isArray(v)) S.setVals = v; } catch {} }
  if (taking) {
    try { const v = JSON.parse(H.get("take") || "{}"); if (v && typeof v === "object" && !Array.isArray(v)) S.setVals = v; } catch {}
    formats += "\n" + await fetch(new URL("./dash-take.js", import.meta.url)).then((r) => (r.ok ? r.text() : ""));
  }
  const hash = decoded(location.hash.slice(1));
  if (hash && !/^(comment-|chat$|sheet=|tab=)/.test(hash) && !bare) { S.embed = hash; document.body.classList.add("dx-embed"); }

  // ---------- the page's parts

  const stage = document.createElement("main");
  stage.id = "dash-stage";
  stage.innerHTML = `<div class="dx-version" hidden></div>`;
  document.body.insertBefore(stage, $("#toolbar"));
  const card = document.createElement("div");
  card.className = "dx-card sx-card";
  card.hidden = true;
  document.body.append(card);

  if (!bare) {
    const left = $(".subbar .left"), right = $(".subbar .right");
    left.insertAdjacentHTML("afterbegin", `<span class="split"><button type="button" class="text-btn dx-updated" data-tip="Load every source again" data-tip-pos="right"></button><button type="button" class="icon-btn caret" id="dx-refresh-more" aria-label="Refresh options" aria-haspopup="menu">${icon("down", 12)}</button></span>`);
    right.insertAdjacentHTML("afterbegin", `
      <button type="button" class="icon-btn" id="dx-props" aria-pressed="false" aria-label="Properties" data-tip="Properties" data-tip-pos="left">${icon("sliders", 16)}</button>
      <button type="button" class="icon-btn wide" id="dx-sources" aria-pressed="false" aria-label="Sources" data-tip="Sources" data-tip-pos="left">${DI.db}<span class="dx-count"></span></button>
      <span class="split" id="dx-comments-split"><button type="button" class="icon-btn" id="dx-comments" aria-pressed="false" aria-label="Comments" data-tip="Comments" data-tip-pos="left">${icon("comment", 16)}</button><button type="button" class="icon-btn caret" id="dx-comments-more" aria-label="Comment options" aria-haspopup="menu">${icon("down", 12)}</button></span>`);
    $("#more-btn").insertAdjacentHTML("afterend", `<button type="button" class="icon-btn" id="dx-new-btn" aria-label="New" aria-haspopup="menu" data-tip="New">${icon("plus", 16)}</button>`);
    const tb = $("#toolbar");
    tb.hidden = false;
    tb.classList.add("dx-toolbar");
    tb.setAttribute("aria-label", "Dashboard tools");
    tb.innerHTML = `<button type="button" class="icon-btn" data-tool="select" aria-pressed="true" aria-label="Select" data-tip="Select  V" data-tip-pos="top">${icon("cursor", 16)}</button>
      <button type="button" class="icon-btn" data-tool="pencil" aria-pressed="false" aria-label="Edit words" data-tip="Edit words  E" data-tip-pos="top" ${A.readOnly ? "disabled" : ""}>${icon("edit", 16)}</button>
      ${A.readOnly ? "" : `<button type="button" class="icon-btn dx-add" aria-label="Add" aria-haspopup="menu" data-tip="Add a chart, a figure, a text or a filter" data-tip-pos="top" hidden>${icon("plus", 16)}</button>`}
      <button type="button" class="icon-btn dx-undo" aria-label="Undo" data-tip="Undo your last edit" data-tip-pos="top" hidden>${icon("undo", 16)}</button>
      <span class="sep"></span>
      <button type="button" class="text-btn ask" data-tip="Ask your agent about this dashboard" data-tip-pos="top">${icon("sparkle", 15)}<span>Ask agent</span></button>`;
    tb.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.tool) setTool(b.dataset.tool);
      else if (b.classList.contains("dx-undo")) undoPencil();
      else if (b.classList.contains("dx-add")) openMenu(b, addItems(S.pick?.part ? S.pick : null));
      else if (b.classList.contains("ask")) ctx.chat?.()?.open(aboutText(S.pick));
    });
    $(".dx-updated").addEventListener("click", () => reloadData());
    $("#dx-refresh-more").addEventListener("click", (e) => openMenu(e.currentTarget, refreshItems()));
    $("#dx-props").addEventListener("click", () => (S.panel?.kind === "props" ? closePanel() : openProps()));
    $("#dx-sources").addEventListener("click", () => (S.panel?.kind === "sources" ? closePanel() : openSources({ into: true })));
    $("#dx-comments").addEventListener("click", () => (S.panel?.kind === "comments" ? closePanel() : openComments()));
    menuButton($("#dx-comments-more"), () => [
      { label: "Show all comments", icon: "comment", onSelect: () => openComments() },
      ...(threads && !A.readOnly ? [{ label: "Comment on an area", icon: "comment", onSelect: () => { post(S.frame, { t: "area-mode" }); toast("Drag over what your comment is about. Escape to stop.", { ms: 4000 }); } }] : []),
      { label: S.pinsHidden ? "Show comment pins" : "Hide comment pins", icon: "eyeOff", onSelect: () => { S.pinsHidden = !S.pinsHidden; sendPins(); } },
    ], { align: "right" });
    $("#dx-new-btn").addEventListener("click", (e) => openNewMenu(e.currentTarget));
  }

  // ---------- theme: the app's, or the one this viewer picked for this dashboard

  const APPEAR_KEY = `oa-dash-appearance-${A.id}`;
  const appearance = () => { if (bare) return new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light"; try { return localStorage.getItem(APPEAR_KEY) || "app"; } catch { return "app"; } };
  const frameTheme = () => {
    const a = appearance();
    if (a === "light" || a === "dark") return a;
    const t = document.documentElement.dataset.theme;
    if (t === "light" || t === "dark") return t;
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  };
  new MutationObserver(() => sendLook()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => sendLook());

  // ---------- frames

  const frames = new Set();
  // On a phone the tools step aside while he reads down, and come back when he scrolls up or reaches the end, as a doc's do.
  function aside(dy, atEnd) {
    if (Math.abs(dy) < 8) return;
    document.querySelector(".dx-toolbar")?.classList.toggle("tucked", dy > 0 && !atEnd && S.tool !== "pencil" && matchMedia("(max-width: 640px)").matches);
  }
  // The bottom toolbar floats over the page: one that scrolls goes on this far under its end, so its last row can be read.
  const roomBelow = () => { const tb = document.querySelector(".dx-toolbar"), r = tb?.getBoundingClientRect?.(); if (tb?.classList.contains("tucked")) return S.room || 0; return S.room = r?.height ? Math.round(innerHeight - r.top + 12) : 0; };
  new MutationObserver(() => { for (const f of frames) if (f.ready && !f.version) post(f, { t: "room", px: roomBelow() }); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  const post = (f, msg) => { try { f?.el.contentWindow?.postMessage({ oa: "dash", ...msg }, "*"); } catch {} };
  const live = () => S.frame;
  let onReport = () => {};
  // The frame on show, and the focus into it: where it was in there, or at a place another frame told (at, y).
  const onShow = () => S.versionFrame || (S.draftFrame && !S.draftFrame.el.hidden ? S.draftFrame : null) || S.frame;
  function intoFrame(where = {}, f = onShow()) { if (!f) return; f.el.focus(); post(f, { t: "focus", ...where }); }
  initAreas({ frame: onShow, into: intoFrame });
  const frameMode = () => (S.tool === "pencil" ? "pencil" : S.panel?.kind === "sources" ? "sources" : "select");

  // What a frame was drawn from: the page's files (their hashes), the filters' defaults, the language and which sources
  // there are. When any of it is another now, the page is drawn again.
  const drawnOf = (docs) => ({ files: Object.fromEntries(Object.entries(docs.bases || {}).filter(([p]) => p.startsWith("files/")).sort()), params: docs.params || {}, lang: docs.meta?.lang || null, ids: Object.keys(docs.datasets || {}).sort() });
  const latest = () => S.next || S.frame;
  const behind = () => !!latest() && !same(latest().drawn, drawnOf(S.docs));

  // Each frame has its own filters (vals): what is picked in an earlier version or a draft stays there. S.setVals are
  // the dashboard's own.
  function makeFrame(docs, { version = null, draft = null, vals = S.setVals } = {}) {
    const theme = frameTheme();
    // Known to this document alone: another page the frame goes to can't speak as this one.
    const key = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const { html, prep } = buildSrcdoc(docs, {
      key, readOnly: !!A.readOnly,
      d3, runtime, formats, bridge, theme, mode: version ? "select" : frameMode(), params: vals, user: S.docs.user || "you", userName: threads?.state.user?.name || "You",
      embed: version ? null : S.embed, hash: null,
    });
    const el = document.createElement("iframe");
    el.className = "dx-frame";
    el.title = docs.meta?.title || A.title;
    // (which keys work may have changed outside it: single ones can be turned off)
    el.addEventListener("focus", () => post(f, { t: "keys", ...frameKeys(!!A.readOnly) }));
    el.setAttribute("sandbox", "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox");
    const text = (docs.files || {})["index.html"] || "";
    const f = { el, docs, text, view: pageView(text, prep.nodes), drawn: version ? null : drawnOf(docs), vals: { ...vals }, born: { ...vals }, seq: S.docs.seq || 0, wanted: new Set(), asked: new Map(), got: new Map(), ready: false, version, draft, embeddable: [] };
    frames.add(f);
    // A Visual short keeps its controls (progress, chapters, speed) clear of the bottom toolbar: the frame ends above it.
    if (!version) document.body.classList.toggle("dx-short", /class=["'][^"']*\bvs\b/.test(f.text));
    if (version) { el.classList.add("version"); stage.append(el); }
    else if (S.frame) { el.classList.add("next"); stage.append(el); S.next?.rt?.detach(); S.next?.el.remove(); if (S.next) frames.delete(S.next); S.next = f; }
    else { stage.append(el); S.frame = f; }
    // Its scripts may ask Claude, once the person says yes (lib/runtime.mjs). A dashboard saves rows with its own
    // store, and its frame may load from other sites, so it gets neither render storage nor tools.
    f.code = docs.code || "";
    if (!version && !draft && !bare && !S.embed) f.rt = attachRuntime(el, { id: A.id, hash: () => f.code, readOnly: !!A.readOnly, only: ["claude"], title: () => A.title, web: true, oneLoad: true, key, shown: () => f === S.frame && !S.draftFrame && !el.hidden });
    el.srcdoc = html;
    return f;
  }
  function dropFrame(f) { if (!f) return; if (SPEAK?.f === f) stopSpeaking(); f.rt?.detach(); frames.delete(f); f.el.remove(); if (S.lifting === f) lifted(null); }

  // ---------- reading aloud: the frame sends the words of its data-read element, a paragraph at a time; the voice is
  // this page's (a sandboxed frame has no voice of its own). Only where the browser has a voice for the language.

  let SPEAK = null;   // {f, parts, i, phase}
  const synth = () => (typeof speechSynthesis !== "undefined" ? speechSynthesis : null);
  function voiceFor(lang) {
    const list = synth()?.getVoices?.() || [];
    const l = String(lang || "en").toLowerCase(), base = l.split("-")[0];
    return list.find((v) => v.lang?.toLowerCase() === l) || list.find((v) => v.lang?.toLowerCase().split(/[-_]/)[0] === base) || null;
  }
  const hasVoice = (lang) => !!voiceFor(lang);
  synth()?.addEventListener?.("voiceschanged", () => { for (const f of frames) if (f.readLang) post(f, { t: "voice", ok: hasVoice(f.readLang) }); });
  function speak(f, parts) {
    const s = synth();
    if (!s || !parts.length) return;
    stopSpeaking();
    const me = { f, parts, i: 0, phase: "starting" };
    SPEAK = me;
    const say = (i) => {
      if (SPEAK !== me) return;
      if (i >= parts.length) { me.phase = "ended"; post(f, { t: "spoken", i: parts.length - 1, phase: "ended" }); SPEAK = null; return; }
      me.i = i;
      const u = new SpeechSynthesisUtterance(parts[i].text);
      const v = voiceFor(parts[i].lang);
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = parts[i].lang || "en";
      u.onstart = () => { if (SPEAK === me) { me.phase = "playing"; post(f, { t: "spoken", i, phase: "playing" }); } };
      u.onend = () => say(i + 1);
      u.onerror = (e) => { if (SPEAK === me && e.error !== "interrupted" && e.error !== "canceled") say(i + 1); };
      s.speak(u);
    };
    post(f, { t: "spoken", i: 0, phase: "starting" });
    // a paused voice stays paused after cancel in some browsers: resume it so the new reading starts
    s.cancel(); try { s.resume(); } catch {}
    say(0);
  }
  function stopSpeaking() {
    const cur = SPEAK;
    SPEAK = null;
    try { synth()?.cancel(); synth()?.resume(); } catch {}
    if (cur && frames.has(cur.f)) post(cur.f, { t: "spoken", i: -1, phase: "stopped" });
  }
  addEventListener("pagehide", () => stopSpeaking());
  // again: something changed, so what the sources said before is shown only until they answer again.
  function redraw() {
    for (const e of S.cache.values()) e.old = true;
    return rebuild();
  }
  function rebuild() {
    if (!cardWords()) closeCard();
    S.undo = [];
    S.redo = [];
    showUndo();
    const f = makeFrame(drafted ? draftDocs(S.docs.drafts?.[drafted] || {}) : S.docs);
    if (!bare && !S.embed) checking(f.seq);
    return f;
  }
  // The words being typed with the pencil are saved before the frame that holds them goes; while they can't be, it stays.
  const flush = (f) => new Promise((done) => { f.saved = done; post(f, { t: "save" }); setTimeout(done, 1000); }).then(() => pencilQ);
  async function swapIn(f) {
    if (S.next !== f) return;
    // a part is held in the page that shows: the new one waits (let go, the page is drawn again as it is by then)
    if (S.lifting) { S.liftHeld = true; return; }
    const old = S.frame;
    if (S.unsaved && S.unsaved.f === old) { savePencil(old, []); return; }
    if (S.tool === "pencil" && old?.ready) {
      await flush(old);
      if (S.next !== f || S.frame !== old || S.unsaved?.f === old) return;
    }
    S.frame = f; S.next = null;
    // a filter picked while the new page was on its way
    if (old && !same(S.setVals, f.born)) {
      const names = Object.keys({ ...f.vals, ...S.setVals });
      f.vals = { ...S.setVals };
      post(f, { t: "params", params: f.vals });
      paramsChanged(f, names);
    }
    S.setVals = f.vals;
    for (const [id, x] of f.got) S.results.set(id, x);
    f.el.classList.remove("next");
    // somebody in the old page is at the same place in the new one
    const inIt = !!old && document.activeElement === old.el;
    dropFrame(old);
    f.y = old?.y;   // it goes to where the old one was: that is no reading down (aside)
    if (inIt) intoFrame({ at: old.at, y: old.y, swap: true }, f); else if (old?.y) post(f, { t: "scroll", y: old.y });
    refreshPanel("data");
  }

  // ---------- data: the frame asks, the server runs the source

  const valsFor = (f, source) => { const o = {}; for (const n of blanksOf(source)) o[n] = Object.hasOwn(f.vals, n) ? f.vals[n] : own(f.docs.params, n) ?? null; return o; };
  const keyFor = (f, id) => { const ds = f.docs.datasets?.[id]; return `${f.version || ""}|${id}|${JSON.stringify(ds?.source)}|${JSON.stringify(valsFor(f, ds?.source))}`; };
  async function fetchSource(f, id) {
    const ds = f.docs.datasets?.[id];
    const from = f.version || (drafted ? `draft:${drafted}` : null);
    try {
      return await req("POST", `${base}/source/${enc(id)}`, { params: f.vals, ...(from && ds ? { from } : {}) });
    } catch (e) {
      const away = !e.status || (e.status >= 500 && !e.data?.error);      // nobody there to ask: nothing is said about the source
      return { status: "error", columns: [], rows: [], message: away ? "OpenRender can't be reached" : e.message, away };
    }
  }
  // S.cache: key -> {id, p, r: the answer once it is in, old: to be asked again, last: the good one before, away}. A
  // file's rows never change: another file is another source. While the server can't be reached the page keeps the rows
  // it has, and they are asked for again when the line is back.
  function askSource(f, id, key) {
    const had = S.cache.get(key), entry = { id, key, p: null, r: null, old: false, last: had?.r?.status === "ok" ? had.r : had?.last || null, away: false };
    entry.p = fetchSource(f, id).then((r) => {
      if (r.away) { entry.old = entry.away = true; comeBack(); }
      return (entry.r = r.away && entry.last ? entry.last : r);
    });
    S.cache.set(key, entry);
    return entry;
  }
  let coming = null;
  const comeBack = () => (coming ||= lineBack().then(() => {
    coming = null;
    const ids = new Set([...S.cache.values()].filter((e) => e.away).map((e) => e.id));
    return refreshed(again((ds, id) => ids.has(id), "other"));
  }));
  // The page's stamp says when its numbers are from. away: not from now, as nobody answered.
  const refreshed = (going) => going.then((away) => { S.away = away; if (!away) S.refreshedAt = Date.now(); renderSub(); return away; });
  const isGood = (f, id, e) => !!e && !(e.old && !(f.docs.datasets?.[id]?.source?.kind === "file" && e.r?.status === "ok"));
  function deliver(f, id, { force = false } = {}) {
    if (!f.docs.datasets?.[id]) return;
    f.wanted.add(id);
    const key = keyFor(f, id), had = S.cache.get(key), before = f.asked.get(id);
    const entry = force || !isGood(f, id, had) ? askSource(f, id, key) : had;
    f.asked.set(id, entry);
    const send = (r) => {
      f.got.set(id, r);
      post(f, { t: "data", results: { [id]: r } });
      if (f === S.frame) { S.results.set(id, r); renderSub(); refreshPanel("data"); }
    };
    // Until the answer is in, the page shows what the same request said last, marked as loading.
    if (entry !== had && had?.r?.status === "ok" && f.got.get(id) !== had.r) send(had.r);
    if (!entry.r && f.got.has(id)) {
      post(f, { t: "data", results: { [id]: { status: "loading" } } });
      if (f === S.frame && before?.key !== key && !had?.r) { S.results.set(id, { status: "loading" }); refreshPanel("data"); }
    }
    // only the newest request's answer counts
    entry.p.then((r) => { if (frames.has(f) && f.asked.get(id) === entry) send(r); });
  }
  // A source the page doesn't read (or hasn't yet) loads when Sources shows it, so the list and the source's view
  // say whether it works. Loaded again when its source or filters change.
  function loadForPanel(ids) {
    const f = S.frame || S.next;
    if (!f) return;
    for (const id of ids) {
      if (f.wanted.has(id)) continue;
      // a source added since the page was drawn (by the person or the agent) is in the latest docs, not the frame's
      const fx = f.docs.datasets?.[id] ? f : S.docs.datasets?.[id] ? { docs: S.docs, version: f.version, vals: f.vals } : null;
      if (!fx) continue;
      const key = keyFor(fx, id), had = S.cache.get(key);
      const entry = isGood(fx, id, had) ? had : askSource(fx, id, key);
      if (S.panelAsked.get(id) === entry) continue;
      S.panelAsked.set(id, entry);
      entry.p.then((r) => {
        if (S.panelAsked.get(id) !== entry || (S.frame || S.next)?.wanted.has(id) && S.results.has(id)) return;
        S.results.set(id, r);
        renderSub();
        refreshPanel("data");
      });
    }
  }
  function redeliver(pred) {
    for (const f of frames) for (const id of f.wanted) { const ds = f.docs.datasets?.[id]; if (ds && pred(ds, id)) deliver(f, id, { force: true }); }
    // the ones only Sources shows
    for (const e of S.cache.values()) { const ds = S.docs.datasets?.[e.id]; if (ds && pred(ds, e.id) && !S.frame?.wanted.has(e.id)) e.old = true; }
    refreshPanel("data");
  }
  // Sources loaded again, and once the answers are in the frame says what came of it. why: asked | timer | other.
  async function again(pred, why) {
    const f = S.frame;
    post(f, { t: "again" });
    redeliver(pred);
    if (!f) return false;
    const all = [...f.asked.values()];
    await Promise.all(all.map((e) => e.p));
    const away = all.some((e) => e.away);
    post(f, { t: "again", why: away ? "other" : why });
    return away;
  }
  async function reloadData() {
    for (const e of S.cache.values()) e.old = true;
    toast("Loading every source again");
    if (await refreshed(again(() => true, "asked"))) toast("OpenRender can't be reached. The numbers stay as they were, and load when it's back", { error: true, ms: 6000 });
  }

  // ---------- loaded again by itself, on the interval picked (dash-refresh.js): dash/settings {refresh: {minutes}}

  S.refreshedAt = Date.now();
  const every = () => (bare ? 0 : minutesOf(S.docs.settings));
  // Something being edited, or something else in the dashboard's place: the new numbers wait.
  const TYPING = "input, textarea, select, [contenteditable]";
  async function inTheWay() {
    const f = S.frame;
    if (!f?.ready || S.next || S.draftFrame || S.printing || SPEAK || S.tool === "pencil" || f.typing || occupied() || !card.hidden || S.panel?.editing || boxWords()) return true;
    if (document.querySelector("dialog[open], .menu") || document.activeElement?.closest?.(TYPING)) return true;
    // The dashboard's own fields: a frame that doesn't answer is left alone too.
    const said = await new Promise((done) => { f.busy = done; post(f, { t: "busy" }); setTimeout(() => done(true), 1500); });
    return said || f !== S.frame;
  }
  async function loadAgain() {
    await refreshed(again((ds) => ds.source?.kind !== "file", "timer"));       // a file's rows are in the file: they can't have changed
  }
  const fresh = keepFresh({ every, last: () => S.refreshedAt, busy: inTheWay, go: loadAgain });
  async function setEvery(minutes) {
    try {
      const r = await postDash("write", { writes: [{ op: "update", path: "dash/settings", data: { refresh: { minutes } } }] });
      S.docs.settings = { ...(S.docs.settings || {}), refresh: { minutes } };
      S.docs.bases = { ...S.docs.bases, ...r.bases };
      renderSub();
      toast(minutes ? `${everyText(minutes)} while the page is open` : "Refreshes only when it opens");
    } catch (e) { toast(e.message, { error: true }); }
  }
  // "The data last changed today at 15:31. Its last date is Feb 28, 2026", for one that reads a sheet or a file
  const aged = (age) => (age?.all ? `The data last changed ${day(age.at).replace(/^[TY]/, (c) => c.toLowerCase())}${age.to ? `. Its last date is ${new Date(`${age.to}T00:00`).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}` : ""}` : "");
  function refreshItems() {
    const at = every(), list = INTERVALS.some(([m]) => m === at) ? INTERVALS : [...INTERVALS, [at, everyText(at)]].sort((x, y) => x[0] - y[0]);
    return [
      { head: `Last refreshed ${day(S.refreshedAt).replace(/^[TY]/, (c) => c.toLowerCase())}` },
      ...[aged(dataAge(S.docs.datasets, S.results))].filter(Boolean).map((head) => ({ head })),
      { label: "Refresh now", icon: "refresh", onSelect: () => reloadData() },
      "-",
      ...list.map(([m, label]) => ({ label, checked: m === at, disabled: A.readOnly, onSelect: () => { if (m !== at) setEvery(m); } })),
    ];
  }

  // ---------- messages from the frames

  addEventListener("message", (e) => {
    const m = e.data;
    if (!m || m.oa !== "dash") return;
    const f = [...frames].find((x) => x.el.contentWindow === e.source);
    if (!f) return;
    switch (m.t) {
      case "need": for (const id of m.ids || []) deliver(f, id); break;
      case "ready":
        f.ready = true; f.embeddable = m.embeddable || [];
        if (f === S.next) swapIn(f);
        if (!f.version) { sendPins(); post(f, { t: "mode", mode: frameMode(), arrange: canArrange(f) }); post(f, { t: "room", px: roomBelow() }); }
        // a part just added: in view and picked
        if (!f.version && !f.draft && S.showWhenReady) { post(f, { t: "select", el: S.showWhenReady }); S.showWhenReady = null; }
        if (taking) post(f, { t: "take" });
        break;
      case "calcs": if (f === live()) { S.calcs = m.list || []; renderSub(); refreshPanel("calcs"); } break;
      case "pick": if (!f.version) onPick(m.info, !!m.key); break;
      case "link-drop": toast(LINK_DROP_SAID, { ms: 8000 }); break;
      case "drop": droppedOnPage([...(m.files || [])].filter((x) => x instanceof File).slice(0, 10), !f.version && !f.draft); break;
      case "pictured": pictures.get(m.n)?.(m); pictures.delete(m.n); break;
      case "repick": if (!f.version) onRepick(m.info); break;
      case "traced": traced(m); break;
      case "bar": if (!f.version) onBar(m.action, m.info, f); break;
      case "lift": if (f === live()) lifted(m.on ? f : null); break;
      case "arrange": if (f === live() && canArrange(f)) arrangePart(m); else lifted(null); break;
      case "size": if (f === live() && canArrange(f)) sizePart(m); else lifted(null); break;
      case "at": if (m.at) f.at = m.at; if ("y" in m) { if (f === onShow()) aside(m.y - (f.y || 0), m.end); f.y = m.y; } break;
      case "settled": if (f === onShow() && !bare) say(m.text); break;
      case "typing": f.typing = true; break;   // words typed that the frame hasn't sent yet
      // the pencil's last words come just after it is put down
      case "pencil": f.typing = false; if (f === live() && (S.tool === "pencil" || Date.now() - (S.pencilDown || 0) < 2000)) savePencil(f, m.edits || []).then(() => { if (m.done && !S.unsaved) say("Saved"); }); break;
      case "busy": f.busy?.(!!m.on); break;
      case "saved": f.typing = false; f.saved?.(); break;
      case "report":
        // the page the person sees reports: the dashboard itself, or the draft shown in its place
        if (f === live() && !f.version) {
          S.report = { check: m.check, runs: m.runs, page: m.page };
          if (bare && ["passed", "failed"].includes(m.check?.state)) window.openRenderDrawn = true;   // its card's picture is taken from here on (lib/thumbs.mjs)
          if (m.calcs) S.calcs = m.calcs;
          refreshPanel("report");
          renderSub();
          onReport();
          if (asked) {
            let el = document.getElementById("oa-ran");
            if (!el) document.body.append(el = Object.assign(document.createElement("script"), { type: "application/json", id: "oa-ran" }));
            el.textContent = safeJson({ check: m.check, runs: m.runs, page: m.page });
            if (["passed", "failed"].includes(m.check?.state)) document.body.dataset.ran = "1";
          } else if ((!bare || running) && !S.embed && !A.readOnly && !S.draftFrame) {
            const sent = req("POST", `${base}/report`, { check: m.check, runs: m.runs, page: m.page, seq: f.seq, showing: "published", ...(running ? { by: "server" } : {}) }).catch(() => {});
            if (running && ["passed", "failed"].includes(m.check?.state)) sent.then(() => { document.body.dataset.ran = "1"; });
          }
        } else if (f === S.draftFrame && !A.readOnly) {
          req("POST", `${base}/report`, { check: m.check, runs: m.runs, page: m.page, seq: f.sig === draftSig(S.docs.drafts?.[f.draft]) ? S.docs.seq || f.seq : f.seq, showing: `drafts/${f.draft}` }).catch(() => {});
        }
        break;
      case "readable": f.readLang = m.lang || "en"; post(f, { t: "voice", ok: hasVoice(f.readLang) }); break;
      case "speak": speak(f, m.parts || []); break;
      case "speak-pause": if (SPEAK?.f === f) { try { speechSynthesis.pause(); } catch {} SPEAK.phase = "paused"; post(f, { t: "spoken", i: SPEAK.i, phase: "paused" }); } break;
      case "speak-resume": if (SPEAK?.f === f) { try { speechSynthesis.resume(); } catch {} SPEAK.phase = "playing"; post(f, { t: "spoken", i: SPEAK.i, phase: "playing" }); } break;
      case "speak-stop": if (SPEAK?.f === f) stopSpeaking(); break;
      case "params": f.vals = { ...(m.params || {}) }; if (f === S.frame) S.setVals = f.vals; paramsChanged(f, m.names || []);
        // the other reading of a total (count it as a row, leave it out) is kept with the dashboard: for a reload, the
        // agent and an export, as a default of the page
        if (f === S.frame && (m.names || []).includes("other") && !A.readOnly && !bare && !taking && !running) {
          const other = Array.isArray(m.params?.other) ? m.params.other.map(String) : [];
          postDash("write", { writes: [{ op: "update", path: "dash/params", data: { other } }] }).catch((e) => toast(`The other reading isn't kept: ${e.message}`, { error: true }));
        }
        break;
      case "refresh": for (const id of m.ids || []) deliver(f, id, { force: true }); break;
      case "link": if (!bare) history.replaceState(null, "", m.name ? `#${enc(m.name)}` : location.pathname + location.search); break;
      case "taken": if (taking && !document.getElementById("oa-taken")) document.body.append(Object.assign(document.createElement("script"), { type: "application/json", id: "oa-taken", textContent: safeJson({ page: m.page || null, error: m.error || null }) })); break;
      case "rpc":
        if (stepping && m.kind === "db") {
          const b = m.body || {}, path = b.op === "add" ? `${b.path}/look-${kept.size + 1}` : b.path;
          kept.set(`${b.op} ${path}`, b.op === "delete" ? null : JSON.stringify(b.data ?? null));
          post(f, { t: "rpc", id: m.id, ok: true, result: { id: path.split("/").pop(), path } });
        } else if (taking || running) post(f, { t: "rpc", id: m.id, ok: false, error: "not saved" });
        else rpc(f, m);
        break;
      case "key": onFrameKey(m); break;
      case "openthread": openThread(m.id, !!m.key); break;
      case "area": if (f === S.frame) newComment({ ...m.info, kind: "area" }); break;
      case "printready": doPrint(f, m.height); break;
      case "embedded": if (!m.ok) { document.body.classList.remove("dx-embed"); S.embed = null; post(f, { t: "goto", id: hash }); } break;
      case "found": { const r = S.finds.get(m.req); if (r) { S.finds.delete(m.req); r(m.list || []); } break; }
    }
  });

  function paramsChanged(f, names) {
    for (const id of f.wanted) if (blanksOf(f.docs.datasets?.[id]?.source).some((n) => names.includes(n))) deliver(f, id, { force: true });
    if (f === S.frame) refreshPanel("data");
  }

  // A row the page adds. Its answer can be lost after it was saved: it is sent again as the same row (once), also when
  // the person presses the page's own button again soon after, unless word came that the row is there. The page hears
  // within ROW_WAIT, before it stops waiting itself.
  const adding = new Map();      // a row's mark -> {what, until: a failed one is taken up again, row: it, once word of it came}
  const newMark = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
  function rowsHeard(evt) {
    for (const p of evt.paths || []) { const a = adding.get(/-([0-9a-f]{16})$/.exec(p)?.[1]); if (a) a.row = { id: p.split("/").at(-1), path: p, seq: evt.seq, prev: evt.prev }; }
  }
  async function addRow(body) {
    for (const [k, a] of adding) if (a.until && (a.until < Date.now() || a.row)) adding.delete(k);
    const what = JSON.stringify([body.path, body.data]);
    const once = [...adding].find(([, a]) => a.until && a.what === what)?.[0] || newMark(), a = { what };
    adding.set(once, a);
    for (const end = Date.now() + ROW_WAIT, pause = [500, 1500, 4000]; ;) {
      try { const r = await req("POST", `${base}/rows`, { ...body, once, client: CLIENT }, undefined, Math.max(1000, end - Date.now())); adding.delete(once); return r; } catch (e) {
        const ms = e.status && ![408, 502, 503, 504].includes(e.status) ? 0 : pause.shift(), more = ms && Date.now() + ms < end - 1000;
        if (more && !a.row) await new Promise((r) => setTimeout(r, ms));
        if (a.row) { adding.delete(once); return a.row; }
        if (!more) { a.until = Date.now() + 60000; throw e; }
      }
    }
  }
  async function rpc(f, m) {
    try {
      if (m.kind !== "db") throw new Error("not available");
      const r = await (m.body?.op === "add" ? addRow(m.body) : req("POST", `${base}/rows`, { ...m.body, client: CLIENT }, undefined, ROW_WAIT));
      noteSeq(r.seq, r.prev);
      post(f, { t: "rpc", id: m.id, ok: true, result: { id: r.id, path: r.path } });
      // where no word of it comes back, the page still shows the row
      setTimeout(() => { if (rowsSeen < r.seq) { rowsSeen = r.seq; again(isStore, "other"); } }, 500);
    } catch (e) { post(f, { t: "rpc", id: m.id, ok: false, error: e.message }); }
  }

  // A key of the list pressed in the frame is pressed here.
  function onFrameKey(m) {
    if (m.key !== "Escape") document.dispatchEvent(new KeyboardEvent("keydown", { key: m.key, code: m.code || "", metaKey: !!m.meta, ctrlKey: !!m.ctrl, altKey: !!m.alt, shiftKey: !!m.shift, bubbles: true, cancelable: true }));
    else if (!card.hidden) closeCard();
    else if (S.tool === "pencil") setTool("select");
    else window.dispatchEvent(new Event("oa-escape"));
  }

  // ---------- what the open page reports, and that it is open

  function checking(seq) {
    if (A.readOnly || bare) return;
    req("POST", `${base}/report`, { check: { state: "checking", page: [], at: new Date().toISOString() }, seq, showing: S.draftFrame ? `drafts/${S.draftFrame.draft}` : "published" }).catch(() => {});
  }
  if (!bare && !A.readOnly) {
    const hello = () => { if (document.visibilityState === "visible" && !S.embed) req("POST", `${base}/report`, { hello: true }).catch(() => {}); };
    hello();
    setInterval(hello, 20000);
    document.addEventListener("visibilitychange", hello);
  }

  // ---------- live: a change by someone else

  let syncing = Promise.resolve();
  function onChange(path, evt = {}) {
    syncing = syncing.then(() => apply(evt)).catch((e) => console.error(e));
  }
  const isStore = (ds) => ds.source?.kind === "store";
  let rowsSeen = 0;
  async function apply(evt) {
    const paths = evt.paths || [];
    const rows = paths.some((p) => p.startsWith("data/"));
    if (rows) rowsHeard(evt);
    const content = paths.some((p) => !p.startsWith("data/"));
    if (rows) { rowsSeen = Math.max(rowsSeen, evt.seq || 0); again(isStore, "other"); }
    if (!content) { noteSeq(evt.seq, evt.prev); return; }
    const now = await req("GET", base);
    // the page shows its own changes already
    if (evt.client === CLIENT) { S.docs = now; noteSeq(evt.seq, evt.prev); renderSub(); refreshPanel("docs"); return; }
    take(now);
    if (S.draft && paths.some((p) => p.startsWith(`drafts/${S.draft.id}`))) showDraft();
  }
  // What the server has up to number n is what the page shows. prev: the number before it, for a change made here. When
  // that one isn't on the page yet (an agent's write in between), the page hasn't caught up, and its check doesn't say so.
  const noteSeq = (n, prev = 0) => { for (const f of [S.frame, S.next]) if (f && f.seq >= prev) f.seq = Math.max(f.seq, n || 0); };
  // The dashboard as the server has it now, on the page: drawn again when what it is drawn from changed (the words being
  // typed are saved first, see swapIn), else its look and the sources that changed. What came of a write by somebody else
  // is reported once. While an earlier version shows, the page is drawn when it closes.
  function take(now) {
    const old = S.docs;
    S.docs = now;
    if (S.lifting) { S.liftHeld = true; return; }
    if (!same(old.look?.system?.designSystem, now.look?.system?.designSystem) || !same(old.look?.system?.look, now.look?.system?.look)) followSystem();
    if (!behind()) {
      for (const f of [S.frame, S.next]) {
        if (!f) continue;
        f.docs = { ...f.docs, datasets: now.datasets, look: now.look, meta: now.meta, settings: now.settings };
        for (const id of f.wanted) if (!same(old.datasets?.[id], now.datasets?.[id])) deliver(f, id, { force: true });
      }
      if (S.frame && (now.seq || 0) > S.frame.seq) { noteSeq(now.seq); checking(S.frame.seq); post(S.frame, { t: "report" }); }
    } else if (!S.versionFrame) {
      // Undo and Redo of the pencil's words stay: each is refused, and said, when the page itself changed since (its
      // base), and goes when somebody wrote something else.
      const steps = [S.undo, S.redo];
      redraw();
      [S.undo, S.redo] = steps;
      showUndo();
    }
    if (!same(old.look, now.look)) sendLook();
    renderSub();
    refreshPanel("docs");
  }
  // What this page changed on the server, or lost sight of, shown without waiting for word of it.
  function catchUp() {
    syncing = syncing.then(async () => take(await req("GET", base))).catch(() => {});
    return syncing;
  }
  // The hosted site has no live events: the page reads again every few seconds, and stays as it is when nothing changed,
  // while an earlier version shows, and while the person's own change is on its way.
  const contentOf = (d) => JSON.stringify([d.files, d.datasets, d.params, d.look, d.meta, d.settings, d.drafts]);
  const occupied = () => !!(S.versionFrame || S.unsaved || pencilBusy || looksWaiting || writes.open || S.lifting);
  let seenAt = A.updatedAt, readFor = null;      // readFor: the render's time all of it was read for
  async function refreshIfChanged(at) {
    if (occupied() || (at != null && at === readFor)) return;
    const sent = writes.sent;
    let now;
    try { now = await req("GET", base); } catch { return; }
    if (occupied() || sent !== writes.sent) return;
    const moved = A.updatedAt !== seenAt, drafts = S.docs.drafts;
    seenAt = A.updatedAt;
    readFor = at ?? null;
    if (contentOf(now) !== contentOf(S.docs) || (now.seq || 0) > (S.frame?.seq || 0)) {
      take(now);
      if (S.draft && !same(drafts?.[S.draft.id], now.drafts?.[S.draft.id])) showDraft();
    }
    if (moved) again(isStore, "other");   // saved rows aren't in what was read
  }
  // a sheet a dataset reads changed
  let otherTimer = null;
  let sysTimer = null;
  function onOther(evt) {
    if (evt.type !== "changed") return;
    if (evt.id && evt.id === S.docs.look?.system?.designSystem) { clearTimeout(sysTimer); sysTimer = setTimeout(() => followSystem(), 150); return; }
    const hit = Object.values(S.docs.datasets || {}).some((ds) => ds.source?.kind === "sheet" && ds.source.artifact === evt.id);
    if (!hit) return;
    clearTimeout(otherTimer);
    otherTimer = setTimeout(() => again((ds) => ds.source?.kind === "sheet" && ds.source.artifact === evt.id, "other"), 250);
  }

  // ---------- the second bar

  function renderSub() {
    if (bare) return;
    showOld();
    const age = dataAge(S.docs.datasets, S.results), last = age?.at || A.updatedAt;
    const u = $(".dx-updated");
    if (u) {
      const n = every();
      const at = new Date(S.refreshedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      u.textContent = S.away ? `Not refreshed since ${at}` : n ? `Refreshed ${at}` : `Updated ${last ? ago(last) : "now"}`;
      u.dataset.tip = [n && everyText(n), aged(age), "Load every source again"].filter(Boolean).join(". ");
      u.setAttribute("aria-label", `${u.textContent}. ${u.dataset.tip}`);
    }
    const n = Object.keys(S.docs.datasets || {}).length + S.calcs.length;
    const c = $(".dx-count");
    if (c) c.textContent = n ? String(n) : "";
    const short = Object.entries(S.docs.datasets || {}).map(([id]) => [id, S.results.get(id)?.place?.rest]).find(([, n]) => n);
    const off = (S.report?.runs?.marks || []).length, threw = pageErrors(S.report, S.docs.broken).length;
    const sb = $("#dx-sources");
    const failed = Object.keys(S.docs.datasets || {}).filter((id) => { const s = S.results.get(id)?.status; return s && s !== "ok" && s !== "loading"; });
    if (sb) {
      const tip = threw ? "Sources: something on the page didn't work" : failed.length ? `Sources: ${failed.length === 1 ? `${titleOf(failed[0])} didn't load` : `${failed.length} didn't load`}` : off ? `Sources: ${off === 1 ? "1 number doesn't" : `${off} numbers don't`} match the data` : short ? `Sources: ${titleOf(short[0])} leaves out ${short[1].toLocaleString("en-US")} row${short[1] === 1 ? "" : "s"} of its list` : "Sources";
      sb.classList.toggle("dx-has-off", !!(off || threw || failed.length || short));
      sb.setAttribute("data-tip", tip); sb.setAttribute("aria-label", tip);
    }
  }
  setInterval(renderSub, 30000);

  // ---------- tools: select, pencil

  function setTool(t) {
    if (A.readOnly && t === "pencil") return;
    if (S.versionFrame) return;
    const was = S.tool;
    if (was === "pencil" && t !== "pencil") S.pencilDown = Date.now();
    S.tool = t;
    for (const b of document.querySelectorAll(".dx-toolbar [data-tool]")) b.setAttribute("aria-pressed", String(b.dataset.tool === t));
    const add = $(".dx-add");
    if (add && t !== "pencil" && add === document.activeElement) $('.dx-toolbar [data-tool="pencil"]').focus();
    $(".dx-toolbar")?.classList.remove("tucked");
    if (add) add.hidden = t !== "pencil";      // adding is editing: it comes with the pencil
    document.body.classList.toggle("dx-pencil", t === "pencil");
    post(S.frame, { t: "mode", mode: frameMode() });
    closeCard();
    if (t === "pencil" && was !== t) say("Editing words. Tab goes from text to text, Return saves, Escape stops.");
  }
  addEventListener("keydown", (e) => {
    if (e.target.closest?.("input, textarea, [contenteditable], select") || bare || openDialogOrMenu()) return;
    const is = pressed("data", e);
    if (is.has("select")) setTool("select");
    else if (is.has("pencil")) setTool("pencil");
    else if (is.has("undo") && (S.undo.length || pencilBusy)) { e.preventDefault(); undoPencil(); }      // after a Redo still on its way, too: it waits its turn
    else if (is.has("redo") && !A.readOnly) { e.preventDefault(); redoPencil(); }      // after an Undo still on its way, too: it waits its turn
    else if (is.has("sources")) { if (S.panel?.kind === "sources") closePanel(); else openSources({ into: true }); }
    else if (is.has("comment")) { e.preventDefault(); newComment(S.pick); }
    else if (is.has("cancel")) { if (!card.hidden) closeCard(); else if (S.tool === "pencil") setTool("select"); }
  });
  const showUndo = () => { const u = $(".dx-undo"); if (u) u.hidden = !S.undo.length; };

  // ---------- the pencil: hand edits saved into files/index.html

  let pencilQ = Promise.resolve();
  const postDash = async (p, body) => { const r = await req("POST", `${base}/${p}`, { ...body, client: CLIENT }); noteSeq(r?.seq, r?.prev); return r; };
  const copyWords = (t) => Promise.resolve(navigator.clipboard?.writeText(t)).then(() => toast("Copied"), () => toast(t, { ms: 20000 }));
  let pencilBusy = 0;
  // Words not saved yet: frame -> its edits, the newest for each part. Once they have to wait, or the page goes, they are
  // kept in this browser too, for the next visit (leftWords).
  const typed = new Map(), words = leftHere(`oa-dash-words:${A.id}`, CLIENT);
  let keeping = false;
  const over = (was, now) => [...(was || []).filter((x) => !now.some((e) => e.n === x.n)), ...now];
  const keepTyped = () => { keeping = typed.size > 0; words.keep(keeping ? [...typed].map(([f, edits]) => ({ page: f.text, edits: placeEdits(f.view, edits).list })) : null); };
  const isIn = (f, edits) => {
    const left = (typed.get(f) || []).filter((x) => !edits.includes(x));
    if (left.length) typed.set(f, left); else typed.delete(f);
    if (keeping) keepTyped();
  };
  addEventListener("pagehide", () => { if (typed.size) keepTyped(); });
  const sendWords = (page, edits) => {
    let broken = 0;
    // signed out, or no answer: they wait and go again by themselves
    return keepTrying(async () => {
      try { return await sendPencil({ post: postDash, ask: confirmDialog, copy: copyWords, page, edits }); } catch (e) {
        if (!e.words && isLater(e.status, e.message, broken++, down(e.status, e.data))) { if (typed.size) keepTyped(); return { later: e.status ? e.message : null }; }
        throw e;
      }
    });
  };
  const giveBack = (e) => toast(e.message, { error: true, ms: 15000, action: { label: "Copy your words", onClick: () => copyWords(e.words.join("\n")) } });
  const notPut = (kept) => toast("Your words weren't put on the page", { ms: 15000, action: { label: "Copy your words", onClick: () => copyWords(kept.join("\n")) } });
  async function leftWords() {
    if (A.readOnly || bare) return;
    let n = 0, any = false;
    await words.take(async (parts) => {
      any = true;
      for (const { page, edits } of parts) try {
        const { r, kept } = await sendWords(page, edits);
        if (r && !r.unchanged) n++;
        if (kept.length) notPut(kept);
      } catch (e) { if (!e.words) throw e; giveBack(e); }
    });
    if (n) toast("Saved what was left from your last visit");
    if (!any) return;
    if (S.frame || S.next) await catchUp(); else S.docs = await req("GET", base).catch(() => S.docs);
  }
  function savePencil(f, edits) {
    pencilBusy++;
    if (edits.length) { typed.set(f, over(typed.get(f), edits)); if (keeping) keepTyped(); }
    pencilQ = pencilQ.then(() => putWords(f, edits)).catch((e) => console.error(e)).finally(() => { pencilBusy--; });
    return pencilQ;
  }
  // ⌘S: changes are saved as they are made, so it says whether they are, words written with the pencil included
  // (still on their way: it waits for them, 5 s at most).
  async function saveKey() {
    if (A.readOnly || document.body.classList.contains("vh-viewing")) return toast("Nothing to save: this can't be changed here");
    const notYet = () => toast("Not saved yet: your words are still on the page", { error: true, ms: 15000, action: { label: "Try again", onClick: () => S.unsaved && savePencil(S.unsaved.f, []) } });
    if (S.unsaved) return notYet();
    if (pencilBusy && !(await pencilSaved())) return S.unsaved ? notYet() : toast("Not saved yet: your words are still on the page, and go by themselves once the server answers", { error: true, ms: 15000 });
    toast("Saved. Changes are saved as you make them");
  }
  // Are the words written with the pencil saved? Waits for them, 5 s at most.
  async function pencilSaved() {
    await Promise.race([pencilQ, new Promise((r) => setTimeout(r, 5000))]);
    return !pencilBusy && !S.unsaved;
  }
  async function putWords(f, edits) {
    // with the ones that couldn't be saved before
    if (S.unsaved?.f === f) edits = over(S.unsaved.edits, edits);
    const { list, view } = placeEdits(f.view, edits);
    if (!list.length) { if (S.unsaved?.f === f) S.unsaved = null; isIn(f, edits); return; }
    let out;
    try { out = await sendWords(f.text, list); } catch (e) {
      // refused for good (a drawing's words, say): they get them back
      if (e.words) {
        S.unsaved = null;
        isIn(f, edits);
        giveBack(e);
        f.drawn = null;     // the words the page shows aren't the dashboard's
        await catchUp();
        return;
      }
      // not saved: they stay on the page as typed, and go along with the next save
      S.unsaved = { f, edits };
      toast(`${e.message.replace(/\.$/, "")}. Your words are still on the page, but not saved yet.`, { error: true, ms: 15000, action: { label: "Try again", onClick: () => savePencil(f, []) } });
      return;
    }
    S.unsaved = null;
    const { r, kept } = out, was = f.view.now;
    // The frame runs the saved page still, unless somebody else's change came in between.
    if (r?.code && r.code.before === f.code) f.code = r.code.after;
    f.view = view;
    isIn(f, edits);
    // the page this went into is the one shown here: it can be taken back, and nothing is drawn again
    const ours = !!f.drawn && !kept.length && !!r && (r.unchanged || r.before?.[PAGE] === f.drawn.files[PAGE]);
    if (ours && !r.unchanged) {
      S.undo.push({ before: was, base: r.bases[PAGE] });
      S.redo = [];
      f.drawn.files[PAGE] = r.bases[PAGE];
      if (f === S.frame) {
        S.docs.files = { ...S.docs.files, "index.html": view.now };
        S.docs.hashes = { ...S.docs.hashes, "index.html": r.hash };
        S.docs.bases = { ...S.docs.bases, [PAGE]: r.bases[PAGE] };
      }
      showUndo();
    }
    if (kept.length) notPut(kept);
    // the page moved on under these words: show it as it is now, with them in it
    if (!ours) f.drawn = null;
    if (!ours || S.next || S.frame !== f) await catchUp();
  }
  // An Undo or Redo still on its way (written, the page not yet read again: the frame may already show it from the live
  // change) counts as words on their way: ⌘Z then waits its turn behind it instead of finding nothing to take back.
  async function inTurn(step) {
    pencilBusy++;
    try {
      if (S.frame) await flush(S.frame);
      return await (pencilQ = pencilQ.then(step).catch((e) => toast(e.message, { error: true })));
    } finally { pencilBusy--; }
  }
  const undoPencil = () => inTurn(takeBack);
  const redoPencil = () => inTurn(putBack);
  // Undo writes the page as it was before the last edit, and keeps the page it took back for Redo; Redo writes that
  // again. Either is refused when somebody changed the page since (its base).
  async function swapPage(text, base, what) {
    try { return await postDash("write", { writes: [{ op: "set", path: PAGE, data: { text }, base }] }); } catch (e) {
      if (e.status !== 409 || !e.data?.changed) { toast(e.message, { error: true }); return null; }
      S.undo = []; S.redo = [];
      showUndo();
      toast(`Couldn't ${what} it: the page changed since. Version history has the earlier page.`);
      catchUp();
      return null;
    }
  }
  async function showPage(text, undo, redo, said) {
    S.docs.files = { ...S.docs.files, "index.html": text };
    try { S.docs = await req("GET", base); } catch {}
    rebuild();
    S.undo = undo; S.redo = redo;
    showUndo();
    toast(said);
  }
  async function takeBack() {
    const u = S.undo.at(-1);
    if (!u) return;
    const now = S.docs.files["index.html"], r = await swapPage(u.before, u.base, "undo");
    if (!r) return;
    await showPage(u.before, S.undo.slice(0, -1), [...(S.redo || []), { after: now, base: r.bases?.[PAGE] }], "Undone");
  }
  async function putBack() {
    const u = S.redo?.at(-1);
    if (!u) return;
    const now = S.docs.files["index.html"], r = await swapPage(u.after, u.base, "redo");
    if (!r) return;
    await showPage(u.after, [...S.undo, { before: now, base: r.bases?.[PAGE] }], S.redo.slice(0, -1), "Redone");
  }
  // Words that aren't on the server yet: leaving asks first.
  addEventListener("beforeunload", (e) => { if (S.unsaved || pencilBusy || S.frame?.typing || boxWords()) e.preventDefault(); });
  // ---------- picking a figure, a cell, a chart

  function onPick(info, byKey = false) {
    // a press that closed a menu was for the menu: nothing is picked, and nothing opens beside the page
    if (info && !byKey && menuJustLeft()) { S.pick = null; post(S.frame, { t: "clear" }); return; }
    S.pick = info;
    if (!info) { if (cardFor?.new) closeCard(); return; }
    if (S.tool === "pencil") return;
    if (S.panel?.editing && boxWords()) { toast("Save or cancel your change to the source first"); return; }
    if (innerWidth > 640 || byKey) showSource(info, byKey);       // on a phone it would cover the page: the small bar has Source, which asks for it (byKey)
  }
  function showSource(info, into = false) { if (info.source && !bare) openSources({ view: info.source, pick: info, into }); }
  // The page was drawn again and what is picked says something else now, or is gone: the open panel follows, a closed
  // one stays closed.
  function onRepick(info) {
    S.pick = info;
    const p = S.panel;
    if (p?.kind !== "sources" || !p.pick || p.editing) return;
    p.pick = info;
    traceFor(p);
    renderSources();
  }
  function aboutText(info) {
    if (!info) return "";
    const t = info.block || titleOf(info.source);
    if (info.kind === "figure" || info.kind === "cell") return `About ${info.shown || info.value}${t ? ` (${t}${info.field ? `, ${info.field}` : ""}${info.key?.length ? `, ${info.key.join(", ")}` : ""})` : ""}: `;
    if (info.kind === "chart" || info.kind === "table") return info.block ? `About the ${info.kind} “${info.block}”: ` : `About the ${info.kind} from ${t || info.source}: `;
    const w = (info.text || "").slice(0, 50);
    return w ? `About “${w}${(info.text || "").length > 50 ? "…" : ""}”: ` : "";
  }
  function onBar(action, info, f) {
    if (action === "ask") ctx.chat?.()?.open(aboutText(info));
    else if (action === "comment") newComment(info);
    else if (action === "source") showSource(info);
    else if (action === "kind") kindMenu(info, f);
    else if (action === "menu") partMenu(info, f);
    else if (action === "delete" && f === live() && canArrange(f)) removePart(info);
  }
  // A chart's kind by hand (Show as, on its bar and its right-click menu): its line in the page's script,
  // dash.draw("chart1", (el) => chart(el, "rows", {"type": "bars", ...})), gets the kind; one step for Undo. A chart the
  // page draws another way is the agent's to change.
  const KINDS = [["bars", "Bars"], ["columns", "Columns"], ["line", "Line"], ["area", "Area"], ["pie", "Pie"]];
  function chartCall(text, draw) {
    if (!/^[\w-]+$/.test(draw || "")) return null;
    const m = new RegExp(`(dash\\.draw\\(\\s*"${draw}"\\s*,\\s*\\(el\\)\\s*=>\\s*chart\\(el,\\s*"[^"\\n]*",\\s*)(\\{[^\\n]*\\})(\\)\\))`).exec(text);
    if (!m) return null;
    try { const o = JSON.parse(m[2]); return o && typeof o === "object" && typeof o.type === "string" ? { o, at: m.index + m[1].length, len: m[2].length } : null; } catch { return null; }
  }
  // what Show as offers for a chart, or null when it isn't one the page draws in that way
  function kindItems(info, f) {
    const c = info.kind === "chart" ? chartCall(S.docs.files?.["index.html"] || "", info.draw) : null;
    if (!c) return null;
    const can = !A.readOnly && !bare && f === live() && !S.draftFrame;
    return KINDS.map(([k, label]) => ({ label, checked: c.o.type === k, disabled: !can, onSelect: () => setKind(info.draw, k, label) }));
  }
  const atOf = (info, below = false) => { const r = (S.frame?.el || stage).getBoundingClientRect(), p = info.at && !below ? info.at : { x: info.rect.x + info.rect.w / 2, y: info.rect.y + info.rect.h }; return { x: r.left + p.x, y: r.top + p.y + (info.at && !below ? 0 : 8) }; };
  function kindMenu(info, f) {
    const items = kindItems(info, f);
    if (!items) { toast("This chart is drawn its own way. Ask your agent to show it differently."); return; }
    openMenu(null, [{ head: "Show as" }, ...items], atOf(info, true));
  }
  // A chart's card across the whole row, or back beside the others: its opening tag in the page gets grid-column 1 / -1.
  const cardTag = (text, id) => { const p = partAt(text, id); return p?.name === "section" ? { ...p, wide: isWide(p.tag) } : null; };
  async function setWide(id, on) {
    const now = S.docs.files?.["index.html"] || "", c = cardTag(now, id);
    if (!c || c.wide === on) return;
    const text = now.slice(0, c.at) + widened(c.tag, on) + now.slice(c.at + c.tag.length);
    const r = await swapPage(text, S.docs.bases?.[PAGE], "change");
    if (!r) return;
    await showPage(text, [...S.undo, { before: now, base: r.bases?.[PAGE] }], [], on ? "Across the whole width" : "Beside the others again");
  }
  // A card before the one ahead of it, or after the one behind it: its whole <section> and its neighbour's change places
  // in the page (only a neighbour right beside it, in the same row of cards).
  function sectionEnd(text, start) {
    const re = /<section\b|<\/section>/g; let depth = 0, m;
    re.lastIndex = start;
    while ((m = re.exec(text))) { if (m[0] === "</section>") { if (--depth === 0) return re.lastIndex; } else depth++; }
    return -1;
  }
  function cardPlaces(text, id) {
    const c = cardTag(text, id), end = c?.end;
    if (!c) return null;
    const gap = /^\s*/.exec(text.slice(end))[0].length, next = text.startsWith("<section", end + gap) ? end + gap : -1;
    const ws = /\s*$/.exec(text.slice(0, c.at))[0].length, prevEnd = text.slice(0, c.at - ws).endsWith("</section>") ? c.at - ws : -1;
    let prev = -1;
    if (prevEnd >= 0) {
      const marks = [...text.slice(0, prevEnd).matchAll(/<section\b|<\/section>/g)];
      for (let i = marks.length - 1, depth = 0; i >= 0; i--) { if (marks[i][0] === "</section>") depth++; else if (--depth === 0) { prev = marks[i].index; break; } }
    }
    return { at: c.at, end, prev: prev >= 0 ? [prev, prevEnd] : null, next: next >= 0 ? [next, sectionEnd(text, next)] : null };
  }
  async function moveCard(id, later) {
    const now = S.docs.files?.["index.html"] || "", p = cardPlaces(now, id), o = p && (later ? p.next : p.prev);
    if (!o || o[1] < 0) return;
    const me = now.slice(p.at, p.end), it = now.slice(o[0], o[1]);
    const text = later ? now.slice(0, p.at) + it + now.slice(p.end, o[0]) + me + now.slice(o[1]) : now.slice(0, o[0]) + me + now.slice(o[1], p.at) + it + now.slice(p.end);
    const r = await swapPage(text, S.docs.bases?.[PAGE], "move");
    if (!r) return;
    await showPage(text, [...S.undo, { before: now, base: r.bases?.[PAGE] }], [], later ? "Moved later" : "Moved earlier");
  }
  // Another filter by hand, on a dashboard made from a sheet that has one (Loaf, say): one of the sheet's other word
  // columns (Month) gets its list at the top, and the rows it lets through are what the page counts. Three lines of the
  // page: the list, the column in picked(), and what fills the list.
  function filterPlan(text) {
    const pm = /picked\(rows, (\{[^}\n]*\})\)/.exec(text);
    let map = null, words = [];
    try { map = pm && JSON.parse(pm[1]); } catch {}
    const ids = map ? Object.keys(map) : [];
    if (!ids.length || ids.some((k) => !/^pick\d+$/.test(k))) return null;
    const draw = new RegExp(`dash\\.draw\\("${ids[0]}", \\(el\\) => choices\\(el, ("[^"\\n]*"), "[^"\\n]*", "${ids[0]}"\\)\\);`).exec(text);
    const label = new RegExp(`<label>[^<\\n]*<select data-draw="${ids.at(-1)}"[^>]*></select></label>`).exec(text);
    try { words = JSON.parse(/"words":(\[[^\]\n]*\])/.exec(text)?.[1] || "[]"); } catch {}
    if (!draw || !label) return null;
    return { pm, map, draw, label, left: words.filter((w) => typeof w === "string" && w && !Object.values(map).includes(w)) };
  }
  async function addFilter(col) {
    const now = S.docs.files?.["index.html"] || "", p = filterPlan(now);
    if (!p || !p.left.includes(col)) return;
    const id = `pick${Math.max(...Object.keys(p.map).map((k) => Number(k.slice(4)))) + 1}`;
    const text = now
      .replace(p.label[0], () => `${p.label[0]}\n<label>${esc(col)} <select data-draw="${id}" aria-label="${esc(col)}"></select></label>`)
      .replace(p.pm[0], () => `picked(rows, ${JSON.stringify({ ...p.map, [id]: col })})`)
      .replace(p.draw[0], () => `${p.draw[0]}\ndash.draw("${id}", (el) => choices(el, ${p.draw[1]}, ${JSON.stringify(col)}, "${id}"));`);
    const r = await swapPage(text, S.docs.bases?.[PAGE], "change");
    if (!r) return;
    await showPage(text, [...S.undo, { before: now, base: r.bases?.[PAGE] }], [], `A filter by ${col} is at the top`);
  }
  // What a part's picture is called: after the block, and never the same as the whole page's.
  const partName = (info) => { const n = info.block || titleOf(info.source) || ""; return n && n !== A.title ? n : `${A.title || "Dashboard"} (${info.kind === "table" || info.kind === "cell" ? "table" : info.kind === "chart" ? "chart" : "part"})`; };
  function partMenu(info, f) {
    const kinds = kindItems(info, f), text = S.docs.files?.["index.html"] || "", card = cardTag(text, info.elId), places = card ? cardPlaces(text, info.elId) : null;
    const can = !A.readOnly && !bare && f === live() && !S.draftFrame;
    openMenu(null, [
      ...(kinds ? [{ label: "Show as", icon: "chart", items: kinds }] : []),
      ...(card ? [{ label: "Full width", checked: card.wide, disabled: !can, onSelect: () => setWide(info.elId, !card.wide) },
        { label: "Move earlier", disabled: !can || !places?.prev, onSelect: () => moveCard(info.elId, false) }, { label: "Move later", disabled: !can || !places?.next, onSelect: () => moveCard(info.elId, true) }] : []),
      ...(kinds || card ? ["-"] : []),
      ...((filters) => filters?.left.length ? [{ label: "Filter by", icon: "filter", items: filters.left.map((col) => ({ label: col, disabled: !can, onSelect: () => (filters.fresh ? addFirstFilter(col) : addFilter(col)) })) }, "-"] : [])(filterPlan(text) || firstFilter(text)),
      ...(info.source && !bare ? [{ label: "Source", icon: "data", onSelect: () => showSource(info) }] : []),
      ...(info.part || info.elId ? [{ label: "Copy as picture", icon: "image", onSelect: () => copyPicture(info.part || info.elId) }, { label: "Download picture", icon: "download", onSelect: () => savePicture(info.part || info.elId, partName(info)) }] : []),
      { label: "Comment", icon: "comment", onSelect: () => newComment(info) },
      { label: "Ask agent", icon: "sparkle", onSelect: () => ctx.chat?.()?.open(aboutText(info)) },
      ...(can ? ["-", { label: "Add", icon: "plus", items: addItems(info) }] : []),
      ...(can && info.part ? [{ label: "Delete", icon: "trash", hint: "⌫", onSelect: () => removePart(info) }] : []),
    ], atOf(info));
  }
  async function setKind(draw, kind, label) {
    const now = S.docs.files?.["index.html"] || "", c = chartCall(now, draw);
    if (!c || c.o.type === kind) return;
    const text = now.slice(0, c.at) + JSON.stringify({ ...c.o, type: kind }) + now.slice(c.at + c.len);
    const r = await swapPage(text, S.docs.bases?.[PAGE], "change");
    if (!r) return;
    await showPage(text, [...S.undo, { before: now, base: r.bases?.[PAGE] }], [], `Shown as ${label.toLowerCase()}`);
  }
  // ---------- arranging by hand: a part dragged to another place, made wider or narrower, deleted, or added (the frame's
  // grips, viewer/dash-runtime.js). Each is a change to the page's own file by the ids around it, one step for Undo; a
  // part the page's file doesn't hold as markup (its script makes it) says so in one line and offers Ask agent.
  const canArrange = (f) => !!f && !A.readOnly && !bare && !S.embed && !f.version && !f.draft;
  function keepFrame() { const steps = [S.undo, S.redo]; redraw(); [S.undo, S.redo] = steps; showUndo(); }
  function cantArrange(info, what) {
    keepFrame();
    toast(`This part is put there by the page's own script, so it can't be ${what} by hand.`, { ms: 9000, action: { label: "Ask agent", onClick: () => ctx.chat?.()?.open(aboutText(info) || "") } });
  }
  // the page's own script still reads as a script: a change by hand never leaves it half made
  function scriptReads(text) {
    for (const m of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (/\bsrc=|type="(?!text\/javascript)/i.test(m[1]) || !m[2].trim()) continue;
      try { new Function(m[2]); } catch (e) { if (e instanceof SyntaxError) return false; }
    }
    return true;
  }
  async function writePage(now, text, what, said) {
    if (text === now) { keepFrame(); return false; }
    if (!scriptReads(text)) {
      keepFrame();
      toast("This page is written in a way this change can't be made by hand, so nothing changed.", { ms: 9000, action: { label: "Ask agent", onClick: () => ctx.chat?.()?.open("") } });
      return false;
    }
    const r = await swapPage(text, S.docs.bases?.[PAGE], what);
    if (!r) { keepFrame(); return false; }
    await showPage(text, [...S.undo, { before: now, base: r.bases?.[PAGE] }], [], said);
    return true;
  }
  // Let go, the move is made on the page as the server has it: on the hosted site, with no live events, what an agent
  // wrote while the part was held hasn't been read (refreshIfChanged waits while a part is held), and a move made on
  // the page from before it was refused as changed since, and lost.
  async function readAfterLift() {
    try { const now = await req("GET", base); if (contentOf(now) !== contentOf(S.docs)) S.docs = now; } catch {}
  }
  async function arrangePart({ id, before, after }) {
    lifted(null, true);
    await readAfterLift();
    const now = S.docs.files?.["index.html"] || "", me = partAt(now, id), b = before && partAt(now, before), a = !b && after && partAt(now, after), to = b || a;
    if (!me || !to || (to.at >= me.at && to.at < me.end)) { cantArrange({ elId: id }, "moved"); return; }
    const cut = cutOf(now, me), piece = now.slice(me.at, me.end), where = b ? to.at : to.end, put = b ? `${piece}\n` : `\n${piece}`;
    const text = where <= me.at ? now.slice(0, where) + put + now.slice(where, cut.at) + now.slice(cut.end) : now.slice(0, cut.at) + now.slice(cut.end, where) + put + now.slice(where);
    await writePage(now, text, "move", "Moved");
  }
  async function sizePart({ id, span }) {
    lifted(null, true);
    await readAfterLift();
    const now = S.docs.files?.["index.html"] || "", p = partAt(now, id);
    if (!p) { cantArrange({ elId: id }, "resized"); return; }
    const tag = sized(p.tag, span === "full" ? WIDE : span > 1 ? `grid-column:span ${span}` : "");
    const text = now.slice(0, p.at) + tag + now.slice(p.at + p.tag.length);
    await writePage(now, text, "change", span === "full" ? "Across the whole width" : span > 1 ? `${span} columns wide` : "One column wide");
  }
  async function removePart(info) {
    const id = info.part || info.elId, now = S.docs.files?.["index.html"] || "", p = partAt(now, id);
    if (!p) { cantArrange(info, "deleted"); return; }
    const { text } = without(now, id);
    if (await writePage(now, text, "delete", "Deleted")) toast("Deleted", { action: { label: "Undo", onClick: () => takeBack() } });
  }
  // While a part is held, what an agent writes waits: the page isn't drawn again under the pointer. Let go, the move is
  // made on the page as it is by then (by its ids), and what the agent wrote shows with it.
  function lifted(by, done = false) {
    S.lifting = by;          // the frame the part is held in
    if (!by && S.liftHeld) { S.liftHeld = false; if (!done) keepFrame(); }
  }

  // ---------- adding by hand: a chart, a figure, a text, a filter, on a dashboard made from a sheet. What it is made of:
  // the sheet's columns as the page counts them (kept(): cols, words), their units (the table of every row), the label
  // and time its figures go by. A page that isn't one of those says so and offers Ask agent.
  const handId = (text) => { let n = 1; while (text.includes(`"hand${n}"`) || text.includes(`id="hand${n}"`)) n++; return `hand${n}`; };
  const byOf = (plan, field) => plan.figs.find((m) => m.field === field)?.by || (/\b(per|average|avg|mean|price|rate|score|margin|share|rating|age|temperature)\b/i.test(field) ? "mean" : "sum");
  const unitOf = (plan, field) => { const u = plan.units[field] || {}; return { ...(u.unit ? { unit: u.unit } : {}), ...(u.places != null ? { places: u.places } : {}) }; };
  // the column a chart of field goes by: one of dates over time, else the words with the fewest different values (Room,
  // not Name), from the rows the page has
  function chartBy(plan) {
    const got = live()?.got.get(plan.raw) || S.results.get(plan.raw), rows = got?.rows || got?.data;
    const list = Array.isArray(rows) ? rows.filter((r) => r && typeof r === "object") : [];
    const kinds = plan.words.map((w) => {
      const vals = list.map((r) => r[w]).filter((v) => v != null && v !== "").map(String), k = new Set(vals).size;
      return { w, k, n: vals.length, dates: vals.length && vals.filter((v) => /^\d{4}-\d{2}(-\d{2})?|^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(v)).length >= vals.length * 0.8 };
    });
    const time = kinds.find((x) => x.dates && x.k >= 3);
    if (time) return { label: time.w, time: "read" };
    // in (nearly) every row; a few names (3 to 12) before a yes or no, then the fewest
    const words = kinds.filter((x) => x.k >= 2 && x.k <= 40 && x.k * 2 <= x.n && x.n >= list.length * 0.8).sort((a, b) => (a.k >= 3 && a.k <= 12 ? 0 : 1) - (b.k >= 3 && b.k <= 12 ? 0 : 1) || a.k - b.k);
    return { label: (words[0] || kinds[0])?.w || plan.label, time: null };
  }
  // what goes where: after the part he asked on, else after the page's last chart or figure (one that can be shown
  // elsewhere: data-embeddable), else its last part
  function placeFor(text, info) {
    const p = info?.part ? partAt(text, info.part) : null;
    if (p) return p.end;
    return lastPart(text);
  }
  async function addPart(kind, field, info) {
    const now = S.docs.files?.["index.html"] || "", plan = handPlan(now), at = placeFor(now, info), end = now.lastIndexOf("</script>");
    if ((kind !== "text" && !plan) || at < 0 || end < 0) {
      toast("This dashboard's page was written its own way, so parts aren't added to it by hand.", { ms: 9000, action: { label: "Ask agent", onClick: () => ctx.chat?.()?.open(kind === "text" ? "Add a text: " : `Add a ${kind}: `) } });
      return;
    }
    const id = handId(now), lv = /<h3\b/.test(now) ? "h3" : "h2";
    let card = "", lines = [];
    if (kind === "chart") {
      const by = byOf(plan, field), g = chartBy(plan), u = unitOf(plan, field), title = `${field} by ${g.label}`;
      lines.push(`dash.calc("${id}", {inputs: ["${plan.src}"], title: ${JSON.stringify(title)}, description: "Added by hand: ${by === "mean" ? "the average of" : "the sum of"} ${field.replace(/["\\]/g, "")} for each ${String(g.label).replace(/["\\]/g, "")}.",\n  fn: (rows) => together(rows, ${JSON.stringify(g.label)}, ${JSON.stringify({ [field]: by })})});`);
      lines.push(`dash.draw("${id}", (el) => chart(el, "${id}", ${JSON.stringify({ type: g.time ? "line" : "bars", label: g.label, series: [{ field, ...u }], ...(g.time ? { time: g.time } : {}), title })}));`);
      card = `<section class="card" id="${id}" data-embeddable>\n<${lv}>${esc(title)}</${lv}>\n<div class="chart" data-draw="${id}" data-source="${id}"></div>\n</section>`;
    } else if (kind === "figure") {
      const by = byOf(plan, field), title = `${field}, ${by === "mean" ? "average" : "total"}`, m = { field, ...unitOf(plan, field), by };
      lines.push(`dash.calc("${id}", {inputs: ["${plan.src}"], title: ${JSON.stringify(title)}, description: "Added by hand.",\n  fn: (rows) => [headline(rows, ${JSON.stringify(plan.label)}, ${JSON.stringify(m)}, ${JSON.stringify(plan.time)})]});`);
      for (const f of ["value", "compare"]) lines.push(`dash.draw("${id}_${f}", (el) => { const d = dash.data("${id}"), r = d.status === "ok" ? d.data[0] : null; el.textContent = !r || r.${f} == null ? "${f === "value" ? "—" : ""}" : typeof r.${f} === "number" ? shown(r.${f}, r) : r.${f}; });`);
      card = `<section class="card" id="${id}" data-embeddable>\n<${lv} style="font-weight:400;color:var(--color-fg-muted);margin:0">${esc(title)}</${lv}>\n<div class="big" data-draw="${id}_value" data-source="${id}" data-row="0" data-field="value">—</div>\n<p class="note" data-draw="${id}_compare" data-source="${id}" data-row="0" data-field="compare"></p>\n</section>`;
    } else if (kind === "text") {
      card = `<section class="card" id="${id}">\n<p>Words of your own: pick Edit words and write here.</p>\n</section>`;
    }
    const text = now.slice(0, at) + `\n${card}` + now.slice(at, end) + (lines.length ? `${lines.join("\n")}\n` : "") + now.slice(end);
    if (kind !== "text" && S.tool === "pencil") setTool("select");      // what is added is there to be looked at and changed by its menu
    if (await writePage(now, text, "add", kind === "text" ? "Text added: Edit words writes in it" : `${kind === "chart" ? "Chart" : "Figure"} added. Its menu changes it`)) S.showWhenReady = id;
  }
  // what Add offers: a chart or a figure of each number column, a text, a filter by each word column
  function addItems(info) {
    const text = S.docs.files?.["index.html"] || "", plan = handPlan(text), can = canArrange(live()), filters = filterPlan(text) || firstFilter(text);
    const none = [{ label: "Ask agent to add it", icon: "sparkle", onSelect: () => ctx.chat?.()?.open("Add ") }];
    return [
      { label: "Chart", icon: "chart", items: plan?.nums.length ? plan.nums.map((f) => ({ label: f, disabled: !can, onSelect: () => addPart("chart", f, info) })) : none },
      { label: "Figure", icon: "hash", items: plan?.nums.length ? plan.nums.map((f) => ({ label: f, disabled: !can, onSelect: () => addPart("figure", f, info) })) : none },
      { label: "Text", icon: "edit", disabled: !can, onSelect: () => addPart("text", null, info) },
      { label: "Filter", icon: "filter", items: filters?.left.length ? filters.left.map((col) => ({ label: col, disabled: !can, onSelect: () => (filters.fresh ? addFirstFilter(col) : addFilter(col)) })) : none },
    ];
  }
  // The first filter on a dashboard made from a sheet without one: the list at the top, a calc of the rows it lets
  // through (X_shown, made of X_rows), and what drew from X_rows draws from those; the count and the list itself still
  // read every row.
  async function addFirstFilter(col) {
    const now = S.docs.files?.["index.html"] || "", f = firstFilter(now);
    if (!f || !f.left.includes(col)) return;
    const { text, own } = withFilter(now, f, col, { esc });
    if (!(await writePage(now, text, "change", `A filter by ${col} is at the top`)) || !own) return;
    toast(`Filter added, but ${own === 1 ? "one calculation" : `${own} calculations`} here still ${own === 1 ? "counts" : "count"} every row`, { ms: 9000, action: { label: "Ask agent", onClick: () => ctx.chat?.()?.open(`Make every figure on this dashboard follow the filter by ${col}: `) } });
  }
  // A sheet by its name, asked for once; the open panel follows when it has come.
  const sheetNames = new Map();
  function sheetName(id) {
    if (!id || sheetNames.has(id)) return sheetNames.get(id) || "";
    sheetNames.set(id, "");
    req("GET", `/api/artifacts/${enc(id)}`).then((a) => { if (a?.title) { sheetNames.set(id, a.title); if (S.panel?.kind === "sources") renderSources(); } }).catch(() => {});
    return "";
  }
  // What a number is worked out from, in the words of where it lies: a sheet and its cells, else the source's title.
  function sourceName(id) {
    const ds = S.docs.datasets?.[id], src = ds?.source, name = src?.kind === "sheet" ? sheetName(src.artifact) : "";
    const cells = /, ([A-Z]+\d+:[A-Z]+\d+)\./.exec(ds?.description || "")?.[1] || src?.range || "";
    return name ? `Sheet “${name}”${cells ? `, ${cells}` : ""}` : titleOf(id);
  }
  const titleOf = (id) => S.docs.datasets?.[id]?.title || S.calcs.find((c) => c.id === id)?.title || id || "";

  // ---------- comments: on any part with an id, with the figure's source, field and value

  let cardFor = null;
  // what was typed on a part, or as a reply, and isn't posted yet: back in the box when the card opens there again
  const drafts = draftStore(A.id).map("dash:");
  const partKey = (a) => `new ${JSON.stringify([a.el, a.source, a.field, a.row, a.what, ...(a.area ? [a.area.x, a.area.y, a.area.w, a.area.h].map((n) => Math.round(n * 1000)) : [])])}`;
  const keepCard = () => keepTyping(card.querySelector("textarea"), drafts, cardFor.new ? partKey(cardFor.new) : cardFor.thread);
  const who = (a, at, w) => `<span class="avatar" style="background:${avatarColor(a)}">${face(a)}</span><span class="name">${esc(shown(a)?.name || "Someone")}${a?.kind === "agent" ? " (agent)" : ""}</span><span class="when" title="${esc(at || "")}">${w ? "Waiting for the connection" : esc(shortTime(at))}</span>`;
  const dashThreads = () => (threads ? threads.comments().filter((t) => t.anchor && typeof t.anchor.el === "string") : []);
  const quoteOf = (a) => a.what === "area" ? [`An area${a.el && a.el !== "page" ? ` of #${a.el}` : " of the page"}`, a.value].filter(Boolean).join(" · ") : [a.what && a.what !== "element" ? a.what : null, a.source ? titleOf(a.source) : null, a.field, a.row, a.value].filter(Boolean).join(" · ") || (a.el && a.el !== "page" ? `#${a.el}` : "The page");
  function placeCard(rect) {
    const sr = (S.frame?.el || stage).getBoundingClientRect();
    card.style.visibility = "hidden";
    card.hidden = false;
    const w = card.offsetWidth, h = card.offsetHeight;
    let x = sr.left + (rect ? rect.x : sr.width / 2 - w / 2), y = sr.top + (rect ? rect.y + rect.h + 10 : 80);
    if (y + h > shownBottom() - 70) y = Math.max(sr.top + 8, (rect ? sr.top + rect.y - h - 10 : shownBottom() - h - 70));
    x = Math.max(8, Math.min(x, innerWidth - w - 8 - (document.body.classList.contains("chat-open") || S.panel ? 360 : 0)));
    card.style.left = x + "px"; card.style.top = y + "px"; card.style.visibility = "";
  }
  // Where the focus goes back to when a panel or the card closes: what had it (the frame's own place, in the frame).
  const opener = () => (document.activeElement && document.activeElement !== document.body ? document.activeElement : null);
  const backTo = (el) => { if (!el || !el.isConnected || el.localName === "iframe") intoFrame(); else el.focus(); };
  let cardFrom = null;
  function newComment(info) {
    if (!threads) return;
    if (card.hidden) cardFrom = opener();
    const anchor = { el: info?.elId || "page", ...(info?.area ? { area: info.area } : {}), ...(info?.source ? { source: info.source } : {}), ...(info?.field ? { field: info.field } : {}), ...(info?.value != null && info.value !== "" ? { value: String(info.value) } : info?.shown ? { value: info.shown } : {}), ...(info?.key?.length ? { row: info.key.join(", ") } : {}), what: info?.kind || "element" };
    cardFor = { new: anchor, rect: info?.rect };
    renderCard();
  }
  card.setAttribute("role", "dialog");
  card.setAttribute("tabindex", "-1");
  const renderCard = () => { if (cardFor) keepFocus(card, drawCard); };
  function drawCard() {
    card.setAttribute("aria-label", `Comment on ${quoteOf(cardFor.new || threads.thread(cardFor.thread)?.anchor || {}).replace(/^The page$/, "the page")}`);
    if (cardFor.new) {
      card.innerHTML = `<div class="mc-quote">${esc(quoteOf(cardFor.new))}</div>
        <div class="mc-compose"><textarea rows="2" placeholder="Comment, or ask your agent" aria-label="Comment"></textarea></div>
        <div class="mc-foot"><span class="grow"></span><button type="button" class="btn" data-k="cancel">Cancel</button><button type="button" class="btn primary" data-k="post">Comment</button></div>`;
      keepCard();
      placeCard(cardFor.rect);
      card.querySelector("textarea").focus();
      return;
    }
    const t = threads.thread(cardFor.thread);
    if (!t) { closeCard(); return; }
    card.innerHTML = `<div class="mc-head"><span class="grow"></span>${t.resolved ? "" : `<button type="button" class="icon-btn" data-k="resolve" aria-label="Resolve" data-tip="Resolve">${icon("check", 15)}</button>`}<button type="button" class="icon-btn" data-k="close" aria-label="Close">${icon("x", 15)}</button></div>
      <div class="mc-quote">${esc(quoteOf(t.anchor))}</div>
      ${t.messages.map((m, i) => `<div class="mc-msg${i ? " reply" : ""}"><div class="mc-head">${who(m.author, m.at, m.waiting)}</div><div class="mc-text">${esc(m.text)}</div></div>`).join("")}
      ${t.resolved ? `<div class="mc-status">Resolved</div>` : `<div class="mc-reply"><textarea rows="1" placeholder="Reply" aria-label="Reply"></textarea><button type="button" class="icon-btn" data-k="reply" aria-label="Reply">${icon("send", 15)}</button></div>
      <div class="mc-foot"><span class="grow"></span><button type="button" class="icon-btn" data-k="delete" aria-label="Delete comment" data-tip="Delete">${icon("trash", 15)}</button></div>`}`;
    keepCard();
    placeCard(cardFor.rect);
  }
  card.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") closeCard();
    // Return sends, as in every other kind's comments (⌘Return too); Shift+Return is a new line
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && e.target.matches?.("textarea")) { card.querySelector('[data-k="post"], [data-k="reply"]')?.click(); e.preventDefault(); }
  });
  // One post at a time for each comment and each new one (a second Return while it is on its way does nothing, a
  // Return in another comment still sends); after it, the caret goes on in the reply box.
  const sending = new Set();
  const intoReply = () => { const r = card.querySelector(".mc-reply textarea"); if (r) { r.focus(); r.setSelectionRange(r.value.length, r.value.length); } };
  card.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-k]");
    if (!b) return;
    const k = b.dataset.k;
    try {
      if (k === "cancel" && cardFor?.new) drafts.delete(partKey(cardFor.new));
      if (k === "cancel" || k === "close") { closeCard(); return; }
      if (k === "post") {
        const text = card.querySelector("textarea").value.trim(), was = cardFor;
        const key = partKey(was.new);
        if (!text || sending.has(key)) return;
        sending.add(key);
        let t;
        try { t = await threads.create({ text, anchor: was.new, page: null }); } finally { sending.delete(key); }
        // what was typed while it was on its way waits in the reply box, with the caret
        // (closed, or another one opened meanwhile: it waits as the comment's reply, the card stays where it is now)
        const here = cardFor === was, box = card.querySelector("textarea"), typing = here && !!box && document.activeElement === box, rest = leftOver(here ? box?.value : drafts.get(key), text);
        drafts.delete(key);
        if (rest) drafts.set(t.id, rest);
        if (!here) return;
        cardFor = { thread: t.id, rect: was.rect };
        if (was.new.area) post(S.frame, { t: "show-area", id: t.id });      // the draft's outline becomes the comment's
        renderCard();
        if (typing || rest) intoReply();
        return;
      }
      const t = threads.thread(cardFor.thread);
      if (k === "reply") {
        const text = card.querySelector(".mc-reply textarea").value.trim();
        if (!text || sending.has(t.id)) return;
        sending.add(t.id);
        try { await threads.reply(t.id, text); } finally { sending.delete(t.id); }
        // the box is never emptied by the answer: what was typed meanwhile stays in it
        const box = card.querySelector(".mc-reply textarea"), here = cardFor?.thread === t.id, typing = here && !!box && document.activeElement === box;
        drafts.set(t.id, here ? leftOver(box?.value, text) : leftOver(drafts.get(t.id), text));
        if (here) { renderCard(); if (typing) intoReply(); }
      }
      if (k === "resolve") { await threads.resolve(t.id, true); closeCard(); toast("Comment resolved", { action: { label: "Undo", onClick: () => threads.resolve(t.id, false) } }); }
      if (k === "delete" && await confirmDialog({ title: "Delete this comment?", confirm: "Delete", danger: true })) { await threads.removeThread(t.id); drafts.delete(t.id); closeCard(); }
    } catch (er) { toast(er.message, { error: true }); }
  });
  function closeCard() { const inIt = card.contains(document.activeElement); if (cardFor?.new?.area || (cardFor?.thread && threads?.thread(cardFor.thread)?.anchor?.area)) post(S.frame, { t: "show-area", id: null }); card.hidden = true; cardFor = null; if (inIt) backTo(cardFrom); }
  // a comment or a reply being written stays when the page or the thread changes
  const cardWords = () => !card.hidden && !!card.querySelector("textarea")?.value.trim();
  function openThread(tid, into = true) {
    const t = threads?.thread(tid);
    if (!t) return;
    if (card.hidden) cardFrom = opener();
    if (t.anchor?.area) post(S.frame, { t: "show-area", id: tid });
    else if (t.anchor?.el && t.anchor.el !== "page") post(S.frame, { t: "select", el: t.anchor.el });
    cardFor = { thread: tid, rect: null };
    renderCard();
    if (into) card.focus();
  }
  function sendPins() {
    const list = S.pinsHidden || S.embed || bare ? [] : dashThreads().filter((t) => !t.resolved && (t.anchor.el !== "page" || t.anchor.area)).map((t) => ({ id: t.id, el: t.anchor.el, ...(t.anchor.area ? { area: t.anchor.area } : {}), agent: statusOf(t) === "answered", asks: statusOf(t) === "asks", label: `${statusOf(t) === "asks" ? "The agent asks you. " : ""}Comment by ${shown(t.messages[0]?.author)?.name || "someone"} on ${quoteOf(t.anchor)}: ${(t.messages[0]?.text || "").replace(/\s+/g, " ").slice(0, 80)}` }));
    post(S.frame, { t: "threads", list });
  }
  threads?.subscribe(() => { sendPins(); if (cardFor?.thread && !card.contains(document.activeElement) && !cardWords()) renderCard(); refreshPanel("comments"); });

  // ---------- panels on the right: Sources, Properties, comments, history

  // On a phone a panel covers the dashboard: nobody goes there by key then.
  const covered = () => { stage.inert = !!S.panel && matchMedia("(max-width: 640px)").matches; };
  matchMedia("(max-width: 640px)").addEventListener?.("change", covered);
  function closePanel({ back = true } = {}) {
    if (!S.panel) return;
    const { kind, from } = S.panel, inIt = back && S.panel.el.contains(document.activeElement);
    S.panel.el.remove();
    S.panel = null;
    covered();
    if (inIt) backTo(from);
    document.body.classList.remove("dx-panel-open");
    for (const id of ["#dx-props", "#dx-sources", "#dx-comments"]) $(id)?.setAttribute("aria-pressed", "false");
    if (kind === "history" && S.versionFrame) closeVersion();
    if (kind === "sources") post(S.frame, { t: "hl", source: null });
    post(S.frame, { t: "mode", mode: frameMode() });
  }
  // into: the focus goes into the panel, and back to what opened it when that closes.
  function newPanel(kind, label, into = true) {
    if (S.panel?.kind === kind) { if (into && !S.panel.el.contains(document.activeElement)) { S.panel.from = opener(); S.panel.el.focus(); } return S.panel; }
    const from = S.panel?.el.contains(document.activeElement) ? S.panel.from : opener();
    ctx.onPanel?.(kind === "comments" ? "comments" : "history");
    closePanel({ back: false });
    const el = document.createElement("aside");
    el.className = "doc-panel dx-panel";
    el.setAttribute("aria-label", label);
    el.setAttribute("tabindex", "-1");
    el.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented && !openDialogOrMenu()) { e.preventDefault(); e.stopPropagation(); closePanel(); } });
    alongChoices(el);
    document.body.append(el);
    document.body.classList.add("dx-panel-open");
    S.panel = { el, kind, from };
    covered();
    if (into) el.focus();
    $({ props: "#dx-props", sources: "#dx-sources", comments: "#dx-comments" }[kind] || "#none")?.setAttribute("aria-pressed", "true");
    post(S.frame, { t: "mode", mode: frameMode() });
    return S.panel;
  }
  let panelTimer = null;
  const panelWhy = new Set();      // several within the moment: each reason counts, not the last alone
  function refreshPanel(reason) {
    if (!S.panel) return;
    clearTimeout(panelTimer);
    panelWhy.add(reason);
    panelTimer = setTimeout(() => {
      const why = new Set(panelWhy);
      panelWhy.clear();
      if (!S.panel) return;
      const on = document.activeElement, busy = S.panel.el.contains(on) && !!on.closest(TYPING);      // (a list that is open, words half typed)
      if (S.panel.kind === "sources" && !S.panel.editing && !busy) renderSources();
      else if (S.panel.kind === "comments" && why.has("comments")) renderComments();
      else if (S.panel.kind === "props" && why.has("docs") && !busy) renderProps();
      else if (S.panel.kind === "history" && why.has("docs")) loadHistory();
    }, 60);
  }

  // ---------- Sources

  function openSources({ view = null, pick = null, into = false } = {}) {
    const p = newPanel("sources", "Sources", into);
    p.view = view; p.pick = pick; p.expanded = false; p.editing = false; p.allFrom = false;
    traceFor(p);
    renderSources();
    post(S.frame, { t: "hl", source: view && !pick ? view : null });
  }
  // The cells a picked number comes from (dash-trace.js in its frame, said by dash-cells.js): asked again when it changed.
  let traces = 0;
  const drawn = (p) => { if (S.panel === p) renderSources(); };
  function traceFor(p) {
    if (!CELLS.now()) { CELLS.when(() => drawn(p)); CELLS().catch(() => {}); }
    const k = p.pick, wants = !!k?.source && !k.loose && !(k.row === -1);
    p.trace = wants ? { pending: true } : k?.loose ? { unknown: "loose" } : null;
    p.traceN = ++traces;
    if (wants) post(S.frame, { t: "trace", n: p.traceN, info: k.mark || (k.kind === "figure" || k.kind === "cell") && !k.untied ? { source: k.source, field: k.field, row: k.row ?? null, where: k.where || null, ...(k.mark || {}) } : { source: k.source, whole: true } });
  }
  const traced = (m) => { const p = S.panel; if (p?.traceN === m.n) CELLS.when(({ traceFrom }) => { if (p.traceN === m.n) { p.trace = traceFrom(m.trace); drawn(p); } }); };
  const groupOf = (ds) => (ds.source?.kind === "file" ? "Files" : ds.source?.kind === "store" ? "Saved rows" : LIVE.has(ds.source?.kind) ? "Live" : "Other");
  function freshness(ds, r) {
    if (ds.source?.kind === "file") return ds.updated?.at ? `Uploaded ${ago(ds.updated.at)}${ds.updated.by ? ` by ${ds.updated.by}` : ""}` : "";
    const bits = [];
    if (ds.updated?.at) bits.push(`Changed ${ago(ds.updated.at)}${ds.updated.by ? ` by ${ds.updated.by}` : ""}`);
    if (r?.at) bits.push(`${r.status && r.status !== "ok" && r.status !== "loading" ? "failed" : "loaded"} ${ago(r.at)}`);
    return bits.join(", ").replace(/^l/, "L");
  }
  function table(columns, rows, { name = "", max = 8, hlRow = -1, hlField = null, outline = false } = {}) {
    const cols = columns?.length ? columns : rows[0] && typeof rows[0] === "object" ? Object.keys(rows[0]) : [];
    // hlField: the column of the one cell a number is, or a list: the columns whose cells make it
    const list = rows.slice(0, max), made = Array.isArray(hlField) ? hlField : null, hl = (c) => (made ? made.includes(c) : c === hlField);
    return `<div class="dx-table-wrap${outline ? " on" : ""}" role="region" tabindex="0" aria-label="${esc(`Rows${name ? ` of ${name}` : ""}`)}"><table class="dx-table"><thead><tr>${cols.map((c) => `<th scope="col" class="${hl(c) ? "hl" : ""}">${esc(c)}</th>`).join("")}</tr></thead><tbody>${list.map((r, i) => `<tr class="${i === hlRow ? "hl" : ""}">${cols.map((c) => `<td ${i === hlRow && c === hlField ? 'class="hl" aria-current="true"' : made?.includes(c) ? 'class="made"' : 'class=""'}>${esc(cellText(r?.[c]))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }
  // a person adds a data file themselves: it becomes a dataset the page (or the agent) can draw
  // one input for the page, outside the Sources panel, which redraws while the picker is open
  function fileInput() {
    let inp = document.getElementById("dx-file");
    if (!inp) {
      inp = document.createElement("input");
      Object.assign(inp, { type: "file", id: "dx-file", hidden: true, multiple: true, accept: ".csv,.tsv,.json,.txt,text/csv,application/json" });
      inp.setAttribute("aria-label", "Add a data file");
      inp.addEventListener("change", () => { const fs = [...inp.files]; inp.value = ""; if (fs.length) addFiles(fs); });
      document.body.append(inp);
    }
    return inp;
  }
  function pickFiles() { fileInput().click(); }
  async function addFiles(files) {
    const added = [];
    for (const f of files) {
      if (!/\.(csv|tsv|json|txt)$/i.test(f.name)) { toast(`Couldn't add “${f.name}”. Pick a CSV, TSV or JSON file.`, { ms: 4000 }); continue; }
      try {
        const up = await req("POST", `${base}/upload?name=${enc(f.name)}`, f, "application/octet-stream");
        let id = null;
        // the id is free on the server too, or it is picked again there
        await saveOn({ post: postDash, read: () => req("GET", base), docs: S.docs, tries: 20, build: (docs) => {
          id = freeId(f.name, docs.datasets);
          return [{ op: "set", path: `datasets/${id}`, data: { title: f.name.replace(/\.[^.]+$/, ""), source: { kind: "file", url: up.url, name: up.name, format: up.format } } }];
        } }).catch(async (e) => {
          // no answer: it may have been saved all the same
          if (e.status || !id || (await req("GET", base).catch(() => null))?.datasets?.[id]?.source?.url !== up.url) throw e;
        });
        S.docs = await req("GET", base).catch(() => S.docs);
        added.push(id);
      } catch (e) { toast(`Couldn't add “${f.name}”: ${e.message}`, { ms: 5000 }); }
    }
    if (!added.length) return;
    if (canStart()) toast(added.length > 1 ? "Files added. Nothing is drawn from them yet." : "File added. Nothing is drawn from it yet.", { ms: 12000, action: { label: added.length > 1 ? "Draw the last one" : "Draw it", onClick: async () => { closePanel(); (await starter()).added(added.at(-1)); } } });
    else toast(added.length > 1 ? "Files added. Ask your agent to draw them on the page." : "File added. Ask your agent to draw it on the page.", { ms: 5000 });
    renderSub();
    if (S.docs.datasets?.[added.at(-1)]) openSources({ view: added.at(-1) });
    else refreshPanel("docs");
  }
  // A file dropped on the dashboard (the frame sends its drops here) or on the bars around it. A data file (CSV, TSV,
  // JSON) is added as a source, as Add file does; on a dashboard that can't be changed here (read-only, a figure shown on
  // its own, an older version) it becomes a sheet of its own. Any other file becomes a render of its own, or one line says
  // why it can't come in. The dashboard stays open; one line says what happened.
  const holdsFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  document.addEventListener("dragover", (e) => { if (!holdsFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = document.querySelector("dialog[open]") ? "none" : "copy"; });
  document.addEventListener("drop", (e) => { if (!holdsFiles(e)) return; e.preventDefault(); dropped([...e.dataTransfer.files]); });
  // Dropped on the dashboard's page: only the frame says so, and the frame runs the dashboard's own code, which can say it
  // with nobody dropping anything (it made renders and sources by itself, one after another). Its word alone adds nothing:
  // one line asks, as on a code render, and Add does what a drop on the bars does.
  function droppedOnPage(files, here) {
    if (!files.length || document.querySelector("dialog[open]")) return;
    const isData = (f) => /\.(csv|tsv|json|txt)$/i.test(f.name), source = here && !A.readOnly && !S.embed && !bare && files.every(isData);
    const what = files.length === 1 ? `“${files[0].name.slice(0, 60)}”` : `${files.length} files`;
    toast(`Dropped on the dashboard: ${what}`, { ms: 10000, action: { label: source ? "Add as a source" : files.length === 1 ? "Keep it as a render" : "Bring them in", onClick: () => dropped(files, here) } });
  }
  async function dropped(files, here = true) {
    if (!files.length || document.querySelector("dialog[open]")) return;
    if (here && files.length === 1 && /\.xlsx$/i.test(files[0].name) && canStart()) return (await starter()).file(files[0]);
    const isData = (f) => /\.(csv|tsv|json|txt)$/i.test(f.name), data = here && !A.readOnly && !S.embed && !bare ? files.filter(isData) : [];
    if (data.length) addFiles(data);
    for (const f of files) if (!data.includes(f)) await keepAside(f);
  }
  // "The page shows 99, but Runs (km) is 41.2"
  function offText(m) {
    const v = m.value == null || m.value === "" ? "empty" : cellText(m.value);
    return `The page shows ${m.shown || "nothing"}, but ${titleOf(m.source)}${m.field ? ` (${m.field})` : ""} is ${v}`;
  }
  // The panel's markup; false when it says the same already, so what somebody reads there isn't put there again.
  const fillPanel = (p, html) => p.html !== html && ((p.el.innerHTML = p.html = html), true);
  // (Back in the list, the focus is on the source it came from; in a source, on the way back.)
  function renderSources() {
    const p = S.panel;
    if (!p || p.kind !== "sources") return;
    const was = p.was, now = p.view;
    p.was = now;
    keepFocus(p.el, drawSources, () => (was === now ? null : now ? p.el.querySelector(".dx-back") : [...p.el.querySelectorAll(".dx-src")].find((b) => b.dataset.id === was)));
  }
  function drawSources() {
    const p = S.panel;
    if (p.view) return drawSourceView();
    const groups = { Live: [], Files: [], "Saved rows": [], Calculations: [], Other: [] };
    loadForPanel(Object.keys(S.docs.datasets || {}));
    for (const [id, ds] of Object.entries(S.docs.datasets || {})) {
      const st = sourceRight(ds, S.results.get(id), ago);
      const right = st.failed ? `<span class="dx-bad dx-failed">${DI.warn}Failed</span>` : S.results.get(id)?.place?.rest ? `${esc(st.text)}, <span class="dx-bad">${S.results.get(id).place.rest.toLocaleString("en-US")} left out</span>` : esc(st.text);
      groups[groupOf(ds)].push(`<button type="button" class="dp-item dx-src" data-id="${esc(id)}"><span class="dx-ic">${ds.source?.kind === "file" ? DI.file : ds.source?.kind === "store" ? DI.rows : DI.live}</span><span class="dx-t">${esc(ds.title || id)}</span> <span class="dx-r">${right}</span></button>`);
    }
    for (const c of S.calcs) groups.Calculations.push(`<button type="button" class="dp-item dx-src" data-id="${esc(c.id)}" data-calc="1"><span class="dx-ic">${DI.fx}</span><span class="dx-t">${esc(c.title || c.id)}</span> <span class="dx-r">${c.status === "ok" ? esc(c.shown || fmtShort(c.value)) : c.status === "error" ? `<span class="dx-bad dx-failed">${DI.warn}Failed</span>` : "…"}</span></button>`);
    const marks = [...(S.report?.runs?.marks || [])], threw = pageErrors(S.report, S.docs.broken);
    const any = Object.values(groups).some((g) => g.length);
    if (!fillPanel(p, `<div class="dp-head"><span class="title" role="heading" aria-level="2">Sources</span><span class="grow"></span>${A.readOnly ? "" : `<button type="button" class="icon-btn dx-add" aria-label="Add a file" data-tip="Add a file: CSV, TSV or JSON">${icon("plus", 16)}</button>`}<button type="button" class="icon-btn dx-info" aria-label="About sources" data-tip="Where every number comes from" data-tip-pos="left">${DI.info}</button><button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dp-list">${threw.length ? `<div class="dx-warn"><div class="dx-warn-h">${DI.warn}${threw.length === 1 ? "Something on the page didn't work" : `${threw.length} things on the page didn't work`}</div>${threw.slice(0, 12).map((e) => `<div class="dx-warn-i">${esc(e.what)}<span>${esc(e.where)}</span></div>`).join("")}</div>` : ""}${marks.length ? `<div class="dx-warn"><div class="dx-warn-h">${DI.warn}${marks.length === 1 ? "1 number on the page doesn't match its data" : `${marks.length} numbers on the page don't match their data`}</div>${marks.slice(0, 12).map((m) => m.k != null
        ? `<button type="button" class="dx-warn-i dx-warn-go" data-k="${esc(m.k)}">${esc(offText(m))}<span>Show it on the page</span></button>`
        : `<div class="dx-warn-i">${esc(m.problem)}<span>${esc(m.where || "")}</span></div>`).join("")}</div>` : ""}
      ${any ? Object.entries(groups).filter(([, g]) => g.length).map(([k, g]) => `<div class="dx-group"><div class="dx-gh" role="heading" aria-level="3">${esc(k)}</div>${g.join("")}</div>`).join("") : `<div class="dp-empty"><p>No sources yet.</p>${A.readOnly ? "" : `<button type="button" class="btn dx-add-big">${icon("plus", 14)}Add a file</button><p class="dx-muted">Add a CSV, TSV or JSON file. Or ask your agent to bring in data from a sheet, a link or a database.</p>`}</div>`}</div>`)) return;
    p.el.querySelector(".dp-close").addEventListener("click", () => closePanel());
    if (!A.readOnly) fileInput();
    for (const b of p.el.querySelectorAll(".dx-add, .dx-add-big")) b.addEventListener("click", pickFiles);
    for (const b of p.el.querySelectorAll(".dx-warn-go")) b.addEventListener("click", () => post(S.frame, { t: "show-off", k: Number(b.dataset.k) }));
    p.el.querySelector(".dx-info").addEventListener("click", () => toast("Every figure, table and chart on the page names its source. Click one to see where it comes from.", { ms: 5000 }));
    for (const b of p.el.querySelectorAll(".dx-src")) {
      b.addEventListener("click", () => { p.view = b.dataset.id; p.pick = null; p.expanded = false; p.editing = false; renderSources(); post(S.frame, { t: "hl", source: b.dataset.id }); });
      b.addEventListener("mouseenter", () => post(S.frame, { t: "hl", source: b.dataset.id }));
      b.addEventListener("mouseleave", () => post(S.frame, { t: "hl", source: null }));
    }
  }

  const renderSourceView = renderSources;
  function drawSourceView() {
    const p = S.panel, id = p.view;
    const ds = S.docs.datasets?.[id];
    const calc = S.calcs.find((c) => c.id === id);
    if (!ds && !calc) { p.view = null; drawSources(); return; }
    const pick = p.pick && p.pick.source === id ? p.pick : null;
    if (ds) loadForPanel([id]);
    const r = S.results.get(id);
    const failed = r && r.status && r.status !== "ok" && r.status !== "loading";
    let body = "";
    const head = `<div class="dp-head"><button type="button" class="icon-btn dx-back" aria-label="All sources">${icon("back", 16)}</button><span class="title dx-title" role="heading" aria-level="2">${esc(pick?.block || (ds ? sourceName(id) : calc.title) || id)}</span><span class="grow"></span><button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>`;
    const desc = ds?.description || calc?.description || "";
    body += desc ? `<p class="dx-desc">${esc(desc)}</p>` : "";
    body += `<p class="dx-fresh">${esc(ds ? freshness(ds, r) : "Worked out on the page")}${webHref(ds?.link) ? ` · <a href="${esc(webHref(ds.link))}" target="_blank" rel="noopener">Open link</a>` : ""}</p>`;
    if (pick && (pick.kind === "figure" || pick.kind === "cell")) {
      body += pick.untied ? `<p class="dx-off">${DI.warn}<span>The page shows <b>${esc(pick.shown || "")}</b> here. It isn't tied to one value of this source, so it isn't checked.</span></p>` : `<div class="dx-pick"><div class="dx-value">${esc(pick.off ? pick.value ?? "" : pick.shown || pick.value || "")}</div><div class="dx-field">${esc([pick.field === "value" ? "" : pick.field, ...(pick.key || [])].filter(Boolean).join(", ") || "the value")}</div></div>`;
      if (pick.off) body += `<p class="dx-off">${DI.warn}<span>The page shows <b>${esc(pick.shown || "")}</b> here, but the data says <b>${esc(pick.value ?? "")}</b>.</span></p>`;
    }
    if (pick?.mark) body += `<div class="dx-pick">${pick.mark.value ? `<div class="dx-value">${esc(pick.mark.value)}</div>` : ""}<div class="dx-field">${esc(pick.mark.says || pick.mark.field || "")}</div></div>`;
    if (pick && p.trace) body += !CELLS.now() ? `<div class="dx-cells"><h3 class="dx-from">Comes from</h3><p class="dx-muted">Looking up its cells…</p></div>` : CELLS.now().cellsHtml(p.trace, { pick, name: sourceName, result: (x) => S.results.get(x), table, all: p.allFrom, title: pick.block || "" });
    const note = sourceNote(r);
    if (note) body += `<p class="dx-off">${DI.warn}<span>${esc(note)}${r.place?.rest && !A.readOnly ? ' <button type="button" class="link" data-a="rest">Count them too</button>' : ""}</span></p>`;
    const hlRow = pick?.row ?? -1, hlField = pick?.field || null;
    if (calc) {
      // What it is made of and what comes out first; how it is worked out is code, folded for who reads it.
      body += `<h3 class="dx-from">Worked out from</h3>
        <div class="dx-inputs">${calc.inputs.map((i) => `<button type="button" class="dx-chip" data-go="${esc(i)}">${S.docs.datasets?.[i]?.source?.kind === "file" ? DI.file : S.calcs.some((c) => c.id === i) ? DI.fx : DI.live}${esc(sourceName(i))}</button>`).join("") || `<span class="dx-muted">Nothing else on the page</span>`}</div>
        <details class="dx-sec" open><summary>Result</summary>${calc.status === "ok" ? resultHtml(calc.value, hlRow, hlField, calc.title) : `<p class="dx-bad">${esc(calc.message || "Still working it out")}</p>`}</details>
        <details class="dx-sec dx-how"${p.code ? " open" : ""}><summary>Code</summary><div class="dx-code"><button type="button" class="icon-btn dx-copy" aria-label="Copy code" data-tip="Copy">${icon("copy", 14)}</button><pre><code>${esc(calc.code)}</code></pre></div></details>`;
    } else {
      const src = ds.source || {};
      const kind = src.kind;
      if (kind === "file") {
        const rows = r?.rows || [];
        body += `<details class="dx-sec" open><summary>File</summary>
          <div class="dx-filebar">${DI.file}<span class="dx-fname">${esc(src.name || "file")}</span><span class="grow"></span>
            <button type="button" class="icon-btn" data-a="expand" aria-label="${p.expanded ? "Fewer rows" : "All rows"}" data-tip="${p.expanded ? "Fewer rows" : "All rows"}">${DI.expand}</button>
            <button type="button" class="icon-btn" data-a="copy" aria-label="Copy rows" data-tip="Copy rows">${icon("copy", 14)}</button>
            <button type="button" class="icon-btn" data-a="csv" aria-label="Download CSV" data-tip="Download CSV">${icon("download", 14)}</button>
            ${A.readOnly ? "" : `<button type="button" class="icon-btn" data-a="edit" aria-label="Edit file" data-tip="Edit file">${icon("edit", 14)}</button>`}</div>
          ${r ? (r.status === "ok" ? table(r.columns, rows, { name: ds.title || id, max: p.expanded ? 500 : 8, hlRow, hlField, outline: pick && pick.kind !== "figure" && pick.kind !== "cell" }) : `<p class="dx-bad dx-failed">${DI.warn}${esc(plainError(r.message))}</p>`) : `<p class="dx-muted">Loading…</p>`}
          <p class="dx-muted dx-size">${r?.status === "ok" ? `${rows.length} row${rows.length === 1 ? "" : "s"}${r.truncated ? " (more not shown)" : ""}` : ""}<span class="dx-bytes"></span> · ${esc((src.format || "").toUpperCase())}</p></details>`;
      } else {
        body += `<details class="dx-sec" open><summary>${kind === "store" ? "Saved rows" : "Request"}</summary>${requestHtml(id, ds, p)}</details>`;
        body += `<details class="dx-sec" open><summary>Result</summary>
          <div class="dx-filebar"><span class="dx-muted">${r?.status === "ok" ? `${(r.rows || []).length} row${(r.rows || []).length === 1 ? "" : "s"}${r.truncated ? " (more not shown)" : ""}` : failed ? `<span class="dx-bad">Failed</span>` : r?.status === "loading" || !r ? "Loading…" : ""}</span><span class="grow"></span>
            <button type="button" class="icon-btn" data-a="expand" aria-label="${p.expanded ? "Fewer rows" : "All rows"}" data-tip="${p.expanded ? "Fewer rows" : "All rows"}">${DI.expand}</button>
            <button type="button" class="icon-btn" data-a="copy" aria-label="Copy rows" data-tip="Copy rows">${icon("copy", 14)}</button>
            <button type="button" class="icon-btn" data-a="csv" aria-label="Download CSV" data-tip="Download CSV">${icon("download", 14)}</button></div>
          ${r ? (r.status === "ok" ? (r.rows?.length ? table(r.columns, r.rows, { name: ds.title || id, max: p.expanded ? 500 : 8, hlRow, hlField, outline: pick && pick.kind !== "figure" && pick.kind !== "cell" }) : r.value !== undefined ? `<pre class="dx-raw">${esc(String(typeof r.value === "string" ? r.value : JSON.stringify(r.value, null, 2)).slice(0, 4000))}</pre>` : `<p class="dx-muted">No rows</p>`) : r.status === "loading" ? "" : `<p class="dx-bad dx-failed">${DI.warn}${esc(plainError(r.message))}</p>`) : ""}</details>`;
      }
    }
    if (!fillPanel(p, head + `<div class="dp-list dx-view">${body}</div>`)) return;
    p.el.querySelector(".dp-close").addEventListener("click", () => closePanel());
    p.el.querySelector(".dx-how")?.addEventListener("toggle", (e) => { p.code = e.target.open; });
    p.el.querySelector(".dx-back").addEventListener("click", () => { p.view = null; p.pick = null; renderSources(); post(S.frame, { t: "hl", source: null }); });
    p.el.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => { p.view = b.dataset.go; p.pick = null; renderSources(); }));
    p.el.querySelector("[data-a=allfrom]")?.addEventListener("click", () => { p.allFrom = !p.allFrom; renderSources(); });
    p.el.querySelector(".dx-copy")?.addEventListener("click", () => navigator.clipboard?.writeText(calc.code).then(() => toast("Code copied")));
    p.el.querySelectorAll(".dx-filebar [data-a], .dx-req [data-a]").forEach((b) => b.addEventListener("click", () => sourceAction(id, b.dataset.a, b)));
    p.el.querySelector("[data-a=rest]")?.addEventListener("click", (e) => sourceAction(id, "rest", e.currentTarget));
    p.el.querySelector(".dx-req-text")?.addEventListener("keydown", (e) => e.stopPropagation());
    if (ds?.source?.kind === "file" && ds.source.url) blobBytes(ds.source.url).then((b) => { const el = p.el.querySelector(".dx-bytes"); if (el && b) el.textContent = ` · ${bytes(b.length)}`; });
  }
  function resultHtml(v, hlRow, hlField, name) {
    if (Array.isArray(v)) return v.length && typeof v[0] === "object" ? table(null, v, { name, max: 50, hlRow, hlField }) + (v.length > 50 ? `<p class="dx-muted dx-size">The first 50 of ${v.length.toLocaleString("en-US")} rows</p>` : "") : `<pre class="dx-raw">${esc(JSON.stringify(v, null, 2).slice(0, 4000))}</pre>`;
    if (v && typeof v === "object") return table(Object.keys(v), [v], { name, max: 1, hlRow: hlRow === -1 ? -1 : 0, hlField });
    return `<div class="dx-value big">${esc(cellText(v))}</div>`;
  }
  function requestHtml(id, ds, p) {
    const src = ds.source || {};
    if (p.editing) {
      return `<div class="dx-req"><textarea class="dx-req-text" spellcheck="false" aria-label="Source">${esc(JSON.stringify(src, null, 2))}</textarea>
        <div class="dx-req-out" aria-live="polite"></div>
        <div class="dx-req-acts">${ds.earlier?.length ? `<button type="button" class="text-btn" data-a="earlier">${icon("undo", 14)}Earlier requests</button>` : ""}<span class="grow"></span><button type="button" class="btn" data-a="cancel">Cancel</button><button type="button" class="btn" data-a="test">Test</button><button type="button" class="btn primary" data-a="save">Save</button></div></div>`;
    }
    const lines = [];
    if (src.kind === "url") lines.push(`<div class="dx-kv"><span>URL</span><code>${esc(src.url)}</code></div>`, src.format ? `<div class="dx-kv"><span>Format</span><code>${esc(src.format)}</code></div>` : "");
    if (src.kind === "sqlite") lines.push(`<div class="dx-kv"><span>File</span><code>${esc(src.file)}</code></div>`, `<div class="dx-code"><pre><code>${esc(src.query)}</code></pre></div>`);
    if (src.kind === "sheet") lines.push(`<div class="dx-kv"><span>Sheet</span><a href="/a/${enc(src.artifact)}" target="_blank">${esc(sheetName(src.artifact) || "Open the sheet")}</a></div>`, src.sheet && !/^s\d+[a-z0-9]*$/.test(src.sheet) ? `<div class="dx-kv"><span>Tab</span><code>${esc(src.sheet)}</code></div>` : "", src.range ? `<div class="dx-kv"><span>Range</span><span><code>${esc(src.range)}</code>${/Rows added below come along/.test(ds.description || "") ? " with room for more rows" : src.until === "list" ? " and the rows added under it" : ""}</span></div>` : "");
    if (src.kind === "store") lines.push(`<div class="dx-kv"><span>Path</span><code>${esc(src.path)}</code></div>`);
    const names = blanksOf(src);
    if (names.length) {
      lines.push(`<div class="dx-gh sub">Filters</div>`);
      for (const n of names) {
        const v = Object.hasOwn(S.setVals, n) ? S.setVals[n] : own(S.docs.params, n);
        const rule = src.rules?.[n];
        lines.push(`<div class="dx-kv"><span>${esc(n)}</span><code>${esc(JSON.stringify(v ?? null))}</code>${rule ? `<em>${esc(ruleText(rule))}</em>` : `<em class="dx-muted">no rule</em>`}</div>`);
      }
    }
    return `<div class="dx-req">${lines.join("")}${A.readOnly || src.kind === "store" ? "" : `<div class="dx-req-acts"><span class="grow"></span><button type="button" class="btn" data-a="editsrc">${icon("edit", 14)}Edit request</button></div>`}</div>`;
  }
  const ruleText = (r) => (r.enum ? `one of ${r.enum.join(", ")}` : r.pattern ? `matches ${r.pattern}` : r.type === "number" ? `a number${r.minimum != null ? ` from ${r.minimum}` : ""}${r.maximum != null ? ` to ${r.maximum}` : ""}` : r.items ? `a list${r.minItems != null ? ` of at least ${r.minItems}` : ""}${r.maxItems != null ? `, at most ${r.maxItems}` : ""}` : "a rule");
  // A file's bytes, or null when they can't be read now (the next time asks again).
  const blobCache = new Map();
  function blobBytes(url) {
    if (!blobCache.has(url)) blobCache.set(url, fetch(`/a/${enc(A.id)}${url}`).then(async (r) => { await checkFile(r, "not read"); return new Uint8Array(await r.arrayBuffer()); }).catch(() => null).then((b) => { if (!b) blobCache.delete(url); return b; }));
    return blobCache.get(url);
  }
  const csvUrl = (id) => `${base}/source/${enc(id)}?format=csv&params=${enc(JSON.stringify(S.setVals))}`;
  function downloadCsv(id) {
    const a = document.createElement("a");
    a.href = csvUrl(id);
    a.download = "";
    document.body.append(a); a.click(); a.remove();
    const r = S.results.get(id);
    if (r?.truncated) toast(`The file has the ${(r.rows || []).length.toLocaleString("en-US")} rows that came; there are more`, { ms: 6000 });
  }
  async function sourceAction(id, a, btn) {
    const p = S.panel, ds = S.docs.datasets?.[id], r = S.results.get(id);
    if (a === "expand") { p.expanded = !p.expanded; renderSourceView(); return; }
    if (a === "copy") {
      if (!r?.rows) return;
      const cols = r.columns?.length ? r.columns : Object.keys(r.rows[0] || {});
      const tsv = [cols.join("\t"), ...r.rows.map((row) => cols.map((c) => cellText(row[c]).replace(/[\t\n]/g, " ")).join("\t"))].join("\n");
      navigator.clipboard?.writeText(tsv).then(() => toast("Rows copied"));
      return;
    }
    if (a === "csv") { downloadCsv(id); return; }
    if (a === "edit") { editFile(id); return; }
    if (a === "editsrc") { p.editing = true; renderSourceView(); p.el.querySelector(".dx-req-text")?.focus(); return; }
    if (a === "cancel") { p.editing = false; renderSourceView(); return; }
    const ta = p.el.querySelector(".dx-req-text"), out = p.el.querySelector(".dx-req-out");
    let draft;
    if (a === "test" || a === "save") {
      try { draft = JSON.parse(ta.value); } catch (e) { out.innerHTML = `<span class="dx-bad">This can't be read: ${esc(e.message)}. Check the brackets, commas and quotes.</span>`; return; }
    }
    if (a === "test") {
      out.textContent = "Testing…";
      try {
        const t = await req("POST", `${base}/source/${enc(id)}`, { params: S.setVals, source: draft });
        out.innerHTML = t.status === "ok" ? `<span class="dx-ok">Works: ${(t.rows || []).length} row${(t.rows || []).length === 1 ? "" : "s"}, ${(t.columns || []).length} column${(t.columns || []).length === 1 ? "" : "s"}</span>` : `<span class="dx-bad">${esc(t.message || "It didn't load. Try again.")}</span>`;
      } catch (e) { out.innerHTML = `<span class="dx-bad">${esc(e.message)}</span>`; }
      return;
    }
    const store = async (source) => {
      await saveOn({ post: postDash, read: () => req("GET", base), docs: S.docs, build: (docs) => {
        const { updated, ...rest } = docs.datasets[id] || ds;
        void updated;
        return [{ op: "set", path: `datasets/${id}`, data: { ...rest, source } }];
      } });
      p.editing = false;
      S.docs = await req("GET", base);
      if (S.frame) { S.frame.docs = { ...S.frame.docs, datasets: S.docs.datasets }; deliver(S.frame, id, { force: true }); }
    };
    // the rows of a list under the address a source has: read on to its end from now on (lib/sheet-place.mjs)
    if (a === "rest") {
      const n = r.place.rest;
      try { await store({ ...ds.source, until: "list" }); toast(`${n.toLocaleString("en-US")} more row${n === 1 ? " is" : "s are"} counted now`); renderSourceView(); } catch (e) { toast(e.message, { error: true }); }
      return;
    }
    if (a === "save") {
      try {
        await store(draft);
        toast("Saved. The page loads it again.");
        renderSourceView();
      } catch (e) { out.innerHTML = `<span class="dx-bad">${esc(e.message)}</span>`; }
      return;
    }
    if (a === "earlier") {
      openMenu(btn, (ds.earlier || []).map((e) => ({
        label: `${e.at ? day(e.at) : "Earlier"}${e.by ? ` · ${e.by}` : ""}`,
        onSelect: () => { ta.value = JSON.stringify(e.source, null, 2); out.textContent = "The earlier request is in the box. Test it, then Save."; },
      })));
    }
  }

  // Whether a source's request or a file is being edited and isn't saved.
  let openFile = null;
  const boxWords = () => {
    const ta = S.panel?.editing ? S.panel.el.querySelector(".dx-req-text") : null;
    return !!openFile?.() || (!!ta && ta.value !== JSON.stringify(S.docs.datasets?.[S.panel.view]?.source || {}, null, 2));
  };

  // Edit file: a new file uploaded or its text changed, tested, then saved.
  async function editFile(id) {
    const ds = S.docs.datasets?.[id];
    if (!ds) return;
    const src = ds.source || {};
    const opened = S.docs.bases?.[`datasets/${id}`] ?? null;
    const stored = await blobBytes(src.url);
    if (!stored) { toast("The file can't be read right now, so it can't be edited. Try again in a moment.", { error: true }); return; }
    let name = src.name || "data.csv", format = src.format || "csv";
    const d = document.createElement("dialog");
    d.className = "oa-dialog dx-edit";
    d.setAttribute("aria-labelledby", "dx-edit-title");
    d.innerHTML = `<h2 id="dx-edit-title">Edit file</h2><p class="dx-sub">${esc(ds.title || id)}</p>
      <div class="dx-gh sub">File</div>
      <div class="dx-filebar"><button type="button" class="btn dx-upload">${icon("up", 14)}Upload</button><input type="file" hidden accept=".csv,.tsv,.json,.txt,text/csv,application/json,text/plain"><span class="dx-fmeta"></span></div>
      <textarea class="dx-edit-text" spellcheck="false" aria-label="The file's text"></textarea>
      <div class="dx-req-out" aria-live="polite"></div>
      <div class="actions"><button type="button" class="btn" data-a="cancel">Cancel</button><button type="button" class="btn" data-a="test">Test</button><button type="button" class="btn primary" data-a="save" disabled>Save</button></div>`;
    document.body.append(d);
    const ta = d.querySelector("textarea"), out = d.querySelector(".dx-req-out"), save = d.querySelector('[data-a="save"]'), meta = d.querySelector(".dx-fmeta");
    ta.value = decodeText(stored);
    const original = ta.value;    // as the box has it
    const showMeta = () => { meta.textContent = `${name} · ${format.toUpperCase()} · ${bytes(new Blob([ta.value]).size)}`; save.disabled = ta.value === original && name === src.name; };
    showMeta();
    ta.addEventListener("input", showMeta);
    ta.addEventListener("keydown", (e) => e.stopPropagation());
    const input = d.querySelector("input[type=file]");
    d.querySelector(".dx-upload").addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      ta.value = decodeText(await file.arrayBuffer());
      name = file.name;
      const ext = (name.split(".").pop() || "").toLowerCase();
      format = ["csv", "tsv", "json"].includes(ext) ? ext : ext === "txt" ? "text" : format;
      showMeta();
    });
    d.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-a]");
      if (!b) { if (e.target === d) leave(); return; }
      if (b.dataset.a === "cancel") { d.close(); return; }
      if (b.dataset.a === "test") {
        out.textContent = "Testing…";
        try {
          const t = await req("POST", `${base}/source/${enc(id)}`, { params: S.setVals, source: { ...src, name, format }, text: ta.value });
          out.innerHTML = t.status === "ok" ? `<span class="dx-ok">Works: ${(t.rows || []).length} row${(t.rows || []).length === 1 ? "" : "s"}, ${(t.columns || []).length} column${(t.columns || []).length === 1 ? "" : "s"}${t.columns?.length ? ` (${esc(t.columns.slice(0, 6).join(", "))}${t.columns.length > 6 ? ", …" : ""})` : ""}</span>` : `<span class="dx-bad">${esc(t.message || "It didn't load. Try again.")}</span>`;
        } catch (er) { out.innerHTML = `<span class="dx-bad">${esc(er.message)}</span>`; }
      }
      if (b.dataset.a === "save") {
        save.disabled = true;
        try {
          const up = await req("POST", `${base}/upload?name=${enc(name)}`, ta.value, "application/octet-stream");
          const r = await saveFile({ post: postDash, read: () => req("GET", base), ask: confirmDialog, id, title: ds.title, was: src, base: opened, source: { kind: "file", url: up.url, name: up.name, format } });
          if (!r) { out.textContent = "Not saved. Your text is still here."; save.disabled = false; return; }
          d.close();
          toast("File saved. The page shows the new rows.");
          S.docs = await req("GET", base);
          if (S.frame) { S.frame.docs = { ...S.frame.docs, datasets: S.docs.datasets }; deliver(S.frame, id, { force: true }); }
          renderSources();
        } catch (er) { out.innerHTML = `<span class="dx-bad">${esc(er.message)}</span>`; save.disabled = false; }
      }
    });
    d.addEventListener("close", () => { d.remove(); if (openFile === words) openFile = null; });
    const words = () => ta.value !== original;
    // a click beside the box or Escape: what was typed or uploaded isn't dropped without asking
    const leave = async () => { if (!words() || await confirmDialog({ title: "Close without saving?", body: "Your changes to the file will be lost.", confirm: "Close", danger: true })) d.close(); };
    d.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); leave(); } }, true);
    d.addEventListener("cancel", (e) => { if (e.target === d && words()) { e.preventDefault(); leave(); } });
    openFile = words;
    d.showModal();
    ta.focus();
  }

  // ---------- Properties: the look and the style tweaks

  function openProps() { const p = newPanel("props", "Properties"); p.looks = false; renderProps(); }
  const curLook = () => sysLook(S.docs.look) || null;
  // the design systems on this server, read when the list opens
  let systems = null;
  async function loadSystems() {
    try {
      const all = (await api.list()).filter((a) => a.type === "design-system");
      systems = (await Promise.all(all.map(async (a) => { try { const look = await req("GET", `/api/artifacts/${enc(a.id)}/ds/look`); if (a.id !== S.docs.look?.system?.designSystem) SYS_LOOKS.set(a.id, look); return { ...look, system: { name: a.title, designSystem: a.id }, note: "Design system" }; } catch { return null; } }))).filter(Boolean);
    } catch { systems = []; }
    renderProps();
  }
  const lkey = (l) => (l.system.designSystem ? `ds:${l.system.designSystem}` : l.system.name);
  const lookList = () => {
    const out = [{ ...DEFAULT_LOOK, note: "Blue, orange and teal on a soft grey" }, ...(systems || []), ...LOOKS];
    const cur = curLook();
    const custom = cur?.light && !cur.system?.designSystem && !out.some((l) => l.system.name === cur.system?.name) ? cur : S.docs.settings?.customLook;
    if (custom?.light && !out.some((l) => l.system.name === custom.system?.name)) out.splice(1, 0, { ...custom, note: "Your agent's look for this dashboard" });
    return out;
  };
  const swatches = (l, n = 4) => { const r = resolveLook({ ...l, tweaks: curLook()?.tweaks }); const pal = frameTheme() === "dark" ? r.dark : r.light; return `<span class="dx-sw" style="background:${esc(pal.ground)}">${pal.charts.slice(0, n).map((c) => `<i style="background:${esc(c)}"></i>`).join("")}</span>`; };
  const renderProps = () => { if (S.panel?.kind === "props") keepFocus(S.panel.el, drawProps); };
  function drawProps() {
    const p = S.panel;
    const cur = curLook(), t = cur?.tweaks || {};
    const name = cur?.light ? lookName(cur) : "Default look";
    const curKey = cur?.light ? lkey(cur) : DEFAULT_LOOK.system.name;
    const sel = (k, opts, val) => `<select class="dx-select" data-tw="${k}" ${A.readOnly ? "disabled" : ""}>${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(val ?? "") === String(v) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const ap = appearance();
    p.el.innerHTML = `<div class="dp-head"><span class="title" role="heading" aria-level="2">Properties</span><span class="grow"></span><button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dp-list dx-props">
        <div class="dx-gh" role="heading" aria-level="3">Design system</div>
        <button type="button" class="dx-lookrow cur" data-a="looks" aria-expanded="${p.looks}"><span class="dx-ln">${esc(name)}</span>${swatches(cur?.light ? cur : DEFAULT_LOOK)}${icon(p.looks ? "down" : "right", 14)}</button>
        ${p.looks ? `<div class="dx-looks">${lookList().map((l) => `<button type="button" class="dx-lookrow${lkey(l) === curKey ? " on" : ""}" aria-pressed="${lkey(l) === curKey}" data-look="${esc(lkey(l))}" ${A.readOnly ? "disabled" : ""}><span class="dx-ln">${esc(l.system.name)}<small>${esc(l.note || "")}</small></span>${swatches(l, 5)}${lkey(l) === curKey ? icon("check", 14) : ""}</button>`).join("")}</div>` : ""}
        <div class="dx-gh" role="heading" aria-level="3">Appearance</div>
        <div class="dx-seg" role="radiogroup" aria-label="Appearance">${[["app", "Match app"], ["light", "Light"], ["dark", "Dark"]].map(([v, l]) => `<button type="button" role="radio" tabindex="${ap === v ? 0 : -1}" aria-checked="${ap === v}" data-ap="${v}">${l}</button>`).join("")}</div>
        <div class="dx-gh" role="heading" aria-level="3">Style</div>
        <label class="dx-row"><span>Chart colours</span>${sel("chartColors", Object.keys(CHART_PALETTES).map((k) => [k === "Default" ? "" : k, k]), typeof t.chartColors === "string" ? t.chartColors : "")}</label>
        <label class="dx-row"><span>Page colour</span>${sel("pageColor", Object.keys(PAGE_COLORS).map((k) => [k === "Default" ? "" : k, k]), t.pageColor || "")}</label>
        <label class="dx-row"><span>Font</span>${sel("font", [["", "Default"], ...Object.keys(FONTS).filter((f) => f !== "Public Sans").map((k) => [k, k])], t.font || "")}</label>
        <label class="dx-row"><span>Corners</span><input class="dx-num" type="number" min="0" max="32" step="1" data-tw="corners" value="${esc(t.corners ?? ownCorners(cur))}" ${A.readOnly ? "disabled" : ""}></label>
        <label class="dx-row"><span>Text size</span>${sel("textSize", [["", "Default 14"], ...TEXT_SIZES.filter((s) => s !== 14).map((s) => [String(s), String(s)])], t.textSize ?? "")}</label>
        ${Object.keys(t).length && !A.readOnly ? `<button type="button" class="text-btn dx-reset" data-a="reset">${icon("undo", 14)}Reset style</button>` : ""}
        <div class="dx-gh" role="heading" aria-level="3">Format</div>
        <p class="dx-note">Pick a format and your agent writes a draft in it, once you tell it to. The page stays as it is until you press Save.</p>
        <div class="dx-formats">${Object.entries(FORMATS).map(([k, l]) => `<button type="button" class="dx-format${S.draft?.kind === k ? " on" : ""}" aria-pressed="${S.draft?.kind === k}" data-format="${k}" ${A.readOnly ? "disabled" : ""}>${FI[k]}<span>${esc(l)}</span></button>`).join("")}</div>
      </div>`;
    p.el.querySelector(".dp-close").addEventListener("click", () => closePanel());
    p.el.querySelector('[data-a="looks"]').addEventListener("click", () => { p.looks = !p.looks; if (p.looks && !systems) loadSystems(); renderProps(); });
    p.el.querySelectorAll("[data-look]").forEach((b) => b.addEventListener("click", () => pickLook(b.dataset.look)));
    p.el.querySelectorAll("[data-ap]").forEach((b) => b.addEventListener("click", () => { try { if (b.dataset.ap === "app") localStorage.removeItem(APPEAR_KEY); else localStorage.setItem(APPEAR_KEY, b.dataset.ap); } catch {} sendLook(); renderProps(); }));
    p.el.querySelectorAll("[data-tw]").forEach((el) => el.addEventListener("change", () => setTweak(el.dataset.tw, el.value)));
    p.el.querySelector(".dx-num")?.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") e.target.blur(); });
    p.el.querySelector('[data-a="reset"]')?.addEventListener("click", () => saveLook((look) => ({ ...look, tweaks: undefined })));
    p.el.querySelectorAll("[data-format]").forEach((b) => b.addEventListener("click", () => pickFormat(b.dataset.format)));
  }

  // ---------- formats and drafts: a format picked in Properties (or a remix of an earlier version) is a draft the
  // agent writes beside the page; the person sees it in place of the page and saves it or discards it.

  const DRAFT_KEY = `oa-dash-draft-${A.id}`;
  const draftBar = document.createElement("div");
  draftBar.className = "dx-version dx-draftbar";
  draftBar.hidden = true;
  stage.append(draftBar);
  S.draft = null;
  S.draftFrame = null;
  try { const v = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"); if (v?.id && S.docs.drafts?.[v.id]) S.draft = { id: v.id, kind: S.docs.drafts[v.id].head?.kind || v.kind }; } catch {}
  // One begun in another browser, or on the phone, is there too: the newest of the person's own.
  if (!S.draft && !bare && !S.embed && !A.readOnly) {
    const own = Object.entries(S.docs.drafts || {}).filter(([, d]) => d.head?.by?.kind === "person").sort((a, b) => String(b[1].head.at).localeCompare(String(a[1].head.at)))[0];
    if (own) S.draft = { id: own[0], kind: own[1].head.kind };
  }
  // The request for a draft that is gone goes with it, as long as nobody has answered it: the page wrote it.
  async function withdraw(ids) {
    if (!ids.length || !threads) return;
    await Promise.resolve(threads.load()).catch(() => {});       // an answer that came a moment ago counts
    for (const t of threads.chats()) {
      const did = /\(request: remix,[^()]*draft: drafts\/([\w-]+)/.exec(t.messages?.[0]?.text || "")?.[1];
      if (did && ids.includes(did) && t.messages.length === 1 && !t.resolved) await threads.removeThread(t.id).catch(() => {});
    }
  }
  const keepDraft = () => { try { if (S.draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(S.draft)); else localStorage.removeItem(DRAFT_KEY); } catch {} };
  const draftDocs = (d) => ({ ...S.docs, files: d.files, datasets: { ...(S.docs.datasets || {}), ...(d.datasets || {}) }, params: d.params || S.docs.params });

  async function pickFormat(kind, { from = null, when = null } = {}) {
    if (A.readOnly || !FORMATS[kind]) return;
    const were = Object.keys(S.docs.drafts || {});
    let out;
    try { out = await startDraft({ post: postDash, ask: confirmDialog, kind, from, formats: FORMATS }); } catch (e) { toast(e.message, { error: true }); return; }
    if (out.kept) { openDraft(out.kept); return; }
    const r = out.started;
    S.draft = { id: r.id, kind };
    keepDraft();
    S.docs = await req("GET", base);
    if (S.versionFrame) closeVersion();
    if (S.panel?.kind === "props") renderProps();
    showDraft();
    await withdraw(were.filter((k) => !S.docs.drafts?.[k]));
    const name = FORMATS[kind];
    // (what is in the brackets is for the agent, and list_comments tells it how a draft is written: mcp/tools.mjs)
    const text = `Remix this dashboard as a ${name} (request: remix, format: ${kind}, draft: drafts/${r.id}${from ? `, from: versions/${from}` : ""})${from ? `, starting from the version of ${when || from}` : ""}. Nothing changes until I press Save.`;
    try { await threads?.create({ kind: "chat", text }); ctx.chat?.()?.open(""); } catch (e) { toast(e.message, { error: true }); }
    toast(`Draft started. Tell your agent, and it writes the ${name}`);
  }
  async function openDraft({ id, kind }) {
    S.draft = { id, kind };
    keepDraft();
    S.docs = await req("GET", base);
    if (S.versionFrame) closeVersion();
    if (S.panel?.kind === "props") renderProps();
    showDraft();
  }
  const draftSig = (d) => JSON.stringify([d?.files, d?.datasets, d?.params]);
  function showDraft() {
    if (!S.draft) return;
    const d = S.docs.drafts?.[S.draft.id];
    if (!d) { closeDraft(); toast("The draft was saved or discarded"); return; }
    if (S.tool === "pencil") setTool("select");
    const page = d.files?.["index.html"];
    const sig = draftSig(d);
    // another draft's page isn't this one's, even while this one has none yet
    if (S.draftFrame && S.draftFrame.draft !== S.draft.id) {
      dropFrame(S.draftFrame);
      S.draftFrame = null;
      if (!S.versionFrame) document.body.classList.remove("dx-viewing");
    }
    if (page && (!S.draftFrame || S.draftFrame.sig !== sig)) {
      const vals = S.draftFrame?.vals;
      if (S.draftFrame) dropFrame(S.draftFrame);
      S.draftFrame = makeFrame(draftDocs(d), { version: `draft:${S.draft.id}`, draft: S.draft.id, ...(vals ? { vals } : {}) });
      S.draftFrame.sig = sig;
      checking(S.docs.seq || 0);
    }
    if (S.draftFrame) document.body.classList.add("dx-viewing");
    const name = FORMATS[d.head?.kind] || "Dashboard";
    draftBar.hidden = false;
    showOld();
    draftBar.innerHTML = `<span><b>Draft: ${esc(name)}</b>${page ? "" : " · waiting for your agent"}</span><span class="grow"></span>${A.readOnly ? "" : `<button type="button" class="btn dx-discard">Discard</button><button type="button" class="btn primary dx-save" ${page ? "" : "disabled"}>Save</button>`}`;
    draftBar.querySelector(".dx-save")?.addEventListener("click", saveDraft);
    draftBar.querySelector(".dx-discard")?.addEventListener("click", discardDraft);
  }
  function closeDraft() {
    if (S.draftFrame) { dropFrame(S.draftFrame); S.draftFrame = null; }
    S.draft = null;
    keepDraft();
    draftBar.hidden = true;
    showOld();
    if (!S.versionFrame) document.body.classList.remove("dx-viewing");
    if (S.panel?.kind === "props") renderProps();
    if (S.frame) { checking(S.frame.seq); post(S.frame, { t: "report" }); }
  }
  async function saveDraft() {
    if (!S.draft) return;
    try {
      const r = await saveAsking({ post: postDash, ask: confirmDialog, id: S.draft.id, datasets: S.docs.datasets });
      if (r.cancelled) return;
    } catch (e) { toast(e.message, { error: true }); return; }
    closeDraft();
    toast("Saved. The draft is the page now, and Version history keeps the page before.");
    catchUp();
  }
  async function discardDraft() {
    if (!S.draft) return;
    const d = S.draft;
    let r = null;
    try { r = await postDash(`drafts/${enc(d.id)}/discard`, {}); } catch (e) { if (e.status !== 404) { toast(e.message, { error: true }); return; } }
    closeDraft();
    if (!r?.kept) await withdraw([d.id]);
    const undo = async () => { try { await openDraft(await postDash(`drafts/${enc(d.id)}/restore`, {})); } catch (e) { toast(e.message, { error: true }); } };
    toast("Draft discarded", r?.kept ? { ms: 8000, action: { label: "Undo", onClick: undo } } : {});
  }
  function remixMenu(anchor, v) {
    openMenu(anchor, [{ head: "Remix as a new draft" }, ...Object.entries(FORMATS).map(([k, l]) => ({ label: l, iconHtml: FI[k], onSelect: () => pickFormat(k, { from: v.id, when: day(v.at) }) }))]);
  }
  // ---------- made from a sheet when total rows still counted (lib/dash.mjs oldOf): it says so, and makes the numbers
  // again when asked, never by itself

  const oldBar = document.createElement("div");
  oldBar.className = "dx-version dx-oldbar";
  oldBar.hidden = true;
  stage.append(oldBar);
  function showOld() {
    showStart();
    const old = S.docs.old;
    const on = !!old && !bare && !S.embed && !S.oldLater && !S.versionFrame && !S.draft;
    const key = on ? JSON.stringify(old) : "";
    if (oldBar.dataset.key === key) return;
    oldBar.dataset.key = key;
    oldBar.hidden = !on;
    if (!on) { oldBar.innerHTML = ""; return; }
    const can = !A.readOnly && !old.gone;
    const more = old.gone ? " The sheet is gone, so they can’t be made again." : can && old.edited && !old.recount ? " Changes made to this page since go too; Version history keeps them." : "";
    const from = old.title ? `“${esc(old.title)}”` : "a sheet";
    // made before 22 Dec 2026: only how it counts is made again, the page stays as it is
    oldBar.innerHTML = (old.recount
      ? `<span role="status"><b>The totals here are off:</b> this page counts ${from} the way OpenRender did when it was made. Counting again keeps the page as it is.</span><span class="grow"></span>`
      : `<span role="status"><b>The totals here may be too high.</b> An older OpenRender made this page from ${from} and could count its total rows twice.${more}</span><span class="grow"></span>`)
      + `<button type="button" class="btn dx-later">Not now</button>${can ? `<button type="button" class="btn primary dx-again">${old.recount ? "Count again" : "Make the numbers again"}</button>` : ""}`;
    oldBar.querySelector(".dx-later").addEventListener("click", () => { S.oldLater = true; showOld(); });
    oldBar.querySelector(".dx-again")?.addEventListener("click", (e) => { e.currentTarget.disabled = true; remake().finally(() => { const b = oldBar.querySelector(".dx-again"); if (b) b.disabled = false; }); });
  }
  // ---------- nothing drawn yet: it says how a dashboard starts from a file or a sheet (dash-start.js)
  const START = later("./dash-start.js", { rare: true });
  const blank = () => { const f = S.docs.files || {}; return Object.keys(f).join() === "index.html" && /<p id="lede" data-dash-hint>/.test(String(f["index.html"]?.text ?? f["index.html"])); };
  let startOf = null;
  const starter = () => (startOf ||= START().then((m) => { const x = m.dashStart({ id: A.id, now: () => S.docs, post: postDash, catchUp }); stage.append(x.el); return x; }, (e) => { startOf = null; throw e; }));
  const canStart = () => blank() && !A.readOnly && !bare && !S.embed && !S.versionFrame && !S.draft && !Object.keys(S.docs.params || {}).length;
  async function showStart() {
    if (!startOf && !canStart()) return;
    const x = await starter().catch(() => null);
    if (x && !(x.el.hidden = !canStart())) x.show();
  }
  async function remake() {
    const from = S.docs.old?.title;
    if (S.tool === "pencil") setTool("select");
    await pencilQ;
    if (S.unsaved) { toast("Your last words on the page aren’t saved yet. Try again in a moment.", { error: true }); return; }
    let r;
    try { r = await postDash("remake", {}); } catch (e) { toast(e.message, { error: true }); catchUp(); return; }
    await catchUp();
    const undo = async () => { try { await postDash(`versions/${enc(r.before)}/restore`, {}); await catchUp(); toast("The page is as it was"); } catch (e) { toast(e.message, { error: true }); } };
    toast(`Numbers made again${from ? ` from “${from}”` : ""}. Version history has the page before.`, { ms: 12000, ...(r.before ? { action: { label: "Undo", onClick: undo } } : {}) });
  }
  // change(look) -> look: the one thing the person changed. It shows at once, and is made again on whatever look the
  // dashboard has by the time it is saved.
  let lookQ = Promise.resolve(), looksWaiting = 0, lookThere = null;   // lookThere: the look the server has, while changes are on their way
  function saveLook(change) {
    const build = (docs) => {
      const cur = docs.look;
      const clean = JSON.parse(JSON.stringify(change(sysLook(cur) || {})));
      if (clean.tweaks && !Object.keys(clean.tweaks).length) delete clean.tweaks;
      const writes = [Object.keys(clean).length ? { op: "set", path: "dash/look", data: clean } : { op: "delete", path: "dash/look" }];
      if (cur?.light && !cur.system?.designSystem && !LOOKS.some((l) => l.system.name === cur.system?.name) && clean.system?.name !== cur.system?.name) writes.push({ op: "set", path: "dash/settings", data: { ...(docs.settings || {}), customLook: { system: cur.system, light: cur.light, dark: cur.dark } } });
      return writes;
    };
    const show = (look) => { S.docs.look = look || null; sendLook(); renderProps(); };
    const before = { ...S.docs }, first = !looksWaiting++;
    if (first) lookThere = S.docs.look;
    show(build(before)[0].data);
    const read = () => req("GET", base);
    lookQ = lookQ.then(async () => {
      try {
        // one after another: the second stands on what the first made
        const { r, docs } = await saveOn({ post: postDash, read, docs: first ? before : await read(), build });
        const made = build(docs);
        lookThere = made[0].data || null;
        if (--looksWaiting) return;
        S.docs.bases = { ...S.docs.bases, ...r.bases };
        if (made[1]) S.docs.settings = made[1].data;
        show(made[0].data);
      } catch (e) {
        // the look the server has, also when it changed meanwhile
        const there = await read().catch(() => null);
        if (there) { lookThere = there.look; if (looksWaiting === 1) S.docs.bases = { ...S.docs.bases, "dash/look": there.bases?.["dash/look"] }; }
        if (!--looksWaiting) show(lookThere);
        toast(e.message, { error: true });
      }
    });
    return lookQ;
  }
  function pickLook(nm) {
    const l = lookList().find((x) => lkey(x) === nm);
    if (l) saveLook(({ tweaks }) => lookOf(l, tweaks));
  }
  function lookOf(l, tweaks) {
    if (l.system.name === DEFAULT_LOOK.system.name) return tweaks ? { system: { name: "Default look" }, tweaks } : {};
    const on = S.docs.look?.system, look = on?.designSystem === l.system.designSystem ? on.look : LOOK_NOW;
    if (l.system.designSystem) return { system: { name: l.system.name, designSystem: l.system.designSystem, ...(look ? { look } : {}) }, light: l.light, dark: l.dark, ...(l.fonts ? { fonts: l.fonts } : {}), ...(l.corners != null ? { corners: l.corners } : {}), ...(l.fontFaces ? { fontFaces: l.fontFaces } : {}), ...(tweaks ? { tweaks } : {}) };
    return { system: { name: l.system.name }, light: l.light, dark: l.dark, ...(tweaks ? { tweaks } : {}) };
  }
  // a look's corners without a tweak: the design system's, else 8
  const ownCorners = (look) => resolveLook({ ...look, tweaks: undefined }).corners;
  function setTweak(k, v) {
    saveLook((look) => {
      const t = { ...(look.tweaks || {}) };
      if (v === "" || v == null) delete t[k];
      else t[k] = k === "corners" || k === "textSize" ? Number(v) : v;
      if (k === "corners" && Number(v) === ownCorners(look)) delete t[k];
      return { ...look, tweaks: t };
    });
  }
  function sendLook() {
    const css = lookCss(drawLook(S.docs.look)), theme = frameTheme();
    for (const f of frames) post(f, { t: "look", css: f.version && !f.draft ? lookCss(drawLook(f.docs.look)) : css, theme });
  }

  // ---------- the comments panel

  function openComments() { const p = newPanel("comments", "Comments"); p.filter = "open"; renderComments(); }
  const renderComments = () => { if (S.panel?.kind === "comments") keepFocus(S.panel.el, drawComments); };
  function drawComments() {
    const p = S.panel;
    const list = dashThreads().filter((t) => (p.filter === "resolved" ? t.resolved : p.filter === "all" ? true : !t.resolved));
    p.el.innerHTML = `<div class="dp-head"><span class="title" role="heading" aria-level="2">${icon("comment", 16)}Comments</span><span class="grow"></span><button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dp-tabs" role="tablist" aria-label="Which comments">${["open", "resolved", "all"].map((f) => `<button type="button" role="tab" tabindex="${p.filter === f ? 0 : -1}" data-f="${f}" aria-selected="${p.filter === f}">${f[0].toUpperCase() + f.slice(1)}</button>`).join("")}</div>
      <div class="dp-list">${list.length ? "" : `<p class="dp-empty">${p.filter === "resolved" ? "No resolved comments." : touchOnly() ? "No comments yet. Tap a figure, a chart or any part of the page, then the comment button in the small bar." : "No comments yet. Click a figure, a chart or any part of the page, or go there with Tab and press Return, then the comment button in the small bar."}</p>`}</div>`;
    const box = p.el.querySelector(".dp-list");
    for (const t of list) {
      const it = document.createElement("button");
      it.type = "button";
      it.className = "dp-item" + (t.resolved ? " resolved" : "");
      it.dataset.id = t.id;
      const m = t.messages[0];
      it.innerHTML = `<div class="dp-where">${esc(quoteOf(t.anchor))}</div><div class="mc-head">${who(m?.author, m?.at, m?.waiting)}</div><div class="mc-text">${esc((m?.text || "").slice(0, 200))}</div>${t.messages.length > 1 ? `<div class="dp-n">${t.messages.length - 1} repl${t.messages.length === 2 ? "y" : "ies"}</div>` : ""}`;
      it.addEventListener("click", () => { if (innerWidth <= 640) closePanel(); openThread(t.id); });      // a phone's list covers the page
      box.append(it);
    }
    p.el.querySelector(".dp-close").addEventListener("click", () => closePanel());
    p.el.querySelectorAll("[data-f]").forEach((b) => b.addEventListener("click", () => { p.filter = b.dataset.f; renderComments(); }));
  }

  // ---------- version history: an older page, read-only, on today's data

  async function openHistory() { const p = newPanel("history", "Version history"); p.versions = []; p.open = null; await loadHistory(); }
  async function loadHistory() {
    const p = S.panel;
    if (!p || p.kind !== "history") return;
    p.missed = false;
    try { p.versions = await req("GET", `${base}/versions`); } catch (e) { p.missed = true; toast(e.message, { error: true }); }
    if (S.panel === p) keepFocus(p.el, drawHistory);
  }
  function drawHistory() {
    const p = S.panel, box = document.createElement("div");
    p.el.innerHTML = `<div class="dp-head"><span class="title" role="heading" aria-level="2">Version history</span><span class="grow"></span><button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>${nameNow(p.versions, A.readOnly)}`;
    p.el.querySelector(".ver-name-btn")?.addEventListener("click", async () => { if (await askName(A.id, p.versions[0]) && S.panel === p) drawHistory(); });
    box.className = "dp-list";
    p.el.append(box);
    if (!p.versions.length) box.innerHTML = noVersions(p.missed, "<strong>No versions yet</strong><br>Versions are saved automatically as the dashboard is edited.");
    for (const v of p.versions) {
      const it = document.createElement("button");
      it.type = "button";
      it.className = "dp-item ver" + (p.open === v.id || (!p.open && v.current) ? " on" : "");
      it.dataset.ver = v.id;
      if (it.classList.contains("on")) it.setAttribute("aria-current", "true");
      it.innerHTML = `${nameLine(v)}<div class="ver-when">${esc(day(v.at))}${v.current ? '<span class="cur">Current</span>' : ""}</div>
        <div class="mc-head"><span class="avatar" style="background:${avatarColor(v.author)}">${face(v.author)}</span><span class="name">${esc((v.authors?.length ? v.authors : v.author ? [v.author] : []).map(shown).map((a) => (a.name || "") + (a.kind === "agent" ? " (agent)" : "")).join(", "))}</span></div>
        ${v.restoredFrom ? `<div class="dp-n">Restored an earlier version</div>` : v.remade ? `<div class="dp-n">Made the numbers again from the sheet</div>` : v.undoOf ? `<div class="dp-n">${v.undid ? `Undid ${esc(v.undid)}'s change` : `Put back ${esc(v.putBack)}'s change`}</div>` : ""}`;
      it.addEventListener("click", async () => {
        if (v.current) { p.open = null; closeVersion(); loadHistory(); return; }
        try { const data = await req("GET", `${base}/versions/${enc(v.id)}`); p.open = v.id; showVersion(v, data); loadHistory(); } catch (e) { toast(e.message, { error: true }); }
      });
      box.append(it);
    }
    p.el.querySelector(".dp-close").addEventListener("click", () => closePanel());
  }
  function showVersion(v, data) {
    if (S.versionFrame) dropFrame(S.versionFrame);
    if (S.draftFrame) S.draftFrame.el.hidden = true;
    draftBar.hidden = true;
    closeCard();
    if (S.tool === "pencil") setTool("select");
    const docs = { meta: data.docs.meta, params: data.docs.params, look: data.docs.look, settings: data.docs.settings, datasets: data.docs.datasets || {}, files: data.docs.files || {} };
    for (const [k, e] of S.cache) if (k.startsWith(`${v.id}|`)) e.old = true;    // on today's data
    S.versionFrame = makeFrame(docs, { version: v.id });
    document.body.classList.add("dx-viewing");
    showOld();
    const bar = stage.querySelector(".dx-version");
    bar.hidden = false;
    bar.innerHTML = `<span>Viewing ${v.name ? esc(verLabel(v, day)) : `the version of ${esc(day(v.at))}`} by ${esc((v.authors || [v.author]).map((a) => a?.name || "someone").join(", "))}, on today's data</span><span class="grow"></span>${nameButton(v, A.readOnly)}<button type="button" class="btn dx-back-cur">Back to current</button>${A.readOnly ? "" : `<button type="button" class="btn dx-remix" aria-haspopup="menu">Remix</button><button type="button" class="btn primary dx-restore">Restore this version</button>`}`;
    bar.querySelector(".dx-remix")?.addEventListener("click", (e) => remixMenu(e.currentTarget, v));
    bar.querySelector(".ver-name-it")?.addEventListener("click", async () => { if (await askName(A.id, v)) { showVersion(v, data); loadHistory(); } });
    bar.querySelector(".dx-back-cur").addEventListener("click", () => { closeVersion(); if (S.panel?.kind === "history") { S.panel.open = null; loadHistory(); } });
    bar.querySelector(".dx-restore")?.addEventListener("click", async () => {
      try { await req("POST", `${base}/versions/${enc(v.id)}/restore`, {}); closeVersion(); catchUp(); toast("Restored. The page before is kept as a version too."); if (S.panel?.kind === "history") { S.panel.open = null; loadHistory(); } } catch (e) {
        if (e.status) { toast(e.message, { error: true }); return; }
        toast("OpenRender didn't answer, so this may or may not be restored. Version history says which.", { error: true, ms: 8000 });
        closeVersion(); catchUp(); if (S.panel?.kind === "history") { S.panel.open = null; loadHistory(); }
      }
    });
  }
  function closeVersion() {
    if (!S.versionFrame) return;
    dropFrame(S.versionFrame);
    S.versionFrame = null;
    document.body.classList.remove("dx-viewing");
    stage.querySelector(".dx-version").hidden = true;
    showOld();
    if (behind()) redraw();
    if (S.draft) { if (S.draftFrame) S.draftFrame.el.hidden = false; showDraft(); }
  }

  // ---------- print, download, CSV

  // What a page of paper has room for inside Chrome's own margins, in CSS pixels (each page starts h further on).
  const PAPER = { letter: { w: 740, h: 982 }, a4: { w: 718, h: 1049 } };

  function print() {
    if (!S.frame?.ready) { toast("The page is still loading. Try again in a moment."); return; }
    S.printing = true;
    document.body.classList.add("dx-printing");
    closeCard();
    // The frame is as wide as the paper before it lays itself out: measured on a wide screen, its end was missing on paper.
    const p = PAPER[/[-_](US|CA|MX|CO|CL|VE|PH)\b/i.test(navigator.language) ? "letter" : "a4"], f = S.frame;
    document.body.style.setProperty("--dx-paper", `${p.w}px`);
    S.titled = document.title;
    document.title = A.title;
    setTimeout(() => { if (S.printing && f === S.frame) post(f, { t: "print", tall: p.h }); }, 150);
  }
  function doPrint(f, height) {
    if (!S.printing || f !== S.frame) return;
    f.el.style.height = `${Math.max(200, height)}px`;
    if (bare) { S.laidOut?.(); return; }      // the server's own browser prints it (lib/page-file.mjs)
    setTimeout(() => { try { window.print(); } catch {} if (!("onafterprint" in window)) afterPrint(); }, 80);
  }
  function afterPrint() {
    if (!S.printing) return;
    S.printing = false;
    if (S.titled) document.title = S.titled;
    document.body.classList.remove("dx-printing");
    if (S.frame) { S.frame.el.style.height = ""; post(S.frame, { t: "afterprint" }); }
  }
  addEventListener("afterprint", afterPrint);

  // The page in one file that works without this server, with each source's rows in it.
  // left: gets a line for each source whose rows were cut.
  async function pageHtml(f, left = []) {
    const results = {}, sent = docsToSend(S.docs, f.wanted);
    await Promise.all(Object.keys(sent.datasets).map(async (id) => {
      const e = S.cache.get(keyFor(f, id));
      results[id] = e ? await e.p : await fetchSource(f, id);
    }));
    left.push(...cutSources(results));
    const look = await withFonts(sysLook(S.docs.look), readFont);
    return buildSrcdoc(sent, { d3, runtime, formats, theme: frameTheme(), params: S.setVals, results, look }).html;
  }
  const cutSources = (results) => Object.entries(results).filter(([, r]) => r?.truncated).map(([id, r]) => cutRows(id, (r.rows || []).length));
  async function downloadHtml() {
    const f = S.frame;
    if (!f) return;
    const busy = toast("Exporting…", { ms: 30000 });
    try {
      const html = await pageHtml(f);
      const blob = new Blob([html], { type: "text/html" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${(A.title || "dashboard").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 80)}.html`;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      busy.remove();
    } catch (e) { busy.remove(); toast(e.message, { error: true }); }
  }

  // The page as it shows now (its filters as they are set), or one part of it, as a PNG its own frame draws
  // (dash-runtime.js picture): the same here and on the hosted site.
  const pictures = new Map();
  let pictureN = 0;
  async function pictureOf(part = null) {
    const f = S.frame;
    if (!f?.ready) throw new Error("the page is still loading");
    const { fontFaces } = (await withFonts(sysLook(S.docs.look), readFont)) || {}, n = ++pictureN;
    const got = new Promise((ok) => { pictures.set(n, ok); setTimeout(() => { if (pictures.delete(n)) ok({ error: "it took too long" }); }, 30000); });
    post(f, { t: "picture", n, part, fonts: fontFaces || "" });
    const r = await got;
    if (!(r.png instanceof Blob)) throw new Error(/insecure|tainted|SecurityError/i.test(r.error) ? "this browser doesn't let a page be read as a picture. Chrome and Firefox do" : r.error || "the page gave no picture");
    return r.png;
  }
  async function savePicture(part = null, name = null) {
    const busy = toast("Taking the picture…", { ms: 40000 });
    try { const file = `${(name || A.title || "dashboard").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 80)}.png`; saveBlob(await pictureOf(part), file); busy.remove(); toast(`Exported ${file}`); }
    catch (e) { busy.remove(); toast(`Couldn't make the picture: ${e.message}`, { error: true }); }
  }
  async function copyPicture(part) {
    if (!navigator.clipboard || !window.isSecureContext) { toast("This address isn't https, so the browser keeps the clipboard shut. Download the picture instead.", { ms: 12000, action: { label: "Download", onClick: () => savePicture(part) } }); return; }
    const busy = toast("Taking the picture…", { ms: 40000 }), png = pictureOf(part);
    // (the clipboard is asked now, while the click counts; the picture follows)
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]); busy.remove(); toast("Copied as a picture"); }
    catch { busy.remove(); png.then(() => toast("This browser didn't let the picture onto the clipboard. Download it instead.", { error: true, ms: 12000, action: { label: "Download", onClick: () => savePicture(part) } }), (e) => toast(`Couldn't make the picture: ${e.message}`, { error: true })); }
  }

  // For an agent's export the server opens the bare page and asks it for the file a person would get (lib/page-file.mjs).
  if (bare) window.openRenderFile = async (as, part = null) => {
    for (const end = Date.now() + 25000; !(S.frame?.ready && ["passed", "failed"].includes(S.report?.check?.state)) && Date.now() < end;) await new Promise((r) => setTimeout(r, 80));
    if (!S.frame?.ready) return { error: "the page didn't load in 25 seconds" };
    if (as === "png") { const u = await dataUrl(await pictureOf(part)); return { data: u.slice(u.indexOf(",") + 1), left: [] }; }
    if (as === "html") { const left = []; return { text: await pageHtml(S.frame, left), left }; }
    const laid = new Promise((r) => { S.laidOut = () => r(true); setTimeout(() => r(false), 8000); });
    print();
    return (await laid) ? { print: true, left: cutSources(Object.fromEntries(S.results)) } : { error: "the page didn't lay itself out for print" };
  };
  function exportItems() {
    const ids = Object.keys(S.docs.datasets || {});
    return [
      { label: "Print or save as PDF", iconHtml: DI.print, hint: K("⌘P"), onSelect: () => print() },
      { label: "Picture (PNG)", icon: "image", desc: "The whole page, as it shows now", onSelect: () => savePicture() },
      { label: "Download the page as HTML", icon: "download", onSelect: () => downloadHtml() },
      { label: "A source as CSV", icon: "table", disabled: !ids.length, items: ids.map((id) => ({ label: S.docs.datasets[id].title || id, onSelect: () => downloadCsv(id) })) },
    ];
  }
  addEventListener("keydown", (e) => {
    if (pressed("data", e).has("print") && !bare) { e.preventDefault(); print(); }
    // ⌘S: what is made here is saved as it is made; not Chrome's "Save page as", a copy of the app's page
    else if (pressed("data", e).has("save") && !bare && !e.defaultPrevented) { e.preventDefault(); saveKey(); }
  });

  // ---------- the title menu, as for docs: what Claude's has, but no desktop app, browser shortcut or Move to

  function moreMenu(anchor, Hh) {
    openMenu(anchor, [
      { head: `Edited ${ago(A.updatedAt) === "now" ? "just now" : ago(A.updatedAt)}` },
      { label: "Version history", icon: "history", onSelect: () => openHistory() },
      ...(Hh.agentChanges ? [{ label: "What agents changed", icon: "sparkle", onSelect: () => Hh.agentChanges() }] : []),
      "-",
      { label: "Export", icon: "download", items: exportItems() },
      Hh.handoffItem(A),
      "-",
      ...(A.readOnly ? [] : [{ label: "Edit", icon: "undo", items: [
        { label: "Undo", hint: K("⌘Z"), disabled: !S.undo.length, onSelect: () => undoPencil() },
        { label: "Redo", hint: K("⇧⌘Z"), disabled: !S.redo.length, onSelect: () => redoPencil() },
      ] }]),
      { label: A.pinned ? "Unpin" : "Pin", icon: A.pinned ? "unpin" : "pin", onSelect: () => Hh.togglePin() },
      ...(A.readOnly ? [] : [{ label: "Rename", icon: "edit", onSelect: () => document.querySelector("#title-btn")?.click() }]), ...(A.iconItem?.() || []),
      { label: "Duplicate", icon: "copy", onSelect: () => Hh.duplicate() },
      ...(Hh.turnItems?.({ info: Hh.info, before: pencilSaved, params: () => S.setVals }) || []).map((x) => (x.label !== "Turn into" || A.readOnly ? x
        // (the same page in another form is where people look for it too; Properties has it under Format)
        : { ...x, items: [...x.items, "-", { head: "Another page, by your agent" }, ...Object.entries(FORMATS).filter(([k]) => k !== "dashboard").reverse().map(([k, l]) => ({ label: l, iconHtml: FI[k], onSelect: () => pickFormat(k) }))] })),
      { label: toolbarHidden() ? "Show bottom toolbar" : "Hide bottom toolbar", icon: "eyeOff", hint: K("⌥⌘."), onSelect: () => toggleToolbar() },
      ...(Hh.fullItem ? [Hh.fullItem] : []),
      { label: "Refresh", icon: "refresh", items: refreshItems() },
      { label: "Reload the page", icon: "refresh", onSelect: () => refresh().then(() => toast("Reloaded")) },
      { label: "Details", icon: "layers", items: Hh.detailsItems(A, { pins: { hidden: () => !!S.pinsHidden, set: (on) => { S.pinsHidden = on; sendPins(); } }, toolbar: true, extra: [
        { label: "Copy link", icon: "link", onSelect: () => navigator.clipboard?.writeText(`${location.origin}/a/${enc(A.id)}`).then(() => toast("Link copied")) },
        { label: "Open chat", icon: "chat", onSelect: () => ctx.chat?.()?.open("") },
        { label: "Find", icon: "search", hint: K("⌘F"), onSelect: () => Hh.find?.() },
        { label: "Sources", iconHtml: DI.db, onSelect: () => openSources({ into: true }) },
      ] }) },
      ...(A.readOnly ? [] : ["-", { label: "Delete", icon: "trash", danger: true, onSelect: () => Hh.remove() }]),
    ]);
  }
  // The bottom toolbar, as on every type (details.js: remembered per viewer, ⌥⌘.).
  function toggleToolbar() { hideToolbar(!toolbarHidden()); }

  // ---------- find: the page's words

  let findN = 0;
  function findIn(q) {
    return new Promise((resolve) => {
      if (!S.frame) { resolve([]); return; }
      const id = ++findN;
      S.finds.set(id, (list) => resolve(list.map((h) => ({ label: h.label, go: () => post(S.frame, { t: "show-found", k: h.k }) }))));
      post(S.frame, { t: "find", q, req: id });
      setTimeout(() => { if (S.finds.has(id)) { S.finds.delete(id); resolve([]); } }, 2000);
    });
  }

  async function refresh() {
    S.docs = await req("GET", base);
    S.cache.clear();
    rebuild();
    renderSub();
  }

  // ---------- start

  // (what an earlier visit couldn't save goes in before the page is drawn, not under what is typed next; 4 s at most)
  await Promise.race([leftWords(), new Promise((r) => setTimeout(r, 4000))]);
  rebuild();
  renderSub();
  if (S.draft) showDraft();
  const cm = /^#comment-(.+)$/.exec(location.hash);
  if (cm && threads) threads.load().then(() => openThread(cm[1]));

  return {
    onChange, onOther, refresh, refreshIfChanged, onVersions: () => loadHistory(),
    // Its page is still the one a new dashboard starts with (lib/dash-files.mjs starterPage).
    blank,
    history: { get canUndo() { return S.undo.length > 0; }, get canRedo() { return S.redo?.length > 0; }, undo: undoPencil, redo: redoPencil },
    closePanels() { closePanel(); },
    renamed: () => {},
    findIn,
    // The part picked, for his agent (tell-selected.js): what Ask agent calls it, and its id on the page
    selectedWords() {
      const p = S.pick, w = p && aboutText(p).replace(/^About /, "").replace(/: $/, "").replace(/\s+/g, " ").slice(0, 150);
      return w ? [`${w}${/^[\w-]{1,40}$/.test(p.el || "") ? ` (id ${p.el})` : ""}`] : [];
    },
    exportItems,
    moreMenu,
    // The dashboard on show, when one of its scripts threw (broken.js): what its own report says.
    broken: () => {
      if (bare || S.embed) return null;
      const area = () => { const r = stage.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
      return {
        area,
        parts: () => (S.frame && !S.draftFrame && !S.printing ? [{ key: "page", noun: "dashboard", name: "", box: area(), ready: !!S.report, errors: (S.report?.runs?.errors || []).map((e) => ({ message: e.what, where: e.where || "" })) }] : []),
        follow(p) { onReport = () => p.draw(); new ResizeObserver(() => p.move()).observe(stage); },
      };
    },
    // for tests in a browser
    _state: S, _fresh: fresh,
  };
}
