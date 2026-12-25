// OpenRender: a sheet's dropdown cells and conditional formats in an Excel file, as Excel's own data validation and
// conditional formatting, written and read by our own code.
//
//   writeRules({S, cells, ref, value, dxf, listAt, left}) -> {cf, dv, ext}   their XML, in the order a sheet takes them (after
//                                        mergeCells); ext: what only Excel's extensions say (withExt); ref: the sheet's name in
//                                        words; value(r, c); dxf(xml) -> its number in styles.xml; listAt(labels) -> where a
//                                        list too long for the rule itself is
//   withExt([ext]) -> a sheet's <extLst>, its last element, or ""
//   tooLong(labels) -> true when a list can't be in the rule itself: over 255 characters, or a comma or a quote in an option
//   readFormats(xml, dxfs, {max, rgbOf}) -> [{id, range, rule}]   the conditional formats that ours can say, in our order; rgbOf(xml):
//                                        the colour of the first <color> or <fgColor> in it
//   readLists(xml, max) -> [{a: attributes, ranges: [g], labels: [text]} | {a, ranges, ref: "Lists!$A$1:$A$9" or a name}]
//   readChecks(xml, max) -> [{id, range, rule}]   what a cell may hold otherwise (viewer/sheet-check.js), to go after the formats
//
// Ours look at numbers only: an empty cell or a word is never over or under 5. Excel's plain rule counts an empty cell as 0
// and a word as more than any number, so a range that has either gets a rule that asks for a number first.

import { addr, parseAddr, parseRange, blocksOf, moveFormula, MAX_ROWS, MAX_COLS } from "../viewer/sheet-formula.js";
import { ruleLook, ruleFormula, RULE_FLAGS } from "../viewer/sheet-ops.js";
import { isIconSet } from "../viewer/sheet-cf.js";
import { checksIn, isCheck } from "../viewer/sheet-check.js";
import { rangesWithout } from "../viewer/sheet-op-parts.js";
import { hexOf } from "../viewer/sheet-ink.js";

