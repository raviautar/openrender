// OpenRender docs: two versions side by side in one text. A paragraph whose words changed shows once, with the words
// that went struck through and the words that came marked, instead of the whole paragraph twice. No dependencies.
//
//   wordOps(was, now)          [{op: "same" | "add" | "del", text}] word by word (spaces kept with their words)
//   pairBlocks(ops, textOf, {work})
//                              diffBlocks' answer with each removed block that came back with some of its words changed
//                              joined to it: {op: "chg", block (the new one), was (the old one), words: wordOps}; at most
//                              work (PAIR_WORK) pairs of words looked at, the rest left removed and added
//   markWords(el, words)       in a block drawn from the new one: the words that came in <ins>, those that went in <del>
//   counted(ops)               {changed, added, removed}
//   saidOf(n)                  "2 changed, 1 added" ("No changes" when all are 0)
//   followSpan(was, now, ops, at, textOf)
//                              words {bi, start, bi2, end} in the old blocks, after a rewrite: the words that took their
//                              place in the new blocks, or null when nothing did

import { lcs } from "./doc-merge.js";

const MAX_TOKENS = 4000;        // a paragraph longer than this many words is shown twice, as before
const LCS_CELLS = 4e6;          // lcs compares every pair of words up to this many (doc-merge.js), then goes in order
const CALL = 300;              // what one word-by-word compare costs before its words, in the same pairs of words

