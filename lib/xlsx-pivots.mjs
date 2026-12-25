// OpenRender: a pivot table in an Excel file as a working one here (a PIVOT formula in viewer/sheet-pivot.js), so it goes on
// following its data. Only when it gives the figures the file holds: any other way of counting, a list picked by hand, a
// group by month, data changed since the last refresh, and it stays the values it came with.
//
//   openPivotTables({get, found, model, tables}) -> how many came as working ones (model changed in place)
//   openPivotReaders(model, lost) -> lost (readXlsx's) without the GETPIVOTDATA formulas that work on those
//
// A pivot with row fields only lies here cell for cell as in Excel. One with a column field has its total column first here,
// last in Excel: it comes in only when nothing else in the workbook names its tab.
import { parseRange, parseAddr, addr } from "../viewer/sheet-formula.js";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { pivotFormula } from "../viewer/sheet-pivot.js";
import { relsOf, canonXml } from "./xlsx-charts.mjs";

const unesc = (s) => String(s).replace(/&(?:lt|gt|quot|apos|amp|#(\d+)|#x([\da-f]+));/gi, (m, d, x) => (d || x ? String.fromCodePoint(d ? Number(d) : parseInt(x, 16)) : { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&amp;": "&" }[m.toLowerCase()]));
const attr = (tag, k) => { const m = new RegExp(`\\s${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag || ""); return m ? unesc(m[1] ?? m[2]) : null; };
const all = (xml, name) => [...String(xml || "").matchAll(new RegExp(`<${name}\\b(?:[^>"']|"[^"]*"|'[^']*')*?(?:/>|>([\\s\\S]*?)</${name}>)`, "g"))].map((m) => ({ tag: /^<(?:[^>"']|"[^"]*"|'[^']*')*>/.exec(m[0])[0], in: m[1] || "" }));
const one = (xml, name) => all(xml, name)[0] || null;
const yes = (v) => v === "1" || v === "true";
const BY = { sum: "sum", count: "counta", average: "average", min: "min", max: "max" };
const MOST_ROWS = 200000, MOST = 40;

// one item of a cache field, as the cell it came from holds it
function itemOf(tag) {
  const k = /^<(\w+)/.exec(tag)?.[1], v = attr(tag, "v");
  if (k === "n") return Number(v);
  if (k === "b") return yes(v);
  if (k === "d") { const t = Date.parse(`${v}${/Z$/.test(v || "") ? "" : "Z"}`); return Number.isFinite(t) ? t / 864e5 + 25569 : undefined; }
  if (k === "s") return v ?? "";
  return undefined;          // empty, or an error: no list of values names those here
}

// The pivot of one part as a spec for pivotFormula, or null when it counts in a way that isn't here.
function specOf(xml, cache, sourceOf) {
  const src = one(cache, "cacheSource"), from = src && attr(src.tag, "type") === "worksheet" ? one(src.in, "worksheetSource") : null;
  if (!from || attr(from.tag, "r:id") || attr(from.tag, "id")) return null;
  const at = sourceOf({ sheet: attr(from.tag, "sheet"), ref: attr(from.tag, "ref"), name: attr(from.tag, "name") });
  if (!at || at.g.r2 <= at.g.r1 || at.g.r2 - at.g.r1 > MOST_ROWS) return null;
  const cols = all(one(cache, "cacheFields")?.in, "cacheField"), fields = all(one(xml, "pivotFields")?.in, "pivotField");
  if (cols.length !== at.g.c2 - at.g.c1 + 1 || cols.some((c) => /<fieldGroup\b/.test(c.in) || attr(c.tag, "formula"))) return null;
  const xs = (name, of) => all(one(xml, name)?.in, of).map((f) => f.tag);
  const rows = xs("rowFields", "field").map((t) => Number(attr(t, "x"))), across = xs("colFields", "field").map((t) => Number(attr(t, "x"))).filter((x) => x !== -2);
  const data = xs("dataFields", "dataField"), pages = xs("pageFields", "pageField");
  if (rows.length !== 1 || rows[0] < 0 || across.length > 1 || !data.length || (across.length && data.length > 1)) return null;
  const items = (i) => all(one(cols[i].in, "sharedItems")?.in, "[snbdme]").map((x) => itemOf(x.tag));
  const filters = [];
  for (const x of new Set([...rows, ...across, ...pages.map((t) => Number(attr(t, "fld")))])) {
    const has = items(x), shown = all(one(fields[x]?.in, "items")?.in, "item").map((i) => i.tag).filter((t) => attr(t, "x") != null);
    const page = pages.find((t) => Number(attr(t, "fld")) === x), pick = page && attr(page, "item") != null ? shown[Number(attr(page, "item"))] : null;
    if (page && attr(page, "item") != null && !pick) return null;
    const keep = pick ? [pick] : shown.some((t) => yes(attr(t, "h"))) ? shown.filter((t) => !yes(attr(t, "h"))) : null;
    if (!keep) continue;
    const v = keep.map((t) => has[Number(attr(t, "x"))]);
    if (!v.length || v.length > 500 || v.some((x) => x === undefined)) return null;
    filters.push({ c: at.g.c1 + x, keep: v });
  }
  // a filter by value or by label, a top ten, a field worked out in the pivot
  if (/<(?:filters|calculatedItem|autoFilter|calculatedField)\b/.test(xml) ) return null;
  const values = data.map((t) => ({ c: at.g.c1 + Number(attr(t, "fld")), by: BY[attr(t, "subtotal") || "sum"], heading: attr(t, "name") || undefined, as: attr(t, "showDataAs") }));
  if (values.some((v) => !v.by || (v.as && v.as !== "normal"))) return null;
  // put in order by the figures: of one value over the whole row, as here
  const byValue = (x) => /<autoSortScope\b/.test(fields[x]?.in || "");
  if ((across.length && byValue(across[0])) || (byValue(rows[0]) && values.length > 1)) return null;
  if (byValue(rows[0])) values[0].sort = attr(fields[rows[0]].tag, "sortType") === "descending" ? "desc" : "asc";
  const desc = (x) => (attr(fields[x]?.tag, "sortType") === "descending" ? { order: "desc" } : {});
  return { sheet: at.sheet, r1: at.g.r1, r2: at.g.r2, col: across.length ? { c: at.g.c1 + across[0], ...desc(across[0]) } : null, rows: [{ c: at.g.c1 + rows[0], ...desc(rows[0]) }], values: values.map(({ as, ...v }) => v), filters };
}

const near = (a, b) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a), Math.abs(b)) : (a ?? "") === (b ?? ""));

export function openPivotTables({ get, found, model, tables }) {
  const todo = [];
  const sourceOf = ({ sheet, ref, name }) => {
    if (name) {
      const t = tables.get(name.toLowerCase());
      if (t) return t.header > 0 ? { sheet: t.sheet, g: t.totals ? { ...t.g, r2: t.g.r2 - t.totals } : t.g } : null;
      const n = Object.entries(model.book.names || {}).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1], m = /^=?(?:'((?:[^']|'')+)'|([^!']+))!(.+)$/.exec(n || ""), g = m && parseRange(m[3]);
      return g ? { sheet: m[1] != null ? m[1].replace(/''/g, "'") : m[2], g } : null;
    }
    const g = parseRange(ref || "");
    return g && sheet && model.book.sheets.some((s) => s.name === sheet) ? { sheet, g } : null;
  };
  for (const s of found) {
    const S = model.sheets[s.id];
    if (!S) continue;
    for (const r of relsOf(get, s.path).filter((r) => /\/pivotTable$/.test(r.type))) {
      if (todo.length >= MOST) break;
      const xml = canonXml(get(r.target) || ""), def = relsOf(get, r.target).find((x) => /\/pivotCacheDefinition$/.test(x.type)), cache = def && canonXml(get(def.target) || "");
      const at = one(xml, "location"), g = at && parseRange(attr(at.tag, "ref") || "");
      if (!cache || !g) continue;
      const spec = specOf(xml, cache, sourceOf);
      if (!spec) continue;
      // the row of headings stands right over the figures
      const top = g.r1 + Math.max(1, Number(attr(at.tag, "firstDataRow")) || 1) - 1;
      const was = (row, c) => { const x = S.cells[addr(top + row, g.c1 + c)]; return x?.f ? undefined : x?.v; };
      spec.rows[0].heading = String(was(0, 0) ?? "") || undefined;
      todo.push({ s, S, g, top, spec, was, h: g.r2 - top + 1, w: g.c2 - g.c1 + 1 });
    }
  }
  if (!todo.length) return 0;
  // each worked out on a tab of its own first, beside the workbook as it is
  const book = { ...model.book, sheets: [...model.book.sheets] }, sheets = { ...model.sheets };
  todo.forEach((t, i) => { t.id = `pivot trial ${i}`; t.f = pivotFormula(t.spec); sheets[t.id] = { cells: { A1: { f: t.f } }, cols: {}, rows: {}, merges: [], tables: [], charts: [], cf: [] }; book.sheets.push({ id: t.id, name: t.id }); });
  const engine = createEngine({ book, sheets });
  let n = 0;
  for (const t of todo) {
    const { S, g, top, w, h, was } = t, out = engine.spillArea(t.id, 0, 0);
    if (!out || out.r2 + 1 !== h || out.c2 + 1 !== w) continue;
    const now = (r, c) => engine.value(t.id, r, c), cross = !!t.spec.col;
    // Excel's column of each of ours: the total goes from last to first
    const from = (c) => (!cross || !c ? c : c === 1 ? w - 1 : c - 1);
    let same = true;
    for (let r = 0; r < h && same; r++) for (let c = 0; c < w && same; c++) {
      if (!r && !c) continue;
      const a = was(r, from(c)), b = now(r, c);
      // (the words for the total are the program's own)
      same = near(a, b) || (typeof a === "string" && typeof b === "string" && ((r === h - 1 && !c) || (!r && cross && c === 1)));
    }
    if (!same || namedElsewhere(model, t, cross)) continue;
    for (let r = top; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
      const k = addr(r, c), cell = S.cells[k];
      if (!cell) continue;
      delete cell.v;
      if (!Object.keys(cell).length) delete S.cells[k];
    }
    const k = addr(top, g.c1);
    S.cells[k] = { ...(S.cells[k] || {}), f: t.f };
    n++;
  }
  return n;
}

