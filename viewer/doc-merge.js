// OpenRender docs: putting one person's change onto a text someone else changed too. No DOM.
//
//   merge3       a page with unsaved words and the latest saved text: both sides' changes in one list of blocks.
//   revert       an Undo (or Redo): takes one step of a person's own back out of the text as it is now, and leaves
//                what came in from elsewhere since.
//
// Both are the same work (apply): the change from a base to another text, put onto the current one. Blocks are told
// apart by id, so a block that moved, or has new ones above it, is still that block; inside a block the change goes in
// word by word. They differ only where both changed the same words: merge3 keeps both blocks, one under the other, and
// flags them; revert leaves the words that are there now.

import { isArt, readArt, writeArt } from "./doc-art.js";
import { serializeInline, blockKey, plainOf, plainRuns, normRuns, runMarks, ATOM, TEXT_TYPES, sumCols, sumRow } from "./doc-md.js";

const isText = (b) => !!b && TEXT_TYPES.includes(b.type);
const isWords = (b) => isText(b) || b?.type === "code";          // a block that is a run of words
const WORD = /[\p{L}\p{N}]/u;
const SINGLE = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}";       // written without spaces
const IN = `(?:(?![${SINGLE}])[\\p{L}\\p{M}\\p{N}_'’])`;
// A number is one word, with its point, comma, colon or dashes: 1.75, 21,000, 12:45, 2026-12-25.
const TOKEN = new RegExp(`[${SINGLE}]|${IN}*\\p{N}(?:[.,:/-]\\p{N}${IN}*)+|${IN}+|\\n|[^\\S\\n]+|.`, "gsu");
const DIGIT = /\p{N}/u;

// ---------- blocks: copies and comparing

export function cloneBlock(b) {
  const c = { ...b, attrs: { ...(b.attrs || {}) } };
  if (b.inl) c.inl = b.inl.map((r) => ({ ...r, ...(r.options ? { options: [...r.options] } : {}) }));
  if (b.rows) c.rows = b.rows.map((row) => row.map((cell) => cell.map((r) => ({ ...r }))));
  if (b.aligns) c.aligns = [...b.aligns];
  return c;
}

function eq(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return isNone(a) && isNone(b);
  if (typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => eq(x, b[i]));
  for (const k in a) if (!eq(a[k], b[k])) return false;
  for (const k in b) if (!(k in a) && !isNone(b[k])) return false;
  return true;
}
const isNone = (v) => v == null || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);
// How a block was written, not what it says.
const ASIDE = new Set(["id", "raw", "snug", "dirty", "fromSrc", "kidCount"]);
// Two blocks say the same.
export function sameBlock(a, b) {
  if (a === b) return true;
  if (!a || !b || a.type !== b.type) return false;
  for (const k in a) if (!ASIDE.has(k) && !eq(a[k], b[k])) return false;
  for (const k in b) if (!ASIDE.has(k) && !(k in a) && !isNone(b[k])) return false;
  return true;
}

let keys = new WeakMap();          // for one merge: the editor changes its blocks in place
// In a merge a space at the end of a line is no difference: it's in the block the page has and in no text read back.
let exact = false;
const keyOf = (b) => { let k = keys.get(b); if (k == null) { k = blockKey(b); keys.set(b, k = exact || !isText(b) ? k : k.replace(/[ \t]+$/, "")); } return k; };
// The same once saved: a block read from the server and the one typed here may hold it a little differently.
const samePage = (a, b) => sameBlock(a, b) || keyOf(a) === keyOf(b);

// ---------- longest common subsequence of two key lists: [[i, j], ...]; weigh(key): what a match is worth

export function lcs(a, b, weigh = null) {
  const pairs = [];
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) { pairs.push([s, s]); s++; }
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const A = a.slice(s, a.length - e), B = b.slice(s, b.length - e);
  const n = A.length, m = B.length;
  if (n && m) {
    if (n * m > 4e6) {
      // Too big to compare every pair: match equal keys in order (each key's next place in B looked up, not searched for,
      // so a list whose keys all changed takes n + m steps and not n x m).
      const at = new Map();
      for (let k = 0; k < m; k++) { const l = at.get(B[k]); if (l) l.push(k); else at.set(B[k], [k]); }
      const next = new Map();
      let j = 0;
      for (let i = 0; i < n && j < m; i++) {
        const l = at.get(A[i]);
        if (!l) continue;
        let c = next.get(A[i]) || 0;
        while (c < l.length && l[c] < j) c++;
        next.set(A[i], c);
        if (c < l.length) { pairs.push([s + i, s + l[c]]); j = l[c] + 1; }
      }
    } else {
      const W = m + 1;
      const t = new Uint32Array((n + 1) * W), w = weigh && A.map(weigh);
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
        t[i * W + j] = A[i] === B[j] ? t[(i + 1) * W + j + 1] + (w ? w[i] : 1) : Math.max(t[(i + 1) * W + j], t[i * W + j + 1]);
      }
      let i = 0, j = 0;
      while (i < n && j < m) {
        if (A[i] === B[j]) { pairs.push([s + i, s + j]); i++; j++; }
        else if (t[(i + 1) * W + j] >= t[i * W + j + 1]) i++;
        else j++;
      }
    }
  }
  for (let k = 0; k < e; k++) pairs.push([a.length - e + k, b.length - e + k]);
  return pairs;
}

// The most entries of a list of numbers that already stand in rising order (their places in the list).
function rising(nums) {
  const tails = [], prev = new Array(nums.length);
  nums.forEach((v, i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (nums[tails[mid]] < v) lo = mid + 1; else hi = mid; }
    prev[i] = lo ? tails[lo - 1] : -1;
    tails[lo] = i;
  });
  const out = new Set();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) out.add(i);
  return out;
}

// ---------- which item of one list is which of another, when only what they say tells

const words = (s) => s.match(TOKEN)?.filter((w) => WORD.test(w)) || [];
export function alike(a, b) {           // 0 to 1: how much two texts share, by words or by a common start and end
  if (a === b) return 1;
  if (!a || !b) return 0;
  const max = Math.max(a.length, b.length), min = Math.min(a.length, b.length);
  let p = 0, s = 0;
  while (p < min && a[p] === b[p]) p++;
  while (s < min - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const wa = words(a), wb = words(b), bag = new Map();
  for (const w of wa) bag.set(w, (bag.get(w) || 0) + 1);
  let hit = 0;
  for (const w of wb) { const n = bag.get(w) || 0; if (n) { hit++; bag.set(w, n - 1); } }
  return Math.max((p + s) / max, wa.length + wb.length ? (2 * hit) / (wa.length + wb.length) : 0);
}

// Pairs [i, j]: the same item in a and x. Equal ones in order first, then equal ones that moved, then, between two
// pairs, the ones that read most alike, and where as many are left on both sides, one for one.
// least: how long a key must be to pair as moved by itself (a short line, "OK", is too often somewhere else as well).
// oneForOne: where as many are left on both sides between two pairs, they pair in order (paragraphs rewritten); a
// table's rows and columns only pair when they read alike (a column whose every word differs isn't the same column).
function pairUp(a, x, { key, like, kin = () => true, moves = true, least = 9, oneForOne = true }) {
  const ka = a.map(key), kx = x.map(key);
  const pairs = lcs(ka, kx);
  const inA = new Set(pairs.map((p) => p[0])), inX = new Set(pairs.map((p) => p[1]));
  const fixed = [...pairs, [a.length, x.length]];
  if (moves) {
    const free = new Map();
    kx.forEach((k, j) => { if (!inX.has(j) && k.length >= least) { if (!free.has(k)) free.set(k, []); free.get(k).push(j); } });
    ka.forEach((k, i) => { if (inA.has(i)) return; const j = free.get(k)?.shift(); if (j != null) { pairs.push([i, j]); inA.add(i); inX.add(j); } });
  }
  let i0 = 0, j0 = 0;
  for (const [i1, j1] of fixed) {
    const I = [], J = [];
    for (let i = i0; i < i1; i++) if (!inA.has(i)) I.push(i);
    for (let j = j0; j < j1; j++) if (!inX.has(j)) J.push(j);
    i0 = i1 + 1; j0 = j1 + 1;
    if (!I.length || !J.length) continue;
    const n = I.length, m = J.length, got = [];
    if (n * m <= 4e4 && (n > 1 || m > 1 || !oneForOne)) {
      const W = m + 1, t = new Float64Array((n + 1) * W), s = new Float64Array(n * m);
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
        const v = kin(a[I[i]], x[J[j]]) ? like(a[I[i]], x[J[j]]) : 0;
        // (each pair counts by how much more than barely alike it reads: one line that kept most of its words is that
        // line, before two lines that share a "from the" with two others; else a line rewritten beside a line taken out
        // and one put in takes another's place, and with it his caret)
        s[i * m + j] = v >= 0.4 ? v - 0.35 : 0;
        t[i * W + j] = Math.max(t[(i + 1) * W + j], t[i * W + j + 1], s[i * m + j] ? t[(i + 1) * W + j + 1] + s[i * m + j] : 0);
      }
      for (let i = 0, j = 0; i < n && j < m;) {
        if (s[i * m + j] && t[i * W + j] === t[(i + 1) * W + j + 1] + s[i * m + j]) { got.push([i, j]); i++; j++; }
        else if (t[(i + 1) * W + j] >= t[i * W + j + 1]) i++;
        else j++;
      }
    }
    let p = 0, q = 0;
    for (const [i, j] of [...got, [n, m]]) {
      if (oneForOne && i - p === j - q) for (; p < i; p++, q++) if (kin(a[I[p]], x[J[q]])) pairs.push([I[p], J[q]]);
      p = i + 1; q = j + 1;
      if (i < n) pairs.push([I[i], J[j]]);
    }
  }
  // One that moved and changed: the same when most of it is.
  if (moves) {
    const pa = new Set(pairs.map((p) => p[0])), px = new Set(pairs.map((p) => p[1]));
    const I = a.map((_, i) => i).filter((i) => !pa.has(i)), J = new Set(x.map((_, j) => j).filter((j) => !px.has(j)));
    if (I.length * J.size <= 4e4) for (const i of I) {
      let best = -1, top = 0.6;
      for (const j of J) { const v = kin(a[i], x[j]) ? like(a[i], x[j]) : 0; if (v > top) { best = j; top = v; } }
      if (best >= 0) { pairs.push([i, best]); J.delete(best); }
    }
  }
  return pairs;
}
const kindOf = (b) => (isText(b) ? "text" : b.type);
// Charts and diagrams may say who they are: the same id is the same block, whatever it shows now.
const artId = (b) => (isArt(b) && readArt(b).id) || "";
export const blockPairs = (a, x) => pairUp(a, x, {
  key: blockKey, kin: (p, q) => kindOf(p) === kindOf(q) && (artId(p) === artId(q) || !artId(p) || !artId(q)),
  like: (p, q) => (p.type === "image" ? (p.src === q.src ? 1 : 0) : artId(p) && artId(p) === artId(q) ? 1 : alike(plainOf(p), plainOf(q))),
});

