// A render's page, what its bar opens: the ··· menu with View, Share and export, Duplicate, Pin and Delete, the rows the New
// menu gets, notices, installing it as an app and what the page says when the server is gone. All of it comes after the
// page's first look (viewer/later.js); P is what artifact.js gives it to work with (its page).

import { api, icon, inkOf, openMenu, confirmDialog, toast, relTime, touchOnly } from "./ui.js";
import { K, guidesOn, setGuides, openShortcuts } from "./keys.js";
import { serverInfo } from "./server-info.js";
import { importItems } from "./design-files.js";
import { systemItem, systemRow, newLookItem, chartColoursItem, defaultItem, readDefaults } from "./ds-choose.js";
import { openShare, exportItems, exportPng } from "./share.js";
import { turnItems } from "./turn-menu.js";
import { copiedWords } from "./render-call.js";
import { handoffItem, detailsItems, loadStorage } from "./details.js";
import { installItems, initApp, serverState, lookForNewer } from "./install.js";
import { initNotices } from "./notices.js";

export { loadStorage };

// Once, as this file comes in: the page has its render by then.
export function start(P) {
  const { A, HOSTED } = P;
  if (!A) return;
  loadStorage(P.id);
  initApp(A);
  P.notices = initNotices({ A, hosted: HOSTED, toast, open: (n) => { location.hash = n.chat ? "#chat" : n.thread ? `#comment-${encodeURIComponent(n.thread)}` : ""; } });
  A.installItems = () => [...(HOSTED ? [] : installItems(A)), ...P.notices.item()];
  if (HOSTED || !P.there) heard(P);
}
// The server answers, or doesn't any more (P.there).
export const heard = (P) => { if (!P.HOSTED) serverState(P.there); else if (P.there) lookForNewer(); };

// The New menu's rows below the kinds.
export const newRows = () => ["-", systemItem(), "-", ...importItems()];

export const exportBoard = ({ A }, file) => exportPng(A.id, { board: file }, `${file}.png`);

function exportCtx({ A, design }) {
  if (A.type === "doc") return { type: "doc", docItems: (info) => design.exportItems(info) };
  if (A.type === "sheet" || A.type === "data" || A.type === "design-system" || A.type === "code" || A.type === "motion") return { type: "doc", docItems: () => design.exportItems() };
  if (A.type === "slides") return { type: "slides", id: A.id, slide: () => design.current?.() || null, beforeOut: () => design.beforeOut?.() ?? true };
  const D = A.type === "design" ? design.editorApi : null;
  // With no artboard selected, the page's only one is meant.
  const lone = (sel) => (!sel.length && D.S.boardsOnPage.length === 1 && D.S.boardsOnPage[0]?.file) || null;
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
      return sel.length === 1 ? sel[0].slice(2) : lone(sel);
    },
    lone: () => !!D && !D.play?.file && !D.playing?.() && !D.inside?.active && !!lone(D.E.selection().filter((k) => k.startsWith("b:"))),
    playing: () => !!D?.play?.file,
    saved: () => design?.settled?.(),
    picked: () => (A.type === "whiteboard" ? window.openRender?.selection || [] : []),
    boards: () => (D && !D.inside?.active && !D.play?.file ? D.E.selection().filter((k) => k.startsWith("b:")).map((k) => k.slice(2)) : []),
    png: (what, name) => exportPng(A.id, what, name),
  };
}

export async function share(P) {
  const { A, design } = P;
  const pub = (await (await fetch("/api/info").catch(() => null))?.json().catch(() => null)) || {};
  const base = pub.publicUrl || location.origin;
  // A doc with tabs shares the tab being read, as a heading link does; a design shares the screen played or the page.
  const tab = A.type === "doc" && design?.tabCount?.() > 1 ? design.currentTab?.() : null;
  const at = tab ? `#tab=${encodeURIComponent(tab)}` : /^#(play|page)-/.test(location.hash) ? location.hash : "";
  openShare({ title: A.title, link: `${base}/a/${encodeURIComponent(A.id)}${at}`, exportCtx: exportCtx(P) });
}

