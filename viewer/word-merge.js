// One person's change to a text put onto it as someone else left it, word by word: what a doc's blocks (viewer/doc-merge.js),
// a slide's notes (viewer/deck-notes.js) and plain text are merged with. No DOM.
//
//   mergeText(base, mine, theirs) -> the text with both changes, or null when both changed the same words

import { lcs } from "./lcs.js";

export const WORD = /[\p{L}\p{N}]/u;
const SINGLE = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}";       // written without spaces
const IN = `(?:(?![${SINGLE}])[\\p{L}\\p{M}\\p{N}_'’])`;
// A number is one word, with its point, comma, colon or dashes: 1.75, 21,000, 12:45, 2026-12-25.
export const TOKEN = new RegExp(`[${SINGLE}]|${IN}*\\p{N}(?:[.,:/-]\\p{N}${IN}*)+|${IN}+|\\n|[^\\S\\n]+|.`, "gsu");
const DIGIT = /\p{N}/u;

const PLAIN = {};

export function eq(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return isNone(a) && isNone(b);
  if (typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => eq(x, b[i]));
  for (const k in a) if (!eq(a[k], b[k])) return false;
  for (const k in b) if (!(k in a) && !isNone(b[k])) return false;
  return true;
}
export const isNone = (v) => v == null || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);

// Words as tokens: {t: what it compares by, text, m: the marks of each character, atom?}. runs: [{text, ...marks} | {atom}];
// marks(run): its marks; atom: the character one stands for in a text (viewer/doc-md.js).
export function tokens(runs, marksOf = () => PLAIN, atom = "") {
  const out = [];
  let text = "", marks = [];
  const flush = () => { let at = 0; for (const t of text.match(TOKEN) || []) { out.push({ t, text: t, m: marks.slice(at, at + t.length) }); at += t.length; } text = ""; marks = []; };
  for (const r of runs || []) {
    if (r.atom) { flush(); out.push({ t: atom + JSON.stringify(r), text: atom, atom: r, m: [] }); continue; }
    const m = marksOf(r);
    text += r.text;
    for (let i = 0; i < r.text.length; i++) marks.push(m);
  }
  flush();
  return out;
}
export const textOf = (toks) => toks.map((k) => k.text).join("");
export const isWord = (k) => !!k && !k.sep && (!!k.atom || WORD.test(k.text));
// A new line: between two blocks, or in a text of several lines.
const isBreak = (k) => !!k && (!!k.sep || k.text === "\n");
export const isGap = (k) => !!k && !k.sep && !k.atom && /^[^\S\n]+$/.test(k.text);
const NEVER_GLUED = new RegExp(`[${SINGLE}]`, "u");
// Two words that came from different sides never run together into one.
const glues = (a, b) => isWord(a) && isWord(b) && !a.atom && !b.atom && !NEVER_GLUED.test(a.text) && !NEVER_GLUED.test(b.text);
export const space = () => ({ t: " ", text: " ", m: [{}] });
// ...nor a word to the end of a sentence or a clause of the other's ("here." and "Delta": "here. Delta").
const ENDS = /[.,;:!?)\]}”’»]$/u;
const afterEnd = (x, y) => !!x && !x.sep && !x.atom && !isGap(x) && ENDS.test(x.text) && isWord(y) && !y.atom;
export function join(a, b) {
  const x = a[a.length - 1], y = b[0];
  if (glues(x, y) || afterEnd(x, y)) a.push(space());
  else if (isGap(x) && isGap(y)) b = b.slice(1);
  for (const k of b) a.push(k);
  return a;
}