const tokens = (s) => String(s || "").match(/\s+|[\p{L}\p{N}_'’-]+|[^\s\p{L}\p{N}]/gu) || [];

export function wordOps(was, now) {
  const a = tokens(was), b = tokens(now);
  if (a.length > MAX_TOKENS || b.length > MAX_TOKENS) return null;
  const out = [];
  const push = (op, text) => { const l = out[out.length - 1]; if (l && l.op === op) l.text += text; else out.push({ op, text }); };
  let i = 0, j = 0;
  for (const [pi, pj] of [...lcs(a, b), [a.length, b.length]]) {
    while (i < pi) push("del", a[i++]);
    while (j < pj) push("add", b[j++]);
    if (pi < a.length) { push("same", b[pj]); i++; j++; }
  }
  // A lone space kept between two changes reads as part of them: "old words" → "new words" rather than "old" " " "words".
  for (let k = 1; k < out.length - 1; k++) {
    if (out[k].op === "same" && /^\s+$/.test(out[k].text) && out[k - 1].op !== "same" && out[k + 1].op !== "same") {
      const sp = out[k].text;
      out.splice(k, 1, { op: "del", text: sp }, { op: "add", text: sp });
    }
  }
  // Put the removed words of a run before its added ones, each kind once.
  const tidy = [];
  for (let k = 0; k < out.length;) {
    if (out[k].op === "same") { tidy.push(out[k++]); continue; }
    let del = "", add = "";
    while (k < out.length && out[k].op !== "same") { if (out[k].op === "del") del += out[k].text; else add += out[k].text; k++; }
    if (del) tidy.push({ op: "del", text: del });
    if (add) tidy.push({ op: "add", text: add });
  }
  return tidy;
}

// How much of two texts' words stayed: 0 to 1.
function kept(words) {
  let same = 0, all = 0;
  for (const w of words) { const n = (w.text.match(/[^\s]+/g) || []).length; all += w.op === "same" ? 2 * n : n; if (w.op === "same") same += 2 * n; }
  return all ? same / all : 1;
}

const kindOf = (b) => (b.type === "number" || b.type === "bullet" || b.type === "check" ? "list" : b.type);

// The word-by-word work pairBlocks may do in one call, as pairs of words looked at (about 0.1 s): over it the blocks
// still to be looked at stay removed and added, so a doc whose lines were all rewritten doesn't hold the server.
export const PAIR_WORK = 2e7;

export function pairBlocks(ops, textOf, { work = PAIR_WORK } = {}) {
  const out = [], size = new Map();
  const count = (t) => { let n = size.get(t); if (n == null) size.set(t, n = tokens(t).length); return n; };
  for (let k = 0; k < ops.length;) {
    if (ops[k].op === "same") { out.push(ops[k++]); continue; }
    const dels = [], adds = [];
    while (k < ops.length && ops[k].op !== "same") (ops[k].op === "del" ? dels : adds).push(ops[k++]);
    // Each removed block with the first added one of its kind after the last joined, when half its words or more stayed.
    const joined = new Map();
    let from = 0;
    const texts = work > 0 ? adds.map((a) => textOf(a.block)) : [];
    for (const d of dels) {
      if (work <= 0) break;
      const t = textOf(d.block);
      if (t == null) continue;
      for (let m = from; m < adds.length && --work > 0; m++) {
        const a = adds[m], u = texts[m];
        if (u == null || kindOf(a.block) !== kindOf(d.block)) continue;
        const x = count(t), y = count(u);
        work -= CALL + x + y + (x > MAX_TOKENS || y > MAX_TOKENS ? 0 : Math.min(x * y, LCS_CELLS));
        if (work < 0) break;
        const words = wordOps(t, u);
        if (words && kept(words) >= 0.5) { joined.set(a, { d, words }); from = m + 1; break; }
      }
    }
    const used = new Set([...joined.values()].map((x) => x.d));
    // In reading order: the removed blocks no added one took, then the added ones (joined ones as changed).
    for (const d of dels) if (!used.has(d)) out.push(d);
    for (const a of adds) { const j = joined.get(a); out.push(j ? { op: "chg", block: a.block, was: j.d.block, words: j.words } : a); }
  }
  return out;
}

export function counted(ops) {
  const n = { changed: 0, added: 0, removed: 0 };
  for (const o of ops) if (o.op === "chg") n.changed++; else if (o.op === "add") n.added++; else if (o.op === "del") n.removed++;
  return n;
}

export const saidOf = (n) => [n.changed && `${n.changed} changed`, n.added && `${n.added} added`, n.removed && `${n.removed} removed`].filter(Boolean).join(", ") || "No changes";

// The text nodes of a drawn block's words, in order: what readText of its runs gives.
function textNodes(el) {
  const root = el.querySelector(".tx") || el, out = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest(".sr-only, .mk") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n);
  return out;
}

// Marks the words in a block drawn from the new text. False when its drawn words aren't the new text (then nothing is
// changed and the page shows both blocks as before).
export function markWords(el, words) {
  const nodes = textNodes(el), now = words.filter((w) => w.op !== "del").map((w) => w.text).join("");
  if (nodes.map((n) => n.data).join("") !== now) return false;
  // Where each piece goes, as offsets in the new text: [start, end, op, text].
  const pieces = [];
  let at = 0;
  for (const w of words) {
    if (w.op === "del") pieces.push([at, at, "del", w.text]);
    else { if (w.op === "add") pieces.push([at, at + w.text.length, "add", w.text]); at += w.text.length; }
  }
  // From the end, so the offsets before stay right: a node split at or after an offset keeps the words before it.
  const starts = []; let s = 0;
  for (const n of nodes) { starts.push(s); s += n.data.length; }
  const last = (off) => { let i = 0; for (let k = 0; k < nodes.length; k++) if (starts[k] <= off) i = k; return i; };
  for (const [a, b, op, text] of pieces.reverse()) {
    if (op === "del") {
      const i = last(a), n = nodes[i], o = a - starts[i];
      const d = document.createElement("del");
      d.className = "v-w";
      d.textContent = text;
      if (o === 0) { let t = n; while (t.parentNode?.matches?.("ins.v-w") && t.parentNode.firstChild === t) t = t.parentNode; t.before(d); }
      else if (o >= n.data.length) n.after(d); else n.splitText(o).before(d);
      continue;
    }
    // An added run, wrapped piece by piece in every text node it crosses.
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i], ns = starts[i], x = Math.max(a, ns), y = Math.min(b, ns + n.data.length);
      if (x >= y) continue;
      let mid = n;
      if (y < ns + n.data.length) mid.splitText(y - ns);
      if (x > ns) mid = mid.splitText(x - ns);
      const ins = document.createElement("ins");
      ins.className = "v-w";
      mid.before(ins);
      ins.append(mid);
    }
  }
  return true;
}

