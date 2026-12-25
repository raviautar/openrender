// OpenRender: a chart of ours as a PowerPoint chart, with its numbers in a small workbook inside the file, so "Edit
// Data" in PowerPoint opens them. Used by lib/pptx.mjs for the {kind: "chart"} items viewer/measure.js finds. No
// dependencies.
//
//   chartPart(spec, {fontPx, when}) -> {xml, workbook}   spec: what data-oa-chart holds (viewer/sheet-chart.js): {type, title?,
//                                                  legend? (false; "right" | "top" | "left" where it stands, else along the bottom), stacked?, labels, series: [{name, values, hidden?, line?}],
//                                                  colours?, xNumbers?, xDays?}. A series with line: true is a line over
//                                                  the bars; days along the bottom are dates there too. xml: ppt/charts/chartN.xml, its data at rId1; workbook:
//                                                  the .xlsx it points at.
//   chartFrame(it, id, rid)  -> the slide's <p:graphicFrame> that shows it

import { chartXml } from "./xlsx-charts.mjs";
import { colName } from "../viewer/sheet-formula.js";
import { zip } from "./zip.mjs";
import { dayOf, PALETTE } from "../viewer/chart-draw.js";

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const x = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const SHEET = "Sheet1", EMU = 6350;      // (lib/pptx.mjs: a slide pixel)

// The chart's table: names on the first row; the labels in column A (none for a scatter whose x is a series), each
// series in a column after it.
function table(spec) {
  const series = spec.series.filter((s) => !s.hidden);
  const labelCol = spec.labels.length > 0 && !(spec.type === "scatter" && spec.xNumbers);
  const n = Math.max(spec.labels.length, ...series.map((s) => s.values.length));
  const at = Array.from({ length: n + 1 }, (_, i) => i);
  const vecs = [...(labelCol ? [{ sid: SHEET, k: 0, at }] : []), ...series.map((_, i) => ({ sid: SHEET, k: i + (labelCol ? 1 : 0), at }))];
  const d = {
    head: true, labelCol, byRows: false, vecs, xNumbers: !!spec.xNumbers,
    labels: Array.from({ length: n }, (_, i) => String(spec.labels[i] ?? "")),
    series: series.map((s, i) => ({ name: String(s.name ?? ""), ...(s.line ? { line: true } : {}), vec: vecs[i + (labelCol ? 1 : 0)], values: Array.from({ length: n }, (_, j) => (typeof s.values[j] === "number" && isFinite(s.values[j]) ? s.values[j] : null)) })),
  };
  // rows of cells, as the workbook has them
  const rows = [[...(labelCol ? [""] : []), ...d.series.map((s) => s.name)]];
  for (let j = 0; j < n; j++) rows.push([...(labelCol ? [d.labels[j]] : []), ...d.series.map((s) => s.values[j])]);
  return { d, rows };
}

// days: the first column holds dates (as a sheet counts days)
function workbook(rows, when, days = false) {
  const cell = (v, r, c) => {
    const ref = `${colName(c)}${r + 1}`;
    if (v == null || v === "") return "";
    return typeof v === "number" ? `<c r="${ref}"${days && c === 0 ? ' s="1"' : ""}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
  };
  const sheet = `${HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join("")}</row>`).join("")}</sheetData></worksheet>`;
  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  return zip([
    { name: "[Content_Types].xml", data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: "_rels/.rels", data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets><sheet name="${SHEET}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/worksheets/sheet1.xml", data: sheet },
    { name: "xl/styles.xml", data: `${HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>` },
  ], when, { deflate: true });
}

// A scatter whose labels are dates (half of them or more) has those days along the bottom, as ours draws it.
function dated(spec) {
  if (spec.type !== "scatter" || spec.xNumbers || !spec.labels.length) return spec;
  const days = spec.labels.map(dayOf);
  if (days.filter((v) => v != null).length * 2 < spec.labels.length) return spec;
  return { ...spec, xNumbers: true, xDays: true, series: [{ name: "", values: days }, ...spec.series], colours: spec.colours && ["transparent", ...spec.colours] };
}
const DATE = "mmm d, yyyy";

// Bars across read top down here; PowerPoint draws its first label at the bottom. They go in its own order, first label
// last (and side by side bars their series last first), so every viewer draws them as the slide does: Quick Look and
// others don't turn a label axis round (lib/pptx-chart.mjs reads them back the same way round).
function upward(spec) {
  if (spec.type !== "column") return spec;
  const sideBySide = !spec.stacked && spec.series.length > 1;
  const series = spec.series.map((s) => ({ ...s, values: spec.labels.map((_, i) => s.values[i] ?? null).reverse() }));
  // (each keeps the colour it has on the slide, also where there are fewer colours than series, or none of its own)
  const own = Array.isArray(spec.colours) ? spec.colours : [], colours = spec.series.map((_, i) => [own[i % (own.length || 1)]].find((c) => /^#?[0-9a-f]{6}$/i.test(c || "")) || PALETTE[i % PALETTE.length]);
  return { ...spec, labels: [...spec.labels].reverse(), series: sideBySide ? series.reverse() : series, ...(sideBySide ? { colours: colours.reverse() } : {}) };
}

export function chartPart(spec, { fontPx = null, when = new Date() } = {}) {
  spec = upward(dated(spec));
  const xs = spec.type === "scatter" && spec.xNumbers, days = xs && !!spec.xDays;
  const { d, rows } = table(spec);
  // (a scatter's first colour is its x column's, which isn't drawn)
  let xml = chartXml({ type: spec.type, title: spec.title, legend: spec.legend, values: spec.values, stacked: spec.stacked, colours: xs ? spec.colours?.slice(1) : spec.colours }, d, () => SHEET);
  // its days as dates, in the axis and in what the file keeps of them
  if (days) {
    xml = xml.replace(/(<c:xVal><c:numRef><c:f>[^<]*<\/c:f><c:numCache><c:formatCode>)General(<)/, `$1${DATE}$2`)
      .replace(/(<c:valAx><c:axId val="500"\/>[\s\S]*?<c:numFmt formatCode=")General" sourceLinked="1"/, `$1${DATE}" sourceLinked="0"`);
  }
  // its words at the size they had on the slide (a pixel is half a point here), and its numbers where Edit Data finds them
  const sz = fontPx > 0 ? Math.round(Math.max(6, Math.min(72, fontPx / 2)) * 100) : 0;
  const more = (sz ? `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}"/></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>` : "")
    + '<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData>';
  // (nothing behind it: the slide shows through, as it does behind the drawing)
  xml = xml.replace(/<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"\/><\/a:solidFill><a:ln><a:noFill\/><\/a:ln><\/c:spPr><\/c:chartSpace>$/, `<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${more}</c:chartSpace>`);
  return { xml, workbook: workbook(rows, when, days) };
}

export function chartFrame(it, id, rid) {
  const emu = (v) => Math.round((Number(v) || 0) * EMU), pos = (v) => Math.max(0, emu(v));
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Chart ${id}"${it.alt ? ` descr="${x(it.alt)}"` : ""}/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>`
    + `<p:xfrm><a:off x="${emu(it.x)}" y="${emu(it.y)}"/><a:ext cx="${pos(it.w)}" cy="${pos(it.h)}"/></p:xfrm>`
    + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${rid}"/></a:graphicData></a:graphic></p:graphicFrame>`;
}
