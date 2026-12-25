// OpenRender: a sheet's tables as Excel tables, for lib/xlsx.mjs.
//
//   tablesOut(S, areaOf) -> [{t, g, header, cols}]       the tables that go out as one
//   writeTables({S, taken, areaOf, attr}) -> [(id) => xml]   a part for each table. One Excel would repair the file over (a
//                                                        header cell that is empty, there twice or no plain text; a merge or
//                                                        a spill in it) stays plain cells. taken: names in use, in lower
//                                                        case; areaOf(r, c): the cells a formula fills; attr: escapes a text
//   readTables([{g, name, header, filter}], asked) -> [table]   from the file's tables and the filter a sheet has without one;
//                                                        asked: a Map that gets what each filters by
//   readFilter(xml) -> {<column index>: filter | null} | null   what an <autoFilter> asks for, null where we have no words for it
//   settleFilter(S, sid, table, asked, show)             the table filters as the file does: the rows it hides are its own,
//                                                        no longer hidden by hand

import { parseAddr, addr, parseRange, rangeText } from "../viewer/sheet-formula.js";
import { lastDataRow, filteredRows } from "../viewer/sheet-ops.js";

export const REL_TABLE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/table";
export const CT_TABLE = "application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml";

const meet = (a, b) => a.r1 <= b.r2 && a.r2 >= b.r1 && a.c1 <= b.c2 && a.c2 >= b.c1;
// Excel's own rule for a table's name: letters, digits, _ and ., not an address
function nameOf(name, taken) {
  let base = String(name || "").trim().replace(/[^\p{L}\p{N}_.]+/gu, "_").slice(0, 200);
  if (!/[\p{L}\p{N}]/u.test(base)) base = "Table1";
  if (!/^[\p{L}_]/u.test(base) || parseAddr(base) || /^(r\d*|c\d*|r\d*c\d*|true|false)$/i.test(base)) base = `_${base}`;
  let out = base;
  for (let n = 2; taken.has(out.toLowerCase()); n++) out = base === "Table1" ? `Table${n}` : `${base}_${n}`;
  taken.add(out.toLowerCase());
  return out;
}

export function tablesOut(S, areaOf) {
  if (!S.tables?.length) return [];
  const full = S.merges.map(parseRange), out = [];
  for (const [a, cell] of Object.entries(S.cells)) if (cell.f) { const p = parseAddr(a), g = areaOf(p.r, p.c); if (g) full.push(g); }
  for (const t of S.tables) {
    const g = parseRange(t.range), header = t.header !== false;
    if (!g) continue;
    g.r2 = lastDataRow(S, g, g.r1 + (header ? 1 : 0));      // rows that add up the ones above stand under the table there: its filter leaves them
    if (g.r2 - g.r1 < (header ? 1 : 0) || full.some((x) => x && meet(x, g))) continue;
    const cols = [];
    for (let c = g.c1; c <= g.c2; c++) { const cell = S.cells[addr(g.r1, c)]; cols.push(!header ? `Column${c - g.c1 + 1}` : !cell?.f && typeof cell?.v === "string" ? cell.v : ""); }
    if (cols.some((n) => !n.trim() || n.length > 255) || new Set(cols.map((n) => n.toLowerCase())).size < cols.length) continue;
    full.push(g);
    out.push({ t, g, header, cols });
  }
  return out;
}

