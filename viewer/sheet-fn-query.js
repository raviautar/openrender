// OpenRender sheets: QUERY, Google Sheets' query language over a range, the part people use: select (columns, sums
// and the like, sums of two columns), where (= != <> < > <= >=, and, or, not, contains, starts with, ends with, matches,
// like, is null, is not null), group by, order by (asc, desc), limit, offset, label. A column is its letter in the sheet
// (B for the second column of A1:D9, C for the second of B2:D9) or ColN by its place (Col2), as Google takes them.
// Dates as date 'yyyy-mm-dd'. pivot and format aren't read: said with #VALUE!, as a query it can't read is.
import { def, E, sumOf, isErr, isRef, toArr, Ref } from "./sheet-values.js";
import { toSerial } from "./sheet-format.js";
import { colIndex } from "./sheet-formula.js";

const AGG = new Set(["sum", "count", "avg", "min", "max"]);
const SCALAR = new Set(["year", "month", "day", "upper", "lower", "abs"]);
const WORDS = /^(select|where|group|pivot|order|by|limit|offset|label|format|options|and|or|not|asc|desc|contains|starts|ends|with|matches|like|is|null|true|false|date)$/i;

class QueryError extends Error {}
function tokens(q) {
  const out = [];
  for (let i = 0; i < q.length;) {
    const ch = q[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === "'" || ch === '"') { const j = q.indexOf(ch, i + 1); if (j < 0) throw new QueryError("a text isn't closed"); out.push({ k: "str", v: q.slice(i + 1, j) }); i = j + 1; continue; }
    if (ch === "`") { const j = q.indexOf("`", i + 1); if (j < 0) throw new QueryError("a name isn't closed"); out.push({ k: "id", v: q.slice(i + 1, j) }); i = j + 1; continue; }
    let m;
    if ((m = /^\d+(\.\d+)?/.exec(q.slice(i)))) { out.push({ k: "num", v: Number(m[0]) }); i += m[0].length; continue; }
    if ((m = /^(<=|>=|!=|<>|=|<|>|\(|\)|,|\*|\+|-|\/)/.exec(q.slice(i)))) { out.push({ k: "op", v: m[0] }); i += m[0].length; continue; }
    if ((m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(q.slice(i)))) { out.push(WORDS.test(m[0]) ? { k: "kw", v: m[0].toLowerCase() } : { k: "id", v: m[0] }); i += m[0].length; continue; }
    throw new QueryError(`can't read “${ch}”`);
  }
  return out;
}

