// OpenRender sheets: what a cell may hold (Excel's Data validation other than a list, which is a dropdown). No DOM, no Node.
//
// A check is kept among the sheet's rules (cf), as {id, range, rule: {kind: "check", holds, op?, value?, value2?, at?, refuse?,
// words?, title?, ask?}}: so it moves with rows and columns, is copied, undone and exported as they are, and a page or a server
// from before checks keeps it and draws nothing for it.
//   holds   "whole", "number", "date", "time", "length" (how many letters) or "formula" (value, written for the cell at)
//   op      between, not between, =, <>, >, <, >=, <=
//   value   a number (a day is one too), or a formula written for the cell at ("=$B$1")
//   refuse  what doesn't fit doesn't go in when it is typed; without it the cell is marked
//   words, title   what to say then, as whoever made it wrote it; ask: what the cell asks for, before anything is typed
//
//   isCheck(rule), checksIn(S)            the ones a sheet has, [{id, g, rule}]
//   checkAt(S, r, c)                      the last one over a cell, or null
//   fits(rule, v, r, c, evalAt)           whether a value may stand there; an empty cell and an error always may
//   checkWords(rule, show)                "a whole number from 1 to 100"; show(value) writes a value, a day as a day
//   cleanCheck(rule, {number, at, fail})  one as an agent or the page gives it, ready to be kept
import { parseRange, moveFormula, parseAddr } from "./sheet-formula.js";

export const HOLDS = ["whole", "number", "date", "time", "length", "formula"];
export const CHECK_OPS = ["between", "not between", "=", "<>", ">", "<", ">=", "<="];
const TWO = /between$/;
export const isCheck = (rule) => rule?.kind === "check";
export const checksIn = (S) => (S?.cf || []).filter((f) => isCheck(f.rule)).map((f) => ({ id: f.id, range: f.range, g: parseRange(f.range || ""), rule: f.rule })).filter((f) => f.g);
export function checkAt(S, r, c) {
  const list = S?.cf;
  for (let i = (list?.length || 0) - 1; i >= 0; i--) {
    if (!isCheck(list[i].rule)) continue;
    const g = parseRange(list[i].range || "");
    if (g && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) return { id: list[i].id, range: list[i].range, g, rule: list[i].rule };
  }
  return null;
}

const isFormula = (x) => typeof x === "string" && x.startsWith("=");
// a bound for cell r, c: the number, or what its formula gives there; null when it gives none (nothing to go by)
function bound(rule, k, r, c, evalAt) {
  const x = rule[k], a = isFormula(x) && parseAddr(rule.at || "");
  const v = a ? evalAt(moveFormula(x, r - a.r, c - a.c), r, c) : x;
  return typeof v === "number" ? v : v === null || v === undefined || v === "" ? (a ? 0 : null) : typeof v === "boolean" ? Number(v) : null;
}
// Two numbers Excel shows as one are one: 0.1+0.2 is 0.3.
const same = (a, b) => a === b || Math.abs(a - b) <= 1e-14 * Math.max(Math.abs(a), Math.abs(b));
export function fits(rule, v, r, c, evalAt) {
  if (v === null || v === undefined || v === "" || (typeof v === "object" && v.error)) return true;
  if (rule.holds === "formula") {
    const a = parseAddr(rule.at || "");
    if (!a || !isFormula(rule.value)) return true;
    const x = evalAt(moveFormula(rule.value, r - a.r, c - a.c), r, c);
    return x === false || x === 0 ? false : true;
  }
  const n = rule.holds === "length" ? [...String(typeof v === "boolean" ? String(v).toUpperCase() : v)].length : v;
  if (typeof n !== "number") return false;
  if (rule.holds === "whole" && !Number.isInteger(n)) return false;
  if (!rule.op) return true;
  const x = bound(rule, "value", r, c, evalAt), y = TWO.test(rule.op) ? bound(rule, "value2", r, c, evalAt) : 0;
  if (x === null || y === null) return true;
  const lo = Math.min(x, y), hi = Math.max(x, y), more = n > x && !same(n, x), less = n < x && !same(n, x);
  switch (rule.op) {
    case "between": return (n >= lo || same(n, lo)) && (n <= hi || same(n, hi));
    case "not between": return (n < lo && !same(n, lo)) || (n > hi && !same(n, hi));
    case "=": return same(n, x);
    case "<>": return !same(n, x);
    case ">": return more;
    case "<": return less;
    case ">=": return !less;
    case "<=": return !more;
    default: return true;
  }
}

