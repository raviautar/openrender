// A chart's kind as an agent says it, and as it is kept. The kept names are the old ones, so a chart made before draws
// the same on every version: "bar" stands up (Excel's and Google Sheets' Column chart), "column" lies across (their Bar
// chart). An agent means a standing one by both "column" and "bar"; one lying across is "bar across".
//   keptKind("column") -> "bar", keptKind("bar across") -> "column", keptKind("line") -> "line"
//   agentKind("column") -> "bar across"   (a kept kind in an agent's words)
//   kindSaid("column") -> "bars lying across"   (what a tool answers it became)
//   docChartsShown(md) / docChartsTaken(md): a doc's ```chart blocks with their type in an agent's words, and back
//   chartLinesTaken(text): the same for a piece of a doc an edit names (no fence round it)

const WORDS = {
  bar: "bar", bars: "bar", column: "bar", columns: "bar", "column chart": "bar", "bar chart": "bar", "clustered column": "bar", vertical: "bar", "vertical bar": "bar", "vertical bars": "bar",
  "bar across": "column", "bars across": "column", across: "column", horizontal: "column", "horizontal bar": "column", "horizontal bars": "column", hbar: "column", "bar horizontal": "column", "bars lying across": "column",
  "stacked column": "stacked", "stacked columns": "stacked", "stacked bar": "stacked", "stacked bars": "stacked",
};
const norm = (w) => String(w ?? "").trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");

// An agent's word -> the kept kind; a word that isn't about bars or columns as it was given.
export function keptKind(word) {
  const w = norm(word);
  return Object.hasOwn(WORDS, w) ? WORDS[w] : word;
}
// Whether a word is one of those (so it is translated, and nothing else is).
export const barWord = (word) => Object.hasOwn(WORDS, norm(word));
export const agentKind = (kept) => (kept === "column" ? "bar across" : kept);
export const kindSaid = (kept) => ({ bar: "standing columns (Excel's Column chart)", column: "bars lying across (Excel's Bar chart)", stacked: "stacked standing columns" })[kept] || null;

const TYPE_LINE = /^([ \t]*type[ \t]*:[ \t]*)(.*?)([ \t]*)$/im;
const FENCE = /(^|\n)(```+|~~~+)[ \t]*chart[ \t]*\n([\s\S]*?)\n\2[ \t]*(?=\n|$)/g;
const inCharts = (md, fn) => String(md ?? "").replace(FENCE, (all, lead, fence, body) => `${lead}${fence}chart\n${fn(body)}\n${fence}`);
// (only the settings at the top of a chart: its first type line)
const typeLine = (body, fn) => body.replace(TYPE_LINE, (l, a, v, b) => { const to = fn(v); return to == null ? l : `${a}${to}${b}`; });

export const docChartsShown = (md) => inCharts(md, (body) => typeLine(body, (v) => (norm(v) === "column" ? "bar across" : null)));
export const docChartsTaken = (md) => inCharts(md, (body) => typeLine(body, (v) => (barWord(v) ? keptKind(v) : null)));
export const chartLinesTaken = (text) => (typeof text === "string" ? text.replace(new RegExp(TYPE_LINE.source, "gim"), (l, a, v, b) => (barWord(v) ? `${a}${keptKind(v)}${b}` : l)) : text);