// Whether something else counts on where the pivot's figures stand: for one that comes in another order anything that names
// its tab; for any other a formula that looks for Excel's own word for the total, which is “Total” here.
function namedElsewhere(model, t, cross) {
  const name = t.s.name.toLowerCase(), word = String(t.was(t.h - 1, 0) ?? "").toLowerCase();
  const hit = (f) => { const x = String(f).toLowerCase(); return (cross && x.includes(name.replace(/'/g, "''"))) || (word !== "total" && word && x.includes(word)); };
  for (const [sid, S] of Object.entries(model.sheets)) {
    for (const [a, cell] of Object.entries(S.cells)) if (cell.f && (hit(cell.f) || (cross && S === t.S && !inside(a, t.g)))) return true;
    if (hit(JSON.stringify([S.charts, S.cf, S.tables]))) return true;
    if (cross && S === t.S && (S.charts?.length || S.cf?.length)) return true;
  }
  return Object.values(model.book.names || {}).some(hit);
}
const inside = (a, g) => { const p = parseAddr(a); return p.r >= g.r1 && p.r <= g.r2 && p.c >= g.c1 && p.c <= g.c2; };

// A GETPIVOTDATA goes on reading its table where that works here and gives the value the file holds; else the value stays.
export function openPivotReaders(model, lost) {
  const mine = lost.filter((x) => x.f && x.no?.length === 1 && x.no[0] === "GETPIVOTDATA");
  if (!mine.length) return lost;
  const engine = createEngine(model), idOf = new Map(model.book.sheets.map((s) => [s.name, s.id]));
  const works = new Set(mine.filter((x) => { const v = engine.evalAll(x.f, idOf.get(x.sheet), x.r, x.c); return !Array.isArray(v) && v?.error == null && near(v, x.cell.v); }));
  for (const x of works) { x.cell.f = x.f; delete x.cell.v; }
  return lost.filter((x) => !works.has(x));
}
