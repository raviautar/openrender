// Random orders for a sheet's Excel file come back (test/sheet-back-orders.test.mjs): a sheet goes out, she changes the
// file and he changes the sheet, both by typing over cells, giving rows another name, putting lines in, taking them out,
// sorting and moving rows and columns; all of hers is taken. Who each row and column is, is kept beside them, never told
// to the code, so every cell of what comes out can be held against what the two of them did.
//
//   orders(seed, {kinds, rows, dup, alone, beside}) -> {wrong: [words], checked, taken, clash, apart, story()}
//     wrong: a figure of hers on a row or in a column she didn't mean, one of hers missing with nothing said about it, or
//     anything of his gone or changed that wasn't said first. dup: many rows with the same words, and amounts that repeat.
//     alone: he does nothing meanwhile, so all of hers taken is her file, cell for cell, and nothing is asked. Only then
//     also the kinds gap and gapcol (an empty row or column put in), wipe (all of a row cleared), twin (a row put in that
//     reads as another one) and same (a row typed over, all or a cell of it, with what another one says). Rows she sorted or
//     moved (one taken out and the same put in elsewhere is one moved) keep the order here, which is said; then every row
//     of her file is there, as often as in her file, and no other.
//     beside: he only puts in a row of his own: without it, what comes out reads as her file does, row for row, unless
//     something is asked (apart).
import { applySheetOps, normalizeBook, normalizeSheet } from "../../viewer/sheet-ops.js";
import { compareValues } from "../../viewer/sheet-compare.js";
import { takeOps, agentPlan } from "../../viewer/sheet-back.js";
import { addr, parseAddr } from "../../viewer/sheet-formula.js";

