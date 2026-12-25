// OpenRender sheet page: pivot tables. The cell menu's "Pivot table" finds the block of data around the cell
// (leaving out a Total row under it), adds a sheet "Pivot table" after this one with one PIVOT formula in A1 and
// opens the panel. The panel (Rows, Columns, Values, Filters, as Claude's sheets have them) rewrites that formula on
// every change, as one pivot.update op, so the person, the agent and the undo stack all see one edit.

import { icon, esc, toast } from "./ui.js";
import { parseAddr, addr, parseRange, rangeText, sheetRef } from "./sheet-formula.js";
import { regionAround, lastDataRow } from "./sheet-ops.js";
import { pivotsOn } from "./sheet-pivots-on.js";
import { tableFrom } from "./sheet-table.js";
import { isPivotFormula, PIVOT_BY } from "./sheet-pivot.js";
import { isDateFormat } from "./sheet-format.js";

const ORDER = [["asc", "Ascending"], ["desc", "Descending"]];
const SORT = [["", "Don't sort"], ["asc", "Ascending"], ["desc", "Descending"]];
const DATES = [["", "Each date"], ["week", "By week"], ["month", "By month"], ["quarter", "By quarter"], ["year", "By year"]];
const opt = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(cur ?? "") === v ? "selected" : ""}>${esc(l)}</option>`).join("");

// A first pivot of block g (its names in its first row): rows by the column of words filled in everywhere that repeats
// most (Room, not Name, nor Paid with its empty cells),
// values the sum of the column of amounts that matters most (money, and worked out by a formula: Cost, not Per night),
// never a sum of dates; the rows counted when there are no amounts. value, fmtOf, cell: (r, c).
export function guessPivot(g, value, fmtOf, cell) {
  const head = (c) => { const v = value(g.r1, c); return v == null || v === "" ? null : String(v); };
  const cols = [];
  for (let c = g.c1; c <= g.c2; c++) {
    if (head(c) == null) continue;
    let nums = 0, words = 0, dates = 0, money = 0, formulas = 0;
    const seen = new Set();
    for (let r = g.r1 + 1; r <= g.r2; r++) {
      const v = value(r, c);
      if (v == null || v === "") continue;
      if (typeof v === "number") { nums++; const f = fmtOf(r, c) || ""; if (isDateFormat(f)) dates++; else if (/[$€£¥]/.test(f)) money++; }
      else { words++; seen.add(String(v).toLowerCase()); }
      if (cell(r, c)?.f) formulas++;
    }
    cols.push({ c, name: head(c), nums, words, dates, money, formulas, distinct: seen.size });
  }
  const n = g.r2 - g.r1;
  const wordy = cols.filter((x) => x.words > x.nums);
  const grouping = wordy.filter((x) => x.distinct > 1 && x.distinct < x.words).sort((a, b) => (a.words < n * 0.9) - (b.words < n * 0.9) || a.distinct - b.distinct || a.c - b.c)[0] || wordy[0] || cols[0];
  const amounts = cols.filter((x) => x.nums > x.words && x.dates < x.nums / 2 && x !== grouping).map((x) => ({ ...x, score: (x.money >= x.nums / 2 ? 2 : 0) + (x.formulas >= x.nums / 2 ? 1 : 0) })).sort((a, b) => b.score - a.score || a.c - b.c);
  const rows = grouping ? [grouping.name] : [];
  const values = amounts.length ? [{ field: amounts[0].name, by: "sum" }] : grouping && n > 0 ? [{ field: grouping.name, by: "counta" }] : [];
  return { rows, values };
}

export function createPivotPanel(X) {
  const { G, apply } = X;
  let el = null;          // the panel
  let at = null;          // {sid, a}: the pivot it edits
  let onChange = null;    // the panel as last drawn handles its changes

  // whether a table in its data is filtered, for everyone or for who looks
  function filtersOver({ s, g }) {
    const S = G.model.sheets[s.id], on = (x) => !!x && (!!x.query || Object.keys(x.filters || {}).length > 0);
    return (S?.tables || []).some((t) => { const b = parseRange(t.range); return b && b.r1 <= g.r2 && b.r2 >= g.r1 && b.c1 <= g.c2 && b.c2 >= g.c1 && (on(t) || on(S.mine?.tables?.[t.id])); });
  }

  // ---------- making one

  function make() {
    const S = G.sheet();
    const s = G.model.book.sheets.find((x) => x.id === G.sid);
    // the whole table the cell is in, from its names row, past an empty row and subtotals (viewer/sheet-table.js)
    let g = tableFrom(G.engine, G.sid, S, G.sel.r, G.sel.c) || regionAround(S, G.sel.r, G.sel.c);
    if (g.r2 <= g.r1) { toast("Click a cell in a block of data with a header row to make a pivot table from it"); return; }
    g = { ...g, r2: lastDataRow(S, g, g.r1 + 1) };
    const { rows, values } = guessPivot(g, (r, c) => G.engine.value(G.sid, r, c), (r, c) => G.engine.fmtOf(G.sid, r, c), (r, c) => S.cells[addr(r, c)]);
    if (!rows.length && !values.length) { toast("The block needs a header row: a name over each column"); return; }
    const out = apply([{ op: "pivot.add", from: `${sheetRef(s.name)}!${rangeText(g)}`, rows, values }]);
    if (!out) return;
    const r = out.results[0];
    X.switchSheet(r.sheet);
    open(r.sheet, "A1");
    X.undoToast("Pivot table added");
  }

  // ---------- finding one

  // the pivot whose result holds this cell, or null
  function pivotAt(sid, r, c) {
    const cell = G.model.sheets[sid]?.cells[addr(r, c)];
    if (isPivotFormula(cell?.f)) return { sid, a: addr(r, c) };
    const sp = G.engine.spillAt(sid, r, c);
    if (sp && isPivotFormula(sp.f)) return { sid, a: addr(sp.r, sp.c) };
    return null;
  }
  function clicked(r, c) {
    const p = pivotAt(G.sid, r, c);
    if (p) open(p.sid, p.a);
  }
  function current() {
    if (!at) return null;
    return pivotsOn(G.model, G.engine, at.sid).find((p) => p.at === at.a) || null;
  }

  // ---------- the panel

  function open(sid, a) {
    at = { sid, a };
    if (!el) {
      el = document.createElement("aside");
      el.className = "sx-pivot";
      el.setAttribute("aria-label", "Pivot table");
      document.body.append(el);
      el.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === "Escape") close(); if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type === "text") e.target.blur(); });
      el.addEventListener("pointerdown", (e) => e.stopPropagation());
      el.addEventListener("change", (e) => onChange?.(e));
    }
    render();
  }
  function close() { el?.remove(); el = null; at = null; X.focusSink?.(); }

  // what the panel shows, as pivot.update takes it
  function state(p) { return { rows: p.rows.map((x) => ({ ...x })), cols: p.cols.map((x) => ({ ...x })), values: p.values.map((x) => ({ ...x })), filters: p.filters.map((x) => ({ ...x })) }; }
  function write(next, extra = {}) {
    if (G.readOnly) return;
    const clean = (list, keys) => list.map((x) => { const o = { field: x.field }; for (const k of keys) if (x[k] != null && x[k] !== "") o[k] = x[k]; return o; });
    const op = { op: "pivot.update", sheet: at.sid, at: at.a, rows: clean(next.rows, ["order", "heading", "group"]), cols: clean(next.cols, ["order", "group"]), values: clean(next.values, ["by", "sort", "heading"]), filters: clean(next.filters, ["keep", "match"]), ...extra };
    if (!op.rows.length && !op.values.length && !op.cols.length) { toast("A pivot table keeps at least one field in Rows or Values"); render(); return; }
    if (apply([op])) render();
    else render();
  }

  // the distinct values of a source column, as shown
  function valuesOf(p, field) {
    const i = p.names.findIndex((n) => n === field);
    if (i < 0) return [];
    const { s, g } = p.source;
    const c = g.c1 + i;
    const seen = new Map();
    for (let r = g.r1 + 1; r <= g.r2; r++) {
      const v = G.engine.value(s.id, r, c);
      const k = v == null || v === "" ? "" : typeof v === "string" ? "s:" + v.toLowerCase() : typeof v + ":" + v;
      if (!seen.has(k)) seen.set(k, { v: v == null ? "" : v, text: v == null || v === "" ? "(Blank)" : G.engine.show(s.id, r, c).text });
    }
    return [...seen.values()].sort((x, y) => (x.v === "" ? 1 : y.v === "" ? -1 : typeof x.v === "number" && typeof y.v === "number" ? x.v - y.v : String(x.text).localeCompare(String(y.text), undefined, { numeric: true })));
  }
  const same = (a, b) => (typeof a === "string" && typeof b === "string" ? a.toLowerCase() === b.toLowerCase() : a === b);

  function render() {
    if (!el) return;
    const p = current();
    if (!p) { close(); return; }
    const S = state(p);
    const fieldSel = (name, cur) => `<select data-k="${name}" aria-label="Field">${p.names.map((n) => `<option ${n === cur ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
    const minus = (k) => `<button type="button" class="icon-btn sm" data-del="${k}" aria-label="Remove" data-tip="Remove">${icon("minus", 15)}</button>`;
    const plus = (k, off = false) => `<button type="button" class="icon-btn sm" data-add="${k}" aria-label="Add" data-tip="Add" ${off || G.readOnly ? "disabled" : ""}>${icon("plus", 15)}</button>`;
    const src = p.source;
    // a field of dates can go by week, month, quarter or year
    const dated = (name) => { const { s, g } = src, c = g.c1 + p.names.indexOf(name); if (c < g.c1) return false; for (let r = g.r1 + 1; r <= Math.min(g.r2, g.r1 + 20); r++) { const sh = G.engine.show(s.id, r, c); if (sh.value != null && sh.value !== "") return typeof sh.value === "number" && isDateFormat(sh.fmt); } return false; };
    const datesSel = (k, f) => (f.group || dated(f.field) ? `<label>Dates<select data-k="${k}.group">${opt(DATES, f.group || "")}</select></label>` : "");
    const rowsHtml = S.rows.map((f, i) => `<div class="pv-field"><div class="pv-line">${fieldSel(`rows.${i}.field`, f.field)}${minus(`rows.${i}`)}</div>
      ${datesSel(`rows.${i}`, f)}<label>Order<select data-k="rows.${i}.order">${opt(ORDER, f.order || "asc")}</select></label>
      <label>Heading<input type="text" data-k="rows.${i}.heading" value="${esc(f.heading || "")}" spellcheck="false"></label></div>`).join("");
    const colsHtml = S.cols.map((f, i) => `<div class="pv-field"><div class="pv-line">${fieldSel(`cols.${i}.field`, f.field)}${minus(`cols.${i}`)}</div>
      ${datesSel(`cols.${i}`, f)}<label>Order<select data-k="cols.${i}.order">${opt(ORDER, f.order || "asc")}</select></label></div>`).join("");
    const valsHtml = S.values.map((f, i) => `<div class="pv-field"><div class="pv-line">${fieldSel(`values.${i}.field`, f.field)}${minus(`values.${i}`)}</div>
      <label>Summarise by<select data-k="values.${i}.by">${opt(PIVOT_BY, f.by === "count" ? "counta" : f.by)}</select></label>
      <label>Sort rows by this<select data-k="values.${i}.sort">${opt(SORT, f.sort || "")}</select></label>
      <label>Heading<input type="text" data-k="values.${i}.heading" value="${esc(f.heading || "")}" spellcheck="false"></label></div>`).join("")
      + (S.cols.length ? `<p class="pv-note">With a field in Columns, a pivot table shows only one value.</p>` : "");
    const filtHtml = S.filters.map((f, i) => {
      const list = valuesOf(p, f.field);
      const kept = (x) => !f.keep || f.keep.some((k) => same(k, x.v));
      const n = list.filter(kept).length;
      return `<div class="pv-field"><div class="pv-line">${fieldSel(`filters.${i}.field`, f.field)}${minus(`filters.${i}`)}</div>
        <select data-k="filters.${i}.mode" aria-label="How to filter">${opt([["keep", "Keep selected values"], ["match", "Keep values that match"]], f.match != null && !f.keep ? "match" : "keep")}</select>
        ${f.match != null && !f.keep ? `<input type="text" data-k="filters.${i}.match" value="${esc(f.match)}" placeholder="A condition, like >=10 or M*" spellcheck="false" aria-label="Condition">`
        : `<select data-k="filters.${i}.all" aria-label="Which values">${opt([["all", "All values"], ["some", n === list.length ? "Some values" : `${n} of ${list.length} values`]], n === list.length ? "all" : "some")}</select>
        ${list.length ? `<div class="pv-vals" role="group" aria-label="Values to keep"><label class="ck"><input type="checkbox" data-all="${i}" ${n === list.length ? "checked" : ""}>Select all</label>
        ${list.map((x, j) => `<label class="ck"><input type="checkbox" data-val="${i}.${j}" ${kept(x) ? "checked" : ""}>${esc(x.text)}</label>`).join("")}</div>` : ""}`}
      </div>`;
    }).join("");
    const scroll = el.querySelector(".pv-body")?.scrollTop || 0;
    el.innerHTML = `<div class="dp-head"><span class="title">Pivot table</span><span class="grow"></span><button type="button" class="icon-btn" data-x aria-label="Close">${icon("x", 16)}</button></div>
      <div class="pv-body">
        <div class="pv-data"><span>Data:</span><input type="text" data-k="from" value="${esc(`${src.s.name}, ${rangeText(src.g)}`)}" spellcheck="false" aria-label="Data range" ${G.readOnly ? "readonly" : ""}></div>
        ${filtersOver(src) ? `<p class="pv-note">Counts every row, also the ones a filter hides.</p>` : ""}
        <section><div class="pv-sec"><span>Rows</span>${plus("rows")}</div>${rowsHtml}</section>
        <section><div class="pv-sec"><span>Columns</span>${plus("cols", S.cols.length >= 1)}</div>${colsHtml}</section>
        <section><div class="pv-sec"><span>Values</span>${plus("values", S.cols.length && S.values.length >= 1)}</div>${valsHtml}</section>
        <section><div class="pv-sec"><span>Filters</span>${plus("filters")}</div>${filtHtml}</section>
        ${p.error ? `<p class="pv-note err">${esc(p.error === "#SPILL!" ? "Something is in the way of the pivot table: clear the cells below and to the right of it." : p.error)}</p>` : ""}
      </div>`;
    el.querySelector(".pv-body").scrollTop = scroll;
    if (G.readOnly) el.querySelectorAll("select, input").forEach((x) => { x.disabled = true; });
    el.querySelector("[data-x]").addEventListener("click", close);

    const unused = (taken) => p.names.find((n) => !taken.includes(n)) || p.names[0];
    el.querySelectorAll("[data-add]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.add, next = state(p);
      if (k === "rows") next.rows.push({ field: unused(next.rows.map((x) => x.field)) });
      if (k === "cols") next.cols.push({ field: unused([...next.rows.map((x) => x.field), ...next.values.map((x) => x.field)]) });
      if (k === "values") {
        const { s, g } = src;
        const numeric = p.names.find((n, i) => !next.values.some((v) => v.field === n) && !next.rows.some((v) => v.field === n) && typeof G.engine.value(s.id, g.r1 + 1, g.c1 + i) === "number");
        next.values.push({ field: numeric || unused(next.values.map((x) => x.field)), by: "sum" });
      }
      if (k === "filters") next.filters.push({ field: next.rows[0]?.field || p.names[0] });
      if (k === "cols" && next.values.length > 1) next.values = next.values.slice(0, 1);
      write(next);
    }));
    el.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => {
      const [k, i] = b.dataset.del.split(".");
      const next = state(p);
      next[k].splice(Number(i), 1);
      write(next);
    }));
    onChange = changeOf;
    el.querySelectorAll("[data-all]").forEach((b) => b.addEventListener("change", (e) => {
      e.stopPropagation();
      const i = Number(b.dataset.all), next = state(p);
      if (b.checked) delete next.filters[i].keep; else next.filters[i].keep = [];
      delete next.filters[i].match;
      write(next);
    }));
    el.querySelectorAll("[data-val]").forEach((b) => b.addEventListener("change", (e) => {
      e.stopPropagation();
      const [i, j] = b.dataset.val.split(".").map(Number), next = state(p);
      const f = next.filters[i];
      const list = valuesOf(p, f.field);
      const keep = list.filter((x) => (!f.keep || f.keep.some((k) => same(k, x.v)))).map((x) => x.v);
      const x = list[j];
      const now = b.checked ? [...keep, x.v] : keep.filter((v) => !same(v, x.v));
      if (now.length === list.length) delete f.keep; else f.keep = now;
      delete f.match;
      write(next);
    }));

    function changeOf(e) {
      const k = e.target.dataset.k;
      if (!k) return;
      const next = state(p);
      if (k === "from") {
        const t = e.target.value.trim().replace(/^(.+?),\s*([A-Za-z]+\d*(:[A-Za-z]+\d*)?)$/, (m, sh, rg) => `${sheetRef(sh.trim())}!${rg}`);
        write(next, { from: t });
        return;
      }
      const [list, i, field] = k.split(".");
      const f = next[list][Number(i)];
      const v = e.target.value;
      if (field === "field") { f.field = v; delete f.group; if (list === "filters") { delete f.keep; delete f.match; } }
      else if (field === "order") { if (v === "desc") f.order = "desc"; else delete f.order; }
      else if (field === "sort") { next.values.forEach((x) => delete x.sort); if (v) f.sort = v; }
      else if (field === "by") f.by = v;
      else if (field === "group") { if (v) f.group = v; else delete f.group; }
      else if (field === "heading") f.heading = v.trim();
      else if (field === "mode") { if (v === "match") { delete f.keep; f.match = f.match || ""; } else { delete f.match; } }
      else if (field === "match") { f.match = v.trim(); delete f.keep; }
      else if (field === "all") { if (v === "all") delete f.keep; else { render(); return; } }
      if (field === "mode" && v === "match") { render2(next); return; }
      write(next);
    }
    // a filter switched to a condition shows its field before anything is typed
    function render2(next) {
      const i = next.filters.findIndex((x) => x.match === "");
      const box = el.querySelectorAll(".pv-field")[S.rows.length + S.cols.length + S.values.length + i];
      if (!box) return;
      box.querySelector('[data-k$=".all"]')?.remove();
      box.querySelector(".pv-vals")?.remove();
      const inp = document.createElement("input");
      inp.type = "text"; inp.dataset.k = `filters.${i}.match`; inp.placeholder = "A condition, like >=10 or M*"; inp.setAttribute("aria-label", "Condition");
      box.append(inp);
      inp.focus();
    }
  }

  // the sheet changed (here or elsewhere): show the pivot as it is now
  function changed() { if (el) render(); }

  function sheetShown(sid) { if (at && at.sid !== sid) close(); }

  return { make, clicked, open, close, changed, sheetShown, isOpen: () => !!el, pivotAt };
}
