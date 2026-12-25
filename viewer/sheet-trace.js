// OpenRender sheet page: where a number comes from, and what uses it. A panel beside the sheet about the picked cell: its
// formula, each thing the formula reads by its name on the sheet ("Beans, Kilos"), with its value and its colour on the
// grid, and the formulas and charts that read the cell. A click on one goes there and shows the same of it, with a way
// back, so a figure is followed step by step to what was typed.
//
//   createNames(engine) -> {of(sid, r, c): "Beans, Kilos", span(sid, g): "Kilos, 8 rows"}      what a cell is called
//   traceOf({engine, model}, at: {sid, r, c}, refs) -> {f, from, name, reads: [], users: [], later: [], charts: []}
//                                                      users read the cell; later read those, and so on to the end
//   createTrace(X) -> {items(r, c): the cell menu's row, open(), close(), on(), place(): with every drawing, refs(): outlines}

import { addr, blocksOf, colName, parseRange, rangeText, sheetRef, MAX_ROWS } from "./sheet-formula.js";
import { chartParts } from "./sheet-chart-range.js";
import { formatValue, isDateFormat } from "./sheet-format.js";
import { esc, icon } from "./ui.js";

const filled = (v) => v != null && v !== "";
const words = (v) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ") : "");
const cut = (s, n = 48) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const MOST_READ = 200000, MOST_UP = 20000, MOST_ON = 3000;

export function createNames(engine) {
  const heads = new Map();
  // An empty row, or column, ends the block a cell is in: what is past it names other cells.
  const bareRow = (sid, r, c) => { for (let i = Math.max(0, c - 12); i <= c + 12; i++) if (filled(engine.value(sid, r, i))) return false; return true; };
  const bareCol = (sid, r, c) => { for (let i = Math.max(0, r - 12); i <= r + 12; i++) if (filled(engine.value(sid, i, c))) return false; return true; };
  // The words over a cell: over numbers the nearest above them; over words the first of the block, as a header row has.
  // heads: what the last look up a column found, for the rows from under r down to `to`, also when that was nothing. The way
  // up from a cell further down ends there, so a column with a formula in every other row is gone through once, not per row.
  function head(sid, r, c) {
    const isWords = typeof engine.value(sid, r, c) === "string", k = `${sid} ${c} ${isWords}`, had = heads.get(k);
    if (had && r > had.r && r <= had.to) return had.text;
    let gap = 0, at = null, low = r;
    for (let i = r - 1, n = 0; i >= 0 && n < MOST_UP; i--, n++) {
      const v = engine.value(sid, i, c);
      if (!filled(v)) { if (++gap > (isWords ? 0 : 20) || bareRow(sid, i, c)) break; continue; }
      gap = 0;
      low = i;
      if (words(v)) { at = { r: i, text: words(v) }; if (!isWords) break; }
      if (had && i > had.r && i <= had.to) { if (had.text) at = had; low = had.r + 1; break; }
    }
    heads.set(k, { r: at ? at.r : low - 1, text: at?.text || "", to: r });
    return at?.text || "";
  }
  // The words at the start of a cell's row; a row of days has its day.
  function side(sid, r, c) {
    let gap = 0, text = "", day = "";
    for (let i = c - 1; i >= 0; i--) {
      const v = engine.value(sid, r, i);
      if (!filled(v)) { if (++gap > 4 || bareCol(sid, r, i)) break; continue; }
      gap = 0;
      if (words(v)) text = words(v); else if (typeof v === "number" && isDateFormat(engine.fmtOf(sid, r, i))) day = engine.show(sid, r, i).text;
    }
    return text || day;
  }
  const of = (sid, r, c) => [...new Set([side(sid, r, c), head(sid, r, c)].map((t) => cut(t)).filter(Boolean))].join(", ");
  function span(sid, g) {
    const b = engine.bounds(sid), r2 = Math.min(g.r2, Math.max(b.rows - 1, g.r1)), c2 = Math.min(g.c2, Math.max(b.cols - 1, g.c1));
    if (g.r1 === r2 && g.c1 === c2) return of(sid, g.r1, g.c1);
    const name = (c) => { const own = words(engine.value(sid, g.r1, c)); return own && r2 > g.r1 && typeof engine.value(sid, g.r1 + 1, c) === "number" ? own : head(sid, g.r1, c); };
    const first = cut(name(g.c1), 30), last = c2 > g.c1 ? cut(name(c2), 30) : "";
    const across = first && last && first !== last ? `${first} to ${last}` : first || last;
    if (g.r1 === r2) { const s = cut(side(sid, g.r1, g.c1)); return [s, across].filter(Boolean).join(", "); }
    return across;
  }
  return { of, span };
}