// Give blocks read again from the server the ids the same blocks had, so what is kept by id (Undo, a fold) still holds.
export function adoptIds(old, blocks) {
  const taken = new Set(blocks.map((b) => b.id).filter(Boolean));
  for (const [i, j] of blockPairs(old, blocks)) if (!blocks[j].id && old[i].id && !taken.has(old[i].id)) { blocks[j].id = old[i].id; taken.add(old[i].id); }
  return blocks;
}

// ---------- words

// Words as tokens: {t: what it compares by, text, m: the marks of each character, atom?}.
function tokens(runs) {
  const out = [];
  let text = "", marks = [];
  const flush = () => { let at = 0; for (const t of text.match(TOKEN) || []) { out.push({ t, text: t, m: marks.slice(at, at + t.length) }); at += t.length; } text = ""; marks = []; };
  for (const r of runs || []) {
    if (r.atom) { flush(); out.push({ t: ATOM + JSON.stringify(r), text: ATOM, atom: r, m: [] }); continue; }
    const m = runMarks(r);
    text += r.text;
    for (let i = 0; i < r.text.length; i++) marks.push(m);
  }
  flush();
  return out;
}
function runsOf(toks) {
  const out = [];
  for (const k of toks) {
    if (k.atom) { out.push({ ...k.atom }); continue; }
    for (let i = 0; i < k.text.length;) {
      let j = i + 1;
      while (j < k.text.length && k.m[j] === k.m[i]) j++;
      out.push({ ...(k.m[i] || {}), text: k.text.slice(i, j) });
      i = j;
    }
  }
  return normRuns(out);
}
const textOf = (toks) => toks.map((k) => k.text).join("");
const isWord = (k) => !!k && !k.sep && (!!k.atom || WORD.test(k.text));
const isGap = (k) => !!k && !k.sep && !k.atom && /^[^\S\n]+$/.test(k.text);
const NEVER_GLUED = new RegExp(`[${SINGLE}]`, "u");
// Two words that came from different sides never run together into one.
const glues = (a, b) => isWord(a) && isWord(b) && !a.atom && !b.atom && !NEVER_GLUED.test(a.text) && !NEVER_GLUED.test(b.text);
const space = () => ({ t: " ", text: " ", m: [{}] });
// ...nor a word to the end of a sentence or a clause of the other's ("here." and "Delta": "here. Delta").
const ENDS = /[.,;:!?)\]}”’»]$/u;
const afterEnd = (x, y) => !!x && !x.sep && !x.atom && !isGap(x) && ENDS.test(x.text) && isWord(y) && !y.atom;
function join(a, b) {
  const x = a[a.length - 1], y = b[0];
  if (glues(x, y) || afterEnd(x, y)) a.push(space());
  else if (isGap(x) && isGap(y)) b = b.slice(1);
  for (const k of b) a.push(k);
  return a;
}

// One value changed on two sides: the side that changed it wins, the current one when both did.
const pick = (a, c, p) => (eq(c, a) ? p : c);
function pickKeys(a, c, p, skip) {
  const out = {};
  for (const k of new Set([...Object.keys(c), ...Object.keys(p)])) { if (skip?.has(k)) continue; const v = pick(a[k], c[k], p[k]); if (v !== undefined && v !== null) out[k] = v; }
  return out;
}
// The same word on all three: its style.
function styled(a, c, p) {
  if (c.atom || c.sep) return c;
  let last = null;
  const m = c.m.map((mc, i) => {
    const ma = a.m[i], mp = p.m[i];
    if (mp === ma || eq(mp, ma)) return mc;
    if (last && last.ma === ma && last.mc === mc && last.mp === mp) return last.out;
    last = { ma, mc, mp, out: pickKeys(ma, mc, mp) };
    return last.out;
  });
  return { ...c, m };
}

const keysOf = (toks) => toks.map((k) => k.t);
// The same words in two lists of tokens: a long word counts for more than a space or a break.
const worth = (t) => (t[0] !== "\u0001" && WORD.test(t) ? 2 * Math.min(t.length, 50) : 1);
const shared = (x, y) => lcs(keysOf(x), keysOf(y), worth);
// The same, for telling where a change goes: a space or a full stop both have says nothing by itself, only next to a
// word they share. (In a paragraph written anew every space is "the same", and a word of mine would land anywhere in it.)
function anchored(x, y) {
  const pairs = shared(x, y), m = new Map(pairs), firm = (i, j) => x[i]?.sep || (isWord(x[i]) && m.get(i) === j);
  const ends = (i, j) => (i < 0 && j < 0) || (i === x.length && j === y.length);
  const keep = new Map(pairs.filter(([i, j]) => firm(i, j)));
  for (const list of [pairs, pairs.slice().reverse()]) for (const [i, j] of list) if (!keep.has(i) && ((keep.get(i - 1) === j - 1 && j > 0) || (keep.get(i + 1) === j + 1) || ends(i - 1, j - 1) || ends(i + 1, j + 1))) keep.set(i, j);
  return keep;
}
const textSame = (x, y) => x.length === y.length && x.every((k, i) => k.t === y[i].t);

