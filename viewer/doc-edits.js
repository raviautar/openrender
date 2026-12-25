// OpenRender docs: changing a doc. Shared by the page, the server and the tests; no DOM.
//
//   runs        slice, splice and mark stretches of a block's text by plain offsets (an atom counts as one)
//   merge3      (doc-merge.js) a page whose save was refused (409) puts its changes since its base onto the latest
//   applyEdits  an agent's targeted edits on a tab's Markdown: {find, replace}, {after_heading, insert},
//               {replace_section, markdown}, {move_section, before | after}, {append}, {fill, markdown}
//   suggestions edits as suggestions the person accepts or rejects, anchored by the words around them
//   locate      where quoted words are now: comments and suggestions keep the tab, the words and a little text
//               before and after, so they survive edits around them

import { parseDoc, serializeDoc, blockKey, plainOf, plainRuns, normRuns, runMarks, readText, bareUrl, urlHref, ATOM, TEXT_TYPES } from "./doc-md.js";
import { lcs, merge3, mergeText, alike } from "./doc-merge.js";
import { isArt, isWhole, artName, artAsCode } from "./doc-art.js";
import { anchorArt, anchorTable, anchorCell, locateArt, artSwap, acceptSwap, swapText, swapParts } from "./doc-art-edits.js";
export { lcs, merge3, mergeText };
import { fillPending } from "./doc-pending.js";
import { tableParts, tablePlace, wordsAt, acceptTable, tableCard, describeTable, ofTable } from "./doc-table-edits.js";
export { ofTable };
import { nearText } from "./near-text.js";

export class EditError extends Error {}

// ---------- runs by plain offset

const runLen = (r) => (r.atom ? 1 : r.text.length);

// Runs split so that a boundary falls at off; returns the index of the first run at or after off.
function splitAt(runs, off) {
  let pos = 0;
  for (let i = 0; i < runs.length; i++) {
    const n = runLen(runs[i]);
    if (off === pos) return i;
    if (off < pos + n && !runs[i].atom) {
      const r = runs[i];
      runs.splice(i, 1, { ...r, text: r.text.slice(0, off - pos) }, { ...r, text: r.text.slice(off - pos) });
      return i + 1;
    }
    pos += n;
  }
  return runs.length;
}

export function sliceRuns(runs, a, b = Infinity) {
  const rs = (runs || []).map((r) => ({ ...r }));
  const len = plainRuns(rs).length;
  a = Math.max(0, Math.min(a, len)); b = Math.max(a, Math.min(b, len));
  const i = splitAt(rs, a);
  const j = splitAt(rs, b);
  return normRuns(rs.slice(i, j));
}

// Text put in place of [a, b), as runs: it takes the style of the first character it replaces (a link too), and with
// nothing replaced that of the character before a, else after.
export function textOver(runs, a, b, text) {
  const ch = (i) => sliceRuns(runs, i, i + 1)[0], first = a < b ? ch(a) : null;
  // (In the middle of words kept as they were written, a formula say, the new ones are too.)
  const md = first?.md && (a && ch(a - 1)?.md || ch(b)?.md) ? { md: true } : {};
  return text ? [{ ...(first && !first.atom ? { ...runMarks(first), ...md } : marksAt(runs, a)), text }] : [];
}

// The runs of the link that character at is in, as [first, last], when they all go to the same place.
function linkAt(runs, at, link) {
  let pos = 0;
  for (let k = 0; k < runs.length; k++) {
    const n = runLen(runs[k]);
    if (pos <= at && at < pos + n && runs[k].link === link) {
      let z = k;
      while (k > 0 && runs[k - 1].link === link) k--;
      while (runs[z + 1]?.link === link) z++;
      return [k, z];
    }
    pos += n;
  }
  return null;
}

// Replace [a, b) with ins: runs, or text (textOver). A link whose words are its address (https://old.com/docs) follows
// them when text changes them, while they still are a whole address.
export function spliceRuns(runs, a, b, ins = []) {
  const rs = (runs || []).map((r) => ({ ...r }));
  const len = plainRuns(rs).length;
  a = Math.max(0, Math.min(a, len)); b = Math.max(a, Math.min(b, len));
  let own = null;
  if (typeof ins === "string") {
    const link = ins && sliceRuns(rs, a, a + 1)[0]?.link, g = link && linkAt(rs, a, link);
    if (g && urlHref(plainRuns(rs.slice(g[0], g[1] + 1))) === link) own = link;
    ins = textOver(rs, a, b, ins);
  }
  const i = splitAt(rs, a);
  const j = splitAt(rs, b);
  rs.splice(i, j - i, ...ins.map((r) => ({ ...r })));
  const out = normRuns(rs), g = own && linkAt(out, a, own);
  if (g) {
    const now = plainRuns(out.slice(g[0], g[1] + 1));
    if (bareUrl(now) === now) for (const r of out.slice(g[0], g[1] + 1)) r.link = urlHref(now);
  }
  return out;
}

// The marks typing at off picks up: those of the character before it (a link only from inside the link).
export function marksAt(runs, off, typing = true) {
  let pos = 0, before = null, after = null;
  for (const r of runs || []) {
    const n = runLen(r);
    if (!r.atom && pos < off && off <= pos + n) before = r;
    if (!r.atom && pos <= off && off < pos + n && !after) after = r;
    pos += n;
  }
  const src = before || after;
  if (!src) return {};
  const m = runMarks(src);
  if (typing && m.link && !(before && after && before.link === after.link)) delete m.link;
  return m;
}

// Every character in [a, b) has mark k (with value v when given).
export function hasMark(runs, a, b, k) {
  let pos = 0, any = false;
  for (const r of runs || []) {
    const n = runLen(r);
    if (pos + n > a && pos < b && !r.atom) { any = true; if (!r[k]) return false; }
    pos += n;
  }
  return any;
}

// Set (v) or clear (v == null or false) mark k on [a, b).
export function markRuns(runs, a, b, k, v) {
  const rs = (runs || []).map((r) => ({ ...r }));
  const i = splitAt(rs, a);
  const j = splitAt(rs, b);
  for (let x = i; x < j; x++) {
    if (rs[x].atom && k === "code") continue;
    if (v == null || v === false) delete rs[x][k];
    else rs[x][k] = v;
  }
  return normRuns(rs);
}

export const concatRuns = (a, b) => normRuns([...(a || []), ...(b || [])].map((r) => ({ ...r })));

// Where an offset in one text is in another, after edits around it: just after the last character before it that
// both still share.
// A place in a line's words, in the same line after its words changed. By words: inside a word kept, the same place in
// it; inside or right after words that were replaced, after the words that took their place ("Bread from the market|"
// with market made bakery is "Bread from the bakery|", not "bake|ry"); right before them, before.
export function mapOffset(from, to, off) {
  from = String(from ?? ""); to = String(to ?? "");
  if (from === to) return Math.min(off, to.length);
  const words = (t) => t.match(/\s+|[^\s]+/g) || [];
  const A = words(from), B = words(to);
  if (A.length * B.length > 250000) {
    let at = 0;
    for (const [i, j] of lcs(from.split(""), to.split(""))) { if (i >= off) break; at = j + 1; }
    return Math.min(at, to.length);
  }
  const startA = [], startB = [];
  let n = 0; for (const w of A) { startA.push(n); n += w.length; }
  n = 0; for (const w of B) { startB.push(n); n += w.length; }
  let i0 = 0, j0 = 0;
  for (const [i, j] of [...lcs(A, B), [A.length, B.length]]) {
    // The words from i0 to i (old) became those from j0 to j (new); then word i stayed as word j.
    const oS = i0 < A.length ? startA[i0] : from.length, oE = i < A.length ? startA[i] : from.length;
    const nS = j0 < B.length ? startB[j0] : to.length, nE = j < B.length ? startB[j] : to.length;
    if (oE > oS && off > oS && off <= oE) return nE;
    if (off <= oS) return nS;
    if (i < A.length && off > oE && off < oE + A[i].length) return nE + (off - oE);
    i0 = i + 1; j0 = j + 1;
  }
  return to.length;
}

// What changed from one block list to another: [{op: "same" | "add" | "del", block}] in reading order.
export function diffBlocks(a, b, key = blockKey) {
  const pairs = lcs(a.map(key), b.map(key));
  const out = [];
  let i = 0, j = 0;
  for (const [pi, pj] of [...pairs, [a.length, b.length]]) {
    while (i < pi) out.push({ op: "del", block: a[i++] });
    while (j < pj) out.push({ op: "add", block: b[j++] });
    if (pi < a.length) { out.push({ op: "same", block: b[pj] }); i++; j++; }
  }
  return out;
}

// ---------- an agent's edits on Markdown