const esc = (s) => String(s).toWellFormed().replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
const unesc = (s) => String(s).replace(/&(lt|gt|quot|apos|amp|#x[0-9a-f]+|#\d+);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k === "lt") return "<"; if (k === "gt") return ">"; if (k === "quot") return '"'; if (k === "apos") return "'"; if (k === "amp") return "&";
  return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
});
const attrs = (s) => { const o = {}; for (const m of String(s).matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1]] = unesc(m[2] ?? m[3]); return o; };
const tags = (xml, tag) => [...String(xml ?? "").matchAll(new RegExp(`<${tag}\\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, "g"))].map((m) => ({ a: attrs(m[1]), body: m[2] ?? "" }));

const hex = (c) => { const h = c ? hexOf(c) : null; return h && "FF" + h.slice(1).toUpperCase(); };
const corners = (g) => `${addr(g.r1, g.c1)}${g.r1 === g.r2 && g.c1 === g.c2 ? "" : `:${addr(g.r2, g.c2)}`}`;
const quoted = (s) => `"${String(s).replace(/"/g, '""')}"`;
// A colour scale's two ends, as the page draws them (viewer/sheet-grid.js).
const SCALE = ["FFE9EFFF", "FF85A3FF"];
const BAR = "#6f93ff";
const X14 = "http://schemas.microsoft.com/office/spreadsheetml/2009/9/main";
// the sets of icons that came with Excel 2010, which only its extensions name
const NEW_ICONS = new Set(["3Stars", "3Triangles", "5Boxes"]);

// ---------- writing

export const tooLong = (labels) => labels.some((l) => /[",]/.test(l) || l !== l.trim()) || labels.join(",").length > 255;

export function writeRules({ S, cells = S.cells, ref, value, dxf, listAt, left = [] }) {
  const more = [], cf = formatsXml(S, ref, value, dxf, left, more);
  return { cf, dv: validationsXml(S, cells, listAt), ext: more.length ? `<ext xmlns:x14="${X14}" uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}"><x14:conditionalFormattings>${more.join("")}</x14:conditionalFormattings></ext>` : "" };
}
export const withExt = (exts) => { const l = exts.filter(Boolean); return l.length ? `<extLst>${l.join("")}</extLst>` : ""; };

function validationsXml(S, cells, listAt) {
  const lists = new Map(), kept = checksIn(S).filter((k) => k.rule.kind === "list");
  for (const [a, cell] of Object.entries(cells)) {
    const labels = cell.type === "dropdown" ? labelsOf(cell) : [];
    if (!labels.length) continue;
    // under a list of the sheet's rules it is written with that (checksXml)
    if (listOver(kept, a)) continue;
    const k = JSON.stringify(labels);
    if (!lists.has(k)) lists.set(k, { labels, at: [] });
    lists.get(k).at.push(a);
  }
  const all = [...lists.values()].slice(0, 65000).map(({ labels, at }) => {
    const from = tooLong(labels) ? listAt(labels) : quoted(labels.join(","));
    // (No error message asked for: like ours, the cell offers the list and takes other words too.)
    return `<dataValidation type="list" allowBlank="1" sqref="${blocksOf(at).map((t) => corners(parseRange(t))).join(" ")}"><formula1>${esc(from)}</formula1></dataValidation>`;
  });
  all.push(...checksXml(S, cells, listAt));
  return all.length ? `<dataValidations count="${all.length}">${all.join("")}</dataValidations>` : "";
}

const listOver = (lists, a) => { if (!lists.length) return null; const p = parseAddr(a); return lists.findLast(({ g }) => p.r >= g.r1 && p.r <= g.r2 && p.c >= g.c1 && p.c <= g.c2); };
// What a cell may hold, in Excel's words for it. A cell has one validation there: the last check over it, or its dropdown.
const HOLDS_XL = { whole: "whole", number: "decimal", date: "date", time: "time", length: "textLength", formula: "custom" };
const OPS_XL = { between: "between", "not between": "notBetween", "=": "equal", "<>": "notEqual", ">": "greaterThan", "<": "lessThan", ">=": "greaterThanOrEqual", "<=": "lessThanOrEqual" };
function checksXml(S, cells, listAt) {
  const list = checksIn(S), kept = list.filter((k) => k.rule.kind === "list"), out = [], menus = [], fromHere = (labels) => (tooLong(labels) ? listAt(labels) : quoted(labels.join(",")));
  if (!list.length) return out;
  for (const [a, cell] of Object.entries(cells)) if (cell.type === "dropdown" && labelsOf(cell).length && !listOver(kept, a)) { const p = parseAddr(a); if (list.some(({ g }) => p.r >= g.r1 && p.r <= g.r2 && p.c >= g.c1 && p.c <= g.c2)) menus.push(a); }
  const taken = blocksOf(menus).map((t) => parseRange(t));
  for (const { g, rule } of list.slice().reverse()) {
    const at = taken.reduce((left, t) => rangesWithout(left, t), [g]), type = rule.kind === "list" ? "list" : HOLDS_XL[rule.holds];
    taken.push(g);
    if (!type || !at.length) continue;
    // its formulas go by the first cell of the list of ranges, there as here
    const from = rule.at && parseAddr(rule.at), one = (k) => (typeof rule[k] === "string" && from ? moveFormula(rule[k], at[0].r1 - from.r, at[0].c1 - from.c).replace(/^=/, "") : rule[k]);
    // any number, any day: Excel wants an end for it
    const any = !rule.op && rule.holds !== "formula", day = rule.holds === "date" || rule.holds === "time";
    const [op, f1, f2] = rule.kind === "list" ? [null, rule.value ? one("value") : fromHere(labelsOf(rule))] : any ? (day ? ["greaterThanOrEqual", 0] : ["between", "-1000000000000000", "1000000000000000"]) : [OPS_XL[rule.op], one("value"), rule.value2 == null ? null : one("value2")];
    out.push(`<dataValidation type="${type}"${op && op !== "between" ? ` operator="${op}"` : ""} ${said(rule)} sqref="${at.map(corners).join(" ")}"><formula1>${esc(f1)}</formula1>${f2 == null ? "" : `<formula2>${esc(f2)}</formula2>`}</dataValidation>`);
  }
  return out.reverse();
}
const line = (s) => esc(String(s).slice(0, 255)).replace(/\n/g, "&#10;");
// one that only marks what doesn't fit asks "Continue?" in Excel, as its Warning does
const said = (rule) => `${rule.refuse || (rule.kind === "list" && !rule.warn) ? "" : 'errorStyle="warning" '}allowBlank="1"${rule.ask ? ' showInputMessage="1"' : ""}${rule.kind === "list" && !rule.refuse && !rule.warn ? "" : ' showErrorMessage="1"'}${rule.title ? ` errorTitle="${line(rule.title.slice(0, 32))}"` : ""}${rule.words ? ` error="${line(rule.words)}"` : ""}${rule.ask ? ` prompt="${line(rule.ask)}"` : ""}`;
export const labelsOf = (cell) => (cell.options || []).map((o) => String(o?.label ?? o ?? "").replace(/\s+/g, " ")).filter((l) => l.trim());

// where a colour, an icon or a bar's end begins: "min", "max", a number, "p50", "50%"
const point = (p, tag = "cfvo") => {
  const m = typeof p === "string" ? /^(p?)([\d.]+)(%?)$/.exec(p) : null, [type, val] = typeof p === "number" ? ["num", p] : m ? [m[1] ? "percentile" : m[3] ? "percent" : "num", m[2]] : [p === "max" ? "max" : "min"];
  return tag === "cfvo" ? `<cfvo type="${type}"${val != null ? ` val="${val}"` : ""}/>` : `<${tag} type="${type}">${val != null ? `<xm:f>${val}</xm:f>` : ""}</${tag}>`;
};
const flagsXml = (rule) => `${rule.b ? "<b/>" : ""}${rule.i ? "<i/>" : ""}${rule.st ? "<strike/>" : ""}${rule.u ? "<u/>" : ""}`;

function formatsXml(S, ref, value, dxf, left, more) {
  const list = (S.cf || []).map((f) => ({ ...f, g: parseRange(f.range) })).filter((f) => f.g && f.rule && !isCheck(f.rule));
  return list.map((f, i) => {
    // ours: the last one that holds is the one that shows; Excel's: the one with the lowest number
    const priority = list.length - i, rule = f.rule, at = addr(f.g.r1, f.g.c1);
    const wrap = (xml) => `<conditionalFormatting sqref="${corners(f.g)}">${xml}</conditionalFormatting>`;
    const outside = (body) => more.push(`<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">${body}<xm:sqref>${corners(f.g)}</xm:sqref></x14:conditionalFormatting>`);
    if (rule.kind === "scale" && rule.show === "bars") {
      // as here: from nothing (or the lowest under it) to the highest, in one plain colour; an older Excel reads the short form
      const id = `{0E5D0000-0000-4000-8000-${String(more.length + 1).padStart(12, "0")}}`, c = hex(rule.color) || hex(BAR), [a, b] = [rule.points?.[0] ?? rule.min ?? "min", rule.points?.at(-1) ?? rule.max ?? "max"];
      outside(`<x14:cfRule type="dataBar" id="${id}"><x14:dataBar minLength="0" maxLength="100" gradient="0">${a === "min" ? '<x14:cfvo type="autoMin"/>' : point(a, "x14:cfvo")}${b === "max" ? '<x14:cfvo type="autoMax"/>' : point(b, "x14:cfvo")}<x14:negativeFillColor rgb="FFE5484D"/><x14:axisColor rgb="FF8A94A6"/></x14:dataBar></x14:cfRule>`);
      return wrap(`<cfRule type="dataBar" priority="${priority}"><dataBar${rule.bare ? ' showValue="0"' : ""}>${point(a)}${point(b)}<color rgb="${c}"/></dataBar><extLst><ext xmlns:x14="${X14}" uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"><x14:id>${id}</x14:id></ext></extLst></cfRule>`);
    }
    if (rule.kind === "scale" && rule.show === "icons" && isIconSet(rule.icons)) {
      const n = Number(rule.icons[0]), ps = rule.points?.length === n ? rule.points : Array.from({ length: n }, (_, k) => `${Math.round((100 * k) / n)}%`);
      const how = `iconSet="${rule.icons}"${rule.bare ? ' showValue="0"' : ""}${rule.reverse ? ' reverse="1"' : ""}`;
      if (!NEW_ICONS.has(rule.icons)) return wrap(`<cfRule type="iconSet" priority="${priority}"><iconSet ${how}>${ps.map((p) => point(p)).join("")}</iconSet></cfRule>`);
      outside(`<x14:cfRule type="iconSet" priority="${priority}" id="{0E5D0000-0000-4000-8000-${String(more.length + 1).padStart(12, "0")}}"><x14:iconSet ${how}>${ps.map((p) => point(p, "x14:cfvo")).join("")}</x14:iconSet></x14:cfRule>`);
      return "";
    }
    if (rule.kind === "scale" && rule.colors?.every(hex)) {
      const n = rule.colors.length, ps = rule.points?.length === n ? rule.points : [rule.min ?? "min", ...(n > 2 ? [rule.mid ?? "p50"] : []), rule.max ?? "max"];
      return wrap(`<cfRule type="colorScale" priority="${priority}"><colorScale>${ps.map((p) => point(p)).join("")}${rule.colors.map((c) => `<color rgb="${hex(c)}"/>`).join("")}</colorScale></cfRule>`);
    }
    if (rule.kind === "scale") {
      const end = (kind, v) => (Number.isFinite(Number(v ?? NaN)) && v !== "" ? `<cfvo type="num" val="${Number(v)}"/>` : `<cfvo type="${kind}"/>`);
      return wrap(`<cfRule type="colorScale" priority="${priority}"><colorScale>${end("min", rule.min)}${end("max", rule.max)}${SCALE.map((c) => `<color rgb="${c}"/>`).join("")}</colorScale></cfRule>`);
    }
    const n = [rule.value, rule.value2].map((v) => (v == null || v === "" || typeof v === "boolean" ? NaN : Number(v)));
    const { fill, color } = ruleLook(rule), bg = hex(fill) || (fill ? hex(ruleLook({ kind: rule.kind }).fill) : null);
    const font = `${flagsXml(rule)}${hex(color) ? `<color rgb="${hex(color)}"/>` : ""}`;
    const look = dxf(`<dxf>${font ? `<font>${font}</font>` : ""}${bg ? `<fill><patternFill patternType="solid"><fgColor rgb="${bg}"/><bgColor rgb="${bg}"/></patternFill></fill>` : ""}</dxf>`);
    // (without it a rule leaves what the ones under it do and it doesn't, there as here)
    const stop = rule.stop ? ' stopIfTrue="1"' : "";
    const plain = (op, ...fs) => wrap(`<cfRule type="cellIs" dxfId="${look}" priority="${priority}"${stop} operator="${op}">${fs.map((x) => `<formula>${esc(x)}</formula>`).join("")}</cfRule>`);
    const asked = (test) => wrap(`<cfRule type="expression" dxfId="${look}" priority="${priority}"${stop}><formula>${esc(`AND(ISNUMBER(${at}),${test})`)}</formula></cfRule>`);
    if (rule.kind === "contains") {
      const text = String(rule.value ?? "");
      return wrap(`<cfRule type="containsText" dxfId="${look}" priority="${priority}"${stop} operator="containsText" text="${esc(text)}"><formula>${esc(`NOT(ISERROR(SEARCH(${quoted(text.replace(/[~*?]/g, "~$&"))},${at})))`)}</formula></cfRule>`);
    }
    // compared with a formula (=B3, for its cell at): Excel reads one for the first cell of the range, as here
    if (ruleFormula(rule)) {
      const from = parseAddr(rule.at), x = (k) => moveFormula(String(rule[k]), f.g.r1 - from.r, f.g.c1 - from.c).replace(/^=/, "");
      if (rule.kind === "between") return asked(`${at}>=MIN(${x("value")},${x("value2")}),${at}<=MAX(${x("value")},${x("value2")})`);
      // a formula of one's own (=$G2="No"): Excel's "Use a formula to determine which cells to format"
      if (rule.kind === "formula") return wrap(`<cfRule type="expression" dxfId="${look}" priority="${priority}"${stop}><formula>${esc(x("value"))}</formula></cfRule>`);
      const [op] = { gt: ["greaterThan"], lt: ["lessThan"], eq: ["equal"] }[rule.kind] || [];
      return op ? plain(op, x("value")) : "";
    }
    if (rule.kind === "eq" && Number.isNaN(n[0])) return plain("equal", /^(true|false)$/i.test(String(rule.value)) ? String(rule.value).toUpperCase() : quoted(rule.value ?? ""));
    if (Number.isNaN(n[0]) || (rule.kind === "between" && Number.isNaN(n[1]))) {
      left.push({ what: `The colour rule on “${ref}” ${f.range}`, why: "it compares with something that is no number, so it colours nothing" });
      return "";
    }
    const numbers = allNumbers(f.g, value);
    if (rule.kind === "between") { const [lo, hi] = [Math.min(...n), Math.max(...n)]; return numbers ? plain("between", lo, hi) : asked(`${at}>=${lo},${at}<=${hi}`); }
    const [op, sign] = { gt: ["greaterThan", ">"], lt: ["lessThan", "<"], eq: ["equal", "="] }[rule.kind] || [];
    return !op ? "" : numbers ? plain(op, n[0]) : asked(`${at}${sign}${n[0]}`);
  }).join("");
}
function allNumbers(g, value) {
  if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) > 200000) return false;
  for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) if (typeof value(r, c) !== "number") return false;
  return true;
}