const NOUN = { whole: "a whole number", number: "a number", date: "a date", time: "a time", length: "text" };
export function checkWords(rule, show = String) {
  const v = (k) => { const x = rule[k]; return isFormula(x) ? x.slice(1) : show(x, rule); }, day = rule.holds === "date" || rule.holds === "time";
  if (rule.holds === "formula") return `what makes ${v("value")} true`;
  const noun = NOUN[rule.holds] || "a number";
  if (!rule.op) return noun;
  const how = {
    between: () => `from ${v("value")} to ${v("value2")}`, "not between": () => `not from ${v("value")} to ${v("value2")}`, "=": () => (rule.holds === "length" ? `${v("value")}` : `equal to ${v("value")}`), "<>": () => `other than ${v("value")}`,
    ">": () => `${day ? "after" : "over"} ${v("value")}`, "<": () => `${day ? "before" : "under"} ${v("value")}`, ">=": () => (day ? `from ${v("value")} on` : `of ${v("value")} or more`), "<=": () => (day ? `up to ${v("value")}` : `of ${v("value")} or less`),
  }[rule.op]?.() || "";
  if (rule.holds !== "length") return `${noun} ${how}`;
  return `text of ${{ between: `${v("value")} to ${v("value2")}`, "not between": `fewer than ${v("value")} or more than ${v("value2")}`, "=": v("value"), "<>": `any length but ${v("value")}`, ">": `more than ${v("value")}`, "<": `fewer than ${v("value")}`, ">=": `${v("value")} or more`, "<=": `at most ${v("value")}` }[rule.op]} letters`;
}

// {holds, op, value, value2...} as given: a number typed as people type it (number(text) reads "10%", "1 Mar 2026"), a formula
// written for the cell at. fail(words) when it can't be a check.
export function cleanCheck(rule, { number, formula, at, fail }) {
  const out = { kind: "check", holds: rule.holds ?? (rule.op ? "number" : null) };
  if (!HOLDS.includes(out.holds)) fail(`a check says what a cell holds: {kind: "check", holds: ${HOLDS.join(" | ")}, op: "between", value: 1, value2: 100}`);
  const read = (k) => {
    const x = rule[k];
    if (isFormula(x)) { out[k] = formula(x); out.at = at; return; }
    const n = typeof x === "string" ? number(x) : x;
    if (typeof n !== "number" || !Number.isFinite(n)) fail(`the check's ${k} is a number, a date or a formula, not ${JSON.stringify(x)}`);
    out[k] = n;
  };
  if (out.holds === "formula") {
    if (!isFormula(rule.value)) fail(`a formula check needs value, a formula written for ${at} that is true for what may stand there`);
    read("value");
  } else if (rule.op != null || rule.value != null) {
    out.op = rule.op ?? (rule.value2 != null ? "between" : "=");
    if (!CHECK_OPS.includes(out.op)) fail(`a check's op is one of ${CHECK_OPS.join(", ")}`);
    if (rule.value == null || (TWO.test(out.op) && rule.value2 == null)) fail(`${out.op} needs value${TWO.test(out.op) ? " and value2" : ""}`);
    read("value");
    if (TWO.test(out.op)) read("value2");
  }
  if (rule.refuse) out.refuse = true;
  for (const k of ["words", "title", "ask"]) if (typeof rule[k] === "string" && rule[k].trim()) out[k] = rule[k].trim().slice(0, 255);
  return out;
}