// Whether the file can say what a table's filters are: values picked from a list, in a table with a header.
export const filterGoes = (t) => t.header !== false && !t.query && Object.values(t.filters || {}).every((f) => (f.op ? !f.values && !!conditionXml(f, String) : f.values?.length));
const OUT = { eq: "", ne: "notEqual", gt: "greaterThan", gte: "greaterThanOrEqual", lt: "lessThan", lte: "lessThanOrEqual" };
// a filter by a condition, as Excel's Custom Filter has it (condition() below reads it), or null
function conditionXml(f, attr) {
  const one = (op, v) => (op in OUT && v != null && String(v).trim() && !/[*?~]/.test(v) ? `<customFilter${OUT[op] ? ` operator="${OUT[op]}"` : ""} val="${attr(String(v))}"/>` : op === "contains" && String(v ?? "").trim() && !/[*?~]/.test(v) ? `<customFilter val="*${attr(String(v))}*"/>` : null);
  if (f.op === "empty") return '<filters blank="1"/>';
  if (f.op === "notEmpty") return '<customFilters><customFilter operator="notEqual" val=" "/></customFilters>';
  if (f.op === "between") { const v = [f.value, f.value2].map(Number), a = v.every(Number.isFinite) && [one("gte", Math.min(...v)), one("lte", Math.max(...v))]; return a ? `<customFilters and="1">${a.join("")}</customFilters>` : null; }
  const list = f.op === "either" ? (f.tests || []).map((t) => one(t.op, t.value)) : [one(f.op, f.value)];
  return list.length && list.length < 3 && list.every(Boolean) ? `<customFilters>${list.join("")}</customFilters>` : null;
}
function filterXml(t, ref, attr) {
  const picked = filterGoes(t) ? Object.entries(t.filters || {}).sort((a, b) => a[0] - b[0]) : [];
  if (!picked.length) return `<autoFilter ref="${ref}"/>`;
  return `<autoFilter ref="${ref}">${picked.map(([c, f]) => {
    if (f.op) return `<filterColumn colId="${c}">${conditionXml(f, attr)}</filterColumn>`;
    const vals = f.values.map((v) => String(v ?? ""));
    return `<filterColumn colId="${c}"><filters${vals.includes("") ? ' blank="1"' : ""}>${vals.filter(Boolean).map((v) => `<filter val="${attr(v)}"/>`).join("")}</filters></filterColumn>`;
  }).join("")}</autoFilter>`;
}

// What an Excel table style makes of a table, by its name: the colours of its header (head, ink on it), its rows (body), every
// other one (band) and its lines; null for a table without one, and for the plain first one. colour(theme, tint).
// Three families of seven, black and the six accents of the file's theme: Light, Medium and Dark.
export function styleLook(info, colour) {
  const a = info || {}, name = a.name || "", m = /^TableStyle(Light|Medium|Dark)(\d{1,2})$/.exec(name);
  if (!m || (m[1] === "Light" && m[2] === "1" && a.showRowStripes !== "1")) return null;
  const n = Number(m[2]) - 1, k = n % 7, group = m[1] === "Dark" ? 1 : Math.floor(n / 7), own = (tint) => (k ? colour(3 + k, tint) : colour(1, 0)), pale = (t) => (k ? own(t) : { 0.8: "#d9d9d9", 0.6: "#a6a6a6" }[t]);
  const solid = { head: own(0), ink: "#ffffff" }, stripes = a.showRowStripes === "1", look = m[1] === "Light"
    ? [{ ink: k ? own(-0.25) : "#000000", band: pale(0.8) }, { ...solid }, { ink: "#000000", band: pale(0.8) }][group]
    : [{ ...solid, band: pale(0.8) }, { ...solid, body: pale(0.8), band: pale(0.6) }, { ...solid, band: "#d9d9d9" }, { head: pale(0.8), ink: "#000000", body: pale(0.8), band: pale(0.6) }][group];
  if (!look) return null;
  if (!stripes) delete look.band;
  return { name, ...Object.fromEntries(Object.entries({ ...look, line: own(k ? 0.4 : 0) }).filter(([, v]) => v)) };
}

export function writeTables({ S, taken, areaOf, attr }) {
  return tablesOut(S, areaOf).map(({ t, g, header, cols }) => {
    const ref = rangeText(g), name = nameOf(t.name, taken);
    return (id) => `<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${id}" name="${name}" displayName="${name}" ref="${ref}"${header ? "" : ' headerRowCount="0"'} totalsRowShown="0">${header ? filterXml(t, ref, attr) : ""}<tableColumns count="${cols.length}">${cols.map((n, i) => `<tableColumn id="${i + 1}" name="${attr(n).replace(/[\t\n]/g, (x) => (x === "\n" ? "_x000a_" : "_x0009_"))}"/>`).join("")}</tableColumns><tableStyleInfo name="${/^\w{1,60}$/.test(t.look?.name || "") ? t.look.name : "TableStyleLight1"}" showFirstColumn="0" showLastColumn="0" showRowStripes="${t.look?.band ? 1 : 0}" showColumnStripes="0"/></table>`;
  });
}

