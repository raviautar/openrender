// OpenRender: a PowerPoint that came back, put on a slide (viewer/deck-back.js Take it) or found in already (lib/deck-back.mjs
// waiting: a change whose words are on the slide in its place goes from the deck's line by itself).
//
// edited(text, changes) -> {edits: board edits, done: in already, gone: its words aren't here any more (changed here
//   since), apart: not sure where ({..., apart, here}: how many times its words stand here)}. Only edits are put in.
// A change knows its line by its words and the lines before and after it on the slide as it went out (ctx): it goes to
// the line with those words whose lines round it are still those (he may have moved cards, sorted rows or written the
// same words on another line since); when two are as good, or none, not sure where.

import * as B from "./board-source.js";
import { units, alike, readText, wordsOf } from "./slide-units.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function edited(text, changes) {
  const U = units(text), edits = [], gone = [], done = [], apart = [];
  // all the slide's words, also those not on a line of their own (beside a block, split by a line break, side by side)
  const body = B.nodeAt(B.parse(text), []), all = body ? ` ${wordsOf(body, text)} ` : " ";
  const missing = (c) => (c.was && all.includes(c.was) ? apart.push({ ...c, apart: "where" }) : gone.push(c));
  // the same line, or one he changed a little (a word put to it, a figure)
  const near = (a, b) => (a == null && b == null) || (a != null && b != null && (alike(a, b) >= 0.75 || (Math.min(a.length, b.length) >= Math.max(3, Math.max(a.length, b.length) / 2) && (a.includes(b) || b.includes(a)))));
  const once = (t) => t == null || U.filter((u) => u.words === t).length === 1;
  const words = (x) => U[x]?.words ?? null;
  // a line between these two (null: the slide's start or end), as it went out
  const between = (x, ctx) => near(ctx[0], words(x - 1)) && near(ctx[1], words(x + 1));
  // the place of a line taken out: the lines that were round it stand next to each other now
  const closed = (ctx) => once(ctx[0]) && once(ctx[1]) && (ctx[0] == null && ctx[1] == null ? !U.length : ctx[0] == null ? ctx[1] === words(0) : ctx[1] == null ? ctx[0] === words(U.length - 1) : U.some((u, x) => ctx[0] === u.words && ctx[1] === words(x + 1)));
  for (const c of changes) {
    // a line she put in has no place here: it stays on the line until it's put in by hand, or Done
    if (!c.was) { apart.push({ ...c, apart: c.apart || "added" }); continue; }
    let at = U.map((u, x) => ({ u, x })).filter((o) => o.u.words === c.was);
    // ctx in the slide's own order (a file that kept it), or in the file's only (an older one): then it can only say no
    const n = c.n ?? 1, known = Array.isArray(c.ctx) && !c.ctxFile, veto = Array.isArray(c.ctx) && c.ctxFile;
    // a line of a box isn't a table cell; a table cell: only cells in a row with the same words, at its column
    if (c.box) at = at.filter((o) => !/^t[dh]$/.test(o.u.n.tag));
    if (c.cell && at.some((o) => /^t[dh]$/.test(o.u.n.tag))) {
      const rowOf = (o) => { const tr = o.u.n.parent, tds = tr ? tr.children.filter((k) => /^t[dh]$/.test(k.tag)) : []; return { col: tds.indexOf(o.u.n), row: tds.map((td, i) => [i, wordsOf(td, text)]).filter(([, t]) => t) }; };
      at = at.filter((o) => { const r = rowOf(o); return r.col === c.cell.col && JSON.stringify(r.row) === JSON.stringify(c.cell.row); });
    }
    // both lines round it as they were: 2; one of them, a line that stands once on the slide: 1
    // (a line that was the slide's first with a line over it now: not that one by one of its lines alone)
    const score = (o) => { const a = near(c.ctx[0], words(o.x - 1)), b = near(c.ctx[1], words(o.x + 1)); return a && b ? 2 : c.ctx[0] == null && o.x > 0 ? 0 : (a && c.ctx[0] != null && once(words(o.x - 1))) || (b && c.ctx[1] != null && once(words(o.x + 1))) ? 1 : 0; };
    if (!c.now) {
      // taken out: in already when none of its words are left and the lines that were round it (each standing once on
      // the slide) are next to each other; fewer than there were: which one isn't sure
      // (not when a line much like it stands on the slide: he changed it here since, and maybe moved it)
      const his = U.find((u) => u.words !== c.ctx?.[0] && u.words !== c.ctx?.[1] && alike(u.words, c.was) >= 0.5);
      if (!at.length && his && known) { apart.push({ ...c, apart: "since", here: 0, his: his.words }); continue; }
      if (!at.length) { if (known && closed(c.ctx)) done.push(c); else missing(c); continue; }
      if (at.length < n && !c.cell) { apart.push({ ...c, apart: c.apart || "many", here: at.length }); continue; }
    } else {
      // the old words no longer in their place, and hers there between the same lines: in already, by an agent or by him
      // (only from a file that kept the slide's order, and only when no line with the old words has either of its
      // lines beside it)
      const placed = at.some((o) => near(c.ctx?.[0], words(o.x - 1)) || near(c.ctx?.[1], words(o.x + 1)));
      // (words that stood on the slide already when it went out prove nothing: had)
      if (known && !c.had && !placed && U.some((u, x) => u.words === c.now && between(x, c.ctx))) { done.push(c); continue; }
      // (from a file that went out before the slide's order was kept: words that stood once, gone, and hers standing once
      // with one of its lines beside it)
      if (veto && !c.had && n === 1 && !at.length) { const hers = U.map((u, x) => ({ u, x })).filter((o) => o.u.words === c.now); if (hers.length === 1 && score(hers[0]) >= 1) { done.push(c); continue; } }
      if (!at.length) { missing(c); continue; }
    }
    if (c.apart) { apart.push(c); continue; }
    let one = null;
    if (c.cell && /^t[dh]$/.test(at[0].u.n.tag)) {
      // a cell: the one in a row with the same words, at its column; two such rows: not sure which
      if (at.length === 1) one = at[0];
      else { apart.push({ ...c, apart: "many", here: at.length }); continue; }
    } else if (known) {
      // the one whose lines before and after are still the ones it had (he may have moved cards, sorted rows, or
      // written the same words on another line since); two as good, or none: not sure where. Fewer of its words than
      // there were (one taken out since): only one with both its lines round it will do
      // more of its words than there were (he wrote them on another line since): not sure which
      // (fewer than there were: its lines round it word for word, a line much like one of them won't do)
      const sc = at.length < n ? (o) => (c.ctx[0] === words(o.x - 1) && c.ctx[1] === words(o.x + 1) ? 2 : 0) : score;
      const best = Math.max(...at.map(sc)), top = at.filter((o) => sc(o) === best);
      if (!c.twin && at.length <= n && best >= (n > 1 || at.length !== n ? 2 : 1) && top.length === 1) one = top[0];
      if (!one) { apart.push({ ...c, apart: at.length > 1 || n > 1 ? "many" : "around", here: at.length }); continue; }
    } else {
      // a change from before the slide's order was kept: only words that stand once, as they did, and (when its lines
      // round it are known in the file's order) with one of them still beside it
      one = n === 1 && at.length === 1 && (!veto || score(at[0]) >= 1) ? at[0] : null;
      if (!one) { apart.push({ ...c, apart: "many", here: at.length }); continue; }
    }
    const el = one.u.n, path = one.u.path, open = text.slice(el.start, el.openEnd);
    // a table cell emptied stays a cell
    if (!c.now) { edits.push(/^t[dh]$/.test(el.tag) ? { op: "replace", path, html: `${open}</${el.tag}>` } : { op: "remove", path }); continue; }
    edits.push({ op: "replace", path, html: keepingLook(text, el, c.was, c.now) ?? `${open}${esc(c.now)}</${el.tag}>` });
  }
  // a paragraph taken out moves the ones after it: those go last, the latest first
  edits.sort((a, b) => (a.op === "remove") - (b.op === "remove") || (a.op === "remove" ? b.path.join(".").localeCompare(a.path.join("."), undefined, { numeric: true }) : 0));
  return { edits, gone, done, apart };
}

