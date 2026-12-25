// OpenRender dashboards: the cells a number comes from, in the Sources panel: said in words with their addresses, a way to
// them in the sheet, and the rows themselves. Which rows and columns they are, the page's frame works out (dash-trace.js);
// where those stand in the sheet comes with a source's answer (place, lib/sheets.mjs rows).
//
//   addressOf(source, result, {whole?}) -> {tab, name, ranges: ["E2:E13", "E20"], more: how many aren't named} | null
//   linkTo(source, result, {value, title}) -> "/a/<sheet>#cells=…" | null       opens the sheet with them lit (sheet-tour.js)
//   cellsHtml(trace, {pick, dataset(id), result(id), name(id), table, all}) -> HTML
//   traceFrom(answer) -> a trace with only the fields and kinds of value dash-trace.js gives

import { esc } from "./ui.js";

const count = (n) => (Number.isFinite(n) ? n : 0).toLocaleString("en-US");
const listed = (a) => (a.length < 3 ? a.join(" and ") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
const FEW = 5, LINKED = 60;

// The frame's answer, kept to what dash-trace.js gives: the frame runs the dashboard's own scripts too, and what comes
// from it goes into the owner's page.
const whole = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
const words = (a, most = 200) => (Array.isArray(a) ? a.filter((x) => typeof x === "string").slice(0, most) : []);
export function traceFrom(t) {
  if (!t || typeof t !== "object") return { unknown: "loading" };
  if (t.pending === true) return { pending: true };
  if (!Array.isArray(t.sources)) return { unknown: typeof t.unknown === "string" ? t.unknown.slice(0, 20) : "other" };
  const sources = t.sources.slice(0, 20).filter((s) => s && typeof s === "object" && typeof s.id === "string").map((s) => {
    const o = s.only && typeof s.only === "object" && typeof s.only.column === "string" ? { column: s.only.column, ...(Array.isArray(s.only.is) ? { is: words(s.only.is) } : { not: words(s.only.not) }) } : null;
    const rows = (Array.isArray(s.rows) ? s.rows : []).filter((r) => Array.isArray(r) && Number.isInteger(r[0]) && r[0] >= 0 && Number.isInteger(r[1]) && r[1] > 0).slice(0, 5000).map(([a, n]) => [a, n]);
    return { id: s.id, of: whole(s.of), n: whole(s.n), rows, fields: words(s.fields), by: words(s.by), ...(o ? { only: o } : {}), ...(s.made === true ? { made: true } : {}) };
  });
  return { sources, ...(t.whole === true ? { whole: true } : {}), ...(t.late === true ? { late: true } : {}) };
}

// Rows of the answer, as [first, how many] from 0, as rows of the sheet from 1.
export function sheetRows(runs, place) {
  const out = [];
  let k = 0, from = 0;      // place.rows[k] holds the answer's rows from `from` on
  for (let [first, n] of runs) {
    while (n > 0 && k < place.length) {
      const [r, m] = place[k];
      if (first >= from + m) { from += m; k++; continue; }
      const take = Math.min(n, from + m - first), at = r + first - from, l = out.at(-1);
      if (l && l[0] + l[1] === at) l[1] += take; else out.push([at, take]);
      first += take; n -= take;
    }
  }
  return out;
}

export function addressOf(s, r, { most = FEW } = {}) {
  const p = r?.place;
  if (!p?.rows?.length || !p.cols) return null;
  const rows = sheetRows(s.rows, p.rows), cols = r.columns || [];
  // none of its columns makes the number: the rows are counted, by what they say, or whole
  const names = s.fields.length ? s.fields : [...(s.only ? [s.only.column] : []), ...s.by];
  const spans = names.length ? names.map((f) => p.cols[cols.indexOf(f)]).filter(Boolean).map((c) => [c, c]) : [[p.cols[0], p.cols.at(-1)]];
  if (!spans.length || !rows.length) return null;
  // columns beside each other are one block
  const letters = (c) => [...c].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0), wide = [];
  for (const [a, b] of spans.sort((x, y) => letters(x[0]) - letters(y[0]))) { const l = wide.at(-1); if (l && letters(l[1]) + 1 === letters(a)) l[1] = b; else wide.push([a, b]); }
  const all = wide.flatMap(([a, b]) => rows.map(([at, n]) => (a === b && n === 1 ? `${a}${at}` : `${a}${at}:${b}${at + n - 1}`)));
  return { tab: p.tab, name: p.name, ranges: all.slice(0, most), more: Math.max(0, all.length - most) };
}

