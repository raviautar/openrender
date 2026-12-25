// OpenRender: a Markdown file's page in a code render (viewer/code.js), and where its words are in the file: the words
// someone picks on it, the line under a point, and the place a comment's words are shown.
//
//   const page = mdPage(art)            art: the page's element, which scrolls
//   page.draw(text)                     the file drawn, up to its first megabyte
//   page.picked()                       what is picked on the page: {from, to, words, line, last, spot} or null; words as the
//                                       file has them, line and last the first and last line (from 1), spot where they end
//   page.margin()                       how far in the page the margin right of its words starts: a comment's pin stands there
//   page.sentenceAt(clientX, clientY)   what a press there means: the sentence nearest to it (in a table the cell, in code the
//                                       line): {words, line, box} as picked() has them, or null where a block shows no words
//   page.lineAt(clientY)                the line of the file drawn there (from 1), or null
//   page.box(line)                      where a line is drawn, in the page's own coordinates (scrolled along): {x, y, w, h}
//   page.rects(from, to)                where that piece of the file is drawn, the same way: [{x, y, w, h}]

import { parseDoc, docHtml } from "./doc-md.js";
import { align, onPage, sentences } from "./md-words.js";

// Past 1 MB the page is the first 1 MB, cut where a paragraph ends, so a redraw after each change stays under a second.
const MAX = 1_000_000;

