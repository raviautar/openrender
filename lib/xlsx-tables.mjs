// OpenRender: a sheet's tables as Excel tables, for lib/xlsx.mjs.
//
//   tablesOut(S, areaOf) -> [{t, g, header, cols}]       the tables that go out as one
//   writeTables({S, taken, areaOf, attr}) -> [(id) => xml]   a part for each table. One Excel would repair the file over (a
//                                                        header cell that is empty, there twice or no plain text; a merge or
//                                                        a spill in it) stays plain cells. taken: names in use, in lower
//                                                        case; areaOf(r, c): the cells a formula fills; attr: escapes a text
//   readTables([{g, name, header, filters?}]) -> [table]           from the file's tables and the filter a sheet has without one

import { parseAddr, addr, parseRange, rangeText } from "../viewer/sheet-formula.js";
import { lastDataRow } from "../viewer/sheet-ops.js";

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
export const filterGoes = (t) => t.header !== false && !t.query && Object.values(t.filters || {}).every((f) => f.values?.length && !f.op);
function filterXml(t, ref, attr) {
  const picked = filterGoes(t) ? Object.entries(t.filters || {}).sort((a, b) => a[0] - b[0]) : [];
  if (!picked.length) return `<autoFilter ref="${ref}"/>`;
  return `<autoFilter ref="${ref}">${picked.map(([c, f]) => {
    const vals = f.values.map((v) => String(v ?? ""));
    return `<filterColumn colId="${c}"><filters${vals.includes("") ? ' blank="1"' : ""}>${vals.filter(Boolean).map((v) => `<filter val="${attr(v)}"/>`).join("")}</filters></filterColumn>`;
  }).join("")}</autoFilter>`;
}

export function writeTables({ S, taken, areaOf, attr }) {
  return tablesOut(S, areaOf).map(({ t, g, header, cols }) => {
    const ref = rangeText(g), name = nameOf(t.name, taken);
    return (id) => `<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${id}" name="${name}" displayName="${name}" ref="${ref}"${header ? "" : ' headerRowCount="0"'} totalsRowShown="0">${header ? filterXml(t, ref, attr) : ""}<tableColumns count="${cols.length}">${cols.map((n, i) => `<tableColumn id="${i + 1}" name="${attr(n).replace(/[\t\n]/g, (x) => (x === "\n" ? "_x000a_" : "_x0009_"))}"/>`).join("")}</tableColumns><tableStyleInfo name="TableStyleLight1" showFirstColumn="0" showLastColumn="0" showRowStripes="0" showColumnStripes="0"/></table>`;
  });
}

export function readTables(found) {
  const out = [], boxes = [];
  for (const { g, name, header, filters } of found) {
    if (!g || g.r2 === g.r1 || boxes.some((x) => meet(x, g))) continue;
    boxes.push(g);
    out.push({ id: `t${out.length + 1}`, range: rangeText(g), header, ...(name ? { name: name.slice(0, 80) } : {}), ...(filters ? { filters } : {}) });
  }
  return out;
}
