// OpenRender: Excel workbooks (.xlsx), written and read by our own code. The zip is lib/zip.mjs (node:zlib inflates
// what Excel compresses); the XML is SpreadsheetML, written and read with a few regular expressions.
//
//   xlsx(model, {value(sid, r, c), engine}) -> Buffer   every sheet: values, formulas with their cached results, number
//                                                        formats, bold, italic, underline, strikethrough, colours, fills,
//                                                        borders, alignment, wrap, column widths, row heights, merges,
//                                                        frozen panes, hidden sheets, rows and columns, named ranges; with
//                                                        the engine also each chart as an Excel chart (lib/xlsx-charts.mjs)
//                                                        and each pivot table as its values, with a note naming its data
//   readXlsx(buffer) -> {book, sheets}                   the same back: values, formulas, sheets, simple styles, widths,
//                                                        charts; a PIVOT formula opens as a working pivot table

import { zip, unzip } from "./zip.mjs";
import { parseAddr, addr, colName, colIndex, parseRange, moveFormula, rangeText, sheetRef } from "../viewer/sheet-formula.js";
import { normalizeBook, emptySheet, DEFAULT_W, DEFAULT_H } from "../viewer/sheet-ops.js";
import { FErr } from "../viewer/sheet-funcs.js";
import { isPivotFormula } from "../viewer/sheet-pivot.js";
import { pivotsOn } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { writeCharts, readCharts, settleCharts, REL_DRAWING, CT_DRAWING, CT_CHART } from "./xlsx-charts.mjs";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const unesc = (s) => String(s).replace(/&(lt|gt|quot|apos|amp|#x[0-9a-f]+|#\d+);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k === "lt") return "<"; if (k === "gt") return ">"; if (k === "quot") return '"'; if (k === "apos") return "'"; if (k === "amp") return "&";
  return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
});
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

// Functions newer than Excel 2007 carry a prefix in the file.
const XLFN = ["XLOOKUP", "IFS", "XOR", "CONCAT", "TEXTJOIN", "IFNA", "SEQUENCE", "UNIQUE", "DAYS"];
const XLWS = ["SORT", "FILTER"];
function toFileFormula(f) {
  let s = f.replace(/^=/, "");
  // outside strings only
  return s.split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part : part
    .replace(new RegExp(`\\b(${XLWS.join("|")})\\(`, "gi"), (m, n) => `_xlfn._xlws.${n.toUpperCase()}(`)
    .replace(new RegExp(`(?<!\\.)\\b(${XLFN.join("|")})\\(`, "gi"), (m, n) => `_xlfn.${n.toUpperCase()}(`))).join("");
}
const fromFileFormula = (f) => "=" + f.replace(/_xlfn\._xlws\.|_xlfn\.|_xlws\.|_xludf\./g, "").replace(/(^|[^\w.])@(?=[A-Za-z_$])/g, "$1");

const hex = (c) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(c || "").trim()) || /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(String(c || "").trim());
  if (!m) return null;
  const h = m.length === 4 ? m[1] + m[1] + m[2] + m[2] + m[3] + m[3] : m[1];
  return "FF" + h.toUpperCase();
};
const BORDER_STYLE = { thin: "thin", medium: "medium", thick: "thick", dashed: "dashed", dotted: "dotted" };
const parseLine = (v) => { const [style, color] = String(v || "").split(/\s+/); return { style: BORDER_STYLE[style] || "thin", color: color || "#1f2937" }; };

// ---------- writing