export function linkTo(s, r, { value = "", title = "" } = {}) {
  const a = addressOf(s, r, { most: LINKED });
  if (!a) return null;
  // (too many places for an address: from the first to the last of them)
  const q = new URLSearchParams({ cells: `${a.tab}!${a.ranges.join(",")}`, ...(value ? { value: value.slice(0, 40) } : {}), ...(title ? { of: title.slice(0, 80) } : {}), ...(a.more ? { more: String(a.more) } : {}) });
  return `/a/${encodeURIComponent(r.place.artifact)}#${q}`;
}

const WHY = {
  loose: "Nothing ties this number to the data, so there are no cells to show.",
  nothing: "This is written in the page's own code. No source is behind it, so there are no cells to show.",
  value: "Its source answers with a value, not with rows, so there are no cells to show.",
  loading: "Its source hasn't come in yet.",
};
const ELSE = "Its cells can't be named: working it out again from the same rows gives something else (it may go by today's date).";

export function cellsHtml(trace, { pick, name, result, table, all = false, title = "" }) {
  if (!trace) return "";
  const box = (html) => `<div class="dx-cells"><h3 class="dx-from">Comes from</h3>${html}</div>`;
  if (trace.pending) return box(`<p class="dx-muted">Looking up its cells…</p>`);
  if (trace.unknown || !trace.sources.length) return box(`<p class="dx-uncertain">${esc(WHY[trace.unknown] || ELSE)}</p>`);
  // a number in words that says not which value it is: all it is written from, and that this is all there is to say
  const lead = trace.whole && pick.untied ? `<p class="dx-uncertain">The page writes this itself, so which cells make this one number can't be said. All it is written from:</p>` : "";
  return box(lead + trace.sources.map((s) => {
    const r = result(s.id), rows = r?.rows || [], a = addressOf(s, r), link = a && linkTo(s, r, { value: trace.whole ? "" : pick.mark?.value || pick.shown || "", title });
    const where = a ? `${esc(a.name)}!${a.ranges.map(esc).join(", ")}${a.more ? ` and ${count(a.more)} more places` : ""}` : "";
    const b = (x) => `<b>${esc(x)}</b>`, one = s.n === 1, word = (v) => (v === "" ? "nothing" : `“${esc(String(v).slice(0, 40))}”`), or = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} or ${a.at(-1)}`);
    const only = !s.only ? "" : s.only.is ? ` with ${or(s.only.is.map(word))} in ${esc(s.only.column)}` : s.only.not.length === 1 && s.only.not[0] === "" ? ` with something in ${esc(s.only.column)}` : ` without ${or(s.only.not.map(word))} in ${esc(s.only.column)}`;
    const cells = s.fields.length > 4 ? `${s.fields.length} columns, ${b(s.fields[0])} to ${b(s.fields.at(-1))},` : listed(s.fields.map(b));
    const said = `${s.fields.length ? `${cells} in ` : ""}${one ? "1 row" : s.n === s.of ? `all ${count(s.n)} rows` : `${count(s.n)} of ${count(s.of)} rows`}${only}${s.fields.length || trace.whole || s.made || one ? "" : ", counted"}${!one && s.by.length ? `, by ${listed(s.by.slice(0, 4).map(esc))}` : ""}`;
    const idx = []; for (const [at, n] of s.rows) for (let i = at; i < at + n && idx.length < (all ? 500 : FEW); i++) idx.push(i);
    const at = a ? sheetRows(s.rows, r.place.rows).flatMap(([x, n]) => Array.from({ length: Math.min(n, 500) }, (_, i) => x + i)) : [];
    // its number first, then what it is picked by and what makes it: a narrow panel shows three or four
    const cols = r?.columns || [], first = cols[0], order = [...new Set([first, ...(s.only ? [s.only.column] : []), ...s.by, ...s.fields, ...cols])].filter((c) => cols.includes(c)), no = cols.includes("Row") ? "#" : "Row";
    return `<p class="dx-said">${said}</p>
      <p class="dx-addr">${where ? `<code>${where}</code>` : `<span class="dx-muted">${esc(name(s.id))}</span>`}${link ? ` <a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Show in the sheet</a>` : ""}</p>
      ${table(a ? [no, ...order] : order, idx.map((i, k) => (a ? { [no]: at[k], ...rows[i] } : rows[i])), { name: "these rows", max: idx.length, hlField: s.fields })}
      ${s.made ? `<p class="dx-muted dx-size">The page makes other rows of these before it reads them, so which of them it takes can't be said.</p>` : ""}
      ${s.n > FEW ? `<button type="button" class="linkish" data-a="allfrom">${all ? "Fewer rows" : s.n > 500 ? "The first 500 rows" : `All ${count(s.n)} rows`}</button>` : ""}`;
  }).join("") + (trace.late ? `<p class="dx-muted dx-size">It comes from these rows; there may be some among them it could do without.</p>` : ""));
}