export function parseQuery(q) {
  const T = tokens(q);
  let p = 0;
  const peek = (k, v) => T[p] && T[p].k === k && (v == null || T[p].v === v);
  const take = (k, v) => { if (!peek(k, v)) throw new QueryError(`expected ${v || k}${T[p] ? ` at “${T[p].v}”` : " at the end"}`); return T[p++]; };
  const maybe = (k, v) => (peek(k, v) ? T[p++] : null);
  function primary() {
    if (maybe("op", "(")) { const e = or(); take("op", ")"); return e; }
    if (maybe("op", "-")) return { t: "neg", a: primary() };
    if (peek("num")) return { t: "lit", v: T[p++].v };
    if (peek("str")) return { t: "lit", v: T[p++].v };
    if (maybe("kw", "true")) return { t: "lit", v: true };
    if (maybe("kw", "false")) return { t: "lit", v: false };
    if (maybe("kw", "date")) { const s = take("str").v, m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s.trim()); if (!m) throw new QueryError(`date '${s}' isn't yyyy-mm-dd`); return { t: "lit", v: toSerial(+m[1], +m[2], +m[3]) }; }
    if (peek("id")) {
      const name = T[p++].v;
      if (maybe("op", "(")) {
        const f = name.toLowerCase();
        if (!AGG.has(f) && !SCALAR.has(f)) throw new QueryError(`no function ${name}`);
        const a = or(); take("op", ")");
        return AGG.has(f) ? { t: "agg", f, a } : { t: "fn", f, a };
      }
      return { t: "col", id: name };
    }
    throw new QueryError(T[p] ? `unexpected “${T[p].v}”` : "the query ends too soon");
  }
  function mul() { let a = primary(); for (let o; (o = maybe("op", "*") || maybe("op", "/"));) a = { t: "bin", o: o.v, a, b: primary() }; return a; }
  function add() { let a = mul(); for (let o; (o = maybe("op", "+") || maybe("op", "-"));) a = { t: "bin", o: o.v, a, b: mul() }; return a; }
  function cmp() {
    const a = add();
    for (const o of ["<=", ">=", "!=", "<>", "=", "<", ">"]) if (maybe("op", o)) return { t: "bin", o, a, b: add() };
    if (maybe("kw", "contains")) return { t: "bin", o: "contains", a, b: add() };
    if (maybe("kw", "starts")) { take("kw", "with"); return { t: "bin", o: "starts", a, b: add() }; }
    if (maybe("kw", "ends")) { take("kw", "with"); return { t: "bin", o: "ends", a, b: add() }; }
    if (maybe("kw", "matches")) return { t: "bin", o: "matches", a, b: add() };
    if (maybe("kw", "like")) return { t: "bin", o: "like", a, b: add() };
    if (maybe("kw", "is")) { const no = !!maybe("kw", "not"); take("kw", "null"); return { t: "null", a, no }; }
    return a;
  }
  function not() { return maybe("kw", "not") ? { t: "not", a: not() } : cmp(); }
  function and() { let a = not(); while (maybe("kw", "and")) a = { t: "and", a, b: not() }; return a; }
  function or() { let a = and(); while (maybe("kw", "or")) a = { t: "or", a, b: and() }; return a; }
  const list = (item) => { const out = [item()]; while (maybe("op", ",")) out.push(item()); return out; };
  const Q = { select: null, where: null, group: [], order: [], limit: null, offset: 0, labels: [] };
  if (maybe("kw", "select")) Q.select = maybe("op", "*") ? null : list(or);
  if (maybe("kw", "where")) Q.where = or();
  if (maybe("kw", "group")) { take("kw", "by"); Q.group = list(or); }
  if (peek("kw", "pivot")) throw new QueryError("pivot isn't read here: a pivot table (Insert, Pivot table) does it");
  if (maybe("kw", "order")) { take("kw", "by"); Q.order = list(() => ({ e: or(), desc: !!maybe("kw", "desc") || (maybe("kw", "asc"), false) })); }
  if (maybe("kw", "limit")) Q.limit = take("num").v;
  if (maybe("kw", "offset")) Q.offset = take("num").v;
  if (maybe("kw", "label")) Q.labels = list(() => ({ e: or(), as: take("str").v }));
  if (maybe("kw", "format") || maybe("kw", "options")) throw new QueryError("format and options aren't read here: format the cells instead");
  if (p < T.length) throw new QueryError(`unexpected “${T[p].v}”`);
  return Q;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hasAgg = (e) => !!e && (e.t === "agg" || ["a", "b"].some((k) => e[k] && typeof e[k] === "object" && hasAgg(e[k])));
