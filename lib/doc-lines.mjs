// OpenRender: which line of a doc each line became in a save, for the suggestions that wait on it (lib/docs.mjs). A
// suggestion changes its own line and no other: its line is followed from save to save, and where it can't be told which
// line it became, the suggestion waits (viewer/doc-edits.js ownLine) rather than going by its words to a line like it.
//
//   linesTo(before, after)      parsed docs -> (i, words?) => the number of the line before[i] became, or -1: it can't be
//                               told (taken out, or two lines could be it). words: {quote, before, after} of what stands
//                               in it, for a line cut in two (last: the last piece)
//     .twins(i)                 the other lines it could as well be, all reading the very same (a line put in twice)
//   knowLines(items, blocks)    the suggestions whose line can be told for sure get its words (line)
//   carryLines(items, before, after, to?)   their lines through one save: hint and line, or lost (its words so far)
//   settleLines(items, s)       s goes in on its line, so that one is no other suggestion's twin
//
// How: lines that read the same, in order, then lines in between that read much alike, all at once (an alignment), so a
// line changed beside another like it isn't taken for that one. What is as likely another line isn't guessed.

import { alike, lcs } from "../viewer/doc-merge.js";
import { lineWords, ownLine, ofTable } from "../viewer/doc-edits.js";
import { blockKey } from "../viewer/doc-md.js";

const SAME = 2, LIKE = 0.34, SURE = 0.15;      // a line that reads the same; how alike two must be to be one; how much likelier than the next
const MOST = 4e6;                              // letters compared at most in one stretch (some 50 ms)

