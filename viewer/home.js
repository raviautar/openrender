// OpenRender home: the gallery. Lists renders from /api/artifacts and keeps the list live from /api/events.
// At /trash it shows the trash instead: what was deleted, to restore or delete for good. /?folder=<id> is one folder
// and /?archive the archive. What shows and in what order is in home-view.js.

import {
  api, onEvents, icon, inkOf, markOf, esc, relTime, openMenu, closeMenu, confirmDialog, toast, TYPES, TILE_ORDER, MENU_ORDER, oneOf, newItems, codeItems,
  themeMenuItems, getTheme, store, promptDialog, say,
} from "./ui.js";
import { SORTS, WITHIN, PLAIN, readShow, isFiltered, passes, since, sorted, inPlace, folderTree, under, describe } from "./home-view.js";
import { importItems, dropToImport } from "./design-files.js";
import { systemItem } from "./ds-choose.js";
import { groupsOf, togetherUrl } from "./together.js";
import { ownIcon } from "./render-icon.js";
import { initNotices } from "./notices.js";
import { markText, hitHtml, createAsker } from "./hits.js";
import { bindPalette } from "./palette-key.js";
import { saveName, withName, renamed } from "./names.js";
import { stickerSvg } from "./stickers.js";
import { copiedWords, many } from "./render-call.js";
import { createPicks, eachOf, count, named, outcome, afterGood } from "./home-select.js";
import { initMade } from "./tabs.js";
import { guardLinkDrops } from "./link-drop.js";

// A link dragged in from another page: not opened over Your renders; one line says what to do.
guardLinkDrops((t) => toast(t, { ms: 8000 }));

// Old links (/#/<canvas>/<page>) open the artifact's page.
function oldLink() {
  const m = location.hash.match(/^#\/([^/]+)(?:\/(.+))?$/);
  if (m) location.replace(`/a/${m[1]}${m[2] ? "#page-" + m[2] : ""}`);
}
oldLink();
window.addEventListener("hashchange", oldLink);

const $ = (s, el = document) => el.querySelector(s);
const TRASH = location.pathname === "/trash";
const asker = createAsker(140);
function placeOf() {
  const q = new URLSearchParams(location.search);
  return TRASH ? {} : q.has("archive") ? { archive: true } : q.get("together") ? { together: q.get("together") } : q.get("folder") ? { folder: q.get("folder") } : {};
}
const S = {
  items: [], loaded: false, trash: [], folders: [],
  query: "", found: null,   // the server's answer for the words typed, null while it's on its way
  place: placeOf(),         // {folder: id} | {archive: true} | {together: session} | {}
  groups: new Map(),        // session -> how many it made, for two or more
  show: readShow(store("oa-home-show")),
  view: store("oa-view") === "list" ? "list" : "grid",
  renaming: null,          // id being renamed
  dirty: false,            // a refresh waited for a rename to end
  held: new Map(),          // id -> the times it had before a rename here: a rename isn't an edit, so the card stays put
  flash: null,
  picks: createPicks(),     // the renders picked to act on together (trash ids in the Trash)
  busy: false,             // a batch is on its way
};

// Sticky fills for thumbnails: the canvas's own colours (design.js), so a card looks like its canvas.
const FILL = {
  yellow: "#fef2a2", gray: "#d6d6d0", red: "#f2c6c0", orange: "#fad8ba", green: "#d0e4c8",
  teal: "#cce0dc", blue: "#c8daf4", purple: "#dcccf0", pink: "#f6c8de",
};
// Pen ink on a card: a whiteboard's named colours, darker than the sticky fills.
const INK = { ink: "#1f2433", terracotta: "#c4623f", black: "#1c2024", gray: "#6b7080", blue: "#3d6df2", red: "#d93f3f", green: "#2f9a5e", orange: "#e8711c", purple: "#8a4fd6", yellow: "#d6b000", pink: "#d4458f", teal: "#1f8f86" };

// ---------- start

for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon, 16);
$("#logo").innerHTML = icon("logo", 20);
renderTiles();
bind();
syncThemeButton();
setMode();
refresh();
flashFromArtifact();
dataNote();
const made = initMade();
initNotices();
onEvents((e) => { scheduleRefresh(); made.onEvent(e); }, () => { refresh(); made.check(); });
setInterval(() => { if (!S.renaming) render(); }, 60000);   // "2m ago" keeps moving

let refreshTimer = null;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, 120);
}

const renderAt = (id) => `/api/artifacts/${encodeURIComponent(id)}`, folderAt = (id) => `/api/folders/${encodeURIComponent(id)}`;

async function refresh() {
  try {
    const [items, trash, folders] = await Promise.all([api.list(), TRASH ? api.trash() : Promise.resolve(S.trash), req("GET", "/api/folders").catch(() => S.folders)]);
    S.items = items.map((a) => keepPlace(withName(renderAt(a.id), a)));
    S.groups = groupsOf(S.items);
    S.folders = folders.map((f) => withName(folderAt(f.id), f));
    S.trash = trash.filter((t) => !leaving.has(t.trashId));     // (deleted for good in a moment: not shown)
    S.loaded = true;
  } catch (e) {
    toast("Couldn't load your renders. Reload the page to try again.", { error: true });
    return false;
  }
  if (S.renaming) { S.dirty = true; renderSidebar(); return true; }
  render();
  if (S.query.trim()) look();       // what's inside may have changed too
  return true;
}

// A render renamed on this page keeps the times it had, so the order (and the card under the pointer) doesn't change.
// A real change to it afterwards (an edit, an agent) lets go.
function keepPlace(a) {
  const h = S.held.get(a.id);
  if (!h) return a;
  if ((Date.parse(a.updatedAt || 0) || 0) > h.at + 2000) { S.held.delete(a.id); return a; }
  return { ...a, updatedAt: h.updatedAt, openedAt: h.openedAt };
}

async function req(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error || "OpenRender couldn't do that just now. Try again.");
  return j;
}

// ---------- what shows

// Search ignores case and accents: "emoji" finds "Émoji". A type's name finds its renders too.
const fold = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function visible() {
  let list = TRASH ? S.trash : S.items.filter((a) => passes(a, S.show));
  const q = fold(S.query.trim());
  // A search goes across every folder and the archive, whatever the page shows.
  if (!TRASH && !q) list = list.filter((a) => inPlace(a, S.place));
  // The server's answer has the words inside too, best first. Until it's there, the names that match.
  if (!TRASH && q && S.found && !S.found.failed) {
    const mine = new Map(list.map((a) => [a.id, a]));
    return S.found.results.filter((r) => mine.has(r.id)).map((r) => ({ ...mine.get(r.id), titleMarks: r.titleMarks, hits: r.hits, more: r.more }));
  }
  if (q) list = list.filter((a) => fold(a.title).includes(q) || fold(oneOf(a)).includes(q) || fold(TYPES[a.type]?.label).includes(q));
  return TRASH ? list : sorted(list, S.show.sort);
}

// Asks the server for the words typed, in names and inside.
async function look() {
  const q = S.query.trim();
  if (TRASH || !q) { asker.stop(); S.found = null; S.asking = false; return; }
  S.asking = true;
  const s = S.show;
  const r = await asker.ask(q, 100, {
    ...(s.types.length ? { type: s.types.join(",") } : {}), ...(s.pinned ? { pinned: 1 } : {}), ...(s.mine ? { mine: 1 } : {}), ...(s.within ? { since: since(s.within) } : {}),
  });
  if (!r || q !== S.query.trim()) return;
  S.asking = false;
  S.found = r;
  if (S.renaming) { S.dirty = true; return; }
  renderResults();
}

function render() {
  renderSidebar();
  renderPlace();
  renderResults();
}

const folderOf = (id) => S.folders.find((f) => f.id === id) || null;

// The heading says where you are; a folder has its own menu beside it, and the folders inside it as a row of links.
function renderPlace() {
  if (TRASH) return;
  const f = S.place.folder ? folderOf(S.place.folder) : null;
  const gone = S.place.folder && !f;
  const name = f ? f.name : gone ? "No such folder" : S.place.archive ? "Archive" : S.place.together ? "Made together" : "Renders";
  $("#heading").textContent = name;
  document.title = `${name} · OpenRender`;
  $("#folder-more").hidden = !f;
  $(".make").hidden = !!(S.place.folder || S.place.archive || S.place.together);
  const inside = f ? S.folders.filter((x) => x.parent === f.id) : [];
  const up = f ? `<a href="${f.parent ? folderUrl(f.parent) : "/"}" data-place>${icon("back", 14)}${esc(f.parent ? folderOf(f.parent)?.name || "Renders" : "Renders")}</a>` : S.place.together ? `<a href="/" data-place>${icon("back", 14)}Renders</a>` : "";
  $("#folder-row").hidden = !f && !S.place.together;
  $("#folder-row").innerHTML = up + inside.map((x) => `<a href="${folderUrl(x.id)}" data-place data-folder="${esc(x.id)}">${icon("folder", 14)}${esc(x.name)}</a>`).join("");
  for (const [id, on] of [["#side-home", !S.place.folder && !S.place.archive && !S.place.together], ["#side-archive", !!S.place.archive]]) {
    $(id).classList.toggle("active", on);
    if (on) $(id).setAttribute("aria-current", "page"); else $(id).removeAttribute("aria-current");
  }
}
const folderUrl = (id) => `/?folder=${encodeURIComponent(id)}`;

// Moving between home, a folder and the archive keeps the page: only what it lists changes.
function goPlace(url, push = true) {
  if (TRASH) { location.href = url; return; }
  if (push) history.pushState(null, "", url);
  S.place = placeOf();
  S.picks.clear();
  if (S.query) closeSearch();
  render();
  scrollTo(0, 0);
}

