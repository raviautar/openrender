// OpenRender: formulas as an Excel file holds them, and back. Excel refuses a file over one formula it can't read, so
// what isn't Excel's goes out another way; what Excel writes that ours has no words for is put in ours.
//
//   fileFormula(f, {sheets, names}) -> the text of <f>, or null when Excel would not take the formula
//                                      (sheets: Map(lower name -> the name in the file, as a formula writes it);
//                                      names: Map(lower name -> the named range's name in the file))
//   spillsIn(ast, isArray) -> true when the formula works on arrays, so Excel must be told it does
//   openFormula(text, book, at) -> "=..." or null when only the last value is of use (a link to another file, say)
//                                      (book: {sheets: [their names], names: Map("name" or "sheet!name", lower -> text), kept: Map(lower name -> its
//                                      range, of the names the workbook keeps), tables: Map(lower name -> {sheet, g,
//                                      header, totals, cols}), spills: Map("sheet!A1", sheet lower -> "A1:A9")};
//                                      at: {sheet, r, c, array}: the cell)

import { tokenize, parse, parseAddr, parseRange, addr, refRange, refTokenText, colName, sheetRef, MAX_ROWS, MAX_COLS } from "../viewer/sheet-formula.js";
import { FUNCS, argRange } from "../viewer/sheet-funcs.js";

const set = (s) => new Set(s.trim().split(/\s+/));

// Functions newer than Excel 2007 carry a prefix in the file.
const XLWS = set("SORT FILTER PY");
const XLFN = set(`ACOT ACOTH AGGREGATE ARABIC ARRAYTOTEXT BASE BETA.DIST BETA.INV BINOM.DIST BINOM.DIST.RANGE BINOM.INV BITAND
  BITLSHIFT BITOR BITRSHIFT BITXOR BYCOL BYROW CEILING.MATH CEILING.PRECISE CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT
  CHISQ.TEST CHOOSECOLS CHOOSEROWS COMBINA CONCAT CONFIDENCE.NORM CONFIDENCE.T COT COTH COVARIANCE.P COVARIANCE.S CSC CSCH
  DAYS DECIMAL DROP ECMA.CEILING ENCODEURL ERF.PRECISE ERFC.PRECISE EXPAND EXPON.DIST F.DIST F.DIST.RT F.INV F.INV.RT F.TEST
  FIELDVALUE FILTERXML FLOOR.MATH FLOOR.PRECISE FORECAST.ETS FORECAST.ETS.CONFINT FORECAST.ETS.SEASONALITY FORECAST.ETS.STAT
  FORECAST.LINEAR FORMULATEXT GAMMA GAMMA.DIST GAMMA.INV GAMMALN.PRECISE GAUSS GROUPBY HSTACK HYPGEOM.DIST IFNA IFS IMAGE
  IMCOSH IMCOT IMCSC IMCSCH IMSEC IMSECH IMSINH IMTAN ISFORMULA ISOMITTED ISOWEEKNUM LAMBDA LET LOGNORM.DIST LOGNORM.INV
  MAKEARRAY MAP MAXIFS MINIFS MODE.MULT MODE.SNGL MUNIT NEGBINOM.DIST NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV NUMBERVALUE
  PDURATION PERCENTILE.EXC PERCENTILE.INC PERCENTOF PERCENTRANK.EXC PERCENTRANK.INC PERMUTATIONA PHI PIVOTBY POISSON.DIST
  QUARTILE.EXC QUARTILE.INC RANDARRAY RANK.AVG RANK.EQ REDUCE REGEXEXTRACT REGEXREPLACE REGEXTEST RRI SCAN SEC SECH SEQUENCE
  SHEET SHEETS SKEW.P SORTBY STDEV.P STDEV.S SWITCH T.DIST T.DIST.2T T.DIST.RT T.INV T.INV.2T T.TEST TAKE TEXTAFTER TEXTBEFORE
  TEXTJOIN TEXTSPLIT TOCOL TOROW TRIMRANGE UNICHAR UNICODE UNIQUE VALUETOTEXT VAR.P VAR.S VSTACK WEBSERVICE WEIBULL.DIST
  WRAPCOLS WRAPROWS XLOOKUP XMATCH XOR Z.TEST`);
