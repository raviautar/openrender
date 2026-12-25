// OpenRender: which line of a doc each line became in a save, for the suggestions that wait on it (lib/docs.mjs). A
// suggestion changes its own line and no other: its line is followed from save to save, and where it can't be told which
// line it became, the suggestion waits (viewer/doc-edits.js ownLine) rather than going by its words to a line like it.
//
//   linesTo(before, after)      parsed docs -> (i, words?) => the number of the line before[i] became, or -1: it can't be
//                               told (taken out, or two lines could be it). words: {quote, before, after} of what stands
//                               in it, for a line cut in two (last: the last piece)
//     .twins(i)                 the other lines it could as well be, all reading the very same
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
const FEWER = 0.6;                             // how alike where lines went out beside it: the one there now may be another, reworded
const MOST = 4e6;                              // letters compared at most in one stretch (some 50 ms)

export function linesTo(before, after) {
  const full = (l) => l.map((b) => lineWords(b, Infinity)), fa = full(before), fb = full(after), a = fa.map((t) => t.slice(0, 200)), b = fb.map((t) => t.slice(0, 200));
  const ka = before.map(blockKey), kb = after.map(blockKey), same = (i, j) => ka[i] === kb[j] || (a[i] === b[j] && a[i] !== "");
  // how often each reads so, before and after: a line there now that reads just as one did before isn't another one reworded
  const times = (l) => { const c = new Map(); for (const k of l) c.set(k, (c.get(k) || 0) + 1); return c; }, na = times(ka), nb = times(kb);
  const old = kb.map((k) => na.has(k));
  const n = a.length, m = b.length, to = new Array(n).fill(-1), near = new Array(n).fill(null);
  const doubt = new Set();
  let s = 0, e = 0;
  while (s < n && s < m && same(s, s)) { to[s] = s; s++; }
  while (e < n - s && e < m - s && same(n - 1 - e, m - 1 - e)) { to[n - 1 - e] = m - 1 - e; e++; }
  stretch(s, n - e, s, m - e);
  function stretch(i0, i1, j0, j1) {
    const N = i1 - i0, M = j1 - j0;
    if (!N || !M) return;
    const size = (l, x, y) => { let k = 0; for (let i = x; i < y; i++) k += l[i].length + 10; return k; };
    if (size(a, i0, i1) * M + size(b, j0, j1) * N > MOST) {
      // too much to hold side by side: the lines that read the same first (else the same but for their style, else as they
      // begin or end, else as many as there were, in order), then what is between them
      let pairs = [];
      for (const by of [(i, l, k) => k[i], (i, l) => l[i], (i, l) => l[i].slice(0, 40), (i, l) => l[i].slice(-40)]) {
        const on = (l, k, x, y) => Array.from({ length: y - x }, (_, i) => by(x + i, l, k));
        pairs = lcs(on(fa, ka, i0, i1), on(fb, kb, j0, j1)).map(([i, j]) => [i0 + i, j0 + j]);
        if (pairs.length) break;
      }
      if (!pairs.length) { if (N === M) for (let i = 0; i < N; i++) if (alike(a[i0 + i], b[j0 + i]) >= FEWER) to[i0 + i] = j0 + i; return; }
      let i = i0, j = j0;
      for (const [x, y] of [...pairs, [i1, j1]]) { stretch(i, x, j, y); if (x < i1) to[x] = y; i = x + 1; j = y + 1; }
      return;
    }
    const W = M + 1, F = new Float64Array((N + 1) * W), B = new Float64Array((N + 1) * W), S = new Float64Array(N * M);
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const k = same(i0 + i, j0 + j) ? SAME : old[j0 + j] ? 0 : alike(a[i0 + i], b[j0 + j]); S[i * M + j] = k === SAME || k >= LIKE ? k : 0; }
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
      if (top - next >= SURE - 1e-9) to[i0 + i] = j0 + best; else near[i0 + i] = j0 + best;
    }
    // fewer lines than there were: one went, and what is left there may be the one beside it, written anew
    if (N > M) for (let i = i0; i < i1; i++) if (to[i] >= 0 && !same(i, to[i]) && alike(a[i], b[to[i]]) < FEWER) to[i] = -1;
    // two that would be one line: neither
    const by = new Map();
    for (let i = i0; i < i1; i++) if (to[i] >= 0) by.set(to[i], by.has(to[i]) ? -1 : i);
    for (let i = i0; i < i1; i++) if (to[i] >= 0 && by.get(to[i]) === -1 && !same(i, to[i])) to[i] = -1;
  }
  const taken = () => { const t = new Set(); for (const j of to) if (j >= 0) t.add(j); return t; };
  // a line moved, its words as they were (a line like it where it was as well: it may be that one, reworded)
  {
    const t = taken(), free = new Map();
    for (let j = 0; j < m; j++) if (!t.has(j) && b[j]) (free.get(kb[j]) || free.set(kb[j], []).get(kb[j])).push(j);
    for (let i = 0; i < n; i++) if (to[i] < 0 || !same(i, to[i])) {
      const l = free.get(ka[i]);
      if (l?.length) { if (to[i] >= 0) { to[i] = -1; doubt.add(i); } else to[i] = l.shift(); }
    }
  }
  const t = taken(), bare = (x) => x.replace(/\s+/g, "");
  // a line moved and added to in one save: the one new line that has all of it, and it the one line gone that fits
  {
    const t = taken(), free = b.flatMap((x, j) => (!t.has(j) && !old[j] && x.length > 7 ? [j] : [])), gone = to.flatMap((j, i) => (j < 0 && !doubt.has(i) && a[i].length > 7 ? [i] : []));
    const fits = free.length && free.length * gone.length < 1e5 ? gone.map((i) => free.filter((j) => fb[j].includes(fa[i]))) : [];
    gone.forEach((i, x) => { if (fits[x]?.length === 1 && fits.filter((l) => l.includes(fits[x][0])).length === 1) to[i] = fits[x][0]; });
  }
  // whether a line stands where it stood: the lines beside it are the ones that were beside it (and not its like)
  const beside = (i, d) => (i + d < 0 || i + d >= n ? to[i] + d < 0 || to[i] + d >= m : to[i + d] === to[i] + d && same(i + d, to[i] + d) && ka[i + d] !== ka[i]);
  const stands = (i) => beside(i, -1) && beside(i, 1);
  const inPlace = (i) => to[i] >= 0 && (i ? to[i - 1] === to[i] - 1 : !to[i]) && (i + 1 < n ? to[i + 1] === to[i] + 1 : to[i] === m - 1);
  // Of lines that read the same one is gone, or reworded: it can't be told which. (Not those with the same lines round
  // them as before, nor when each of them is where it was between its neighbours: words changed in place, nothing moved.)
  {
    const odd = (i) => to[i] < 0 || !same(i, to[i]), byKey = new Map();
    for (let i = 0; i < n; i++) if (a[i] && na.get(ka[i]) > 1) (byKey.get(ka[i]) || byKey.set(ka[i], []).get(ka[i])).push(i);
    for (const l of byKey.values()) if (l.some(odd) && !l.every(inPlace)) for (const i of l) if (!stands(i)) doubt.add(i);
  }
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
    // joined with the ones beside it: a line there now that is just those, one after another
    for (const j of there) for (let x = i; x > p && own; x--) for (let y = x, all = ""; y < q; y++) { all += bare(fa[y]); if (y > x && y >= i && all === bare(fb[j])) return j; if (all.length > fb[j].length) break; }
    // the one line there and the one line there now: written anew in its place (one that reads just as another did: put in)
    return q - p === 2 && there.length === 1 && j1 - j0 === 1 && !old[there[0]] ? there[0] : -1;
  };
  became.twins = (i) => {
    const j = to[i] ?? -1, k = ka[i];
    // (not with the same lines round it as before, nor when all that read so are where they were between their neighbours)
    if (j < 0 || doubt.has(i) || k !== kb[j] || (na.get(k) === 1 && nb.get(k) === 1) || stands(i)) return [];
    if (na.get(k) === nb.get(k) && ka.every((x, l) => x !== k || inPlace(l))) return [];
    return kb.flatMap((x, l) => (x === k && l !== j ? [l] : []));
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
// just: in the save before this one, so an Undo or the paste after a cut can still bring it back; round: the lines over and
// under it then
const lose = (o, round) => { o.lost = o.line; o.just = true; if (round) o.round = round; delete o.line; delete o.or; };

export function carryLines(items, before, after, to = linesTo(before, after), { restored = false } = {}) {
  let wa = null, wb = null;
  const back = [];
  const now = (j) => (wb ||= after.map((b) => lineWords(b)))[j], then = (i) => (wa ||= before.map((b) => lineWords(b)))[i];
  const round = (of, i) => [of(i - 1) ?? null, of(i + 1) ?? null];
  // the one line that reads so now, where none did before (-1: none, or more than one)
  const anew = (w) => {
    now(0); then(0);
    const j = wb.indexOf(w);
    return j < 0 || wb.indexOf(w, j + 1) >= 0 || wa.includes(w) ? -1 : j;
  };
  for (const s of items) for (const o of nodesOf(s)) {
    if (typeof o.lost === "string") {
      // put back in the very next save (an Undo, cut and pasted), or later in its old place, or with a version restored: the
      // one line that reads so again. Anywhere else the same words may be another line he writes. (As it read last, else as
      // when the suggestion was made: a few Undos. Not for two lines of one suggestion.)
      const only = (w) => (w && !nodesOf(s).some((x) => x !== o && x.hint !== o.hint && (x.lost ?? x.line) === w) ? anew(w) : -1);
      let j = only(o.lost);
      if (j < 0 && wordsOf(o) !== o.lost) j = only(wordsOf(o));
      if (j >= 0 && !o.just && !restored && !(o.round && round(now, j).every((x, k) => x === o.round[k]))) j = -1;
      delete o.just;
      if (j >= 0) back.push([o, j]);
      continue;
    }
    if (!Number.isInteger(o.hint)) continue;
    const j = to(o.hint, { quote: o.quote, before: o.before, after: o.after, last: typeof o.key === "string" && o.blockText === undefined });
    if (typeof o.line !== "string") { if (j >= 0) o.hint = j; continue; }
    // (or: the lines it could be as well, as long as they read the same. Once they don't, it can't be told which is its own.)
    const those = (o.or || []).flatMap((i) => [to(i), ...(to.twins?.(i) || [])]), or = new Set([...those, ...(to.twins?.(o.hint) || [])].filter((x) => x >= 0 && x !== j));
    // (one of them gone: it may have been that one)
    if (j < 0 || those.includes(-1) || [...or].some((x) => now(x) !== now(j))) { lose(o, round(then, o.hint)); continue; }
    o.hint = j; o.line = now(j);
    if (or.size) o.or = [...or].slice(0, 20); else delete o.or;
  }
  for (const [o, j] of back) { o.hint = j; o.line = now(j); delete o.lost; delete o.round; }
}

// One of them is accepted on its line: that line is its own then, and the others' on the same one, not a twin's.
export function settleLines(items, s) {
  const at = new Set(nodesOf(s).filter((o) => typeof o.line === "string").map((o) => o.hint));
  for (const x of items) for (const o of nodesOf(x)) if (o.or) { o.or = at.has(o.hint) ? [] : o.or.filter((i) => !at.has(i)); if (!o.or.length) delete o.or; }
}