// A paragraph with words of its own look in it (a coloured word, a bold figure): when what they changed lies in one run of
// its words, only that run changes, so the look stays ("up 12%" in bold becomes "up 14%" in bold). Else null: the
// paragraph takes the new words as plain ones.
function keepingLook(text, n, was, now) {
  if (!n.children.some((k) => !k.text)) return null;
  const segs = [];
  let odd = false;
  const walk = (x) => { for (const k of x.children) { if (k.text) { if (!k.raw) segs.push({ start: k.start, end: k.end, t: readText(text.slice(k.start, k.end)) }); } else if (k.tag === "br" || B.SKIP.has(k.tag) || k.tag === "svg") odd = true; else walk(k); } };
  walk(n);
  if (odd || !segs.length) return null;
  // the words as one line, spaces collapsed, each letter knowing its run and place in it
  let flat = "";
  const at = [];
  segs.forEach((g, si) => { for (let i = 0; i < g.t.length; i++) { const ch = /[ \t\r\n\f]/.test(g.t[i]) ? " " : g.t[i]; if (ch === " " && (!flat.length || flat.endsWith(" "))) continue; flat += ch; at.push([si, i]); } });
  while (flat.endsWith(" ")) { flat = flat.slice(0, -1); at.pop(); }
  if (flat !== was) return null;
  let p = 0;
  while (p < was.length && p < now.length && was[p] === now[p]) p++;
  let q = 0;
  while (q < was.length - p && q < now.length - p && was[was.length - 1 - q] === now[now.length - 1 - q]) q++;
  const from = p, to = was.length - q, put = now.slice(p, now.length - q);
  let si, a, b;
  if (from < to) {
    [si, a] = at[from]; const [sj, bj] = at[to - 1];
    if (sj !== si) return null;
    b = bj + 1;
  } else if (from > 0) { [si, a] = at[from - 1]; a += 1; b = a; }
  else { [si, a] = at[0]; b = a; }
  const g = segs[si], t = g.t.slice(0, a) + put + g.t.slice(b);
  return text.slice(n.start, g.start) + esc(t) + text.slice(g.end, n.end);
}

