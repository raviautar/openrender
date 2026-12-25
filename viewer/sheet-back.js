// OpenRender sheets: taking what someone changed in an Excel file of this sheet (lib/sheets.mjs cameBack) into the sheet
// as it is now. Three states: the sheet as it went out, their file, and the sheet now. A change of theirs goes where the
// row and the column it was made in are now, by what is in them (viewer/sheet-match.js), never by their number.
//
//   takeOps(cmp, file, live, pick?, base?) -> {ops, cells, lines, tabs, clash, placed, apart, kept, gone, there}
//     cmp: compareValues(what was written in the file, their file) (viewer/sheet-compare.js); file and live: {book, sheets};
//     base: the sheet as it went out (left out: the older one of cmp); pick(sid, r, c) on the file's cells: which to take, all when
//     not given (a line they took out: pick(sid, null, null, {row} or {col})).
//     clash: ["C3 on “Bank”"]: cells changed here too since it went out, that theirs would write over: ask first.
//     apart: what isn't certain, and so is never in ops: [{sid, tab, line, why, at, came, here: [{at, says}], cells: [the
//       file's addresses]}] (apartLine says one in words). A changed row that could be any of several, a row or a column
//       that isn't here any more, one they took out that was changed here since, a formula that reads such cells.
//     kept: what they did that isn't taken, in words (their order of the rows, a tab they took out).
//     gone: the rows and columns here that go, in words;
//     placed: [{sid, tab, at, cell, was, from}]: each cell taken, at its address once the ops ran; was: what is there now;
//     there: how many of their changes the sheet has already.
//     where(sid, r, c) -> the address here of a cell of the file, null when it has no place here (yet).
//   One of theirs that is in the sheet already is in none of these but there: so once all of it was taken, by whoever and
//   in as many times as it took, ops and apart are empty.
//
//   agentPlan(ops, live) -> the same edit in the ops an agent's edit_sheet takes, by tab name; null when it is too long.
//   writtenIn(sent, out) -> the sheet as it is written in the file: sent with what went out otherwise (lib/sheets.mjs
//     keepSent): a formula Excel hasn't got as its value, a long tab name cut short. out: {names, cells}, or nothing.

import { addr, colName, parseAddr, refRange, rewriteRefs, refTokenText, inBook } from "./sheet-formula.js";
import { formatValue, parseInput } from "./sheet-format.js";
import { matchBooks, comparer, formulaOf, blank, spans, namesOf } from "./sheet-match.js";

const same = (x, y) => (x ?? null) === (y ?? null) || JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
const lineOf = (X, i) => (i < X.nA ? X.a2b[i] : i - X.nA + X.nB);
// The same cells at the same addresses, whatever they look like.
const asSent = (S, L) => { const full = (x) => Object.entries(x.cells || {}).filter(([, c]) => !blank(c)), p = full(S); return p.length === full(L).length && p.every(([a, c]) => { const d = L.cells[a]; return !blank(d) && same(c.f, d.f) && (c.f != null || same(c.v, d.v)) && same(c.note, d.note) && same(c.link, d.link); }); };
const asItIs = (X) => { const n = Math.max(X.nA, X.nB), to = Int32Array.from({ length: n }, (_, i) => i); return { ...X, nA: n, nB: n, a2b: to, b2a: to.slice(), onlyA: [], onlyB: [], moved: 0, sorted: false, groupA: new Map(), groupB: new Map(), groups: [], straight: true }; };
const usedOf = (S) => { let r = -1, c = -1; for (const a of Object.keys(S?.cells || {})) { const p = parseAddr(a); if (p) { r = Math.max(r, p.r); c = Math.max(c, p.c); } } return { r, c }; };

// A cell as it reads: a date as a date, not as the number under it.
export function cellSays(cell, locale) {
  if (blank(cell)) return "empty";
  if (cell.f != null) return String(cell.f);
  if (typeof cell.v === "number" && cell.fmt && cell.fmt !== "General") { try { return formatValue(cell.v, cell.fmt, locale).text; } catch {} }
  return cell.v == null || cell.v === "" ? "empty" : String(cell.v);
}
const cut = (t, n = 40) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const rowSays = (row, locale) => { const list = [...(row || [])].sort((p, q) => p[0] - q[0]).filter(([, x]) => !blank(x)).map(([, x]) => cut(cellSays(x, locale))); return list.length ? list.slice(0, 6).join(", ") + (list.length > 6 ? ", …" : "") : "empty"; };

// One of `apart` in words.
export function apartLine(x) {
  const here = x.here.map((h) => `${h.at} (${h.says})`), theirs = `${x.at} in their file (${x.came})`;
  const said = x.why === "which" ? `${x.came ? theirs : `They took out ${x.at}`}: not certain which ${x.line} here it is${here.length ? `, ${here.join(" or ")}` : ""}`
    : x.why === "gone" ? `${theirs}: that ${x.line} isn't here any more`
    : x.why === "column" ? `${theirs}: not certain which columns here its cells go in`
    : x.why === "over" ? `They took out ${x.at}, or typed something else over it: ${here.join("")} stays`
    : x.why === "out" ? `They took out ${x.at}: it was changed here since${here.length ? `, ${here.join(" and ")}` : ""}`
    : x.why === "count" ? `${here.join("")} may not count the rows they put in, as theirs does`
    : `${theirs}: it reads cells that can't be matched for certain with the ones here`;
  return `On “${x.tab}”: ${said}`;
}

