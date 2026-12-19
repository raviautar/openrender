// A sheet as a dashboard (lib/turn-into.mjs): the page, its datasets and its filters, written from the sheet's cells.
//
//   dashOf({id, title, model, engine, today}) -> {page, parts, datasets: {id: doc}, params, files: [{id, name, text}], left}
//
// Every dataset reads the sheet itself, so the dashboard follows it. Each sheet's blocks of cells are found first: one
// that reads as a table (a row of names over rows of data) becomes a chart and a table, a total row at its bottom is
// left to the headline figures, and anything else (notes, single numbers) is shown as it stands under "Also in the
// sheet". The sheet's own charts are kept; a table without one gets the chart its columns ask for: columns or a line
// over time, bars for a list, how many of each for words alone. `files` holds the numbers of a chart that can't be read
// from the sheet as rows, as they are now. `left` says what didn't come along.

import { addr, colName, parseRange, rangeText } from "../viewer/sheet-formula.js";
import { lastDataRow, filteredRows } from "../viewer/sheet-ops.js";
import { isDateFormat, isPercentFormat } from "../viewer/sheet-format.js";
import { chartData, autoTitle } from "../viewer/sheet-chart.js";

const MAX_FIGURES = 4, MAX_BARS = 12, MAX_SERIES = 5, MORE_ROWS = 2000;
const TOTAL = /^(grand |sub)?totals?$|^sum$|^average$/i;
const NOT_A_MEASURE = /^(id|no\.?|nr\.?|#|number|row|index|year|zip|postcode|postal code|phone|code)$/i;
const MEAN = /\b(rate|ratio|average|avg|mean|price|score|rating|margin|age|temperature|share|per|percent|pct)\b|%/i;
const TIMES = [
  /^(mon|tue|wed|thu|fri|sat|sun)[a-z]*$/i, /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?( '?\d{2,4})?$/i,
  /^(19|20)\d\d$/, /^q[1-4]( '?\d{2,4})?$/i, /^(19|20)\d\d[ -]?q[1-4]$/i, /^(week|wk|w|day|sprint|month) ?\d+$/i, /^(19|20)\d\d-\d\d(-\d\d)?$/,
];

export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const js = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
const list = (a) => (a.length < 3 ? a.join(" and ") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);

// ---------- the blocks of cells on one sheet

function blocksOf(engine, S, sid) {
  const b = engine.bounds(sid), at = new Map();
  for (let r = 0; r < b.rows; r++) for (let c = 0; c < b.cols; c++) {
    const v = engine.value(sid, r, c);
    if (v != null && v !== "") at.set(r * 100000 + c, v);
  }
  const has = (r, c) => at.has(r * 100000 + c);
  const inside = (g, r, c) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2;
  const out = [];
  for (const t of S.tables || []) { const g = parseRange(t.range); if (g) out.push({ g: { ...g, r2: Math.min(g.r2, b.rows - 1), c2: Math.min(g.c2, b.cols - 1) }, name: t.name || null, named: true, header: t.header !== false }); }
  const seen = new Set();
  for (const key of at.keys()) {
    const r0 = Math.floor(key / 100000), c0 = key % 100000;
    if (seen.has(key) || out.some((o) => o.named && inside(o.g, r0, c0))) continue;
    // every filled cell that touches another, corners too
    const g = { r1: r0, r2: r0, c1: c0, c2: c0 }, todo = [key];
    seen.add(key);
    while (todo.length) {
      const k = todo.pop(), r = Math.floor(k / 100000), c = k % 100000;
      g.r1 = Math.min(g.r1, r); g.r2 = Math.max(g.r2, r); g.c1 = Math.min(g.c1, c); g.c2 = Math.max(g.c2, c);
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const n = (r + dr) * 100000 + c + dc;
        if (c + dc < 0 || seen.has(n) || !at.has(n) || out.some((o) => o.named && inside(o.g, r + dr, c + dc))) continue;
        seen.add(n); todo.push(n);
      }
    }
    out.push({ g, name: null });
  }
  // blocks whose corners overlap are one
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < out.length && !again; i++) for (let j = i + 1; j < out.length; j++) {
      const p = out[i].g, q = out[j].g;
      if (out[i].named || out[j].named || p.r1 > q.r2 || q.r1 > p.r2 || p.c1 > q.c2 || q.c1 > p.c2) continue;
      out[i].g = { r1: Math.min(p.r1, q.r1), r2: Math.max(p.r2, q.r2), c1: Math.min(p.c1, q.c1), c2: Math.max(p.c2, q.c2) };
      out.splice(j, 1); again = true; break;
    }
  }
  const filled = (g, r) => { let n = 0; for (let c = g.c1; c <= g.c2; c++) if (has(r, c)) n++; return n; };
  return { out: out.sort((x, y) => x.g.r1 - y.g.r1 || x.g.c1 - y.g.c1), has, filled, bounds: b };
}

// A row of names over at least two rows of data? A year or a date may name a column; the corner may be empty.
function readsAsTable(engine, sid, g, B) {
  if (g.c2 - g.c1 < 1 || g.r2 - g.r1 < 2) return false;
  let words = 0;
  for (let c = g.c1; c <= g.c2; c++) {
    const v = engine.value(sid, g.r1, c), t = engine.show(sid, g.r1, c);
    if (v == null || v === "") { if (c === g.c1) continue; return false; }
    if (typeof v === "string") { if (v.length > 80) return false; words++; continue; }
    if (typeof v === "number" && (isDateFormat(t.fmt) || (Number.isInteger(v) && v >= 1900 && v <= 2100))) { words++; continue; }
    return false;
  }
  let rows = 0;
  for (let r = g.r1 + 1; r <= g.r2; r++) if (B.filled(g, r) >= 2) rows++;
  // two columns of words with numbers nowhere is a list of notes only when its "names" say nothing new; keep it a table
  return words >= g.c2 - g.c1 && rows >= 2;
}

// ---------- one table, its columns read

