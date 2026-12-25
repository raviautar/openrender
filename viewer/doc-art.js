// OpenRender docs: chart and diagram blocks. Their text in the Markdown, what they say and, for a chart, its picture.
// Runs in Node and in the browser; no DOM.
//
// Both are fenced code in the file, so any other Markdown reader (and an older OpenRender) shows their text and keeps it.
// Everything about a block is inside its fence: a first line with more than the one word would not read as a fence in
// older copies.
//
//   ```chart                          ```mermaid
//   type: bar                         %% id: d7k2
//   title: Revenue by quarter         %% width: 60
//   caption: In thousands             %% caption: How an order moves
//                                     flowchart LR
//   Quarter,2025,2026                   A[Order] --> B{In stock?}
//   Q1,12,18                          ```
//   Q2,15,21
//   ```
//
// A chart: settings, one a line (type, title, line, caption, alt, width, id), an empty line, then its table as CSV: a first row
// of names, a first column of labels. type is bar, stacked, column (bars across), line, area, pie or scatter (whose first
// column is the x of each point). line names the columns drawn as a line over upright bars (a target): "Target", or
// several with commas. Cells are kept as typed ("$1200", "12%"), in quotes when there is a comma in them ("$1,200"). A scatter's
// x may be dates (2026-01-31). Tabs or a Markdown table are read as well.
// A diagram: Mermaid, with our settings as Mermaid comments above it.
// width is a share of the page in percent. id, when there is one, is how a comment and a merge know the block again;
// alt is what a screen reader says: before a chart's own numbers, instead of a diagram's words.
//
// In the model a block is {type: "chart" | "diagram", text}: text is everything between the fences.

import { PALETTE, CHART_LABELS, DASHES, chartSvg, withUnit, dayOf } from "./chart-draw.js";
import { chartSays, chartRows, sayShown } from "./chart-say.js";

export const ART_LANG = { chart: "chart", diagram: "mermaid" };
export const artType = (lang) => ({ chart: "chart", mermaid: "diagram" })[String(lang || "").toLowerCase()] || null;
export const isArt = (b) => !!b && (b.type === "chart" || b.type === "diagram");
// A picture (not a video): picked, commented on and given a caption as a whole, as a chart is.
export const isPicture = (b) => !!b && b.type === "image" && !b.video;
// A block a comment is on as a whole: a chart, a diagram or a picture.
export const isWhole = (b) => isArt(b) || isPicture(b);

export const CHART_KINDS = ["bar", "stacked", "column", "line", "area", "pie", "scatter"];
export const KIND_LABELS = CHART_LABELS;
const KIND_WORDS = {
  bars: "bar", "bar chart": "bar", columns: "bar", "stacked bar": "stacked", "stacked bars": "stacked", "stacked-bar": "stacked",
  horizontal: "column", "horizontal bar": "column", "horizontal-bar": "column", "bars across": "column", "bar across": "column", hbar: "column",
  lines: "line", "line chart": "line", "area chart": "area", "pie chart": "pie", donut: "pie", doughnut: "pie", points: "scatter", "scatter plot": "scatter",
};
const SETTINGS = ["type", "title", "line", "values", "caption", "alt", "width", "id", "from"];
const YES_NO = /^(yes|true|on|no|false|off)$/i;
const one = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
// More than this is not drawn or laid out in a table: a doc from anywhere must not hold up the server or the page.
const MAX = { rows: 2000, cols: 100, cells: 20000 };
const widthOf = (v) => { const n = Math.round(parseFloat(v)); return n >= 10 && n < 100 ? n : 0; };

const B36 = "abcdefghjkmnpqrstuvwxyz23456789";
export const newArtId = () => Array.from({ length: 6 }, () => B36[Math.floor(Math.random() * B36.length)]).join("");

// ---------- a chart's text

const SETTING = /^[ \t]*([A-Za-z][A-Za-z-]{0,20})[ \t]*:[ \t]?(.*)$/;

