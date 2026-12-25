// OpenRender: taking back one change and keeping everything else. Pure functions, no files, no dependencies.
//
// Three texts or objects go in, always in this order:
//   cur   what is there now
//   was   what was there before the change
//   now   what the change left there
// Out comes cur with the step from was to now taken back. What changed since in other places stays as it is. Where a
// later edit sits on the same words, the same field or the same thing, `ask` decides:
//
//   ask({where, label, was, now, cur, gone?}) -> "keep"   the later edit stays, this part of the change too
//                                             -> "undo"   this part goes back to was, the later edit goes with it
//
// makeAsk(choices) gives one: it answers from choices ("keep", "undo" or {key: either}) and lists what nobody answered
// in .open, as "keep" for now, so a first run finds every overlap and writes nothing. A key names the overlap, what
// each side says there and the words around it, so an answer never lands on words that changed after it was given; the
// same words overlapping in two places are two overlaps.
//
// The rules are the ones the pages use already: blocks and words as in viewer/doc-edits.js (merge3, mergeText), fields
// as in viewer/sheet-undo.js (a field someone changed since stays). Here the overlaps are named, not settled quietly.

import crypto from "node:crypto";
import { lcs } from "../viewer/doc-edits.js";
import { parseDoc, serializeDoc, blockKey, plainOf, TEXT_TYPES } from "../viewer/doc-md.js";
import { isArt, readArt, writeArt } from "../viewer/doc-art.js";

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

export function same(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return a == null && b == null;
  if (typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) return false;
  return true;
}

const shortKey = (v) => crypto.createHash("sha1").update(JSON.stringify(v)).digest("hex").slice(0, 12);

export function makeAsk(choices = null) {
  const open = [], used = [], seen = new Map();
  const ask = (o) => {
    const says = shortKey([o.where, o.was ?? null, o.now ?? null, o.cur ?? null, o.around ?? null, ...[o.all, o.held, o.sum].filter((x) => x != null)]);
    const n = seen.get(says) || 0;
    seen.set(says, n + 1);
    const key = n ? shortKey([says, n]) : says;
    const c = typeof choices === "string" ? choices : choices && Object.hasOwn(choices, key) ? choices[key] : null;
    if (c === "keep" || c === "undo") { used.push({ ...o, key, choice: c }); return c; }
    open.push({ key, ...o });
    return "keep";
  };
  ask.open = open;
  ask.used = used;
  return ask;
}

// ---------- which tokens of two long lists are the same ones

// lcs looks at every pair. For lists too long for that, the tokens that are there once on both sides, in order, cut
// them into short stretches first.
const PAIRS = 4e6;
export function align(a, b) {
  const out = [];
  const go = (i0, i1, j0, j1) => {
    while (i0 < i1 && j0 < j1 && a[i0] === b[j0]) out.push([i0++, j0++]);
    let e = 0;
    while (i0 < i1 - e && j0 < j1 - e && a[i1 - 1 - e] === b[j1 - 1 - e]) e++;
    i1 -= e; j1 -= e;
    if (i0 < i1 && j0 < j1) {
      if ((i1 - i0) * (j1 - j0) <= PAIRS) for (const [i, j] of lcs(a.slice(i0, i1), b.slice(j0, j1))) out.push([i0 + i, j0 + j]);
      else {
        let i = i0, j = j0;
        const marks = once(i0, i1, j0, j1);
        for (const [x, y] of marks) { go(i, x, j, y); out.push([x, y]); i = x + 1; j = y + 1; }
        if (marks.length) go(i, i1, j, j1);
        else near(i0, i1, j0, j1);
      }
    }
    for (let k = 0; k < e; k++) out.push([i1 + k, j1 + k]);
  };
  // The longest run, in order on both sides, of the tokens that are there once on each.
  const once = (i0, i1, j0, j1) => {
    const at = new Map();
    for (let i = i0; i < i1; i++) at.set(a[i], at.has(a[i]) ? null : { i, j: -1 });
    for (let j = j0; j < j1; j++) { const x = at.get(b[j]); if (x) { if (x.j < 0) x.j = j; else at.set(b[j], null); } }
    const tails = [];
    for (const x of at.values()) {
      if (!x || x.j < 0) continue;
      let lo = 0, hi = tails.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m].j < x.j) lo = m + 1; else hi = m; }
      x.prev = tails[lo - 1] || null;
      tails[lo] = x;
    }
    const run = [];
    for (let x = tails.at(-1); x; x = x.prev) run.push([x.i, x.j]);
    return run.reverse();
  };
  // Nothing there only once: equal tokens in order, each looked for a little way ahead.
  const near = (i0, i1, j0, j1) => {
    for (let i = i0, j = j0; i < i1 && j < j1; i++) for (let k = j; k < Math.min(j1, j + 200); k++) if (a[i] === b[k]) { out.push([i, k]); j = k + 1; break; }
  };
  go(0, a.length, 0, b.length);
  return out;
}

// ---------- hunks: what one side changed, as stretches of the list both started from

function hunks(a, x) {
  const out = [];
  let i = 0, j = 0;
  for (const [pi, pj] of [...align(a, x), [a.length, x.length]]) {
    if (pi > i || pj > j) out.push({ s: i, e: pi, xs: j, xe: pj });
    i = pi + 1; j = pj + 1;
  }
  // One stretch put in or taken out can be read at more than one place (a<p>b</p> among others like it): always the
  // last one, so two sides that did the same read the same.
  out.forEach((h, k) => {
    const to = out[k + 1] || { s: a.length, xs: x.length };
    if (h.xs === h.xe) while (h.e < to.s && a[h.s] === a[h.e]) { h.s++; h.e++; h.xs++; h.xe++; }
    else if (h.s === h.e) while (h.xe < to.xs && x[h.xs] === x[h.xe]) { h.s++; h.e++; h.xs++; h.xe++; }
  });
  return out;
}

