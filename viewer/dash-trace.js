// OpenRender dashboards: which rows and columns of its sources a number on the page comes from. It runs in the page's
// frame (viewer/dash-page.js frameScript puts it there), and knows nothing of the page: no imports, no DOM.
//
// A number is worked out by the page's own code (dash.calc), whoever wrote it, so there is nothing to read it from. It is
// worked out again instead, with rows left out: what can go without the number changing plays no part in it. What stays is
// enough to make the number, by the page's own reckoning. A row that can go but whose amounts, higher and lower, both
// move the number (one like the average of all) stays too. Of two that would do alike (two months as high), the first stays.
//
//   traceOf(T, want, {ms, rest}) -> {sources: [{id, of, rows: [[first, how many], ...], n, fields, by}], late?, whole?} | {unknown: why}
//     T       {source, data: what source gives now, rows: {id: its rows}, columns: {id: names}, work(rows by id) -> what source gives then}
//     want    {field, row, key?: {column: value}}; no field: that row, all of it; no row either: all that source gives: the one
//             value it is, or everything in it (whole)
//     fields  the columns whose numbers make it; none: the rows are counted
//     by      the columns it is picked, grouped or timed by
//     only    {column, is: [its words]} or {column, not: [its words]}: what tells its rows from the others, when one column does
//     late    the time was up: the rows are enough for the number, and there may be too many

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
function same(a, b) {
  if (isNum(a) && isNum(b)) return close(a, b);
  if (a === b || (a == null && b == null)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  if (a instanceof Date || b instanceof Date) return +a === +b;
  if (a instanceof Map || a instanceof Set) return b.constructor === a.constructor && same([...a], [...b]);
  const k = Object.keys(a);
  return k.length === Object.keys(b).length && k.every((x) => Object.hasOwn(b, x) && same(a[x], b[x]));
}
const listOf = (d) => (Array.isArray(d) ? d : d && typeof d === "object" ? [d] : []);
export const runsOf = (list) => { const out = []; for (const i of list) { const l = out.at(-1); if (l && l[0] + l[1] === i) l[1]++; else out.push([i, 1]); } return out; };
const GONE = Symbol("gone"), FEW = 60;
// The column whose words the rows kept have and the others don't, a few on one of the two sides; of more, the one with the
// fewest words.
function apartBy(columns, rows, kept) {
  if (kept.length < 2 || kept.length === rows.length) return null;
  const mine = new Set(kept);
  let out = null, least = Infinity;
  for (const column of columns) {
    const is = new Set(), not = new Set();
    let words = true;
    for (let i = 0; i < rows.length && words; i++) { const v = rows[i][column]; if (v != null && typeof v !== "string") words = false; else (mine.has(i) ? is : not).add(v ?? ""); }
    if (!words || [...is].some((v) => not.has(v))) continue;
    if (Math.min(is.size, not.size) > 3 || is.size + not.size >= least) continue;
    least = is.size + not.size;
    out = is.size <= not.size || is.size === 1 ? { column, is: [...is] } : { column, not: [...not] };
  }
  return out;
}

export async function traceOf(T, want, { ms = 1500, rest = () => new Promise((r) => setTimeout(r, 0)) } = {}) {
  const ids = Object.keys(T.rows), base = listOf(T.data), all = want.field == null && !Number.isInteger(want.row), whole = all && !!T.data && typeof T.data === "object", b = all ? null : base[want.row];
  if (!all && (!b || (want.field != null && !Object.hasOwn(b, want.field)))) return { unknown: "row" };
  const own = (id) => (want.field == null ? T.columns[id].filter((c) => isNum(b[c])) : [want.field]);      // (of a row as it stands)
  // the source itself: the very cell
  if (ids.length === 1 && ids[0] === T.source) return all ? { whole: true, sources: [{ id: T.source, of: base.length, n: base.length, rows: [[0, base.length]], fields: [], by: [] }] } : { sources: [{ id: T.source, of: base.length, n: 1, rows: [[want.row, 1]], fields: own(T.source), by: [] }] };
  if (!ids.length) return { unknown: "nothing" };

  // the row the number is in, in another working out: by its key, else by the first words in it that no other row has, else by its place
  const only = b && Object.keys(b).find((k) => k !== want.field && typeof b[k] === "string" && b[k] && base.filter((r) => r?.[k] === b[k]).length === 1);
  const at = (d) => {
    if (all) return d;
    const l = listOf(d), r = want.key ? l.find((x) => x && Object.entries(want.key).every(([k, v]) => String(x[k] ?? "") === v)) : only ? l.find((x) => x?.[only] === b[only]) : l.length === base.length ? l[want.row] : undefined;
    return !r ? GONE : want.field == null ? r : Object.hasOwn(r, want.field) ? r[want.field] : GONE;
  };
  const target = at(T.data), t0 = Date.now(), late = () => Date.now() - t0 > ms;
  if (target === GONE) return { unknown: "row" };
  let slice = Date.now();
  const breathe = async () => { if (Date.now() - slice > 24) { await rest(); slice = Date.now(); } };
  const keep = Object.fromEntries(ids.map((id) => [id, T.rows[id].map((_, i) => i)]));
  // the number with these rows of id, some of their cells changed
  const work = (id, list, change = null) => {
    const rows = {};
    for (const k of ids) rows[k] = (k === id ? list : keep[k]).map((i) => { const r = { ...T.rows[k][i] }; if (k === id && change) change(r, i); return r; });
    try { return at(T.work(rows)); } catch { return GONE; }
  };
  const holds = (id, list) => { const v = work(id, list); return v !== GONE && same(v, target); };
  if (!holds(ids[0], keep[ids[0]])) return { unknown: "other" };       // it reads the clock, chance, or what the page keeps

  // a row that is one of the source's as it stands: no other needs a look
  if (b) for (const id of ids) {
    const cols = T.columns[id];
    if ((want.field != null && !cols.includes(want.field)) || !cols.every((c) => Object.hasOwn(b, c))) continue;
    const is = (r) => cols.every((c) => same(r[c] ?? null, b[c] ?? null)), hits = [];
    T.rows[id].forEach((r, i) => { if (is(r)) hits.push(i); });
    // (two that say the same: the second of them here is the second there)
    const nth = hits.length > 1 ? base.slice(0, want.row).filter((r) => r && is(r)).length : 0;
    if (hits.length > nth) return { sources: [{ id, of: T.rows[id].length, n: 1, rows: [[hits[nth], 1]], fields: own(id), by: [] }] };
  }

  const scaled = (by, out) => (r, i) => { if (out.has(i)) for (const c of Object.keys(r)) if (isNum(r[c])) r[c] *= by; };
  const sways = (id, group) => { const g = new Set(group); return [1.9, 0.4].every((by) => !same(work(id, keep[id], scaled(by, g)), target)); };
  const without = (list, group) => { const g = new Set(group); return list.filter((i) => !g.has(i)); };
  const drop = (id, group) => { const left = without(keep[id], group); if (!holds(id, left) || sways(id, group)) return false; keep[id] = left; return true; };

  let up = false;
  for (const id of ids) {
    if (!T.rows[id].length || drop(id, keep[id])) continue;
    // by what is in a column first: all of one month, all that say Open. The words themselves, and a date's month in front or behind
    const cuts = T.columns[id].flatMap((c) => [(v) => v, (v) => v.slice(0, 7), (v) => v.slice(-7)].map((cut, k) => {
      const by = new Map(), all = keep[id];
      for (const i of all) { const v = T.rows[id][i][c]; if (isNum(v) || (k && !/^\d[\d./-]{7,9}$/.test(String(v ?? "")))) return null; const w = cut(String(v ?? "")); if (!by.has(w)) { if (by.size > FEW) return null; by.set(w, []); } by.get(w).push(i); }
      return by.size > 1 && by.size <= FEW ? by : null;
    })).filter(Boolean).sort((x, y) => x.size - y.size);
    for (const by of cuts) {
      if (up ||= late()) break;
      for (const g of [...by.values()].reverse()) { if (up ||= late()) break; await breathe(); const here = new Set(keep[id]), mine = g.filter((i) => here.has(i)); if (mine.length && mine.length < here.size) drop(id, mine); }
    }
    // then by halves, down to single rows
    // (not for a whole chart: which single row it could do without says nothing)
    for (let size = whole ? 0 : Math.ceil(keep[id].length / 2); size >= 1 && !up; size = size === 1 ? 0 : Math.ceil(size / 2)) {
      for (let k = keep[id].length; k > 0; k -= size) { if (up ||= late()) break; await breathe(); const g = keep[id].slice(Math.max(0, k - size), k); if (g.length < keep[id].length) drop(id, g); }
    }
  }

  // Words that name something (the month that is highest): a row or two may be enough for them to come out the same, and
  // say nothing of why. The cells that say those words, or else all the rows, and what in them is compared.
  let uneven = false;
  if (typeof target === "string") {
    const said = ids.map((id) => [id, T.columns[id].find((c) => T.rows[id].some((r) => r[c] === target))]).find(([, c]) => c);
    if (said) { const [id, c] = said, rows = runsOf(T.rows[id].flatMap((r, i) => (r[c] === target ? [i] : []))); return { sources: [{ id, of: T.rows[id].length, n: rows.reduce((s, [, n]) => s + n, 0), rows, fields: [c], by: [] }] }; }
    if (ids.every((id) => !keep[id].length || same(work(id, keep[id], scaled(1.37, new Set(keep[id]))), target))) { uneven = true; up = false; for (const id of ids) if (keep[id].length) keep[id] = T.rows[id].map((_, i) => i); }
  }

  const sources = [];
  for (const id of ids) {
    if (!keep[id].length) continue;
    const fields = [], by = [];
    for (const c of T.columns[id]) {
      await breathe();
      const nums = keep[id].filter((i) => isNum(T.rows[id][i][c])).length;
      // (all of them higher alike leaves the highest where it is: then one up and the next down, a few ways)
      const moved = uneven ? [2, 3, 5, 7].map((m) => (r, i) => { if (isNum(r[c])) r[c] *= i % m ? 0.2 : 4; }) : [(r) => { if (isNum(r[c])) r[c] = r[c] * 1.37 + 1; }];
      if (nums ? moved.some((f) => !same(work(id, keep[id], f), target)) : keep[id].some((i) => T.rows[id][i][c] != null) && !same(work(id, keep[id], (r) => { r[c] = null; }), target)) (nums * 2 >= keep[id].length ? fields : by).push(c);
    }
    // (a source that only has to be there for the page's code to run plays no part)
    if (!fields.length && !by.length && ids.length > 1 && same(work(id, [...keep[id], ...keep[id]]), target)) continue;
    const only = apartBy(T.columns[id], T.rows[id], keep[id]);
    sources.push({ id, of: T.rows[id].length, n: keep[id].length, rows: runsOf(keep[id]), fields, by: only ? by.filter((c) => c !== only.column) : by, ...(only ? { only } : {}) });
  }
  return { sources, ...(whole ? { whole: true } : up ? { late: true } : {}) };
}