export function linesTo(before, after) {
  const full = (l) => l.map((b) => lineWords(b, Infinity)), fa = full(before), fb = full(after), a = fa.map((t) => t.slice(0, 200)), b = fb.map((t) => t.slice(0, 200));
  const ka = before.map(blockKey), kb = after.map(blockKey), same = (i, j) => ka[i] === kb[j] || (a[i] === b[j] && a[i] !== "");
  const n = a.length, m = b.length, to = new Array(n).fill(-1), near = new Array(n).fill(null);
  const ties = new Map(), moved = new Set(), doubt = new Set();
  let s = 0, e = 0;
  while (s < n && s < m && same(s, s)) { to[s] = s; s++; }
  while (e < n - s && e < m - s && same(n - 1 - e, m - 1 - e)) { to[n - 1 - e] = m - 1 - e; e++; }
  stretch(s, n - e, s, m - e);
  function stretch(i0, i1, j0, j1) {
    const N = i1 - i0, M = j1 - j0;
    if (!N || !M) return;
    const size = (l, x, y) => { let k = 0; for (let i = x; i < y; i++) k += l[i].length + 10; return k; };
    if (size(a, i0, i1) * M + size(b, j0, j1) * N > MOST) {
      // too much to hold side by side: the lines that read the same first, then what is between them
      const pairs = lcs(ka.slice(i0, i1), kb.slice(j0, j1)).map(([i, j]) => [i0 + i, j0 + j]);
      if (!pairs.length) return;
      let i = i0, j = j0;
      for (const [x, y] of [...pairs, [i1, j1]]) { stretch(i, x, j, y); if (x < i1) to[x] = y; i = x + 1; j = y + 1; }
      return;
    }
    const W = M + 1, F = new Float64Array((N + 1) * W), B = new Float64Array((N + 1) * W), S = new Float64Array(N * M);
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const k = same(i0 + i, j0 + j) ? SAME : alike(a[i0 + i], b[j0 + j]); S[i * M + j] = k === SAME || k >= LIKE ? k : 0; }
    for (let i = 1; i <= N; i++) for (let j = 1; j <= M; j++) F[i * W + j] = Math.max(F[(i - 1) * W + j], F[i * W + j - 1], F[(i - 1) * W + j - 1] + S[(i - 1) * M + j - 1]);
    for (let i = N - 1; i >= 0; i--) for (let j = M - 1; j >= 0; j--) B[i * W + j] = Math.max(B[(i + 1) * W + j], B[i * W + j + 1], B[(i + 1) * W + j + 1] + S[i * M + j]);
    for (let i = 0; i < N; i++) {
      // the best that can be made of it all with this line as each of theirs, and with this line gone
      let best = -1, top = -1, gone = 0;
      const with_ = (j) => F[i * W + j] + S[i * M + j] + B[(i + 1) * W + j + 1];
      for (let j = 0; j <= M; j++) gone = Math.max(gone, F[i * W + j] + B[(i + 1) * W + j]);
      for (let j = 0; j < M; j++) if (S[i * M + j] && with_(j) > top + 1e-9) { top = with_(j); best = j; }
      if (best < 0) continue;
      let next = gone;
      for (let j = 0; j < M; j++) if (S[i * M + j] && j !== best && b[j0 + j] !== b[j0 + best]) next = Math.max(next, with_(j));
      const as = []; for (let j = 0; j < M; j++) if (j !== best && S[i * M + j] === SAME && b[j0 + j] === b[j0 + best] && with_(j) > top - 1e-9) as.push(j0 + j);
      if (as.length) ties.set(i0 + i, as);
      if (top - next >= SURE - 1e-9) to[i0 + i] = j0 + best; else near[i0 + i] = j0 + best;
    }
    // two that would be one line: neither
    const by = new Map();
    for (let i = i0; i < i1; i++) if (to[i] >= 0) by.set(to[i], by.has(to[i]) ? -1 : i);
    for (let i = i0; i < i1; i++) if (to[i] >= 0 && by.get(to[i]) === -1 && !same(i, to[i])) to[i] = -1;
  }
  const taken = () => { const t = new Set(); for (const j of to) if (j >= 0) t.add(j); return t; };
  // a line moved, its words as they were (a line like it where it was as well: it may be that one, reworded)
  {
    // (one taken for a line that is there now word for word, and was elsewhere, isn't that one)
    const by = new Map(to.map((j, i) => [j, i]));
    for (let i = 0; i < n; i++) if (to[i] < 0 && a[i]) { const l = kb.flatMap((k, j) => (k === ka[i] ? [j] : [])), i2 = l.length === 1 ? by.get(l[0]) : undefined; if (i2 !== undefined && !same(i2, l[0])) { to[i2] = -1; doubt.add(i2); } }
    const t = taken(), free = new Map();
    for (let j = 0; j < m; j++) if (!t.has(j) && b[j]) (free.get(kb[j]) || free.set(kb[j], []).get(kb[j])).push(j);
    for (let i = 0; i < n; i++) if (to[i] < 0 || !same(i, to[i])) {
      const l = free.get(ka[i]);
      if (l?.length) { if (to[i] >= 0) { to[i] = -1; doubt.add(i); } else { to[i] = l.shift(); moved.add(i); } }
    }
  }
  const t = taken(), bare = (x) => x.replace(/\s+/g, "");
  // Of lines that read the same some went on and one didn't, with a line there now that may be that one reworded: any of
  // them may be it. (Not those with the same lines round them as before.)
  {
    const t = taken(), odd = (i) => to[i] < 0 || !same(i, to[i]), free = a.length && b.flatMap((_, j) => (j >= s && j < m - e && (!t.has(j) || !same(to.indexOf(j), j)) ? [j] : []));
    const byKey = new Map();
    for (let i = s; i < n - e; i++) if (a[i]) (byKey.get(ka[i]) || byKey.set(ka[i], []).get(ka[i])).push(i);
    const put = (i) => i > 0 && i + 1 < n && to[i - 1] === to[i] - 1 && to[i + 1] === to[i] + 1 && same(i - 1, to[i] - 1) && same(i + 1, to[i] + 1);
    for (const l of byKey.values()) if (l.length > 1 && l.some(odd) && l.some((i) => !odd(i)) && free.some((j) => alike(a[l[0]], b[j]) >= LIKE)) for (const i of l) if (!put(i)) doubt.add(i);
  }
  const run = (k, i) => { let x = i, y = i; while (x > 0 && k[x - 1] === k[i]) x--; while (y + 1 < k.length && k[y + 1] === k[i]) y++; return [x, y]; };
  const became = (i, words = null) => {
    if (!(i >= 0 && i < n) || doubt.has(i)) return -1;
    if (to[i] >= 0) return to[i];
    // the stretch it stood in: between the lines on either side that are known
    let p = i - 1, q = i + 1;
    while (p >= 0 && to[p] < 0) p--;
    while (q < n && to[q] < 0) q++;
    const j0 = p >= 0 ? to[p] + 1 : 0, j1 = q < n ? to[q] : m, own = bare(fa[i]);
    if (j1 <= j0) {
      // put together with the line over or under it
      for (const j of [j0 - 1, j1]) if (own.length > 2 && fb[j] !== undefined && bare(fb[j]).includes(own) && !same(p, j) && !same(q, j)) return j;
      return -1;
    }
    const there = []; for (let j = j0; j < j1; j++) if (!t.has(j)) there.push(j);
    // cut in two or more: the piece its words are in
    for (let x = 0; x < there.length; x++) for (let y = x, all = ""; y < there.length && there[y] - there[x] === y - x; y++) {
      all += bare(fb[there[y]]);
      if (y === x || all !== own) { if (all.length > own.length) break; continue; }
      if (words?.last) return there[y];
      const l = there.slice(x, y + 1).filter((j) => { const k = words?.quote ? fb[j].indexOf(words.quote) : -1; return k >= 0 && ((words.before || "").endsWith(fb[j].slice(Math.max(0, k - 4), k)) && (words.after || "").startsWith(fb[j].slice(k + words.quote.length, k + words.quote.length + 4))); });
      return l.length === 1 ? l[0] : -1;
    }
    // the one line there and the one line there now: written anew in its place
    return q - p === 2 && there.length === 1 && j1 - j0 === 1 ? there[0] : -1;
  };
  became.twins = (i) => {
    const j = to[i] ?? -1;
    if (j < 0 || doubt.has(i) || ka[i] !== kb[j]) return [];
    const out = new Set(ties.get(i) || []), [x, y] = run(ka, i), [x1, y1] = run(kb, j);
    if (y - x !== y1 - x1) for (let k = x1; k <= y1; k++) out.add(k);
    if (moved.has(i)) kb.forEach((k, l) => { if (k === kb[j]) out.add(l); });
    out.delete(j);
    return [...out];
  };
  return became;
}