// a: what the change left, as tokens; c: now; b: before. near(from, to): whether a stretch of a between two hunks of
// the change is so short that they are one rewrite. Returns pieces in order: {tokens} or {clash: true, a, b, c}.
// touch(place): whether two edits that only share that place in a meet there (words) or don't (lines).
// {tokens, a, b} is a piece of the change alone: b is what was there before it, a what it left.
const runIn = (list, run) => !run.length || list.some((_, i) => run.every((t, k) => list[i + k] === t));
const PARA = /\n[^\S\n]*\n/;
function combine(a, b, c, { near = () => false, touch = () => false, tags = false } = {}) {
  let hb = hunks(a, b);
  const merged = [];
  for (const h of hb) {
    const l = merged.at(-1);
    if (l && near(a.slice(l.e, h.s))) { l.e = h.e; l.xe = h.xe; } else merged.push({ ...h });
  }
  hb = merged;
  const hc = hunks(a, c);
  // Two stretches meet when they share something; an insertion meets a stretch it lies strictly inside of.
  const meets = (p, q) => ((p.b.length && q.c.length) || (p.c.length && q.b.length)) && ((p.s === q.e && touch(p.s) && !apart(p, q)) || (p.e === q.s && touch(p.e) && !apart(p, q)) || overlap(p, q));
  // A paragraph of its own, put in beside the other edit.
  const apart = (p, q) => [p, q].some((g) => !g.b.length && g.c.every((h) => h.s === h.e && PARA.test(c[h.xs] + "|" + c[h.xe - 1])));
  const overlap = (p, q) => (p.s === p.e || q.s === q.e ? (p.s === p.e && q.s === q.e ? false : p.s === p.e ? q.s < p.s && p.s < q.e : p.s < q.s && q.s < p.e) : p.s < q.e && q.s < p.e);
  // The same put in at the same place by both, whatever else one of them put beside it.
  const inIt = (p, q) => { if (p.s !== p.e || q.s !== q.e || p.s !== q.s || !(p.b.length ^ q.b.length)) return false; const [g, h] = p.b.length ? [p, q] : [q, p]; return runIn(c.slice(h.c[0].xs, h.c[0].xe), b.slice(g.b[0].xs, g.b[0].xe)); };
  const groups = [];
  for (const h of [...hb.map((h) => ({ s: h.s, e: h.e, b: [h], c: [] })), ...hc.map((h) => ({ s: h.s, e: h.e, b: [], c: [h] }))].sort((x, y) => x.s - y.s || x.e - y.e)) {
    const l = groups.at(-1);
    if (l && (meets(l, h) || inIt(l, h))) { l.e = Math.max(l.e, h.e); l.b.push(...h.b); l.c.push(...h.c); } else groups.push(h);
  }
  // In reading order; at one place what comes back goes first, then what was added since.
  groups.sort((x, y) => x.s - y.s || x.e - y.e || (y.b.length > 0) - (x.b.length > 0));
  const side = (hs, all, x, g) => {
    if (!hs.length) return a.slice(g.s, g.e);
    hs.sort((p, q) => p.s - q.s);
    return x.slice(hs[0].xs - (hs[0].s - g.s), hs.at(-1).xe + (g.e - hs.at(-1).e));
  };
  const out = [];
  let at = 0;
  const put = (tokens) => { if (tokens.length) out.push({ tokens }); };
  for (const g of groups) {
    put(a.slice(at, g.s));
    if (g.b.length && g.c.length) {
      const B = side(g.b, hb, b, g), C = side(g.c, hc, c, g);
      if ((B.length === C.length || g.s === g.e) && runIn(C, B)) out.push({ tokens: C, b: B, a: a.slice(g.s, g.e), agreed: true });
      else out.push({ clash: true, a: a.slice(g.s, g.e), b: B, c: C, before: a.slice(Math.max(0, g.s - 8), g.s), after: a.slice(g.e, g.e + 8) });
    } else if (g.b.length) { const B = side(g.b, hb, b, g); out.push({ tokens: B, b: B, a: a.slice(g.s, g.e) }); }
    else put(side(g.c, hc, c, g));
    at = Math.max(at, g.e);
  }
  put(a.slice(at));
  moves(out, tags);
  return out;
}

// .with: a word the change took from one piece and put in another was moved, with what stands round it.
function moves(pieces, tags) {
  if (!pieces.some((p) => p.clash || p.agreed)) return;
  const at = (side) => {
    const m = new Map();       // a word that is in one piece, once -> which one
    pieces.forEach((p, k) => { for (const w of p.b ? p[side].join(" ").match(/[\p{L}\p{N}_]+/gu) || [] : []) m.set(w, m.has(w) ? -1 : k); });
    return m;
  };
  for (const p of pieces) if (p.b) p.with = new Set();
  // (What somebody put back by hand in its old place doesn't hold the copy in the new one.)
  const to = at("a");
  for (const [w, k] of at("b")) { const x = to.get(w) ?? -1; if (k < 0 || x < 0 || x === k) continue; pieces[x].with.add(k); if (!pieces[k].agreed) pieces[k].with.add(x); }
  // A tag put round something is in two pieces as well, where it opens and where it closes.
  const open = [];
  if (tags) pieces.forEach((p, k) => {
    if (!p.b || p.agreed) return;
    const n = depth(p.a) - depth(p.b);
    for (let i = 0; i < n; i++) open.push(k);
    for (let i = 0; i > n; i--) { const x = open.pop(); if (x !== undefined) { pieces[x].with.add(k); p.with.add(x); } }
  });
}