export function takeOps(cmp, file, live, pick = () => true, base = null) {
  return inBook(namesOf(base || cmp.match.a, file, live), () => takeAll(cmp, file, live, pick, base));
}
function takeAll(cmp, file, live, pick, base) {
  const sent = base || cmp.match.a, theirs = cmp.match, mine = matchBooks(sent, live), locale = live.book.locale;
  const out = { cells: 0, lines: 0, tabs: 0, clash: [], placed: [], apart: [], kept: [], gone: [], there: 0 };
  // the tabs by their name here; idHere: a tab they put in that is here already, under an id of its own
  // asTheirs: a tab that reads just as in their file
  const asTheirs = new Set(), T = new Map(), nameNow = new Map(live.book.sheets.map((s) => [s.id, s.name])), idHere = new Map(), added = [];

  // the tabs they put in: each with a name of its own here
  for (const t of cmp.tabs) if (t.only === "newer") {
    const S = file.sheets[t.sid];
    const words = (x) => Object.entries(x?.cells || {}).filter(([, c]) => !blank(c)).map(([a, c]) => `${a}=${c.f != null ? `f${formulaOf(c.f).skel}` : `${typeof c.v}${c.v}`}${c.note != null || c.link != null ? JSON.stringify([c.note, c.link]) : ""}`).sort().join("\n");
    const own = live.book.sheets.find((s) => !sent.sheets[s.id] && ![...idHere.values()].includes(s.id) && words(live.sheets[s.id]) === words(S));
    if (own) { out.there++; idHere.set(t.sid, own.id); nameNow.set(t.sid, own.name); continue; }
    const used = new Set([...nameNow.values()].map((n) => n.toLowerCase()));
    let name = t.name;
    for (let k = 2; used.has(name.toLowerCase()); k++) name = `${t.name} ${k}`;
    const cells = Object.keys(S.cells).map(parseAddr).filter(Boolean);
    if (!(cells.length ? cells : [{ r: 0, c: 0 }]).some((p) => pick(t.sid, p.r, p.c))) continue;
    nameNow.set(t.sid, name);
    added.push({ sid: t.sid, tab: t.name, name, S });
  }

  // each line of their file and the line here it is, as far as the two compares say; put right tab by tab below
  const lines = new Map();
  const axis = (to, n, X, Y) => { const a = { nA: to.length, nB: n, a2b: to, b2a: new Int32Array(n).fill(-1), blankB: Y.blankB, sorted: X.sorted || Y.sorted, moved: X.moved + Y.moved }; to.forEach((j, i) => { if (j >= 0 && j < n) a.b2a[j] = i; }); return a; };
  for (const t of cmp.tabs) {
    if (t.only === "older") { if (nameNow.has(t.sid)) out.kept.push(`Their file has no tab “${t.name}”: it stays here`); continue; }
    if (t.only) continue;
    const F = theirs.tabs.get(t.sid);
    let N = mine.tabs.get(t.sid);
    if (!F) continue;
    // still: nothing here changed since it went out, so every line is where it was, and what comes out is their file
    const still = !!N && asSent(sent.sheets[t.sid], live.sheets[t.sid]);
    if (still) N = { ...N, rows: asItIs(N.rows), cols: asItIs(N.cols), cells: [] };
    if (!N) { if (F.cells.length || F.rows.onlyB.length || F.cols.onlyB.length) out.apart.push({ sid: t.sid, tab: t.name, line: "tab", why: "gone", at: `The tab “${t.name}”`, came: F.cells.length === 1 ? "a cell changed" : `${F.cells.length} cells changed`, here: [], cells: F.cells.map((d) => addr(d.rn, d.cn)) }); continue; }
    // all of theirs is in it already, cell for cell
    if (asSent(file.sheets[t.sid], live.sheets[t.sid])) { out.there += F.cells.length + ["rows", "cols"].reduce((n, k) => n + F[k].onlyA.length + F[k].onlyB.length, 0); asTheirs.add(t.sid); continue; }
    if (t.sorted || t.moved) out.kept.push(`They ${t.sorted ? "sorted the rows" : "moved rows"} on “${t.name}”: the order here stays as it is`);
    if (F.cols.moved) out.kept.push(`They moved columns on “${t.name}”: the order here stays as it is`);
    const L = { sid: t.sid, tab: nameNow.get(t.sid), F, N, still, rowTo: Int32Array.from(F.rows.b2a, (x) => (x < 0 ? -1 : lineOf(N.rows, x))), colTo: Int32Array.from(F.cols.b2a, (c) => (c < 0 ? -1 : lineOf(N.cols, c))) };
    L.guess = { rows: L.rowTo.slice(), cols: L.colTo.slice() };
    L.again = () => { lines.set(t.sid, { rows: axis(L.rowTo, N.rows.nB, F.rows, N.rows), cols: axis(L.colTo, N.cols.nB, F.cols, N.cols) }); };
    L.again();
    T.set(t.sid, L);
  }
  const equal = comparer(file, live, lines, idHere);
  for (const L of T.values()) lookAt(L);

  // Which of their changes can be placed for certain on a tab, and where the lines they put in go.
  function lookAt(W) {
    const { sid, tab, F, N, still, rowTo, colTo } = W, R = F.rows, C = F.cols, NR = N.rows, NC = N.cols, theirRow = (y) => F.B.rows[y], hereRow = (z) => N.B.rows[z];
    const eq = (y, n, z, l) => equal(sid, y, n, theirRow(y)?.get(n), z, l, hereRow(z)?.get(l));

    // a column of theirs that is in the sheet already, or in part (some of its cells taken): all it has here is theirs
    // (looked for among those that are nobody else's: put in here since, or one that went out and has no column in their file)
    const newCols = C.onlyB.filter((n) => !C.blankB.has(n)), myCols = new Set(NC.onlyB.filter((l) => !NC.blankB.has(l))), startedCols = new Set();
    const free = new Set([...myCols, ...C.onlyA.map((c) => lineOf(NC, c)).filter((l) => l >= 0 && !NC.blankB.has(l)), ...NC.groupB.keys()]);
    // (told by the rows that are certain; where none is, by all it has here being in theirs)
    const words = (x) => (x.f != null ? `f${formulaOf(x.f).skel}` : `${typeof x.v}:${x.v}`) + (x.note != null || x.link != null ? `\u0002${JSON.stringify([x.note, x.link])}` : ""), sure = (y) => rowTo[y] >= 0 && !R.groupB.has(y) && !NR.groupA.has(R.b2a[y]);
    const alike = [], inPlace = (n, l) => { let p = n - 1, q = n + 1; while (p >= 0 && colTo[p] < 0) p--; while (q < C.nB && colTo[q] < 0) q++; return (p < 0 || colTo[p] < l) && (q >= C.nB || colTo[q] > l); };
    if (!still) for (const n of newCols) for (const l of free) {
      let yes = 0, no = 0, more = 0, on = true;      // on: all it has here stands on the very rows, as far as they can be told
      for (let y = 0; y < rowTo.length && !no; y++) { if (!sure(y)) continue; const x = hereRow(rowTo[y])?.get(l), u = theirRow(y)?.get(n); if (blank(x)) { if (!blank(u)) more++; continue; } if (!blank(u) && words(u) === words(x)) yes++; else no++; }
      if (!yes && !no) { const left = new Map(); for (const row of F.B.rows) { const u = row?.get(n); if (!blank(u)) left.set(words(u), (left.get(words(u)) || 0) + 1); } for (const row of N.B.rows) { const x = row?.get(l); if (blank(x)) continue; const k = left.get(words(x)) || 0; if (k) yes++; else no++; left.set(words(x), k - 1); } }
      rowTo.forEach((z, y) => { const x = z < 0 ? null : hereRow(z)?.get(l), u = theirRow(y)?.get(n); if (!blank(x) && (blank(u) || words(u) !== words(x))) on = false; });
      if (yes && !no) alike.push([more, -yes, n, l, (inPlace(n, l) ? 2 : 0) + (on ? 1 : 0)]);
    }
    // (first where it stands in their file and on the rows it is on there; then all of it here, then one that can be only
    // one, so that of two columns with a cell in each both find theirs)
    for (let left = alike; left.length;) {
      const many = (k, x) => left.filter((p) => p[k] === x).length, ways = new Map(left.map((p) => [p, p[0] ? Math.min(many(2, p[2]), many(3, p[3])) : 0]));
      const [, , n, l] = left.reduce((p, q) => ((p[4] - q[4] || ways.get(q) - ways.get(p) || q[0] - p[0] || q[1] - p[1]) < 0 ? q : p));
      const was = colTo.indexOf(l);
      if (was >= 0) colTo[was] = -1;
      colTo[n] = l; startedCols.add(n); myCols.delete(l); free.delete(l);
      left = left.filter((p) => p[2] !== n && p[3] !== l);
    }
    if (startedCols.size) W.again();

    // their changes, by row; a row of theirs has one when a cell of it changed or it has something in a column they put in
    const hers = new Map(), news = new Set(newCols);
    for (const d of F.cells) (hers.get(d.rn) || hers.set(d.rn, new Map()).get(d.rn)).set(d.cn, d);
    const changedRow = (y) => hers.has(y) || (news.size > 0 && [...(theirRow(y)?.keys() || [])].some((n) => news.has(n)));

    const emptied = new Set();       // rows here that they cleared
    // nothing here changed, and an empty line of theirs stands where one with something in it did: that one, cleared
    if (still) {
      const stands = (X, to) => {
        const at = new Map(), got = [], open = (y) => (y >= 0 && y < to.length && to[y] < 0 && X.blankB.has(y) ? y : null);
        to.forEach((i, y) => { if (i >= 0) at.set(i, y); });
        for (const i of X.onlyA) { const y = X.blankA.has(i) ? null : open(i === 0 ? 0 : at.has(i - 1) ? at.get(i - 1) + 1 : -1) ?? open((at.get(i + 1) ?? 0) - 1); if (y != null) { to[y] = i; at.set(i, y); got.push([i, y]); } }
        return got;
      };
      const cleared = (y, n, x, c) => { const was = F.A.rows[x]?.get(c); if (!blank(was)) (hers.get(y) || hers.set(y, new Map()).get(y)).set(n, { ro: x, co: c, rn: y, cn: n, was, now: null }); };
      for (const [c, n] of stands(C, colTo)) R.b2a.forEach((x, y) => { if (x >= 0) cleared(y, n, x, c); });
      for (const [x, y] of stands(R, rowTo)) { emptied.add(x); colTo.forEach((c, n) => { if (c >= 0) cleared(y, n, x, c); }); }
    }

    // a row of theirs that is in the sheet already, word for word, wherever it is
    const settled = new Set(), claimed = new Set(), wide = [...Array(C.nB).keys()].filter((n) => colTo[n] >= 0 || (C.b2a[n] < 0 && !C.blankB.has(n)));       // (what is in a column that isn't here any more is a question of its own)
    const whole = (y, z) => z >= 0 && wide.every((n) => (colTo[n] < 0 ? blank(theirRow(y)?.get(n)) : eq(y, n, z, colTo[n])));
    const loose = [], nonBlank = (y) => !R.blankB.has(y);
    // whether row y of theirs may be row z here: not when that one is another row that went out, changed here to read the same
    const maybe = (y, z) => {
      const x = R.b2a[y], from = NR.b2a[z], near = NR.groupA.get(x);
      return x < 0 ? from < 0 || NR.groupB.has(z) : from === x || (near ? NR.groupB.get(z) === near : from < 0 && NR.a2b[x] < 0);
    };
    for (let y = 0; y < R.nB; y++) {
      if (!nonBlank(y) || still) continue;
      const ch = changedRow(y);
      // (one they didn't change holds the row it is here for certain; a guess holds it only when the words are the same)
      if (ch || NR.groupA.has(R.b2a[y]) ? whole(y, rowTo[y]) : rowTo[y] >= 0) { claimed.add(rowTo[y]); if (ch) settled.add(y); } else if (ch || R.b2a[y] < 0) loose.push(y);
    }
    if (loose.length) {
      const line = (get) => wide.map((n) => { const x = colTo[n] < 0 ? null : get(n); return blank(x) ? "" : words(x); }).join("\u0001"), at = new Map(), from = new Map();
      rowTo.forEach((z, y) => { if (z >= 0) from.set(z, y); });
      for (let z = 0; z < NR.nB; z++) if (!claimed.has(z) && hereRow(z) && !NR.blankB.has(z)) { const w = line((n) => hereRow(z).get(colTo[n])); (at.get(w) || at.set(w, []).get(w)).push(z); }
      let moved = false;
      for (const y of loose) {
        if (wide.some((n) => colTo[n] < 0 && !blank(theirRow(y)?.get(n)))) continue;
        const list = at.get(line((n) => theirRow(y)?.get(n))) || [], k = list.findIndex((z) => maybe(y, z));
        if (k < 0) continue;
        const [z] = list.splice(k, 1);
        if (from.has(z) && from.get(z) !== y) rowTo[from.get(z)] = -1;
        rowTo[y] = z; from.set(z, y); claimed.add(z); settled.add(y); moved = true;
      }
      if (moved) W.again();
    }
    // a row they put in that is here in part (some of its cells taken): under the row it goes under, before the next one
    const started = new Set();
    for (const y of R.onlyB) {
      if (!nonBlank(y) || settled.has(y) || still) continue;
      // (the rows over it that are only a guess may be this very one)
      const near = [];
      let p = y - 1;
      for (; p >= 0; p--) if (rowTo[p] >= 0) { if (sure(p) || claimed.has(rowTo[p])) break; near.push(rowTo[p] + 1, rowTo[p]); }
      { let q = y + 1; while (q < R.nB && rowTo[q] < 0) q++; const from = (p >= 0 ? rowTo[p] : -1) + 1, to = q < R.nB && rowTo[q] > from ? Math.min(rowTo[q], from + 100) : from + 1; for (let z = from; z < to; z++) near.push(z); }
      for (const z of near) {
        const row = hereRow(z);
        if (claimed.has(z) || !row || NR.blankB.has(z) || (NR.b2a[z] >= 0 && !NR.groupA.has(NR.b2a[z]))) continue;
        const filled = [...row].filter(([, x]) => !blank(x));
        if (!filled.length || !filled.every(([l]) => { const n = colTo.indexOf(l); return n >= 0 && eq(y, n, z, l); })) continue;
        const was = rowTo.indexOf(z);
        if (was >= 0) rowTo[was] = -1;
        rowTo[y] = z; claimed.add(z); started.add(y);
        break;
      }
    }
    if (started.size) W.again();

    // what he changed here since: rows and columns with a cell that is neither as it went out nor as theirs
    const his = new Set(), hisCols = new Set(), hisCell = new Set(), rowOf = new Map(), colOf = new Map();
    rowTo.forEach((z, y) => { if (z >= 0) rowOf.set(z, y); }); colTo.forEach((l, n) => { if (l >= 0) colOf.set(l, n); });
    for (const d of N.cells) {
      const y = rowOf.get(d.rn), n = colOf.get(d.cn);
      if (y != null && n != null && eq(y, n, d.rn, d.cn)) continue;
      his.add(d.ro); hisCols.add(d.co); hisCell.add(d.rn * 16384 + d.cn);
    }
    if (myCols.size) NR.a2b.forEach((z, x) => { if (z >= 0 && [...myCols].some((l) => !blank(hereRow(z)?.get(l)))) his.add(x); });
    const herRows = new Set([...settled, ...started].map((y) => rowTo[y]));
    for (const z of NR.onlyB) for (const [l, x] of hereRow(z) || []) {
      const c = NC.b2a[l];
      if (blank(x) || c < 0) continue;
      // (one that reads as theirs by now can still have something of his in a column they took out)
      const was = herRows.has(z) ? F.A.rows[R.b2a[rowOf.get(z)]]?.get(c) : null;
      if (!herRows.has(z) || (!colOf.has(l) && (blank(was) || words(was) !== words(x)))) hisCols.add(c);
    }

    // a column of theirs that isn't certain here; a guessed row with a change in one would be written over by half
    const gone = (n) => C.b2a[n] >= 0 && colTo[n] < 0, colVague = (n) => C.b2a[n] >= 0 && (gone(n) || ((C.groupB.has(n) || NC.groupA.has(C.b2a[n])) && hisCols.has(C.b2a[n])));
    const half = (y) => R.b2a[y] >= 0 && [...(hers.get(y)?.keys() || [])].some(colVague);
    // where a row that went out is here now, -1: it isn't (one they put in, in the sheet already, isn't that row)
    const stillAt = (x) => { const z = lineOf(NR, x), y = z < 0 ? null : rowOf.get(z); return y != null && R.b2a[y] < 0 ? -1 : z; };
    // a row of theirs paired with one here by a guess that somebody may have touched
    const touched = (g) => !!g?.a.length && g.a.some((x) => stillAt(x) < 0 || his.has(x)), shaky = (y) => touched(R.groupB.get(y)) || !!R.groupB.get(y)?.b.some(half) || touched(NR.groupA.get(R.b2a[y]));

    // rows with something here that their file can't show: in a column they took out that stays
    // (it stays when he wrote in it, or when a row may stay that has something in it)
    const more = new Set(), held = (g) => more.size > 0 && !!g?.a.some((x) => more.has(x));
    const mayStay = (z) => { const x = NR.b2a[z], y = rowOf.get(z); return still ? false : y != null ? shaky(y) || held(R.groupB.get(y)) || held(NR.groupA.get(R.b2a[y])) : (x < 0 || his.has(x) || NR.groupA.has(x) || R.groupA.has(x)); };
    // (a row that stays so can hold another such column, and that one more rows: until there is nothing new)
    for (let had = -1; had < more.size;) {
      had = more.size;
      const stays = C.onlyA.map((c) => [c, lineOf(NC, c)]).filter(([c, l]) => l >= 0 && !C.blankA.has(c) && (hisCols.has(c) || !pick(sid, null, null, { col: c }) || N.B.rows.some((row, z) => !blank(row?.get(l)) && mayStay(z)))).map(([, l]) => l);
      if (stays.length) NR.a2b.forEach((z, x) => { if (z >= 0 && stays.some((l) => !blank(hereRow(z)?.get(l)))) more.add(x); });
    }
    // certain where it is here: alone, or one of several that nobody touched here (then any of them will do)
    const calm = (x) => stillAt(x) >= 0 && !his.has(x) && !more.has(x);
    const calmHere = new Map(), sureHere = (x) => { const g = NR.groupA.get(x); if (!g) return true; if (!calmHere.has(g)) calmHere.set(g, g.a.length <= g.b.length && g.a.every(calm) && g.b.every((z) => NR.b2a[z] >= 0)); return calmHere.get(g); };
    const calmGroup = new Map(), safe = (g) => { if (still) return true; if (!calmGroup.has(g)) calmGroup.set(g, g.a.every((x) => calm(x) && sureHere(x)) && !g.b.some(half)); return calmGroup.get(g); };

    const ask = [], hereSays = (list) => [...new Set(list)].filter((z) => z >= 0 && hereRow(z)).sort((p, q) => p - q).slice(0, 4).map((z) => ({ at: `row ${z + 1}`, says: rowSays(hereRow(z), locale) }));
    const rowCells = (y) => (R.b2a[y] < 0 ? [...(theirRow(y)?.keys() || [])] : [...(hers.get(y)?.keys() || []), ...newCols.filter((n) => !blank(theirRow(y)?.get(n)))]).map((n) => addr(y, n));
    const vague = new Uint8Array(R.nB);        // rows of theirs that can't be told apart here: nothing is read from one alone
    const say = (y, why, zs) => { vague[y] = 1; rowTo[y] = -1; ask.push({ sid, tab, line: "row", why, at: `Row ${y + 1}`, came: rowSays(theirRow(y), locale), here: hereSays(zs), cells: rowCells(y) }); };
    // the rows here that those of a group may be: where each went, and any that aren't certain with them
    const may = (g) => g.a.flatMap((x) => [stillAt(x), ...(NR.groupA.get(x)?.b || [])]).filter((z) => !claimed.has(z) || g.b.some((y) => rowTo[y] === z));

    const goRows = [], blankIn = [], asks = [];
    for (let y = 0; y < R.nB; y++) {
      const x = R.b2a[y], g = R.groupB.get(y);
      if (settled.has(y)) { out.there++; continue; }
      if (!nonBlank(y)) { if (rowTo[y] < 0 && x < 0) blankIn.push(y); continue; }
      if ((g && g.a.length && !safe(g)) || (x >= 0 && !sureHere(x)) || (NR.groupA.has(x) && half(y))) vague[y] = 1;
      if (x < 0) { if (started.has(y)) continue; if (vague[y]) asks.push([y, "which", may(g)]); else if ([...theirRow(y).keys()].some((n) => colVague(n) && !gone(n))) asks.push([y, "column", []]); else goRows.push(y); continue; }
      if (!changedRow(y)) continue;
      if (vague[y]) asks.push([y, "which", g ? may(g) : NR.groupA.get(x).b]);
      else if (rowTo[y] < 0) asks.push([y, "gone", []]);
    }
    // (a row put in that has nowhere to go yet may be one of these typed over: then they stay)
    const homeless = asks.some(([, why]) => why === "column");
    const goneRows = [], ordered = !R.sorted && !R.moved && !NR.sorted && !NR.moved;
    const sayOut = (x, why, zs) => ask.push({ sid, tab, line: "row", why, at: `the row ${rowSays(F.A.rows[x], locale)}`, came: "", here: hereSays(zs), cells: [] });
    for (const x of R.onlyA) {
      const z = stillAt(x), g = R.groupA.get(x);
      // (it isn't here under these words: gone here too, or a row he has changed all of; then it stays, and that is said)
      if (z < 0) {
        if (R.blankA.has(x)) continue;
        // (or it is one here that he changed, and nobody can tell from which)
        const near = NR.groupA.get(x)?.b.filter((k) => !claimed.has(k) && !herRows.has(k)) || [];
        if (near.length && pick(sid, null, null, { row: x })) { sayOut(x, "which", near); continue; }
        out.there++; if (NR.onlyB.some((k) => !NR.blankB.has(k) && !herRows.has(k)) && pick(sid, null, null, { row: x })) out.kept.push(`They took out the row ${rowSays(F.A.rows[x], locale)} on “${tab}”: no row here is that one any more`);
        continue;
      }
      if (claimed.has(z) || (still && rowOf.has(z)) || (R.blankA.has(x) && (!ordered || hereRow(z))) || !pick(sid, null, null, { row: x })) continue;
      if (homeless && !R.blankA.has(x)) sayOut(x, "over", [z]);
      else if ((g && !safe(g)) || (more.has(x) && (R.sorted || R.moved) && R.onlyB.some(nonBlank))) sayOut(x, g && sureHere(x) ? "over" : "which", g && !sureHere(x) ? may(g) : [z]);
      else if (!sureHere(x)) sayOut(x, "which", NR.groupA.get(x).b);
      else if (his.has(x)) sayOut(x, "out", [z]);
      else goneRows.push(z);
    }
    for (const [y, why, zs] of asks) say(y, why, zs);

    // columns
    const goCols = [], colAsk = new Map(), goneCols = [];
    const colSays = (G, c) => { for (const row of G.rows) { const x = row?.get(c); if (!blank(x)) return cut(cellSays(x, locale)); } return "empty"; };
    const colHere = (l) => [{ at: `column ${colName(l)}`, says: colSays(N.B, l) }];
    const colItem = (n, why, l) => ({ sid, tab, line: "column", why, at: `Column ${colName(n)}`, came: colSays(F.B, n), here: l >= 0 ? colHere(l) : [], cells: [] });
    for (let n = 0; n < C.nB; n++) {
      const c = C.b2a[n];
      if (c < 0) { if (colTo[n] < 0 && (still || !C.blankB.has(n))) goCols.push(n); continue; }
      if (gone(n)) colAsk.set(n, colItem(n, "gone", -1));
      else if (colVague(n)) colAsk.set(n, colItem(n, "which", colTo[n]));
    }
    const bare = (c) => !F.A.rows.some((row, x) => !blank(row?.get(c)) && R.a2b[x] >= 0);
    // the rows here that are one of theirs for certain, and those that go
    const placed = new Set(rowTo), going = new Set(goneRows);
    for (const c of C.onlyA) {
      const l = lineOf(NC, c);
      if (still && colOf.has(l)) continue;
      // (an empty one she took out; not when something here stays that the file couldn't show)
      if (still && (C.blankA.has(c) || bare(c))) { if (pick(sid, null, null, { col: c }) && !N.B.rows.some((row, z) => !blank(row?.get(l)) && !going.has(z) && !emptied.has(z))) goneCols.push(l); continue; }
      if (C.blankA.has(c)) continue;
      if (l < 0 || colOf.has(l)) { out.there++; if (l < 0 && myCols.size && pick(sid, null, null, { col: c })) out.kept.push(`They took out the column ${colSays(F.A, c)} on “${tab}”: no column here is that one any more`); continue; }
      if (!pick(sid, null, null, { col: c })) continue;
      // nothing in it but on rows they took out: it was the rows, not the column
      if (bare(c)) continue;
      const left = N.B.rows.some((row, z) => !blank(row?.get(l)) && !placed.has(z) && !going.has(z));
      if (hisCols.has(c) || left) ask.push({ sid, tab, line: "column", why: "out", at: `the column ${colSays(F.A, c)}`, came: "", here: colHere(l), cells: [] });
      else goneCols.push(l);
    }

    // the lines they put in that are taken: each after the line before it, wherever that is here
    // (one with a cell that has somewhere to go)
    const goesIn = new Set(goCols), takenRows = goRows.filter((y) => [...theirRow(y).keys()].some((n) => pick(sid, y, n) && ((colTo[n] >= 0 && !colAsk.has(n)) || goesIn.has(n)))), isIn = new Set(takenRows);
    const takenCols = goCols.filter((n) => { for (let y = 0; y < R.nB; y++) if ((rowTo[y] >= 0 || isIn.has(y)) && (C.blankB.has(n) || !blank(theirRow(y)?.get(n))) && pick(sid, y, n)) return true; return false; });
    // an empty row put in, where the rows are still in the order they went out in: unless there is one there already
    if (ordered) for (const y of blankIn) { const z = y > 0 ? rowTo[y - 1] : -1; if ((still || (z >= 0 && rowTo[y + 1] === z + 1)) && pick(sid, y, null)) takenRows.push(y); }
    takenRows.sort((p, q) => p - q);
    const used = usedOf(live.sheets[sid]);
    const lay = (to, taken, last) => {
      const set = new Set(taken), after = [], inserts = [], put = new Map();
      let a = -1;
      for (let i = 0; i < to.length; i++) { if (to[i] >= 0) a = to[i]; else if (set.has(i)) after.push([a, i]); }
      after.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      // past everything the sheet has on that side: nothing to make room for
      after.forEach(([z, i], k) => { put.set(i, z + 1 + k); if (z < last) inserts.push(z + 1 + k); });
      const at = after.map(([z]) => z);
      // where a line of the sheet is once they are in
      const move = (z) => { let lo = 0, hi = at.length; while (lo < hi) { const m = (lo + hi) >> 1; if (at[m] < z) lo = m + 1; else hi = m; } return z + lo; };
      return { put, inserts, move, n: at.length };
    };
    const land = (to, X, total, alone, gone) => {
      const p = Int32Array.from(to, (z, i) => (z >= 0 ? X.move(z) : X.put.get(i) ?? -1)), n = total + X.n, img = new Int32Array(n + 1), fresh = new Int32Array(n + 1), isIn = new Uint8Array(n), isNew = new Uint8Array(n);
      p.forEach((v, i) => { if (v >= 0 && v < n) { isIn[v] = 1; if (X.put.has(i)) isNew[v] = 1; } });
      for (let i = 0; i < n; i++) { img[i + 1] = img[i] + isIn[i]; fresh[i + 1] = fresh[i] + isNew[i]; }
      const sum = (s) => (lo, hi) => { lo = Math.max(0, lo); hi = Math.min(n - 1, hi); return hi < lo ? 0 : s[hi + 1] - s[lo]; };
      // nothing here changed, and the lines that stay are theirs in their order: each line of theirs, and where it ends up
      const out = new Set(still ? gone.map(X.move) : []), stay = still ? [...Array(n).keys()].filter((v) => !out.has(v)) : [], exact = still && p.every((v, i) => v === stay[i]), before = new Int32Array(exact ? n + 1 : 0);
      if (exact) for (let v = 0; v < n; v++) before[v + 1] = before[v] + !out.has(v);
      const at = (i) => (i < stay.length ? stay[i] : i - stay.length + n), ends = (lo, hi) => [lo < n ? before[lo] : lo - n + stay.length, hi < n ? before[hi + 1] - 1 : hi - n + stay.length].join();
      return { to: p, nF: to.length, n, span: spans(p), img: sum(img), fresh: sum(fresh), move: X.move, total, alone, isNew: (i) => X.put.has(i), exact, at, ends };
    };
    const rows = lay(rowTo, takenRows, used.r), cols = lay(colTo, takenCols, used.c);
    Object.assign(W, { rows, cols, R: land(rowTo, rows, NR.nB, (y) => !vague[y], goneRows), C: land(colTo, cols, NC.nB, (n) => !colAsk.has(n), goneCols), ask, colAsk, goneRows, goneCols, hers, news, hisCell, settled, homeless: new Set(goRows.filter((y) => !isIn.has(y))), rowNew: new Set([...takenRows, ...started]) });
    W.exact = W.R.exact && W.C.exact;
  }

  // ---------- formulas: the cells they read, where those are once the lines are in

  const names = (m) => new Map(m.book.sheets.map((s) => [s.name.toLowerCase(), s.id])), fileSid = names(file), liveSid = names(live);
  // lines lo to hi of their file on one axis -> [lo, hi] here, or null when they aren't one block here
  const goes = (X, lo, hi) => {
    if (X.exact) return [X.at(lo), X.at(hi)];
    if (lo >= X.nF) return [lo - X.nF + X.n, hi - X.nF + X.n];
    if (lo === hi) return X.to[lo] < 0 || !X.alone(lo) ? null : [X.to[lo], X.to[lo]];
    const g = X.span(lo, hi);
    if (!g) return null;
    const end = hi >= X.nF ? hi - X.nF + X.n : g.hi;
    // (a row they put in outside the range, that lies among its rows here, is read too)
    let own = 0;
    for (let i = lo; i <= Math.min(hi, X.nF - 1) && X.img(g.lo, end) !== g.n; i++) if (X.isNew(i)) own++;
    return X.img(g.lo, end) === g.n || X.img(g.lo, end) - g.n === X.fresh(g.lo, end) - own ? [g.lo, end] : null;
  };
  const nowAt = (X, i) => (i < X.total ? X.move(i) : i - X.total + X.n);
  // a reference of theirs -> {sid, kind, r1, r2, c1, c2} here, or null
  const placeRef = (ref, sid) => {
    const s = ref.sheet == null ? sid : fileSid.get(ref.sheet.toLowerCase()), W = T.get(s);
    if (ref.sheetTo != null || !W) return s != null && !nameNow.has(s) ? null : { ...ref, sid: idHere.get(s) ?? s };
    const r = ref.kind === "cols" ? [ref.r1, ref.r2] : goes(W.R, ref.r1, ref.r2), c = ref.kind === "rows" ? [ref.c1, ref.c2] : goes(W.C, ref.c1, ref.c2);
    return r && c ? { sid: s, kind: ref.kind, r1: r[0], r2: r[1], c1: c[0], c2: c[1] } : null;
  };
  const writeRef = (tok, p, name) => {
    const [a, b] = tok.parts.map((x) => ({ ...x })), set = (x, r, c) => { if (x.r != null) x.r = r; if (x.c != null) x.c = c; };
    if (!b) set(a, p.r1, p.c1); else { const down = (a.r ?? 0) <= (b.r ?? 0), right = (a.c ?? 0) <= (b.c ?? 0); set(a, down ? p.r1 : p.r2, right ? p.c1 : p.c2); set(b, down ? p.r2 : p.r1, right ? p.c2 : p.c1); }
    return refTokenText({ ...tok, parts: b ? [a, b] : [a], ...(tok.sheet != null && name != null ? { sheet: name } : {}) });
  };
  const nameOf = (name) => { const s = name == null ? null : fileSid.get(name.toLowerCase()); return s == null ? name : nameNow.get(s) ?? name; };
  const refOf = (tok) => ({ sheet: tok.sheet, sheetTo: tok.sheetTo ?? null, kind: tok.kind, ...refRange(tok) });
  // their formula as it reads here, or null when it reads something that can't be placed
  function putFormula(text, sid) {
    let bad = false;
    const f = rewriteRefs(text, (tok) => {
      if (tok.sheetTo != null) return refTokenText({ ...tok, sheet: nameOf(tok.sheet), sheetTo: nameOf(tok.sheetTo) });
      const p = placeRef(refOf(tok), sid);
      if (!p) { bad = true; return undefined; }
      return writeRef(tok, p, nameOf(tok.sheet));
    });
    return bad ? null : f;
  }
  // A formula here, as it reads once the lines are in.
  const hereRef = (v, sid) => {
    const s = v.sheet == null ? sid : liveSid.get(v.sheet.toLowerCase()), W = v.sheetTo == null ? T.get(s) : null, h = { ...v, sid: s };
    if (W && v.kind !== "cols") { h.r1 = nowAt(W.R, v.r1); h.r2 = nowAt(W.R, v.r2); }
    if (W && v.kind !== "rows") { h.c1 = nowAt(W.C, v.c1); h.c2 = nowAt(W.C, v.c2); }
    return h;
  };
  // Theirs and the one here, reference by reference: "same" cells, "more" (theirs reads rows they put in that this one
  // leaves out; with: this one, reading those too), or "other".
  function weigh(theirF, hereF, sid) {
    const p = formulaOf(theirF), q = formulaOf(hereF);
    if (p.skel !== q.skel) return { is: "other" };
    let is = "same", exact = true;
    const got = p.refs.map((u, k) => {
      const v = q.refs[k], w = placeRef(u, sid), h = hereRef(v, sid), W = T.get(h.sid);
      if (!w || w.sid !== h.sid) { is = "other"; return null; }
      if (W && !W.exact) exact = false;
      if (W?.exact && u.sheetTo == null) { if (W.R.ends(h.r1, h.r2) !== W.R.ends(w.r1, w.r2) || W.C.ends(h.c1, h.c2) !== W.C.ends(w.c1, w.c2)) is = "other"; return h; }
      if (u.sheetTo != null || !W) { if (!same([w.r1, w.r2, w.c1, w.c2], [h.r1, h.r2, h.c1, h.c2])) is = "other"; return h; }
      for (const [X, lo, hi, open] of [[W.R, "r1", "r2", "cols"], [W.C, "c1", "c2", "rows"]]) {
        if (v.kind === open || (h[lo] === w[lo] && h[hi] === w[hi])) continue;
        if (h[lo] === h[hi] && w[lo] === w[hi]) { is = "other"; continue; }
        const from = Math.max(w[lo], h[lo]), to = Math.min(w[hi], h[hi]), both = X.img(from, to), a = X.img(w[lo], w[hi]), b = X.img(h[lo], h[hi]);
        if (both === a && both === b) { if ((w[hi] >= X.n) !== (h[hi] >= X.n)) is = "other"; continue; }
        if (both === b && a - both === X.fresh(w[lo], w[hi]) - X.fresh(from, to)) { if (is === "same") is = "more"; h[lo] = Math.min(h[lo], w[lo]); h[hi] = Math.max(h[hi], w[hi]); } else is = "other";
      }
      return h;
    });
    if (is !== "more") return { is, exact };
    let k = 0;
    return { is, with: rewriteRefs(hereF, (tok) => { const h = got[k++]; return h && tok.sheetTo == null ? writeRef(tok, h, null) : undefined; }) };
  }
  // Theirs reads rows they put in, and the one here, another formula by now, doesn't.
  const leavesOut = (theirF, hereF, sid) => {
    const mineRefs = formulaOf(hereF).refs.map((v) => hereRef(v, sid));
    return formulaOf(theirF).refs.some((u) => {
      const t = u.sheet == null ? sid : fileSid.get(u.sheet.toLowerCase()), W = u.sheetTo == null && u.kind !== "cols" && u.r1 !== u.r2 ? T.get(t) : null;
      return !!W && [...W.rows.put].some(([y, at]) => y >= u.r1 && y <= u.r2 && !mineRefs.some((h) => h.sid === t && h.r1 <= at && at <= h.r2));
    });
  };

  // ---------- the cells

  // Theirs over the one here: what they changed of it; the rest (its look, its dropdown) stays as it is here.
  function over(was, now, here, f) {
    const cell = here ? structuredClone(here) : {};
    if (blank(now)) { for (const k of ["v", "f", "note", "link"]) delete cell[k]; if (cell.type === "checkbox") cell.v = false; return Object.keys(cell).length ? cell : null; }
    for (const k of new Set([...Object.keys(now), ...Object.keys(was || {})])) if (!same(was?.[k], now[k])) { if (now[k] == null) delete cell[k]; else cell[k] = structuredClone(now[k]); }
    if (now.f != null) { cell.f = f; delete cell.v; } else { delete cell.f; if (now.v == null) delete cell.v; else cell.v = now.v; }
    return cell;
  }

  const puts = [], anyNew = [...T.values()].some((W) => W.rowNew.size || W.cols.n), anyGone = [...T.values()].some((W) => W.exact && (W.goneRows.length || W.goneCols.length));
  for (const W of T.values()) {
    const { sid, tab, F, N, R, C, rowTo, colTo } = W, put = {}, asked = new Map();
    const setCell = (y, n, cell, here) => { const a = addr(R.to[y], C.to[n]); put[a] = cell; out.placed.push({ sid, tab, at: a, cell, was: here, from: addr(y, n) }); out.cells++; };
    for (let y = 0; y < F.rows.nB; y++) {
      if (R.to[y] < 0) {
        // a row they put in that has nothing but cells in columns in question
        if (W.homeless.has(y)) for (const [n, u] of F.B.rows[y]) if (!blank(u) && W.colAsk.has(n) && pick(sid, y, n)) (asked.get(n) || asked.set(n, []).get(n)).push([y, u]);
        continue;
      }
      const row = F.B.rows[y], h = W.hers.get(y), z = rowTo[y], done = W.settled.has(y);
      if (!h && !row) continue;
      for (const n of new Set([...(row?.keys() || []), ...(h?.keys() || [])])) {
        const u = row?.get(n) || null, d = h?.get(n), l = colTo[n], fresh = W.rowNew.has(y) || W.news.has(n);
        if ((blank(u) && !d) || !pick(sid, y, n)) continue;
        if ((d || fresh || (done && F.rows.b2a[y] < 0)) && W.colAsk.has(n)) { (asked.get(n) || asked.set(n, []).get(n)).push([y, u]); continue; }
        if (C.to[n] < 0) continue;
        const here = z >= 0 && l >= 0 ? N.B.rows[z]?.get(l) || null : null, both = u?.f != null && here?.f != null;
        if (done || (!d && !fresh)) {
          // theirs as it went out; but does the total here count the rows they put in, as theirs does?
          if (!both || (!anyNew && !anyGone)) continue;
          const w = weigh(u.f, here.f, sid);
          if (w.is === "more") setCell(y, n, { ...structuredClone(here), f: w.with }, here);
          else if (w.is === "other" && w.exact && W.exact) setCell(y, n, { ...structuredClone(here), f: putFormula(u.f, sid) }, here);
          else if (w.is === "other" && leavesOut(u.f, here.f, sid)) out.apart.push({ sid, tab, line: "cell", why: "count", at: addr(y, n), came: cut(u.f), here: [{ at: addr(z, l), says: cut(here.f) }], cells: [addr(y, n)] });
          continue;
        }
        const w = both ? weigh(u.f, here.f, sid) : null, notes = same(u?.note, here?.note) && same(u?.link, here?.link);
        if (blank(u) ? blank(here) : !blank(here) && notes && (w ? w.is === "same" : u.f == null && here.f == null && same(u.v, here.v))) { out.there++; continue; }
        const f = u?.f != null ? putFormula(u.f, sid) : null;
        if (u?.f != null && f == null) { out.apart.push({ sid, tab, line: "cell", why: "formula", at: addr(y, n), came: cut(cellSays(u, locale)), here: [], cells: [addr(y, n)] }); continue; }
        // changed here too since it went out: theirs would go over his (a total both made longer counts the rows of both)
        if (W.hisCell.has(z * 16384 + l) && l >= 0 && z >= 0 ? w?.is !== "more" : fresh && !blank(here)) out.clash.push(`${addr(z, l)} on “${tab}”`);
        setCell(y, n, over(d?.was, u, here, w?.is === "more" ? w.with : f), here);
      }
    }
    for (const [n, list] of asked) { const x = W.colAsk.get(n); out.apart.push({ ...x, came: `${x.came}: ${list.slice(0, 3).map(([y, u]) => `${cut(cellSays(u, locale))} in row ${y + 1}`).join(", ")}${list.length > 3 ? `, and ${list.length - 3} more` : ""}`, cells: list.map(([y]) => addr(y, n)) }); }
    for (const x of W.ask) if (!x.cells.length || x.cells.some((a) => { const p = parseAddr(a); return pick(sid, p.r, p.c); })) out.apart.push(x);
    // (column by column: an agent gets the cells under each other as one write)
    const inOrder = Object.keys(put).map((a) => [a, parseAddr(a)]).sort(([, p], [, q]) => p.c - q.c || p.r - q.r);
    if (inOrder.length) puts.push({ op: "cells.put", sheet: sid, cells: Object.fromEntries(inOrder.map(([a]) => [a, put[a]])) });
  }

  // ---------- the ops: every line put in first, then what goes in the cells, and last the lines taken out, bottom up

  const runs = (list) => { const o = []; for (const i of list) { const last = o.at(-1); if (last && last[0] + last[1] === i) last[1]++; else o.push([i, 1]); } return o; };
  const ops = [], insert = (op, sheet, list) => { for (const [at, count] of runs(list)) ops.push({ op, sheet, at: at + 1, count }); };
  const remove = (op, sheet, list) => { for (const [at, count] of runs(list.sort((p, q) => p - q)).reverse()) ops.push({ op, sheet, at: at + 1, count }); };
  for (const W of T.values()) {
    insert("rows.insert", W.sid, W.rows.inserts); insert("cols.insert", W.sid, W.cols.inserts);
    out.lines += W.rows.n + W.cols.n + W.goneRows.length + W.goneCols.length;
    for (const z of W.goneRows) out.gone.push(`row ${z + 1} on “${W.tab}” (${rowSays(W.N.B.rows[z], locale)})`);
    for (const l of W.goneCols) out.gone.push(`column ${colName(l)} on “${W.tab}”`);
  }
  for (const x of added) {
    const data = structuredClone(x.S);
    for (const [a, c] of Object.entries(data.cells)) if (c?.f != null) { const f = putFormula(c.f, x.sid); if (f != null) c.f = f; else { delete data.cells[a]; out.apart.push({ sid: x.sid, tab: x.tab, line: "cell", why: "formula", at: a, came: cut(c.f), here: [], cells: [a] }); } }
    ops.push({ op: "sheet.add", name: x.name, data });
    out.tabs++;
  }
  ops.push(...puts);
  for (const W of T.values()) { remove("rows.delete", W.sid, W.goneRows.map(W.rows.move)); remove("cols.delete", W.sid, W.goneCols.map(W.cols.move)); }
  const where = (sid, r, c) => {
    const W = T.get(sid);
    if (!W) return asTheirs.has(sid) ? addr(r, c) : null;
    const z = W.rowTo[r] >= 0 ? W.rowTo[r] : W.guess.rows[r], l = W.colTo[c] >= 0 ? W.colTo[c] : W.guess.cols[c];
    return z >= 0 && l >= 0 ? addr(z, l) : null;
  };
  return { ops, ...out, where };
}