function cellsOf(line, sep) {
  if (sep === "|") {
    const t = line.trim().replace(/^\|/, "").replace(/(^|[^\\])\|$/, "$1");
    return t.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
  }
  const out = [];
  let cur = "", i = 0;
  for (; i < line.length;) {
    if (line[i] === '"' && !cur.trim()) {
      let j = i + 1, v = "";
      while (j < line.length && !(line[j] === '"' && line[j + 1] !== '"')) { if (line[j] === '"') j++; v += line[j++]; }
      cur = v;
      let rest = "";
      for (i = j + 1; i < line.length && line[i] !== sep; i++) rest += line[i];
      out.push(rest.trim() ? cur + rest.trimEnd() : cur); cur = null;
      if (i >= line.length) return out;
      i++; cur = "";
      continue;
    }
    if (line[i] === sep) { out.push(cur.trim()); cur = ""; i++; continue; }
    cur += line[i++];
  }
  out.push(cur.trim());
  return out;
}
// Whether a quoted cell is still open at the end of the line: its words go on in the next one.
function openQuote(line, sep) {
  for (let i = 0, start = true; i < line.length;) {
    if (start && line[i] === '"') {
      let j = i + 1;
      while (j < line.length && !(line[j] === '"' && line[j + 1] !== '"')) j += line[j] === '"' ? 2 : 1;
      if (j >= line.length) return true;
      i = j + 1; start = false;
      continue;
    }
    if (line[i] === sep) start = true; else if (line[i] !== " ") start = false;
    i++;
  }
  return false;
}
// Lines as rows: a cell in quotes may hold a line break (at most 20 lines, else the quote was only a quote).
function rowsIn(lines, sep) {
  if (sep === "|") return lines;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i], k = i;
    if (l.includes('"') && openQuote(l, sep)) {
      let all = l;
      while (k + 1 < lines.length && k - i < 20 && openQuote(all, sep)) all += " " + lines[++k];
      if (openQuote(all, sep)) k = i; else l = all;
    }
    out.push(l); i = k;
  }
  return out;
}
const csvCell = (v) => { const s = one(v); return /[",\t|]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

// The table as comma-separated text, a row a line.
export const csvOf = (rows) => rows.map((r) => { const l = r.map(csvCell).join(","); return l.trim() ? l : '""' + l; });

// {type, title, line, values?: true (each value written on the chart), caption, alt, width, id, from, more: [other settings as written], rows: [[text]], problem?, big?}. A setting
// written twice counts the first time, and a width that is no share of the page is kept as written: both are in more.
// big: too much to draw; its rows are then as long as they were written.
export function readChart(text) {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  const c = { type: "bar", title: "", line: "", caption: "", alt: "", width: 0, id: "", from: "", more: [], rows: [] };
  const had = new Set();
  let i = 0, begun = false;
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) { if (begun) { i++; break; } continue; }
    begun = true;
    const m = SETTING.exec(l), k = m?.[1].toLowerCase();
    // (The table may start without an empty line above it: its first row is no setting.)
    const v = one(m?.[2]), other = k === "values" && !YES_NO.test(v);      // (a setting of somebody's own by that name)
    if (!m || ((!SETTINGS.includes(k) || other) && /,|\t|\|/.test(l))) break;
    if (other) { c.more.push(l.trim()); continue; }
    if (had.has(k) || (k === "width" && !widthOf(v) && !/^(100\s*%?)?$/.test(v))) { c.more.push(l.trim()); continue; }
    if (SETTINGS.includes(k) && v) had.add(k);
    if (k === "type") {
      const w = v.toLowerCase();
      c.type = CHART_KINDS.includes(w) ? w : KIND_WORDS[w] || "bar";
      if (v && c.type === "bar" && w !== "bar" && KIND_WORDS[w] !== "bar") { c.kind = v; c.problem = `“${v}” isn't a kind of chart. Use column (or bar: they stand up), bar across, stacked, line, area, pie or scatter.`; }
    } else if (k === "width") c.width = widthOf(v);
    else if (k === "values") { if (/^(yes|true|on)$/i.test(v)) c.values = true; }
    else if (SETTINGS.includes(k)) c[k] = v;
    else c.more.push(l.trim());
  }
  const body = lines.slice(i).filter((l) => l.trim());
  let wide = "";
  if (body.length) {
    const first = body[0];
    const sep = /^\s*\|/.test(first) ? "|" : first.includes("\t") ? "\t" : !first.includes(",") && first.includes(";") ? ";" : !first.includes(",") && first.includes("|") ? "|" : ",";
    // (The second line of a Markdown table is its rule; dashes further down are a row of the table.)
    const rows = rowsIn(body.filter((l, k) => !(sep === "|" && k === 1 && /^[\s|:-]+$/.test(l) && l.includes("-"))), sep).map((l) => cellsOf(l, sep));
    const n = rows.reduce((x, r) => Math.max(x, r.length), 0);
    if (rows.length > MAX.rows || n > MAX.cols || rows.length * n > MAX.cells) { c.big = true; c.rows = rows; c.problem ||= `This chart is too big to draw: at most ${MAX.rows.toLocaleString("en-US")} rows, ${MAX.cols} columns and ${MAX.cells.toLocaleString("en-US")} cells. Put the numbers in a sheet, or fewer of them here.`; }
    else {
      // A number past the last name: an amount cut at its comma, or a first row without its corner.
      const names = rows[0].length, over = rows.find((r, i) => i && r.some((v, k) => k >= names && cellNumber(v)));
      if (over) wide = `“${cut(over.join(sep), 40)}” has ${over.length} cells and the first row ${names}, so numbers may stand under the wrong name. ${sep === "," ? 'Put quotes around a number with a comma in it ("1,200"), and give' : "Give"} every column a name in the first row, the column of labels too.`;
      c.rows = rows.map((r) => Array.from({ length: n }, (_, k) => r[k] ?? ""));
    }
  }
  if (!c.problem) {
    const d = chartNumbers(c);
    if (!c.rows.length) c.problem = "This chart has no numbers yet.";
    else if (!d.series.length) c.problem = c.rows.length < 2 ? "This chart has no numbers yet: add a row under its first one." : "None of this chart's values are numbers.";
    else if (c.line) {
      const { names, missing } = linesOf(c, d.series), said = list(d.series.map((s) => `“${s.name}”`));
      if (!["bar", "stacked", "line"].includes(c.type)) c.problem = `“line: ${c.line}” works in a bar or a stacked chart, not in this kind.`;
      else if (missing.length) c.problem = `“line: ${c.line}” names no column of numbers called ${list(missing.map((n) => `“${n}”`))}. There ${d.series.length > 1 ? "are" : "is"} ${said}.`;
      else if (c.type !== "line" && names.size === d.series.length) c.problem = `“line: ${c.line}” leaves no bars. Use type: line, or name fewer columns.`;
    }
    if (!c.problem) { const said = [wide, ...misread(c, d)].filter(Boolean); if (said.length) c.problem = said.join(" "); }
  }
  return c;
}

