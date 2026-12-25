// A number on a slide that comes from a sheet: an element that holds only words, with data-oa-from naming a cell or a sum
// of a range, e.g. <p class="t-display" data-oa-from='{"sheet": "<id>", "cell": "E11"}'></p> or, in a sentence,
// <span data-oa-from='{"sheet": "<id>", "sum": "B2:B11"}'></span>. Written empty, it gets the sheet's number (as the sheet
// shows it; a sum of the values the cells hold, in the look of the cells it adds up). The slide keeps where it came from: when the sheet says otherwise
// the deck says so (staleFigures) and takes the new one in (setFigure). Runs in Node (the MCP tools) and in the browser.
//
// from: {sheet: its id, tab?: a tab's id or name, cell: "E11", at?} or {sheet, tab?, sum: "B2:B11", at?}
// at: {run, seq}, when the sheet was read (its moves, lib/sheets.mjs). Filled in, a figure keeps its tab's id and at, and
// is read where its cell is now: rows and columns put in, taken out, moved or sorted take it along, as they do a formula
// (lib/sheet-track.mjs); when its cell is gone it says so and keeps its number. A figure written before at has no way
// to follow: when its old number now stands elsewhere in its column (or on another tab), it says so and offers nothing.

import { formatValue, loc } from "./sheet-format.js";

const unesc = (s) => String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const escText = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const CELL = /^\$?[A-Z]{1,3}\$?\d{1,7}$/i, RANGE = /^\$?[A-Z]{1,3}\$?\d{1,7}:\$?[A-Z]{1,3}\$?\d{1,7}$/i;