function renderSidebar() {
  // Pins keep their place (by title); Recents leaves out what is pinned, and counts a render made a moment ago
  // (by an agent, say) as recent too.
  const live = S.items.filter((a) => !a.archivedAt);
  const pinned = live.filter((a) => a.pinned).sort((a, b) => a.title.localeCompare(b.title));
  $("#pinned-group").hidden = !pinned.length;
  $("#pinned-list").innerHTML = pinned.map(sideLink).join("");
  const seen = (a) => Math.max(Date.parse(a.openedAt || 0) || 0, Date.parse(a.createdAt || 0) || 0);
  const recent = live.filter((a) => !a.pinned && seen(a)).sort((a, b) => seen(b) - seen(a)).slice(0, 8);
  $("#recent-group").hidden = !recent.length;
  $("#recent-list").innerHTML = recent.map(sideLink).join("");
  $("#folder-list").innerHTML = folderTree(S.folders).map((f) => `<li class="side-folder" style="--depth:${f.depth}"><a href="${folderUrl(f.id)}" data-place data-folder="${esc(f.id)}" title="${esc(f.name)}" draggable="${DRAGS}"${S.place.folder === f.id ? ' class="active" aria-current="page"' : ""}><span class="type-ink">${icon("folder", 16)}</span><span>${esc(f.name)}</span></a><button type="button" class="icon-btn side-more" data-folder-more="${esc(f.id)}" aria-label="More for the folder ${esc(f.name)}" aria-haspopup="menu" aria-expanded="false">${icon("more", 14)}</button></li>`).join("");
}

function sideLink(a) {
  return `<li><a href="${esc(a.url)}" title="${esc(a.title)}">${inkOf(a, 16)}<span>${esc(a.title)}</span></a></li>`;
}

function renderResults() {
  const box = $("#results");
  const asking = !TRASH && !!S.query.trim();
  // (The focus stays on the same render when the page is drawn again: an agent's edit, a pin, the order.)
  const at = document.activeElement, held = box.contains(at) ? { id: at.closest("[data-id]")?.dataset.id, at: [...box.children].indexOf(at.closest("[data-id]")), what: [".pick", ".more", ".restore", "a"].find((s) => at.matches(s)) } : null;
  box.className = TRASH || asking ? "list" : S.view;
  box.classList.toggle("asking", asking);
  const list = visible();
  box.replaceChildren(...list.map((a) => (TRASH ? trashRow(a) : asking ? foundRow(a) : S.view === "grid" ? card(a) : row(a))));
  S.picks.keep(list.map(keyOf));
  syncPicks();
  // A day asked for ("tuesday"): which day it is taken to be, above what was made, changed or opened then.
  if (asking && list.length && S.found?.day) {
    const day = document.createElement("p");
    day.className = "found-rest found-near found-day";
    // "on Tuesday, Dec 22", "in November", and the rest as said ("last week", "3 weeks ago", "last month")
    const on = /^(today|yesterday|(last|this) (week|month)|\d+ weeks ago)$/.test(S.found.day) ? S.found.day : /^[A-Z][a-z]+( \d{4})?$/.test(S.found.day) ? `in ${S.found.day}` : `on ${S.found.day}`;
    const all = S.found.results?.some((r) => r.day), so = S.found.named;   // named: called what was typed ("Friday menu"), first
    day.textContent = `${so ? `Named “${S.query.trim()}” first, then ${all ? "" : "those words in what was "}made` : all ? "Made" : "With those words, in what was made"}, changed or opened ${on}:`;
    box.prepend(day);
  }
  // Nothing had the words as typed: what came are names close to them, and that is said above them.
  else if (asking && list.length && S.found?.results?.[0]?.near) {
    const near = document.createElement("p");
    near.className = "found-rest found-near";
    near.textContent = `Nothing has “${S.query.trim()}”. Names close to it:`;
    box.prepend(near);
  }
  if (asking && !S.asking && S.found?.total > S.found?.results.length) {
    const rest = document.createElement("p");
    rest.className = "found-rest";
    rest.textContent = `The best ${S.found.results.length} of ${S.found.total}. One more word narrows it down.`;
    box.append(rest);
  }
  // A filter is easy to forget: say it is on.
  const note = $("#filter-note");
  note.hidden = TRASH || !isFiltered(S.show);
  if (!note.hidden) {
    note.innerHTML = `<span>${esc(describe(S.show, (t) => TYPES[t]?.label || t))}</span> <button type="button">Show all</button>`;
    note.querySelector("button").onclick = () => setShow({ ...PLAIN, sort: S.show.sort });
  }
  const empty = $("#empty");
  // Nothing is said to be missing while the words inside are still being looked through.
  empty.hidden = !S.loaded || list.length > 0 || (asking && (!S.found || S.asking));
  $("#trash-note").hidden = !TRASH || !list.length;
  if (TRASH) { $("#restore-all").hidden = $("#empty-trash").hidden = !S.trash.length; $("#restore-all").disabled = $("#empty-trash").disabled = S.busy; }
  if (!empty.hidden) empty.innerHTML = emptyText();
  if (held?.id && held.what && document.activeElement !== at) {
    const same = box.querySelector(`[data-id="${CSS.escape(held.id)}"]`);
    // Gone from the list (restored, deleted, moved out): the one that took its place has the focus, not the page top.
    const next = same || box.children[Math.min(held.at, box.children.length - 1)];
    (same ? same.querySelector(held.what) : next?.querySelector(`${held.what}:not(.pick), a, button:not(.pick)`) || (next ? null : box))?.focus({ preventScroll: !!same });
  }
  // What a search, a filter or another folder left is said as a number, not read out whole.
  const now = JSON.stringify([S.query.trim(), S.show, S.place]);
  if (S.loaded && !(asking && (!S.found || S.asking))) {
    if (S.told != null && S.told !== now) say(list.length ? `${list.length} render${list.length === 1 ? "" : "s"}` : empty.querySelector("h3")?.textContent || "No renders");
    S.told = now;
  }
  if (S.flash) {
    box.querySelector(`[data-id="${CSS.escape(S.flash)}"]`)?.classList.add("flash");
    S.flash = null;
  }
}

function emptyText() {
  if (S.query.trim()) {
    const q = esc(S.query.trim()), hid = S.found?.all;
    return S.found?.failed ? `<h3>Couldn't look inside your renders just now</h3><p>No name matches “${q}”. Try again in a moment.</p>`
      : `<h3>Nothing matches “${q}”</h3><p>${hid ? `${hid} render${hid === 1 ? " does" : "s do"}, but the filter leaves ${hid === 1 ? "it" : "them"} out.` : "Try another word, or clear the search."}</p>`;
  }
  if (TRASH) return `<span class="big">${icon("trash", 28)}</span><h3>The Trash is empty</h3><p>When you delete a render, it waits here until you delete it for good.</p>`;
  if (isFiltered(S.show)) return `<h3>Nothing here matches the filter</h3><p>${esc(describe(S.show, (t) => TYPES[t]?.label || t))}: none${S.place.folder ? " in this folder" : S.place.archive ? " in the archive" : ""}.</p>`;
  if (S.place.archive) return `<span class="big">${icon("archive", 28)}</span><h3>The archive is empty</h3><p>Archive a render from its menu to take it off the home page and keep it. Search still finds it.</p>`;
  if (S.place.together) return `<h3>Nothing here any more</h3><p>The renders made together here were deleted. They may still be in the <a href="/trash">Trash</a>.</p>`;
  if (S.place.folder && !folderOf(S.place.folder)) return `<h3>This folder is gone</h3><p>Its renders weren't deleted: they're under <a href="/" data-place>Renders</a>.</p>`;
  if (S.place.folder) return `<span class="big">${icon("folder", 28)}</span><h3>Nothing in this folder yet</h3><p>${DRAGS ? "Drag a render onto it in the sidebar, or pick Move to folder in a render's menu." : "Pick Move to folder in a render's menu."}</p>`;
  return `<span class="big">${icon("logo", 28)}</span><h3>Nothing here yet</h3>
    <p>Make something new above, or ask your agent to make it.</p>
    <p>No agent connected yet? Claude Code has an OpenRender plugin. Any other agent can start with <code>openrender help</code> in a terminal.</p>`;
}

// When it was last edited or opened, whichever is later, saying which.
function whenOf(a) {
  const o = Date.parse(a.openedAt || 0) || 0, u = Date.parse(a.updatedAt || 0) || 0;
  return o > u && a.openedAt ? `Opened ${relTime(a.openedAt)}` : `Edited ${relTime(a.updatedAt)}`;
}

function flags(a) {
  const n = S.place.together ? 0 : S.groups.get(a.session) || 0;
  return (n ? `<span title="Made together with ${n - 1} other${n === 2 ? "" : "s"}: in the menu">${icon("layers", 14)}</span>` : "") + (a.pinned ? `<span class="pinned" title="Pinned">${icon("pin", 14)}</span>` : "")
    + (a.readOnly ? `<span title="Read-only. Duplicate it to edit.">${icon("lock", 14)}</span>` : "");
}

// With a mouse, a card can be dragged into a folder. On a touch screen a long press is the menu's.
const DRAGS = matchMedia("(hover: hover) and (pointer: fine)").matches;
const DRAG = "application/x-openrender", DRAG_FOLDER = "application/x-openrender-folder";
function draggable(el, a) {
  if (!DRAGS) return;
  el.draggable = true;
  el.addEventListener("dragstart", (e) => {
    e.dataTransfer.setData(DRAG, S.picks.has(a.id) && S.picks.size > 1 ? S.picks.list().join(" ") : a.id);
    e.dataTransfer.effectAllowed = "copyLinkMove";
    el.classList.add("dragging");
  });
  el.addEventListener("dragend", () => el.classList.remove("dragging"));
}

// A render found by a search: its name, then the words inside that match, each a link to where it is.
function foundRow(a) {
  const el = document.createElement("div");
  el.className = "found";
  el.setAttribute("role", "listitem");
  el.dataset.id = a.id;
  const r = row(a);
  r.removeAttribute("data-id");
  r.removeAttribute("role");
  r.querySelector(".row-title").innerHTML = markText(a.title, a.titleMarks);
  el.append(r);
  if (a.hits?.length) {
    const ul = document.createElement("ul");
    ul.className = "hits";
    ul.innerHTML = a.hits.map((h) => `<li><a href="${esc(h.url)}">${hitHtml(h)}</a></li>`).join("") + (a.more ? `<li class="hits-more">${a.more} more inside</li>` : "");
    el.append(ul);
  }
  return el;
}