// What a chart that draws doesn't show as it is meant, in words.
function misread(c, d) {
  const out = [];
  if (c.type === "pie") {
    const low = belowZero(d);
    if (low.length) out.push(`Not in the picture: ${few(low.map(([l, v]) => `${l}, ${v}`))}. A pie can't show a number below zero.`);
  }
  for (const s of c.type === "pie" ? d.ys.slice(0, 1) : d.ys) {
    const units = new Set(s.signs.filter(Boolean));
    if (units.size > 1) out.push(`“${s.name}” has ${list([...units])} in one column, so its numbers are drawn without a sign.`);
    const bare = units.size === 1 && units.has("%") ? s.values.flatMap((v, i) => (!s.signs[i] && Math.abs(v || 0) > 1 ? [[v, i]] : [])) : [];
    if (bare.length) out.push(`“${s.name}” is in percent, and these cells have no % sign: ${few(bare.map(([n, i]) => `${d.labels[i]}, drawn as ${withUnit(n, "%")}`))}.`);
  }
  if (c.type !== "pie") {
    const top = (s) => s.values.reduce((x, v) => Math.max(x, Math.abs(v || 0)), 0), shares = d.ys.filter((s) => s.unit === "%"), rest = d.ys.filter((s) => s.unit !== "%");
    if (shares.length && rest.length && Math.max(...shares.map(top)) * 10 < Math.max(...rest.map(top))) out.push(`${list(shares.map((s) => `“${s.name}”`))} ${shares.length > 1 ? "are" : "is"} in percent and lie${shares.length > 1 ? "" : "s"} flat beside ${list(rest.map((s) => `“${s.name}”`))}: a chart has one scale. Draw the percents in a chart of their own.`);
  }
  return out;
}
const few = (xs, n = 5) => (xs.length > n ? `${xs.slice(0, n).join("; ")} and ${xs.length - n} more` : xs.join("; "));
// A pie's numbers below zero, with their names, as typed.
const belowZero = (d) => (d.ys[0]?.values || []).flatMap((v, i) => (v < 0 ? [[d.labels[i], d.ys[0].cells[i]]] : []));

// The columns that line names (either case), as they are called in the table, and the names that are none of them.
function linesOf(c, series) {
  const of = (n) => series.find((s) => s.name.toLowerCase() === n.toLowerCase())?.name;
  const said = !c.line ? [] : of(c.line) ? [c.line] : c.line.split(",").map(one).filter(Boolean);
  return { names: new Set(said.map(of).filter(Boolean)), missing: said.filter((n) => !of(n)) };
}

export function writeChart(c) {
  const out = [];
  // (A kind it doesn't know is kept as written until someone picks another.)
  out.push(`type: ${c.problem && c.kind ? c.kind : c.type || "bar"}`);
  for (const k of ["title", "line", "caption", "alt"]) if (one(c[k])) out.push(`${k}: ${one(c[k])}`);
  if (c.values) out.push("values: yes");
  if (widthOf(c.width)) out.push(`width: ${widthOf(c.width)}`);
  if (c.id) out.push(`id: ${one(c.id)}`);
  // (where its numbers came from: a sheet's chart, doc-sheet-chart.js)
  if (one(c.from)) out.push(`from: ${one(c.from)}`);
  out.push(...(c.more || []));
  return out.join("\n") + (c.rows?.length ? `\n\n${csvOf(c.rows).join("\n")}` : "");
}

