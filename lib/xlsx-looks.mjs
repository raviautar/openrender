// OpenRender: a cell's look in an Excel file, its font, fill, lines, alignment and checkbox, read into a style of ours and
// written back (viewer/sheet-looks.js says what the less plain ones are). rgbOf: the first colour in a piece of XML as
// #rrggbb, by the file's theme; hex: one of ours as Excel has it, FFRRGGBB.
//
//   readFont(xml, rgbOf) -> {b?, i?, u?, uk?, st?, color?, size?, vs?}      fontXml(style, face, hex)
//   readFill(xml, rgbOf) -> {fill?, pat?}                                  fillXml(style, hex), "" for a cell without one
//   readDiagonal(attributes, xml, line) -> {dd?, du?}
//   readAlign(attributes) -> {al?, va?, wrap?, in?, ro?, ac?, jy?}         alignXml(style)
//   readRuns(xml, rgbOf, faceOf) -> [{t, s, face}] | null                  a text whose pieces have looks of their own
//   runsFor(runs, style, main) -> what a cell with this style keeps of them (rt), or null
//   runsXml(cell, face, hex) -> <r>..</r>..., or null
import { unesc, unescText, esc, escText, on, tagAll, tagOne } from "./xlsx-xml.mjs";
import { runsOf } from "../viewer/sheet-looks.js";
import { patFill, patOf } from "../viewer/sheet-patterns.js";
import { MAX_INDENT, isTurn } from "../viewer/sheet-shape.js";

const has = (xml, tag) => new RegExp(`<${tag}\\b(?![^>]*val="(?:0|false|none)")[^>]*>`).test(xml);
const val = (xml, tag) => new RegExp(`<${tag}\\b[^>]*\\sval="([^"]*)"`).exec(xml)?.[1];
const UNDER = { double: "double", singleAccounting: "acc", doubleAccounting: "acc2" }, UNDER_XL = Object.fromEntries(Object.entries(UNDER).map(([a, b]) => [b, a]));

export const faceIn = (xml) => { const f = unesc(/<(?:name|rFont)\s+val="([^"]*)"/.exec(xml)?.[1] ?? "").trim().slice(0, 60); return f && !/["'<>;{}\\]/.test(f) ? f : null; };
export function readFont(xml, rgbOf) {
  const o = {}, u = val(xml, "u");
  if (has(xml, "b")) o.b = true;
  if (has(xml, "i")) o.i = true;
  if (has(xml, "u")) { o.u = true; if (Object.hasOwn(UNDER, u || "")) o.uk = UNDER[u]; }
  if (has(xml, "strike")) o.st = true;
  const c = rgbOf(xml), size = Number(val(xml, "sz")), v = val(xml, "vertAlign");
  if (c && c !== "#000000") o.color = c;
  if (size > 0 && Math.abs(size - 11) > 0.01) o.size = size;
  if (v === "superscript" || v === "subscript") o.vs = v.slice(0, -6);
  return o;
}
const fontIn = (s, face, hex, name) => `${s.b ? "<b/>" : ""}${s.i ? "<i/>" : ""}${s.st ? "<strike/>" : ""}${s.u ? (Object.hasOwn(UNDER_XL, s.uk || "") ? `<u val="${UNDER_XL[s.uk]}"/>` : "<u/>") : ""}${s.vs === "super" || s.vs === "sub" ? `<vertAlign val="${s.vs}script"/>` : ""}<sz val="${Number(s.size) > 0 ? Number(s.size) : 11}"/>${hex(s.color) ? `<color rgb="${hex(s.color)}"/>` : ""}<${name} val="${face}"/><family val="2"/>`;
export const fontXml = (s, face, hex) => `<font>${fontIn(s, face, hex, "name")}</font>`;

// a pattern as the plain colour it comes down to and what it is; a gradient that goes out from the middle as one from
// corner to corner
export function readFill(xml, rgbOf) {
  const p = tagOne(xml, "patternFill"), g = p ? null : tagOne(xml, "gradientFill");
  if (g) {
    const l = tagAll(g.body, "stop").sort((a, b) => Number(a.a.position) - Number(b.a.position)).map((s) => rgbOf(s.body) || "#ffffff").slice(0, 10);
    if (l.length < 2) return {};
    const pat = `linear ${g.a.type === "path" ? 45 : ((Math.round(Number(g.a.degree)) || 0) % 360 + 360) % 360} ${l.join(" ")}`;
    return { fill: patFill(pat), pat };
  }
  const kind = p?.a.patternType;
  if (!kind || kind === "none") return {};
  if (kind === "solid") { const c = rgbOf(p.body); return c ? { fill: c } : {}; }
  const of = (t) => { const m = new RegExp(`<${t}\\b[^>]*>`).exec(p.body)?.[0]; return m ? rgbOf(m.replace(t, "color")) : null; };
  const pat = `${kind} ${of("fgColor") || "#000000"} ${of("bgColor") || "#ffffff"}`, fill = patFill(pat);
  return fill ? { fill, pat } : {};
}
export function fillXml(s, hex) {
  const p = patOf(s);
  if (p?.stops) return `<fill><gradientFill degree="${p.deg}">${p.stops.map(([at, c]) => `<stop position="${Number(at.toFixed(4))}"><color rgb="${hex(c)}"/></stop>`).join("")}</gradientFill></fill>`;
  if (p) return `<fill><patternFill patternType="${p.kind}"><fgColor rgb="${hex(p.fg)}"/><bgColor rgb="${hex(p.bg)}"/></patternFill></fill>`;
  return hex(s.fill) ? `<fill><patternFill patternType="solid"><fgColor rgb="${hex(s.fill)}"/><bgColor indexed="64"/></patternFill></fill>` : "";
}