function card(a) {
  // Its folder, said quietly in the line under the name, wherever it shows but in that folder itself.
  const where = S.place.folder ? null : folderOf(a.folder)?.name || null;
  const el = document.createElement("div");
  el.className = "card";
  el.setAttribute("role", "listitem");
  el.dataset.id = a.id;
  draggable(el, a);
  el.innerHTML = `${pickBox(a)}<a class="card-link" href="${esc(a.url)}">
      <div class="thumb" aria-hidden="true">${thumb(a)}</div>
      <span class="card-title">${ownIcon(a) ? `${inkOf(a, 15)} ` : ""}${esc(a.title)}</span>
      <span class="card-meta"><span class="meta-text"${where ? ` title="In the folder “${esc(where)}”"` : ""}>${esc([oneOf(a), where, whenOf(a)].filter(Boolean).join(" · "))}</span><span class="flags">${flags(a)}</span></span>
    </a>
    <button type="button" class="icon-btn more" aria-label="More for ${esc(a.title)}" aria-haspopup="menu" aria-expanded="false">${icon("more", 16)}</button>`;
  el.querySelector(".more").addEventListener("click", (e) => { e.preventDefault(); itemMenu(a, e.currentTarget); });
  el.addEventListener("contextmenu", (e) => { e.preventDefault(); itemMenu(a, null, e.clientX, e.clientY); });
  return el;
}

function row(a) {
  const el = document.createElement("div");
  el.className = "row";
  el.setAttribute("role", "listitem");
  el.dataset.id = a.id;
  draggable(el, a);
  const f = S.place.folder ? null : folderOf(a.folder);
  const when = [a.archivedAt && !S.place.archive ? "Archived" : "", f?.name, whenOf(a)].filter(Boolean).join(" · ");
  el.innerHTML = `${pickBox(a)}<a class="row-link" href="${esc(a.url)}">${markOf(a, 22, 14)}
      <span class="row-title">${esc(a.title)}</span>
      <span class="row-meta"><span class="flags">${flags(a)}</span><span>${esc(when)}</span></span></a>
    <button type="button" class="icon-btn more" aria-label="More for ${esc(a.title)}" aria-haspopup="menu" aria-expanded="false">${icon("more", 16)}</button>`;
  el.querySelector(".more").addEventListener("click", (e) => { e.preventDefault(); itemMenu(a, e.currentTarget); });
  el.addEventListener("contextmenu", (e) => { e.preventDefault(); itemMenu(a, null, e.clientX, e.clientY); });
  return el;
}

// A row in the trash: what it was, when it went, and the two ways out.
function trashRow(a) {
  const el = document.createElement("div");
  el.className = "row trash-row";
  el.setAttribute("role", "listitem");
  el.dataset.id = a.trashId;
  // The name and "Slides · Edited Oct 21 · Deleted Wednesday" side by side (the edit tells two of one name apart), or one under the other on a narrow screen (home.css), so the
  // name isn't cut to a few letters there.
  el.innerHTML = `${pickBox(a)}<div class="row-link">${markOf(a, 22, 14)}
      <span class="row-name"><span class="row-title">${esc(a.title)}</span>
      <span class="row-meta"><span>${esc(TYPES[a.type]?.one || a.type)}${a.updatedAt ? ` · Edited ${esc(relTime(a.updatedAt))}` : ""} · Deleted ${esc(relTime(a.deletedAt))}</span></span></span></div>
    <button type="button" class="btn small restore" aria-label="Restore ${esc(a.title)}">${icon("undo", 14)}<span>Restore</span></button>
    <button type="button" class="icon-btn more" aria-label="More for ${esc(a.title)}" aria-haspopup="menu" aria-expanded="false">${icon("more", 16)}</button>`;
  el.querySelector(".restore").addEventListener("click", () => restore(a));
  const menu = (anchor, x, y) => openMenu(anchor, [
    { label: "Restore", icon: "undo", onSelect: () => restore(a) },
    { label: "Select", icon: "check", onSelect: () => pickOne(a) },
    "-",
    { label: "Delete for good", icon: "trash", danger: true, onSelect: () => purge(a) },
  ], { align: "right", x, y });
  el.querySelector(".more").addEventListener("click", (e) => menu(e.currentTarget));
  el.addEventListener("contextmenu", (e) => { e.preventDefault(); menu(null, e.clientX, e.clientY); });
  return el;
}

async function restore(a) {
  try {
    const back = await api.restore(a.trashId);
    toast(`Restored “${back.title}”`, { action: { label: "Open", onClick: () => { location.href = back.url; } } });
    await refresh();
  } catch (e) { toast(e.message, { error: true }); }
}

// Edits a page of it kept in this browser (save-queue.js) have nowhere to go now.
function dropUnsaved(id) {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(`oa-unsaved:${id}:`)) localStorage.removeItem(k); } catch {}
}

const purge = (a) => purgeMany([a]);

// A card's picture: a design's first page as boxes, or the type's icon on a white sheet.
// The home shown dark (the app's theme, or the system's): a dashboard's card uses its dark picture.
function homeDark() {
  const t = document.documentElement.dataset.theme;
  return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
}

function thumb(a) {
  // A board set as the thumbnail ("Set as thumbnail" on the board's menu): its picture, or the board itself
  // scaled down until the picture is taken.
  const t = a.thumbnail;
  // A design system's cover, 960 wide, scaled to the card; without one, its colours as blocks.
  if (a.type === "design-system") {
    if (t && typeof t === "object" && t.w > 0 && t.h > 0) {
      const s = 232 / t.w;
      return `<div class="sheet cover dscover" style="height:${Math.round(t.h * s)}px"><iframe src="/viewer/thumb.html?src=${encodeURIComponent(t.src)}&w=${t.w}&h=${t.h}&s=${s.toFixed(4)}" tabindex="-1" aria-hidden="true" scrolling="no" sandbox="allow-scripts allow-same-origin"></iframe></div>`;
    }
    return dsThumb(a.preview || {});
  }
  if (t && typeof t === "object" && t.w > 0 && t.h > 0) {
    const inner = t.url
      ? `<img src="${esc(t.urlDark && homeDark() ? t.urlDark : t.url)}"${t.urlDark ? ` data-light="${esc(t.url)}" data-dark="${esc(t.urlDark)}"` : ""} alt="" loading="lazy" draggable="false">`
      : `<iframe src="/viewer/thumb.html?src=${encodeURIComponent(t.src)}&w=${t.w}&h=${t.h}&s=${(240 / t.w).toFixed(4)}" tabindex="-1" aria-hidden="true" scrolling="no" sandbox="allow-scripts allow-same-origin"></iframe>`;
    // An animation says how long it runs.
    const secs = Math.round(a.preview?.motion?.seconds || 0), runs = secs ? `<span class="runs">${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}</span>` : "";
    return `<div class="sheet cover">${inner}${runs}</div>`;
  }
  const p = a.preview;
  if (a.type === "doc" && p?.doc) return docThumb(p);
  if (a.type === "sheet" && p?.sheet) return sheetThumb(p);
  if (a.type === "data" && p?.dash) return dashThumb(p);
  if (a.type === "code" && p?.page) return docThumb(p.page);
  if (a.type === "code" && p?.code) return codeThumb(p.code, a.broken === true);
  if ((a.type !== "design" && a.type !== "whiteboard") || !p || !p.boxes?.length) {
    return `<div class="sheet portrait"><span class="type-ink" data-type="${esc(a.type)}">${icon(a.type, 26)}</span></div>`;
  }
  const W = p.width || 1, H = p.height || 1;
  const pad = Math.max(W, H) * 0.03;
  const parts = [];
  for (const b of p.boxes) {
    if (b.kind === "board") {
      parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${Math.min(b.w, b.h) * 0.04}" fill="#fff" stroke="var(--line-strong)" stroke-width="0.6" vector-effect="non-scaling-stroke"/>`);
    } else if (b.kind === "sticky") {
      parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${esc(FILL[b.fill] || (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(b.fill || "")) ? b.fill : FILL.yellow))}"/>`, written(b));
    } else if (b.kind === "title") {
      parts.push(`<rect x="${b.x}" y="${b.y + b.h * 0.2}" width="${b.w}" height="${b.h * 0.6}" rx="${b.h * 0.1}" fill="var(--canvas-title)" opacity="0.7"/>`);
    } else if (b.kind === "rect" || b.kind === "oval") {
      const fill = esc(FILL[b.fill] || b.fill || "#e4e7ee");
      parts.push(b.kind === "oval"
        ? `<ellipse cx="${b.x + b.w / 2}" cy="${b.y + b.h / 2}" rx="${b.w / 2}" ry="${b.h / 2}" fill="${fill}"/>`
        : `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${fill}"/>`, written(b));
    } else if (b.kind === "sticker") {
      parts.push(stickerSvg(b.name, "").replace("<svg ", `<svg x="${Number(b.x)}" y="${Number(b.y)}" width="${Number(b.w)}" height="${Number(b.h)}" `));
    } else if (b.kind === "line" && typeof b.d === "string" && /^[ML\d.\s-]+$/.test(b.d)) {
      parts.push(`<path d="${b.d}" fill="none" stroke="var(--canvas-arrow)" stroke-width="0.8" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`);
    } else if (b.kind === "arrow" || b.kind === "line") {
      parts.push(`<line x1="${b.x}" y1="${b.y}" x2="${b.x2}" y2="${b.y2}" stroke="var(--canvas-arrow)" stroke-width="0.8" vector-effect="non-scaling-stroke"/>`);
    } else if (b.kind === "stroke" && typeof b.d === "string" && /^[ML\d.\s-]+$/.test(b.d)) {
      parts.push(`<path d="${b.d}" fill="none" stroke="${esc((typeof b.fill === "string" && Object.hasOwn(INK, b.fill) && INK[b.fill]) || (/^#[0-9a-f]{3,8}$/i.test(b.fill || "") ? b.fill : "#2b3245"))}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`);
    }
  }
  // A page taller than the sheet fills its width and shows its top, like a page seen from above.
  const fill = W / H < 1.6 ? "xMidYMin slice" : "xMidYMin meet";
  return `<div class="sheet canvas"><svg viewBox="${-pad} ${-pad} ${W + 2 * pad} ${H + 2 * pad}" preserveAspectRatio="${fill}" aria-hidden="true">${parts.join("")}</svg></div>`;
}

// The words on a sticky or a box, too small to read on a card, as lines of ink: a brainstorm doesn't look empty.
function written(b) {
  const n = Math.min(5, Math.floor(Number(b.lines) || 0));
  if (!n) return "";
  const x = Number(b.x), y = Number(b.y), w = Number(b.w), h = Number(b.h);
  const step = Math.min(h * 0.14, (h * 0.72) / n), t = step * 0.45, top = y + h * 0.16;
  return Array.from({ length: n }, (_, i) => `<rect x="${x + w * 0.12}" y="${top + i * step}" width="${w * (i === n - 1 && n > 1 ? 0.45 : 0.72)}" height="${t}" rx="${t / 2}" fill="#1b2130" opacity="0.32"/>`).join("");
}