export function readTables(found, asked = null) {
  const out = [], boxes = [];
  for (const { g, name, header, filter, look } of found) {
    if (!g || g.r2 === g.r1 || boxes.some((x) => meet(x, g))) continue;
    boxes.push(g);
    const t = { id: `t${out.length + 1}`, range: rangeText(g), header, ...(name ? { name: name.slice(0, 80) } : {}), ...(look ? { look } : {}) };
    out.push(t);
    const is = readFilter(filter); if (is) asked?.set(t, is);
  }
  return out;
}

const unesc = (s) => s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[e.toLowerCase()] ?? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1)))).replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
const attrOf = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? unesc(m[1]) : null; };
const on = (v) => v === "1" || v === "true";
const OPS = { equal: "eq", notEqual: "ne", greaterThan: "gt", greaterThanOrEqual: "gte", lessThan: "lt", lessThanOrEqual: "lte" };
function condition(body) {
  const box = /<customFilters\b[^>]*>/.exec(body)?.[0], list = [...body.matchAll(/<customFilter\b[^>]*>/g)].map(([x]) => ({ op: OPS[attrOf(x, "operator") || "equal"], value: attrOf(x, "val") ?? "" }));
  if (!box || !list.length || list.some((x) => !x.op)) return null;
  const num = (v) => (v.trim() && Number.isFinite(Number(v)) ? Number(v) : v);
  if (list.length === 2 && !on(attrOf(box, "and"))) { const tests = list.map((x) => single(x, num)); return tests.every(Boolean) ? { op: "either", tests } : null; }
  if (list.length === 2) {
    const lo = list.find((x) => x.op === "gte"), hi = list.find((x) => x.op === "lte");
    return lo && hi ? { op: "between", value: num(lo.value), value2: num(hi.value) } : null;
  }
  return single(list[0], num);
}
function single({ op, value }, num) {
  if (value.trim() === "") return op === "ne" ? { op: "notEmpty" } : op === "eq" ? { op: "empty" } : null;
  const inside = /^\*([^*?~]+)\*$/.exec(value);
  if (inside) return op === "eq" ? { op: "contains", value: inside[1] } : null;
  return /[*?~]/.test(value) ? null : { op, value: num(value) };
}
export function readFilter(xml) {
  const out = {};
  for (const m of String(xml || "").matchAll(/<filterColumn\b([^>]*?)(?:\/>|>([\s\S]*?)<\/filterColumn>)/g)) {
    const body = m[2] || "", c = Number(attrOf(m[1], "colId"));
    if (!Number.isInteger(c) || !/<(filters|customFilters|top10|dynamicFilter|colorFilter|iconFilter)\b/.test(body)) continue;
    const list = /<filters\b[^>]*>/.exec(body)?.[0];
    out[c] = list ? (/<dateGroupItem\b/.test(body) ? null : { values: [...(on(attrOf(list, "blank")) ? [""] : []), ...[...body.matchAll(/<filter\b[^>]*>/g)].map(([x]) => attrOf(x, "val") ?? "")] }) : condition(body);
  }
  return Object.keys(out).length ? out : null;
}

// What the file shows counts: its filter is taken over where it hides the same rows here, else as the values its rows
// show in those columns, and where that says something else too, the rows stay away as a filter's ("filter").
export function settleFilter(S, sid, t, asked, show) {
  const g = parseRange(t.range), r0 = g.r1 + (t.header !== false ? 1 : 0), away = [], there = [];
  for (let r = r0; r <= g.r2; r++) (S.rows[r + 1]?.hidden ? away : there).push(r);
  const cols = Object.keys(asked).map(Number).filter((c) => c <= g.c2 - g.c1);
  if (!away.length || !cols.length) return;
  const fits = (filters) => { const is = filteredRows({ ...S, tables: [{ ...t, filters }] }, sid, show, null); return is.size === away.length && away.every((r) => is.has(r)); };
  const shown = () => Object.fromEntries(cols.map((c) => [c, { values: [...new Set(there.map((r) => String(show(sid, r, g.c1 + c).text ?? "")))] }]));
  const filters = [cols.every((c) => asked[c]) && asked, shown()].find((f) => f && fits(f));
  if (filters) t.filters = filters;
  for (const r of away) {
    if (!filters) { S.rows[r + 1].hidden = "filter"; continue; }
    delete S.rows[r + 1].hidden;
    if (!Object.keys(S.rows[r + 1]).length) delete S.rows[r + 1];
  }
}