export function mdPage(art) {
  let text = "", starts = [0], blocks = [], parts = new Map();          // where each line starts; the page's elements in order: [{line, el}] (line from 0)

  function draw(t) {
    text = t || "";
    const cut = text.length > MAX ? text.slice(0, text.lastIndexOf("\n\n", MAX) > MAX / 2 ? text.lastIndexOf("\n\n", MAX) : MAX) : text;
    const more = cut.length < text.length ? `<p class="cv-md-empty">The page shows the first ${Math.round(cut.length / 1e5) / 10} MB of ${Math.round(text.length / 1e5) / 10} MB. Code has all of it.</p>` : "";
    const lines = new Map();
    art.innerHTML = (docHtml(parseDoc(cut, lines), { lines }) || `<p class="cv-md-empty">Nothing written yet.</p>`) + more;
    starts = [0];
    for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
    blocks = [...art.querySelectorAll("[data-l]")].map((el) => ({ line: Number(el.dataset.l) - 1, el }));
    parts = new Map();
  }

  // The last of a rising list that is at most v; 0 when none is.
  const last = (n, at, v) => { let a = 0, b = n - 1; while (a < b) { const m = (a + b + 1) >> 1; if (at(m) <= v) a = m; else b = m - 1; } return a; };
  const lineOf = (pos) => last(starts.length, (k) => starts[k], pos);
  const blockOf = (line) => (blocks.length ? last(blocks.length, (k) => blocks[k].line, line) : -1);
  // A block as the file has it, and its letters on the page: its own, not those of the items under it.
  const rawOf = (k) => { const from = starts[blocks[k].line], to = blocks[k + 1] ? starts[blocks[k + 1].line] : text.length; return { from, raw: text.slice(from, to) }; };
  function wordsOf(el) {
    const nodes = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let s = "";
    for (let n; (n = w.nextNode());) if (n.parentElement.closest("[data-l]") === el) { nodes.push({ n, at: s.length }); s += n.data; }
    return { s, nodes };
  }

  // Where a letter of the page is in the file; null when its block's words and the file's don't go together.
  function inText(n, off) {
    const el = n.parentElement?.closest("[data-l]"), k = el ? blocks.findIndex((b) => b.el === el) : -1;
    if (k < 0) return null;
    const { from, raw } = rawOf(k), { s, nodes } = wordsOf(el), at = align(raw, s)?.[nodes.find((x) => x.n === n).at + off] ?? -1;
    return at < 0 ? { block: k, pos: null } : { block: k, pos: from + at };
  }
  function picked() {
    const sel = getSelection(), r = sel?.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
    if (!r || !art.contains(r.commonAncestorContainer)) return null;
    // Its first and last letter: a press three times also takes in the start of the next line, which holds no words.
    let a = null, z = null;
    const root = r.commonAncestorContainer, w = document.createTreeWalker(root.nodeType === 3 ? root.parentNode : root, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      if (!r.intersectsNode(n)) { if (a) break; continue; }
      const from = n === r.startContainer ? r.startOffset : 0, to = n === r.endContainer ? r.endOffset : n.length, t = n.data.slice(from, to);
      if (!t.trim() || !n.parentElement.closest("[data-l]")) continue;
      a ||= { n, off: from + t.search(/\S/) };
      z = { n, off: from + t.trimEnd().length - 1 };
    }
    if (!a) return null;
    const p = inText(a.n, a.off), q = inText(z.n, z.off);
    if (!p || !q) return null;
    const from = p.pos ?? starts[blocks[p.block].line], exact = p.pos != null && q.pos != null && q.pos >= p.pos, to = exact ? q.pos + 1 : from;
    const end = document.createRange();
    end.setStart(z.n, z.off); end.setEnd(z.n, z.off + 1);
    const spot = end.getBoundingClientRect();
    return { from, to, words: exact ? text.slice(from, to) : sel.toString().trim(), line: lineOf(from) + 1, last: (exact ? lineOf(q.pos) : blocks[q.block].line) + 1, spot: { x: spot.right, y: spot.bottom } };
  }

  const inPage = (r) => { const o = art.getBoundingClientRect(); return { x: r.left - o.left + art.scrollLeft, y: r.top - o.top + art.scrollTop, w: r.width, h: r.height }; };
  // The row of a table a line is, or the block itself; an item without the items under it.
  function box(line) {
    const k = blockOf(line - 1);
    if (k < 0) return null;
    const { el, line: at } = blocks[k], off = line - 1 - at;
    if (el.tagName === "TABLE") return inPage((el.rows[off ? off - 1 : 0] || el).getBoundingClientRect());
    const b = inPage(el.getBoundingClientRect()), under = el.tagName === "LI" && el.querySelector("[data-l]");
    if (under) b.h = Math.max(16, inPage(under.closest("ul, ol").getBoundingClientRect()).y - b.y);
    return b;
  }
  function lineAt(y) {
    if (!blocks.length) return null;
    const k = last(blocks.length, (i) => blocks[i].el.getBoundingClientRect().top, y), { el, line } = blocks[k];
    if (el.tagName === "TABLE") { const rows = [...el.rows], r = rows.findLastIndex((x) => x.getBoundingClientRect().top <= y); return line + 1 + (r > 0 ? r + 1 : 0); }
    if (el.tagName === "PRE" && /^\s*(?:`{3}|~{3})/.test(text.slice(starts[line], starts[line] + 40))) {
      const n = el.textContent.split("\n").length, c = el.firstElementChild.getBoundingClientRect(), i = Math.floor((y - c.top) / (c.height / n));
      return line + 2 + Math.max(0, Math.min(n - 1, i));
    }
    return line + 1;
  }
  // A block's sentences, a table's cells, a piece of code's lines: [a, b] in its letters on the page. Kept until it is drawn again.
  function partsOf(k) {
    if (!parts.has(k)) {
      const { el } = blocks[k], { s, nodes } = wordsOf(el);
      let list;
      if (el.tagName === "TABLE") {
        const cells = new Map();
        for (const { n, at } of nodes) { const c = n.parentElement.closest("td, th"), was = cells.get(c); if (c) cells.set(c, [was ? was[0] : at, at + n.length]); }
        list = [...cells.values()];
      } else if (el.tagName === "PRE") { let at = 0; list = s.split("\n").map((l) => { const p = [at, at + l.length]; at += l.length + 1; return p; }); }
      else list = sentences(s);
      parts.set(k, { nodes, list: list.filter(([a, b]) => s.slice(a, b).trim()) });
    }
    return parts.get(k);
  }
  function rangeOf(nodes, a, b) {
    const put = (r, how, i) => { const x = nodes.findLast((v) => v.at <= i); r[how](x.n, Math.min(x.n.length, i - x.at)); }, r = document.createRange();
    put(r, "setStart", a); put(r, "setEnd", b - 1);
    r.setEnd(r.endContainer, Math.min(r.endContainer.length, r.endOffset + 1));
    return r;
  }
  function sentenceAt(x, y) {
    if (!blocks.length) return null;
    const k = last(blocks.length, (i) => blocks[i].el.getBoundingClientRect().top, y), { nodes, list } = partsOf(k);
    let best = null, least = Infinity;
    for (const [a, b] of list) for (const r of rangeOf(nodes, a, b).getClientRects()) {
      if (r.width < 0.5) continue;
      // (the line it is level with comes first, then how far along it)
      const d = Math.max(r.top - y, 0, y - r.bottom) * 1000 + Math.max(r.left - x, 0, x - r.right);
      if (d < least) { least = d; best = [a, b]; }
    }
    if (!best) return null;
    const { from: at, raw } = rawOf(k), p = align(raw, wordsOf(blocks[k].el).s);
    let from = -1, to = -1;
    for (let j = best[0]; p && j < best[1]; j++) if (p[j] >= 0) { if (from < 0) from = at + p[j]; to = at + p[j] + 1; }
    if (from < 0) return null;
    const rs = rects(from, to), left = Math.min(...rs.map((r) => r.x)), top = Math.min(...rs.map((r) => r.y));
    return { words: text.slice(from, to), line: lineOf(from) + 1, box: rs.length ? { x: left, y: top, w: Math.max(...rs.map((r) => r.x + r.w)) - left, h: Math.max(...rs.map((r) => r.y + r.h)) - top } : null };
  }
  function rects(from, to) {
    const out = [];
    for (let k = blockOf(lineOf(from)); k >= 0 && k < blocks.length && starts[blocks[k].line] < to; k++) {
      const { from: at, raw } = rawOf(k), { s, nodes } = wordsOf(blocks[k].el), p = onPage(raw, s, from - at, to - at);
      if (!p) continue;
      const r = rangeOf(nodes, p[0], p[1]);
      // (a line's words come as a rect a run, and a whole block's as the block's too: those of the words only)
      for (const c of r.getClientRects()) if (c.width > 0.5 && c.height < 60) out.push(inPage(c));
    }
    return out;
  }
  const margin = () => Math.min(art.clientWidth - parseFloat(getComputedStyle(art).paddingRight) + 6, art.clientWidth - 30);
  return { draw, picked, box, lineAt, sentenceAt, rects, margin };
}