// Functions of ours, or of other spreadsheets, that Excel has not: a cell that uses one goes out as its value.
export const NOT_EXCEL = set(`PIVOT QUERY ARRAYFORMULA SPARKLINE COUNTUNIQUE COUNTUNIQUEIFS SPLIT JOIN FLATTEN REGEXMATCH IMPORTRANGE
  IMPORTDATA IMPORTHTML IMPORTXML IMPORTFEED GOOGLEFINANCE GOOGLETRANSLATE AVERAGE.WEIGHTED SORTN ARRAY_CONSTRAIN ISDATE ISURL
  ISEMAIL ISBETWEEN TO_DATE TO_DOLLARS TO_PERCENT TO_PURE_NUMBER TO_TEXT EPOCHTODATE MINUS ADD MULTIPLY DIVIDE EQ NE GT GTE LT
  LTE POW UMINUS UPLUS UNARY_PERCENT CELLIMAGE AI GEMINI MARGINOFERROR`);
// Arguments Excel insists on and ours leaves out.
const MUST = { ROUND: "0", ROUNDUP: "0", ROUNDDOWN: "0", CEILING: "1", FLOOR: "1" };
const EXCEL_MAX = { INDEX: 4 };
// The most Excel takes, where ours takes more.
const EXCEL_MOST = { FILTER: 3, SORT: 4, COUNTBLANK: 1 };
const FILE_ERRORS = new Set(["#DIV/0!", "#REF!", "#NAME?", "#VALUE!", "#N/A", "#NUM!", "#NULL!"]);
// An error as a file may hold it: ours that Excel has no code for is #VALUE!.
export const fileError = (code) => (FILE_ERRORS.has(code) ? code : "#VALUE!");

// How many arguments a function takes in Excel, as far as we know it.
function argCount(name) {
  const f = Object.hasOwn(FUNCS, name) ? FUNCS[name] : null;
  if (!f) return [0, Infinity];
  const [min, max] = argRange(f);
  return [min, EXCEL_MOST[name] ?? Math.max(max, EXCEL_MAX[name] || 0)];
}

// Excel takes 255 characters of text in one piece of a formula.
function textPiece(text, value) {
  if (value.length <= 255) return text;
  const out = [];
  for (let i = 0; i < value.length; i += 255) out.push(`"${value.slice(i, i + 255).replace(/"/g, '""')}"`);
  return `(${out.join("&")})`;
}