// refs: the ranges a formula names, in its order, each with its colour: [{sid, g, color, text}] (viewer/sheet.js refsOf).
export function traceOf({ engine, model }, at, refs = []) {
  const { sid, r, c } = at, names = createNames(engine), cell = model.sheets[sid]?.cells[addr(r, c)];
  const from = cell?.f ? null : engine.spillAt(sid, r, c);
  const locale = model.book.locale || "en-US";
  const reads = [], seen = new Set();
  for (const x of refs) {
    if (!x.sid || !model.sheets[x.sid]) continue;
    const key = `${x.sid} ${rangeText(x.g)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    reads.push({ ...partOf(engine, names, x.sid, x.g, locale), color: x.color, ...(x.via ? { via: x.via } : {}) });
  }
  // Cells as few rows: a formula copied down is one.
  const rowsFor = (list) => {
    const by = new Map(), out = [];
    for (const u of list) { if (!by.has(u.sid)) by.set(u.sid, []); by.get(u.sid).push(addr(u.r, u.c)); }
    for (const s of model.book.sheets) for (const a of blocksOf(by.get(s.id) || [])) { const g = parseRange(a), n = (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1); out.push({ sid: s.id, g, n, name: names.span(s.id, g), text: n === 1 ? engine.show(s.id, g.r1, g.c1).text : "" }); }
    return out.sort((a, b) => (b.sid === sid) - (a.sid === sid) || a.n - b.n);
  };
  // What reads it, and what reads those, step by step to the end: the total and the tax behind a price.
  const been = new Set([`${sid} ${r} ${c}`]), later = [];
  const next = (list) => { const out = []; for (const x of list) for (const u of engine.readers(x.sid, x.r, x.c)) { const k = `${u.sid} ${u.r} ${u.c}`; if (!been.has(k)) { been.add(k); out.push(u); } } return out; };
  let step = next([at]);
  const users = rowsFor(step), steps = [];
  // (what reads thousands of cells isn't followed on: a running total down a long sheet has a step for every row)
  for (let n = step.length; n < MOST_ON && (step = next(step)).length; n += step.length) steps.push(step);
  // A few: in the order they follow from it. Many: a column of them as one line.
  if (steps.reduce((n, l) => n + l.length, 0) <= 40) for (const l of steps) later.push(...rowsFor(l)); else later.push(...rowsFor(steps.flat()));
  const charts = [];
  for (const s of model.book.sheets) for (const ch of model.sheets[s.id]?.charts || []) {
    let parts = null;
    try { parts = chartParts(ch.range); } catch {}
    if ((parts || []).some((p) => (p.sheet == null ? s.id : engine.sheetId(p.sheet)) === sid && p.g && r >= p.g.r1 && r <= p.g.r2 && c >= p.g.c1 && c <= p.g.c2)) charts.push({ sid: s.id, id: ch.id, at: ch.at, title: ch.title || "" });
  }
  return { f: cell?.f || "", from, name: names.of(sid, r, c), value: engine.show(sid, r, c), reads, users, later, charts };
}

// One thing a formula reads: a cell, with its value and whether a formula makes it; or a range, with how many cells have
// something, their sum, and the largest of them first.
function partOf(engine, names, sid, g, locale) {
  const b = engine.bounds(sid), r2 = Math.min(g.r2, b.rows - 1), c2 = Math.min(g.c2, b.cols - 1);
  if (g.r1 === g.r2 && g.c1 === g.c2) return { sid, g, one: true, name: names.of(sid, g.r1, g.c1), text: engine.show(sid, g.r1, g.c1).text, f: !!engine.formulaAt(sid, g.r1, g.c1) };
  let filledN = 0, nums = 0, sum = 0, fmt = null, read = 0;
  const big = [];
  for (let r = g.r1; r <= r2 && read < MOST_READ; r++) for (let c = g.c1; c <= c2; c++) {
    const v = engine.value(sid, r, c);
    read++;
    if (!filled(v)) continue;
    filledN++;
    if (typeof v !== "number") continue;
    const f = engine.fmtOf(sid, r, c);
    nums++; sum += v;
    if (nums === 1) fmt = f;
    big.push({ r, c, v });
  }
  const days = isDateFormat(fmt), more = read >= MOST_READ;
  big.sort((x, y) => Math.abs(y.v) - Math.abs(x.v) || x.r - y.r || x.c - y.c);
  return { sid, g, one: false, name: names.span(sid, g), n: filledN, nums, more, sum: nums && !days && !more ? formatValue(sum, fmt, locale).text ?? String(sum) : "", cells: big.slice(0, 50).map((x) => ({ r: x.r, c: x.c, name: g.c1 === g.c2 ? names.of(sid, x.r, x.c).split(", ")[0] : names.of(sid, x.r, x.c), text: engine.show(sid, x.r, x.c).text, f: !!engine.formulaAt(sid, x.r, x.c) })), cellsN: big.length };
}

export function createTrace(X) {
  const { G, grid } = X;
  let el = null, at = null, drawnFor = "", selKey = "", mine = false, shown = null;
  const back = [], opened = new Set();
  const cellRef = (sid, g) => (sid === at?.sid ? "" : `${sheetRef(X.sheetName(sid))}!`) + (g.r1 > 0 && g.r2 === MAX_ROWS - 1 ? `${addr(g.r1, g.c1)}:${colName(g.c2)}` : rangeText(g));
  const keyOf = (s) => `${G.sid} ${s.r} ${s.c} ${s.ranges.length} ${rangeText(s.ranges[0] || { r1: s.r, c1: s.c, r2: s.r, c2: s.c })}`;

  function items(r, c) {
    const f = X.cell(r, c)?.f || G.engine.spillAt(G.sid, r, c), used = !f && G.engine.readers(G.sid, r, c).length > 0;
    return f || used ? [{ label: f ? "Where it comes from" : "What uses it", icon: "link", onSelect: () => open() }] : [];
  }
  function open() {
    back.length = 0; opened.clear();
    look({ sid: G.sid, r: G.sel.r, c: G.sel.c });
    el.querySelector(".tr-body")?.focus({ preventScroll: true });
  }
  function look(next) {
    at = next; selKey = keyOf(G.sel); drawnFor = "";
    if (!el) {
      el = document.createElement("aside");
      el.className = "sx-pivot sx-trace";
      el.setAttribute("aria-label", "Where it comes from");
      document.body.append(el);
      el.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") close(); });
      el.addEventListener("pointerdown", (e) => e.stopPropagation());
      el.addEventListener("click", clicked);
    }
    render();
    grid.schedule();
  }
  function close() { if (!el) return; el.remove(); el = null; at = null; shown = null; back.length = 0; grid.schedule(); X.focusSink?.(); }

  // Goes to a cell and shows the same of it; a range is only shown, and the panel stays with its cell.
  function step(sid, g, stay = false) {
    if (!stay) { back.push(at); opened.clear(); }
    mine = true;
    X.goTo(`${sheetRef(X.sheetName(sid))}!${rangeText(g)}`);
    if (!stay) look({ sid, r: g.r1, c: g.c1 }); else { selKey = keyOf(G.sel); render(); }
    mine = false;
    clear(g);
  }
  // Out from under the panel: a cell it covers is scrolled beside it, on a phone above it.
  function clear(g) {
    const p = el?.getBoundingClientRect(), s = grid.scroller.getBoundingClientRect(), b = grid.boxOf({ r1: g.r1, c1: g.c1, r2: g.r1, c2: g.c1 });
    if (!p || !b) return;
    const x = s.left + b.x, y = s.top + b.y;
    if (x + b.w <= p.left || x >= p.right || y + b.h <= p.top || y >= p.bottom) return;
    if (innerWidth <= 640) grid.scroller.scrollTop += y + b.h - p.top + 12; else grid.scroller.scrollLeft += x + b.w - p.left + 12;
  }
  function clicked(e) {
    const b = e.target.closest("button");
    if (!b || !shown) return;
    if (b.dataset.do === "close") return close();
    if (b.dataset.do === "back") { const to = back.pop(); if (to) { mine = true; X.goTo(`${sheetRef(X.sheetName(to.sid))}!${addr(to.r, to.c)}`); look(to); mine = false; } return; }
    if (b.dataset.do === "ask") { const words = `In the sheet “${X.sheetName(at.sid)}”, cell ${addr(at.r, at.c)}${shown.name ? ` (${shown.name})` : ""}: say in plain words how it is worked out`; if (innerWidth <= 640) close(); X.ctx.chat?.()?.open(words); return; }
    if (b.dataset.do === "from") return step(at.sid, { r1: shown.from.r, c1: shown.from.c, r2: shown.from.r, c2: shown.from.c });
    if (b.dataset.chart) { const ch = shown.charts[+b.dataset.chart]; mine = true; if (ch.sid !== G.sid) X.switchSheet(ch.sid); X.side.showChart(ch.id); selKey = keyOf(G.sel); mine = false; return; }
    if (b.dataset.cell) { const [i, k] = b.dataset.cell.split(" ").map(Number), p = shown.reads[i], x = p.cells[k]; return step(p.sid, { r1: x.r, c1: x.c, r2: x.r, c2: x.c }); }
    if (b.dataset.fold) { const k = b.dataset.fold; if (opened.has(k)) opened.delete(k); else opened.add(k); drawnFor = ""; render(); el.querySelector(`[data-fold="${CSS.escape(k)}"]`)?.focus(); return; }
    const [list, i] = (b.dataset.go || "").split(" ");
    if (!list) return;
    const p = shown[list][+i];
    // several cells: they are shown on the sheet, and each of them here, to go on from
    if (list === "reads" && !p.one && p.cells.length && !opened.has(`r${i}`)) { opened.add(`r${i}`); drawnFor = ""; }
    step(p.sid, p.g, list === "reads" ? !p.one : p.n > 1);
  }

  // ---------- what it shows

  const colored = (f, refs) => { let out = "", i = 0; for (const x of refs) { if (x.start < i) continue; out += esc(f.slice(i, x.start)) + `<span style="color:${x.color}">${esc(f.slice(x.start, x.end))}</span>`; i = x.end; } return out + esc(f.slice(i)); };
  const row = (attr, { color, name, ref, text, more = false }) => `<button type="button" class="tr-row" ${attr}>${color ? `<i style="background:${color}"></i>` : ""}<span class="tr-what"><b>${esc(name || ref)}</b>${name ? `<small>${esc(ref)}</small>` : ""}</span><span class="tr-val">${esc(text)}</span>${more ? icon("right", 14) : ""}</button>`;
  function render() {
    if (!el || !at) return;
    const S = G.model.sheets[at.sid];
    if (!S) return close();
    const key = `${at.sid} ${at.r} ${at.c} ${G.engine.stamp()} ${S.cells[addr(at.r, at.c)]?.f || ""}`;
    if (key === drawnFor) return;
    drawnFor = key;
    const f = S.cells[addr(at.r, at.c)]?.f || "", refs = f ? X.refsIn(f, at.sid) : [];
    shown = { ...traceOf(G, at, refs), refs };
    const T = shown, many = (n, w) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;
    const what = T.f ? `<code class="tr-f">${colored(T.f, refs)}</code>` : T.from ? `<p class="tr-said">It comes out of the formula in <button type="button" class="linkish" data-do="from">${addr(T.from.r, T.from.c)}</button>.</p>` : `<p class="tr-said">${G.engine.value(at.sid, at.r, at.c) == null ? "Nothing is in it." : "Typed in: no formula makes it."}</p>`;
    const reads = T.reads.map((p, i) => {
      if (p.one) return row(`data-go="reads ${i}"`, { color: p.color, name: p.name, ref: `${cellRef(p.sid, p.g)}${p.via ? `, in ${p.via}` : ""}`, text: p.text || "empty", more: p.f });
      const open = opened.has(`r${i}`), few = open ? p.cells : [];
      const said = p.n === 0 ? "empty" : p.nums > 1 && p.sum ? `${p.sum} in all` : many(p.n, "cell");
      return row(`data-go="reads ${i}"`, { color: p.color, name: p.name, ref: `${cellRef(p.sid, p.g)}${p.via ? `, in ${p.via}` : ""}${p.n ? `, ${many(p.n, "cell")}${p.more ? " and more" : ""}` : ""}`, text: said })
        + (p.cells.length ? `<div class="tr-in">${few.map((x, k) => row(`data-cell="${i} ${k}"`, { name: x.name, ref: addr(x.r, x.c), text: x.text, more: x.f })).join("")}<button type="button" class="linkish" data-fold="r${i}" aria-expanded="${open}">${open ? "Show less" : p.cellsN > 1 ? `Its ${Math.min(p.cellsN, 50)}${p.cellsN > 50 ? " largest" : " numbers"}, largest first` : "Its number"}</button></div>` : "");
    }).join("");
    // a name that stands for a formula: what it says, with what that reads in the list above
    const said = [...new Map((T.f ? X.namesIn(T.f) : []).map((x) => [x.name, x.f]))].map(([name, f]) => `<p class="tr-said">${esc(name)} stands for <code>${esc(cut(f, 120))}</code></p>`).join("");
    const using = (key, k) => T[key].slice(0, opened.has(k) ? 200 : 8).map((p, i) => row(`data-go="${key} ${i}"`, { name: p.name, ref: `${cellRef(p.sid, p.g)}${p.n > 1 ? `, ${many(p.n, "cell")}` : ""}`, text: p.text, more: p.n === 1 })).join("") + (T[key].length > 8 ? `<button type="button" class="linkish" data-fold="${k}" aria-expanded="${opened.has(k)}">${opened.has(k) ? "Show less" : `All ${T[key].length}`}</button>` : "");
    const users = using("users", "u"), later = using("later", "l");
    const charts = T.charts.map((ch, i) => row(`data-chart="${i}"`, { name: ch.title || "A chart", ref: ch.sid === at.sid ? "Chart" : `Chart on ${X.sheetName(ch.sid)}`, text: "" })).join("");
    el.innerHTML = `<div class="dp-head">${back.length ? `<button type="button" class="icon-btn" data-do="back" aria-label="Back to ${addr(back.at(-1).r, back.at(-1).c)}" data-tip="Back to ${addr(back.at(-1).r, back.at(-1).c)}">${icon("back", 16)}</button>` : ""}<span class="title">${T.f || T.from ? "Where it comes from" : "What uses it"}</span><span class="grow"></span><button type="button" class="icon-btn" data-do="close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="pv-body tr-body" tabindex="-1"><div class="tr-here"><span><small>${esc(cellRef(at.sid, { r1: at.r, c1: at.c, r2: at.r, c2: at.c }))}</small>${T.name ? ` ${esc(T.name)}` : ""}</span><strong>${esc(T.value.text || "")}</strong></div>${what}
      ${T.f ? `<section><h3>Made from</h3>${reads + said || `<p class="tr-said">Nothing on the sheet: only what is written in the formula.</p>`}</section>` : ""}
      <section><h3>Used in</h3>${users + charts || `<p class="tr-said">No formula and no chart reads it.</p>`}</section>
      ${later ? `<section><h3>And through those</h3>${later}</section>` : ""}
      ${X.ctx.chat?.() && T.f ? `<button type="button" class="btn tr-ask" data-do="ask">${icon("sparkle", 14)}Ask agent to explain it</button>` : ""}</div>`;
  }
  // With every drawing: another cell picked by hand is what it is about now; new values show.
  function place() {
    if (!el || G.editing) return;
    const k = keyOf(G.sel);
    if (k !== selKey && !mine) { selKey = k; const s = G.sel; if (s.ranges.length <= 1) { back.length = 0; opened.clear(); at = { sid: G.sid, r: s.r, c: s.c }; } }
    render();
  }
  // What it reads, outlined on the grid in the colours of the panel, while the panel is open.
  const on = () => !!el;
  const refs = () => (el && shown?.f ? shown.reads.filter((p) => p.sid === G.sid).map((p) => ({ g: p.g, color: p.color })) : []);
  return { items, open, close, on, place, refs };
}