// ---------- reading

// A value a rule compares with, typed in: a number, a word in quotes, TRUE. Null for a cell or a formula.
function typed(f) {
  const t = unesc(f ?? "").trim().replace(/^=/, "");
  if (/^[+-]?(\d+\.?\d*|\.\d+)(E[+-]?\d+)?$/i.test(t)) return Number(t);
  const m = /^"((?:[^"]|"")*)"$/.exec(t);
  return m ? m[1].replace(/""/g, '"') : /^(TRUE|FALSE)$/i.test(t) ? t.toUpperCase() : null;
}
const NUM = "([+-]?[\\d.]+(?:E[+-]?\\d+)?)";

// a point as above, from <cfvo type="percentile" val="50"/> or <x14:cfvo type="num"><xm:f>5</xm:f></x14:cfvo>; null when it is a formula
function pointOf(e) {
  const t = e?.a.type, s = e?.a.val ?? tags(e?.body, "xm:f")[0]?.body, v = Number(s);
  if (t === "min" || t === "autoMin" || t === "max" || t === "autoMax") return t.toLowerCase().slice(-3);
  if (s == null || s === "" || !Number.isFinite(v)) return null;
  return t === "percent" ? `${v}%` : t === "percentile" ? `p${v}` : v;
}
const iconRule = (a, points) => (isIconSet(a.iconSet || "3TrafficLights1") && !yes(a.custom) && points.length === Number((a.iconSet || "3")[0]) && !points.includes(null)
  ? { kind: "scale", show: "icons", icons: a.iconSet || "3TrafficLights1", points, ...(yes(a.reverse) ? { reverse: true } : {}), ...(no(a.showValue) ? { bare: true } : {}) } : null);
