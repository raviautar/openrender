// OpenRender: a deck's own PowerPoint, come back from someone. When a deck goes out as a .pptx (lib/slides-export.mjs),
// the file names the deck and when it went out (its custom properties) and each slide's id (its name), and the words it
// went out with are kept here, paragraph by paragraph. When the file comes back (an import, or a drop on the deck), its
// words are compared with those: what someone changed waits on the deck, slide by slide, for the person to take or leave
// (viewer/deck-back.js; taking is an ordinary edit with one Undo), and the file's comments become comments on their
// slides. Nothing on a slide changes here. What else is different in the file (a new slide, a moved picture) is said,
// not brought in.
//
//   readBack(buf)                  -> {source, by, slides: [{name, paras, comments: [{by, text, x, y}]}]}
//   openDeckBack({store, comments})
//     .sent(id, body, stamp)       after an export: the words of the file as it went out
//     .sourceOf(buf)               the deck here a file went out from, or null
//     .back(id, buf, {name})       -> Promise {id, back: true, slides, edits, comments, by, notes, list}
//     .waiting(id)                 -> [{key, slide, by, file, stamp, at, edits: [{was, now, n, k} | {..., apart}]}]
//     .done(id, key, left?)        taken or left: it goes from the list; left, what the page couldn't put in, stays apart
//
// <artifact>/pptx/back.json (kept by OpenRender, lib/owned.mjs, never in a version):
//   {sent: [{stamp, at, slides: [{id, paras, keys, dom?}]}], waiting: [...]}.
// Where a change belongs isn't always certain (the same figure twice on a slide, words moved round, a slide copied
// there): such a change waits apart, with what is there now and what came, and is never taken with the others.

import crypto from "node:crypto";
import fs from "./files.mjs";
import path from "node:path";
import { writeAtomic } from "./atomic.mjs";
import { openZip, ZIP_LIMITS } from "./zip.mjs";
import { lcs } from "../viewer/doc-edits.js";
import { DECK_PROP } from "./pptx.mjs";
import { edited } from "../viewer/deck-take.js";

export const BACK_FILE = "pptx/back.json";
const KEEP_SENT = 12, KEEP_WAITING = 2000;   // a slide changed in each file of hers waits: none goes without a word
const GENERIC_BY = /^(someone|microsoft office user|office user|windows user|user|author|unknown|owner|admin|administrator)$/i;
const APART = new Set(["many", "moved", "guess", "added", "copy", "since", "around", "where", "look", "row"]);

const unx = (s) => String(s ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const attr = (s, k) => { const m = new RegExp(`\\b${k}="([^"]*)"`).exec(s); return m ? unx(m[1]) : null; };
const relsOf = (xml) => [...String(xml || "").matchAll(/<Relationship\b([^>]*)\/?>/g)].map((m) => ({ id: attr(m[1], "Id"), type: attr(m[1], "Type") || "", target: attr(m[1], "Target") || "" }));
const join = (dir, target) => { const parts = (target.startsWith("/") ? target.slice(1) : `${dir}/${target}`).split("/"), out = []; for (const p of parts) { if (p === "..") out.pop(); else if (p && p !== ".") out.push(p); } return out.join("/"); };
// the words of each paragraph of a part, empty ones left out (a line break, Shift+Enter in PowerPoint, is a space)
const wordsOf = (p) => clean(unx(p.match(/<a:t>[^<]*<\/a:t>|<a:t\s[^>]*>[^<]*<\/a:t>|<a:br\b[^>]*\/>/g)?.map((t) => (t.startsWith("<a:br") ? " " : t.replace(/<[^>]+>/g, ""))).join("") || ""));
const parasOf = (xml) => [...String(xml || "").matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)].map((m) => wordsOf(m[1])).filter(Boolean);
// A slide's paragraphs with their place: the shape they are in (its id, which PowerPoint keeps when words in it are
// changed or the shape is moved, brought forward or sent back), the table cell, and which one in there.
//   -> [{text, shape, key}]     key: "<shape id>:<n>" or "<shape id>:<row>.<column>:<n>"
function placed(xml) {
  const out = [];
  for (const m of String(xml || "").matchAll(/<p:sp\b[\s\S]*?<\/p:sp>|<p:graphicFrame\b[\s\S]*?<\/p:graphicFrame>/g)) {
    const shape = /<p:cNvPr\b[^>]*\bid="(\d+)"/.exec(m[0])?.[1] || "";
    const put = (part, cell) => { let n = 0; for (const t of parasOf(part)) out.push({ text: t, shape, key: `${shape}:${cell ? `${cell}:` : ""}${n++}` }); };
    if (m[0].startsWith("<p:sp")) { put(m[0], ""); continue; }
    [...m[0].matchAll(/<a:tr\b[\s\S]*?<\/a:tr>/g)].forEach((tr, r) => [...tr[0].matchAll(/<a:tc\b[\s\S]*?<\/a:tc>/g)].forEach((tc, c) => put(tc[0], `${r}.${c}`)));
  }
  return out;
}

// What a PowerPoint file says, slide by slide in its order. only: "source", nothing but the mark that names its deck.
// Speaker notes as their words, for telling two alike: the file keeps no empty lines and its spaces may differ.
export const notesParas = (t) => String(t ?? "").replace(/\s+/g, " ").trim();