// A sheet's card: the top left of its first sheet as it shows, with its column letters and row numbers.
function sheetThumb(p) {
  const widths = (p.widths || []).map((w) => Math.max(14, Math.round(w * 0.42)));
  const cols = `14px ${widths.map((w) => w + "px").join(" ")}`;
  const head = `<div class="sr hd"><span></span>${widths.map((_, i) => `<span>${String.fromCharCode(65 + i)}</span>`).join("")}</div>`;
  const cell = (c) => {
    if (c == null) return "<span></span>";
    const st = (c.fill ? `background:${esc(c.fill)};` : "") + (c.color ? `color:${esc(c.color)};` : "") + (c.al ? `text-align:${esc(c.al)};` : "");
    return `<span class="${c.n ? "n" : ""}${c.b ? " b" : ""}"${st ? ` style="${st}"` : ""}>${esc(c.t)}</span>`;
  };
  const rows = (p.rows || []).map((r, i) => `<div class="sr"><span class="rn">${i + 1}</span>${r.map(cell).join("")}</div>`).join("");
  return `<div class="sheet canvas gridsheet" style="--cols:${cols}">${head}${rows}</div>`;
}

// A chart on a doc's card: its first series, small. A diagram: two boxes and the line between them.
function artMarks(l) {
  const n = (x) => Math.max(0, Math.min(1, Number(x) || 0)), v = (l.v || []).slice(0, 12).map(n);
  const svg = (inner) => `<svg viewBox="0 0 96 30" aria-hidden="true">${inner}</svg>`;
  if (l.k === "diagram") return svg('<rect class="b" x="2" y="9" width="28" height="12" rx="2"/><rect class="b" x="60" y="9" width="28" height="12" rx="2"/><path class="l" d="M30 15H60M56 12l4 3-4 3"/>');
  if (!v.length) return "";
  const at = (x, i) => `${((i + 0.5) * 96 / v.length).toFixed(1)},${(28 - x * 25).toFixed(1)}`;
  if (l.as === "line") return svg(`<polyline class="l" points="${v.map(at).join(" ")}"/>`);
  if (l.as === "dots") return svg(v.map((x, i) => `<circle cx="${at(x, i).split(",")[0]}" cy="${at(x, i).split(",")[1]}" r="1.6"/>`).join(""));
  const w = 96 / v.length;
  return svg(v.map((x, i) => `<rect x="${(i * w + w * 0.16).toFixed(1)}" y="${(29 - Math.max(0.6, x * 27)).toFixed(1)}" width="${(w * 0.68).toFixed(1)}" height="${Math.max(0.6, x * 27).toFixed(1)}" rx="0.8"/>`).join(""));
}

// A doc's card: the top of its first tab, small, on a page.
function docThumb(p) {
  const lines = (p.lines || []).filter((l) => l.t || l.k === "divider");
  const row = (l) => {
    const ind = l.n ? ` style="margin-left:${l.n * 8}px"` : "";
    if (l.k === "divider") return '<hr>';
    if (l.k === "chart" || l.k === "diagram") return `<div class="dl dl-art"${ind}><div>${esc(l.t)}</div>${artMarks(l)}</div>`;
    const mk = l.k === "bullet" ? "• " : l.k === "number" ? `${l.num || 1}. ` : l.k === "check" ? (l.c ? "☑ " : "☐ ") : "";
    return `<div class="dl dl-${esc(l.k)}"${ind}>${esc(mk + l.t)}</div>`;
  };
  const title = p.title && p.title !== "Untitled document" ? p.title : "";
  // An empty doc shows its kind's icon, like every other empty render.
  if (!title && !lines.length) return `<div class="sheet portrait"><span class="type-ink" data-type="doc">${icon("doc", 26)}</span></div>`;
  return `<div class="sheet portrait docsheet"><div class="dt">${esc(title)}</div>${lines.map(row).join("") || '<div class="dl dl-empty"></div>'}</div>`;
}

// A design system with no cover: its first theme's colours as blocks, big ones first.
function dsThumb(p) {
  const cs = (p.colors || []).slice(0, 9);
  if (!cs.length) return `<div class="sheet portrait"><span class="type-ink" data-type="design-system">${icon("design-system", 26)}</span></div>`;
  const big = cs.slice(0, 2), rest = cs.slice(2);
  return `<div class="sheet dssheet"><div class="dsb">${big.map((c) => `<i style="background:${esc(c)}"></i>`).join("")}</div>`
    + (rest.length ? `<div class="dss">${rest.map((c) => `<i style="background:${esc(c)}"></i>`).join("")}</div>` : "") + "</div>";
}

// A dashboard's card before its picture is taken: its title and first sentence, a row of figures, a chart and a table.
function dashThumb(p) {
  const figs = Math.max(0, Math.min(3, p.figures || 0));
  const bars = [5, 8, 6, 11, 9, 13, 10].map((h, i) => `<i style="height:${h * 2}px;left:${8 + i * 9}px"></i>`).join("");
  return `<div class="sheet portrait dashsheet"><div class="dt">${esc(p.title || "")}</div><div class="dl">${esc(p.lede || "")}</div>`
    + (figs ? `<div class="df">${"<span><b></b><s></s></span>".repeat(figs)}</div>` : "")
    + (p.charts ? `<div class="dc">${bars}</div>` : "")
    + (p.tables ? `<div class="dtb">${"<u></u>".repeat(4)}</div>` : "")
    + (!p.title && !p.lede && !figs && !p.charts && !p.tables ? `<span class="type-ink" data-type="data">${icon("data", 26)}</span>` : "") + "</div>";
}