// Both sides' changes to a list of tokens, in one list; null when both changed the same words. Added at the same place:
// theirs (p) first, they were saved first. Of words both started with the same letters (a save whose answer was lost),
// the shared part goes in once.
function mergeTokens(a, c, p, chars = false) {
  const mc = chars ? new Map(shared(a, c)) : anchored(a, c), mp = chars ? new Map(shared(a, p)) : anchored(a, p);
  const out = [];
  let ai = 0, ci = 0, pi = 0;
  for (let k = 0; k <= a.length; k++) {
    if (k < a.length && !(mc.has(k) && mp.has(k))) continue;
    const ce = k < a.length ? mc.get(k) : c.length, pe = k < a.length ? mp.get(k) : p.length;
    const A = a.slice(ai, k), C = c.slice(ci, ce), P = p.slice(pi, pe);
    let add;
    if (textSame(C, A)) add = textSame(P, A) ? C.map((x, i) => styled(A[i], x, P[i])) : P;
    else if (textSame(P, A)) add = C;
    else if (textSame(C, P)) add = C;
    else if (!A.length) add = bothAdded(C, P, chars && { before: a[k - 1], after: a[k] });
    else if (!chars && A.every(isGap)) add = bothAdded(C, P);
    else add = chars ? null : sideBySide(A, C, P, a[ai - 1], a[k]) || lettersOf(A, C, P);
    if (!add) return null;
    if (chars) out.push(...add); else join(out, add);
    if (k < a.length) { if (chars) out.push(styled(a[k], c[ce], p[pe])); else join(out, [styled(a[k], c[ce], p[pe])]); }
    ai = k + 1; ci = ce + 1; pi = pe + 1;
  }
  return out;
}
function bothAdded(C, P, inWord) {
  if (inWord) {
    // Inside one word, or at its end: "cart" and "cast" out of "cat" don't make a word together.
    if (WORD.test(inWord.before?.text || "") && WORD.test(C[0].text) && WORD.test(P[0].text)) return null;
    if (WORD.test(inWord.after?.text || "") && WORD.test(C[C.length - 1].text) && WORD.test(P[P.length - 1].text)) return null;
    // Letters alone say nothing about which word they are of: only when one wrote on where the other stopped.
    const [x, y] = C.length > P.length ? [C, P] : [P, C];
    return y.every((k, i) => k.t === x[i].t) ? x : C.some(isWord) && P.some(isWord) ? null : [...P, ...C];
  }
  const brk = (X) => X.some((k) => k.sep) && !X.some(isWord);
  if (brk(C) && brk(P)) return C.filter((k) => k.sep).length >= P.filter((k) => k.sep).length ? C : P;      // Return, pressed by both
  let s = 0, e = 0;
  const n = Math.min(C.length, P.length);
  while (s < n && C[s].t === P[s].t) s++;
  while (e < n - s && C[C.length - 1 - e].t === P[P.length - 1 - e].t) e++;
  // A lone space both added is no start in common.
  if (!C.slice(0, s).some(isWord)) s = 0;
  if (!C.slice(C.length - e).some(isWord)) e = 0;
  const c = C.slice(s, C.length - e), p = P.slice(s, P.length - e), tail = C.slice(C.length - e);
  const cs = c.findIndex((k) => k.sep), ps = p.findIndex((k) => k.sep);
  let mid;
  if (cs < 0 && ps < 0) mid = join([...p], c);
  else if (cs === 0 && ps === 0) mid = [...c, ...p];          // new blocks on both sides: mine, then theirs
  else if (cs < 0) mid = join([...p.slice(0, ps)], c).concat(p.slice(ps));
  else if (ps < 0) mid = join([...p], c);
  else return null;
  return [...C.slice(0, s), ...mid, ...tail];
}
// A stretch both sides changed, but not the same words of it: one changed a word, the other joined the next line to it, or
// wrote a word beside it. Null when a word was changed by both, or one wrote between words the other took out.
function sideBySide(A, C, P, prev, next) {
  const added = (X) => shared(A, X).length === A.length;
  if (!A.some((k) => k.sep) && !added(C) && !added(P)) return null;
  const side = (X) => {
    const m = new Map(shared(A, X)), ins = A.map(() => []).concat([[]]);
    let g = 0, x = 0;
    for (let i = 0; i <= A.length; i++) {
      const to = i < A.length ? m.get(i) : X.length;
      if (to == null) continue;
      if (to > x) ins[g] = X.slice(x, to);          // it stands where the words it replaces started
      g = i + 1; x = to + 1;
    }
    return { m, ins };
  };
  const c = side(C), p = side(P), goes = (s, i) => isWord(A[i]) && !s.m.has(i);
  for (let i = 0; i < A.length; i++) if (goes(c, i) && goes(p, i)) return null;
  // Whether the words beside gap g, in its line, went on that side: what was written there has no place any more.
  const cut = (s, g) => {
    const at = (i, by) => { for (; i >= 0 && i < A.length; i += by) { if (A[i].sep) return 0; if (isWord(A[i])) return goes(s, i) ? -1 : 1; } const k = by < 0 ? prev : next; return k && !k.sep ? 1 : 0; };
    const l = at(g - 1, -1), r = at(g, 1);
    return l <= 0 && r <= 0 && l + r < 0;
  };
  for (let g = 0; g <= A.length; g++) if ((c.ins[g].some(isWord) && cut(p, g)) || (p.ins[g].some(isWord) && cut(c, g))) return null;
  const out = [];
  for (let g = 0; g <= A.length; g++) {
    const x = c.ins[g], y = p.ins[g];
    // (A word written before the one the other changed stays before it.)
    const add = !x.length || textSame(x, y) ? y : !y.length ? x : goes(p, g) && c.m.has(g) ? join([...x], y) : goes(c, g) && p.m.has(g) ? join([...y], x) : bothAdded(x, y);
    if (!add) return null;
    join(out, add);
    if (g < A.length && c.m.has(g) && p.m.has(g)) join(out, [styled(A[g], C[c.m.get(g)], P[p.m.get(g)])]);
  }
  return out;
}
// The same word changed on both sides, letter by letter: fine while one of them only added letters. Never a number: 4 made
// 40 here and 34 there is no 340.
function lettersOf(A, C, P) {
  if ([...A, ...C, ...P].some((k) => k.sep || k.atom || DIGIT.test(k.text))) return null;
  const split = (toks) => toks.flatMap((k) => { let at = 0; return [...k.text].map((ch) => { const m = k.m.slice(at, at + ch.length); at += ch.length; return { t: ch, text: ch, m }; }); });
  const a = split(A), c = split(C), p = split(P);
  if (a.length * Math.max(c.length, p.length) > 4e6) return null;
  const kept = (x) => lcs(keysOf(a), keysOf(x)).length === a.length;
  if (!kept(c) && !kept(p)) return null;
  return mergeTokens(a, c, p, true);
}

// The same for plain text (Markdown, code).
export function mergeText(base, mine, theirs) {
  if (mine === theirs || base === theirs) return mine;
  if (base === mine) return theirs;
  const t = (s) => tokens([{ text: s }]);
  const out = mergeTokens(t(base), t(mine), t(theirs));
  return out && textOf(out);
}

// Take a change of my own back out (a: the text right after it, p: right before it) of the words as they are now (c).
// What I added goes, word by word, unless someone changed that word; what I took out comes back; what is theirs stays.
function revertTokens(a, c, p) {
  const ac = kept(a, c), ap = new Map(shared(a, p));
  // A space I typed before a word stays with that word, when they put words with a space of their own in front.
  for (let i = a.length - 2; i >= 0; i--) {
    const to = ac.get(i + 1);
    if (isGap(a[i]) && ac.has(i) && !ap.has(i) && !ap.has(i + 1) && to - 1 > ac.get(i) && c[to - 1].t === a[i].t) ac.set(i, to - 1);
  }
  const own = new Set(ac.values());
  // A break (the start of a block) I made goes, unless the block holds nothing of mine any more but words of theirs.
  const gone = new Set();
  a.forEach((k, i) => {
    if (!k.sep || ap.has(i) || !ac.has(i)) return;
    let stays = false, theirs = false;
    for (let j = i + 1; j < a.length && !a[j].sep; j++) if (ap.has(j) && isWord(a[j])) stays = true;
    for (let j = ac.get(i) + 1; j < c.length && !c[j].sep; j++) if (!own.has(j) && isWord(c[j])) theirs = true;
    if (stays || !theirs) gone.add(i);
  });
  // What I took out, by the place in a it comes back at: the start of the stretch I wrote in its stead.
  const back = new Map();
  let from = 0, pi = 0;
  for (let i = 0; i <= a.length; i++) {
    const pe = i < a.length ? ap.get(i) : p.length;
    if (pe == null) continue;
    const list = p.slice(pi, pe), mine = a.slice(from, i);
    // One word of mine that they changed again is theirs now. More than a word I took out comes back beside it.
    const over = mine.some(isWord) && mine.every((k, j) => !isWord(k) || !ac.has(from + j));
    if (list.length && !(over && list.filter(isWord).length <= 1 && !list.some((k) => k.sep))) back.set(from, { list, to: i });
    from = i + 1; pi = pe + 1;
  }
  const out = [];
  let ci = 0, last = null;
  for (let i = 0; i <= a.length; i++) {
    const ce = i < a.length ? ac.get(i) : c.length;
    if (back.has(i)) { last = back.get(i); join(out, last.list); }
    if (ce == null) continue;
    const theirs = c.slice(ci, ce);
    ci = ce + 1;
    // (They may have put the same words back themselves.)
    if (theirs.length && !(last && i <= last.to && textSame(theirs, last.list))) join(out, theirs);
    if (i === a.length) break;
    if (ap.has(i)) join(out, [styled(a[i], c[ce], p[ap.get(i)])]);
    else if (a[i].sep && !(gone.has(i) && out.length)) out.push(c[ce]);
  }
  return out;
}
// Words of a still in c. When most around them was rewritten, a word or a space they happen to share isn't mine any more.
function kept(a, c) {
  let pairs = shared(a, c);
  if (pairs.length === a.length) return new Map(pairs);
  const size = (toks, x, y) => { let n = 0; for (let i = x; i < y; i++) n += toks[i].sep ? 0 : toks[i].text.length; return n; };
  for (let again = true; again;) {
    again = false;
    const runs = [];
    for (const p of pairs) { const r = runs[runs.length - 1]; if (r && p[0] === r[1][0] + 1 && p[1] === r[1][1] + 1) { r[1] = p; r[2].push(p); } else runs.push([p, p, [p]]); }
    const edit = (k) => {          // how much was rewritten before run k
      const s = k ? runs[k - 1][1] : [-1, -1], e = k < runs.length ? runs[k][0] : [a.length, c.length];
      const del = size(a, s[0] + 1, e[0]), ins = size(c, s[1] + 1, e[1]);
      return del && ins ? Math.max(del, ins) : 0;          // words only added or only taken out rewrite nothing
    };
    for (let k = 0; k < runs.length; k++) {
      const n = size(a, runs[k][0][0], runs[k][1][0] + 1);
      if (n && n <= edit(k) && n <= edit(k + 1)) { const drop = new Set(runs[k][2].filter((p) => !a[p[0]].sep)); pairs = pairs.filter((p) => !drop.has(p)); again = true; break; }
    }
  }
  return new Map(pairs);
}

