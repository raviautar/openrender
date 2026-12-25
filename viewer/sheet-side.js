// OpenRender sheet page: what sits beside and over the grid. Charts (SVG, moved and resized by hand, following
// their cells), the table's button, comments on cells (a mark in the cell's corner, the thread beside the cell, the
// Comments panel), version history and a cell's own history, and import and export.

import { FILES, keepAside } from "./file-parts.js";
import { icon, esc, openMenu, toast, confirmDialog, shownBottom, touchOnly, whenUsed } from "./ui.js";
import { fitsHere, tooBig, isSheetFile } from "./import-kinds.js";
import { askName, nameLine, nameNow, noVersions } from "./version-name.js";
import { K } from "./keys.js";
import { parseRange, parseAddr, addr, rangeText } from "./sheet-formula.js";
import { chartData, chartSvg, autoTitle, rangeNow, titleOf, wholeOf, CHART_LABELS } from "./sheet-chart.js";
import { chartParts, partsText } from "./sheet-chart-range.js";
import { spilled } from "./sheet-spills.js";
import { avatarColor, face, shown, shortTime, statusOf } from "./threads.js";
import { followAnchor } from "./sheet-anchor.js";
import { CHART_TYPES, replacements, shiftRangeText, quietTable } from "./sheet-ops.js";
import { sameName } from "./sheet-table.js";
import { serverInfo } from "./server-info.js";
import { createEngine } from "./sheet-engine.js";
import { asViewed } from "./sheet-order.js";
import { editText, dateKind } from "./sheet-format.js";
import { toDelimited, csvDay } from "./sheet-io.js";
import { draftStore, leftOver } from "./comment-drafts.js";
import { createTidyLine } from "./sheet-tidy-line.js";
import { leadScore } from "./sheet-lead.js";
import { chartZoom, HW, HH } from "./sheet-grid.js";
import { cellDiff, spans } from "./sheet-diff.js";
import { followOps, othersSince } from "./sheet-follow.js";

// How much of a floating thing (a chart) at x, y, anchored at row r and column c, hides under the headers and the frozen
// rows and columns as the sheet scrolls: {top, left} in pixels to cut off. One anchored in the frozen part stays whole.
export function paneClip(L, r, c, x, y) {
  const top = HH + (r >= (L?.fr || 0) ? L?.frH || 0 : 0), left = HW + (c >= (L?.fc || 0) ? L?.fcW || 0 : 0);
  return { top: Math.max(0, Math.round(top - y)), left: Math.max(0, Math.round(left - x)) };
}

const enc = encodeURIComponent;
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

const files = () => whenUsed(FILES());