// A code render's card without a picture: its first lines, the comments and the quoted words in their own shade.
function codeThumb(c, broken = false) {
  const said = broken ? `<span class="broke">Doesn't run</span>` : "";
  const lines = (c.lines || []).filter((l, i, all) => l.trim() || all.slice(i).some((x) => x.trim()));
  if (!lines.some((l) => l.trim())) return `<div class="sheet portrait"><span class="type-ink" data-type="code">${icon("code", 26)}</span></div>`;
  const paint = (l) => l.split(/((?:\/\/|#(?![0-9a-fA-F]{3,8}\b)|--\s|%%).*$|"[^"]*"|'[^']*')/).map((s, i) => (i % 2 ? `<i class="${/^["']/.test(s) ? "q" : "c"}">${esc(s)}</i>` : esc(s))).join("");
  return `<div class="sheet portrait codesheet"><pre>${lines.map(paint).join("\n")}</pre>${said}</div>`;
}

// ---------- making things

function renderTiles() {
  const tiles = $("#tiles");
  tiles.innerHTML = TILE_ORDER.map((t) => {
    const info = TYPES[t];
    const soon = !info.creatable;
    return `<button type="button" class="tile" data-type="${t}" ${soon ? `aria-disabled="true" data-tip="${esc(info.label)} aren't here yet"` : `data-tip="New ${esc(info.one.toLowerCase())}"`}
        aria-label="${soon ? `${esc(info.label)}, soon` : `New ${esc(info.one.toLowerCase())}`}">
      <span class="face">${icon(t, 36)}${soon ? '<span class="soon">Soon</span>' : ""}</span>
      <span class="name">${esc(info.one)}</span></button>`;
  }).join("") + `<button type="button" class="tile more" aria-label="More types" aria-haspopup="menu" aria-expanded="false" data-tip="More types"><span class="face">${icon("more", 22)}</span><span class="name">More</span></button>`;
  for (const b of tiles.querySelectorAll(".tile[data-type]")) {
    if (b.dataset.type === "code") { b.setAttribute("aria-haspopup", "menu"); b.addEventListener("click", () => openMenu(b, codeItems(createAndOpen))); continue; }
    b.addEventListener("click", () => { if (TYPES[b.dataset.type].creatable) createAndOpen(b.dataset.type); });
  }
  tiles.querySelector(".tile.more").addEventListener("click", (e) => newMenu(e.currentTarget));
  // A row too long for the window scrolls sideways, and fades at the end while there is more to see.
  const edge = () => tiles.classList.toggle("cut", tiles.scrollLeft + tiles.clientWidth < tiles.scrollWidth - 2);
  tiles.addEventListener("scroll", edge, { passive: true });
  if (typeof ResizeObserver === "function") new ResizeObserver(edge).observe(tiles);
}

// What is imported while in a folder goes in it.
function intoFolder() { return { folder: S.place.folder && folderOf(S.place.folder) ? S.place.folder : null }; }
function newMenu(anchor, align = "left") {
  openMenu(anchor, [...newItems(createAndOpen), "-", systemItem({ open: openMade }), "-", ...importItems(intoFolder)], { align });
}

// Made while in a folder, it goes in it.
async function openMade(a) {
  if (S.place.folder && folderOf(S.place.folder)) await api.patch(a.id, { folder: S.place.folder }).catch(() => {});
  location.href = a.url;
}

let creating = false;
// Gone to what was made: Back brings this page back as it was (the browser keeps it), and New works again.
addEventListener("pagehide", () => { creating = false; });
async function createAndOpen(type, kind) {
  if (creating) return;
  creating = true;
  try {
    await openMade(await api.create(type, null, kind));
  } catch (e) {
    toast(e.message, { error: true });
    creating = false;
  }
}

// ---------- one artifact's menu

function itemMenu(a, anchor, x, y) {
  const items = [{ label: "Open", icon: "open", onSelect: () => { location.href = a.url; } }, { label: "Select", icon: "check", onSelect: () => pickOne(a) }];
  if (!a.readOnly) items.push({ label: "Rename", icon: "edit", onSelect: () => startRename(a.id) });
  items.push({ label: a.readOnly ? "Duplicate to edit" : "Duplicate", icon: "copy", onSelect: () => duplicate(a) });
  items.push({ label: a.pinned ? "Unpin" : "Pin", icon: a.pinned ? "unpin" : "pin", onSelect: () => setPinned(a, !a.pinned) });
  items.push({ label: "Copy link", icon: "link", onSelect: () => copyLink(a) });
  if (S.groups.has(a.session) && !S.place.together) items.push({ label: "Made together", icon: "layers", hint: `${S.groups.get(a.session)} renders`, onSelect: () => goPlace(togetherUrl(a.session)) });
  items.push("-", { label: "Move to folder", icon: "folder", onSelect: () => moveDialog(a) });
  items.push({ label: a.archivedAt ? "Take out of the archive" : "Archive", icon: "archive", onSelect: () => setArchived(a, !a.archivedAt) });
  if (!a.readOnly) items.push("-", { label: "Delete", icon: "trash", danger: true, onSelect: () => remove(a) });
  openMenu(anchor, items, { align: "right", x, y });
}

async function duplicate(a) {
  try {
    const c = await api.duplicate(a.id);
    S.flash = c.id;
    const says = copiedWords(c.files);
    toast(`Made “${c.title}”${says ? `. ${says}` : ""}`, says ? { ms: 6000 } : {});
    await refresh();
  } catch (e) { toast(e.message, { error: true }); }
}

async function setPinned(a, pinned) {
  try {
    await api.patch(a.id, { pinned });
    toast(pinned ? `Pinned “${a.title}”: it shows first` : `Unpinned “${a.title}”`);
    await refresh();
  } catch (e) { toast(e.message, { error: true }); }
}

async function setArchived(a, archived) {
  try {
    await api.patch(a.id, { archived });
    toast(archived ? `Archived “${a.title}”` : `“${a.title}” is back with your renders`, { action: { label: "Undo", onClick: () => setArchived(a, !archived) } });
    await refresh();
  } catch (e) { toast(e.message, { error: true }); }
}

// ---------- folders

async function moveTo(a, folder) {
  const was = folderOf(a.folder)?.id || null;
  if ((folder || null) === was) return;
  try {
    await api.patch(a.id, { folder });
    toast(folder ? `Moved “${a.title}” to ${folderOf(folder) ? `“${folderOf(folder).name}”` : "the folder"}` : `Took “${a.title}” out of ${folderOf(was) ? `“${folderOf(was).name}”` : "its folder"}`,
      { action: { label: "Undo", onClick: () => moveTo({ ...a, folder }, was) } });
    await refresh();
  } catch (e) { toast(e.message, { error: true }); }
}

async function newFolder({ parent = null, renders } = {}) {
  const name = await promptDialog({ title: parent ? `New folder in ${folderOf(parent) ? `“${folderOf(parent).name}”` : "this folder"}` : "New folder", placeholder: "Name", confirm: "Make folder" });
  if (!name) return null;
  // the folders the renders were in: Undo puts each back there and takes the new folder away, as Move to a folder does
  const was = new Map((renders || []).map((id) => [id, folderOf(S.items.find((x) => x.id === id)?.folder)?.id || null]));
  try {
    const f = await req("POST", "/api/folders", { name, ...(parent ? { parent } : {}), ...(renders ? { renders } : {}) });
    toast(renders?.length ? `Moved to “${f.name}”` : `Made the folder “${f.name}”`, renders?.length ? { action: { label: "Undo", onClick: () => batch(async () => {
      try {
        for (const [id, folder] of was) await api.patch(id, { folder });
        await req("DELETE", `/api/folders/${encodeURIComponent(f.id)}`);
        if (S.place.folder === f.id) goPlace(f.parent ? folderUrl(f.parent) : "/");
        toast(`Put back, without the folder “${f.name}”`);
      } catch (e) { toast(e.message, { error: true }); }
      await refresh();
    }) } } : {});
    await refresh();
    return f;
  } catch (e) { toast(e.message, { error: true }); return null; }
}

async function renameFolder(f, name, undo = true) {
  const had = f.name, saving = saveName(folderAt(f.id), { name });
  f.name = name;
  render();
  try { await saving; if (undo) renamed(name, () => renameFolder(f, had, false)); } catch (e) { f.name = had; toast(e.message, { error: true }); }
  await refresh();
}

async function changeFolder(f, patch, said) {
  try { const r = await req("PATCH", `/api/folders/${encodeURIComponent(f.id)}`, patch); if (said) toast(said(r)); await refresh(); } catch (e) { toast(e.message, { error: true }); }
}

async function removeFolder(f) {
  const n = S.items.filter((a) => a.folder === f.id).length, up = folderOf(f.parent), inner = S.folders.filter((x) => x.parent === f.id);
  const to = up ? `to “${up.name}”` : "back to Renders";
  // What's in it, renders and folders, and where each goes; nothing in it is deleted.
  const folders = inner.length ? (inner.length === 1 ? `the folder “${inner[0].name}”` : `the ${inner.length} folders`) + " inside it" : "";
  const ok = await confirmDialog({
    title: `Delete the folder “${f.name}”?`,
    body: n || inner.length
      ? `No render is deleted: ${[n ? `the ${n === 1 ? "one" : n} in it` : "", folders].filter(Boolean).join(" and ")} ${n + inner.length === 1 ? "goes" : "go"} ${to}.`
      : "It's empty.",
    confirm: "Delete folder", danger: true,
  });
  if (!ok) return;
  try {
    const r = await req("DELETE", `/api/folders/${encodeURIComponent(f.id)}`);
    if (S.place.folder === f.id) goPlace(f.parent ? folderUrl(f.parent) : "/");
    toast(`Deleted the folder “${f.name}”`, { ms: 10000, action: { label: "Undo", onClick: async () => {
      try {
        await req("POST", "/api/folders", { id: r.id, name: r.name, parent: r.parent, renders: r.renders });
        for (const x of r.folders) await req("PATCH", `/api/folders/${encodeURIComponent(x)}`, { parent: r.id, ...(r.names[x] ? { name: r.names[x] } : {}) });
        await refresh();
      } catch (e) { toast(e.message, { error: true }); }
    } } });
    await refresh();
  } catch (e) { toast(e.message, { error: true }); }
}

function folderMenu(f, anchor, x, y) {
  openMenu(anchor, [
    { label: "Rename", icon: "edit", onSelect: async () => { const name = await promptDialog({ title: "Rename folder", value: f.name, confirm: "Rename" }); if (name && name !== f.name) renameFolder(f, name); } },
    { label: "New folder inside", icon: "folderPlus", onSelect: () => newFolder({ parent: f.id }) },
    { label: "Move to folder", icon: "folder", onSelect: () => pickFolder({ title: `Move “${f.name}”`, now: f.parent, top: "No folder", not: under(S.folders, f.id), onPick: (id) => changeFolder(f, { parent: id }, () => `Moved “${f.name}”`) }) },
    "-",
    { label: "Delete folder", icon: "trash", danger: true, onSelect: () => removeFolder(f) },
  ], { x, y });
}

const moveDialog = (a) => pickFolder({
  title: `Move “${a.title}”`, now: folderOf(a.folder)?.id || null, top: "No folder",
  onPick: (id) => moveTo(a, id), onNew: () => newFolder({ renders: [a.id] }),
});

// Every folder as a list to pick from, the one it's in ticked. not: folders that can't be picked.
function pickFolder({ title, now = null, top, not = [], onPick, onNew = null }) {
  const d = document.createElement("dialog");
  d.className = "oa-dialog pick-folder";
  d.setAttribute("aria-labelledby", "pick-title");
  const line = (id, name, depth, ic) => `<button type="button" data-pick="${esc(id || "")}" aria-pressed="${(now || null) === (id || null)}" style="--depth:${depth}"><span class="ic">${icon(ic, 16)}</span><span class="name">${esc(name)}</span>${(now || null) === (id || null) ? icon("check", 16) : ""}</button>`;
  d.innerHTML = `<h2 id="pick-title">${esc(title)}</h2><div class="pick-list">${line(null, top, 0, "layers")}${folderTree(S.folders).filter((f) => !not.includes(f.id)).map((f) => line(f.id, f.name, f.depth, "folder")).join("")}</div>
    <div class="actions">${onNew ? `<button type="button" class="btn" data-new>${icon("folderPlus", 16)}New folder</button>` : ""}<button type="button" class="btn" data-close>Cancel</button></div>`;
  document.body.append(d);
  d.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b && e.target !== d) return;
    d.close();
    if (b?.dataset.new != null) onNew();
    else if (b?.dataset.pick != null && (b.dataset.pick || null) !== (now || null)) onPick(b.dataset.pick || null);
  });
  d.addEventListener("close", () => d.remove());
  d.showModal();
  (d.querySelector('[aria-pressed="true"]') || d.querySelector("button")).focus();
}