// Where the call that ends at out[k] starts, its name included.
function opens(out, k) { let n = 0; for (; k > 0; k--) { if (out[k] === ")") n++; else if (out[k] === "(" && !--n) break; } return /[\w.]$/.test(out[k - 1] || "") ? k - 1 : k; }
// The end of the reference or call that starts at toks[i].
function operand(toks, i) {
  if (toks[i]?.type === "fn") i++;
  if (toks[i]?.type === "lp") { let n = 0; for (; i < toks.length; i++) { if (toks[i].type === "lp") n++; else if (toks[i].type === "rp" && !--n) break; } }
  return i + 1;
}
// What Excel says another way, in its words: {A2:A3;A4:A5} is VSTACK, more conditions of a FILTER are their product,
// SORT with TRUE and FALSE or with more columns is SORT with 1 and -1 or SORTBY, and IFERROR(x) says what it gives.
// The formula with each of its calls put another way, the inner ones first: call(NAME, [its arguments' text], its text) and
// array([[text, ...], ...], its text) give what stands there instead.
export function rewriteCalls(f, call, array = (rows, text) => text) {
  const toks = tokenize(f);
  let i = 0;
  const till = () => { let s = ""; while (i < toks.length && !["comma", "semi", "rp", "rb"].includes(toks[i].type)) s += piece(); return s; };
  const list = (close) => { const rows = [[till()]]; for (;;) { const t = toks[i++]; if (!t || t.type === close) return rows; if (t.type === "semi") rows.push([till()]); else rows.at(-1).push(till()); } };
  const piece = () => {
    const t = toks[i++];
    if (t.type === "lp") return `(${list("rp")[0].join(",")})`;
    if (t.type === "lb") { const rows = list("rb"); return array(rows, `{${rows.map((r) => r.join(",")).join(";")}}`); }
    if (t.type !== "fn") return t.text;
    while (toks[i]?.type === "ws") i++;
    if (toks[i]?.type !== "lp") return t.text;
    i++;
    const args = list("rp")[0];
    return call(t.name, args, `${t.text}(${args.join(",")})`);
  };
  let out = "=";
  while (i < toks.length) out += toks[i].type === "comma" ? toks[i++].text : piece();
  return out;
}
const OTHER_WAY = /\{|\b(?:FILTER|SORT|IFERROR|IFNA|COUNTBLANK)\s*\(/i;
function excelWords(f, ast) {
  const given = new Map();
  const walk = (n) => { if (n?.t === "fn" && n.name === "LET") for (let i = 0; i + 2 < n.args.length; i += 2) if (n.args[i].t === "name") given.set(n.args[i].name.toLowerCase(), n.args[i + 1]); for (const k of ["a", "b", "f"]) if (n?.[k]) walk(n[k]); for (const x of [...(n?.args || []), ...(n?.list || [])]) walk(x); };
  walk(ast);
  const read = (s) => { try { const n = parse("=" + s); return n.t === "name" ? given.get(n.name.toLowerCase()) || n : n; } catch { return null; } };
  const cells = (n) => n?.t === "range" && (n.r1 !== n.r2 || n.c1 !== n.c2);
  const tests = (n) => cells(n) || (n?.t === "bin" && !["&", "/", "-", "^"].includes(n.op) || n?.t === "fn" && !ARRAYS.has(n.name)) && spillsIn(n);
  const isFlag = (n) => n?.t === "bool" || (n?.t === "bin" && /[<>=]/.test(n.op)) || (n?.t === "fn" && /^(TRUE|FALSE|AND|OR|NOT)$/.test(n.name));
  const whole = (n) => (n?.t === "num" ? n.v : n?.t === "neg" && n.a.t === "num" ? -n.a.v : null);
  const way = (s) => { const n = read(s), k = whole(n); return !s.trim() ? "1" : k != null ? (k > 0 ? "1" : "-1") : n?.t === "bool" ? (n.v ? "1" : "-1") : isFlag(n) ? `IF(${s},1,-1)` : s; };
  return rewriteCalls(f, (name, args, text) => {
    const n = args.length;
    if ((name === "IFERROR" || name === "IFNA") && n === 1 && args[0].trim()) return `${name}(${args[0]},"")`;
    if (name === "COUNTBLANK" && n > 1) return `(${args.map((a) => `COUNTBLANK(${a})`).join("+")})`;
    if (name === "FILTER" && n > 2) {
      const more = args.slice(2), none = tests(read(more.at(-1))) ? "" : `,${more.pop()}`;
      if (more.length) return `FILTER(${args[0]},${[args[1], ...more].map((a) => `(${a.trim()})`).join("*")}${none})`;
    }
    if (name === "SORT" && n > 1) {
      const by = read(args[1]), beside = cells(by) && by.c1 === by.c2, flag = isFlag(read(args[2] ?? "")), google = n > 4 || (flag && !isFlag(read(args[3] ?? "")));
      if (google && n < 4 && !beside) return `SORT(${args[0]},${args[1]},${way(args[2])})`;
      if (google || (beside && n < 4)) {
        const col = (s) => { const k = read(s); return !s.trim() ? `INDEX(${args[0]},0,1)` : cells(k) ? s : `INDEX(${args[0]},0,${s.trim()})`; };
        let out = `SORTBY(${args[0]}`;
        for (let i = 1; i < n; i += 2) out += `,${col(args[i])},${way(args[i + 1] ?? "")}`;
        return out + ")";
      }
    }
    return text;
  }, (all, text) => {
    if (read(text)?.t === "arr") return text;
    const rows = all.map((r) => r.filter((x) => x.trim())).filter((r) => r.length), put = (name, a) => (a.length === 1 ? a[0] : `${name}(${a.join(",")})`);
    return put("VSTACK", rows.map((r) => put("HSTACK", r)));
  });
}

export function fileFormula(f, { sheets = null, names = null, made: given = null, fixed = false } = {}) {
  let ast;
  try { ast = parse(f); } catch { return null; }
  if (OTHER_WAY.test(f)) f = excelWords(f, ast);
  const toks = tokenize(f);
  // the names a LET or a LAMBDA makes up: marked _xlpm. in the file
  const made = new Set(given || []);
  const solid = toks.filter((t) => t.type !== "ws");
  const open = [];
  solid.forEach((t, i) => {
    if (t.type === "lp") open.push({ fn: solid[i - 1]?.type === "fn" ? solid[i - 1].name : null, n: 0 });
    else if (t.type === "lb") open.push({ fn: null, n: 0 });      // commas in {1,2} part no arguments
    else if (t.type === "rp" || t.type === "rb") open.pop();
    else if (t.type === "comma" && open.length) open.at(-1).n++;
    else if (t.type === "name" && (solid[i + 1]?.type === "comma" || solid[i + 1]?.text === "]")) { const o = open.at(-1); if (o?.fn === "LAMBDA" || (o?.fn === "LET" && o.n % 2 === 0)) made.add(t.name.toLowerCase()); }
  });
  const out = [], stack = [];
  const last = () => { let i = out.length - 1; while (i >= 0 && !out[i].trim()) i--; return i; };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], fn = t.type === "lp" ? toks.slice(0, i).findLast((x) => x.type !== "ws") : null;
    if (t.type !== "ws" && t.type !== "rp" && stack.length) stack.at(-1).any = true;
    switch (t.type) {
      case "fn": {
        if (NOT_EXCEL.has(t.name)) return null;
        out.push((XLWS.has(t.name) ? "_xlfn._xlws." : XLFN.has(t.name) ? "_xlfn." : "") + (made.has(t.name.toLowerCase()) ? `_xlpm.${t.text}` : !Object.hasOwn(FUNCS, t.name) && names?.get(t.name.toLowerCase()) || t.name));
        while (toks[i + 1]?.type === "ws") i++;
        break;
      }
      case "lp": stack.push({ fn: fn?.type === "fn" ? fn.name : null, commas: 0, any: false }); out.push("("); break;
      case "lb": stack.push({ fn: null, commas: 0, any: false }); out.push("{"); break;
      case "rb": stack.pop(); out.push("}"); break;
      case "comma": if (stack.length) stack.at(-1).commas++; out.push(","); break;
      case "rp": {
        const s = stack.pop();
        if (s?.fn && !made.has(s.fn.toLowerCase())) {
          let n = s.any ? s.commas + 1 : 0;
          if (n === 1 && MUST[s.fn] != null) { out.push("," + MUST[s.fn]); n = 2; }
          const [min, max] = argCount(s.fn);
          if (n < min || n > max) return null;
        }
        out.push(")");
        break;
      }
      case "str": out.push(textPiece(t.open ? t.text + '"' : t.text, t.value)); break;
      case "err": out.push(fileError(t.value)); break;
      case "ref": {
        // A2:A is A2:A$1048576 there
        const whole = t.kind === "open" ? [t.parts[0], { ...t.parts[1], ...(t.parts[1].r == null ? { r: MAX_ROWS - 1, ar: true } : { c: MAX_COLS - 1, ac: true }) }] : t.parts;
        const body = refTokenText({ parts: fixed ? whole.map((p) => ({ ...p, ac: true, ar: true })) : whole });
        const sheet = t.sheet == null ? "" : sheets ? sheets.get(t.sheet.toLowerCase()) : sheetRef(t.sheet);
        const ref = sheet === undefined ? "#REF!" : sheet ? `${sheet}!${body}` : body;
        out.push(t.text.endsWith("#") ? `_xlfn.ANCHORARRAY(${ref})` : ref);
        break;
      }
      case "name": {
        const low = t.name.toLowerCase(), up = t.name.toUpperCase(), given = names?.get(low);
        // [y], an argument a LAMBDA can do without; SUM on its own, the function itself
        if (made.has(low)) out.push(out.at(-1) === "[" ? (out.pop(), i++, `_xlop.${t.name}`) : `_xlpm.${t.name}`);
        else out.push(given || (names && Object.hasOwn(FUNCS, up) ? (NOT_EXCEL.has(up) ? "#NAME?" : `_xleta.${up}`) : t.text));
        break;
      }
      default:
        // A1#: the whole of what A1 spills
        if (t.text === "#" && last() >= 0) { let k = last(); if (out[k] === ")") { k = opens(out, k); out.splice(k, out.length - k, out.slice(k).join("")); } out[k] = `_xlfn.ANCHORARRAY(${out[k]})`; break; }
        // @A1:A9: the one cell in line with the formula's
        if (t.text === "@") { const end = operand(toks, i + 1), f2 = fileFormula("=" + toks.slice(i + 1, end).map((x) => x.text).join(""), { sheets, names, made }); if (f2 == null) return null; out.push(`_xlfn.SINGLE(${f2})`); i = end - 1; break; }
        out.push(t.text);
    }
  }
  const s = out.join("");
  return s.length > 8000 ? null : s;
}

