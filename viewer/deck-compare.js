// OpenRender decks: two versions of a deck side by side, for the version history's marks (slides.js, in a version):
// which slides are new, gone, moved or changed (by each slide's id, and its file's hash, so 120 slides take no reading of
// files), and on a changed slide which words and which boxes (its two files, read only for the slide shown).
//
//   compareDecks(older, newer) -> { slides: Map id -> {kind: "new"|"changed"|"moved"|"same", notes, older?, newer?},
//                                   gone: [id], said }       older, newer: {deck, hashes} as GET .../deck gives them
//   deckMarks(cmp, older, newer, side) -> { files: Map file -> kind, gaps: Map index -> {kind, n} }   for one side's strip:
//                                   kind "new" | "gone" | "changed" | "moved"; gaps: slides only the other side has, before
//                                   this side's slide at index (or at the end)
//   compareSlides(oldHtml, newHtml) -> [{kind: "words"|"new"|"gone"|"moved"|"look", name, was?, now?, pathOld?, pathNew?}]
//   slideWords(list) -> "Title “Q3” is now “Q4”; a picture put in" for a line under the slide

import { parse, bodyOf, kids, textOf, attrOf, styleOf, pathOf, roleOf, layerName } from "./board-source.js";

const slideKey = (s) => s.id || s.file;

// Longest run of increasing old places among the slides both have, in the newer order: those kept their order.
function inOrder(places) {
  const tails = [], prev = new Array(places.length).fill(-1);
  places.forEach((p, i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (places[tails[m]] < p) lo = m + 1; else hi = m; }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  });
  const keep = new Set();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) keep.add(i);
  return keep;
}

const many = (n, one, more) => (n === 1 ? `a ${one}` : `${n} ${more}`);

export function compareDecks(older, newer) {
  const os = older?.deck?.slides || [], ns = newer?.deck?.slides || [];
  const at = new Map(os.map((s, i) => [slideKey(s), i]));
  const both = ns.map((s, j) => [j, at.get(slideKey(s))]).filter(([, i]) => i != null);
  const keep = inOrder(both.map(([, i]) => i));
  const moved = new Set(both.filter((_, k) => !keep.has(k)).map(([j]) => slideKey(ns[j])));
  const slides = new Map();
  let n = { new: 0, changed: 0, moved: 0, notes: 0 };
  ns.forEach((s, j) => {
    const i = at.get(slideKey(s));
    if (i == null) { slides.set(slideKey(s), { kind: "new", newer: s }); n.new++; return; }
    const o = os[i];
    const changed = (older.hashes?.[o.file] ?? null) !== (newer.hashes?.[s.file] ?? null);
    const notes = String(o.notes || "") !== String(s.notes || "");
    const kind = changed ? "changed" : moved.has(slideKey(s)) ? "moved" : "same";
    slides.set(slideKey(s), { kind, notes, older: o, newer: s, moved: moved.has(slideKey(s)) });
    if (changed) n.changed++;
    if (moved.has(slideKey(s))) n.moved++;
    if (notes) n.notes++;
  });
  const keys = new Set(ns.map(slideKey));
  const gone = os.filter((s) => !keys.has(slideKey(s))).map(slideKey);
  const parts = [];
  if (n.new) parts.push(`${many(n.new, "slide", "slides")} new`);
  if (gone.length) parts.push(`${many(gone.length, "slide", "slides")} gone`);
  if (n.moved) parts.push(`${many(n.moved, "slide", "slides")} moved`);
  if (n.changed) parts.push(`${many(n.changed, "slide", "slides")} changed`);
  if (n.notes) parts.push(`notes changed on ${many(n.notes, "slide", "slides")}`);
  return { slides, gone, said: parts.length ? parts.join(", ") : "no slide changed" };
}

export function deckMarks(cmp, older, newer, side) {
  const files = new Map(), gaps = new Map();
  const mine = (side === "newer" ? newer : older)?.deck?.slides || [], theirs = (side === "newer" ? older : newer)?.deck?.slides || [];
  const here = new Map(mine.map((s, i) => [slideKey(s), i]));
  for (const s of mine) {
    const c = cmp.slides.get(slideKey(s));
    if (side === "newer") { if (c && c.kind !== "same") files.set(s.file, c.kind); else if (c?.notes) files.set(s.file, "changed"); }
    else if (cmp.gone.includes(slideKey(s))) files.set(s.file, "gone");
    else { const x = c; if (x && (x.kind !== "same" || x.notes)) files.set(s.file, x.kind === "same" ? "changed" : x.kind); }
  }
  // the other side's own slides: before the next slide both have, on this side
  const otherOnly = theirs.map((s, k) => [s, k]).filter(([s]) => !here.has(slideKey(s)));
  for (const [, k] of otherOnly) {
    let next = null;
    for (let m = k + 1; m < theirs.length && next == null; m++) if (here.has(slideKey(theirs[m]))) next = here.get(slideKey(theirs[m]));
    const where = next ?? mine.length;
    const g = gaps.get(where) || gaps.set(where, { kind: side === "newer" ? "gone" : "new", n: 0 }).get(where);
    g.n++;
  }
  return { files, gaps };
}