// Cards and folders dropped on a folder, on Renders (out of its folder) or on the Archive.
function bindDrops() {
  dropToImport(intoFolder);
  const at = (e) => e.target.closest?.("a[data-folder], #side-home, #side-archive");
  const kind = (e) => (e.dataTransfer?.types.includes(DRAG) ? "render" : e.dataTransfer?.types.includes(DRAG_FOLDER) ? "folder" : null);
  const clear = () => document.querySelectorAll(".drop-on").forEach((x) => x.classList.remove("drop-on"));
  document.addEventListener("dragstart", (e) => {
    const f = e.target.closest?.("#folder-list a[data-folder]");
    if (f) { e.dataTransfer.setData(DRAG_FOLDER, f.dataset.folder); e.dataTransfer.effectAllowed = "copyLinkMove"; }
  });
  document.addEventListener("dragover", (e) => {
    const k = kind(e), el = k && at(e);
    clear();
    if (!el || (k === "folder" && el.id === "side-archive")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    el.classList.add("drop-on");
  });
  document.addEventListener("dragend", clear);
  document.addEventListener("drop", (e) => {
    const k = kind(e), el = k && at(e);
    clear();
    if (!el) return;
    e.preventDefault();
    const to = el.dataset.folder || null;
    if (k === "folder") {
      const f = folderOf(e.dataTransfer.getData(DRAG_FOLDER));
      if (f && el.id !== "side-archive" && to !== (f.parent || null) && !(to && under(S.folders, f.id).includes(to))) changeFolder(f, { parent: to }, () => `Moved “${f.name}”`);
      return;
    }
    const ids = e.dataTransfer.getData(DRAG).split(" ");
    if (ids.length > 1) { if (el.id === "side-archive") archiveMany(ids, true); else moveMany(ids, to); return; }
    const a = S.items.find((x) => x.id === ids[0]);
    if (!a) return;
    if (el.id === "side-archive") { if (!a.archivedAt) setArchived(a, true); } else moveTo(a, to);
  });
}

async function copyLink(a) {
  const url = new URL(a.url, location.href).href;
  try { await navigator.clipboard.writeText(url); toast("Link copied"); }
  catch { toast(url); }
}

async function remove(a) {
  const ok = await confirmDialog({
    title: `Delete “${a.title}”?`,
    body: "It moves to the Trash, where you can restore it.",
    confirm: "Delete", danger: true,
  });
  if (!ok) return;
  try {
    const r = await api.remove(a.id);
    deletedToast(a.title, r.trashId);
    await refresh();
  } catch (e) { toast(e.message, { error: true }); }
}

function deletedToast(title, trashId) {
  toast(`Moved “${title}” to the Trash`, trashId ? { ms: 10000, action: { label: "Undo", onClick: () => restore({ trashId }) } } : {});
}

// A render deleted or duplicated on its own page says so here, where that page sends you.
function flashFromArtifact() {
  let f = null;
  try { f = JSON.parse(sessionStorage.getItem("oa-flash") || "null"); sessionStorage.removeItem("oa-flash"); } catch {}
  if (f?.deleted) deletedToast(f.deleted, f.trashId);
}

// -> true once the server has it
async function renameRender(a, v) {
  const id = a.id;
  if (!S.held.has(id)) S.held.set(id, { updatedAt: a.updatedAt, openedAt: a.openedAt, at: Date.now() });
  const had = a.title, saving = saveName(renderAt(id), { title: v }, { was: had });
  a.title = v;
  render();
  try { await saving; return true; } catch (e) { a.title = had; toast(e.message, { error: true }); return false; }
}

// Rename in place: the title becomes a field; Enter or leaving it saves, Esc cancels. The toast has an Undo.
function startRename(id) {
  const a = S.items.find((x) => x.id === id);
  if (!a) return;
  S.renaming = id;
  const holder = $("#results").querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (!holder) { S.renaming = null; return; }
  const link = holder.querySelector("a");
  const title = holder.querySelector(".card-title, .row-title");
  const input = document.createElement("input");
  input.className = "rename-input";
  input.value = a.title;
  input.setAttribute("aria-label", "New title");
  link.removeAttribute("href");
  title.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    // Ended by a key (Return, Esc): the render keeps the focus, so the next Tab goes on from it, not from the top.
    const keys = document.activeElement === input;
    const v = input.value.trim();
    S.renaming = null;
    S.dirty = false;
    if (save && v && v !== a.title) {
      const had = a.title;
      if (await renameRender(a, v)) renamed(v, async () => { await renameRender(a, had); await refresh(); });
    }
    await refresh();
    if (keys) $("#results").querySelector(`[data-id="${CSS.escape(id)}"] a`)?.focus({ preventScroll: false });
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  input.addEventListener("blur", () => finish(true));
  input.addEventListener("click", (e) => e.preventDefault());
  // Back, a link or closing the tab while typing the name: it is kept, as leaving the field keeps it (a request that
  // outlives the page; the page's own save would be cut off with it).
  const leave = () => {
    removeEventListener("pagehide", leave);
    const v = input.value.trim();
    if (done || !v || v === a.title) return;
    done = true;
    fetch(renderAt(id), { method: "PATCH", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ title: v }) }).catch(() => {});
  };
  addEventListener("pagehide", leave);
}

// ---------- several at once
//
// A box on each card and row (on hover with a mouse; always, once one is picked), shift for everything in between,
// and Select in a render's menu (the way on a phone). Once one is picked a click or tap on a render picks it instead of
// opening it, and one bar at the bottom acts on all of them: one question, one toast, one Undo.

const keyOf = (a) => (TRASH ? a.trashId : a.id);
const pickBox = (a) => `<button type="button" class="pick" role="checkbox" aria-checked="false" data-pick="${esc(keyOf(a))}" aria-label="Select ${esc(a.title)}"><span class="box">${icon("check", 12)}</span></button>`;
const shownKeys = () => [...$("#results").querySelectorAll(".pick")].map((b) => b.dataset.pick);
const picked = () => S.picks.list().map((k) => (TRASH ? S.trash.find((x) => x.trashId === k) : S.items.find((x) => x.id === k))).filter(Boolean);

function syncPicks() {
  const box = $("#results"), on = S.picks.size > 0;
  box.classList.toggle("picking", on);
  for (const b of box.querySelectorAll(".pick")) {
    const p = S.picks.has(b.dataset.pick);
    b.setAttribute("aria-checked", String(p));
    b.closest("[data-id]")?.classList.toggle("picked", p);
  }
  renderBar();
}

function pickAt(key, shift) {
  if (shift && S.picks.anchor != null) S.picks.range(shownKeys(), key); else S.picks.toggle(key);
  syncPicks();
}

function pickOne(a) {
  S.picks.add(keyOf(a));
  syncPicks();
}

function clearPicks() {
  if (!S.picks.size) return;
  S.picks.clear();
  syncPicks();
}

// The bar: how many, and what can be done to them all. Nothing of it is on the page until one is picked.
function renderBar() {
  let bar = $("#pick-bar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "pick-bar";
    bar.className = "pick-bar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Selected renders");
    bar.hidden = true;
    bar.addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (b && !b.disabled) barAct(b.dataset.act); });
    $(".main").append(bar);
  }
  const n = S.picks.size;
  const lost = !n && S.barKeys && (bar.contains(document.activeElement) || document.activeElement === document.body);
  bar.hidden = !n;
  document.body.classList.toggle("picking", !!n);
  // Done with them (moved, archived, deleted, cleared from the bar): the focus goes back to the first of them still
  // shown, or to the list, not to the top of the page.
  if (!n) {
    if (lost) {
      const box = $("#results"), k = S.barKeys.find((x) => box.querySelector(`[data-id="${CSS.escape(x)}"]`));
      (k ? box.querySelector(`[data-id="${CSS.escape(k)}"]`).querySelector("a, button:not(.pick)") : box.querySelector("a, button") || box)?.focus();
    }
    S.barKeys = null;
    return;
  }
  S.barKeys = S.picks.list();
  const shown = shownKeys().length, had = bar.contains(document.activeElement) ? document.activeElement.dataset.act : null;
  const acts = TRASH ? [["restore", "Restore", "undo"], ["purge", "Delete for good", "trash", true]]
    : [["move", "Move", "folder"], S.place.archive ? ["unarchive", "Take out", "archive"] : ["archive", "Archive", "archive"], ["delete", "Delete", "trash", true]];
  bar.innerHTML = `<span class="pick-n">${n} selected</span>${n < shown ? `<button type="button" class="link-btn" data-act="all">Select all ${shown}</button>` : ""}
    <span class="pick-acts">${acts.map(([k, l, ic, d]) => `<button type="button" class="btn small${d ? " danger" : ""}" data-act="${k}"${S.busy ? " disabled" : ""}>${icon(ic, 14)}<span>${l}</span></button>`).join("")}</span>
    <button type="button" class="icon-btn" data-act="clear" aria-label="Clear the selection" data-tip="Clear  Esc">${icon("x", 16)}</button>`;
  if (had) bar.querySelector(`[data-act="${had}"]`)?.focus();
}

function barAct(act) {
  if (act === "clear") { clearPicks(); return; }
  if (act === "all") { S.picks.all(shownKeys()); syncPicks(); return; }
  const list = picked();
  if (!list.length) { clearPicks(); return; }
  if (act === "move") moveManyDialog(list);
  else if (act === "archive" || act === "unarchive") archiveMany(list.map((a) => a.id), act === "archive");
  else if (act === "delete") removeMany(list);
  else if (act === "restore") restoreMany(list);
  else if (act === "purge") purgeMany(list);
}

// One batch at a time; the bar's buttons wait while it runs.
async function batch(fn) {
  if (S.busy) return;
  S.busy = true;
  renderBar();
  if (TRASH) $("#restore-all").disabled = $("#empty-trash").disabled = true;
  try { await fn(); } finally { S.busy = false; renderBar(); if (TRASH) $("#restore-all").disabled = $("#empty-trash").disabled = false; }
}
const tell = (o, more = {}) => toast(o.text, o.error ? { error: true, ms: 8000 } : more);

async function removeMany(list) {
  const can = list.filter((a) => !a.readOnly), ro = list.length - can.length;
  if (!can.length) { toast(`${ro === 1 ? "That one is" : "Those are"} read-only, so ${ro === 1 ? "it stays" : "they stay"}.`); return; }
  const ok = await confirmDialog({
    title: `Delete ${named(can)}?`,
    body: `${can.length === 1 ? "It moves" : "They move"} to the Trash, where you can restore ${can.length === 1 ? "it" : "them"}.${ro ? ` ${ro === 1 ? "The read-only one stays" : `The ${ro} read-only ones stay`}.` : ""}`,
    confirm: can.length === 1 ? "Delete" : `Delete ${can.length}`, danger: true,
  });
  if (!ok) return;
  await batch(async () => {
    const r = await eachOf(can, (a) => api.remove(a.id));
    S.picks.clear();
    const back = r.done.map((x) => x.value?.trashId).filter(Boolean);
    tell(outcome("Moved", r, " to the Trash"), back.length ? { ms: 10000, action: { label: "Undo", onClick: () => batch(async () => {
      const u = await eachOf(back, (t) => api.restore(t));
      tell(outcome("Restored", { done: u.done.map((x) => ({ item: x.value })), failed: u.failed }));
      await refresh();
    }) } } : {});
    await refresh();
  });
}

function moveManyDialog(list) {
  const ids = list.map((a) => a.id), at = new Set(list.map((a) => folderOf(a.folder)?.id || null));
  pickFolder({
    title: `Move ${named(list)}`, now: at.size === 1 ? [...at][0] : "(several)", top: "No folder",
    onPick: (id) => moveMany(ids, id), onNew: async () => { if (await newFolder({ renders: ids })) clearPicks(); },
  });
}

