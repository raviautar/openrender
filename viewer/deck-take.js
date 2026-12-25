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

// Two rows alike: the same, or at least half their cells with words the same (as lib/deck-back.mjs rowsAlike).
function rowsAlike(a, b) {
  if (!a || !b) return a === b;
  const n = Math.max(a.length, b.length), full = [...Array(n).keys()].filter((i) => a[i] || b[i]);
  return full.length ? full.filter((i) => (a[i] || "") === (b[i] || "")).length * 2 >= full.length : true;
}

// No row in the table now that wasn't in it then: each row here its own row as it went out, the same first, then alike.
function onlySorted(now, then) {
  if (!Array.isArray(then) || now.length > then.length) return false;
  const free = then.map(() => true), key = (r) => JSON.stringify((r || []).map((t) => t || ""));
  const left = [];
  for (const r of now) { const i = then.findIndex((w, k) => free[k] && key(w) === key(r)); if (i >= 0) free[i] = false; else left.push(r); }
  for (const r of left) { const i = then.findIndex((w, k) => free[k] && rowsAlike(r, w)); if (i < 0) return false; free[i] = false; }
  return true;
}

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
    // a row of a table taken out there: by hand
    if (c.apart === "row") { apart.push(c); continue; }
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
      // sure when the rows above and below it are still the ones it had (or alike), or when no row stands in the table
      // that wasn't in it when it went out (he only sorted); fewer rows that read the same than then: only with both
      // rows round it word for word
      if (at.length !== 1) { apart.push({ ...c, apart: "many", here: at.length }); continue; }
      const tr = at[0].u.n.parent, list = tr?.parent ? tr.parent.children.filter((k) => k.tag === "tr") : [], ri = list.indexOf(tr);
      const cellsOf = (row) => { if (!row) return null; const out = []; row.children.filter((k) => /^t[dh]$/.test(k.tag)).forEach((td, i) => { out[i] = wordsOf(td, text) || ""; }); return out; };
      const arr = (w) => { if (!w) return null; const out = []; for (const [i, t] of w) out[i] = t; return Array.from(out, (t) => t || ""); };
      const up = cellsOf(list[ri - 1]), down = cellsOf(list[ri + 1]);
      const exact = (a, b) => (a == null || b == null ? a == b : JSON.stringify(a.map((t) => t || "")) === JSON.stringify(b.map((t) => t || "")));
      const near2 = (a, b) => (a == null || b == null ? a == b : rowsAlike(a, b));
      const cl = c.cell;
      if (cl.up !== undefined || cl.down !== undefined) {
        const wu = arr(cl.up), wd = arr(cl.down);
        if ((cl.same || 1) > at.length) { if (!(exact(up, wu) && exact(down, wd))) { apart.push({ ...c, apart: "many", here: at.length }); continue; } }
        else if (!(near2(up, wu) && near2(down, wd)) && !onlySorted(list.map(cellsOf), cl.rows)) { apart.push({ ...c, apart: "around", here: at.length }); continue; }
      }
      one = at[0];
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
    const kept = keepingLook(text, el, c.was, c.now);
    if (kept?.lose) { apart.push({ ...c, apart: "look" }); continue; }
    edits.push({ op: "replace", path, html: kept ?? `${open}${esc(c.now)}</${el.tag}>` });
  }
  // a paragraph taken out moves the ones after it: those go last, the latest first
  edits.sort((a, b) => (a.op === "remove") - (b.op === "remove") || (a.op === "remove" ? b.path.join(".").localeCompare(a.path.join("."), undefined, { numeric: true }) : 0));
  return { edits, gone, done, apart };
}

