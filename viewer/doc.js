// OpenRender doc page: a document in tabs, written by the person and their agent at the same time.
//
// The editor (doc-editor.js) holds the open tab as blocks. What the person types is saved a moment later as the
// tab's Markdown with the hash it was made from; when the agent wrote the tab in between, the server refuses (409)
// and the page merges block by block: the person's changed blocks go onto the agent's text, and when both changed
// the same words, both are kept and flagged. An agent's write that arrives while the person types is merged in the
// same way, without moving the caret. doc-sync.js has the saves and the tabs, doc-merge.js the merge, doc-history.js
// Undo.

import { api, icon, esc, toast, say, openMenu, relTime, TYPES, openNewMenu, glide, menuOpen, menuButton, touchOnly, whenUsed, use } from "./ui.js";
import { parseDoc, headings, readText, plainOf, plainRuns, slug, hashText, TEXT_TYPES } from "./doc-md.js";
import { spliceRuns } from "./doc-edits.js";
import { createEditor, withIds, onMac } from "./doc-editor.js";
import { createSync } from "./doc-sync.js";
import { webPicture, isMedia, adding } from "./doc-pictures.js";
import { mostFor, fitsHere } from "./import-kinds.js";
import { initDocBars, DI } from "./doc-bars.js";
import { initDocSide, wordsAtPress } from "./doc-side.js";
import { later } from "./later.js";
import { initDocArt } from "./doc-art-panel.js";
import { initDocKeys } from "./doc-keys.js";
import { initDocAt } from "./doc-at.js";
import { askText } from "./doc-ask.js";
import { wordsPicked } from "./said.js";
import { K } from "./keys.js";
import { FILES } from "./file-parts.js";
import { fetchExport, picturesFor, tabTexts } from "./doc-send.js";
import { pinchPage, noPageZoom } from "./pinch.js";
import { saveName, withName, renamed } from "./names.js";

const $ = (s) => document.querySelector(s);
const enc = encodeURIComponent;
const BESIDE = later("./doc-beside.js");
const DEFAULT_TITLE = "Untitled document";

// Why a save didn't get through, in plain words: the server's own, or that nobody was there to say any.
const saidBy = (e) => (e.data?.error || (!e.status || e.status >= 500 ? "OpenRender can't be reached" : e.message)).replace(/\.$/, "");
let leaving = false;     // the page is going (pagehide comes before it's hidden)
async function req(method, url, body, { wait = 0 } = {}) {
  const text = body ? JSON.stringify(body) : undefined;
  const res = await fetch(url, {
    method, headers: body ? { "content-type": "application/json" } : {}, body: text,
    // A write sent as the page goes is finished without it (browsers take up to 64 KB this way).
    ...(text && (leaving || document.visibilityState === "hidden") && text.length < 20000 ? { keepalive: true } : {}),
    ...(wait && AbortSignal.timeout ? { signal: AbortSignal.timeout(wait) } : {}),
  });
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) { const e = new Error(data?.error || `${res.status} ${res.statusText}`); e.status = res.status; e.data = data; throw e; }
  return data;
}

export const hooks = {};
let D = null;            // the page's state

