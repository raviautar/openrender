// OpenRender home: the gallery. Lists renders from /api/artifacts and keeps the list live from /api/events.
// At /trash it shows the trash instead: what was deleted, to restore or delete for good.

import {
  api, onEvents, icon, typeMark, esc, relTime, openMenu, closeMenu, confirmDialog, toast, TYPES, TILE_ORDER, MENU_ORDER, oneOf, newItems, codeItems,
  themeMenuItems, getTheme, store,
} from "./ui.js";

// Old links (/#/<canvas>/<page>) open the artifact's page.
function oldLink() {
  const m = location.hash.match(/^#\/([^/]+)(?:\/(.+))?$/);
  if (m) location.replace(`/a/${m[1]}${m[2] ? "#page-" + m[2] : ""}`);
}
oldLink();
window.addEventListener("hashchange", oldLink);

const $ = (s, el = document) => el.querySelector(s);
const TRASH = location.pathname === "/trash";
const S = {
  items: [], loaded: false, trash: [],
  tab: "all", query: "", type: null,
  view: store("oa-view") === "list" ? "list" : "grid",
  renaming: null,          // id being renamed
  dirty: false,            // a refresh waited for a rename to end
  flash: null,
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
onEvents(() => scheduleRefresh(), () => refresh());
setInterval(() => { if (!S.renaming) render(); }, 60000);   // "2m ago" keeps moving

let refreshTimer = null;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, 120);
}

async function refresh() {
  try {
    const [items, trash] = await Promise.all([api.list(), TRASH ? api.trash() : Promise.resolve(S.trash)]);
    S.items = items;
    S.trash = trash;
    S.loaded = true;
  } catch (e) {
    toast("Could not load your renders: " + e.message, { error: true });
    return;
  }
  if (S.renaming) { S.dirty = true; renderSidebar(); return; }
  render();
}

// ---------- what shows

// Search ignores case and accents: "emoji" finds "Émoji". A type's name finds its renders too.
const fold = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function visible() {
  let list = TRASH ? S.trash : S.items;
  if (!TRASH && S.tab === "yours") list = list.filter((a) => !a.readOnly);
  if (S.type) list = list.filter((a) => a.type === S.type);
  const q = fold(S.query.trim());
  if (q) list = list.filter((a) => fold(a.title).includes(q) || fold(oneOf(a)).includes(q) || fold(TYPES[a.type]?.label).includes(q));
  // Pinned renders come first; the rest stay newest first.
  if (!TRASH) list = [...list.filter((a) => a.pinned), ...list.filter((a) => !a.pinned)];
  return list;
}

function render() {
  renderSidebar();
  renderResults();
}

function renderSidebar() {
  // Pins keep their place (by title); Recents leaves out what is pinned, and counts a render made a moment ago
  // (by an agent, say) as recent too.
  const pinned = S.items.filter((a) => a.pinned).sort((a, b) => a.title.localeCompare(b.title));
  $("#pinned-group").hidden = !pinned.length;
  $("#pinned-list").innerHTML = pinned.map(sideLink).join("");
  const seen = (a) => Math.max(Date.parse(a.openedAt || 0) || 0, Date.parse(a.createdAt || 0) || 0);
  const recent = S.items.filter((a) => !a.pinned && seen(a)).sort((a, b) => seen(b) - seen(a)).slice(0, 8);
  $("#recent-group").hidden = !recent.length;
  $("#recent-list").innerHTML = recent.map(sideLink).join("");
}

function sideLink(a) {
  return `<li><a href="${esc(a.url)}" title="${esc(a.title)}"><span class="type-ink" data-type="${esc(a.type)}">${icon(a.type, 16)}</span><span>${esc(a.title)}</span></a></li>`;
}

function renderResults() {
  const box = $("#results");
  box.className = TRASH ? "list" : S.view;
  const list = visible();
  // The tabs only mean something when some renders aren't yours to edit (pulled canvases).
  $("#bar-row").hidden = TRASH || !S.items.some((a) => a.readOnly);
  if ($("#bar-row").hidden && S.tab !== "all") S.tab = "all";
  box.replaceChildren(...list.map((a) => (TRASH ? trashRow(a) : S.view === "grid" ? card(a) : row(a))));
  // A filter is easy to forget: say it is on.
  const note = $("#filter-note");
  note.hidden = !S.type;
  if (S.type) {
    note.innerHTML = `Showing ${esc(TYPES[S.type].label)} only <button type="button">Show all types</button>`;
    note.querySelector("button").onclick = () => { S.type = null; syncFilter(); render(); };
  }
  const empty = $("#empty");
  empty.hidden = !S.loaded || list.length > 0;
  $("#trash-note").hidden = !TRASH || !list.length;
  if (!empty.hidden) empty.innerHTML = emptyText();
  if (S.flash) {
    box.querySelector(`[data-id="${CSS.escape(S.flash)}"]`)?.classList.add("flash");
    S.flash = null;
  }
}

