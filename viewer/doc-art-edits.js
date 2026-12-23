// OpenRender docs: comments on charts and diagrams, and suggestions that change one. No DOM. (doc-edits.js calls these.)

import { isArt, isPicture, artName, artWords, readArt, writeArt, ART_LANG } from "./doc-art.js";
import { readText } from "./doc-md.js";
import { alike, mergeArt } from "./doc-merge.js";

// ---------- where a block is

// What a comment on a block keeps to find it again: its id when it has one, its name and its first words.
// A picture: its file, and its description as its name.
export function anchorArt(blocks, bi) {
  const b = blocks[bi];
  if (isPicture(b)) return { quote: picName(b), before: "", after: "", hint: bi, blockText: String(b.src || "").slice(0, 200), art: { type: "image", src: String(b.src || "").slice(0, 500) }, under: under(blocks, bi) };
  const id = readArt(b).id;
  return { quote: artName(b), before: "", after: "", hint: bi, blockText: artWords(b).slice(0, 200), art: { type: b.type, ...(id ? { id } : {}) } };
}

// A table's row as a comment holds it: the row's words, cell by cell ("Collected · Counter · Done"). In a table a
// place's start and end are its row.
export const rowWords = (b, r) => (b?.rows?.[r] || []).map((c) => readText(c || []).replace(/\s+/g, " ").trim()).join(" · ");
export function anchorTable(blocks, bi, r) {
  const words = rowWords(blocks[bi], r).slice(0, 200);
  return { quote: words.trim() || `row ${r + 1}`, before: "", after: "", hint: bi, blockText: words, art: { type: "table", row: r }, under: under(blocks, bi) };
}

// A picture's name: its description, else "picture".
const picName = (b) => String(b.alt || "").trim().slice(0, 200) || "picture";

// The name of the heading a block is under.
const under = (blocks, bi) => { for (let i = bi - 1; i >= 0; i--) if (/^h[1-6]$/.test(blocks[i].type)) return readText(blocks[i].inl).trim().slice(0, 200); return ""; };

// The block an anchor means now, or null: the one with its id, else the one of its kind that is it by its name and its
// words; of two that are alike, the one under the same heading, then the nearest. Never one that only looks like it:
// words said about one chart must not land on another.
export function locateArt(blocks, an) {
  const { type, id } = an.art || {};
  let best = null;
  // A table's row: the row with the same words, else one much like them, of two the nearest to where it was.
  if (type === "table") {
    blocks.forEach((b, bi) => {
      if (b.type !== "table") return;
      (b.rows || []).forEach((_, r) => {
        const w = rowWords(b, r), like = w === an.blockText ? 1 : alike(w, an.blockText || "");
        if (like < 0.8) return;
        let score = 4 * like + (an.under != null && under(blocks, bi) === an.under ? 1 : 0);
        if (Number.isInteger(an.hint)) score += 1 / (1 + Math.abs(bi - an.hint));
        if (Number.isInteger(an.art.row)) score += 0.5 / (1 + Math.abs(r - an.art.row));
        if (!best || score > best.score) best = { bi, start: r, bi2: bi, end: r, art: true, row: r, score };
      });
    });
    return best;
  }
  // A picture: the one with its file, of two the nearest; else (put in again from another file) the one with its
  // description under the same heading.
  if (type === "image") {
    blocks.forEach((b, bi) => {
      if (!isPicture(b)) return;
      let score = b.src === an.art.src ? 10 : picName(b) === an.quote && an.under != null && under(blocks, bi) === an.under && an.quote !== "picture" ? 5 : 0;
      if (!score) return;
      if (Number.isInteger(an.hint)) score += 1 / (1 + Math.abs(bi - an.hint));
      if (!best || score > best.score) best = { bi, start: 0, bi2: bi, end: 0, art: true, score };
    });
    return best;
  }
  blocks.forEach((b, bi) => {
    if (!isArt(b) || b.type !== type) return;
    const a = readArt(b);
    if (id && a.id && a.id !== id) return;          // another one, however alike (a copy of it)
    let score = id && a.id === id ? 100 : 0;
    if (!score) {
      const words = artWords(b).slice(0, 200), like = words === an.blockText ? 1 : alike(words, an.blockText || "");
      // One without an id is the one that had it only when nothing in it changed (the id's line was taken out).
      if (id && like < 1) return;
      const named = artName(b) === an.quote && !!(a.title || a.caption);
      if (named ? like < 0.2 : like < 0.75) return;
      score = 2 * like + (named ? 2 : 0);
      if (an.under != null && under(blocks, bi) === an.under) score += 3;
      if (Number.isInteger(an.hint)) score += 1 / (1 + Math.abs(bi - an.hint));
    }
    if (!best || score > best.score) best = { bi, start: 0, bi2: bi, end: 0, art: true, score };
  });
  return best;
}