// A cell taken apart: {digits, neg, unit, k: what they are times}. "($1.5M)" is 1.5, below zero, in $, times a million.
function apart(s) {
  let t = String(s ?? "").length > 60 ? "" : one(s);
  if (!t) return null;
  let neg = false, unit = "";
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1).trim(); }
  const sign = () => { const m = /^[-\u2212+]/.exec(t); if (m) { if (m[0] !== "+") neg = !neg; t = t.slice(1).trim(); } };
  sign();
  const cur = /^[$€£¥₹]/.exec(t) || /[$€£¥₹]$/.exec(t);
  if (cur) { unit = cur[0]; t = t.replace(cur[0], "").trim(); sign(); }
  if (/%$/.test(t)) { unit = "%"; t = t.slice(0, -1).trim(); }
  let k = 1;
  const big = /\d(\s*)(k|m|bn?)$/i.exec(t);
  // (800 m are metres or minutes; 800 M, 800m and €3 m are millions.)
  if (big) { k = big[2] === "m" && big[1] && !cur ? 1 : { k: 1e3, m: 1e6, b: 1e9 }[big[2][0].toLowerCase()]; t = t.slice(0, -big[2].length).trim(); }
  return { digits: t, neg, unit, k };
}
// Which of "," and "." is the decimal sign: the one that cells show which can be read no other way ("1.234,50", "2,5",
// "0,125"), when no cell shows the opposite. "1,200" and "1.200" alone show nothing.
const COMMA = /^\d{1,3}([.\u00a0\u202f '’]\d{3})+,\d+$|^\d+,\d{1,2}$|^\d{1,3},\d{4,}$|^0+,\d+$|^\d{1,3}(\.\d{3}){2,}$/;
const POINT = /^\d{1,3}([,\u00a0\u202f '’]\d{3})+\.\d+$|^\d+\.\d{1,2}$|^\d+\.\d{4,}$|^0*\.\d+$|^\d{1,3}(,\d{3}){2,}$/;
const commaIn = (cells) => cells.some((c) => c && COMMA.test(c.digits)) && !cells.some((c) => c && POINT.test(c.digits));
function numberOf(c, comma) {
  if (!c) return null;
  let t = c.digits;
  if (comma && /^\d{1,3}([.\u00a0\u202f '’]\d{3})+(,\d+)?$|^\d+,\d+$/.test(t)) t = t.replace(/[.\u00a0\u202f '’]/g, "").replace(",", ".");
  else if (/^(?!0,)\d{1,3}([,\u00a0\u202f '’]\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/[,\u00a0\u202f '’]/g, "");
  else if (/^\d{1,3}([.\u00a0\u202f '’]\d{3})+,\d+$/.test(t)) t = t.replace(/[.\u00a0\u202f '’]/g, "").replace(",", ".");
  else if (/^\d+,\d{1,2}$|^0+,\d+$/.test(t)) t = t.replace(",", ".");
  if (!/^(\d+(\.\d*)?|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  const n = Number(t) * c.k * (c.neg ? -1 : 1) * (c.unit === "%" ? 0.01 : 1);
  return Number.isFinite(n) ? { n, unit: c.unit } : null;
}
// A sheet's cell as a chart takes it: the value it holds, written so it reads back as that number in the unit it is shown
// in ("(1,200)" holding -1200.4 is "-1200.4", "12%" holding 0.1234 is "12.34%", "€3" holding 2.6 is "€2.6"). Its text when it
// holds no number, or when the text already reads as exactly the value.
export function valueCell(shown, value) {
  const t = String(shown ?? "");
  if (typeof value !== "number" || !Number.isFinite(value)) return t;
  const c = cellNumber(t);
  if (c && Math.abs(c.n - value) <= 1e-9 * Math.max(1, Math.abs(value))) return t;
  const v = (x) => String(Math.round(x * 1e9) / 1e9);
  if (c?.unit === "%") return `${v(value * 100)}%`;
  if (c?.unit) return `${value < 0 ? "-" : ""}${c.unit}${v(Math.abs(value))}`;
  return v(value);
}
// A cell as a number with its unit: "$1,200" is 1200 in $, "12%" is 0.12 in %, "1.5M" is 1500000; null when it is none.
export const cellNumber = (s) => columnNumbers([s])[0];
// A column's cells as numbers: one that can be read two ways ("1.200") is read as the others in its column are written.
export function columnNumbers(cells) {
  const all = cells.map(apart), comma = commaIn(all);
  return all.map((c) => numberOf(c, comma));
}

// The chart's table as the drawing takes it: {labels, series: [{name, values, unit, line?: true, signs, col, cells}], xNumbers, unit,
// ys: the series without the x}. signs: each value's own unit; col: its column in the table; cells: as typed.
export function chartNumbers(c) {
  const [head = [], ...rows] = c.big ? [] : c.rows || [];
  const n = head.length;
  const col = (k) => columnNumbers(rows.map((r) => r[k]));
  const labels = rows.map((r, i) => (n > 1 ? one(r[0]) : "") || String(i + 1));
  const series = [];
  for (let k = n > 1 ? 1 : 0; k < n; k++) {
    const vs = col(k);
    if (!vs.some(Boolean)) continue;
    const units = new Set(vs.filter(Boolean).map((v) => v.unit).filter(Boolean));
    series.push({ name: one(head[k]) || `Series ${series.length + 1}`, values: vs.map((v) => (v ? v.n : null)), unit: units.size === 1 ? [...units][0] : "", signs: vs.map((v) => v?.unit || ""), col: k, cells: rows.map((r) => one(r[k])) });
  }
  if (c.line && (c.type === "bar" || c.type === "stacked")) {
    const { names } = linesOf(c, series);
    if (names.size < series.length) for (const s of series) if (names.has(s.name)) s.line = true;
  }
  const shared = () => (series.length && series.every((s) => s.unit && s.unit === series[0].unit) ? series[0].unit : "");
  const unit = shared();
  if (c.type === "scatter" && n > 1) {
    const x = col(0);
    if (x.some(Boolean) && x.filter(Boolean).length * 2 >= x.length) {
      const xs = x.map((v) => (v ? v.n : null));
      return { labels, series: [{ name: one(head[0]), values: xs, unit: "" }, ...series], xNumbers: xs, unit, ys: series };
    }
  }
  return { labels, series, xNumbers: null, unit, ys: series };
}

// ---------- a diagram's text

const D_SETTING = /^[ \t]*%%[ \t]*(id|width|caption|alt)[ \t]*:[ \t]?(.*)$/i;
// {id, width, caption, alt, more: [a width as written, when it is no share of the page], code}: our settings stand above
// the code, as Mermaid comments. One that is there already is a comment of the code's own.
export function readDiagram(text) {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  const d = { id: "", width: 0, caption: "", alt: "", more: [], code: "" }, had = new Set();
  let i = 0;
  for (; i < lines.length; i++) {
    const m = D_SETTING.exec(lines[i]);
    const k = m?.[1].toLowerCase(), v = one(m?.[2]);
    if (!m || had.has(k)) break;
    if (k === "width" && !widthOf(v) && !/^(100\s*%?)?$/.test(v)) { d.more.push(lines[i].trim()); continue; }
    if (v) had.add(k);
    d[k] = k === "width" ? widthOf(v) : v;
  }
  d.code = lines.slice(i).join("\n");
  return d;
}
export function writeDiagram(d) {
  const out = [];
  if (d.id) out.push(`%% id: ${one(d.id)}`);
  if (widthOf(d.width)) out.push(`%% width: ${widthOf(d.width)}`);
  for (const k of ["caption", "alt"]) if (one(d[k])) out.push(`%% ${k}: ${one(d[k])}`);
  out.push(...(d.more || []));
  out.push(d.code || "");
  return out.join("\n");
}

export const readArt = (b) => (b.type === "chart" ? readChart(b.text) : readDiagram(b.text));
export const writeArt = (type, a) => (type === "chart" ? writeChart(a) : writeDiagram(a));
// A block's text with one or more settings changed, the rest left as it is.
// Blocks put in again (a paste, a copy) beside the ones they came from: an id that is taken gets a new one.
export function freshArt(blocks, others) {
  const taken = new Set(others.filter(isArt).map((b) => readArt(b).id).filter(Boolean));
  for (const b of blocks) {
    if (!isArt(b)) continue;
    const id = readArt(b).id;
    if (id && taken.has(id)) { b.text = setArt(b, { id: newArtId() }); b.raw = null; b.dirty = true; }
    taken.add(readArt(b).id);
  }
  return blocks;
}
// As plain code, where nothing draws or edits them (a design system's pages): the file stays the same either way.
export const artAsCode = (blocks) => blocks.map((b) => { if (!isArt(b)) return b; const { type, ...rest } = b; return { ...rest, type: "code", lang: ART_LANG[type] }; });
// A new one, to start from.
export const START = {
  chart: () => writeChart({ type: "bar", title: "", id: newArtId(), rows: [["", "2025", "2026"], ["Q1", "12", "18"], ["Q2", "15", "21"], ["Q3", "14", "24"]] }),
  diagram: () => writeDiagram({ id: newArtId(), code: EXAMPLES[0][1] }),
  timeline: () => writeDiagram({ id: newArtId(), code: EXAMPLES[1][1] }),
};
export const EXAMPLES = [
  ["Flowchart", "flowchart LR\n  A[Order comes in] --> B{In stock?}\n  B -->|Yes| C[Send it]\n  B -->|No| D[Order more]"],
  ["Timeline", "timeline\n  title Launch\n  March : First version\n  April : Try it with five teams : Fix what they find\n  June : Open to everyone"],
  ["Gantt chart", "gantt\n  title Plan\n  dateFormat YYYY-MM-DD\n  section Build\n  Design : a1, 2026-03-02, 10d\n  Make it : a2, after a1, 15d\n  section Launch\n  Try it : 2026-04-06, 12d"],
  ["Sequence", "sequenceDiagram\n  participant U as You\n  participant S as Server\n  U->>S: Save\n  S-->>U: Saved"],
  ["Mind map", "mindmap\n  root((Trip))\n    Pack\n      Tickets\n      Charger\n    Book\n      Train\n      Room"],
  ["States", "stateDiagram-v2\n  [*] --> Draft\n  Draft --> Review\n  Review --> Draft: Changes asked\n  Review --> Done\n  Done --> [*]"],
];
export function setArt(b, patch) { return writeArt(b.type, { ...readArt(b), ...patch }); }

const DIAGRAMS = [
  [/^(flowchart|graph)\b/, "Flowchart"], [/^sequenceDiagram\b/, "Sequence diagram"], [/^classDiagram/, "Class diagram"], [/^stateDiagram/, "State diagram"],
  [/^erDiagram\b/, "Entity diagram"], [/^gantt\b/, "Gantt chart"], [/^timeline\b/, "Timeline"], [/^journey\b/, "User journey"], [/^mindmap\b/, "Mind map"],
  [/^pie\b/, "Pie chart"], [/^gitGraph\b/, "Git graph"], [/^quadrantChart\b/, "Quadrant chart"], [/^requirementDiagram\b/, "Requirement diagram"], [/^C4/, "C4 diagram"],
  [/^sankey/, "Sankey diagram"], [/^xychart/, "Chart"], [/^block/, "Block diagram"], [/^packet/, "Packet diagram"], [/^kanban\b/, "Kanban board"], [/^architecture/, "Architecture diagram"],
  [/^radar/, "Radar chart"], [/^treemap/, "Treemap"], [/^zenuml\b/, "Sequence diagram"], [/^info\b/, "Diagram"],
];
// The line that says what kind of diagram it is, past the settings and comments Mermaid allows above it.
function kindLine(code) {
  const lines = String(code || "").split("\n");
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  if (lines[i]?.trim() === "---") { let k = i + 1; while (k < lines.length && lines[k].trim() !== "---") k++; if (k < lines.length) i = k + 1; }
  for (let dir = false; i < lines.length; i++) {
    const t = lines[i].trim();
    if (dir || /^%%\{/.test(t)) { dir = !/\}%%/.test(t); continue; }
    if (t && !t.startsWith("%%")) return t;
  }
  return "";
}
export const diagramKind = (code) => DIAGRAMS.find(([re]) => re.test(kindLine(code)))?.[1] || null;

// Its lines as far as a name or a description looks: a long line is cut and a long diagram left off, so that no pattern
// below runs over more than a little text.
function* shortLines(code) {
  let left = 20000;
  for (const raw of String(code || "").slice(0, 200000).split("\n")) {
    const l = raw.trim().slice(0, 300);
    if (!l) continue;
    yield l;
    if ((left -= l.length) < 0) return;
  }
}
function titleIn(code) {
  for (const l of shortLines(code)) { const m = /^title:?\s+(.+)$/.exec(l); if (m) return one(m[1]); }
  return "";
}
// The words in a diagram, as someone reading it sees them: its labels, not its arrows. For its description only, which is
// short: an export of the words takes the code (doc-text.js).
function diagramWords(code) {
  const out = [], seen = new Set(), bare = [], named = new Set();
  let size = 0;
  const add = (w) => { w = one(w.replace(/<br\s*\/?>/gi, " ").replace(/^["'`]+|["'`]+$/g, "")); if (w && !seen.has(w)) { seen.add(w); out.push(w); size += w.length; } };
  const kind = diagramKind(code), first = kindLine(code).slice(0, 300);
  for (const l of shortLines(code)) {
    if (size > 700) break;
    if (l.startsWith("%%") || l === "---" || /^(config|theme|look|layout):/.test(l) || l === first && !/^pie\b.*title/.test(l)) continue;
    const t = /^(?:title|section|accTitle|accDescr)\b:?\s+(.+)$/.exec(l) || /^title:\s*(.+)$/.exec(l);
    if (t) { add(t[1]); continue; }
    if (kind === "Timeline" || kind === "Gantt chart" || kind === "User journey") {
      if (!/^(dateFormat|axisFormat|tickInterval|excludes|todayMarker|weekday)\b/.test(l)) add(kind === "Timeline" ? l.replace(/^:\s*/, "").replace(/\s*:\s*/g, ", ") : l.split(":")[0]);
      continue;
    }
    if (kind === "Mind map") { const m = /[\[({]+"?([^\])}"]+)"?[\])}]+/.exec(l); add(m ? m[1] : l); continue; }
    if (kind === "Sequence diagram") { const m = /^(?:participant|actor)\s+\S+\s+as\s+(.+)$/.exec(l) || /^(?:participant|actor)\s+(.+)$/.exec(l) || /^[^:]+:\s*(.+)$/.exec(l); if (m) add(m[1]); continue; }
    if (kind === "State diagram") {
      if (/^(direction|\}|--$|end note)/.test(l)) continue;
      const s = /^state\s+"([^"]+)"/.exec(l) || /^state\s+([^\s{<]+)/.exec(l);
      if (s) { add(s[1]); continue; }
      const [line, said = ""] = [l.split(" : ")[0].split(/:(?!:)/)[0], l.slice(l.split(/:(?!:)/)[0].length + 1)];
      for (const w of line.split("-->")) if (w.trim() !== "[*]") add(w.replace(/^note\s+(left|right) of\s+/, ""));
      add(said);
      continue;
    }
    if (kind === "Class diagram" || kind === "Entity diagram") { if (!/^(direction|\}|<<)/.test(l)) add(l.replace(/[|}o]{2}(?=--|\.\.)|(--|\.\.)[|{o]{2}/g, " ").replace(/[<>|{}*~"]+|--+|\.\.+|\bclass\b|\bo(?=\s)/g, " ")); continue; }
    // Names of boxes that have no words of their own, and words on an arrow (-- like this -->).
    if (kind === "Flowchart" && !/^(subgraph|end|direction|style|classDef|class|click|linkStyle)\b/.test(l)) {
      for (const m of l.matchAll(/([\p{L}\p{N}_]+)[[({>]/gu)) named.add(m[1]);
      for (const m of l.matchAll(/(?:--|==|-\.) +([^-=.|>[\]]+) +(?:--|==|\.-)/g)) add(m[1]);
      for (const part of l.replace(/(?:--|==|-\.) +[^-=.|>[\]]+ +(?=--|==|\.-)/g, "--").split(/[-=.~]{2,}[>xo]?|&|;/)) { const n = /^\s*(?:\|[^|]*\|)?\s*([\p{L}\p{N}_]+)\s*(?::::\w+)?\s*$/u.exec(part); if (n) bare.push(n[1]); }
    }
    for (const m of l.matchAll(/\[\(?\[?\/?"?([^\]"/)]+)"?\/?\]|\(\[?\(?"?([^)"\]]+)"?|\{\{?"?([^}"]+)"?|\|"?([^|"]+)"?\||"([^"]+)"/g)) add(m[1] || m[2] || m[3] || m[4] || m[5] || "");
  }
  for (const n of bare) if (!named.has(n)) add(n);
  return out;
}

// ---------- what a block says

// The words of a block, for search, find, the history and suggestions: a chart's title, table and caption; a diagram's
// code and caption.
export function artWords(b) {
  if (b.type === "chart") { const c = readChart(b.text); return [c.title, ...c.rows.map((r) => r.join(", ")), c.caption].filter(Boolean).join("\n"); }
  const d = readDiagram(b.text);
  return [d.code.trim(), d.caption].filter(Boolean).join("\n");
}
// Its name in a line: its title, else its kind.
export function artName(b) {
  if (b.type === "chart") { const c = readChart(b.text); return c.title || c.caption || `${KIND_LABELS[c.type]} chart`; }
  const d = readDiagram(b.text);
  return d.caption || titleIn(d.code) || diagramKind(d.code) || "Diagram";
}

const list = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
// (Never half of an emoji at the end.)
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/[\ud800-\udbff]$/, "").trimEnd() + "…" : s);
// What the picture shows, for someone who can't see it. A chart with words of its own says those first and then its numbers as
// they are now, so words from before a change can't mislead. beside: what isn't drawn stands in words next to the picture.
export function artAlt(b, { beside = false } = {}) {
  const a = readArt(b);
  if (b.type === "diagram") {
    if (a.alt) return a.alt;
    const kind = diagramKind(a.code) || "Diagram", words = diagramWords(a.code);
    return cut(words.length ? `${kind}: ${words.join("; ")}` : kind, 600);
  }
  let says = chartSays(a, sayable(a));
  if (a.problem && !chartNumbers(a).ys.length) says = says.replace("No numbers in it.", a.problem);
  return cut([a.alt && a.alt.replace(/([^.!?…])$/, "$1."), says, beside ? "" : undrawn(a, says)].filter(Boolean).join(" "), 1200);
}
// A chart's numbers as chart-say.js takes them: what the picture is drawn from, what its first column is called, and the cells
// as they were typed.
function sayable(a) {
  const d = chartNumbers(a), first = (a.rows?.[0]?.length || 0) > 1 ? one(a.rows[0][0]) : "";
  return { ...d, over: first, x: first };
}
// {head, rows}: the numbers a chart is drawn from, as a plain table; null when there are none.
export function artTable(b) {
  const a = b.type === "chart" ? readArt(b) : null;
  if (!a || !chartNumbers(a).ys.length) return null;
  const t = chartRows(a, sayable(a));
  return { ...t, head: t.head.map((h, k) => h || (k ? `Column ${k + 1}` : "Name")) };
}

// What is wrong with a block, in words for the person and the agent; null when nothing is. A diagram is only read by
// Mermaid itself (doc-diagram.js): here just what can be seen without it.
export function artProblem(b) {
  if (b.type === "chart") return readChart(b.text).problem || null;
  const d = readDiagram(b.text);
  if (!d.code.trim()) return "This diagram is empty.";
  return diagramKind(d.code) ? null : `“${cut(kindLine(d.code) || d.code.trim().split("\n")[0], 40)}” isn't a kind of diagram. The first line says the kind, for example flowchart LR, sequenceDiagram, timeline or gantt.`;
}

// Mermaid's own words for an error, made plain: {message, line} with line counted in the code as the person sees it
// (Mermaid takes comments and settings out before it counts).
export function diagramError(said, code) {
  said = String(said || "");
  const lines = String(code || "").split("\n"), kept = [];
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  if (lines[i]?.trim() === "---") { let k = i + 1; while (k < lines.length && lines[k].trim() !== "---") k++; if (k < lines.length) i = k + 1; }
  for (let started = false, dir = false; i < lines.length; i++) {
    const t = lines[i].trim();
    if (dir || /^%%\{/.test(t)) { dir = !/\}%%/.test(t); continue; }
    if (t.startsWith("%%") || (!started && !t)) continue;
    started = true;
    kept.push(i);
  }
  const m = /line:? (\d+)/i.exec(said), line = m ? (kept[Number(m[1]) - 1] ?? Math.min(lines.length - 1, kept.at(-1) ?? 0)) + 1 : null;
  if (!diagramKind(code) || /No diagram type detected|UnknownDiagramError/i.test(said)) return { message: artProblem({ type: "diagram", text: code }) || "This kind of diagram isn't known.", line: null };
  if (/Maximum text size/i.test(said)) return { message: "This diagram is too big to draw.", line: null };
  if (line) return { message: `Line ${line} doesn't read as part of a ${(diagramKind(code) || "diagram").toLowerCase()}: “${cut(lines[line - 1].trim(), 60)}”.`, line };
  return { message: `This diagram can't be drawn: ${cut(one(said.split("\n")[0]).replace(/^Error:\s*/, ""), 160) || "its code has a mistake"}.`, line: null };
}

// ---------- a chart's picture

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// A chart in a few numbers for a card: its first series as shares of the largest, and whether they read as bars, a line or
// dots.
export function chartMarks(c) {
  const vs = (chartNumbers(c).ys[0]?.values || []).filter((v) => v != null).slice(0, 12), top = Math.max(...vs.map((v) => Math.abs(v)), 0);
  return { as: { line: "line", area: "line", scatter: "dots" }[c.type] || "bars", v: top ? vs.map((v) => Math.round((Math.max(0, v) / top) * 100) / 100) : [] };
}

export const PAPER = { ink: "#1d2433", muted: "#5b6472", line: "#dfe3ea", bg: "#ffffff" };
const KEY_LINE = 24;                 // how wide a line with dashes is in the key
// The page's own colours, and its design system's for the lines and bars (--doc-chart-1 and on: viewer/artifact.js docSystem):
// the picture changes with the theme and the system without being drawn again.
export const THEMED = { ink: "var(--ink)", muted: "var(--muted)", line: "var(--line)", bg: "var(--surface)", colours: PALETTE.map((c, i) => `var(--doc-chart-${i + 1}, ${c})`) };
// On paper (an export, a copied picture) of a doc on a design system: {ink, ink2, line, charts}, what it has none of ours.
export const paperOf = (look) => (!look ? PAPER : { ...PAPER, ...(look.ink ? { ink: look.ink } : {}), ...(look.ink2 ? { muted: look.ink2 } : {}), ...(look.line ? { line: look.line } : {}), ...(look.charts?.length ? { colours: chartColours(look.charts) } : {}) });
export const chartColours = (own) => [...own, ...PALETTE.filter((c) => !own.includes(c))].slice(0, PALETTE.length);

// Roughly how wide words are, for breaking a title and laying out the key (no DOM to ask): CJK takes a whole em.
const wide = (s, size, k = 0.55) => Array.from(s).reduce((n, ch) => n + (/[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFF60]|\p{Extended_Pictographic}/u.test(ch) ? 1 : /[il.,:;|!' ]/.test(ch) ? 0.3 : /[A-ZMW@%]/.test(ch) ? k * 1.22 : k), 0) * size;
// All of the words, on as many lines as they take; a word longer than a line goes on in the next.
function wrap(s, size, max) {
  const out = [], at = (t) => wide(t, size, 0.58), gap = at(" ");
  let cur = "", w = 0;
  for (const word of s.split(" ")) {
    const n = at(word);
    if (cur && w + gap + n > max) { out.push(cur); cur = ""; w = 0; }
    if (n <= max) { w += (cur ? gap : 0) + n; cur += (cur ? " " : "") + word; continue; }
    for (const ch of word) { const c = at(ch); if (cur && w + c > max) { out.push(cur); cur = ""; w = 0; } cur += ch; w += c; }
  }
  out.push(cur);
  return out;
}

// {svg, w, h}: the title, the chart and its key, w wide. Null when there is nothing to draw.
export function chartPicture(text, { w = 640, theme = PAPER, font = "Public Sans, system-ui, Arial, sans-serif" } = {}) {
  const c = typeof text === "string" ? readChart(text) : text;
  const d = chartNumbers(c);
  if (!d.ys.length) return null;
  w = Math.max(200, Math.round(w));
  const pad = 14, out = [];
  let y = 0;
  if (c.title) {
    const lines = wrap(c.title, 15, w - 2 * pad);
    y = 6;
    for (const l of lines) { y += 19; out.push(`<text x="${pad}" y="${y}" font-size="15" font-weight="600" fill="${theme.ink}">${esc(l)}</text>`); }
    y += 4;
  }
  // Bars across need room for every label.
  const plot = c.type === "column" ? Math.max(180, Math.min(640, 60 + d.labels.length * Math.max(26, 14 * d.ys.length + 10))) : Math.round(Math.max(190, Math.min(380, w * 0.52)));
  const svg = chartSvg({ type: c.type, title: "", legend: false, values: c.values, quiet: true, dashes: true }, d, { w, h: plot, font, ...theme });
  out.push(svg.replace("<svg ", `<svg x="0" y="${y}" `));
  y += plot;
  // The key: as many rows as it needs, so nothing is cut off on a phone.
  const pie = c.type === "pie", off = d.xNumbers && c.type === "scatter" ? 1 : 0;
  const names = pie ? d.labels.map((n, i) => [n, i]).filter(([, i]) => d.ys[0].values[i] > 0) : d.ys.map((s, i) => [s.name, i + off, s.line]);
  if (pie || names.length > 1) {
    let x = pad;
    y += 14;
    for (const [name, i, line] of names) {
      const t = cut(String(name), Math.max(8, Math.floor((w - 2 * pad - 14) / 7))), n = 14 + wide(t, 12) + 18;
      if (x > pad && x + n - 18 > w - pad) { x = pad; y += 19; }
      const fill = theme.colours?.[i % theme.colours.length] || PALETTE[i % PALETTE.length], dash = c.type === "line" && DASHES[i % DASHES.length];
      // (A line with dashes has them in the key too, so colour isn't all that tells two apart.)
      out.push(dash ? `<path d="M${x.toFixed(1)},${y - 4} h${KEY_LINE}" stroke="${fill}" stroke-width="2.2" stroke-dasharray="${dash}"/>` : `<rect x="${x.toFixed(1)}" y="${line ? y - 5.5 : y - 9}" width="10" height="${line ? 3 : 10}" rx="${line ? 1.5 : 2.5}" fill="${fill}"/>`);
      out.push(`<text x="${(x + (dash ? KEY_LINE + 5 : 15)).toFixed(1)}" y="${y}" font-size="12" fill="${theme.muted}">${esc(t)}</text>`);
      x += n + (dash ? KEY_LINE - 10 : 0);
    }
    y += 10;
  }
  const h = Math.round(y);
  return { w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="${esc(font)}"><rect width="${w}" height="${h}" fill="${theme.bg}"/>${out.join("")}</svg>` };
}

// The cells of a chart that its picture can't show, as words for an export: "Q2, Note: late", and what a pie leaves out because
// it is below zero. ("n/a" and dashes say nothing.) said: the chart in words (chartSays), which has some of them already.
export function undrawn(a, said = "") {
  if (a.big || !a.rows.length) return "";
  const out = [], xy = a.type === "scatter", rows = a.rows.slice(1), cols = a.rows[0].map((_, k) => columnNumbers(rows.map((r) => r[k])));
  const dates = xy && cols[0].filter(Boolean).length * 2 < rows.length && rows.filter((r) => dayOf(r[0]) != null).length * 2 >= rows.length, low = a.type === "pie" ? chartNumbers(a).ys[0] : null;
  rows.forEach((r, i) => r.forEach((v, k) => {
    if (said && said.includes(`${sayShown(one(v))}, not drawn`)) return;
    if (low?.col === k && low.values[i] < 0) { if (!said) out.push(`${[one(r[0]), one(a.rows[0][k])].filter(Boolean).join(", ")}: ${one(v)}`); return; }
    if ((!k && (!xy || (dates && dayOf(v) != null))) || cols[k][i] || !/[\p{L}\p{N}]/u.test(v) || /^(n\/?a|none|null|-)$/i.test(one(v))) return;
    out.push(`${[k ? one(r[0]) : `Row ${i + 1}`, one(a.rows[0][k])].filter(Boolean).join(", ")}: ${one(v)}`);
  }));
  return out.length ? `Not in the picture: ${out.join("; ")}.` : "";
}

// ---------- in HTML: the export, the printout and the clipboard

// How high a diagram gets on paper, in pages: at most this, or this when it was given a width.
export const PAPER_CAP = { most: 0.6, asked: 0.85 };
// A diagram's size on a page of w by h: its own, smaller where it doesn't fit; with a width (percent), that share of the
// biggest that fits.
export function onPaper(p, width, { w = 741, h = 981 } = {}) {
  const k = width ? (width / 100) * Math.min(w / p.w, (PAPER_CAP.asked * h) / p.h) : Math.min(1, w / p.w, (PAPER_CAP.most * h) / p.h);
  return { w: p.w * k, h: p.h * k, k };
}
// Its words are 14 px (doc-diagram-frame.js), 10.5 pt: what is wrong when they come out too small to read on paper, or null.
export function smallPrint(p, width, across = true) {
  const pt = 10.5 * onPaper(p, width, { w: across ? 741 : 640 }).k;
  if (pt >= 7) return null;
  const tall = p.h / p.w > 981 / (across ? 741 : 640);
  return `Its words come out at about ${pt.toFixed(1)} pt on paper, too small to read (7 or more is fine). ${width && onPaper(p, 0, { w: across ? 741 : 640 }).k > onPaper(p, width, { w: across ? 741 : 640 }).k ? "Take its width out, or give" : "Give"} it fewer boxes ${tall ? "one under another, or graph LR" : "in a row, or graph TD"}${across ? "" : ", or a wide page (set_doc_page)"}.`;
}

// A plain table with a name for every column and, where they have one, every row.
export const tableHtml = ({ head, rows }) => `<table><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, k) => (k ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join("")}</tr>`).join("")}</tbody></table>`;
export const svgUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
// pictures: {a diagram's code: {svg, w, h}}, drawn by a browser (lib/doc-art-export.mjs). A diagram nobody has drawn
// yet shows its code, and with said (an export's) a line that says so. as: "words" for the clipboard, where other apps
// take a table or code but no drawing.
export const UNDRAWN = "This diagram isn't drawn here: above is its code.";
export function artHtml(b, { pictures = null, pageWidth = 640, as = "picture", said = false, theme = PAPER } = {}) {
  const a = readArt(b), alt = artAlt(b, { beside: true });
  const cap = a.caption ? `<figcaption>${esc(a.caption)}</figcaption>` : "";
  const open = (cls) => `<figure class="art ${cls}"${a.width ? ` style="width:${a.width}%${cls === "diagram" ? `;--w:${a.width / 100}` : ""}"` : ""}>`;
  if (b.type === "chart") {
    const p = as === "words" ? null : chartPicture(a, { w: Math.round((pageWidth * (a.width || 100)) / 100), theme });
    const rest = p && undrawn(a);
    if (p) return `${open("chart")}${p.svg.replace("<svg ", `<svg role="img" aria-label="${esc(alt)}" `)}${cap}${rest ? `<figcaption>${esc(rest)}</figcaption>` : ""}</figure>\n<details class="nums"><summary>The numbers${a.title ? ` of “${esc(a.title)}”` : ""}</summary>${tableHtml(artTable(b))}</details>`;
    const rows = a.rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join("")}</tr>`).join("");
    return `${a.title ? `<p><strong>${esc(a.title)}</strong></p>` : ""}${rows ? `<table>${rows}</table>` : ""}${a.caption ? `<p>${esc(a.caption)}</p>` : ""}`;
  }
  const p = as === "words" ? null : pictures?.get(a.code);
  if (p?.svg) return `${open("diagram")}<img src="${svgUrl(p.svg)}" width="${Math.round(p.w)}" height="${Math.round(p.h)}" alt="${esc(alt)}">${cap}</figure>`;
  return `<pre${as === "words" ? "" : ` role="img" aria-label="${esc(alt)}"`}><code class="language-mermaid">${esc(a.code)}</code></pre>${said && a.code.trim() ? `<p><em>${UNDRAWN}</em></p>` : ""}${a.caption ? `<p>${esc(a.caption)}</p>` : ""}`;
}