export async function moreMenu(P, anchor) {
  const { A, design, chat, find, live, versions, full } = P;
  const duplicateIt = () => duplicate(P), pin = () => togglePin(P), removeIt = () => remove(P), systemSoon = P.systemSoon;
  if ((A.type === "doc" || A.type === "sheet" || A.type === "data" || A.type === "design-system" || A.type === "code" || A.type === "motion") && design?.moreMenu) {
    const defaults = A.type === "design-system" && !A.readOnly ? await readDefaults() : null;
    return design.moreMenu(anchor, {
      detailsItems, handoffItem, importItems,
      systemItems: defaults ? [defaultItem(A, defaults)] : A.type === "motion" ? newLookItem(A, () => design.refresh()) : [],
      info: await serverInfo(), find: () => find?.open(), duplicate: duplicateIt, togglePin: pin, remove: removeIt,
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
    items.push({ label: "Export", icon: "download", items: await exportItems(exportCtx(P)) });
    const hand = handoffItem(A);
    if (hand) items.push(hand);
    items.push("-", {
      label: "Edit", icon: "undo", items: [
        { label: "Undo", hint: K("⌘Z"), disabled: !h?.canUndo, onSelect: () => h.undo() },
        { label: "Redo", hint: K("⇧⌘Z"), disabled: !h?.canRedo, onSelect: () => h.redo() },
        { label: "Find", hint: K("⌘F"), disabled: !find, onSelect: () => find?.open() },
      ],
    }, { label: "View", icon: "zoomIn", items: A.type === "slides" ? design.viewItems() : viewItems(P) });
    const voted = design.voteRows?.() || [];      // a whiteboard people voted on
    if (voted.length) items.push({ label: "Votes", icon: "sticker", items: [{ head: "Votes on this page" }, ...voted] });
    items.push("-");
  }
  items.push({ label: A.pinned ? "Unpin" : "Pin", icon: A.pinned ? "unpin" : "pin", onSelect: pin });
  if (!A.readOnly) items.push({ label: "Rename", icon: "edit", onSelect: P.rename }, ...A.iconItem());
  items.push({ label: A.readOnly ? "Duplicate to edit" : "Duplicate", icon: "copy", onSelect: duplicateIt });
  if (design) items.push(...turnItems(A, { chat: () => chat, before: async () => design.settled?.() }), ...systemRow(A, anchor, () => systemSoon(0)), ...(A.type === "slides" ? [...newLookItem(A, () => systemSoon(0), async () => design.recolour(await P.readSystem())), ...await chartColoursItem(A, design)] : newLookItem(A, () => systemSoon(0))));
  if (design && A.type !== "slides" && !touchOnly()) items.push({ label: "Refresh", icon: "refresh", onSelect: () => design?.refresh().then(() => toast("Refreshed")) });
  if (design) items.push({ label: "Details", icon: "layers", items: detailsItems(A, { pins: { hidden: pinsHidden, set: hidePins }, toolbar: true,
    // Copy link and Open chat under Details, as in every other kind's ···
    extra: A.type === "slides" ? [{ label: "Copy link", icon: "link", onSelect: () => copyArtifactLink(P) }, { label: "Open chat", icon: "chat", onSelect: () => chat?.open("") }] : undefined }) });
  if (!A.readOnly) items.push("-", { label: "Delete", icon: "trash", danger: true, onSelect: removeIt });
  openMenu(anchor, items);
}

// View ▸: the zoom with − and +, fit, 100%, layout guides (designs) and the keyboard shortcuts.
function viewItems({ A, design, full }) {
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

async function copyArtifactLink({ A }) {
  const pub = (await (await fetch("/api/info").catch(() => null))?.json().catch(() => null)) || {};
  const url = `${pub.publicUrl || location.origin}/a/${encodeURIComponent(A.id)}`;
  try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { toast(url, { ms: 6000 }); }
}

export async function duplicate({ A }) {
  try {
    const c = await api.duplicate(A.id), says = copiedWords(c.files);
    // Said on the copy's own page: this one is left at once.
    if (says) try { sessionStorage.setItem("oa-copied", JSON.stringify({ id: c.id, says })); } catch {}
    location.href = c.url;
  } catch (e) { toast(e.message, { error: true }); }
}

export async function togglePin({ A, HOSTED }) {
  try {
    Object.assign(A, (await api.patch(A.id, { pinned: !A.pinned })));
    toast(A.pinned ? (HOSTED ? "Pinned: it shows first in Your renders" : "Pinned to the sidebar") : "Unpinned");
  } catch (e) { toast(e.message, { error: true }); }
}

export async function remove(P) {
  const { A, HOSTED } = P;
  const ok = await confirmDialog({
    title: `Delete “${A.title}”?`,
    body: HOSTED ? "It moves to the Trash, where you can restore it for 30 days." : "It moves to the Trash, where you can restore it.",
    confirm: "Delete", danger: true,
  });
  if (!ok) return;
  try {
    P.deleting = true;
    const r = await api.remove(A.id);
    // Home says it went, with an Undo.
    try { sessionStorage.setItem("oa-flash", JSON.stringify({ deleted: A.title, trashId: r?.trashId || null, id: A.id, type: A.type, createdAt: A.createdAt || null })); } catch {}
    location.href = P.HOME;
  } catch (e) { P.deleting = false; toast(e.message, { error: true }); }
}