// The pieces as one list of tokens. say(piece) settles an overlap: {tokens, kept}. What the change moved goes back on
// both ends or on neither, so it is never there twice and never gone.
function joined(pieces, say) {
  const did = pieces.map((p) => (p.clash ? say(p) : null)), stays = new Set();
  const stay = (k) => { for (const todo = [k]; todo.length;) { const x = todo.pop(); if (stays.has(x)) continue; stays.add(x); if (pieces[x].with) todo.push(...pieces[x].with); } };
  pieces.forEach((p, k) => { if (did[k] ? did[k].kept : p.agreed) stay(k); });
  return pieces.flatMap((p, k) => (did[k] ? did[k].tokens : stays.has(k) && p.b && !p.agreed ? p.a : p.tokens));
}

// ---------- words

// A word keeps its accents, its apostrophe and its points (don't, 1.5rem, home.html), a number its signs (1,000, 3:30,
// 2026-12-10), a picture sign its parts: each is changed whole or not at all.
const WORDS = /\s+|\p{N}+(?:[.,:/-]\p{N}+)+[\p{L}\p{M}\p{N}_]*|[\p{L}\p{N}\p{M}_]+(?:['’.][\p{L}\p{N}\p{M}_]+)*|\p{Extended_Pictographic}[\p{M}\p{Emoji_Modifier}]*(?:\u200d\p{Extended_Pictographic}[\p{M}\p{Emoji_Modifier}]*)*|\p{RI}\p{RI}|[^\s\p{L}\p{N}\p{M}_]/gu;
const wordsOf = (t) => t.match(WORDS) || [];
// Two places a change rewrote with fewer than three words left standing between them are one rewrite: an edit in
// between belongs to it.
const nearWords = (gap) => gap.filter((t) => /[\p{L}\p{N}]/u.test(t)).length < 3;

const tight = (t) => t.replace(/\s+/g, "");

// Words, taken back. Each overlap is asked about with a few words around it.
export function takeText(cur, was, now, ask, at = {}) {
  if (was === now || cur === was) return cur;
  if (cur === now) return was;
  const a = wordsOf(now);
  // Words typed right beside a rewrite belong to its sentence, so they meet it; a new sentence stands on its own.
  const touch = (i) => i > 0 && !/[.!?:\n]\s*$/.test(a.slice(Math.max(0, i - 2), i).join(""));
  return joined(combine(a, wordsOf(was), wordsOf(cur), { near: nearWords, touch }), (p) => {
    const a = p.a.join(""), b = p.b.join(""), c = p.c.join("");
    if (!b.trim() && tight(a) === tight(c)) return { tokens: p.b };    // only spaces and breaks in what the change put in
    const kept = ask({ ...at, was: b, now: a, cur: c, around: [p.before.join(""), p.after.join("")] }) !== "undo";
    return { tokens: kept ? p.c : p.b, kept };
  }).join("");
}

// ---------- lines, then words (HTML, CSS, code)

const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
// How many tags a stretch opens and doesn't close (below nought: closes and doesn't open).
const depth = (tokens) => { let n = 0; for (const m of tokens.join("").matchAll(/<(\/?)([a-zA-Z][\w:-]*)(?:"[^"]*"|'[^']*'|[^"'<>])*>/g)) if (!VOID.has(m[2].toLowerCase()) && !m[0].endsWith("/>")) n += m[1] ? -1 : 1; return n; };
// How many tags don't close in order, and signs that belong to no tag. What a script or a style says isn't looked at.
export function tagFaults(html) {
  const s = html.replace(/<!--[\s\S]*?-->/g, "").replace(/(<(script|style)\b[^>]*>)[\s\S]*?(<\/\2>)/gi, "$1$3");
  const stack = [];
  let n = 0, at = 0;
  const loose = (t) => { n += (t.match(/[<>]/g) || []).length; };
  for (const m of s.matchAll(/<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'<>])*)>|<![a-zA-Z][^<>]*>/g)) {
    loose(s.slice(at, m.index));
    at = m.index + m[0].length;
    const tag = m[2]?.toLowerCase();
    if (!tag || VOID.has(tag) || /\/\s*$/.test(m[3])) continue;
    if (!m[1]) { stack.push(tag); continue; }
    const k = stack.lastIndexOf(tag);
    if (k < 0) n++; else n += stack.splice(k).length - 1;
  }
  loose(s.slice(at));
  return n + stack.length;
}

// Lines, each with its end. Markup whose lines changed on both sides is cut at its tags too, an element with only words
// in it in one piece, so a page written on one line is many pieces.
const linesOf = (t) => t.match(/[^\n]*\n/g) || [];
const tagsOf = (t) => t.match(/\s+|<([a-zA-Z][\w:-]*)[^<>\n]*>[^<>\n]*<\/\1>|<[^<>\n]*>|[^\s<>][^<>\n]*|[<>]/g) || [];
// How a file's lines end, and whether the last one does, is taken back on its own.
function shapeOf(t) {
  const crlf = /\r\n/.test(t) && !/(^|[^\r])\n/.test(t), s = crlf ? t.replace(/\r\n/g, "\n") : t, end = s.endsWith("\n");
  return { crlf, end, text: end || !s ? s : s + "\n" };
}

// words: whether lines both sides changed are taken apart into words (markup), or asked about whole (code).
export function takeLines(cur, was, now, ask, at = {}, { words = false, html = false } = {}) {
  if (was === now || cur === was) return cur;
  if (cur === now) return was;
  const C = shapeOf(cur), W = shapeOf(was), N = shapeOf(now);
  const same3 = (k) => (C[k] === N[k] ? W[k] : C[k]);
  // in: the pieces of a stretch, worked out once for every time it is asked.
  const go = (o, q, [cut, ...finer], words) => joined(o.in ||= combine(cut(o.a), cut(o.b), cut(o.c), { tags: html }), (p) => {
    p.text ||= { a: p.a.join(""), b: p.b.join(""), c: p.c.join("") };
    const { a, b, c } = p.text;
    let kept = false;
    const one = (o) => { const x = q(o); if (x !== "undo") kept = true; return x; };
    const text = finer.length ? go(p.text, one, finer, words) : words ? takeText(c, b, a, one, at) : one({ ...at, was: b, now: a, cur: c }) === "undo" ? b : c;
    return { tokens: [text], kept };
  }).join("");
  const by = (cuts, words, all = { a: N.text, b: W.text, c: C.text }) => (q) => {
    let out = go(all, q, cuts, words);
    if (!same3("end") && out.endsWith("\n")) out = out.slice(0, -1);
    return (was.includes("\n") ? same3("crlf") : C.crlf) ? out.replace(/\n/g, "\r\n") : out;
  };
  if (!html) return by([linesOf], words)(ask);
  // Tags put together wrong would break the page: then the lines both sides changed are asked about as they are, and
  // when that breaks it too, the file is one question.
  const [c, w, n] = [cur, was, now].map(tagFaults), most = Math.max(c, w, c + w - n), good = (t) => tagFaults(t) <= most;
  for (const run of [...(words ? [by([linesOf, tagsOf], true)] : []), by([linesOf], false)]) {
    if (!good(run(makeAsk(null))) || !good(run(() => "undo"))) continue;
    const picked = run(ask);
    if (good(picked)) return picked;
    break;
  }
  return ask({ ...at, was, now, cur, whole: true }) === "undo" ? was : cur;
}

// ---------- a doc's blocks

const WORD = /[\p{L}\p{N}]+/gu;
const mdOf = (b) => serializeDoc([{ ...b, indent: 0, raw: null }]).replace(/\n$/, "");
// (a block's text and words are worked out once: a long one is held beside every other)
const once = (fn) => { const kept = new WeakMap(); return (b) => { let v = kept.get(b); if (v === undefined) kept.set(b, v = fn(b)); return v; }; };
const textOf = once((b) => plainOf(b) || (b.type === "pending" ? b.intent || "" : ""));
const bagOf = once((b) => { const all = textOf(b).toLowerCase().match(WORD) || [], of = new Map(); for (const w of all) of.set(w, (of.get(w) || 0) + 1); return { of, n: all.length }; });
function alike(a, b) {
  // A chart or a diagram is the one with its id, whatever it says now; two with ids of their own are never one.
  if (isArt(a) && a.type === b.type) { const [x, y] = [a, b].map((z) => readArt(z).id); if (x && y) return x === y ? 1 : 0; }
  if (a.type === b.type && !TEXT_TYPES.includes(a.type) && a.type !== "code" && a.type !== "table" && !isArt(a)) return a.type === "image" ? (a.src === b.src ? 1 : 0) : 0.5;
  const x = bagOf(a), y = bagOf(b);
  if (!x.n || !y.n) return x.n === y.n && a.type === b.type ? 0.5 : 0;
  const [few, more] = x.of.size < y.of.size ? [x.of, y.of] : [y.of, x.of];
  let hit = 0;
  for (const [w, n] of few) hit += Math.min(n, more.get(w) || 0);
  return (2 * hit) / (x.n + y.n);
}

const says = (b, n) => (textOf(b).match(WORD) || []).length >= n || (b.type === "image" && !!b.src);

// Which block of x each block of a became: the same ones first, then, between those, the most alike in order, then the
// ones that were moved, then the ones written anew at the same spot, one for one, where anew(i, j) says that counts.
// {to: [index in x, or -1], moved: the indexes in a that stand somewhere else in x}
function pairUp(a, x, ka, kx, anew = () => true) {
  const to = new Array(a.length).fill(-1), moved = new Set();
  const fixed = align(ka, kx);
  for (const [i, j] of fixed) to[i] = j;
  let i0 = 0, j0 = 0;
  for (const [i1, j1] of [...fixed, [a.length, x.length]]) {
    const n = i1 - i0, m = j1 - j0;
    if (n && m && n * m <= 40000) {
      const t = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
      const s = Array.from({ length: n }, (_, i) => Float64Array.from({ length: m }, (_2, j) => { const v = alike(a[i0 + i], x[j0 + j]); return v >= 0.4 ? v : 0; }));
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = Math.max(t[i + 1][j], t[i][j + 1], s[i][j] ? s[i][j] + t[i + 1][j + 1] : 0);
      for (let i = 0, j = 0; i < n && j < m;) {
        if (s[i][j] && t[i][j] === s[i][j] + t[i + 1][j + 1]) { to[i0 + i] = j0 + j; i++; j++; }
        else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++;
      }
    }
    i0 = i1 + 1; j0 = j1 + 1;
  }
  // One word alone, or a line, can be two people's: only a block that says something counts as moved.
  const taken = new Set(to);
  const left = a.map((_, i) => i).filter((i) => to[i] < 0 && says(a[i], 2)), free = x.map((_, j) => j).filter((j) => !taken.has(j) && says(x[j], 2));
  const move = (i, j) => { to[i] = j; moved.add(i); free.splice(free.indexOf(j), 1); };
  if (left.length * free.length <= 40000) {
    for (const i of left) { const j = free.find((k) => kx[k] === ka[i]); if (j !== undefined) move(i, j); }
    for (const i of left) {
      if (to[i] >= 0 || !says(a[i], 3)) continue;
      let best = -1, most = 0.6;
      for (const j of free) { const v = alike(a[i], x[j]); if (v > most) { most = v; best = j; } }
      if (best >= 0) move(i, best);
    }
  }
  const used = new Set(to), gone = new Set([...moved].map((i) => to[i]));
  for (let i = 0, j = 0; i < a.length; i++) {
    if (moved.has(i)) continue;
    if (to[i] >= 0) { j = to[i] + 1; continue; }
    while (gone.has(j)) j++;
    if (j < x.length && !used.has(j) && anew(i, j)) to[i] = j;
    if (j < x.length && !used.has(j)) j++;
  }
  return { to, moved };
}

// What x has at each place in a: {j, i}, i the block of a that was moved there, or -1 for one that is new.
function slotsOf({ to, moved }, xLength) {
  const of = new Map();
  to.forEach((j, i) => { if (j >= 0) of.set(j, i); });
  const slots = Array.from({ length: to.length + 1 }, () => []);
  let at = 0;
  for (let j = 0; j < xLength; j++) {
    const i = of.get(j) ?? -1;
    if (i >= 0 && !moved.has(i)) at = i + 1;
    else slots[at].push({ j, i });
  }
  return slots;
}

// Whether a block's words stand, in a row, in one of these blocks.
const line = once((b) => ` ${(textOf(b).match(WORD) || []).join(" ")} `);
const within = (b, blocks) => { const t = line(b); return !!t.trim() && blocks.some((x) => !!x && line(x).includes(t)); };

// The same for many blocks in many others, by the words they have, so not every one is held beside every other:
// holding(b): the numbers of those b's words stand in; heldIn(b): of those whose words stand in b.
function lookIn(blocks) {
  let by = null, first = null;
  const put = (m, w, k) => { const l = m.get(w); if (l) l.push(k); else m.set(w, [k]); };
  const wordsOf = (b) => { const t = line(b).trim(); return t ? t.split(" ") : []; };
  return {
    holding(b) {
      if (!by) { by = new Map(); blocks.forEach((x, k) => { for (const w of new Set(wordsOf(x))) put(by, w, k); }); }
      let few = null;
      for (const w of wordsOf(b)) { const l = by.get(w); if (!l) return []; if (!few || l.length < few.length) few = l; }
      return few ? few.filter((k) => line(blocks[k]).includes(line(b))) : [];
    },
    heldIn(b) {
      if (!first) { first = new Map(); blocks.forEach((x, k) => { const [w] = wordsOf(x); if (w) put(first, w, k); }); }
      return [...new Set(wordsOf(b))].flatMap((w) => first.get(w) || []).filter((k) => line(b).includes(line(blocks[k])));
    },
  };
}

// The words someone put in since: there now, and not by the change (it found them, or never had them).
const wordsIn = (blocks) => new Set(blocks.map(textOf).join("\n").match(WORD) || []);
const since = (c, a, b) => { const A = wordsIn(a), B = wordsIn(b); return [...wordsIn(c)].filter((w) => !A.has(w) || B.has(w)); };
// Which of them are neither in the result nor in an overlap that was answered.
const missing = (words, out, used) => { const has = wordsIn(out); const asked = used.filter((o) => o.choice === "undo").map((o) => o.cur || "").join("\n"); return words.filter((w) => !has.has(w) && !asked.includes(w)); };

const quote = (b) => { const t = textOf(b).replace(/\s+/g, " ").trim(); return t.length > 80 ? t.slice(0, 79) + "…" : t || ({ image: "a picture", divider: "a line", table: "a table", toc: "the table of contents" }[b.type] || "a block"); };
// Signs that are formatting when they are in pairs: more of them among the words than before means a pair was torn.
const signs = (blocks) => (blocks.map(textOf).join("\n").match(/[*_~`<>[\]{}|\\]/g) || []).length;
const sound = (out, ...from) => signs(out) <= Math.max(...from.map(signs));
const fresh = (b) => ({ ...b, raw: null, dirty: true });

// Markdown, taken back block by block, and word by word where a block was changed on both sides. A block that was
// moved is the same block: what one side moved and the other edited is both.
export function takeDoc(cur, was, now, real, at = {}) {
  if (was === now || cur === was) return cur;
  if (cur === now) return was;
  const used = [];
  const out = docBack(cur, was, now, real, at, used);
  // Should a word someone wrote be gone all the same, the whole text is asked about, never dropped without a word.
  const gone = missing(since(parseDoc(cur), parseDoc(now), []), parseDoc(out), used);
  if (!gone.length) return out;
  return real({ ...at, label: `the whole text (${gone.slice(0, 3).map((w) => `“${w}”`).join(", ")} would go)`, was, now, cur, all: true }) === "undo" ? out : cur;
}

function docBack(cur, was, now, real, at, used) {
  const ask = (o) => { const choice = real(o); used.push({ ...o, choice }); return choice; };
  const A = parseDoc(now), B = parseDoc(was), C = parseDoc(cur);
  const ka = A.map(blockKey), kb = B.map(blockKey), kc = C.map(blockKey);
  const toB = pairUp(A, B, ka, kb), toC = pairUp(A, C, ka, kc, (i, j) => A[i].type === C[j].type && toB.to[i] >= 0 && kb[toB.to[i]] !== ka[i]);
  const inB = slotsOf(toB, B.length), inC = slotsOf(toC, C.length);
  const fromB = (i) => (toB.to[i] >= 0 ? B[toB.to[i]] : null), fromC = (i) => (toC.to[i] >= 0 ? C[toC.to[i]] : null);
  const agentSame = (i) => toB.to[i] >= 0 && kb[toB.to[i]] === ka[i], laterSame = (i) => toC.to[i] >= 0 && kc[toC.to[i]] === ka[i];
  const isNew = new Set(inC.flat().filter((x) => x.i < 0).map((x) => x.j));

  // What is there for a block of a when the change is taken back: a list of blocks.
  const part = new Set();
  const decide = (i, q) => {
    const a = A[i], b = fromB(i), c = fromC(i);
    if (agentSame(i)) return c ? [c] : [];                       // not part of the change
    if (laterSame(i)) return b ? [b] : [];                       // nobody touched it since
    if (!c && !b) return [];                                     // added by the change, removed since
    const where = { ...at, label: quote(c || a) };
    if (!c) return q({ ...where, was: mdOf(b), now: mdOf(a), cur: null, gone: true }) === "undo" ? [b] : [];
    if (b && kb[toB.to[i]] === kc[toC.to[i]]) return [c];        // put back by hand already
    if (b) return [takeBlock(c, b, a, q, where)];
    // Cut in two since: the pieces beside it are the change's words too.
    const j = toC.to[i], piece = (k) => isNew.has(k) && textOf(C[k]).trim() && textOf(a).includes(textOf(C[k]).trim());
    let from = j, to = j;
    while (piece(from - 1)) from--;
    while (piece(to + 1)) to++;
    const all = C.slice(from, to + 1);
    for (let k = from; k <= to; k++) if (k !== j) part.add(k);
    if (all.every((x) => x.type === a.type) && tight(all.map(textOf).join("")) === tight(textOf(a)) && tight(all.map((x) => mdOf(x)).join("")) === tight(mdOf(a))) return [];
    return q({ ...where, was: null, now: mdOf(a), cur: all.map(mdOf).join("\n\n") }) === "undo" ? [] : all;
  };

  const got = new Array(A.length).fill(null), whole = new Set(), asText = new Set();
  const stays = (i) => agentSame(i) && laterSame(i) && !toB.moved.has(i) && !toC.moved.has(i);
  for (let i = 0; i < A.length;) {
    if (stays(i)) { got[i] = decide(i, ask); i++; continue; }
    let e = i + 1;
    while (e < A.length && !stays(e)) e++;
    const probe = makeAsk(null);
    for (let k = i; k < e; k++) decide(k, probe);
    const t = probe.open.length || torn(i, e) ? stretch(i, e, probe.open.length ? null : ask) : null;
    if (t) { for (let k = i; k < e; k++) { got[k] = []; asText.add(k); } got[i] = t; for (let k = i; k <= e; k++) whole.add(k); }
    else for (let k = i; k < e; k++) got[k] = decide(k, ask);
    i = e;
  }

  function between(to, x, i, e) { return x.slice(i ? to[i - 1] + 1 : 0, e < A.length ? to[e] : x.length); }

  // Whether a block here was joined onto another since, or cut in pieces.
  function torn(i, e) {
    if ((e - i) * between(toC.to, C, i, e).length > 40000) return false;
    const a = A.slice(i, e), c = between(toC.to, C, i, e), has = (x, y) => textOf(y).trim() && textOf(x) !== textOf(y) && textOf(x).includes(textOf(y).trim());
    return a.some((x, k) => toC.to[i + k] < 0 && c.some((y) => has(y, x))) || c.some((y) => isNew.has(C.indexOf(y, i ? toC.to[i - 1] : 0)) && a.some((x) => has(x, y)));
  }

  // Paragraphs split or joined on one side and edited on the other, taken back as one text: where that leaves nothing
  // to ask, or with q to ask.
  function stretch(i, e, real) {
    const a = A.slice(i, e), b = between(toB.to, B, i, e), c = between(toC.to, C, i, e);
    if (!b.length || !c.length || [...inB.slice(i, e + 1), ...inC.slice(i, e + 1)].flat().some((x) => x.i >= 0)) return null;
    for (let k = i; k < e; k++) if (toB.moved.has(k) || toC.moved.has(k)) return null;
    const had = new Set(b.map(textOf).join(" ").match(WORD) || []);
    const known = (x) => { const w = textOf(x).match(WORD) || []; return w.length && w.filter((y) => had.has(y)).length / w.length >= 0.7; };
    if (!real) for (let k = i; k < e; k++) if (!fromB(k) && !laterSame(k) && fromC(k) && !known(A[k])) return null;
    const md = (x) => serializeDoc(x.map(fresh)), again = (x) => { const y = parseDoc(md(x)); return y.length === x.length && y.every((z, k) => blockKey(z) === blockKey(x[k])); };
    if (![a, b, c].every(again)) return null;
    const run = (q, where) => parseDoc(takeText(md(c), md(b), md(a), q, where)).map(fresh);
    const mine = since(c, a, b), good = (q) => { const out = run(q); return sound(out, b, c) && !missing(mine, out, q.used).length ? out : null; };
    const asks = makeAsk("keep"), out = good(asks);
    if (!out || !asks.used.length) return out;
    return real && good(makeAsk("undo")) ? run(real, { ...at, label: quote(c[0]) }) : null;
  }

  const out = [], inA = lookIn(A), still = new Map();
  for (let i = 0; i <= A.length; i++) {
    if (!whole.has(i)) {
      for (const x of inC[i]) if (x.i >= 0) out.push(...got[x.i]); else if (!part.has(x.j)) out.push(C[x.j]);
      for (const x of inB[i]) if (x.i < 0) { if (!stillIn(B[x.j])) out.push(B[x.j]); } else if (!toC.moved.has(x.i)) out.push(...got[x.i]);
    }
    if (i < A.length && !toB.moved.has(i) && !toC.moved.has(i)) out.push(...got[i]);
  }
  const md = written(noted(nothingGone(out)));
  return shapeOf(cur).crlf ? md.replace(/\n/g, "\r\n") : md;

  // A footnote stays while words that stay point to it.
  function noted(list) {
    const refs = (bs) => bs.flatMap((b) => [b.inl || [], ...(b.rows || []).flat()]).flat().filter((r) => r.atom === "fn").map((r) => r.id);
    const have = new Set(list.filter((b) => b.type === "footnote").map((b) => b.fid));
    for (const id of new Set(refs(list))) { const f = have.has(id) ? null : C.find((b) => b.type === "footnote" && b.fid === id); if (f) list.push(f); }
    return list;
  }

  // A block the change joined onto another, when that one stays as it is: its words are there already.
  function stillIn(b) {
    const t = line(b);
    if (!still.has(t)) still.set(t, says(b, 2) && inA.holding(b).some((k) => !within(b, [fromB(k)]) && within(b, got[k])));
    return still.get(t);
  }

  // Words that went with a block they were joined onto, or with one the change cut or moved, get their block again: a
  // block of before that stood in one that went back, then any block of now with a word that would be nowhere.
  function nothingGone(list) {
    const placed = new Set(list), there = new Set(), inC2 = lookIn(C);
    // (the list only grows)
    const listed = (b) => { const t = line(b); if (!there.has(t) && within(b, list)) there.add(t); return there.has(t); };
    const back = (x, i) => {
      placed.add(x[i]);
      let j = i - 1;
      while (j >= 0 && !placed.has(x[j])) j--;
      list.splice(j >= 0 ? list.indexOf(x[j]) + 1 : Math.min(i, list.length), 0, x[i]);
    };
    for (let i = 0; i < A.length; i++) if (fromB(i) && !fromC(i) && !placed.has(fromB(i)) && !listed(A[i]) && inC2.holding(A[i]).length) back(B, toB.to[i]);
    // What the change took a block from or moved it to, when the block itself doesn't come back.
    const kept = new Set(toB.to.filter((_, i) => agentSame(i)));
    const out = B.filter((b, j) => !placed.has(b) && !kept.has(j));
    const dropped = new Set(A.map((_, i) => i).filter((i) => fromC(i) && !got[i].length && !asText.has(i)).map(fromC));
    const inOut = lookIn(out);
    if (out.length && dropped.size) for (let i = 0; i < C.length; i++) if (dropped.has(C[i]) && !placed.has(C[i]) && (inOut.heldIn(C[i]).some((k) => !listed(out[k])) || (inOut.holding(C[i]).length && !listed(C[i])))) back(C, i);
    const mine = since(C, A, []);
    for (let lost = missing(mine, list, used), i = 0; lost.length && i < C.length; i++) {
      const its = placed.has(C[i]) ? null : wordsIn([C[i]]);
      if (!its || !lost.some((w) => its.has(w))) continue;
      back(C, i);
      lost = lost.filter((w) => !its.has(w));
    }
    return list;
  }
}

// Blocks as Markdown that reads as the same blocks: each in its own source, unless one's source runs on into the next
// (a code block nobody closed).
function written(blocks) {
  const md = serializeDoc(blocks);
  const want = blocks.map(blockKey), reads = (t) => { const k = parseDoc(t).map(blockKey); return k.length === want.length && k.every((x, i) => x === want[i]); };
  if (reads(md)) return md;
  const plain = serializeDoc(blocks.map(fresh));
  return reads(plain) ? plain : md;
}

function takeBlock(c, b, a, ask, where) {
  const same3 = (k) => same(c[k], a[k]) ? b[k] : c[k];
  const A = mdOf(a), B = mdOf(b), C = mdOf(c);
  const indent = same3("indent") || 0;
  const one = (text) => { const p = parseDoc(text); return p.length === 1 ? p[0] : null; };
  if (A === B || A === C || B === C) {
    const pick = A === C ? b : c;
    return (pick.indent || 0) === indent ? pick : { ...fresh(pick), indent };
  }
  const whole = () => (ask({ ...where, was: B, now: A, cur: C }) === "undo" ? b : c);
  if (isArt(c) && a.type === c.type && b.type === c.type) return { ...takeArt(c, b, a, whole), indent };
  if (alike(c, a) < 0.4) return whole();
  // The words first with every overlap kept, and with every one undone: both must still be one block, with every word
  // that was added since in it or asked about.
  const added = since([c], [a], []);
  // A table's rows and code's lines each stand on their own.
  const text = (q, at) => (c.type === "table" || c.type === "code" ? takeLines(C, B, A, q, at, { words: true }) : takeText(C, B, A, q, at));
  const good = (q) => { const p = one(text(q)); return p && sound([p], [b], [c]) && !missing(added, [p], q.used).length; };
  if (!good(makeAsk("keep")) || !good(makeAsk("undo"))) return whole();
  const p = one(text(ask, where));
  if (!p || !sound([p], [b], [c])) return whole();
  const start = same3("start");
  return { ...fresh(p), indent, ...(start != null && p.type === "number" ? { start } : {}), ...(same3("loose") && p.type === "p" ? { loose: true } : {}) };
}

// A chart setting by setting and cell by cell (a number is one thing, never half of one and half of another), a diagram's
// code line by line. What both changed is one question about the block.
function takeArt(c, b, a, whole) {
  const of = (x) => { const { problem, big, kind, rows, code, ...own } = readArt(x); return { big, set: { ...own, ...(kind && problem ? { type: kind } : {}), ...(rows ? { rows } : {}) }, code }; };
  const [C, B, A] = [c, b, a].map(of);
  if (C.big || B.big || A.big) return whole();          // too big to go through cell by cell
  const run = (q) => {
    const set = takeValue(C.set, B.set, A.set, q);
    return { ...fresh(c), text: writeArt(c.type, { rows: [], ...set, ...(C.code != null ? { code: takeLines(C.code, B.code, A.code, q, {}, { words: true }) } : {}) }) };
  };
  const probe = makeAsk("keep"), kept = run(probe);
  if (!probe.used.length) return kept;
  return whole() === b ? run(() => "undo") : kept;
}

// ---------- objects, field by field

// Text worth merging by words: a note, a speaker's notes, a description.
const longText = (v) => typeof v === "string" && /\s/.test(v.trim());
const keysOf = (...xs) => [...new Set(xs.flatMap((x) => Object.keys(x || {})))];
const idOf = (x) => (isObj(x) ? x.id ?? x.name ?? x.file ?? x.key : undefined);
const keyed = (list) => list.every((x) => typeof idOf(x) === "string" || typeof idOf(x) === "number") && new Set(list.map(idOf)).size === list.length;

// One thing with fields. All its overlaps are one question, whatever number of fields they are in. skip: fields that say nothing (a time, who saved it) and stay as they are. one: fields that are one thing whatever they hold.
export function takeValue(cur, was, now, ask, at = {}, { skip = [], one = [] } = {}) {
  const clashes = [];
  const probe = () => { clashes.push(1); return "keep"; };
  const kept = fields(cur, was, now, probe, at, skip, one);
  if (!clashes.length) return kept;
  const a = ask({ ...at, was: clone(was), now: clone(now), cur: clone(cur), ...(cur == null ? { gone: true } : {}) });
  return a === "undo" ? fields(cur, was, now, () => "undo", at, skip, one) : kept;
}

function fields(cur, was, now, clash, at, skip, one = []) {
  if (same(was, now) || same(cur, was)) return cur;
  if (same(cur, now)) return clone(was);
  if (isObj(cur) && isObj(was) && isObj(now)) {
    const out = {};
    // The order of the fields is the one there is now, with what comes back after it.
    for (const k of keysOf(cur, was)) {
      const v = skip.includes(k) ? cur[k] : one.includes(k) && !same(cur[k], now[k]) && !same(was[k], now[k]) && !same(cur[k], was[k]) ? (clash() === "undo" ? clone(was[k]) : cur[k]) : fields(cur[k], was[k], now[k], clash, at, skip);
      if (v !== undefined && !(v === null && cur[k] === undefined && was[k] === undefined)) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(cur) && Array.isArray(was) && Array.isArray(now)) {
    const all = [...cur, ...was, ...now];
    if (all.some(isObj) && [cur, was, now].every(keyed)) return takeList(cur, was, now, (c, w, n) => fields(c, w, n, clash, at, skip), clash);
    if (!all.some((x) => typeof x === "object" || typeof x === "string")) return clash() === "undo" ? clone(was) : cur;
    // Rows or words: place by place while they stand where they stood, else each on its own.
    const [c, w, n] = [cur, was, now].map((l) => l.map((x) => JSON.stringify(x)));
    const still = (x, y) => x.length === y.length && !x.some((v, i) => v !== y[i] && y.includes(v));
    const each = (c, w, n, q) => c.map((x, i) => JSON.stringify(fields(JSON.parse(x), JSON.parse(w[i]), JSON.parse(n[i]), q, at, skip) ?? null));
    const list = still(w, n) && still(c, n) ? each(c, w, n, clash) : joined(combine(n, w, c), (p) => {
      let kept = false;
      const q = (o) => { const x = clash(o); if (x !== "undo") kept = true; return x; };
      const tokens = still(p.b, p.a) && still(p.c, p.a) ? each(p.c, p.b, p.a, q) : q() === "undo" ? p.b : p.c;
      return { tokens, kept };
    });
    return list.map((x) => JSON.parse(x));
  }
  if (longText(cur) && typeof was === "string" && typeof now === "string" && was && now) return takeText(cur, was, now, clash, at);
  return clash() === "undo" ? clone(was) : cur;
}

// A list of things with ids, in order. each(cur, was, now) takes one back (null: it goes). What the change took out
// goes back after what it stood after. A new order is taken back where the things still stand in the one it left.
export function takeList(cur, was, now, each, clash = () => "keep") {
  const id = (x) => (isObj(x) ? idOf(x) : x);
  const C = new Map(cur.map((x) => [id(x), x])), W = new Map(was.map((x) => [id(x), x])), N = new Map(now.map((x) => [id(x), x]));
  const isSame = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  let order = cur.map(id);
  const both = new Set([...W.keys()].filter((k) => N.has(k) && C.has(k)));
  const wo = was.map(id).filter((k) => both.has(k)), no = now.map(id).filter((k) => both.has(k)), co = order.filter((k) => both.has(k));
  if (!isSame(wo, no) && !isSame(co, wo)) {
    if (isSame(co, no) || clash() === "undo") { let i = 0; order = order.map((k) => (both.has(k) ? wo[i++] : k)); }
  }
  const out = new Map();
  for (const k of order) {
    const v = W.has(k) || N.has(k) ? each(C.get(k), W.get(k), N.get(k)) : C.get(k);
    if (v != null) out.set(k, v);
  }
  const list = [...out.keys()];
  was.forEach((x, i) => {
    const k = id(x);
    if (C.has(k)) return;
    const v = N.has(k) && same(x, N.get(k)) ? null : clone(each(undefined, x, N.get(k)));
    if (v == null) return;
    out.set(k, v);
    let j = i - 1;
    while (j >= 0 && !list.includes(id(was[j]))) j--;
    list.splice(j < 0 ? 0 : list.indexOf(id(was[j])) + 1, 0, k);
  });
  return list.map((k) => out.get(k));
}

// A list of plain names in an order (what lies on top of what): the same, with nothing to ask.
export function takeOrder(cur, was, now, there) {
  const list = takeList(cur || [], was || [], now || [], (c, w, n) => c ?? w ?? n).filter((k) => there(k));
  for (const k of was || []) if (there(k) && !list.includes(k)) list.push(k);
  return list;
}