// ---------- one block, or a few next to each other, changed on both sides

const CONTENT = new Set([...ASIDE, "inl", "text", "rows", "aligns"]);
const meta = (a, c, p) => ({ ...pickKeys(a, c, p, CONTENT), attrs: pickKeys(a.attrs || {}, c.attrs || {}, p.attrs || {}) });
const sepOf = (b) => ({ t: "\u0001" + b.id, sep: true, text: "", b, m: [] });
const flat = (list) => list.flatMap((b) => [sepOf(b), ...tokens(b.type === "code" ? [{ text: b.text || "" }] : b.inl)]);

// How much there is to compare, past what two lists start and end with in common.
function far(x, y) {
  let s = 0, e = 0;
  const n = Math.min(x.length, y.length);
  while (s < n && x[s].t === y[s].t) s++;
  while (e < n - s && x[x.length - 1 - e].t === y[y.length - 1 - e].t) e++;
  return (x.length - s - e) * (y.length - s - e);
}

// Lines of words (text, code): merged as one stretch, so a line split or joined on one side takes the other's words
// along. Null when both changed the same words (never when undo).
function mergeWords(A, C, P, undo) {
  const a = flat(A), c = flat(C), p = flat(P);
  if (Math.max(far(a, c), far(a, p)) > 4e6) return null;
  const toks = undo ? revertTokens(a, c, p) : mergeTokens(a, c, p);
  if (!toks) return null;
  const by = (list) => new Map(list.map((b) => [b.id, b]));
  const ba = by(A), bc = by(C), bp = by(P), out = [], seen = new Set();
  let cur = null;
  for (const k of toks) {
    // (Words left without the start of their block take that of the first one here.)
    if (k.sep && cur?.lent && cur.id === k.b.id) cur.seam = true;
    else if (k.sep) out.push(cur = { id: k.b.id, toks: [] });
    else {
      if (!cur) out.push(cur = { id: C[0].id, toks: [], lent: true });
      if (cur.seam) { join(cur.toks, [k]); cur.seam = false; } else cur.toks.push(k);
    }
  }
  // A block that only held words of mine goes with them.
  const spent = ({ id, toks: list }) => undo && out.length > 1 && !bp.has(id) && !list.some((k) => k.atom || k.text.trim()) && (ba.has(id) || plainOf(bc.get(id)).trim());
  return out.filter((o) => !spent(o)).map(({ id, toks: list }) => {
    if (seen.has(id)) id = undefined; else seen.add(id);
    const x = ba.get(id), y = bc.get(id), z = bp.get(id);
    const own = x && y && z ? meta(x, y, z) : Object.fromEntries(Object.entries(y || z || { type: "p" }).filter(([k]) => !CONTENT.has(k)));
    const b = { ...own, id };
    if (b.type === "code") b.text = textOf(list); else { b.inl = runsOf(list); b.attrs = b.attrs || {}; b.indent = b.indent || 0; }
    if (y && sameBlock(b, y)) return y;
    if (z && sameBlock(b, z)) return z;
    return { ...b, raw: null, dirty: true };
  });
}