function tableOf(engine, S, sid, g, B) {
  // rows at the bottom that add the others up
  let end = lastDataRow(S, g, g.r1 + 1), how = {};
  while (end > g.r1 + 2) {
    const first = engine.value(sid, end, g.c1) || engine.value(sid, end, g.c1 + 1);
    if (typeof first === "string" && TOTAL.test(first.trim()) ) end--; else break;
  }
  for (let r = end + 1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) { const f = S.cells[addr(r, c)]?.f; if (f && !how[c]) how[c] = /^=\s*AVERAGE|^=\s*MEDIAN/i.test(f) ? "mean" : "sum"; }
  const names = [], seen = new Map(), cols = [];
  for (let c = g.c1; c <= g.c2; c++) {
    const head = engine.show(sid, g.r1, c).text.trim();
    let name = head || colName(c);                      // as lib/sheets.mjs rows() names them
    const k = seen.get(name) || 0; seen.set(name, k + 1);
    if (k) name += `_${k + 1}`;
    names.push(name);
    const vals = [], texts = [], units = new Set();
    let nums = 0, dates = 0, all = 0, places = 0;
    for (let r = g.r1 + 1; r <= end; r++) {
      const v = engine.value(sid, r, c), t = engine.show(sid, r, c);
      if (v == null || v === "") { vals.push(null); texts.push(""); continue; }
      all++;
      const shown = String(t.text).trim();
      if (typeof v === "number") {
        if (isDateFormat(t.fmt)) dates++;
        else {
          nums++;
          const u = /%$/.test(shown) || isPercentFormat(t.fmt) ? "%" : (shown.match(/^-?\(?([$€£¥])/) || [])[1] || "";
          units.add(u);
          places = Math.max(places, Math.min(2, (shown.match(/[.,](\d+)\D*$/) && !/[.,]\d{3}\D*$/.test(shown) ? shown.match(/[.,](\d+)\D*$/)[1].length : 0)));
        }
      }
      vals.push(v); texts.push(shown);
    }
    const number = all > 0 && nums >= all * 0.8 && dates === 0;
    const filled = texts.filter(Boolean), distinct = new Set(filled);
    const time = !number || vals.every((v) => v == null || (Number.isInteger(v) && v >= 1900 && v <= 2100))
      ? all > 0 && (dates >= all * 0.8 || filled.every((t) => TIMES.some((re) => re.test(t)))) : false;
    const counts = number && all > 2 && vals.every((v, i) => v === vals[0] + i);
    const measure = number && !time && !NOT_A_MEASURE.test(name.trim()) && !(counts && c === g.c1);
    cols.push({ c, name, head, vals, texts, all, distinct: distinct.size, number, time, measure, unit: units.size === 1 ? [...units][0] : "", places, by: how[c] || (measure && ([...units][0] === "%" || MEAN.test(name)) ? "mean" : "sum") });
  }
  const measures = cols.filter((c) => c.measure && !TOTAL.test(c.head));
  const t = {
    g: { ...g, r2: end }, cols, rows: end - g.r1, total: end < g.r2,
    measures: measures.length ? measures : cols.filter((c) => c.measure),
  };
  t.label = cols.find((c) => c.time) || cols.find((c) => !c.number && c.all && c.distinct > 1) || cols.find((c) => !c.measure) || cols[0];
  // words that come back row after row: to choose by, and to colour a chart by
  t.groups = cols.filter((c) => c !== t.label && !c.number && !c.time && c.distinct >= 2 && c.distinct <= 12 && c.all >= t.rows * 0.8 && t.rows >= c.distinct * 2 && Math.max(...c.texts.map((x) => x.length)) <= 40);
  if (!t.label.time && !t.label.number && t.label.distinct >= 2 && t.label.distinct <= 12 && t.rows >= t.label.distinct * 2) t.groups.unshift(t.label);
  t.repeats = t.label.distinct < t.label.all;
  // the fewest columns, from the left, that tell every row from every other
  const tells = (pick) => new Set(cols[0].vals.map((_, i) => pick.map((c) => c.vals[i] ?? "").join("\u0001"))).size === t.rows;
  const named = cols.filter((c) => !/,/.test(c.name) && c.name === c.name.trim());
  t.key = named.map((c) => [c]).find(tells) || named.flatMap((a, i) => named.slice(i + 1).map((b) => [a, b])).find(tells) || null;
  return t;
}

// ---------- the page

const field = (c) => ({ field: c.name, ...(c.unit ? { unit: c.unit } : {}), ...(c.places ? { places: c.places } : {}) });

export function dashOf({ id, title, model, engine, today = "" }) {
  const datasets = {}, files = [], left = [], tables = [], loose = [];
  const shown = model.book.sheets.filter((s) => !s.hidden);
  for (const s of model.book.sheets) if (s.hidden) left.push(`the hidden sheet “${s.name}”`);
  const idOf = (name) => {
    const base = String(name).normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "rows";
    let k = base; for (let n = 2; datasets[k] || /^(figures|lede)$/.test(k); n++) k = `${base}_${n}`;
    return k;
  };
  let heading = null;
  for (const s of shown) {
    const S = model.sheets[s.id];
    if (!S) continue;
    const B = blocksOf(engine, S, s.id), mine = [];
    for (const { g: g0, name, named, header } of B.out) {
      const g = { ...g0 };
      // a line or two of words over a table: its name
      const over = [];
      while (!named && g.r2 - g.r1 >= 3 && B.filled(g, g.r1) === 1 && B.filled(g, g.r1 + 1) <= g.c2 - g.c1 + 1) {
        let c = g.c1; while (!B.has(g.r1, c)) c++;
        if (typeof engine.value(s.id, g.r1, c) !== "string") break;
        over.push(engine.show(s.id, g.r1, c).text.trim()); g.r1++;
        while (g.c1 < g.c2 && ![...Array(g.r2 - g.r1 + 1)].some((_, i) => B.has(g.r1 + i, g.c1))) g.c1++;
      }
      if (header !== false && readsAsTable(engine, s.id, g, B)) mine.push({ ...tableOf(engine, S, s.id, g, B), sid: s.id, sheet: s, name: name || null, over });
      else {
        const one = g0.r1 === g0.r2 && B.filled(g0, g0.r1) === 1;
        loose.push({ g: g0, sid: s.id, sheet: s, B, words: one ? engine.show(s.id, g0.r1, g0.c1).text.trim() : null, number: one && typeof engine.value(s.id, g0.r1, g0.c1) === "number" });
      }
    }
    // a name with a line or two under it at the top of the sheet, then an empty row and the first table
    const top = loose.findIndex((l) => l.sid === s.id && l.g.r1 <= 1 && l.g.r2 <= 4 && l.g.c1 === l.g.c2 && mine[0] && !mine[0].over.length && l.g.r2 < mine[0].g.r1);
    if (top >= 0) {
      const l = loose[top], lines = [];
      for (let r = l.g.r1; r <= l.g.r2; r++) { const v = engine.value(s.id, r, l.g.c1); lines.push(typeof v === "string" ? v.trim() : null); }
      if (lines.every(Boolean) && lines[0].length <= 80) { loose.splice(top, 1); mine[0].over = lines; }
    }
    // a word on its own just over a table, a row between them
    for (const t of mine) {
      if (t.over.length) continue;
      const i = loose.findIndex((l) => l.sid === s.id && l.words && !l.number && l.words.length <= 80 && l.g.r2 < t.g.r1 && t.g.r1 - l.g.r2 <= 3 && l.g.c1 >= t.g.c1 - 1 && l.g.c1 <= t.g.c2);
      if (i >= 0) t.over = [loose.splice(i, 1)[0].words];
    }
    for (const t of mine) {
      // the words at the top of the first sheet are the page's own title
      if (t.over.length && heading == null && !tables.length && t === mine[0] && (t.over.length > 1 || (mine.length === 1 && shown.length === 1))) heading = t.over[0];
      t.name ||= (t.over[0] !== heading && t.over[0]) || (shown.length > 1 && mine.length === 1 && !/^sheet ?\d*$/i.test(s.name) ? s.name : null);
      t.note = t.over.slice(1).join(" ");
      tables.push(t);
    }
    if ((S.cf || []).length) left.push(`the colour rules on “${s.name}”`);
    if (filteredRows(S, s.id, engine.show).size) left.push(`the filter on “${s.name}”: the dashboard counts every row`);
  }

  // ---------- datasets
  for (const t of tables) {
    t.title = t.name || (t.measures.length ? `${list(t.measures.slice(0, 2).map((m) => m.name))} by ${t.label.name}` : (t.cols.find((c) => !c.number && !c.time) || t.cols[0]).name);
    t.id = idOf(t.name || (shown.length > 1 ? t.sheet.name : title));
    // Rows added under the table come along, when nothing else is in their way.
    const S = engine.bounds(t.sid);
    let free = !t.total;
    for (let r = t.g.r2 + 1; free && r < S.rows; r++) for (let c = t.g.c1; c <= t.g.c2; c++) { const v = engine.value(t.sid, r, c); if (v != null && v !== "") { free = false; break; } }
    const range = rangeText({ ...t.g, r2: free ? t.g.r2 + MORE_ROWS : t.g.r2 });
    datasets[t.id] = { title: t.name || t.title, description: `From the sheet “${t.sheet.name}”, ${rangeText(t.g)}.${free ? " Rows added below come along." : t.total ? " The totals under it are worked out here." : ""}`, source: { kind: "sheet", artifact: id, sheet: t.sheet.name, range } };
  }
  const main = [...tables].sort((a, b) => (b.measures.length > 0) - (a.measures.length > 0) || b.rows - a.rows)[0] || null;

  // ---------- filters: up to two columns of words that repeat, on every table that has them
  const params = {}, filters = [];
  for (const c of main ? main.groups.slice(0, 2) : []) {
    const name = `pick${filters.length + 1}`;
    params[name] = "";
    filters.push({ name, field: c.name, on: main.id });
  }
  const calcs = [], draws = [];
  for (const t of tables) {
    const mine = filters.filter((f) => t.cols.some((c) => c.name === f.field && !c.number));
    t.src = t.id;
    if (!mine.length) continue;
    t.src = `${t.id}_shown`;
    calcs.push(`dash.calc(${js(t.src)}, {inputs: [${js(t.id)}], title: ${js(`${t.title}, as filtered`)}, description: "The rows the filters at the top let through.",
  fn: (rows) => picked(rows, ${js(Object.fromEntries(mine.map((f) => [f.name, f.field])))})});`);
  }

  // ---------- charts
  let nth = 0;
  const cards = new Map(tables.map((t) => [t, []]));
  const aside = [];
  const card = (to, { name, kind, src, label, series, stack, note, cut }) => {
    const n = `chart${++nth}`;
    draws.push(`dash.draw(${js(n)}, (el) => chart(el, ${js(src)}, ${js({ type: kind, label, series, ...(stack ? { stack: true } : {}), ...(cut ? { most: cut } : {}), title: name })}));`);
    to.push(`<section class="card" id="${n}" data-embeddable>\n<h3>${esc(name)}</h3>${note ? `\n<p class="note">${esc(note)}</p>` : ""}\n<div class="chart" data-draw="${n}" data-source="${esc(src)}"></div>\n</section>`);
  };
  // one row a label: added up, or their average
  const grouped = (t, ms, count = false) => {
    if (!count && !t.repeats) return t.src;
    const k = `${t.id}_by_${idOf(t.label.name)}`;
    if (!calcs.some((c) => c.startsWith(`dash.calc(${js(k)},`))) calcs.push(`dash.calc(${js(k)}, {inputs: [${js(t.src)}], title: ${js(`${t.title}, by ${t.label.name}`)}, description: ${js(`One row for each ${t.label.name}.`)},
  fn: (rows) => together(rows, ${js(t.label.name)}, ${js(Object.fromEntries(t.measures.map((m) => [m.name, m.by])))})});`);
    return k;
  };
  const KIND = { bar: "columns", column: "bars", line: "line", area: "area", stacked: "columns", pie: "pie", scatter: "scatter" };
  const drawn = new Set();
  for (const s of shown) for (const ch of model.sheets[s.id]?.charts || []) {
    const S = model.sheets[s.id], hidden = filteredRows(S, s.id, engine.show);
    const d = chartData(engine, s.id, ch, hidden, S, model.sheets);
    const name = ch.title || autoTitle(d);
    if (!d.series.length) { left.push(`the chart “${name}” on “${s.name}”, which has no numbers`); continue; }
    const vecs = d.labelCol ? d.vecs.slice(1) : d.vecs;
    // all of its columns in one table
    const t = !d.byRows && d.head ? tables.find((x) => d.vecs.every((v) => v.sid === x.sid && v.k >= x.g.c1 && v.k <= x.g.c2 && v.at[0] === x.g.r1 && v.at.at(-1) >= x.g.r2 - 1)) : null;
    const colAt = (k) => t.cols.find((c) => c.c === k);
    const stack = ch.type === "stacked" || !!ch.stacked;
    if (t && d.series.every((x) => colAt(x.col)?.number)) {
      const label = d.labelCol ? colAt(d.vecs[0].k) : null;
      const xs = d.xNumbers && ch.type === "scatter" ? colAt(d.series[0].col) : label;
      const ss = d.series.filter((x) => !(d.xNumbers && ch.type === "scatter" && x === d.series[0])).map((x) => field(colAt(x.col)));
      card(cards.get(t), { name, kind: KIND[ch.type] || "columns", src: t.src, label: xs ? xs.name : null, series: ss, stack });
      drawn.add(t);
    } else {
      // numbers no rows of the sheet give as they are: kept as they are now
      const k = idOf(ch.title || `chart ${nth + 1}`), head = d.corner && !d.series.some((x) => x.name === d.corner) ? d.corner : "Label";
      const q = (v) => (/[",\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
      files.push({ id: k, name: `${k}.csv`, text: [[head, ...d.series.map((x) => x.name)], ...d.labels.map((l, i) => [l, ...d.series.map((x) => x.values[i])])].map((r) => r.map(q).join(",")).join("\n") + "\n" });
      datasets[k] = { title: name, description: `The numbers of a chart on the sheet “${s.name}”${today ? `, as they were on ${today}` : ""}.`, source: null };
      card(aside, { name, kind: KIND[ch.type] || "columns", src: k, label: head, series: d.series.map((x) => ({ field: x.name, ...(x.unit ? { unit: x.unit } : {}) })), stack, note: today ? `As it was on ${today}.` : "As it was when this was made." });
      left.push(`changes made to the sheet later, in the chart “${name}”: it keeps today's numbers`);
    }
  }
  for (const t of tables) {
    if (drawn.has(t)) continue;
    const to = cards.get(t), over = t.label.time;
    if (!t.measures.length) {
      const state = (c) => /status|state|stage|phase|type|kind|category|priority/i.test(c.name);
      const cs = [...t.groups].sort((a, b) => state(b) - state(a)).slice(0, 2);
      if (!cs.length && t.repeats && t.label.distinct <= 40) cs.push(t.label);
      for (const c of cs) {
        const k = `${t.id}_count_${idOf(c.name)}`;
        calcs.push(`dash.calc(${js(k)}, {inputs: [${js(t.src)}], title: ${js(`How many of each ${c.name}`)}, description: "Rows counted.",
  fn: (rows) => counted(rows, ${js(c.name)})});`);
        card(to, { name: `How many of each ${c.name}`, kind: c.time ? "columns" : "bars", src: k, label: c.name, series: [{ field: "rows" }] });
      }
      continue;
    }
    const by = over && t.repeats ? t.groups.find((c) => c.distinct <= MAX_SERIES + 1) : null;
    // measures of one size and unit share a chart; the others get their own
    const size = (m) => Math.max(...m.vals.map((v) => (typeof v === "number" ? Math.abs(v) : 0)));
    const sets = [];
    for (const m of t.measures.slice(0, 6)) {
      const on = !by && sets.find((x) => x[0].unit === m.unit && x[0].by === m.by && x.length < MAX_SERIES && Math.max(size(x[0]), size(m)) <= 6 * Math.max(1e-9, Math.min(size(x[0]), size(m))));
      if (on) on.push(m); else sets.push([m]);
    }
    for (const ms of sets.slice(0, 2)) {
      if (by) {
        const m = ms[0], k = `${t.id}_${idOf(m.name)}_by_${idOf(by.name)}`;
        const all = [...new Set(by.texts.filter(Boolean))];
        calcs.push(`dash.calc(${js(k)}, {inputs: [${js(t.src)}], title: ${js(`${m.name} by ${t.label.name} and ${by.name}`)}, description: ${js(`One row for each ${t.label.name}, a column for each ${by.name}.`)},
  fn: (rows) => across(rows, ${js(t.label.name)}, ${js(by.name)}, ${js(m.name)}, ${js(m.by)})});`);
        card(to, { name: `${m.name} by ${t.label.name}, for each ${by.name}`, kind: m.by === "mean" ? "line" : "columns", src: k, label: t.label.name, series: all.map((v) => ({ ...field(m), field: v })), stack: m.by !== "mean" });
      } else {
        const name = `${list(ms.map((m) => m.name))} by ${t.label.name}`, src = grouped(t, ms);
        const many = !over && t.label.distinct > MAX_BARS;
        card(to, { name, kind: over ? (t.label.distinct > 14 ? "line" : "columns") : ms.length > 1 && t.label.distinct <= 8 ? "columns" : "bars", src, label: t.label.name, series: ms.map(field), ...(many ? { cut: MAX_BARS, note: `The ${MAX_BARS} highest; the table has them all.` } : {}) });
      }
    }
  }

  // ---------- headline figures
  // years side by side as columns: each against the one before, the last first in words
  const years = main && main.measures.length > 1 && main.measures.every((m) => TIMES.some((re) => re.test(m.head)));
  const figs = !main ? [] : years ? main.measures.slice(-MAX_FIGURES) : main.measures.slice(0, MAX_FIGURES);
  let lede = "", tiles = "";
  if (figs.length) {
    const time = main.label.time;
    calcs.push(`dash.calc("figures", {inputs: [${js(main.src)}], title: "Headline figures", description: ${js(`Each number column of ${main.title}, ${time ? "the last one against the one before" : "with its highest"}.`)},
  fn: (rows) => ${js(figs.map((m) => ({ ...field(m), by: m.by, ...(years && m !== main.measures[0] ? { was: main.measures[main.measures.indexOf(m) - 1].name } : {}) })))}.map((m) => headline(rows, ${js(main.label.name)}, m, ${time}))});`);
    const n = years ? figs.length - 1 : 0, m = figs[n];
    lede = `<p class="lede" id="lede">${esc(m.name)} ${m.by === "mean" ? "is" : "comes to"} <b data-draw="lede_value" data-source="figures" data-row="${n}" data-field="value">—</b> ${m.by === "mean" ? "on average" : "in all"}. The highest is <b data-draw="lede_top" data-source="figures" data-row="${n}" data-field="highest">—</b>, with <b data-draw="lede_most" data-source="figures" data-row="${n}" data-field="most">—</b>.</p>`;
    draws.push(`for (const [name, field] of [["lede_value", "value"], ["lede_top", "highest"], ["lede_most", "most"]]) dash.draw(name, (el) => figure(el, ${n}, field));`);
    tiles = `<div class="tiles">\n${figs.map((f, i) => `<section class="card" id="figure${i + 1}" data-embeddable>\n<h3>${esc(f.name)}, ${f.by === "mean" ? "average" : "total"}</h3>\n<div class="big dash-skeleton" data-draw="figure${i}" data-source="figures" data-row="${i}" data-field="value">—</div>\n<p class="note" data-draw="compare${i}" data-source="figures" data-row="${i}" data-field="compare"></p>\n</section>`).join("\n")}\n</div>`;
    draws.push(`for (let i = 0; i < ${figs.length}; i++) { dash.draw("figure" + i, (el) => figure(el, i, "value")); dash.draw("compare" + i, (el) => figure(el, i, "compare")); }`);
  } else if (main) {
    calcs.push(`dash.calc("figures", {inputs: [${js(main.src)}], title: "Headline figures", description: "Rows counted.", fn: (rows) => [{value: rows.length}]});`);
    lede = `<p class="lede" id="lede"><b data-draw="lede_value" data-source="figures" data-row="0" data-field="value">—</b> rows in ${esc(main.title)}.</p>`;
    draws.push(`dash.draw("lede_value", (el) => figure(el, 0, "value"));`);
  }

  // ---------- the rows themselves
  const tableCard = (t, n) => {
    draws.push(`dash.draw("rows${n}", (el) => rowsInto(el, ${js(t.src)}, ${js(t.cols.map(field))}, ${js(t.key ? t.key.map((c) => c.name) : [])}));`);
    return `<section class="card" id="table${n}">
<h3>${esc(main === t || cards.get(t).length ? "Every row" : t.title)}</h3>
<div class="scroll"><table data-source="${esc(t.src)}"${t.key ? ` data-row-key="${esc(t.key.map((c) => c.name).join(","))}"` : ""}>
<thead><tr>${t.cols.map((c) => `<th${c.measure ? ' class="num"' : ""} data-field="${esc(c.name)}">${esc(c.head)}</th>`).join("")}</tr></thead>
<tbody data-draw="rows${n}"></tbody>
</table></div>
</section>`;
  };
  const body = [];
  const ordered = main ? [main, ...tables.filter((t) => t !== main)] : [];
  ordered.forEach((t, i) => {
    const cs = cards.get(t);
    if (tables.length > 1) body.push(`<h2 id="part${i + 1}">${esc(t.title)}</h2>`);
    if (t.note && t !== main) body.push(`<p class="note">${esc(t.note)}</p>`);
    if (t === main && tiles) body.push(tiles);
    if (cs.length) body.push(`<div class="charts">\n${cs.join("\n")}\n</div>`);
    body.push(tableCard(t, i + 1));
  });
  if (aside.length) body.push(`<div class="charts">\n${aside.join("\n")}\n</div>`);

  // ---------- what no table holds
  const lines = [];
  if (heading == null && loose[0]?.words && !loose[0].number && loose[0].words.length <= 80 && loose[0].g.r1 <= 1) heading = loose.shift().words;
  loose.forEach((l, i) => {
    const k = idOf(`cells ${i + 1}`), g = l.g, head = g.r1 === 0;
    const range = { ...g, r1: head ? 0 : g.r1 - 1 };
    const pad = !head && [...Array(g.c2 - g.c1 + 1)].some((_, j) => l.B.has(g.r1 - 1, g.c1 + j));      // something over it: its first row names the columns then
    if (pad) range.r1 = g.r1;
    datasets[k] = { title: l.words && !l.number ? l.words.slice(0, 80) : `Cells ${rangeText(g)} on “${l.sheet.name}”`, description: `From the sheet “${l.sheet.name}”, ${rangeText(g)}.`, source: { kind: "sheet", artifact: id, sheet: l.sheet.name, range: rangeText(range) } };
    const looks = [];
    for (let r = g.r1; r <= g.r2; r++) looks.push([...Array(g.c2 - g.c1 + 1)].map((_, j) => { const t = engine.show(l.sid, r, g.c1 + j).text; return /%$/.test(t) ? "%" : (t.match(/^-?([$€£¥])/) || [])[1] || ""; }));
    draws.push(`dash.draw(${js(k)}, (el) => cells(el, ${js(k)}, ${head || pad}${looks.some((r) => r.some(Boolean)) ? `, ${js(looks)}` : ""}));`);
    lines.push(`<div class="cells" data-draw="${k}" data-source="${k}"></div>`);
  });
  if (lines.length) body.push(`<section class="card" id="also">\n<h3>Also in the sheet</h3>\n${lines.join("\n")}\n</section>`);
  if (left.length) body.push(`<section class="card" id="left">\n<h3>Not on this dashboard</h3>\n<p class="note">Still in the sheet:</p>\n<ul>\n${left.map((x) => `<li>${esc(x[0].toUpperCase() + x.slice(1))}</li>`).join("\n")}\n</ul>\n</section>`);

  const pick = filters.length ? `<div class="filters" id="filters">\n${filters.map((f) => `<label>${esc(f.field)} <select data-draw="${f.name}" aria-label="${esc(f.field)}"></select></label>`).join("\n")}\n</div>\n` : "";
  for (const f of filters) draws.push(`dash.draw(${js(f.name)}, (el) => choices(el, ${js(f.on)}, ${js(f.field)}, ${js(f.name)}));`);

  const page = `<meta name="dash-one-writer">
<meta name="dash-form" content="dashboard">
<style>
.page{display:grid;gap:var(--cds-gap-lg);grid-template-columns:minmax(0,1fr)}
h1{font-size:var(--cds-font-size-title);margin:0}
h2{font-size:var(--cds-font-size-heading);margin:var(--cds-gap-md) 0 0}
h3{font-size:var(--cds-font-size-body);margin:0 0 var(--cds-gap-sm);font-weight:600}
.lede{margin:0;font-size:var(--cds-font-size-heading);color:var(--color-fg-muted)}
.lede b{color:var(--color-fg);font-weight:600}
.note{margin:0;color:var(--color-fg-muted);font-size:var(--cds-font-size-caption)}
.card{background:var(--color-panel);border:1px solid var(--color-border-line);border-radius:var(--cds-radius);padding:var(--cds-pad-lg);min-width:0}
.card ul{margin:var(--cds-gap-xs) 0 0;padding-left:1.2em}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:var(--cds-gap-md)}
.tiles h3{font-weight:400;color:var(--color-fg-muted);margin:0}
.big{font-size:var(--cds-font-size-title);font-weight:600;font-variant-numeric:tabular-nums}
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr));gap:var(--cds-gap-md)}
.chart{min-height:90px;position:relative}
.chart svg{display:block;max-width:100%}
.keys{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:var(--cds-font-size-caption);color:var(--color-fg-muted);margin-bottom:var(--cds-gap-sm)}
.keys i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px}
.scroll{overflow:auto;max-height:440px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:6px 10px;border-bottom:1px solid var(--color-border-line);vertical-align:top}
th{position:sticky;top:0;background:var(--color-panel);font-weight:600;white-space:nowrap}
.num{text-align:right}
.cells + .cells{border-top:1px solid var(--color-border-line);margin-top:var(--cds-gap-sm);padding-top:var(--cds-gap-sm)}
.cells p{margin:0}
.cells table{width:auto}
.cells td{border:0;padding:2px 18px 2px 0}
@media print{.scroll{max-height:none}}
.filters{display:flex;flex-wrap:wrap;gap:var(--cds-gap-md)}
.filters select{font:inherit;color:var(--color-fg);background:var(--color-panel);border:1px solid var(--color-border-line);border-radius:var(--cds-radius);padding:6px 10px;margin-left:6px}
</style>
<div class="page">
<h1 id="title">${esc(heading || title)}</h1>
${[main?.note ? `<p class="note">${esc(main.note)}</p>` : "", lede, pick.trim(), ...body].filter(Boolean).join("\n")}
</div>
<script src="parts.js"></script>
<script>
${[...calcs, ...draws].join("\n")}
</script>
`;
  return { page, parts: PARTS, datasets, params, files, left, tables: tables.length };
}

// What the page's script calls: files/parts.js of the new dashboard.
const PARTS = `// The parts this page is drawn with. index.html says which columns each one shows.

// A number as the sheet shows it: its money sign or percent, and its decimals.
function shown(v, {unit = "", places = 0} = {}) {
  if (v == null || v === "") return "";
  if (typeof v !== "number") return String(v);
  if (unit === "%") return (v * 100).toLocaleString("en-US", {maximumFractionDigits: 1}) + "%";
  const whole = Number.isInteger(v);
  return (v < 0 ? "-" : "") + unit + Math.abs(v).toLocaleString("en-US", {minimumFractionDigits: whole ? 0 : places, maximumFractionDigits: Math.max(places, whole ? 0 : 2)});
}
const short = (v, unit) => unit === "%" ? shown(v, {unit}) : (v < 0 ? "-" : "") + (unit || "") + (Math.abs(v) >= 10000 ? d3.format("~s")(Math.abs(v)).replace("G", "B") : Math.abs(v).toLocaleString("en-US", {maximumFractionDigits: 2}));
const numbers = (rows, field) => rows.map((r) => r[field]).filter((v) => typeof v === "number");
const worked = (values, by) => !values.length ? null : +(by === "mean" ? d3.mean(values) : d3.sum(values)).toPrecision(12);

// ---------- rows worked out

const picked = (rows, fields) => { const want = dash.params(); return rows.filter((r) => Object.entries(fields).every(([name, field]) => !want[name] || String(r[field] ?? "") === String(want[name]))); };
const together = (rows, label, fields) => d3.groups(rows.filter((r) => r[label] != null), (r) => r[label]).map(([k, rs]) => ({[label]: k, ...Object.fromEntries(Object.entries(fields).map(([f, by]) => [f, worked(numbers(rs, f), by)]))}));
const across = (rows, label, split, field, by) => d3.groups(rows.filter((r) => r[label] != null), (r) => r[label]).map(([k, rs]) => ({[label]: k, ...Object.fromEntries(d3.groups(rs, (r) => r[split]).filter(([s]) => s != null).map(([s, part]) => [s, worked(numbers(part, field), by)]))}));
const counted = (rows, field) => d3.groups(rows.filter((r) => r[field] != null), (r) => r[field]).map(([k, rs]) => ({[field]: k, rows: rs.length}));

// One headline: the total (or average), the highest, and how the last one compares with the one before.
function headline(rows, label, m, time) {
  const each = together(rows, label, {[m.field]: m.by}).filter((r) => r[m.field] != null);
  const top = d3.greatest(each, (r) => r[m.field]);
  const value = worked(numbers(rows, m.field), m.by);
  const out = {name: m.field, value, highest: top ? String(top[label]) : null, most: top ? top[m.field] : null, unit: m.unit, places: m.places, compare: ""};
  const last = each.at(-1), was = each.at(-2);
  const against = (a, b, name) => {
    if (a === b) return "the same as " + name;
    if (m.unit === "%") return Math.round(Math.abs(a - b) * 1000) / 10 + " points " + (a > b ? "up" : "down") + " on " + name;
    return b > 0 && a >= 0 ? Math.round(Math.abs(a - b) / b * 100) + "% " + (a > b ? "up" : "down") + " on " + name : "after " + shown(b, m) + " in " + name;
  };
  if (m.was) out.compare = against(value, worked(numbers(rows, m.was), m.by), m.was);
  else if (time && last && was) out.compare = last[label] + ": " + shown(last[m.field], m) + ", " + against(last[m.field], was[m.field], was[label]);
  else if (top && each.length > 1) {
    const share = m.by === "sum" && value > 0 && each.every((r) => r[m.field] >= 0) ? Math.round(top[m.field] / value * 100) : null;
    out.compare = "Highest: " + top[label] + (share == null ? ", " + shown(top[m.field], m) : ", " + share + "% of it");
  }
  return out;
}

// ---------- drawn

const words = (el, text) => { const p = document.createElement("p"); p.className = "note"; p.textContent = text; el.replaceChildren(p); };
// The rows of a source, or null with what it is waiting for or what went wrong said in its place.
function rowsFor(el, id) {
  const d = dash.data(id);
  if (d.status === "ok") return d.data;
  words(el, d.status === "loading" ? "Loading…" : d.message || "This didn't load");
  return null;
}
function figure(el, i, field) {
  const d = dash.data("figures"), r = d.status === "ok" ? d.data[i] : null;
  el.textContent = !r || r[field] == null ? (field === "compare" ? "" : "—") : typeof r[field] === "number" ? shown(r[field], r) : r[field];
}
function choices(el, id, field, name) {
  const d = dash.data(id), now = String(dash.params()[name] || "");
  const all = d.status === "ok" ? [...new Set(d.data.map((r) => r[field]).filter((v) => v != null).map(String))].sort(d3.ascending) : [];
  el.replaceChildren(...["", ...all].map((v) => { const o = document.createElement("option"); o.value = v; o.textContent = v || "All"; o.selected = v === now; return o; }));
  el.onchange = () => dash.setParams({[name]: el.value});
}
const MOST = 1000;
function rowsInto(el, id, cols, key) {
  const d = dash.data(id), rows = d.status === "ok" ? d.data : [];
  const line = (text) => { const tr = document.createElement("tr"), td = document.createElement("td"); td.colSpan = cols.length; td.className = "note"; td.textContent = text; tr.append(td); return tr; };
  if (d.status !== "ok") { el.replaceChildren(line(d.status === "loading" ? "Loading…" : d.message || "This didn't load")); return; }
  const out = rows.slice(0, MOST).map((r) => {
    const tr = document.createElement("tr");
    if (key.length) tr.dataset.key = key.map((k) => encodeURIComponent(String(r[k] ?? ""))).join(",");
    for (const c of cols) { const td = document.createElement("td"), v = r[c.field]; td.textContent = v === true ? "Yes" : v === false ? "No" : shown(v, c); if (typeof v === "number") td.className = "num"; tr.append(td); }
    return tr;
  });
  if (!rows.length) out.push(line("No rows"));
  if (rows.length > MOST) out.push(line("The first " + MOST.toLocaleString("en-US") + " of " + rows.length.toLocaleString("en-US") + " rows"));
  el.replaceChildren(...out);
}
// Cells as they stand in the sheet. first: the top row came as the columns' names.
function cells(el, id, first, looks) {
  const d = dash.data(id);
  if (d.status !== "ok") { rowsFor(el, id); return; }
  const rows = [...(first ? [d.columns] : []), ...d.data.map((r) => d.columns.map((c) => r[c]))];
  const text = (v, i, j) => shown(v, {unit: looks?.[i]?.[j] || ""});
  if (rows.every((r) => r.filter((v) => v != null && v !== "").length <= 1)) {
    el.replaceChildren(...rows.map((r, i) => { const p = document.createElement("p"), j = r.findIndex((v) => v != null && v !== ""); p.textContent = j < 0 ? "" : text(r[j], i, j); return p; }));
    return;
  }
  const t = document.createElement("table"), b = document.createElement("tbody");
  t.append(b);
  for (const [i, r] of rows.entries()) { const tr = document.createElement("tr"); b.append(tr); for (const [j, v] of r.entries()) { const td = document.createElement("td"); tr.append(td); td.textContent = text(v, i, j); if (typeof v === "number") td.className = "num"; } }
  el.replaceChildren(t);
}

// ---------- charts: columns, bars, line, area, pie, scatter

const fit = (text, w) => { const n = Math.max(3, Math.floor(w / 6.6)); return text.length > n ? text.slice(0, n - 1).trimEnd() + "…" : text; };
function chart(el, id, {type, label, series, stack, most, title}) {
  let rows = rowsFor(el, id);
  if (!rows) return;
  const name = (r, i) => label == null ? String(i + 1) : String(r[label] ?? "");
  rows = rows.filter((r) => series.some((s) => typeof r[s.field] === "number"));
  if (!rows.length) { words(el, "No numbers to draw"); return; }
  const unit = series.every((s) => s.unit === series[0].unit) ? series[0].unit : "";
  const color = (i) => dash.colors[i % dash.colors.length];
  const W = Math.max(260, el.clientWidth || 600);
  const say = (s, v) => (series.length > 1 ? s.field + ": " : "") + shown(v, s);
  const svg = (H) => d3.create("svg").attr("width", W).attr("height", H).attr("viewBox", [0, 0, W, H]).attr("role", "img").attr("aria-label", title + ": " + rows.slice(0, 12).map((r, i) => name(r, i) + " " + series.map((s) => say(s, r[s.field])).join(", ")).join("; "));
  const quiet = (g) => { g.selectAll("text").attr("fill", "var(--color-fg-muted)").attr("font-size", 12).attr("font-family", "var(--font-sans)"); g.selectAll("line,path").style("stroke", "var(--cds-chart-grid)"); return g; };
  const val = (r, s) => typeof r[s.field] === "number" ? r[s.field] : 0;
  const parts = [];
  const keys = (names) => { const d = document.createElement("div"); d.className = "keys"; names.forEach((n, i) => { const s = document.createElement("span"), k = document.createElement("i"); k.style.background = color(i); s.append(k, n); d.append(s); }); parts.push(d); };

  if (type === "pie") {
    const s = series[0], big = rows.filter((r) => val(r, s) > 0).sort((a, b) => val(b, s) - val(a, s)), rest = big.slice(7);
    const all = rest.length > 1 ? [...big.slice(0, 7), {[label]: "Other", [s.field]: d3.sum(rest, (r) => val(r, s))}] : big;
    const sum = d3.sum(all, (r) => val(r, s)), H = 260, g = svg(H), R = H / 2 - 6;
    keys(all.map((r, i) => name(r, i) + ", " + shown(val(r, s), s)));
    const arcs = d3.pie().sort(null).value((r) => val(r, s))(all), arc = d3.arc().innerRadius(R * .58).outerRadius(R);
    const c = g.append("g").attr("transform", "translate(" + W / 2 + "," + H / 2 + ")");
    c.selectAll("path").data(arcs).join("path").attr("d", arc).attr("fill", (d, i) => color(i)).attr("stroke", "var(--color-panel)").attr("stroke-width", 2).append("title").text((d, i) => name(d.data, i) + ": " + shown(val(d.data, s), s) + " (" + Math.round(val(d.data, s) / sum * 100) + "%)");
    parts.push(g.node());
    el.replaceChildren(...parts);
    return;
  }
  if (series.length > 1) keys(series.map((s) => s.field));

  if (type === "bars") {
    if (most || series.length === 1) rows = rows.slice().sort((a, b) => val(b, series[0]) - val(a, series[0]));
    if (most) rows = rows.slice(0, most);
    const thick = series.length > 1 && !stack ? 12 * series.length + 14 : 30, H = rows.length * thick + 4;
    const left = Math.min(W * .4, 12 + 6.8 * d3.max(rows, (r, i) => name(r, i).length)), g = svg(H);
    const sums = rows.map((r) => stack ? d3.sum(series, (s) => Math.max(0, val(r, s))) : d3.max(series, (s) => val(r, s)));
    const x = d3.scaleLinear().domain([Math.min(0, d3.min(rows, (r) => d3.min(series, (s) => val(r, s)))), Math.max(d3.max(sums), 0) || 1]).range([left, W - 64]);
    rows.forEach((r, i) => {
      const y = i * thick, row = g.append("g");
      row.append("text").attr("x", left - 8).attr("y", y + thick / 2).attr("dy", ".35em").attr("text-anchor", "end").attr("fill", "var(--color-fg)").attr("font-size", 13).text(fit(name(r, i), left - 8)).append("title").text(name(r, i));
      let from = 0;
      series.forEach((s, k) => {
        const v = val(r, s), each = stack ? thick - 12 : (thick - 12) / series.length, a = stack ? from : 0, b = a + v;
        row.append("rect").attr("x", Math.min(x(a), x(b))).attr("y", y + 6 + (stack ? 0 : k * each)).attr("width", Math.max(1, Math.abs(x(b) - x(a)) - (stack ? 1 : 0))).attr("height", each - (series.length > 1 && !stack ? 1 : 0)).attr("rx", 3).attr("fill", color(k)).append("title").text(name(r, i) + ", " + say(s, r[s.field]));
        if (stack) from += v;
      });
      if (stack || series.length === 1) row.append("text").attr("x", Math.max(x(stack ? from : val(r, series[0])), x(0)) + 6).attr("y", y + thick / 2).attr("dy", ".35em").attr("fill", "var(--color-fg-muted)").attr("font-size", 12).text(shown(stack ? from : r[series[0].field], series[0]));
    });
    parts.push(g.node());
    el.replaceChildren(...parts);
    return;
  }

  const H = 280, at = {t: 12, r: 12, b: 30, l: 12}, g = svg(H);
  const xs = type === "scatter" ? rows.map((r) => r[label]).filter((v) => typeof v === "number") : null;
  const heights = rows.map((r) => stack ? d3.sum(series, (s) => Math.max(0, val(r, s))) : d3.max(series, (s) => val(r, s)));
  const lows = rows.map((r) => d3.min(series, (s) => typeof r[s.field] === "number" ? r[s.field] : Infinity));
  // Columns and areas start at nought; a line may start higher, where its numbers are.
  const low = d3.min(lows), high = d3.max(heights), near = (type === "line" || type === "scatter") && low > 0 && high - low < high * .35;
  const y = d3.scaleLinear().domain([near ? low - (high - low) * .15 : Math.min(0, low), high > 0 ? high : 1]).nice(5).range([H - at.b, at.t]);
  at.l = 14 + 7 * d3.max(y.ticks(5), (v) => short(v, unit).length);
  const axis = quiet(g.append("g").attr("transform", "translate(" + at.l + ",0)").call(d3.axisLeft(y).ticks(5).tickSize(-(W - at.l - at.r)).tickFormat((v) => short(v, unit))));
  axis.select(".domain").remove();
  if (type === "scatter") {
    const x = d3.scaleLinear().domain(d3.extent(xs)).nice().range([at.l + 10, W - at.r - 6]);
    quiet(g.append("g").attr("transform", "translate(0," + (H - at.b) + ")").call(d3.axisBottom(x).ticks(6).tickSize(0).tickPadding(10).tickFormat((v) => short(v)))).select(".domain").remove();
    series.forEach((s, k) => rows.forEach((r) => { if (typeof r[label] === "number" && typeof r[s.field] === "number") g.append("circle").attr("cx", x(r[label])).attr("cy", y(r[s.field])).attr("r", 4.5).attr("fill", color(k)).attr("fill-opacity", .75).append("title").text(label + " " + shown(r[label]) + ", " + s.field + " " + shown(r[s.field], s)); }));
    parts.push(g.node());
    el.replaceChildren(...parts);
    return;
  }
  const marks = rows.map((_, i) => i);
  const x = type === "columns" ? d3.scaleBand().domain(marks).range([at.l, W - at.r]).paddingInner(.28).paddingOuter(.14) : d3.scalePoint().domain(marks).range([at.l + 8, W - at.r - 8]);
  const mid = (i) => x(i) + (type === "columns" ? x.bandwidth() / 2 : 0);
  const wide = (W - at.l - at.r) / rows.length, longest = d3.max(rows, (r, i) => Math.min(16, name(r, i).length)) * 7 + 10, every = Math.max(1, Math.ceil(longest / wide));
  const under = g.append("g");
  // the last one always has its name
  const runs = rows.map((r, i) => i).filter((i) => !i || name(rows[i], i) !== name(rows[i - 1], i - 1)), again = runs.length < rows.length;
  rows.forEach((r, i) => { if (again ? runs.includes(i) && runs.indexOf(i) % Math.max(1, Math.ceil(every * runs.length / rows.length)) === 0 : (rows.length - 1 - i) % every === 0) under.append("text").attr("x", mid(i)).attr("y", H - at.b + 18).attr("text-anchor", type !== "columns" && i === rows.length - 1 ? "end" : type !== "columns" && i === 0 ? "start" : "middle").text(fit(name(r, i), Math.max(longest, wide * every))); });
  quiet(under);
  if (type === "columns") {
    const bw = Math.min(x.bandwidth(), 64), each = stack ? bw : bw / series.length;
    rows.forEach((r, i) => {
      let from = 0;
      series.forEach((s, k) => {
        if (typeof r[s.field] !== "number") return;
        const a = stack ? from : 0, b = a + r[s.field];
        g.append("rect").attr("x", mid(i) - bw / 2 + (stack ? 0 : k * each)).attr("y", Math.min(y(a), y(b))).attr("width", Math.max(1, each - (series.length > 1 && !stack ? 2 : 0))).attr("height", Math.max(0, Math.abs(y(a) - y(b)) - (stack && k ? 1 : 0))).attr("rx", Math.min(3, each / 4)).attr("fill", color(k)).append("title").text(name(r, i) + ", " + say(s, r[s.field]));
        if (stack) from = b;
      });
      if (series.length === 1 && rows.length <= 14 && wide > 34) g.append("text").attr("x", mid(i)).attr("y", y(Math.max(0, val(r, series[0]))) - 5).attr("text-anchor", "middle").attr("font-size", 12).attr("fill", "var(--color-fg-muted)").text(short(val(r, series[0]), unit));
    });
    g.append("line").attr("x1", at.l).attr("x2", W - at.r).attr("y1", y(0)).attr("y2", y(0)).attr("stroke", "var(--cds-chart-axis)");
  } else {
    let base = rows.map(() => 0);
    series.forEach((s, k) => {
      const has = (i) => typeof rows[i][s.field] === "number", top = (i) => (stack ? base[i] : 0) + val(rows[i], s), under = base;
      if (type === "area") g.append("path").attr("d", d3.area().defined(has).x(mid).y0((i) => y(stack ? under[i] : Math.max(0, y.domain()[0]))).y1((i) => y(top(i)))(marks)).attr("fill", color(k)).attr("fill-opacity", stack ? .55 : .18);
      g.append("path").attr("d", d3.line().defined(has).x(mid).y((i) => y(top(i)))(marks)).attr("fill", "none").attr("stroke", color(k)).attr("stroke-width", 2).attr("stroke-linejoin", "round");
      marks.filter(has).forEach((i) => g.append("circle").attr("cx", mid(i)).attr("cy", y(top(i))).attr("r", rows.length > 40 ? 5 : 3.5).attr("fill", rows.length > 40 ? "transparent" : color(k)).append("title").text(name(rows[i], i) + ", " + say(s, rows[i][s.field])));
      if (stack) base = marks.map(top);
    });
  }
  parts.push(g.node());
  el.replaceChildren(...parts);
}
`;