export function readDiagonal(a, xml, line) {
  const l = on(a.diagonalDown) || on(a.diagonalUp) ? line(xml, "diagonal") : null;
  return l ? { ...(on(a.diagonalDown) ? { dd: l } : {}), ...(on(a.diagonalUp) ? { du: l } : {}) } : {};
}

export function readAlign(a) {
  const s = {}, h = a.horizontal;
  if (["left", "center", "right"].includes(h)) s.al = h;
  else if (h === "centerContinuous") { s.al = "center"; s.ac = true; }
  else if (["justify", "distributed", "fill"].includes(h)) s.jy = h;
  if (a.vertical === "top") s.va = "top"; else if (a.vertical === "center") s.va = "middle";
  // (words set out to both sides go on to a next line, as wrapped ones do)
  if (on(a.wrapText) || h === "justify" || h === "distributed") s.wrap = "wrap"; else if (on(a.shrinkToFit)) s.wrap = "shrink";
  const inn = Math.min(MAX_INDENT, Math.round(Number(a.indent)) || 0), turn = Number(a.textRotation) || 0, ro = turn > 90 && turn <= 180 ? 90 - turn : turn;
  if (inn > 0) s.in = inn;
  if (ro && isTurn(ro)) s.ro = ro;
  return s;
}
const ACROSS = { left: "left", center: "center", right: "right" }, DOWN = { top: "top", middle: "center", bottom: "bottom" };
export function alignXml(s) {
  const h = ["justify", "distributed", "fill"].includes(s.jy) && !s.al ? s.jy : s.al ? (s.al === "center" && s.ac ? "centerContinuous" : ACROSS[s.al] || "general") : s.in ? "left" : null;
  const l = `${h ? ` horizontal="${h}"` : ""}${s.va ? ` vertical="${DOWN[s.va] || "bottom"}"` : ""}${s.wrap === "wrap" ? ' wrapText="1"' : s.wrap === "shrink" ? ' shrinkToFit="1"' : ""}${s.in ? ` indent="${s.in}"` : ""}${s.ro ? ` textRotation="${s.ro < 0 ? 90 - s.ro : s.ro}"` : ""}`;
  return l ? `<alignment${l}/>` : "";
}

const FLAGS = ["b", "i", "u", "st"];
export function readRuns(xml, rgbOf) {
  if (!/<rPr\b/.test(xml)) return null;
  const l = tagAll(xml, "r").map((r) => { const p = tagOne(r.body, "rPr"); return { t: unescText(tagOne(r.body, "t")?.body || ""), s: p ? readFont(p.body, rgbOf) : null, face: p && faceIn(p.body) }; }).filter((r) => r.t);
  return l.length && l.length <= 2000 ? l : null;
}
export function runsFor(runs, s = {}, main = "Calibri") {
  const out = [];
  for (const r of runs) {
    const x = { t: r.t };
    if (r.s) {
      for (const k of FLAGS) if (!!r.s[k] !== !!s[k]) x[k] = !!r.s[k];
      if ((r.s.color || "#000000") !== (s.color || "#000000")) x.color = r.s.color || "#000000";
      if ((r.s.size || 11) !== (Number(s.size) || 11)) x.size = r.s.size || 11;
      if (r.s.vs && r.s.vs !== s.vs) x.vs = r.s.vs;
      if (r.face && r.face !== (s.font || main)) x.font = r.face;
    }
    const last = out.at(-1), same = last && JSON.stringify({ ...last, t: "" }) === JSON.stringify({ ...x, t: "" });
    if (same) last.t += x.t; else out.push(x);
  }
  return out.some((x) => Object.keys(x).length > 1) ? out : null;
}
export function runsXml(cell, face, hex) {
  const l = cell?.f ? null : runsOf(cell), s = cell?.s || {};
  return l && l.map(({ t, ...own }) => `<r><rPr>${fontIn({ ...s, ...own }, esc(own.font || "") || face, hex, "rFont")}</rPr><t xml:space="preserve">${escText(t)}</t></r>`).join("");
}

// The boxes to tick Excel has had in its cells since 2024: a cell format points at a bag of properties beside the styles.
export const CHECK_PART = "xl/featurePropertyBag/featurePropertyBag.xml";
export const CHECK_REL = "http://schemas.microsoft.com/office/2022/11/relationships/FeaturePropertyBag";
export const CHECK_TYPE = "application/vnd.ms-excel.featurepropertybag+xml";
export const CHECK_BAG = '<FeaturePropertyBags xmlns="http://schemas.microsoft.com/office/spreadsheetml/2022/featurepropertybag"><bag type="Checkbox"/><bag type="XFControls"><bagId k="CellControl">0</bagId></bag><bag type="XFComplement"><bagId k="XFControls">1</bagId></bag><bag type="XFComplements" extRef="XFComplementsMapperExtRef"><a k="MappedFeaturePropertyBags"><bagId>2</bagId></a></bag></FeaturePropertyBags>';
export const CHECK_EXT = '<extLst><ext xmlns:xfpb="http://schemas.microsoft.com/office/spreadsheetml/2022/featurepropertybag" uri="{C7286773-470A-42A8-94C5-96B5CB345126}"><xfpb:xfComplement i="0"/></ext></extLst>';