// ---------- formulas on arrays

// These always give arrays, so Excel marks the cell that uses one.
const ARRAYS = set(`BYCOL BYROW CHOOSECOLS CHOOSEROWS DROP EXPAND FILTER GROUPBY HSTACK LAMBDA LET MAKEARRAY MAP PIVOTBY RANDARRAY
  REDUCE SCAN SEQUENCE SORT SORTBY TAKE TEXTSPLIT TOCOL TOROW UNIQUE VSTACK WRAPCOLS WRAPROWS XLOOKUP`);
// These read a whole range as it is; any other takes a range cell by cell, which Excel only does in a marked cell.
const RANGES = set(`SUM AVERAGE AVERAGEA MIN MINA MAX MAXA COUNT COUNTA COUNTBLANK PRODUCT MEDIAN MODE MODE.SNGL MODE.MULT LARGE SMALL
  SUMPRODUCT SUMSQ SUMIF SUMIFS COUNTIF COUNTIFS AVERAGEIF AVERAGEIFS MAXIFS MINIFS AND OR XOR ROWS COLUMNS ROW COLUMN VLOOKUP HLOOKUP
  LOOKUP XLOOKUP XMATCH MATCH INDEX OFFSET CONCAT TEXTJOIN NETWORKDAYS NETWORKDAYS.INTL WORKDAY WORKDAY.INTL SUBTOTAL AGGREGATE
  STDEV STDEVP STDEV.S STDEV.P VAR VARP VAR.S VAR.P RANK RANK.EQ RANK.AVG PERCENTILE PERCENTILE.INC PERCENTILE.EXC QUARTILE QUARTILE.INC
  QUARTILE.EXC PERCENTRANK CORREL COVAR SLOPE INTERCEPT RSQ FORECAST FORECAST.LINEAR TREND GROWTH LINEST FREQUENCY GEOMEAN HARMEAN
  TRIMMEAN AVEDEV DEVSQ KURT SKEW NPV IRR MIRR XNPV XIRR MMULT MDETERM MINVERSE TRANSPOSE SUMX2MY2 SUMX2PY2 SUMXMY2 ISFORMULA SHEET
  AREAS ISREF FORMULATEXT CELL`);