// One value changed on two sides: the side that changed it wins, the current one when both did.
export const pick = (a, c, p) => (eq(c, a) ? p : c);
export function pickKeys(a, c, p, skip) {
  const out = {};
  for (const k of new Set([...Object.keys(c), ...Object.keys(p)])) { if (skip?.has(k)) continue; const v = pick(a[k], c[k], p[k]); if (v !== undefined && v !== null) out[k] = v; }
  return out;
}
// The same word on all three: its style.
export function styled(a, c, p) {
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

export const keysOf = (toks) => toks.map((k) => k.t);
// The same words in two lists of tokens: a long word counts for more than a space or a break.
export const worth = (t) => (t[0] !== "\u0001" && WORD.test(t) ? 2 * Math.min(t.length, 50) : 1);
export const shared = (x, y) => lcs(keysOf(x), keysOf(y), worth);
// The same, for telling where a change goes: a space or a full stop both have says nothing by itself, only next to a
// word they share. (In a paragraph written anew every space is "the same", and a word of mine would land anywhere in it.)
function anchored(x, y) {
  const pairs = shared(x, y), m = new Map(pairs), firm = (i, j) => x[i]?.sep || (isWord(x[i]) && m.get(i) === j);
  const ends = (i, j) => (i < 0 && j < 0) || (i === x.length && j === y.length);
  const keep = new Map(pairs.filter(([i, j]) => firm(i, j)));
  for (const list of [pairs, pairs.slice().reverse()]) for (const [i, j] of list) if (!keep.has(i) && ((keep.get(i - 1) === j - 1 && j > 0) || (keep.get(i + 1) === j + 1) || ends(i - 1, j - 1) || ends(i + 1, j + 1))) keep.set(i, j);
  return keep;
}
export const textSame = (x, y) => x.length === y.length && x.every((k, i) => k.t === y[i].t);

// Both sides' changes to a list of tokens, in one list; null when both changed the same words. Added at the same place:
// theirs (p) first, they were saved first. Of words both started with the same letters (a save whose answer was lost),
// the shared part goes in once.
//
// Both go in where that is certain: they changed other words, or one of the two only took words out or pressed Enter.
// Where both wrote in the same words, or one after words the other took out, it is one sentence written two ways: null,
// and who asked keeps both.
export function mergeTokens(a, c, p, chars = false) {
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
    else if (!A.length) add = bothAdded(C, P, chars && { before: a[k - 1], after: a[k] }, inLine(a, ai, k));
    else if (!chars && A.every(isGap)) add = bothAdded(C, P, false, inLine(a, ai, k));
    else add = chars ? null : sideBySide(A, C, P, a, ai, k) || lettersOf(A, C, P);
    if (!add) return null;
    if (chars) out.push(...add); else join(out, add);
    if (k < a.length) { if (chars) out.push(styled(a[k], c[ce], p[pe])); else join(out, [styled(a[k], c[ce], p[pe])]); }
    ai = k + 1; ci = ce + 1; pi = pe + 1;
  }
  if (chars) return out;
  // Each took out a part and nothing is left: nobody wanted that.
  if (!out.some(isWord) && c.some(isWord) && p.some(isWord)) return null;
  // What is left where words went, and neither of them has: a space at the start or the end of a line, an empty line.
  const end = (l, i) => i < 0 || i >= l.length || isBreak(l[i]);
  const tidy = (l, over) => (l.some((_, i) => over(l, i)) && ![c, p].some((x) => x.some((_, i) => over(x, i))) ? l.filter((_, i) => !over(l, i)) : l);
  return tidy(tidy(out, (l, i) => isGap(l[i]) && (end(l, i - 1) || end(l, i + 1))), (l, i) => isBreak(l[i]) && !l[i].sep && (end(l, i - 1) || i === l.length - 1));
}
// Whether a[i..k] is in the middle of a line, words on both sides of it.
const inLine = (a, i, k) => i > 0 && k < a.length && !isBreak(a[i - 1]) && !isBreak(a[k]);
function bothAdded(C, P, inWord, within) {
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
  // A lone space both added is no start in common. Return in the middle of a line is, when one of them did no more.
  const same = (k) => isWord(k) || (within && isBreak(k) && [C, P].some((X) => X.some(isBreak) && !X.some(isWord)));
  if (!C.slice(0, s).some(same)) s = 0;
  if (!C.slice(C.length - e).some(same)) e = 0;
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
// A stretch both sides changed (A: a[from..to]), but not the same words of it: one changed a word, the other joined the
// next line to it, broke the line there, took the word beside it out or wrote one. Null when a word was changed by both,
// or one wrote between words the other took out.
function sideBySide(A, C, P, a, from, to) {
  const prev = a[from - 1], next = a[to];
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
  const wrote = (s) => s.ins.some((l) => l.some(isWord)), took = (s) => A.some((_, i) => goes(s, i));
  if (!A.some((k) => k.sep) && wrote(c) && wrote(p) && took(c) && took(p)) return null;
  // (The same word taken out by both is gone, as long as neither put another in its place.)
  if (wrote(c) || wrote(p)) for (let i = 0; i < A.length; i++) if (goes(c, i) && goes(p, i)) return null;
  // Whether the words beside gap g, in its line, went on that side: what was written there has no place any more.
  const cut = (s, g) => {
    const at = (i, by) => { for (; i >= 0 && i < A.length; i += by) { if (A[i].sep) return 0; if (isWord(A[i])) return goes(s, i) ? -1 : 1; } const k = by < 0 ? prev : next; return k && !k.sep ? 1 : 0; };
    const l = at(g - 1, -1), r = at(g, 1);
    return l <= 0 && r <= 0 && l + r < 0;
  };
  for (let g = 0; g <= A.length; g++) if ((c.ins[g].some(isWord) && cut(p, g)) || (p.ins[g].some(isWord) && cut(c, g))) return null;
  // Return pressed where the other took out all the words before it in its line, or all after it: no empty line.
  const bare = (s, g) => [-1, 1].some((by) => {
    if (s.ins[g].some(isWord)) return false;
    for (let i = from + g - (by < 0 ? 1 : 0); ; i += by) {
      if (i < 0 || i >= a.length || isBreak(a[i])) return true;
      const n = i - from, on = n >= 0 && n < A.length;
      if ((isWord(a[i]) && !(on && goes(s, n))) || (on && s.ins[by < 0 ? n : n + 1].some(isWord))) return false;
    }
  });
  for (const [x, y] of [[c, p], [p, c]]) x.ins = x.ins.map((l, g) => (l.some(isBreak) && !l.some(isWord) && took(y) && bare(y, g) ? l.filter((k) => !isBreak(k)) : l));
  const out = [];
  for (let g = 0; g <= A.length; g++) {
    const x = c.ins[g], y = p.ins[g];
    // (A word written before the one the other changed stays before it.)
    const add = !x.length || textSame(x, y) ? y : !y.length ? x : goes(p, g) && c.m.has(g) ? join([...x], y) : goes(c, g) && p.m.has(g) ? join([...y], x) : bothAdded(x, y, false, inLine(a, from + g, from + g));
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