function emptyText() {
  if (S.query.trim()) return `<h3>Nothing matches “${esc(S.query.trim())}”</h3><p>Try another word, or clear the search.</p>`;
  if (TRASH) return `<span class="big">${icon("trash", 28)}</span><h3>The trash is empty</h3><p>When you delete a render, it waits here until you delete it for good.</p>`;
  if (S.type) return `<h3>No ${esc(TYPES[S.type].label.toLowerCase())} yet</h3><p>Pick another type in the filter, or make one above.</p>`;
  return `<span class="big">${icon("logo", 28)}</span><h3>Nothing here yet</h3>
    <p>Make something new above, or connect an agent: add the OpenRender plugin to Claude Code, or the MCP server to any MCP client.</p>
    <p>From a shell: <code>openrender help</code></p>`;
}

// When it was last edited or opened, whichever is later, saying which.
function whenOf(a) {
  const o = Date.parse(a.openedAt || 0) || 0, u = Date.parse(a.updatedAt || 0) || 0;
  return o > u && a.openedAt ? `Opened ${relTime(a.openedAt)}` : `Edited ${relTime(a.updatedAt)}`;
}

function flags(a) {
  return (a.pinned ? `<span class="pinned" title="Pinned">${icon("pin", 14)}</span>` : "")
    + (a.readOnly ? `<span title="Read-only: a pulled canvas. Duplicate it to edit.">${icon("lock", 14)}</span>` : "");
}

function card(a) {
  const el = document.createElement("div");
  el.className = "card";
  el.dataset.id = a.id;
  el.innerHTML = `<a class="card-link" href="${esc(a.url)}">
      <div class="thumb">${thumb(a)}</div>
      <span class="card-title">${esc(a.title)}</span>
      <span class="card-meta"><span class="meta-text">${esc(oneOf(a))} · ${esc(whenOf(a))}</span><span class="flags">${flags(a)}</span></span>
    </a>
    <button type="button" class="icon-btn more" aria-label="More for ${esc(a.title)}" aria-haspopup="menu" aria-expanded="false">${icon("more", 16)}</button>`;
  el.querySelector(".more").addEventListener("click", (e) => { e.preventDefault(); itemMenu(a, e.currentTarget); });
  el.addEventListener("contextmenu", (e) => { e.preventDefault(); itemMenu(a, null, e.clientX, e.clientY); });
  return el;
}

