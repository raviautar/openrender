// A chart on a slide, made by hand: the toolbar's Chart puts one on the slide and opens this editor, where its kind, its
// title and its numbers are typed in a small table (first row: the names; first column: the labels). A chart is a drawn
// <svg> with its numbers in data-oa-chart, as an agent's and an imported one are (skills/slides: Charts), so PowerPoint
// out makes it a real chart with its data, and an agent can read it and draw it again. The cells as typed are kept too
// (rows), so "$1,200" and "12%" come back as they were.
//
// chartSpec(rows, {type, title}) -> what data-oa-chart holds; chartHtml(spec, box, look) -> the <svg>; specOf(attr) reads
// it back. Runs in Node and in the browser; only openChartEditor needs a page.

import { chartSvg, seriesColours, PALETTE } from "./chart-draw.js";
import { inSystem, withValues } from "./chart-system.js";
import { chartNumbers } from "./doc-art.js";
import { picksWhole } from "./chart-cells.js";

export const SLIDE_CHART_KINDS = [["bar", "Column"], ["column", "Bar"], ["stacked", "Stacked column"], ["line", "Line"], ["area", "Area"], ["pie", "Pie"]];
const KINDS = new Set(SLIDE_CHART_KINDS.map(([k]) => k));
export const START_ROWS = [["", "Value"], ["A", "4"], ["B", "7"], ["C", "5"]];
const MAX_ROWS = 60, MAX_COLS = 12;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const one = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

// The rows as typed, cut to size, every row as long as the longest; empty rows and columns at the end left out.
export function tidyRows(rows) {
  let r = (Array.isArray(rows) ? rows : []).slice(0, MAX_ROWS + 1).map((x) => (Array.isArray(x) ? x : []).slice(0, MAX_COLS + 1).map((v) => String(v ?? "").slice(0, 200)));
  while (r.length && r.at(-1).every((v) => !v.trim())) r.pop();
  let n = r.reduce((m, x) => Math.max(m, x.length), 0);
  while (n > 0 && r.every((x) => !String(x[n - 1] ?? "").trim())) n--;
  return r.map((x) => Array.from({ length: n }, (_, k) => x[k] ?? ""));
}

// What data-oa-chart holds: {type, title, values?: true (written on the chart), labels, series: [{name, values, unit}], unit, rows}. null when nothing in it is a number.
export function chartSpec(rows, { type = "bar", title = "", values = false } = {}) {
  const t = KINDS.has(type) ? type : "bar", r = tidyRows(rows);
  const d = chartNumbers({ type: t, rows: r });
  if (!d.ys.length) return null;
  return { type: t, title: one(title).slice(0, 200), ...(values ? { values: true } : {}), labels: d.labels, series: d.ys.map((s) => ({ name: s.name, values: s.values, ...(s.unit ? { unit: s.unit } : {}) })), ...(d.unit ? { unit: d.unit } : {}), rows: r };
}

// A number back as a cell: 0.58 in % is "58%", 1200 in $ is "$1200".
const cellOf = (v, unit) => (v == null || !Number.isFinite(Number(v)) ? "" : unit === "%" ? `${Math.round(Number(v) * 1e6) / 1e4}%` : unit ? `${Number(v) < 0 ? "-" : ""}${unit}${Math.abs(Number(v))}` : String(v));
const sameNumbers = (a, b) => a.length === b.length && a.every((s, i) => s.values.length === b[i].values.length && s.values.every((v, k) => (v == null ? b[i].values[k] == null : Math.abs(v - (b[i].values[k] ?? NaN)) < 1e-9)));

