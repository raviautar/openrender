// OpenRender: a sheet's dropdown cells and conditional formats in an Excel file, as Excel's own data validation and
// conditional formatting, written and read by our own code.
//
//   writeRules({S, cells, ref, value, dxf, listAt, left}) -> {cf, dv}   their XML, in the order a sheet takes them (after
//                                        mergeCells); ref: the sheet's name in words; value(r, c); dxf(xml) -> its number
//                                        in styles.xml; listAt(labels) -> where a list too long for the rule itself is
//   tooLong(labels) -> true when a list can't be in the rule itself: over 255 characters, or a comma or a quote in an option
//   readFormats(xml, dxfs, max) -> [{id, range, rule}]   the conditional formats that ours can say, in our order
//   readLists(xml, max) -> [{ranges: [g], labels: [text]} | {ranges, ref: "Lists!$A$1:$A$9" or a name}]
//
// Ours look at numbers only: an empty cell or a word is never over or under 5. Excel's plain rule counts an empty cell as 0
// and a word as more than any number, so a range that has either gets a rule that asks for a number first.

import { addr, parseAddr, parseRange, blocksOf, moveFormula, MAX_ROWS, MAX_COLS } from "../viewer/sheet-formula.js";
import { ruleLook, ruleFormula } from "../viewer/sheet-ops.js";