export async function startDoc(A, ctx) {
  const base = `/api/artifacts/${enc(A.id)}/doc`;
  const CLIENT = "page-" + Math.random().toString(36).slice(2, 10);          // this window
  document.body.classList.add("is-doc");
  for (const s of ["#stage", "#toolbar", "#zoom", "#empty"]) { const el = $(s); if (el) el.hidden = true; }

  // ---------- the page's parts
  const stage = document.createElement("main");
  stage.id = "doc-stage";
  stage.innerHTML = `
    <div class="doc-version-bar" hidden></div>
    <nav class="doc-outline-pinned" aria-label="Tabs and outline" hidden></nav>
    <div class="doc-wrap">
      <div class="doc-page">
        <h1 class="doc-title" contenteditable="${!A.readOnly}" spellcheck="true" data-ph="Title" aria-description="The doc’s title"></h1>
        <div class="doc-editor"></div>
        <div class="doc-version" role="document" tabindex="0" aria-label="Earlier version" hidden></div>
      </div>
      <div class="doc-margin" role="region" aria-label="Comments and suggestions"></div>
    </div>`;
  document.body.insertBefore(stage, $("#toolbar"));
  // On a phone, two fingers zoom the words (they wrap again to fit) or, on an image, into the image (pinch.js); the
  // page itself doesn't zoom, so the bars stay as they are.
  noPageZoom();
  pinchPage({ scroller: stage, page: stage.querySelector(".doc-page") });
  const left = $(".subbar .left"), right = $(".subbar .right");
  left.insertAdjacentHTML("afterbegin", `<button type="button" class="icon-btn" id="doc-outline-btn" aria-label="Tabs and outline" aria-haspopup="dialog" aria-expanded="false" data-tip="Tabs and outline" data-tip-pos="right">${DI.toc}</button>`);
  right.insertAdjacentHTML("afterbegin", `<button type="button" class="text-btn" id="doc-mode-btn" aria-haspopup="menu" aria-label="Editing mode"><i class="mode-ic">${icon("edit", 15)}</i><span>Editing</span>${icon("down", 12)}</button>`);
  $("#more-btn").insertAdjacentHTML("afterend", `<button type="button" class="icon-btn" id="doc-new-btn" aria-label="New" aria-haspopup="menu" data-tip="New">${icon("plus", 16)}</button>`);

  // Links copied from the doc use the address the Share dialog gives (the public one when there is one).
  const origin = () => String(ctx.info?.publicUrl || location.origin).replace(/\/$/, "");
  const titleEl = stage.querySelector(".doc-title");
  const margin = stage.querySelector(".doc-margin");
  const page = stage.querySelector(".doc-page");
  // Fetched while this code loaded (artifact.js); asked again if that failed.
  let info = await (ctx.prefetch?.info?.catch(() => null)) || await req("GET", base);
  let preTab = ctx.prefetch?.tab || null;

  let sync = null;
  // How it opens: as the person last chose for this doc; else a doc with words that only an agent (or a file) wrote
  // opens for reading, so a stray click adds no row and a link opens at once; else Editing.
  let mode0 = "edit";
  try { mode0 = A.readOnly ? "edit" : localStorage.getItem(`oa-doc-mode-${A.id}`) || (info && info.touched === false && info.tabs.some((t) => t.words > 0) ? "view" : "edit"); } catch {}
  if (!["edit", "suggest", "view"].includes(mode0)) mode0 = "edit";
  D = { A, info, get tab() { return sync?.tab ?? null; }, mode: mode0, tabCache: new Map(), version: null };
  const reading = () => !!D.version || A.readOnly || D.mode === "view";

  // A picture written over since the page opened (an agent, a restored version) gets a new address, else the browser
  // goes on showing its own copy of the old one.
  const assetV = new Map();
  const fileUrl = (src) => `/a/${enc(A.id)}/files/${src.split("/").map(enc).join("/")}`;
  let beside = null;           // this doc beside another (doc-beside.js)
  const E = createEditor(stage.querySelector(".doc-editor"), {
    readOnly: !!A.readOnly || D.mode === "view", art: true, onDrawn: () => art.drawn(),
    assetUrl: (src) => (/^assets\//.test(src) ? fileUrl(src) + (assetV.has(src) ? `?v=${assetV.get(src)}` : "") : src),
    // A change of shape (Return, joining lines, a paste) is followed at once, so comments track the exact split or join.
    onChange: (what) => { beside?.changed(); sync.schedule(); if (what !== "type") outlineSoon(); else outlineSoon(600); if (what === "type") sideSoon(); else { clearTimeout(sideTimer); side.refresh(); } },
    onSelection: (sel) => { keepCaretClear(); bars.showBar(sel); bars.slashTyped(sel); at.typed(sel); side.caretMoved(); markMath(sel); },
    onSlash: (at) => bars.openSlash(at),
    undoFirst: () => tabBackNow(),
    onTyped: (sel, e) => { bars.slashTyped(sel); at.typed(sel, /^insert/.test(e.inputType || "")); },
    onKey: (e) => {
      if (bars.slashKey(e) || at.key(e) || art.key(e) || keys.key(e)) return true;
      const mod = onMac() ? e.metaKey : e.metaKey || e.ctrlKey;          // (on a Mac, Ctrl+K deletes to the line's end)
      if (mod && !e.shiftKey && e.key.toLowerCase() === "k") { e.preventDefault(); if (D.mode === "suggest") toast("Switch to Editing to add or change a link"); else bars.bar.querySelector('[data-a="link"]').click(); return true; }
      if (mod && e.altKey && !e.shiftKey && e.code === "KeyM") { e.preventDefault(); comment(); return true; }
      if (e.key === "Escape") { bars.hideBar(); return false; }
      return false;
    },
    // Viewing (or an older version): the doc can't change, but a comment can be started by key as by the bubble.
    onReadingKey: (e) => {
      if (!((e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey && e.code === "KeyM")) return false;
      e.preventDefault();
      if (D.version) toast("Go back to the current version to comment"); else comment();
      return true;
    },
    onAtom: (el, b, atom, replace) => bars.atomCard(el, b, atom, replace),
    onCodeLang: (anchor, b, langs, set) => bars.codeLang(anchor, b, langs, set),
    onCopyCode: (text) => navigator.clipboard?.writeText(text).then(() => toast("Code copied")),
    onHeadingLink: (b) => {
      const h = headings(E.blocks).find((x) => x.index === E.indexOf(b.id));
      const link = `${origin()}/a/${enc(A.id)}#tab=${enc(D.tab)}&h=${enc(h?.slug || "")}`;
      navigator.clipboard?.writeText(link).then(() => toast("Link to the heading copied"), () => toast(link));
    },
    onJump: (s) => jumpTo(s),
    onLink: (el, href) => bars.linkPeek(el, href),
    openLink: (href) => bars.openLink(href),
    onToast: (t, err) => toast(t, { error: !!err }),
    uploadFile: (file) => upload(file), adding: (files) => adding(files, toast),
    onDropFiles: (files, x, y) => dropIn(files, x, y),
    suggesting: () => D.mode === "suggest",
    onSuggestInput: (e, sel) => side.onSuggestInput(e, sel),
    onSuggestTyped: (sel) => side.onSuggestTyped(sel),
    onSuggestCompose: (sel, text) => side.onSuggestCompose(sel, text),
    onComposed: (late) => { if (late) side.refresh(); sync.composed(); },
  });

  const bars = initDocBars({
    E, stage,
    page: {
      origin,
      readOnly: reading,
      suggesting: () => D.mode === "suggest",
      fonts: () => ({ headings: "serif", body: "sans", ...(D.info.fonts || {}) }),
      setFonts: async (f) => { if (E.held("change the fonts")) return; try { const r = await req("PATCH", base, { fonts: f }); D.info.fonts = r.fonts; applyFonts(); } catch (e) { toast(e.message, { error: true }); } },
      comment: (bid, o) => (o ? side.startComment(bid, o) : comment(bid)),
      get art() { return art; }, get at() { return at; },
      wide: () => !!D.info.wide, setWide: (v) => setWide(v),
      ask: () => askAgent(),
      reading: () => D.mode === "view" && !D.version && !A.readOnly, edit: () => { setMode("edit"); },
      upload: (kind) => pickFile(kind),
      follow: (hash) => follow(hash),
      canComment: () => !D.version,
      docPath: `/a/${enc(A.id)}`,
      headingName: (slug) => headings(E.blocks).find((x) => x.slug === slug)?.text || "",
    },
  });

  // Charts and diagrams: picked, edited and resized in the page (doc-art-panel.js).
  const art = initDocArt({ E, stage, page: { readOnly: reading, suggesting: () => D.mode === "suggest", menu: (bid, anchor) => bars.blockMenu(bid, anchor), describe: (bid) => bars.altCard(bid) } });
  const comment = (bid = art.picked(true)) => side.startComment(bid);

  // This doc beside another (doc-beside.js): after the first look, or at once when the address asks for it.
  // (a picture taken from the other doc: its file copied into this one, under a name of its own)
  const bring = async (otherId, src) => {
    const r = await fetch(`/a/${enc(otherId)}/files/${src.split("/").map(enc).join("/")}`);
    if (!r.ok) throw new Error(r.statusText);
    const name = `${Date.now().toString(36)}-${src.split("/").pop().replace(/[^A-Za-z0-9._-]+/g, "-").slice(-60)}`;
    const put = await fetch(`/api/artifacts/${enc(A.id)}/files/assets/${enc(name)}`, { method: "PUT", body: await r.blob() });
    if (!put.ok) throw new Error(put.statusText);
    return `assets/${name}`;
  };
  const asked = /(?:^#|&)beside=([^&]+)/.exec(location.hash)?.[1];
  BESIDE.when((m) => { beside = m.initBeside({ A, E, stage, req, toast, say, tabOf: () => D.info.tabs.find((t) => t.id === D.tab), tabs: () => D.info.tabs, bring }); });
  const side = initDocSide({
    E, threads: ctx.threads, id: A.id, window: CLIENT, margin, stage, origin, readOnly: () => !!D.version || A.readOnly,
    tab: () => D.tab, tabs: () => D.info.tabs, tabTitle: () => D.info.tabs.find((t) => t.id === D.tab)?.title || "",
    goTab: (t) => openTab(t), onPanel: (w) => ctx.onPanel(w), onPanelNow: () => syncCommentsBtn(),
    flush: () => flush(), own, ask: (text) => ctx.chat()?.open(text),
    openVersion: (o) => openVersion(o), closeVersion: () => closeVersion(), canName: () => !A.readOnly,
  });

  // "@" and ":" in the words (doc-at.js).
  const keys = initDocKeys({ E, bars, page: { readOnly: reading, suggesting: () => D.mode === "suggest", get art() { return art; }, toast, hideComments: () => hideComments() } });
  const at = initDocAt({ E, id: A.id, page: { tabs: () => D.info.tabs, tab: () => D.tab, people: () => side.people(), readOnly: reading, suggesting: () => D.mode === "suggest" } });

  let sideTimer = null;
  const sideSoon = () => { clearTimeout(sideTimer); sideTimer = setTimeout(() => side.refresh(), 150); };

  // The dock floats over the bottom of the page: a caret that would sit under it (typing down the page) scrolls the page
  // up so the line being written stays clear of it.
  let clearTimer = 0;
  function keepCaretClear() {
    clearTimeout(clearTimer);
    clearTimer = setTimeout(() => {
      const sel = getSelection();
      if (!sel.rangeCount || !sel.isCollapsed || !stage.contains(sel.anchorNode)) return;
      const dock = document.querySelector(".doc-dock");
      const r = sel.getRangeAt(0);
      let rect = r.getClientRects()[0] || r.getBoundingClientRect();
      if (!rect || (!rect.height && !rect.top)) { const el = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement; rect = el?.getBoundingClientRect(); }
      if (!rect) return;
      // The lowest a line may sit: above the dock when it shows, and above what can be seen (a phone's keyboard takes the
      // bottom of the screen). A new line from Return that lands under the edge comes up too, before its first word.
      const vv = window.visualViewport, seen = vv ? vv.offsetTop + vv.height : innerHeight;
      const top = Math.min(dock?.getClientRects().length ? dock.getBoundingClientRect().top : Infinity, seen) - 16;
      if (rect.bottom > top && rect.top < seen + 200) stage.scrollTop += rect.bottom - top;
    }, 0);
  }

  // ---------- fonts

  function applyFonts() {
    const f = { headings: "serif", body: "sans", ...(D.info.fonts || {}) };
    const css = (v) => (v === "serif" ? "var(--doc-serif)" : v === "sans" ? "var(--doc-sans)" : v === "mono" ? "ui-monospace, Menlo, monospace" : `"${v}", var(--doc-sans)`);
    page.style.setProperty("--doc-head-font", css(f.headings));
    page.style.setProperty("--doc-body-font", css(f.body));
  }
  applyFonts();

  // ---------- a wide page: kept with the doc, so it is wide for everyone and in print

  const applyWide = () => { document.body.classList.toggle("doc-wide", !!D.info.wide); applyHeadNum(); };
  // A doc that came in from a Word file whose headings were numbered shows them numbered the same ("%1.%2" a level), as
  // its Word file will have them again (lib/docx.mjs).
  function applyHeadNum() {
    const f = Array.isArray(D.info.word?.headNum) ? D.info.word.headNum.slice(0, 6) : [];
    let el = document.getElementById("doc-head-num");
    if (!f.some(Boolean)) { el?.remove(); return; }
    if (!el) { el = document.createElement("style"); el.id = "doc-head-num"; document.head.append(el); }
    const q = (t) => JSON.stringify(t);
    const content = (t) => t.split(/(%[1-6])/).filter(Boolean).map((p) => (/^%[1-6]$/.test(p) ? `counter(dh${p[1]})` : q(p))).join(" ");
    let css = `.doc-blocks { counter-reset: dh1 dh2 dh3 dh4 dh5 dh6; }\n`;
    f.forEach((t, k) => {
      if (!t) return;
      const lower = [2, 3, 4, 5, 6].filter((n) => n > k + 1).map((n) => `dh${n}`).join(" ");
      css += `.doc-blocks .blk[data-type="h${k + 1}"] { counter-increment: dh${k + 1};${lower ? ` counter-reset: ${lower};` : ""} }\n`;
      css += `.doc-blocks .blk[data-type="h${k + 1}"] > .tx:not(.empty)::before { content: ${content(t)} " "; color: var(--muted); font-weight: 500; user-select: none; }\n`;
    });
    el.textContent = css;
  }
  applyWide();
  async function setWide(wide) {
    if (A.readOnly) { toast("Read-only. Duplicate to edit."); return; }
    if (E.held("change the page's width")) return;
    const was = !!D.info.wide;
    D.info.wide = wide; applyWide(); side.placeCards();
    try { await req("PATCH", base, { wide }); } catch (e) { D.info.wide = was; applyWide(); side.placeCards(); toast(e.message, { error: true }); }
  }

  // ---------- the title

  // due: typed and not saved yet. It's kept in this browser until it is, with the title it was typed over.
  const titleKey = `oa-doc-title-${A.id}`;
  let titleTimer = null, due = null, titleMisses = 0;
  let replaced = false;         // words were replaced since Find last closed
  const keepTitle = () => { try { if (due) localStorage.setItem(titleKey, JSON.stringify({ title: due, over: A.title })); else localStorage.removeItem(titleKey); } catch {} };
  function showTitle() {
    if (document.activeElement === titleEl) return;
    titleEl.textContent = due || (A.title === DEFAULT_TITLE ? "" : A.title);
    noteEmpty();
  }
  // Called "Title" only while there is nothing in it: a name would be read in place of the words.
  function noteEmpty() {
    const empty = !titleEl.textContent.trim();
    titleEl.classList.toggle("empty", empty);
    if (empty) titleEl.setAttribute("aria-label", "Title"); else titleEl.removeAttribute("aria-label");
  }
  titleEl.addEventListener("input", () => {
    noteEmpty();
    clearTimeout(titleTimer);
    titleTimer = setTimeout(saveTitle, 500);
  });
  titleEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || (e.key === "ArrowDown" && !e.shiftKey)) { e.preventDefault(); saveTitle(); E.caret(E.blocks[0].id, 0); E.root.focus(); }
  });
  titleEl.addEventListener("paste", (e) => { e.preventDefault(); document.execCommand("insertText", false, (e.clipboardData.getData("text/plain") || "").replace(/\s+/g, " ")); });
  titleEl.addEventListener("blur", () => { saveTitle(); showTitle(); });
  async function saveTitle() {
    clearTimeout(titleTimer);
    titleTimer = null;
    const v = titleEl.textContent.replace(/\s+/g, " ").trim();
    if (!v || v === (due || A.title)) { if (!due) return; } else due = v;
    const sent = due;
    if (sent === A.title) { due = null; keepTitle(); return; }
    keepTitle();
    try {
      const a = await req("PATCH", `/api/artifacts/${enc(A.id)}`, { title: sent }, { wait: 20000 });
      titleMisses = 0;
      A.title = a.title;
      if (due === sent) due = null;
      ctx.renamed?.(a);
    } catch (e) {
      const no = e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;
      if (no && due === sent) due = null;
      if (no || !titleMisses++) toast(no ? e.message : `Title not saved: ${e.message}. It stays here and is saved as soon as it works again.`, { error: true });
      if (!no && !titleTimer) titleTimer = setTimeout(saveTitle, Math.min(30000, 3000 * titleMisses));
    }
    keepTitle();
  }
  try {
    const kept = A.readOnly ? null : JSON.parse(localStorage.getItem(titleKey) || "null");
    if (typeof kept?.title === "string" && kept.over === A.title) { due = kept.title; titleTimer = setTimeout(saveTitle, 0); } else if (kept) localStorage.removeItem(titleKey);
  } catch {}
  showTitle();
  hooks.renamed = (title) => { A.title = title; showTitle(); hooks.dupTitle?.(); };

  // ---------- tabs

  // restore: go back to where the reader was in that tab (opening the doc, picking a tab); a jump to a match or a comment doesn't.
  async function openTab(tid, { keepScroll = false, restore = false } = {}) {
    savePos();
    side.flushSuggestions();
    const t = D.info.tabs.find((x) => x.id === tid) || D.info.tabs[0];
    const pre = preTab && await preTab.catch(() => null);
    preTab = null;
    let r;
    try { r = await sync.open(t.id, pre); } catch (e) {
      if (!D.tab) throw e;
      toast(`Couldn't open the tab: ${e.message}`, { error: true });
      return null;
    }
    if (!keepScroll && !(restore && restorePos(D.tab))) stage.scrollTop = 0;
    noteTab();
    renderOutline();
    side.refresh();
    beside?.tabOpened();               // side by side compares with this tab now (doc-beside.js)
    return r;
  }
  function noteTab() {
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get("tab") !== D.tab && !location.hash.startsWith("#comment-")) history.replaceState(null, "", `#tab=${enc(D.tab)}${beside?.other ? `&beside=${enc(beside.other.id)}` : ""}`);       // (side by side stays after a reload)
    try { localStorage.setItem(`oa-doc-tab-${A.id}`, D.tab); } catch {}
  }

  // The doc's tabs as they are now, one look at a time.
  let looking = Promise.resolve();
  const titles = new Map();
  const reloadInfo = () => (looking = looking.then(lookAgain, lookAgain));
  const deletedHere = new Set();     // tabs deleted in this window: nothing more is said when they go
  const saidGone = new Set();        // tabs deleted elsewhere that were said once
  const tabAt = (tid) => `${base}/tabs/${enc(tid)}`;
  async function goOn(title, say) {
    try {
      const r = await req("POST", `${base}/tabs`, { title: title || "Tab" });
      D.info.tabs.push({ id: r.tab, title: r.title || title, headings: [] });
      toast(say(title || "Tab"), { ms: 8000 });
      return r.tab;
    } catch { return null; }
  }
  async function lookAgain() {
    for (const t of D.info.tabs) titles.set(t.id, t.title);
    try { D.info = await req("GET", base); } catch { return false; }
    D.info.tabs = D.info.tabs.map((t) => withName(tabAt(t.id), t));
    applyFonts(); applyWide();
    const was = D.tab;
    // A tab someone deleted while words were being written in it: they go on in a new tab of that name.
    await sync.keepTabs(D.info.tabs.map((t) => t.id), (tid) => goOn(titles.get(tid), (t) => `“${t}” was deleted while you wrote in it. Your text is in a new tab.`));
    if (D.tab !== was) noteTab();
    // A tab deleted in another window or by an agent: said, with Undo (the one open here first).
    const went = [...titles.keys()].filter((tid) => !D.info.tabs.some((t) => t.id === tid) && !deletedHere.has(tid) && !saidGone.has(tid));
    const open = !D.info.tabs.some((t) => t.id === D.tab) ? D.tab : null;
    if (open) await openTab(D.info.tabs[0].id);
    for (const tid of went) saidGone.add(tid);
    for (const t of D.info.tabs) saidGone.delete(t.id);
    const g = (D.info.gone || []).filter((x) => went.includes(x.id)).pop();
    if (open && D.tab !== open) deletedHere.delete(open);
    if (g) {
      const by = g.by?.kind === "agent" ? ` by ${g.by.name || "an agent"}` : " in another window";
      offerTabBack({ tid: g.id, title: g.title, open: g.id === open }, `“${g.title}” was deleted${by}`);
    } else if (went.includes(open)) toast(`“${titles.get(open) || "The tab"}” was deleted somewhere else. Version history has it.`, { ms: 10000, action: { label: "Version history", onClick: () => side.openHistory() } });
    renderOutline();
  }

  // ---------- saving and merging (doc-sync.js)

  const draftKey = (tab) => `oa-doc-draft-${A.id}-${tab}`;
  sync = createSync({
    E, withIds,
    get: (tab, { base: from, sent = [] } = {}) => req("GET", `${base}/tabs/${enc(tab)}${sent.length ? `?base=${enc(from)}&sent=${sent.map(enc).join(",")}` : ""}`, null, { wait: 30000 }),
    // exact: this tab by its id, never another that has it for a title.
    put: (tab, markdown, hash, sent = []) => req("PUT", `${base}/tabs/${enc(tab)}`, { markdown, base: hash, client: CLIENT, exact: true, ...(sent.length ? { sent } : {}) }, { wait: 30000 }),
    status: (t) => setSaved(t),
    failed: (e) => toast(`Not saved: ${saidBy(e)}. Your words stay here and are saved as soon as it works again.`, { error: true, ms: 6000 }),
    gone: () => { reloadInfo(); },
    merged: (conflicts, back = []) => {
      const marked = [...conflicts, ...back.map((x) => x.b)];
      for (const b of marked) E.els.get(b.id)?.classList.add("conflict");
      if (marked.length) setTimeout(() => { for (const b of marked) E.els.get(b.id)?.classList.remove("conflict"); }, 8000);
      if (conflicts.length) toast("You and someone else changed the same words. Both are kept, one under the other.", { ms: 6000 });
      // A part one deleted while another changed it stays, and the page that sees both says so.
      for (const mine of [true, false]) {
        const n = back.filter((x) => x.mine === mine).length;
        if (n) toast(mine ? (n > 1 ? `${n} parts you deleted are back: someone changed them.` : "A part you deleted is back: someone changed it.")
          : n > 1 ? `Someone deleted ${n} parts while you were changing them. They're still here.` : "Someone deleted this part while you were changing it. It's still here.", { ms: 6000 });
      }
      side.refresh();
      outlineSoon();
    },
    // Words a save never got through for stay in this browser, for when the page is opened again. Each window has its
    // own (…~page-x1y2), so two on one tab don't write over each other's; one with no ~ is from before that.
    drafts: {
      all() {
        const out = [];
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            const tab = key.startsWith(draftKey("")) && key.slice(draftKey("").length).split("~")[0];
            if (!tab) continue;
            const raw = localStorage.getItem(key);
            let d = null;
            try { d = JSON.parse(raw); } catch {}
            if (typeof d?.md === "string" && typeof d.baseMd === "string") out.push({ tab, key, raw, d });
            else if (d?.went && !(Date.now() - d.at < 864e5)) localStorage.removeItem(localStorage.key(i--));      // (its window is gone)
          }
        } catch {}
        return out.sort((a, b) => (a.d.at || 0) - (b.d.at || 0));
      },
      set(tab, d) {
        const key = `${draftKey(tab)}~${CLIENT}`;
        try { if (d) localStorage.setItem(key, JSON.stringify({ ...d, at: Date.now(), title: D.info.tabs.find((t) => t.id === tab)?.title || titles.get(tab) })); else localStorage.removeItem(key); return true; } catch { return false; }
      },
      drop(f, saved) {
        try {
          if (localStorage.getItem(f.key) !== f.raw) return;
          localStorage.removeItem(f.key);
          if (saved && f.key.includes("~")) localStorage.setItem(f.key, JSON.stringify({ went: hashText(f.d.md), at: Date.now() }));
        } catch {}
      },
      went(tab) { try { return JSON.parse(localStorage.getItem(`${draftKey(tab)}~${CLIENT}`))?.went ?? null; } catch { return null; } },
    },
  });
  const retry = () => { sync.retry(); if (due) saveTitle(); side.retry(); };
  addEventListener("focus", retry);
  addEventListener("online", () => { retry(); if (D.tab) sync.pull(D.tab); });
  async function flush() {
    await sync.save();
    await side.flushSuggestions();
  }

  // What the person has the server write (a suggestion accepted, a version restored) is theirs to undo: fn tells the
  // hash of each text it made. When someone else wrote in between, what came in is not.
  let owning = 0, came = [];
  async function own(fn) {
    const made = [];
    if (!owning++) came = [];
    try { return await fn((hash) => made.push(hash)); } finally {
      owning--;
      const seen = came;
      if (D.tab) await sync.pull(D.tab, { own: (h) => made.includes(h) && seen.every((x) => made.includes(x)) });
    }
  }

  const saved = document.createElement("span");
  saved.className = "doc-saved";
  // On the right, after the free space: coming and going it moves nothing (beside the title it pushed ⋯ and + about).
  ($(".topbar .spacer") || $(".topbar .title-wrap")).after(saved);
  let savedTimer = null, missed = false;
  function setSaved(t) {
    saved.textContent = t;
    saved.classList.toggle("waiting", !!t && !/^Sav/.test(t));      // the words that matter on a phone's one bar
    // (That it didn't save is said by its toast; that it is saved after all only here.)
    if (missed && t === "Saved") say("Saved");
    missed = t === "Not saved" || (missed && t !== "Saved");
    clearTimeout(savedTimer);
    if (t === "Saved") savedTimer = setTimeout(() => { saved.textContent = ""; }, 1500);
  }

  // An equation shows its LaTeX while the caret is in it (doc-editor.js draws it, doc.css hides the LaTeX otherwise).
  let mathOn = null;
  function markMath(sel) {
    const el = sel && !E.readOnly ? E.els.get(sel.a.bid) : null, on = el?.classList.contains("math") ? el : null;
    if (on === mathOn && on?.classList.contains("math-on")) return;
    mathOn?.classList.remove("math-on");
    on?.classList.add("math-on");
    mathOn = on;
  }

  // Someone typing elsewhere is said once for a run of changes. What an agent changed is said by agent-live.js.
  let othersAt = 0;
  function sayOthers() {
    if (Date.now() - othersAt > 30000) say("Changed by someone else");
    othersAt = Date.now();
  }

  // A change made elsewhere: the agent, the CLI, a file written on disk, another window.
  async function onChange(path, evt = {}) {
    freshPictures([path, ...(Array.isArray(evt.files) ? evt.files : [])].filter((f) => /^assets\//.test(f || "")));
    if (path === "doc.json") { await reloadInfo(); if (evt.version && side.panelKind === "history") side.loadHistory(); return; }
    if (path === "doc/suggestions.json") { side.loadSuggestions(); return; }
    if (/^assets\//.test(path)) { if (side.panelKind === "history") side.loadHistory(); return; }
    const m = /^doc\/([^/]+)\.md$/.exec(path || "");
    if (!m) return;
    const tab = evt.tab || m[1];
    if (evt.version && side.panelKind === "history") side.loadHistory();
    D.tabCache.delete(tab);
    if (tab !== D.tab) { reloadInfo(); return; }
    if (evt.client === CLIENT) return;
    if (owning) { if (evt.hash) came.push(evt.hash); return; }          // own() fetches it
    if (evt.hash && evt.hash === sync.baseHash) return;
    await sync.pull(tab);
    if (evt.by === "person") sayOthers();
  }

  // ---------- pictures and videos

  // Pictures and videos written over elsewhere load again where they show (the doc, a comment, a suggestion).
  function freshPictures(paths) {
    for (const p of new Set(paths)) {
      const v = Date.now(), url = fileUrl(p);
      assetV.set(p, v);
      for (const el of document.querySelectorAll("img[src], video[src], source[src]")) if (el.getAttribute("src").split("?")[0] === url) el.setAttribute("src", `${url}?v=${v}`);
    }
  }

  // A Word file into this doc, where the cursor is or at the end: its words, tables and pictures as one change (one
  // Undo takes it back). Its comments come only with a new doc; how many is said.
  function wordIn(where) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".docx,.docm,.dotx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    input.addEventListener("change", () => { if (input.files[0]) bringWord(input.files[0], where); });
    input.click();
  }
  // A Word file's words, where the caret is (where: "end", at the doc's end). spot: the caret to put them at once read.
  async function bringWord(file, where, spot = null) {
    const busy = toast(`Bringing in ${file.name}…`, { ms: 60000 });
    try {
      await fitsHere(file);
      const res = await fetch(`${base}/word?back=1`, { method: "POST", body: file });
      const r = await res.json().catch(() => null);
      if (!res.ok) throw new Error(r?.error || res.statusText);
      // This doc's own Word file, come back: its tracked changes are suggestions here, its new comments comments.
      if (r.back) {
        busy.remove();
        refresh().catch(() => {});      // (read now: the hosted site has no word of its own for it)
        const what = [r.suggestions ? `${r.suggestions} ${r.untracked ? "" : "tracked "}change${r.suggestions === 1 ? "" : "s"} as suggestions${r.by?.length ? ` by ${r.by.join(", ")}` : ""}${r.untracked ? ` (${r.untracked} made without tracking)` : ""}` : "", r.unsure ? `${r.unsure} to look at first: ${r.unsure === 1 ? "its" : "their"} words changed here since` : "", r.comments ? `${r.comments} new comment${r.comments === 1 ? "" : "s"}` : "", r.replies ? `${r.replies} repl${r.replies === 1 ? "y" : "ies"} under your comments` : "", r.resolved ? `${r.resolved} comment${r.resolved === 1 ? "" : "s"} marked resolved there` : ""].filter(Boolean).join(", ");
        toast(r.already ? `${file.name} came back onto this doc before: what it has waits here already.` : what ? `${file.name} came back onto this doc: ${what}. Accept or reject them here.${r.notes?.length ? ` ${r.notes.join(" ")}` : ""}` : `${file.name} came back onto this doc. ${(r.notes || []).join(" ")}`, { ms: 9000 });
        return;
      }
      const list = parseDoc(r.markdown || "");
      if (!list.length) { busy.remove(); toast(`${file.name} has no words to bring in`); return; }
      if (E.held("bring in a Word file")) { busy.remove(); return; }
      if (where === "end") { const last = E.blocks[E.blocks.length - 1]; E.root.focus({ preventScroll: true }); if (last) E.caret(last.id, last.type === "code" ? (last.text || "").length : plainOf(last).length); }
      else if (spot) atSpot(spot);
      E.insertBlocks(list);
      busy.remove();
      const more = [r.comments ? `its ${r.comments === 1 ? "comment" : `${r.comments} comments`} came only with As a new doc` : "", ...(r.notes || []).slice(0, 2)].filter(Boolean);
      toast(`${file.name}: ${r.words.toLocaleString("en-US")} word${r.words === 1 ? "" : "s"} put in${more.length ? `; ${more.join("; ")}` : ""}.`, { ms: 8000, action: undoAction() });
    } catch (e) { busy.remove(); toast(`Couldn't bring in ${file.name}: ${e.message}`, { error: true }); }
  }
  // A toast's Undo: only the step just made, else it says why it does nothing (doc-editor.js undoOnly).
  const undoAction = () => { const back = E.undoOnly(); return { label: "Undo", onClick: () => { if (!back()) toast(`Couldn't undo that: something changed since. ${K("⌘Z")} takes back one step at a time`); } }; };
  // The caret at a place dropSpot gave, if that line is still there.
  const atSpot = (spot) => { if (!spot || !E.blocks.some((b) => b.id === spot.bid)) return; E.root.focus({ preventScroll: true }); E.setSel(spot); };

  // Files dropped on the doc, on its words or beside them (doc-editor.js dropSpot: between lines, never in one). Each
  // goes in as what it is, or one line says why it can't: nothing is thrown out, and the page never leaves the doc.
  //   a picture or a video: itself; a Word file: its words; a .csv or .tsv: a table; a .md or .txt: its words.
  const ending = (f) => (/\.([a-z0-9]+)$/i.exec(f.name || "")?.[1] || "").toLowerCase();
  const CSV_ROWS = 500;
  // A file's words in the letters it was saved in: Excel's plain CSV and old text files are not in UTF-8.
  const wordsOf = async (f) => (await import("./dash-page.js")).decodeText(await f.arrayBuffer()).replace(/^\uFEFF/, "");
  // Pictures at an address elsewhere in a dropped .md or .txt don't stay, as on a pasted web page: the doc would load them
  // from there each time anybody opens it. {list, away: how many went}.
  function homeOnly(list) {
    let away = 0;
    const far = (src) => /^\s*(https?:)?\/\//i.test(String(src || ""));
    const runs = (inl) => (inl || []).filter((r) => !(r.atom === "img" && far(r.src) && ++away));
    const out = [];
    for (const b of list) {
      if (b.type === "image" && far(b.src)) { away++; continue; }
      const was = away;
      if (b.inl) b.inl = runs(b.inl);
      if (b.rows) b.rows = b.rows.map((r) => r.map(runs));
      if (away !== was) { b.raw = null; b.dirty = true; }
      out.push(b);
    }
    return { list: out, away };
  }
  async function dropIn(files, x, y) {
    if (E.readOnly) { toast(D.version ? "Go back to the current version to add files" : D.mode === "view" ? "Viewing. Choose Edit to add files" : "Read-only. Duplicate to edit."); return; }
    if (D.mode === "suggest") { toast("Switch to Editing to add files"); return; }
    const spot = E.dropSpot(x, y);
    const media = files.filter(isMedia), rest = files.filter((f) => !isMedia(f));
    if (media.length) { atSpot(spot); await E.insertMediaAll(media); }
    const no = [];
    for (const f of rest) {
      const k = ending(f);
      if (/^(docx|docm|dotx)$/.test(k)) { await bringWord(f, "here", spot); continue; }
      if (k === "csv" || k === "tsv") {
        const text = await wordsOf(f), { parseDelimited } = await import("./sheet-io.js");      // as a sheet reads one
        const all = parseDelimited(text, k === "tsv" ? "\t" : null, {}).filter((r) => r.some((x) => x.trim()));
        if (!all.length) { toast(`${f.name} has nothing in it`); continue; }
        const rows = all.slice(0, CSV_ROWS + 1), w = Math.max(...rows.map((r) => r.length));
        const cell = (v) => String(v ?? "").trim().replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
        const line = (r) => `| ${Array.from({ length: w }, (_, i) => cell(r[i])).join(" | ")} |`;
        const md = [line(rows[0]), `| ${Array(w).fill("---").join(" | ")} |`, ...rows.slice(1).map(line)].join("\n");
        atSpot(spot);
        E.insertBlocks(parseDoc(md));
        const left = all.length - rows.length;
        toast(`${f.name}: a table of ${rows.length} row${rows.length === 1 ? "" : "s"} put in${left ? `; the other ${left.toLocaleString("en-US")} rows were left out (a sheet holds them all: Import it from Home)` : ""}.`, { ms: 8000, action: undoAction() });
        continue;
      }
      if (/^(md|markdown|txt|text)$/.test(k)) {
        const { list, away } = homeOnly(parseDoc(await wordsOf(f)));
        if (!list.length) { toast(`${f.name} has no words to bring in`); continue; }
        atSpot(spot);
        E.insertBlocks(list);
        toast(`${f.name}: its words put in${away ? `; ${away === 1 ? "a picture" : `${away} pictures`} at another address left out (save ${away === 1 ? "it" : "one"} and drop it here)` : ""}.`, { ms: 8000, action: undoAction() });
        continue;
      }
      no.push(f.name);
    }
    if (no.length) toast(`${no.length === 1 ? no[0] : `${no.length} files`} not added: a doc takes pictures, videos, Word files, .csv tables and .md or .txt words${no.some((n) => /\.pdf$/i.test(n)) ? " (a PDF: copy its words and paste them)" : ""}.`, { ms: 8000 });
  }

  function pickFile(kind) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = kind === "video" ? "video/*" : kind === "image" ? "image/*" : "image/*,video/*";
    input.multiple = true;
    input.addEventListener("change", () => { E.insertMediaAll([...input.files]); });
    input.click();
  }
  async function upload(file) {
    file = await webPicture(file, { most: await mostFor(file) });
    await fitsHere(file);
    const ext = (file.name.match(/\.[A-Za-z0-9]{1,5}$/) || [file.type.startsWith("video/") ? ".mp4" : ".png"])[0].toLowerCase();
    const name = `${Date.now().toString(36)}-${(file.name.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 40) || "file")}${ext}`;
    const res = await fetch(`/api/artifacts/${enc(A.id)}/files/assets/${enc(name)}`, { method: "PUT", body: file });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || res.statusText);
    return `assets/${name}`;
  }

  // ---------- the outline: tabs and their headings

  const outlineBtn = $("#doc-outline-btn"), pinned = stage.querySelector(".doc-outline-pinned");
  let outlineCard = null, outlineFrom = null, outlineTimer = null, expanded = new Set();
  const outlineSoon = (ms = 250) => { clearTimeout(outlineTimer); outlineTimer = setTimeout(renderOutline, ms); };
  let showOnPage = false;
  try { showOnPage = localStorage.getItem("oa-doc-outline") === "1"; } catch {}

  // A first # heading that repeats the doc's title is the title, so the outline doesn't list it again.
  function headsOf(t) {
    let hs;
    if (t.id === D.tab) hs = headings(E.blocks).map((h) => ({ level: h.level, text: h.text, slug: h.slug }));
    else {
      const seen = new Map();
      hs = (t.headings || []).map((h) => { let s = slug(h.text); const n = seen.get(s) || 0; seen.set(s, n + 1); if (n) s += "-" + n; return { ...h, slug: s }; });
    }
    const first = hs[0];
    if (first && first.level === 1 && A.title && first.text.trim() === A.title.trim() && (t.id !== D.tab || E.blocks[0]?.type === "h1")) hs = hs.slice(1);
    return hs;
  }
  // The tabs are one list and the headings of a tab another; to the eye each tab's headings stand under it (order, doc.css).
  // Each list is one stop for Tab, the arrows go along it.
  // A doc of one tab still called "Tab 1": its outline is headed by the doc's title.
  const shownName = (t) => (D.info.tabs.length === 1 && /^Tab 1$/.test(t.title) ? titleEl.textContent.trim() || t.title : t.title);
  function outlineHtml(inCard) {
    let heads = "";
    const rows = D.info.tabs.map((t, k) => {
      const cur = t.id === D.tab;
      const open = cur || expanded.has(t.id);
      const hs = headsOf(t);
      if (open && hs.length) heads += `<ul role="list" aria-label="Headings in ${esc(t.title)}" style="order:${k}">${hs.map((h, n) => `<li><button type="button" class="ol-h l${h.level}" tabindex="${n ? -1 : 0}" data-tab="${esc(t.id)}" data-slug="${esc(h.slug)}" aria-label="${esc(h.text || "Untitled")}, level ${h.level}" title="${esc(h.text || "")}">${esc(h.text || "Untitled")}</button></li>`).join("")}</ul>`;
      return `<div class="ol-tab${cur ? " cur" : ""}" role="none" style="order:${k}" data-tab="${esc(t.id)}">
          <button type="button" class="ol-exp${open ? " open" : ""}" tabindex="-1" aria-label="${open ? "Hide" : "Show"} headings" ${hs.length ? "" : "disabled"}>${icon("right", 12)}</button>
          <button type="button" class="ol-name" role="tab" aria-selected="${cur}" tabindex="${cur ? 0 : -1}" title="${esc(t.title)}">${esc(shownName(t))}</button>${cur ? `<span class="ol-tick">${icon("check", 14)}</span>` : ""}
          <button type="button" class="icon-btn ol-more" tabindex="-1" aria-label="Options for ${esc(t.title)}" aria-haspopup="menu">${icon("more", 14)}</button>
        </div>`;
    }).join("");
    return `<div class="ol-list"><div role="tablist" aria-orientation="vertical" aria-label="Tabs">${rows}</div>${heads}</div><button type="button" class="ol-new">${icon("plus", 14)}New tab…</button>
      ${inCard ? `<hr><label class="ol-pin"><span>Show on page</span><input type="checkbox" role="switch" ${showOnPage ? "checked" : ""}></label>` : ""}`;
  }
  function wireOutline(el) {
    el.addEventListener("click", async (e) => {
      const t = e.target;
      const tabEl = t.closest("[data-tab]");
      if (t.closest(".ol-exp")) { const id = tabEl.dataset.tab; if (expanded.has(id)) expanded.delete(id); else expanded.add(id); renderOutline(); return; }
      if (t.closest(".ol-name")) { await goTo(tabEl.dataset.tab, null, !e.detail || !touchScreen()); return; }
      if (t.closest(".ol-more")) { tabMenu(t.closest(".ol-more"), tabEl.dataset.tab); return; }
      if (t.closest(".ol-h")) { const b = t.closest(".ol-h"); await goTo(b.dataset.tab, b.dataset.slug, !e.detail || !touchScreen()); return; }
      if (t.closest(".ol-new")) { newTab(); return; }
    });
    el.addEventListener("change", (e) => { if (e.target.closest(".ol-pin")) setPinned(e.target.checked); });
    el.addEventListener("keydown", (e) => {
      const on = e.target.closest(".ol-name, .ol-h");
      if (!on || menuOpen()) return;
      const list = [...on.closest('[role="tablist"], ul').querySelectorAll(".ol-name, .ol-h")], i = list.indexOf(on), n = list.length;
      const to = list[{ ArrowDown: (i + 1) % n, ArrowUp: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key]], tid = on.matches(".ol-name") && on.closest("[data-tab]").dataset.tab;
      if (to) { for (const x of list) x.setAttribute("tabindex", x === to ? "0" : "-1"); to.focus(); }
      else if (tid && e.key === "F2") { if (!E.held("rename a tab")) renameTab(tid); }
      else if (tid && (e.key === "Delete" || e.key === "Backspace")) deleteTab(tid);
      else if (tid && (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey))) tabMenu(null, tid, on.getBoundingClientRect());
      else return;
      e.preventDefault();
    });
  }
  // To a tab, or to a heading in one. write: the typing goes there too, with the caret at the heading or where it was (not for
  // a finger: the phone's keyboard would come up); until the tab is there the focus is on the button that has the list.
  async function goTo(tab, s, write) {
    if (outlineCard && write) outlineBtn.focus();
    closeOutline();
    if (tab !== D.tab && !await openTab(tab, { restore: !s })) return;
    if (write) { E.focus(); if (!s) say(`Tab ${D.info.tabs.find((t) => t.id === D.tab)?.title || ""}`); }
    if (s) jumpTo(s);
  }
  // A tab whose first block is a # heading that repeats the doc's title (what agents write) shows the title once:
  // the heading takes the title's place and size.
  function dupTitle() {
    const b = E.blocks[0];
    const dup = !!b && b.type === "h1" && !!A.title && A.title !== DEFAULT_TITLE && plainOf(b).trim() === A.title.trim()
      && document.activeElement !== titleEl;
    document.body.classList.toggle("doc-title-dup", dup);
  }
  hooks.dupTitle = dupTitle;
  function renderOutline() {
    dupTitle();
    // A doc with more than one tab says which tab you're in, beside the outline button that lists them.
    const many = D.info.tabs.length > 1, cur = D.info.tabs.find((t) => t.id === D.tab);
    outlineBtn.setAttribute("aria-label", `Tabs and outline, ${cur?.title || ""}`);
    outlineBtn.classList.toggle("with-tab", many);
    outlineBtn.innerHTML = DI.toc + (many ? `<span class="ob-tab">${esc(cur?.title || "")}</span>${icon("down", 12)}` : "");
    if (outlineCard) drawOutline(outlineCard, outlineHtml(true));
    pinned.hidden = !showOnPage;
    document.body.classList.toggle("doc-outline-on", showOnPage);
    if (showOnPage) drawOutline(pinned, outlineHtml(false) + `<button type="button" class="ol-unpin">${icon("x", 12)}Hide outline</button>`);
    markCurrent();
  }
  // Drawn again whole, also when someone else changed the doc: the focus goes back to the same tab, heading or button, and a
  // name being typed is left alone.
  let renaming = null;
  function drawOutline(box, html) {
    if (renaming && box.contains(renaming)) return;
    const was = box.contains(document.activeElement) ? document.activeElement : null, row = was?.closest(".ol-tab, .ol-h");
    box.innerHTML = html;
    if (!was) return;
    const same = !row ? box.querySelector(was.closest(".ol-pin") ? ".ol-pin input" : `.${was.className.split(" ").pop()}`)
      : [...box.querySelectorAll(row.matches(".ol-h") ? ".ol-h" : ".ol-name")].find((x) => x.closest("[data-tab]").dataset.tab === row.dataset.tab && x.dataset.slug === row.dataset.slug);
    (same || box.querySelector('[aria-selected="true"]'))?.focus({ preventScroll: true });
  }
  // The outline marks the section being read: the last heading above the top of the page's view. Scrolled to the end,
  // where the last sections can't come up to the top, the last heading on screen.
  function markCurrent() {
    if (D.version) return;
    const view = stage.getBoundingClientRect(), top = view.top + 90;
    const atEnd = stage.scrollHeight - stage.scrollTop - stage.clientHeight < 4 && stage.scrollTop > 0;
    let slug = null;
    for (const h of headings(E.blocks)) {
      const el = E.els.get(E.blocks[h.index]?.id);
      if (!el || el.classList.contains("hidden")) continue;
      const y = el.getBoundingClientRect().top;
      if (y <= top || (atEnd && y < view.bottom - 40)) slug = h.slug; else break;
    }
    for (const box of [pinned, outlineCard]) {
      if (!box) continue;
      for (const b of box.querySelectorAll(".ol-h[aria-current]")) b.removeAttribute("aria-current");
      if (slug) box.querySelector(`.ol-h[data-tab="${CSS.escape(D.tab)}"][data-slug="${CSS.escape(slug)}"]`)?.setAttribute("aria-current", "true");
    }
  }
  let markRaf = 0;
  stage.addEventListener("scroll", () => { if (!markRaf && (showOnPage || outlineCard)) markRaf = requestAnimationFrame(() => { markRaf = 0; markCurrent(); }); }, { passive: true });
  wireOutline(pinned);
  pinned.addEventListener("click", (e) => { if (e.target.closest(".ol-unpin")) setPinned(false); });
  function setPinned(v) {
    showOnPage = v;
    try { localStorage.setItem("oa-doc-outline", v ? "1" : ""); } catch {}
    renderOutline();
  }
  function openOutline() {
    if (outlineCard) { closeOutline(); return; }
    outlineFrom = document.activeElement;
    outlineCard = document.createElement("div");
    outlineCard.className = "doc-card outline-card";
    outlineCard.setAttribute("role", "dialog");
    outlineCard.setAttribute("aria-label", "Tabs and outline");
    outlineCard.innerHTML = outlineHtml(true);
    document.body.append(outlineCard);
    outlineBtn.setAttribute("aria-expanded", "true");
    markCurrent();
    wireOutline(outlineCard);
    const r = outlineBtn.getBoundingClientRect();
    // Inside the window: on a phone the button sits far right, and the card would run off its edge.
    outlineCard.style.left = Math.max(8, Math.min(r.left, innerWidth - Math.min(280, innerWidth - 16) - 8)) + "px";
    outlineCard.style.top = r.bottom + 6 + "px";
    outlineCard.querySelector('[aria-selected="true"]')?.focus({ preventScroll: true });
    document.addEventListener("keydown", outlineKeys, true);
    setTimeout(() => document.addEventListener("pointerdown", outsideOutline, true));
  }
  function outsideOutline(e) { if (outlineCard && !outlineCard.contains(e.target) && e.target !== outlineBtn && !outlineBtn.contains(e.target) && !e.target.closest(".menu")) closeOutline(); }
  // Tab goes round the card, Escape closes it. (Escape in a tab's name ends the renaming, and with a tab's menu open it
  // closes that.)
  function outlineKeys(e) {
    if (!outlineCard || menuOpen() || e.target.closest?.(".ol-input, dialog")) return;
    const inIt = outlineCard.contains(document.activeElement);
    if (e.key === "Tab" && inIt) {
      const stops = [...outlineCard.querySelectorAll("button, input")].filter((x) => x.getAttribute("tabindex") !== "-1");
      e.preventDefault();
      stops.at((stops.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1)) % stops.length).focus();
    }
    if (e.key !== "Escape") return;
    e.preventDefault(); e.stopPropagation();
    closeOutline();
    if (inIt) (outlineFrom.isConnected && outlineFrom !== document.body ? outlineFrom : outlineBtn).focus();
  }
  function closeOutline() {
    outlineCard?.remove(); outlineCard = null;
    outlineBtn.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outsideOutline, true);
    document.removeEventListener("keydown", outlineKeys, true);
  }
  outlineBtn.addEventListener("click", openOutline);
  // Full screen (full-screen.js) takes the bar the button is in away: it stands by itself on the page then.
  const outlineBar = outlineBtn.parentNode;
  addEventListener("resize", () => {
    const full = document.body.classList.contains("oa-full");
    if (full === (outlineBtn.parentNode === document.body)) return;
    closeOutline();
    if (full) document.body.append(outlineBtn); else outlineBar.prepend(outlineBtn);
  });

  // (Suggesting is about the words: adding, naming and deleting a tab change the doc for everyone, so they wait for
  // Editing. The title is the render's name, not the doc's words, and can always be changed.)
  // at: where it opens when a key asked for it (the focus is on the tab then, and comes back to it).
  function tabMenu(anchor, tid, at = null) {
    openMenu(anchor, [
      ...(tid !== D.tab ? [{ label: expanded.has(tid) ? "Hide headings" : "Show headings", icon: "list", onSelect: () => { if (!expanded.delete(tid)) expanded.add(tid); renderOutline(); } }] : []),
      { label: "Rename", icon: "edit", onSelect: () => { if (!E.held("rename a tab")) renameTab(tid); } },
      { label: "Delete", icon: "trash", danger: true, disabled: D.info.tabs.length < 2, tip: D.info.tabs.length < 2 ? "A doc keeps at least one tab" : undefined, onSelect: () => deleteTab(tid) },
    ], at ? { x: at.left, y: at.bottom + 4, keys: true } : { align: "right" });
  }
  // No question first: Undo on its line and ⌘Z bring it back, words, comments and place in the list.
  async function deleteTab(tid) {
    if (D.info.tabs.length < 2) { toast("A doc keeps at least one tab"); return; }
    if (E.held("delete a tab")) return;
    const title = D.info.tabs.find((x) => x.id === tid)?.title || "The tab", open = D.tab === tid;
    // The tab on screen goes as it was seen here: with words in it that came in since, it stays and shows them. (Another
    // one picked right before may be on screen by the time it goes.)
    const here = sync.tab === tid ? E.markdown() : null, s = sync.deleting(tid);
    const go = async (again) => {
      if (here != null) { sync.deleting(tid); await sync.save(); }          // (a save on its way first: its answer has the hash)
      const shown = here != null && sync.tab === tid, same = () => sync.tab === tid && E.markdown() === here;
      if (!shown || same()) try { return await req("DELETE", `${base}/tabs/${enc(tid)}${here != null ? `?base=${enc(s.baseHash)}` : ""}`); } catch (e) {
        if (e.status !== 409 || here == null) throw e;
        sync.deleting(tid, false);
        await sync.pull(tid);
        // (What the server had more of was my own: a save whose answer got lost.)
        if (!again && same()) return go(true);
      }
      throw Object.assign(new Error(`Someone wrote in “${title}” a moment ago, so it's still here. Delete it again if it can go.`), { stays: true });
    };
    deletedHere.add(tid);
    // (Still on screen, as no other could be opened: what is written in it from here on is kept, for Undo or a new tab.)
    try { await go(); await reloadInfo(); if (D.tab === tid) sync.deleting(tid, false); else deletedHere.delete(tid); offerTabBack({ tid, title, open }, `“${title}” deleted`); } catch (e) { sync.deleting(tid, false); deletedHere.delete(tid); toast(e.message, e.stays ? { ms: 8000 } : { error: true }); }
  }
  // The tab deleted last, here, in another window or by an agent: ⌘Z (while nothing was done here since: mark is the
  // editor's last step then) and the Undo on its line bring it back where it was. {tid, title, open, mark}
  let tabBack = null;
  function offerTabBack(g, said) {
    tabBack = { ...g, mark: E.lastStep };
    const mine = tabBack;
    toast(said, { ms: 10000, action: { label: "Undo", onClick: () => bringTabBack(mine) } });
  }
  function tabBackNow() {
    if (!tabBack || E.readOnly || D.version || E.lastStep !== tabBack.mark) return false;
    bringTabBack(tabBack);
    return true;
  }
  async function bringTabBack(g) {
    if (tabBack === g) tabBack = null;
    if (D.info.tabs.some((t) => t.id === g.tid)) return;
    try {
      const r = await req("POST", `${base}/tabs?restore=${enc(g.tid)}`, {});
      deletedHere.delete(g.tid);
      await reloadInfo();
      if (g.open && D.info.tabs.some((t) => t.id === g.tid)) await openTab(g.tid, { restore: true });
      toast(`“${r.title || g.title}” is back`);
    } catch (e) { toast(e.message, { error: true, ms: 8000, action: { label: "Version history", onClick: () => side.openHistory() } }); }
  }
  // ⌘Z with the focus off the words (on the tab list, after Delete there).
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z" || !tabBack) return;
    if (e.target.closest?.("input, textarea, select, [contenteditable=true], .mcard, dialog")) return;
    if (tabBackNow()) e.preventDefault();
  });
  function renameTab(tid) {
    const holder = (outlineCard || pinned).querySelector(`.ol-tab[data-tab="${CSS.escape(tid)}"] .ol-name`);
    const t = D.info.tabs.find((x) => x.id === tid);
    if (!holder) {
      openOutline();
      return setTimeout(() => renameTab(tid), 30);
    }
    const input = document.createElement("input");
    input.className = "ol-input";
    input.setAttribute("aria-label", "Name of the tab");
    renaming = input;
    input.value = t.title;
    holder.replaceWith(input);
    input.focus(); input.select();
    let done = false;
    const finish = async (ok) => {
      if (done) return;
      done = true;
      renaming = null;
      const v = input.value.trim();
      if (ok && v && v !== t.title) {
        const had = t.title, to = async (name) => {
          const saving = saveName(tabAt(tid), { title: name }), was = t.title;
          t.title = name;
          renderOutline();
          try { await saving; return true; } catch (e) { t.title = was; renderOutline(); toast(e.message, { error: true }); return false; }
        };
        if (await to(v)) renamed(v, async () => { await to(had); await reloadInfo(); });
      }
      await reloadInfo();
    };
    input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
    input.addEventListener("blur", () => finish(true));
  }
  async function newTab() {
    if (E.held("add a tab")) return;
    try {
      const r = await req("POST", `${base}/tabs`, {});
      await reloadInfo();
      await openTab(r.tab);
      renameTab(r.tab);
    } catch (e) { toast(e.message, { error: true }); }
  }

  function jumpTo(s) {
    const h = headings(E.blocks).find((x) => x.slug === s);
    if (!h) return false;
    holding = false;
    const b = E.blocks[h.index];
    if (E.els.get(b.id)?.classList.contains("hidden")) { E.selectText(h.index, 0, 0); }
    E.els.get(b.id)?.scrollIntoView({ block: "start", behavior: glide() });
    E.caret(b.id, 0);
    return true;
  }

  // ---------- where the reader was: per doc and tab, the first block in view and how far it's scrolled past

  const posKey = (tab) => `oa-doc-pos-${A.id}-${tab}`;
  let posTimer = 0, holding = false;
  function savePos() {
    if (D.version || !D.tab || !E.blocks.length) return;
    try {
      if (stage.scrollTop < 40) { localStorage.removeItem(posKey(D.tab)); return; }
      const top = stage.getBoundingClientRect().top;
      for (let i = 0; i < E.blocks.length; i++) {
        const el = E.els.get(E.blocks[i].id);
        if (!el || !el.offsetParent) continue;
        const r = el.getBoundingClientRect();
        if (r.bottom > top) { localStorage.setItem(posKey(D.tab), JSON.stringify({ i, dy: Math.round(top - r.top) })); return; }
      }
    } catch {}
  }
  function restorePos(tab) {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(posKey(tab)) || "null"); } catch {}
    const b = p && E.blocks[Math.min(p.i, E.blocks.length - 1)];
    const el = b && E.els.get(b.id);
    if (!el) return false;
    // The block is looked up each time: comments and suggestions redraw it right after the tab opens.
    const go = () => { const e2 = E.els.get(b.id); if (holding && D.tab === tab && e2?.isConnected) stage.scrollTop += e2.getBoundingClientRect().top - stage.getBoundingClientRect().top + p.dy; };
    holding = true;
    go();
    // Images and fonts that arrive late move the words: the place holds until they're in or the reader scrolls.
    for (const img of stage.querySelectorAll(".doc-blocks img")) if (!img.complete) img.addEventListener("load", go, { once: true });
    document.fonts?.ready.then(go);
    setTimeout(() => { holding = false; }, 2500);
    return true;
  }
  stage.addEventListener("scroll", () => { clearTimeout(posTimer); posTimer = setTimeout(savePos, 250); }, { passive: true });
  for (const ev of ["wheel", "touchstart", "keydown", "pointerdown"]) stage.addEventListener(ev, () => { holding = false; }, { passive: true });
  addEventListener("pagehide", savePos);

  // A link to a heading or a tab (pasted, Back and Forward, or a link in the doc) goes there in the open doc.
  // Hashes other parts of the page own (#comment-..., #chat) are theirs.
  function follow(hash) {
    if (!hash || hash.startsWith("#comment-") || hash === "#chat") return false;
    const p = new URLSearchParams(hash.slice(1));
    const tab = p.get("tab"), hh = p.get("h");
    if (!tab && !hh) { try { return jumpTo(decodeURIComponent(hash.slice(1))); } catch { return false; } }
    const go = async () => {
      if (tab && tab !== D.tab && D.info.tabs.some((t) => t.id === tab)) await openTab(tab, { restore: !hh });
      if (hh) jumpTo(hh);
    };
    go();
    return true;
  }
  // A comment's link (a search hit while the doc is open): its tab, then the comment.
  async function toComment(cid) {
    await ctx.threads.load();
    const t = ctx.threads.thread(cid);
    if (!t) return;
    if (t.anchor?.tab && t.anchor.tab !== D.tab && D.info.tabs.some((x) => x.id === t.anchor.tab)) await openTab(t.anchor.tab, { restore: false });
    side.activate("thread", cid, true);
  }
  addEventListener("hashchange", () => { const c = /^#comment-(.+)$/.exec(location.hash); if (c) toComment(c[1]); else follow(location.hash); });

  // ---------- Editing, Suggesting or Viewing

  const modeBtn = $("#doc-mode-btn");
  const MODES = { edit: ["Editing", "edit"], suggest: ["Suggesting", "comment"], view: ["Viewing", "eye"] };
  // The mode the person picks stays per doc across a reload: someone suggesting on another's doc isn't put back to
  // Editing unawares, and a doc they chose to edit opens for editing.
  function setMode(m, { quiet = false } = {}) {
    const was = D.mode;
    D.mode = m;
    if (!quiet) try { localStorage.setItem(`oa-doc-mode-${A.id}`, m); } catch {}
    modeBtn.querySelector("span").textContent = MODES[m][0];
    const ic = modeBtn.querySelector(".mode-ic"); if (ic) ic.innerHTML = icon(MODES[m][1], 15);
    modeBtn.setAttribute("aria-label", `${MODES[m][0]} mode`);
    modeBtn.classList.toggle("suggesting", m === "suggest");
    document.body.classList.toggle("doc-suggesting", m === "suggest");
    document.body.classList.toggle("doc-reading", m === "view");
    titleEl.contentEditable = String(!A.readOnly && m !== "view");
    // A menu or a small card opened before the switch goes with it.
    bars.hideBar(); bars.closeSlash(); bars.closeCard(); art.close(); at.close();
    bars.handle.hidden = true;
    if (!D.version && (m === "view" || was === "view")) E.readOnly = A.readOnly || m === "view";
    if (!quiet) toast(m === "suggest" ? "Suggesting: your edits to the text become suggestions" : m === "view" ? "Viewing: links open with one click, nothing changes" : "Editing: you change the text directly");
  }
  // Reading, a key that would type: nothing changes, and the toast says how to change it.
  let saidAt = 0;
  function viewingSaid() { if (Date.now() - saidAt < 2600) return; saidAt = Date.now(); toast("Viewing. Choose Edit to change the doc", { action: { label: "Edit", onClick: () => { setMode("edit"); } } }); }
  document.addEventListener("keydown", (e) => {
    if (D.mode !== "view" || D.version || A.readOnly || e.metaKey || e.ctrlKey || e.altKey || e.key === "?" || e.key === "/") return;
    if (e.target !== document.body && !page.contains(e.target) || e.target.closest?.("input, textarea, select, button, .mcard, [contenteditable=true]")) return;
    if (e.key.length === 1 && e.key !== " " || e.key === "Backspace" || e.key === "Delete" || e.key === "Enter" && !e.target.closest?.("a, .hfold, .mk")) viewingSaid();
  });
  // A file dropped anywhere on the page but the words (beside them, on the margin, on a bar) goes to the line at that
  // height, as on the words: without this the browser leaves the doc to open the file.
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  document.addEventListener("dragover", (e) => { if (e.defaultPrevented || !hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
  document.addEventListener("drop", (e) => {
    if (e.defaultPrevented || !hasFiles(e)) return;
    e.preventDefault();
    const files = [...(e.dataTransfer.files || [])];
    if (files.length && !e.target.closest?.("input, textarea, dialog, .c-composer")) dropIn(files, e.clientX, e.clientY);
  });
  // Writing: a press on the page under the doc's last line (where a reopened doc has no line) puts the caret at its end,
  // and a key typed with nothing focused goes in there too, not nowhere.
  const underEnd = (e, x, y) => {
    if (E.readOnly || e.target.closest?.(".doc-title, .mcard, .menu, .doc-textbar, .doc-dock, .doc-handle, .doc-margin, button, a, input, textarea")) return false;
    const blks = E.root.querySelectorAll(":scope > .blk:not(.hidden)"), last = blks[blks.length - 1], pg = E.root.getBoundingClientRect();
    return !!last && y > last.getBoundingClientRect().bottom && x >= pg.left - 40 && x <= pg.right + 40;
  };
  stage.addEventListener("mousedown", (e) => { if (e.button === 0 && underEnd(e, e.clientX, e.clientY)) { e.preventDefault(); E.toEnd(); } });
  // A tap, by where the finger was: the browser gives a tap just under a table to the table.
  let tap0 = null;
  stage.addEventListener("touchstart", (e) => { const t = e.touches[0]; tap0 = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: Date.now() } : null; }, { passive: true });
  stage.addEventListener("touchend", (e) => {
    const t = e.changedTouches[0], s0 = tap0; tap0 = null;
    if (!s0 || !t || Math.hypot(t.clientX - s0.x, t.clientY - s0.y) > 10 || Date.now() - s0.at > 600 || !underEnd(e, t.clientX, t.clientY)) return;
    e.preventDefault();
    E.toEnd();
  });
  document.addEventListener("keydown", (e) => {
    if (D.version || E.readOnly || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || e.key === " " || e.key === "?" || document.activeElement !== document.body) return;
    if (document.querySelector(".menu, dialog[open], .mcard.editing")) return;
    E.root.focus({ preventScroll: true });
    if (!E.restoreSel()) E.toEnd();
  });
  modeBtn.addEventListener("click", () => openMenu(modeBtn, [
    { label: "Editing", iconHtml: icon("edit", 16), checked: D.mode === "edit", tip: "Change the text directly", onSelect: () => setMode("edit") },
    { label: "Suggesting", iconHtml: icon("comment", 16), checked: D.mode === "suggest", tip: "Your edits to the text become suggestions", onSelect: () => setMode("suggest") },
    { label: "Viewing", iconHtml: icon("eye", 16), checked: D.mode === "view", tip: "Read it: links open with one click, nothing changes", onSelect: () => setMode("view") },
  ].map((it) => ({ ...it, label: it.label, badge: null })), { align: "right" }));

  // ---------- the comments button and its menu

  const cBtn = $("#comments-btn"), cMore = $("#comments-more");
  $("#comments-split").hidden = false;
  cBtn.dataset.tip = "Comments";
  function syncCommentsBtn() { cBtn.setAttribute("aria-pressed", String(side.panelKind === "comments")); }
  // Words selected when the button is pressed are commented on (the press itself mustn't take the selection away).
  cBtn.addEventListener("mousedown", (e) => e.preventDefault());
  const pressed = wordsAtPress(cBtn, () => { const s = E.getSel(); return s && !s.collapsed ? s : null; });
  cBtn.addEventListener("click", () => {
    const at = pressed(), sel = E.getSel() || at;
    if (sel && !sel.collapsed) { if (!E.getSel()) { E.root.focus({ preventScroll: true }); E.setSel(sel.a, sel.f); } comment(); return; }
    // A phone, the caret in a paragraph: the whole of it is what the comment is on (all comments are under ···).
    const here = touchOnly() && side.panelKind !== "comments" && sel && sel.a.cell == null ? E.byId(sel.a.bid) : null;
    if (here && TEXT_TYPES.includes(here.type) && plainOf(here).trim() && !A.readOnly) {
      E.selectText(E.indexOf(here.id), 0, plainOf(here).length);
      side.startComment();
      return;
    }
    if (touchOnly()) document.activeElement?.blur?.();      // a phone's keyboard would cover half the list
    if (side.panelKind === "comments") side.closePanel(); else side.openPanel();
    syncCommentsBtn();
  });
  let hideMargin = false;
  try { hideMargin = localStorage.getItem("oa-doc-hide-margin") === "1"; } catch {}
  side.setHideMargin(hideMargin);
  // The comments beside the page and their marks in the words, hidden or shown: one key and two menus.
  function hideComments() {
    const v = hideMargin = !hideMargin;
    try { localStorage.setItem("oa-doc-hide-margin", v ? "1" : ""); } catch {}
    side.setHideMargin(v);
    toast(v ? "Comments hidden" : "Comments shown");
  }
  const hideItem = () => ({ label: "Hide comments", checked: hideMargin, hint: K("⇧⌥⌘M"), onSelect: hideComments });
  menuButton(cMore, () => [
    { label: "Show all comments", icon: "comment", onSelect: () => { side.openPanel("all"); syncCommentsBtn(); } },
    !touchOnly() && hideItem(),
  ].filter(Boolean), { align: "right" });

  // ---------- New ▾

  $("#doc-new-btn").addEventListener("click", (e) => openNewMenu(e.currentTarget));

  // ---------- versions shown read-only

  function openVersion({ v, html, summary, restore, tab, label, compare = null, name = null, putBack = null, parts }) {
    const { compareSelect, changesButton, setChanges, wireChanges, legend } = parts;      // (versions.js, which the panel brought)
    D.version = v;
    E.readOnly = true;
    stage.querySelector(".doc-editor").hidden = true;
    margin.hidden = true;
    const box = stage.querySelector(".doc-version");
    box.hidden = false;
    box.innerHTML = `<div class="doc-blocks">${html}</div>`;
    // A part of it back in today's doc (doc-panels.js putBack).
    box.onclick = putBack ? (e) => { const b = e.target.closest(".vb-put"); if (b) putBack(Number(b.dataset.vk), b.dataset.was === "1"); } : null;
    for (const [sel, word] of [[".blk.v-add", "Added: "], [".blk.v-del", "Removed: "], [".blk.v-chg", "Changed: "], ["ins.v-w", "added "], ["del.v-w", "removed "]]) for (const el of box.querySelectorAll(sel)) el.insertAdjacentHTML("afterbegin", `<span class="sr-only">${word}</span>`);
    const bar = stage.querySelector(".doc-version-bar");
    bar.hidden = false;
    const when = label || new Date(v.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const pick = compare ? compareSelect(compare.list, v, compare.value, compare.labelOf) : "";
    const what = `${when} · ${v.author?.name || ""}${v.author?.kind === "agent" ? " (agent)" : ""}${D.info.tabs.length > 1 ? ` · ${tab.title}` : ""}`;
    // One line above the doc, not over it: which version, Changes (what changed, and the colours), Compared with, the buttons.
    bar.innerHTML = `<span class="vb-what" title="${esc(what)}"><strong>${esc(when)}</strong> · ${esc(v.author?.name || "")}${v.author?.kind === "agent" ? " (agent)" : ""}${D.info.tabs.length > 1 ? ` · ${esc(tab.title)}` : ""}</span>
      <span class="grow"></span>${changesButton()}${pick}${name ? `<button type="button" class="btn vb-name">${v.name ? "Rename" : "Name"}</button>` : ""}<button type="button" class="btn vb-back">Back to current</button>${restore ? `<button type="button" class="btn primary vb-restore" title="Restore this version">Restore</button>` : ""}`;
    bar.querySelector(".vb-back").addEventListener("click", () => { closeVersion(); side.loadHistory(); });
    bar.querySelector(".vb-restore")?.addEventListener("click", () => { if (D.mode === "suggest") toast("Switch to Editing to restore a version"); else restore(); });
    bar.querySelector(".vb-name")?.addEventListener("click", () => name());
    bar.querySelector(".vb-cmp select")?.addEventListener("change", (e) => compare.pick(e.target.value));
    setChanges(bar, `${legend([["add", "added"], ["del", "removed"]])}<p class="vb-said v-said">${esc(summary)}</p>`);
    wireChanges(bar);
    document.body.classList.add("doc-viewing-version");
    stage.scrollTop = 0;
    say(`${when}. ${summary}`);
  }
  function closeVersion() {
    if (!D.version) return;
    D.version = null;
    E.readOnly = A.readOnly || D.mode === "view";
    stage.querySelector(".doc-editor").hidden = false;
    stage.querySelector(".doc-version").hidden = true;
    stage.querySelector(".doc-version").textContent = "";
    const bar = stage.querySelector(".doc-version-bar"), inBar = bar.contains(document.activeElement);
    bar.hidden = true;
    document.body.classList.remove("doc-viewing-version");
    if (inBar) E.focus();
    side.refresh();
  }

  // ---------- asking the agent

  let picked = { key: "", words: [] };
  function askAgent() {
    const sel = E.getSel() || E.lastSel;
    const tab = D.info.tabs.length > 1 ? D.info.tabs.find((t) => t.id === D.tab)?.title || "" : "";
    ctx.chat()?.open(askText(sel && !sel.collapsed ? E.selMarkdown(sel) : "", tab));
  }

  // ---------- the first tab to show

  const h = new URLSearchParams(location.hash.slice(1));
  let first = h.get("tab");
  const cm = /^#comment-(.+)$/.exec(location.hash);
  if (cm) { await ctx.threads.load(); const t = ctx.threads.thread(cm[1]); if (t?.anchor?.tab) first = t.anchor.tab; }
  if (!first) try { first = localStorage.getItem(`oa-doc-tab-${A.id}`); } catch {}
  if (!D.info.tabs.some((t) => t.id === first)) first = D.info.tabs[0].id;
  await openTab(first, { restore: !h.get("h") && !cm });
  if (D.mode !== "edit") setMode(D.mode, { quiet: true });
  if (!A.readOnly) await sync.strays(D.info.tabs.map((t) => t.id), (tid, d) => goOn(d.title, (t) => `“${t}” was deleted before words you wrote in it were saved. They are in a new tab.`));
  renderOutline();
  if (asked) whenUsed(BESIDE()).then(() => beside.open(decodeURIComponent(asked))).catch((e) => toast(e.message, { error: true }));
  await side.loadSuggestions();
  ctx.threads.load().then(() => {
    side.refresh();
    if (cm && ctx.threads.thread(cm[1])) side.activate("thread", cm[1], true);
  });
  if (h.get("h")) setTimeout(() => jumpTo(h.get("h")), 50);
  else if (!plainOf(E.blocks[0] || {}) && E.blocks.length === 1 && !A.readOnly) (titleEl.textContent ? E.focus() : titleEl.focus());

  addEventListener("resize", () => side.placeCards());
  // Everything not saved yet stays in this browser, for when the doc is opened again: the page may end before a save
  // arrives, and a phone may never say more than "hidden" before that.
  const keepAll = () => { sync.keep(); side.keep(); };
  addEventListener("beforeunload", (e) => { if (sync.dirty || side.unsent || titleTimer || due) { sync.save(); side.flushSuggestions(); saveTitle(); e.preventDefault(); } });
  addEventListener("pagehide", () => { leaving = true; if (sync.dirty) sync.save(); side.flushSuggestions(); if (titleTimer) saveTitle(); keepAll(); });
  addEventListener("pageshow", () => { leaving = false; });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") { if (titleTimer) saveTitle(); flush(); keepAll(); } });

  // ---------- what the artifact page asks of a doc

  // False when the doc or its tab couldn't be read.
  async function refresh() { let ok = await reloadInfo() !== false; if (D.tab && await sync.pull(D.tab) === false) ok = false; await side.loadSuggestions(); art.checkSheets(true); return ok; }
  let refreshedAt = A.updatedAt ?? null;          // the doc was read at its opening

  return {
    E, side, bars,
    onChange,
    onVersions: () => { if (side.panelKind === "history") side.loadHistory(); },
    flush, unsaved: () => sync.dirty,
    tabCount: () => D.info.tabs.length,
    // The words picked, for his agent (tell-selected.js); worked out again only when others are.
    selectedWords() {
      const sel = E.getSel?.(), key = sel && !sel.collapsed ? JSON.stringify([D.tab, sel]) : "";
      if (key !== picked.key) {
        const w = key ? E.selMarkdown(sel) : "", t = D.info.tabs.length > 1 && D.info.tabs.find((x) => x.id === D.tab);
        picked = { key, words: w ? [`the words ${wordsPicked(w)}${t ? ` in the tab “${t.title.slice(0, 30)}” (${t.id})` : ""}`] : [] };
      }
      return picked.words;
    },
    currentTab: () => D.tab,
    refresh,
    // The hosted site asks every few seconds whether anything changed: the doc, its tab and its suggestions are read
    // again only once the render's updatedAt moved on from the one they were last read at (any change to them moves
    // it). at: that updatedAt (artifact.js); without it, read. One that couldn't be read is read at the next look.
    refreshIfChanged: async (at) => { if (at != null && at === refreshedAt) return; if (await refresh()) refreshedAt = at ?? null; },
    history: { get canUndo() { return E.canUndo; }, get canRedo() { return E.canRedo; }, undo: () => E.undo(), redo: () => E.redo() },
    closePanels() { side.closePanel(); syncCommentsBtn(); },
    openExport: () => side.openExport(ctx.info || {}),
    openHistory: () => side.openHistory(),
    outlineShown: () => showOnPage, setOutlineShown: (v) => setPinned(v),
    renamed: (title) => hooks.renamed(title),
    // Find and replace, in the tab on screen: one match (the one find shows) or all of them as one Undo. Words in
    // text, code and table cells (a match across two cells stays). While suggesting, each match in a line becomes a
    // suggestion of the new words.
    // Find closed with nothing to land on (no match left after Replace all): the caret goes back into the doc, so
    // typing and Undo carry on there.
    // What was picked is the match as it was: its words are others now (Tuesday, Thursday), so the caret stands before
    // them, with nothing picked that the next letter would write over.
    refocus() {
      if (E.readOnly) return;
      E.root.focus({ preventScroll: true });
      const sel = E.restoreSel?.();
      if (sel && replaced) E.setSel(sel.a);
      replaced = false;
    },
    async replaceIn(q, w, all, hit, o = {}) {
      if (E.readOnly) { if (D.version) toast("Go back to the current version to replace words"); else if (D.mode === "view") viewingSaid(); return null; }
      if (!q) return 0;
      if (D.mode === "suggest") {
        // Suggested, not changed: the match stays in the doc, so Replace goes on to the next one.
        const list = [];
        if (!all) { if (hit && hit.tab === D.tab && E.blocks[hit.bi]?.inl) list.push({ bi: hit.bi, at: hit.at, len: hit.len }); }
        else E.blocks.forEach((b, bi) => { if (b.inl) for (const [at, len] of matchesIn(plainOf(b), q, o)) list.push({ bi, at, len }); });
        const n = side.suggestReplace(list, w);
        toast(n ? `Suggested ${n === 1 ? "a change" : `${n} changes`}` : list.length ? "Already suggested" : "Suggestions work on words in paragraphs, headings and lists");
        return all ? null : 0;
      }
      const swap = (b, at, n) => {
        // (They take the style of the first one they replace: spliceRuns.)
        if (b.inl) b.inl = spliceRuns(b.inl, at, at + n, w);
        else b.text = b.text.slice(0, at) + w + b.text.slice(at + n);
        b.raw = null; b.dirty = true;
      };
      const words = (b) => (b.inl || b.type === "table" ? plainOf(b) : b.type === "code" ? b.text || "" : null);
      // A table's words are its cells, a tab between cells and a line between rows: a match inside one cell changes
      // that cell's words (as a line's), one across cells is left.
      const cellAt = (b, at, n) => {
        let pos = 0;
        for (let r = 0; r < b.rows.length; r++) {
          for (let c = 0; c < b.rows[r].length; c++) {
            const len = plainRuns(b.rows[r][c]).length;
            if (at >= pos && at + n <= pos + len) return { r, c, off: at - pos };
            pos += len + 1;
          }
        }
        return null;
      };
      const swapAny = (b, at, n) => {
        if (b.type !== "table") { swap(b, at, n); return true; }
        const p = cellAt(b, at, n);
        if (!p) return false;
        const cell = { inl: b.rows[p.r][p.c] };
        swap(cell, p.off, n);
        b.rows = b.rows.map((row, r) => (r === p.r ? row.map((x, c) => (c === p.c ? cell.inl : x)) : row));
        b.raw = null; b.dirty = true;
        return true;
      };
      if (!all) {
        if (!hit || hit.tab !== D.tab) return 0;
        const b = E.blocks[hit.bi];
        const m = b && matchesIn(words(b) ?? "", q, o).find(([at]) => at === hit.at);
        if (!m) return 0;
        if (b.type === "table" && !cellAt(b, m[0], m[1])) return 0;
        E.updateBlock(b.id, (x) => swapAny(x, m[0], m[1]));
        return replaced = 1;
      }
      let count = 0;
      E.remember(true);
      for (const b of E.blocks) {
        const p = words(b);
        if (p == null) continue;
        const at = matchesIn(p, q, o);
        for (const [k, n] of at.reverse()) if (swapAny(b, k, n)) count++;
      }
      if (count) { E.setBlocks(E.blocks, { keepHistory: true }); E.changed("shape"); replaced = true; }
      return count;
    },
    async findIn(q, o = {}) {
      const out = [];
      const many = D.info.tabs.length > 1;
      for (const t of [D.info.tabs.find((x) => x.id === D.tab), ...D.info.tabs.filter((x) => x.id !== D.tab)]) {
        let blocks;
        if (t.id === D.tab) blocks = E.blocks;
        else {
          if (!D.tabCache.has(t.id)) { try { D.tabCache.set(t.id, parseDoc((await req("GET", `${base}/tabs/${enc(t.id)}`)).markdown)); } catch { D.tabCache.set(t.id, []); } }
          blocks = D.tabCache.get(t.id);
        }
        blocks.forEach((b, bi) => {
          const p = plainOf(b);
          for (const [at, len] of matchesIn(p, q, o)) {
            out.push({
              tab: t.id, bi, at, len,
              label: p.slice(Math.max(0, at - 24), at + len + 40).replace(/￼/g, "·"), pageName: many ? t.title : null,
              go: async () => {
                if (D.tab !== t.id) await openTab(t.id);
                if (!TEXT_OK(E.blocks[bi])) {
                  // Code (or a table) inside a closed toggle or a folded section: opened, so the match is seen.
                  const x = E.blocks[bi];
                  if (x && E.els.get(x.id)?.classList.contains("hidden")) E.caret(x.id, x.type === "code" ? at : 0);
                  E.els.get(x?.id)?.scrollIntoView({ block: "center" });
                  // In a table: the words marked in their cell, as in a paragraph (its words are its cells', a tab
                  // between cells and a line between rows).
                  if (x?.type === "table" && window.Highlight && CSS.highlights) {
                    const before = plainOf(x).slice(0, at), r = before.split("\n").length - 1, line = before.split("\n").pop(), c = line.split("\t").length - 1, off = line.split("\t").pop().length;
                    const range = textRange(E.els.get(x.id)?.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`), off, off + len);
                    if (range) { CSS.highlights.set("or-find", new Highlight(range)); range.startContainer.parentElement?.scrollIntoView({ block: "center" }); }
                  }
                  return;
                }
                E.selectText(bi, at, at + len);
                // The find box takes the focus back, and the selection with it: the match stays marked on the page.
                const gs = getSelection();
                if (gs.rangeCount && window.Highlight && CSS.highlights) CSS.highlights.set("or-find", new Highlight(gs.getRangeAt(0).cloneRange()));
              },
              clear: () => CSS.highlights?.delete("or-find"),
              // Closing find: the caret goes to the match, selected, to write over it or carry on from it.
              land: () => { CSS.highlights?.delete("or-find"); if (D.tab === t.id && TEXT_OK(E.blocks[bi])) { E.root.focus({ preventScroll: true }); E.selectText(bi, at, at + len); } },
            });
          }
        });
      }
      return out;
    },
    exportItems: (info) => [
      { label: "Word (.docx)", icon: "download", onSelect: () => downloadFrom("docx") },
      { label: info.export ? "PDF" : "PDF needs Chrome or Chromium where OpenRender runs", icon: "download", disabled: !info.export, onSelect: () => downloadFrom("pdf") },
      { label: "Markdown", icon: "download", onSelect: () => downloadFrom("md") },
      { label: "HTML", icon: "download", onSelect: () => downloadFrom("html") },
      { label: "Plain text", icon: "download", onSelect: () => downloadFrom("txt") },
    ],
    moreMenu: (anchor, H) => moreMenu(anchor, H),
  };

  async function downloadFrom(f) {
    await flush();
    const busy = toast("Exporting…", { ms: 60000 });
    try {
      const [res, { tellLeft }] = await Promise.all([fetchExport(base, f, D.tab, { paper: side.paperOf?.() }), whenUsed(FILES())]);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || res.statusText);
      const m = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get("content-disposition") || "");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url; a.download = m ? decodeURIComponent(m[1]) : `document.${f}`; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      busy.remove();
      tellLeft(res, "What isn't in the file", "Everything else is in the file. These parts are missing or different:");
    } catch (e) { busy.remove(); toast(`Couldn't export it: ${e.message}`, { error: true }); }
  }

  // The title menu, as on Claude: when, Version history, Export, Edit and View, Pin, Rename, Duplicate, Refresh,
  // Details (with our Copy link and Open chat), Delete.
  // (A function, not a const: this part of startDoc comes after its return, and the outline asks it too.)
  function touchScreen() { return matchMedia("(hover: none) and (pointer: coarse)").matches; }
  function moreMenu(anchor, H) {
    const n = E.words().words;
    const items = [
      { head: `Edited ${relTime(A.updatedAt) === "now" ? "just now" : relTime(A.updatedAt)} · ${n.toLocaleString("en-US")} word${n === 1 ? "" : "s"}` },
      // On a phone Find is here at the top (no ⌘F; the bar's magnifier searches every render).
      ...(touchScreen() ? [{ label: "Find in this doc", icon: "search", onSelect: () => H.find?.() }] : []),
      { label: "Version history", icon: "history", onSelect: () => side.openHistory() },
      ...(H.agentChanges ? [{ label: "What agents changed", icon: "sparkle", onSelect: () => H.agentChanges() }] : []),
      "-",
      { label: "Export", icon: "download", items: side.exportItems(H.info || {}) },
      { label: beside?.other ? "Close side by side" : "Side by side with another doc…", icon: "split", onSelect: () => use(BESIDE, async () => { if (beside.other) beside.close(); else openMenu(anchor, await beside.items(), { label: "Side by side with" }); }) },
      ...(A.readOnly ? [] : [{ label: "Bring in a Word file", icon: "doc", items: [
        { label: "Here, where the cursor is…", onSelect: () => wordIn("here") },
        { label: "At the end…", onSelect: () => wordIn("end") },
        "-",
        ...H.importItems().filter((x) => /Word/.test(x.label)).map((x) => ({ ...x, label: "As a new doc…", iconHtml: undefined })),
      ] }]),
      ...[H.handoffItem(A)].filter(Boolean),
      "-",
      { label: "Edit", icon: "undo", items: [
        { label: "Undo", hint: K("⌘Z"), disabled: !E.canUndo && !tabBack, onSelect: () => E.undo() },
        { label: "Redo", hint: K("⇧⌘Z"), disabled: !E.canRedo, onSelect: () => E.redo() },
        { label: "Find", hint: K("⌘F"), onSelect: () => H.find?.() },
      ] },
      { label: "View", icon: "zoomIn", items: [
        { label: "Wide page", checked: !!D.info.wide, disabled: !!A.readOnly, onSelect: () => setWide(!D.info.wide) },
        { label: "Show outline on page", checked: showOnPage, onSelect: () => setPinned(!showOnPage) },
        hideItem(),
        ...(H.fullItem ? [H.fullItem] : []),
        ...(touchScreen() ? [] : ["-", { label: "Keyboard shortcuts", hint: K("⌘/"), onSelect: () => keys.list() }]),
      ] },
      "-",
      { label: A.pinned ? "Unpin" : "Pin", icon: A.pinned ? "unpin" : "pin", onSelect: () => H.togglePin() },
      { label: "Rename", icon: "edit", onSelect: () => { document.body.classList.remove("doc-title-dup"); titleEl.focus(); const r = document.createRange(); r.selectNodeContents(titleEl); getSelection().removeAllRanges(); getSelection().addRange(r); } }, ...(A.iconItem?.() || []),
      { label: "Duplicate", icon: "copy", onSelect: async () => { await flush(); H.duplicate(); } },
      ...(H.turnItems?.({ info: H.info, before: async () => { await flush(); return !sync.dirty; }, sends: async () => picturesFor(await tabTexts(base)) }) || []),
      // A phone reloads its own way (pull down), as on the other kinds.
      ...(touchScreen() ? [] : [{ label: "Refresh", icon: "refresh", onSelect: () => H.refresh() }]),
      { label: "Details", icon: "layers", items: H.detailsItems(A, { toolbar: true, extra: [
        { label: "Copy link", icon: "link", onSelect: () => navigator.clipboard?.writeText(`${origin()}/a/${enc(A.id)}${D.info.tabs.length > 1 ? `#tab=${enc(D.tab)}` : ""}`).then(() => toast("Link copied")) },
        { label: "Open chat", icon: "chat", onSelect: () => ctx.chat()?.open("") },
      ] }) },
      "-",
      { label: "Delete", icon: "trash", danger: true, onSelect: () => H.remove() },
    ];
    openMenu(anchor, items);
  }
}

const TEXT_OK = (b) => b && b.inl;
// A range over the letters start..end of an element's words, or null.
function textRange(el, start, end) {
  if (!el) return null;
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), r = document.createRange();
  let pos = 0, a = null;
  for (let t = w.nextNode(); t; t = w.nextNode()) {
    const n = t.data.length;
    if (!a && start <= pos + n) { r.setStart(t, start - pos); a = t; }
    if (a && end <= pos + n) { r.setEnd(t, end - pos); return r; }
    pos += n;
  }
  return null;
}
// Where q is in p, any case: [start, length] in p itself (lower-casing first can change a string's length: İ, ẞ).
// o.case: only in the same case; o.whole: only as a whole word (not "cat" in "concatenate").
export function matchesIn(p, q, o = {}) {
  const out = [];
  if (!q) return out;
  const lit = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(o.whole ? `(?<![\\p{L}\\p{N}_])${lit}(?![\\p{L}\\p{N}_])` : lit, `g${o.case ? "" : "i"}u`);
  for (let m; (m = re.exec(p)); ) { if (!m[0].length) { re.lastIndex++; continue; } out.push([m.index, m[0].length]); }
  return out;
}
