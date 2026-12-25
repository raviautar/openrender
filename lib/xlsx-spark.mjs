// OpenRender: the small charts in cells. Excel keeps them beside the cells, in its extensions; here (as in Google Sheets)
// they are a formula, =SPARKLINE(B2:M2, {"charttype","column"}).
//
//   readSparks(xml, own, rgbOf) -> [{a, f, color?}]   what the cells of a sheet's XML would hold; own: the tab's name
//   sparkOf(f) -> {type, range, sheet?, ymin?, ymax?} or null      a formula Excel has a small chart for
//   writeSparks([{a, spark, color?}], refOf) -> ext XML, or ""      refOf(tab's name or null): the tab as the file calls it

import { addr, parseRange, parseAddr } from "../viewer/sheet-formula.js";

const X14 = "http://schemas.microsoft.com/office/spreadsheetml/2009/9/main";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const unesc = (s) => String(s).replace(/&(lt|gt|quot|apos|amp);/g, (m, e) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[e]));
const attr = (tag, k) => new RegExp(`\\s${k}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1];
const KINDS = { line: "line", column: "column", stacked: "winloss" };

export function readSparks(xml, own, rgbOf = () => null) {
  const out = [];
  for (const [group] of String(xml).matchAll(/<x14:sparklineGroup\b[\s\S]*?<\/x14:sparklineGroup>/g)) {
    const head = /^<[^>]*>/.exec(group)[0], kind = KINDS[attr(head, "type") || "line"] || "line", color = rgbOf((/<x14:colorSeries\b[^>]*>/.exec(group)?.[0] || "").replace("x14:colorSeries", "color"));
    const end = (k) => (attr(head, `${k}AxisType`) === "custom" && Number.isFinite(Number(attr(head, `manual${k === "min" ? "Min" : "Max"}`))) ? Number(attr(head, `manual${k === "min" ? "Min" : "Max"}`)) : null);
    const opt = [...(kind === "line" ? [] : [`"charttype","${kind}"`]), ...(end("min") != null ? [`"ymin",${end("min")}`] : []), ...(end("max") != null ? [`"ymax",${end("max")}`] : [])];
    for (const [one] of group.matchAll(/<x14:sparkline>[\s\S]*?<\/x14:sparkline>/g)) {
      const from = unesc(/<xm:f>([\s\S]*?)<\/xm:f>/.exec(one)?.[1] || "").trim(), at = parseAddr((/<xm:sqref>([\s\S]*?)<\/xm:sqref>/.exec(one)?.[1] || "").trim());
      const m = /^(?:'((?:[^']|'')+)'|([^!']+))!(.+)$/.exec(from), tab = m && (m[1] != null ? m[1].replace(/''/g, "'") : m[2]), g = parseRange(m ? m[3] : from);
      if (!at || !g) continue;
      const range = (m && tab.toLowerCase() !== own.toLowerCase() ? from.slice(0, from.length - m[3].length) : "") + (m ? m[3] : from).replace(/\$/g, "");
      out.push({ a: addr(at.r, at.c), f: `=SPARKLINE(${range}${opt.length ? `,{${opt.join(";")}}` : ""})`, ...(color ? { color } : {}) });
    }
  }
  return out;
}

export function sparkOf(f) {
  const m = /^=\s*SPARKLINE\(\s*(?:(?:'((?:[^']|'')+)'|([^'!(),"]+))!)?(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)\s*(?:,\s*\{([^{}]*)\}\s*)?\)$/i.exec(f || "");
  if (!m) return null;
  const opt = {};
  for (const row of (m[4] || "").split(";")) { const p = /^\s*"([^"]*)"\s*,\s*(?:"([^"]*)"|([-+.\d]+))\s*$/.exec(row); if (p) opt[p[1].toLowerCase()] = p[2] ?? Number(p[3]); }
  const type = { line: "line", column: "column", winloss: "stacked" }[String(opt.charttype ?? "line").toLowerCase()];
  return type ? { type, range: m[3], sheet: m[1] != null ? m[1].replace(/''/g, "'") : m[2] ?? null, ...(typeof opt.ymin === "number" ? { ymin: opt.ymin } : {}), ...(typeof opt.ymax === "number" ? { ymax: opt.ymax } : {}) } : null;
}

export function writeSparks(list, refOf) {
  if (!list.length) return "";
  const groups = list.map(({ a, spark: s, color }) => {
    const c = `FF${(color || "#3b5bdb").replace("#", "").toUpperCase()}`;
    return `<x14:sparklineGroup${s.ymax != null ? ` manualMax="${s.ymax}"` : ""}${s.ymin != null ? ` manualMin="${s.ymin}"` : ""}${s.type === "line" ? "" : ` type="${s.type}"`} displayEmptyCellsAs="gap"${s.ymin != null ? ' minAxisType="custom"' : ""}${s.ymax != null ? ' maxAxisType="custom"' : ""}${s.type === "stacked" ? ' negative="1"' : ""}><x14:colorSeries rgb="${c}"/><x14:colorNegative rgb="FFE5484D"/><x14:colorAxis rgb="FF000000"/><x14:colorMarkers rgb="${c}"/><x14:colorFirst rgb="${c}"/><x14:colorLast rgb="${c}"/><x14:colorHigh rgb="${c}"/><x14:colorLow rgb="${c}"/><x14:sparklines><x14:sparkline><xm:f>${esc(`${refOf(s.sheet)}!${s.range.replace(/\$/g, "")}`)}</xm:f><xm:sqref>${a}</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup>`;
  });
  return `<ext xmlns:x14="${X14}" uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}"><x14:sparklineGroups xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">${groups.join("")}</x14:sparklineGroups></ext>`;
}
