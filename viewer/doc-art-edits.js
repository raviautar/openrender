// OpenRender docs: comments on charts and diagrams, and suggestions that change one. No DOM. (doc-edits.js calls these.)

import { isArt, artName, artWords, readArt, writeArt, ART_LANG } from "./doc-art.js";
import { alike, mergeBlock } from "./doc-merge.js";

// ---------- where a block is

// What a comment on a block keeps to find it again: its id when it has one, its name and its first words.
export function anchorArt(blocks, bi) {
  const b = blocks[bi], id = readArt(b).id;
  return { quote: artName(b), before: "", after: "", hint: bi, blockText: artWords(b).slice(0, 200), art: { type: b.type, ...(id ? { id } : {}) } };
}

// The block an anchor means now, or null: the one with its id, else the one of its kind that reads most like it.
export function locateArt(blocks, an) {
  const { type, id } = an.art || {};
  let best = null;
  blocks.forEach((b, bi) => {
    if (!isArt(b) || b.type !== type) return;
    const a = readArt(b);
    if (id && a.id && a.id !== id) return;          // another one, however alike (a copy of it)
    let score = id && a.id === id ? 100 : 0;
    const like = alike(artWords(b).slice(0, 200), an.blockText || "");
    if (artName(b) === an.quote && (readArt(b).title || readArt(b).caption)) score += 2;
    if (like >= 0.4) score += 2 * like;
    if (!score) return;
    const far = Number.isInteger(an.hint) ? Math.abs(bi - an.hint) : 9;
    score += far === 0 ? 1 : far <= 2 ? 0.5 : 0;
    if (!best || score > best.score) best = { bi, start: 0, bi2: bi, end: 0, art: true, score };
  });
  return best;
}

// ---------- a suggestion that changes one

const fence = (b) => { const l = ART_LANG[b.type]; let f = "```"; while (String(b.text).includes(f)) f += "`"; return `${f}${l}\n${b.text}\n${f}\n`; };

// Block o becoming n: what both say, to put the change onto the block as it is when it is accepted. Null when they are
// two different blocks.
export function artSwap(o, n) {
  if (!isArt(o) || !isArt(n) || o.type !== n.type) return null;
  const a = readArt(o).id, b = readArt(n).id;
  if (a && b && a !== b) return null;
  return { ...anchorArt([o], 0), hint: null, was: o.text || "", now: n.text || "", text: fence(n) };
}

// The block with the change in it: its id stays, and so does what the person changed in it meanwhile. Where both changed
// the same thing the suggestion wins: the person just accepted it.
export function acceptSwap(b, swap) {
  const id = readArt(b).id;
  const keep = (text) => { const a = readArt({ type: b.type, text }); return id && !a.id ? writeArt(b.type, { ...a, id }) : text; };
  const base = { ...b, text: swap.was }, theirs = { ...b, text: keep(swap.now) };
  const m = mergeBlock(base, b, theirs, false) || theirs;
  return { ...b, text: m.text, raw: null, dirty: true };
}

const KIND = { chart: "chart", diagram: "diagram" };
const said = (v) => (v === "" || v == null ? "nothing" : String(v));
// What changed, in a few words each: "Q2, 2026: 21 is now 24".
export function artChanges(type, was, now) {
  const a = readArt({ type, text: was }), b = readArt({ type, text: now }), out = [];
  if (type === "chart" && (a.kind || a.type) !== (b.kind || b.type)) out.push(`${a.kind || a.type} is now ${b.kind || b.type}`);
  for (const k of ["title", "caption", "alt", "width"]) if ((a[k] || "") !== (b[k] || "")) out.push(a[k] ? (b[k] ? `${k} is now ${said(b[k])}` : `no ${k}`) : `${k}: ${b[k]}`);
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