const esc = (s) => String(s).toWellFormed().replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
const unesc = (s) => String(s).replace(/&(lt|gt|quot|apos|amp|#x[0-9a-f]+|#\d+);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k === "lt") return "<"; if (k === "gt") return ">"; if (k === "quot") return '"'; if (k === "apos") return "'"; if (k === "amp") return "&";
  return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
});
const attrs = (s) => { const o = {}; for (const m of String(s).matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1]] = unesc(m[2] ?? m[3]); return o; };
const tags = (xml, tag) => [...String(xml ?? "").matchAll(new RegExp(`<${tag}\\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, "g"))].map((m) => ({ a: attrs(m[1]), body: m[2] ?? "" }));

const hex = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(c || "").trim()) || /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(String(c || "").trim()); return m ? "FF" + (m.length === 4 ? m[1] + m[1] + m[2] + m[2] + m[3] + m[3] : m[1]).toUpperCase() : null; };
const corners = (g) => `${addr(g.r1, g.c1)}${g.r1 === g.r2 && g.c1 === g.c2 ? "" : `:${addr(g.r2, g.c2)}`}`;
const quoted = (s) => `"${String(s).replace(/"/g, '""')}"`;
// A colour scale's two ends, as the page draws them (viewer/sheet-grid.js).
const SCALE = ["FFE9EFFF", "FF85A3FF"];

// ---------- writing

export const tooLong = (labels) => labels.some((l) => /[",]/.test(l) || l !== l.trim()) || labels.join(",").length > 255;

export function writeRules({ S, cells = S.cells, ref, value, dxf, listAt, left = [] }) {
  return { cf: formatsXml(S, ref, value, dxf, left), dv: listsXml(cells, listAt) };
}

function listsXml(cells, listAt) {
  const lists = new Map();
  for (const [a, cell] of Object.entries(cells)) {
    const labels = cell.type === "dropdown" ? labelsOf(cell) : [];
    if (!labels.length) continue;
    const k = JSON.stringify(labels);
    if (!lists.has(k)) lists.set(k, { labels, at: [] });
    lists.get(k).at.push(a);
  }
  const all = [...lists.values()].slice(0, 65000).map(({ labels, at }) => {
    const from = tooLong(labels) ? listAt(labels) : quoted(labels.join(","));
    // (No error message asked for: like ours, the cell offers the list and takes other words too.)
    return `<dataValidation type="list" allowBlank="1" sqref="${blocksOf(at).map((t) => corners(parseRange(t))).join(" ")}"><formula1>${esc(from)}</formula1></dataValidation>`;
  });
  return all.length ? `<dataValidations count="${all.length}">${all.join("")}</dataValidations>` : "";
}
export const labelsOf = (cell) => (cell.options || []).map((o) => String(o?.label ?? o ?? "").replace(/\s+/g, " ")).filter((l) => l.trim());

function formatsXml(S, ref, value, dxf, left) {
  const list = (S.cf || []).map((f) => ({ ...f, g: parseRange(f.range) })).filter((f) => f.g && f.rule);
  return list.map((f, i) => {
    // ours: the last one that holds is the one that shows; Excel's: the one with the lowest number
    const priority = list.length - i, rule = f.rule, at = addr(f.g.r1, f.g.c1);
    const wrap = (xml) => `<conditionalFormatting sqref="${corners(f.g)}">${xml}</conditionalFormatting>`;
    if (rule.kind === "scale") {
      const end = (kind, v) => (Number.isFinite(Number(v ?? NaN)) && v !== "" ? `<cfvo type="num" val="${Number(v)}"/>` : `<cfvo type="${kind}"/>`);
      return wrap(`<cfRule type="colorScale" priority="${priority}"><colorScale>${end("min", rule.min)}${end("max", rule.max)}${SCALE.map((c) => `<color rgb="${c}"/>`).join("")}</colorScale></cfRule>`);
    }
    const n = [rule.value, rule.value2].map((v) => (v == null || v === "" || typeof v === "boolean" ? NaN : Number(v)));
    const { fill, color } = ruleLook(rule), bg = hex(fill) || (fill ? hex(ruleLook({ kind: rule.kind }).fill) : null);
    const look = dxf(`<dxf>${hex(color) ? `<font><color rgb="${hex(color)}"/></font>` : ""}${bg ? `<fill><patternFill patternType="solid"><fgColor rgb="${bg}"/><bgColor rgb="${bg}"/></patternFill></fill>` : ""}</dxf>`);
    // (one that only colours the text leaves the fill of the rules under it)
    const stop = list.length > 1 && fill ? ' stopIfTrue="1"' : "";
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

export function readFormats(xml, dxfs = [], max = 10000) {
  const out = [];
  for (const block of tags(xml, "conditionalFormatting")) for (const r of tags(block.body, "cfRule")) {
    const fs = tags(r.body, "formula").map((x) => x.body), vs = fs.map(typed), t = r.a.type;
    let rule = null;
    if (t === "colorScale") {
      const ends = tags(r.body, "cfvo").map((x) => x.a), at = (e) => (e?.type === "num" && Number.isFinite(Number(e.val)) ? Number(e.val) : null);
      const min = at(ends[0]), max2 = at(ends.at(-1));
      rule = { kind: "scale", ...(min != null ? { min } : {}), ...(max2 != null ? { max: max2 } : {}) };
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
      const first = parseRange(String(block.a.sqref || "").split(/\s+/)[0] || ""), own = unesc(fs[0] ?? "").trim().replace(/^=/, "");
      if (one) rule = { kind: { ">": "gt", "<": "lt", "=": "eq" }[one[2]], value: Number(one[3]) };
      else if (two) rule = { kind: "between", value: Number(two[2]), value2: Number(two[3]) };
      // any other: a formula of one's own, written for the first cell of the range, as here
      else if (first && own) rule = { kind: "formula", value: `=${own}`, at: addr(first.r1, first.c1) };
    }
    if (!rule) continue;
    if (rule.kind !== "scale") { const look = dxfs[Number(r.a.dxfId)] || {}; if (look.color) rule.color = look.color; if (look.fill || !look.color) rule.fill = look.fill || "none"; }
    for (const range of String(block.a.sqref || "").split(/\s+/)) {
      if (out.length >= max) return done(out);
      if (parseRange(range)) out.push({ range: wholeColumn(range), rule: { ...rule }, n: Number(r.a.priority) || 0 });
    }
  }
  return done(out);
}
const done = (list) => list.map((f, i) => ({ f, i })).sort((a, b) => b.f.n - a.f.n || b.i - a.i).map(({ f: { range, rule } }, i) => ({ id: `f${i + 1}x`, range, rule }));
const wholeColumn = (t) => { const g = parseRange(t); return g.r1 === 0 && g.r2 === MAX_ROWS - 1 ? t.replace(/\d+|\$/g, "") : g.c1 === 0 && g.c2 === MAX_COLS - 1 ? t.replace(/[A-Z]+|\$/gi, "") : t.replace(/\$/g, ""); };

export function readLists(xml, max = 10000) {
  const out = [];
  for (const v of tags(tags(xml, "dataValidations")[0]?.body, "dataValidation")) {
    if (v.a.type !== "list" || out.length >= max) continue;
    const f = unesc(tags(v.body, "formula1")[0]?.body ?? "").trim().replace(/^=/, ""), lit = /^"((?:[^"]|"")*)"$/.exec(f);
    const ranges = String(v.a.sqref || "").split(/\s+/).map(parseRange).filter(Boolean);
    if (!ranges.length || !f) continue;
    out.push(lit ? { ranges, labels: lit[1].replace(/""/g, '"').split(",").map((x) => x.trim()).filter(Boolean) } : { ranges, ref: f });
  }
  return out;
}