// Rows or columns: those of c, without the ones the change took out (unless keep: c wrote in it), with the ones it put in
// and the ones c took out that the change wrote in (keepP). twin(jc, jp): one c put in and one p put in at the same
// place are the same one (an Undo that puts back a column someone already brought back: there once).
function mergeLine(n, a2c, a2p, np, keep, keepP = () => false, twin = null) {
  const c2a = new Map([...a2c].map(([i, j]) => [j, i])), p2a = new Map([...a2p].map(([i, j]) => [j, i]));
  const out = [];
  for (let j = 0; j < n; j++) {
    const a = c2a.get(j);
    if (a != null && !a2p.has(a) && !keep(a, j)) continue;
    out.push({ a, c: j, p: a == null ? undefined : a2p.get(a) });
  }
  // Where p's j goes: after the one that comes before it in p, else (for one c also has) after the one before it in a.
  const place = (j) => {
    for (let k = j - 1; k >= 0; k--) { const at = out.findIndex((x) => x.p === k); if (at >= 0) return at; }
    return -1;
  };
  for (let j = 0; j < np; j++) {
    const a = p2a.get(j);
    if (a != null && (a2c.has(a) || !keepP(a, j))) continue;
    const at = place(j);
    if (a == null && twin) {
      // the ones c put in right there
      let k = at + 1, hit = -1;
      for (; k < out.length && out[k].a == null && out[k].p == null; k++) if (twin(out[k].c, j)) { hit = k; break; }
      // (or one back already in another place, moved since: the very same words)
      if (hit < 0) hit = out.findIndex((x) => x.a == null && x.p == null && twin(x.c, j, true));
      if (hit >= 0) { out[hit].p = j; continue; }
    }
    out.splice(at + 1, 0, { a, p: j });
  }
  return out;
}
// A cell where one side only took words out (x) and the other wrote (y): y's words without the ones x took out, or null.
function onlyTaken(a, x, y) {
  const ta = tokens(a), tx = tokens(x), ty = tokens(y), key = (k) => (k.atom ? `\u0000${k.atom}` : k.text);
  let i = 0;
  for (const k of ta) if (i < tx.length && key(tx[i]) === key(k)) i++;
  if (i < tx.length) return null;                    // x put something in too
  const gone = new Map();
  let j = 0;
  for (const k of ta) { if (j < tx.length && key(tx[j]) === key(k)) j++; else gone.set(key(k), (gone.get(key(k)) || 0) + 1); }
  const out = [];
  for (const k of ty) { const n = gone.get(key(k)) || 0; if (n && key(k).trim()) { gone.set(key(k), n - 1); continue; } out.push(k); }
  // (the space a word took with it: one space between the words left)
  return out.filter((k, n) => k.atom || k.text.trim() || (n > 0 && n < out.length - 1 && (out[n - 1].atom || out[n - 1].text.trim())));
}
// whole: a cell is one thing, not words. win: where both changed the same cell, p's.
function mergeTable(A, C, P, undo, whole = false, win = false) {
  const cellKey = (r) => serializeInline(r || []);
  const wide = (b) => Math.max(1, ...b.rows.map((r) => r.length));
  const cols = (b) => Array.from({ length: wide(b) }, (_, k) => b.rows.map((r) => plainRuns(r[k])).join("\n"));
  const rows = (b) => b.rows.map((r) => r.map(cellKey).join("\t"));
  // (A row moved up or down, Cmd+Shift+Up or Down, is the same row: what the other side wrote in it goes with it.)
  const line = (x, y, same, moves = false, like = alike) => new Map(same ? x.map((_, i) => [i, i]) : pairUp(x, y, { key: (s) => s, like, moves, least: 1, oneForOne: false }));
  // (a row that still starts with the same label is the same row, its figures written over: | Plum | 3 | to | Plum | 12 |)
  const rowLike = (x, y) => { const fx = x.split("\t")[0]; return fx.trim() && fx === y.split("\t")[0] ? Math.max(0.5, alike(x, y)) : alike(x, y); };
  // (column for column only when each still reads like the one in its place: as many columns isn't the same columns)
  const colsOf = (X) => { const ca = cols(A), cx = cols(X); return line(ca, cx, ca.length === cx.length && ca.every((c, i) => c === cx[i] || alike(c, cx[i]) >= 0.4)); }, rowsOf = (X) => { const ra = rows(A), rx = rows(X); return line(ra, rx, ra.length === rx.length && wide(A) === wide(X) && ra.filter((k, i) => k !== rx[i]).length <= 1 && ra.every((k, i) => k === rx[i] || rowLike(k, rx[i]) >= 0.4), true, rowLike); };
  const cc = colsOf(C), cp = colsOf(P), rc = rowsOf(C), rp = rowsOf(P);
  const changed = (ra, ca, rj, cj) => cellKey(A.rows[ra]?.[ca]) !== cellKey(C.rows[rj]?.[cj]);
  // the rows or columns a side put in, with words in them where the other line crosses
  const newIn = (X, map, n) => { const had = new Set(map.values()); return Array.from({ length: n }, (_, j) => j).filter((j) => !had.has(j)); };
  const addedRowsC = newIn(C, rc, C.rows.length), addedRowsP = newIn(P, rp, P.rows.length), addedColsC = newIn(C, cc, wide(C)), addedColsP = newIn(P, cp, wide(P));
  const words = (x) => !!plainRuns(x || []).trim();
  // A row or a column taken out while someone wrote in it stays: taken out on one side, written in on the other.
  const changedP = (ra, ca, rj, cj) => cellKey(A.rows[ra]?.[ca]) !== cellKey(P.rows[rj]?.[cj]);
  // (In an Undo, p is the text before the step: one it lacks that someone since took out stays out.)
  const keepRowP = (a, j) => !undo && ([...cp].some(([ca, cj]) => changedP(a, ca, j, cj)) || addedColsP.some((cj) => words(P.rows[j]?.[cj])));
  const keepColP = (a, j) => !undo && ([...rp].some(([ra, rj]) => changedP(ra, a, rj, j)) || addedRowsP.some((rj) => words(P.rows[rj]?.[j])));
  // A row or column put back on both sides at the same place (an Undo, and an agent's write from before it): the same
  // one, once. (Two put in new, alike in all their words, too.)
  const same = (x, y) => x === y || alike(x, y) >= (undo ? 0.5 : 0.6);
  const rowText = (X, j) => X.rows[j].map((c) => plainRuns(c)).join("\t");
  // (by the first cell only in a table whose first cells name one row each: where they repeat, as months over regions
  // do, two rows put in with the same first cell are two rows)
  const keyed = [A, C, P].every((b) => { const f = rows(b).map((r) => r.split("\t")[0]).filter((x) => x.trim()); return new Set(f).size === f.length; });
  // Two rows put in new, one by each writer, are one row only where no cell would hold both writers' words: in each
  // cell the same words, or one side's words all in the other's (a row put back, and written in by the other since),
  // or words on one side only. Else they are two rows, also with the same first cell. An Undo's row put back and the
  // agent's write from before it are one row, the agent's figures in it (by its first cell, where those name one row
  // each).
  const wordsIn = (x, y) => { const have = new Set(y.split(/\s+/)); return x.split(/\s+/).every((w) => have.has(w)); };
  // (cell for cell by the columns both sides still have, one taken out or put in on a side left out)
  const agree = (jc, jp) => {
    let both = false;
    for (let a = 0; a < wide(A); a++) {
      if (!cc.has(a) || !cp.has(a)) continue;
      const x = plainRuns(C.rows[jc][cc.get(a)] || []).trim(), y = plainRuns(P.rows[jp][cp.get(a)] || []).trim();
      if (x && y) { if (x !== y && !wordsIn(x, y) && !wordsIn(y, x)) return false; both = true; }
    }
    return both;
  };
  const rowTwin = (jc, jp, exact) => (exact ? rowText(C, jc) === rowText(P, jp) : undo ? same(rowText(C, jc), rowText(P, jp)) || (keyed && rowLike(rows(C)[jc], rows(P)[jp]) >= 0.5) : agree(jc, jp));
  const colTwin = (jc, jp, exact) => (exact ? cols(C)[jc] === cols(P)[jp] : same(cols(C)[jc], cols(P)[jp]));
  const R = mergeLine(C.rows.length, rc, rp, P.rows.length, (a, j) => [...cc].some(([ca, cj]) => changed(a, ca, j, cj)) || addedColsC.some((cj) => words(C.rows[j]?.[cj])), keepRowP, rowTwin);
  const K = mergeLine(wide(C), cc, cp, wide(P), (a, j) => [...rc].some(([ra, rj]) => changed(ra, a, rj, j)) || addedRowsC.some((rj) => words(C.rows[rj]?.[j])), keepColP, colTwin);
  let clash = false;
  // A total row's sums ({total=on}) follow the cells above them: added up on each side, they differ whenever both changed
  // a figure, which is no clash. They are added up again on what the merge makes.
  const sumsC = C.total && P.total ? new Set(sumCols(C)) : null, sumsP = sumsC && new Set(sumCols(P));
  const isSum = (r, k) => !!sumsC && r.c === C.rows.length - 1 && r.p === P.rows.length - 1 && sumsC.has(k.c) && sumsP.has(k.p);
  const out = R.map((r) => K.map((k) => {
    const c = r.c != null && k.c != null ? C.rows[r.c]?.[k.c] || [] : null, p = r.p != null && k.p != null ? P.rows[r.p]?.[k.p] || [] : null;
    if (!c || !p) return c || p || [];
    const a = r.a != null && k.a != null ? A.rows[r.a]?.[k.a] || [] : [];
    const ka = cellKey(a), kc = cellKey(c), kp = cellKey(p);
    if (kp === ka || kp === kc) return c;
    if (isSum(r, k)) return c;
    if (r.a == null || k.a == null) {
      // a twin (above): in an Undo what is there now; else the one that holds the other's words, or both
      if (undo) return c;
      const pc = plainRuns(c), pp = plainRuns(p);
      return pc.includes(pp) ? c : pp.includes(pc) ? p : [...c, { text: " " }, ...p];
    }
    if (kc === ka) return p;
    if (whole) { if (win) return p; if (!undo) clash = true; return c; }
    const toks = (undo ? revertTokens : mergeTokens)(tokens(a), tokens(c), tokens(p)) || (!undo && onlyTaken(a, c, p)) || (!undo && onlyTaken(a, p, c));
    if (!toks) { clash = true; return c; }
    return runsOf(toks);
  }));
  if (clash) return null;
  const al = (b, i) => (i == null ? undefined : b.aligns?.[i] || "");
  const merged = { ...meta(A, C, P), rows: out, aligns: K.map((k) => (k.c == null ? al(P, k.p) : k.p == null || k.a == null ? al(C, k.c) : pick(al(A, k.a), al(C, k.c), al(P, k.p))) || "") };
  if (merged.total) sumRow(merged);
  return merged;
}