function row(a) {
  const el = document.createElement("div");
  el.className = "row";
  el.dataset.id = a.id;
  const when = whenOf(a);
  el.innerHTML = `<a class="row-link" href="${esc(a.url)}">${typeMark(a.type, 22, 14)}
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
  el.dataset.id = a.trashId;
  el.innerHTML = `<div class="row-link">${typeMark(a.type, 22, 14)}
      <span class="row-title">${esc(a.title)}</span>
      <span class="row-meta"><span>${esc(TYPES[a.type]?.one || a.type)} · Deleted ${esc(relTime(a.deletedAt))}</span></span></div>
    <button type="button" class="btn small restore">${icon("undo", 14)}<span>Restore</span></button>
    <button type="button" class="icon-btn more" aria-label="More for ${esc(a.title)}" aria-haspopup="menu" aria-expanded="false">${icon("more", 16)}</button>`;
  el.querySelector(".restore").addEventListener("click", () => restore(a));
  const menu = (anchor, x, y) => openMenu(anchor, [
    { label: "Restore", icon: "undo", onSelect: () => restore(a) },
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

async function purge(a) {
  const ok = await confirmDialog({
    title: `Delete “${a.title}” for good?`,
    body: "It's gone for good, with its versions and comments. This can't be undone.",
    confirm: "Delete for good", danger: true,
  });
  if (!ok) return;
  try {
    await api.purge(a.trashId);
    toast(`Deleted “${a.title}” for good`);
    await refresh();
  } catch (e) { toast(e.message, { error: true }); }
}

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
    return `<div class="sheet cover">${inner}</div>`;
  }
  const p = a.preview;
  if (a.type === "doc" && p?.doc) return docThumb(p);
  if (a.type === "sheet" && p?.sheet) return sheetThumb(p);
  if (a.type === "data" && p?.dash) return dashThumb(p);
  if (a.type === "code" && p?.code) return codeThumb(p.code);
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
      parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${FILL[b.fill] || FILL.yellow}"/>`);
    } else if (b.kind === "title") {
      parts.push(`<rect x="${b.x}" y="${b.y + b.h * 0.2}" width="${b.w}" height="${b.h * 0.6}" rx="${b.h * 0.1}" fill="var(--canvas-title)" opacity="0.7"/>`);
    } else if (b.kind === "rect" || b.kind === "oval") {
      const fill = esc(FILL[b.fill] || b.fill || "#e4e7ee");
      parts.push(b.kind === "oval"
        ? `<ellipse cx="${b.x + b.w / 2}" cy="${b.y + b.h / 2}" rx="${b.w / 2}" ry="${b.h / 2}" fill="${fill}"/>`
        : `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${fill}"/>`);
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

// A doc's card: the top of its first tab, small, on a page.
function docThumb(p) {
  const lines = (p.lines || []).filter((l) => l.t || l.k === "divider");
  const row = (l) => {
    const ind = l.n ? ` style="margin-left:${l.n * 8}px"` : "";
    if (l.k === "divider") return '<hr>';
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
function codeThumb(c) {
  const lines = (c.lines || []).filter((l, i, all) => l.trim() || all.slice(i).some((x) => x.trim()));
  if (!lines.some((l) => l.trim())) return `<div class="sheet portrait"><span class="type-ink" data-type="code">${icon("code", 26)}</span></div>`;
  const paint = (l) => l.split(/((?:\/\/|#(?![0-9a-fA-F]{3,8}\b)|--\s|%%).*$|"[^"]*"|'[^']*')/).map((s, i) => (i % 2 ? `<i class="${/^["']/.test(s) ? "q" : "c"}">${esc(s)}</i>` : esc(s))).join("");
  return `<div class="sheet portrait codesheet"><pre>${lines.map(paint).join("\n")}</pre></div>`;
}

// ---------- making things

function renderTiles() {
  const tiles = $("#tiles");
  tiles.innerHTML = TILE_ORDER.map((t) => {
    const info = TYPES[t];
    const soon = !info.creatable;
    return `<button type="button" class="tile" data-type="${t}" ${soon ? `aria-disabled="true" data-tip="${esc(info.label)} arrive in a later cycle"` : `data-tip="New ${esc(info.one.toLowerCase())}"`}
        aria-label="${soon ? `${esc(info.label)}, soon` : `New ${esc(info.one.toLowerCase())}`}">
      <span class="face">${icon(t, 36)}${soon ? '<span class="soon">Soon</span>' : ""}</span>
      <span class="name">${esc(info.one)}</span></button>`;
  }).join("") + `<button type="button" class="tile more" aria-label="More types" aria-haspopup="menu" aria-expanded="false" data-tip="More types"><span class="face">${icon("more", 22)}</span><span class="name">More</span></button>`;
  for (const b of tiles.querySelectorAll(".tile[data-type]")) {
    if (b.dataset.type === "code") { b.setAttribute("aria-haspopup", "menu"); b.addEventListener("click", () => openMenu(b, codeItems(createAndOpen))); continue; }
    b.addEventListener("click", () => { if (TYPES[b.dataset.type].creatable) createAndOpen(b.dataset.type); });
  }
  tiles.querySelector(".tile.more").addEventListener("click", (e) => newMenu(e.currentTarget));
}

function newMenu(anchor, align = "left") {
  openMenu(anchor, newItems(createAndOpen), { align });
}

let creating = false;
async function createAndOpen(type, kind) {
  if (creating) return;
  creating = true;
  try {
    const a = await api.create(type, null, kind);
    location.href = a.url;
  } catch (e) {
    toast(e.message, { error: true });
    creating = false;
  }
}

// ---------- one artifact's menu

function itemMenu(a, anchor, x, y) {
  const items = [{ label: "Open", icon: "open", onSelect: () => { location.href = a.url; } }];
  if (!a.readOnly) items.push({ label: "Rename", icon: "edit", onSelect: () => startRename(a.id) });
  items.push({ label: a.readOnly ? "Duplicate to edit" : "Duplicate", icon: "copy", onSelect: () => duplicate(a) });
  items.push({ label: a.pinned ? "Unpin" : "Pin", icon: a.pinned ? "unpin" : "pin", onSelect: () => setPinned(a, !a.pinned) });
  items.push({ label: "Copy link", icon: "link", onSelect: () => copyLink(a) });
  if (!a.readOnly) items.push("-", { label: "Delete", icon: "trash", danger: true, onSelect: () => remove(a) });
  openMenu(anchor, items, { align: "right", x, y });
}

async function duplicate(a) {
  try {
    const c = await api.duplicate(a.id);
    S.flash = c.id;
    toast(`Made “${c.title}”`);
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

// Rename in place: the title becomes a field; Enter or leaving it saves, Esc cancels.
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
    const v = input.value.trim();
    if (save && v && v !== a.title) {
      try { await api.patch(id, { title: v }); a.title = v; } catch (e) { toast(e.message, { error: true }); }
    }
    S.renaming = null;
    S.dirty = false;
    await refresh();
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  input.addEventListener("blur", () => finish(true));
  input.addEventListener("click", (e) => e.preventDefault());
}

// ---------- the controls

function syncFilter() {
  $("#btn-filter .dot").hidden = !S.type;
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

function closeSearch() {
  S.query = "";
  $("#search").value = "";
  $("#search-box").hidden = true;
  $("#btn-search").hidden = false;
  render();
}

// Home or the trash: the heading, the sidebar's current item, and the controls that make sense there.
function setMode() {
  $(TRASH ? "#side-trash" : "#side-home").classList.add("active");
  $(TRASH ? "#side-trash" : "#side-home").setAttribute("aria-current", "page");
  if (!TRASH) return;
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
  for (const t of document.querySelectorAll(".tab")) {
    t.addEventListener("click", () => {
      S.tab = t.dataset.tab;
      for (const x of document.querySelectorAll(".tab")) x.setAttribute("aria-selected", String(x === t));
      render();
    });
  }
  $(".tabs").addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const tabs = [...document.querySelectorAll(".tab")];
    const i = tabs.indexOf(document.activeElement);
    const n = tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
    n.focus(); n.click();
  });

  $("#btn-search").addEventListener("click", openSearch);
  $("#side-search").addEventListener("click", openSearch);
  $("#search").addEventListener("input", (e) => { S.query = e.target.value; renderResults(); });
  $("#search").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); closeSearch(); $("#btn-search").focus(); } });
  $("#search").addEventListener("blur", () => { if (!S.query) closeSearch(); });

  $("#btn-filter").addEventListener("click", (e) => {
    const b = e.currentTarget;
    openMenu(b, [
      { head: "Type" },
      { label: "All types", checked: !S.type, onSelect: () => { S.type = null; syncFilter(); render(); } },
      "-",
      ...MENU_ORDER.map((t) => ({
        label: TYPES[t].label, checked: S.type === t,
        iconHtml: `<span class="type-ink" data-type="${t}">${icon(t, 16)}</span>`,
        onSelect: () => { S.type = t; syncFilter(); render(); },
      })),
    ], { align: "right" });
  });

  syncView();
  $("#btn-view").addEventListener("click", () => {
    S.view = S.view === "grid" ? "list" : "grid";
    store("oa-view", S.view);
    syncView();
    renderResults();
  });

  $("#btn-new").addEventListener("click", (e) => newMenu(e.currentTarget, "right"));
  $("#side-new").addEventListener("click", (e) => newMenu(e.currentTarget));
  $("#theme-btn").addEventListener("click", (e) => openMenu(e.currentTarget, themeMenuItems(syncThemeButton)));

  for (const h of document.querySelectorAll(".side-head")) {
    const key = "oa-side-" + h.parentElement.id;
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

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("nav-open")) { setDrawer(false); $("#nav-open").focus(); return; }
    const typing = e.target.closest("input, textarea, [contenteditable]");
    if ((e.key === "/" && !typing) || (e.key === "k" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); openSearch(); }
  });
  window.addEventListener("pageshow", (e) => { if (e.persisted) refresh(); });
  window.addEventListener("blur", closeMenu);
}
