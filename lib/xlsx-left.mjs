// OpenRender: what an Excel file held that readXlsx (lib/xlsx.mjs) didn't bring in, said to whoever imported it: a list of
// {what, why}, tab by tab. The fonts' names aren't in it: they go back with the file, and the cells read the same without.

import { parseRange, addr, blocksOf } from "../viewer/sheet-formula.js";
import { isPivotFormula } from "../viewer/sheet-pivot.js";
import { relsOf, canonXml } from "./xlsx-charts.mjs";
import { readFormats, readLists, checksMissed } from "./xlsx-rules.mjs";
import { checkAt } from "../viewer/sheet-check.js";

const attr = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1];
const yes = (v) => v === "1" || v === "true";
const tagsOf = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}\\b[^>]*>`, "g"))].map((m) => m[0]);
const some = (list, n = 5) => `${list.slice(0, n).join(", ")}${list.length > n ? ` and ${list.length - n} more` : ""}`;
const text = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const refs = (tags, k) => [...new Set(tags.flatMap((t) => (attr(t, k) || "").split(/\s+/)).filter(Boolean))];
// "The link", "The 3 links"
const the = (n, one, many = `${one}s`) => (n === 1 ? `The ${one}` : `The ${n} ${many}`);

// A sheet's XML without its cells, which can be most of the file.
function withoutCells(xml) {
  const i = xml.indexOf("<sheetData"), j = xml.lastIndexOf("</sheetData>");
  return i >= 0 && j > i ? xml.slice(0, i) + xml.slice(j) : xml;
}

// get: a part's text by its name; wb, wbRels: the workbook's; found: its tabs [{id, name, path, xml}]; book, sheets: what was
// read; lost: the formulas only the last value came of, [{sheet, r, c}]; strings: the shared strings' XML.
// a pivot table that came as a working one (lib/xlsx-pivots.mjs)
const works = (S, ref) => { const g = parseRange(ref || ""); if (g) for (let r = g.r1; r <= Math.min(g.r2, g.r1 + 3); r++) if (isPivotFormula(S.cells[addr(r, g.c1)]?.f)) return true; return false; };

export function leftInFile({ get, wb, wbRels, found, book, sheets, lost = [], strings = "" }) {
  const out = [], add = (what, why) => out.push({ what, why });
  for (const s of found) {
    const S = sheets[s.id], on = `on “${s.name}”`;
    if (!S) continue;                 // our own tab of dropdown options, read back into the cells
    if (wbRels.some((r) => /\/(chartsheet|dialogsheet|xlMacrosheet)$/.test(r.type) && r.target === s.path)) { add(`The tab “${s.name}”`, "it is a chart or a macro by itself in Excel, so it is an empty tab here"); continue; }
    const rest = withoutCells(s.xml), rels = relsOf(get, s.path), have = (type) => rels.filter((r) => r.type.endsWith(`/${type}`));
    const gone = lost.filter((f) => f.sheet === s.name);
    const no = [...new Set(gone.flatMap((f) => (f.no?.includes("GETPIVOTDATA") ? [] : f.no || [])))], uses = (l) => (l.length === 1 ? "it uses" : "they use"), where = (l) => `(${some(blocksOf(l.map((f) => addr(f.r, f.c))))})`;
    const pivots = gone.filter((f) => f.no?.includes("GETPIVOTDATA")), named = gone.filter((f) => f.no?.length && !pivots.includes(f)), apart = gone.filter((f) => f.other), other = gone.filter((f) => !f.no?.length && !f.other);
    if (pivots.length) add(`${the(pivots.length, "formula")} ${on} ${where(pivots)}`, `only the last value came in: ${pivots.length === 1 ? "it reads" : "they read"} a pivot table, and that came in as its values`);
    if (named.length) add(`${the(named.length, "formula")} ${on} ${where(named)}`, `only the last value came in: ${uses(named)} ${no.length === 1 ? `${no[0]}, which isn't a function` : `${no.length < 6 ? `${no.slice(0, -1).join(", ")} and ${no.at(-1)}` : some(no)}, which aren't functions`} here`);
    if (apart.length) add(`${the(apart.length, "formula")} from Google Sheets ${on} ${where(apart)}`, `only the last value came in: here ${apart.length === 1 ? "it gives" : "they give"} another one`);
    if (other.length) add(`${the(other.length, "formula")} ${on} ${where(other)}`, `only the last value came in: ${uses(other)} something that isn't here, like another file`);
    // A table comes in as one, and a sheet's own filter as a table too, unless it lies over another or has one row. What a
    // filter was set to show comes along where it has words here (lib/xlsx-tables.mjs); where it hasn't, the rows it hid are
    // hidden.
    const came = (ref) => (S.tables || []).some((x) => x.range === ref);
    const kept = (ref) => (S.tables || []).some((x) => x.range === ref && Object.keys(x.filters || {}).length);
    const picked = (xml) => /<(?:\w+:)?filterColumn\b/.test(xml || "");
    for (const r of have("table")) {
      const xml = get(r.target) || "", t = /<(?:\w+:)?table\b[^>]*>/.exec(xml)?.[0];
      if (!t) continue;
      const it = `table “${text(attr(t, "displayName") || attr(t, "name") || "")}” ${on} (${attr(t, "ref")})`;
      if (!came(attr(t, "ref"))) add(`The ${it}`, "its cells came in as plain cells");
      else if (picked(xml) && !kept(attr(t, "ref"))) add(`What the filter of the ${it} was set to show`, "rows it hid are still hidden, but its filter shows nothing picked");
    }
    const filter = tagsOf(rest, "autoFilter")[0], at = filter && attr(filter, "ref");
    if (filter && !came(at)) add(`The filter ${on} (${at || "its data"})`, "rows it hid are still hidden, but the filter itself isn't there");
    else if (filter && picked(rest) && !kept(at)) add(`What the filter ${on} (${at}) was set to show`, "rows it hid are still hidden, but the filter shows nothing picked");
    for (const r of have("pivotTable")) { const at = /<(?:\w+:)?location\b[^>]*>/.exec(get(r.target) || "")?.[0]; if (!works(S, at && attr(at, "ref"))) add(`The pivot table ${on}${at ? ` (${attr(at, "ref")})` : ""}`, "it came in as the values it last had, which don't follow the data"); }
    if (tagsOf(rest, "sheetProtection").some((t) => yes(attr(t, "sheet")))) add(`The protection ${on}`, "anyone can change its cells here");
    rulesLeft(rest, on, add);
    checksLeft(rest, on, S, add);
    const links = tagsOf(rest, "hyperlink");
    const gone1 = links.filter((t) => { const g = parseRange(attr(t, "ref") || ""); return g && !S.cells[addr(g.r1, g.c1)]?.link; });
    if (gone1.length) add(`${the(gone1.length, "link")} ${on} (${some(refs(gone1, "ref"))})`, "their words came in, but they lead to a file on a computer, or nowhere");
    const notes = new Set(have("comments").flatMap((r) => [...(get(r.target) || "").matchAll(/<(?:\w+:)?comment\b[^>]*>/g)].map((m) => attr(m[0], "ref"))).filter((a) => !S.cells[a]?.note));
    if (notes.size) add(`${the(notes.size, "comment")} ${on} (${some([...notes])})`, "nothing is written in them");
    drawnLeft({ get, rels: have("drawing"), S, on, add });
    const small = [...rest.matchAll(/<x14:sparkline>[\s\S]*?<xm:sqref>([^<]*)/g)].map((m) => m[1].trim()).filter((r) => !/^=SPARKLINE\(/.test(S.cells[r]?.f || ""));
    if (small.length) add(`${the(small.length, "small chart")} ${on} (${some(small)})`, "the cell holds something else, and here a small chart is the cell's own formula");
    if (have("ctrlProp").length) add(`The buttons and other controls ${on}`, "there is nothing like them here");
    if (have("oleObject").length || have("package").length) add(`The files embedded ${on}`, "they stay in the Excel file");
    if (have("slicer").length || have("timeline").length) add(`The slicers ${on}`, "there is nothing like them here");
    // a sheet here that can have groups says what it made of them itself
    if (!("groups" in S) && /<(?:row|col)\b[^>]*\soutlineLevel\s*=\s*["'][1-9]/.test(s.xml)) add(`The grouped rows or columns ${on}`, "they came in without the groups; what a closed one hid is still hidden");
  }
  const kept = new Set(Object.keys(book.names).map((n) => n.toLowerCase()));
  const asked = tagsOf(wb, "definedName").filter((t) => !/^_xlnm\./i.test(attr(t, "name") || "") && !yes(attr(t, "hidden"))).map((t) => ({ n: text(attr(t, "name") || ""), tab: attr(t, "localSheetId") != null })).filter(({ n }) => n && !kept.has(n.toLowerCase()));
  const twice = [...new Set(asked.filter((x) => x.tab && asked.some((y) => y !== x && y.n.toLowerCase() === x.n.toLowerCase())).map((x) => x.n))], names = asked.map((x) => x.n).filter((n) => !twice.includes(n));
  if (twice.length) add(`${the(twice.length, "name")} ${some(twice.map((n) => `“${n}”`))}`, "each stands for other cells on another tab, and a name here is the whole workbook's; formulas have the cells it stood for");
  if (names.length) add(`${the(names.length, "name")} ${some([...new Set(names)].map((n) => `“${n}”`))}`, "only a name for a range of cells comes in; formulas that use another one have what it stood for");
  if ([...strings.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].some((m) => (m[1].match(/<r>/g) || []).length > 1 && m[1].includes("<rPr"))) add("Words in their own style inside a cell", "a cell here has one style, so the words came in without");
  // (Python's openpyxl writes an empty one in every file)
  if (tagsOf(wb, "workbookProtection").some((t) => yes(attr(t, "lockStructure")) || yes(attr(t, "lockWindows")))) add("The protection of the workbook", "anyone can add, move and delete tabs here");
  if (wbRels.some((r) => /\/vbaProject$/.test(r.type))) add("The macros", "OpenRender runs none");
  return out;
}

// Conditional colours of a kind a sheet here doesn't have.
function rulesLeft(rest, on, add) {
  const by = { bars: [], icons: [], other: [] };
  for (const b of rest.matchAll(/<conditionalFormatting\b([^>]*)>([\s\S]*?)<\/conditionalFormatting>/g)) for (const [rule] of b[2].matchAll(/<cfRule\b[^>]*?(?:\/>|>[\s\S]*?<\/cfRule>)/g)) {
    // (with its own cells: some rules come in over one range and not over several)
    if (readFormats(`<conditionalFormatting${b[1]}>${rule}</conditionalFormatting>`).length) continue;
    const type = attr(rule, "type");
    by[type === "dataBar" ? "bars" : type === "iconSet" ? "icons" : "other"].push(...(attr(b[1], "sqref") || "").split(/\s+/).filter(Boolean));
  }
  // Excel writes some only in its extensions
  for (const [x] of rest.matchAll(/<x14:conditionalFormatting\b[\s\S]*?<\/x14:conditionalFormatting>/g)) if (x.includes('type="iconSet"') && !readFormats(x).length) by.icons.push(/<xm:sqref>([^<]*)/.exec(x)?.[1] || "");
  const at = (l) => `(${some([...new Set(l)])})`;
  if (by.bars.length) add(`The data bars ${on} ${at(by.bars)}`, "they couldn't be read");
  if (by.icons.length) add(`The icons by value ${on} ${at(by.icons)}`, "a set put together by hand, which there is none of here");
  if (by.other.length) add(`Some conditional formats ${on} ${at(by.other)}`, "they go by something a rule here can't");
}

// What a cell may hold: lists come in as dropdowns, the rest as checks (viewer/sheet-check.js), but for one that can't be read.
function checksLeft(rest, on, S, add) {
  const checks = checksMissed(rest);
  if (checks.length) add(`${the(checks.length, "check")} on what a cell may hold ${on} (${some(checks)})`, "it couldn't be read");
  const missed = readLists(rest).flatMap((l) => l.ranges).filter((g) => S.cells[addr(g.r1, g.c1)]?.type !== "dropdown" && checkAt(S, g.r1, g.c1)?.rule.kind !== "list").map((g) => (g.r1 === g.r2 && g.c1 === g.c2 ? addr(g.r1, g.c1) : `${addr(g.r1, g.c1)}:${addr(g.r2, g.c2)}`));
  if (missed.length) add(`The options ${on} (${some(missed)})`, "the list they come from couldn't be read, so these are plain cells");
}

// Pictures, shapes, and charts of a kind that isn't read.
function drawnLeft({ get, rels, S, on, add }) {
  let pics = 0, shapes = 0, charts = 0, other = 0;
  for (const r of rels) {
    const xml = canonXml(get(r.target)) || "", count = (re) => (xml.match(re) || []).length;
    // a newer kind of chart stands in a choice, with a shape in its place for an older Excel
    const main = xml.replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, ""), n = (re) => (main.match(re) || []).length;
    pics += n(/<xdr:pic\b/g); shapes += n(/<xdr:(?:sp|cxnSp)\b/g); charts += n(/<c:chart\b/g) + n(/<cx:chart\b/g);
    other += Math.max(0, count(/<xdr:graphicFrame\b/g) - n(/<c:chart\b/g) - n(/<cx:chart\b/g));
  }
  if (pics) add(`${the(pics, "picture")} ${on}`, "a sheet here holds cells and charts only");
  if (shapes) add(`${the(shapes, "shape")} ${on}`, "a sheet here holds cells and charts only");
  if (charts > S.charts.length) add(`${the(charts - S.charts.length, "chart")} ${on}`, "of a kind that can't be read");
  if (other) add(`${the(other, "diagram")} ${on}`, "a sheet here holds cells and charts only");
}