const KINDS = ["edit", "rename", "insert", "delete", "sort", "move", "colin", "colout", "colmove"];
const chance = (seed) => { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

export function orders(seed, { kinds = KINDS, rows = 0, dup = null, alone = false, beside = false } = {}) {
  const rnd = chance(seed), int = (n) => Math.floor(rnd() * n), one = (a) => a[int(a.length)];
  const many = dup ?? rnd() < 0.4, count = rows || 3 + int(rnd() < 0.3 ? 40 : 10), head = rnd() < 0.85, total = rnd() < 0.5, times = rnd() < 0.4;
  const NAMES = ["Rent", "Power", "Coffee", "Bread", "Milk", "Tea", "Paint", "Tiles", "Water", "Phone", "Insurance", "Wood"];
  // a state: rows and cols are lists of ids, cell(row, col) its value: a value, or {f: (state) => text}
  let next = 0;
  const id = (k) => `${k}${++next}`;
  const cols = [id("c"), id("c"), id("c"), id("c")], start = { rows: [], cols, at: new Map() }, key = (r, c) => `${r}/${c}`;
  const words = ["Item", "Amount", "Kind", "Date"];
  const H = head ? id("r") : null;
  if (H) { start.rows.push(H); cols.forEach((c, k) => start.at.set(key(H, c), words[k])); }
  const body = [];
  for (let i = 0; i < count; i++) {
    const r = id("r"); body.push(r); start.rows.push(r);
    start.at.set(key(r, cols[0]), many ? one(NAMES.slice(0, 5)) : i < NAMES.length ? NAMES[i] : `Item ${100 + i}`);
    start.at.set(key(r, cols[1]), 10 * (1 + int(many ? 6 : 900)));
    if (rnd() < 0.9) start.at.set(key(r, cols[2]), one(["Food", "House", "Tax"]));
    if (rnd() < 0.8) start.at.set(key(r, cols[3]), 46000 + int(many ? 5 : 300) * 10);
    if (times) { if (!i) { cols.push(id("c")); if (H) start.at.set(key(H, cols[4]), "With VAT"); } start.at.set(key(r, cols[4]), { row: r, col: cols[1] }); }
  }
  const TOTAL = total ? id("r") : null;
  if (TOTAL) { start.rows.push(TOTAL); start.at.set(key(TOTAL, cols[0]), "Total"); start.at.set(key(TOTAL, cols[1]), { sum: [...body], col: cols[1] }); }
  const model = (S, seen = null) => {
    const cells = {};
    S.rows.forEach((r, i) => S.cols.forEach((c, k) => {
      const v = S.at.get(key(r, c));
      if (v == null) return;
      if (typeof v !== "object") { cells[addr(i, k)] = { v }; return; }
      const cc = S.cols.indexOf(v.col);
      if (cc < 0) { cells[addr(i, k)] = { f: "=#REF!*2" }; return; }
      if (v.row) { cells[addr(i, k)] = { f: `=${addr(S.rows.indexOf(v.row), cc)}*1.21` }; return; }
      const on = v.sum.map((x) => S.rows.indexOf(x)).filter((x) => x >= 0);
      cells[addr(i, k)] = { f: on.length ? `=SUM(${addr(Math.min(...on), cc)}:${addr(Math.max(...on), cc)})` : "=SUM(#REF!)" };
    }));
    return { book: normalizeBook({ sheets: [{ id: "s1", name: "Costs" }] }), sheets: { s1: normalizeSheet({ cells }) } };
  };
  // what one of them does to the sheet. end: what the figures of theirs end in, so nobody types a figure of the other's
  function works(who, end, n, kinds) {
    const S = { rows: [...start.rows], cols: [...start.cols], at: new Map(start.at) }, set = new Map(), did = [];
    let k = 0;
    const items = () => S.rows.filter((r) => r !== H && r !== TOTAL), nameCol = cols[0], type = (r, c, v) => { S.at.set(key(r, c), v); set.set(key(r, c), v); };
    for (let i = 0; i < n; i++) {
      const what = one(kinds), list = items();
      if (what === "edit" && list.length) {
        const r = one(list), c = one(S.cols.filter((x) => x !== nameCol && x !== cols[4]));
        if (!c) continue;
        const v = c === cols[1] || c === cols[3] ? (c === cols[3] ? 46000 : 0) + 10 * (1 + int(900)) + end : `${one(["Food", "House", "Tax", "Gift"])} ${who}${++k}`;
        type(r, c, v); did.push(`${who} typed ${v} on ${S.at.get(key(r, nameCol))}`);
      } else if (what === "rename" && list.length && S.cols.includes(nameCol)) {
        const r = one(list), v = `${one(NAMES)} ${who}${++k}`;
        did.push(`${who} renamed ${S.at.get(key(r, nameCol))} to ${v}`); type(r, nameCol, v);
      } else if (what === "insert") {
        const r = id("r"), lo = H ? S.rows.indexOf(H) + 1 : 0, at = lo + int(items().length + 1);
        S.rows.splice(Math.min(at, TOTAL ? S.rows.indexOf(TOTAL) : S.rows.length), 0, r);
        for (const c of S.cols) if (c !== cols[4]) { const v = c === nameCol ? `New ${who}${++k}` : c === cols[1] || c === cols[3] ? 10 * (1 + int(900)) + end : `${who}${++k}`; type(r, c, v); }
        did.push(`${who} put in ${S.at.get(key(r, S.cols[0]))}`);
      } else if (what === "delete" && list.length > 2) {
        const r = one(list); S.rows.splice(S.rows.indexOf(r), 1); did.push(`${who} took out ${S.at.get(key(r, nameCol))}`);
      } else if (what === "sort" && list.length > 2) {
        const c = one(S.cols), d = rnd() < 0.5 ? 1 : -1, v = (r) => { const x = S.at.get(key(r, c)); return x == null ? null : typeof x === "object" ? S.at.get(key(r, cols[1])) : x; };
        const order = list.slice().sort((p, q) => { const x = v(p), y = v(q); return x == null || y == null ? (x == null ? 1 : 0) - (y == null ? 1 : 0) : (typeof x === typeof y ? (x < y ? -1 : x > y ? 1 : 0) : typeof x === "number" ? -1 : 1) * d; });
        const places = list.map((r) => S.rows.indexOf(r)).sort((p, q) => p - q); order.forEach((r, i2) => { S.rows[places[i2]] = r; });
        did.push(`${who} sorted by ${words[cols.indexOf(c)] ?? c}`);
      } else if (what === "move" && list.length > 3) {
        const r = one(list), to = one(list.filter((x) => x !== r)); S.rows.splice(S.rows.indexOf(r), 1); S.rows.splice(S.rows.indexOf(to), 0, r); did.push(`${who} moved ${S.at.get(key(r, nameCol))}`);
      } else if (what === "colin" && S.cols.length < 7) {
        const c = id("c"), all = rnd() < 0.5; S.cols.splice(int(S.cols.length + 1), 0, c);
        if (H) type(H, c, `${who} column ${++k}`);
        for (const r of items()) if (all || rnd() < 0.3) type(r, c, `${who}${one(["H", "L", "X"])}`);
        did.push(`${who} put in a column`);
      } else if (what === "colout" && S.cols.length > 3) {
        const c = one(S.cols.filter((x) => x !== nameCol && x !== cols[1] && x !== cols[4])); if (!c) continue;
        S.cols.splice(S.cols.indexOf(c), 1); did.push(`${who} took out the column ${words[cols.indexOf(c)] ?? c}`);
      } else if (what === "colmove" && S.cols.length > 2) {
        const c = one(S.cols); S.cols.splice(S.cols.indexOf(c), 1); S.cols.splice(int(S.cols.length + 1), 0, c); did.push(`${who} moved the column ${words[cols.indexOf(c)] ?? c}`);
      } else if (what === "gap") { S.rows.splice(int(S.rows.length + 1), 0, id("r")); did.push(`${who} put in an empty row`);
      } else if (what === "gapcol") { S.cols.splice(int(S.cols.length + 1), 0, id("c")); did.push(`${who} put in an empty column`);
      } else if ((what === "twin" || what === "same") && list.length > 2) {
        const from = one(list), r = what === "twin" ? id("r") : one(list), only = what === "same" && rnd() < 0.5 ? one(S.cols) : null;
        if (what === "twin") S.rows.splice(S.rows.indexOf(one(list)), 0, r);
        for (const c of S.cols) if (only == null || c === only) { const v = S.at.get(key(from, c)), own = v != null && typeof v === "object" ? { ...v, row: r } : v; if (own == null) S.at.delete(key(r, c)); else S.at.set(key(r, c), own); }
        did.push(`${who} ${what === "twin" ? "put in" : "typed over"} a row as ${S.at.get(key(from, nameCol))}`);
      } else if (what === "wipe" && list.length > 2) {
        const r = one(list); did.push(`${who} cleared the row of ${S.at.get(key(r, nameCol))}`); for (const c of S.cols) { S.at.delete(key(r, c)); set.delete(key(r, c)); }
      }
    }
    // the total over all the rows there are, as either of them would leave it
    return { S, set, did };
  }
  const his = beside ? works("he", 2, 1, ["insert"]) : works("he", 2, int(5) * !alone, kinds), hers = works("she", 1, 1 + int(6), kinds);
  const base = model(start), file = model(hers.S), live = model(his.S);
  const cmp = compareValues(base, file), r = takeOps(cmp, file, live, undefined, base);
  const wrong = [], after = structuredClone(live);
  try { applySheetOps(after, r.ops); } catch (e) { wrong.push(`the edit is refused: ${e.message}`); }

  // the result's lines by who they are: his, with hers put in where the ops say
  const R = [...his.S.rows], C = [...his.S.cols], put = r.placed;
  // (a column he put in and wrote nothing in is nowhere in the sheet)
  while (C.length && !his.S.rows.some((r2) => his.S.at.get(key(r2, C.at(-1))) != null)) C.pop();
  for (const o of r.ops) { const L = o.op.startsWith("rows") ? R : C, n = o.at - 1; if (o.op.endsWith(".insert")) { while (L.length < n) L.push(null); L.splice(n, 0, ...Array(o.count).fill(null)); } }
  const said = new Set(r.apart.flatMap((x) => x.cells)), clash = new Set(r.clash.map((x) => x.split(" ")[0]));
  const theirRow = (a) => hers.S.rows[parseAddr(a).r], theirCol = (a) => hers.S.cols[parseAddr(a).c];
  // a row or a column of hers that wasn't here gets its name from the first cell of hers put in it
  for (const p of put) { const at = parseAddr(p.at); while (R.length <= at.r) R.push(null); while (C.length <= at.c) C.push(null); R[at.r] ??= theirRow(p.from); C[at.c] ??= theirCol(p.from); }
  // a row she took out that he never touched, typed over with one of hers: that one
  { const from = new Map(); for (const p of put) { const i = parseAddr(p.at).r; (from.get(i) || from.set(i, new Set()).get(i)).add(theirRow(p.from)); }
    for (const [i, list] of from) if (list.size === 1 && R[i] !== [...list][0] && !hers.S.rows.includes(R[i]) && !his.S.cols.some((c) => his.set.has(key(R[i], c)))) R[i] = [...list][0]; }
  // and a column the same way
  { const from = new Map(); for (const p of put) { const i = parseAddr(p.at).c; (from.get(i) || from.set(i, new Set()).get(i)).add(theirCol(p.from)); }
    for (const [i, list] of from) if (list.size === 1 && C[i] !== [...list][0] && !hers.S.cols.includes(C[i]) && start.cols.includes(C[i])) C[i] = [...list][0]; }
  // a column of hers put in beside the one he has now, which reads otherwise: his stays as he has it
  C.forEach((c, i) => { if (c != null && C.indexOf(c) !== C.lastIndexOf(c) && !put.some((p) => parseAddr(p.at).c === i)) C[i] = `his ${c}`; });
  // a row of hers put in whole, while the one it may have been stays as he has it, as a question
  const asIs = new Set(r.apart.flatMap((x) => x.here.map((h) => (/^row (\d+)$/.test(h.at) ? his.S.rows[Number(h.at.slice(4)) - 1] : null))));
  // (which of several alike in the columns they both still have it was, nobody can say)
  const alike = (r2) => JSON.stringify(start.cols.filter((c) => hers.S.cols.includes(c) && his.S.cols.includes(c)).map((c) => { const v = start.at.get(key(r2, c)) ?? null; return typeof v === "object" ? null : v; }));
  for (const r2 of [...asIs]) if (start.rows.includes(r2)) for (const x of start.rows) if (alike(x) === alike(r2)) asIs.add(x);
  R.forEach((r2, i) => { if (r2 != null && asIs.has(r2) && R.indexOf(r2) !== R.lastIndexOf(r2) && !put.some((p) => parseAddr(p.at).r === i)) R[i] = `his ${r2}`; });
  const outAt = { rows: [], cols: [] };
  for (const o of r.ops) if (o.op.endsWith(".delete")) { const L = o.op.startsWith("rows") ? R : C; outAt[o.op.slice(0, 4)].push(...L.splice(o.at - 1, o.count)); }

  const value = (S, set, r2, c) => (set.has(key(r2, c)) ? set.get(key(r2, c)) : start.at.get(key(r2, c)));
  const cells = after.sheets.s1.cells, got = (i, k) => { const x = cells[addr(i, k)]; return x == null ? null : x.f ?? x.v ?? null; };
  const inHers = new Set(hers.S.rows), inHersC = new Set(hers.S.cols), inHis = new Set(his.S.rows), inHisC = new Set(his.S.cols);
  const askedRow = new Set(), askedCol = new Set();
  for (const a of said) { const p = parseAddr(a); askedRow.add(hers.S.rows[p.r]); askedCol.add(`${hers.S.rows[p.r]}/${hers.S.cols[p.c]}`); }
  const askedOut = r.apart.filter((x) => !x.cells.length).length;
  // a row here named in a question
  const named = new Set(r.apart.flatMap((x) => x.here.map((h) => (/^row (\d+)$/.test(h.at) ? his.S.rows[Number(h.at.slice(4)) - 1] : null))));
  // a row she typed something else over in every column she still has is one taken out and one put in
  const another = (r2) => start.rows.includes(r2) && hers.S.cols.every((c) => { const was = start.at.get(key(r2, c)), is = hers.S.at.get(key(r2, c)); return (was ?? null) === null || typeof was === "object" || was !== is; });
  let checked = 0;
  const nameOf = (r2) => value(hers.S, hers.set, r2, cols[0]) ?? value(his.S, his.set, r2, cols[0]) ?? r2;
  const want = new Map();      // row id -> what each column should hold
  const expect = (r2, c) => {
    const k = key(r2, c), h = hers.set.has(k), m = his.set.has(k), sent = start.at.get(k);
    // a column he took out that she had changed, back as one of hers
    if (!inHisC.has(c) && start.cols.includes(c)) return { v: inHers.has(r2) ? (h ? hers.set.get(k) : sent) : null };
    if (C.includes(`his ${c}`)) return { v: inHers.has(r2) ? (h ? hers.set.get(k) : sent) : null };
    if (R.includes(`his ${r2}`)) return { v: inHersC.has(c) ? (h ? hers.set.get(k) : sent) : null };
    return h && inHersC.has(c) && inHers.has(r2) ? { v: hers.set.get(k), hers: true, his: m ? his.set.get(k) : undefined, sent } : { v: m ? his.set.get(k) : sent };
  };
  const problems = [];
  R.forEach((r2, i) => {
    if (r2 == null) return;
    if (r2.startsWith("his ")) { C.forEach((c, k) => { const v = c == null ? null : his.S.at.get(key(r2.slice(4), c.replace("his ", ""))) ?? null; if (inHisC.has(c) && typeof v !== "object" && got(i, k) !== v) problems.push([null, `a row in question isn't as he had it (${nameOf(r2.slice(4))})`]); }); return; }
    if (!inHers.has(r2) && inHis.has(r2) && start.rows.includes(r2)) {
      // she took it out and it is still here: fine when it was said (he changed it), or when he took out one just like it
      // (then it is that one); else hers was lost
      if (!askedOut && !named.has(r2) && !r.kept.some((k) => k.includes("no row here is that one")) && !start.rows.some((x) => x !== r2 && !inHis.has(x) && alike(x) === alike(r2))) problems.push([r2, `a row she took out is still here, and nothing says so (${nameOf(r2)})`]);
    }
    C.forEach((c, k) => {
      if (c == null) return;
      if (c.startsWith("his ")) { const v = his.S.at.get(key(r2, c.slice(4))) ?? null; checked++; if (typeof v !== "object" && got(i, k) !== v) problems.push([null, `his own column isn't as he had it (${nameOf(r2)})`]); return; }
      const w = expect(r2, c), g = got(i, k); checked++;
      if (w.v != null && typeof w.v === "object") return;          // formulas: below
      if (g == null && !inHersC.has(c) && another(r2)) return;
      if (g === (w.v ?? null)) return;
      const asked = askedCol.has(key(r2, c));
      if (w.hers && asked && (g === (w.his ?? w.sent ?? null))) return;     // hers is a question, his stands
      problems.push([r2, `${w.hers ? "her figure isn't on her row" : "a cell nobody changed so"} (${nameOf(r2)}, ${words[cols.indexOf(c)] ?? c}): ${JSON.stringify(g)}, not ${JSON.stringify(w.v ?? null)}`]);
      return;
    });
  });
  // his rows all there, but for those she took out that he hadn't touched
  const have = new Set(R), touched = (r2) => his.S.cols.some((c) => his.set.has(key(r2, c)));
  for (const r2 of his.S.rows) if (!have.has(r2)) { if (!start.rows.includes(r2) || inHers.has(r2)) problems.push([r2, `a row of his is gone (${nameOf(r2)})`]); else if (touched(r2)) problems.push([r2, `a row he changed is gone, and nothing asked (${nameOf(r2)})`]); }
  const haveC = new Set(C);
  for (const c of his.S.cols) if (!haveC.has(c) && (!start.cols.includes(c) || inHersC.has(c)) && his.S.rows.some((r2) => his.S.at.get(key(r2, c)) != null)) problems.push([null, `a column of his is gone (${words[cols.indexOf(c)] ?? c})`]);
  for (const c of his.S.cols) if (!haveC.has(c) && start.cols.includes(c) && !inHersC.has(c)) for (const r2 of his.S.rows) if (his.set.has(key(r2, c)) && his.set.get(key(r2, c)) !== start.at.get(key(r2, c)) && (inHers.has(r2) || !start.rows.includes(r2))) { problems.push([null, `a column he wrote in is gone, and nothing asked (${words[cols.indexOf(c)] ?? c})`]); break; }
  // hers all there or said
  for (const r2 of hers.S.rows) if (!start.rows.includes(r2) && !have.has(r2) && !askedRow.has(r2)) problems.push([r2, `a row she put in is nowhere (${nameOf(r2)})`]);
  for (const c of hers.S.cols) if (!start.cols.includes(c) && !haveC.has(c) && hers.S.rows.some((r2) => hers.set.has(key(r2, c)) && !askedCol.has(key(r2, c)))) problems.push([null, "a column she put in is nowhere"]);
  for (const [k, v] of hers.set) { const [r2, c] = k.split("/"); if (!inHers.has(r2) || !inHersC.has(c) || typeof v === "object") continue; if ((!have.has(r2) || !haveC.has(c)) && !askedCol.has(k)) problems.push([r2, `what she typed is nowhere (${nameOf(r2)}, ${v})`]); }

  // Which row is which is only in here, not in the sheet: when all its rows read, over every column, as they should all
  // together (one of hers typed over one she took out, two alike that changed places), nothing is on a wrong row.
  if (problems.length && problems.every(([r2]) => r2 != null)) {
    const plain = (v) => (v != null && typeof v === "object" ? "f" : v ?? null), text = (r2, f) => JSON.stringify(C.map((c, k) => (c == null ? null : f(r2, c, k))));
    const is = R.flatMap((r2, i) => (r2 != null && !r2.startsWith("his ") ? [text(r2, (_, c, k) => (typeof got(i, k) === "string" && got(i, k)[0] === "=" ? "f" : got(i, k)))] : [])).sort().join("\n");
    const be = [...his.S.rows.filter((r2) => !start.rows.includes(r2) || inHers.has(r2) || named.has(r2)), ...hers.S.rows.filter((r2) => !start.rows.includes(r2) && (have.has(r2) || !askedRow.has(r2) || put.some((p) => theirRow(p.from) === r2)))].map((r2) => text(r2, (_, c) => { if (c.startsWith("his ")) return plain(his.S.at.get(key(r2, c.slice(4)))); const w = expect(r2, c); return plain(w.hers && askedCol.has(key(r2, c)) ? w.his ?? w.sent : w.v); })).sort().join("\n");
    if (is === be) problems.length = 0;
  }
  wrong.push(...problems.map(([, w]) => w));

  // a cell of his that hers went over was said first
  for (const p of put) { const k = key(theirRow(p.from), theirCol(p.from)); if (his.set.has(k) && inHis.has(theirRow(p.from)) && p.was && p.was.v !== p.cell?.v && p.was.v === his.set.get(k) && !clash.size) wrong.push(`hers went over his without a word (${k})`); }
  // the formulas: each reads its own row, and the total every row there is that either of them counted
  const at = new Map(R.map((r2, i) => [r2, i])), colAt = new Map(C.map((c, k) => [c, k]));
  if (times && colAt.has(cols[4]) && colAt.has(cols[1])) R.forEach((r2, i) => { const g = got(i, colAt.get(cols[4])); if (body.includes(r2) && typeof g === "string" && g !== `=${addr(i, colAt.get(cols[1]))}*1.21`) wrong.push(`the VAT of ${nameOf(r2)} reads another cell: ${g} on row ${i + 1}`); });
  if (TOTAL && at.has(TOTAL) && colAt.has(cols[0]) && colAt.has(cols[1])) {
    const g = got(at.get(TOTAL), colAt.get(cols[1])), m = /^=SUM\([A-Z]+(\d+):[A-Z]+(\d+)\)$/.exec(g || ""), hisSum = his.S.at.get(key(TOTAL, cols[1]));
    if (hisSum) {
      const inside = (S) => { const on = body.map((x) => S.rows.indexOf(x)).filter((x) => x >= 0); return new Set(on.length ? S.rows.slice(Math.min(...on), Math.max(...on) + 1) : []); };
      const count = new Set([...inside(hers.S), ...inside(his.S)]);
      if (m) for (const r2 of R) if (count.has(r2)) { const n = at.get(r2) + 1; if ((n < +m[1] || n > +m[2]) && !r.apart.some((x) => x.why === "count" || x.why === "formula")) wrong.push(`the total leaves out ${nameOf(r2)}: ${g}, row ${n}`); }
      if (m && at.get(TOTAL) + 1 >= +m[1] && at.get(TOTAL) + 1 <= +m[2]) wrong.push(`the total counts itself: ${g}`);
    }
  }
  if (alone) {       // (then nothing else needs asking of it)
    wrong.length = 0;
    const cells = (m) => Object.entries(m.sheets.s1.cells).filter(([, x]) => x.f != null || (x.v ?? "") !== "").map(([a, x]) => `${a} ${x.f ?? x.v}`).sort();
    const is = cells(after), be = cells(file), off = [...be.filter((x) => !is.includes(x)).map((x) => `not ${x}`), ...is.filter((x) => !be.includes(x))];
    const stays = r.kept.some((x) => /the order here stays/.test(x)) && hers.did.some((x) => /sorted|moved|a row as/.test(x));
    if (stays) {
      const lines = (m) => { const o = new Map(); for (const [a, x] of Object.entries(m.sheets.s1.cells)) if (x.f != null || (x.v ?? "") !== "") { const p = parseAddr(a); (o.get(p.r) || o.set(p.r, []).get(p.r)).push([p.c, x.f != null ? "f" : x.v]); } return [...o.values()].map((r2) => JSON.stringify(r2.sort((x, y) => x[0] - y[0]))).sort(); };
      const x = lines(after), y = lines(file);
      if (x.join() !== y.join()) wrong.push(`he did nothing, and these aren't her rows: ${x.filter((t) => !y.includes(t)).slice(0, 3).join("; ")} instead of ${y.filter((t) => !x.includes(t)).slice(0, 3).join("; ")}, ${x.length} for ${y.length}`);
    } else if (off.length) wrong.push(`he did nothing, and it isn't her file: ${off.slice(0, 6).join(", ")}`);
    // (a total over rows that don't stand together in the order here can be a question)
    if (r.apart.some((x) => !stays || x.line !== "cell") || r.clash.length) wrong.push("he did nothing, and she is asked something");
  }
  if (beside) {
    const read = (m) => { const o = []; for (const [a, x] of Object.entries(m.sheets.s1.cells)) { const p = parseAddr(a), v = x.f != null ? "f" : x.v ?? ""; if (v !== "") (o[p.r] ||= [])[p.c] = v; } return Array.from(o, (r2) => JSON.stringify((r2 || []).filter((v) => v != null))); };
    const is = read(after).filter((t) => !t.includes("New he")), be = read(file), k = be.findIndex((t, i) => t !== is[i]);
    if (!r.apart.length && is.join() !== be.join()) wrong.push(`he put in one row, and the others aren't as in her file: ${is[k < 0 ? be.length : k]}, not ${be[k]}`);
  }
  // an agent's edit of it makes the same sheet
  const plan = agentPlan(r.ops, live);
  if (plan) {
    const by = structuredClone(live), words = (m) => JSON.stringify(Object.entries(m.sheets.s1.cells).filter(([, x]) => x.f != null || (x.v ?? "") !== "").map(([a, x]) => [a, x.f ?? x.v]).sort((x, y) => (x[0] < y[0] ? -1 : 1)));
    applySheetOps(by, plan);
    if (words(by) !== words(after)) wrong.push(`an agent's edit makes another sheet than Take all: ${JSON.stringify(plan).slice(0, 400)}`);
  }
  // taken once, nothing of it is left to take but what was a question (a column she took out that a row in question still
  // had something in can go once that row is certain)
  if (!wrong.length) { const again = takeOps(compareValues(base, file), file, after, undefined, base); const colAsked = r.apart.some((x) => x.line === "column" && x.why === "out"); if (again.ops.some((o) => /delete|sheet/.test(o.op) && !(colAsked && o.op === "cols.delete")) || again.placed.some((p) => !said.has(p.from)) || (!colAsked && again.ops.length && !again.placed.length)) wrong.push(`taken, and there is more to take: ${JSON.stringify(again.ops).slice(0, 300)}`); }
  const show = (m) => { const S = m.sheets.s1.cells, o = []; let nr = 0, nc = 0; for (const a of Object.keys(S)) { const p = parseAddr(a); nr = Math.max(nr, p.r + 1); nc = Math.max(nc, p.c + 1); } for (let i = 0; i < nr; i++) o.push(`    ${String(i + 1).padStart(2)} ${Array.from({ length: nc }, (_, k) => String(S[addr(i, k)]?.f ?? S[addr(i, k)]?.v ?? "").padEnd(13)).join("|")}`); return o.join("\n"); };
  return { wrong, checked, taken: r.cells + r.lines, clash: r.clash.length, apart: r.apart.length, story: () => `  ${[...his.did, ...hers.did].join("; ")}\n  sent\n${show(base)}\n  hers\n${show(file)}\n  his\n${show(live)}\n  after\n${show(after)}\n  clash ${JSON.stringify(r.clash)}\n  apart ${JSON.stringify(r.apart)}\n  ops ${JSON.stringify(r.ops).slice(0, 600)}` };
}