export const norm = (s) => String(s || "").replace(/^#+\s*/, "").replace(/[\s:]+$/, "").replace(/\s+/g, " ").trim().toLowerCase();

// The heading an edit names by its words: all of them, else how it starts. Where several read so it is told by its level
// ("### Costs") or by a heading over it ("Leiden > Costs"); a name that fits more than one is refused, with the names that
// do tell them apart, as words that stand there twice are for find.
function findHeading(blocks, name) {
  const hs = blocks.map((b, i) => ({ b, i })).filter(({ b }) => /^h[1-6]$/.test(b.type)).map(({ b, i }) => ({ i, lvl: Number(b.type[1]), depth: b.indent || 0, says: readText(b.inl).replace(/\s+/g, " ").trim(), t: norm(readText(b.inl)) }));
  const over = (h) => { const up = []; let { lvl, depth } = h; for (let k = hs.indexOf(h) - 1; k >= 0; k--) if (hs[k].lvl < lvl && hs[k].depth <= depth) { up.unshift(hs[k]); ({ lvl, depth } = hs[k]); } return up; };
  const fit = (want, path = []) => {
    const under = (h) => { let k = 0; for (const u of over(h)) if (k < path.length && u.t.startsWith(path[k])) k++; return k === path.length; };
    const all = want ? hs.filter((h) => h.t === want && under(h)) : [];
    return all.length || !want ? all : hs.filter((h) => h.t.startsWith(want) && under(h));
  };
  const named = (n) => {
    let hits = fit(norm(n));
    if (!hits.length && /\S\s*>\s*\S/.test(n)) { const parts = n.split(">").map(norm).filter(Boolean); hits = fit(parts.at(-1), parts.slice(0, -1)); }
    const lvl = /^\s*(#{1,6})\s/.exec(n)?.[1].length, at = hits.length > 1 && lvl ? hits.filter((h) => h.lvl === lvl) : [];
    return at.length ? at : hits;
  };
  const hits = named(String(name ?? ""));
  if (hits.length === 1) return hits[0].i;
  if (!hits.length) {
    const names = hs.map((h) => JSON.stringify(h.says)), more = names.length - 30;
    throw new EditError(`no heading ${JSON.stringify(String(name))}; the headings are ${names.slice(0, 30).join(", ") || "none yet"}${more > 0 ? ` and ${more} more (get_doc shows them)` : ""}`);
  }
  const tell = hits.slice(0, 10).map((h) => { const up = over(h).map((u) => u.says); return [...up.map((u) => `${u} > ${h.says}`).reverse(), [...up, h.says].join(" > "), `${"#".repeat(h.lvl)} ${h.says}`].find((n) => { const r = named(n); return r.length === 1 && r[0] === h; }); });
  const some = tell.filter(Boolean).map((n) => JSON.stringify(n));
  throw new EditError(`${hits.length} headings read ${JSON.stringify(String(name))}: ${some.length ? `name the one you mean, ${some.join(" or ")}${some.length < hits.length ? ` (${hits.length - some.length} more: use find and replace with words from that section)` : ""}` : "nothing over them tells them apart, so use find and replace with words from the section"}`);
}

// The block after a heading's section: the next heading of its level or above. A heading inside a toggle ends with the toggle,
// and one in a toggle further down ends no section outside it.
function sectionEnd(blocks, h) {
  const lvl = Number(blocks[h].type[1]), depth = blocks[h].indent || 0;
  let j = h + 1;
  for (; j < blocks.length; j++) {
    const b = blocks[j], d = b.indent || 0;
    if (d < depth || (d === depth && /^h[1-6]$/.test(b.type) && Number(b.type[1]) <= lvl)) break;
  }
  return j;
}

// Blocks set in by so many levels, for a place inside a toggle (or, below 0, out of one).
const setIn = (list, by) => (by ? list.map((b) => ({ ...b, indent: (b.indent || 0) + by, raw: null })) : list);

const short = (s) => { s = String(s); return s.length > 60 ? s.slice(0, 57) + "…" : s; };

export function applyEdit(md, e) {
  if (!e || typeof e !== "object") throw new EditError("each edit is an object: {find, replace}, {after_heading, insert}, {replace_section, markdown}, {move_section, before or after}, {fill, markdown} or {append}");
  if ("find" in e) {
    const find = String(e.find ?? "");
    if (!find) throw new EditError("find must not be empty");
    if (typeof e.replace !== "string") throw new EditError("replace is needed with find: the new text (\"\" removes it)");
    const n = md.split(find).length - 1;
    if (!n) { const near = nearText(md, find.trim()); throw new EditError(`find text not found: ${JSON.stringify(short(find))}${near ? `; the nearest in the tab is ${JSON.stringify(near)}: copy it exactly` : "; read the tab again (get_doc) and copy the words exactly"}`); }
    if (n > 1 && !e.all) throw new EditError(`find text is there ${n} times: ${JSON.stringify(short(find))}; give more words around it, or all: true`);
    const out = e.all ? md.split(find).join(e.replace) : md.replace(find, () => e.replace);
    // A find that starts or ends inside **bold**, _italic_, ~~struck~~ or `code` leaves the other half of its marks as
    // words on the page ("The **Q"): refused, so nothing is written broken.
    const shown = (t) => { const n = {}; for (const b of parseDoc(t)) { const w = b.type === "code" ? "" : plainOf(b); for (const m of ["**", "__", "~~", "`"]) n[m] = (n[m] || 0) + w.split(m).length - 1; } return n; };
    // (one change: only the lines around it are read again)
    let a = md, b = out;
    if (!e.all) { const at = md.indexOf(find), s0 = Math.max(0, md.lastIndexOf("\n\n", at) + 1), e0 = md.indexOf("\n\n", at + find.length), end = e0 < 0 ? md.length : e0; a = md.slice(s0, end); b = out.slice(s0, end + e.replace.length - find.length); }
    const was = shown(a), now = shown(b), put = shown(e.replace);
    const broke = ["**", "__", "~~", "`"].find((m) => now[m] > was[m] + put[m] * (e.all ? n : 1));
    if (broke) throw new EditError(`find ${JSON.stringify(short(find))} starts or ends inside a ${broke === "**" ? "**bold**" : broke === "__" ? "__bold__" : broke === "~~" ? "~~struck~~" : "`code`"} mark, so the other ${broke} would show as words: include the whole mark in find and replace, or only words inside it`);
    return out;
  }
  const blocks = parseDoc(md);
  if ("after_heading" in e) {
    if (typeof e.insert !== "string") throw new EditError("insert is needed with after_heading: the Markdown to put under the heading");
    const h = findHeading(blocks, e.after_heading);
    blocks.splice(h + 1, 0, ...setIn(parseDoc(e.insert), blocks[h].indent));
    return serializeDoc(blocks);
  }
  if ("replace_section" in e) {
    if (typeof e.markdown !== "string") throw new EditError("markdown is needed with replace_section: the section's new body");
    const h = findHeading(blocks, e.replace_section);
    const end = sectionEnd(blocks, h);
    const neu = setIn(parseDoc(e.markdown), blocks[h].indent);
    // The new text may start with the heading itself: then it replaces the heading too.
    const first = neu[0];
    const keepHead = !(first && /^h[1-6]$/.test(first.type) && norm(readText(first.inl)) === norm(readText(blocks[h].inl)));
    if (!keepHead) blocks.splice(h, end - h, ...neu);
    else blocks.splice(h + 1, end - h - 1, ...neu);
    return serializeDoc(blocks);
  }
  if ("move_section" in e) {
    const where = ["before", "after"].filter((k) => e[k] != null);
    if (where.length !== 1) throw new EditError("move_section needs before or after, one of them: the heading it goes in front of, or the heading whose section it goes behind");
    const h = findHeading(blocks, e.move_section), to = blocks[findHeading(blocks, e[where[0]])];
    const moved = blocks.splice(h, sectionEnd(blocks, h) - h), t = blocks.indexOf(to);
    if (t < 0) throw new EditError(`the section ${JSON.stringify(readText(moved[0].inl).trim())} can't go ${where[0]} ${JSON.stringify(readText(to.inl).trim())}: that heading is in it`);
    // (In or out of a toggle: its blocks are set in as the place they go to is.)
    blocks.splice(where[0] === "before" ? t : sectionEnd(blocks, t), 0, ...setIn(moved, (to.indent || 0) - (moved[0].indent || 0)));
    return serializeDoc(blocks);
  }
  if ("fill" in e) {
    if (typeof e.markdown !== "string") throw new EditError("markdown is needed with fill: the part that goes where the placeholder is (\"\" takes the placeholder away)");
    return serializeDoc(fillPending(blocks, e.fill, parseDoc(e.markdown), e.under));
  }
  if ("append" in e) {
    if (typeof e.append !== "string") throw new EditError("append is the Markdown to add at the end");
    // (before the footnotes at the end: they stay the end)
    let at = blocks.length;
    while (at > 0 && blocks[at - 1].type === "footnote") at--;
    if (at === 0) at = blocks.length;
    const add = parseDoc(e.append);
    blocks.splice(at, 0, ...add.filter((b) => b.type !== "footnote"));
    blocks.push(...add.filter((b) => b.type === "footnote"));
    return serializeDoc(blocks);
  }
  throw new EditError(`unknown edit ${JSON.stringify(Object.keys(e))}: use {find, replace}, {after_heading, insert}, {replace_section, markdown}, {move_section, before or after}, {fill, markdown} or {append}`);
}

// read: the tab as the agent last read it, when known. An edit that adds paragraphs after words that ended their
// paragraph then (or before words that began it) goes after (before) what a person typed on that line since, so the
// person's words stay in their own paragraph and not in the agent's new one.
// gone: a list to put in it which lines a replaced section had and the doc doesn't have any more: [{under, line}].
export function applyEdits(md, edits, { read = null, gone = null } = {}) {
  if (!Array.isArray(edits) || !edits.length) throw new EditError("edits is a list with at least one edit");
  let out = String(md ?? "");
  if (typeof read === "string" && read !== out) edits = edits.map((e) => besideTyped(e, read, out));
  edits.forEach((e, k) => {
    try { const was = out; out = applyEdit(was, e); if (gone && e.replace_section != null) gone.push(...linesOut(was, out).map((line) => ({ under: String(e.replace_section).replace(/^#+\s*/, "").trim(), line }))); } catch (err) {
      // (Its words are there another number of times than in the tab the agent read: an edit before it did that.)
      const find = k && err instanceof EditError && typeof e?.find === "string" && e.find, was = find ? String(md ?? "").split(find).length - 1 : 0, is = find ? out.split(find).length - 1 : 0;
      if (find && is > 1 && was < is) throw new EditError(`edit ${k + 1}: ${err.message}. ${was ? `The tab has it ${was === 1 ? "once" : `${was} times`}` : "The tab itself doesn't have it"}: an earlier edit in this call added ${is - was === 1 ? (was ? "the other" : "it") : `${is - was} of them`}. Put this edit before it`);
      if (find && !is && was) throw new EditError(`edit ${k + 1}: find text not found any more: ${JSON.stringify(short(find))}; an earlier edit in this call changed or removed it. Put this edit before it, or find the new words`);
      if (err instanceof EditError && edits.length > 1) throw new EditError(`edit ${k + 1}: ${err.message}`);
      throw err;
    }
  });
  if (gone?.length) { const left = new Set(linesIn(out)); gone.splice(0, gone.length, ...gone.filter((g) => !left.has(g.line))); }
  return out;
}
// The lines with words in them, as the text has them; and those of one text that another doesn't have.
export const linesIn = (md) => String(md ?? "").split("\n").map((l) => l.trim()).filter((l) => /[\p{L}\p{N}]/u.test(l));
export function linesOut(was, now) { const there = new Set(linesIn(now)); return [...new Set(linesIn(was))].filter((l) => !there.has(l)); }

const once = (t, w) => { const i = t.indexOf(w); return i >= 0 && t.indexOf(w, i + 1) < 0 ? i : -1; };
function besideTyped(e, read, now) {
  if (!e || e.all || typeof e.find !== "string" || typeof e.replace !== "string" || !e.find || e.find.includes("\n")) return e;
  const { find, replace } = e, r = once(read, find), n = once(now, find);
  if (r < 0 || n < 0) return e;
  if (replace.startsWith(find) && /^\n/.test(replace.slice(find.length))) {
    const endR = r + find.length, endN = n + find.length;
    if (endR < read.length && read[endR] !== "\n") return e;
    const stop = now.indexOf("\n", endN), rest = now.slice(endN, stop < 0 ? now.length : stop);
    if (!rest || once(now, find + rest) < 0) return e;
    return { ...e, find: find + rest, replace: find + rest + replace.slice(find.length) };
  }
  if (replace.endsWith(find) && /\n$/.test(replace.slice(0, replace.length - find.length))) {
    if (r > 0 && read[r - 1] !== "\n") return e;
    const from = now.lastIndexOf("\n", n - 1) + 1, lead = now.slice(from, n);
    if (!lead || once(now, lead + find) < 0) return e;
    return { ...e, find: lead + find, replace: replace.slice(0, replace.length - find.length) + lead + find };
  }
  return e;
}

// ---------- where words are

const isText = (b) => b && TEXT_TYPES.includes(b.type);
const isWordCh = (ch) => !!ch && /[\p{L}\p{N}_'’-]/u.test(ch);
const CTX = 32;

function suffixMatch(a, b) {        // how many chars at the end of a equal the end of b
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}
function prefixMatch(a, b) {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

// The anchor of [start, end) in a block's plain text: {quote, before, after, hint, blockText}.
export function anchorIn(blocks, bi, start, end) {
  const p = plainOf(blocks[bi]);
  return { quote: p.slice(start, end), before: p.slice(Math.max(0, start - CTX), start), after: p.slice(end, end + CTX), hint: bi, blockText: p.slice(0, 200) };
}

// A comment's anchor over the words from (bi, start) to (bi2, end). In one block it is anchorIn. Over several blocks it
// is all the words as quote (blocks joined by a line break), the first block's words as head with the words before
// them, and the last block's words as to {quote, after, hint, blockText}, so each end holds through edits around it.
// A space at a line's very end or start (what Return in the middle of a sentence leaves) isn't in the saved doc: the
// anchor ends at the words, or they wouldn't be found after a reload.
export function anchorSpan(blocks, bi, start, bi2, end) {
  if (bi === bi2 && isWhole(blocks[bi])) return anchorArt(blocks, bi);
  if (bi === bi2 && blocks[bi]?.type === "table") return anchorTable(blocks, bi, start);
  const p = (k) => plainOf(blocks[k]), has = (k, a, b) => isText(blocks[k]) && p(k).slice(a, b).trim();
  while (bi < bi2 && !has(bi, start)) { bi++; start = 0; }
  while (bi2 > bi && !has(bi2, 0, end)) { bi2--; end = p(bi2).length; }
  if (has(bi2, bi2 === bi ? start : 0, end) && end >= p(bi2).length) end = p(bi2).trimEnd().length;
  if (has(bi, start, bi2 === bi ? end : undefined) && start < p(bi).length - p(bi).trimStart().length) start = p(bi).length - p(bi).trimStart().length;
  if (bi2 === bi) return anchorIn(blocks, bi, start, end);
  const first = anchorIn(blocks, bi, start, p(bi).trimEnd().length), last = anchorIn(blocks, bi2, p(bi2).length - p(bi2).trimStart().length, end);
  const mid = blocks.slice(bi + 1, bi2).filter(isText).map((b) => plainOf(b));
  return {
    quote: [first.quote, ...mid, last.quote].join("\n"), before: first.before, after: last.after, hint: bi, blockText: first.blockText,
    head: first.quote, to: { quote: last.quote, after: last.after, hint: bi2, blockText: last.blockText },
  };
}

// What a comment keeps of a place found on the page (locateSpan's answer): words in a table's cell as those words.
export const anchorAt = (blocks, at) => (at.cell ? anchorCell(blocks, at.bi, at.cell[0], at.cell[1], at.cs, at.ce) : anchorSpan(blocks, at.bi, at.start, at.bi2, at.end));

// Where a comment's words are now: {bi, start, bi2, end}, with end an offset in block bi2 (bi2 === bi in one block),
// or null.
export function locateSpan(blocks, an, plains = null) {
  if (!an) return null;
  if (an.art) return locateArt(blocks, an);
  if (!an.to || typeof an.head !== "string") { const at = locate(blocks, an, true, plains); return at && { bi: at.bi, start: at.start, bi2: at.bi, end: at.end }; }
  const h = locate(blocks, { quote: an.head, before: an.before, after: "", hint: an.hint, blockText: an.blockText }, true, plains);
  if (!h) return null;
  // The last block's words: after the first block, where they start a block, nearest where they were.
  const from = h.bi + 1, gap = Number.isInteger(an.to.hint) && Number.isInteger(an.hint) ? an.to.hint - an.hint : 1;
  const t = locate(blocks.slice(from), { quote: an.to.quote || "", before: "", after: an.to.after, hint: h.bi + gap - from, blockText: an.to.blockText });
  if (!t) return null;
  return { bi: h.bi, start: h.start, bi2: t.bi + from, end: t.end };
}

// Where an anchor's words are now: {bi, start, end} or null. sure (a comment): in another line than they were, the words
// around them must match on both sides, or a good many on one.
// plains: each block's plainOf, when the caller locates many anchors in the same blocks (the server: a doc's comments and
// suggestions), so it is worked out once; with joined (all of them, "\n\u0001" between) and starts (where each begins).
// Bounded: words found where they were with all the words around them are taken at once (no other place can do better);
// else, when where they were doesn't hold them, only the places that hold them with all the words around them are
// weighed, when there are such places; the whole doc only when there are none.
// Each block's words with all of them joined, for locate and locateSpan when many anchors are looked for in the same blocks.
export function plainsOf(blocks) {
  const p = blocks.map((b) => (isText(b) ? plainOf(b) : ""));
  let at = 0;
  p.starts = p.map((x) => { const s = at; at += x.length + 2; return s; });
  p.joined = p.join("\n\u0001");
  return p;
}
// own: the one line it can be in (a suggestion whose line is known), its number; nowhere else is looked.
export function locate(blocks, an, sure = false, plains = null, own = -1) {
  if (!an) return null;
  const quote = an.quote || "", before = an.before || "", after = an.after || "";
  const plain = (bi) => (plains ? plains[bi] ?? "" : plainOf(blocks[bi]));
  const whole = quote ? before + quote + after : "";
  let only = null;
  // Words that started their line, or ended it, when the suggestion was made (nothing before them, or after, and its
  // line read so): in a line where they still do. "Rent" changed isn't the "Rent" that starts "Rent in Leiden".
  const bt = typeof an.blockText === "string" ? an.blockText : null;
  const atStart = !!quote && !before && bt != null && bt.startsWith(quote), atEnd = !!quote && !after && bt != null && bt.length < 200 && bt.endsWith(quote);
  const edges = (p, k, len) => (!atStart || k === 0) && (!atEnd || k + len === p.length);
  if (whole) {
    const h = Number.isInteger(an.hint) && blocks[an.hint] && isText(blocks[an.hint]) ? an.hint : -1;
    const hp = h >= 0 ? plain(h) : "";
    const k = hp.indexOf(whole);
    if (k >= 0 && edges(hp, k, whole.length)) return { bi: h, start: k + before.length, end: k + before.length + quote.length, score: Infinity };
    if (own < 0 && !hp.includes(quote) && blocks.length > 200) {
      only = new Set();
      if (plains?.joined != null) {
        // (one search through all the words at once: plains.joined, each block's words from plains.starts[bi])
        const st = plains.starts;
        for (let k = plains.joined.indexOf(whole); k >= 0; k = plains.joined.indexOf(whole, k + 1)) {
          let lo = 0, hi = st.length - 1;
          while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (st[mid] <= k) lo = mid; else hi = mid - 1; }
          if (isText(blocks[lo])) only.add(lo);
        }
      } else for (let bi = 0; bi < blocks.length; bi++) if (isText(blocks[bi]) && plain(bi).includes(whole)) only.add(bi);
      if (!only.size) only = null;
    }
  }
  // An insertion point with words on both sides, still between them where it was.
  if (!quote && before && after && Number.isInteger(an.hint) && blocks[an.hint] && isText(blocks[an.hint])) {
    const hp = plain(an.hint), k = hp.indexOf(before + after);
    if (k >= 0 && hp.indexOf(before + after, k + 1) < 0) return { bi: an.hint, start: k + before.length, end: k + before.length, score: Infinity };
  }
  let best = null;
  const each = (fn) => { if (own < 0) blocks.forEach(fn); else if (blocks[own]) fn(blocks[own], own); };
  const look = (b, bi) => {
    if (!isText(b)) return;
    const p = plain(bi);
    // (its own line written anew since, hardly a word as it was: its words there count as in any other line)
    const anew = own >= 0 && !!bt && !p.includes(bt) && !bt.includes(p) && alike(p.slice(0, LINE_CHARS), bt) < 0.5;
    const near = anew ? 3 : Number.isInteger(an.hint) ? Math.abs(bi - an.hint) : Infinity;
    const sameBlock = an.blockText ? Math.min(12, prefixMatch(p, an.blockText)) : 0;
    const consider = (start) => {
      const end = start + quote.length;
      const sb = suffixMatch(p.slice(0, start), before), pa = prefixMatch(p.slice(end), after);
      let score = sb + pa;
      if (start - before.length <= 0 && sb === start) score += 1;       // the block starts there too
      if (quote) {
        // Where the words were weighs more than words around them that happen to match somewhere else.
        score += near === 0 ? 3 : near <= 2 ? 1.5 : 0;
        score += sameBlock / 2;
        // (its line as it was, word for word, and its words still at the line's start or end where they were)
        if (bt != null && p === bt) score += 2;
        if ((atStart || atEnd) && edges(p, start - before.length, before.length + quote.length + after.length)) score += 1.5;
        // Whole words stay whole words: "the" in "other" is a poor match (typing on after the words keeps them, though).
        const partial = (isWordCh(quote[0]) && !isWordCh(before.slice(-1)) && isWordCh(p[start - 1])) ||
          (isWordCh(quote.slice(-1)) && !isWordCh(after[0]) && isWordCh(p[end]));
        if (partial && near !== 0 && sameBlock < 8) return;       // only in its own block, where someone typed on
        if (partial) score -= 2;
        // A few words ("the", "phone") are all over a doc: far from where they were, in a block that starts
        // differently, they are the same words only as whole words with the words on both sides of them matching too.
        const need = (s) => Math.min(4, s.length);
        const far = near > 0 && sameBlock < 8;
        // (Words that now start their block, after Enter split it there, count as matching what came before.)
        const splitHere = start === 0 && sb === 0 && bi > 0 && before.trim() && suffixMatch(plainOf(blocks[bi - 1]), before.trimEnd()) >= need(before.trimEnd());
        const around = (sb >= need(before) || splitHere) && pa >= need(after);
        if (!around && (far && quote.trim().length < 16 || sure && near > 0 && sb + pa < 16)) return;
      } else {
        if (bi === an.hint) score += 0.5;
        if (an.blockText && p.startsWith(an.blockText.slice(0, 40))) score += 2;
      }
      if (!best || score > best.score) best = { bi, start, end, score };
    };
    if (quote) {
      for (let k = p.indexOf(quote); k >= 0; k = p.indexOf(quote, k + 1)) consider(k);
    } else {
      // An insertion point: where the words before end, or the words after start.
      if (before) for (let k = p.indexOf(before); k >= 0; k = p.indexOf(before, k + 1)) consider(k + before.length);
      if (after) for (let k = p.indexOf(after); k >= 0; k = p.indexOf(after, k + 1)) consider(k);
      if (!before && !after && (p === (an.blockText || "") || bi === an.hint)) consider(0);
    }
  };
  if (only) for (const bi of only) look(blocks[bi], bi); else each(look);
  // An insertion point with a change on both sides of it since (the suggestions before and after it in the sentence were
  // accepted): where the words right beside it still are.
  if (!best && !quote && (before || after)) each((b, bi) => {
    if (!isText(b)) return;
    const p = plainOf(b), here = bi === an.hint;
    // In another line, words on one side only say little: "the starter" of one sentence isn't the one of the next.
    const sure = before && after || prefixMatch(p, an.blockText || "") >= 8 ? 10 : 24;
    for (let k = 0; k <= p.length; k++) {
      if (p[k - 1] !== before[before.length - 1] && p[k] !== after[0]) continue;
      const n = suffixMatch(p.slice(Math.max(0, k - CTX), k), before) + prefixMatch(p.slice(k, k + CTX), after);
      const edge = here && (!before && !k || !after && k === p.length) ? 4 : 0;          // still the line's very start or end
      if (n && n + edge >= Math.min(here ? 7 : sure, before.length + after.length) && (!best || n + here > best.score)) best = { bi, start: k, end: k, score: n + here };
    }
  });
  // The same words with other space between them: text an older version read differently (a line break that was a space).
  if (!best && quote.trim().length >= 12) {
    const parts = quote.trim().split(/\s+/), rare = parts.reduce((x, w) => (w.length > x.length ? w : x), "");
    const want = parts.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), re = new RegExp(want, "g");
    each((b, bi) => {
      const p = isText(b) ? plainOf(b) : "";
      if (!p.includes(rare)) return;
      for (const m of p.matchAll(re)) {
        if (sure && m[0] === quote) continue;          // looked at above
        const score = -Math.abs(bi - (an.hint ?? bi));
        if (!best || score > best.score) best = { bi, start: m.index, end: m.index + m[0].length, score };
      }
    });
  }
  if (!best) return null;
  // An insertion with context needs some of it to match.
  if (!quote && (before || after) && best.score < Math.min(4, before.length + after.length)) return null;
  return best;
}

// ---------- a comment's words through edits, while the page is open

// Every line there is, by id, with its words.
export const linesOf = (blocks) => new Map(blocks.map((b) => [b.id, plainOf(b)]));

// Where a comment sits, to find it again after the next edit: its lines by id with their words, the line above each, and
// every line there is (so a line a Return made can be told from one that was there).
export function spotOf(blocks, { bi, start, bi2, end }, lines = linesOf(blocks)) {
  const above = (k) => (k > 0 ? { id: blocks[k - 1].id, text: plainOf(blocks[k - 1]) } : null);
  return {
    bid: blocks[bi].id, bid2: blocks[bi2].id, start, end, t1: plainOf(blocks[bi]), t2: plainOf(blocks[bi2]),
    up1: above(bi), up2: above(bi2), lines,
  };
}

// What became of a line: {at(x, isEnd): where an offset in its old words is now, as {bi, off}; kept(x0, x1): how many of
// those letters are still there; moved}, or null when the line is gone.
function lineNow(blocks, id, was, up, lines) {
  const bi = blocks.findIndex((b) => b.id === id);
  if (bi < 0) {
    // Joined to the end of the line above it (Backspace at its start, or Undo after a Return split them).
    const k = up ? blocks.findIndex((b) => b.id === up.id) : -1, now = k >= 0 ? plainOf(blocks[k]) : "", from = now.length - was.length;
    if (k < 0 || !was || from < up.text.length || !now.startsWith(up.text) || !now.endsWith(was)) return null;
    return { at: (x) => ({ bi: k, off: from + x }), kept: (x0, x1) => x1 - x0, moved: true };
  }
  const now = plainOf(blocks[bi]);
  if (now === was) return { at: (x) => ({ bi, off: x }), kept: (x0, x1) => x1 - x0, moved: false };
  if (was.startsWith(now)) {
    // A Return inside it: its first words stay, the rest are a line that wasn't there before (words selected when Return
    // was pressed went).
    const k = blocks.findIndex((b, i) => i > bi && !lines.has(b.id)), rest = k > 0 ? plainOf(blocks[k]) : "", cut = now.length, from = was.length - rest.length;
    if (rest && from >= cut && was.endsWith(rest)) {
      const inn = (x0, x1, a, b) => Math.max(0, Math.min(x1, b) - Math.max(x0, a));
      return {
        at: (x, isEnd) => (x < cut || (isEnd && x <= from) ? { bi, off: Math.min(x, cut) } : { bi: k, off: Math.max(0, x - from) }),
        kept: (x0, x1) => inn(x0, x1, 0, cut) + inn(x0, x1, from, was.length), moved: true,
      };
    }
  }
  const p = prefixMatch(was, now), s = Math.min(suffixMatch(was.slice(p), now.slice(p)), was.length - p, now.length - p), d = now.length - was.length;
  return {
    // Before the change it stays, after it moves along, inside it goes to its edge. Words typed right before a comment's
    // start or right after its end stay outside it.
    at: (x, isEnd) => ({ bi, off: !isEnd && x === p && p + s === was.length ? x + d : x <= p ? x : x >= was.length - s ? x + d : isEnd ? now.length - s : p }),
    kept: (x0, x1) => Math.max(0, Math.min(x1, p) - x0) + Math.max(0, x1 - Math.max(x0, was.length - s)), moved: true,
  };
}

// Where a comment's words are after an edit: {bi, start, bi2, end, moved}. It goes along while most of its words are still
// there (orig: how many it had at first); words rewritten or deleted let it go: null.
export function carrySpot(spot, blocks, orig = 0) {
  const one = spot.bid === spot.bid2;
  if (one) {
    const bi = blocks.findIndex((b) => b.id === spot.bid);
    if (isWhole(blocks[bi])) return { bi, start: 0, bi2: bi, end: 0, moved: plainOf(blocks[bi]) !== spot.t1 };
    if (blocks[bi]?.type === "table") return null;        // a table's row or cell is found by its words
  }
  const A = lineNow(blocks, spot.bid, spot.t1, spot.up1, spot.lines), B = one ? A : lineNow(blocks, spot.bid2, spot.t2, spot.up2, spot.lines);
  if (!A || !B) return null;
  if (!A.moved && !B.moved) { const a = A.at(spot.start), b = B.at(spot.end); return a.bi <= b.bi ? { bi: a.bi, start: a.off, bi2: b.bi, end: b.off } : null; }
  const span = one ? spot.end - spot.start : spot.t1.length - spot.start + spot.end;
  const left = one ? A.kept(spot.start, spot.end) : A.kept(spot.start, spot.t1.length) + B.kept(0, spot.end);
  if (left < Math.min(span, Math.max(4, Math.ceil(span / 2)))) return null;
  const a = A.at(spot.start, false), b = B.at(spot.end, true), len = (k) => plainOf(blocks[k]).length;
  let { bi, off: start } = a, { bi: bi2, off: end } = b;
  // An edge left at the very end of the first line or the very start of the last moves to the words beside it.
  while (bi < bi2 && (start >= len(bi) || !isText(blocks[bi]))) { bi++; start = 0; }
  while (bi2 > bi && (end <= 0 || !isText(blocks[bi2]))) { bi2--; end = len(bi2); }
  const now = bi === bi2 ? end - start : bi < bi2 ? len(bi) - start + end : 0;
  if (now <= 0 || now < Math.min(orig, Math.max(4, Math.ceil(orig / 3)))) return null;
  return { bi, start, bi2, end, moved: true };
}

// Where the words of a comment that carrySpot let go are: in its own line still, or gone somewhere else (cut and pasted).
// The same words that stood in another line already aren't the ones it was on.
export function findAgain(spot, blocks, an) {
  const at = locateSpan(blocks, an);
  if (!at || !spot) return at;
  const id = blocks[at.bi].id, now = plainOf(blocks[at.bi]), was = spot.lines.get(id);
  if (was == null) return at;
  const words = now.slice(at.start, at.bi === at.bi2 ? at.end : undefined), times = (s) => s.split(words).length;
  return !words || times(now) > times(was) || (id === spot.bid && times(now) === times(was)) ? at : null;
}

// ---------- suggestions
//
// A suggestion lives beside the Markdown (doc/suggestions.json), never inside it:
//   {id, tab, kind: "text", before, quote, after, text, hint, blockText}  replace quote with text (either may be "")
//   {id, tab, kind: "add", after: {key, text, hint} | null, markdown}      new blocks after a block (null: at the top;
//                                                                         end: true, appended at the end)
//   {id, tab, kind: "del", key, blockText, hint}                          remove a whole block
//   {id, tab, kind: "group", parts: [text | add | del]}                   one edit that changes several blocks: accepted
//                                                                         and rejected as one
// plus author {name, kind}, at, replies [{id, author, text, at}].
//
// An agent's edits become one suggestion each (suggestionsForEdits), every one made on the tab as it is: a
// {find, replace} inside a block is a text suggestion shown in place, an {after_heading, insert} an add right under
// the heading.

// How a suggestion names a block. A chart or a diagram is named as the code block an older copy takes it for, so that both
// find what the other one kept.
const asCode = (b) => (isArt(b) ? artAsCode([b])[0] : b);
export const keyFor = (b) => blockKey(asCode(b)), wordsFor = (b) => plainOf(asCode(b));
// A line's words as a suggestion keeps them, to know its line by.
const LINE_CHARS = 200;
export const lineWords = (b, most = LINE_CHARS) => wordsFor(b).slice(0, most);

// How many brackets in a text have their other half outside it.
function unpaired(s, open, shut) {
  const x = { open: 0, shut: 0 };
  for (const ch of s) if (ch === open) x.open++; else if (ch === shut) { if (x.open) x.open--; else x.shut++; }
  return x;
}

// The suggestions that turn one Markdown into another: paired blocks that changed become text suggestions; blocks
// only on one side become add or del.
// cells: a table that changed comes as what changed in it, each cell, row and column a suggestion of its own
// (doc-table-edits.js), instead of taken out and put in whole; whole where that is more than 30 cards (from a Word file,
// each somebody's own change there: 300).
// The blocks of a changed stretch paired in order, the pairs that read most alike (a line taken out beside one reworded is
// two changes, the reworded one with its own line: paired by place, the first would be rewritten into the second and the
// second taken out, and a word he typed in the second since would stand twice). Where nothing reads alike, by place, as
// many as can be. A list of [old index or -1, new index or -1], what goes before what comes where neither pairs. Long
// stretches go by position.
// strict: only blocks that read alike pair (none by place).
function alignRun(olds, news, can, like = null, strict = false) {
  const P = olds.length, Q = news.length, steps = [];
  if (P * Q > 4000) { for (let k = 0; k < Math.max(P, Q); k++) steps.push([k < P ? k : -1, k < Q ? k : -1]); return steps; }
  // (a pair counts by how much more than barely alike it reads; one that reads nothing alike counts a little, so
  // blocks still pair by place when nothing better does)
  const w = olds.map((o) => news.map((n) => { if (!can(o, n)) return 0; const v = like ? like(o, n) : 0; return v >= 0.4 ? 1 + v : strict ? 0 : 0.01; }));
  const dp = Array.from({ length: P + 1 }, () => new Float64Array(Q + 1));
  for (let x = P - 1; x >= 0; x--) for (let y = Q - 1; y >= 0; y--) dp[x][y] = Math.max(w[x][y] ? w[x][y] + dp[x + 1][y + 1] : 0, dp[x + 1][y], dp[x][y + 1]);
  const eq = (a, b) => Math.abs(a - b) < 1e-9;
  let x = 0, y = 0;
  while (x < P || y < Q) {
    if (x < P && y < Q && w[x][y] && eq(dp[x][y], w[x][y] + dp[x + 1][y + 1])) steps.push([x++, y++]);
    else if (x < P && (y >= Q || eq(dp[x + 1][y], dp[x][y]))) {
      // (by position where neither pairs with anything: the old one and the new one side by side, as before)
      if (!strict && y < Q && eq(dp[x][y + 1], dp[x][y]) && eq(dp[x + 1][y + 1], dp[x][y])) steps.push([x++, y++]);
      else steps.push([x++, -1]);
    } else steps.push([-1, y++]);
  }
  return steps;
}

// apart: a line rewritten into words nothing like its own is that line taken out and another put in (a Word file come
// back: which line went and which came can then be told apart, each its own change).
export function suggestionsFor(oldMd, newMd, { cells = false, apart = false } = {}) {
  const a = parseDoc(oldMd), b = parseDoc(newMd);
  const pairs = lcs(a.map(blockKey), b.map(blockKey));
  const out = [];
  let i = 0, j = 0;
  for (const [pi, pj] of [...pairs, [a.length, b.length]]) {
    const olds = a.slice(i, pi), news = b.slice(j, pj);
    let k = 0;
    const adds = [];
    const flushAdds = (afterIdx) => {
      if (!adds.length) return;
      const prev = afterIdx >= 0 ? a[afterIdx] : null;
      out.push({ kind: "add", after: prev ? { key: keyFor(prev), text: wordsFor(prev).slice(0, 200), hint: afterIdx } : null, markdown: serializeDoc(adds.map((x) => ({ ...x, raw: null }))) });
      adds.length = 0;
    };
    // Pair blocks of the same kind that both hold words (in order, as many as can be: a line taken out beside a changed
    // table doesn't push the table onto the next block); the rest are added or removed.
    const can = (o, n) => (isText(o) && isText(n) && o.type === n.type && (o.indent || 0) === (n.indent || 0)) || (cells && o.type === "table" && n.type === "table") || !!artSwap(o, n);
    const steps = alignRun(olds, news, can, (o, n) => (isText(o) && isText(n) ? alike(plainOf(o), plainOf(n)) : 1), apart);
    const gapAt = out.length;
    for (const [ko, kn] of steps) {
      const o = ko >= 0 ? olds[ko] : null, n = kn >= 0 ? news[kn] : null;
      const oi = ko >= 0 ? i + ko : i + k;
      if (ko >= 0) k = ko + 1;
      let tp = null;
      if (o && n && isText(o) && isText(n) && o.type === n.type && (o.indent || 0) === (n.indent || 0)) {
        flushAdds(oi - 1);
        const po = plainOf(o), pn = plainOf(n);
        let pre = prefixMatch(po, pn);
        let suf = Math.min(suffixMatch(po.slice(pre), pn.slice(pre)), po.length - pre, pn.length - pre);
        // Whole words: a change that starts or ends inside a word takes the rest of that word ("run" to "runs" reads
        // as run → runs, not as an added "s").
        if (pre < po.length || pre < pn.length) while (pre > 0 && isWordCh(po[pre - 1]) && (isWordCh(po[pre]) || isWordCh(pn[pre]))) pre--;
        if (po.length - suf > pre || pn.length - suf > pre) while (suf > 0 && isWordCh(po[po.length - suf]) && (isWordCh(po[po.length - suf - 1]) || isWordCh(pn[pn.length - suf - 1]))) suf--;
        // And whole numbers, times and dates: a figure made longer or shorter is that figure changed ("12" to "12.50",
        // "1.250" to "1.250,50", 9:30 to 9:45), not ".50" put in behind it, which put over another figure would read as
        // one longer number, or as a time nobody wrote.
        const num = (t, k) => /\d/.test(t[k] || "") || (/[.,:/]/.test(t[k] || "") && /\d/.test(t[k - 1] || "") && /\d/.test(t[k + 1] || ""));
        const numStart = (t, k) => num(t, k) || (/[.,:/]/.test(t[k] || "") && /\d/.test(t[k + 1] || ""));
        if (pre < po.length || pre < pn.length) while (pre > 0 && num(po, pre - 1) && (numStart(po, pre) || numStart(pn, pre))) pre--;
        if (po.length - suf > pre || pn.length - suf > pre) while (suf > 0 && num(po, po.length - suf) && (num(po, po.length - suf - 1) || num(pn, pn.length - suf - 1) || /[.,:/]/.test(pn[pn.length - suf - 1] || ""))) suf--;
        // And whole brackets and quotes: the one that closes what opens in the change is in it, and the other way round
        // ("(P6x" to "(P2x" reads as cut off).
        for (const [open, shut] of ["()", "[]", "“”"]) {
          const odd = () => [po, pn].map((p) => unpaired(p.slice(pre, p.length - suf), open, shut));
          while (suf > 0 && odd().some((x) => x.open)) { const k = po.slice(po.length - suf).indexOf(shut); if (k < 0 || k > 40) break; suf -= k + 1; }
          while (pre > 0 && odd().some((x) => x.shut)) { const k = po.lastIndexOf(open, pre - 1); if (k < 0 || pre - k > 40) break; pre = k; }
        }
        const quote = po.slice(pre, po.length - suf), text = pn.slice(pre, pn.length - suf);
        if (quote || text) {
          const whole = apart && po.trim() && pn.trim() && alike(po, pn) < 0.4;
          if (quote.includes(ATOM) || text.includes(ATOM) || whole) {
            out.push({ kind: "del", key: keyFor(o), blockText: po.slice(0, 200), hint: oi });
            adds.push(n);
            flushAdds(oi);
            // (a line rewritten whole is one change: its words out and the new ones in, together)
            if (whole) out.push({ kind: "group", parts: out.splice(-2) });
          } else out.push({ kind: "text", ...anchorIn(a, oi, pre, po.length - suf), text });
        }
      } else if (cells && o?.type === "table" && n?.type === "table" && (tp = tableParts(a, oi, o, n, spliceRuns, apart ? 300 : 30))) {
        flushAdds(oi - 1);
        out.push(...tp);
      } else if (apart && o?.type === "table" && n?.type === "table") {
        // (a table that only comes right whole is one change, not one with the lines beside it)
        flushAdds(oi - 1);
        out.push({ kind: "del", key: keyFor(o), blockText: wordsFor(o).slice(0, 200), hint: oi });
        adds.push(n); flushAdds(oi);
        out.push({ kind: "group", parts: out.splice(-2) });
      } else if (o && n && artSwap(o, n)) {
        // A chart or a diagram changed: taken out and put in again for whoever doesn't know better, with what changed in it
        // for who does, so accepting it keeps what the person changed in the block since.
        flushAdds(oi - 1);
        out.push({ kind: "del", key: keyFor(o), blockText: wordsFor(o).slice(0, 200), hint: oi, swap: artSwap(o, n, a, oi) });
        adds.push(n); flushAdds(oi);
        out[out.length - 1].swapped = true;
      } else {
        if (o) { flushAdds(oi - 1); out.push({ kind: "del", key: keyFor(o), blockText: wordsFor(o).slice(0, 200), hint: oi, ...(o.type === "pending" ? { pending: o.intent } : {}) }); }
        if (n) adds.push(n);
      }
    }
    flushAdds(i + olds.length - 1);
    // (apart: lines taken out and lines put in where none reads like another are one change, together: which went for
    // which can't be told, and taking one half alone would lose or double words)
    if (apart) {
      const plainPart = (x) => (x.kind === "del" && !x.swap && !x.swapped) || (x.kind === "add" && !x.end);
      for (let k = gapAt; k < out.length; k++) {
        let e = k;
        while (e < out.length && plainPart(out[e])) e++;
        const run = out.slice(k, e);
        if (run.length > 1 && run.some((x) => x.kind === "del") && run.some((x) => x.kind === "add")) out.splice(k, run.length, { kind: "group", parts: run });
      }
    }
    i = pi + 1; j = pj + 1;
  }
  return out;
}

// An agent's edits as suggestions: one per edit that changes the words, each made on md as it is now.
export function suggestionsForEdits(md, edits) {
  if (!Array.isArray(edits) || !edits.length) throw new EditError("edits is a list with at least one edit");
  md = String(md ?? "");
  const out = [];
  edits.forEach((e, k) => {
    let next;
    // (Accepted later, it would put back the section's words as they were when it was suggested.)
    if (e && typeof e === "object" && "move_section" in e) throw new EditError("a move can't be a suggestion: the user may change the section's words before they accept it. Ask them, then move it with edit_doc");
    try { next = applyEdit(md, e); } catch (err) {
      if (!(err instanceof EditError) || edits.length < 2) throw err;
      throw new EditError(`edit ${k + 1}: ${err.message}${k ? "; each suggestion is made on the tab as it is now, so an edit can't change what another edit in the same call adds" : ""}`);
    }
    const all = suggestionsFor(md, next, { cells: true });
    // Appended blocks stay at the end, even when the block they followed goes.
    if ("append" in e && all.length === 1 && all[0].kind === "add") all[0].end = true;
    // What changed in a table stands on its own, cell by cell, row by row: another suggestion on the same table is then
    // kept or left beside it.
    const found = all.filter((p) => !ofTable(p));
    if (found.length) out.push(found.length === 1 ? found[0] : { kind: "group", parts: found });
    out.push(...all.filter(ofTable));
  });
  return out;
}

// plains (plainsOf, blocks unchanged since): each block's key and words worked out once for all the suggestions placed.
function findBlock(blocks, key, hint, text, plains = null) {
  const keys = plains ? (plains.keys ||= blocks.map(keyFor)) : null;
  let best = -1, dist = Infinity;
  blocks.forEach((b, bi) => {
    if ((keys ? keys[bi] : keyFor(b)) !== key && (!isArt(b) || blockKey(b) !== key)) return;
    const d = Math.abs(bi - (hint ?? bi));
    if (d < dist) { best = bi; dist = d; }
  });
  if (best < 0 && text) {
    const words = plains ? (plains.words ||= blocks.map((b) => wordsFor(b).slice(0, 200))) : null;
    best = words ? words.indexOf(text) : blocks.findIndex((b) => wordsFor(b).slice(0, 200) === text);
  }
  return best;
}

// The block a suggestion takes out. A table only as it was: known by its first words alone, a figure further down that
// was changed since would go with it, and the table put in its place has the old one. (A Word file's keeps 20,000 letters.)
function delAt(blocks, s, plains = null) {
  const own = ownLine(blocks, s, plains), key = String(s.key || "");
  if (own === null) return -1;
  const bi = own === undefined ? findBlock(blocks, s.key, s.hint, s.blockText, plains) : findBlock([blocks[own]], s.key, 0, s.blockText) < 0 ? -1 : own;
  if (bi < 0 || blocks[bi].type !== "table") return bi;
  const now = keyFor(blocks[bi]);
  return now === key || (key.length === 20000 && now.startsWith(key)) ? bi : -1;
}

const LOST = "it can't be told any more which line this suggestion is for: that line was taken out, or changed along with one like it";

// Apply a suggestion to blocks (changed in place). Throws EditError when its words are gone.
// others: the doc's other suggestions, those on the same table kept with what they are on (doc-table-edits.js).
export function acceptInto(blocks, s, others = []) {
  if (ofTable(s)) return acceptTable(blocks, s, spliceRuns, (m) => new EditError(m), others);
  if (s.kind === "text") {
    const at = locateSg(blocks, s);
    if (!at) throw new EditError(lostLine(s) != null ? LOST : "the words this suggestion changes are no longer there");
    const b = blocks[at.bi];
    const whole = at.start === 0 && at.end === plainOf(b).length && !s.text && s.quote;
    if (whole && s.block) blocks.splice(at.bi, 1);
    else {
      b.inl = spliceRuns(b.inl, at.start, at.end, at.text ?? s.text ?? "");
      b.raw = null; b.dirty = true;
    }
    return blocks;
  }
  if (s.kind === "del") {
    const bi = delAt(blocks, s);
    if (bi < 0) throw new EditError(lostLine(s) != null ? LOST : "the block this suggestion removes is no longer there");
    blocks.splice(bi, 1);
    return blocks;
  }
  if (s.kind === "add") {
    const p = placeOf(blocks, s);
    if (!p) throw new EditError(lostLine(s) != null ? LOST : "the block this suggestion adds after is no longer there");
    blocks.splice(p.afterBi + 1, 0, ...parseDoc(s.markdown || "").map((b) => ({ ...b, raw: null, dirty: true })));
    return blocks;
  }
  if (s.kind === "group") {
    // Every part is found on the blocks as they are, then all are applied at once.
    const parts = (Array.isArray(s.parts) ? s.parts : []).filter((p) => p && p.kind !== "group");
    // A chart or a diagram changed (swap): onto the block as it is now; the part that puts it in again is then not needed.
    const swaps = new Map(), done = new Set();
    for (const p of parts) {
      const at = p.swap ? placeOf(blocks, p) : null;
      if (!at?.swap) continue;
      const now = acceptSwap(swaps.get(at.bi) || blocks[at.bi], p.swap);
      if (!now) throw new EditError("too much of this block changed since the suggestion was made to put the two together");
      swaps.set(at.bi, now);
      done.add(p); for (const q of parts) if (q.swapped && q.markdown === p.swap.text) done.add(q);
    }
    const placed = parts.filter((p) => !done.has(p)).map((p) => ({ p, at: placeOf(blocks, p) }));
    if (!placed.length && swaps.size) { for (const [bi, b] of swaps) blocks[bi] = b; return blocks; }
    if (!placed.length || placed.some((x) => !x.at)) throw new EditError(lostLine(s) != null ? LOST : "some of the words this suggestion changes are no longer there");
    const dels = new Set(), texts = new Map(), adds = new Map();
    const list = (m, k) => { if (!m.has(k)) m.set(k, []); return m.get(k); };
    for (const { p, at } of placed) {
      if (p.kind === "text") list(texts, at.bi).push({ p, at });
      else if (p.kind === "del") dels.add(at.bi);
      else if (p.kind === "add") list(adds, at.afterBi).push(p);
    }
    const out = [];
    const addAfter = (k) => { for (const p of adds.get(k) || []) out.push(...parseDoc(p.markdown || "").map((b) => ({ ...b, raw: null, dirty: true }))); };
    addAfter(-1);
    blocks.forEach((b, bi) => {
      if (swaps.has(bi)) out.push(swaps.get(bi));
      else if (!dels.has(bi)) {
        for (const { p, at } of (texts.get(bi) || []).sort((x, y) => y.at.start - x.at.start)) {
          b.inl = spliceRuns(b.inl, at.start, at.end, p.text || "");
          b.raw = null; b.dirty = true;
        }
        out.push(b);
      }
      addAfter(bi);
    });
    blocks.splice(0, blocks.length, ...out);
    return blocks;
  }
  throw new EditError(`unknown suggestion kind ${s.kind}`);
}

// Where a suggestion shows: {bi, start, end} for text, {bi} for del, {afterBi} for add (-1: the top), or null.
// A suggestion's words where they still stand: whole words as they were (a letter or digit joined on is another word:
// "9" in "19", "Jan" in "Janneke"), with the words on at least one side as they were. Where someone changed them since
// (he made 9% 19%, she 21%), the words that stand between the same words before and after now are its place, marked
// moved: it can't be taken as sure, and taken by hand it puts its words in place of those (21%, never 121%).
// (figures written with a space in them are one figure too: 1 250, 9:30 am, 25 Dec 2026 and Dec 25, 2026)
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?", DAY = "\\d{1,2}(?:st|nd|rd|th|\\.)?";
const SPACED = new RegExp(`(?<![\\d.,])\\d{1,3}(?:[ \u00a0\u2009\u202f]\\d{3})+(?!\\d)(?:[.,]\\d+)?|\\b\\d{1,2}(?:[:.]\\d{2})?[ \u00a0]?[ap]\\.?m\\b|\\b${DAY} (?:\\p{L}{3,12}\\.? \\d{4}\\b|${MONTH})|\\b(?:\\p{L}{3,12}\\.? ${DAY}, \\d{4}\\b|${MONTH} ${DAY}(?!\\d))`, "giu");
const spaced = (t, i, j) => { const o = Math.max(0, i - 40); for (const m of t.slice(o, j + 40).matchAll(SPACED)) { const a = o + m.index, z = a + m[0].length; if (a < j && z > i) return [Math.min(i, a), Math.max(j, z)]; } return [i, j]; };
// A suggestion's own line. The server follows it through every save (lib/docs.mjs follow) and keeps its number (hint) and
// its words as they were then (line), or that it can't be told any more which line it is (lost: its words when it last
// could be). The line's number; null: it can't be told, and it waits (never put on another line that reads like it, which
// would change what nobody asked); undefined: not followed so far, so it is found by its words.
// o: a suggestion, or what an "add" comes after.
export function ownLine(blocks, o, plains = null) {
  if (typeof o?.lost === "string") return null;
  if (typeof o?.line !== "string") return undefined;
  const words = plains ? (plains.words ||= blocks.map((b) => lineWords(b))) : null, w = (bi) => (words ? words[bi] : lineWords(blocks[bi]));
  const h = Number.isInteger(o.hint) ? o.hint : -1;
  if (blocks[h] && w(h) === o.line) return h;
  // (a page not saved yet: lines put in over it, or its words being changed)
  for (let d = h < 0 ? 0 : 1; d < Math.max(blocks.length - h, h + 1); d++) for (const bi of [h - d, h + d]) if (blocks[bi] && w(bi) === o.line) return bi;
  if (h < 0) return null;
  // (the empty lines a page has and the file doesn't put it a few further down)
  let best = -1, top = 0, next = 0;
  for (let bi = Math.max(0, h - 20); bi < Math.min(blocks.length, h + 21); bi++) { const k = alike(w(bi), o.line); if (k > top) { next = top; top = k; best = bi; } else if (k > next) next = k; }
  return top >= 0.5 && top - next >= 0.15 ? best : null;
}
// The words of the line a suggestion was for, where that line (one of them, for a group) can't be told any more; else null.
export function lostLine(s) {
  if (s?.kind === "group") { for (const p of s.parts || []) { const l = lostLine(p); if (l != null) return l; } return null; }
  const o = s?.kind === "add" ? (s.end ? null : s.after) : s;
  return typeof o?.lost === "string" ? o.lost : null;
}

function locateSg(blocks, s, plains = null) {
  const own = ownLine(blocks, s, plains);
  if (own === null) return null;
  const known = own !== undefined, h = known ? own : s.hint;
  const at = known ? locate(blocks, { ...s, hint: own }, false, plains, own) : locate(blocks, s, false, plains);
  const q = s.quote || "";
  if (!q || at?.cell) return at;
  // The word or number its words are in, then and now ("1.250", "9:30": with what stands inside a number).
  const tok = (t, i, j) => {
    const inNum = (k) => /[.,:/]/.test(t[k]) && /\d/.test(t[k - 1] || "") && /\d/.test(t[k + 1] || "");
    while (i > 0 && (isWordCh(t[i - 1]) || inNum(i - 1))) i--;
    while (j < t.length && (isWordCh(t[j]) || inNum(j))) j++;
    return [i, j];
  };
  // (the word or number of its words without the spaces round them: "12 " struck is the figure 12, not 12 and the word
  // after it, which may be his since)
  const b = s.before || "", a = s.after || "", was = b + q + a, ls = q.length - q.trimStart().length, ts = q.length - q.trimEnd().length;
  if (ls + ts >= q.length) return at;
  const q0 = b.length + ls, q1 = b.length + q.length - ts, [w0, w1] = tok(was, q0, q1);
  const whole = w0 === q0 && w1 === q1 || /\d/.test(was.slice(w0, w1));
  const c0 = Math.min(w0, b.length), c1 = Math.max(w1, b.length + q.length);
  const hers = was.slice(c0, b.length) + (s.text || "") + was.slice(b.length + q.length, c1);
  if (!at) {
    // Its words aren't there any more: a word or figure changed since (1.250 he made 1.350) is found as the one word or
    // figure between the same words before and after as then, once in its line (else once in the doc).
    const pre = was.slice(0, c0), post = was.slice(c1), lead = was.slice(c0, w0), trail = was.slice(w1, c1);
    if (!whole || /\s/.test(was.slice(w0, w1)) || pre.length + post.length < 6 || s.kind !== "text") return null;
    const find = (bi) => {
      const p = plains ? plains[bi] ?? plainOf(blocks[bi]) : plainOf(blocks[bi]), out = [];
      if (typeof p !== "string") return out;
      for (let i = pre ? p.indexOf(pre) : 0; i >= 0; i = pre ? p.indexOf(pre, i + 1) : -1) {
        const k = i + pre.length, t = k + lead.length, [t0, t1] = tok(p, t, t), e = t1 + trail.length;
        if (p.startsWith(lead, k) && t0 === t && t1 > t && p.startsWith(trail, t1) && p.startsWith(post, e) && (post || e === p.length)) out.push({ bi, start: k, end: e, text: hers, moved: true });
        if (!pre) break;
      }
      return out;
    };
    const here = Number.isInteger(h) && blocks[h] ? find(h) : [];
    if (here.length === 1) return here[0];
    if (here.length > 1 || known) return null;
    const all = blocks.flatMap((_, bi) => (bi === h ? [] : find(bi)));
    return all.length === 1 ? all[0] : null;
  }
  const p = plains ? plains[at.bi] ?? plainOf(blocks[at.bi]) : plainOf(blocks[at.bi]);
  const [n0, n1] = tok(p, at.start + ls, at.end - ts);
  // (only for words that were a whole word, or a figure: letters struck inside a word next to letters put in beside
  // them, by the same person, are one change of that word)
  const joined = whole && was.slice(w0, w1) !== p.slice(n0, n1);
  // his word or number now, in place of hers whole: "19" becomes "21", "1.300" becomes "350"
  if (joined) return { ...at, start: Math.min(n0, at.start), end: Math.max(n1, at.end), text: hers, moved: true };
  // the same for one written with a space: 1 250 he made 2 250 is never 2 300
  const [f0, f1] = spaced(was, w0, w1), [m0, m1] = f0 < c0 || f1 > c1 ? spaced(p, n0, n1) : [0, 0];
  if (m1 && was.slice(f0, f1) !== p.slice(m0, m1)) return { ...at, start: Math.min(m0, at.start), end: Math.max(m1, at.end), text: was.slice(Math.min(f0, c0), c0) + hers + was.slice(c1, Math.max(f1, c1)), moved: true };
  const need = (x) => Math.min(4, x.length);
  const loose = b.length >= 4 && a.length >= 4 && suffixMatch(p.slice(0, at.start), b) < need(b) && prefixMatch(p.slice(at.end), a) < need(a);
  if (!loose) return at;
  // Found only by its own words, the words around them not as then ("12" of "12 bulbs" for the "12" of "Order 12 lamps"
  // he made 14): the words between the same words before and after as then, in its line. Where its own words still
  // stand there whole (he wrote more round them), those, and his words stay.
  const k = p.indexOf(b);
  if (k >= 0) {
    const start = k + b.length, end = p.indexOf(a, start);
    if (end > start && end - start <= q.length + 40) {
      for (let x = p.indexOf(q, start); x >= 0 && x + q.length <= end; x = p.indexOf(q, x + 1)) {
        const [y0, y1] = tok(p, x + ls, x + q.length - ts);
        if (y0 === x + ls && y1 === x + q.length - ts) return { ...at, start: x, end: x + q.length };
      }
      return { ...at, start, end, moved: true };
    }
  }
  return at;
}

// Where a suggestion's own words aren't there as it was made (the very word or figure it changes was changed since, 870
// for its 900): the words there now, else null. Put in over those only when the person asks it so (Accept on its card,
// which says what is there now); never by Accept all, and the server refuses it otherwise.
export function overWords(blocks, s, plains = null) {
  if (ofTable(s)) { const at = placeOf(blocks, s, plains); return at?.moved ? wordsAt(blocks, at) : null; }
  if (s.kind === "group") { for (const p of s.parts || []) { const w = overWords(blocks, p, plains); if (w != null) return w; } return null; }
  if (s.kind !== "text") return null;
  const at = locateSg(blocks, s, plains);
  if (!at || !blocks[at.bi]) return null;
  const p = plains ? plains[at.bi] ?? plainOf(blocks[at.bi]) : plainOf(blocks[at.bi]);
  // (words that stood twice in its line, found where the words round them aren't the ones it had: maybe the other one)
  if (!at.moved) {
    if (!(standsIn(s.blockText || "", s.quote).length > 1 || standsIn(`${s.before || ""}${s.quote}${s.after || ""}`, s.quote).length > 1)) return null;
    const b = s.before || "", a = s.after || "";
    if (p.slice(Math.max(0, at.start - b.length), at.start) === b && p.slice(at.end, at.end + a.length) === a) return null;
  }
  return p.slice(at.start, at.end).trim();
}

// Where words stand in a line (as whole words when they begin and end with letters or figures: "900", not the 900 of
// "1900"): their starts.
export function standsIn(t, q) {
  q = String(q || "").trim();
  const out = [];
  if (!q || !t) return out;
  const wordy = isWordCh(q[0]) && isWordCh(q[q.length - 1]);
  for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + 1)) if (!wordy || (!isWordCh(t[i - 1]) && !isWordCh(t[i + q.length]))) out.push(i);
  return out;
}

// A change whose words stand more than once in its line, as the line was when it was made or as it is now: which one
// it was can't be told for sure (he may have changed the one it changes, and the other is left). Returns how many times
// and where ("after “pay”", "at the start"), or null.
export function twiceIn(blocks, s) {
  if (s.kind !== "text" || ofTable(s) || !String(s.quote || "").trim()) return null;
  const was = s.blockText || "", ctx = `${s.before || ""}${s.quote}${s.after || ""}`;
  const at = locateSg(blocks, s), now = at && blocks[at.bi] ? plainOf(blocks[at.bi]) : "";
  const nNow = standsIn(now, s.quote), nWas = standsIn(was, s.quote), nCtx = standsIn(ctx, s.quote);
  const n = Math.max(nNow.length, nWas.length, nCtx.length);
  if (n < 2) return null;
  const [line, starts] = nNow.length > 1 ? [now, nNow] : nWas.length > 1 ? [was, nWas] : [ctx, nCtx];
  const places = starts.map((i) => { const w = line.slice(0, i).trim().split(/\s+/).slice(-2).join(" "); return w ? `after “${w}”` : "at the start"; });
  return { n, places };
}

export function placeOf(blocks, s, plains = null) {
  if (ofTable(s)) return tablePlace(blocks, s, plains ? (plains.tables ||= new Map()) : undefined);
  if (s.kind === "text") return locateSg(blocks, s, plains);
  if (s.kind === "del") {
    const was = s.swap && locateArt(blocks, s.swap);
    if (was) return { bi: was.bi, swap: true };
    const bi = delAt(blocks, s, plains);
    return bi < 0 ? null : { bi };
  }
  if (s.kind === "add") {
    if (s.end) return { afterBi: blocks.length - 1 };          // appended: at the end, whatever is last now
    if (!s.after) return { afterBi: -1 };
    const own = ownLine(blocks, s.after, plains);
    if (own === null) return null;
    const bi = own ?? findBlock(blocks, s.after.key, s.after.hint, s.after.text, plains);
    return bi < 0 ? null : { afterBi: bi };
  }
  if (s.kind === "group") {
    // Where its first part still is.
    for (const p of s.parts || []) { if (p?.kind === "group") continue; const at = placeOf(blocks, p, plains); if (at) return at; }
    return null;
  }
  return null;
}

// Whether a suggestion is where it says beyond doubt: its words with the words around them as they were, a block by its
// own Markdown, a table's cell or row by its words. False when it was found only by its likeness, or not at all (lib/
// docx-in.mjs marks such a one from a Word file unsure: shown with what is there now and what came, left by Accept all).
export function surePlace(blocks, s) {
  if (ofTable(s)) return (s.kind === "group" ? s.parts : [s]).every((p) => { const at = placeOf(blocks, p); return !!at && !at.moved && !at.loose; });
  if (s.kind === "group") return (s.parts || []).every((p) => surePlace(blocks, p));
  const at = placeOf(blocks, s);
  if (!at) return false;
  const exact = (p, start, end) => { const b = s.before || "", a = s.after || ""; return start >= b.length && p.slice(start - b.length, start) === b && p.slice(start, end) === (s.quote || "") && p.slice(end, end + a.length) === a; };
  if (s.kind === "text") return exact(plainOf(blocks[at.bi]), at.start, at.end);
  if (s.kind === "del") return !!at.swap || keyFor(blocks[at.bi]) === s.key;
  if (s.kind === "add") return !s.after || !!s.end || (at.afterBi >= 0 && keyFor(blocks[at.afterBi]) === s.after.key);
  return true;
}

// Suggesting over selected words: what becomes of the person's own suggestions in the line when the words from point a to
// point f go and text comes in their place. mine: [{s, at: {start, end}}], their text suggestions in this line with where
// they are. A point is {off, ins, insOff, past}: off in the doc's words, ins and insOff inside a suggestion's words, past
// the suggestions whose words it stands after at the same off (true: all of them).
// Their own suggested words in between go for good and the doc's words are struck, as one suggestion together with the
// parts of their suggestions left at both ends. join: also the struck words right beside (one letter after another).
// Returns {start, end, text, caret, used}: the one suggestion that replaces the used ones (start to end struck, text in
// their place, the caret that far into text); null when there is nothing to take out (someone else's suggested words).
export function suggestSpan(mine, a, f, text = "", join = false) {
  const before = (p, s, e) => (p.ins === s.id ? p.insOff : p.off !== e ? (p.off > e ? s.text.length : 0) : p.past === true || p.past?.includes(s.id) ? s.text.length : 0);
  const list = [...mine].sort((x, y) => x.at.end - y.at.end), cut = (x) => { const n0 = before(a, x.s, x.at.end); return [n0, Math.max(n0, before(f, x.s, x.at.end))]; };
  let start = a.off, end = f.off;
  const took = new Set();
  // One more may stretch the struck words over another: words added in the middle of them go along in the same one (on
  // their own they'd have no place left once these are accepted).
  for (let more = true; more;) {
    more = false;
    for (const x of list) {
      if (took.has(x)) continue;
      const { s, at } = x, [n0, n1] = cut(x);
      const over = s.quote && (join ? at.start <= f.off && at.end >= a.off : Math.max(at.start, a.off) < Math.min(at.end, f.off));
      if (n1 === n0 && !over && !(text && a.ins === s.id) && !(start < at.end && at.end < end)) continue;
      took.add(x); more = true;
      start = Math.min(start, at.start); end = Math.max(end, at.end);
    }
  }
  let head = "", tail = "";
  const used = list.filter((x) => took.has(x)).map((x) => { const [n0, n1] = cut(x); head += x.s.text.slice(0, n0); tail += x.s.text.slice(n1); return x.s; });
  if (!used.length && end <= start && !text) return null;
  return { start, end, text: head + text + tail, caret: head.length + text.length, used };
}

// What a suggestion does, for its card: [label, words] pairs in reading order. A replacement names both the words it
// removes and the words it adds; added blocks keep a line break between them, never run together.
export function sgParts(s) {
  if (s.kind === "group") return (s.parts || []).flatMap((p) => (p.swap ? swapParts(p.swap) : p.swapped ? [] : sgParts(p)));
  if (ofTable(s)) return tableCard(s);
  if (s.kind === "text") return [...(s.quote ? [["Delete", s.quote]] : []), ...(s.text ? [["Add", s.text]] : [])];
  if (s.kind === "add") {
    // (a tab a line begins or ends with stays: it is part of how the line lines up)
    const edges = (t) => String(t).replace(/^[^\S\t]+|[^\S\t]+$/g, "");
    const words = parseDoc(s.markdown || "").map((b) => edges(b.inl ? readText(b.inl) : isArt(b) ? artName(b) : plainOf(b))).filter((t) => t.trim()).join("\n");
    return [["Add", words || (s.markdown || "").trim()]];
  }
  if (s.pending != null) return [["Take out placeholder", s.pending]];
  return [["Delete", s.blockText || ""]];
}

// A suggestion in words, for the agent: replace “a” with “b”, add blocks, delete a block; a group's parts in turn.
export function describeSuggestion(s) {
  if (s.unsure || s.untracked) return `${s.unsure ? `(from Word; ${s.why ? s.why.replace(/[.:].*$/, "").toLowerCase() : "its words changed here since it went"}: the user looks first) ` : "(changed in Word without tracking) "}${describeSuggestion({ ...s, unsure: false, untracked: false })}`;
  if (s.kind === "group" && !ofTable(s)) return (s.parts || []).filter((p) => !p.swapped).map((p) => (p.swap ? swapText(p.swap) : describeSuggestion(p))).join("; ");
  if (ofTable(s)) return describeTable(s);
  if (s.kind === "text") return s.quote && s.text ? `replace “${s.quote}” with “${s.text}”` : s.quote ? `delete “${s.quote}”` : `add “${s.text}”`;
  if (s.kind === "add") return `add blocks:\n${s.markdown}`;
  if (s.pending != null) return `take out the placeholder “${s.pending}”`;
  return `delete the block “${s.blockText}”`;
}

// The heading a block sits under, in words.
export function sectionOf(blocks, bi) {
  for (let k = bi; k >= 0; k--) if (/^h[1-6]$/.test(blocks[k]?.type)) return readText(blocks[k].inl).trim();
  return null;
}

// What became different from one text to another, a line for each place, for someone who knows the first: {said: [lines],
// more: how many places were left out}. A place is named by its section and the first words of its paragraph.
export function changesSaid(oldMd, newMd, max = 6) {
  const was = parseDoc(oldMd), cut = (s, n) => { s = String(s).replace(new RegExp(ATOM, "g"), "").replace(/\s+/g, " ").trim(); return Array.from(s).length > n ? Array.from(s).slice(0, n - 1).join("").trimEnd() + "…" : s; };
  const out = [], found = suggestionsFor(oldMd, newMd);
  const heading = (bi) => /^h[1-6]$/.test(was[bi]?.type), under = (bi) => { const h = sectionOf(was, bi); return h ? `under “${cut(h, 60)}”` : "at the top"; };
  const words = (b) => cut(b.rows ? b.rows.map((r) => r.map(readText).join(" | ")).join(" / ") : isArt(b) ? `${b.type} ${artName(b)}` : b.inl ? readText(b.inl) : b.type === "image" ? `a picture, ${b.alt || b.src}` : plainOf(b) || (b.type === "divider" ? "a line" : b.type), 200);
  for (let i = 0; i < found.length; i++) {
    const s = found[i], next = found[i + 1];
    if (s.swapped) continue;
    if (s.kind === "text") {
      const at = heading(s.hint) ? `the heading “${cut(s.blockText, 60)}”` : `${under(s.hint)}, “${cut(s.blockText, 50)}”`;
      out.push(`${at}: ${s.quote.trim() && s.text.trim() ? `“${cut(s.quote, 80)}” is now “${cut(s.text, 200)}”` : s.text.trim() ? `added “${cut(s.text, 200)}”` : `took out “${cut(s.quote, 120)}”`}`);
    } else if (s.kind === "del") {
      const b = was[s.hint], to = next?.kind === "add" && next.after?.hint === s.hint ? parseDoc(next.markdown) : [];
      if (s.swap) out.push(`${under(s.hint)}: ${swapText(s.swap)}`);
      else if (b.rows && to[0]?.rows) {
        // A table: only its rows that are new or other ones.
        const line = (r) => r.map(readText).join(" | "), had = new Set(b.rows.map(line)), has = new Set(to[0].rows.map(line));
        const fresh = to[0].rows.map(line).filter((l) => !had.has(l)), gone = [...had].filter((l) => !has.has(l));
        out.push(`${under(s.hint)}, the table: ${fresh.length ? `now has ${fresh.slice(0, 3).map((l) => `“${cut(l, 120)}”`).join(", ")}${fresh.length > 3 ? ` and ${fresh.length - 3} more rows` : ""}` : gone.length ? `without ${gone.slice(0, 3).map((l) => `“${cut(l, 80)}”`).join(", ")}` : "set out another way"}`);
        if (to.length === 1) i++; else found[i + 1] = { ...next, markdown: serializeDoc(to.slice(1)) };
      } else out.push(`${under(s.hint)}: took out ${heading(s.hint) ? "the heading " : ""}“${words(b)}”`);
    } else for (const b of parseDoc(s.markdown)) out.push(`${s.after ? under(s.after.hint) : "at the top"}: new “${words(b)}”`);
  }
  return { said: out.slice(0, max), more: Math.max(0, out.length - max) };
}

export { plainRuns };