// The spec on an element, or null, with the cells the editor shows. The cells as typed when they still give its numbers;
// else (an agent's chart, an imported one, or one an agent drew again) the cells from its numbers.
export function specOf(attr) {
  let c;
  try { c = JSON.parse(attr); } catch { return null; }
  if (!c || !Array.isArray(c.series) || !Array.isArray(c.labels)) return null;
  const series = c.series.map((s) => ({ name: String(s?.name ?? ""), values: Array.isArray(s?.values) ? s.values : [], unit: s?.unit ?? c.unit ?? "" }));
  const typed = Array.isArray(c.rows) && c.rows.length ? tidyRows(c.rows) : null;
  const fromTyped = typed && chartSpec(typed, { type: c.type });
  const rows = fromTyped && sameNumbers(fromTyped.series, series) && fromTyped.labels.join("\n") === c.labels.map(String).join("\n") ? typed
    : [["", ...series.map((s) => s.name)], ...c.labels.map((l, i) => [String(l ?? ""), ...series.map((s) => cellOf(s.values[i], s.unit))])];
  return { type: KINDS.has(c.type) ? c.type : "bar", title: String(c.title || ""), values: !!c.values, rows, kept: c };
}

const alt = (spec) => `${spec.title || "Chart"}: ${spec.series.map((s) => `${s.name} ${spec.labels.map((l, i) => `${l} ${s.values[i] ?? "none"}`).join(", ")}`).join("; ")}`.slice(0, 600);

// The <svg> for a slide, at box {x, y, w, h} in the slide's pixels. It is drawn smaller and shown at the box's size (k),
// so its words read on a slide as a sheet's do on a screen. look: {ink, muted, line, font}.
export function chartHtml(spec, box, look = {}) {
  spec = inSystem(spec, look, PALETTE);
  const k = Math.max(1, (look.slideW || 1920) / 720);
  const w = Math.round(Math.max(120, box.w)), h = Math.round(Math.max(80, box.h));
  const d = { labels: spec.labels, series: spec.series, unit: spec.unit || "" };
  const inner = chartSvg({ type: spec.type, title: spec.title, values: spec.values, ...(spec.legend != null ? { legend: spec.legend } : {}), quiet: true }, d, { w: Math.round(w / k), h: Math.round(h / k), ink: look.ink || "#152038", muted: look.muted || "#5b6886", line: look.line || "#dbe4f3", font: look.font || "Public Sans, system-ui, sans-serif", colours: seriesColours(spec, look) });
  const style = `position: absolute; left: ${Math.round(box.x)}px; top: ${Math.round(box.y)}px; width: ${w}px; height: ${h}px`;
  return inner.replace(/^<svg ([^>]*?)width="[^"]*" height="[^"]*"/, (m, a) => `<svg ${a}role="img" aria-label="${esc(alt(spec))}" data-oa-chart="${esc(JSON.stringify(spec))}" style="${style}"`);
}