// What a suggestion hangs on: itself, each part of a group, the line an added one comes after. (One on a table keeps its
// place by its row and column: viewer/doc-table-edits.js.)
const nodesOf = (o) => (!o ? [] : o.kind === "group" ? (o.parts || []).flatMap(nodesOf) : ofTable(o) ? [] : o.kind === "add" ? (o.after && !o.end ? [o.after] : []) : [o]);
const wordsOf = (o) => o.blockText ?? o.text;

export function knowLines(items, blocks) {
  let words = null;
  const of = (i) => (words ||= blocks.map((b) => lineWords(b)))[i];
  for (const s of items) for (const o of nodesOf(s)) {
    if (typeof o.lost === "string") continue;
    if (typeof o.line === "string") {
      // (written past the server since, a file changed by hand)
      const own = ownLine(blocks, o);
      if (own === null) lose(o); else { o.hint = own; o.line = of(own); }
      continue;
    }
    const w = wordsOf(o);
    delete o.or;
    if (typeof w !== "string") continue;
    if (Number.isInteger(o.hint) && blocks[o.hint] && of(o.hint) === w) { o.line = w; continue; }
    // (its number isn't right, from before lines were followed: the one line that reads as it did)
    of(0);
    const i = w ? words.indexOf(w) : -1;
    if (i >= 0 && words.indexOf(w, i + 1) < 0) { o.hint = i; o.line = w; }
  }
}
const lose = (o) => { o.lost = o.line; delete o.line; delete o.or; };

export function carryLines(items, before, after, to = linesTo(before, after)) {
  let wa = null, wb = null, back = null;
  const now = (j) => (wb ||= after.map((b) => lineWords(b)))[j];
  const from = () => { if (!back) { back = new Map(); for (let i = 0; i < before.length; i++) { const j = to(i); if (j >= 0 && !back.has(j)) back.set(j, i); } } return back; };
  const fresh = () => after.flatMap((_, j) => (from().has(j) ? [] : [j]));
  // the lines that read so now and didn't before
  const anew = (w) => {
    now(0); wa ||= before.map((b) => lineWords(b)); from();
    return wb.flatMap((x, j) => (x === w && !(back.has(j) && wa[back.get(j)] === w) ? [j] : []));
  };
  for (const s of items) for (const o of nodesOf(s)) {
    if (typeof o.lost === "string") {
      // put back (cut and pasted, an Undo): the one line that reads so again
      const l = o.lost ? anew(o.lost) : [];
      if (l.length === 1) { o.hint = l[0]; o.line = o.lost; delete o.lost; }
      continue;
    }
    if (!Number.isInteger(o.hint)) continue;
    const j = to(o.hint, { quote: o.quote, before: o.before, after: o.after, last: typeof o.key === "string" && o.blockText === undefined });
    if (typeof o.line !== "string") { if (j >= 0) o.hint = j; continue; }
    // (or: the lines it could be as well, as long as they read the same. Once they don't, it can't be told which is its own.)
    const those = (o.or || []).flatMap((i) => [to(i), ...(to.twins?.(i) || [])]), or = new Set([...those, ...(to.twins?.(o.hint) || [])].filter((x) => x >= 0 && x !== j));
    // (one of them gone, with a line there now that may be that one reworded: the same)
    if (j < 0 || [...or].some((x) => now(x) !== now(j)) || (those.includes(-1) && fresh().some((x) => alike(now(x), o.line) >= LIKE))) { lose(o); continue; }
    o.hint = j; o.line = now(j);
    if (or.size) o.or = [...or].slice(0, 20); else delete o.or;
  }
}

// One of them is accepted on its line: that line is its own then, and the others' on the same one, not a twin's.
export function settleLines(items, s) {
  const at = new Set(nodesOf(s).filter((o) => typeof o.line === "string").map((o) => o.hint));
  for (const x of items) for (const o of nodesOf(x)) if (o.or) { o.or = at.has(o.hint) ? [] : o.or.filter((i) => !at.has(i)); if (!o.or.length) delete o.or; }
}