// Lines changed on both sides: line by line, theirs where both changed the same one, and the lines either added. Null when
// they are too long to go through.
function linesFor(base, mine, theirs) {
  if (mine === base || mine === theirs) return theirs;
  if (theirs === base) return mine;
  const [A, C, P] = [base, mine, theirs].map((t) => t.split("\n"));
  if (A.length * Math.max(C.length, P.length) > 4e6) return null;
  const toC = lineOf(A, C), toP = lineOf(A, P), out = [];
  let c = 0, p = 0;
  const added = (c1, p1) => {
    const v = C.slice(c, c1), w = P.slice(p, p1);
    out.push(...v, ...w.filter((l) => !v.includes(l)));
  };
  A.forEach((l, i) => {
    const m = toC.get(i), t = toP.get(i);
    added(m ?? c, t ?? p);
    if (m != null) c = m + 1;
    if (t != null) p = t + 1;
    if (t == null) return;                                                  // they took it out
    if (m == null) { if (P[t] !== l) out.push(P[t]); return; }      // I took it out, and they left it as it was
    out.push(C[m] === l ? P[t] : P[t] === l ? C[m] : mergeText(l, C[m], P[t]) ?? P[t]);
  });
  added(C.length, P.length);
  return out.join("\n");
}
// Where each line of a is in b: the same line, or between two of those the one most like it.
function lineOf(a, b) {
  const to = new Map();
  let i0 = 0, j0 = 0;
  for (const [i1, j1] of [...lcs(a, b), [a.length, b.length]]) {
    if ((i1 - i0) * (j1 - j0) <= 2500) {
      for (let i = i0, j = j0; i < i1; i++) {
        let best = -1, like = 0.4;
        for (let k = j; k < j1; k++) { const s = a[i].trim() && b[k].trim() ? alike(a[i], b[k]) : 0; if (s > like) { best = k; like = s; } }
        if (best >= 0) { to.set(i, best); j = best + 1; }
      }
    }
    if (i1 < a.length) to.set(i1, j1);
    i0 = i1 + 1; j0 = j1 + 1;
  }
  return to;
}

// A chart or a diagram. Its settings go one by one; a chart's table cell by cell (a number is one thing: 12 made 15 here
// and 18 there is the same cell changed both ways), a diagram's code word by word, and so are a title, a caption and a
// description. Settings it doesn't know are lines: what each side added stays, what either took out goes. win: p was
// just accepted, so where both changed the same thing it is p's, and nothing else of c's goes.
export function mergeArt(a, c, p, undo = false, win = false) {
  const [x, y, z] = [a, c, p].map((b) => { const { problem, big, kind, rows, code, more, ...own } = readArt(b); return { own: { ...own, ...(kind && problem ? { type: kind } : {}) }, rows, code, more: more || [], big }; });
  // (Too big to go through cell by cell: one side's, or both as they are.)
  if ((x.big || y.big || z.big) && !eq(x.rows, y.rows) && !eq(x.rows, z.rows) && !eq(y.rows, z.rows)) return null;
  const own = pickKeys(x.own, y.own, z.own);
  for (const k of Object.keys(z.own)) {
    const [u, v, w] = [x.own[k], y.own[k], z.own[k]];
    if (undo || eq(v, u) || eq(w, u) || eq(v, w)) continue;
    if (win) { own[k] = w; continue; }
    if (k !== "title" && k !== "caption" && k !== "alt") continue;
    const both = mergeText(u || "", v || "", w || "");
    if (both == null) return null;
    own[k] = both;
  }
  const more = [...y.more.filter((l) => !x.more.includes(l) || z.more.includes(l)), ...z.more.filter((l) => !x.more.includes(l) && !y.more.includes(l))];
  const out = { ...own, more, rows: y.rows, code: y.code };
  if (a.type === "chart") {
    const t = (v) => ({ type: "table", rows: v.rows.map((r) => r.map((s) => (s ? [{ text: s }] : []))), aligns: [] });
    if (eq(y.rows, x.rows)) out.rows = z.rows;
    else if (!eq(z.rows, x.rows) && !eq(z.rows, y.rows)) {
      const m = [x, y, z].every((v) => v.rows.length) ? mergeTable(t(x), t(y), t(z), undo, true, win) : win ? { rows: t(z).rows } : null;
      if (!m && !undo) return null;
      if (m) out.rows = m.rows.map((r) => r.map(plainRuns));
    }
  } else if (win) {
    out.code = linesFor(x.code, y.code, z.code);
    if (out.code == null) return null;
  } else {
    const t = (v) => ({ type: "code", id: "c", text: v.code });
    const m = mergeWords([t(x)], [t(y)], [t(z)], undo);
    if (!m && !undo) return null;
    if (m) out.code = m[0]?.text ?? "";
  }
  return { ...meta(a, c, p), text: writeArt(a.type, out) };
}

// One block changed on both sides. Null: the same words, both ways.
export function mergeBlock(a, c, p, undo) {
  if (samePage(c, p)) return c;
  if (samePage(c, a)) return p;
  if (samePage(p, a)) return c;
  if (isWords(a) && isWords(c) && isWords(p)) return mergeWords([a], [c], [p], undo)?.[0] ?? (undo ? c : null);
  if (a.type !== c.type || a.type !== p.type) return undo ? c : null;
  const b = a.type === "table" ? mergeTable(a, c, p, undo) : isArt(a) ? mergeArt(a, c, p, undo) : { ...meta(a, c, p) };
  if (!b) return undo ? c : null;
  return sameBlock(b, c) ? c : { ...b, id: c.id, raw: null, dirty: true };
}

// ---------- words that went from one block to another

// Where the words of A's blocks are in X, when some are in another block than they were: [[i, k], ...], A[i] shares
// words with X[k], and they are not the same block.
function crossed(A, X) {
  const ix = new Map(X.map((b, k) => [b.id, k])), ia = new Map(A.map((b, i) => [b.id, i])), out = [];
  const still = (i) => { const k = ix.get(A[i].id); return k != null && samePage(A[i], X[k]) ? k : -1; };
  const region = (a0, a1, x0, x1) => {
    const I = [], K = [];
    for (let i = a0; i < a1; i++) if (isWords(A[i]) && still(i) < 0) I.push(i);
    for (let k = x0; k < x1; k++) if (isWords(X[k]) && !(ia.has(X[k].id) && samePage(A[ia.get(X[k].id)], X[k]))) K.push(k);
    // (One block on each side, the same one: nothing went anywhere.)
    if (!I.length || !K.length || (I.length === 1 && K.length === 1 && A[I[0]].id === X[K[0]].id)) return true;
    const of = (list, idx) => idx.flatMap((n) => tokens(list[n].type === "code" ? [{ text: list[n].text || "" }] : list[n].inl).filter(isWord).map((k) => ({ t: k.t, n })));
    const a = of(A, I), x = of(X, K);
    if (far(a, x) > 4e6) return false;
    const size = (list) => { const m = new Map(); for (const k of list) m.set(k.n, (m.get(k.n) || 0) + 1); return m; };
    const na = size(a), nx = size(x), hits = new Map();
    for (const [p, q] of lcs(keysOf(a), keysOf(x), worth)) { const key = a[p].n + " " + x[q].n; hits.set(key, (hits.get(key) || 0) + 1); }
    for (const [key, n] of hits) { const [i, k] = key.split(" ").map(Number); if (A[i].id !== X[k].id && n * 2 >= Math.min(na.get(i), nx.get(k)) && (n > 1 || !ix.has(A[i].id) || !ia.has(X[k].id))) out.push([i, k]); }
    return true;
  };
  // A line that moved as well as joined another: its words aren't in order any more, but they are there.
  const away = () => {
    const bag = (b) => { const m = new Map(); for (const w of words(plainOf(b))) m.set(w, (m.get(w) || 0) + 1); return m; };
    const seen = new Set(out.map(([i]) => i)), gone = A.map((_, i) => i).filter((i) => isWords(A[i]) && !ix.has(A[i].id) && !seen.has(i));
    const into = X.map((_, k) => k).filter((k) => isWords(X[k]) && !(ia.has(X[k].id) && samePage(A[ia.get(X[k].id)], X[k])));
    if (gone.length * into.length > 1e4) return;
    const fresh = new Map(into.map((k) => { const m = bag(X[k]); if (ia.has(X[k].id)) for (const [w, n] of bag(A[ia.get(X[k].id)])) m.set(w, (m.get(w) || 0) - n); return [k, m]; }));
    for (const i of gone) {
      const mine = bag(A[i]), all = words(plainOf(A[i])).length;
      for (const k of into) { let n = 0; for (const [w, c] of mine) n += Math.max(0, Math.min(c, fresh.get(k).get(w) || 0)); if (n * 2 >= all && (n > 1 || all === 1)) { out.push([i, k]); break; } }
    }
  };
  if (region(0, A.length, 0, X.length)) { away(); return out; }
  // Too much to compare at once: between blocks that are in both as they were, in the same order.
  const pairs = A.map((_, i) => [i, still(i)]).filter(([, k]) => k >= 0), up = rising(pairs.map(([, k]) => k));
  let a0 = 0, x0 = 0;
  for (const [i, k] of [...pairs.filter((_, n) => up.has(n)), [A.length, X.length]]) { region(a0, i, x0, k); a0 = i + 1; x0 = k + 1; }
  return out;
}

