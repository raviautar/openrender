// OpenRender artifact page: the two bars around an artifact, and the artifact itself (a design canvas or a
// whiteboard), with comments pinned on it and a chat with the agent beside it.
// Live from /api/events.

import { importItems } from "./design-files.js";
import { systemItem, systemRow, newLookItem, chartColoursItem, defaultItem, readDefaults } from "./ds-choose.js";
import { setSystemUsed } from "./system-use.js";
import { initBroken } from "./broken.js";
import { guardLinkDrops } from "./link-drop.js";
import { api, onEvents, icon, inkOf, typeMark, esc, decoded, openMenu, confirmDialog, toast, whenUsed, TYPES, oneOf, openNewMenu, alsoNew, leaveOut, relTime, noteChanged, SHOWN_VERSION, touchOnly } from "./ui.js";
import { createThreads, statusOf } from "./threads.js";
import { initChat } from "./chat.js";
import { initFind, boardWords } from "./find.js";
import { openShare, exportItems, exportPng, serverInfo } from "./share.js";
import { turnItems } from "./turn-menu.js";
import { openShortcuts, asksShortcuts, guidesOn, setGuides, pressed, K, IS_MAC } from "./keys.js";
import { bindPalette, openPalette } from "./palette-key.js";
import { saveName, withName, renamed } from "./names.js";
import { initTimer } from "./timer.js";
import { copiedWords } from "./render-call.js";
import { initPhoneBar } from "./phone-bar.js";
import { tellSelected } from "./tell-selected.js";
import { countView, handoffItem, detailsItems, initToolbarToggle, loadStorage } from "./details.js";
import { initVersions } from "./versions.js";
import { installItems, initApp, serverState, lookForNewer } from "./install.js";
import { initNotices } from "./notices.js";
import { initRelated } from "./together.js";
import { initTabs, initMaking } from "./tabs.js";
import { ownIcon, ownIconUrl } from "./render-icon.js";
import { initFullScreen, canFill } from "./full-screen.js";
import { hereNow, signFrom, askedHere } from "./said.js";
import { knowing, newsOf } from "./known.js";
import { firstAnswers } from "./first-answers.js";

const $ = (s) => document.querySelector(s);
const id = decoded(location.pathname.split("/")[2] || "");
// ?export: the page alone, for the server's picture of it (lib/export.mjs).
const EXPORTING = new URLSearchParams(location.search).has("export");
// ?embed=1: the page alone, for a picture of it: a dashboard's or a code render's card, the one that goes with a link
// (lib/thumbs.mjs).
const BARE = new URLSearchParams(location.search).get("embed") === "1";
// ?find=<words>&cell=<B4>&near=<words around them>: opened from a search (lib/search.mjs), at the match.
const FOUND = (() => {
  const u = new URL(location.href), q = u.searchParams.get("find");
  if (!q) return null;
  const out = { q, cell: u.searchParams.get("cell"), near: u.searchParams.get("near") };
  const m = /^#(artboard|slide)-(.+)$/.exec(decoded(u.hash));
  if (m) out[m[1]] = m[2];
  // The link is for opening it once: a reload, or the address copied on, is the render itself.
  for (const k of ["find", "cell", "near"]) u.searchParams.delete(k);
  history.replaceState(null, "", u.pathname + u.search + u.hash);
  return out;
})();
let A = null;            // the artifact
// Where Home goes: "/" here, Your renders on the hosted site (its /api/info says so with home).
let HOME = "/", HOSTED = false;
// What this page has read of the render on the hosted site, told by the site's answers, its own saves' among them.
const known = knowing(), news = newsOf(), READ_ALL_MS = 10 * 60e3;      // everything is read again this often, whatever the site says
let events = null, readAll = Date.now(), readingRev = null, opened = false;
// His other windows on the site hear of a save at once, in the browser itself: after a quiet while they ask only rarely.
const windows = typeof BroadcastChannel === "function" ? new BroadcastChannel("or-saved") : null;
if (windows) windows.onmessage = () => events?.now(5000);
// The answers the hosted site sent with the page, until something is written.
const first = firstAnswers();
known.read(first.rev);
{ const plain = window.fetch; window.fetch = async function (...a) { const kept = first.take(...a); if (kept) return kept; const r = await plain.apply(this, a); const did = known.answered(r.headers?.get?.("x-openrender-rev"), a[0]); if (did) windows?.postMessage(id); if (did === "to read") events?.now(0); return r; }; }
let FIRST_READ = false;  // nobody had opened this render before this page (agent-live.js: no card for how it came)
let OPENED_AS = null;    // whose account the page was opened with, {id, email}, when /api/info says (the hosted site)
fetch("/api/info").then((r) => r.json()).then((i) => {
  HOSTED = !!i.hosted;
  leaveOut(i.not);
  OPENED_AS = i.user?.id ? i.user : null;
  if (typeof i.home === "string" && i.home.startsWith("/")) HOME = i.home;
  for (const a of document.querySelectorAll("[data-home]")) a.setAttribute("href", HOME);
}).catch(() => {});
let design = null;       // the design or whiteboard module, once loaded
let storageSoon = 0;     // a fresh look at what the render saved, after it changed
let threads = null;      // comments and chat (threads.js)
let comments = null, chat = null, panel = null, find = null, timer = null;
let live = null;         // an agent at work, and undoing what it did (agent-live.js)
let together = null;     // what it was made from, what was made from it, what its agent session made (together.js)
const chatHost = { onPanel: (n) => onPanel(n), title: () => A.title, notify: () => notices?.item()[0], tour: (...m) => design?.tour?.(...m) };
let notices = null;                  // a notice from the computer when an agent is done (notices.js)
let tabs = null, making = null;      // the renders open in this browser tab, and the note while an agent makes it (tabs.js)
let full = null;         // full screen (full-screen.js)
let versions = null;     // the version history of a design, a whiteboard or a deck (versions.js)

// Parts a kind uses but doesn't need before it can be read and typed in: comments with their pins (designs, whiteboards,
// slides, code and motion; a doc and a sheet have their own), the side panel (designs, whiteboards, slides) and what
// agents changed (every kind). Not in the page's first script: each is asked for once the kind is known, alongside its
// own, so it is in a moment later, and a doc or a sheet never loads the two it doesn't use. A press on a part's button
// or key before it is in is kept and done once it is (held). A tab left open gets them all in its first seconds.
const PARTS = { comments: () => import("./comments.js"), panel: () => import("./panel.js"), live: () => import("./agent-live.js") };
const parts = {};
const part = (name) => (parts[name] ??= PARTS[name]().catch((e) => { delete parts[name]; throw e; }));
// Until ready resolves, a click on button and a key that does what it does are kept, then done (one each, the last).
function held(ready, { button = null, key = null } = {}) {
  let done = false, clicked = false, keyed = null;
  const onClick = (e) => { if (done) return; e.preventDefault(); e.stopImmediatePropagation(); clicked = true; };
  const onKey = (e) => {
    if (done || e.isComposing || !key?.test(e) || e.target.closest?.("input, textarea, select, [contenteditable], dialog")) return;
    e.preventDefault(); e.stopImmediatePropagation(); keyed = e;
  };
  button?.addEventListener("click", onClick, true);
  if (key) document.addEventListener("keydown", onKey, true);
  return ready.then((v) => { done = true; button?.removeEventListener("click", onClick, true); document.removeEventListener("keydown", onKey, true); return { v, clicked, keyed }; }, (e) => { done = true; throw e; });
}

for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon, Number(el.dataset.size) || 16);
// An export is light, whatever the computer that takes it prefers.
if (EXPORTING) { document.body.classList.add("exporting", ...(new URLSearchParams(location.search).has("paper") ? ["paper"] : [])); document.documentElement.dataset.theme = "light"; }

start().catch((e) => showGone("Couldn't open this render", `Reload the page to try again. It said: ${e.message}`)).finally(() => { opened = true; document.body.classList.remove("opening"); });

// The render as it is on the server now; on the hosted site, which asks every few seconds, only when it changed.
// at: the render's updatedAt as just read; a design or a whiteboard reads itself again only once that has moved on.
const reread = (at) => (HOSTED && design?.refreshIfChanged ? design.refreshIfChanged(at) : design?.refresh());