export function spillsIn(ast, names = () => false) {
  const many = (n) => !!n && (n.t === "arr" || n.t === "span" || n.t === "cross" || n.t === "spill" || (n.t === "range" && (n.r1 !== n.r2 || n.c1 !== n.c2)) || (n.t === "name" && names(n.name)));
  const walk = (n) => {
    if (!n) return false;
    if (n.t === "bin") return many(n.a) || many(n.b) || walk(n.a) || walk(n.b);
    if (n.t === "neg" || n.t === "pct") return many(n.a) || walk(n.a);
    if (n.t === "spill") return true;
    if (n.t === "call") return true;
    if (n.t === "span" || n.t === "cross") return walk(n.a) || walk(n.b);
    if (n.t === "union") return n.list.some(walk);
    if (n.t !== "fn") return false;
    return ARRAYS.has(n.name) || (!RANGES.has(n.name) && !FUNCS[n.name]?.wide && n.args.some(many)) || n.args.some(walk);
  };
  return many(ast) || walk(ast);
}

// ---------- reading

const TEXT = '"(?:[^"]|"")*"';
const WORD = "[\\p{L}_\\\\][\\p{L}\\p{N}_.\\\\?]*";
const unq = (s) => s.replace(/''/g, "'");
const lower = (s) => String(s).toLowerCase();