export function createSide(X) {
  const { G, grid, apply, ctx } = X;
  const threads = ctx.threads;

  // ---------- charts

  const layer = document.createElement("div");
  layer.className = "sx-charts";
  grid.over.append(layer);
  const els = new Map();       // chart id -> {el, key}
  let chartSel = null;
  let dirty = true;

  function chartsOf() { return G.sheet()?.charts || []; }
  function themeColors() { const S = G.system; return { ink: css("--ink"), muted: css("--muted"), line: css("--line"), bg: css("--surface"), ...(S?.charts ? { colours: S.charts } : {}), ...(S?.look?.font ? { font: S.font } : {}) }; }
  function renderCharts() {
    const list = chartsOf();
    const keep = new Set(list.map((c) => c.id));
    for (const [id, o] of els) if (!keep.has(id)) { o.el.remove(); els.delete(id); }
    const th = themeColors();
    const hidden = X.hiddenForAll();
    for (const ch of list) {
      let o = els.get(ch.id);
      if (!o) {
        const el = document.createElement("div");
        el.className = "sx-chart";
        el.dataset.id = ch.id;
        el.innerHTML = `<div class="sx-chart-svg"></div><div class="sx-chart-note"></div><div class="sx-chart-tools"><button type="button" class="icon-btn" data-c="settings" aria-label="Chart settings" data-tip="Settings">${icon("sliders", 15)}</button><button type="button" class="icon-btn" data-c="ask" aria-label="Ask agent" data-tip="Ask agent">${icon("sparkle", 15)}</button><button type="button" class="icon-btn" data-c="delete" aria-label="Delete chart" data-tip="Delete chart">${icon("trash", 15)}</button></div>`
          + ["nw", "ne", "sw", "se"].map((h) => `<span class="sx-h ${h}" data-h="${h}"></span>`).join("");
        layer.append(el);
        o = { el, key: "" };
        els.set(ch.id, o);
        bindChart(el);
      }
      const d = chartData(G.engine, G.sid, ch, hidden, G.sheet(), G.model.sheets);
      const note = X.whose.chart(ch, d) || leftOut(d), key = JSON.stringify([ch, d.labels, d.series, th, note]);
      if (key !== o.key || dirty) {
        o.el.querySelector(".sx-chart-svg").innerHTML = chartSvg(ch, d, { w: ch.w, h: ch.h - (note ? 24 : 0), ...th });
        o.el.querySelector(".sx-chart-note").innerHTML = X.whose.noteHtml(note);
        o.el.classList.toggle("noted", !!note);
        o.key = key;
      }
      o.el.classList.toggle("on", chartSel === ch.id);
    }
    dirty = false;
    placeCharts();
  }
  // A chart that stops short of the pivot table under it, one made before charts went along with it: said, and mended in one press.
  const leftOut = (d) => d.left && { words: `${d.left.n === 1 ? "1 row" : `${d.left.n.toLocaleString("en-US")} rows`} of the ${d.left.of} ${d.left.n === 1 ? "isn't" : "aren't"} in it`, act: !G.readOnly && !G.viewing && "Take in", do: "whole" };
  // (over all of a pivot table: it goes along with it; over a part, as picked, it doesn't)
  const over = (range) => ({ range, whole: wholeOf(G.engine, G.sid, range) });
  function placeCharts() {
    for (const ch of chartsOf()) {
      const o = els.get(ch.id);
      if (!o) continue;
      const p = parseAddr(ch.at) || { r: 0, c: 0 };
      const b = grid.placeBox({ r1: p.r, c1: p.c, r2: p.r, c2: p.c });        // a chart stays put when someone sorts for themselves
      // zoomed (two fingers): drawn as big as the cells around it, its own size and offset in the sheet's pixels
      const z = grid.zoom(), x = b.x + (ch.dx || 0) * z, y = b.y + (ch.dy || 0) * z, cut = paneClip(grid.L, p.r, p.c, x / z, y / z);
      o.el.style.transform = `translate(${x}px, ${y}px)` + (z !== 1 ? ` scale(${z})` : "");
      o.el.style.clipPath = cut.top || cut.left ? `inset(${cut.top}px 0 0 ${cut.left}px)` : "";
      o.el.style.width = ch.w + "px";
      o.el.style.height = ch.h + "px";
    }
    chartChip();
  }
  // A tab whose charts are all out of view (beside a wide table, past a phone's edge): a small chip at the bottom right
  // says so, and takes you to the first one, whole.
  let chip = null, chipAt = 0;
  function chartChip() {
    const list = chartsOf(), view = grid.viewSize(), z = grid.zoom();
    const seen = list.some((ch) => { const p = parseAddr(ch.at) || { r: 0, c: 0 }, b = grid.placeBox({ r1: p.r, c1: p.c, r2: p.r, c2: p.c }), x = b.x + (ch.dx || 0) * z, y = b.y + (ch.dy || 0) * z; return x + ch.w * z * 0.25 > HW && x < view.w - 24 && y + ch.h * z * 0.25 > HH && y < view.h - 24; });
    const want = list.length && !seen && view.w > 0;
    if (!want) { if (chip) chip.hidden = true; return; }
    if (!chip) {
      chip = document.createElement("button");
      chip.type = "button"; chip.className = "sx-chartchip";
      chip.addEventListener("pointerdown", (e) => e.stopPropagation());
      chip.addEventListener("click", (e) => { e.stopPropagation(); const ch = chartsOf()[chipAt % chartsOf().length]; chipAt++; if (ch) { selectChart(ch.id); bringChart(ch.id); } });
      grid.over.append(chip);
    }
    const n = list.length;
    chip.innerHTML = `${icon("chart", 14)}<span>${n === 1 ? "1 chart" : `${n} charts`}</span>`;
    chip.setAttribute("aria-label", n === 1 ? `Go to the chart “${list[0].title || "Chart"}”` : `Go to the ${n} charts on this tab`);
    chip.hidden = false;
  }
  // where a chart's top left falls: a cell and the offset in it
  function anchorAt(x, y) {
    const rect = grid.canvas.getBoundingClientRect();
    const h = grid.hit(rect.left + Math.max(47, x), rect.top + Math.max(25, y));
    const r = Math.max(0, h.place ?? h.r ?? 0), c = Math.max(0, h.c ?? 0);
    const b = grid.placeBox({ r1: r, c1: c, r2: r, c2: c });
    const z = grid.zoom();
    return { at: addr(r, c), dx: Math.round((x - b.x) / z), dy: Math.round((y - b.y) / z) };
  }
  function scrollOrPick(e, id) {
    let x = e.clientX, y = e.clientY, moved = false;
    const sx = x, sy = y, sc = grid.scroller;
    const mv = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 8) return;
      moved = true;
      sc.scrollLeft -= ev.clientX - x; sc.scrollTop -= ev.clientY - y;
      x = ev.clientX; y = ev.clientY;
    };
    const end = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener("pointermove", mv); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
      if (!moved && ev.type === "pointerup") { selectChart(id); bringChart(id); }
    };
    addEventListener("pointermove", mv);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
  }
  // A chart tapped on a phone comes whole into view to be read: the sheet zooms out only as far as it must (a chart is
  // wider than a phone), then scrolls it clear of the headers and the screen's edge.
  function bringChart(id) {
    const ch = chartsOf().find((c) => c.id === id), p = ch && parseAddr(ch.at), L = grid.L;
    if (!p || !L) return;
    const view = grid.viewSize(), left = HW + (p.c >= L.fc ? L.fcW || 0 : 0), top = HH + (p.r >= L.fr ? L.frH || 0 : 0);
    const want = chartZoom(view, left, top, ch.w, ch.h);
    if (grid.zoom() > want) grid.zoomTo(want, 0, 0);
    const z = grid.zoom(), b = grid.placeBox({ r1: p.r, c1: p.c, r2: p.r, c2: p.c }), sc = grid.scroller;
    const x = b.x + (ch.dx || 0) * z, y = b.y + (ch.dy || 0) * z, w = ch.w * z, h = ch.h * z;
    if (p.c >= L.fc) {
      if (x < left * z + 4) sc.scrollLeft -= left * z + 4 - x;
      else if (x + w > view.w - 4) sc.scrollLeft += Math.min(x + w - view.w + 4, x - left * z - 4);
    }
    if (p.r >= L.fr) {
      if (y < top * z + 4) sc.scrollTop -= top * z + 4 - y;
      else if (y + h > view.h - 4) sc.scrollTop += Math.min(y + h - view.h + 4, y - top * z - 4);
    }
    grid.draw();
    placeCharts();
  }
  // Where a chart is on the screen, or null when it isn't on this tab.
  const chartBox = (id) => { const ch = chartsOf().find((c) => c.id === id), p = ch && parseAddr(ch.at), z = grid.zoom(); if (!p) return null; const b = grid.placeBox({ r1: p.r, c1: p.c, r2: p.r, c2: p.c }); return { x: b.x + (ch.dx || 0) * z, y: b.y + (ch.dy || 0) * z, w: ch.w * z, h: ch.h * z }; };
  function bindChart(el) {
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const id = el.dataset.id;
      const ch = chartsOf().find((c) => c.id === id);
      if (!ch) return;
      if (e.target.closest(".sx-chart-tools, .sx-chart-note button")) return;
      e.preventDefault(); e.stopPropagation();
      if (G.editing) X.commitEdit();
      // A finger on a chart that isn't selected scrolls the sheet under it, or, lifted where it came down, selects the
      // chart; a selected one is moved. A swipe down a sheet would drag its charts about otherwise.
      if (e.pointerType === "touch" && chartSel !== id) { scrollOrPick(e, id); return; }
      selectChart(id);
      if (G.readOnly) return;
      const hnd = e.target.closest("[data-h]")?.dataset.h;
      const p = parseAddr(ch.at) || { r: 0, c: 0 };
      const b0 = grid.placeBox({ r1: p.r, c1: p.c, r2: p.r, c2: p.c });
      const z = grid.zoom(), x0 = b0.x + (ch.dx || 0) * z, y0 = b0.y + (ch.dy || 0) * z;
      const sx = e.clientX, sy = e.clientY;
      let box = { x: x0, y: y0, w: ch.w, h: ch.h }, moved = false;
      const mv = (ev) => {
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (!moved && Math.hypot(dx, dy) < 3) return;
        moved = true;
        if (!hnd) box = { ...box, x: x0 + dx, y: y0 + dy };
        else {
          let { x, y, w, h } = { x: x0, y: y0, w: ch.w, h: ch.h };
          if (hnd.includes("e")) w = ch.w + dx / z; if (hnd.includes("s")) h = ch.h + dy / z;
          if (hnd.includes("w")) { w = ch.w - dx / z; x = x0 + dx; } if (hnd.includes("n")) { h = ch.h - dy / z; y = y0 + dy; }
          w = Math.max(160, w); h = Math.max(120, h);
          box = { x, y, w, h };
        }
        el.style.transform = `translate(${box.x}px, ${box.y}px)` + (z !== 1 ? ` scale(${z})` : "");
        el.style.width = box.w + "px"; el.style.height = box.h + "px";
      };
      const up = () => {
        removeEventListener("pointermove", mv); removeEventListener("pointerup", up);
        if (!moved) return;
        const a = anchorAt(box.x, box.y);
        apply([{ op: "chart.update", chart: id, ...a, ...(hnd ? { w: Math.round(box.w), h: Math.round(box.h) } : {}) }]);
      };
      addEventListener("pointermove", mv);
      addEventListener("pointerup", up);
    });
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-c]");
      if (!b) return;
      const id = el.dataset.id;
      if (b.dataset.c === "everyone") X.mine.showAll();
      if (b.dataset.c === "whole") {
        const d = chartData(G.engine, G.sid, chartsOf().find((c) => c.id === id), null, G.sheet(), G.model.sheets);
        if (d.left && apply([{ op: "chart.update", chart: id, ...over(d.left.range) }])) X.undoToast(`The chart has the whole ${d.left.of} now, and its new rows later`);
      }
      if (b.dataset.c === "delete") removeChart(id);
      if (b.dataset.c === "ask") askChart(id);
      if (b.dataset.c === "settings") chartSettings(id);
    });
    el.addEventListener("contextmenu", (e) => {
      e.preventDefault(); e.stopPropagation();
      const id = el.dataset.id;
      selectChart(id);
      openMenu(null, [
        { label: "Go to cells", icon: "table", onSelect: () => { const ch = chartsOf().find((c) => c.id === id); const at = chartParts(ch?.range); if (at) X.goTo(partsText(at.slice(0, 1))); } },
        { label: "Ask agent", icon: "sparkle", onSelect: () => askChart(id) },
        { label: "Copy", icon: "copy", hint: K("⌘C"), onSelect: () => copyChart(id) },
        // a picture of it to send somebody (a sheet's own downloads are its cells)
        { label: "Download picture", icon: "download", onSelect: () => { const o = els.get(id); if (o) saveChart(o, chartsOf().find((c) => c.id === id)); } },
        { label: "Settings", icon: "sliders", onSelect: () => chartSettings(id) },
        "-",
        { label: "Delete chart", icon: "trash", danger: true, onSelect: () => removeChart(id) },
      ], { x: e.clientX, y: e.clientY });
    });
    el.addEventListener("dblclick", (e) => { e.stopPropagation(); chartSettings(el.dataset.id); });
  }
  function selectChart(id) {
    chartSel = id;
    for (const [cid, o] of els) o.el.classList.toggle("on", cid === id);
    X.focusSink();
  }
  function removeChart(id) { if (apply([{ op: "chart.remove", chart: id }])) { chartSel = null; X.undoToast("Chart deleted"); } }
  function askChart(id) { const ch = chartsOf().find((c) => c.id === id); if (ch) ctx.chat()?.open(`About the ${CHART_LABELS[ch.type].toLowerCase()} chart${ch.title ? ` “${ch.title}”` : ""} (${ch.id}) of ${ch.range} on the sheet “${X.sheetName()}”: `); }
  // the chart as a PNG, twice its size, on the sheet's own background
  async function chartPng(o) {
    const svgText = o.el.querySelector("svg").outerHTML, img = new Image();
    const url = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml" }));
    try {
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const cv = document.createElement("canvas");
      cv.width = img.width * 2; cv.height = img.height * 2;
      const c2 = cv.getContext("2d");
      c2.fillStyle = css("--surface") || "#fff"; c2.fillRect(0, 0, cv.width, cv.height);
      c2.scale(2, 2); c2.drawImage(img, 0, 0);
      return await new Promise((res) => cv.toBlob(res, "image/png"));
    } finally { URL.revokeObjectURL(url); }
  }
  function saveChart(o, ch) {
    chartPng(o).then((png) => {
      const a = document.createElement("a"), name = `${String(ch?.title || "Chart").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 100)}.png`;
      a.href = URL.createObjectURL(png); a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast(`Downloaded ${name}`);
    }, () => toast("Couldn't make the picture of the chart", { error: true }));
  }
  async function copyChart(id) {
    const o = els.get(id), ch = chartsOf().find((c) => c.id === id);
    if (!o) return;
    // the browser keeps the clipboard shut on an address that isn't https or this computer's own: said, with the way out
    if (!navigator.clipboard || !window.isSecureContext) {
      toast("Copy needs a secure address (https, or localhost on this computer): the browser keeps the clipboard shut on this one. Download the chart as a picture instead, or open this sheet on its https address.", { ms: 15000, action: { label: "Download picture", onClick: () => saveChart(o, ch) } });
      return;
    }
    const svgText = o.el.querySelector("svg").outerHTML;
    try {
      const png = await chartPng(o);
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      toast("Chart copied as a picture");
    } catch {
      navigator.clipboard.writeText(svgText).then(() => toast("Chart copied as SVG"), () => toast("Couldn't copy the chart: the browser said no. Download it as a picture instead.", { error: true, ms: 12000, action: { label: "Download picture", onClick: () => saveChart(o, ch) } }));
    }
  }
  function addChart(type, g, { whole = false, of = null, at = null } = {}) {
    let d = chartData(G.engine, G.sid, rangeText(g), null, G.sheet());
    // Rows of a table picked without its header: the header comes along, for the series' names.
    if (!d.head) {
      const t = (G.sheet().tables || []).find((x) => { const tg = parseRange(x.range); return tg && x.header !== false && tg.r1 === g.r1 - 1 && g.c1 >= tg.c1 && g.c2 <= tg.c2; });
      if (t) { g = { ...g, r1: g.r1 - 1 }; d = chartData(G.engine, G.sid, rangeText(g), null, G.sheet()); }
    }
    let range = of, group;
    if (of) d = chartData(G.engine, G.sid, of, null, G.sheet());
    else ({ range, group, d } = chartPick(g, d, { lead: whole }));
    if (!type) {
      // a quick pick: dates or many points read as a line, a few parts of a whole as a pie, else bars
      const n = d.labels.length;
      const dated = d.labelCol && /\d{4}|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b|\/|-/i.test(d.labels.join(" "));
      type = dated || n > 12 ? "line" : d.series.length === 1 && n <= 6 && d.series[0].values.every((v) => v == null || v >= 0) ? "pie" : "bar";
    }
    putChart(type, range, group, null, d, at);
  }
  // at: the cell its corner goes on; left out, beside its list, clear of everything.
  function putChart(type, range, group, top = null, d = chartData(G.engine, G.sid, { type, range, group, top }, null, G.sheet()), at = null) {
    const title = autoTitle(d);
    const out = apply([{ op: "chart.add", type, ...over(range), title, auto: true, ...(group ? { group } : {}), ...(top ? { top } : {}), ...(at ? { at } : {}) }]);
    if (!out) return;
    chartSel = out.results[0]?.id || null;
    renderCharts();
    const ch = chartsOf().find((c) => c.id === chartSel);
    // (on a phone whole into view, as a tap on it does: under a long table only its top edge came up, behind the tools)
    if (ch && grid.viewSize().w < 640) bringChart(ch.id);
    else if (ch) { const p = parseAddr(ch.at); X.reveal(p.r, Math.min(p.c + 4, 16383)); }
    X.undoToast("Chart added");
  }
  // A chart as a person would draw it: of a whole table (lead), the money they lead with, not every number column on one
  // axis (quantity, price a piece and amount); and, also of columns someone picked, thousands of rows as their sums, by the label when few labels come back
  // again and again (a region), by month when the labels are days over more than two months.
  const TIME_NAME = /^(?:(?:19|20)\d\d(?:[-\/. ]?(?:[wq]|kw)?\d{1,2})?|\d{1,2}[-\/. ](?:19|20)\d\d|(?:w|wk|weeks?|kw|woche|semaine|days?|dag|tag|jour|q|quarter|kwartaal|quartal|months?|maand|monat|mois|years?|jaar|jahr|fy)[ .-]?\d{1,3}(?:[-\/. ]*(?:19|20)\d\d)?|(?:jan|feb|mar|mrt|mär|apr|ma[iy]|mei|jun|jul|aug|sep|o[ck]t|nov|de[cz]|fév|avr|juin|juil|aoû|déc)\p{L}*[-. ]*'?(?:19|20)?\d\d)$/iu;
  const dated = (g, c) => { const days = []; for (let r = g.r1; r <= g.r2; r++) { const sh = G.engine.show(G.sid, r, c); if (typeof sh.value === "number" && dateKind(sh.fmt) === "date") days.push(sh.value); } return days; };
  function chartPick(g, d, { lead = true } = {}) {
    let range = rangeText(g), group;
    // many rows with a code of their own in the first column (an order number, a few of them there twice): by month, or by a column of few names
    // (days, weeks, months and years are no codes, however many: they are what a list runs along)
    const many = (fits) => d.labels.filter(fits).length > 0.9 * d.labels.length;
    const by = lead && d.labelCol && d.labels.length > 40 && new Set(d.labels.map(sameName)).size > 0.9 * d.labels.length && many((t) => /\d/.test(t)) && !dated(g, d.vecs[0].k).length && !many((t) => TIME_NAME.test(t.trim())) ? labelInstead(g, d) : null;
    if (by) {
      const scores = d.series.map((s) => leadScore({ name: s.name, unit: s.unit })), best = Math.max(...scores);
      const r2 = [by.c, ...d.series.filter((_, i) => scores[i] === best).map((s) => s.col)].map((c) => rangeText({ r1: g.r1, r2: g.r2, c1: c, c2: c })).join(","), d2 = chartData(G.engine, G.sid, { range: r2, group: by.group }, null, G.sheet());
      if (d2.series.length && d2.labels.length > 1) return { range: r2, group: by.group, d: d2 };
    }
    if (lead && d.labelCol && d.series.length > 1) {
      const scores = d.series.map((s) => leadScore({ name: s.name, unit: s.unit }));
      const best = Math.max(...scores), keep = d.series.filter((_, i) => scores[i] === best);
      if (keep.length < d.series.length) {
        const first = d.vecs[0], cols = [first.k, ...keep.map((s) => s.col)];
        range = cols.map((c) => rangeText({ r1: g.r1, r2: g.r2, c1: c, c2: c })).join(",");
      }
    }
    // labels that come back (four regions a month, an order a day): added up, by month over more than two months of
    // days, else by label ("north" and "North" as one), so a chart never draws the rows of one month as its points
    const distinct = new Set(d.labels.map(sameName)).size;
    if (d.labelCol && (d.labels.length > 40 || distinct < d.labels.length)) {
      const days = dated(g, d.vecs[0].k);
      if (days.length > d.labels.length / 2 && Math.max(...days) - Math.min(...days) > 62) group = "month";
      else if (distinct <= 30 && (d.labels.length > 40 ? distinct * 3 <= d.labels.length : distinct * 2 <= d.labels.length)) group = "label";
    }
    const d2 = range !== rangeText(g) || group ? chartData(G.engine, G.sid, { range, ...(group ? { group } : {}) }, null, G.sheet()) : d;
    return { range, group, d: d2.series.length ? d2 : d };
  }
  // the column to put a list in order by when its first one is a code: days over more than two months, else the first of
  // words with 2 to 20 names that come back
  function labelInstead(g, d) {
    let words = null;
    const first = d.vecs[0].k, numbers = new Set(d.series.map((s) => s.col));
    for (let c = g.c1; c <= g.c2; c++) {
      if (c === first) continue;
      const days = [], names = new Set(); let n = 0;
      for (let r = g.r1 + 1; r <= g.r2; r++) { const sh = G.engine.show(G.sid, r, c); if (sh.value == null || sh.value === "") continue; n++; if (typeof sh.value === "number") { if (dateKind(sh.fmt) === "date") days.push(sh.value); } else if (typeof sh.value === "string") names.add(sameName(sh.value)); }
      if (days.length > 0.8 * d.labels.length) { let lo = Infinity, hi = -Infinity; for (const x of days) { if (x < lo) lo = x; if (x > hi) hi = x; } if (hi - lo > 62) return { c, group: "month" }; }
      if (!words && !numbers.has(c) && n > 0.8 * d.labels.length && names.size >= 2 && names.size <= 20 && names.size * 3 <= n) words = { c, group: "label" };
    }
    return words;
  }
  // A chart as its columns, to be changed in words (viewer/sheet-said.js was): null for one across rows or of another tab.
  function saidOf(ch) {
    const d = chartData(G.engine, G.sid, ch, null, G.sheet(), G.model.sheets), v = d.vecs || [];
    if (d.byRows || !d.series.length || v.some((x) => x.sid !== G.sid)) return null;
    return { r: v[0].at[Math.min(1, v[0].at.length - 1)], c: v[0].k, was: (T) => {
      const col = (k) => T.cols.find((x) => x.c === k), numbers = d.series.map((s) => col(s.col)).filter(Boolean);
      return numbers.length ? { type: ch.type, label: d.labelCol ? col(v[0].k) : null, numbers, group: ch.group, top: ch.top } : null;
    } };
  }
  function changeChart(id, x) {
    const ch = chartsOf().find((c) => c.id === id); if (!ch) return;
    if (!apply([{ op: "chart.update", chart: id, type: x.type, ...(x.range ? over(x.range) : {}), group: x.group || null, top: x.top || null }])) return;
    renderCharts();
    chartSettings(id);
    document.querySelector('.sx-chartset [name="say"]')?.focus();
    X.undoToast(x.say);
  }
  // the chart's settings: type, range, title, legend, stacked, hidden rows
  const STACKS = ["bar", "column", "stacked", "area"], NO_VALUES = ["scatter", "radar"];
  function chartSettings(id) {
    const ch = chartsOf().find((c) => c.id === id);
    if (!ch) return;
    document.querySelector(".sx-chartset")?.remove();
    const p = document.createElement("div");
    p.className = "sx-chartset";
    p.innerHTML = `<div class="dp-head"><span class="title">Chart</span><span class="grow"></span><button type="button" class="icon-btn" data-x aria-label="Close">${icon("x", 16)}</button></div>
      ${!G.readOnly && saidOf(ch) ? '<div class="sx-say"><input name="say" class="sx-search" placeholder="Say it: by month, the 10 largest" aria-label="Say what to change" autocomplete="off"></div>' : ""}
      <label>Type<select name="type">${CHART_TYPES.map((t) => `<option value="${t}" ${t === ch.type ? "selected" : ""}>${{ bar: "Column", stacked: "Stacked column", column: "Bar" }[t] || CHART_LABELS[t]}</option>`).join("")}</select></label>
      <label>Data<input name="range" value="${esc(rangeNow(G.engine, G.sid, ch))}" spellcheck="false"></label>
      <label>Title<input name="title" value="${esc((ch.auto ? titleOf(ch, chartData(G.engine, G.sid, ch, null, G.sheet(), G.model.sheets)) : ch.title) || "")}" placeholder="No title"></label>
      <label>Rows<select name="group"><option value="" ${!ch.group ? "selected" : ""}>Each row</option><option value="label" ${ch.group === "label" ? "selected" : ""}>Summed by label</option><option value="month" ${ch.group === "month" ? "selected" : ""}>Summed by month</option></select></label>
      <label>Show<select name="top">${[[0, "All of them"], [5, "The 5 largest"], [10, "The 10 largest"], [20, "The 20 largest"], [-5, "The 5 smallest"], [-10, "The 10 smallest"]].concat([0, 5, 10, 20, -5, -10].includes(ch.top || 0) ? [] : [[ch.top, `The ${Math.abs(ch.top)} ${ch.top > 0 ? "largest" : "smallest"}`]]).map(([v, l]) => `<option value="${v}" ${v === (ch.top || 0) ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="ck"><input type="checkbox" name="legend" ${ch.legend !== false ? "checked" : ""}>Legend</label>
      <label class="ck"><input type="checkbox" name="values" ${ch.values ? "checked" : ""} ${NO_VALUES.includes(ch.type) ? "disabled" : ""}>Values on the chart</label>
      <label class="ck"><input type="checkbox" name="stacked" ${ch.stacked || ch.type === "stacked" ? "checked" : ""} ${STACKS.includes(ch.type) ? "" : "disabled"}>Stacked</label>
      <label class="ck"><input type="checkbox" name="hidden" ${ch.hidden ? "checked" : ""}>Show hidden rows and columns</label>`;
    document.body.append(p);
    const set = (patch) => { if (G.readOnly) return; apply([{ op: "chart.update", chart: id, ...patch }]); };
    p.addEventListener("change", (e) => {
      const n = e.target.name;
      if (n === "say") return;
      if (n === "type") { set({ type: e.target.value }); p.querySelector('[name="stacked"]').disabled = !STACKS.includes(e.target.value); p.querySelector('[name="values"]').disabled = NO_VALUES.includes(e.target.value); }
      if (n === "range") { if (chartParts(e.target.value)) set(over(e.target.value)); else toast("The data is a range like A1:C9, A1:A9,C1:C9 or Data!A1:C9", { error: true }); }
      if (n === "title") set({ title: e.target.value.trim() || null });
      if (n === "group") set({ group: e.target.value || null });
      if (n === "top") set({ top: Number(e.target.value) || null });
      if (n === "legend") set({ legend: e.target.checked });
      if (n === "values") set({ values: e.target.checked });
      if (n === "stacked") set(ch.type === "stacked" && !e.target.checked ? { type: "bar", stacked: false } : { stacked: e.target.checked });
      if (n === "hidden") set({ hidden: e.target.checked });
    });
    const words = p.querySelector('[name="say"]'), said = words && X.said.field(words, "chart", { close: () => {}, chart: { id, title: ch.title, ...saidOf(ch) } });
    words?.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); e.stopPropagation(); said.go(); } });
    // Escape in a list (Type, Rows) leaves the list, as anywhere; once more closes the panel
    p.tabIndex = -1;
    p.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === "Enter" && e.target.tagName === "INPUT") e.target.blur(); if (e.key === "Escape" && e.target.tagName === "SELECT") { e.preventDefault(); p.focus(); return; } if (e.key === "Escape") { p.remove(); X.focusSink(); } });
    p.querySelector("[data-x]").addEventListener("click", () => { p.remove(); X.focusSink(); });
  }

  // ---------- the table's button at its top right

  const tbtns = document.createElement("div");
  tbtns.className = "sx-tbtns";
  grid.over.append(tbtns);
  function placeTables() {
    const S = G.sheet();
    const list = S?.tables || [];
    if (tbtns.childElementCount !== list.length) {
      tbtns.innerHTML = list.map((t) => `<button type="button" class="sx-tbtn" data-t="${esc(t.id)}" aria-label="Table: sort and filter" data-tip="Sort and filter">${icon("sliders", 14)}</button>`).join("");
    }
    list.forEach((t, i) => {
      const b = tbtns.children[i];
      b.dataset.t = t.id;
      const g = parseRange(t.range);
      if (!g) { b.hidden = true; return; }
      const box = grid.boxOf({ r1: g.r1, c1: g.c2, r2: g.r1, c2: g.c2 });
      // It sits on the cell beside the header: gone while that cell has words, is selected or is typed in, so it
      // never hides a header written there.
      const r = g.r1, c = g.c2 + 1, cell = X.cell(r, c);
      const busy = (cell && (cell.v != null && cell.v !== "" || cell.f)) || (G.sel.r === r && G.sel.c === c) || (G.editing && G.editing.r === r && G.editing.c === c);
      b.hidden = box.y < 22 || box.x + box.w < 46 || !!busy || quietTable(t, S);
      const now = X.mine.seen(t);
      b.classList.toggle("on", !!(now.query || now.sort?.length || Object.keys(now.filters || {}).length));
      b.style.transform = `translate(${box.x + box.w + 6}px, ${box.y + (box.h - 22) / 2}px)`;
    });
  }
  tbtns.addEventListener("click", (e) => {
    const b = e.target.closest("[data-t]");
    if (!b) return;
    const t = (G.sheet().tables || []).find((x) => x.id === b.dataset.t);
    if (t) X.menus.tableMenu(b, t);
  });
  tbtns.addEventListener("pointerdown", (e) => e.stopPropagation());

  // a click on a table's header filter mark opens that column's filter
  // The filter button at the end of a table's header cell.
  function cellClicked(r, c) {
    const th = threadAt(r, c);
    if (th) openThread(th.id);
    else closeCard();
  }

  // ---------- comments on cells

  const whereOf = (an) => (an.gone ? `On a ${an.gone.rows ? "row" : "column"} that was deleted` : esc(an.to ? `${an.cell}:${an.to}` : an.cell));
  const cellKey = (sid, a) => `${sid}!${a}`;
  let marks = new Map();       // "sid!A1" -> thread
  // Rows or columns moved, went or were sorted: the comments go along, and the one being written. mine: here (what others
  // moved is in the comments the server sends).
  function moved(trail, mine = true) {
    if (!trail.length) return;
    followFound(trail);
    if (mine) { for (const t of cellThreads()) t.anchor = followAnchor(t.anchor, trail); rebuildMarks(); renderPanel(); }
    if (!cardFor?.new) return;
    const { sid, a } = cardFor.new, an = followAnchor({ sheet: sid, cell: a }, trail), key = draftKey();
    if (cardFor.new.to) { const far = followAnchor({ sheet: sid, cell: cardFor.new.to }, trail); if (far.gone) delete cardFor.new.to; else cardFor.new.to = far.cell; }
    if (an.gone) { closeCard(); toast("The cell you were commenting on is gone. What you typed is kept on the cell that took its place."); return; }
    if (an.cell === a) return;
    if (drafts.has(key)) { const text = drafts.get(key); drafts.delete(key); drafts.set(cellKey(sid, an.cell), text); }
    cardFor.new.a = an.cell;
    placeCard();
  }
  // Where a comment's mark is: its cell, or the top right cell of its range (the corner of the area).
  function markCell(an) {
    const p = an.to && parseAddr(an.cell), q = p && parseAddr(an.to);
    return q ? addr(p.r, q.c) : an.cell;
  }
  function cellThreads() { return threads.comments().filter((t) => t.anchor && typeof t.anchor.cell === "string"); }
  function rebuildMarks() {
    marks = new Map();
    for (const t of cellThreads()) {
      if (t.resolved || t.anchor.gone) continue;
      const sid = t.anchor.sheet;
      marks.set(cellKey(sid, markCell(t.anchor)), t);
    }
    grid.schedule();
  }
  G.commentCells = () => {
    const out = new Map();
    for (const [k, t] of marks) {
      const [sid, a] = [k.slice(0, k.indexOf("!")), k.slice(k.indexOf("!") + 1)];
      if (sid !== G.sid) continue;
      const p = parseAddr(a);
      if (p) out.set([p.r, p.c], statusOf(t) === "answered" ? "agent" : "person");
    }
    return out;
  };
  function threadAt(r, c) { return marks.get(cellKey(G.sid, addr(r, c))) || null; }

  const card = document.createElement("div");
  card.className = "sx-card";
  card.hidden = true;
  document.body.append(card);
  let cardFor = null;           // {thread} | {new: {sid, a}}
  // "sid!A1" for a new comment, or a thread id -> words typed and not posted yet, kept in this browser across a reload
  const drafts = draftStore(X.A.id).map("sheet:");
  const draftKey = () => (cardFor?.new ? cellKey(cardFor.new.sid, cardFor.new.a + (cardFor.new.to ? `:${cardFor.new.to}` : "")) : cardFor?.thread);
  // The card's text box keeps what was typed when the card closes, and gets it back when it opens again: selected, so
  // typing it again replaces it rather than doubling it, and an arrow key or a click goes on from it.
  function keepTyping() {
    const ta = card.querySelector("textarea");
    const key = draftKey();
    if (!ta || !key) return;
    if (drafts.has(key)) { ta.value = drafts.get(key); ta.setSelectionRange(0, ta.value.length); }
    ta.addEventListener("input", () => { const key = draftKey(); if (ta.value.trim()) drafts.set(key, ta.value); else drafts.delete(key); });
  }
  function placeCard() {
    if (card.hidden || !cardFor) return;
    const sid = cardFor.thread ? threads.thread(cardFor.thread)?.anchor?.sheet : cardFor.new.sid;
    const a = cardFor.thread ? threads.thread(cardFor.thread)?.anchor?.cell : cardFor.new.a;
    if (sid !== G.sid || !a) { card.style.visibility = "hidden"; return; }
    const p = parseAddr(a), far = cardFor.thread ? threads.thread(cardFor.thread)?.anchor?.to : cardFor.new.to, q = far ? parseAddr(far) : null;
    const b0 = grid.cellBox(p.r, p.c), b1 = q ? grid.cellBox(p.r, q.c) : b0;
    const b = { x: b0.x, y: b0.y, w: b1.x + b1.w - b0.x, h: b0.h };      // a range: beside all of it
    const rect = grid.canvas.getBoundingClientRect();
    card.style.visibility = "";
    let x = rect.left + b.x + b.w + 8, y = rect.top + b.y;
    if (x + card.offsetWidth > innerWidth - 12) x = rect.left + b.x - card.offsetWidth - 8;
    x = Math.max(8, x);
    if (innerWidth <= 640) { x = 8; y += b.h + 8; }                        // a phone has no room beside a cell: under it, full width (sheet.css)
    // above the tabs, or above a phone's keyboard
    const end = shownBottom(), bottom = end < innerHeight - 60 ? end - 8 : innerHeight - 60;
    y = Math.max(8, Math.min(Math.max(rect.top + 26, y), bottom - card.offsetHeight));
    card.style.left = x + "px"; card.style.top = y + "px";
    card.style.maxHeight = innerWidth <= 640 ? Math.max(150, shownBottom() - y - 8) + "px" : "";      // a long thread scrolls in its card
  }
  // On a phone a cell low on the screen goes up first, so its card lies over where the keyboard will come, not under it.
  function cellUp() {
    const a = innerWidth <= 640 && parseAddr((cardFor.thread ? threads.thread(cardFor.thread)?.anchor?.cell : cardFor.new.a) || "");
    if (!a) return;
    const b = grid.cellBox(a.r, a.c), top = grid.canvas.getBoundingClientRect().top;
    if (top + b.y + b.h + 8 + card.offsetHeight <= innerHeight * 0.5) return;
    grid.scroller.scrollTop += Math.max(0, b.y - 80);
    grid.layout();
  }
  for (const t of ["resize", "scroll"]) window.visualViewport?.addEventListener(t, placeCard);      // a keyboard that comes or goes
  const who = (a, at, w) => `<span class="avatar" style="background:${avatarColor(a)}">${face(a)}</span><span class="name">${esc(shown(a)?.name || "Someone")}${a?.kind === "agent" ? " (agent)" : ""}</span><span class="when" title="${esc(at || "")}">${w ? "Waiting for the connection" : esc(shortTime(at))}</span>`;
  function renderCard() {
    if (!cardFor) return;
    if (cardFor.new) {
      const shown = cardFor.new.to ? "" : X.shown(parseAddr(cardFor.new.a).r, parseAddr(cardFor.new.a).c, cardFor.new.sid).text;
      card.innerHTML = `<div class="mc-quote">${esc(cardFor.new.to ? `${cardFor.new.a}:${cardFor.new.to}` : cardFor.new.a)}${shown ? ` · ${esc(shown.slice(0, 60))}` : ""}</div>
        <div class="mc-compose"><textarea rows="2" placeholder="Comment, or ask your agent" aria-label="Comment"></textarea></div>
        <div class="mc-foot"><span class="grow"></span><button type="button" class="btn" data-k="cancel">Cancel</button><button type="button" class="btn primary" data-k="post">Comment</button></div>`;
      card.hidden = false;
      keepTyping();
      cellUp();
      placeCard();
      card.querySelector("textarea").focus();
      return;
    }
    const t = threads.thread(cardFor.thread);
    if (!t) { closeCard(); return; }
    card.innerHTML = `<div class="mc-head"><span class="grow"></span>${t.resolved ? "" : `<button type="button" class="icon-btn" data-k="resolve" aria-label="Resolve" data-tip="Resolve">${icon("check", 15)}</button>`}<button type="button" class="icon-btn" data-k="more" aria-label="More">${icon("more", 15)}</button><button type="button" class="icon-btn" data-k="close" aria-label="Close">${icon("x", 15)}</button></div>
      <div class="mc-quote">${whereOf(t.anchor)}${t.anchor.sheetName && G.model.book.sheets.length > 1 ? ` on ${esc(t.anchor.sheetName)}` : ""}${!t.anchor.gone && t.anchor.value ? ` · ${esc(String(t.anchor.value).slice(0, 60))}` : ""}</div>
      ${t.messages.map((m, i) => `<div class="mc-msg${i ? " reply" : ""}"><div class="mc-head">${who(m.author, m.at, m.waiting)}</div><div class="mc-text">${esc(m.text)}</div></div>`).join("")}
      ${t.resolved ? `<div class="mc-status">Resolved</div>` : `<div class="mc-reply"><textarea rows="1" placeholder="Reply" aria-label="Reply"></textarea><button type="button" class="icon-btn" data-k="reply" aria-label="Reply">${icon("send", 15)}</button></div>`}`;
    card.hidden = false;
    keepTyping();
    placeCard();
  }
  // A tap on Comment or the reply arrow keeps the caret, and a phone's keyboard, in the box, so the card stays put.
  card.addEventListener("mousedown", (e) => { if (e.target.closest("button[data-k]")) e.preventDefault(); });
  card.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") { closeCard(); X.focusSink(); }
    // Return posts, as in a doc and a design; Shift+Return is a new line
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.target.matches?.("textarea")) { card.querySelector('[data-k="post"], [data-k="reply"]')?.click(); e.preventDefault(); }
  });
  // The box typed in is never emptied by the answer of the post before it: what was typed while the
  // comment or reply was on its way waits in the reply box, with the caret.
  // (One at a time for each comment and each cell: a Return in another comment meanwhile still sends.)
  const sending = new Set();
  function keepIn(rest, typing) {
    const box = card.querySelector(".mc-reply textarea");
    if (!box || !(rest || typing)) return;
    if (rest) { box.value = rest; drafts.set(draftKey(), rest); }
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }
  async function postNew(text) {
    // the server has to have the rows we put in or moved before it hears of a cell among them
    await X.settled();
    if (!cardFor?.new) return;
    const was = cardFor, { sid, a, to } = was.new, key = cellKey(sid, a + (to ? `:${to}` : ""));
    const t = await threads.create({ text, anchor: { sheet: sid, cell: a, ...(to ? { to } : {}) }, page: sid });
    // The card closed, or opened on another cell, meanwhile: what was typed after the words sent waits as this
    // comment's reply, and the card stays where the person is now (their words there stay theirs).
    const here = cardFor === was && !card.hidden;
    const box = card.querySelector(".mc-compose textarea"), typing = here && !!box && document.activeElement === box, rest = leftOver((here ? box?.value : drafts.get(key)) ?? "", text);
    drafts.delete(key);
    if (!here) { if (rest) drafts.set(t.id, rest); rebuildMarks(); return; }
    cardFor = { thread: t.id };
    rebuildMarks(); renderCard();
    keepIn(rest, typing);
  }
  card.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-k]");
    if (!b) return;
    const k = b.dataset.k;
    try {
      if (k === "cancel") { drafts.delete(draftKey()); closeCard(); X.focusSink(); return; }
      if (k === "close") { closeCard(); X.focusSink(); return; }
      if (k === "post") {
        const text = card.querySelector("textarea").value.trim(), key = draftKey();
        if (!text || sending.has(key)) return;
        sending.add(key);
        try { await postNew(text); } finally { sending.delete(key); }
        return;
      }
      const t = threads.thread(cardFor.thread);
      if (k === "reply") {
        const text = card.querySelector(".mc-reply textarea").value.trim();
        if (!text || sending.has(t.id)) return;
        sending.add(t.id);
        try { await threads.reply(t.id, text); } finally { sending.delete(t.id); }
        // The card closed, or on another comment, meanwhile: what was typed after the words sent stays this one's draft.
        const here = cardFor?.thread === t.id && !card.hidden;
        const box = card.querySelector(".mc-reply textarea"), typing = here && !!box && document.activeElement === box, rest = leftOver((here ? box?.value : drafts.get(t.id)) ?? "", text);
        drafts.delete(t.id);
        if (!here) { if (rest) drafts.set(t.id, rest); }
        else { renderCard(); keepIn(rest, typing); }
      }
      if (k === "resolve") { await threads.resolve(t.id, true); closeCard(); toast("Comment resolved", { action: { label: "Undo", onClick: () => threads.resolve(t.id, false) } }); }
      if (k === "more") openMenu(b, [
        { label: "Copy link", icon: "link", onSelect: () => navigator.clipboard?.writeText(`${location.origin}/a/${enc(X.A.id)}#comment-${t.id}`).then(() => toast("Link copied")) },
        { label: "Delete comment", icon: "trash", danger: true, onSelect: async () => { if (await confirmDialog({ title: "Delete this comment?", confirm: "Delete", danger: true })) { await threads.removeThread(t.id); closeCard(); } } },
      ]);
    } catch (er) { toast(er.message, { error: true }); }
  });
  function closeCard() {
    if (!card.hidden && cardFor) {
      const typed = card.querySelector("textarea")?.value.trim();
      if (typed) toast(cardFor.new ? `Comment kept as a draft. Comment on ${cardFor.new.a} again to finish it.` : "Reply kept. Open the comment again to finish it.", { ms: 5000 });
    }
    card.hidden = true;
    cardFor = null;
  }
  // A click away from the open card closes it (what was typed is kept, above).
  document.addEventListener("pointerdown", (e) => {
    if (card.hidden || e.target.closest?.(".sx-card, .menu, dialog, .toast")) return;
    closeCard();
  }, true);
  // On the selected cells, when they are one block of more than one cell around this one: a comment on that area.
  function commentOn(r, c) {
    const g = G.sel?.ranges?.length === 1 ? G.sel.ranges[0] : null;
    const area = g && (g.r2 > g.r1 || g.c2 > g.c1) && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2 && g.r2 - g.r1 < 100000 && g.c2 - g.c1 < 16384 ? g : null;
    const th = area ? null : threadAt(r, c);
    // a cell that has a thread: its reply box takes the keys, as a new comment's would (typing went into the cell)
    if (th) { openThread(th.id); card.querySelector(".mc-reply textarea")?.focus(); return; }
    cardFor = { new: area ? { sid: G.sid, a: addr(area.r1, area.c1), to: addr(area.r2, area.c2) } : { sid: G.sid, a: addr(r, c) } };
    renderCard();
  }
  function openThread(tid) {
    const t = threads.thread(tid);
    if (!t?.anchor?.cell) return;
    if (t.anchor.sheet !== G.sid && G.model.sheets[t.anchor.sheet]) X.switchSheet(t.anchor.sheet);
    const p = t.anchor.gone ? null : parseAddr(t.anchor.cell), q = p && t.anchor.to ? parseAddr(t.anchor.to) : null;
    if (p) { if (q) X.setSel(p.r, p.c, { range: { r1: p.r, c1: p.c, r2: q.r, c2: q.c } }); else X.setSel(p.r, p.c); X.reveal(p.r, p.c); }
    cardFor = { thread: tid };
    renderCard();
    if (!card.hidden) { cellUp(); placeCard(); }
  }
  threads.subscribe(() => { rebuildMarks(); if (cardFor?.thread && !card.contains(document.activeElement)) renderCard(); renderPanel(); });

  // ---------- the side panel: comments or history

  let panel = null;
  function closePanel() {
    if (!panel) return;
    panel.el.remove();
    panel = null;
    document.body.classList.remove("doc-panel-open", "sx-panel-open");
    if (G.viewing) X.closeVersion();
    grid.schedule();
  }
  function newPanel(kind, label) {
    ctx.onPanel(kind === "comments" ? "comments" : "history");
    closePanel();
    const el = document.createElement("aside");
    el.className = "doc-panel sx-panel";
    el.setAttribute("aria-label", label);
    document.body.append(el);
    document.body.classList.add("sx-panel-open");
    panel = { el, kind, filter: "open" };
    return panel;
  }
  function openPanel() {
    if (panel?.kind === "comments") { closePanel(); return; }
    newPanel("comments", "Comments");
    renderPanel();
  }
  function renderPanel() {
    if (!panel || panel.kind !== "comments") return;
    const list = cellThreads().filter((t) => (panel.filter === "resolved" ? t.resolved : panel.filter === "all" ? true : !t.resolved));
    const name = (sid) => G.model.book.sheets.find((s) => s.id === sid)?.name || sid;
    panel.el.innerHTML = `<div class="dp-head"><span class="title">${icon("comment", 16)}Comments</span><span class="grow"></span><button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dp-tabs" role="tablist">${["open", "resolved", "all"].map((f) => `<button type="button" role="tab" data-f="${f}" aria-selected="${panel.filter === f}">${f[0].toUpperCase() + f.slice(1)}</button>`).join("")}</div>
      <div class="dp-list">${list.length ? "" : `<p class="dp-empty">${panel.filter === "resolved" ? "No resolved comments." : touchOnly() ? "No comments yet." : `No comments yet. Right-click a cell and choose Comment, or press ${K("⌥⌘M")}.`}</p>`}</div>`;
    const box = panel.el.querySelector(".dp-list");
    // A phone has no right-click: the list itself takes a comment on the cell that is picked.
    if (touchOnly() && panel.filter === "open" && !threadAt(G.sel.r, G.sel.c)) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn sx-comment-cell";
      b.innerHTML = `${icon("comment", 14)}Comment on ${esc(addr(G.sel.r, G.sel.c))}`;
      b.addEventListener("click", () => { closePanel(); commentOn(G.sel.r, G.sel.c); });
      box.append(b);
    }
    for (const t of list) {
      const it = document.createElement("button");
      it.type = "button";
      it.className = "dp-item" + (t.resolved ? " resolved" : "");
      const m = t.messages[0];
      it.innerHTML = `<div class="dp-where">${esc(G.model.book.sheets.length > 1 ? `${name(t.anchor.sheet)} · ` : "")}${whereOf(t.anchor)}${!t.anchor.gone && t.anchor.value ? ` · ${esc(String(t.anchor.value).slice(0, 40))}` : ""}</div>
        <div class="mc-head">${who(m?.author, m?.at, m?.waiting)}</div><div class="mc-text">${esc((m?.text || "").slice(0, 200))}</div>${t.messages.length > 1 ? `<div class="dp-n">${t.messages.length - 1} repl${t.messages.length === 2 ? "y" : "ies"}</div>` : ""}`;
      it.addEventListener("click", () => { if (t.resolved) { toast("This comment is resolved"); return; } if (innerWidth <= 640) closePanel(); openThread(t.id); });   // a phone's list covers the sheet
      box.append(it);
    }
    panel.el.querySelector(".dp-close").addEventListener("click", closePanel);
    panel.el.querySelectorAll("[data-f]").forEach((b) => b.addEventListener("click", () => { panel.filter = b.dataset.f; renderPanel(); }));
  }

  // ---------- version history

  async function openHistory() {
    newPanel("history", "Version history");
    panel.versions = [];
    panel.open = null;
    await loadHistory();
  }
  // The sheet changed, here or elsewhere: the open list again, once it is quiet, so "current" is the current one.
  let historyTimer = 0;
  function historySoon() { if (panel?.kind !== "history") return; clearTimeout(historyTimer); historyTimer = setTimeout(loadHistory, 1000); }
  async function loadHistory() {
    if (!panel || panel.kind !== "history") return;
    const p = panel;
    p.missed = false;
    try { p.versions = await X.req("GET", `${X.base}/versions`); } catch (e) { p.missed = true; toast(e.message, { error: true }); }
    renderHistory();
  }
  function day(iso) {
    const d = new Date(iso), n = new Date();
    const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    if (d.toDateString() === n.toDateString()) return `Today at ${t}`;
    const y = new Date(n); y.setDate(n.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return `Yesterday at ${t}`;
    return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) })} at ${t}`;
  }
  function renderHistory() {
    if (!panel || panel.kind !== "history") return;
    const at = panel.el.querySelector(".dp-list")?.scrollTop || 0;
    panel.el.innerHTML = `<div class="dp-head"><span class="title">Version history</span><span class="grow"></span><button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>${nameNow(panel.versions, X.A.readOnly)}<div class="dp-list"></div>`;
    panel.el.querySelector(".ver-name-btn")?.addEventListener("click", async () => { if (await askName(X.A.id, panel.versions[0])) renderHistory(); });
    const box = panel.el.querySelector(".dp-list");
    if (!panel.versions.length) box.innerHTML = noVersions(panel.missed, "Versions show up here as the sheet is edited.");
    panel.versions.forEach((v, i) => {
      const it = document.createElement("button");
      it.type = "button";
      it.className = "dp-item ver" + (panel.open === v.id || (!panel.open && v.current) ? " on" : "");
      it.innerHTML = `${nameLine(v)}<div class="ver-when">${esc(day(v.at))}${v.current ? '<span class="cur">Current</span>' : ""}</div>
        <div class="mc-head"><span class="avatar" style="background:${avatarColor(v.author)}">${face(v.author)}</span><span class="name">${esc((v.authors?.length ? v.authors : v.author ? [v.author] : []).map(shown).map((a) => (a.name || "") + (a.kind === "agent" ? " (agent)" : "")).join(", "))}</span></div>
        ${v.restoredFrom ? `<div class="dp-n">Restored an earlier version</div>` : v.undoOf ? `<div class="dp-n">${v.undid ? `Undid ${esc(v.undid)}'s change` : `Put back ${esc(v.putBack)}'s change`}</div>` : ""}
        ${v.changes ? `<div class="dp-n ver-what">Changed ${esc(v.changes)}</div>` : ""}`;
      it.addEventListener("click", async () => {
        if (v.current) { panel.open = null; X.closeVersion(); renderHistory(); return; }
        try { const data = await X.req("GET", `${X.base}/versions/${enc(v.id)}`); panel.open = v.id; renderHistory(); X.showVersion(v, data, panel.versions); } catch (e) { toast(e.message, { error: true }); }
      });
      box.append(it);
      // its change taken back, whoever made it, keeping what came after
      if (v.changes && panel.versions[i + 1] && !v.restoredFrom && !X.A.readOnly) {
        const take = document.createElement("button");
        take.type = "button";
        take.className = "btn ver-take";
        take.textContent = "Take back this change";
        take.addEventListener("click", () => takeBack(i));
        box.append(take);
      }
    });
    box.scrollTop = at;
    panel.el.querySelector(".dp-close").addEventListener("click", closePanel);
  }
  // A version's change taken back: each cell it changed goes back to what it held before, where it still holds what this
  // version left in it; a cell changed again since stays as it is, and is said. One step, one Undo.
  async function takeBack(i) {
    const v = panel?.versions?.[i], prev = panel?.versions?.[i + 1];
    if (!v || !prev) return;
    // where the version ended in the list of moves: its cells are followed from there to where they are now
    const end = !v.current && v.end && Number.isInteger(v.end.seq) && typeof v.end.run === "string" ? v.end : null;
    let a, b, log;
    try { [b, a, log] = await Promise.all([X.req("GET", `${X.base}/versions/${enc(v.id)}`), X.req("GET", `${X.base}/versions/${enc(prev.id)}`), end ? X.req("GET", `${X.base}?sheets=-&since=${end.seq}`) : null]); } catch (e) { toast(e.message, { error: true }); return; }
    if (G.viewing) X.closeVersion();
    const live = G.model, same = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null), put = new Map(), kept = new Map(), done = new Map(), then = new Map(), lost = new Map();
    const note = (m, d, at = d.at) => (m.get(d.sid) || m.set(d.sid, { name: d.name, at: [] }).get(d.sid)).at.push(at);
    const diffs = cellDiff(a, b), key = (d) => `${d.sid}\0${d.at}`;
    // the moves since: [] for the version that is the sheet now, null when they can't be told (a version from before
    // they were kept, a version put back meanwhile, too long ago)
    let moves = v.current ? [] : null;
    if (end && log && log.run === end.run && end.seq >= (log.from || 0)) try { moves = othersSince(log.moves || [], { seq: end.seq, by: [], also: null }); } catch { moves = null; }
    // each cell's place now, and what it held then and after the change as it reads there (formulas follow too)
    const at = new Map(), was = new Map(), now = new Map();
    if (moves?.length) {
      const bySheet = new Map();
      for (const d of diffs) (bySheet.get(d.sid) || bySheet.set(d.sid, []).get(d.sid)).push(d);
      const follow = (sid, cells) => { const out = {}; for (const op of followOps([{ op: "cells.put", sheet: sid, cells }], moves, live.book).ops) Object.assign(out, op.cells || {}); return out; };
      for (const [sid, list] of bySheet) {
        try {
          const to = follow(sid, Object.fromEntries(list.map((d) => [d.at, { v: d.at }])));
          for (const [t, c] of Object.entries(to)) at.set(`${sid}\0${c.v}`, t);
          for (const [m, side] of [[was, "was"], [now, "now"]]) {
            const placed = follow(sid, Object.fromEntries(list.map((d) => [d.at, d[side]])));
            for (const d of list) if (at.has(key(d))) m.set(key(d), placed[at.get(key(d))] ?? null);
          }
        } catch { for (const d of list) at.delete(key(d)); }
      }
    } else if (!moves) {
      // no telling how rows moved: a row whose other cells hold something else now is left alone
      const other = new Set(diffs.map(key)), rows = new Map();
      const rowsOf = (m, sid) => { const k = `${m === live ? "live" : "then"} ${sid}`; if (!rows.has(k)) { const by = new Map(); for (const [c, x] of Object.entries(m?.sheets?.[sid]?.cells || {})) { const r = parseAddr(c)?.r; if (r != null && !other.has(`${sid}\0${c}`)) (by.get(r) || by.set(r, []).get(r)).push([c, x]); } rows.set(k, by); } return rows.get(k); };
      const differs = new Map();
      for (const d of diffs) {
        const r = parseAddr(d.at).r, k = `${d.sid} ${r}`;
        if (!differs.has(k)) differs.set(k, (rowsOf(b, d.sid).get(r) || []).some(([c, x]) => !same(live.sheets[d.sid]?.cells[c], x)) || (rowsOf(live, d.sid).get(r) || []).some(([c, x]) => !same(b.sheets[d.sid]?.cells[c], x)));
        if (!differs.get(k)) at.set(key(d), d.at);
      }
    }
    if (!moves?.length && moves) for (const d of diffs) at.set(key(d), d.at);
    for (const d of diffs) {
      const S = live.sheets[d.sid];
      if (!S) { note(kept, d); continue; }
      const to = at.get(key(d));
      if (to == null) { note(lost, d); continue; }
      const here = S.cells[to] ?? null, after = now.has(key(d)) ? now.get(key(d)) : d.now, before = was.has(key(d)) ? was.get(key(d)) : d.was;
      if (same(here, after)) { (put.get(d.sid) || put.set(d.sid, {}).get(d.sid))[to] = before; note(done, d, to); if (to !== d.at) note(then, d); }
      else if (!same(here, before)) note(kept, d, to);
    }
    const who = (v.authors?.length ? v.authors : [v.author]).filter(Boolean).map(shown).map((x) => x.name).join(" and ") || "someone", whose = who === "You" ? "your" : who + "'s";
    const where = (m) => [...m.values()].map(({ name, at }) => { const b = spans(at); return `${b.length > 3 ? `${b.slice(0, 3).join(", ")} and more` : b.length > 1 ? `${b.slice(0, -1).join(", ")} and ${b.at(-1)}` : b[0]} on “${name}”`; }).join("; ");
    const count = (m) => [...m.values()].reduce((n, x) => n + x.at.length, 0);
    const since = kept.size ? ` ${where(kept)} ${count(kept) > 1 ? "were" : "was"} changed again since and stay${count(kept) > 1 ? "" : "s"} as now.` : "";
    const gone = lost.size ? ` ${where(lost)} ${count(lost) > 1 ? "are" : "is"} left as now: ${moves ? `${count(lost) > 1 ? "their rows or columns were" : "its row or column was"} deleted since` : `${count(lost) > 1 ? "their rows hold" : "its row holds"} something else now, so ${count(lost) > 1 ? "they" : "it"} can't be found again`}.` : "";
    const moved = then.size ? ` (${where(then)} then: rows or columns moved since)` : "";
    if (!put.size) { toast(kept.size || lost.size ? `Nothing taken back:${since}${gone}` : "That change is taken back already: those cells hold what they held before it."); return; }
    if (X.apply([...put].map(([sid, cells]) => ({ op: "cells.put", sheet: sid, cells })))) X.undoToast(`Took back ${whose} change of ${day(v.at).replace(/^Today at /, "")}: ${where(done)}${moved}.${since}${gone}`);
  }
  function versionClosed() { if (panel?.kind === "history") { panel.open = null; renderHistory(); } }

  // A cell's past values, from the versions.
  async function cellHistory(r, c) {
    const a = addr(r, c);
    let list;
    try { list = await X.req("GET", `${X.base}/history?sheet=${enc(G.sid)}&cell=${enc(a)}`); } catch (e) { toast(e.message, { error: true }); return; }
    const b = grid.cellBox(r, c), rect = grid.canvas.getBoundingClientRect();
    const items = list.length ? list.slice(0, 20).map((h) => h.more ? { label: h.text, disabled: true } : ({
      label: h.empty ? "(empty)" : (h.text || "(empty)") + (h.formula ? `   ${h.formula}` : ""), desc: `${day(h.at)} · ${shown(h.author)?.name || ""}${h.author?.kind === "agent" ? " (agent)" : ""}`,
      onSelect: () => {},
    })) : [{ label: "No history for this cell yet", disabled: true }];
    openMenu(null, [{ head: `History of ${a}` }, ...items], { x: rect.left + b.x + b.w + 6, y: rect.top + b.y });
  }

  // ---------- import and export

  // what's off in a file just imported (here, or on home: design-files.js leaves a note for this page)
  const tidy = createTidyLine(X);
  try { if (sessionStorage.getItem(`oa-tidy:${X.A.id}`)) { sessionStorage.removeItem(`oa-tidy:${X.A.id}`); setTimeout(() => tidy.show(G.model.book.sheets.map((s) => s.id)), 0); } } catch {}
  function importFile(kind) {
    const input = document.createElement("input");
    input.type = "file";
    const csv = ".csv,.tsv,.txt,text/csv", xlsx = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    input.accept = kind === "csv" ? csv : kind === "xlsx" ? xlsx : `${xlsx},${csv}`;
    input.addEventListener("change", async () => { const f = input.files[0]; if (f && (emptyBook() || G.readOnly || !(await nextRows(f)))) importHere(f); });
    input.click();
  }
  // A file into this sheet: a CSV fills it when it is empty, else comes in as a new tab; an Excel file adds its tabs.
  // This sheet's own Excel file, come back with nothing in it to take: why.
  const backNothing = (r) => `${r.kept?.length ? `Nothing to take from this file. ${r.kept[0]}` : r.said ? "What they changed in this file is in the sheet already" : "Nothing in this file differs from the sheet as it went out"}.${r.comments ? " Its comments are on the sheet now." : ""}`;
  async function importHere(f) {
    const fmt = /\.xlsx$/i.test(f.name) ? "xlsx" : /\.tsv$/i.test(f.name) ? "tsv" : "csv";
    let busy = toast("Importing…", { ms: 60000 });
    try {
      await fitsHere(f);
      const { body, headers } = await (await import("./zip-long.js")).zipLong(await f.arrayBuffer());      // a long CSV, on the hosted site
      await X.settled();
      let was = null;
      const send = async (order) => {
        was = X.asItIs();
        const res = await fetch(`${X.base}/import?format=${fmt}&name=${enc(f.name)}&sheet=${enc(G.sid)}${order ? `&order=${order}` : "&ask=1"}`, { method: "POST", headers, body });
        const r = await res.json().catch(() => null);
        if (!res.ok || !r) throw new Error(r?.error || (res.status === 413 ? tooBig(f) : "something went wrong"));
        return r;
      };
      let r = await send(null);
      if (r.ask) {       // no date in a column says whether 03-04-2026 is 3 April or 4 March
        busy.remove();
        const order = await (await files()).askDateOrder(r.ask.dates);
        if (!order) return;
        busy = toast("Importing…", { ms: 60000 });
        r = await send(order);
      }
      busy.remove();
      // this sheet's own Excel file, come back: its changes wait beside it (said by the sheet-back event, with Look at it)
      if (r.backTo) { if (!r.back) toast(backNothing(r)); return; }
      await X.settled();      // the sheet is read once our own edits are in
      await X.refetch();
      const target = r.sheet || r.sheets?.[0]?.id;
      if (target && G.model.sheets[target]) { X.switchSheet(target); tidy.show(r.sheets?.length ? r.sheets.map((s) => s.id ?? s) : [target]); }
      const said = `${fmt === "xlsx" ? `Imported ${r.sheets.length} tab${r.sheets.length === 1 ? "" : "s"}` : `Imported ${r.rows} rows`}${r.note ? `. ${r.note}` : ""}`;
      const step = target && G.model.sheets[target] && X.cameIn(was, r, (r.sheets || []).map((s) => s.id ?? s));
      if (!r.left?.length) (step ? X.undoToast : toast)(said, r.note ? { ms: 15000 } : step ? { ms: 8000 } : {});
      else (step ? X.undoToast : toast)(`${said}, but not all of it`, { ms: r.note ? 15000 : 8000, [step ? "also" : "action"]: { label: "See what", onClick: () => files().then((m) => m.listDialog("What isn't in the sheet", "The rest of the file came in. These didn't come in as they are there:", r.left.map(m.sentence)), (e) => toast(e.message, { error: true })) } });
    } catch (e) { busy.remove(); toast(`Couldn't import it: ${e.message}`, { error: true }); }
  }
  // An Excel or CSV file dropped on the sheet: straight in when the sheet is still empty; else asked, a new tab here or a
  // sheet of its own. Another file (a picture, a Word file, a deck) becomes a render of its own, and
  // the sheet stays open; one that can't come in at all (a PDF) says why (keepAside).
  const emptyBook = () => G.model.book.sheets.length === 1 && !Object.keys(G.model.sheets[G.model.book.sheets[0].id]?.cells || {}).length;
  const holdsFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  const dropSign = document.createElement("div");
  dropSign.className = "sx-drop";
  dropSign.hidden = true;
  dropSign.innerHTML = "<div>Drop an Excel or CSV file to import it</div>";
  document.body.append(dropSign);
  let dropOff = 0;
  document.addEventListener("dragover", (e) => {
    if (!holdsFiles(e)) return;
    e.preventDefault();      // else the browser opens the file in place of the page
    const blocked = !!document.querySelector("dialog[open]");
    e.dataTransfer.dropEffect = blocked ? "none" : "copy";
    dropSign.hidden = blocked;
    clearTimeout(dropOff);
    dropOff = setTimeout(() => { dropSign.hidden = true; }, 250);
  });
  document.addEventListener("drop", (e) => {
    if (!holdsFiles(e)) return;
    e.preventDefault();
    dropSign.hidden = true;
    dropped([...e.dataTransfer.files]);
  });
  async function dropped(files) {
    if (document.querySelector("dialog[open]")) return;
    if (files.length > 1) { toast("One file at a time", { error: true }); return; }
    const f = files[0];
    if (!f) return;
    if (!isSheetFile(f)) { keepAside(f); return; }
    if (G.readOnly) { keepAside(f); return; }
    if (emptyBook()) { importHere(f); return; }
    // this sheet's own Excel file, come back: its changes beside it, nothing to ask
    let why = "";
    if (/\.xlsx$/i.test(f.name)) {
      try {
        const res = await fetch(`${X.base}/import?format=xlsx&name=${enc(f.name)}&back=1`, { method: "POST", body: await f.arrayBuffer() }), r = await res.json();
        if (res.ok && r.backTo) { if (r.back) X.cameBack?.(r.back); else toast(backNothing(r)); return; }
        why = (res.ok && r.why) || "";
      } catch {}
    }
    if (!why && (await nextRows(f))) return;
    const a = await confirmDialog({ title: `Import ${f.name}`, body: `${why ? `${why}.` : "This sheet has something in it already."} Put the file in a new tab here, or in a sheet of its own?`, confirm: "New tab here", other: "Sheet of its own" });
    if (a === true) importHere(f); else if (a === "other") keepAside(f);
  }
  // Next month's export of a list that is here: asked, and its new rows go in under it (sheet-add-box.js). False when it is
  // none, or a tab of its own is asked for.
  async function nextRows(f) {
    let r = null;
    try {
      const format = /\.xlsx$/i.test(f.name) ? "xlsx" : /\.tsv$/i.test(f.name) ? "tsv" : "csv", { body, headers } = await (await import("./zip-long.js")).zipLong(await f.arrayBuffer()), res = await fetch(`${X.base}/import?format=${format}&look=1`, { method: "POST", headers, body });
      r = res.ok ? await res.json() : null;
    } catch {}
    if (!r?.tabs?.length) return false;
    const m = await X.adding().catch(() => null), said = await m?.offerFile(X, r.tabs, { name: f.name, more: [["own", "Sheet of its own"], ["tab", "New tab here"]] });
    if (said === "own") keepAside(f); else if (said === "tab") importHere(f);
    return !!said;
  }
  function downloadSeen() {
    const seen = X.seenNow(), cols = G.engine.bounds(G.sid).cols;
    // the file goes without the page's words, so its totals count the rows in it
    const E = X.whose.list().length ? createEngine(asViewed(G.model, G.sid, G.sheet().mine)) : G.engine;
    const body = toDelimited(seen.rows.map((r) => Array.from({ length: cols }, (_, c) => { const sh = E.show(G.sid, r, c); return csvDay(sh) ?? sh.text; })));
    const clean = (s) => String(s).replace(/[\\/:*?"<>|]+/g, "_"), name = `${clean(X.A.title || "Spreadsheet").slice(0, 120)} - ${clean(X.sheetName())} - ${clean(seen.name)}.csv`, a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "text/csv" })); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(`Downloaded ${name}`);
  }
  async function download(format, seen = false) {
    if (format === "seen") return downloadSeen();
    const busy = toast(format === "pdf" ? "Making the PDF…" : "Exporting…", { ms: 60000 });
    try {
      const res = await fetch(`${X.base}/export?format=${format}&sheet=${enc(G.sid)}${seen ? seenQuery() : ""}`);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || res.statusText);
      const m = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get("content-disposition") || "");
      const name = m ? decodeURIComponent(m[1]) : `sheet.${format}`;
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      busy.remove();
      if (!(await files().catch(() => null))?.tellLeft(res, "About this file", "The numbers came along. Good to know before you send it on:")) toast(`Downloaded ${name}`);
    } catch (e) { busy.remove(); toast(`Not exported: ${e.message}`, { error: true }); }
  }
  async function openExport() {
    const seen = X.seenNow(), pdf = !!(await serverInfo()).browser;       // a PDF takes Chrome where OpenRender runs
    const d = document.createElement("dialog");
    d.className = "oa-dialog doc-export";
    d.setAttribute("aria-label", "Export");
    d.innerHTML = `<div class="dx-head"><h2>Export</h2><button type="button" class="icon-btn dx-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dx-sec">Download as</div>
      <button type="button" class="dx-row" data-f="xlsx"><span class="dx-ic dx-xlsx">X</span><span class="dx-label">Excel<span class="dx-note">Every sheet and every row, with formulas and formats${seen ? ". Filters and views stay here" : ""}</span></span>${icon("download", 16)}</button>
      <button type="button" class="dx-row" data-f="pdf" ${pdf ? "" : "disabled"}><span class="dx-ic dx-pdf">PDF</span><span class="dx-label">PDF<span class="dx-note">${pdf ? `“${esc(X.sheetName())}” on one page, as it shows` : "PDF needs Chrome or Chromium where OpenRender runs"}</span></span>${icon("download", 16)}</button>
      <button type="button" class="dx-row" data-f="csv"><span class="dx-ic dx-csv">CSV</span><span class="dx-label">CSV<span class="dx-note">The values of “${esc(X.sheetName())}”${seen ? ", every row in the sheet's order" : ""}</span></span>${icon("download", 16)}</button>
      ${seen ? `<button type="button" class="dx-row" data-f="seen"><span class="dx-ic dx-csv">CSV</span><span class="dx-label">CSV as you see it<span class="dx-note">${esc(seen.says)}</span></span>${icon("download", 16)}</button>` : ""}`;
    document.body.append(d);
    d.querySelector(".dx-close").addEventListener("click", () => d.close());
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); const b = e.target.closest("[data-f]"); if (b) { d.close(); download(b.dataset.f); } });
    d.addEventListener("close", () => { d.remove(); X.focusSink(); });
    d.showModal();
  }
  function exportItems() {
    return [
      { label: "Excel (.xlsx)", icon: "download", onSelect: () => download("xlsx") },
      { label: `PDF (${X.sheetName()})`, icon: "download", onSelect: () => download("pdf") },
      { label: `CSV (${X.sheetName()})`, icon: "download", onSelect: () => download("csv") },
      ...(X.seenNow() ? [{ label: `CSV as you see it (${X.seenNow().name})`, icon: "download", onSelect: downloadSeen }, { label: `PDF as you see it (${X.seenNow().name})`, icon: "download", onSelect: () => download("pdf", true) }] : []),
      X.menus.printItem(),
    ];
  }
  // The rows as you see them, for the server's print page: "0-4,9,12-20", in your order, and what that is called.
  function seenQuery() {
    const seen = X.seenNow();
    if (!seen) return "";
    const runs = [];
    for (const r of seen.rows) { const last = runs.at(-1); if (last && r === last[1] + 1) last[1] = r; else runs.push([r, r]); }
    return `&rows=${enc(runs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(","))}&seen=${enc(seen.name === "filtered" ? "as filtered" : seen.name === "Just you" ? "your own filters and order" : `the view “${seen.name}”`)}`;
  }
  // Print a tab (Cmd+P too): the page a PDF is made from, as you see the tab, in the browser's own print dialog.
  function printTab() {
    document.querySelector("iframe.sx-print")?.remove();
    const f = document.createElement("iframe");
    f.className = "sx-print"; f.setAttribute("aria-hidden", "true"); f.tabIndex = -1;
    f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    f.addEventListener("load", () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { toast("This browser wouldn't print the tab: download it as a PDF instead", { error: true }); } });
    f.src = `${X.base}/export?format=print&sheet=${enc(G.sid)}${seenQuery()}`;
    document.body.append(f);
    toast(`Printing “${X.sheetName()}”${X.seenNow() ? " as you see it" : ""}…`, { ms: 3000 });
  }

  // ---------- find and replace: in this tab, every tab or what is selected; in what cells show and, asked to, in formulas

  let found = { hits: [], opts: {} };      // what the last search gave, and where it looked
  function followFound(trail) {
    for (const h of found.hits) { const an = h.a && followAnchor({ sheet: h.sid, cell: h.a }, trail); if (!an || an.cell === h.a && !an.gone) continue; h.a = an.gone ? null : an.cell; if (h.a) Object.assign(h, parseAddr(h.a)); }
    const { opts } = found;
    for (const s of opts.ranges ? trail : []) if (s.axis && s.sheet === opts.sid) opts.ranges = opts.ranges.map((g) => parseRange(shiftRangeText(rangeText(g), s.axis, s.at, s.count, s.to) || "")).filter(Boolean);
  }
  // Where to look, as the parts of a cells.replace: rows out of sight in a filter are left alone, as by a paste.
  function scopes(opts) {
    if (opts.scope === "sel") return [{ sheet: opts.sid ?? G.sid, range: (opts.ranges || X.selRanges().map(X.clip)).map(rangeText), ...X.hiddenRows(G.sid) }];
    const ids = opts.scope === "all" ? [G.sid, ...G.model.book.sheets.map((s) => s.id).filter((s) => s !== G.sid)] : [G.sid];
    return ids.filter((id) => G.model.sheets[id]).map((id) => ({ sheet: id, ...X.hiddenRows(id) }));
  }
  // the cells selected when the find bar opened: going to a match selects that one, and "Selection" still means these
  let openedOn = null;
  function findOpened(on = { ranges: X.selRanges().map(X.clip), sid: G.sid }) { openedOn = on; }
  function findIn(q, opts = { scope: "all" }) {
    if (opts.scope === "sel") { if (!opts.ranges) { const o = openedOn?.sid === G.sid ? openedOn : { ranges: X.selRanges().map(X.clip), sid: G.sid }; opts.ranges = o.ranges; opts.sid = o.sid; } } else delete opts.ranges;
    const fold = (t) => (opts.matchCase ? t : t.toLowerCase()), needle = fold(q);
    const fits = (t) => !!t && (opts.whole ? fold(t) === needle : fold(t).includes(needle));
    const out = []; let total = 0;
    for (const at of scopes(opts)) {
      const sid = at.sheet, S = G.model.sheets[sid], hits = [], skip = new Set(at.skip || []), gs = at.range?.map((g) => parseRange(g));
      // (what a pivot table or a list of FILTER's fills is found too)
      const more = spilled(G.engine, sid, S).flatMap((f) => { const l = []; for (let r = f.r; r <= f.r2 && l.length < 200000; r++) for (let c = f.c; c <= f.c2; c++) if (r !== f.r || c !== f.c) l.push([addr(r, c), {}]); return l; });
      for (const [a, cell] of more.length ? Object.entries(S.cells).filter(([, x]) => x.f || x.v != null).concat(more) : Object.entries(S.cells)) {
        const p = parseAddr(a);
        if (skip.has(p.r + 1) || (gs && !gs.some((g) => p.r >= g.r1 && p.r <= g.r2 && p.c >= g.c1 && p.c <= g.c2))) continue;
        const t = G.engine.show(sid, p.r, p.c).text;
        // a number is found as it shows (1,200) and as it is typed (1200)
        if (fits(t) || (!cell.f && typeof cell.v === "number" && fits(editText(cell, G.model.book.locale)))) hits.push({ p, a, t });
        else if (opts.formulas && cell.f && fits(cell.f)) hits.push({ p, a, t: cell.f });
      }
      hits.sort((x, y) => x.p.r - y.p.r || x.p.c - y.p.c);
      total += hits.length;
      for (const { a, p, t } of hits.slice(0, 20000)) {
        const h = { sid, a, ...p, label: `${a}: ${t}`, pageName: G.model.book.sheets.length > 1 ? X.sheetName(sid) : null, go: () => { if (!h.a) return; if (G.sid !== sid) X.switchSheet(sid); X.setSel(h.r, h.c); X.reveal(h.r, h.c); },
          box: () => { const o = grid.canvas.getBoundingClientRect(), b = grid.cellBox(h.r, h.c); return h.a && { left: o.left + b.x, top: o.top + b.y, right: o.left + b.x + b.w, bottom: o.top + b.y + b.h }; } };
        out.push(h);
      }
    }
    found = { hits: out, opts };
    if (total > out.length) out.total = total;      // (the bar counts them all, and steps through the first ones)
    return out;
  }
  // The match that comes after another, tab by tab in the order find goes through them.
  const findAfter = (h, was) => (h.sid === was.sid ? h.r > was.r || (h.r === was.r && h.c > was.c) : false);
  // One match or all of them, as one step back -> how many were changed, or null when nothing may be.
  async function replaceIn(q, words, all, hit, opts = {}) {
    if (G.readOnly) { toast("This sheet can't be edited here", { error: true }); return null; }
    if (!all && !hit.a) return 0;       // its row or column is gone
    const still = X.still(), how = { op: "cells.replace", find: q, replace: words, in: opts.formulas ? "both" : "values", ...(opts.matchCase ? { matchCase: true } : {}), ...(opts.whole ? { whole: true } : {}) };
    const ops = all ? scopes(opts).map((at) => ({ ...how, ...at })) : [{ ...how, sheet: hit.sid, range: hit.a }];
    const found = ops.map((op) => replacements(G.model, op)), list = found.flatMap((f) => f.list), kept = found.flatMap((f) => f.kept);
    const said = kept.length ? ` ${kept.length === 1 ? `The formula in ${kept[0]} was` : `${kept.length} formulas were`} left as ${kept.length === 1 ? "it is: it" : "they are: they"} wouldn't work any more.` : "";
    if (!list.length) { if (said) toast(said.trim()); return 0; }
    if (list.some((x) => { const p = parseAddr(x.a); return X.isProtected(p.r, p.c, x.sid); }) && !(await confirmDialog({ title: "Change protected cells?", body: "Some of these cells are protected so they are not changed by mistake.", confirm: "Change them" }) && still())) return null;
    const out = X.apply(ops.filter((op, i) => found[i].list.length));
    if (!out) return null;
    const n = list.reduce((s, x) => s + x.n, 0);
    if (all) X.undoToast(`Replaced ${n.toLocaleString("en-US")} in ${list.length.toLocaleString("en-US")} cell${list.length === 1 ? "" : "s"}.${said}`);
    return n;
  }

  // ---------- what the page tells us

  function place() { placeCharts(); placeTables(); X.sources.place(); X.whose.place(); placeCard(); }
  // The charts are drawn again in a task of their own, right after: taking in a change and drawing a chart of thousands
  // of rows each stay short enough not to stop a scroll, and changes that come together draw once.
  let chartsSoon = null;
  function changed(ch) {
    tidy.changed();
    dirty = dirty || !!(ch && (ch.cells?.size || ch.structure?.size || ch.layout?.size || ch.book));
    if (!chartsSoon) chartsSoon = setTimeout(() => { chartsSoon = null; renderCharts(); }, 0);
    placeTables(); X.sources.place(); X.whose.place();
  }
  function sheetShown() { tidy.changed(); dirty = true; chartSel = null; renderCharts(); placeTables(); X.sources.place(); X.whose.place(); if (cardFor) { renderCard(); placeCard(); } }
  function selChanged() { if (chartSel) { chartSel = null; for (const o of els.values()) o.el.classList.remove("on"); } }
  function escape() { if (!card.hidden) closeCard(); if (chartSel) selChanged(); }
  // Delete or ⌘C on a selected chart
  document.addEventListener("keydown", (e) => {
    if (!chartSel || G.editing || document.activeElement?.closest?.("input, textarea:not(.sx-sink), select, dialog")) return;
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); e.stopImmediatePropagation(); removeChart(chartSel); }
  }, true);
  function copySelected() { if (!chartSel) return false; copyChart(chartSel); return true; }

  new MutationObserver(() => { dirty = true; renderCharts(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { dirty = true; renderCharts(); });

  renderCharts();
  return {
    place, changed, moved, sheetShown, selChanged, escape, cellClicked, copySelected,
    showChart: (id) => { selectChart(id); bringChart(id); }, bringChart, chartBox, addChart, putChart, changeChart, commentOn, openThread, openPanel, closePanel, threadsLoaded: () => { rebuildMarks(); renderPanel(); },
    openHistory, loadHistory, historySoon, versionClosed, cellHistory, importFile, openExport, exportItems, printTab, dropped, findIn, findOpened, findAfter, replaceIn,
  };
}