async function start() {
  try {
    A = await api.get(id);
  } catch (e) {
    showGone("Nothing here", `There's no render at this address. It may have been deleted${HOSTED ? "" : ": look in the Trash"}.`);
    return;
  }
  FIRST_READ = !A.openedAt;      // (read before this open is counted: nobody had opened it before)
  renderBar();
  if (SHOWN_VERSION) return startVersionView();
  if (A.type === "data" && (EXPORTING || BARE)) {
    document.body.classList.add("exporting");
    document.documentElement.dataset.theme = "light";
    design = await (await import("./dash.js")).startDash(A, { bare: true, hosted: () => HOSTED });
    return;
  }
  // A code render's picture: the render alone, and what its run says goes to the agent as from any open page.
  if (A.type === "code" && (EXPORTING || BARE)) {
    document.body.classList.add("exporting");
    document.documentElement.dataset.theme = new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light";
    design = await (await import("./code.js")).startCode(A, { bare: true });
    return;
  }
  if (EXPORTING) {
    if (A.type === "design") { design = await import("./design.js"); await design.startDesign(A); }
    else if (A.type === "whiteboard") { design = await import("./whiteboard.js"); await design.startWhiteboard(A, {}); }
    document.fonts.ready.then(() => { document.body.dataset.ready = "1"; });
    return;
  }
  bindBar();
  systemId = A.designSystem || null;
  if (systemId && !BARE && !A.readOnly && (A.type === "design" || A.type === "slides")) readSystem().then(setSystemUsed, () => {});
  // a picture of it: light, without the bars, no visit, and nothing to wait for that never ends
  if (BARE) { document.body.classList.add("picture"); document.documentElement.dataset.theme = "light"; } else countView(id);
  loadStorage(id);
  try { const c = JSON.parse(sessionStorage.getItem("oa-copied") || "null"); if (c?.id === id) { sessionStorage.removeItem("oa-copied"); toast(c.says, { ms: c.ms || 6000 }); } } catch {}
  if (!BARE) {
    initApp(A);
    notices = initNotices({ A, hosted: HOSTED, toast, open: (n) => { location.hash = n.chat ? "#chat" : n.thread ? `#comment-${encodeURIComponent(n.thread)}` : ""; } });
    A.installItems = () => [...(HOSTED ? [] : installItems(A)), ...notices.item()];
  }
  if (!BARE) { together = initRelated(A, { home: () => !HOSTED, changed: renderUsed }); A.related = () => together.items(); A.relatedCount = () => together.count(); }
  if (!BARE) { tabs = initTabs(A); making = initMaking(A, () => design); }
  if (A.type !== "design-system" && A.type !== "code" && A.type !== "motion") initToolbarToggle(A.type);
  threads = createThreads(id);
  if (!BARE) events = onEvents(onEvent, (says) => {
    // The hosted site comes by here every few seconds and says what there is to read (viewer/known.js): other renders of
    // theirs that changed (the design system, a sheet a page draws from), and whether anybody else wrote in this one. A
    // part that was in the middle of an edit then looks for itself now.
    const { changed, made } = says.others ? news(says.others) : { changed: [], made: true };
    for (const other of changed) onEvent({ type: "changed", id: other });
    if (made) tabs?.check();
    if (known.has(says.rev) && Date.now() - readAll < READ_ALL_MS) return void reread(A.updatedAt);
    if (HOSTED && says.rev != null && says.rev === readingRev) return;      // on its way already: a sign and the clock came together
    readingRev = says.rev;
    first.over();
    const was = A.updatedAt, ready = opened;
    const read = Promise.all([reloadMeta().then((ok) => {
      making?.check(A);
      // what agents changed is read when something did
      if (!HOSTED || A.updatedAt !== was) live?.load();
      return Promise.resolve(reread(A.updatedAt)).then(() => ok);
    }), threads.load()]);
    timer?.load();
    if (HOSTED) read.then(([ok, there]) => { if (ok && there !== false && ready) { known.read(says.rev); readAll = Date.now(); } }, () => {}).then(() => { if (readingRev === says.rev) readingRev = null; });
    return read;
  }, (there, says) => {
    if (!HOSTED) serverState(there); else if (there) lookForNewer();
    // written while the page was on its way here: what is still to be read is read from the server, the rest at the next hello
    if (says?.rev != null && !known.has(says.rev)) first.over();
  }, { of: id });
  // Share keeps its place in the bar while the artifact loads, so the buttons beside it don't jump when it shows.
  const shareBtn = $("#share-btn");
  if (TYPES[A.type]) { shareBtn.hidden = false; shareBtn.style.visibility = "hidden"; }
  // The parts this kind uses, asked for now beside its own script (a whiteboard's side panel, with the inspector it
  // brings, waits until the board is up: on a slow line it would hold the board back).
  if (["design", "whiteboard", "slides", "code", "motion"].includes(A.type)) part("comments").catch(() => {});
  if (A.type === "design" || A.type === "slides") part("panel").catch(() => {});

  if (A.type === "design") {
    design = await import("./design.js");
    await design.startDesign(A, { hosted: HOSTED });
    const host = design.commentHost(), D = design.editorApi;
    startTalk(host);
    design.hooks.comment = (key) => talk.then((c) => c.commentOn(key));
    design.hooks.commentAt = (w) => talk.then((c) => c.commentAt(w));
    design.hooks.ask = (what) => chat.open(typeof what === "string" ? what : aboutText(what, host));
    tellSelected(A, () => {
      const I = D.inside?.state, b = I?.active && I.run != null && I.file && D.canvas?.boards?.[I.file];
      if (b) return pickedIn(D.inside, `in the artboard ${b.title || I.file} (${I.file})`);
      return namesCut(window.openRender?.selection || [], host);
    });
    design.hooks.commentElement = (file, x, y, element) => talk.then((c) => c.commentOnElement(file, x, y, element));
    design.hooks.exportBoard = (file) => exportPng(A.id, { board: file }, `${file}.png`);
    design.hooks.setThumbnail = (file) => setThumbnail(file);
    sidePanel(() => ({ kind: "design", D }), {
      onPanel, duplicate, exportBoard: design.hooks.exportBoard,
      ask: (text) => chat.open(text), systemChanged: () => systemSoon(0),
    });
    find = initFind({ search: (q) => findInDesign(q, D) });
    showBroken(design);
  } else if (A.type === "whiteboard") {
    await threads.load();
    design = await import("./whiteboard.js");
    await design.startWhiteboard(A, { user: threads.state.user?.name || "You" });
    const host = design.commentHost();
    startTalk(host);
    design.hooks.comment = (key) => talk.then((c) => c.commentOn(key));
    design.hooks.ask = (keys) => chat.open(aboutText(keys, host));
    tellSelected(A, () => namesCut((window.openRender?.selection || []).map((k) => "i:" + k), host));
    sidePanel(() => design.panelHost(), { onPanel });
    timer = initTimer(A, { readOnly: A.readOnly });
    find = initFind({
      search: async (q) => design.findIn(q).map((h) => ({ label: h.words, pageName: h.pageName, go: () => design.showFound(h.id) })),
    });
  } else if (A.type === "slides") {
    const mod = await import("./slides.js");
    design = await mod.startSlides(A, {});
    const host = design.commentHost();
    startTalk(host);
    design.hooks.commentElement = (file, x, y, element) => talk.then((c) => c.commentOnElement(file, x, y, element));
    design.hooks.ask = (text) => chat.open(text);
    tellSelected(A, () => { const on = design.pickedOn?.(); return on ? pickedIn(on.inside, `on slide ${on.n} (${on.id})`) : []; });
    design.hooks.setThumbnail = (file) => setThumbnail(file, "This slide is the thumbnail now");
    sidePanel(() => design.panelHost(), { onPanel, duplicate, ask: (text) => chat.open(text), systemChanged: () => systemSoon(0) });
    find = initFind({ search: (q) => design.findIn(q), replace: A.readOnly ? null : (q, w, all, hit) => design.replaceIn(q, w, all, hit) });
    showBroken(design);
  } else if (A.type === "doc") {
    // The doc's words are fetched while its code loads: the page doesn't wait on one request after another before
    // showing the text (it shows the title alone meanwhile).
    const docBase = `/api/artifacts/${encodeURIComponent(A.id)}/doc`;
    const getJson = (u) => fetch(u).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
    const docInfo = getJson(docBase);
    const firstTab = docInfo.then((i) => {
      if (/^#comment-/.test(location.hash)) return null;
      let want = new URLSearchParams(location.hash.slice(1)).get("tab");
      if (!want) try { want = localStorage.getItem(`oa-doc-tab-${A.id}`); } catch {}
      const t = i.tabs?.find((x) => x.id === want) || i.tabs?.[0];
      return t ? getJson(`${docBase}/tabs/${encodeURIComponent(t.id)}`) : null;
    });
    docInfo.catch(() => {}); firstTab.catch(() => {});
    const [, mod, sInfo] = await Promise.all([threads.load(), import("./doc.js"), serverInfo()]);
    $("#chat-btn").hidden = false;
    chat = initChat(threads, chatHost);
    design = await mod.startDoc(A, {
      threads, onPanel, chat: () => chat, info: sInfo, prefetch: { info: docInfo, tab: firstTab },
      renamed: (a) => { Object.assign(A, a); renderBar(); },
    });
    if (A.designSystem) systemSoon(0);
    tellSelected(A, () => design.selectedWords());
    // (Match case and Whole words, as in Word; Google Docs has Match case)
    find = initFind({ search: (q, o) => design.findIn(q, o), replace: A.readOnly ? null : (q, w, all, hit, o) => design.replaceIn(q, w, all, hit, o), closed: () => design.refocus?.(), placeholder: "Find in the doc", setup: { toggles: [["case", "Match case"], ["whole", "Whole words"]] } });
  } else if (A.type === "sheet") {
    await threads.load();
    const mod = await import("./sheet.js");
    $("#chat-btn").hidden = false;
    chat = initChat(threads, chatHost);
    design = await mod.startSheet(A, { threads, onPanel, chat: () => chat, renamed: (a) => { Object.assign(A, a); renderBar(); } });
    if (A.designSystem) systemSoon(0);
    tellSelected(A, () => design.selectedWords?.() || []);
    find = initFind({
      search: async (q, o) => design.findIn(q, o), replace: A.readOnly ? null : design.replaceIn, after: design.findAfter, opened: () => design.findOpened?.(), closed: () => design.refocus?.(), placeholder: "Find in the sheet",
      setup: { scopes: [["all", "All tabs"], ["tab", "This tab"], ["sel", "Selection"]], toggles: [["matchCase", "Match case"], ["whole", "Whole cell"], ["formulas", "In formulas"]] },
    });
  } else if (A.type === "data") {
    await threads.load();
    const mod = await import("./dash.js");
    $("#chat-btn").hidden = false;
    chat = initChat(threads, chatHost);
    design = await mod.startDash(A, { threads, onPanel, hosted: () => HOSTED, chat: () => chat, renamed: (a) => { Object.assign(A, a); renderBar(); } });
    tellSelected(A, () => design.selectedWords());
    find = initFind({ search: (q) => design.findIn(q) });
    showBroken(design);
  } else if (A.type === "design-system") {
    await threads.load();
    const mod = await import("./ds.js");
    $("#chat-btn").hidden = false;
    chat = initChat(threads, chatHost);
    design = await mod.startDs(A, { threads, onPanel, chat: () => chat, renamed: (a) => { Object.assign(A, a); renderBar(); } });
    find = initFind({ search: (q) => design.findIn(q) });
  } else if (A.type === "code") {
    await threads.load();
    const mod = await import("./code.js");
    design = await mod.startCode(A, { threads, chat: () => chat, comments: () => comments, versions: () => versions, newMenu: openNewMenu, renamed: (a) => { Object.assign(A, a); renderBar(); } });
    startTalk(design.commentHost());
    tellSelected(A, () => design.selectedWords());
    find = { open: (q) => design.find(q, q && FOUND?.near) };
  } else if (A.type === "motion") {
    await threads.load();
    design = await (await import("./motion.js")).startMotion(A, { bare: BARE, threads, chat: () => chat, comments: () => comments, versions: () => versions, newMenu: openNewMenu });
    startTalk(design.commentHost());
    tellSelected(A, () => design.selectedWords());
    find = initFind({ search: (q) => design.findIn(q) });
  } else {
    showStageMessage("This needs a newer OpenRender", "It was made in a version that knows this kind of render. Update OpenRender to open it; nothing of it is lost.");
  }
  if (design) {
    shareBtn.hidden = false;
    shareBtn.style.visibility = "";
    shareBtn.addEventListener("click", share);
  } else shareBtn.hidden = true;
  if (design && !A.readOnly && ["design", "whiteboard", "slides", "code", "motion"].includes(A.type)) versions = initVersions(A, { onPanel, where: versionHash, onRestored: () => live?.restored?.() });
  // A page's own line can open it ("Version history has it"): oa-versions.
  document.addEventListener("oa-versions", () => versions?.open());
  if (design) part("live").then((m) => { live = m.initAgentLive(A, { design, firstRead: FIRST_READ, comments: agentTalk, reread: async () => { if (HOSTED) await reread(); } }); if (HOSTED && !BARE) listenSigns(A.id, (e) => { live?.onEvent(e); notices?.sign(e); events?.now(); }); }).catch((e) => console.error("what agents changed:", e));
  if (design && canFill(A.type) && !BARE) full = initFullScreen(A.type);
  if (FOUND && find) showFound();
  if (BARE) document.fonts.ready.then(() => { document.body.dataset.ready = "1"; });
}

// Opened from a search: the find bar holds its words, and the page is at the match it was opened for. A dashboard's
// words are drawn a moment later, from its data.
function showFound() {
  const flat = (s) => String(s || "").replace(/[\s·￼]+/g, " ").trim().toLowerCase();   // a table's cells are joined one way there, another here
  const near = flat(FOUND.near);
  const score = (h) => (near && flat(h.label).includes(near) ? 4 : 0)
    + (FOUND.cell && String(h.label).startsWith(`${FOUND.cell}: `) ? 2 : 0)
    + ((FOUND.artboard && h.file === FOUND.artboard) || (FOUND.slide && h.slide === FOUND.slide) ? 2 : 0);
  find.open(FOUND.q, { score, tries: A.type === "data" ? 8 : 1 });
}

// ?version=<v>: this page in versions.js's frame, showing that version read-only.
async function startVersionView() {
  // The page asked for, read before the design opens (it puts the page it shows in the address).
  const want = decoded(location.hash || "").match(/^#page-(.+)$/)?.[1];
  document.body.classList.add("version-view");
  A.readOnly = true;
  if (A.type === "design") { design = await import("./design.js"); await design.startDesign(A); }
  else if (A.type === "whiteboard") { design = await import("./whiteboard.js"); await design.startWhiteboard(A, {}); }
  else if (A.type === "slides") design = await (await import("./slides.js")).startSlides(A, { readOnly: true });
  else if (A.type === "code") design = await (await import("./code.js")).startCode(A, { version: SHOWN_VERSION });
  else if (A.type === "motion") design = await (await import("./motion.js")).startMotion(A, { version: SHOWN_VERSION });
  else showStageMessage("No versions here", "This kind of render shows its versions in its own version history.");
  // It opens on the page shown now; a page made since wasn't there yet, so say why another one shows.
  if (want && A.type === "design" && design?.editorApi?.pageId && design.editorApi.pageId !== want) toast("That page wasn't in this version yet");
}

// Where an earlier version opens: the page or the slide shown now.
function versionHash() {
  if (A.type === "design") {
    // the page shown, and where on it (design.js viewFromAddress): the version opens there too
    const D = design?.editorApi, st = D?.stage;
    if (!D?.pageId) return "";
    // (the width left of the history panel, which lies over the stage: the version is shown there)
    const w = st?.clientWidth - (document.querySelector(".vh-panel")?.getBoundingClientRect().width || 0);
    const view = D.S && w > 0 ? `&view=${[D.S.z, D.S.tx, D.S.ty, w, st.clientHeight].map((n) => Math.round(n * 1000) / 1000).join(",")}` : "";
    return `${view}#page-${encodeURIComponent(D.pageId)}`;
  }
  if (A.type === "whiteboard") { const p = window.openRender?.view?.page; return p ? `#page-${encodeURIComponent(p)}` : ""; }
  if (A.type === "motion") return design?.at?.() || "";
  if (A.type === "code") return `#view=${design?.view?.() || "preview"}`;
  if (A.type === "slides") { const s = design?.current?.(); return s ? `#slide-${encodeURIComponent(s.id || s)}` : ""; }
  return "";
}

// The panel on an artboard, a slide or a dashboard whose script threw (broken.js). on: the kind's own page.
function showBroken(on) {
  const b = on.broken?.();
  if (!b || SHOWN_VERSION || new URLSearchParams(location.search).has("export")) return;
  // The panels end above the bottom tool bar: below its top the bar would hide their buttons.
  const area = () => {
    const a = b.area(), tb = document.querySelector("#toolbar"), t = tb && !tb.hidden && tb.offsetHeight ? tb.getBoundingClientRect().top - 8 : Infinity;
    return { ...a, h: Math.max(0, Math.min(a.y + a.h, t) - a.y) };
  };
  b.follow(initBroken({ parts: b.parts, area, readOnly: !!A.readOnly, ask: (text) => chat.open(text) }));
}

// ---------- comments, chat and the side panel: one panel on the right at a time

function onPanel(which) {
  if (which !== "history") versions?.close();
  if (which !== "chat") chat?.close();
  if (which !== "comments") comments?.closePanel();
  if (which !== "side") panel?.close();
  if (which !== "comments" && which !== "history") design?.closePanels?.();
}

// The comment an agent's change came with: the latest one still open whose last words are that agent's, written
// while it worked (or just before). -> {asks, open()} or null (agent-live.js)
function agentTalk(c) {
  const from = Date.parse(c.startedAt || c.at) - 120000;
  let best = null;
  for (const t of threads?.comments?.() || []) {
    const m = t.messages?.at(-1);
    if (t.resolved || m?.author?.kind !== "agent" || m.author.name !== c.agent?.name || !(Date.parse(m.at) >= from)) continue;
    if (!best || Date.parse(m.at) > Date.parse(best.m.at)) best = { t, m };
  }
  if (!best) return null;
  const tid = best.t.id;
  return { asks: statusOf(best.t) === "asks", open: () => { talk?.then((cm) => cm.focusThread(tid)).catch(() => {}); } };
}

let talk = null;          // comments.js's comments once in (startTalk)
function startTalk(host) {
  $("#comments-split").hidden = false;
  $("#chat-btn").hidden = false;
  chat = initChat(threads, chatHost);
  const kind = host.kind || "design";
  talk = held(part("comments"), { button: $("#comments-btn"), key: { test: (e) => !e.metaKey && !e.ctrlKey && !e.altKey && pressed(kind, e).has("comment") } }).then(({ v, clicked, keyed }) => {
    // An agent's answer under a comment on an artboard opens what it changed there (agent-live.js changeFor).
    host.changeOf = (board, at) => live?.changeFor(`b:${board}`, Date.parse(at)) || null;
    host.seeChange = (board, at) => { const cid = host.changeOf(board, at); if (cid) live.openChanges(cid, { key: `b:${board}` }); };
    // An agent's first change to the board after at: before it, what a comment left then was on.
    host.changeSince = (board, at) => live?.changeSince?.(`b:${board}`, at) || null;
    host.seeSince = (board, at) => { const cid = host.changeSince(board, at); if (cid) live.openChanges(cid, { key: `b:${board}` }); };
    comments = v.initComments(host, threads, { onPanel, title: () => A.title });
    if (clicked || keyed) comments.setMode(true);
    return comments;
  });
  talk.catch((e) => toast(`Comments couldn't load: ${e.message}. Reload the page to see them.`, { error: true, ms: 10000 }));
}

// The side panel, once panel.js is in; a press on its button before then opens it then.
function sidePanel(host, opts) {
  const ready = held(part("panel"), { button: $("#panel-btn") }).then(({ v, clicked }) => {
    panel = v.initPanel(host(), opts);
    if (clicked) panel.open();
    return panel;
  });
  if (design?.hooks) design.hooks.openPanel = (tab) => ready.then((p) => p.open(tab));
  ready.catch((e) => toast(`The side panel couldn't load: ${e.message}. Reload the page to use it.`, { error: true, ms: 10000 }));
}

// ---------- find: a design's titles, notes and boards' words; a whiteboard's items

// Every page: this one first, then the others in order; on each, top to bottom, then left to right.
async function findInDesign(q, D) {
  const needle = q.toLowerCase();
  const c = D.canvas, pages = c.pages, many = pages.length > 1;
  const here = D.pageId;
  // Switch to the page a match is on before showing it.
  const onPage = (pid) => { if (D.pageId !== pid) { D.inside?.exit(); D.go(pid); } };
  const perPage = new Map(pages.map((p) => [p.id, []]));
  for (const [nid, n] of Object.entries(c.notes)) {
    if (!n || !n.text || !String(n.text).toLowerCase().includes(needle)) continue;
    const pid = D.pageOf(n);
    perPage.get(pid)?.push({ label: n.text, y: n.y, x: n.x, page: pid, go: () => {
      onPage(pid);
      D.inside?.exit();
      D.E.select(["n:" + nid]);
      const b = D.E.boundsOf("n:" + nid);
      // Readable (60% at least), but never bigger than the view: a wide title note shows whole.
      const st = document.getElementById("stage"), vw = st?.clientWidth || innerWidth, vh = st?.clientHeight || innerHeight;
      if (b) window.openRender.centerOn(b.x + b.w / 2, b.y + b.h / 2, Math.min(Math.max(D.z, 0.6), (vw - 80) / b.w, (vh - 200) / b.h));
    } });
  }
  const boards = pages.flatMap((p) => D.boardsFor(p.id).map((x) => ({ ...x, page: p.id })));
  const texts = await Promise.all(boards.map(async ({ file }) => {
    try { const r = await fetch(D.boardUrl(file)); return r.ok ? await r.text() : ""; } catch { return ""; }
  }));
  boards.forEach(({ file, b, page }, i) => {
    // The board's own name: found, it is selected and shown.
    const name = b.title || file.replace(/\.dc\.html$/, "");
    if (name.toLowerCase().includes(needle)) {
      perPage.get(page)?.push({ label: name, file, y: b.y, x: b.x, page, name: true, go: () => {
        onPage(page);
        D.inside?.exit();
        D.showBoard(file);
        D.E.select(["b:" + file]);
      } });
    }
    if (!texts[i]) return;
    for (const w of boardWords(texts[i])) {
      if (!w.words.toLowerCase().includes(needle)) continue;
      perPage.get(page)?.push({ label: `${b.title || file}: ${w.words}`, file, y: b.y, x: b.x, page, go: async () => {
        onPage(page);
        D.E.select([]);
        D.showBoard(file);
        await D.inside.selectSrc(file, w.src);
      } });
    }
  });
  const nameOf = (pid) => pages.find((p) => p.id === pid)?.name || "";
  const order = [here, ...pages.map((p) => p.id).filter((id) => id !== here)];
  const all = order.flatMap((pid) => (perPage.get(pid) || [])
    .sort((a, b) => (Math.abs(a.y - b.y) > 200 ? a.y - b.y : a.x - b.x))
    .map((h) => ({ ...h, pageName: many ? nameOf(pid) : null })));
  // A board named so first, on whichever page: on forty boards, "Desk" is most likely the board called Desk, not
  // the words "the library desk" on a board two pages before it.
  return [...all.filter((h) => h.name), ...all.filter((h) => !h.name)];
}

document.addEventListener("keydown", (e) => {
  const keys = find && !document.body.classList.contains("vh-viewing") ? pressed(A.type, e) : null;
  if (!keys || !(keys.has("find") || keys.has("replace"))) return;
  e.preventDefault();
  find.open(null, { replace: keys.has("replace") });
}, true);

// ---------- share and export

function exportCtx() {
  if (A.type === "doc") return { type: "doc", docItems: (info) => design.exportItems(info) };
  if (A.type === "sheet" || A.type === "data" || A.type === "design-system" || A.type === "code" || A.type === "motion") return { type: "doc", docItems: () => design.exportItems() };
  if (A.type === "slides") return { type: "slides", id: A.id, slide: () => design.current?.() || null };
  const D = A.type === "design" ? design.editorApi : null;
  return {
    type: A.type,
    id: A.id,
    // While a board plays, the screen on show is what is exported (its page too: a link may have gone to another).
    page: () => {
      if (!D) return window.openRender?.view?.page;
      const b = D.play?.file && D.canvas.boards[D.play.file];
      return b ? D.pageOf(b) : D.pageId;
    },
    board: () => {
      if (!D) return null;
      if (D.play?.file) return D.play.file;
      if (D.playing?.()) return D.playing();      // played on the design: the screen it shows now
      if (D.inside?.active) return D.inside.state.file;
      const sel = D.E.selection().filter((k) => k.startsWith("b:"));
      return sel.length === 1 ? sel[0].slice(2) : null;
    },
    playing: () => !!D?.play?.file,
    saved: () => design?.settled?.(),
    picked: () => (A.type === "whiteboard" ? window.openRender?.selection || [] : []),
    boards: () => (D && !D.inside?.active && !D.play?.file ? D.E.selection().filter((k) => k.startsWith("b:")).map((k) => k.slice(2)) : []),
    png: (what, name) => exportPng(A.id, what, name),
  };
}

async function share() {
  const pub = (await (await fetch("/api/info").catch(() => null))?.json().catch(() => null)) || {};
  const base = pub.publicUrl || location.origin;
  // A doc with tabs shares the tab being read, as a heading link does; a design shares the screen played or the page.
  const tab = A.type === "doc" && design?.tabCount?.() > 1 ? design.currentTab?.() : null;
  const at = tab ? `#tab=${encodeURIComponent(tab)}` : /^#(play|page)-/.test(location.hash) ? location.hash : "";
  openShare({ title: A.title, link: `${base}/a/${encodeURIComponent(A.id)}${at}`, exportCtx: exportCtx() });
}

// "About Artboard 1, Home: " for the selection, to start a chat message with.
function aboutText(keys, host) {
  const names = namesOf(keys, host);
  if (!names.length) return "";
  const list = names.length > 4 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : names.join(", ");
  return `About ${list}: `;
}
// What these keys are, in words: "the sticky “Fees?”", an artboard's title. ids: with each one's id after it.
function namesOf(keys, host, { ids = false } = {}) {
  const names = [];
  for (const k of keys) {
    const name = k.slice(2), was = names.length;
    if (k.startsWith("b:")) names.push(`${ids ? "the artboard " : ""}${host.board(name)?.title || name}`);
    else if (k.startsWith("i:")) {
      const it = host.item?.(name);
      if (!it) continue;
      const first = (it.text || "").split("\n")[0].trim();
      const kind = { sticky: "the sticky", text: "the text", shape: `the ${it.shape === "rect" || !it.shape ? "box" : it.shape}`, section: "the section", connector: "the arrow", stroke: "the drawing", sticker: "the sticker", image: "the picture" }[it.kind] || "the item";
      names.push(first ? `${kind} “${first.length > 40 ? first.slice(0, 40) + "…" : first}”` : kind);
    } else {
      const n = host.note(name);
      if (!n) continue;
      const first = (n.text || "").split("\n")[0].trim();
      const kind = { sticky: "the sticky", title1: "the text", rect: "the rectangle", oval: "the ellipse", arrow: "the arrow", line: "the line", pen: "the drawing", image: "the picture" }[n.kind] || "the note";
      names.push(first ? `${kind} “${first.length > 40 ? first.slice(0, 40) + "…" : first}”` : kind);
    }
    if (ids && names.length > was) names[names.length - 1] += ` (${name})`;
  }
  return names;
}

// An agent that changed the design system this render is on: the page looks at once, however long it has been quiet.
let signLink = null, systemHeard = null;
async function hearSystem() {
  const id = A?.uses?.id || null;
  if (!signLink || id === (systemHeard?.id ?? null)) return;
  systemHeard?.stop?.();
  const mine = systemHeard = { id };
  if (!id) return;
  try {
    const n = await fetch(`/api/artifacts/${encodeURIComponent(id)}/signs`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null));
    if (n?.topic && systemHeard === mine) mine.stop = signLink.also(n.topic, (e) => { const s = signFrom(e, id); if (s && s.state !== "reading") events?.now(); });
  } catch {}
}

// The site has no event stream: an agent's reads and doings ("Claude is reading", then "working") come over Supabase
// Realtime's broadcast on a name only this person's pages get (site/lib/supabase/host.mjs signs). Without it, nothing.
async function listenSigns(id, fn) {
  try {
    const n = await fetch(`/api/artifacts/${encodeURIComponent(id)}/signs`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null));
    if (n?.via !== "realtime" || !n.url || !n.key || !n.topic || typeof WebSocket !== "function") return;
    const { realtimeLink } = await import("./talk.js");
    // (and an agent's instance asking where he is: answered from what this page last said, viewer/said.js)
    const link = realtimeLink({ url: n.url, key: n.key, topic: n.topic, track: true });
    link.on((e) => {
      // The channel is public: its name is the lock. Only what the server sends is taken, rebuilt, never passed on as it came.
      const sign = signFrom(e, id);
      if (sign) fn(sign);
      else if (askedHere(e)) link.send({ type: "here", q: e.q, ...hereNow() });
    });
    signLink = link; systemHeard = null; hearSystem();
    // the name is a day's: the next day's is asked for when it runs out
    if (Number.isFinite(n.ttl) && n.ttl > 0) setTimeout(() => { link.close(); listenSigns(id, fn); }, Math.min(n.ttl, 86400000) + 2000 + Math.random() * 3000);
  } catch {}
}