export function writtenIn(sent, out) {
  if (!out) return sent;
  const sheets = {};
  for (const s of sent.book.sheets) {
    const S = sent.sheets[s.id], other = out.cells?.[s.id];
    if (!other) { sheets[s.id] = S; continue; }
    const cells = { ...S.cells };
    for (const [a, c] of Object.entries(other)) if (c == null) delete cells[a]; else cells[a] = c;
    sheets[s.id] = { ...S, cells };
  }
  return { book: { ...sent.book, sheets: sent.book.sheets.map((s) => (out.names?.[s.id] ? { ...s, name: out.names[s.id] } : s)) }, sheets };
}

export function agentPlan(ops, live) {
  const name = (sid) => live.book.sheets.find((s) => s.id === sid)?.name, out = [], locale = live.book.locale;
  // rows with nothing in them yet: what goes there is written as it is, with no formula filled in beside it and nothing grown
  const fresh = new Map(), last = new Map();
  for (const s of live.book.sheets) last.set(s.id, usedOf(live.sheets[s.id]).r);
  for (const o of ops) if (o.op === "rows.insert") { if (!fresh.has(o.sheet)) fresh.set(o.sheet, new Set()); for (let k = 0; k < o.count; k++) fresh.get(o.sheet).add(o.at - 1 + k); last.set(o.sheet, last.get(o.sheet) + o.count); }
  // a value as cells.set takes it: text it would read as a number, a date or a formula goes in as {v}; a date with its format
  const value = (cell) => {
    if (cell.f != null) return cell.f;
    if (cell.note != null || cell.link != null) return { v: cell.v ?? null, ...(cell.note != null ? { note: cell.note } : {}), ...(cell.link != null ? { link: cell.link } : {}), ...(cell.fmt ? { fmt: cell.fmt } : {}) };
    if (typeof cell.v === "number" && cell.fmt && cell.fmt !== "General") return { v: cell.v, fmt: cell.fmt };
    if (typeof cell.v === "string") { const p = parseInput(cell.v, locale); if (p.f != null || p.v !== cell.v) return { v: cell.v }; }
    return cell.v;
  };
  // (and all of a tab where a formula of theirs goes in: a total they made shorter isn't made longer again by the row under it)
  const sums = new Set(ops.flatMap((o) => (o.op === "cells.put" && Object.values(o.cells).some((c) => c?.f != null) ? [o.sheet] : [])));
  for (const o of ops) {
    if (o.op === "cells.put") for (const [at, cell] of Object.entries(o.cells)) {
      const r = parseAddr(at).r, own = fresh.get(o.sheet)?.has(r) || r > last.get(o.sheet);
      out.push(blank(cell) ? { op: "cells.clear", sheet: name(o.sheet), range: at } : { op: "cells.set", sheet: name(o.sheet), at, values: [[value(cell)]], ...(own || sums.has(o.sheet) ? { raw: true, grow: false } : {}) });
    } else if (o.op === "sheet.add") {
      out.push({ op: "sheet.add", name: o.name });
      for (const [at, cell] of Object.entries(o.data.cells || {})) if (!blank(cell)) out.push({ op: "cells.set", sheet: o.name, at, values: [[value(cell)]], raw: true, grow: false });
    } else out.push({ ...o, sheet: name(o.sheet), ...(o.op.startsWith("cols.") ? { at: colName(o.at - 1) } : {}) });
  }
  // cells one under the other in a column: one cells.set
  const runs = [];
  for (const o of out) {
    const before = runs.at(-1), p = o.op === "cells.set" && parseAddr(o.at), q = before?.op === "cells.set" && parseAddr(before.at);
    if (p && q && before.sheet === o.sheet && before.grow === o.grow && q.c === p.c && q.r + before.values.length === p.r) before.values.push(o.values[0]);
    else runs.push(o.op === "cells.set" ? { ...o, values: [...o.values] } : o);
  }
  return JSON.stringify(runs).length <= 6000 ? runs : null;
}