// Each goes to the folder; Undo puts each back in the one it came from.
async function moveMany(ids, folder) {
  const list = ids.map((id) => S.items.find((x) => x.id === id)).filter((a) => a && (folderOf(a.folder)?.id || null) !== (folder || null));
  if (!list.length) { clearPicks(); return; }
  const was = new Map(list.map((a) => [a.id, folderOf(a.folder)?.id || null]));
  const where = folder ? (folderOf(folder) ? `“${folderOf(folder).name}”` : "the folder") : null;
  await batch(async () => {
    const r = await eachOf(list, (a) => api.patch(a.id, { folder }));
    S.picks.clear();
    const moved = r.done.map((x) => x.item);
    tell(where ? outcome("Moved", r, ` to ${where}`) : outcome("Took", r, " out of their folders"), moved.length ? { action: { label: "Undo", onClick: () => batch(async () => {
      const u = await eachOf(moved, (a) => api.patch(a.id, { folder: was.get(a.id) }));
      tell(outcome("Put back", u));
      await refresh();
    }) } } : {});
    await refresh();
  });
}

async function archiveMany(ids, archived) {
  const list = ids.map((id) => S.items.find((x) => x.id === id)).filter((a) => a && !!a.archivedAt !== archived);
  if (!list.length) { clearPicks(); return; }
  await batch(async () => {
    const r = await eachOf(list, (a) => api.patch(a.id, { archived }));
    S.picks.clear();
    const done = r.done.map((x) => x.item);
    tell(archived ? outcome("Archived", r) : outcome("Took", r, " out of the archive"), done.length ? { action: { label: "Undo", onClick: () => batch(async () => {
      const u = await eachOf(done, (a) => api.patch(a.id, { archived: !archived }));
      tell(outcome(archived ? "Took" : "Archived", u, archived ? " out of the archive" : ""));
      await refresh();
    }) } } : {});
    await refresh();
  });
}

// Out of the Trash needs no question; Undo puts them back in.
async function restoreMany(list) {
  await batch(async () => {
    const r = await eachOf(list, (a) => api.restore(a.trashId));
    S.picks.clear();
    const back = r.done.map((x) => x.value).filter(Boolean);
    const one = r.done.length === 1 && !r.failed.length ? back[0] : null;
    tell(outcome("Restored", r), one ? { action: { label: "Open", onClick: () => { location.href = one.url; } } } : back.length ? { ms: 10000, action: { label: "Undo", onClick: () => batch(async () => {
      const u = await eachOf(back, (a) => api.remove(a.id));
      tell(outcome("Moved", { done: u.done.map((x, i) => ({ item: x.item })), failed: u.failed }, " back to the Trash"));
      await refresh();
    }) } } : {});
    await refresh();
  });
}

// For good: asked once, with how many; then gone from the list at once, and from the disk only after a few seconds in
// which the line at the bottom can undo it (as Gmail's Undo send): the wrong one emptied too early comes back with one
// click. Leaving the page meanwhile deletes them then. (The server deletes at once when asked: the wait is here, so
// it is the same on the hosted site.)
const leavingMs = () => globalThis.OA_LEAVING_MS ?? 10000;     // (a test without a browser makes it 0)
const leaving = new Map();          // trashId -> the Trash's row, deleted for good when its few seconds are up
let leavingTimer = null, leavingAll = false;
addEventListener("pagehide", () => {
  for (const id of leaving.keys()) fetch(`/api/trash/${encodeURIComponent(id)}`, { method: "DELETE", keepalive: true }).catch(() => {});
  leaving.clear();
});
async function purgeMany(list, { all = false } = {}) {
  const files = list.reduce((n, a) => n + (a.files || 0), 0), one = list.length === 1;
  const ok = await confirmDialog({
    title: all ? "Empty the Trash?" : `Delete ${named(list)} for good?`,
    body: `${all ? (one ? `“${list[0].title}” is deleted` : `All ${list.length} renders in it are deleted`) : one ? "It's gone" : "They're gone"} for good, with ${one ? "its" : "their"} versions and comments.${files ? ` The ${many(files, "file")} ${one ? "it keeps" : "they keep"} ${files === 1 ? "goes" : "go"} too.` : ""} Once the line at the bottom goes, this can't be undone.`,
    confirm: all ? (one ? "Empty trash" : `Delete all ${list.length}`) : one ? "Delete for good" : `Delete ${list.length} for good`, danger: true,
  });
  if (!ok) return;
  S.picks.clear();
  for (const a of list) leaving.set(a.trashId, a);
  S.trash = S.trash.filter((t) => !leaving.has(t.trashId));
  render();
  const mine = new Set(list.map((a) => a.trashId));
  const undo = () => {
    if (![...mine].some((id) => leaving.has(id))) { toast("Too late: it was deleted for good a moment ago", { error: true }); return; }
    for (const id of mine) leaving.delete(id);
    toast(one ? `“${list[0].title}” is back in the Trash` : `The ${list.length} renders are back in the Trash`);
    refresh();
  };
  leavingAll ||= all;
  toast(`${all ? `Emptying the Trash: ${one ? `“${list[0].title}”` : `${list.length} renders`}` : `Deleting ${one ? `“${list[0].title}”` : `${list.length} renders`} for good`} in a few seconds. Leaving this page deletes ${one ? "it" : "them"} at once.`, { ms: Math.max(leavingMs(), 1), action: { label: "Undo", onClick: undo } });
  clearTimeout(leavingTimer);
  leavingTimer = setTimeout(goForGood, leavingMs());
}
// The few seconds are up: what is still waiting goes for good. What is said comes from the Trash read again: exactly
// what went, what's still there, what came in meanwhile.
async function goForGood() {
  const list = [...leaving.values()], all = leavingAll;
  leaving.clear();
  leavingAll = false;
  if (!list.length) return;
  await batch(async () => {
    const r = await eachOf(list, (a) => api.purge(a.trashId));
    for (const x of r.done) if (!S.items.some((i) => i.id === x.item.id)) dropUnsaved(x.item.id);
    tell(await refresh() ? afterGood(list, S.trash, r, { all }) : outcome("Deleted", r, " for good"));
  });
}

// The whole Trash: back out without a question (Undo puts them back in), or emptied after one that says how many.
function bindTrash() {
  if (!TRASH) return;
  $("#restore-all").addEventListener("click", () => { if (S.trash.length) restoreMany([...S.trash]); });
  $("#empty-trash").addEventListener("click", () => { if (S.trash.length) purgeMany([...S.trash], { all: true }); });
}

// Arrows from render to render, as in Finder: on the same part (its box, its name, its ···); up and down a row of the
// grid, or one in the list. Home and End: the first and the last.
function bindArrows() {
  $("#results").addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.defaultPrevented || e.target.closest("input, textarea, [contenteditable], .hits")) return;
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const box = $("#results"), here = e.target.closest("[data-id]");
    if (!here || here.parentElement !== box) return;
    const all = [...box.children].filter((x) => x.dataset.id), i = all.indexOf(here);
    const grid = box.classList.contains("grid") && all.length > 1;
    const cols = grid ? Math.max(1, all.filter((x) => x.offsetTop === all[0].offsetTop).length) : 1;
    const by = { ArrowUp: -cols, ArrowDown: cols, ArrowLeft: grid ? -1 : 0, ArrowRight: grid ? 1 : 0 }[e.key];
    const j = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : i + by;
    if (!by && e.key.startsWith("Arrow")) return;
    e.preventDefault();
    const to = all[Math.max(0, Math.min(all.length - 1, j))];
    if (!to || to === here) return;
    const part = [".pick", ".more", ".restore"].find((p) => e.target.matches(p));
    (part && to.querySelector(part) || to.querySelector("a, .restore, button:not(.pick)"))?.focus();
    to.scrollIntoView({ block: "nearest" });
  });
}

function bindPicks() {
  // On the box: pick it (shift: and all between). On the render itself while some are picked, or with shift: the same,
  // instead of opening it. A link to a place inside (a search hit) and ⌘/Ctrl-click still open.
  $("#results").addEventListener("click", (e) => {
    if (e.target.closest("input, .more, .restore, .hits")) return;
    const key = e.target.closest("[data-id]")?.querySelector(".pick")?.dataset.pick;
    if (!key) return;
    const onBox = e.target.closest(".pick"), onIt = e.target.closest(".card-link, .row-link");
    if (!onBox && !(onIt && (S.picks.size || (e.shiftKey && !TRASH)) && !e.metaKey && !e.ctrlKey && !e.altKey)) return;
    e.preventDefault();
    pickAt(key, e.shiftKey);
  });
  document.addEventListener("keydown", (e) => {
    if (!S.picks.size || document.querySelector("dialog[open]") || e.target.closest?.("input, textarea, [contenteditable]")) return;
    if (e.key === "Escape" && !document.body.classList.contains("nav-open")) { e.preventDefault(); clearPicks(); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") { e.preventDefault(); S.picks.all(shownKeys()); syncPicks(); }
  });
}

// ---------- the controls

function setShow(show) {
  S.show = show;
  store("oa-home-show", JSON.stringify(show));
  syncFilter();
  if (S.query.trim()) look();
  renderResults();
}

function syncFilter() {
  const on = isFiltered(S.show);
  $("#btn-filter .dot").hidden = !on;
  $("#btn-filter").setAttribute("aria-label", on ? `Filter and sort: ${describe(S.show, (t) => TYPES[t]?.label || t)}` : "Filter and sort");
}

// Everything about what shows, behind one button: the types, what else to keep, the order, and on a phone the view.
// It stays open while things are picked, and the page follows at once.
function openShow(anchor) {
  const d = document.createElement("dialog");
  d.className = "show-panel";
  d.setAttribute("aria-label", "Filter and sort");
  const pick = (name, map, now) => `<div class="seg" role="group" aria-label="${name}">${Object.entries(map).map(([k, l]) => `<button type="button" data-set="${name === "Sort by" ? "sort" : name === "View" ? "view" : "within"}" data-v="${k}" aria-pressed="${String(now) === k}">${l}</button>`).join("")}</div>`;
  const chip = (attr, on, label, html = "") => `<button type="button" class="chip-btn" ${attr} aria-pressed="${on}">${html}${esc(label)}</button>`;
  const here = new Set(S.items.map((a) => a.type));
  const draw = () => {
    const s = S.show, at = document.activeElement?.dataset, again = d.contains(document.activeElement) && at ? JSON.stringify(at) : null;
    // The types there are, and any picked that has none left.
    const types = [...MENU_ORDER, ...[...here].filter((t) => !MENU_ORDER.includes(t))].filter((t) => here.has(t) || s.types.includes(t));
    d.innerHTML = `<div class="show-head"><h2>Filter and sort</h2><button type="button" class="link-btn" data-clear ${isFiltered(s) ? "" : "hidden"}>Show all</button><button type="button" class="icon-btn" data-close aria-label="Close">${icon("x", 16)}</button></div>
      <div class="chips">${types.map((t) => chip(`data-type-on="${esc(t)}"`, s.types.includes(t), TYPES[t]?.label || t, `<span class="type-ink" data-type="${esc(t)}">${icon(t, 15)}</span>`)).join("")}
        ${chip("data-flag=\"pinned\"", s.pinned, "Pinned", icon("pin", 15))}${S.items.some((a) => a.readOnly) || s.mine ? chip("data-flag=\"mine\"", s.mine, "Ones I can edit", icon("edit", 15)) : ""}</div>
      <h3>Changed</h3>${pick("Changed", WITHIN, s.within)}
      <h3>Sort by</h3>${pick("Sort by", SORTS, s.sort)}
      <div class="phone-only"><h3>View</h3>${pick("View", { grid: "Grid", list: "List" }, S.view)}</div>`;
    if (again) [...d.querySelectorAll("button")].find((b) => JSON.stringify(b.dataset) === again)?.focus();
  };
  draw();
  d.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) { if (e.target === d) d.close(); return; }
    const s = S.show, v = b.dataset;
    if (v.close != null) { d.close(); return; }
    if (v.clear != null) setShow({ ...PLAIN, sort: s.sort });
    else if (v.typeOn) setShow({ ...s, types: s.types.includes(v.typeOn) ? s.types.filter((t) => t !== v.typeOn) : [...s.types, v.typeOn] });
    else if (v.flag) setShow({ ...s, [v.flag]: !s[v.flag] });
    else if (v.set === "view") setView(v.v);
    else if (v.set) setShow({ ...s, [v.set]: v.set === "within" ? Number(v.v) : v.v });
    draw();
  });
  d.addEventListener("close", () => { d.remove(); anchor.setAttribute("aria-expanded", "false"); anchor.focus(); });
  document.body.append(d);
  anchor.setAttribute("aria-expanded", "true");
  d.showModal();
  // Under its button; on a phone the CSS puts it at the bottom.
  const r = anchor.getBoundingClientRect();
  d.style.setProperty("--top", `${Math.round(r.bottom + 6)}px`);
  d.style.setProperty("--right", `${Math.round(document.documentElement.clientWidth - r.right)}px`);
  d.querySelector(".chip-btn, button").focus();
}