// The elements picked in an artboard or on a slide, by name, and where that is.
function pickedIn(inside, where) {
  const all = inside.describeAll();
  return all.length > 20 ? [...all.slice(0, 19).map((w) => `${w} ${where}`), `and ${all.length - 19} more`] : all.map((w) => `${w} ${where}`);
}
// The first 19 by name with their ids, and how many more (⌘A on a big board is named in a moment, twice a second).
function namesCut(keys, host) {
  return keys.length > 20 ? [...namesOf(keys.slice(0, 19), host, { ids: true }), `and ${keys.length - 19} more`] : namesOf(keys, host, { ids: true });
}

// ---------- the top bar

function renderBar() {
  document.title = `${A.title} · OpenRender`;
  const mark = $("#type-mark");
  mark.hidden = false;
  mark.dataset.type = A.type;
  const own = ownIcon(A);
  mark.classList.toggle("own-icon", !!own);
  if (own) mark.textContent = own; else mark.innerHTML = icon(A.type, 16);
  mark.disabled = A.readOnly;
  mark.setAttribute("aria-label", A.readOnly ? oneOf(A) : `${oneOf(A)}: change its icon`);
  mark.dataset.tip = A.readOnly ? oneOf(A) : `${oneOf(A)}. Change its icon`;
  tabIcon(own);
  const btn = $("#title-btn"), text = $("#title-text");
  btn.hidden = A.readOnly;
  text.hidden = !A.readOnly;
  btn.textContent = text.textContent = A.title;
  btn.setAttribute("aria-label", `Rename “${A.title}”`);
  btn.dataset.tip = "Rename";
  const chip = $("#ro-chip");
  chip.hidden = !A.readOnly;
  if (A.readOnly) {
    const s = A.source || {};
    const when = s.pulledAt ? ` from ${s.pulledAt.replace("T", " ").slice(0, 16)}` : "";
    chip.dataset.tip = `This design is a copy${when}${s.version ? ` · version ${s.version}` : ""}. Duplicate it to edit.`;
  }
  $("#more-btn").hidden = false;
  if (A.type === "doc") design?.renamed?.(A.title);
  renderBase();
  renderSystem();
}