// The blocks of all three that belong together because words went between them on one side, where both sides changed
// something: [{ga, gc, gp}], each in A's order, what a side added after the block it took words from.
function spread(A, C, P) {
  const xc = crossed(A, C), xp = crossed(A, P);
  if (!xc.length && !xp.length) return [];
  const ia = new Map(A.map((b, i) => [b.id, i])), up = new Map();
  const top = (n) => { while (up.has(n)) n = up.get(n); return n; };
  const tie = (a, b) => { a = top(a); b = top(b); if (a !== b) up.set(b, a); };
  const name = (side) => (b) => (ia.has(b.id) ? "a" + ia.get(b.id) : side + b.id);
  const nc = name("c"), np = name("p"), ids = new Set(C.map((b) => b.id));
  for (const [i, k] of xc) tie("a" + i, nc(C[k]));
  for (const [i, k] of xp) tie("a" + i, np(P[k]));
  // (A block both sides added is one block.)
  for (const b of P) if (!ia.has(b.id) && ids.has(b.id)) tie(nc(b), np(b));
  const groups = new Map(), put = (n, side, b) => { const t = top(n); if (!groups.has(t)) groups.set(t, { ga: [], gc: [], gp: [] }); groups.get(t)[side].push(b); };
  A.forEach((b, i) => put("a" + i, "ga", b));
  C.forEach((b) => put(nc(b), "gc", b));
  P.forEach((b) => put(np(b), "gp", b));
  const asWas = (ga, gx) => ga.length === gx.length && ga.every((b, i) => b.id === gx[i].id && samePage(b, gx[i]));
  const ordered = (gx, hits, X) => {
    const own = gx.map((b) => ia.get(b.id)).filter((i) => i != null);
    if (own.every((v, i) => !i || v > own[i - 1])) return gx;
    // Moved about as well: in A's order, a block split off after the one its words came from.
    const from = new Map();
    for (const [i, k] of hits) { const b = X[k]; if (!ia.has(b.id)) from.set(b, Math.min(i, from.get(b) ?? i)); }
    const rank = new Map();
    let last = -1;
    for (const b of gx) { const r = ia.get(b.id) ?? from.get(b) ?? last; rank.set(b, r); last = r; }
    const half = (b) => (ia.has(b.id) ? 0 : 1);
    return gx.map((b, n) => ({ b, n })).sort((x, y) => rank.get(x.b) - rank.get(y.b) || half(x.b) - half(y.b) || x.n - y.n).map((x) => x.b);
  };
  return [...groups.values()].filter(({ ga, gc, gp }) => ga.length && gc.length && gp.length && !(ga.length === 1 && gc.length === 1 && gp.length === 1 && gc[0].id === ga[0].id && gp[0].id === ga[0].id))
    .map(({ ga, gc, gp }) => ({ ga, gc: ordered(gc, xc, C), gp: ordered(gp, xp, P), ids: [...ga, ...gc, ...gp].map((b) => b.id) }))
    .map(({ ga, gc, gp, ids }) => {
      // One so changed that it passed for another block is the same block here. (Mine keeps its id: the caret is in it.)
      const named = (l, id) => l.some((b) => b.id === id), as = (l, id) => [{ ...l[0], id }, ...l.slice(1)];
      if (!ia.has(gc[0].id) && !named(gc, ga[0].id)) { if (named(gp, ga[0].id)) gp = gp.map((b) => (b.id === ga[0].id ? { ...b, id: gc[0].id } : b)); ga = as(ga, gc[0].id); }
      if (!named(ga, gp[0].id) && !named(gc, gp[0].id) && !named(gp, ga[0].id)) gp = as(gp, ga[0].id);
      return { ga, gc, gp, ids };
    })
    .filter(({ ga, gc, gp }) => [ga, gc, gp].every((l) => l.every(isWords)) && !asWas(ga, gc) && !asWas(ga, gp));
}

// ---------- a whole text