const yes = (v) => v === "1" || v === "true", no = (v) => v === "0" || v === "false";
// $K$2:$K$601, to count or rank within
const fixed = (g) => `$${addr(g.r1, g.c1).replace(/\d+$/, "")}$${g.r1 + 1}:$${addr(g.r2, g.c2).replace(/\d+$/, "")}$${g.r2 + 1}`;

// The kinds Excel has a name for and ours say with a formula of their own, for the first cell of the range. null: can't.
function askedAs(a, fs, all, at) {
  // over several ranges at once they count and average in all of them; to rank, only one will do
  const g = all.length === 1 ? fixed(all[0]) : null, many = all.map(fixed), times = many.map((x) => `COUNTIF(${x},${at})`).join("+"), num = (test) => `=AND(ISNUMBER(${at}),${test})`, op = a.operator;
  if (a.type === "cellIs") {
    const v = (i) => (typed(fs[i]) == null ? null : fs[i]) ?? (fs[i] ? `(${unesc(fs[i]).trim().replace(/^=/, "")})` : null), x = v(0) && unesc(v(0)), y = v(1) && unesc(v(1));
    const word = typeof typed(fs[0]) === "string", said = (s) => unesc(s ?? "").replace(/^=/, "");
    if (op === "greaterThanOrEqual" && x) return { value: word ? `=${at}>=${x}` : num(`${at}>=${x}`), name: `${said(fs[0])} or more` };
    if (op === "lessThanOrEqual" && x) return { value: word ? `=${at}<=${x}` : num(`${at}<=${x}`), name: `${said(fs[0])} or less` };
    if (op === "notEqual" && x) return { value: `=${at}<>${x}`, name: `not ${said(fs[0])}` };
    if (op === "between" && x && y) return { value: num(`${at}>=MIN(${x},${y}),${at}<=MAX(${x},${y})`), name: `between ${said(fs[0])} and ${said(fs[1])}` };
    if (op === "notBetween" && x && y) return { value: num(`OR(${at}<MIN(${x},${y}),${at}>MAX(${x},${y}))`), name: `not between ${said(fs[0])} and ${said(fs[1])}` };
    return null;
  }
  if (a.type === "top10" && g) {
    const n = Number(a.rank) || 10, low = yes(a.bottom), part = yes(a.percent), k = part ? `MAX(1,INT(COUNT(${g})*${n}%))` : `MIN(${n},COUNT(${g}))`;
    return { value: num(low ? `${at}<=SMALL(${g},${k})` : `${at}>=LARGE(${g},${k})`), name: `${low ? "lowest" : "highest"} ${n}${part ? "%" : ""}` };
  }
  if (a.type === "aboveAverage" && !Number(a.stdDev)) { const up = !no(a.aboveAverage), eq = yes(a.equalAverage) ? "=" : ""; return { value: num(`${at}${up ? ">" : "<"}${eq}AVERAGE(${many.join(",")})`), name: `${up ? "above" : "below"}${eq ? " or at" : ""} the average` }; }
  if (a.type === "duplicateValues") return { value: `=AND(${at}<>"",${times}>1)`, name: "more than once" };
  if (a.type === "uniqueValues") return { value: `=AND(${at}<>"",${times}=1)`, name: "only once" };
  const own = unesc(fs[0] ?? "").trim().replace(/^=/, ""), text = String(a.text ?? "");
  if (!own) return null;
  const name = { notContainsText: `doesn't contain “${text}”`, beginsWith: `begins with “${text}”`, endsWith: `ends with “${text}”`, containsBlanks: "empty", notContainsBlanks: "not empty", containsErrors: "errors", notContainsErrors: "no errors", timePeriod: { today: "today", yesterday: "yesterday", tomorrow: "tomorrow", last7Days: "the last 7 days", lastWeek: "last week", thisWeek: "this week", nextWeek: "next week", lastMonth: "last month", thisMonth: "this month", nextMonth: "next month" }[a.timePeriod] }[a.type];
  return a.type === "expression" ? { value: `=${own}` } : name ? { value: `=${own}`, name } : null;
}