// The browser tab's icon and OpenRender's own tab: the page came with the one it had (lib/page-head.mjs); picked or taken
// off since, here or by an agent, they follow.
let tabMark;
function tabIcon(own) {
  const before = tabMark, el = document.querySelector('link[rel="icon"]');
  tabMark = own;
  if (before === undefined || own === before) return;
  if (el) { el.type = own ? "image/svg+xml" : "image/png"; el.href = own ? ownIconUrl(own) : `/viewer/icons/${A.type}-192.png`; }
  tabs?.again(A);
}
const pickItsIcon = async () => {
  if (A.readOnly) return;
  let P;
  try { P = await whenUsed(import("./icon-pick.js")); } catch (e) { toast(e.message, { error: true }); return; }
  P.changeIcon(A, (a) => { Object.assign(A, { icon: undefined }, a); renderBar(); });
};

// What a copy was made from, beside its title: a link while that one exists, its name alone once it's gone.
// A phone's bar has no room: there it's under Details in the ··· menu (details.js).
function renderBase() {
  let el = $("#based-on");
  const b = A.basedOn;
  if (!b) { el?.remove(); return; }
  if (!el) { el = document.createElement("span"); el.id = "based-on"; el.className = "based-on"; $(".title-wrap").after(el); }
  el.innerHTML = `Based on ${b.url ? `<a href="${esc(b.url)}">${esc(b.title)}</a>` : `<span>${esc(b.title)}</span>`}`;
  el.title = b.url ? "" : "The original was deleted";
}