function setView(v) {
  S.view = v;
  store("oa-view", v);
  syncView();
  renderResults();
}

function syncView() {
  const b = $("#btn-view");
  const toList = S.view === "grid";
  b.querySelector(".ic").innerHTML = icon(toList ? "list" : "grid", 16);
  b.setAttribute("aria-label", toList ? "Show as list" : "Show as grid");
  b.dataset.tip = toList ? "List view" : "Grid view";
}

function openSearch() {
  $("#search-box").hidden = false;
  $("#btn-search").hidden = true;
  $("#search").focus();
}

// The words searched are in the address (?q=), so a reload, or the link sent on, shows the same search.
function keepQuery(q) {
  const u = new URL(location.href);
  if (q) u.searchParams.set("q", q); else u.searchParams.delete("q");
  if (u.href !== location.href) history.replaceState(history.state, "", u.pathname + u.search + u.hash);
}

function closeSearch() {
  keepQuery("");
  S.query = "";
  S.found = null;
  asker.stop();
  $("#search").value = "";
  $("#search-box").hidden = true;
  $("#btn-search").hidden = false;
  render();
}

// Home or the trash: the heading, the sidebar's current item, and the controls that make sense there.
function setMode() {
  if (!TRASH) return;
  $("#side-trash").classList.add("active");
  $("#side-trash").setAttribute("aria-current", "page");
  document.title = "Trash · OpenRender";
  $("#heading").textContent = "Trash";
  $(".make").hidden = true;
  $("#trash-note").hidden = false;
  for (const b of ["#btn-filter", "#btn-view", "#btn-new"]) $(b).hidden = true;
}

// Below 760px the sidebar is a drawer, opened from the button by the heading.
function setDrawer(open) {
  document.body.classList.toggle("nav-open", open);
  $("#scrim").hidden = !open;
  $("#nav-open").setAttribute("aria-expanded", String(open));
  $(".main").inert = open;       // under the drawer: nothing there to tab to
  if (open) $("#sidebar").querySelector("a, button")?.focus();
}

function syncThemeButton() {
  const t = getTheme();
  $("#theme-btn .ic").innerHTML = icon(t === "dark" ? "moon" : t === "light" ? "sun" : "monitor", 16);
  $("#theme-label").textContent = `Theme: ${t[0].toUpperCase()}${t.slice(1)}`;
  swapDarkPictures();
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => swapDarkPictures());

// A theme change: each dashboard card with a dark picture swaps to the one that matches.
function swapDarkPictures() {
  for (const img of document.querySelectorAll(".thumb img[data-light]")) img.src = homeDark() ? img.dataset.dark : img.dataset.light;
}

function bind() {
  $("#btn-search").addEventListener("click", openSearch);
  $("#side-search").addEventListener("click", openSearch);
  $("#search").addEventListener("input", (e) => { S.query = e.target.value; S.found = null; keepQuery(S.query.trim() ? S.query : ""); renderResults(); look(); });
  const asked = TRASH ? null : new URLSearchParams(location.search).get("q");
  if (asked) setTimeout(() => { openSearch(); $("#search").value = asked; S.query = asked; S.found = null; renderResults(); look(); });      // (once the page's code has all loaded)
  $("#search").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); closeSearch(); $("#btn-search").focus(); } });
  $("#search").addEventListener("blur", () => { if (!S.query) closeSearch(); });

  $("#btn-filter").addEventListener("click", (e) => openShow(e.currentTarget));
  syncFilter();
  syncView();
  $("#btn-view").addEventListener("click", () => setView(S.view === "grid" ? "list" : "grid"));

  // Folders: links, their menus, and what's dropped on them.
  $("#new-folder").addEventListener("click", () => newFolder());
  $("#folder-more").addEventListener("click", (e) => { const f = folderOf(S.place.folder); if (f) folderMenu(f, e.currentTarget); });
  $("#folder-list").addEventListener("click", (e) => { const b = e.target.closest("[data-folder-more]"), f = b && folderOf(b.dataset.folderMore); if (f) folderMenu(f, b); });
  $("#folder-list").addEventListener("contextmenu", (e) => { const l = e.target.closest("a[data-folder]"), f = l && folderOf(l.dataset.folder); if (f) { e.preventDefault(); folderMenu(f, null, e.clientX, e.clientY); } });
  document.addEventListener("click", (e) => {
    const l = e.target.closest("a[data-place]");
    if (!l || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button || TRASH) return;
    e.preventDefault();
    goPlace(l.getAttribute("href"));
  });
  addEventListener("popstate", () => goPlace(location.href, false));
  bindDrops();
  bindPicks();
  bindArrows();
  bindTrash();
  bindPalette(() => ({}));

  $("#btn-new").addEventListener("click", (e) => newMenu(e.currentTarget, "right"));
  $("#side-new").addEventListener("click", (e) => newMenu(e.currentTarget));
  $("#theme-btn").addEventListener("click", (e) => openMenu(e.currentTarget, themeMenuItems(syncThemeButton)));

  for (const h of document.querySelectorAll(".side-head")) {
    const key = "oa-side-" + h.closest("section").id;
    const list = document.getElementById(h.getAttribute("aria-controls"));
    const set = (open) => { h.setAttribute("aria-expanded", String(open)); list.hidden = !open; };
    set(store(key) !== "closed");
    h.addEventListener("click", () => {
      const open = h.getAttribute("aria-expanded") !== "true";
      set(open);
      store(key, open ? "open" : "closed");
    });
  }

  $("#nav-open").addEventListener("click", () => setDrawer(!document.body.classList.contains("nav-open")));
  $("#scrim").addEventListener("click", () => setDrawer(false));
  $("#sidebar").addEventListener("click", (e) => { if (e.target.closest("a")) setDrawer(false); });
  $("#side-search").addEventListener("click", () => setDrawer(false));
  matchMedia("(min-width: 761px)").addEventListener("change", (e) => { if (e.matches) setDrawer(false); });

  // Shift+F10 on a render or a folder opens its menu, as a right-click does (a Mac sends no such event for the key).
  document.addEventListener("keydown", (e) => {
    if (e.key !== "F10" || !e.shiftKey || document.querySelector("dialog[open]")) return;
    const b = e.target.closest?.(".card, .row, .side-folder")?.querySelector(".more, .side-more");
    if (b && !e.target.closest("input")) { e.preventDefault(); b.click(); }
  });
  $("#skip").addEventListener("click", (e) => { e.preventDefault(); const first = $("#results").querySelector("a, button") || $("#results"); first.focus(); first.scrollIntoView({ block: "center" }); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("nav-open")) { setDrawer(false); $("#nav-open").focus(); return; }
    const typing = e.target.closest("input, textarea, [contenteditable]");
    if (e.key === "/" && !typing && !document.querySelector("dialog[open]")) { e.preventDefault(); openSearch(); }
  });
  window.addEventListener("pageshow", (e) => { if (e.persisted) refresh(); });
  window.addEventListener("blur", closeMenu);
}

// Other folders on this machine with renders in them (server.mjs dataFolders): said under the heading, so renders kept
// elsewhere never seem gone. Nothing is moved; the line says how to open those.
// And a higher OpenRender already on this computer (lib/newer.mjs): the line that says how to get it.
async function dataNote() {
  const info = await fetch("/api/info").then((r) => r.json()).catch(() => null), d = info?.data;
  const up = $("#newer-note");
  if (up && typeof info?.newer === "string") { up.textContent = info.newer; up.hidden = false; }
  const el = $("#data-note");
  if (!d?.others?.length || !el) return;
  const each = d.others.map((o) => `<code>${esc(o.dir)}</code> (${o.renders} render${o.renders === 1 ? "" : "s"})`).join(" and ");
  el.innerHTML = `These are the renders in <code>${esc(d.dir)}</code>. More are kept in ${each}: start OpenRender with <code>OPENRENDER_DATA</code> set to ${d.others.length === 1 ? "that folder" : "one of those"} to open them.`;
  el.hidden = false;
}
