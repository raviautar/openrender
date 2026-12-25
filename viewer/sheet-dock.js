// OpenRender sheet page: the bottom toolbar, which changes with what is selected, and the strip on an empty sheet. It is
// drawn with the grid; what its buttons open is viewer/sheet-menus.js dockAct, which comes after the first look.
//
//   createDock(X) -> {update(), strip(on), el}      X: the page's controller (viewer/sheet.js)

import { icon, esc } from "./ui.js";
import { K } from "./keys.js";

export const svg = (p, size = 16) => `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
// the toolbar's own icons (ui.js has the shared ones, sheet-menus.js those of the menus)
export const DOCK_ICONS = {
  textColor: '<path d="M7 17 12 5l5 12M8.8 13h6.4"/><path d="M5 20.5h14" stroke-width="2.6"/>',
  fill: '<path d="m6 11 6.5-6.5 6 6-6.5 6.5z"/><path d="M6 11h12.5"/><path d="M19.5 15.5s1.5 1.8 1.5 2.8a1.5 1.5 0 0 1-3 0c0-1 1.5-2.8 1.5-2.8z"/>',
  borders: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 12h16M12 4v16" stroke-dasharray="2 2"/>',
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
  csv: '<path d="M6.5 3.5h7l4.5 4.5v11.5a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z"/><path d="M8.5 12h7M8.5 15.5h7M12 10v8"/>',
  excel: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="m8.5 8.5 7 7M15.5 8.5l-7 7"/>',
};
const si = (n, size = 16) => svg(DOCK_ICONS[n], size);

export function createDock(X) {
  const { G } = X;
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
  strip.addEventListener("click", (e) => { const b = e.target.closest("[data-s]"); if (b) X.side.importFile(b.dataset.s); });

  const B = (a, ic, tip, { caret = false, wide = false, text = null, pressed = null } = {}) =>
    `<button type="button" class="icon-btn${caret || text ? " wide" : ""}" data-a="${a}" aria-label="${esc(tip)}" data-tip="${esc(tip)}" data-tip-pos="top"${pressed != null ? ` aria-pressed="${pressed}"` : ""}>${text != null ? `<span class="tx">${esc(text)}</span>` : (DOCK_ICONS[ic] ? si(ic) : icon(ic, 16))}${caret ? icon("down", 11) : ""}</button>`;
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
  function update() {
    if (G.viewing || X.A.readOnly) { dock.hidden = true; return; }
    dock.hidden = false;
    const g = X.selRange();
    const many = G.sel.ranges.length > 1 || g.r1 !== g.r2 || g.c1 !== g.c2;
    const v = G.engine.value(G.sid, G.sel.r, G.sel.c);
    const kind = typeof v === "number" && !X.cell(G.sel.r, G.sel.c)?.type || many && mostlyNumbers(g) ? "number" : many ? "range" : "cell";
    const st = X.acts.style();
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
  // What needs no menu is done at once; the rest waits for the menus where they aren't in yet.
  const AT_ONCE = {
    b: () => X.acts.toggleStyle("b"), i: () => X.acts.toggleStyle("i"), decLess: () => X.acts.decimals(-1), decMore: () => X.acts.decimals(1),
    dollar: () => X.acts.format({ fmt: /[$]/.test(X.cell(G.sel.r, G.sel.c)?.fmt || "") ? null : "$#,##0.00" }), percent: () => X.acts.format({ fmt: /%/.test(X.cell(G.sel.r, G.sel.c)?.fmt || "") ? null : "0%" }),
    ask: () => X.askAgent(),
  };
  dock.addEventListener("click", (e) => {
    const b = e.target.closest("[data-a]"), a = b?.dataset.a;
    if (!b) return;
    if (G.editing) X.commitEdit();
    if (AT_ONCE[a]) AT_ONCE[a](); else X.menus.dockAct(a, b);
  });
  addEventListener("resize", () => update());
  // a side panel or the chat opening or closing changes the room the bar has (sheet.css: 360px beside it)
  new MutationObserver(() => update()).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  return { update, strip(on) { strip.hidden = !on; }, el: dock };
}