// The design system it uses, by name, with a link to it; on a design system, the code it is synced from. A phone has both
// under Details in the ··· menu (details.js).
function renderSystem() {
  const u = A.uses, s = A.synced;
  hearSystem();
  let el = $("#uses-system");
  if (!u && !s) { el?.remove(); return; }
  if (!el) { el = document.createElement("span"); el.id = "uses-system"; el.className = "based-on"; ($("#based-on") || $(".title-wrap")).after(el); }
  el.innerHTML = u ? `Uses <a href="${esc(u.url)}">${esc(u.title)}</a>` : `Synced from ${esc(s.name)}`;
  el.title = u ? "The design system it uses" : `From the code folder ${s.name}${s.at ? `, synced ${relTime(s.at) === "now" ? "just now" : relTime(s.at)}` : ""}. Your edits here stay when it's synced again.`;
}

// On a design system: how many renders use it, and which. A change here shows in all of them.
function renderUsed() {
  const list = A.type === "design-system" ? together?.used() || [] : [];
  let el = $("#used-in");
  if (!list.length) { el?.remove(); return; }
  if (!el) {
    el = document.createElement("button");
    el.type = "button";
    el.id = "used-in";
    el.className = "text-btn based-on";
    el.setAttribute("aria-haspopup", "menu");
    el.title = "What you change here shows in all of them";
    el.addEventListener("click", () => openMenu(el, together.items("used"), { label: "Uses this design system" }));
    ($("#uses-system") || $("#based-on") || $("#together-btn") || $(".title-wrap")).after(el);
  }
  el.textContent = `Used in ${list.length} ${list.length === 1 ? "render" : "renders"}`;
}