// ---------- a suggestion that changes one

const fence = (b) => { const l = ART_LANG[b.type]; let f = "```"; while (String(b.text).includes(f)) f += "`"; return `${f}${l}\n${b.text}\n${f}\n`; };

// Block o (at oi in blocks) becoming n: what both say, to put the change onto the block as it is when it is accepted.
// Null when they are two different blocks.
export function artSwap(o, n, blocks = [o], oi = 0) {
  if (!isArt(o) || !isArt(n) || o.type !== n.type) return null;
  const a = readArt(o).id, b = readArt(n).id;
  if (a && b && a !== b) return null;
  return { ...anchorArt(blocks, oi), under: under(blocks, oi), was: o.text || "", now: n.text || "", text: fence(n) };
}

// The block with the change in it: its id stays, and so does all the person changed in it meanwhile. Where both changed the
// same thing (one cell, one line, the title) the suggestion wins: the person just accepted it. Null when the two can't be
// put together.
export function acceptSwap(b, swap) {
  const id = readArt(b).id;
  const keep = (text) => { const a = readArt({ type: b.type, text }); return id && !a.id ? writeArt(b.type, { ...a, id }) : text; };
  const base = { ...b, text: swap.was }, theirs = { ...b, text: keep(swap.now) };
  if (b.text === swap.was) return { ...b, text: theirs.text, raw: null, dirty: true };
  const m = mergeArt(base, b, theirs, false, true);
  return m && { ...b, text: m.text, raw: null, dirty: true };
}

const KIND = { chart: "chart", diagram: "diagram" };
const said = (v) => (v === "" || v == null ? "nothing" : String(v));
// What changed, in a few words each: "Q2, 2026: 21 is now 24".
export function artChanges(type, was, now) {
  const a = readArt({ type, text: was }), b = readArt({ type, text: now }), out = [];
  if (type === "chart" && (a.kind || a.type) !== (b.kind || b.type)) out.push(`${a.kind || a.type} is now ${b.kind || b.type}`);
  for (const k of ["title", "line", "caption", "alt", "width"]) if ((a[k] || "") !== (b[k] || "")) out.push(a[k] ? (b[k] ? `${k} is now ${said(b[k])}` : `no ${k}`) : `${k}: ${b[k]}`);
  if (type === "chart") {
    const ra = a.rows, rb = b.rows;
    const head = (r) => JSON.stringify(r[0] || []);
    if (head(ra) === head(rb)) {
      const of = new Map(ra.slice(1).map((r) => [r[0], r]));
      for (const r of rb.slice(1)) {
        const o = of.get(r[0]);
        if (!o) { out.push(`added ${r.join(", ")}`); continue; }
        of.delete(r[0]);
        r.forEach((v, k) => { if (v !== o[k]) out.push(`${[r[0], ra[0][k]].filter(Boolean).join(", ")}: ${said(o[k])} is now ${said(v)}`); });
      }
      for (const k of of.keys()) out.push(`removed ${k}`);
    } else if (JSON.stringify(ra) !== JSON.stringify(rb)) out.push("new numbers");
  } else if (a.code !== b.code) {
    const lines = (s) => s.split("\n").map((l) => l.trim()).filter(Boolean), la = lines(a.code), lb = lines(b.code);
    for (const l of lb) if (!la.includes(l)) out.push(`added ${l}`);
    for (const l of la) if (!lb.includes(l)) out.push(`removed ${l}`);
  }
  return out;
}
const few = (list, n = 6) => (list.length > n ? [...list.slice(0, n - 1), `and ${list.length - n + 1} more`] : list);
const name = (s) => artName({ type: s.art.type, text: s.was });

// For the card, and for the agent.
export const swapParts = (s) => [[`Change the ${KIND[s.art.type]} ${name(s)}`, few(artChanges(s.art.type, s.was, s.now)).join("\n")]];
export const swapText = (s) => `change the ${KIND[s.art.type]} “${name(s)}”: ${few(artChanges(s.art.type, s.was, s.now), 12).join("; ") || "its text"}`;