// The change from A to P, on C. Lists of blocks with ids, the same id for the same block in all three.
function apply(A, C, P, undo) {
  const index = (list) => new Map(list.map((b, i) => [b.id, i]));
  const ia = index(A), ip = index(P), ic = index(C);
  const alone = undo ? sameBlock : samePage;          // the change left the block as it was
  const same = new Map();
  const unchanged = (id) => { if (!same.has(id)) same.set(id, ic.has(id) && samePage(A[ia.get(id)], C[ic.get(id)])); return same.get(id); };
  // Moved: in both, but not in the same order.
  const movedIn = (X, ix) => { const ids = A.filter((b) => ix.has(b.id)).map((b) => b.id), up = rising(ids.map((id) => ix.get(id))); return new Set(ids.filter((_, i) => !up.has(i))); };
  const moved = movedIn(P, ip), movedC = moved.size ? movedIn(C, ic) : new Set();

  const head = { post: [] };
  const ents = C.map((b, ci) => ({ b, ci, dead: false, post: [] }));
  const at = new Map(ents.map((e) => [e.b.id, e]));
  const conflicts = [], back = [], done = new Set();

  const put = (b, pi, after = null) => {
    let e = after;
    for (let k = pi - 1; k >= 0 && !e; k--) { const x = at.get(P[k].id); if (x && !x.dead) e = x; }
    e ||= head;
    if (!undo && !after && (e === head || e.ci != null)) {
      // Below what I am writing right there.
      let k = e === head ? -1 : e.ci;
      while (k + 1 < C.length && !ia.has(C[k + 1].id) && !ip.has(C[k + 1].id) && !ents[k + 1].dead) k++;
      if (k >= 0) e = ents[k];
    }
    const x = { b, dead: false, post: [] };
    // Blocks put in one after the other at the same place stay in order.
    e.post.unshift(x);
    at.set(b.id, x);
    return x;
  };
  const both = (id) => { const b = { ...P[ip.get(id)], id: undefined }; conflicts.push(b); const x = { b, dead: false, post: [] }; at.get(id).post.unshift(x); };
  // A block I deleted, and that came back since with someone's change in it, doesn't come back a second time.
  const isBack = (p) => {
    const t = plainOf(p), e = t.trim() && ents.find((x) => !x.dead && !x.back && !ia.has(x.b.id) && !ip.has(x.b.id) && kindOf(x.b) === kindOf(p) && alike(plainOf(x.b), t) >= 0.6);
    return e ? (e.back = true) : false;
  };
  // Inside one block, or a block only one side still has.
  const one = (id) => {
    if (done.has(id)) return;
    done.add(id);
    const a = ia.has(id) ? A[ia.get(id)] : null, p = ip.has(id) ? P[ip.get(id)] : null, e = at.get(id), c = e && !e.dead ? e.b : null;
    if (!a) { if (!c) { if (!undo || !isBack(p)) put(p, ip.get(id)); } else if (!undo && longer(p, c)) e.b = { ...p, id: c.id }; return; }
    if (!c) { if (!undo && p && !alone(p, a)) { put(p, ip.get(id)); back.push({ b: p, mine: true }); } return; }
    if (!p) {
      if (unchanged(id)) { e.dead = true; return; }
      if (!undo) { back.push({ b: c, mine: false }); return; }
      // My block, with their words in it now: mine go, theirs stay.
      if (isWords(a) && isWords(c)) {
        const left = mergeWords([a], [c], [{ ...a, inl: a.inl && [], text: "" }], true)[0];
        if (plainOf(left).trim()) e.b = left; else e.dead = true;
      }
      return;
    }
    const b = mergeBlock(a, c, p, undo);
    if (b) e.b = b; else both(id);
  };

  // Lines next to each other that the change split, joined, added or took out, and where they are now: merged as one
  // stretch of words. False when they can't be (they moved, a picture stands between them, the same words changed).
  const stretch = (ga, gp) => {
    if (!ga.length || !ga.every(isWords) || !gp.every(isWords) || ga.every((b) => unchanged(b.id))) return false;
    // The blocks here that it is about: those it changed, and those both sides added.
    const cs = ga.map((b) => ic.get(b.id)).filter((i) => i != null);
    if (!cs.length || cs.some((v, i) => i && v < cs[i - 1])) return false;
    const all = cs.concat(gp.filter((b) => !ia.has(b.id) && ic.has(b.id)).map((b) => ic.get(b.id)));
    let lo = Math.min(...all), hi = Math.max(...all);
    // And the half of a block someone split off since, above or below.
    const bag = new Map();
    for (const b of ga) for (const w of words(plainOf(b))) bag.set(w, (bag.get(w) || 0) + 1);
    for (const b of C.slice(lo, hi + 1)) for (const w of words(plainOf(b))) bag.set(w, (bag.get(w) || 0) - 1);
    const half = (b) => { if (!b || !isWords(b) || ia.has(b.id)) return false; const ws = words(plainOf(b)); return ws.length > 0 && ws.filter((w) => bag.get(w) > 0).length * 2 >= ws.length; };
    while (half(C[hi + 1])) hi++;
    while (half(C[lo - 1])) lo--;
    const gc = C.slice(lo, hi + 1);
    if (ga.length === 1 && gp.length === 1 && ga[0].id === gp[0].id && gc.length === 1) return false;          // inside one block: one()
    if (!gc.every((b) => isWords(b) && !moved.has(b.id) && (!ia.has(b.id) || ga.some((x) => x.id === b.id)) && at.get(b.id)?.ci != null && !at.get(b.id).dead)) return false;
    const list = mergeWords(ga, gc, gp, undo);
    if (!list) return false;
    const first = ents[lo], rest = [], fill = list.map((b) => ({ b, dead: false, post: [] }));
    for (const b of gc) { const e = at.get(b.id); e.dead = true; rest.push(...e.post); e.post = []; }
    first.post = [...fill, ...rest];
    for (const e of fill) { at.set(e.b.id, e); done.add(e.b.id); }
    for (const b of [...ga, ...gp]) done.add(b.id);
    return true;
  };
  // Lines one side joined, split, or moved words between, that the other side changed too: all of them at once, as one
  // run of words. (Block by block, the words that went to another block would be in both.)
  const together = new Set();
  if (!undo) for (const { ga, gc, gp, ids } of spread(A, C, P)) {
    const es = gc.map((b) => at.get(b.id)), list = mergeWords(ga, gc, gp, false);
    if (list) {
      // Each stays where it stands here; one of theirs goes after the block it comes after there.
      const stay = new Set(list.map((b) => b.id)), here = new Set(gc.map((b) => b.id)), theirs = new Set(gp.map((b) => b.id));
      for (const e of es) if (!stay.has(e.b.id)) e.dead = true;
      let last = null;
      for (const b of list) {
        let e = here.has(b.id) ? at.get(b.id) : null;
        if (e) e.b = b;
        else {
          const before = b.id == null ? null : P[ip.get(b.id) - 1], x = before && !theirs.has(before.id) ? at.get(before.id) : null;
          if (!last && !x) last = es.reduce((a, c) => (c.ci < a.ci ? c : a));
          e = { b, dead: false, post: [] };
          (x && !x.dead ? x : last).post.unshift(e);
          if (b.id != null) at.set(b.id, e);
        }
        last = e;
      }
    } else {
      // The same words changed, both ways: theirs stay whole under mine.
      const theirs = gp.map((b) => ({ ...b, id: undefined }));
      conflicts.push(...theirs);
      es.reduce((a, c) => (c.ci > a.ci ? c : a)).post.unshift(...theirs.map((b) => ({ b, dead: false, post: [] })));
    }
    for (const id of ids) { done.add(id); moved.delete(id); together.add(id); }
  }

  // Stretches of blocks the change touched, between blocks it left alone.
  let pi = 0, ai = 0;
  const close = (a1, p1) => {
    const left = (b) => !moved.has(b.id) && !together.has(b.id);
    let ga = A.slice(ai, a1).filter(left), gp = P.slice(pi, p1).filter(left);
    const part = (xa, xp) => {
      if (stretch(xa, xp)) return;
      if (xa.length > 1) for (const b of xa) if (!unchanged(b.id)) stretch([b], xp.filter((x) => x.id === b.id));
      for (const b of xa) one(b.id);
      for (const b of xp) one(b.id);
    };
    // A table or a picture between lines is merged on its own.
    for (let k; (k = ga.findIndex((b) => !isWords(b))) >= 0;) {
      const j = gp.findIndex((b) => b.id === ga[k].id);
      if (j < 0) { one(ga[k].id); ga = ga.filter((_, i) => i !== k); continue; }
      part(ga.slice(0, k), gp.slice(0, j));
      one(ga[k].id);
      ga = ga.slice(k + 1); gp = gp.slice(j + 1);
    }
    part(ga, gp);
  };
  for (; pi < P.length;) {
    let k = pi;
    while (k < P.length && !(ia.has(P[k].id) && !moved.has(P[k].id) && alone(P[k], A[ia.get(P[k].id)]))) k++;
    if (k === P.length) break;
    const a1 = ia.get(P[k].id);
    close(a1, k);
    ai = a1 + 1; pi = k + 1;
  }
  close(A.length, P.length);

  // Moves last, in the order they end up in.
  P.forEach((b, i) => {
    if (!moved.has(b.id)) return;
    one(b.id);
    const e = at.get(b.id);
    if (!e || e.dead || e.ci == null || movedC.has(b.id)) return;
    e.dead = true;
    const x = put(e.b, i);
    x.post = e.post; e.post = [];          // what was put right after it goes along
  });

  const blocks = [];
  (function walk(list) { for (const e of list) { if (!e.dead) { if (!e.b.id) delete e.b.id; blocks.push(e.b); } walk(e.post); } })([{ dead: true, post: head.post }, ...ents]);
  return { blocks, conflicts, back };
}
// One text is the start of the other, up to the end of a word (a few words at least: a word alone says little).
const starts = (a, b) => { if (a.length < b.length) [a, b] = [b, a]; return words(b).length > 2 && a.startsWith(b) && !WORD.test(a[b.length] || ""); };
const longer = (p, c) => p.type === c.type && isWords(p) && plainOf(p).length > plainOf(c).length;

// base, mine, theirs: block lists. Returns {blocks, conflicts: blocks of theirs kept beside mine, back: [{b, mine}], blocks
// one side deleted (mine: I did) and the other changed, which stay}. Blocks from mine
// are the same objects, and a block of theirs that stands for one of mine takes its id, so an editor keeps it (and the
// caret in it).
export function merge3(base, mine, theirs) {
  keys = new WeakMap(); exact = false;
  let n = 0;
  const had = new Set(mine.map((b) => b.id).filter(Boolean));
  const C = mine.map((b) => (b.id ? b : { ...b, id: "\u0002m" + n++ })), own = new Map(C.map((b, i) => [b, mine[i]]));
  const bm = new Map(blockPairs(base, mine)), bt = new Map(blockPairs(base, theirs).map(([i, j]) => [j, i]));
  const A = base.map((b, i) => ({ ...b, id: bm.has(i) ? C[bm.get(i)].id : "\u0002b" + n++ }));
  // A block both sides added, the same or one the start of the other: it goes in once.
  const mineNew = C.map((b, j) => ({ b, j })), used = new Set([...bm.values()]);
  const before = (j, map) => { for (let k = j - 1; k >= 0; k--) if (map.has(k)) return map.get(k); return -1; };
  const mb = new Map([...bm].map(([i, j]) => [j, i]));
  const P = theirs.map((b, j) => {
    if (bt.has(j)) return { ...b, id: A[bt.get(j)].id };
    const t = plainOf(b), key = blockKey(b);
    const hit = mineNew.find(({ b: m, j: k }) => !used.has(k) && before(k, mb) === before(j, bt)
      && (blockKey(m) === key || (m.type === b.type && isWords(b) && starts(plainOf(m), t))));
    if (hit) { used.add(hit.j); return { ...b, id: hit.b.id }; }
    return { ...b, id: "\u0002t" + n++ };
  });
  const src = new Map(P.map((b, i) => [b, theirs[i]]));
  const { blocks, conflicts, back } = apply(A, C, P, false);
  const real = (b) => own.get(b) || src.get(b) || b;
  const out = blocks.map((b) => {
    if (own.has(b)) return own.get(b);
    const t = src.get(b);
    const o = t || b;
    // Ids made up here don't leave; theirs read from the server take mine where they stand for my block.
    if (b.id && had.has(b.id)) o.id = b.id; else if (!t) delete o.id;
    return o;
  });
  return { blocks: out, conflicts, back: back.map((x) => ({ ...x, b: real(x.b) })).filter((x) => out.includes(x.b) && (!isWords(x.b) || plainOf(x.b).trim())) };
}

// Take the step from `before` to `after` back out of `now`. Blocks it leaves alone are the same objects. changed is
// false when nothing of the step is left to take back.
export function revert(before, after, now) {
  keys = new WeakMap(); exact = true;
  const { blocks } = apply(after, now, before, true);
  return { blocks, changed: blocks.length !== now.length || blocks.some((b, i) => b !== now[i]) };
}
