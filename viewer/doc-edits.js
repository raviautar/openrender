// OpenRender docs: changing a doc. Shared by the page, the server and the tests; no DOM.
//
//   runs        slice, splice and mark stretches of a block's text by plain offsets (an atom counts as one)
//   lcs, merge3 three-way merge at block level: a page whose save was refused (409) applies its block changes since
//               its base onto the latest; when both sides changed the same blocks, both are kept and flagged
//   applyEdits  an agent's targeted edits on a tab's Markdown: {find, replace}, {after_heading, insert},
//               {replace_section, markdown}, {append}
//   suggestions edits as suggestions the person accepts or rejects, anchored by the words around them
//   locate      where quoted words are now: comments and suggestions keep the tab, the words and a little text
//               before and after, so they survive edits around them

import { parseDoc, serializeDoc, blockKey, plainOf, plainRuns, normRuns, runMarks, readText, ATOM, TEXT_TYPES } from "./doc-md.js";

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

// Replace [a, b) with ins (runs, or text that takes the marks of the character before a, else after).
export function spliceRuns(runs, a, b, ins = []) {
  const rs = (runs || []).map((r) => ({ ...r }));
  const len = plainRuns(rs).length;
  a = Math.max(0, Math.min(a, len)); b = Math.max(a, Math.min(b, len));
  if (typeof ins === "string") {
    const m = marksAt(rs, a, a === b);
    ins = ins ? [{ ...m, text: ins }] : [];
  }
  const i = splitAt(rs, a);
  const j = splitAt(rs, b);
  rs.splice(i, j - i, ...ins.map((r) => ({ ...r })));
  return normRuns(rs);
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

// ---------- longest common subsequence of two key lists: [[i, j], ...]

export function lcs(a, b) {
  const pairs = [];
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) { pairs.push([s, s]); s++; }
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const A = a.slice(s, a.length - e), B = b.slice(s, b.length - e);
  const n = A.length, m = B.length;
  if (n && m) {
    if (n * m > 4e6) {
      // Too big to compare every pair: match equal keys in order.
      let j = 0;
      for (let i = 0; i < n && j < m; i++) {
        const k = B.indexOf(A[i], j);
        if (k >= 0) { pairs.push([s + i, s + k]); j = k + 1; }
      }
    } else {
      const W = m + 1;
      const t = new Uint32Array((n + 1) * W);
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
        t[i * W + j] = A[i] === B[j] ? t[(i + 1) * W + j + 1] + 1 : Math.max(t[(i + 1) * W + j], t[i * W + j + 1]);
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

// ---------- three-way merge of block lists

// base, mine, theirs: block lists. Returns {blocks, conflicts: blocks of theirs kept beside mine}. Blocks from mine
// are the same objects, so an editor keeps them (and the caret in them).
export function merge3(base, mine, theirs, key = blockKey) {
  const kb = base.map(key), km = mine.map(key), kt = theirs.map(key);
  const pm = new Map(lcs(kb, km)), pt = new Map(lcs(kb, kt));
  const out = [], conflicts = [];
  let bi = 0, mi = 0, ti = 0;
  const same = (x, xa, xb, y, ya, yb) => xb - xa === yb - ya && x.slice(xa, xb).every((k, n) => k === y[ya + n]);
  const stable = [];
  for (let k = 0; k < base.length; k++) if (pm.has(k) && pt.has(k)) stable.push(k);
  stable.push(base.length);
  let lastM = -1, lastT = -1;
  for (const k of stable) {
    const m = k < base.length ? pm.get(k) : mine.length;
    const t = k < base.length ? pt.get(k) : theirs.length;
    if (m <= lastM || t <= lastT) continue;          // not in order on both sides: leave it to the next stable point
    const M = mine.slice(mi, m), T = theirs.slice(ti, t);
    if (same(km, mi, m, kb, bi, k)) out.push(...T);
    else if (same(kt, ti, t, kb, bi, k)) out.push(...M);
    else if (same(km, mi, m, kt, ti, t)) out.push(...M);
    else {
      // Both sides changed the same blocks: their words merge when they changed different words (two windows typing
      // in one paragraph); only the same words changed both ways keep both blocks, one under the other.
      const merged = key === blockKey ? mergeBlocks(base.slice(bi, k), M, T) : null;
      if (merged) out.push(...merged);
      else { out.push(...M, ...T); conflicts.push(...T); }
    }
    if (k < base.length) out.push(mine[m]);
    bi = k + 1; mi = m + 1; ti = t + 1;
    lastM = m; lastT = t;
  }
  return { blocks: out, conflicts };
}

// Blocks changed on both sides, one for one: each merged word by word, as mine with its id kept; null when they don't
// pair up or the same words were changed both ways.
function mergeBlocks(base, mine, theirs) {
  if (base.length !== mine.length || base.length !== theirs.length) return null;
  const out = [];
  for (let i = 0; i < base.length; i++) {
    const b = base[i], m = mine[i], t = theirs[i];
    if (!TEXT_TYPES.includes(m.type) || b.type !== m.type || t.type !== m.type || (b.indent || 0) !== (m.indent || 0) || (t.indent || 0) !== (m.indent || 0)) return null;
    const md = (x) => serializeDoc([{ ...x, indent: 0, raw: null }]);
    const text = mergeText(md(b), md(m), md(t));
    if (text == null) return null;
    const p = parseDoc(text);
    if (p.length !== 1 || p[0].type !== m.type) return null;
    out.push(text === md(m) ? m : { ...m, ...p[0], id: m.id, indent: m.indent || 0, raw: null, dirty: true });
  }
  return out;
}

// Three-way merge of a text, character by character: what each side changed since base, both applied. Words both
// sides added at the same place go theirs first (they were saved first). Null when both changed the same words.
export function mergeText(base, mine, theirs) {
  if (mine === theirs || base === theirs) return mine;
  if (base === mine) return theirs;
  const b = [...base], m = [...mine], t = [...theirs];
  if (b.length * Math.max(m.length, t.length) > 4e6) return null;
  const pm = new Map(lcs(b, m)), pt = new Map(lcs(b, t));
  let out = "", bi = 0, mi = 0, ti = 0;
  for (let k = 0; k <= b.length; k++) {
    if (k < b.length && !(pm.has(k) && pt.has(k))) continue;
    const me = k < b.length ? pm.get(k) : m.length, te = k < b.length ? pt.get(k) : t.length;
    const B = b.slice(bi, k).join(""), M = m.slice(mi, me).join(""), T = t.slice(ti, te).join("");
    if (M === B) out += T;
    else if (T === B || M === T) out += M;
    else if (!B) out += T + M;
    else return null;
    if (k < b.length) out += b[k];
    bi = k + 1; mi = me + 1; ti = te + 1;
  }
  return out;
}

// Where an offset in one text is in another, after edits around it: just after the last character before it that
// both still share.
export function mapOffset(from, to, off) {
  let at = 0;
  for (const [i, j] of lcs(from.split(""), to.split(""))) { if (i >= off) break; at = j + 1; }
  return Math.min(at, to.length);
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

const norm = (s) => String(s || "").replace(/^#+\s*/, "").replace(/[\s:]+$/, "").replace(/\s+/g, " ").trim().toLowerCase();

function findHeading(blocks, name) {
  const want = norm(name);
  const hs = blocks.map((b, i) => ({ b, i })).filter(({ b }) => /^h[123]$/.test(b.type));
  let hit = hs.find(({ b }) => norm(readText(b.inl)) === want);
  if (!hit) hit = hs.find(({ b }) => norm(readText(b.inl)).startsWith(want));
  if (!hit) {
    const names = hs.map(({ b }) => JSON.stringify(readText(b.inl).trim())).join(", ");
    throw new EditError(`no heading ${JSON.stringify(String(name))}; the headings are ${names || "none yet"}`);
  }
  return hit.i;
}

function sectionEnd(blocks, h) {
  const lvl = Number(blocks[h].type[1]);
  let j = h + 1;
  while (j < blocks.length && !(/^h[123]$/.test(blocks[j].type) && Number(blocks[j].type[1]) <= lvl)) j++;
  return j;
}

const short = (s) => { s = String(s); return s.length > 60 ? s.slice(0, 57) + "…" : s; };

export function applyEdit(md, e) {
  if (!e || typeof e !== "object") throw new EditError("each edit is an object: {find, replace}, {after_heading, insert}, {replace_section, markdown} or {append}");
  if ("find" in e) {
    const find = String(e.find ?? "");
    if (!find) throw new EditError("find must not be empty");
    if (typeof e.replace !== "string") throw new EditError("replace is needed with find: the new text (\"\" removes it)");
    const n = md.split(find).length - 1;
    if (!n) throw new EditError(`find text not found: ${JSON.stringify(short(find))}; read the tab again (get_doc) and copy the words exactly`);
    if (n > 1 && !e.all) throw new EditError(`find text is there ${n} times: ${JSON.stringify(short(find))}; give more words around it, or all: true`);
    return e.all ? md.split(find).join(e.replace) : md.replace(find, () => e.replace);
  }
  const blocks = parseDoc(md);
  if ("after_heading" in e) {
    if (typeof e.insert !== "string") throw new EditError("insert is needed with after_heading: the Markdown to put under the heading");
    const h = findHeading(blocks, e.after_heading);
    blocks.splice(h + 1, 0, ...parseDoc(e.insert));
    return serializeDoc(blocks);
  }
  if ("replace_section" in e) {
    if (typeof e.markdown !== "string") throw new EditError("markdown is needed with replace_section: the section's new body");
    const h = findHeading(blocks, e.replace_section);
    const end = sectionEnd(blocks, h);
    let neu = parseDoc(e.markdown);
    // The new text may start with the heading itself: then it replaces the heading too.
    const first = neu[0];
    const keepHead = !(first && /^h[123]$/.test(first.type) && norm(readText(first.inl)) === norm(readText(blocks[h].inl)));
    if (!keepHead) blocks.splice(h, end - h, ...neu);
    else blocks.splice(h + 1, end - h - 1, ...neu);
    return serializeDoc(blocks);
  }
  if ("append" in e) {
    if (typeof e.append !== "string") throw new EditError("append is the Markdown to add at the end");
    blocks.push(...parseDoc(e.append));
    return serializeDoc(blocks);
  }
  throw new EditError(`unknown edit ${JSON.stringify(Object.keys(e))}: use {find, replace}, {after_heading, insert}, {replace_section, markdown} or {append}`);
}

export function applyEdits(md, edits) {
  if (!Array.isArray(edits) || !edits.length) throw new EditError("edits is a list with at least one edit");
  let out = String(md ?? "");
  edits.forEach((e, k) => {
    try { out = applyEdit(out, e); } catch (err) {
      if (err instanceof EditError && edits.length > 1) throw new EditError(`edit ${k + 1}: ${err.message}`);
      throw err;
    }
  });
  return out;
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

// Where a comment's words are now: {bi, start, bi2, end}, with end an offset in block bi2 (bi2 === bi in one block),
// or null.
export function locateSpan(blocks, an) {
  if (!an) return null;
  if (!an.to || typeof an.head !== "string") { const at = locate(blocks, an); return at && { bi: at.bi, start: at.start, bi2: at.bi, end: at.end }; }
  const h = locate(blocks, { quote: an.head, before: an.before, after: "", hint: an.hint, blockText: an.blockText });
  if (!h) return null;
  // The last block's words: after the first block, where they start a block, nearest where they were.
  const from = h.bi + 1, gap = Number.isInteger(an.to.hint) && Number.isInteger(an.hint) ? an.to.hint - an.hint : 1;
  const t = locate(blocks.slice(from), { quote: an.to.quote || "", before: "", after: an.to.after, hint: h.bi + gap - from, blockText: an.to.blockText });
  if (!t) return null;
  return { bi: h.bi, start: h.start, bi2: t.bi + from, end: t.end };
}

// Where an anchor's words are now: {bi, start, end} or null.
export function locate(blocks, an) {
  if (!an) return null;
  const quote = an.quote || "", before = an.before || "", after = an.after || "";
  let best = null;
  blocks.forEach((b, bi) => {
    if (!isText(b)) return;
    const p = plainOf(b);
    const near = Number.isInteger(an.hint) ? Math.abs(bi - an.hint) : Infinity;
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
        if (far && quote.trim().length < 16 && ((sb < need(before) && !splitHere) || pa < need(after))) return;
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
  });
  if (!best) return null;
  // An insertion with context needs some of it to match.
  if (!quote && (before || after) && best.score < Math.min(4, before.length + after.length)) return null;
  return best;
}

// ---------- a comment's words through edits, while the page is open

// Where a comment sits, to find it again after the next edit: its lines by id with their words, the line above each, and
// every line there is (so a line a Return made can be told from one that was there).
export function spotOf(blocks, { bi, start, bi2, end }) {
  const above = (k) => (k > 0 ? { id: blocks[k - 1].id, text: plainOf(blocks[k - 1]) } : null);
  return {
    bid: blocks[bi].id, bid2: blocks[bi2].id, start, end, t1: plainOf(blocks[bi]), t2: plainOf(blocks[bi2]),
    up1: above(bi), up2: above(bi2), ids: new Set(blocks.map((b) => b.id)),
  };
}

// What became of a line: {at(x, isEnd): where an offset in its old words is now, as {bi, off}; kept(x0, x1): how many of
// those letters are still there; moved}, or null when the line is gone.
function lineNow(blocks, id, was, up, ids) {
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
    const k = blocks.findIndex((b, i) => i > bi && !ids.has(b.id)), rest = k > 0 ? plainOf(blocks[k]) : "", cut = now.length, from = was.length - rest.length;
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
  const A = lineNow(blocks, spot.bid, spot.t1, spot.up1, spot.ids), B = one ? A : lineNow(blocks, spot.bid2, spot.t2, spot.up2, spot.ids);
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

// The suggestions that turn one Markdown into another: paired blocks that changed become text suggestions; blocks
// only on one side become add or del.
export function suggestionsFor(oldMd, newMd) {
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
      out.push({ kind: "add", after: prev ? { key: blockKey(prev), text: plainOf(prev).slice(0, 200), hint: afterIdx } : null, markdown: serializeDoc(adds.map((x) => ({ ...x, raw: null }))) });
      adds.length = 0;
    };
    // Pair blocks of the same kind that both hold words; the rest are added or removed.
    while (k < olds.length || k < news.length) {
      const o = olds[k], n = news[k];
      const oi = i + k;
      if (o && n && isText(o) && isText(n) && o.type === n.type && (o.indent || 0) === (n.indent || 0)) {
        flushAdds(oi - 1);
        const po = plainOf(o), pn = plainOf(n);
        let pre = prefixMatch(po, pn);
        let suf = Math.min(suffixMatch(po.slice(pre), pn.slice(pre)), po.length - pre, pn.length - pre);
        // Whole words: a change that starts or ends inside a word takes the rest of that word ("run" to "runs" reads
        // as run → runs, not as an added "s").
        if (pre < po.length || pre < pn.length) while (pre > 0 && isWordCh(po[pre - 1]) && (isWordCh(po[pre]) || isWordCh(pn[pre]))) pre--;
        if (po.length - suf > pre || pn.length - suf > pre) while (suf > 0 && isWordCh(po[po.length - suf]) && (isWordCh(po[po.length - suf - 1]) || isWordCh(pn[pn.length - suf - 1]))) suf--;
        const quote = po.slice(pre, po.length - suf), text = pn.slice(pre, pn.length - suf);
        if (quote || text) {
          if (quote.includes(ATOM) || text.includes(ATOM)) {
            out.push({ kind: "del", key: blockKey(o), blockText: po.slice(0, 200), hint: oi });
            adds.push(n);
            flushAdds(oi);
          } else out.push({ kind: "text", ...anchorIn(a, oi, pre, po.length - suf), text });
        }
      } else {
        if (o) { flushAdds(oi - 1); out.push({ kind: "del", key: blockKey(o), blockText: plainOf(o).slice(0, 200), hint: oi }); }
        if (n) adds.push(n);
      }
      k++;
    }
    flushAdds(i + olds.length - 1);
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
    try { next = applyEdit(md, e); } catch (err) {
      if (!(err instanceof EditError) || edits.length < 2) throw err;
      throw new EditError(`edit ${k + 1}: ${err.message}${k ? "; each suggestion is made on the tab as it is now, so an edit can't change what another edit in the same call adds" : ""}`);
    }
    const found = suggestionsFor(md, next);
    // Appended blocks stay at the end, even when the block they followed goes.
    if ("append" in e && found.length === 1 && found[0].kind === "add") found[0].end = true;
    if (found.length) out.push(found.length === 1 ? found[0] : { kind: "group", parts: found });
  });
  return out;
}

function findBlock(blocks, key, hint, text) {
  let best = -1, dist = Infinity;
  blocks.forEach((b, bi) => {
    if (blockKey(b) !== key) return;
    const d = Math.abs(bi - (hint ?? bi));
    if (d < dist) { best = bi; dist = d; }
  });
  if (best < 0 && text) best = blocks.findIndex((b) => plainOf(b).slice(0, 200) === text);
  return best;
}

// Apply a suggestion to blocks (changed in place). Throws EditError when its words are gone.
export function acceptInto(blocks, s) {
  if (s.kind === "text") {
    const at = locate(blocks, s);
    if (!at) throw new EditError("the words this suggestion changes are no longer there");
    const b = blocks[at.bi];
    const whole = at.start === 0 && at.end === plainOf(b).length && !s.text && s.quote;
    if (whole && s.block) blocks.splice(at.bi, 1);
    else {
      b.inl = spliceRuns(b.inl, at.start, at.end, s.text || "");
      b.raw = null; b.dirty = true;
    }
    return blocks;
  }
  if (s.kind === "del") {
    const bi = findBlock(blocks, s.key, s.hint, s.blockText);
    if (bi < 0) throw new EditError("the block this suggestion removes is no longer there");
    blocks.splice(bi, 1);
    return blocks;
  }
  if (s.kind === "add") {
    const p = placeOf(blocks, s);
    if (!p) throw new EditError("the block this suggestion adds after is no longer there");
    blocks.splice(p.afterBi + 1, 0, ...parseDoc(s.markdown || "").map((b) => ({ ...b, raw: null, dirty: true })));
    return blocks;
  }
  if (s.kind === "group") {
    // Every part is found on the blocks as they are, then all are applied at once.
    const parts = (Array.isArray(s.parts) ? s.parts : []).filter((p) => p && p.kind !== "group");
    const placed = parts.map((p) => ({ p, at: placeOf(blocks, p) }));
    if (!placed.length || placed.some((x) => !x.at)) throw new EditError("some of the words this suggestion changes are no longer there");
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
      if (!dels.has(bi)) {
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
export function placeOf(blocks, s) {
  if (s.kind === "text") return locate(blocks, s);
  if (s.kind === "del") { const bi = findBlock(blocks, s.key, s.hint, s.blockText); return bi < 0 ? null : { bi }; }
  if (s.kind === "add") {
    if (s.end) return { afterBi: blocks.length - 1 };          // appended: at the end, whatever is last now
    if (!s.after) return { afterBi: -1 };
    const bi = findBlock(blocks, s.after.key, s.after.hint, s.after.text);
    return bi < 0 ? null : { afterBi: bi };
  }
  if (s.kind === "group") {
    // Where its first part still is.
    for (const p of s.parts || []) { if (p?.kind === "group") continue; const at = placeOf(blocks, p); if (at) return at; }
    return null;
  }
  return null;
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
  const used = [];
  let start = a.off, end = f.off, head = "", tail = "";
  for (const { s, at } of [...mine].sort((x, y) => x.at.end - y.at.end)) {
    const n0 = before(a, s, at.end), n1 = Math.max(n0, before(f, s, at.end));
    const over = s.quote && (join ? at.start <= f.off && at.end >= a.off : Math.max(at.start, a.off) < Math.min(at.end, f.off));
    if (n1 === n0 && !over && !(text && a.ins === s.id)) continue;
    used.push(s);
    start = Math.min(start, at.start); end = Math.max(end, at.end);
    head += s.text.slice(0, n0); tail += s.text.slice(n1);
  }
  if (!used.length && end <= start && !text) return null;
  return { start, end, text: head + text + tail, caret: head.length + text.length, used };
}

// What a suggestion does, for its card: [label, words] pairs in reading order. A replacement names both the words it
// removes and the words it adds; added blocks keep a line break between them, never run together.
export function sgParts(s) {
  if (s.kind === "group") return (s.parts || []).flatMap(sgParts);
  if (s.kind === "text") return [...(s.quote ? [["Delete", s.quote]] : []), ...(s.text ? [["Add", s.text]] : [])];
  if (s.kind === "add") {
    const words = parseDoc(s.markdown || "").map((b) => (b.inl ? readText(b.inl) : plainOf(b)).trim()).filter(Boolean).join("\n");
    return [["Add", words || (s.markdown || "").trim()]];
  }
  return [["Delete", s.blockText || ""]];
}

// A suggestion in words, for the agent: replace “a” with “b”, add blocks, delete a block; a group's parts in turn.
export function describeSuggestion(s) {
  if (s.kind === "group") return (s.parts || []).map(describeSuggestion).join("; ");
  if (s.kind === "text") return s.quote && s.text ? `replace “${s.quote}” with “${s.text}”` : s.quote ? `delete “${s.quote}”` : `add “${s.text}”`;
  if (s.kind === "add") return `add blocks:\n${s.markdown}`;
  return `delete the block “${s.blockText}”`;
}

// The heading a block sits under, in words.
export function sectionOf(blocks, bi) {
  for (let k = bi; k >= 0; k--) if (/^h[123]$/.test(blocks[k]?.type)) return readText(blocks[k].inl).trim();
  return null;
}

export { plainRuns };