// A paragraph with words of its own look in it (a coloured word, a bold figure, a link, a mark without words): each
// stretch of words that changed is changed in the run it lies in, so the looks stay ("up 12%" in bold becomes "up 14%"
// in bold, "See the plan on Monday" with a link on "the plan" keeps it when Monday becomes Tuesday). Null: nothing in it
// to keep, the paragraph takes the new words as plain ones. {lose: true}: a change runs across two looks and the line
// has a link or a mark without words, which plain words would drop: to do by hand.
function keepingLook(text, n, was, now) {
  if (!n.children.some((k) => !k.text)) return null;
  const segs = [];
  let odd = false, keeps = false;
  const walk = (x) => { for (const k of x.children) { if (k.text) { if (!k.raw) segs.push({ start: k.start, end: k.end, t: readText(text.slice(k.start, k.end)) }); } else if (k.tag === "br" || B.SKIP.has(k.tag) || k.tag === "svg") odd = true; else { if (k.tag === "a" || k.tag === "img" || !k.children.some(function has(y) { return y.text ? /\S/.test(text.slice(y.start, y.end)) : y.children?.some(has); })) keeps = true; walk(k); } } };
  walk(n);
  const lose = keeps ? { lose: true } : null;
  if (odd || !segs.length) return lose;
  // the words as one line, spaces collapsed, each letter knowing its run and place in it
  let flat = "";
  const at = [];
  segs.forEach((g, si) => { for (let i = 0; i < g.t.length; i++) { const ch = /[ \t\r\n\f]/.test(g.t[i]) ? " " : g.t[i]; if (ch === " " && (!flat.length || flat.endsWith(" "))) continue; flat += ch; at.push([si, i]); } });
  while (flat.endsWith(" ")) { flat = flat.slice(0, -1); at.pop(); }
  if (flat !== was) return lose;
  // what changed, word by word: stretches [from, to) of the old words and what goes there
  const tok = (t) => t.match(/\s+|[^\s]+/g) || [], A = tok(was), Bt = tok(now);
  const L = Array.from({ length: A.length + 1 }, () => new Array(Bt.length + 1).fill(0));
  for (let x = A.length - 1; x >= 0; x--) for (let y = Bt.length - 1; y >= 0; y--) L[x][y] = A[x] === Bt[y] ? L[x + 1][y + 1] + 1 : Math.max(L[x + 1][y], L[x][y + 1]);
  const hunks = [];
  let x = 0, y = 0, ax = 0, cur = null;
  const close = () => { if (cur) { hunks.push(cur); cur = null; } };
  while (x < A.length || y < Bt.length) {
    if (x < A.length && y < Bt.length && A[x] === Bt[y]) { close(); ax += A[x].length; x++; y++; }
    else if (y < Bt.length && (x >= A.length || L[x][y + 1] >= L[x + 1][y])) { cur ||= { from: ax, to: ax, put: "" }; cur.put += Bt[y]; y++; }
    else { cur ||= { from: ax, to: ax, put: "" }; ax += A[x].length; cur.to = ax; x++; }
  }
  close();
  if (!hunks.length) return null;
  // each stretch in one run (one put in between runs goes with the words before it); else across looks
  const edits = [];
  for (const h of hunks) {
    let si, a, b;
    if (h.from < h.to) {
      [si, a] = at[h.from]; const [sj, bj] = at[h.to - 1];
      if (sj !== si) return lose;
      b = bj + 1;
    } else if (h.from > 0) { [si, a] = at[h.from - 1]; a += 1; b = a; }
    else { [si, a] = at[0]; b = a; }
    edits.push({ si, a, b, put: h.put });
  }
  // the runs, each with its changes, the last first so places hold
  const ts = segs.map((g) => g.t);
  for (const e of edits.sort((p, q) => q.si - p.si || q.a - p.a)) ts[e.si] = ts[e.si].slice(0, e.a) + e.put + ts[e.si].slice(e.b);
  let out = text.slice(n.start, segs[0].start);
  segs.forEach((g, si) => { out += ts[si] === g.t ? text.slice(g.start, g.end) : esc(ts[si]); out += text.slice(g.end, si + 1 < segs.length ? segs[si + 1].start : n.end); });
  return out;
}