export function readBack(buf, limits = {}, only = null) {
  const files = new Map(openZip(buf, { ...ZIP_LIMITS, ...limits }).map((f) => [f.name.replace(/^\//, ""), f]));
  const text = (n) => (files.has(n) ? files.get(n).read().toString("utf8") : "");
  const m = new RegExp(`name="${DECK_PROP}"[^>]*>\\s*<vt:lpwstr>([^<]*)</vt:lpwstr>`).exec(text("docProps/custom.xml"));
  if (only === "source") return { source: m ? clean(unx(m[1])) : null };
  const by = clean(unx(/<cp:lastModifiedBy>([^<]*)<\/cp:lastModifiedBy>/.exec(text("docProps/core.xml"))?.[1] || ""));
  const order = (() => {
    const rels = new Map(relsOf(text("ppt/_rels/presentation.xml.rels")).map((r) => [r.id, join("ppt", r.target)]));
    return [...text("ppt/presentation.xml").matchAll(/<p:sldId\b([^>]*)\/?>/g)].map((x) => rels.get(attr(x[1], "r:id"))).filter(Boolean);
  })();
  const authors = new Map();
  for (const x of text("ppt/commentAuthors.xml").matchAll(/<p:cmAuthor\b([^>]*)\/?>/g)) authors.set(attr(x[1], "id"), attr(x[1], "name"));
  for (const x of text("ppt/authors.xml").matchAll(/<p188:author\b([^>]*)\/?>/g)) authors.set(attr(x[1], "id"), attr(x[1], "name"));
  const slides = order.map((part) => {
    const xml = text(part), dir = part.replace(/\/[^/]+$/, ""), rels = relsOf(text(`${dir}/_rels/${part.split("/").pop()}.rels`));
    const comments = [];
    for (const r of rels.filter((r) => /\/comments$/.test(r.type))) {
      const c = text(join(dir, r.target));
      // PowerPoint's comments as they were (p:cm), and its newer ones (p188:cm, with their replies left out)
      for (const x of c.matchAll(/<p:cm\b([^>]*)>([\s\S]*?)<\/p:cm>/g)) {
        const pos = /<p:pos\b([^>]*)\/?>/.exec(x[2]);
        comments.push({ by: authors.get(attr(x[1], "authorId")) || "", text: clean(unx(/<p:text>([\s\S]*?)<\/p:text>/.exec(x[2])?.[1] || "")), x: pos ? Number(attr(pos[1], "x")) : null, y: pos ? Number(attr(pos[1], "y")) : null });
      }
      for (const x of c.matchAll(/<p188:cm\b([^>]*)>([\s\S]*?)<\/p188:cm>/g)) {
        const body = x[2].replace(/<p188:replyLst>[\s\S]*?<\/p188:replyLst>/g, ""), txt = /<p188:txBody>([\s\S]*?)<\/p188:txBody>/.exec(body)?.[1] || "";
        comments.push({ by: authors.get(attr(x[1], "authorId")) || "", text: parasOf(txt).join("\n"), x: null, y: null });
      }
    }
    const at = placed(xml);
    // its speaker notes: the words in the notes page's body placeholder
    const nr = rels.find((r) => /\/notesSlide$/.test(r.type)), nx = nr ? text(join(dir, nr.target)) : "";
    const notes = [...nx.matchAll(/<p:sp\b[\s\S]*?<\/p:sp>/g)].filter((x) => /<p:ph\b[^>]*type="body"/.test(x[0])).map((x) => parasOf(/<p:txBody>([\s\S]*?)<\/p:txBody>/.exec(x[0])?.[1] || "").join("\n")).join("\n").trim();
    return { name: clean(unx(/<p:cSld\b([^>]*)>/.exec(xml)?.[1]?.match(/\bname="([^"]*)"/)?.[1] || "")), paras: at.map((p) => p.text), keys: at.map((p) => p.key), comments: comments.filter((c) => c.text), notes };
  });
  return { source: m ? clean(unx(m[1])) : null, by: by && !/^openrender$/i.test(by) ? by : "", slides };
}

// How alike two paragraphs are, 0 to 1 (their letters in common, in order).
function alike(a, b) {
  if (a === b) return 1;
  a = a.slice(0, 300); b = b.slice(0, 300);
  if (!a.length || !b.length) return 0;
  // long lines: the pairs of letters they have in common (as fast as the lines are long); short ones letter by letter
  if (a.length + b.length > 80) {
    const bag = new Map();
    for (let i = 0; i < a.length - 1; i++) { const k = a.slice(i, i + 2); bag.set(k, (bag.get(k) || 0) + 1); }
    let both = 0;
    for (let i = 0; i < b.length - 1; i++) { const k = b.slice(i, i + 2), v = bag.get(k); if (v) { both++; bag.set(k, v - 1); } }
    return (2 * both) / (a.length + b.length - 2);
  }
  let prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = [0];
    for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    prev = cur;
  }
  return (2 * prev[b.length]) / (a.length + b.length);
}

// The paragraphs one side changed, in order: a paragraph left as it was costs nothing, one changed costs less the more
// alike it stayed, one put in or taken out costs most. [{was, now, i, j}]: a word changed in paragraph i (of a) is
// paragraph j (of b); one put in {was: "", now, j, after}; one taken out {was, now: "", i}. gap: how many went and came
// between the paragraphs left as they were around it, g: which gap it is.
export function parasChanged(a, b) {
  // the same lines at the start and at the end are left as they are: only what lies between is compared (a box of 20
  // long bullets with one word changed compares one pair, not 400 letter by letter)
  let p = 0, q = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  if (p === a.length && p === b.length) return [];
  if (p || q) return middle(a.slice(p, a.length - q), b.slice(p, b.length - q)).map((e) => ({ ...e, ...(e.i != null ? { i: e.i + p } : {}), ...(e.j != null ? { j: e.j + p, ...(e.was ? {} : { after: e.j + p > 0 ? b[e.j + p - 1] : "" }) } : {}) }));
  return middle(a, b);
}
function middle(a, b) {
  const n = a.length, m = b.length, INF = 1e9;
  // each pair compared once; many pairs: by their first 60 letters
  const memo = new Float64Array(n * m).fill(-1), short = n * m > 400;
  const pair = (x, y) => { const k = x * m + y; if (memo[k] < 0) memo[k] = a[x] === b[y] ? 0 : 0.5 + 0.5 * (1 - (short ? alike(a[x].slice(0, 60), b[y].slice(0, 60)) : alike(a[x], b[y]))); return memo[k]; };
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(INF)), step = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  cost[n][m] = 0;
  for (let i = n; i >= 0; i--) for (let j = m; j >= 0; j--) {
    if (i === n && j === m) continue;
    let best = INF, how = 0;
    if (i < n && j < m) { const c = pair(i, j) + cost[i + 1][j + 1]; if (c < best) { best = c; how = a[i] === b[j] ? 1 : 2; } }
    if (i < n) { const c = 1 + cost[i + 1][j]; if (c < best) { best = c; how = 3; } }
    if (j < m) { const c = 1 + cost[i][j + 1]; if (c < best) { best = c; how = 4; } }
    cost[i][j] = best; step[i][j] = how;
  }
  // the cost of the best way to each point from the start too: a step is on some best way when both add up to the best
  const sub = pair;
  const fwd = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(INF));
  fwd[0][0] = 0;
  for (let x = 0; x <= n; x++) for (let y = 0; y <= m; y++) {
    if (x < n && y < m) fwd[x + 1][y + 1] = Math.min(fwd[x + 1][y + 1], fwd[x][y] + sub(x, y));
    if (x < n) fwd[x + 1][y] = Math.min(fwd[x + 1][y], fwd[x][y] + 1);
    if (y < m) fwd[x][y + 1] = Math.min(fwd[x][y + 1], fwd[x][y] + 1);
  }
  const best = cost[0][0], paired = (x, y) => Math.abs(fwd[x][y] + sub(x, y) + cost[x + 1][y + 1] - best) < 1e-9;
  // another best way pairs these words otherwise: which paragraph it is can't be told
  const unsure = (e) => (e.was && e.now ? a.some((_, x) => x !== e.i && paired(x, e.j)) || b.some((_, y) => y !== e.j && paired(e.i, y))
    : e.was ? b.some((_, y) => paired(e.i, y)) : a.some((_, x) => paired(x, e.j)));
  const out = [];
  let i = 0, j = 0, gap = [], g = 0;
  const close = () => { const went = gap.filter((e) => e.was).length, came = gap.filter((e) => e.now).length; for (const e of gap) { e.gap = [went, came]; e.g = g; } out.push(...gap); gap = []; g++; };
  while (i < n || j < m) {
    const how = step[i][j];
    if (how === 1) { close(); i++; j++; }
    else if (how === 2) { gap.push({ was: a[i], now: b[j], i, j }); i++; j++; }
    else if (how === 3) { gap.push({ was: a[i], now: "", i }); i++; }
    else { gap.push({ was: "", now: b[j], j, after: j > 0 ? b[j - 1] : "" }); j++; }
  }
  close();
  for (const e of out) if (unsure(e)) e.unsure = true;
  return out;
}

const count = (list, t) => list.reduce((k, x) => k + (x === t), 0);

// Which changes of a gap are where they seem: in a gap with as many paragraphs gone as come each is the one in its place,
// unless it is much more like another one that came (the words moved round, and were changed too). In a gap with more
// of one than the other, a pairing is a guess unless each pair is clearly more alike than any other way round; else the
// whole gap is apart ("guess"): one paragraph changed and another put in, and which is which can't be told.
const CLEAR = 0.15;
function judge(changes) {
  const gaps = new Map();
  for (const c of changes) { if (!gaps.has(c.g)) gaps.set(c.g, []); gaps.get(c.g).push(c); }
  for (const list of gaps.values()) {
    const went = list.filter((c) => c.was).map((c) => c.was), came = list.filter((c) => c.now).map((c) => c.now);
    const pairs = list.filter((c) => c.was && c.now);
    if (!pairs.length) continue;
    if (went.length === came.length) {
      for (const c of pairs) { const here = alike(c.was, c.now); if (came.some((t) => t !== c.now && alike(c.was, t) > here + CLEAR)) c.apart = "moved"; }
      continue;
    }
    const clear = pairs.every((c) => {
      const here = alike(c.was, c.now);
      return here >= 0.7 && came.every((t) => t === c.now || alike(c.was, t) + CLEAR <= here) && went.every((t) => t === c.was || alike(t, c.now) + CLEAR <= here);
    });
    if (!clear) for (const c of list) if (c.was) c.apart = "guess";
  }
  return changes;
}

// What changed on one slide: was {paras, keys?, dom?} as it went out, rs {paras, keys} as it came back.
// -> [{was, now, n, k} | {..., apart}]: n, how many paragraphs of the slide said was when it went out, and k, which one of
// those on the slide it is (in the slide's own order, dom): only then can the page put the new words in the right one.
// apart: where it belongs isn't certain, so it is shown apart, to be done by hand, and never taken by Take it:
//   "many"   the words stand more than once and which one is meant can't be told
//   "moved"  the words went to another place in the file (taking it would change the wrong paragraph)
//   "guess"  one paragraph changed and another put in or taken out next to it: which is which can't be told
//   "added"  words put in: they have no place here
// A table's rows as they are in a file: shape -> row -> [the words of each cell, by column].
function tableRows(P, keys) {
  const t = new Map();
  keys.forEach((k, x) => {
    const m = /^(\d+):(\d+)\.(\d+):\d+$/.exec(k);
    if (!m) return;
    if (!t.has(m[1])) t.set(m[1], new Map());
    const rows = t.get(m[1]), r = +m[2], c = +m[3];
    if (!rows.has(r)) rows.set(r, []);
    const row = rows.get(r);
    while (row.length <= c) row.push("");
    row[c] = row[c] ? `${row[c]} ${P[x]}`.trim() : P[x];
  });
  return t;
}
// Two rows alike: the same, or at least half their cells with words the same.
export function rowsAlike(a, b) {
  if (!a || !b) return a === b;
  const n = Math.max(a.length, b.length), full = [...Array(n).keys()].filter((i) => a[i] || b[i]);
  return full.length ? full.filter((i) => (a[i] || "") === (b[i] || "")).length * 2 >= full.length : true;
}
// What changed in the tables of a slide, PowerPoint keys "shape:row.col:n": the rows paired by what is in them (equal
// rows in order, then between them rows alike), cells compared only within a pair. A row that pairs with none is a row
// put in or taken out, said as one and never taken; two pairings as good: those rows' changes wait apart.
function tableChanges(A, B, ka, kb) {
  const ta = tableRows(A, ka), tb = tableRows(B, kb), out = [];
  const at = (keys, shape, r) => keys.map((k, x) => [k, x]).filter(([k]) => k.startsWith(`${shape}:${r}.`));
  for (const [shape, ra] of ta) {
    const rb = tb.get(shape) || new Map(), xa = [...ra.keys()].sort((p, q) => p - q), xb = [...rb.keys()].sort((p, q) => p - q);
    const same = (i, j) => JSON.stringify(ra.get(xa[i])) === JSON.stringify(rb.get(xb[j]));
    // equal rows, in order (longest run in common)
    const L = Array.from({ length: xa.length + 1 }, () => new Array(xb.length + 1).fill(0));
    for (let i = xa.length - 1; i >= 0; i--) for (let j = xb.length - 1; j >= 0; j--) L[i][j] = same(i, j) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const pairs = [], unsure = new Set();
    let i = 0, j = 0, gi = 0, gj = 0;
    const gap = (i0, i1, j0, j1) => {
      // between two equal rows: each row there with the one alike to it, in order; more than one as good: not sure
      // (as many on both sides: by place, as she typed over them, when they keep a cell in common)
      const common = (a, b) => a.some((t, c) => t && t === b[c]);
      if (i1 - i0 === j1 - j0) { for (let d = 0; d < i1 - i0; d++) if (common(ra.get(xa[i0 + d]), rb.get(xb[j0 + d]))) pairs.push([i0 + d, j0 + d]); return; }
      let jj = j0;
      for (let ii = i0; ii < i1; ii++) {
        const fits = [];
        for (let y = jj; y < j1; y++) if (rowsAlike(ra.get(xa[ii]), rb.get(xb[y]))) fits.push(y);
        if (!fits.length) continue;
        if (fits.length > 1 || [...Array(i1 - i0).keys()].some((d) => i0 + d !== ii && rowsAlike(ra.get(xa[i0 + d]), rb.get(xb[fits[0]])))) unsure.add(ii);
        pairs.push([ii, fits[0]]);
        jj = fits[0] + 1;
      }
    };
    while (i < xa.length && j < xb.length) {
      if (same(i, j) && L[i][j] === L[i + 1][j + 1] + 1) { gap(gi, i, gj, j); pairs.push([i, j]); i++; j++; gi = i; gj = j; }
      else if (L[i + 1][j] >= L[i][j + 1]) i++;
      else j++;
    }
    gap(gi, xa.length, gj, xb.length);
    const paired = new Set(pairs.map((p) => p[0])), pairedB = new Set(pairs.map((p) => p[1]));
    for (const [pi, pj] of pairs) {
      const ra0 = xa[pi], rb0 = xb[pj], cols = Math.max(ra.get(ra0).length, rb.get(rb0).length);
      for (let c = 0; c < cols; c++) {
        const xs = at(ka, shape, ra0).filter(([k]) => k.startsWith(`${shape}:${ra0}.${c}:`)).map(([, x]) => x);
        const ys = at(kb, shape, rb0).filter(([k]) => k.startsWith(`${shape}:${rb0}.${c}:`)).map(([, y]) => y);
        for (const e of judge(parasChanged(xs.map((x) => A[x]), ys.map((y) => B[y])))) {
          const d = { was: e.was, now: e.now, gap: e.gap, ...(e.apart ? { apart: e.apart } : {}), ...(e.unsure ? { unsure: true } : {}) };
          if (e.i != null) d.i = xs[e.i];
          if (e.j != null) d.j = ys[e.j];
          if (unsure.has(pi) && d.was) d.apart = "many";
          out.push(d);
        }
      }
    }
    // rows taken out, rows put in: one line each, by hand
    for (let ii = 0; ii < xa.length; ii++) if (!paired.has(ii)) { const w = ra.get(xa[ii]).filter(Boolean).join(", "); if (w) out.push({ was: w, now: "", row: true, i: at(ka, shape, xa[ii])[0]?.[1], gap: [1, 0], apart: "row" }); }
    for (let jj = 0; jj < xb.length; jj++) if (!pairedB.has(jj)) { const w = rb.get(xb[jj]).filter(Boolean).join(", "); if (w) out.push({ was: "", now: w, row: true, j: at(kb, shape, xb[jj])[0]?.[1], gap: [0, 1], apart: "row" }); }
  }
  // a table only in her file: its rows, each put in
  for (const [shape, rb] of tb) if (!ta.has(shape)) for (const r of [...rb.keys()].sort((p, q) => p - q)) { const w = rb.get(r).filter(Boolean).join(", "); if (w) out.push({ was: "", now: w, row: true, j: at(kb, shape, r)[0]?.[1], gap: [0, 1], apart: "row" }); }
  return out;
}

export function slideChanges(was, rs) {
  const A = was.paras || [], B = rs.paras || [];
  const keyed = Array.isArray(was.keys) && was.keys.length === A.length && Array.isArray(rs.keys) && rs.keys.length === B.length && (() => {
    const shapes = (keys) => keys.map((k) => k.replace(/:[^:]*$/, ""));
    const sa = new Set(shapes(was.keys)), sb = shapes(rs.keys);
    const shared = [...sa].filter((x) => sb.includes(x)).length;
    // her copy kept the shapes' ids (PowerPoint does), and two of its boxes don't share one
    return sa.size > 0 && shared * 2 >= sa.size && new Set(rs.keys).size === rs.keys.length;
  })();
  let ch = [];
  if (keyed) {
    // box by box (a table cell is a box): the words of a box are compared with the same box's, wherever it went
    const box = (k) => k.replace(/:\d+$/, "");
    const group = (paras, keys) => { const g = new Map(); paras.forEach((t, x) => { const b = box(keys[x]); if (!g.has(b)) g.set(b, []); g.get(b).push(x); }); return g; };
    const ga = group(A, was.keys), gb = group(B, rs.keys);
    // a table's cells: its rows paired by what is in them first, cells compared only within a pair (lib: tableChanges)
    const isCell = (b) => /^\d+:\d+\.\d+$/.test(b);
    ch.push(...tableChanges(A, B, was.keys, rs.keys));
    for (const b of [...ga.keys()]) if (isCell(b)) ga.delete(b);
    for (const b of [...gb.keys()]) if (isCell(b)) gb.delete(b);
    for (const [b, xs] of ga) {
      const ys = gb.get(b) || [];
      const es = judge(parasChanged(xs.map((x) => A[x]), ys.map((y) => B[y])));
      for (const e of es) {
        const c = { was: e.was, now: e.now, gap: e.gap, ...(e.apart ? { apart: e.apart } : {}), ...(e.unsure ? { unsure: true } : {}) };
        if (e.i != null) c.i = xs[e.i];
        if (e.j != null) c.j = ys[e.j];
        // two equal paragraphs in one box, and fewer or more of them now: which one isn't sure
        if (e.was && count(xs.map((x) => A[x]), e.was) > 1 && e.gap[0] !== e.gap[1]) c.apart = "many";
        ch.push(c);
      }
    }
    for (const [b, ys] of gb) if (!ga.has(b) && !was.keys.some((k) => k.startsWith(b + ":"))) ys.forEach((y) => ch.push({ was: "", now: B[y], j: y, after: y > 0 ? B[y - 1] : "" }));
    ch.sort((p, q) => (p.i ?? Infinity) - (q.i ?? Infinity) || (p.j ?? Infinity) - (q.j ?? Infinity));
  } else {
    ch = judge(parasChanged(A, B));
    // the same words in the paragraph next to it: one of them changed, or one taken out and another put in, can't be told
    for (const c of ch) if (!c.apart && c.was && count(A, c.was) > 1 && (c.gap[0] !== c.gap[1] || A[c.i - 1] === c.was || A[c.i + 1] === c.was)) c.apart = "many";
    // with no box to go by, words not like the ones before may as well be a box taken out and another put in
    for (const c of ch) if (!c.apart && c.was && c.now && alike(c.was, c.now) < 0.5) c.apart = "guess";
    // and one is sure only where nothing was put in or taken out, or between words that stand once, on both sides
    const once = (t) => count(A, t) === 1 && count(B, t) === 1;
    const held = (x, y) => (x < 0 && y < 0) || (x >= A.length && y >= B.length) || (x >= 0 && y >= 0 && x < A.length && y < B.length && A[x] === B[y] && once(A[x]));
    for (const c of ch) {
      if (c.apart || !c.was) continue;
      if (c.now) { if (!(A.length === B.length && c.i === c.j) && !(held(c.i - 1, c.j - 1) && held(c.i + 1, c.j + 1))) c.apart = "guess"; continue; }
      const l = c.i - 1, r = c.i + 1, y = l >= 0 ? B.indexOf(A[l]) : -1;
      if (!((l < 0 || once(A[l])) && (r >= A.length || once(A[r])) && (l < 0 ? r >= A.length ? !B.length : B[0] === A[r] : r >= A.length ? y === B.length - 1 : B[y + 1] === A[r]))) c.apart = "guess";
    }
  }
  for (const c of ch) if (c.unsure && !c.apart && c.was) c.apart = count(A, c.was) > 1 ? "many" : "guess";
  // a line taken out where another is put in (in the same box): maybe that one, changed and moved
  const boxOf = (c) => (keyed && c.i != null ? was.keys[c.i].replace(/:\d+$/, "") : keyed && c.j != null ? rs.keys[c.j].replace(/:\d+$/, "") : "");
  for (const c of ch) if (!c.apart && c.was && !c.now && ch.some((d) => !d.was && boxOf(d) === boxOf(c))) c.apart = "guess";
  // words that are still there as often as before, or there more often than before: they moved, they weren't changed
  for (const c of ch) {
    if (c.apart === "many" || c.row || !c.was) continue;
    if (count(B, c.was) >= count(A, c.was) || (c.now && count(A, c.now) >= count(B, c.now))) c.apart = "moved";
    // the same words taken out in one place and put in (or changed to) in another
    else if (ch.some((d) => d !== c && (d.now === c.was || (c.now && d.was === c.now)))) c.apart = "moved";
  }
  // a table's row of which some words only moved: it was read as another row, so nothing of it is taken by itself
  const rowOf = (c) => (keyed && !c.row && c.i != null ? /^\d+:\d+(?=\.\d+:)/.exec(was.keys[c.i])?.[0] : null), moved = new Set(ch.filter((c) => c.apart === "moved").map(rowOf).filter(Boolean));
  for (const c of ch) if (!c.apart && moved.has(rowOf(c))) c.apart = "guess";
  const dom = Array.isArray(was.dom) && was.dom.length === A.length ? was.dom : null;
  // the lines before and after each one on the slide as it went out (in the slide's order when the file kept it): what
  // tells it from another with the same words, and what the page checks before it puts the new words in
  const order = A.map((_, x) => x).sort((p, q) => (dom ? dom[p] - dom[q] : 0) || p - q), at = new Map(order.map((x, k) => [x, k]));
  const ctx = (x) => { const k = at.get(x); return [k > 0 ? A[order[k - 1]] : null, k < order.length - 1 ? A[order[k + 1]] : null]; };
  return ch.map(({ gap, g, j, unsure, ...c }) => {
    if (!c.was) return { was: "", now: c.now, ...(c.after != null ? { after: c.after } : {}), ...(j != null && B[j + 1] != null ? { before: B[j + 1] } : {}), apart: "added" };
    const same = A.map((t, x) => (t === c.was ? x : -1)).filter((x) => x >= 0), n = same.length;
    const out = { was: c.was, now: c.now, n, ctx: ctx(c.i), ...(dom ? {} : { ctxFile: true }), ...(c.now && count(A, c.now) ? { had: true } : {}) };
    // another line with the same words had a line beside it the same as this one's: moved round, they can swap
    // places (two cards alike), so its lines round it don't tell which it is
    if (n > 1 && same.some((x) => x !== c.i && (ctx(x)[0] === out.ctx[0] || ctx(x)[1] === out.ctx[1]))) out.twin = true;
    // a table cell: its row (the words of its cells, by column) and its column, which tell it from an equal cell after he
    // sorted the rows
    const cell = /^(\d+):(\d+)\.(\d+):\d+$/.exec(was.keys?.[c.i] || "");
    if (!cell && was.keys?.[c.i]) out.box = true;
    if (cell) {
      // the rows above and below it as it went out, and how many rows on the slide read the same then (in another of its
      // tables too: the last one left can be that one's): what tells it from his row
      const all = tableRows(A, was.keys), rows = all.get(cell[1]) || new Map(), rk = [...rows.keys()].sort((p, q) => p - q), r = rk.indexOf(+cell[2]);
      const words = (k) => (k == null ? null : rows.get(k).map((t, col) => [col, t]).filter(([, t]) => t));
      const me = rows.get(+cell[2]), same = [...all.values()].flatMap((t) => [...t.values()]).filter((x) => JSON.stringify(x) === JSON.stringify(me)).length;
      out.cell = { col: +cell[3], row: words(+cell[2]), up: words(rk[r - 1]), down: words(rk[r + 1]), same, rows: rk.map((k) => rows.get(k)) };
    }
    if (n > 1) {
      // its place among the equal ones, in the slide's own order: known only from a file that went out with it
      if (!dom || same.some((x) => !Number.isFinite(dom[x]))) return { ...out, apart: c.apart || "many" };
      out.k = same.slice().sort((p, q) => dom[p] - dom[q] || p - q).indexOf(c.i);
    } else out.k = 0;
    return c.apart ? { ...out, apart: c.apart } : out;
  });
}

// limits: what a file come back may unpack to (lib/zip.mjs), less on the hosted site.
export function openDeckBack({ store, comments = null, limits = {} }) {
  const file = (id) => path.join(store.rootOf(id), BACK_FILE);
  const read = (id) => { try { const j = JSON.parse(fs.readFileSync(file(id), "utf8")); return { sent: Array.isArray(j.sent) ? j.sent : [], waiting: Array.isArray(j.waiting) ? j.waiting : [] }; } catch { return { sent: [], waiting: [] }; } };
  const write = (id, j) => { fs.mkdirSync(path.dirname(file(id)), { recursive: true }); writeAtomic(file(id), JSON.stringify({ v: 1, sent: j.sent.slice(-KEEP_SENT), waiting: j.waiting.slice(-KEEP_WAITING) }) + "\n"); };

  // After an export: what the file says, slide by slide, kept with its stamp: each paragraph's words, its place in the
  // file (keys) and on the slide (dom: places, from lib/pptx.mjs, the slide's order of the words in each shape).
  function sent(id, body, stamp, places = null) {
    const r = readBack(body), j = read(id);
    const slide = (s, i) => {
      const pl = places?.[i], dom = pl ? s.keys.map((k) => pl[k.split(":")[0]]) : null;
      return { id: s.name, paras: s.paras, keys: s.keys, notes: s.notes, ...(dom && dom.every(Number.isFinite) ? { dom } : {}) };
    };
    j.sent = j.sent.filter((s) => s.stamp !== stamp).concat({ stamp, at: new Date().toISOString(), slides: r.slides.map(slide) });
    write(id, j);
  }

  function sourceOf(buf) {
    let s = null;
    try { s = readBack(buf, limits, "source").source; } catch { return null; }
    const id = s?.split(" ")[0];
    try { const a = id && store.get(id); return a && a.type === "slides" && !a.readOnly ? id : null; } catch { return null; }
  }

  // name: the file's name, said with what waits.
  // (async: a big deck's comparing steps aside every 40 ms for others; what waits is read and written in one go after)
  async function back(id, buf, { name = "" } = {}) {
    const r = readBack(buf, limits), stamp = r.source?.split(" ")[1] || "", j = read(id);
    const out = j.sent.find((s) => s.stamp === stamp);
    const { deck } = store.readDeck(id), slides = deck.slides;
    const where = (sid) => slides.findIndex((s) => s.id === sid);
    const by = r.by || "Someone", notes = [], list = [];
    // a name every copy of Office has ("Microsoft Office User"), or none, isn't one person: two such files are two people's
    const named = !!r.by && !GENERIC_BY.test(r.by.trim());
    const first = (p) => `"${(p[0] || "").slice(0, 60)}"`;
    let edits = 0, dirty = false;
    if (!out) notes.push("The words it went out with aren't kept here any more, so what changed in its words can't be told: only its comments came in.");
    // which slide that went out each of the file's slides is: by its name (PowerPoint keeps it, also when the slides are
    // sorted there); one without a name by its words, when they tell it from every other slide
    const of = r.slides.map((rs) => (out && rs.name && out.slides.find((s) => s.id && s.id === rs.name)) || null);
    if (out) {
      const free = out.slides.filter((s) => !of.includes(s));
      r.slides.forEach((rs, i) => {
        if (of[i] || rs.name) return;
        const score = (s) => { const left = [...s.paras]; let k = 0; for (const t of rs.paras) { const x = left.indexOf(t); if (x >= 0) { left.splice(x, 1); k++; } } return k / Math.max(1, s.paras.length, rs.paras.length); };
        const ranked = free.map((s) => [score(s), s]).sort((p, q) => q[0] - p[0] || (q[1] === out.slides[i]) - (p[1] === out.slides[i]));
        const [best, next] = ranked;
        if (best && best[0] >= 0.5 && (!next || next[0] < best[0] || best[1] === out.slides[i])) { of[i] = best[1]; free.splice(free.indexOf(best[1]), 1); }
      });
      r.slides.forEach((rs, i) => { if (!of[i]) notes.push(`The file has a slide more (its slide ${i + 1}: ${first(rs.paras)}): add it by hand if it should be here.`); });
    }
    // a slide copied there stands twice under one name: neither copy is taken for it, what changed waits apart
    const copies = new Map();
    of.forEach((w, i) => { if (w) copies.set(w, [...(copies.get(w) || []), i]); });
    let t0 = Date.now();
    const per = new Map();
    for (const [w, idx] of copies) {
      per.set(w, idx.map((i) => slideChanges(w, r.slides[i])));
      if (Date.now() - t0 > 40) { await new Promise((ok) => setImmediate(ok)); t0 = Date.now(); }
    }
    Object.assign(j, read(id));
    for (const [w, idx] of copies) {
      const n = where(w.id);
      let ch = per.get(w)[0];
      if (idx.length > 1) {
        const seen = new Set();
        ch = per.get(w).flat().map((c) => ({ ...c, apart: c.apart || "copy" })).filter((c) => { const k = `${c.was}\n${c.now}`; return !seen.has(k) && seen.add(k); });
        notes.push(`${n >= 0 ? `Slide ${n + 1}` : `The slide ${first(w.paras)}`} stands ${idx.length} times in the file (its slides ${idx.map((i) => i + 1).join(", ")}): a copy isn't brought in${ch.length ? ", and what was changed in them waits apart on the slide, to do by hand" : ""}.`);
      }
      // its speaker notes changed there (and not to what they say here now): one more change, taken or left as words are
      if (idx.length === 1 && n >= 0 && typeof w.notes === "string") {
        const now = r.slides[idx[0]].notes ?? "";
        if (now !== w.notes && notesParas(slides[n].notes) !== notesParas(now)) ch = [...ch, { notes: true, was: w.notes, now }];
      }
      if (n < 0) { if (ch.length) notes.push(`Words changed on a slide that isn't in the deck any more (${first(w.paras)}).`); continue; }
      // a newer file of theirs from the same export takes the place of what theirs left waiting (also when it has no
      // change left on the slide); the same file again leaves what waits as it is, its key too
      const same = (x) => named && x.slide === w.id && x.by === by && (x.stamp ? x.stamp === stamp : x.file === name);
      const again = (x) => x.slide === w.id && x.by === by && x.file === name && (x.stamp || "") === stamp;
      if (!ch.length) { const k = j.waiting.length; j.waiting = j.waiting.filter((x) => !same(x)); if (j.waiting.length !== k) dirty = true; continue; }
      if (!j.waiting.some((x) => (same(x) || again(x)) && JSON.stringify(x.edits) === JSON.stringify(ch))) {
        j.waiting = j.waiting.filter((x) => !same(x));
        j.waiting.push({ key: crypto.randomBytes(6).toString("hex"), slide: w.id, by, file: name, stamp, at: new Date().toISOString(), edits: ch });
        dirty = true;
      }
      edits += ch.length;
      list.push({ slide: n + 1, edits: ch });
    }
    if (out) for (const s of out.slides) if (s.id && !copies.has(s) && where(s.id) >= 0) notes.push(`Slide ${where(s.id) + 1} isn't in the file: it was taken out there, and stays here.`);
    // (slides put in another order there: said, the order here is the person's own)
    if (out && ![...copies.values()].some((idx) => idx.length > 1)) {
      const came = [...new Set(of.filter(Boolean))], went = out.slides.filter((x) => came.includes(x)), now = came.map((w) => where(w.id)).filter((n) => n >= 0);
      if (came.some((w, i) => w !== went[i]) && now.some((n, i) => i && n < now[i - 1])) notes.push(`The slides stand in another order in the file${now.length <= 12 ? ` (${now.map((n) => n + 1).join(", ")})` : ""}: that isn't brought in, the order here stays.`);
    }
    if (dirty) write(id, j);
    // its comments, on their slides, unless one says the same there already
    let made = 0;
    if (comments) {
      const had = new Set((comments.list(id).threads || []).flatMap((t) => t.messages.map((m) => `${t.page}\n${clean(m.text)}`)));
      r.slides.forEach((rs, i) => {
        const sid = of[i] && where(of[i].id) >= 0 ? of[i].id : rs.name && where(rs.name) >= 0 ? rs.name : out?.slides[i]?.id && where(out.slides[i].id) >= 0 ? out.slides[i].id : slides[i]?.id;
        const s = slides.find((x) => x.id === sid);
        if (!s) return;
        for (const c of rs.comments) {
          const text = `${c.by || by} (in PowerPoint): ${c.text}`.slice(0, 4000);
          if (had.has(`${s.id}\n${clean(text)}`) || had.has(`${s.id}\n${clean(c.text)}`)) continue;
          // PowerPoint's own spot is in its points; on the slide it's in the slide's pixels, kept on it
          const x = Number.isFinite(c.x) ? Math.min(Math.max(40, c.x), 1880) : 960, y = Number.isFinite(c.y) ? Math.min(Math.max(40, c.y), 1040) : 540;
          comments.create(id, { text, anchor: { x, y, board: s.file }, page: s.id });
          had.add(`${s.id}\n${clean(text)}`);
          made++;
        }
      });
    }
    return { id, back: true, slides: list.length, edits, comments: made, by: r.by ? [r.by] : [], notes, list, made: [], skipped: [] };
  }

  // What still waits: one whose words are on its slide already (taken in another way, by an agent or by hand) goes, and
  // so does one whose slide is gone.
  function waiting(id) {
    const j = read(id);
    if (!j.waiting.length) return [];
    let deck = null;
    try { deck = store.readDeck(id).deck; } catch { return j.waiting; }
    // in already, each change in its own place on the slide (the page's own test: viewer/deck-take.js), not her words
    // found anywhere on it: a line "Berlin" isn't the title "Berlin office", and two words she swapped are both still there
    const html = (file) => { try { return fs.readFileSync(store.readFile(id, `project/${file}`).file, "utf8"); } catch { return null; } };
    const left = j.waiting.filter((w) => {
      const s = deck.slides.find((x) => x.id === w.slide), t = s && html(s.file);
      if (t == null) return false;
      // (speaker notes are in when the slide's notes say what came)
      const words = w.edits.filter((e) => !e.notes), notes = w.edits.filter((e) => e.notes && notesParas(s.notes) !== notesParas(e.now));
      return edited(t, words).done.length < words.length || notes.length > 0;
    });
    if (left.length !== j.waiting.length) { j.waiting = left; write(id, j); }
    return left;
  }
  // left: what of it the page couldn't put in (not sure where, or changed here since): that stays, shown apart.
  function done(id, key, left = null) {
    const j = read(id), w = j.waiting.find((x) => x.key === key);
    if (!w) return { waiting: j.waiting };
    const used = new Set(), kept = [];
    for (const e of (Array.isArray(left) ? left : []).slice(0, KEEP_WAITING)) {
      const x = e && w.edits.findIndex((o, i) => !used.has(i) && o.was === e.was && o.now === e.now);
      if (x == null || x < 0) continue;
      used.add(x);
      kept.push({ ...w.edits[x], apart: APART.has(e.apart) ? e.apart : w.edits[x].apart || "many", ...(Number.isInteger(e.here) && e.here > 0 ? { here: Math.min(e.here, 999) } : {}) });
    }
    if (kept.length) w.edits = kept;
    else j.waiting = j.waiting.filter((x) => x !== w);
    write(id, j);
    return { waiting: j.waiting };
  }
  return { sent, sourceOf, back, waiting, done };
}