// fn(what is between the brackets) for every call of name, text in quotes left alone.
function unwrap(s, name, fn) {
  const re = new RegExp(`${TEXT}|(?<![\\p{L}\\p{N}_.])${name}\\(`, "giu");
  let m;
  while ((m = re.exec(s))) {
    if (m[0][0] === '"') continue;
    let i = re.lastIndex, depth = 1;
    for (; i < s.length && depth; i++) {
      if (s[i] === '"' || s[i] === "'") { const j = s.indexOf(s[i], i + 1); if (j < 0) return s; i = j; } else if (s[i] === "(") depth++; else if (s[i] === ")") depth--;
    }
    if (depth) return s;
    const put = fn(s.slice(re.lastIndex, i - 1));
    s = s.slice(0, m.index) + put + s.slice(i);
    re.lastIndex = m.index;
  }
  return s;
}

// The one cell of a range in line with the formula's: what Excel reads where a single value goes.
function inLine(g, at) {
  if (g.c1 === g.c2 && at.r >= g.r1 && at.r <= g.r2) return `$${colName(g.c1)}${at.r + 1}`;
  if (g.r1 === g.r2 && at.c >= g.c1 && at.c <= g.c2) return `${colName(at.c)}$${g.r1 + 1}`;
  return g.c1 === g.c2 || g.r1 === g.r2 ? "#VALUE!" : null;
}
const splitRef = (t) => { const m = /^(?:'((?:[^']|'')+)'|([^!']+))!(.+)$/.exec(t); return m ? { sheet: m[1] != null ? unq(m[1]) : m[2], body: m[3] } : { sheet: null, body: t }; };