// Where an offset in a block's old text is in its new text. The words that went map to the words that came in their
// place: a start to where those begin, an end to where they end.
function mapOffset(words, off, end) {
  let o = 0, n = 0;
  for (let k = 0; k < words.length; k++) {
    const w = words[k], len = w.text.length;
    if (w.op === "add") { n += len; continue; }
    const inside = end ? off > o && off <= o + len : off >= o && off < o + len;
    if (inside) {
      if (w.op === "same") return n + (off - o);
      const next = words[k + 1];
      return end ? n + (next?.op === "add" ? next.text.length : 0) : n;
    }
    o += len;
    if (w.op === "same") n += len;
  }
  return n;
}

// The new block a removed one became. The removed and added blocks of its run of changes are matched in order, each
// pair of the same kind and with words in common, the most words kept over the run; a block none took goes to the one
// at its place in the run (the last, when the run has fewer new blocks).
const MAX_RUN = 60;
function counterpart(ops, i, textOf) {
  let oi = 0, nj = 0, k = 0;
  while (k < ops.length) {
    if (ops[k].op === "same") { oi++; nj++; k++; continue; }
    const run = [];
    for (; k < ops.length && ops[k].op !== "same"; k++) run.push(ops[k].op === "del" ? { ...ops[k], oi: oi++ } : { ...ops[k], ni: nj++ });
    const d = run.find((x) => x.oi === i);
    if (!d) continue;
    if (textOf(d.block) == null) return null;
    const dels = run.filter((x) => x.op === "del" && textOf(x.block) != null);
    const adds = run.filter((x) => x.op === "add" && textOf(x.block) != null);
    const words = (x, y) => (kindOf(x.block) === kindOf(y.block) ? wordOps(textOf(x.block), textOf(y.block)) : null);
    if (dels.length <= MAX_RUN && adds.length <= MAX_RUN) {
      const D = dels.length, A = adds.length, w = [], best = Array.from({ length: D + 1 }, () => new Array(A + 1).fill(0));
      for (let p = 1; p <= D; p++) {
        w[p] = [];
        for (let q = 1; q <= A; q++) {
          const ws = words(dels[p - 1], adds[q - 1]), sc = ws ? kept(ws) : 0;
          w[p][q] = { ws, sc };
          best[p][q] = Math.max(best[p - 1][q], best[p][q - 1], sc > 0 ? best[p - 1][q - 1] + sc : 0);
        }
      }
      for (let p = D, q = A; p > 0 && q > 0;) {
        if (best[p][q] === best[p - 1][q]) p--;
        else if (best[p][q] === best[p][q - 1]) q--;
        else { if (dels[p - 1] === d) return { bi: adds[q - 1].ni, words: w[p][q].ws }; p--; q--; }
      }
    }
    const same = adds.filter((a) => kindOf(a.block) === kindOf(d.block)), mine = dels.filter((x) => kindOf(x.block) === kindOf(d.block));
    const a = same[Math.min(mine.indexOf(d), same.length - 1)];
    const ws = a && wordOps(textOf(d.block), textOf(a.block));
    return ws ? { bi: a.ni, words: ws } : null;
  }
  return null;
}

export function followSpan(was, now, ops, at, textOf) {
  const a = counterpart(ops, at.bi, textOf);
  const b = at.bi2 === at.bi ? a : counterpart(ops, at.bi2, textOf);
  if (!a || !b || b.bi < a.bi) return null;
  const p = textOf(now[a.bi]), q = textOf(now[b.bi]);
  // Words that started or ended their line still do: a comment on a whole line is on the whole new line.
  let start = at.start === 0 ? 0 : mapOffset(a.words, at.start, false);
  let end = at.end >= textOf(was[at.bi2]).length ? q.length : mapOffset(b.words, at.end, true);
  while (start < p.length && /\s/.test(p[start])) start++;
  while (end > 0 && /\s/.test(q[end - 1])) end--;
  if (a.bi === b.bi ? end <= start : false) return null;
  return { bi: a.bi, start, bi2: b.bi, end };
}