// ---------- one slide's boxes

const has = (n, name) => (n.attrs || []).some((x) => x.name === name);
function nameOf(n) {
  const role = has(n, "data-oa-image") || n.tag === "img" || n.tag === "picture" ? "Picture" : has(n, "data-oa-chart") ? "Chart"
    : has(n, "data-oa-shape") ? "Shape" : n.tag === "table" ? "Table" : /^h[1-6]$/.test(n.tag) ? "Heading"
    : n.tag === "ul" || n.tag === "ol" ? "List" : n.tag === "p" || n.tag === "blockquote" ? "Text" : roleOf(n) || "Box";
  return layerName(role === "Group" ? "Box" : role, textOf(n));
}
const PLACE = ["left", "top", "right", "bottom", "width", "height", "transform", "translate", "rotate"];
const decls = (n) => new Map((styleOf(n) || []).map(([k, v]) => [String(k).toLowerCase(), String(v).trim()]));
function placeOf(n) { const d = decls(n); return PLACE.map((k) => d.get(k) || "").join("|"); }
function lookOf(n) {
  const d = decls(n);
  for (const k of PLACE) d.delete(k);
  const attrs = (n.attrs || []).filter((x) => x.name !== "style").map((x) => [x.name, x.value]).sort();
  return JSON.stringify([[...d].sort(), attrs]);
}
const boxesOf = (html) => {
  const src = String(html || "");
  try { return kids(bodyOf(parse(src))).filter((n) => n.tag && !/^(script|style|link|meta|template)$/.test(n.tag)).map((n) => Object.assign(n, { src: src.slice(n.start, n.end) })); } catch { return []; }
};

export function compareSlides(oldHtml, newHtml) {
  const A = boxesOf(oldHtml), B = boxesOf(newHtml);
  const used = new Set(), pairs = [];
  const take = (test) => { for (const a of A) { if (pairs.some((p) => p[0] === a)) continue; const b = B.find((x) => !used.has(x) && test(a, x)); if (b) { used.add(b); pairs.push([a, b]); } } };
  const outer = (n) => n.src;
  take((a, b) => outer(a) === outer(b));                                                    // the same box
  take((a, b) => a.tag === b.tag && textOf(a).trim() && textOf(a) === textOf(b));          // the same words, moved or restyled
  take((a, b) => a.tag === b.tag && (attrOf(a, "class") || "") === (attrOf(b, "class") || "") && nameOf(a).split(" ")[0] === nameOf(b).split(" ")[0]);
  take((a, b) => a.tag === b.tag);                                                          // the same kind, in order
  const out = [];
  for (const [a, b] of pairs) {
    if (outer(a) === outer(b)) continue;
    const pathOld = pathOf(a), pathNew = pathOf(b);
    if (textOf(a) !== textOf(b)) out.push({ kind: "words", name: nameOf(a).split(" ")[0], was: textOf(a).replace(/\s+/g, " ").trim(), now: textOf(b).replace(/\s+/g, " ").trim(), pathOld, pathNew });
    if (placeOf(a) !== placeOf(b)) out.push({ kind: "moved", name: nameOf(b), pathOld, pathNew });
    if (lookOf(a) !== lookOf(b) && textOf(a) === textOf(b)) out.push({ kind: "look", name: nameOf(b), pathOld, pathNew });
  }
  for (const a of A) if (!pairs.some((p) => p[0] === a)) out.push({ kind: "gone", name: nameOf(a), pathOld: pathOf(a) });
  for (const b of B) if (!used.has(b)) out.push({ kind: "new", name: nameOf(b), pathNew: pathOf(b) });
  return out;
}

const cut = (t, n = 60) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
export function slideWords(list) {
  if (!list.length) return "Only how it looks changed";
  return list.map((x) => x.kind === "words" ? (x.was && x.now ? `${x.name} “${cut(x.was)}” is now “${cut(x.now)}”` : x.now ? `${x.name} “${cut(x.now)}” written` : `${x.name} “${cut(x.was)}” emptied`)
    : x.kind === "new" ? `${x.name} put in` : x.kind === "gone" ? `${x.name} taken out` : x.kind === "moved" ? `${x.name} moved or resized` : `${x.name} restyled`).join("; ");
}