// Table1[Amount], Table1[[#This Row],[Amount]] ... -> the cells, or null.
function tableCells(t, inner, at) {
  const un = (s) => s.replace(/'(.)/g, "$1").trim();
  const items = inner.includes("[") ? [...inner.matchAll(/([,:]?)\s*\[((?:[^\[\]']|'.)*)\]/g)].map((m) => [m[1], un(m[2])]) : inner.trim() ? [["", un(inner)]] : [];
  const head = t.g.r1, r1 = t.g.r1 + t.header, r2 = t.g.r2 - t.totals;
  let lo = null, hi = null, c1 = null, c2 = null;
  const rows = (a, b) => { lo = lo == null ? a : Math.min(lo, a); hi = hi == null ? b : Math.max(hi, b); };
  for (let [sep, x] of items) {
    if (x.startsWith("@")) { rows(at.r, at.r); x = x.slice(1); if (!x) continue; }
    const k = lower(x);
    if (k === "#all") rows(t.g.r1, t.g.r2); else if (k === "#data") rows(r1, r2); else if (k === "#headers") rows(head, head); else if (k === "#totals") rows(t.g.r2, t.g.r2); else if (k === "#this row") rows(at.r, at.r);
    else {
      const i = t.cols.findIndex((n) => lower(n) === k);
      if (i < 0) return null;
      if (c1 == null) c1 = c2 = t.g.c1 + i; else if (sep === ":") c2 = t.g.c1 + i; else { c1 = Math.min(c1, t.g.c1 + i); c2 = Math.max(c2, t.g.c1 + i); }
    }
  }
  const g = { r1: lo ?? r1, r2: hi ?? r2, c1: c1 ?? t.g.c1, c2: c2 ?? t.g.c2 };
  const cell = (r, c) => `$${colName(c)}$${r + 1}`;
  return `${lower(t.sheet) === lower(at.sheet) ? "" : sheetRef(t.sheet) + "!"}${cell(g.r1, g.c1)}${g.r1 === g.r2 && g.c1 === g.c2 ? "" : ":" + cell(g.r2, g.c2)}`;
}

const readsSpillMark = (() => { try { parse("=A1#"); return true; } catch { return false; } })();

export function openFormula(text, book = {}, at = {}, depth = 0) {
  const { sheets = [], names = new Map(), kept = new Map(), tables = new Map(), spills = new Map() } = book;
  const here = at.sheet ?? "";
  let s = String(text).replace(/^=/, "").replace(new RegExp(`${TEXT}|_xlfn\\._xlws\\.|_xlfn\\.|_xlws\\.|(?<!_)_xludf\\.|_xlpm\\.|_xleta\\.|_xlop\\.[\\p{L}_][\\p{L}\\p{N}_.]*`, "gu"), (m) => (m[0] === '"' ? m : m.startsWith("_xlop.") ? `[${m.slice(6)}]` : ""));
  s = s.replace(new RegExp(`${TEXT}|(^|[^\\w.])@(?=[A-Za-z_$])`, "g"), (m, a) => (m[0] === '"' ? m : a));
  // a range whose both ends name the sheet
  s = s.replace(new RegExp(`((?:'(?:[^']|'')+'|${WORD})!)(\\$?[A-Z]{1,3}\\$?\\d+):\\1`, "gu"), "$1$2:");
  // tables by name
  let lost = false;
  s = s.replace(new RegExp(`${TEXT}|(${WORD})\\[((?:[^\\[\\]']|'.|\\[(?:[^\\[\\]']|'.)*\\])*)\\]`, "gu"), (m, name, inner) => {
    if (m[0] === '"') return m;
    const t = tables.get(lower(name));
    return (t && tableCells(t, inner, at)) ?? m;
  });
  // sheets: a link to another file can't be followed; Jan:Mar!B2 is the cell of every sheet between; a name our
  // formulas quote is quoted
  s = s.replace(new RegExp(`${TEXT}|(?:'((?:[^']|'')+)'|((?:\\[\\d+\\])?${WORD}(?::${WORD})?))!(\\$?[A-Za-z]{0,3}\\$?\\d*(?::\\$?[A-Za-z]{0,3}\\$?\\d*)?)(?![\\p{L}\\p{N}_.!(])`, "gu"), (m, q, plain, ref) => {
    if (m[0] === '"') return m;
    const name = q != null ? unq(q) : plain;
    if (name.includes("[")) { lost = true; return m; }
    if (name.includes(":")) {
      const [i, j] = name.split(":").map((n) => sheets.findIndex((x) => lower(x) === lower(n)));
      if (i < 0 || j < 0 || !ref) return m;
      return sheets.slice(Math.min(i, j), Math.max(i, j) + 1).map((n) => `${sheetRef(n)}!${ref}`).join(",");
    }
    return q != null || /^[\x00-\x7f]*$/.test(name) ? m : `${sheetRef(name)}!${ref}`;
  });
  if (lost || new RegExp(`\\[\\d+\\]`).test(s.replace(new RegExp(TEXT, "g"), ""))) return null;
  // names our workbook does not keep (a constant, a formula, a sheet's own): what they stand for
  if (names.size && depth < 8) s = s.replace(new RegExp(`${TEXT}|(?<![\\p{L}\\p{N}_.\\\\$!'])(?:(?:'((?:[^']|'')+)'|(${WORD}))!)?(${WORD})(?![\\p{L}\\p{N}_.\\\\(!\\[:'"$?])`, "gu"), (m, q, plain, name) => {
    if (m[0] === '"') return m;
    const sheet = q != null ? unq(q) : plain;
    const own = names.get(`${lower(sheet ?? here)}!${lower(name)}`);
    if (own == null && kept.has(lower(name))) return sheet ? name : m;
    const is = own ?? names.get(lower(name));
    if (is == null) return m;
    const f = openFormula(is, book, { ...at, array: true }, depth + 1);
    if (f == null) { lost = true; return m; }
    const v = f.slice(1);
    return parseRange(splitRef(v).body) || /^[\d.]+$/.test(v) || new RegExp(`^${TEXT}$`).test(v) ? v : `(${v})`;
  });
  if (lost) return null;
  // SINGLE(range): @range, the one cell in line with the formula's; ANCHORARRAY(A1): all that A1 spills
  s = unwrap(s, "SINGLE", (x) => (parseRange(splitRef(x.trim()).body) || /^[\w.]+(\(|$)/.test(x.trim()) ? `@${x.trim()}` : `@(${x})`));
  s = unwrap(s, "ANCHORARRAY", (x) => {
    if (readsSpillMark) return `${x}#`;
    const { sheet, body } = splitRef(x.trim());
    const p = parseAddr(body), g = p && spills.get(`${lower(sheet ?? here)}!${addr(p.r, p.c)}`);
    return g ? `${sheet != null ? sheetRef(sheet) + "!" : ""}${g.replace(/([A-Z]+)(\d+)/g, "$$$1$$$2")}` : x;
  });
  let f = "=" + s;
  if (depth) return f;
  if (!at.array && at.r != null) f = cellByCell(f, at, kept);
  try { parse(f); } catch { return null; }
  return f;
}

// A cell that isn't marked as an array reads a range outside any function as the one cell in line with it.
function cellByCell(f, at, kept) {
  let out = "", last = 0;
  const stack = [];
  const toks = tokenize(f).filter((t) => t.type !== "ws");
  toks.forEach((t, i) => {
    if (t.type === "lp") { stack.push(toks[i - 1]?.type === "fn" || toks[i - 1]?.text === "@"); return; }
    if (t.type === "rp") { stack.pop(); return; }
    if (stack.includes(true) || toks[i - 1]?.text === "@") return;
    let g = null, sheet = null;
    if (t.type === "ref" && t.kind !== "cell") { g = refRange(t); sheet = t.sheet; }
    else if (t.type === "name" && kept.has(t.name.toLowerCase())) { const r = splitRef(kept.get(t.name.toLowerCase())); g = parseRange(r.body); sheet = r.sheet; }
    if (!g || (g.r1 === g.r2 && g.c1 === g.c2)) return;
    const one = inLine(g, at);
    if (one == null) return;
    out += f.slice(last, t.start) + (sheet != null && one !== "#VALUE!" ? `${sheetRef(sheet)}!` : "") + one;
    last = t.end;
  });
  return out + f.slice(last);
}
// The functions in it that are none of ours, none of the workbook's names (kept, in small letters) and none it makes itself.
export function notOurs(f, kept = new Map()) {
  const toks = tokenize(f), own = new Set(toks.filter((t) => t.type === "name").map((t) => t.name.toLowerCase()));
  return [...new Set(toks.filter((t) => t.type === "fn" && !Object.hasOwn(FUNCS, t.name) && !kept.has(t.name.toLowerCase()) && !own.has(t.name.toLowerCase())).map((t) => t.name))];
}
export const weKnow = (f, kept) => { try { return !notOurs(f, kept).length; } catch { return false; } };
