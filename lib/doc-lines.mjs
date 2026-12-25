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
const STEPS = 1e6;                             // and steps at most in each search after it: past that the rest can't be told, and waits

export function linesTo(before, after) {
  const full = (l) => l.map((b) => lineWords(b, Infinity)), fa = full(before), fb = full(after), a = fa.map((t) => t.slice(0, 200)), b = fb.map((t) => t.slice(0, 200));
  // (as a line reads; what has no words, a picture, by its Markdown)
  const ka = before.map((x, i) => fa[i] || blockKey(x)), kb = after.map((x, j) => fb[j] || blockKey(x)), same = (i, j) => ka[i] === kb[j];
  // how often each reads so, before and after: a line there now that reads just as one did before isn't another one reworded
  const times = (l) => { const c = new Map(); for (const k of l) c.set(k, (c.get(k) || 0) + 1); return c; }, na = times(ka), nb = times(kb);
  const old = kb.map((k) => na.has(k));
  const n = a.length, m = b.length, to = new Array(n).fill(-1);
  const doubt = new Set(), or = new Map(), heads = (l) => l.map((x) => /^h[1-6]$/.test(x.type)), ha = heads(before), hb = heads(after);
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
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const k = same(i0 + i, j0 + j) ? SAME : old[j0 + j] ? 0 : alike(a[i0 + i], b[j0 + j]) * (ha[i0 + i] === hb[j0 + j] ? 1 : 0.4); S[i * M + j] = k === SAME || k >= LIKE ? k : 0; }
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
      if (top - next >= SURE - 1e-9) to[i0 + i] = j0 + best;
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
    for (let j = 0; j < m; j++) if (!t.has(j) && nb.get(kb[j]) === 1) free.set(kb[j], j);
    for (let i = 0; i < n; i++) if (na.get(ka[i]) === 1 && free.has(ka[i]) && !(to[i] >= 0 && same(i, to[i]))) { if (to[i] >= 0) { to[i] = -1; doubt.add(i); } else to[i] = free.get(ka[i]); }
  }
  twins();
  const t = taken(), bare = (x) => x.replace(/\s+/g, "");
  // a line moved and added to in one save: the one new line that has all of it, and it the one line gone that fits
  {
    const t = taken(), free = b.flatMap((x, j) => (!t.has(j) && !old[j] && x.length > 7 ? [j] : [])), gone = to.flatMap((j, i) => (j < 0 && !doubt.has(i) && a[i].length > 7 ? [i] : []));
    const fits = gone.length * (free.reduce((k, j) => k + fb[j].length, 0) + 50 * free.length) < 2e7 ? gone.map((i) => free.filter((j) => fb[j].includes(fa[i]))) : [];
    // (nor when it may be one of those that can't be told, or reads more like another line there was; nor when another new
    // one reads about as much like it: the line itself, reworded where it was)
    const other = (i, j) => { const k = alike(a[i], b[j]); return a.some((x, y) => y !== i && (doubt.has(y) ? alike(x, b[j]) >= LIKE : alike(x, b[j]) > k)); };
    const times = new Map(); for (const l of fits) for (const j of l) times.set(j, (times.get(j) || 0) + 1);
    const twin = (i, j) => { const k = alike(a[i], b[j]) - SURE; return b.some((y, x) => x !== j && !old[x] && alike(a[i], y) > Math.max(LIKE, k)); };
    let left = 2e4;                            // (lines held side by side: some 50 ms)
    gone.forEach((i, x) => { if (fits[x]?.length === 1 && times.get(fits[x][0]) === 1 && (left -= n + m) >= 0 && !other(i, fits[x][0]) && !twin(i, fits[x][0])) to[i] = fits[x][0]; });
  }
  // Lines that read just as another one does ("Rent 500 a month" in two sections, before or now) are told by the lines
  // beside them that there is one of: a section moved takes its lines along. Where that tells nothing, all that are left
  // could be it (or); where one of them is gone or reworded, it can't be told which (doubt).
  function twins() {
    const inPlace = (i) => to[i] >= 0 && (i ? to[i - 1] === to[i] - 1 : !to[i]) && (i + 1 < n ? to[i + 1] === to[i] + 1 : to[i] === m - 1);
    const many = (k) => na.get(k) > 1 || (na.has(k) && nb.get(k) > 1), firm = to.map((j, i) => j >= 0 && same(i, j) && !many(ka[i])), groups = new Map();
    const runs = (l, side) => { for (let x = 0, y; x < l.length; x = y + 1) { y = x; while (y + 1 < l.length && l[y + 1] === l[x]) y++; if (many(l[x])) { const g = groups.get(l[x]) || groups.set(l[x], { was: [], now: [] }).get(l[x]); g[side].push({ x, y }); } } };
    runs(ka, "was"); runs(kb, "now");
    const each = (list) => list.flatMap(({ x, y }) => Array.from({ length: y - x + 1 }, (_, k) => x + k));
    let last = -1;
    const still = to.every((j) => j < 0 || (j > last && ((last = j), true)));
    if (still) for (const [k, g] of groups) {
      // (nothing moved, each where it was between its neighbours, and none that reads so elsewhere: words changed in place)
      const all = each(g.was);
      if (all.every(inPlace) && (all.every((i) => same(i, to[i])) || g.now.every(((on) => ({ x, y }) => { for (let j = x; j <= y; j++) if (!on.has(j)) return false; return true; })(new Set(all.map((i) => to[i])))))) { groups.delete(k); for (const i of all) firm[i] = same(i, to[i]); }
    }
    // whether the lines beside a run went along with it to there: 2 for each that did (3 for a heading and the line under
    // it, half a one across to another section), 1 for one that reads so there and isn't sure itself, or for the doc's start
    // or end; and whether one of them is sure
    const weigh = (up, down) => (ha[down] ? 0.5 : ha[up] ? 3 : 2);
    const beside = (r, q) => {
      let sum = 0, sure = false;
      for (const [i, j] of [[r.x - 1, q.x - 1], [r.y + 1, q.y + 1]]) {
        if (i < 0 || i >= n) sum += (i < 0 ? j < 0 : j >= m) ? 1 : 0;
        else if (firm[i]) { if (to[i] === j) { sure = true; sum += i < r.x ? weigh(i, r.x) : weigh(r.y, i); } } else if (j >= 0 && j < m && same(i, j)) sum++;
      }
      return { sum, sure };
    };
    // the one that has the most for it, and clearly more than the next
    const best = (r, list, by) => { let top = null, one = null, next = 0; for (const q of list) { const p = by(r, q); if (!top || p.sum > top.sum) { next = top?.sum || 0; top = p; one = q; } else next = Math.max(next, p.sum); } return top?.sure && top.sum - next >= 2 ? one : null; };
    const both = (r, q) => { const p = beside(r, q); return p.sure && p.sum >= 2.5; };
    const fewer = (i) => (nb.get(ka[i]) || 0) < na.get(ka[i]);          // (one of them gone or reworded: both sides have to say so)
    let left = STEPS;
    for (let more = true; more;) {
      more = false;
      for (const g of groups.values()) for (const r of [...g.was]) {
        if ((left -= g.was.length + g.now.length) < 0) break;
        const q = best(r, g.now, beside);
        if (!q || best(q, g.was, (y, x) => beside(x, y)) !== r || (fewer(r.x) && !both(r, q))) continue;
        const had = r.y - r.x + 1, has = q.y - q.x + 1;
        for (let k = 0; k < had; k++) {
          const i = r.x + k;
          if (has < had) { to[i] = -1; doubt.add(i); continue; }
          to[i] = q.x + k;
          if (has === had) firm[i] = true; else or.set(i, [q]);
        }
        g.was = g.was.filter((x) => x !== r); g.now = g.now.filter((x) => x !== q);
        more = true;
      }
    }
    for (const g of groups.values()) {
      const left = each(g.was), there = each(g.now), free = new Set(there), all = g.now;
      if (left.length && there.length && (left.length > there.length || fewer(left[0]))) { for (const i of left) { to[i] = -1; doubt.add(i); } continue; }
      for (const i of left) if (to[i] >= 0 && same(i, to[i])) free.delete(to[i]);
      for (const i of left) {
        const j = to[i], exact = j >= 0 && same(i, j);
        if (!there.length ? exact || !both({ x: i, y: i }, { x: j, y: j }) : j >= 0 && !exact) { to[i] = -1; doubt.add(i); }
        if (!there.length || doubt.has(i)) continue;
        if (!exact) { [to[i]] = free; free.delete(to[i]); }
        or.set(i, all);
      }
    }
  }
  // the lines known before and after each, and what is new between two of them, looked up once
  const over = new Array(n), below = new Array(n), between = new Map(), short = (l, f) => (k) => (l[k] ??= bare(f[k]));
  for (let i = 0, p = -1; i < n; i++) { over[i] = p; if (to[i] >= 0) p = i; }
  for (let i = n - 1, q = n; i >= 0; i--) { below[i] = q; if (to[i] >= 0) q = i; }
  const sa = short([], fa), sb = short([], fb);
  let steps = STEPS;
  const became = (i, words = null) => {
    if (!(i >= 0 && i < n) || doubt.has(i)) return -1;
    if (to[i] >= 0) return to[i];
    // the stretch it stood in: between the lines on either side that are known
    const p = over[i], q = below[i], j0 = p >= 0 ? to[p] + 1 : 0, j1 = q < n ? to[q] : m, own = sa(i);
    if (j1 <= j0) {
      // put together with the line over or under it (which didn't have those words already)
      for (const [j, k] of [[j0 - 1, p], [j1, q]]) if (own.length > 2 && fb[j] !== undefined && sb(j).includes(own) && !same(p, j) && !same(q, j) && !(k >= 0 && k < n && sa(k).includes(own))) return j;
      return -1;
    }
    let there = between.get(j0);
    if (!there) { there = []; for (let j = j0; j < j1; j++) if (!t.has(j)) there.push(j); between.set(j0, there); }
    // cut in two or more: the piece its words are in
    for (let x = 0; own && x < there.length; x++) for (let y = x, at = 0; y < there.length && there[y] - there[x] === y - x && steps-- > 0; y++) {
      const piece = sb(there[y]);
      if (!own.startsWith(piece, at)) break;
      at += piece.length;
      if (y === x || at < own.length) continue;
      if (words?.last) return there[y];
      const l = there.slice(x, y + 1).filter((j) => { const k = words?.quote ? fb[j].indexOf(words.quote) : -1; return k >= 0 && ((words.before || "").endsWith(fb[j].slice(Math.max(0, k - 4), k)) && (words.after || "").startsWith(fb[j].slice(k + words.quote.length, k + words.quote.length + 4))); });
      return l.length === 1 ? l[0] : -1;
    }
    // joined with the ones beside it: a line there now that is just those, one after another
    if (own) for (const j of there) {
      const whole = sb(j);
      if ((steps -= 1 + (whole.length >> 6)) < 0) break;
      if (whole.length <= own.length || !whole.includes(own)) continue;
      for (let x = i; x > p; x--) for (let y = x, at = 0; y < q && steps-- > 0; y++) {
        if (!whole.startsWith(sa(y), at)) break;
        at += sa(y).length;
        if (at === whole.length) { if (y > x && y >= i) return j; if (y >= i) break; }
      }
    }
    // the one line there and the one line there now: written anew in its place (one that reads just as another did: put in)
    return q - p === 2 && there.length === 1 && j1 - j0 === 1 && !old[there[0]] ? there[0] : -1;
  };
  became.twins = (i) => { const l = []; for (const { x, y } of or.get(i) || []) for (let j = x; j <= y; j++) if (j !== to[i]) l.push(j); return l; };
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
  // the heading a line stands under, its number
  let unders = null;
  const under = (j) => { if (!unders) { let h = -1; unders = after.map((b, k) => { const u = h; if (/^h[1-6]$/.test(b.type)) h = k; return u; }); } return unders[j]; };
  // the one line that reads so now, where none did before; else, of those that weren't there before, the one between the
  // lines it was between (-1: none, or more than one)
  let had = null;
  const anew = (w, o, older) => {
    now(0); then(0);
    const l = wb.flatMap((x, j) => (x === w ? [j] : []));
    // (nor another line of his that he has now given these words, unless it is where it was: an Undo)
    if (l.length === 1 && !wa.includes(w)) return !restored && o.round && !inPlace(o, l[0]) && before.some((_, i) => then(i) && to(i) === l[0]) ? -1 : l[0];
    if (l.length <= wa.filter((x) => x === w).length || !o.round || older) return -1;
    // (long after: nor one that may have been there)
    const soon = o.just || restored;
    had ||= [new Set(before.map((_, i) => to(i))), new Set(before.flatMap((_, i) => to.twins?.(i) || []))];
    const at = l.filter((j) => !had[0].has(j) && (soon || !had[1].has(j)) && inPlace(o, j));
    return at.length === 1 ? at[0] : -1;
  };
  const inPlace = (o, j) => round(now, j).every((x, k) => x === o.round[k]);
  for (const s of items) for (const o of nodesOf(s)) {
    if (typeof o.lost === "string") {
      // put back in the very next save (an Undo, cut and pasted), or later in its old place, or with a version restored: the
      // one line that reads so again (where another reads so too: the one in its old place). Anywhere else the same words may be another line he writes. (As it read last, else as
      // when the suggestion was made: a few Undos. Not for two lines of one suggestion.)
      const only = (w, older) => (w && !nodesOf(s).some((x) => x !== o && x.hint !== o.hint && (x.lost ?? x.line) === w) ? anew(w, o, older) : -1);
      let j = only(o.lost);
      const older = j < 0 && wordsOf(o) !== o.lost;
      if (older) j = only(wordsOf(o), true);
      if (j >= 0 && (older || !o.just) && !restored && !(o.round && inPlace(o, j))) j = -1;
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
    // (nor when one stands in another section: it reads the same, but it isn't the same to him)
    if (j < 0 || those.includes(-1) || [...or].some((x) => now(x) !== now(j) || under(x) !== under(j))) { lose(o, round(then, o.hint)); continue; }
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