export function readFormats(xml, dxfs = [], { max = 10000, rgbOf = () => null } = {}) {
  const out = [];
  // the newer sets of icons stand in the extensions, with their cells after them
  for (const block of tags(xml, "x14:conditionalFormatting")) for (const r of tags(block.body, "x14:cfRule")) {
    const set = r.a.type === "iconSet" && tags(r.body, "x14:iconSet")[0], rule = set && iconRule(set.a, tags(set.body, "x14:cfvo").map(pointOf));
    if (rule) for (const range of (tags(block.body, "xm:sqref")[0]?.body || "").trim().split(/\s+/)) if (out.length < max && parseRange(range)) out.push({ range: wholeColumn(range), rule: { ...rule }, n: Number(r.a.priority) || 0 });
  }
  for (const block of tags(xml, "conditionalFormatting")) for (const r of tags(block.body, "cfRule")) {
    const fs = tags(r.body, "formula").map((x) => x.body), vs = fs.map(typed), t = r.a.type;
    let rule = null;
    if (t === "colorScale") {
      const ends = tags(r.body, "cfvo").map((x) => x.a), at = (e) => (e?.type === "num" && Number.isFinite(Number(e.val)) ? Number(e.val) : null);
      const min = at(ends[0]), max2 = at(ends.at(-1)), colors = tags(r.body, "color").map((c, i, l) => rgbOf(`<color ${Object.entries(c.a).map(([k, v]) => `${k}="${v}"`).join(" ")}/>`));
      rule = { kind: "scale", ...(min != null ? { min } : {}), ...(max2 != null ? { max: max2 } : {}) };
      // its own colours, unless they are ours; older pages, which have only ours, go by min and max
      if (colors.every(Boolean) && colors.length === ends.length && (colors.length === 2 || colors.length === 3) && !(colors.length === 2 && colors.every((c, i) => hex(c) === SCALE[i]))) {
        rule.colors = colors;
        const points = tags(r.body, "cfvo").map((e, i, l) => pointOf(e) ?? (i === 0 ? "min" : i === l.length - 1 ? "max" : "50%"));
        if (points.length === 3 || points.some((p) => typeof p === "string" && !/^(min|max)$/.test(p))) rule.points = points;
      }
    } else if (t === "dataBar") {
      const bar = tags(r.body, "dataBar")[0], points = tags(bar?.body, "cfvo").map(pointOf), color = rgbOf(/<color\b[^>]*>/.exec(bar?.body || "")?.[0] || "");
      if (bar) rule = { kind: "scale", show: "bars", ...(color ? { color } : {}), ...(points.length === 2 && !points.includes(null) && (points[0] !== "min" || points[1] !== "max") ? { points } : {}), ...(no(bar.a.showValue) ? { bare: true } : {}) };
    } else if (t === "iconSet") {
      const set = tags(r.body, "iconSet")[0];
      if (set) rule = iconRule(set.a, tags(set.body, "cfvo").map(pointOf));
    } else if (t === "cellIs") {
      const kind = { greaterThan: "gt", lessThan: "lt", equal: "eq", between: "between" }[r.a.operator];
      const ok = kind === "eq" ? vs[0] != null : kind === "between" ? typeof vs[0] === "number" && typeof vs[1] === "number" : typeof vs[0] === "number";
      // with a cell or a formula (B3, for the first cell of the range): each cell compares with its own
      const first = parseRange(String(block.a.sqref || "").split(/\s+/)[0] || ""), said = (i) => `=${unesc(fs[i] ?? "").trim().replace(/^=/, "")}`;
      if (kind && ok) rule = { kind, value: vs[0], ...(kind === "between" ? { value2: vs[1] } : {}) };
      else if (kind && kind !== "between" && first && fs[0] && vs[0] == null) rule = { kind, value: said(0), at: addr(first.r1, first.c1) };
    } else if (t === "containsText") {
      const text = r.a.text ?? /SEARCH\("((?:[^"]|"")*)"/i.exec(unesc(fs[0] ?? ""))?.[1]?.replace(/""/g, '"').replace(/~([~*?])/g, "$1");
      if (text) rule = { kind: "contains", value: text };
    } else if (t === "expression") {
      const f = unesc(fs[0] ?? "").replace(/\s+/g, ""), one = new RegExp(`^AND\\(ISNUMBER\\((\\$?[A-Z]+\\$?\\d+)\\),\\1([<>=])${NUM}\\)$`, "i").exec(f);
      const two = new RegExp(`^AND\\(ISNUMBER\\((\\$?[A-Z]+\\$?\\d+)\\),\\1>=${NUM},\\1<=${NUM}\\)$`, "i").exec(f);
      if (one) rule = { kind: { ">": "gt", "<": "lt", "=": "eq" }[one[2]], value: Number(one[3]) };
      else if (two) rule = { kind: "between", value: Number(two[2]), value2: Number(two[3]) };
    }
    if (!rule && t !== "colorScale" && t !== "dataBar" && t !== "iconSet") {
      // any other: said by a formula, written for the first cell of the range, as here
      const all = String(block.a.sqref || "").split(/\s+/).map(parseRange).filter(Boolean), first = all[0], said = first && askedAs(r.a, fs, all, addr(first.r1, first.c1));
      if (said) rule = { kind: "formula", ...said, at: addr(first.r1, first.c1) };
    }
    if (!rule) continue;
    if (rule.kind !== "scale") {
      const look = dxfs[Number(r.a.dxfId)] || {}, flags = RULE_FLAGS.filter((k) => look[k]);
      if (look.color) rule.color = look.color;
      for (const k of flags) rule[k] = true;
      if (look.fill || !(look.color || flags.length)) rule.fill = look.fill || "none";
      if (yes(r.a.stopIfTrue)) rule.stop = true;
    }
    for (const range of String(block.a.sqref || "").split(/\s+/)) {
      if (out.length >= max) return done(out);
      if (parseRange(range)) out.push({ range: wholeColumn(range), rule: { ...rule }, n: Number(r.a.priority) || 0 });
    }
  }
  return done(out);
}
const done = (list) => list.map((f, i) => ({ f, i })).sort((a, b) => b.f.n - a.f.n || b.i - a.i).map(({ f: { range, rule } }, i) => ({ id: `f${i + 1}x`, range, rule }));
const wholeColumn = (t) => { const g = parseRange(t); return g.r1 === 0 && g.r2 === MAX_ROWS - 1 ? t.replace(/\d+|\$/g, "") : g.c1 === 0 && g.c2 === MAX_COLS - 1 ? t.replace(/[A-Z]+|\$/gi, "") : t.replace(/\$/g, ""); };