function bindBar() {
  alsoNew(() => ["-", systemItem(), "-", ...importItems()]);
  initPhoneBar({ sheet: A.type === "sheet", history: () => design?.history });
  bindPalette(() => ({ here: A.id }));
  $("[data-home]").insertAdjacentHTML("afterend", `<button type="button" class="icon-btn" id="jump-btn" aria-label="Search every render" aria-haspopup="dialog" data-tip="Search every render  ${K("⌘K")}">${icon("search", 16)}</button>`);
  $("#jump-btn").addEventListener("click", () => openPalette({ here: A.id }));
  // The app on a phone's home screen has no browser bar: a back arrow before Home, only there and only with a page to go
  // back to (a link from another render, the list it was opened from).
  if ((matchMedia("(display-mode: standalone)").matches || navigator.standalone === true) && history.length > 1) {
    $("[data-home]").insertAdjacentHTML("beforebegin", `<button type="button" class="icon-btn" id="back-btn" aria-label="Back" data-tip="Back">${icon("back", 16)}</button>`);
    $("#back-btn").addEventListener("click", () => history.back());
  }
  $("#title-btn").addEventListener("click", startRename);
  $("#type-mark").addEventListener("click", pickItsIcon);
  A.iconItem = () => (A.readOnly ? [] : [{ label: "Icon…", iconHtml: inkOf(A, 16), onSelect: pickItsIcon }]);
  $("#more-btn").addEventListener("click", (e) => moreMenu(e.currentTarget));
  // Docs, sheets, dashboards and design systems add their own New ▾ beside ···; the rest get the same one here.
  if (A.type === "design" || A.type === "whiteboard" || A.type === "slides") {
    $("#more-btn").insertAdjacentHTML("afterend", `<button type="button" class="icon-btn" id="new-btn" aria-label="New" aria-haspopup="menu" data-tip="New">${icon("plus", 16)}</button>`);
    $("#new-btn").addEventListener("click", (e) => openNewMenu(e.currentTarget));
  }
}

async function moreMenu(anchor) {
  if ((A.type === "doc" || A.type === "sheet" || A.type === "data" || A.type === "design-system" || A.type === "code" || A.type === "motion") && design?.moreMenu) {
    const defaults = A.type === "design-system" && !A.readOnly ? await readDefaults() : null;
    return design.moreMenu(anchor, {
      systemItems: defaults ? [defaultItem(A, defaults)] : A.type === "motion" ? newLookItem(A, () => design.refresh()) : [],
      info: await serverInfo(), find: () => find?.open(), duplicate, togglePin, remove,
      refresh: () => design.refresh().then(() => toast("Refreshed")),
      fullItem: full?.item(),
      agentChanges: live?.has ? () => live.openChanges() : null,
      turnItems: (more) => [...turnItems(A, { chat: () => chat, ...more }), ...systemRow(A, anchor, () => systemSoon(0)), ...newLookItem(A, () => systemSoon(0))],
    });
  }
  // As on Claude: when, (our) Version history, Export and hand-off, Edit and View, then Pin, Rename,
  // Duplicate, Turn into (turn-menu.js), Refresh (not a deck), Details, and Delete.
  const items = [];
  const when = relTime(A.updatedAt);
  if (A.updatedAt) items.push({ head: `Edited ${when === "now" ? "just now" : when}` });
  if (versions) items.push({ label: "Version history", icon: "history", onSelect: () => versions.open() });
  if (live?.has) items.push({ label: "What agents changed", icon: "sparkle", onSelect: () => live.openChanges() });
  if (versions || live?.has) items.push("-");
  if (design) {
    const h = design.history;
    items.push({ label: "Export", icon: "download", items: await exportItems(exportCtx()) });
    const hand = handoffItem(A);
    if (hand) items.push(hand);
    items.push("-", {
      label: "Edit", icon: "undo", items: [
        { label: "Undo", hint: K("⌘Z"), disabled: !h?.canUndo, onSelect: () => h.undo() },
        { label: "Redo", hint: K("⇧⌘Z"), disabled: !h?.canRedo, onSelect: () => h.redo() },
        { label: "Find", hint: K("⌘F"), disabled: !find, onSelect: () => find?.open() },
      ],
    }, { label: "View", icon: "zoomIn", items: A.type === "slides" ? design.viewItems() : viewItems() });
    const voted = design.voteRows?.() || [];      // a whiteboard people voted on
    if (voted.length) items.push({ label: "Votes", icon: "sticker", items: [{ head: "Votes on this page" }, ...voted] });
    items.push("-");
  }
  items.push({ label: A.pinned ? "Unpin" : "Pin", icon: A.pinned ? "unpin" : "pin", onSelect: togglePin });
  if (!A.readOnly) items.push({ label: "Rename", icon: "edit", onSelect: startRename }, ...A.iconItem());
  items.push({ label: A.readOnly ? "Duplicate to edit" : "Duplicate", icon: "copy", onSelect: duplicate });
  if (design) items.push(...turnItems(A, { chat: () => chat, before: async () => design.settled?.() }), ...systemRow(A, anchor, () => systemSoon(0)), ...(A.type === "slides" ? [...newLookItem(A, () => systemSoon(0), async () => design.recolour(await readSystem())), ...await chartColoursItem(A, design)] : newLookItem(A, () => systemSoon(0))));
  if (design && A.type !== "slides" && !touchOnly()) items.push({ label: "Refresh", icon: "refresh", onSelect: () => design?.refresh().then(() => toast("Refreshed")) });
  if (design) items.push({ label: "Details", icon: "layers", items: detailsItems(A, { pins: { hidden: pinsHidden, set: hidePins }, toolbar: true,
    // Copy link and Open chat under Details, as in every other kind's ···
    extra: A.type === "slides" ? [{ label: "Copy link", icon: "link", onSelect: copyArtifactLink }, { label: "Open chat", icon: "chat", onSelect: () => chat?.open("") }] : undefined }) });
  if (!A.readOnly) items.push("-", { label: "Delete", icon: "trash", danger: true, onSelect: remove });
  openMenu(anchor, items);
}