const blank = (v) => v == null || v === "";
function compare(a, b) {
  if (blank(a) && blank(b)) return 0;
  if (blank(a)) return -1;
  if (blank(b)) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  const x = String(a), y = String(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

def("QUERY", "data, query, [headers]", "Google Sheets' query over a range: =QUERY(A1:D9,\"select D, sum(C) group by D\"); columns by letter, or Col1.", (a, X) => {
  if (isErr(a[0])) return a[0];
  const q = typeof a[1] === "string" ? a[1] : isRef(a[1]) ? String(X.read(a[1])[0]?.[0] ?? "") : a[1] == null ? "" : String(a[1]);
  const rows = toArr(a[0], X), W = rows[0]?.length || 0, c1 = isRef(a[0]) ? a[0].c1 : null;
  let heads = a[2] == null || a[2] === -1 ? -1 : Math.max(0, Math.floor(Number(a[2]) || 0));
  // the header rows, as Google guesses them: the first row all words, the next one not
  if (heads < 0) heads = rows.length > 1 && rows[0].every((v) => blank(v) || typeof v === "string") && rows[0].some((v) => !blank(v)) && rows[1].some((v) => !blank(v) && typeof v !== "string") ? 1 : 0;
  const headOf = (i) => rows.slice(0, heads).map((r) => (blank(r[i]) ? "" : String(r[i]))).filter(Boolean).join(" ");
  let Q;
  try { Q = parseQuery(q.trim()); } catch (e) { if (e instanceof QueryError) return E.VALUE; throw e; }
  const indexOf = (id) => {
    const m = /^col(\d+)$/i.exec(id);
    if (m) { const i = Number(m[1]) - 1; if (i >= 0 && i < W) return i; }
    if (c1 != null && /^[A-Za-z]{1,3}$/.test(id)) { const i = colIndex(id.toUpperCase()) - c1; if (i >= 0 && i < W) return i; }
    throw new QueryError(`no column ${id}`);
  };
  // A column of numbers with a word in it ("n/a", a number kept as text) is one of numbers: the word is as good as empty
  // to where, order by and the sums, as Google has it. What is only shown is shown as it stands.
  const kinds = [];
  const mostly = (i) => kinds[i] ??= (() => { let n = 0, t = 0; for (const r of rows.slice(heads)) if (typeof r[i] === "number") n++; else if (!blank(r[i])) t++; return { numbers: n > 0 && n >= t, none: !n && t > 0 }; })();
  const cellIn = (row, i) => { const v = row[i] ?? null; return typeof v === "string" && mostly(i).numbers ? null : v; };
  // value(e, row) for one row; over a group, the sums of the rows in it
  function value(e, row, group) {
    switch (e.t) {
      case "lit": return e.v;
      case "col": return row ? cellIn(row, indexOf(e.id)) : null;
      case "neg": { const v = value(e.a, row, group); return typeof v === "number" ? -v : null; }
      case "fn": {
        const v = value(e.a, row, group);
        if (e.f === "upper" || e.f === "lower") return v == null ? null : e.f === "upper" ? String(v).toUpperCase() : String(v).toLowerCase();
        if (e.f === "abs") return typeof v === "number" ? Math.abs(v) : null;
        if (typeof v !== "number") return null;
        const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
        return e.f === "year" ? d.getUTCFullYear() : e.f === "month" ? d.getUTCMonth() : d.getUTCDate();      // month() counts from 0, as Google's does
      }
      case "agg": {
        if (!group) throw new QueryError("a sum needs rows to add up");
        const vs = group.map((r) => value(e.a, r, null)).filter((v) => !blank(v));
        if (e.f === "count") return vs.length;
        const ns = vs.filter((v) => typeof v === "number");
        if ((e.f === "sum" || e.f === "avg") && e.a.t === "col" && mostly(indexOf(e.a.id)).none) throw new QueryError("only numbers can be added up");
        if (e.f === "sum") return sumOf(ns);
        if (e.f === "avg") return ns.length ? sumOf(ns) / ns.length : null;
        const all = ns.length ? ns : vs;
        if (!all.length) return null;
        return all.reduce((m, v) => (compare(v, m) * (e.f === "min" ? -1 : 1) > 0 ? v : m));
      }
      case "bin": {
        const x = value(e.a, row, group), y = value(e.b, row, group);
        if (["+", "-", "*", "/"].includes(e.o)) {
          if (typeof x !== "number" || typeof y !== "number") return null;
          return e.o === "+" ? x + y : e.o === "-" ? x - y : e.o === "*" ? x * y : y === 0 ? null : x / y;
        }
        if (e.o === "contains") return x != null && y != null && String(x).includes(String(y));
        if (e.o === "starts") return x != null && y != null && String(x).startsWith(String(y));
        if (e.o === "ends") return x != null && y != null && String(x).endsWith(String(y));
        if (e.o === "matches") { try { return x != null && new RegExp(`^(?:${y})$`).test(String(x)); } catch { throw new QueryError("matches takes a regular expression"); } }
        if (e.o === "like") return x != null && new RegExp(`^${String(y).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")}$`).test(String(x));
        if (blank(x) || blank(y)) return e.o === "!=" || e.o === "<>" ? !(blank(x) && blank(y)) : e.o === "=" ? blank(x) && blank(y) : false;
        const k = compare(x, y);
        return e.o === "=" ? k === 0 : e.o === "!=" || e.o === "<>" ? k !== 0 : e.o === "<" ? k < 0 : e.o === ">" ? k > 0 : e.o === "<=" ? k <= 0 : k >= 0;
      }
      case "null": { const v = value(e.a, row, group); return e.no ? !blank(v) : blank(v); }
      case "not": return !value(e.a, row, group);
      case "and": return !!value(e.a, row, group) && !!value(e.b, row, group);
      case "or": return !!value(e.a, row, group) || !!value(e.b, row, group);
    }
    return null;
  }
  const nameOf = (e) => {
    if (e.t === "col") { const i = indexOf(e.id); return heads ? headOf(i) : ""; }
    if (e.t === "agg") return `${e.f} ${nameOf(e.a) || (e.a.t === "col" ? e.a.id : "")}`.trim();
    if (e.t === "lit") return String(e.v);
    if (e.t === "fn") return `${e.f}(${nameOf(e.a)})`;
    if (e.t === "bin") return `${nameOf(e.a)}${e.o}${nameOf(e.b)}`;
    return "";
  };
  try {
    const body = rows.slice(heads).filter((r) => r.some((v) => !blank(v)) && (!Q.where || value(Q.where, r, null)));
    const select = Q.select || Array.from({ length: W }, (_, i) => ({ t: "col", id: `Col${i + 1}` }));
    const grouped = Q.group.length > 0 || select.some(hasAgg);
    // the rows out: for each one, a row to read its columns from and the rows it adds up
    let out;
    if (grouped) {
      if (select.some((e) => !hasAgg(e) && !Q.group.some((g) => same(g, e)) && e.t !== "lit")) throw new QueryError("a column that isn't added up goes in group by");
      const groups = new Map();
      for (const r of body) { const key = JSON.stringify(Q.group.map((g) => value(g, r, null))); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(r); }
      out = Q.group.length ? [...groups.values()].map((g) => ({ row: g[0], group: g })) : [{ row: body[0] || null, group: body }];
      // a group by with no order: in the order of its values, as Google gives it
      if (Q.group.length && !Q.order.length) out.sort((x, y) => { for (const g of Q.group) { const k = compare(value(g, x.row, null), value(g, y.row, null)); if (k) return k; } return 0; });
    } else out = body.map((r) => ({ row: r, group: null }));
    if (Q.order.length) out.sort((x, y) => { for (const { e, desc } of Q.order) { const k = compare(value(e, x.row, x.group), value(e, y.row, y.group)); if (k) return desc ? -k : k; } return 0; });
    out = out.slice(Q.offset, Q.limit == null ? undefined : Q.offset + Q.limit);
    const data = out.map((o) => select.map((e) => { const v = e.t === "col" && !grouped ? o.row[indexOf(e.id)] : value(e, o.row, o.group); return v === undefined ? null : v; }));
    const labels = select.map((e) => Q.labels.find((l) => same(l.e, e))?.as ?? nameOf(e));
    const head = heads > 0 || grouped || Q.labels.length ? [labels.map((l) => l)] : [];
    const all = [...head, ...data];
    if (!all.length || !all[0].length) return E.NA;
    // each column looks as the one it comes from: its dates as dates (28-02-2025, not 45716), its money as money
    const fmtCol = (i) => (isRef(a[0]) && X.fmtAt ? X.fmtAt(new Ref(a[0].sheet, a[0].r1 + heads - 1, c1 + i, a[0].r2, c1 + i)) : null);
    const fmtOf = (e) => (e.t === "col" ? fmtCol(indexOf(e.id)) : e.t === "agg" ? (e.f === "count" ? null : fmtOf(e.a)) : e.t === "neg" || (e.t === "fn" && e.f === "abs") ? fmtOf(e.a) : e.t === "bin" && (e.o === "+" || e.o === "-") ? fmtOf(e.a) || fmtOf(e.b) : null);
    const colFmt = select.map(fmtOf);
    if (colFmt.some(Boolean)) all.meta = { colFmt, headFmt: head.length ? colFmt.map(() => null) : colFmt };
    return all;
  } catch (e) { if (e instanceof QueryError) return E.VALUE; throw e; }
}, { count: [2, 3] });

