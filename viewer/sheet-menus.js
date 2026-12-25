// OpenRender sheet page: the bottom toolbar (it changes with what is selected), the strip on an empty sheet, and
// the menus: the cell's, the headers', a sheet tab's, the title's, number formats, colours, borders, cell types, the
// "@" menu, dropdown options, the date picker, tables (sort, filter, which rows to show), conditional formats, named
// ranges and charts.

import { api, icon, esc, openMenu, closeMenu, confirmDialog, promptDialog, toast, relTime, TYPES, openNewMenu, shownBottom, subSpot } from "./ui.js";
import { K } from "./keys.js";
import { detailsItems } from "./details.js";
import { parseRange, parseAddr, addr, rangeText, colName, colIndex, MAX_ROWS, MAX_COLS, sheetRef } from "./sheet-formula.js";
import { FORMATS, formatValue, changeDecimals, isDateFormat, toSerial, fromSerial, todayIn, LOCALES, englishCode } from "./sheet-format.js";
import { headedBlock } from "./sheet-lines.js";
import { filterColumn as openFilter } from "./sheet-filter.js";
import { tableFrom } from "./sheet-table.js";
import { PASTES } from "./sheet-paste.js";
import { planSort, dryRun, valueChanges, sayChanges } from "./sheet-sort.js";
import { repeatsIn, deleteRows, splitPlan } from "./sheet-tidy.js";
import { tableAt, mergeAt, regionAround, ruleLook } from "./sheet-ops.js";
import { isCheck } from "./sheet-check.js";
import { avatarColor, initial, face, shown } from "./threads.js";