// View ▸: the zoom with − and +, fit, 100%, layout guides (designs) and the keyboard shortcuts.
function viewItems() {
  const v = window.openRender;
  const pct = () => `${Math.round((v?.view?.z || 1) * 100)}%`;
  const row = () => {
    const el = document.createElement("div");
    el.className = "menu-zoom";
    el.innerHTML = `<span class="label">Zoom</span><button type="button" class="icon-btn" data-z="out" aria-label="Zoom out">${icon("minus", 14)}</button><span class="val">${pct()}</span><button type="button" class="icon-btn" data-z="in" aria-label="Zoom in">${icon("plus", 14)}</button>`;
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const b = e.target.closest("[data-z]");
      if (!b) return;
      const z = v.view.z;
      v.zoomTo(b.dataset.z === "in" ? z * 1.25 : z / 1.25);
      el.querySelector(".val").textContent = pct();
    });
    return el;
  };
  const wb = A.type === "whiteboard";
  const out = [
    { el: row },
    { label: wb ? "Fit the board" : "Fit artboards", hint: K("⇧1"), onSelect: () => v.fit() },
    { label: "100%", hint: K("⌘0"), onSelect: () => v.zoomTo(1) },
    ...(full ? [full.item()] : []),
  ];
  if (touchOnly()) return out;   // a phone: no layout guides to drag against, no keyboard
  if (!wb) out.push("-", { label: "Layout guides", checked: guidesOn(), hint: K("⇧G"), onSelect: () => { setGuides(!guidesOn()); design?.editorApi?.fire?.("view"); } });
  out.push("-", { label: "Keyboard shortcuts", hint: K("⌘/"), onSelect: () => openShortcuts(A.type, { readOnly: A.readOnly }) });
  return out;
}

const pinsHidden = () => document.body.classList.contains("hide-pins");
function hidePins(on) {
  document.body.classList.toggle("hide-pins", on);
  try { localStorage.setItem("oa-hide-pins", on ? "1" : ""); } catch {}
  toast(on ? "Comment pins hidden" : "Comment pins shown");
}
try { if (localStorage.getItem("oa-hide-pins") === "1") document.body.classList.add("hide-pins"); } catch {}

// ⌘/, or ? where the list has it: the keyboard shortcuts. (A doc opens its own, also while you write: viewer/doc-keys.js.)
// On the window, so the page's own keys come first: a ? that went somewhere opens nothing, nor while a menu, a dialog,
// Play or an old version is open.
window.addEventListener("keydown", (e) => {
  if (!A || !asksShortcuts(e, A.type)) return;
  e.preventDefault();
  openShortcuts(A.type, { readOnly: A.readOnly });
});

// A link dragged in from another page and let go where nothing takes it: not opened over the render; one line says what to do.
guardLinkDrops((t) => toast(t, { ms: 8000 }));

// ⌘S where the page's own keys didn't take it (the Code editor saves on it): what is made here is saved as it is made,
// so it isn't Chrome's "Save page as", a copy of the app's page that isn't the render; one line says so.
const SAVED_AS_MADE = new Set(["motion", "code", "design-system"]);      // (a dashboard says it itself: dash.js)
window.addEventListener("keydown", (e) => {
  if (!A || !SAVED_AS_MADE.has(A.type) || e.defaultPrevented || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s" || !(IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return;
  e.preventDefault();
  toast(A.readOnly || document.body.classList.contains("vh-viewing") ? "Nothing to save: this can't be changed here" : "Saved. Changes are saved as you make them");
});

async function copyArtifactLink() {
  const pub = (await (await fetch("/api/info").catch(() => null))?.json().catch(() => null)) || {};
  const url = `${pub.publicUrl || location.origin}/a/${encodeURIComponent(A.id)}`;
  try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { toast(url, { ms: 6000 }); }
}

// Set as thumbnail: the gallery card shows this artboard.
async function setThumbnail(file, said = "This artboard is the thumbnail now") {
  try {
    Object.assign(A, (await api.patch(A.id, { thumbnail: file })));
    toast(said);
  } catch (e) { toast(e.message, { error: true }); }
}

// -> true once the server has the name (or a newer one took its place)
async function renameTo(v) {
  const had = A.title, saving = saveName(nameAt, { title: v });
  A.title = v;
  renderBar();
  try { Object.assign(A, (await saving) || {}); return true; } catch (e) { A.title = had; toast(e.message, { error: true }); return false; } finally { if ($("#title-input").hidden) renderBar(); }
}

function startRename() {
  if (A.readOnly) return;
  const btn = $("#title-btn"), input = $("#title-input");
  input.value = A.title;
  btn.hidden = true;
  input.hidden = false;
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    input.removeEventListener("keydown", onKey);
    input.removeEventListener("blur", onBlur);
    const v = input.value.trim();
    input.hidden = true;
    btn.hidden = false;
    if (save && v && v !== A.title) {
      const had = A.title;
      btn.focus();
      // A rename says so with an Undo, as a resolve does; the Undo is a rename back (with no Undo of its own).
      if (await renameTo(v)) renamed(v, () => renameTo(had));
      return;
    }
    btn.focus();
  };
  const onKey = (e) => {
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
  };
  const onBlur = () => finish(true);
  input.addEventListener("keydown", onKey);
  input.addEventListener("blur", onBlur);
}

async function duplicate() {
  try {
    const c = await api.duplicate(A.id), says = copiedWords(c.files);
    // Said on the copy's own page: this one is left at once.
    if (says) try { sessionStorage.setItem("oa-copied", JSON.stringify({ id: c.id, says })); } catch {}
    location.href = c.url;
  } catch (e) { toast(e.message, { error: true }); }
}

async function togglePin() {
  try {
    Object.assign(A, (await api.patch(A.id, { pinned: !A.pinned })));
    toast(A.pinned ? (HOSTED ? "Pinned: it shows first in Your renders" : "Pinned to the sidebar") : "Unpinned");
  } catch (e) { toast(e.message, { error: true }); }
}

async function remove() {
  const ok = await confirmDialog({
    title: `Delete “${A.title}”?`,
    body: HOSTED ? "It moves to the Trash, where you can restore it for 30 days." : "It moves to the Trash, where you can restore it.",
    confirm: "Delete", danger: true,
  });
  if (!ok) return;
  try {
    deleting = true;
    const r = await api.remove(A.id);
    // Home says it went, with an Undo.
    try { sessionStorage.setItem("oa-flash", JSON.stringify({ deleted: A.title, trashId: r?.trashId || null, id: A.id, type: A.type, createdAt: A.createdAt || null })); } catch {}
    location.href = HOME;
  } catch (e) { deleting = false; toast(e.message, { error: true }); }
}

const nameAt = `/api/artifacts/${encodeURIComponent(id)}`;
let otherAccount = false;      // the page says that another account is signed in
async function reloadMeta() {
  try {
    Object.assign(A, { uses: undefined, synced: undefined, icon: undefined }, withName(nameAt, await api.get(id)));
    if (otherAccount) { otherAccount = false; $("#gone").hidden = true; }
    renderBar();
    return true;
  } catch (e) {
    // The hosted site has no live "deleted" event: the read it does every few seconds finding nothing says the same,
    // unless another account was signed in meanwhile, which doesn't see this render.
    if (!HOSTED || deleting || !($("#gone").hidden || otherAccount) || !/^no artifact /.test(e?.message || "")) return;
    if (OPENED_AS) {
      const now = await fetch("/api/info", { cache: "no-store" }).then((r) => r.json()).then((i) => i.user, () => null);
      if (!now?.id) return;                 // signed out, or no answer: the next read says
      if (now.id !== OPENED_AS.id) {
        if (!otherAccount) showGone("Another account is signed in", `This render is open as ${OPENED_AS.email || "someone else"}, and this browser is now signed in as ${now.email || "another account"}. Sign in ${OPENED_AS.email ? `as ${OPENED_AS.email}` : "with the first account"} again in another tab and it goes on here, with anything not saved yet.`);
        otherAccount = true;
        return;
      }
    }
    otherAccount = false;
    showGone("This render was deleted", "It's in the Trash now, where you can restore it.", true);
  }
}

// ---------- live

let deleting = false;
let metaTimer = null;
// ---------- the design system a design or a deck uses: a change to it, or another one picked, reaches every open
// board and slide as a "ds" message (the shim swaps its tokens.css and, on a deck, the variables it maps), and the
// pictures of boards are taken again.

