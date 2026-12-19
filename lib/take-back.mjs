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
// in .open, as "keep" for now, so a first run finds every overlap and writes nothing. A key names the overlap and what
// each side says there, so an answer never lands on words that changed after it was given.
//
// The rules are the ones the pages use already: blocks and words as in viewer/doc-edits.js (merge3, mergeText), fields
// as in viewer/sheet-undo.js (a field someone changed since stays). Here the overlaps are named, not settled quietly.

import crypto from "node:crypto";
import { lcs } from "../viewer/doc-edits.js";
import { parseDoc, serializeDoc, blockKey, plainOf, TEXT_TYPES } from "../viewer/doc-md.js";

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
  const open = [], used = [];
  const ask = (o) => {
    const key = shortKey([o.where, o.was ?? null, o.now ?? null, o.cur ?? null]);
    const c = typeof choices === "string" ? choices : choices && Object.hasOwn(choices, key) ? choices[key] : null;
    if (c === "keep" || c === "undo") { used.push({ ...o, key, choice: c }); return c; }
    if (!open.some((x) => x.key === key)) open.push({ key, ...o });
    return "keep";
  };
  ask.open = open;
  ask.used = used;
  return ask;
}

// ---------- hunks: what one side changed, as stretches of the list both started from

function hunks(a, x) {
  const out = [];
  let i = 0, j = 0;
  for (const [pi, pj] of [...lcs(a, x), [a.length, x.length]]) {
    if (pi > i || pj > j) out.push({ s: i, e: pi, xs: j, xe: pj });
    i = pi + 1; j = pj + 1;
  }
  return out;
}

// a: what the change left, as tokens; c: now; b: before. near(from, to): whether a stretch of a between two hunks of
// the change is so short that they are one rewrite. Returns pieces in order: {tokens} or {clash: true, a, b, c}.
// touch(place): whether two edits that only share that place in a meet there (words) or don't (lines).
function combine(a, b, c, near = () => false, touch = () => false) {
  let hb = hunks(a, b);
  const joined = [];
  for (const h of hb) {
    const l = joined.at(-1);
    if (l && near(a.slice(l.e, h.s))) { l.e = h.e; l.xe = h.xe; } else joined.push({ ...h });
  }
  hb = joined;
  const hc = hunks(a, c);
  // Two stretches meet when they share something; an insertion meets a stretch it lies strictly inside of.
  const meets = (p, q) => ((p.b.length && q.c.length) || (p.c.length && q.b.length)) && ((p.s === q.e && touch(p.s)) || (p.e === q.s && touch(p.e)) || overlap(p, q));
  const overlap = (p, q) => (p.s === p.e || q.s === q.e ? (p.s === p.e && q.s === q.e ? false : p.s === p.e ? q.s < p.s && p.s < q.e : p.s < q.s && q.s < p.e) : p.s < q.e && q.s < p.e);
  const groups = [...hb.map((h) => ({ s: h.s, e: h.e, b: [h], c: [] })), ...hc.map((h) => ({ s: h.s, e: h.e, b: [], c: [h] }))];
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < groups.length && !again; i++) for (let j = i + 1; j < groups.length; j++) {
      if (!meets(groups[i], groups[j])) continue;
      const [g] = groups.splice(j, 1), t = groups[i];
      t.s = Math.min(t.s, g.s); t.e = Math.max(t.e, g.e); t.b.push(...g.b); t.c.push(...g.c);
      again = true;
      break;
    }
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
      if (B.length === C.length && B.every((t, i) => t === C[i])) put(B);
      else out.push({ clash: true, a: a.slice(g.s, g.e), b: B, c: C, before: a.slice(Math.max(0, g.s - 8), g.s), after: a.slice(g.e, g.e + 8) });
    } else put(g.b.length ? side(g.b, hb, b, g) : side(g.c, hc, c, g));
    at = Math.max(at, g.e);
  }
  put(a.slice(at));
  return out;
}

// ---------- words

const WORDS = /\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;
const wordsOf = (t) => t.match(WORDS) || [];
// Two places a change rewrote with fewer than three words left standing between them are one rewrite: an edit in
// between belongs to it.
const nearWords = (gap) => gap.filter((t) => /[\p{L}\p{N}]/u.test(t)).length < 3;

// Words, taken back. Each overlap is asked about with a few words around it.
export function takeText(cur, was, now, ask, at = {}) {
  if (was === now || cur === was) return cur;
  if (cur === now) return was;
  const a = wordsOf(now);
  // Words typed right beside a rewrite belong to its sentence, so they meet it; a new sentence stands on its own.
  const pieces = combine(a, wordsOf(was), wordsOf(cur), nearWords, (i) => i > 0 && i < a.length + 1 && !/[.!?:\n]\s*$/.test(a.slice(Math.max(0, i - 2), i).join("")));
  let out = "";
  for (const p of pieces) {
    if (!p.clash) { out += p.tokens.join(""); continue; }
    const a = p.a.join(""), b = p.b.join(""), c = p.c.join("");
    out += ask({ ...at, was: b, now: a, cur: c, around: [p.before.join(""), p.after.join("")] }) === "undo" ? b : c;
  }
  return out;
}