const FULL_R = MAX_ROWS - 1, FULL_C = MAX_COLS - 1;
const svg = (p, size = 16) => `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
// icons of the sheet's own (ui.js has the shared ones)
export const SI = {
  strike: '<path d="M5 12h14M16 7.5c-.6-1.8-2.2-2.8-4.2-2.8-2.4 0-4.1 1.3-4.1 3.2 0 1.2.6 2 1.8 2.6M8 16.2c.5 2 2.2 3.1 4.4 3.1 2.6 0 4.4-1.4 4.4-3.5 0-.6-.1-1.1-.4-1.5"/>',
  textColor: '<path d="M7 17 12 5l5 12M8.8 13h6.4"/><path d="M5 20.5h14" stroke-width="2.6"/>',
  fill: '<path d="m6 11 6.5-6.5 6 6-6.5 6.5z"/><path d="M6 11h12.5"/><path d="M19.5 15.5s1.5 1.8 1.5 2.8a1.5 1.5 0 0 1-3 0c0-1 1.5-2.8 1.5-2.8z"/>',
  borders: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 12h16M12 4v16" stroke-dasharray="2 2"/>',
  bAll: '<rect x="4" y="4" width="16" height="16"/><path d="M4 12h16M12 4v16"/>',
  bOuter: '<rect x="4" y="4" width="16" height="16"/><path d="M4 12h16M12 4v16" stroke-dasharray="1.5 2" opacity=".5"/>',
  bInner: '<path d="M4 12h16M12 4v16"/><rect x="4" y="4" width="16" height="16" stroke-dasharray="1.5 2" opacity=".5"/>',
  bTop: '<path d="M4 4h16"/><rect x="4" y="4" width="16" height="16" stroke-dasharray="1.5 2" opacity=".5"/>',
  bBottom: '<path d="M4 20h16"/><rect x="4" y="4" width="16" height="16" stroke-dasharray="1.5 2" opacity=".5"/>',
  bLeft: '<path d="M4 4v16"/><rect x="4" y="4" width="16" height="16" stroke-dasharray="1.5 2" opacity=".5"/>',
  bRight: '<path d="M20 4v16"/><rect x="4" y="4" width="16" height="16" stroke-dasharray="1.5 2" opacity=".5"/>',
  bNone: '<rect x="4" y="4" width="16" height="16" stroke-dasharray="1.5 2" opacity=".5"/>',
  pivot: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 9h16M9 4v16"/><path d="M13 13.5h4.5m0 0-1.6-1.6m1.6 1.6-1.6 1.6M12.5 14v3.5m0 0-1.6-1.6m1.6 1.6 1.6-1.6" />',
  table: '<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M4 10h16M10 10v9"/><path d="M15.5 13.5l1.5 1.5 2.5-3" />',
  chart: '<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="6" rx=".8"/><rect x="10.5" y="5.5" width="3" height="11.5" rx=".8"/><rect x="15.5" y="8.5" width="3" height="8.5" rx=".8"/>',
  num: '<path d="M4.5 8.5 6 7.5v9M10 9c.4-1 1.3-1.5 2.2-1.5 1.2 0 2 .8 2 1.8 0 2-4.3 3.5-4.3 7.2h4.5M17 7.8c.5-.3 1-.4 1.6-.4 1.1 0 1.9.7 1.9 1.7s-.9 1.8-2 1.8c1.3 0 2.2.8 2.2 1.9 0 1.2-1 2-2.3 2-.7 0-1.3-.2-1.8-.6"/>',
  dropdown: '<rect x="3.5" y="6" width="17" height="12" rx="2.5"/><path d="m13.5 11 2 2 2-2"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  checkbox: '<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  decLess: '<path d="M4 16h.01" stroke-width="2.6"/><path d="M9 12a2 2 0 1 1 4 0v3a2 2 0 1 1-4 0z"/><path d="M15 9l-2.5 2.5L15 14M12.5 11.5H21" transform="translate(-1 7) scale(.85)"/>',
  decMore: '<path d="M3.5 14h.01" stroke-width="2.6"/><path d="M7 10.5a1.8 1.8 0 1 1 3.6 0v3a1.8 1.8 0 1 1-3.6 0zM12.5 10.5a1.8 1.8 0 1 1 3.6 0v3a1.8 1.8 0 1 1-3.6 0z"/><path d="M15 18.5h6M19 16.5l2 2-2 2"/>',
  dollar: '<path d="M12 3.5v17M16 7.5c-.5-1.3-1.9-2-3.8-2-2.3 0-3.7 1.1-3.7 2.8 0 4 7.8 2.3 7.8 6.4 0 1.8-1.6 3-4 3-2 0-3.6-.8-4.2-2.3"/>',
  percent: '<path d="M18.5 5.5l-13 13"/><circle cx="7.5" cy="7.5" r="2.3"/><circle cx="16.5" cy="16.5" r="2.3"/>',
  wrap: '<path d="M4.5 6.5h15M4.5 12h12a3 3 0 0 1 0 6H12"/><path d="m14 15.5-2.5 2.5 2.5 2.5M4.5 17.5h4"/>',
  overflow: '<path d="M4.5 6.5h15M4.5 12h15M4.5 17.5h9"/><path d="m16.5 15 3 2.5-3 2.5"/>',
  clip: '<path d="M4.5 6.5h15M4.5 12h11M4.5 17.5h11M19.5 9.5v11"/>',
  vTop: '<path d="M5 4.5h14M12 20V8.5M8.5 12 12 8.5l3.5 3.5"/>',
  vMiddle: '<path d="M5 12h14M12 3.5v5M12 20.5v-5M9.5 6l2.5 2.5L14.5 6M9.5 18l2.5-2.5 2.5 2.5"/>',
  vBottom: '<path d="M5 19.5h14M12 4v11.5M8.5 12l3.5 3.5 3.5-3.5"/>',
  merge: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M8 12h8M10 9.5 7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5"/>',
  freeze: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 9h16M9 4v16" stroke-width="2.4"/>',
  sortUp: '<path d="M7 18V6M4 9l3-3 3 3M13 7h7M13 12h5M13 17h3"/>',
  sortDown: '<path d="M7 6v12M4 15l3 3 3-3M13 7h3M13 12h5M13 17h7"/>',
  insRow: '<rect x="4" y="9" width="16" height="6" rx="1"/><path d="M12 3.5v3M10.5 5h3"/>',
  insCol: '<rect x="9" y="4" width="6" height="16" rx="1"/><path d="M3.5 12h3M5 10.5v3"/>',
  eye: '<path d="M3.5 12s3-6 8.5-6 8.5 6 8.5 6-3 6-8.5 6-8.5-6-8.5-6z"/><circle cx="12" cy="12" r="2.5"/>',
  history: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v3.5H8M12 8v4.5l3 1.5"/>',
  scale: '<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M4 9.7h16M4 14.3h16"/><rect x="4" y="5" width="16" height="4.7" fill="currentColor" stroke="none" opacity=".15"/><rect x="4" y="14.3" width="16" height="4.7" fill="currentColor" stroke="none" opacity=".5"/>',
  name: '<path d="M4.5 7.5h15M4.5 12h9M4.5 16.5h6"/><path d="m15 17 1.5-4.5 4.5-1.5-4.5-1.5L15 5"/>',
  sizeA: '<path d="M4 18 8.5 6h1L14 18M5.6 14h6.8M17 9v8M14.5 11.5 17 9l2.5 2.5"/>',
  upload: '<path d="M12 15V4.5M7.5 9 12 4.5 16.5 9"/><path d="M5 14v4.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V14"/>',
  csv: '<path d="M6.5 3.5h7l4.5 4.5v11.5a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z"/><path d="M8.5 12h7M8.5 15.5h7M12 10v8"/>',
  excel: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="m8.5 8.5 7 7M15.5 8.5l-7 7"/>',
};
const si = (n, size = 16) => svg(SI[n] || "", size);

const TAB_COLOURS = [["Red", "#e5484d"], ["Orange", "#f2811d"], ["Yellow", "#f2b01e"], ["Green", "#2f9e5b"], ["Teal", "#12a594"], ["Blue", "#3b5bdb"], ["Purple", "#7b61ff"], ["Pink", "#d6409f"], ["Grey", "#8a94a6"]];
const PALETTE = [
  ["Grey", "#6b7280", "#e9ebef"], ["Red", "#c0392b", "#fde2e1"], ["Orange", "#c2620a", "#fde9d4"], ["Yellow", "#a17c00", "#fff3b0"],
  ["Green", "#1e8a4c", "#dcf3e4"], ["Blue", "#2a5bd7", "#dfe9ff"], ["Purple", "#7a3fd1", "#ece2fd"], ["Pink", "#c03a83", "#fbe0ef"],
];
const CHIP = { gray: "#8a94a6", blue: "#3d6df2", green: "#1fa67a", orange: "#f08c3a", red: "#e5484d", purple: "#9b5de5", yellow: "#c99a12", pink: "#d6409f" };
export const PRESETS = {
  Status: [{ label: "Not started", color: CHIP.gray }, { label: "In progress", color: CHIP.blue }, { label: "Done", color: CHIP.green }, { label: "Blocked", color: CHIP.red }],
  Priority: [{ label: "High", color: CHIP.red }, { label: "Medium", color: CHIP.orange }, { label: "Low", color: CHIP.gray }],
  "Yes / No": [{ label: "Yes", color: CHIP.green }, { label: "No", color: CHIP.red }],
};
const SIZES = [8, 9, 10, 11, 12, 14, 18, 24, 36];
// The preset a new dropdown starts with, by its column's header: Paid, Done or Coming are a yes or a no.
export function presetFor(header) {
  const h = String(header ?? "").trim();
  if (/^(paid|done|ok|yes|confirmed|coming|attending|rsvp|booked|sent|signed|approved|present|checked|betaald|bezahlt|payé|pagado)\b|\?$/i.test(h)) return PRESETS["Yes / No"];
  if (/^prio(rity)?\b/i.test(h)) return PRESETS.Priority;
  return PRESETS.Status;
}

// The time zones to choose from, the sheet's own (set) and this computer's (here) among them, and what the menu says of the
// sheet's: one that has none reads today by the computer it is open on, which is not the same as having that one.
export function zoneChoices(set, here) {
  const list = ["UTC", "Europe/Amsterdam", "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "America/Paramaribo", "Asia/Tokyo", "Asia/Singapore", "Australia/Sydney"];
  for (const z of [set, here]) if (z && !list.includes(z)) list.unshift(z);
  return { set: set || null, said: set ? set.replace(/_/g, " ") : "Not set", list };
}

// What the two directions of a sort are called for what a column holds: its first 200 filled cells, the heading aside.
export function sortNames(show, r1, r2) {
  let nums = 0, days = 0, words = 0, heading = true;
  for (let r = r1; r <= r2 && nums + words < 200; r++) {
    const s = show(r), v = s?.value;
    if (v == null || v === "" || typeof v === "object") continue;
    if (typeof v !== "number") { if (heading) heading = false; else words++; continue; }
    heading = false; nums++;
    if (isDateFormat(s.fmt)) days++;
  }
  return days * 2 > nums ? ["Oldest first", "Newest first"] : nums > words ? ["Smallest first", "Largest first"] : ["A to Z", "Z to A"];
}

export function createMenus(X) {
  const { G, grid, apply } = X;
  const $ = (s, el = document) => el.querySelector(s);

  // ---------- a popover of our own (a menu with a field, a grid of colours, a small form)

  let pop = null;
  function closePop() { if (!pop) return; const p = pop; pop = null; p.cleanup(); p.el.remove(); document.querySelectorAll(".sx-sub").forEach((s) => s.remove()); p.anchor?.setAttribute?.("aria-expanded", "false"); }
  function openPop(anchor, { cls = "", at = null, above = false, width = null } = {}) {
    closePop(); closeMenu();
    const el = document.createElement("div");
    el.className = "menu sx-pop " + cls;
    if (width) el.style.width = width + "px";
    document.body.append(el);
    const place = () => {
      const r = at ? { left: at.x, right: at.x, top: at.y, bottom: at.y } : anchor.getBoundingClientRect();
      const w = el.offsetWidth, h = el.offsetHeight;
      let left = Math.max(8, Math.min(r.left, innerWidth - w - 8));
      let top = above ? r.top - h - 8 : r.bottom + 6;
      if (top + h > shownBottom() - 8) top = Math.max(8, r.top - h - 6);
      if (top < 8) top = Math.min(shownBottom() - h - 8, r.bottom + 6);
      el.style.left = left + "px"; el.style.top = top + "px";
    };
    const onDown = (e) => { if (!el.contains(e.target) && !(anchor && anchor.contains?.(e.target)) && !e.target.closest(".sx-sub") && !e.target.closest(".menu")) closePop(); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); closePop(); X.focusSink(); } };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    anchor?.setAttribute?.("aria-expanded", "true");
    pop = { el, anchor, place, cleanup() { document.removeEventListener("pointerdown", onDown, true); document.removeEventListener("keydown", onKey, true); } };
    return pop;
  }
  // a row like the shared menus'
  function row({ label, icon: ic, iconHtml, hint, checked, sub, danger, disabled, desc }) {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    if (danger) b.className = "danger";
    if (disabled) b.setAttribute("aria-disabled", "true");
    b.innerHTML = (checked != null ? `<span class="check">${checked ? icon("check", 14) : ""}</span>` : "") + (iconHtml || (ic ? (SI[ic] ? si(ic) : icon(ic, 16)) : ""))
      + (desc ? `<span class="label two">${esc(label)}<span class="desc">${esc(desc)}</span></span>` : `<span class="label">${esc(label)}</span>`) + (hint ? `<span class="hint">${esc(hint)}</span>` : "") + (sub ? `<span class="hint">${icon("right", 14)}</span>` : "");
    return b;
  }
  function head(text) { const h = document.createElement("div"); h.className = "menu-head"; h.textContent = text; return h; }
  function hr() { return document.createElement("hr"); }
  // a submenu beside a row of a popover
  function subBeside(b, items) {
    document.querySelectorAll(".sx-sub").forEach((s) => s.remove());
    const s = document.createElement("div");
    s.className = "menu sx-sub";
    for (const it of items) {
      if (it === "-") { s.append(hr()); continue; }
      if (it.head) { s.append(head(it.head)); continue; }
      const x = row(it);
      x.addEventListener("click", () => { if (it.disabled) return; closePop(); it.onSelect?.(); });
      s.append(x);
    }
    document.body.append(s);
    const at = subSpot(b.getBoundingClientRect(), { w: s.offsetWidth, h: s.offsetHeight }, { W: innerWidth, H: shownBottom() });
    s.style.left = at.x + "px";
    s.style.top = at.y + "px";
  }

  // ---------- what is selected

  const sel = () => X.selRange();
  const ranges = () => X.selRanges().map((g) => rangeText(X.clip(g)));
  const curCell = () => X.cell(G.sel.r, G.sel.c);
  const curStyle = () => curCell()?.s || {};
  async function fmtRanges(patch) {
    if (!(await X.guard())) return;
    const gs = formatSel();
    // a format that shows more (a long date, money with cents) widens columns nobody sized, in the same step, as for
    // an agent's cells: it isn't drawn small or cut. Rows nobody sized are then as high as the wrapped text in them needs
    const fmt = "fmt" in patch, seen = fmt || "type" in patch || ["wrap", "size", "b"].some((k) => k in (patch.style || {}));
    X.applyFit([...gs.map((g) => ({ op: "cells.format", range: rangeText(g), ...patch })), ...(fmt && gs.length ? [{ op: "cols.fit", sheet: G.sid, ranges: gs.map((g) => rangeText(X.clip(g))) }] : [])],
      seen && { rows: gs.map((g) => [g.r1, g.r2]), cols: fmt ? gs.map((g) => [g.c1, g.c2]) : [] });
  }
  // What is selected, without the rows a filter hides: those are left as they are.
  const shownSel = () => X.selRanges().flatMap((g) => X.shownRuns(clipFormat(g)));
  // for a format: whole columns go as they are (nothing hidden in them), so the column keeps it for cells written there
  // later, however far down (viewer/sheet-ops.js cells.format); the rest as shownSel
  const formatSel = () => X.selRanges().flatMap((g) => {
    const runs = X.shownRuns(clipFormat(g));
    return g.r1 === 0 && g.r2 >= FULL_R && runs.length === 1 ? [{ ...g, c2: clipFormat(g).c2 }] : runs;
  });
  // formats go on whole columns and rows as far as the used part, plus a little
  function clipFormat(g) {
    const b = G.engine.bounds(G.sid);
    return { r1: g.r1, c1: g.c1, r2: g.r2 >= FULL_R ? Math.max(g.r1, b.rows - 1, g.r1 + 100) : g.r2, c2: g.c2 >= FULL_C ? Math.max(g.c1, b.cols - 1, g.c1 + 25) : g.c2 };
  }
  function toggleStyle(k) {
    const on = !curStyle()[k];
    fmtRanges({ style: { [k]: on ? true : null } });
  }

  // ---------- the bottom toolbar

  const dock = document.createElement("div");
  dock.className = "sx-dock";
  dock.setAttribute("role", "toolbar");
  dock.setAttribute("aria-label", "Format");
  document.body.append(dock);
  const strip = document.createElement("div");
  strip.className = "sx-strip";
  strip.hidden = true;
  // Ask agent is already on the bar under it, so the empty sheet's strip only offers the imports.
  strip.innerHTML = `<button type="button" class="text-btn" data-s="csv">${si("csv", 15)}Import CSV</button><span class="sep"></span><button type="button" class="text-btn" data-s="xlsx">${si("excel", 15)}Import from Excel</button>`;
  document.body.append(strip);
  strip.addEventListener("click", (e) => {
    const b = e.target.closest("[data-s]");
    if (!b) return;
    X.side.importFile(b.dataset.s);
  });
  function showStrip(on) { strip.hidden = !on; }

  const B = (a, ic, tip, { caret = false, wide = false, text = null, pressed = null } = {}) =>
    `<button type="button" class="icon-btn${caret || text ? " wide" : ""}" data-a="${a}" aria-label="${esc(tip)}" data-tip="${esc(tip)}" data-tip-pos="top"${pressed != null ? ` aria-pressed="${pressed}"` : ""}>${text != null ? `<span class="tx">${esc(text)}</span>` : (SI[ic] ? si(ic) : icon(ic, 16))}${caret ? icon("down", 11) : ""}</button>`;
  let dockKind = "";
  // A range whose cells are numbers more than anything else (whole columns of amounts under their names): the bar's
  // money and percent buttons, as for one number. Up to 2,000 cells of what the tab uses are looked at.
  function mostlyNumbers(g) {
    const b = G.engine.bounds(G.sid), r2 = Math.min(g.r2, b.rows - 1), c2 = Math.min(g.c2, b.cols - 1);
    let nums = 0, other = 0, seen = 0;
    for (let r = g.r1; r <= r2 && seen < 2000; r++) for (let c = g.c1; c <= c2 && seen < 2000; c++, seen++) {
      const v = G.engine.value(G.sid, r, c);
      if (typeof v === "number") nums++; else if (v != null && v !== "") other++;
    }
    return nums > other;
  }
  const dockRoom = () => innerWidth - (innerWidth > 640 && document.body.classList.contains("sx-panel-open") || innerWidth > 640 && document.body.classList.contains("chat-open") ? 360 : 0);
  function updateDock() {
    if (G.viewing || X.A.readOnly) { dock.hidden = true; return; }
    dock.hidden = false;
    const g = sel();
    const many = G.sel.ranges.length > 1 || g.r1 !== g.r2 || g.c1 !== g.c2;
    const v = G.engine.value(G.sid, G.sel.r, G.sel.c);
    const kind = typeof v === "number" && !curCell()?.type || many && mostlyNumbers(g) ? "number" : many ? "range" : "cell";
    const st = curStyle();
    const align = st.al === "center" ? "alignCenter" : st.al === "right" ? "alignRight" : "alignLeft";
    // A narrow window (a phone), or the room left beside an open panel (an iPad upright), keeps the bar on screen:
    // borders, table, chart and the kind's own buttons go to ···.
    const narrow = dockRoom() <= 640;
    dock.classList.toggle("narrow", narrow);
    dock.dataset.kind = kind;
    let html = B("b", "bold", `Bold  ${K("⌘B")}`, { pressed: !!st.b }) + B("i", "italic", `Italic  ${K("⌘I")}`, { pressed: !!st.i }) + B("u", "underline", "Underline", { caret: true, pressed: !!(st.u || st.st) })
      + B("align", align, "Align", { caret: true }) + `<span class="sep"></span>`
      + `<button type="button" class="icon-btn swatch" data-a="color" aria-label="Text colour" data-tip="Text colour" data-tip-pos="top">${si("textColor")}<span class="bar" style="background:${esc(G.system?.hue(st.color) || st.color || "currentColor")}"></span></button>`
      + `<button type="button" class="icon-btn swatch" data-a="fill" aria-label="Fill" data-tip="Fill" data-tip-pos="top">${si("fill")}<span class="bar" style="background:${esc(G.system?.hue(st.fill) || st.fill || "transparent")}"></span></button>`
      + (narrow ? "" : B("borders", "borders", "Borders") + B("table", "table", "Table") + B("chart", "chart", "Chart")) + `<span class="sep"></span>`
      + B("numfmt", "num", "Number format", { caret: true });
    if (narrow) { /* in ··· */ }
    else if (kind === "number") html += B("decLess", "decLess", "Fewer decimal places") + B("decMore", "decMore", "More decimal places") + B("dollar", "dollar", "Currency") + B("percent", "percent", "Percent");
    else if (kind === "range") html += B("size", null, "Font size", { caret: true, text: String(st.size || 10) }) + B("wrap", st.wrap === "wrap" ? "wrap" : st.wrap === "clip" ? "clip" : "overflow", "Text wrapping", { caret: true }) + B("valign", st.va === "top" ? "vTop" : st.va === "middle" ? "vMiddle" : "vBottom", "Vertical align", { caret: true });
    else html += B("dropdown", "dropdown", "Dropdown") + B("person", "person", "Person") + B("date", "calendar", "Date") + B("checkbox", "checkbox", "Checkbox");
    html += `<span class="sep"></span>` + B("more", "more", "More") + `<span class="sep"></span><button type="button" class="text-btn sx-ask" data-a="ask">${icon("sparkle", 15)}Ask agent</button>`;
    if (html !== dockKind) { dock.innerHTML = html; dockKind = html; }
  }
  dock.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
  dock.addEventListener("click", (e) => {
    const b = e.target.closest("[data-a]");
    if (!b) return;
    if (G.editing) X.commitEdit();
    const a = b.dataset.a;
    const act = {
      b: () => toggleStyle("b"), i: () => toggleStyle("i"),
      u: () => openMenu(b, [
        { label: "Underline", icon: "underline", checked: !!curStyle().u, hint: K("⌘U"), onSelect: () => toggleStyle("u") },
        { label: "Strikethrough", iconHtml: si("strike"), checked: !!curStyle().st, hint: K("⇧⌘X"), onSelect: () => toggleStyle("st") },
      ]),
      align: () => openMenu(b, [
        { label: "Left", icon: "alignLeft", checked: curStyle().al === "left", onSelect: () => fmtRanges({ style: { al: "left" } }) },
        { label: "Centre", icon: "alignCenter", checked: curStyle().al === "center", onSelect: () => fmtRanges({ style: { al: "center" } }) },
        { label: "Right", icon: "alignRight", checked: curStyle().al === "right", onSelect: () => fmtRanges({ style: { al: "right" } }) },
        { label: "Automatic", checked: !curStyle().al, onSelect: () => fmtRanges({ style: { al: null } }) },
        "-",
        { label: "Top", iconHtml: si("vTop"), checked: curStyle().va === "top", onSelect: () => fmtRanges({ style: { va: "top" } }) },
        { label: "Middle", iconHtml: si("vMiddle"), checked: curStyle().va === "middle", onSelect: () => fmtRanges({ style: { va: "middle" } }) },
        { label: "Bottom", iconHtml: si("vBottom"), checked: !curStyle().va || curStyle().va === "bottom", onSelect: () => fmtRanges({ style: { va: null } }) },
      ]),
      color: () => colours(b, "color"), fill: () => colours(b, "fill"), borders: () => borders(b),
      table: () => tableButton(b), chart: () => chartMenu(b), numfmt: () => numberFormat(b),
      decLess: () => decimals(-1), decMore: () => decimals(1),
      dollar: () => fmtRanges({ fmt: /[$]/.test(curCell()?.fmt || "") ? null : "$#,##0.00" }),
      percent: () => fmtRanges({ fmt: /%/.test(curCell()?.fmt || "") ? null : "0%" }),
      size: () => openMenu(b, SIZES.map((n) => ({ label: String(n), checked: (curStyle().size || 10) === n, onSelect: () => fmtRanges({ style: { size: n === 10 ? null : n } }) }))),
      wrap: () => openMenu(b, [
        { label: "Overflow", iconHtml: si("overflow"), checked: !curStyle().wrap, onSelect: () => fmtRanges({ style: { wrap: null } }) },
        { label: "Wrap", iconHtml: si("wrap"), checked: curStyle().wrap === "wrap", onSelect: () => fmtRanges({ style: { wrap: "wrap" } }) },
        { label: "Clip", iconHtml: si("clip"), checked: curStyle().wrap === "clip", onSelect: () => fmtRanges({ style: { wrap: "clip" } }) },
      ]),
      valign: () => openMenu(b, [
        { label: "Top", iconHtml: si("vTop"), checked: curStyle().va === "top", onSelect: () => fmtRanges({ style: { va: "top" } }) },
        { label: "Middle", iconHtml: si("vMiddle"), checked: curStyle().va === "middle", onSelect: () => fmtRanges({ style: { va: "middle" } }) },
        { label: "Bottom", iconHtml: si("vBottom"), checked: !curStyle().va, onSelect: () => fmtRanges({ style: { va: null } }) },
      ]),
      dropdown: () => setType("dropdown"), person: () => setType("person"), date: () => setType("date"), checkbox: () => setType("checkbox"),
      more: () => openMenu(b, [
        ...(dock.classList.contains("narrow") ? narrowItems(b, dock.dataset.kind) : []),
        { label: "Insert rows", iconHtml: si("insRow"), items: insertRowItems() },
        { label: "Insert columns", iconHtml: si("insCol"), items: insertColItems() },
        { label: mergedHere() ? "Unmerge cells" : "Merge cells", iconHtml: si("merge"), onSelect: () => toggleMerge() },
        { label: "Fewer decimal places", iconHtml: si("decLess"), onSelect: () => decimals(-1) },
        { label: "More decimal places", iconHtml: si("decMore"), onSelect: () => decimals(1) },
        "-",
        { label: "More actions", icon: "more", onSelect: () => { const r = b.getBoundingClientRect(); cellMenu(r.left, r.top - 8, true); } },
      ]),
      ask: () => askAgent(),
    }[a];
    act?.();
  });
  // What a narrow bar leaves out, first in its ··· menu.
  function narrowItems(b, kind) {
    const st = curStyle();
    const items = [
      { label: "Borders", iconHtml: si("borders"), onSelect: () => setTimeout(() => borders(b)) },
      { label: "Table", iconHtml: si("table"), onSelect: () => setTimeout(() => tableButton(b)) },
      { label: "Chart", iconHtml: si("chart"), onSelect: () => setTimeout(() => chartMenu(b)) },
    ];
    if (kind === "number") items.push(
      { label: "Currency", iconHtml: si("dollar"), onSelect: () => fmtRanges({ fmt: /[$]/.test(curCell()?.fmt || "") ? null : "$#,##0.00" }) },
      { label: "Percent", iconHtml: si("percent"), onSelect: () => fmtRanges({ fmt: /%/.test(curCell()?.fmt || "") ? null : "0%" }) },
    );
    else if (kind === "range") items.push(
      { label: "Font size", items: SIZES.map((n) => ({ label: String(n), checked: (st.size || 10) === n, onSelect: () => fmtRanges({ style: { size: n === 10 ? null : n } }) })) },
      { label: "Text wrapping", iconHtml: si("wrap"), items: [
        { label: "Overflow", checked: !st.wrap, onSelect: () => fmtRanges({ style: { wrap: null } }) },
        { label: "Wrap", checked: st.wrap === "wrap", onSelect: () => fmtRanges({ style: { wrap: "wrap" } }) },
        { label: "Clip", checked: st.wrap === "clip", onSelect: () => fmtRanges({ style: { wrap: "clip" } }) },
      ] },
    );
    else items.push(
      { label: "Dropdown", iconHtml: si("dropdown"), onSelect: () => setType("dropdown") },
      { label: "Person", icon: "person", onSelect: () => setType("person") },
      { label: "Date", iconHtml: si("calendar"), onSelect: () => setType("date") },
      { label: "Checkbox", iconHtml: si("checkbox"), onSelect: () => setType("checkbox") },
    );
    return [...items, "-"];
  }
  addEventListener("resize", () => updateDock());
  // a side panel or the chat opening or closing changes the room the bar has (sheet.css: 360px beside it)
  new MutationObserver(() => updateDock()).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  function decimals(by) {
    const v = G.engine.value(G.sid, G.sel.r, G.sel.c);
    const f = changeDecimals(curCell()?.fmt || G.engine.fmtOf(G.sid, G.sel.r, G.sel.c), by, typeof v === "number" ? v : null);
    fmtRanges({ fmt: f });
  }
  function mergedHere() { return !!mergeAt(G.sheet(), G.sel.r, G.sel.c); }
  function toggleMerge() {
    const g = sel();
    if (mergedHere()) { apply([{ op: "unmerge", range: rangeText(mergeAt(G.sheet(), G.sel.r, G.sel.c)) }]); return; }
    if (X.blockRuns().length > 1) { toast("You sorted these rows just for you, and in the sheet they don't lie together, so they can't be merged.", { error: true }); return; }
    if (g.r1 === g.r2 && g.c1 === g.c2) { toast("Select two or more cells to merge"); return; }
    const filled = [];
    for (let r = g.r1; r <= Math.min(g.r2, g.r1 + 200); r++) for (let c = g.c1; c <= Math.min(g.c2, g.c1 + 50); c++) if ((r !== g.r1 || c !== g.c1) && G.engine.value(G.sid, r, c) != null) filled.push(1);
    const go = () => apply([{ op: "merge", range: rangeText(X.clip(g)) }]);
    const still = X.still();
    if (filled.length) confirmDialog({ title: "Merge cells?", body: "Merging keeps only the top left cell's value.", confirm: "Merge" }).then((y) => y && still() && go()); else go();
  }
  function askAgent(extra = "", end = ": ") {
    const g = X.clip(sel());
    const where = g.r1 === g.r2 && g.c1 === g.c2 ? `cell ${addr(g.r1, g.c1)}` : `range ${rangeText(g)}`;
    X.ctx.chat()?.open(`In the sheet “${X.sheetName()}”, ${where}${extra}${end}`);
  }
  X.askAgent = askAgent;

  // ---------- colours and borders

  function colours(anchor, what) {
    const P = openPop(anchor, { cls: "sx-colors", above: true });
    const cur = curStyle()[what];
    P.el.innerHTML = `<div class="cc-title">${what === "fill" ? "Fill" : "Text colour"}</div>${G.system?.swatches(what, cur) || ""}<div class="cc-grid sx-cc">
      <button type="button" class="cc cc-none${!cur ? " on" : ""}" data-c="" aria-label="None">${icon("none", 18)}</button>
      ${PALETTE.map(([n, ink, bg]) => { const c = what === "fill" ? bg : ink; return `<button type="button" class="cc${cur === c ? " on" : ""}" data-c="${c}" aria-label="${n}"><span style="background:${what === "fill" ? c : "transparent"};color:${what === "fill" ? "inherit" : c}">${what === "fill" ? "" : "A"}</span></button>`; }).join("")}
      ${what === "fill" ? PALETTE.map(([n, ink]) => `<button type="button" class="cc${cur === ink ? " on" : ""}" data-c="${ink}" aria-label="Strong ${n}"><span style="background:${ink}"></span></button>`).join("") : ""}
    </div>`;
    P.place();
    P.el.addEventListener("click", (e) => { const b = e.target.closest("[data-c]"); if (!b) return; closePop(); fmtRanges({ style: { [what]: b.dataset.c || null } }); });
  }
  let borderColor = null, borderStyle = "thin";
  function borders(anchor) {
    const P = openPop(anchor, { cls: "sx-borders", above: true });
    const k = (kind, ic, label) => `<button type="button" class="icon-btn" data-k="${kind}" aria-label="${label}" data-tip="${label}">${si(ic)}</button>`;
    P.el.innerHTML = `<div class="sx-bgrid">${k("all", "bAll", "All borders")}${k("outer", "bOuter", "Outer borders")}${k("inner", "bInner", "Inner borders")}${k("none", "bNone", "No borders")}${k("top", "bTop", "Top border")}${k("bottom", "bBottom", "Bottom border")}${k("left", "bLeft", "Left border")}${k("right", "bRight", "Right border")}</div>
      <hr><div class="menu-head">Line</div><div class="sx-bstyle">${["thin", "medium", "thick", "dashed", "dotted"].map((s) => `<button type="button" class="chipbtn${borderStyle === s ? " on" : ""}" data-st="${s}">${s[0].toUpperCase() + s.slice(1)}</button>`).join("")}</div>
      <div class="menu-head">Colour</div><div class="cc-grid sx-cc"><button type="button" class="cc${!borderColor ? " on" : ""}" data-bc=""><span style="background:var(--ink)"></span></button>${PALETTE.map(([n, ink]) => `<button type="button" class="cc${borderColor === ink ? " on" : ""}" data-bc="${ink}" aria-label="${n}"><span style="background:${ink}"></span></button>`).join("")}</div>`;
    P.place();
    P.el.addEventListener("click", async (e) => {
      const st = e.target.closest("[data-st]"); if (st) { borderStyle = st.dataset.st; P.el.querySelectorAll("[data-st]").forEach((x) => x.classList.toggle("on", x === st)); return; }
      const bc = e.target.closest("[data-bc]"); if (bc) { borderColor = bc.dataset.bc || null; P.el.querySelectorAll("[data-bc]").forEach((x) => x.classList.toggle("on", x === bc)); return; }
      const b = e.target.closest("[data-k]"); if (!b) return;
      closePop();
      if (!(await X.guard())) return;
      apply(X.selRanges().map((g) => ({ op: "cells.borders", range: rangeText(clipFormat(g)), kind: b.dataset.k, ...(borderColor ? { color: borderColor } : {}), style: borderStyle })));
    });
  }

  // ---------- number formats

  function numberFormat(anchor) {
    const P = openPop(anchor, { cls: "sx-numfmt", above: true, width: 290 });
    const cell = curCell();
    const fmt = cell?.fmt || null;
    const v = G.engine.value(G.sid, G.sel.r, G.sel.c);
    const sample = typeof v === "number" ? v : 1234.5;
    const L = X.G.model.book.locale;
    const show = (f) => formatValue(f.includes("y") || f.includes("h") ? (typeof v === "number" && isDateFormat(fmt || "") ? v : 46366.65625) : f.includes("%") ? (typeof v === "number" ? v : 0.1235) : sample, f, L).text;
    P.el.innerHTML = `<input type="search" class="sx-search" placeholder="Find a type or format, or describe one" aria-label="Find a format"><div class="sx-list"></div>`;
    const list = P.el.querySelector(".sx-list");
    const input = P.el.querySelector("input");
    const setFmt = (f) => { closePop(); fmtRanges({ fmt: f }); };
    const groups = [
      ["Number", "num", FORMATS.number], ["Percent", "percent", FORMATS.percent], ["Currency", "dollar", FORMATS.currency], ["Date and time", "calendar", FORMATS.date],
    ];
    function render() {
      const q = input.value.trim().toLowerCase();
      list.innerHTML = "";
      if (q) {
        const hits = [];
        for (const [g, , fs] of groups) for (const [f] of fs) { const s = show(f); if (g.toLowerCase().includes(q) || f.toLowerCase().includes(q) || s.toLowerCase().includes(q)) hits.push([g, f, s]); }
        for (const [t, n] of [["checkbox", "Checkbox"], ["dropdown", "Dropdown"], ["person", "Person"]]) if (n.toLowerCase().includes(q)) { const b = row({ label: n, iconHtml: t === "person" ? icon("person", 16) : si(t) }); b.addEventListener("click", () => { closePop(); setType(t); }); list.append(b); }
        if ("plain text".includes(q)) { const b = row({ label: "Plain text", hint: "007" }); b.addEventListener("click", () => setFmt("@")); list.append(b); }
        for (const [g, f, s] of hits.slice(0, 14)) { const b = row({ label: s, hint: g }); b.addEventListener("click", () => setFmt(f)); list.append(b); }
        if (!list.children.length) {
          // a pattern typed: use it as a custom format
          const b = row({ label: `Use “${input.value.trim()}”`, hint: formatValue(sample, englishCode(input.value.trim(), L), L).text });
          b.addEventListener("click", () => setFmt(englishCode(input.value.trim(), L)));
          list.append(b);
        }
        return;
      }
      const add = (el, fn) => { if (fn) el.addEventListener("click", fn); list.append(el); return el; };
      add(row({ label: "Checkbox", iconHtml: si("checkbox"), checked: null }), () => { closePop(); setType("checkbox"); });
      add(row({ label: "Dropdown", iconHtml: si("dropdown") }), () => { closePop(); setType("dropdown"); });
      add(row({ label: "Person", icon: "person" }), () => { closePop(); setType("person"); });
      list.append(hr());
      add(row({ label: "Automatic", iconHtml: si("num"), hint: (!fmt || fmt === "General" ? "✓ " : "") + formatValue(sample, null, L).text }), () => setFmt(null));
      add(row({ label: "Plain text", icon: "text", hint: (fmt === "@" ? "✓ " : "") + "007" }), () => setFmt("@"));
      list.append(hr());
      for (const [g, ic, fs] of groups) {
        const b = add(row({ label: g, iconHtml: si(ic), sub: true }));
        const items = fs.map(([f]) => ({ label: show(f), hint: f === fmt ? "✓" : "", onSelect: () => fmtRanges({ fmt: f }) }));
        b.addEventListener("pointerenter", () => subBeside(b, items));
        b.addEventListener("click", () => subBeside(b, items));
      }
      list.append(hr());
      add(row({ label: "Custom format", icon: "sliders" }), () => { closePop(); customFormat(); });
      list.append(head("Sheet settings"));
      const loc = LOCALES[L] ? { "en-US": "English (United States)", "en-GB": "English (United Kingdom)", "nl-NL": "Dutch (Netherlands)", "de-DE": "German (Germany)", "fr-FR": "French (France)" }[L] : L;
      const lb = add(row({ label: "Locale", icon: "globe", hint: loc }));
      lb.addEventListener("click", () => subBeside(lb, Object.keys(LOCALES).map((k) => ({ label: { "en-US": "English (United States)", "en-GB": "English (United Kingdom)", "nl-NL": "Dutch (Netherlands)", "de-DE": "German (Germany)", "fr-FR": "French (France)" }[k] || k, checked: k === L, onSelect: () => apply([{ op: "book.update", locale: k }]) }))));
      const zone = zoneChoices(G.model.book.timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone);
      const tb = add(row({ label: "Time zone", icon: "clock", hint: zone.said }));
      tb.addEventListener("click", () => subBeside(tb, zone.list.map((z) => ({ label: z.replace(/_/g, " "), checked: z === zone.set, onSelect: () => apply([{ op: "book.update", timeZone: z }]) }))));
    }
    input.addEventListener("input", render);
    input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === "Enter") list.querySelector("button")?.click(); if (e.key === "Escape") { closePop(); X.focusSink(); } });
    render();
    P.place();
    input.focus();
  }
  async function customFormat() {
    const cur = curCell()?.fmt || "";
    const f = await promptDialog({ title: "Custom format", label: "A pattern, such as #,##0.00, 0.0%, \"$\"#,##0, yyyy-mm-dd or [Red]-0.00", value: cur, confirm: "Apply" });
    if (f) fmtRanges({ fmt: englishCode(f, G.model.book.locale) });
  }

  // ---------- cell types

  // The words on top of the filled cells over (r, c) in its column: its header ("Paid"), or "" with nothing over it.
  function headerOver(r, c) {
    let top = r;
    while (top > 0 && G.engine.show(G.sid, top - 1, c).text !== "") top--;
    return top < r ? G.engine.show(G.sid, top, c).text : "";
  }
  async function setType(type) {
    const g = X.clip(sel());
    if (type === "dropdown") {
      // options from the values already there
      const seen = new Map();
      for (let r = g.r1; r <= Math.min(g.r2, g.r1 + 500); r++) for (let c = g.c1; c <= g.c2; c++) { const t = G.engine.show(G.sid, r, c).text; if (t && !seen.has(t) && seen.size < 12) seen.set(t, { label: t, color: Object.values(CHIP)[seen.size % 8] }); }
      const opts = curCell()?.options || (seen.size ? [...seen.values()] : presetFor(headerOver(g.r1, g.c1)));
      editOptions(opts, (o) => fmtRanges({ type: "dropdown", options: o }));
      return;
    }
    if (type === "checkbox") {
      if (!(await X.guard())) return;
      // empty cells start unticked; text becomes TRUE or FALSE
      const ticked = (r, c) => { const v = G.engine.value(G.sid, r, c); return X.cell(r, c)?.f ? undefined : { v: v === true || v === 1 || /^(true|yes)$/i.test(String(v)) }; };
      const gs = X.blockRuns().flatMap((x) => X.shownRuns(X.clip(x))), list = (a, b, fn) => Array.from({ length: b - a + 1 }, (_, i) => fn(a + i));
      apply([...gs.map((x) => ({ op: "cells.format", range: rangeText(x), type: "checkbox" })), ...gs.map((x) => ({ op: "cells.set", at: addr(x.r1, x.c1), values: list(x.r1, x.r2, (r) => list(x.c1, x.c2, (c) => ticked(r, c))) }))]);
      return;
    }
    if (type === "date") {
      const ops = [{ op: "cells.format", range: rangeText(g), type: "date", ...(isDateFormat(curCell()?.fmt || "") ? {} : { fmt: "mmm d, yyyy" }) }];
      if (!(await X.guard())) return;
      apply(ops);
      if (g.r1 === g.r2 && g.c1 === g.c2) datePicker(g.r1, g.c1);
      return;
    }
    if (type === "person") { fmtRanges({ type: "person" }); if (g.r1 === g.r2 && g.c1 === g.c2) setTimeout(() => pickOption(g.r1, g.c1), 0); return; }
    fmtRanges({ type: null, options: null });
  }
  X.setType = setType;

  // The options of a dropdown, with their colours.
  function editOptions(start, done) {
    const d = document.createElement("dialog");
    d.className = "oa-dialog sx-options";
    const still = X.still();
    d.setAttribute("aria-label", "Dropdown options");
    let opts = start.map((o) => (typeof o === "string" ? { label: o, color: CHIP.gray } : { ...o }));
    const render = () => {
      d.innerHTML = `<h2>Dropdown options</h2><div class="sx-presets">${Object.keys(PRESETS).map((k) => `<button type="button" class="chipbtn" data-p="${esc(k)}">${esc(k)}</button>`).join("")}</div>
        <div class="sx-opts">${opts.map((o, i) => `<div class="sx-opt" data-i="${i}"><button type="button" class="sx-dot" style="background:${esc(o.color || CHIP.gray)}" aria-label="Colour"></button><input value="${esc(o.label)}" aria-label="Option"><button type="button" class="icon-btn" data-del="${i}" aria-label="Remove">${icon("x", 14)}</button></div>`).join("")}</div>
        <button type="button" class="text-btn sx-addopt">${icon("plus", 14)}Add an option</button>
        <div class="actions"><button type="button" class="btn" value="no">Cancel</button><button type="button" class="btn primary" value="yes">Done</button></div>`;
    };
    render();
    document.body.append(d);
    const read = () => { d.querySelectorAll(".sx-opt").forEach((el) => { opts[Number(el.dataset.i)].label = el.querySelector("input").value; }); };
    d.addEventListener("click", (e) => {
      const p = e.target.closest("[data-p]"); if (p) { opts = PRESETS[p.dataset.p].map((o) => ({ ...o })); render(); return; }
      const del = e.target.closest("[data-del]"); if (del) { read(); opts.splice(Number(del.dataset.del), 1); render(); return; }
      if (e.target.closest(".sx-addopt")) { read(); opts.push({ label: `Option ${opts.length + 1}`, color: Object.values(CHIP)[opts.length % 8] }); render(); d.querySelector(".sx-opt:last-child input")?.select(); return; }
      const dot = e.target.closest(".sx-dot");
      if (dot) { read(); const i = Number(dot.closest(".sx-opt").dataset.i); const list = Object.values(CHIP); opts[i].color = list[(list.indexOf(opts[i].color) + 1) % list.length]; render(); return; }
      const b = e.target.closest(".actions button");
      if (b) { read(); d.close(); if (b.value === "yes" && still()) done(opts.filter((o) => o.label.trim()).map((o) => ({ label: o.label.trim(), color: o.color }))); }
    });
    d.addEventListener("keydown", (e) => e.stopPropagation());
    d.addEventListener("close", () => { d.remove(); X.focusSink(); });
    d.showModal();
  }

  // A dropdown's or a person cell's choices, at the cell.
  function people() {
    const set = new Map();
    const me = X.ctx.threads.state.user?.name || "You";
    set.set(me, { name: me, kind: "person" });
    for (const t of X.ctx.threads.comments()) for (const m of t.messages) { const a = shown(m.author); if (a?.name) set.set(a.name, a); }
    if (![...set.values()].some((a) => a.kind === "agent")) set.set("Agent", { name: "Agent", kind: "agent" });
    return [...set.values()];
  }
  // keys: opened from the keyboard, so its first row (or the option the cell has) takes the focus
  function pickOption(r, c, keys = false) {
    const cell = X.cell(r, c);
    const b = grid.cellBox(r, c);
    const rect = grid.canvas.getBoundingClientRect();
    const at = { x: rect.left + b.x, y: rect.top + b.y + b.h };
    const set = (v) => { X.guard([{ r1: r, c1: c, r2: r, c2: c }]).then((y) => y && apply([{ op: "cells.set", at: addr(r, c), values: [[v == null ? null : { v }]] }])); };
    if (cell?.type === "person") {
      openMenu(null, [{ head: "People" }, ...people().map((p) => ({ label: p.name + (p.kind === "agent" ? " (agent)" : ""), iconHtml: `<span class="avatar sm" style="background:${avatarColor(p)}">${face(p)}</span>`, onSelect: () => set(p.name) })), "-", { label: "Clear", onSelect: () => set(null) }], { x: at.x, y: at.y, keys });
      return;
    }
    const opts = cell?.options || [];
    openMenu(null, [...opts.map((o) => ({ label: o.label, iconHtml: `<span class="sx-chip" style="--c:${esc(o.color || CHIP.gray)}"></span>`, checked: G.engine.show(G.sid, r, c).text === o.label, onSelect: () => set(o.label) })), "-",
      { label: "Clear", onSelect: () => set(null) }, { label: "Edit options", icon: "edit", onSelect: () => editOptions(opts, (o) => apply([{ op: "cells.format", range: addr(r, c), type: "dropdown", options: o }])) }], { x: at.x, y: at.y, keys });
    if (keys) document.querySelector('.menu [aria-checked="true"]')?.focus();
  }

  // A month to pick a date from.
  function datePicker(r, c, keys = false) {
    const v = G.engine.value(G.sid, r, c);
    const today = todayIn(G.model.book.timeZone);
    let cur = typeof v === "number" ? fromSerial(v) : fromSerial(Math.floor(today));
    let view = { y: cur.y, m: cur.m };
    const b = grid.cellBox(r, c), rect = grid.canvas.getBoundingClientRect();
    const P = openPop(null, { cls: "sx-date", at: { x: rect.left + b.x, y: rect.top + b.y + b.h } });
    const render = () => {
      const first = new Date(Date.UTC(view.y, view.m - 1, 1));
      const startDow = first.getUTCDay();
      const days = new Date(Date.UTC(view.y, view.m, 0)).getUTCDate();
      const cells = [];
      for (let i = 0; i < startDow; i++) cells.push("<span></span>");
      const t = fromSerial(Math.floor(today));
      for (let d = 1; d <= days; d++) {
        const on = typeof v === "number" && cur.y === view.y && cur.m === view.m && cur.d === d;
        const isToday = t.y === view.y && t.m === view.m && t.d === d;
        cells.push(`<button type="button" data-d="${d}" class="${on ? "on" : ""}${isToday ? " today" : ""}">${d}</button>`);
      }
      P.el.innerHTML = `<div class="sx-dhead"><button type="button" class="icon-btn" data-m="-1" aria-label="Previous month">${icon("left", 14)}</button><span>${first.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}</span><button type="button" class="icon-btn" data-m="1" aria-label="Next month">${icon("right", 14)}</button></div>
        <div class="sx-dgrid">${["S", "M", "T", "W", "T", "F", "S"].map((x) => `<span class="dow">${x}</span>`).join("")}${cells.join("")}</div>
        <div class="sx-dfoot"><button type="button" class="text-btn" data-today="1">Today</button><button type="button" class="text-btn" data-clear="1">Clear</button></div>`;
      P.place();
    };
    render();
    // the arrows go from day to day, into the months beside it too; Enter picks it
    const day = (d) => P.el.querySelector(`[data-d="${d}"]`)?.focus();
    P.el.addEventListener("keydown", (e) => {
      const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key], on = e.target.closest?.("[data-d]");
      if (!by || !on) return;
      e.preventDefault();
      const to = new Date(Date.UTC(view.y, view.m - 1, Number(on.dataset.d) + by));
      if (to.getUTCMonth() + 1 !== view.m) { view = { y: to.getUTCFullYear(), m: to.getUTCMonth() + 1 }; render(); }
      day(to.getUTCDate());
    });
    if (keys) day(cur.d);
    P.el.addEventListener("click", (e) => {
      const m = e.target.closest("[data-m]");
      if (m) { view.m += Number(m.dataset.m); if (view.m < 1) { view.m = 12; view.y--; } if (view.m > 12) { view.m = 1; view.y++; } render(); return; }
      const fmt = isDateFormat(X.cell(r, c)?.fmt || "") ? {} : { fmt: "mmm d, yyyy" };
      const put = (val) => { closePop(); X.guard([{ r1: r, c1: c, r2: r, c2: c }]).then((y) => y && apply([{ op: "cells.set", at: addr(r, c), values: [[val == null ? null : { v: val, ...fmt }]] }])); X.focusSink(); };
      const d = e.target.closest("[data-d]");
      if (d) { put(toSerial(view.y, view.m, Number(d.dataset.d))); return; }
      if (e.target.closest("[data-today]")) { put(Math.floor(today)); return; }
      if (e.target.closest("[data-clear]")) put(null);
    });
  }

  // ---------- the "@" menu in a cell

  function atMenu() {
    const r = G.sel.r, c = G.sel.c;
    const b = grid.cellBox(r, c), rect = grid.canvas.getBoundingClientRect();
    const today = todayIn(G.model.book.timeZone);
    const put = async (vals, patch = null) => {
      if (!(await X.guard([{ r1: r, c1: c, r2: r, c2: c }]))) return;
      const ops = [];
      if (patch) ops.push({ op: "cells.format", range: addr(r, c), ...patch });
      if (vals !== undefined) ops.push({ op: "cells.set", at: addr(r, c), values: [[vals]] });
      apply(ops);
    };
    openMenu(null, [
      { head: "People" },
      ...people().slice(0, 6).map((p) => ({ label: p.name + (p.kind === "agent" ? " (agent)" : ""), iconHtml: `<span class="avatar sm" style="background:${avatarColor(p)}">${face(p)}</span>`, onSelect: () => put({ v: p.name }, { type: "person" }) })),
      { head: "Dates" },
      { label: "Date", iconHtml: si("calendar"), onSelect: () => { apply([{ op: "cells.format", range: addr(r, c), type: "date", fmt: "mmm d, yyyy" }]); datePicker(r, c); } },
      { label: "Today's date", iconHtml: si("calendar"), hint: formatValue(today, "mmm d", "en-US").text, onSelect: () => put({ v: today, fmt: "mmm d, yyyy" }, { type: "date" }) },
      { label: "Tomorrow's date", iconHtml: si("calendar"), onSelect: () => put({ v: today + 1, fmt: "mmm d, yyyy" }, { type: "date" }) },
      { label: "Yesterday's date", iconHtml: si("calendar"), onSelect: () => put({ v: today - 1, fmt: "mmm d, yyyy" }, { type: "date" }) },
      { head: "Dropdowns" },
      { label: "Dropdown", iconHtml: si("dropdown"), onSelect: () => editOptions(presetFor(headerOver(r, c)), (o) => put(undefined, { type: "dropdown", options: o })) },
      ...Object.keys(PRESETS).map((k) => ({ label: k, iconHtml: `<span class="sx-chip" style="--c:${PRESETS[k][1].color}"></span>`, hint: PRESETS[k].map((o) => o.label).join(" · "), onSelect: () => put(undefined, { type: "dropdown", options: PRESETS[k] }).then(() => setTimeout(() => pickOption(r, c), 0)) })),
      { head: "Controls" },
      { label: "Checkbox", iconHtml: si("checkbox"), onSelect: () => put({ v: false }, { type: "checkbox" }) },
      "-",
      { label: "Keep “@” as text", onSelect: () => X.startEdit({ text: "@", origin: "type" }) },
    ], { x: rect.left + b.x, y: rect.top + b.y + b.h });
  }

  // ---------- insert and delete rows and columns

  // an op on the rows selected that show: the ones a filter hides in between stay
  const goRows = (op) => X.blockRuns().flatMap((g) => X.shownRuns({ ...g, r2: Math.min(g.r2, g.r1 + 99999) })).map((g) => ({ at: g.r1 + 1, n: g.r2 - g.r1 + 1 })).sort((a, b) => b.at - a.at).map(({ at, n }) => ({ ...op, at, count: n }));      // from the bottom up
  function rowsSel() { const g = sel(); return { at: g.r1 + 1, n: Math.min(g.r2, g.r1 + 999) - g.r1 + 1 }; }
  function colsSel() { const g = sel(); return { at: g.c1, n: Math.min(g.c2, g.c1 + 199) - g.c1 + 1 }; }
  // The rows (or columns) of every block selected, [first, how many] from the last up.
  function lines(cols) {
    const out = [];
    for (const [a, b] of X.selRanges().map(X.clip).flatMap((g) => (cols ? [[g.c1, g.c2]] : X.shownRuns(g).map((x) => [x.r1, x.r2]))).sort((x, y) => x[0] - y[0])) {
      const l = out.at(-1);
      if (l && a <= l[1] + 1) l[1] = Math.max(l[1], b); else out.push([a, b]);
    }
    return out.reverse().map(([a, b]) => [a, b - a + 1]);
  }
  const wholeCols = () => X.selRanges().every((g) => g.r1 === 0 && g.r2 >= FULL_R && !(g.c1 === 0 && g.c2 >= FULL_C));
  // ⌥⌘= and ⌥⌘-: as many as are selected go in before them, or they go: columns where whole columns are selected, else rows
  function insertLines() {
    const cols = wholeCols();
    apply(lines(cols).map(([at, count]) => (cols ? { op: "cols.insert", at: colName(at), count } : { op: "rows.insert", at: at + 1, count, widen: true })));
  }
  async function deleteLines() {
    const cols = wholeCols(), list = lines(cols), still = X.still();
    if (!(await X.guard(list.map(([a, n]) => (cols ? { r1: 0, r2: FULL_R, c1: a, c2: a + n - 1 } : { r1: a, r2: a + n - 1, c1: 0, c2: FULL_C })))) || !still()) return;
    if (!apply(list.map(([at, count]) => (cols ? { op: "cols.delete", at: colName(at), count } : { op: "rows.delete", at: at + 1, count })))) return;
    // one block: what came in its place is selected, so the key can be pressed again
    if (list.length > 1) X.setSel(cols ? 0 : list.at(-1)[0], cols ? list.at(-1)[0] : G.sel.c);
  }
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const someApart = () => X.blockRuns().length > 1 || X.shownRuns(X.clip(sel())).length > 1;
  function insertRowItems() {
    const { at, n } = rowsSel();
    return [
      { label: `Insert ${plural(n, "row")} above`, onSelect: () => apply([{ op: "rows.insert", at, count: n, widen: true }]) },
      { label: `Insert ${plural(n, "row")} below`, onSelect: () => apply([{ op: "rows.insert", at: at + n, count: n, widen: true }]) },
    ];
  }
  function insertColItems() {
    const { at, n } = colsSel();
    return [
      { label: `Insert ${plural(n, "column")} left`, onSelect: () => apply([{ op: "cols.insert", at: colName(at), count: n }]) },
      { label: `Insert ${plural(n, "column")} right`, onSelect: () => apply([{ op: "cols.insert", at: colName(at + n), count: n }]) },
    ];
  }
  function deleteItems() {
    const { at, n } = rowsSel(), cs = colsSel();
    const g = sel();
    const del = (...ops) => async () => { if (await X.guard(ops[0].op === "rows.delete" ? X.blockRuns() : [g])) { if (apply(ops)) X.setSel(Math.min(g.r1, FULL_R), Math.min(g.c1, FULL_C)); } };
    return [
      { label: someApart() ? `Delete these ${X.blockRows().length} rows` : `Delete ${n === 1 ? `row ${at}` : `rows ${at} to ${at + n - 1}`}`, onSelect: del(...goRows({ op: "rows.delete" })) },
      { label: `Delete ${cs.n === 1 ? `column ${colName(cs.at)}` : `columns ${colName(cs.at)} to ${colName(cs.at + cs.n - 1)}`}`, onSelect: del({ op: "cols.delete", at: colName(cs.at), count: cs.n }) },
    ];
  }

  // ---------- sort, filter, freeze

  // the block a sort works on: the table here, else the data around the cell (its first row a header when it is text)
  function sortBlock() {
    const S = G.sheet();
    const t = tableAt(S, G.sel.r, G.sel.c);
    if (t) return { table: t };
    const g = sel();
    if (g.r1 !== g.r2 || g.c1 !== g.c2) {
      const whole = g.r1 === 0 && g.r2 >= FULL_R;
      const x = X.clip(g);
      if (whole) { const fr = S.frozen?.rows || 0; return { range: rangeText({ ...x, r1: fr }), header: false }; }
      return { range: rangeText(x), header: false };
    }
    return listHere();
  }
  // The block around the cell (rows), and the whole list it is part of when that goes on past empty rows, as in an export (all).
  function listHere() {
    const S = G.sheet(), rows = regionAround(S, G.sel.r, G.sel.c), all = tableFrom(G.engine, G.sid, S, G.sel.r, G.sel.c);
    return { rows, all: all && (all.r2 > rows.r2 || all.r1 < rows.r1 - 1) ? all : null };
  }
  // ---------- Remove duplicates and Split into columns: the selection, or the block around the cell; the change is
  // tried first, and one that would change what a formula shows says so before it is made (sheet-sort.js valueChanges)
  function cleanBlock() {
    const g = sel();
    if (g.r1 !== g.r2 || g.c1 !== g.c2) return { g: X.clip(g), rows: g.c1 === 0 && g.c2 >= FULL_C };
    const { rows, all } = listHere();
    return { g: all || rows, rows: false };
  }
  // " from € 584,220 to € 540,060": as the cells show them
  const fromTo = (x) => (x.was != null && x.was !== "" ? ` from ${x.wasText || x.was} to ${x.nowText || x.now}` : "");
  const changesSaid = (ops) => { const ch = valueChanges(G.model, ops, G.engine); return ch.length ? ` ${sayChanges(ch)}: a formula reads them.` : ""; };
  async function removeDuplicates() {
    const { g, rows: whole } = cleanBlock(), value = (r, c) => G.engine.value(G.sid, r, c), S = G.sheet();
    const cols = []; for (let c = g.c1; c <= g.c2; c++) cols.push(c);
    const reps = repeatsIn(G.model, G.sid, g, value, cols);
    if (!reps.length) { toast(`No row here repeats one above it${cols.length > 1 ? "" : ` in column ${colName(g.c1)}`}`); return; }
    // the rows go whole: not when they hold more beside this block, unless whole rows were selected
    const region = regionAround(S, g.r1, g.c1), c1 = Math.min(g.c1, region.c1), c2 = Math.max(g.c2, region.c2);
    let beside = null;
    if (!whole) {
      const rows = new Set(reps.map((x) => x.r));
      for (const [a, x] of Object.entries(S.cells)) {
        if (!x || (!x.f && (x.v == null || x.v === ""))) continue;
        const p = parseAddr(a);
        if (p && rows.has(p.r) && (p.c < c1 || p.c > c2) && (!beside || p.r < beside.r)) beside = p;
      }
    }
    if (beside) { toast(`Row ${beside.r + 1} has more beside this block, so nothing was removed. Select whole rows to remove them with all they hold`, { error: true, ms: 9000 }); return; }
    const ops = deleteRows(G.sid, reps.map((x) => x.r)), still = X.still(), n = reps.length;
    const list = reps.slice(0, 6).map((x) => x.r + 1).join(", ") + (n > 6 ? ` and ${n - 6} more` : "");
    const ok = await confirmDialog({ title: `Remove ${n === 1 ? "1 repeated row" : `${n} repeated rows`}?`, body: `Row${n === 1 ? "" : "s"} ${list} ${n === 1 ? "has" : "have"} the same ${cols.length === g.c2 - g.c1 + 1 && cols.length > 1 ? "cells" : `value in ${colName(g.c1)}${g.c2 > g.c1 ? ` to ${colName(g.c2)}` : ""}`} as a row above, and ${n === 1 ? "goes" : "go"} whole; the first of each stays.${changesSaid(ops)}`, confirm: "Remove" });
    if (!ok || !still()) return;
    if (apply(ops)) X.undoToast(`Removed ${n === 1 ? "1 repeated row" : `${n} repeated rows`}`);
  }
  async function splitColumn(sep) {
    const { g } = cleanBlock(), c = Math.min(Math.max(G.sel.c, g.c1), g.c2), value = (r, cc) => G.engine.value(G.sid, r, cc);
    const p = splitPlan(G.model, G.sid, { r1: g.r1, r2: g.r2, c1: c, c2: c }, value, sep);
    if (!p.ops.length) { toast(p.why); return; }
    const said = changesSaid(p.ops), still = X.still();
    if (said && !(await confirmDialog({ title: `Split column ${colName(c)} at ${p.name}?`, body: `It goes into ${p.cols} columns; the columns right of it move over.${said}`, confirm: "Split" }))) return;
    if (!still()) return;
    if (apply(p.ops)) X.undoToast(`Split column ${colName(c)} at ${p.name} into ${p.cols} columns`);
  }
  // (a table's own rows; else from the block the selected cell is in, or the sheet's top)
  function sortWords(c, t) {
    const g = t ? parseRange(t.range) : null, b = g || { r1: G.sheet().frozen?.rows ? G.sheet().frozen.rows - 1 : 0, r2: G.engine.bounds(G.sid).rows - 1 };
    return sortNames((r) => G.engine.show(G.sid, r, c), b.r1 + (t && t.header !== false ? 1 : 0), b.r2);
  }
  function sortBy(desc, col = colName(G.sel.c)) {
    const b = sortBlock();
    if (b.table) { X.mine.set(b.table, { sort: [{ col, desc }] }); return; }
    if (b.rows) { sortList(b, [{ col, desc }]); return; }
    sortRange(b.range, b.header, [{ col, desc }]);
  }
  // The rows of g sorted by `by`, so that nothing is damaged (viewer/sheet-sort.js): rows that formulas tell apart stay,
  // no row goes into or out of a range a formula reads, and the sort is tried on a copy first: when a value anywhere
  // would change, it isn't sorted. Rows that stay on a guess (the names, a total in words, a heading) are named, and one
  // click sorts them too. One step that one undo takes back.
  async function sortList({ rows, all }, by) {
    const plan = all && planSort(G.model, G.sid, all, by, false, { value: (r, cc) => G.engine.value(G.sid, r, cc), engine: G.engine, follow: true, over: true });
    // (totals or headings between the empty rows: groups, each sorted on its own as before)
    if (!plan?.gaps || plan.unsure || plan.blocked || plan.danger) { sortRows(rows, by, { part: !!all }); return; }
    const foot = plan.stays.filter((x) => x.r > plan.runs[0][1] && x.why !== "note").map((x) => { for (let cc = all.c1; cc <= all.c2; cc++) { const v = G.engine.value(G.sid, x.r, cc); if (typeof v === "string" && v.trim()) return v.trim().slice(0, 40); } return `row ${x.r + 1}`; });
    const still = X.still(), n = plan.runs[0][1] - plan.runs[0][0] + 1 - plan.gaps, count = (x) => x.toLocaleString("en-US");
    const a = await confirmDialog({
      title: `Sort all ${count(n)} rows?`,
      body: `The list goes on past ${plan.gaps === 1 ? "an empty row, which then goes" : `${count(plan.gaps)} empty rows, which then go`} to its end.${foot.length ? ` “${foot.at(-1)}” stays under it.` : ""}`,
      confirm: "Sort all", other: all === rows ? "Each group on its own" : `Only rows ${rows.r1 + 1} to ${rows.r2 + 1}`,
    });
    if (a === false || !still()) return;
    if (a === "other") { sortRows(rows, by); return; }
    if (apply(plan.ops)) X.undoToast(`Sorted ${count(n)} rows`);
  }
  // part: these rows are one group of a list that goes on past an empty row, and nobody was asked
  async function sortRows(g, by, { force = false, part = false } = {}) {
    const value = (r, cc) => G.engine.value(G.sid, r, cc), opt = { value, engine: G.engine, follow: true, force };
    let plan = planSort(G.model, G.sid, g, by, false, opt);
    if (plan.unsure && !plan.danger) {
      const still = X.still(), what = (r) => { const t = []; for (let cc = g.c1; cc <= g.c2 && t.length < 3; cc++) { const x = G.engine.show(G.sid, r, cc).text; if (x) t.push(x); } return `“${t.join(", ")}”`; };
      const WHY = { names: "stays on top as the names", title: "stays on top as a title", total: "stays where it is as a total", heading: "stays on top of its group", note: "stays under the list as a note", formula: "stays: a formula in it reads other rows", read: "stays: a formula reads that row" };
      const unsure = plan.stays.filter((x) => x.unsure), moving = plan.runs.reduce((n, [a, b]) => n + b - a + 1, 0);
      const a = await confirmDialog({
        title: moving ? `Sort ${moving} rows by ${by.map((x) => x.col).join(", ")}?` : "Sort these rows?",
        body: unsure.map((x) => `Row ${x.r + 1}, ${what(x.r)}, ${WHY[x.why]}.`).join(" "),
        confirm: moving ? "Sort" : "OK", other: unsure.length > 1 ? "Sort those rows too" : "Sort that row too",
      });
      if (a === false || !still()) return;
      if (a === "other") plan = planSort(G.model, G.sid, g, by, false, { ...opt, include: true });
      else if (!moving) return;
    }
    // a formula elsewhere reading part of these rows as a range would read others after it: not sorted, said, and offered
    if (plan.blocked) {
      const b = plan.blocked;
      toast(`Not sorted: ${b.by} reads ${b.range}, part of these rows, and would read other rows after it${b.more ? ` (${b.more} more like it)` : ""}`, { error: true, ms: 15000, action: { label: "Sort anyway", onClick: () => sortRows(g, by, { force: true, part }) } });
      return;
    }
    if (plan.danger) { toast(`Not sorted: it would change ${plan.danger[0].at.replace(/^.*!/, "")}${fromTo(plan.danger[0])}. Select the rows to sort and sort them`, { error: true, ms: 12000 }); return; }
    if (!plan.ops.length) { toast("There is only one row here that can move: nothing to sort"); return; }
    if (!apply(plan.ops)) return;
    // a formula elsewhere that reads a cell of a row (=Other!A4) went with its row and shows the same: said, one Undo for both
    const readers = [...new Set((plan.follows || []).map((x) => x.by))];
    if (readers.length) X.undoToast(`Sorted. ${readers[0]}${readers.length > 1 ? ` and ${readers.length - 1} more` : ""} ${readers.length > 1 ? "follow their rows and show" : "follows its row and shows"} the same`);
    else if (plan.runs.length > 1) toast(`Sorted each of the ${plan.runs.length} groups of rows on its own: empty rows and totals stay where they are`);
    else if (part && plan.runs.length) X.undoToast(`Sorted rows ${plan.runs[0][0] + 1} to ${plan.runs[0][1] + 1}. What is past the empty row stays as it was`);
  }
  // A range someone selected, sorted as it is: only when no formula would show another value after.
  function sortRange(range, header, by) {
    const g = parseRange(range), r1 = header ? g.r1 + 1 : g.r1, ops = [{ op: "sort", range, header, by, follow: true }];
    const danger = g.r2 > r1 ? dryRun(G.model, G.sid, g, [[r1, g.r2]], ops, G.engine) : [];
    if (danger.length) { toast(`Not sorted: it would change ${danger[0].at.replace(/^.*!/, "")}${fromTo(danger[0])}`, { error: true, ms: 12000 }); return; }
    apply(ops);
  }
  function freezeItems() {
    const S = G.sheet();
    const r = G.sel.r, c = G.sel.c;
    return [
      { label: "No frozen rows", checked: !(S.frozen?.rows), onSelect: () => apply([{ op: "freeze", rows: 0 }]) },
      { label: "1 row", checked: S.frozen?.rows === 1, onSelect: () => apply([{ op: "freeze", rows: 1 }]) },
      { label: "2 rows", checked: S.frozen?.rows === 2, onSelect: () => apply([{ op: "freeze", rows: 2 }]) },
      ...(r > 1 ? [{ label: `Up to row ${r + 1}`, checked: S.frozen?.rows === r + 1, onSelect: () => apply([{ op: "freeze", rows: r + 1 }]) }] : []),
      "-",
      { label: "No frozen columns", checked: !(S.frozen?.cols), onSelect: () => apply([{ op: "freeze", cols: 0 }]) },
      { label: "1 column", checked: S.frozen?.cols === 1, onSelect: () => apply([{ op: "freeze", cols: 1 }]) },
      ...(c > 0 ? [{ label: `Up to column ${colName(c)}`, checked: S.frozen?.cols === c + 1, onSelect: () => apply([{ op: "freeze", cols: c + 1 }]) }] : []),
    ];
  }

  // ---------- the cell's menu

  function cellMenu(x, y, fromMore = false, keys = false) {
    const g = sel();
    const S = G.sheet();
    const t = tableAt(S, G.sel.r, G.sel.c);
    const prot = X.isProtected(G.sel.r, G.sel.c);
    const cell = curCell();
    const nums = [...(G.viewing?.trying ? [] : X.trace.items(G.sel.r, G.sel.c)), ...X.tryout.items(G.sel.r, G.sel.c)], follow = nums.length > 1 ? [{ label: "Follow the numbers", icon: "link", items: nums }] : nums;
    const items = [
      ...(G.viewing && !G.viewing.trying ? [{ label: "Put these cells back", icon: "undo", onSelect: () => X.putBack() }, "-"] : []),
      { label: "Comment", icon: "comment", hint: K("⌥⌘M"), onSelect: () => X.side.commentOn(G.sel.r, G.sel.c) },
      ...X.notes.items(G.sel.r, G.sel.c),
      { label: "Ask agent", icon: "sparkle", onSelect: () => askAgent() },
      "-",
      { label: "Cut", hint: K("⌘X"), onSelect: () => X.cutSel() },
      { label: "Copy", icon: "copy", hint: K("⌘C"), onSelect: () => X.copySel() },
      { label: "Paste", icon: "page", hint: K("⌘V"), onSelect: () => X.pasteSel(false) },
      { label: "Paste special", disabled: G.readOnly, items: PASTES.flatMap(([how, label]) => [...(how === "add" ? ["-"] : []),
        { label, hint: { values: K("⇧⌘V"), formats: K("⌥⌘V") }[how] || "", onSelect: () => X.pasteSel(how) }]) },
      "-",
      { label: "Insert rows or columns", iconHtml: si("insRow"), items: [...insertRowItems(), "-", ...insertColItems()] },
      { label: "Make chart", iconHtml: si("chart"), onSelect: () => quickChart() },
      { label: "Pivot table", iconHtml: si("pivot"), disabled: G.readOnly, onSelect: () => X.pivot.make() },
      ...X.sources.items(G.sel.r, G.sel.c),
      ...follow,
      t ? { label: "Table settings", iconHtml: si("table"), onSelect: () => tableMenuAt(t) } : { label: "Make table", iconHtml: si("table"), onSelect: () => makeTable() },
      "-",
      { label: "Clear", icon: "x", items: [
        { label: "Contents", hint: "⌫", onSelect: () => X.clearSel() },
        { label: "Formatting", onSelect: async () => { if (await X.guard()) apply(shownSel().map((r) => ({ op: "cells.clear", range: rangeText(r), what: "formats" }))); } },
        { label: "Everything", onSelect: async () => { if (await X.guard()) apply(shownSel().map((r) => ({ op: "cells.clear", range: rangeText(r), what: "all" }))); } },
      ] },
      { label: "Delete rows or columns", icon: "trash", items: deleteItems() },
      "-",
      { label: "Sort", iconHtml: si("sortUp"), items: [
        { label: `Sort by column ${colName(G.sel.c)}: ${sortWords(G.sel.c, t)[0]}`, iconHtml: si("sortUp"), onSelect: () => sortBy(false) },
        { label: `Sort by column ${colName(G.sel.c)}: ${sortWords(G.sel.c, t)[1]}`, iconHtml: si("sortDown"), onSelect: () => sortBy(true) },
        { label: "Custom sort", onSelect: () => customSort() },
        ...(t ? [{ head: "Sort and filter" }, ...X.mine.whoItems(t)] : []),
      ] },
      { label: "Filter", icon: "filter", items: t ? [
        { label: `Show only “${G.engine.show(G.sid, G.sel.r, G.sel.c).text || "(empty)"}” in this column`, onSelect: () => X.mine.set(t, { col: colName(G.sel.c), filter: { values: [G.engine.show(G.sid, G.sel.r, G.sel.c).text] } }) },
        { label: "Say which rows…", icon: "sparkle", onSelect: () => X.said.pop(besideCell(), "filter", openPop, closePop) },
        { label: "Filter by this column", onSelect: () => filterColumn(t, G.sel.c - parseRange(t.range).c1) },
        { label: "Clear filters", disabled: !Object.keys(X.mine.seen(t).filters || {}).length && !X.mine.seen(t).query, onSelect: () => X.mine.set(t, { clear: true }) },
        { head: "Sort and filter" }, ...X.mine.whoItems(t),
      ] : [{ label: "Say which rows…", icon: "sparkle", onSelect: () => X.said.pop(besideCell(), "filter", openPop, closePop) }, { label: "Make a table to filter it", onSelect: () => makeTable() }] },
      { label: "Freeze", iconHtml: si("freeze"), items: freezeItems() },
      { label: "Remove duplicates", disabled: G.readOnly, onSelect: () => removeDuplicates() },
      { label: "Split into columns", disabled: G.readOnly, items: [
        { label: "Where most cells split", onSelect: () => splitColumn(null) },
        { label: "At commas", onSelect: () => splitColumn(",") },
        { label: "At semicolons", onSelect: () => splitColumn(";") },
        { label: "At spaces", onSelect: () => splitColumn(" ") },
        { label: "At tabs", onSelect: () => splitColumn("\t") },
      ] },
      "-",
      { label: prot ? "Unprotect cells" : "Protect cells", icon: prot ? "unlock" : "lock", onSelect: () => apply(X.selRanges().map((r) => ({ op: "protect.range", range: rangeText(X.clip(r)), on: !prot }))) },
      "-",
      { label: "Cell type", iconHtml: si("dropdown"), hint: cell?.type ? cell.type[0].toUpperCase() + cell.type.slice(1) : "Automatic", items: [
        { label: "Automatic", checked: !cell?.type, onSelect: () => setType(null) },
        { label: "Checkbox", iconHtml: si("checkbox"), checked: cell?.type === "checkbox", onSelect: () => setType("checkbox") },
        { label: "Dropdown", iconHtml: si("dropdown"), checked: cell?.type === "dropdown", onSelect: () => setType("dropdown") },
        { label: "Date", iconHtml: si("calendar"), checked: cell?.type === "date", onSelect: () => setType("date") },
        { label: "Person", icon: "person", checked: cell?.type === "person", onSelect: () => setType("person") },
        "-",
        { label: "Data validation", hint: X.checks.on(G.sel.r, G.sel.c) ? "On" : "", disabled: G.readOnly, onSelect: () => X.checks.open() },
      ] },
      { label: "Formatting", icon: "bold", items: [
        { label: "Bold", icon: "bold", checked: !!curStyle().b, hint: K("⌘B"), onSelect: () => toggleStyle("b") },
        { label: "Italic", icon: "italic", checked: !!curStyle().i, hint: K("⌘I"), onSelect: () => toggleStyle("i") },
        { label: "Underline", icon: "underline", checked: !!curStyle().u, hint: K("⌘U"), onSelect: () => toggleStyle("u") },
        { label: "Strikethrough", iconHtml: si("strike"), checked: !!curStyle().st, hint: K("⇧⌘X"), onSelect: () => toggleStyle("st") },
        "-",
        { label: mergedHere() ? "Unmerge cells" : "Merge cells", iconHtml: si("merge"), onSelect: () => toggleMerge() },
        { label: "Custom number format", onSelect: () => customFormat() },
      ] },
      { label: "Conditional formatting", iconHtml: si("scale"), items: cfItems() },
      { label: "Named ranges", iconHtml: si("name"), items: nameItems() },
      "-",
      { label: "View history", iconHtml: si("history"), disabled: g.r1 !== g.r2 || g.c1 !== g.c2, onSelect: () => X.side.cellHistory(G.sel.r, G.sel.c) },
    ];
    void fromMore;
    openMenu(null, items, { x, y, keys });
  }

  function headerMenu(kind, x, y) {
    const g = sel();
    const S = G.sheet();
    const isCol = kind === "col";
    const n = isCol ? g.c2 - g.c1 + 1 : Math.min(g.r2, g.r1 + 999) - g.r1 + 1;
    const name = isCol ? (n === 1 ? `column ${colName(g.c1)}` : `columns ${colName(g.c1)} to ${colName(g.c2)}`) : someApart() ? `these ${X.blockRows().length} rows` : (n === 1 ? `row ${g.r1 + 1}` : `rows ${g.r1 + 1} to ${g.r2 + 1}`);
    const hiddenNear = isCol ? [g.c1 - 1, g.c2 + 1].some((c) => c >= 0 && S.cols?.[colName(c)]?.hidden) || [...Array(n).keys()].some((i) => S.cols?.[colName(g.c1 + i)]?.hidden)
      : [g.r1 - 1, g.r2 + 1].some((r) => r >= 0 && S.rows?.[r + 1]?.hidden);
    const items = isCol ? [
      { label: `Insert ${plural(n, "column")} left`, iconHtml: si("insCol"), onSelect: () => apply([{ op: "cols.insert", at: colName(g.c1), count: n }]) },
      { label: `Insert ${plural(n, "column")} right`, iconHtml: si("insCol"), onSelect: () => apply([{ op: "cols.insert", at: colName(g.c2 + 1), count: n }]) },
      { label: `Delete ${name}`, icon: "trash", onSelect: async () => { if (await X.guard([g])) apply([{ op: "cols.delete", at: colName(g.c1), count: n }]); } },
      { label: `Hide ${name}`, icon: "eyeOff", onSelect: () => apply([{ op: "cols.hide", at: colName(g.c1), count: n, hidden: true }]) },
      ...(hiddenNear ? [{ label: "Show hidden columns", iconHtml: si("eye"), onSelect: () => { const ops = []; for (let c = Math.max(0, g.c1 - 1); c <= g.c2 + 1; c++) if (S.cols?.[colName(c)]?.hidden) ops.push({ op: "cols.hide", at: colName(c), hidden: false }); apply(ops); } }] : []),
      { label: "Resize column", icon: "sizeText", onSelect: async () => { const still = X.still(), v = await promptDialog({ title: `Width of ${name}`, label: "Pixels", value: String(grid.colW(g.c1) || 92), confirm: "Resize" }); if (v && Number(v) > 0 && still()) X.applyFit([{ op: "cols.resize", at: colName(g.c1), count: n, size: Math.round(Number(v)) }], { cols: [[g.c1, g.c2]] }); } },
      { label: "Fit to data", onSelect: () => { const ops = []; for (let c = g.c1; c <= g.c2; c++) ops.push({ op: "cols.resize", at: colName(c), size: grid.fitWidth(c) }); X.applyFit(ops, { cols: [[g.c1, g.c2]] }); } },
      "-",
      ...X.groups.items("cols"),
      { label: `Sort sheet: ${sortWords(g.c1)[0]}`, iconHtml: si("sortUp"), onSelect: () => sortSheet(g.c1, false) },
      { label: `Sort sheet: ${sortWords(g.c1)[1]}`, iconHtml: si("sortDown"), onSelect: () => sortSheet(g.c1, true) },
      "-",
      { label: S.frozen?.cols === g.c2 + 1 ? "Unfreeze columns" : `Freeze up to column ${colName(g.c2)}`, iconHtml: si("freeze"), onSelect: () => apply([{ op: "freeze", cols: S.frozen?.cols === g.c2 + 1 ? 0 : g.c2 + 1 }]) },
    ] : [
      { label: `Insert ${plural(n, "row")} above`, iconHtml: si("insRow"), onSelect: () => apply([{ op: "rows.insert", at: g.r1 + 1, count: n, widen: true }]) },
      { label: `Insert ${plural(n, "row")} below`, iconHtml: si("insRow"), onSelect: () => apply([{ op: "rows.insert", at: g.r2 + 2, count: n, widen: true }]) },
      { label: `Delete ${name}`, icon: "trash", onSelect: async () => { if (await X.guard(X.blockRuns())) apply(goRows({ op: "rows.delete" })); } },
      { label: `Hide ${name}`, icon: "eyeOff", onSelect: () => apply(goRows({ op: "rows.hide", hidden: true })) },
      ...(hiddenNear ? [{ label: "Show hidden rows", iconHtml: si("eye"), onSelect: () => { const ops = []; for (let r = Math.max(0, g.r1 - 1); r <= g.r2 + 1; r++) if (S.rows?.[r + 1]?.hidden) ops.push({ op: "rows.hide", at: r + 1, hidden: false }); apply(ops); } }] : []),
      { label: "Resize row", icon: "sizeText", onSelect: async () => { const still = X.still(), v = await promptDialog({ title: `Height of ${name}`, label: "Pixels", value: String(grid.rowH(g.r1) || 23), confirm: "Resize" }); if (v && Number(v) > 0 && still()) apply([{ op: "rows.resize", at: g.r1 + 1, count: n, size: Math.round(Number(v)) }]); } },
      { label: "Fit to data", onSelect: () => { const ops = X.fitOps({ rows: [[g.r1, g.r2]], all: true }); if (ops.length) apply(ops); } },
      "-",
      ...X.groups.items("rows"),
      { label: S.frozen?.rows === g.r2 + 1 ? "Unfreeze rows" : `Freeze up to row ${g.r2 + 1}`, iconHtml: si("freeze"), onSelect: () => apply([{ op: "freeze", rows: S.frozen?.rows === g.r2 + 1 ? 0 : g.r2 + 1 }]) },
    ];
    openMenu(null, items, { x, y });
  }
  // A column's own block is sorted: its table, or the columns filled beside it up to an empty one. What stands beside
  // it across an empty column (a total, a note, the numbers of a chart) neither moves nor keeps a row of it in place.
  function sortSheet(c, desc) {
    const S = G.sheet();
    const b = G.engine.bounds(G.sid);
    const fr = S.frozen?.rows || 0;
    if (b.rows <= fr + 1) return;
    const t = (S.tables || []).map((x) => ({ x, g: parseRange(x.range) })).find(({ g }) => g && c >= g.c1 && c <= g.c2 && g.r2 >= fr);
    if (t) { sortRows({ r1: Math.max(fr, t.g.r1 + (t.x.header === false ? 0 : 1)), c1: t.g.c1, r2: t.g.r2, c2: t.g.c2 }, [{ col: colName(c), desc }]); return; }
    const filled = new Set();
    for (const a of Object.keys(S.cells)) { const p = parseAddr(a); if (p && p.r >= Math.max(0, fr - 1) && S.cells[a] && (S.cells[a].f || (S.cells[a].v != null && S.cells[a].v !== ""))) filled.add(p.c); }
    let c1 = c, c2 = c;
    while (c1 > 0 && filled.has(c1 - 1)) c1--;
    while (c2 < b.cols - 1 && filled.has(c2 + 1)) c2++;
    const g = { r1: fr, c1, r2: b.rows - 1, c2 };
    sortList({ rows: g, all: g }, [{ col: colName(c), desc }]);
  }

  // ---------- tables

  function makeTable() {
    const g = sel();
    const S = G.sheet();
    let range = g.r1 === g.r2 && g.c1 === g.c2 ? headedBlock(S, regionAround(S, g.r1, g.c1), (r, c) => G.engine.value(G.sid, r, c)) : X.clip(g);
    // from one cell, past an empty row to the rows of the same kind under it, as sort, a chart and a dashboard read it: a
    // filter on the first thousand rows of an export would leave the others standing
    const all = g.r1 === g.r2 && g.c1 === g.c2 ? tableFrom(G.engine, G.sid, S, g.r1, g.c1) : null;
    if (all && all.r1 <= range.r2 && all.r2 > range.r2 && all.c1 === range.c1 && all.c2 >= range.c2) range = { ...all, r1: range.r1 };
    if (range.r1 === range.r2 && range.c1 === range.c2 && !G.engine.value(G.sid, range.r1, range.c1)) range = { r1: g.r1, c1: g.c1, r2: g.r1 + 3, c2: g.c1 + 2 };
    if ((S.tables || []).some((t) => { const x = parseRange(t.range); return x && x.r2 >= range.r1 && x.r1 <= range.r2 && x.c2 >= range.c1 && x.c1 <= range.c2; })) { toast("These cells are in a table already"); return; }
    apply([{ op: "table.add", range: rangeText(range), own: true }]);
  }
  X.makeTable = makeTable;
  function tableButton(anchor) {
    const t = tableAt(G.sheet(), G.sel.r, G.sel.c);
    if (t) tableMenu(anchor, t); else makeTable();
  }
  function tableMenuAt(t) {
    const g = parseRange(t.range);
    const b = grid.boxOf({ r1: g.r1, c1: g.c2, r2: g.r1, c2: g.c2 });
    const rect = grid.canvas.getBoundingClientRect();
    tableMenu(null, t, { x: rect.left + b.x + b.w + 6, y: rect.top + b.y });
  }
  X.tableMenuAt = tableMenuAt;
  // the table's menu: which rows to show, sort, filter by column
  function tableMenu(anchor, t, at = null) {
    const P = openPop(anchor, { cls: "sx-tmenu", at, width: 270 });
    const g = parseRange(t.range);
    const col = Math.max(g.c1, Math.min(g.c2, G.sel.c));
    const head = (c) => (t.header !== false ? G.engine.show(G.sid, g.r1, c).text : "") || `Column ${colName(c)}`;
    const now = X.mine.seen(t);
    P.el.innerHTML = `${X.mine.switchHtml(X.mine.who(t))}<input type="search" class="sx-search" placeholder="Which rows to show: a word, or paid over 100" value="${esc(now.query || "")}" aria-label="Which rows to show"><div class="sx-list"></div>`;
    const list = P.el.querySelector(".sx-list");
    const input = P.el.querySelector("input");
    X.mine.bindSwitch(P.el.querySelector(".sx-who"), (w) => { closePop(); X.mine.turn(t, w); tableMenu(anchor, t, at); });
    const add = (el, fn) => { if (fn) el.addEventListener("click", fn); list.append(el); return el; };
    list.append(headEl("Sort"));
    add(row({ label: `Sort by ${head(col)}: ${sortWords(col, t)[0]}`, iconHtml: si("sortUp") }), () => { closePop(); X.mine.set(t, { sort: [{ col: colName(col) }] }); });
    add(row({ label: `Sort by ${head(col)}: ${sortWords(col, t)[1]}`, iconHtml: si("sortDown") }), () => { closePop(); X.mine.set(t, { sort: [{ col: colName(col), desc: true }] }); });
    if (now.sort?.length) add(row({ label: "Back to the sheet's order", icon: "x" }), () => { closePop(); X.mine.set(t, { sort: [] }, "me"); });
    list.append(hr());
    add(row({ label: "Custom sort" }), () => { closePop(); customSort(t); });
    list.append(headEl("Filter by column"));
    for (let c = g.c1; c <= g.c2; c++) {
      const on = now.filters?.[colName(c)];
      add(row({ label: head(c), icon: on ? "filter" : null, hint: on ? "Filtered" : "" }), () => { closePop(); filterColumn(t, c - g.c1); });
    }
    if (Object.keys(now.filters || {}).length || now.query) add(row({ label: "Clear every filter", icon: "x" }), () => { closePop(); X.mine.set(t, { clear: true }); });
    list.append(hr());
    if (!G.readOnly) add(row({ label: "Save as a view", icon: "plus" }), () => { closePop(); X.mine.saveAs(); });
    if (G.readOnly) { P.place(); input.addEventListener("input", () => X.mine.set(t, { query: input.value.trim() || null })); return; }
    add(row({ label: t.header !== false ? "First row is not a header" : "First row is a header" }), () => { closePop(); apply([{ op: "table.update", table: t.id, header: t.header === false }]); });
    add(row({ label: "Remove table", icon: "trash", danger: true }), () => { closePop(); apply([{ op: "table.remove", table: t.id }]); });
    // one word is looked for in every column as it is typed; "paid, over 100" is said back, and Enter shows those rows
    let qt = null;
    const S = X.said.field(input, "filter", { close: () => { clearTimeout(qt); closePop(); }, plain: (x, text) => !x || !/\s|[<>=]/.test(text) });
    input.addEventListener("input", () => { clearTimeout(qt); P.place(); if (!list.previousElementSibling?.hidden && list.previousElementSibling?.classList.contains("sx-said")) return; qt = setTimeout(() => X.mine.set(t, { query: input.value.trim() || null }), 250); });
    input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === "Enter" && P.el.querySelector(".sx-said:not([hidden])")) { S.go(); X.focusSink(); return; } if (e.key === "Enter" || e.key === "Escape") { closePop(); X.focusSink(); } });
    P.place();
    input.focus();
  }
  function headEl(t) { return head(t); }
  X.tableMenu = tableMenu;

  const filterColumn = (t, k) => openFilter(X, t, k, { si });

  // Sort by several columns.
  function customSort(t = tableAt(G.sheet(), G.sel.r, G.sel.c)) {
    const b = t ? { table: t } : sortBlock();
    const g = t ? parseRange(t.range) : b.all || b.rows || parseRange(b.range);
    // the names row: the table's, the one the sort keeps on top (under any title), or the selection's first
    const top = t ? (t.header !== false ? g.r1 : null) : b.rows ? planSort(G.model, G.sid, g, g.c1, false, { value: (r, c) => G.engine.value(G.sid, r, c), engine: G.engine }).stays.find((x) => x.why === "names")?.r ?? null : b.header ? g.r1 : null;
    const header = top != null;
    const name = (c) => (header ? G.engine.show(G.sid, top, c).text : "") || `Column ${colName(c)}`;
    const cols = []; for (let c = g.c1; c <= g.c2; c++) cols.push(c);
    const was = t ? (X.mine.seen(t).sort || []).map((s) => ({ col: colIndex(s.col), desc: !!s.desc })).filter((s) => s.col >= g.c1 && s.col <= g.c2) : [];
    let by = was.length ? was : [{ col: Math.max(g.c1, Math.min(g.c2, G.sel.c)), desc: false }], w = t ? X.mine.who(t) : "all";
    const d = document.createElement("dialog");
    d.className = "oa-dialog sx-sort";
    const still = X.still();
    d.setAttribute("aria-label", "Custom sort");
    const render = () => {
      d.innerHTML = `<h2>Custom sort</h2>${t ? X.mine.switchHtml(w) : ""}<div class="sx-sortrows">${by.map((s, i) => `<div class="sx-srow" data-i="${i}"><span class="k">${i ? "Then by" : "Sort by"}</span><select class="c">${cols.map((c) => `<option value="${c}" ${c === s.col ? "selected" : ""}>${esc(name(c))}</option>`).join("")}</select><select class="o"><option value="a" ${!s.desc ? "selected" : ""}>Smallest first</option><option value="d" ${s.desc ? "selected" : ""}>Largest first</option></select>${i ? `<button type="button" class="icon-btn" data-del="${i}" aria-label="Remove">${icon("x", 14)}</button>` : ""}</div>`).join("")}</div>
        ${by.length < cols.length ? `<button type="button" class="text-btn sx-addsort">${icon("plus", 14)}Add another column</button>` : ""}
        <div class="actions"><button type="button" class="btn" value="no">Cancel</button><button type="button" class="btn primary" value="yes">Sort</button></div>`;
    };
    const read = () => { if (t) w = X.mine.readSwitch(d); by = [...d.querySelectorAll(".sx-srow")].map((el) => ({ col: Number(el.querySelector(".c").value), desc: el.querySelector(".o").value === "d" })); };
    render();
    if (t) X.mine.bindSwitch(d);
    document.body.append(d);
    d.addEventListener("keydown", (e) => e.stopPropagation());
    d.addEventListener("click", (e) => {
      if (e.target.closest(".sx-addsort")) { read(); by.push({ col: cols.find((c) => !by.some((s) => s.col === c)), desc: false }); render(); return; }
      const del = e.target.closest("[data-del]"); if (del) { read(); by.splice(Number(del.dataset.del), 1); render(); return; }
      const bt = e.target.closest(".actions button"); if (!bt) return;
      read(); d.close();
      if (bt.value !== "yes" || !still()) return;
      if (t) X.mine.set(t, { sort: by.map((s) => ({ col: colName(s.col), desc: s.desc })) }, w);
      else if (b.rows) sortList(b, by.map((s) => ({ col: colName(s.col), desc: s.desc })));
      else sortRange(b.range, header, by.map((s) => ({ col: colName(s.col), desc: s.desc })));
    });
    d.addEventListener("close", () => { d.remove(); X.focusSink(); });
    d.showModal();
  }

  // ---------- conditional formats and named ranges

  // where a small menu for the selected cell opens
  function besideCell() {
    const b = grid.boxOf(X.clip({ r1: G.sel.r, c1: G.sel.c, r2: G.sel.r, c2: G.sel.c })), rect = grid.canvas.getBoundingClientRect();
    return { x: rect.left + b.x, y: rect.top + b.y + b.h + 4 };
  }
  function cfItems() {
    const g = X.clip(sel());
    const S = G.sheet();
    const here = (S.cf || []).filter((f) => { const x = parseRange(f.range); return x && !isCheck(f.rule) && x.r2 >= g.r1 && x.r1 <= g.r2 && x.c2 >= g.c1 && x.c1 <= g.c2; });
    const rule = (kind, label, two = false) => ({ label, onSelect: () => cfRule(kind, label, two) });
    const add = (label, r) => ({ label, onSelect: () => apply([{ op: "cf.add", range: rangeText(g), rule: r }]) });
    // the kinds Excel and Sheets have a name for, each said by a formula of its own for the first cell
    const at = addr(g.r1, g.c1), all = `$${colName(g.c1)}$${g.r1 + 1}:$${colName(g.c2)}$${g.r2 + 1}`, own = (label, test, fill = "#dcf3e4") => add(label, { kind: "formula", value: `=${test}`, at, name: label.toLowerCase(), fill });
    const number = (test) => `AND(ISNUMBER(${at}),${at}${test})`, RED = "#f8696b", YELLOW = "#ffeb84", GREEN = "#63be7b", PINK = "#fde2e1";
    return [
      { label: "Say which cells…", icon: "sparkle", onSelect: () => X.said.pop(besideCell(), "rule", openPop, closePop) },
      { label: "Colour scale", iconHtml: si("scale"), items: [
        add("White to blue", { kind: "scale" }), add("White to green", { kind: "scale", colors: ["#ffffff", GREEN] }), add("White to red", { kind: "scale", colors: ["#ffffff", RED] }),
        add("Red to green, high is good", { kind: "scale", colors: [RED, YELLOW, GREEN] }), add("Green to red, high is bad", { kind: "scale", colors: [GREEN, YELLOW, RED] }),
      ] },
      add("Bars", { kind: "bars" }),
      { label: "Icons", items: [["Arrows", "3Arrows"], ["Traffic lights", "3TrafficLights1"], ["Ticks and crosses", "3Symbols"], ["Flags", "3Flags"], ["Stars", "3Stars"], ["Five steps", "5Rating"]].map(([l, icons]) => add(l, { kind: "icons", icons })) },
      { label: "Highest, lowest, repeated", items: [
        own("Highest 10", number(`>=LARGE(${all},MIN(10,COUNT(${all})))`)), own("Lowest 10", number(`<=SMALL(${all},MIN(10,COUNT(${all})))`), PINK),
        own("Above the average", number(`>AVERAGE(${all})`)), own("Below the average", number(`<AVERAGE(${all})`), PINK),
        own("More than once", `AND(${at}<>"",COUNTIF(${all},${at})>1)`, PINK), own("Only once", `AND(${at}<>"",COUNTIF(${all},${at})=1)`),
      ] },
      rule("eq", "Is equal to…"), rule("gt", "Is greater than…"), rule("lt", "Is less than…"), rule("between", "Is between…", true), rule("contains", "Text contains…"), rule("formula", "Custom formula…"),
      ...(here.length ? ["-", ...here.map((f) => ({ label: `Remove: ${describeRule(f)}`, icon: "x", onSelect: () => apply([{ op: "cf.remove", id: f.id }]) }))] : []),
    ];
  }
  function describeRule(f) {
    const r = f.rule;
    return `${f.range} ${r.name ? r.name : r.kind === "scale" ? (r.show === "bars" ? "bars" : r.show === "icons" ? "icons" : "colour scale") : r.kind === "between" ? `between ${r.value} and ${r.value2}` : r.kind === "contains" ? `contains “${r.value}”` : r.kind === "formula" ? `where ${r.value}` : r.kind === "eq" && typeof r.value === "string" && !r.value.startsWith("=") ? `is “${r.value}”` : `${r.kind === "gt" ? ">" : r.kind === "lt" ? "<" : "="} ${r.value}`}`;
  }
  function cfRule(kind, label, two) {
    const g = X.clip(sel());
    const d = document.createElement("dialog"), still = X.still();
    d.className = "oa-dialog sx-cf";
    d.setAttribute("aria-label", label.replace("…", ""));
    let fill = ruleLook({ kind }).fill;
    // a cell to compare with, as =B3: written for the first cell, so each cell compares with its own row's
    const cell = kind === "contains" ? null : `=${colName(Math.max(0, g.c1 - 1))}${g.r1 + 1}`;
    // a formula of one's own, as in Sheets: written for the first cell; a $ before the column keeps it for the whole row
    const own = `=$${colName(g.c2)}${g.r1 + 1}="No"`;
    const said = kind === "formula" ? `Cells in ${esc(rangeText(g))} get a fill where the formula is true. Write it for ${esc(addr(g.r1, g.c1))}: ${esc(own)} colours each row whose ${esc(colName(g.c2))} says No.`
      : `Cells in ${esc(rangeText(g))} get a fill when they match.${cell ? ` To compare each with a cell of its own row, type ${esc(cell)} for ${esc(addr(g.r1, g.c1))}.` : ""}`;
    d.innerHTML = `<h2>${esc(label.replace("…", ""))}</h2><p>${said}</p>
      <div class="sx-cfrow"><input class="v1" aria-label="${kind === "formula" ? "Formula" : "Value"}" placeholder="${kind === "formula" ? esc(own) : kind === "contains" ? "Text" : kind === "eq" ? `Text, a number or ${esc(cell)}` : `Number or ${esc(cell)}`}">${two ? `<span>and</span><input class="v2" aria-label="And" placeholder="Number">` : ""}</div>
      <div class="menu-head">Fill</div><div class="cc-grid sx-cc">${PALETTE.map(([n, , bg]) => `<button type="button" class="cc${bg === fill ? " on" : ""}" data-c="${bg}" aria-label="${n}"><span style="background:${bg}"></span></button>`).join("")}</div>
      <div class="actions"><button type="button" class="btn" value="no">Cancel</button><button type="button" class="btn primary" value="yes">Add rule</button></div>`;
    document.body.append(d);
    d.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === "Enter") d.querySelector('[value="yes"]').click(); });
    d.addEventListener("click", (e) => {
      const c = e.target.closest("[data-c]"); if (c) { fill = c.dataset.c; d.querySelectorAll("[data-c]").forEach((x) => x.classList.toggle("on", x === c)); return; }
      const b = e.target.closest(".actions button"); if (!b) return;
      const v1 = d.querySelector(".v1").value, v2 = d.querySelector(".v2")?.value;
      d.close();
      if (b.value !== "yes" || v1 === "" || !still()) return;
      // equal to: a number as a number, other words as they are (Yes, No; any case)
      const num = (s) => kind === "formula" ? (s.trim().startsWith("=") ? s.trim() : `=${s.trim()}`) : (kind === "contains" || s.trim().startsWith("=") || (kind === "eq" && (s.trim() === "" || !Number.isFinite(Number(s)))) ? s.trim() : Number(s));
      apply([{ op: "cf.add", range: rangeText(g), rule: { kind, value: num(v1), ...(two ? { value2: num(v2) } : {}), fill } }]);
    });
    d.addEventListener("close", () => { d.remove(); X.focusSink(); });
    d.showModal();
    d.querySelector(".v1").focus();
  }
  // A function of your own: a name for a formula.
  async function nameFormula(name = null, ref = "=LAMBDA(x, x*1.21)") {
    const n = name || await promptDialog({ title: "Name a formula", label: "A name for it, used in formulas: =WithTax(A2)", placeholder: "WithTax", confirm: "Next" });
    if (!n) return;
    const f = await promptDialog({ title: n, label: "The formula. With LAMBDA it takes values of its own", value: ref, confirm: "Save" });
    if (f) apply([{ op: "name.set", name: n.trim().replace(/\s+/g, "_"), ref: f.trim().startsWith("=") ? f.trim() : "=" + f.trim() }]);
  }
  function nameItems() {
    const names = Object.entries(G.model.book.names);
    return [
      { label: "Name this range…", onSelect: async () => {
        const g = X.clip(sel()), still = X.still();
        const n = await promptDialog({ title: "Name a range", label: `A name for ${rangeText(g)}, used in formulas: =SUM(Name)`, placeholder: "Sales", confirm: "Name it" });
        if (n && still()) apply([{ op: "name.set", name: n.replace(/\s+/g, "_"), ref: `${sheetRef(X.sheetName())}!${rangeText(g)}` }]);
      } },
      { label: "Name a formula…", onSelect: () => nameFormula() },
      ...(names.length ? ["-", ...names.map(([n, ref]) => ({ label: n, hint: ref, items: [
        ...(ref.startsWith("=") ? [{ label: "Change…", onSelect: () => nameFormula(n, ref) }] : [{ label: "Go to", onSelect: () => X.goTo(n) }]),
        { label: "Remove", icon: "trash", onSelect: () => apply([{ op: "name.remove", name: n }]) },
      ] }))] : []),
    ];
  }
  function nameMenu(anchor) {
    const tables = G.model.book.sheets.flatMap((s) => (G.model.sheets[s.id]?.tables || []).map((t) => ({ t, s })));
    openMenu(anchor, [
      ...(Object.keys(G.model.book.names).length ? [{ head: "Named ranges" }, ...Object.entries(G.model.book.names).map(([n, ref]) => ({ label: n, hint: ref, onSelect: () => (ref.startsWith("=") ? nameFormula(n, ref) : X.goTo(n)) }))] : []),
      ...(tables.length ? [{ head: "Tables" }, ...tables.map(({ t, s }) => ({ label: t.name || `Table ${t.range}`, hint: s.name, onSelect: () => X.goTo(`${sheetRef(s.name)}!${t.range}`) }))] : []),
      ...(Object.keys(G.model.book.names).length || tables.length ? ["-"] : []),
      { label: "Name this range…", onSelect: () => nameItems()[0].onSelect() },
    ]);
  }

  // ---------- charts: the chart button on a range

  // From one cell, the whole table it is in, as the dashboard and sort read it (viewer/sheet-table.js): from its names row,
  // past an empty row and a subtotal to the rows of the same kind under them. A table someone made stays as it is; one
  // the sheet made by itself while they typed doesn't stop it.
  function chartRange() {
    const g = sel();
    if (g.r1 !== g.r2 || g.c1 !== g.c2) return X.clip(g);
    const t = tableAt(G.sheet(), g.r1, g.c1);
    if (t && !t.auto && (t.own || t.name || (t.filters && Object.keys(t.filters).length) || t.sort)) return parseRange(t.range);
    return tableFrom(G.engine, G.sid, G.sheet(), g.r1, g.c1) || (t ? parseRange(t.range) : regionAround(G.sheet(), g.r1, g.c1));
  }
  function chartMenu(anchor) {
    const P = openPop(anchor, { cls: "sx-chartmenu", above: true, width: 260 });
    P.el.innerHTML = `<input type="text" class="sx-search" placeholder="Say it: amount by month" aria-label="Say which chart"><div class="sx-list"></div>`;
    const list = P.el.querySelector(".sx-list");
    const add = (el, fn) => { if (fn) el.addEventListener("click", fn); list.append(el); return el; };
    list.append(head("Suggested"));
    add(row({ label: "Column chart", iconHtml: si("chart") }), () => { closePop(); addChart("bar"); });
    add(row({ label: "Line chart", iconHtml: svg('<path d="M4 18l5-6 4 3 7-9"/>') }), () => { closePop(); addChart("line"); });
    add(row({ label: "Stacked column chart", iconHtml: svg('<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="6"/><rect x="10.5" y="6" width="3" height="11"/><rect x="15.5" y="9" width="3" height="8"/><path d="M5.5 14h3M10.5 11h3M15.5 13h3"/>') }), () => { closePop(); addChart("stacked"); });
    const more = add(row({ label: "More types", icon: "more", sub: true }));
    const moreItems = [["column", "Bar"], ["area", "Area"], ["pie", "Pie"], ["donut", "Donut"], ["combo", "Columns and a line"], ["waterfall", "Waterfall"], ["histogram", "Histogram"], ["radar", "Radar"], ["scatter", "Scatter"]].map(([t, l]) => ({ label: `${l} chart`, onSelect: () => addChart(t) }));
    more.addEventListener("pointerenter", () => subBeside(more, moreItems));
    more.addEventListener("click", () => subBeside(more, moreItems));
    add(row({ label: "Quick chart", icon: "sparkle" }), () => { closePop(); addChart(null); });
    const input = P.el.querySelector("input"), S = X.said.field(input, "chart", { close: closePop });
    input.addEventListener("input", () => P.place());
    input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === "Enter") S.go(); if (e.key === "Escape") { closePop(); X.focusSink(); } });
    P.place();
  }
  function addChart(type) {
    const g = chartRange();
    if (!g || (g.r1 === g.r2 && g.c1 === g.c2 && G.engine.value(G.sid, g.r1, g.c1) == null)) { toast("Select the numbers to chart first"); return; }
    const s0 = sel();
    X.side.addChart(type, g, { whole: s0.r1 === s0.r2 && s0.c1 === s0.c2 });      // whole: the table around a cell, not columns someone picked
  }
  function quickChart() { addChart(null); }

  // ---------- tabs, the sheet list, the title menu, the top bar's +

  function tabMenu(anchor, sid) {
    const s = G.model.book.sheets.find((x) => x.id === sid);
    const shown = G.model.book.sheets.filter((x) => !x.hidden).length;
    openMenu(anchor, [
      { label: "Rename tab", icon: "rename", disabled: G.readOnly, onSelect: () => X.renameTab(sid) },
      { label: "Duplicate tab", icon: "copy", disabled: G.readOnly, onSelect: () => { const id = X.nextSheetId(); if (apply([{ op: "sheet.duplicate", sheet: sid, id }])) X.switchSheet(id); } },
      { label: "Copy link to tab", icon: "link", hint: K("⌥⌘L"), onSelect: () => navigator.clipboard?.writeText(`${location.origin}/a/${encodeURIComponent(X.A.id)}#sheet=${encodeURIComponent(sid)}`).then(() => toast("Link to the tab copied")) },
      "-",
      { label: "Tab colour", iconHtml: si("fill"), disabled: G.readOnly, items: [{ label: "None", checked: !s.color, onSelect: () => apply([{ op: "sheet.color", sheet: sid, color: null }]) },
        ...TAB_COLOURS.map(([label, color]) => ({ label, iconHtml: `<svg viewBox="0 0 24 24" width="16" height="16"><circle cx="12" cy="12" r="7" fill="${color}"/></svg>`, checked: s.color === color, onSelect: () => apply([{ op: "sheet.color", sheet: sid, color }]) }))] },
      { label: s.protected ? "Unprotect tab" : "Protect tab", icon: s.protected ? "unlock" : "lock", disabled: G.readOnly, onSelect: () => apply([{ op: "sheet.protect", sheet: sid, on: !s.protected }]) },
      { label: "Hide tab", icon: "eyeOff", disabled: shown < 2 || G.readOnly, onSelect: () => apply([{ op: "sheet.hide", sheet: sid, hidden: true }]) },
      { label: "Delete tab", icon: "trash", danger: true, disabled: G.model.book.sheets.length < 2 || G.readOnly, onSelect: async () => { if (await confirmDialog({ title: `Delete “${s.name}”?`, body: "Formulas that use it show #REF!. You can undo this.", confirm: "Delete", danger: true })) apply([{ op: "sheet.delete", sheet: sid }]); } },
    ]);
  }
  function sheetList(anchor) {
    openMenu(anchor, G.model.book.sheets.map((s) => ({
      label: s.name, checked: s.id === G.sid, hint: s.hidden ? "Hidden" : "",
      onSelect: () => { if (s.hidden) { if (apply([{ op: "sheet.hide", sheet: s.id, hidden: false }])) X.switchSheet(s.id); } else X.switchSheet(s.id); },
    })));
  }
  function newMenu(anchor) {
    openNewMenu(anchor);
  }
  let showFormulas = false;
  function toggleFormulas() { showFormulas = !showFormulas; G.showFormulas = showFormulas; grid.schedule(); }
  // The tour of this sheet from the chat (sheet-tour.js); before there is one, a sheet of some size has the words to ask for it.
  function tourItem() {
    const was = X.tour.last(), chat = X.ctx.chat?.();
    if (was) return [{ label: "Tour of this sheet", icon: "play", onSelect: () => X.tour.start(was) }];
    if (!chat || G.readOnly || !(G.model.book.sheets.filter((s) => !s.hidden).length > 1 || G.engine.bounds(G.sid).rows > 60)) return [];
    return [{ label: "Ask for a tour", icon: "play", onSelect: () => chat.open("Walk me through this sheet.") }];
  }
  function titleMenu(anchor, H) {
    const A = X.A;
    openMenu(anchor, [
      { head: `Edited ${relTime(A.updatedAt) === "now" ? "just now" : relTime(A.updatedAt)}` },
      { label: "Version history", iconHtml: si("history"), onSelect: () => X.side.openHistory() },
      ...(H.agentChanges ? [{ label: "What agents changed", icon: "sparkle", onSelect: () => H.agentChanges() }] : []),
      ...tourItem(),
      "-",
      { label: "Export", icon: "download", onSelect: () => X.side.openExport() },
      // Print where somebody looks for it in a spreadsheet's File menu (and ⌘P), as the Share menu has it
      X.side.exportItems().at(-1),
      "-",
      { label: "Edit", icon: "undo", items: [
        { label: "Undo", hint: K("⌘Z"), onSelect: () => X.undo() },
        { label: "Redo", hint: K("⇧⌘Z"), onSelect: () => X.redo() },
        { label: "Find and replace", hint: K("⌘F"), onSelect: () => H.find?.() },
      ] },
      { label: "View", icon: "zoomIn", items: [
        { label: "Show formulas", checked: showFormulas, hint: K("⌃`"), onSelect: toggleFormulas },
        { label: "Freeze", iconHtml: si("freeze"), items: freezeItems() },
        ...(H.fullItem ? [H.fullItem] : []),
      ] },
      "-",
      { label: A.pinned ? "Unpin" : "Pin", icon: A.pinned ? "unpin" : "pin", onSelect: () => H.togglePin() },
      { label: "Rename", icon: "edit", onSelect: () => document.querySelector("#title-btn")?.click() }, ...(A.iconItem?.() || []),
      { label: "Duplicate", icon: "copy", onSelect: () => H.duplicate() },
      // at any time, not only while the sheet is empty: a CSV comes in as a new tab, an Excel file adds its tabs
      { label: "Import Excel or CSV…", iconHtml: si("excel"), disabled: G.readOnly, onSelect: () => X.side.importFile("any") },
      ...(H.turnItems?.({ before: async () => { if (G.editing && !X.commitEdit()) return false; return X.settled(); } }) || []),
      { label: "Details", icon: "layers", items: detailsItems(A, { toolbar: true, extra: [
        // Copy link and Open chat sit here, as in a doc's, a dashboard's and a design system's ···
        { label: "Copy link", icon: "link", onSelect: () => navigator.clipboard?.writeText(`${location.origin}/a/${encodeURIComponent(A.id)}`).then(() => toast("Link copied")) },
        { label: "Open chat", icon: "chat", onSelect: () => X.ctx.chat()?.open("") },
        { label: "Refresh", icon: "refresh", onSelect: () => H.refresh() },
      ] }) },
      "-",
      { label: "Delete", icon: "trash", danger: true, onSelect: () => H.remove() },
    ]);
  }

  function place() { if (pop?.el && pop.anchor === null && pop.follow) pop.place(); }

  updateDock();
  return {
    updateDock, showStrip, place, toggleStyle, atMenu, pickOption, datePicker, headerMenu, cellMenu, tabMenu, sheetList, nameMenu, newMenu, titleMenu, splitColumn,
    tableMenu, tableMenuAt, filterColumn, closePop, editOptions, insertLines, deleteLines, toggleFormulas, setFormat: (fmt) => fmtRanges({ fmt }),
  };
}