// Every validation: as Excel has them since 2007, and those that read another sheet, which Excel 2010 and up keep in its
// extensions: {a: attributes, ranges, f1, f2}.
function validations(xml) {
  const out = tags(tags(xml, "dataValidations")[0]?.body, "dataValidation").map((v) => ({ a: v.a, at: v.a.sqref, f1: tags(v.body, "formula1")[0]?.body, f2: tags(v.body, "formula2")[0]?.body }));
  for (const v of tags(xml, "x14:dataValidation")) { const f = (k) => tags(tags(v.body, `x14:${k}`)[0]?.body, "xm:f")[0]?.body; out.push({ a: v.a, at: tags(v.body, "xm:sqref")[0]?.body, f1: f("formula1"), f2: f("formula2") }); }
  return out.map((v) => ({ ...v, ranges: String(v.at || "").trim().split(/\s+/).map(parseRange).filter(Boolean) })).filter((v) => v.ranges.length);
}

const HOLDS_IN = Object.fromEntries(Object.entries(HOLDS_XL).map(([k, v]) => [v, k])), OPS_IN = Object.fromEntries(Object.entries(OPS_XL).map(([k, v]) => [v, k]));
// A validation as our check, for the first cell of its ranges; null for one that can't be read.
function checkOf({ a, ranges, f1, f2 }) {
  const holds = HOLDS_IN[a.type], op = OPS_IN[a.operator || "between"], two = holds !== "formula" && /between$/.test(op || "");
  const fs = [f1, f2].map((f) => (f == null ? "" : unesc(f).trim().replace(/^=/, "")));
  if (!holds || !op || !fs[0] || (two && !fs[1])) return null;
  const rule = { kind: "check", holds }, at = addr(ranges[0].r1, ranges[0].c1);
  // (how a check for any number or any day is written here)
  if (!(fs[0] === "-1000000000000000" && fs[1] === "1000000000000000") && !((holds === "date" || holds === "time") && op === ">=" && fs[0] === "0")) {
    if (holds !== "formula") rule.op = op;
    for (const [k, f] of [["value", fs[0]], ...(two ? [["value2", fs[1]]] : [])]) {
      if (holds !== "formula" && /^[+-]?(\d+\.?\d*|\.\d+)(E[+-]?\d+)?$/i.test(f)) rule[k] = Number(f);
      else { rule[k] = `=${f}`; rule.at = at; }
    }
  }
  return withSaid(rule, a);
}
// what it says and whether it refuses, onto a check or a list
function withSaid(rule, a) {
  const text = (k) => String(a[k] || "").replace(/_x000a_/gi, "\n").trim().slice(0, 255);
  if (yes(a.showErrorMessage)) { if ((a.errorStyle || "stop") === "stop") rule.refuse = true; else if (rule.kind === "list") rule.warn = true; }
  if (text("error")) rule.words = text("error");
  if (text("errorTitle")) rule.title = text("errorTitle");
  const ask = yes(a.showInputMessage) ? [text("promptTitle"), text("prompt")].filter(Boolean).join(": ").slice(0, 255) : "";
  return ask ? { ...rule, ask } : rule;
}
export function readChecks(xml, max = 5000) {
  const out = [];
  for (const v of validations(xml)) {
    const rule = v.a.type === "list" ? null : checkOf(v), first = v.ranges[0];
    if (rule) for (const g of v.ranges) {
      if (out.length >= max) return out;
      const own = { ...rule };
      if (rule.at) { own.at = addr(g.r1, g.c1); for (const k of ["value", "value2"]) if (typeof rule[k] === "string") own[k] = moveFormula(rule[k], g.r1 - first.r1, g.c1 - first.c1); }
      out.push({ id: `k${out.length + 1}x`, range: wholeColumn(corners(g)), rule: own });
    }
  }
  return out;
}
// What a list keeps beside its options (viewer/sheet-check.js), a rule for each of its ranges; none when there is nothing.
// value: the cells or the formula its options come from, for its first cell; null when they are written in it (labels).
export function listRules({ a, ranges, labels }, value) {
  const first = ranges[0], rule = withSaid({ kind: "list", ...(value ? { value: `=${value}` } : { options: labels }) }, a);
  if (!value && Object.keys(rule).length === 2) return [];
  return ranges.map((g) => ({ range: wholeColumn(corners(g)), rule: value ? { ...rule, value: moveFormula(rule.value, g.r1 - first.r1, g.c1 - first.c1), at: addr(g.r1, g.c1) } : { ...rule } }));
}
// Where the ones are that didn't come in: "B2:B9".
export const checksMissed = (xml) => validations(xml).filter((v) => !["list", "none", undefined].includes(v.a.type) && !checkOf(v)).map((v) => String(v.at).trim());

export function readLists(xml, max = 10000) {
  const out = [];
  for (const v of validations(xml)) {
    if (v.a.type !== "list" || out.length >= max) continue;
    const f = unesc(v.f1 ?? "").trim().replace(/^=/, ""), lit = /^"((?:[^"]|"")*)"$/.exec(f);
    const { ranges, a } = v;
    if (!f) continue;
    out.push(lit ? { a, ranges, labels: lit[1].replace(/""/g, '"').split(",").map((x) => x.trim()).filter(Boolean) } : { a, ranges, ref: f });
  }
  return out;
}