export function xlsx(model, { value = () => null, engine = null } = {}) {
  const book = model.book;
  const strings = [], stringIdx = new Map();
  const str = (s) => { s = String(s); let i = stringIdx.get(s); if (i == null) { i = strings.length; strings.push(s); stringIdx.set(s, i); } return i; };

  // styles: fonts, fills, borders, number formats and the cell formats made of them
  const fonts = ['<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>'], fontIdx = new Map([[fonts[0], 0]]);
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], fillIdx = new Map();
  const borders = ["<border><left/><right/><top/><bottom/><diagonal/></border>"], borderIdx = new Map([[borders[0], 0]]);
  const numFmts = [], numFmtIdx = new Map();
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'], xfIdx = new Map([[xfs[0], 0]]);
  const put = (list, map, x) => { let i = map.get(x); if (i == null) { i = list.length; list.push(x); map.set(x, i); } return i; };
  function styleOf(cell) {
    const s = cell.s || {};
    let fmtId = 0;
    if (cell.fmt === "@") fmtId = 49;
    else if (cell.fmt && cell.fmt !== "General") { let i = numFmtIdx.get(cell.fmt); if (i == null) { i = 164 + numFmts.length; numFmts.push(`<numFmt numFmtId="${i}" formatCode="${esc(cell.fmt)}"/>`); numFmtIdx.set(cell.fmt, i); } fmtId = i; }
    const font = `<font>${s.b ? "<b/>" : ""}${s.i ? "<i/>" : ""}${s.st ? "<strike/>" : ""}${s.u ? '<u/>' : ""}<sz val="${Number(s.size) > 0 ? Number(s.size) : 11}"/>${hex(s.color) ? `<color rgb="${hex(s.color)}"/>` : ""}<name val="Calibri"/><family val="2"/></font>`;
    const fontId = put(fonts, fontIdx, font);
    let fillId = 0;
    if (hex(s.fill)) { const f = `<fill><patternFill patternType="solid"><fgColor rgb="${hex(s.fill)}"/><bgColor indexed="64"/></patternFill></fill>`; fillId = fillIdx.get(f); if (fillId == null) { fillId = fills.length; fills.push(f); fillIdx.set(f, fillId); } }
    const side = (tag, v) => { if (!v) return `<${tag}/>`; const L = parseLine(v); return `<${tag} style="${L.style}"><color rgb="${hex(L.color) || "FF1F2937"}"/></${tag}>`; };
    const border = `<border>${side("left", s.bl)}${side("right", s.br)}${side("top", s.bt)}${side("bottom", s.bb)}<diagonal/></border>`;
    const borderId = put(borders, borderIdx, border);
    const al = s.al || s.va || s.wrap === "wrap" ? `<alignment${s.al ? ` horizontal="${{ left: "left", center: "center", right: "right" }[s.al] || "general"}"` : ""}${s.va ? ` vertical="${{ top: "top", middle: "center", bottom: "bottom" }[s.va] || "bottom"}"` : ""}${s.wrap === "wrap" ? ' wrapText="1"' : ""}/>` : "";
    const xf = `<xf numFmtId="${fmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${fmtId ? ' applyNumberFormat="1"' : ""}${fontId ? ' applyFont="1"' : ""}${fillId ? ' applyFill="1"' : ""}${borderId ? ' applyBorder="1"' : ""}${al ? ' applyAlignment="1">' + al + "</xf>" : "/>"}`;
    return put(xfs, xfIdx, xf);
  }

  const sheetsXml = [], drawings = [], chartParts = [], sheetRels = [];
  for (const [k, s] of book.sheets.entries()) {
    const S0 = model.sheets[s.id] || emptySheet();
    const S = { ...S0, cells: engine ? pivotCells(model, engine, s.id, S0) : S0.cells };
    const byRow = new Map();
    for (const [a, cell] of Object.entries(S.cells)) {
      const p = parseAddr(a);
      if (!p) continue;
      if (!byRow.has(p.r)) byRow.set(p.r, []);
      byRow.get(p.r).push([p.c, cell]);
    }
    for (const k2 of Object.keys(S.rows || {})) { const r = Number(k2) - 1; if (r >= 0 && !byRow.has(r)) byRow.set(r, []); }
    const rows = [...byRow.keys()].sort((a, b) => a - b);
    let dim = { r1: Infinity, c1: Infinity, r2: 0, c2: 0 };
    const rowXml = rows.map((r) => {
      const cells = byRow.get(r).sort((a, b) => a[0] - b[0]);
      const meta = S.rows?.[String(r + 1)] || {};
      const cx = cells.map(([c, cell]) => {
        dim = { r1: Math.min(dim.r1, r), c1: Math.min(dim.c1, c), r2: Math.max(dim.r2, r), c2: Math.max(dim.c2, c) };
        const ref = addr(r, c);
        const st = styleOf(cell);
        const sa = st ? ` s="${st}"` : "";
        if (cell.f) {
          const v = value(s.id, r, c);
          const f = `<f>${esc(toFileFormula(cell.f))}</f>`;
          if (v instanceof FErr || (v && typeof v === "object" && v.error)) return `<c r="${ref}"${sa} t="e">${f}<v>${esc(v.error)}</v></c>`;
          if (typeof v === "boolean") return `<c r="${ref}"${sa} t="b">${f}<v>${v ? 1 : 0}</v></c>`;
          if (typeof v === "string") return `<c r="${ref}"${sa} t="str">${f}<v>${esc(v)}</v></c>`;
          if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"${sa}>${f}<v>${v}</v></c>`;
          return `<c r="${ref}"${sa}>${f}</c>`;
        }
        const v = cell.v;
        if (v == null || v === "") return `<c r="${ref}"${sa}/>`;
        if (typeof v === "number") return `<c r="${ref}"${sa}><v>${v}</v></c>`;
        if (typeof v === "boolean") return `<c r="${ref}"${sa} t="b"><v>${v ? 1 : 0}</v></c>`;
        return `<c r="${ref}"${sa} t="s"><v>${str(v)}</v></c>`;
      }).join("");
      const ht = meta.h ? ` ht="${Math.round(meta.h * 0.75 * 100) / 100}" customHeight="1"` : "";
      return `<row r="${r + 1}"${ht}${meta.hidden ? ' hidden="1"' : ""}>${cx}</row>`;
    }).join("");
    const colsEntries = Object.entries(S.cols || {}).map(([k2, v]) => [colIndex(k2), v]).filter(([c]) => c >= 0).sort((a, b) => a[0] - b[0]);
    const colsXml = colsEntries.length ? `<cols>${colsEntries.map(([c, v]) => `<col min="${c + 1}" max="${c + 1}" width="${Math.round((((v.w || DEFAULT_W) - 5) / 7) * 100) / 100}" customWidth="1"${v.hidden ? ' hidden="1"' : ""}/>`).join("")}</cols>` : "";
    const fr = S.frozen || {};
    let pane = "";
    if (fr.rows || fr.cols) {
      const tl = addr(fr.rows || 0, fr.cols || 0);
      const which = fr.rows && fr.cols ? "bottomRight" : fr.rows ? "bottomLeft" : "topRight";
      pane = `<pane${fr.cols ? ` xSplit="${fr.cols}"` : ""}${fr.rows ? ` ySplit="${fr.rows}"` : ""} topLeftCell="${tl}" activePane="${which}" state="frozen"/>`;
    }
    const merges = (S.merges || []).filter((m) => parseRange(m));
    const dimRef = dim.r1 === Infinity ? "A1" : rangeText(dim);
    const parts = writeCharts({ model, engine, sid: s.id, refOf: (id) => sheetRef(book.sheets.find((x) => x.id === id).name), chartNo: chartParts.length + 1 });
    let drawingXml = "";
    if (parts) {
      const n = drawings.length + 1;
      drawings.push({ n, xml: parts.drawing, rels: parts.drawingRels });
      chartParts.push(...parts.charts);
      sheetRels[k] = XML + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL_DRAWING}" Target="../drawings/drawing${n}.xml"/></Relationships>`;
      drawingXml = `<drawing r:id="rId1"/>`;
    }
    sheetsXml.push(XML + `<worksheet ${NS}><dimension ref="${dimRef}"/><sheetViews><sheetView workbookViewId="0"${k === 0 ? ' tabSelected="1"' : ""}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="${DEFAULT_H * 0.75}" customHeight="1"/>${colsXml}<sheetData>${rowXml}</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : ""}<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>${drawingXml}</worksheet>`);
  }

  const definedNames = Object.entries(book.names || {}).map(([n, ref]) => `<definedName name="${esc(n)}">${esc(ref)}</definedName>`).join("");
  const workbook = XML + `<workbook ${NS}><workbookPr/><bookViews><workbookView/></bookViews><sheets>${book.sheets.map((s, i) => `<sheet name="${esc(s.name.slice(0, 31))}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ""} r:id="rId${i + 1}"/>`).join("")}</sheets>${definedNames ? `<definedNames>${definedNames}</definedNames>` : ""}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`;
  const wbRels = XML + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${book.sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${book.sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${book.sheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;
  const sst = XML + `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join("")}</sst>`;
  const styles = XML + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts.length ? `<numFmts count="${numFmts.length}">${numFmts.join("")}</numFmts>` : ""}<fonts count="${fonts.length}">${fonts.join("")}</fonts><fills count="${fills.length}">${fills.join("")}</fills><borders count="${borders.length}">${borders.join("")}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const types = XML + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${book.sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}${drawings.map((d) => `<Override PartName="/xl/drawings/drawing${d.n}.xml" ContentType="${CT_DRAWING}"/>`).join("")}${chartParts.map((c) => `<Override PartName="/xl/charts/chart${c.n}.xml" ContentType="${CT_CHART}"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;
  const rels = XML + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;
  const nowIso = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const core = XML + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>OpenRender</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:modified></cp:coreProperties>`;
  const app = XML + `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>OpenRender</Application></Properties>`;
  return zip([
    { name: "[Content_Types].xml", data: types }, { name: "_rels/.rels", data: rels },
    { name: "docProps/core.xml", data: core }, { name: "docProps/app.xml", data: app },
    { name: "xl/workbook.xml", data: workbook }, { name: "xl/_rels/workbook.xml.rels", data: wbRels },
    { name: "xl/styles.xml", data: styles }, { name: "xl/sharedStrings.xml", data: sst },
    ...sheetsXml.map((x, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: x })),
    ...sheetRels.map((x, i) => (x ? { name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, data: x } : null)).filter(Boolean),
    ...drawings.flatMap((d) => [{ name: `xl/drawings/drawing${d.n}.xml`, data: d.xml }, { name: `xl/drawings/_rels/drawing${d.n}.xml.rels`, data: d.rels }]),
    ...chartParts.map((c) => ({ name: `xl/charts/chart${c.n}.xml`, data: c.xml })),
  ], { deflate: true });
}

// A sheet's cells with each pivot table written out as its values (Excel has no PIVOT): the header and Total rows
// bold, numbers in their formats, and under the table a note naming its data.
function pivotCells(model, engine, sid, S) {
  const pivots = Object.values(S.cells).some((c) => isPivotFormula(c.f)) ? pivotsOn(model, engine, sid) : [];
  if (!pivots.length) return S.cells;
  const cells = { ...S.cells };
  for (const p of pivots) {
    const at = parseAddr(p.at);
    const arr = engine.arrayAt(sid, at.r, at.c);
    if (!arr) continue;
    const bold = arr.meta?.bold || 0;
    arr.forEach((row, i) => row.forEach((v, j) => {
      const a = addr(at.r + i, at.c + j);
      const cell = { ...(cells[a] || {}) };
      delete cell.f;
      if (v == null || (typeof v === "object" && !v.error)) delete cell.v; else cell.v = v?.error ? v.error : v;
      const fmt = engine.fmtOf(sid, at.r + i, at.c + j);
      if (fmt && !cell.fmt) cell.fmt = fmt;
      if (i < bold) cell.s = { ...(cell.s || {}), b: true };
      cells[a] = cell;
    }));
    const note = addr(at.r + arr.length + 1, at.c);
    if (!cells[note]) cells[note] = { v: `Pivot table of ${p.from}`, s: { i: true, color: "#6b7280" } };
  }
  return cells;
}

// ---------- reading

const BUILTIN_FMT = {
  1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 5: "$#,##0;($#,##0)", 6: "$#,##0;[Red]($#,##0)", 7: "$#,##0.00;($#,##0.00)", 8: "$#,##0.00;[Red]($#,##0.00)",
  9: "0%", 10: "0.00%", 11: "0.00E+00", 12: "# ?/?", 13: "# ??/??", 14: "m/d/yyyy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM",
  19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "m/d/yyyy h:mm", 37: "#,##0 ;(#,##0)", 38: "#,##0 ;[Red](#,##0)", 39: "#,##0.00;(#,##0.00)",
  40: "#,##0.00;[Red](#,##0.00)", 45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss.0", 48: "##0.0E+0", 49: "@",
};
const attrs = (s) => { const o = {}; for (const m of String(s).matchAll(/([\w:]+)="([^"]*)"/g)) o[m[1]] = unesc(m[2]); return o; };
const tagAll = (xml, tag) => [...String(xml).matchAll(new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, "g"))].map((m) => ({ a: attrs(m[1]), body: m[2] ?? "" }));
const tagOne = (xml, tag) => tagAll(xml, tag)[0] || null;
const textOf = (xml) => [...String(xml).matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => unesc(m[1] ?? "")).join("");
const rgbOf = (xml) => { const c = /<(?:color|fgColor)\b[^>]*\brgb="([0-9A-Fa-f]{6,8})"/.exec(xml || ""); return c ? "#" + c[1].slice(-6).toLowerCase() : null; };

export function readXlsx(buf) {
  let files;
  try { files = unzip(buf); } catch (e) { throw new Error(`not an Excel file: ${e.message}`); }
  const get = (n) => files[n]?.toString("utf8") ?? null;
  const wb = get("xl/workbook.xml");
  if (!wb) throw new Error("not an Excel file: there is no xl/workbook.xml");
  const relsXml = get("xl/_rels/workbook.xml.rels") || "";
  const rels = new Map(tagAll(relsXml, "Relationship").map((r) => [r.a.Id, r.a.Target]));
  const shared = (get("xl/sharedStrings.xml") ? tagAll(get("xl/sharedStrings.xml"), "si").map((s) => textOf(s.body)) : []);
  // styles
  const st = get("xl/styles.xml") || "";
  const fmts = { ...BUILTIN_FMT };
  for (const n of tagAll(tagOne(st, "numFmts")?.body || "", "numFmt")) fmts[n.a.numFmtId] = n.a.formatCode;
  const fonts = tagAll(tagOne(st, "fonts")?.body || "", "font").map((f) => {
    const o = {};
    if (/<b\s*\/>|<b\s+val="(1|true)"/.test(f.body)) o.b = true;
    if (/<i\s*\/>|<i\s+val="(1|true)"/.test(f.body)) o.i = true;
    if (/<u\b(?![^>]*val="none")/.test(f.body)) o.u = true;
    if (/<strike\s*\/>|<strike\s+val="(1|true)"/.test(f.body)) o.st = true;
    const c = rgbOf(f.body); if (c && c !== "#000000") o.color = c;
    const sz = /<sz\s+val="([\d.]+)"/.exec(f.body); if (sz && Math.abs(Number(sz[1]) - 11) > 0.01) o.size = Number(sz[1]);
    return o;
  });
  const fills = tagAll(tagOne(st, "fills")?.body || "", "fill").map((f) => (/patternType="solid"/.test(f.body) ? rgbOf(f.body) : null));
  const borders = tagAll(tagOne(st, "borders")?.body || "", "border").map((b) => {
    const o = {};
    for (const [tag, k] of [["left", "bl"], ["right", "br"], ["top", "bt"], ["bottom", "bb"]]) {
      const m = new RegExp(`<${tag}\\b[^>]*style="(\\w+)"[^>]*>([\\s\\S]*?)</${tag}>`).exec(b.body) || new RegExp(`<${tag}\\b[^>]*style="(\\w+)"[^>]*/>`).exec(b.body);
      if (m) o[k] = `${BORDER_STYLE[m[1]] || "thin"} ${rgbOf(m[2] || "") || "#1f2937"}`;
    }
    return o;
  });
  const xfs = tagAll(tagOne(st, "cellXfs")?.body || "", "xf").map((x) => {
    const out = {};
    const nf = x.a.numFmtId;
    if (nf && nf !== "0" && fmts[nf]) out.fmt = fmts[nf];
    const s = { ...(fonts[Number(x.a.fontId)] || {}) };
    const fill = fills[Number(x.a.fillId)]; if (fill) s.fill = fill;
    Object.assign(s, borders[Number(x.a.borderId)] || {});
    const al = tagOne(x.body, "alignment");
    if (al) {
      if (["left", "center", "right"].includes(al.a.horizontal)) s.al = al.a.horizontal;
      if (al.a.vertical === "top") s.va = "top"; else if (al.a.vertical === "center") s.va = "middle";
      if (al.a.wrapText === "1" || al.a.wrapText === "true") s.wrap = "wrap";
    }
    if (Object.keys(s).length) out.s = s;
    return out;
  });

  const book = { v: 1, sheets: [], locale: "en-US", timeZone: null, names: {} };
  const sheets = {};
  for (const d of tagAll(tagOne(wb, "definedNames")?.body || "", "definedName")) {
    if (d.a.localSheetId != null || /^_xlnm\./.test(d.a.name)) continue;
    book.names[d.a.name] = unesc(d.body).replace(/^=/, "");
  }
  tagAll(wb, "sheet").forEach((s, i) => {
    const id = `s${i + 1}`;
    const target = rels.get(s.a["r:id"]) || `worksheets/sheet${i + 1}.xml`;
    const xml = get(target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`) || "";
    book.sheets.push({ id, name: s.a.name || `Sheet${i + 1}`, ...(s.a.state === "hidden" || s.a.state === "veryHidden" ? { hidden: true } : {}) });
    const S = emptySheet();
    const masters = new Map();
    for (const row of tagAll(tagOne(xml, "sheetData")?.body || "", "row")) {
      const rn = Number(row.a.r);
      if (row.a.customHeight === "1" && row.a.ht) S.rows[String(rn)] = { ...(S.rows[String(rn)] || {}), h: Math.round(Number(row.a.ht) / 0.75) };
      if (row.a.hidden === "1") S.rows[String(rn)] = { ...(S.rows[String(rn)] || {}), hidden: true };
      for (const c of tagAll(row.body, "c")) {
        const p = parseAddr(c.a.r);
        if (!p) continue;
        const cell = { ...(xfs[Number(c.a.s || 0)] || {}) };
        if (cell.s) cell.s = { ...cell.s };
        const fm = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(c.body);
        const vm = /<v>([\s\S]*?)<\/v>/.exec(c.body);
        const t = c.a.t || "n";
        if (fm) {
          const fa = attrs(fm[1]);
          let text = fm[2] != null ? unesc(fm[2]) : "";
          if (fa.t === "shared") {
            if (text) masters.set(fa.si, { text, r: p.r, c: p.c });
            else { const m = masters.get(fa.si); if (m) text = moveFormula(fromFileFormula(m.text), p.r - m.r, p.c - m.c).slice(1); }
          }
          if (text) cell.f = fromFileFormula(text);
        }
        if (!cell.f) {
          if (t === "s" && vm) cell.v = shared[Number(vm[1])] ?? "";
          else if (t === "inlineStr") cell.v = textOf(tagOne(c.body, "is")?.body || "");
          else if (t === "b" && vm) cell.v = vm[1] === "1" || vm[1] === "true";
          else if (t === "str" && vm) cell.v = unesc(vm[1]);
          else if (t === "e" && vm) cell.v = unesc(vm[1]);
          else if (vm) { const n = Number(vm[1]); cell.v = Number.isFinite(n) ? n : unesc(vm[1]); }
        }
        if (cell.v != null || cell.f || cell.fmt || cell.s) S.cells[addr(p.r, p.c)] = cell;
      }
    }
    for (const col of tagAll(tagOne(xml, "cols")?.body || "", "col")) {
      const w = Number(col.a.width);
      const lo = Number(col.a.min), hi = Math.min(Number(col.a.max), lo + 200);
      for (let c = lo; c <= hi; c++) {
        const o = {};
        if (w && col.a.customWidth === "1") o.w = Math.max(4, Math.round(w * 7 + 5));
        if (col.a.hidden === "1") o.hidden = true;
        if (Object.keys(o).length) S.cols[colName(c - 1)] = o;
      }
    }
    for (const m of tagAll(tagOne(xml, "mergeCells")?.body || "", "mergeCell")) if (parseRange(m.a.ref)) S.merges.push(m.a.ref);
    const pane = tagOne(xml, "pane");
    if (pane && (pane.a.state === "frozen" || pane.a.state === "frozenSplit")) S.frozen = { rows: Number(pane.a.ySplit || 0), cols: Number(pane.a.xSplit || 0) };
    try { S.charts = readCharts({ get, sheetPath: target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`, sheet: S, own: s.a.name, names: book.names }); } catch { S.charts = []; }
    sheets[id] = S;
  });
  const out = { book: normalizeBook(book), sheets };
  openPivots(out);
  if (Object.values(sheets).some((S) => S.charts.length)) try { settleCharts(out, createEngine(out)); } catch {}
  return out;
}

// A PIVOT formula (from Claude's sheets, say) comes with its last values in the cells it spills into: those go, so
// the formula spills again and follows its data.
function openPivots(model) {
  if (!Object.values(model.sheets).some((S) => Object.values(S.cells).some((c) => isPivotFormula(c.f)))) return;
  let engine;
  try { engine = createEngine(model); } catch { return; }
  for (const [sid, S] of Object.entries(model.sheets)) {
    for (const [a, cell] of Object.entries(S.cells)) {
      if (!isPivotFormula(cell.f)) continue;
      const p = parseAddr(a);
      const g = engine.spillArea(sid, p.r, p.c);
      if (!g) continue;
      for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
        const k = addr(r, c);
        if (k !== a && S.cells[k] && !S.cells[k].f) delete S.cells[k];
      }
    }
  }
}