// ---------- lines, then words (HTML, CSS, code)

const linesOf = (t) => t.match(/[^\n]*\n|[^\n]+$/g) || [];
const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
// Whether the tags close in order; what can't be told (a script's text, an attribute with >) counts as it reads.
export function tagsClose(html) {
  const s = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  const stack = [];
  for (const m of s.matchAll(/<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/g)) {
    const tag = m[2].toLowerCase();
    if (VOID.has(tag) || /\/\s*$/.test(m[3])) continue;
    if (!m[1]) stack.push(tag);
    else if (stack.pop() !== tag) return false;
  }
  return stack.length === 0 && (s.match(/</g) || []).length === (s.match(/>/g) || []).length;
}

// words: whether lines both sides changed are taken apart into words (markup), or asked about whole (code).
export function takeLines(cur, was, now, ask, at = {}, { words = false, html = false } = {}) {
  if (was === now || cur === was) return cur;
  if (cur === now) return was;
  const inner = html ? makeAsk(null) : null;
  const run = (q) => {
    let out = "";
    for (const p of combine(linesOf(now), linesOf(was), linesOf(cur))) {
      if (!p.clash) { out += p.tokens.join(""); continue; }
      const a = p.a.join(""), b = p.b.join(""), c = p.c.join("");
      if (words && a.length < 400000) out += takeText(c, b, a, q, at);
      else out += q({ ...at, was: b, now: a, cur: c }) === "undo" ? b : c;
    }
    return out;
  };
  if (html && (tagsClose(cur) || tagsClose(was))) {
    // Words of markup put together wrong would break the page: then it is one question about the whole file.
    const all = (q) => tagsClose(run(q));
    if (!all(inner) || !all(() => "undo")) return ask({ ...at, was, now, cur, whole: true }) === "undo" ? was : cur;
    const picked = run(ask);
    return tagsClose(picked) ? picked : cur;
  }
  return run(ask);
}

// ---------- a doc's blocks

const mdOf = (b) => serializeDoc([{ ...b, indent: 0, raw: null }]).replace(/\n$/, "");
const textOf = (b) => plainOf(b) || (b.type === "pending" ? b.intent || "" : "");
function alike(a, b) {
  if (a.type === b.type && !TEXT_TYPES.includes(a.type) && a.type !== "code" && a.type !== "table") return a.type === "image" ? (a.src === b.src ? 1 : 0) : 0.5;
  const x = new Map();
  const wa = textOf(a).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [], wb = textOf(b).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  if (!wa.length || !wb.length) return wa.length === wb.length && a.type === b.type ? 0.5 : 0;
  for (const w of wa) x.set(w, (x.get(w) || 0) + 1);
  let hit = 0;
  for (const w of wb) { const n = x.get(w) || 0; if (n) { hit++; x.set(w, n - 1); } }
  return (2 * hit) / (wa.length + wb.length);
}

// Which block of x each block of a became: the same ones first, then, between those, the most alike in order.
function pairUp(a, x, ka, kx) {
  const to = new Array(a.length).fill(-1);
  const fixed = lcs(ka, kx);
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
  return to;
}

// The blocks of x no block of a became, by the place in a they stand before.
function added(to, xLength) {
  const taken = new Set(to.filter((j) => j >= 0));
  const slots = Array.from({ length: to.length + 1 }, () => []);
  let i = 0;
  for (let j = 0; j < xLength; j++) {
    if (taken.has(j)) { i = to.indexOf(j) + 1; continue; }
    slots[i].push(j);
  }
  return slots;
}

const quote = (b) => { const t = textOf(b).replace(/\s+/g, " ").trim(); return t.length > 80 ? t.slice(0, 79) + "…" : t || ({ image: "a picture", divider: "a line", table: "a table", toc: "the table of contents" }[b.type] || "a block"); };