// The theme's colours and font, from theme.css's text; on a dark slide, light words.
export function lookOf(css, bg) {
  const v = (n) => new RegExp(`--${n}\\s*:\\s*([^;]+);`).exec(String(css || ""))?.[1]?.trim();
  const dark = /^#[0-9a-f]{6}$/i.test(bg || "") && (() => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16)); return 0.299 * r + 0.587 * g + 0.114 * b < 110; })();
  const hex = (s) => (/^#[0-9a-f]{3,8}$/i.test(s || "") ? s : null);
  // bg: what the chart sits on, for the editor's preview
  // (accent: a chart that follows the deck draws its first series in it)
  const acc = hex(v("accent")) ? { accent: hex(v("accent")) } : {};
  return dark ? { ink: "#f4f6fb", muted: "#c9cfdc", line: "#555b66", font: v("font") || undefined, bg, dark: true, ...acc }
    : { ink: hex(v("ink")) || "#152038", muted: hex(v("ink-2")) || "#5b6886", line: hex(v("line")) || "#dbe4f3", font: v("font") || undefined, bg: hex(bg) || hex(v("bg")) || "#ffffff", ...acc };
}

// ---------- the editor (a page only)

// The editor, over the page: kind, title and the table, with the chart drawn as it is typed. done(spec) when Done is
// pressed with numbers in it; nothing when it is put away.
// keep: what the chart keeps of its own (a new one follows the deck's colours), so the preview is drawn as it will be.
// sheets (the page's): {list() -> [{id, title}], tabs(id) -> [{id, name, used}], link(sheet, tab, range) -> {rows, to} | {gone
// | lost}} gives From a sheet: one of his sheets and a range, its numbers in the table and the chart linked to it, as an
// agent's chart from a sheet is (spec.from, chart-from.js): told when the sheet changes, drawn again from it. from: the link
// it has now. Typing a number in the table unlinks it (the numbers are his then).
export function openChartEditor({ type = "bar", title = "", values = false, rows = START_ROWS, look = {}, keep = { deck: true }, sheets = null, from = null, done }) {
  const open = document.querySelector("dialog.chart-edit[open]");
  if (open) return open;      // pressed again while this part was still loading: one editor, not one over the other
  const dlg = document.createElement("dialog");
  dlg.className = "oa-dialog chart-edit";
  dlg.setAttribute("aria-label", "Chart");
  let R = tidyRows(rows).length ? tidyRows(rows) : START_ROWS.map((r) => r.slice());
  let kind = KINDS.has(type) ? type : "bar";
  dlg.innerHTML = `
    <form method="dialog">
      <h2>Chart</h2>
      <div class="ce-kinds" role="radiogroup" aria-label="Kind of chart">${SLIDE_CHART_KINDS.map(([k, l]) => `<button type="button" role="radio" data-k="${k}">${l}</button>`).join("")}</div>
      <label class="ce-title">Title <input name="title" autocomplete="off" placeholder="What the chart shows"></label>
      <label class="ce-values"><input type="checkbox" name="values"> Values on the chart</label>
      <div class="ce-body"><div class="ce-grid" role="grid" aria-label="The chart's numbers"></div><div class="ce-look" aria-hidden="true"></div></div>
      <p class="ce-hint">First row: the names. First column: the labels. Paste a block from a sheet into a cell to fill from there.</p>
      <div class="ce-more"><button type="button" class="btn" data-a="row">Add row</button><button type="button" class="btn" data-a="col">Add column</button>${sheets ? '<button type="button" class="btn" data-a="from" aria-expanded="false">From a sheet</button>' : ""}<span class="ce-say" role="status"></span></div>
      <div class="ce-from" hidden><label>Sheet <select name="sheet" aria-label="Sheet"></select></label><label>Tab <select name="tab" aria-label="Tab"></select></label><label>Cells <input name="range" autocomplete="off" spellcheck="false" placeholder="A1:C7" aria-label="Cells"></label><button type="button" class="btn primary" data-a="link">Use</button></div>
      <p class="ce-linked" role="status" hidden></p>
      <div class="actions"><button type="button" class="btn" data-a="cancel">Cancel</button><button type="submit" class="btn primary" data-a="done">Done</button></div>
    </form>`;
  document.body.append(dlg);
  const $ = (s) => dlg.querySelector(s);
  const ti = $('input[name="title"]'), grid = $(".ce-grid"), look_ = $(".ce-look"), say = $(".ce-say");
  const fromRow = $(".ce-from"), linkedSay = $(".ce-linked"), selSheet = $('select[name="sheet"]'), selTab = $('select[name="tab"]'), rangeIn = $('input[name="range"]');
  let linked = from && typeof from === "object" && from.sheet && from.range ? from : null, names = new Map(), tabs = [];
  const where = (f) => `${names.get(f.sheet) || "a sheet"}${f.tab ? ` (${tabs.find((t) => t.id === f.tab)?.name || f.tab})` : ""}, ${f.range.replace(/,/g, ", ")}`;
  const drawLinked = () => {
    linkedSay.hidden = !linked;
    linkedSay.innerHTML = linked ? `Linked to ${esc(where(linked))}: it follows the sheet. <button type="button" class="linklike" data-a="unlink">Unlink</button>` : "";
  };
  const loadTabs = async (id, keepRange) => {
    tabs = await sheets.tabs(id).catch(() => []);
    selTab.innerHTML = tabs.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("");
    if (linked?.sheet === id && linked.tab) selTab.value = linked.tab;
    if (!keepRange) rangeIn.value = tabs.find((t) => t.id === selTab.value)?.used || "";
  };
  async function openFrom() {
    const b = $('[data-a="from"]');
    fromRow.hidden = !fromRow.hidden;
    b.setAttribute("aria-expanded", String(!fromRow.hidden));
    if (fromRow.hidden || selSheet.options.length) return;
    const list = await sheets.list().catch(() => []);
    names = new Map(list.map((s) => [s.id, s.title]));
    if (!list.length) { say.textContent = "No sheets here yet: make one, then link its cells."; fromRow.hidden = true; return; }
    selSheet.innerHTML = list.map((s) => `<option value="${esc(s.id)}">${esc(s.title)}</option>`).join("");
    if (linked && names.has(linked.sheet)) { selSheet.value = linked.sheet; rangeIn.value = linked.range; }
    await loadTabs(selSheet.value, !!linked);
    rangeIn.focus();
  }
  async function useSheet() {
    const sheet = selSheet.value, tab = selTab.value || null, range = rangeIn.value.replace(/\s+/g, "").toUpperCase();
    if (!sheet || !/^[A-Z]+\d+(:[A-Z]+\d+)?(,[A-Z]+\d+(:[A-Z]+\d+)?)*$/.test(range)) { say.textContent = "Cells as A1:C7, or A1:A7,C1:C7 side by side."; rangeIn.focus(); return; }
    say.textContent = "Reading the sheet…";
    let r;
    try { r = await sheets.link(sheet, tab, range); } catch (e) { say.textContent = `Couldn't read it: ${e.message}`; return; }
    if (r.gone || r.lost) { say.textContent = r.gone ? "Those cells are gone from the sheet." : r.lost; return; }
    const got = tidyRows(r.rows);
    if (!chartSpec(got, { type: kind })) { say.textContent = "Nothing in those cells is a number: the first row names the lines, the first column labels the points."; return; }
    R = got.slice(0, MAX_ROWS + 1).map((x) => x.slice(0, MAX_COLS + 1));
    linked = r.to;
    if (!ti.value.trim()) ti.value = names.get(sheet) || "";
    fromRow.hidden = true;
    $('[data-a="from"]').setAttribute("aria-expanded", "false");
    drawGrid(); drawLook(); drawLinked();
  }
  const unlink = (why) => { if (!linked) return; linked = null; drawLinked(); if (why) say.textContent = why; };
  if (sheets && linked) sheets.list().then((list) => { names = new Map(list.map((s) => [s.id, s.title])); return linked?.tab ? sheets.tabs(linked.sheet) : []; }).then((t) => { tabs = t || []; drawLinked(); }).catch(() => {});
  selSheet.addEventListener("change", () => loadTabs(selSheet.value, false));
  selTab.addEventListener("change", () => { rangeIn.value = tabs.find((t) => t.id === selTab.value)?.used || rangeIn.value; });
  rangeIn.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); useSheet(); } });
  if (look?.bg) look_.style.background = look.bg;   // the slide's own, so its words show as they will
  ti.value = title;
  const vals = $('input[name="values"]');
  vals.checked = !!values;
  vals.addEventListener("change", () => drawLook());
  const drawKinds = () => { for (const b of dlg.querySelectorAll("[data-k]")) b.setAttribute("aria-checked", String(b.dataset.k === kind)); };
  const go = (r, c) => { const to = grid.querySelector(`[data-r="${r}"][data-c="${c}"]`); to?.focus(); to?.select(); return to; };
  picksWhole(grid);
  function drawGrid(focus) {
    const n = R.reduce((m, x) => Math.max(m, x.length), 0);
    grid.style.gridTemplateColumns = `repeat(${n}, minmax(64px, 1fr))`;
    grid.innerHTML = R.map((row, i) => Array.from({ length: n }, (_, k) => `<input data-r="${i}" data-c="${k}" value="${esc(row[k] ?? "")}" aria-label="${i === 0 ? (k === 0 ? "Corner" : `Name of column ${k}`) : k === 0 ? `Label of row ${i}` : `Row ${i}, column ${k}`}"${i === 0 || k === 0 ? ' class="head"' : ""} autocomplete="off">`).join("")).join("");
    if (focus) go(...focus);
  }
  function drawLook() {
    const spec = chartSpec(R, { type: kind, title: ti.value, values: vals.checked });
    say.textContent = spec ? "" : "Type a number in it to see the chart.";
    look_.innerHTML = spec ? withValues(chartHtml({ ...spec, ...keep }, { x: 0, y: 0, w: 900, h: 520 }, { ...look, slideW: 1800 }), look).replace(/ style="[^"]*"/, ' style="width: 100%; height: auto"') : "";
    $('[data-a="done"]').disabled = !spec;
  }
  grid.addEventListener("input", (e) => { const t = e.target; R[+t.dataset.r][+t.dataset.c] = t.value; unlink("Unlinked: these numbers are yours now, not the sheet's."); drawLook(); });
  // A block pasted from a sheet (tabs and lines): from this cell on, the table grows to hold it.
  grid.addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text/plain") || "";
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    unlink("Unlinked: these numbers are yours now, not the sheet's.");
    let r0 = +e.target.dataset.r, c0 = +e.target.dataset.c;
    const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n").map((l) => l.split("\t"));
    // A block with its names on top: onto the table as it came (the example in it), or into the first row of numbers, it
    // is the whole table, its names the table's names, not a row of labels with no numbers.
    const num = (v) => /^[-−(]?[^\d-]{0,3}[\d.,]+[^\d]{0,3}\)?$/.test(String(v).trim());
    const named = lines.length > 1 && lines[0].slice(1).every((v) => !num(v)) && lines.slice(1).some((l) => l.slice(1).some(num));
    const example = JSON.stringify(R) === JSON.stringify(START_ROWS);
    if (example) { R = []; r0 = 0; c0 = 0; }
    else if (named && r0 === 1 && c0 === 0) r0 = 0;
    lines.forEach((l, i) => l.forEach((v, k) => { const r = r0 + i, c = c0 + k; if (r > MAX_ROWS || c > MAX_COLS) return; while (R.length <= r) R.push([]); R[r][c] = v.trim(); }));
    R = R.map((x) => x.slice()); const n = R.reduce((m, x) => Math.max(m, x.length), 0); R = R.map((x) => Array.from({ length: n }, (_, k) => x[k] ?? ""));
    drawGrid([r0, c0]); drawLook();
  });
  // Return goes down a row (a new one at the end), as in a sheet.
  grid.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    const r = +e.target.dataset.r + (e.shiftKey ? -1 : 1), c = +e.target.dataset.c;
    if (r < 0) return;
    if (r >= R.length && R.length <= MAX_ROWS) { R.push(R[0].map(() => "")); drawGrid([r, c]); return; }
    go(r, c);
  });
  dlg.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.k) { kind = b.dataset.k; drawKinds(); drawLook(); return; }
    if (b.dataset.a === "row" && R.length <= MAX_ROWS) { R.push(R[0].map(() => "")); drawGrid([R.length - 1, 0]); }
    else if (b.dataset.a === "col" && R[0].length <= MAX_COLS) { R = R.map((x) => [...x, ""]); drawGrid([0, R[0].length - 1]); }
    else if (b.dataset.a === "cancel") dlg.close();
    else if (b.dataset.a === "from") openFrom();
    else if (b.dataset.a === "link") useSheet();
    else if (b.dataset.a === "unlink") unlink("Unlinked: the chart keeps these numbers.");
  });
  ti.addEventListener("input", drawLook);
  dlg.addEventListener("submit", (e) => {
    e.preventDefault();
    const spec = chartSpec(R, { type: kind, title: ti.value, values: vals.checked });
    if (!spec) return;
    if (document.activeElement === rangeIn) return;   // Return in the cells box is Use, not Done
    dlg.close();
    done?.(linked ? { ...spec, from: linked } : spec);
  });
  dlg.addEventListener("close", () => dlg.remove());
  drawKinds(); drawGrid(); drawLook(); drawLinked();
  dlg.showModal();
  if (!go(1, 0)) ti.focus();
  return dlg;
}