let systemId = null, systemTimer = null;
const ON_SYSTEM = ["design", "slides", "motion", "code", "whiteboard", "doc", "sheet"];      // (a dashboard's look names its own)
const readSystem = async () => (await fetch(`/api/artifacts/${encodeURIComponent(id)}/system`)).json();
function systemSoon(ms = 120) {
  if (!ON_SYSTEM.includes(A.type)) return;
  clearTimeout(systemTimer);
  systemTimer = setTimeout(pushSystem, ms);
}
async function pushSystem() {
  let sy;
  try { sy = await readSystem(); } catch { return; }
  systemId = sy.designSystem || null;
  A.designSystem = systemId;
  A.uses = systemId && sy.title ? { id: systemId, title: sy.title, url: `/a/${encodeURIComponent(systemId)}`, ...(sy.before && A.type !== "sheet" ? { before: true } : {}) } : undefined;
  renderSystem();
  if (A.type === "doc") return docSystem(sy);
  if (A.type === "sheet") return design?.systemChanged(sy.sheet || null);
  setSystemUsed(sy);
  // A web page's frame is sealed off from this server: it gets the tokens themselves.
  let css = null;
  if (A.type === "code" && sy.href) try { css = await (await fetch(sy.href, { cache: "no-store" })).text(); } catch { return; }
  const msg = A.type === "code" ? { or: 1, ch: "frame", type: "ds", css } : { source: "oa-host", type: "ds", href: sy.href ? `${sy.href}${sy.href.includes("?") ? "&" : "?"}v=${Date.now()}` : null, ...(sy.vars ? { vars: sy.vars } : {}) };
  for (const f of document.querySelectorAll("iframe")) { try { f.contentWindow?.postMessage(msg, "*"); } catch {} }
  design?.systemChanged?.();
}

// A doc on a design system: its headings and words in the system's faces, as its serif and its sans (a face picked in
// the doc's Style still wins), from its font files or else Google Fonts, as the doc's own serif comes; its words,
// headings, lines, links and marks in the system's colours, on light paper only. Its exports take the same (lib/doc-look.mjs).
const PLAIN_FONTS = /^(system-ui|-apple-system|blinkmacsystemfont|ui-[a-z-]+|sans-serif|serif|monospace|cursive|arial|arial black|helvetica( neue)?|georgia|times( new roman)?|verdana|tahoma|trebuchet ms|courier( new)?|segoe ui|roboto|menlo|consolas|sf pro( text| display)?|inherit)$/i;
function docSystem(sy) {
  let el = document.getElementById("oa-doc-system");
  const v = sy.designSystem && sy.vars ? sy.vars : null;
  if (!v) { el?.remove(); return; }
  if (!el) { el = document.createElement("style"); el.id = "oa-doc-system"; document.head.append(el); }
  const charts = Object.keys(v).filter((k) => /^doc-chart-\d+$/.test(k));
  el.dataset.paper = JSON.stringify({ ink: v.ink, ink2: v["ink-2"], line: v.line, charts: charts.map((k) => v[k]) });
  const ok = (x) => typeof x === "string" && x && !/[{};<>\\]/.test(x);
  const decl = (keys) => keys.filter((k) => ok(v[k])).map((k) => `--${k}: ${v[k]};`).join(" ");
  const own = new Set([...(sy.fontFaces || "").matchAll(/font-family:\s*["']?([^"';]+)/g)].map((m) => m[1].trim().toLowerCase()));
  const families = [...new Set(["doc-serif", "doc-sans"].filter((k) => ok(v[k])).map((k) => v[k].split(",")[0].trim().replace(/^["']|["']$/g, "")))]
    .filter((f) => f && !PLAIN_FONTS.test(f) && !own.has(f.toLowerCase()) && /^[A-Za-z0-9 ]+$/.test(f));
  const google = families.length && !/^@import /.test(sy.fontFaces || "") ? `@import url("https://fonts.googleapis.com/css2?${families.map((f) => `family=${f.replace(/ /g, "+")}:wght@400;500;600;700`).join("&")}&display=swap");\n` : "";
  const colours = decl(["doc-link", "accent", "ink", "ink-2", "doc-head", "line", "surface-2", ...charts]);
  el.textContent = `${google}${sy.fontFaces || ""}
body.is-doc .doc-page { ${decl(["doc-serif", "doc-sans"])}${!sy.before && ok(v["doc-sans"]) ? ` --doc-chart-font: ${v["doc-sans"]};` : ""} }
${colours ? `:root[data-theme="light"] body.is-doc .doc-page { ${colours} }
@media (prefers-color-scheme: light) { :root:not([data-theme="dark"]) body.is-doc .doc-page { ${colours} } }` : ""}`;
}

function onEvent(evt) {
  together?.onEvent(evt);
  tabs?.onEvent(evt);
  making?.onEvent(evt);
  if (evt.id !== id) {
    // The one this is based on was renamed, deleted or brought back.
    if ((evt.id === A.basedOn?.id || evt.id === A.uses?.id) && /^(renamed|deleted|created)$/.test(evt.type)) reloadMeta();
    if (evt.type === "changed" && systemId && evt.id === systemId && (!Array.isArray(evt.paths) || evt.paths.some((x) => /^(project\/)?(tokens\.json|fonts\/|components\/bundle\.css)/.test(x)))) systemSoon();
    design?.onOther?.(evt);
    return;
  }
  if (evt.type === "comments") { threads?.onEvent(evt); return; }
  if (evt.type === "timer") { timer?.onEvent(evt); return; }
  // What it saved changed: Details, Storage says the size as it is now, not as it was when the page opened.
  if (evt.type === "runtime") { design?.onRuntime?.(evt); clearTimeout(storageSoon); storageSoon = setTimeout(() => loadStorage(id), 400); return; }
  if (evt.type === "agent") { live?.onEvent(evt); return; }
  if (evt.type === "thumb") { design?.onThumb?.(evt); return; }
  if (evt.type === "deleted") {
    if (!deleting) showGone("This render was deleted", "It's in the Trash now, where you can restore it.", HOSTED);
    return;
  }
  // a version named or its name taken off (Version history)
  if (evt.type === "versions") { versions?.changed(); design?.onVersions?.(evt); return; }
  if (evt.type === "sheet-back") { design?.onBack?.(evt); return; }
  if (evt.type === "renamed" && evt.title) {
    A.title = evt.title;
    if ($("#title-input").hidden) renderBar();
    return;
  }
  if (evt.type === "changed") {
    // an earlier version restored, here or in another tab: the agent's card goes (agent-live.js)
    if (evt.restored) live?.restored?.();
    if (evt.path === "artifact.json") {
      if (ON_SYSTEM.includes(A.type)) api.get(id).then((a) => { if ((a.designSystem || null) !== systemId) systemSoon(0); }).catch(() => {});
      clearTimeout(metaTimer);
      metaTimer = setTimeout(() => { if ($("#title-input").hidden) reloadMeta(); }, 100);
      return;
    }
    noteChanged(A, evt);
    // a dashboard's look names its system, a design system's index what it is synced from
    if (/dash\/look|design-system\.json$/.test(evt.path || "")) { clearTimeout(metaTimer); metaTimer = setTimeout(() => { if ($("#title-input").hidden) reloadMeta(); }, 100); }
    design?.onChange(evt.path, evt);
    versions?.changed();
  }
}

function showStageMessage(title, body, type = A.type) {
  const el = $("#empty");
  el.hidden = false;
  el.innerHTML = `<div class="card">${typeMark(type, 40, 22)}<h2>${esc(title)}</h2><p>${esc(body)}</p></div>`;
}

// restorable: deleted on the hosted site, where it can come straight back from here.
function showGone(title, body, restorable = false) {
  const el = $("#gone");
  el.hidden = false;
  el.innerHTML = `<div class="card"><h2>${esc(title)}</h2><p>${esc(body)}</p>${restorable ? `<button type="button" class="btn primary" data-restore>Restore</button> ` : ""}<a class="btn${restorable ? "" : " primary"}" href="${HOME}" data-home>${HOME === "/" ? "Back to renders" : "Back to your renders"}</a></div>`;
  const back = el.querySelector("[data-restore]");
  back?.addEventListener("click", async () => {
    back.disabled = true;
    const r = await fetch(`/api/renders/${encodeURIComponent(id)}/restore`, { method: "POST", headers: { accept: "application/json" } }).catch(() => null);
    if (r?.ok) location.reload();
    else { back.disabled = false; toast("Couldn't restore it just now. Try again.", { error: true }); }
  });
  document.title = "OpenRender";
}