// Markdown, taken back block by block, and word by word where a block was changed on both sides.
export function takeDoc(cur, was, now, ask, at = {}) {
  if (was === now || cur === was) return cur;
  if (cur === now) return was;
  const A = parseDoc(now), B = parseDoc(was), C = parseDoc(cur);
  const ka = A.map(blockKey), kb = B.map(blockKey), kc = C.map(blockKey);
  const toB = pairUp(A, B, ka, kb), toC = pairUp(A, C, ka, kc);
  const newB = added(toB, B.length), newC = added(toC, C.length);
  const out = [];
  const md = (b) => (b ? mdOf(b) : null);
  const put = (b) => out.push(b);
  for (let i = 0; i <= A.length; i++) {
    for (const j of newC[i]) put(C[j]);
    for (const j of newB[i]) put(B[j]);
    if (i === A.length) break;
    const a = A[i], b = toB[i] >= 0 ? B[toB[i]] : null, c = toC[i] >= 0 ? C[toC[i]] : null;
    const agentSame = b && kb[toB[i]] === ka[i], laterSame = c && kc[toC[i]] === ka[i];
    if (agentSame) { if (c) put(c); continue; }                 // not part of the change
    if (laterSame) { if (b) put(b); continue; }                 // nobody touched it since
    if (!c && !b) continue;                                     // added by the change, removed since
    const where = { ...at, label: quote(c || a) };
    if (!c) { if (ask({ ...where, was: md(b), now: md(a), cur: null, gone: true }) === "undo") put(b); continue; }
    if (b && kb[toB[i]] === kc[toC[i]]) { put(c); continue; }   // put back by hand already
    if (!b) { if (ask({ ...where, was: null, now: md(a), cur: md(c) }) !== "undo") put(c); continue; }
    put(takeBlock(c, b, a, ask, where));
  }
  return serializeDoc(out);
}

function takeBlock(c, b, a, ask, where) {
  const same3 = (k) => same(c[k], a[k]) ? b[k] : c[k];
  const A = mdOf(a), B = mdOf(b), C = mdOf(c);
  const indent = same3("indent") || 0;
  const one = (text) => { const p = parseDoc(text); return p.length === 1 ? p[0] : null; };
  if (A === B || A === C || B === C) {
    const pick = A === C ? b : c;
    return (pick.indent || 0) === indent ? pick : { ...pick, indent, raw: null, dirty: true };
  }
  // The words first with every overlap kept, and with every one undone: both must still be one block.
  const probe = makeAsk(null);
  const kept = one(takeText(C, B, A, probe)), undone = one(takeText(C, B, A, () => "undo"));
  if (kept && undone) {
    const text = takeText(C, B, A, ask, where);
    const p = one(text);
    if (p) return { ...p, indent, raw: null, dirty: true };
    return c;
  }
  return ask({ ...where, was: B, now: A, cur: C }) === "undo" ? b : c;
}

// ---------- objects, field by field

// Text worth merging by words: a note, a speaker's notes, a description.
const longText = (v) => typeof v === "string" && /\s/.test(v.trim());
const keysOf = (...xs) => [...new Set(xs.flatMap((x) => Object.keys(x || {})))];
const idOf = (x) => (isObj(x) ? x.id ?? x.name ?? x.file ?? x.key : undefined);
const keyed = (list) => list.every((x) => typeof idOf(x) === "string" || typeof idOf(x) === "number") && new Set(list.map(idOf)).size === list.length;

// One thing with fields. All its overlaps are one question, whatever number of fields they are in. skip: fields that say nothing (a time, who saved it) and stay as they are.
export function takeValue(cur, was, now, ask, at = {}, { skip = [] } = {}) {
  const clashes = [];
  const probe = () => { clashes.push(1); return "keep"; };
  const kept = fields(cur, was, now, probe, at, skip);
  if (!clashes.length) return kept;
  const a = ask({ ...at, was: clone(was), now: clone(now), cur: clone(cur), ...(cur == null ? { gone: true } : {}) });
  return a === "undo" ? fields(cur, was, now, () => "undo", at, skip) : kept;
}

function fields(cur, was, now, clash, at, skip) {
  if (same(was, now) || same(cur, was)) return cur;
  if (same(cur, now)) return clone(was);
  if (isObj(cur) && isObj(was) && isObj(now)) {
    const out = {};
    // The order of the fields is the one there is now, with what comes back after it.
    for (const k of keysOf(cur, was)) {
      const v = skip.includes(k) ? cur[k] : fields(cur[k], was[k], now[k], clash, at, skip);
      if (v !== undefined && !(v === null && cur[k] === undefined && was[k] === undefined)) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(cur) && Array.isArray(was) && Array.isArray(now)) {
    const all = [...cur, ...was, ...now];
    if (all.some(isObj) && [cur, was, now].every(keyed)) return takeList(cur, was, now, (c, w, n) => fields(c, w, n, clash, at, skip), clash);
    if (cur.length === was.length && was.length === now.length && all.some((x) => Array.isArray(x) || typeof x === "string")) return cur.map((_, i) => fields(cur[i], was[i], now[i], clash, at, skip));
    return clash() === "undo" ? clone(was) : cur;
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