// An element with data-oa-from and only words in it: {at, end, open (its opening tag), tag, text (as shown), from}.
export function figureTags(html) {
  const out = [], re = /<([a-z][\w-]*)\b([^>]*?\sdata-oa-from\s*=\s*("[^"]*"|'[^']*')[^>]*)>([^<]*)<\/\1\s*>/gi;
  for (let m; (m = re.exec(html));) {
    let from = null;
    try { from = fromOf(JSON.parse(unesc(m[3].slice(1, -1)))); } catch {}
    out.push({ at: m.index, end: m.index + m[0].length, open: `<${m[1]}${m[2]}>`, tag: m[1], text: unesc(m[4]).replace(/\s+/g, " ").trim(), from });
  }
  return out;
}

export function fromOf(f) {
  if (!f || typeof f !== "object" || typeof f.sheet !== "string" || !f.sheet) return null;
  const tab = typeof f.tab === "string" && f.tab ? { tab: f.tab } : {}, at = atOf(f.at);
  if (typeof f.cell === "string" && CELL.test(f.cell.trim())) return { sheet: f.sheet, ...tab, cell: f.cell.trim().replace(/\$/g, "").toUpperCase(), ...at };
  if (typeof f.sum === "string" && RANGE.test(f.sum.trim())) return { sheet: f.sheet, ...tab, sum: f.sum.trim().replace(/\$/g, "").toUpperCase(), ...at };
  return null;
}
export const atOf = (a) => (a && typeof a === "object" && typeof a.run === "string" && Number.isInteger(a.seq) ? { at: { run: a.run, seq: a.seq } } : {});
const named = (f) => f.cell || `the sum of ${f.sum}`;
const escAttr = (s) => String(s).replace(/[&<>']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;" }[c]));
// An opening tag with its data-oa-from saying from, in single quotes as an agent writes it.
const withFrom = (open, from) => open.replace(/(\sdata-oa-from\s*=\s*)("[^"]*"|'[^']*')/i, (m, a) => `${a}'${escAttr(JSON.stringify(from))}'`);

// "€ 1,234.5" -> {n: 1234.5, pre: "€ ", post: "", comma: true, dp: 1}, and "€ 1.234,5" the same where the sheet's language
// writes it so (locale); comma: its thousands stand apart. "(300)" and "-€ 300" are below zero (neg). null when it isn't a number.
export function numberIn(s, locale = "en-US") {
  const L = loc(locale), apart = L.group === " " ? "\\s" : `\\${L.group}`;
  const m = new RegExp(`^(\\D*?)(-?(?:[\\d.,](?:[\\d.,${L.group === " " ? "\\s" : ""}]*\\d)?))(\\D*)$`).exec(String(s ?? "").trim());
  if (!m || !/\d$/.test(m[2])) return null;
  const raw = m[2], comma = new RegExp(`${apart}\\d{3}(\\D|$)`).test(raw), [whole, part = ""] = raw.replace(new RegExp(apart, "g"), "").split(L.dec), n = Number(part ? `${whole}.${part}` : whole);
  if (!Number.isFinite(n)) return null;
  const neg = n < 0 || /[-\u2212]/.test(m[1]) || (m[1].includes("(") && m[3].includes(")"));
  return { n: neg ? -Math.abs(n) : n, pre: m[1], post: m[3], comma, dp: part.length, neg };
}
const digitsOf = (n, like, locale) => {
  const dp = Math.min(6, like?.dp || 0);
  return formatValue(Math.abs(n), `${like?.comma ? "#,##0" : "0"}${dp ? `.${"0".repeat(dp)}` : ""}`, locale).text;
};
// n in the look of the cells: a positive one in the first's, one below zero in the first negative cell's ("(850)", "-€850.00"),
// else with a "-" in front.
const shownAs = (n, like, negLike, locale) => {
  if (n < 0 && negLike) return `${negLike.pre}${digitsOf(n, { ...negLike, dp: like.dp, comma: like.comma }, locale)}${negLike.post}`;
  const pos = like?.neg ? { pre: like.pre.replace(/[-\u2212(]/g, "").replace(/^\s+/, ""), post: like.post.replace(/\)/g, "") } : like;
  return `${n < 0 ? "-" : ""}${pos?.pre || ""}${digitsOf(n, like, locale)}${pos?.post || ""}`;
};

// What GET sheet/values answers, as get gives it here (viewer/chart-line.js, mcp/slide-tools.mjs).
export const valuesGot = (j) => ({ rows: j.rows || [], values: j.values || null, locale: j.locale || null, at: { run: j.run, seq: j.seq }, sheet: j.sheet || null, sheets: j.sheets || null, followed: j.followed || null, gone: j.gone || null, lost: j.lost || null });

// get(sheet, tab, range, at) -> rows as shown, or {rows, values}: the values the cells hold (numbers as numbers), what a sum
// adds up; with at, also where the range is now (GET sheet/values?since): {at, sheet: {id, name}, followed: {range}} or
// {gone} or {lost}.
const read = async (get, from) => {
  const got = await get(from.sheet, from.tab || null, from.cell || from.sum, from.at || null);
  if (Array.isArray(got) || !got) return { rows: got || [], values: null };
  return { rows: got.rows || [], values: got.values || null, locale: got.locale || undefined, at: atOf(got.at).at || null, tab: got.sheet?.id || null, tabs: got.sheets || null, range: got.followed?.range || null, gone: got.gone || null, lost: got.lost || null };
};

// What the sheet says now, as words: a cell as it is shown; a sum of the values the cells hold (never of their look), shown
// in the look of its first number, with as many decimals as the most precise.
export async function valueOf(from, get) {
  return (await figureNow(from, get)).now;
}
// {now: the words, to: the figure's from as it is now (its cell where it is, its tab's id, read at)}; throws when it can't be
// read; {now: null, gone | lost} when its cell went, or can't be followed.
export async function figureNow(from, get) {
  const got = await read(get, from);
  if (got.gone || got.lost) return { now: null, gone: got.gone, lost: got.lost };
  const where = got.range || from.cell || from.sum, to = { sheet: from.sheet, ...(got.tab || from.tab ? { tab: got.tab || from.tab } : {}), [from.cell ? "cell" : "sum"]: where, ...(got.at ? { at: got.at } : from.at ? { at: from.at } : {}) };
  return { now: figureText({ ...from, [from.cell ? "cell" : "sum"]: where }, got), to, tabs: got.tabs };
}
const WRONG = /^#(?:N\/A|(?:REF|VALUE|DIV\/0|NUM|NULL|SPILL|CALC|CYCLE|ERROR)!|NAME\?)$/;
function figureText(from, { rows, values, locale }) {
  if (from.cell) {
    const v = rows?.[0]?.[0];
    if (v == null || String(v).trim() === "") throw new Error(`${from.cell} is empty`);
    return String(v);
  }
  // an error among them is no sum, as in the sheet
  const bad = (values || rows).flat().find((v) => typeof v === "string" && WRONG.test(v));
  if (bad) throw Object.assign(new Error(`a cell of ${from.sum} shows ${bad}, so there is no sum`), { bad: true });
  let total, used;
  if (values) {
    const cells = values.flatMap((r, i) => (r || []).map((v, k) => ({ v, look: numberIn(rows[i]?.[k], locale) })));
    used = cells.filter((c) => typeof c.v === "number" && Number.isFinite(c.v));
    total = used.reduce((t, c) => t + c.v, 0);
    used = used.map((c) => c.look || { pre: "", post: "", comma: false, dp: decimals(c.v), neg: c.v < 0 });
    // (a cell shown as 12% holds 0.12)
    if (used.length && /%/.test(used[0].pre + used[0].post)) total *= 100;
  } else {
    used = rows.flat().map((v) => numberIn(v, locale)).filter(Boolean);
    total = used.reduce((t, x) => t + x.n, 0);
  }
  if (!used.length) throw new Error(`nothing in ${from.sum} is a number`);
  const like = { ...used[0], dp: Math.max(...used.map((x) => x.dp)), comma: used.some((x) => x.comma) || Math.abs(total) >= 10000 };
  return shownAs(Math.round(total * 1e6) / 1e6, like, used.find((x) => x.neg && (x.pre || x.post)), locale);
}
const decimals = (v) => Math.min(6, (String(Math.round(v * 1e6) / 1e6).split(".")[1] || "").length);

// Every empty figure in html filled from its sheet, its from given its tab's id and when it was read: {html, filled, problems}.
export async function fillFigures(html, { get } = {}) {
  const tags = figureTags(html).filter((t) => !t.text);
  if (!tags.length) return { html, filled: 0, problems: [] };
  let out = "", last = 0, filled = 0;
  const problems = [];
  for (const t of tags) {
    if (!t.from) { problems.push(`data-oa-from takes {"sheet": "<its id>", "cell": "E11"} or {"sheet", "sum": "B2:B11"}`); continue; }
    let r;
    try { r = await figureNow(t.from, get); } catch (e) { problems.push(`the number from ${t.from.sheet} ${named(t.from)}: ${e.message}`); continue; }
    if (r.now == null) { problems.push(`the number from ${t.from.sheet} ${named(t.from)}: ${r.gone || r.lost}`); continue; }
    out += html.slice(last, t.at) + withFrom(t.open, r.to) + escText(r.now) + `</${t.tag}>`;
    last = t.end;
    filled++;
  }
  return { html: out + html.slice(last), filled, problems };
}

const same = (a, b) => String(a ?? "").replace(/\s+/g, " ").trim() === String(b ?? "").replace(/\s+/g, " ").trim();
// A figure from before at whose cell says otherwise: where its old number stands now, when that is somewhere else in its
// column, or in the same cell of another tab (one put in front of the one it named none of). null when it isn't found.
async function oldPlace(t, get, tabs) {
  const m = /^([A-Z]+)(\d+)$/.exec(t.from.cell || "");
  if (!m) return null;
  try {
    const got = await get(t.from.sheet, t.from.tab || null, `${m[1]}1:${m[1]}5000`, null), rows = Array.isArray(got) ? got : got?.rows || [];
    const i = rows.findIndex((r, k) => k !== Number(m[2]) - 1 && same(r?.[0], t.text));
    if (i >= 0) return `${m[1]}${i + 1}`;
  } catch {}
  if (t.from.tab || !Array.isArray(tabs)) return null;
  for (const x of tabs.slice(1, 12)) {
    try {
      const got = await get(t.from.sheet, x.id, t.from.cell, null), v = (Array.isArray(got) ? got : got?.rows || [])[0]?.[0];
      if (same(v, t.text)) return `${t.from.cell} of tab ${x.name}`;
    } catch {}
  }
  return null;
}

// The figures in html whose sheet now says otherwise: [{index, from, text, now, to}]. now: null when it can't be taken: its
// cell is gone (gone), can't be followed (lost), or (a figure from before at) its number now stands elsewhere (elsewhere),
// or the sheet can't be read. to: the figure's from where its cell is now, what Take writes with the number.
export async function staleFigures(html, get) {
  const out = [], tags = figureTags(html);
  for (let i = 0; i < tags.length; i++) {
    const t = tags[i];
    if (!t.from || !t.text) continue;
    let r = { now: null };
    try { r = await figureNow(t.from, get); } catch (e) { if (e.bad) r.why = e.message; }
    if (r.now != null && same(r.now, t.text)) continue;
    const f = { index: i, from: t.from, text: t.text, now: r.now, ...(r.to ? { to: r.to } : {}), ...(r.why ? { why: r.why } : {}), ...(r.gone ? { gone: r.gone } : {}), ...(r.lost ? { lost: r.lost } : {}) };
    if (!t.from.at && t.from.cell && !r.gone && !r.lost) {
      const where = await oldPlace(t, get, r.tabs);
      if (where) Object.assign(f, { now: null, elsewhere: where });
    }
    out.push(f);
  }
  return out;
}

// The index-th figure in html given the words now, its tag and attributes as they were; with to, its from as it is now.
export function setFigure(html, index, now, to = null) {
  const t = figureTags(html)[index];
  if (!t || now == null) return html;
  return html.slice(0, t.at) + (to ? withFrom(t.open, to) : t.open) + escText(now) + `</${t.tag}>` + html.slice(t.end);
}

// In a few words, for the slide and for get_deck: "183 (E11) is 190 in the sheet now", "183 (E11, now E12) is 190 …".
export function sayFigure(f) {
  const at = named(f.from) + (f.to && f.from.cell && f.to.cell && f.to.cell !== f.from.cell ? `, now ${f.to.cell}` : f.to && f.from.sum && f.to.sum && f.to.sum !== f.from.sum ? `, now ${f.to.sum}` : "");
  if (f.gone) return `${f.text} (${at}) is gone from the sheet: ${f.gone}; the slide keeps ${f.text}`;
  if (f.lost) return `${f.text} (${at}) can't be followed in the sheet any more: ${f.lost}; the slide keeps ${f.text}`;
  if (f.elsewhere) return `${f.text} (${at}) now stands in ${f.elsewhere}: the sheet's rows or tabs moved since the slide took it, so it keeps ${f.text}`;
  if (f.why) return `${f.text} (${at}): ${f.why} in the sheet now; the slide keeps ${f.text}`;
  return f.now == null ? `${f.text} (${at}) can't be read from the sheet now` : `${f.text} (${at}) is ${f.now} in the sheet now`;
}
