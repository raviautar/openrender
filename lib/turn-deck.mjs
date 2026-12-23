// A list of doc blocks (viewer/doc-md.js) made into slides, for Turn into (lib/turn-into.mjs). No files, no DOM: it
// gives back the ops that add the slides.
//
//   deckOf({title, parts: [{title?, blocks}], asset(src) -> src on a slide}) -> {ops, left: [what isn't on a slide],
//     accent (a doc's deck: the doc's own colour, for the theme, or null),
//     noted: [which slides have the rest of their words in the speaker notes]}
//
// A heading starts a slide. Which headings do is read from the text: the first level that comes more than once (a lone
// heading at the top is the deck's title). Smaller headings under it stay on its slide while there's room, and get a
// slide of their own, with the heading above as its small line, when there isn't. What doesn't fit one slide goes on
// over the next ones, shared out evenly.
// A slide shows few words: a long paragraph or point shows its first sentence, and the whole of it is in that slide's
// speaker notes; noted says on which slides. With points (a doc's deck), a paragraph of more than one sentence is
// cut to points, a sentence each (a list in a sentence, a point each), and every slide's notes hold the whole text
// of what is on it. What can't be on a slide at all is listed on a last, skipped slide, so it's
// never lost without a word.
//
// Besides the doc's own blocks it takes: {type: "svg", svg, w, h, alt}, a drawing that goes into the slide as it is;
// {type: "drawing", src, w, h, alt}, one that is a file of the deck (both with
// art: a chart or diagram of the doc);
// {type: "html", html, h, notes?}, markup of a known height (a board's shapes); {type: "figures", items: [{label,
// value, sub?}]}, a row of numbers (sub has a line per line); and {type: "cards", items: [{inl, fill?}]}, stickies.
// From a dashboard (turn-page.mjs), too: {type: "set", kind: "drawing" | "table" | "text", cards: [{title, blocks}], keys?},
// equal cards that stand beside each other, on one slide when they fit and else shared out with no card cut in two;
// {type: "pairs", rows: [[name, value]]}; {type: "legend", items: [{text, color}]}; a table's cut: {all, drawn, of, name, foot?},
// the first rows of a longer one, with the foot rows last; an svg's words: {min, max}, how tall its words are; a p that names what comes after it (names); and a heading said again (again)
// over what comes after a card inside its section.

import { readText, atomText, cssColor } from "../viewer/doc-md.js";
import { safeHref } from "../viewer/links.js";
import { escText, escAttr, slideDoc } from "../viewer/slide-layouts.js";
import { slideLines, spoken, sayText, tell } from "../viewer/slide-said.js";

export const ROOM = { w: 1664, h: 872 };      // a 16:9 slide inside its padding (theme.css)
const GAP = 28;
const SUB = 170;                              // the longest line under a title
const LONG = 190;                             // a point longer than this shows its first sentence
const MAX_SLIDES = 300;
const LIST = new Set(["bullet", "number", "check"]);
const HEAD = /^h([1-6])$/;

// ---------- words

export const wordsOf = (inl) => readText(inl).replace(/[ \t]+/g, " ").trim();
// "(draft) Plans" and "Plans (draft)" are the same name.
const nameKey = (t) => String(t).toLowerCase().match(/[\p{L}\p{N}]+/gu)?.sort().join(" ") || "";
const lines = (text, perLine) => String(text).split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
// How many letters of a size fit a width: an average letter is about half as wide as it is tall (Public Sans).
const fits = (w, size, wide = 0.48) => Math.max(4, Math.floor(w / (size * wide)));

export function inlHtml(runs) {
  let out = "";
  for (const r of runs || []) {
    let h = r.atom ? (r.atom === "fn" ? `<sup>${escText(r.id)}</sup>` : r.atom === "img" ? escText(r.alt ? `(${r.alt})` : "") : escText(atomText(r))) : escText(r.text).replace(/\n/g, "<br>");
    if (!h) continue;
    if (r.code) h = `<code>${h}</code>`;
    if (r.s) h = `<s>${h}</s>`;
    if (r.u) h = `<u>${h}</u>`;
    if (r.i) h = `<i>${h}</i>`;
    if (r.b) h = `<b>${h}</b>`;
    const st = [r.color ? `color: ${cssColor(r.color)}` : "", r.bg ? `background: ${cssColor(r.bg, true)}` : ""].filter((x) => x && !x.endsWith("inherit"));
    if (st.length) h = `<span style="${escAttr(st.join("; "))}">${h}</span>`;
    if (r.link && safeHref(r.link)) h = `<a href="${escAttr(r.link)}">${h}</a>`;
    out += h;
  }
  return out;
}

// The first n letters of some runs, their styles kept.
export function cutRuns(runs, n) {
  const out = [];
  let left = n;
  for (const r of runs || []) {
    if (left <= 0) break;
    const t = r.atom ? atomText(r) : r.text;
    if (r.atom || t.length <= left) { out.push(r); left -= t.length; continue; }
    out.push({ ...r, text: t.slice(0, left) });
    left = 0;
  }
  const last = out[out.length - 1];
  if (last && !last.atom) last.text = last.text.replace(/\s+$/, "");
  return out;
}

// Where the first sentence ends that says something (a bold lead like "Cost." takes the one after it along), or the
// last word before max when the sentence is longer than that; never between a number and what it counts ("€ 3…").
const LAST_NUMBER = /\s(?:[-+−]?(?:[A-Z]{3}|[A-Z]{0,3}[€$£¥])\s?)?[-+−]?\d[\d.,'’]*(?:\s\d{3}){0,3}$|\s[-+−]?[A-Z]{0,3}[€$£¥]$/u;
export function firstSentence(text, max = LONG) {
  const re = /[.!?]["”’')\]]*(?=\s)/g;
  for (let m; (m = re.exec(text)); ) {
    const end = m.index + m[0].length;
    const before = text.slice(0, end);
    if (/(?:^|\s)(?:[A-Za-z]|e\.g|i\.e|etc|vs|Mr|Mrs|Ms|Dr|No|approx|ca|bijv|bv)\.$/i.test(before) || /^\s+[a-z]/.test(text.slice(end, end + 3))) continue;
    if (end < 28) continue;
    if (end <= max) return end;
    break;
  }
  if (text.length <= max) return text.length;
  // No sentence that short: a clause, else a word.
  const head = text.slice(0, max);
  const clause = Math.max(head.lastIndexOf("; "), head.lastIndexOf(": "), head.lastIndexOf(", "));
  if (clause > max * 0.55) return -clause;
  const at = Math.max(head.lastIndexOf(" "), max * 0.6 | 0), number = LAST_NUMBER.exec(head.slice(0, at))?.index;
  return -(number > max * 0.5 ? number : at);
}

// A block's words for the slide, and whether the rest went to the notes.
function shown(b, max = LONG) {
  const text = readText(b.inl);
  if (text.trim().length <= max + 30) return { inl: b.inl, whole: true };
  const at = firstSentence(text, max);
  if (at === text.length) return { inl: b.inl, whole: true };
  if (at > 0) return { inl: cutRuns(b.inl, at), whole: false };
  const inl = cutRuns(b.inl, -at);
  inl.push({ text: "…" });
  return { inl, whole: false };
}

// ---------- points: a paragraph cut the way a person cuts it for a slide

const POINT = 100;                            // a point longer than this is cut at a clause

// Some runs from letter a to letter z, their styles kept.
function sliceRuns(runs, a, z) {
  const out = [];
  let at = 0;
  for (const r of runs || []) {
    const t = r.atom ? atomText(r) : r.text || "", s = at;
    at += t.length;
    if (at <= a || s >= z) continue;
    out.push(r.atom ? r : { ...r, text: t.slice(Math.max(0, a - s), z - s) });
  }
  return out;
}

// Where each sentence starts and ends; a bold lead of a word or two ("Cost.") goes with the one after it.
function sentencesOf(text, runs) {
  const out = [];
  let from = 0;
  const re = /[.!?]["”’')\]]*(?=\s+\S)/g;
  for (let m; (m = re.exec(text)); ) {
    const end = m.index + m[0].length;
    if (/(?:^|\s)(?:[A-Za-z]|e\.g|i\.e|etc|vs|Mr|Mrs|Ms|Dr|No|approx|ca|bijv|bv)\.$/i.test(text.slice(from, end)) || /^\s+[a-z]/.test(text.slice(end, end + 3))) continue;
    out.push([from, end]);
    for (from = end; /\s/.test(text[from]); ) from++;
  }
  if (text.slice(from).trim()) out.push([from, text.trimEnd().length]);
  return out.reduce((a, s) => {
    const prev = a[a.length - 1], lead = prev && !prev.joined && text.slice(prev[0], prev[1]).trim().split(/\s+/).length <= 2 && sliceRuns(runs, prev[0], prev[1]).every((r) => r.b || !String(r.text || "").trim());
    if (lead) { prev[1] = s[1]; prev.joined = true; } else a.push(s);
    return a;
  }, []);
}

// A sentence that lists three or more short things ("rent 2,400, staff 9,800, power 900"): each of them. Not a
// sentence of clauses ("If you can't come, tell us, so we…").
const CLAUSE = /^(?:because|so|if|when|whenever|which|where|who|whose|that|but|not|although|though|while|unless|as|since|until|then|after|before|however|or)\b/i;
function seriesOf(text, [a, z]) {
  const s = text.slice(a, z).replace(/[.!?]+["”’')\]]*$/, "");
  const parts = [];
  let from = 0;
  for (const m of s.matchAll(/[,;]\s+(?:and\s+|or\s+)?/g)) { parts.push([from, m.index]); from = m.index + m[0].length; }
  parts.push([from, s.length]);
  if (parts.length < 3 || parts.some(([x, y]) => y - x > 60 || !/[\p{L}\p{N}]/u.test(s.slice(x, y)) || CLAUSE.test(s.slice(x, y)))) return [[a, z]];
  return parts.map(([x, y]) => [a + x, a + y]);
}

// One point's words: short enough, cut at a clause when it can be (no dots then), its full stop off.
function pointRuns(runs, text, [a, z]) {
  let s = text.slice(a, z), dots = false;
  if (s.length > POINT + 20) {
    const at = firstSentence(s, POINT);
    if (at > 0) s = s.slice(0, at);
    else { dots = !/[;:,]/.test(s[-at]); s = s.slice(0, -at); }
  }
  s = s.replace(/\s+$/, "").replace(/(?<![.]{2})[.;:,]$/, "");
  const out = sliceRuns(runs, a, a + s.length);
  const i = out.findIndex((r) => !r.atom && r.text);
  if (i >= 0 && /^\p{Ll}/u.test(out[i].text)) out[i] = { ...out[i], text: out[i].text[0].toUpperCase() + out[i].text.slice(1) };
  if (dots) out.push({ text: "…" });
  return out;
}

// A paragraph as points, or null when it's one line that reads as it is.
export function pointsOf(inl) {
  const text = readText(inl);
  if (/:\s*$/.test(text.trim())) return null;
  const ranges = sentencesOf(text, inl).flatMap((r) => seriesOf(text, r));
  if (ranges.length < 2) return null;
  return ranges.map((r) => ({ type: "bullet", indent: 0, inl: pointRuns(inl, text, r) }));
}

const mark = (b, n) => (b.type === "number" ? `${n}. ` : b.type === "check" ? (b.checked ? "[x] " : "[ ] ") : b.type === "bullet" ? "- " : "");
const plain = (b, n = 1) => "  ".repeat(b.indent || 0) + mark(b, n) + wordsOf(b.inl);

// ---------- pieces: what stands on a slide, each with the height it takes
//
// A piece is {html, h, note?, keep?: stays with the next one, tall?: wants the slide to itself, sub?: a small heading}.
// w is the width it's laid out in.

function textPiece(b, w, cls, size, lh, { max = LONG, style = "" } = {}) {
  const s = shown(b, max);
  const t = readText(s.inl);
  // A short line all in bold is a small heading: some air above it.
  const label = t.length < 80 && (b.inl || []).every((r) => r.b || !String(r.text || "").trim());
  if (label) style = `margin-top: 12px;${style}`;
  return {
    html: `<p class="${cls}"${style ? ` style="${style}"` : ""}>${inlHtml(s.inl)}</p>`,
    h: lines(t, fits(w, size)) * size * lh + (label ? 12 : 0), words: t, pad: 0, label, note: s.whole ? null : plain(b), moved: !s.whole,
    keep: /:\s*$/.test(t) && t.length < 160, short: t.length < 100, text: true,
  };
}

function listPieces(items, w, points = false) {
  const out = [];
  const counts = [];
  let last = null;
  for (const b of items) {
    const lvl = Math.min(b.indent || 0, 4);
    counts.length = lvl + 1;
    // (A number counts on from the one right before it at its level; any other, it says its own.)
    const fresh = b.type === "number" && !(last && last.type === "number" && last.lvl === lvl);
    last = { type: b.type, lvl };
    const n = b.type === "number" ? (counts[lvl] = (counts[lvl] || (b.start || 1) - 1) + 1) : (counts[lvl] = 0, 0);
    const s = points ? { inl: pointRuns(b.inl, readText(b.inl), [0, readText(b.inl).trimEnd().length]), whole: true } : shown(b);
    const size = lvl ? 28 : 32, pad = (b.type === "bullet" ? 38 : 46) + lvl * 46;
    const style = `margin-left: ${pad}px; padding-left: 0; position: relative;${lvl ? " font-size: 28px;" : ""}`;
    const body = inlHtml(s.inl);
    // A bullet is the theme's own (the editor knows it), and so is a number: a list item counted by the browser, so
    // PowerPoint gets one box with a numbered list (the first of a list says where it starts; numberedFrom() sees to
    // the first on a slide). A box stands in the margin before the words.
    const html = b.type === "bullet"
      ? `<p class="t-body oa-bullet" style="margin-left: ${38 + lvl * 46}px;${lvl ? " font-size: 28px;" : ""}">${body}</p>`
      : b.type === "number"
      ? `<p class="t-body oa-bullet" data-oa-n="${n}" style="list-style-type: decimal; margin-left: ${46 + lvl * 46}px;${lvl ? " font-size: 28px;" : ""}${fresh ? ` counter-set: list-item ${n};` : ""}">${body}</p>`
      : `<p class="t-body" style="${style} text-indent: -46px;"><span style="display: inline-block; width: 46px; text-indent: 0;">${b.type === "check" ? (b.checked ? "☑" : "☐") : `${n}.`}</span>${b.type === "check" && b.checked ? `<s>${body}</s>` : body}</p>`;
    out.push({ html, h: lines(readText(s.inl), fits(w - pad, size)) * size * 1.45, ...(lvl ? {} : { words: readText(s.inl), pad, num: b.type !== "bullet" }), note: points ? plain(b, n) : s.whole ? null : plain(b, n), moved: !s.whole, point: true, lvl, ...(points && s.inl.length && readText(s.inl) !== readText(b.inl) ? { cut: true } : {}) });
  }
  return out;
}

// The widths a browser gives a table's columns, near enough: by their longest cell, none narrower than its longest word.
function tableSizes(rows, w, size, pad) {
  const n = Math.max(...rows.map((r) => r.length));
  const want = [], least = [];
  for (let c = 0; c < n; c++) {
    const cells = rows.map((r) => wordsOf(r[c] || []));
    want.push(Math.max(1, ...cells.map((t) => t.length)) * size * 0.5 + pad);
    least.push(Math.max(1, ...cells.map((t) => Math.max(0, ...t.split(/\s+/).map((x) => x.length)))) * size * 0.54 + pad);
  }
  const sum = want.reduce((a, b) => a + b, 0), min = least.reduce((a, b) => a + b, 0);
  const cols = sum <= w ? want.map((x) => x * w / sum) : want.map((x, i) => least[i] + (x - least[i] > 0 ? (x - least[i]) : 0) * Math.max(0, w - min) / Math.max(1, sum - min));
  const heights = rows.map((r) => Math.max(1, ...r.map((c, i) => lines(wordsOf(c), Math.max(2, Math.floor((cols[i] - pad) / (size * 0.49)))))) * size * 1.35);
  return { cols, heights, min };
}

// Heights in order, over as few pages of at most space as hold them, the fullest page as low as it can be.
function evenly(hs, space) {
  if (!hs.length) return [[]];
  const split = (cap) => {
    const out = [];
    let cur = [], used = 0;
    hs.forEach((h, i) => { if (cur.length && used + h > cap) { out.push(cur); cur = []; used = 0; } cur.push(i); used += h; });
    if (cur.length) out.push(cur);
    return out;
  };
  const n = split(space).length;
  let lo = Math.max(...hs, hs.reduce((a, h) => a + h, 0) / n), hi = space;
  while (hi - lo > 4) { const m = (lo + hi) / 2; if (split(m).length <= n) hi = m; else lo = m; }
  return split(hi);
}

// The markup of a table, or of the rows of it one slide shows. all: every row, which says what its columns hold.
function tableHtml(b, head, body, { size, py, px, slim = false, line = false, all = [head, ...body] }) {
  // Numbers stand to the right, unless the table says otherwise.
  const under = all.slice(head ? 1 : 0);
  const number = (i) => under.length > 1 && under.some((r) => wordsOf(r[i] || [])) && under.every((r) => /^$|^[-–—]$|^[-+(]?[$€£¥]?\s?-?[\d.,\s]*\d\s?[%kKmMbB€)]?$/.test(wordsOf(r[i] || [])));
  const sides = all[0].map((_, i) => b.aligns?.[i] || (i && number(i) ? "right" : null));
  const cell = (tag, c, i) => `<${tag}${sides[i] && sides[i] !== "left" ? ` style="text-align: ${sides[i]}"` : ""}>${inlHtml(c || [])}</${tag}>`;
  const n = Math.max(...all.map((r) => r.length));
  const tr = (tag, r) => `    <tr>${Array.from({ length: n }, (_, i) => cell(tag, r[i], i)).join("")}</tr>`;
  const st = [size !== 32 ? `font-size: ${size}px` : "", slim ? "width: auto; min-width: 60%" : ""].filter(Boolean).join("; ");
  return [`<table class="oa-table"${st ? ` style="${st}"` : ""}>`, size !== 32 ? `  <style>.oa-table th, .oa-table td { padding: ${py}px ${px}px; }${line ? " .oa-table td { white-space: nowrap; } .oa-table th { vertical-align: bottom; }" : ""}</style>` : "", "  <tbody>", head ? tr("th", head) : "", ...body.map((r) => tr("td", r)), "  </tbody>", "</table>"].filter(Boolean).join("\n");
}

const CELL = 170;
// A table, over as many slides as it needs, its header on each. left(text) notes what isn't shown.
function tablePieces(b, w, room, left, small = false) {
  const notes = [];
  const rows = b.rows.map((r) => r.map((c) => {
    const t = wordsOf(c);
    if (t.length <= CELL) return c;
    const s = shown({ inl: c }, 130);
    if (!s.whole) notes.push(t);
    return s.inl;
  }));
  const head = b.header === false || (rows.length > 1 && !rows[0].some((c) => wordsOf(c))) ? null : rows[0];
  const body = head ? rows.slice(1) : rows;
  // The size that takes the fewest slides, the larger one when two take as many; small print only when it saves one.
  let pick = null;
  // (A doc's deck shows a short table larger, and keeps a long one on one slide when smaller print can.)
  for (const [size, py, price] of [...(small ? [[40, 20, -0.05]] : []), [32, 18, 0], [28, 14, 0.1], [24, 11, 0.2], [22, 9, 0.45], [20, 8, 0.7], ...(small ? [[18, 7, 0.8], [16, 6, 0.9]] : [])]) {
    const all = head ? [head, ...body] : body;
    const m = tableSizes(all, w, size, 48);
    const hs = m.heights.map((h) => h + py * 2 + 2);
    const top = head ? hs[0] : 0, rest = head ? hs.slice(1) : hs;
    const groups = evenly(rest, Math.max(120, room - top));
    const cost = groups.length + price + (m.min > w ? 5 : 0);
    if (!pick || cost < pick.cost) pick = { size, py, cols: m.cols, hs: rest, top, groups, cost };
  }
  const { size, py, hs, top, cols, groups } = pick;
  const MOST = 8;
  if (groups.length > MOST) {
    const n = groups.slice(MOST).flat().length;
    left(`the last ${n} rows of a table of ${body.length}`);
    groups.length = MOST;
  }
  const colw = cols.reduce((a, x) => a + x, 0);
  return groups.map((g, k) => ({
    html: tableHtml(b, head, g.map((i) => body[i]), { size, py, px: size < 28 ? 18 : 22, slim: colw < w * 0.6, all: rows }),
    h: top + g.reduce((a, i) => a + hs[i], 0), note: k === 0 && notes.length ? notes.join("\n") : null, moved: k === 0 && notes.length > 0, tall: groups.length > 1, table: true,
  }));
}

function codePiece(b, w, room) {
  const all = String(b.text || "").replace(/\s+$/, "").split("\n");
  const long = Math.max(1, ...all.map((l) => l.length));
  let size = 28;
  for (const s of [28, 24, 20, 18]) { size = s; if (long * s * 0.605 <= w - 64 && all.length * s * 1.45 + 56 <= room) break; }
  const most = Math.max(3, Math.floor((room - 56) / (size * 1.45)));
  const some = all.length > most ? [...all.slice(0, most - 1), "…"] : all;
  return {
    html: `<pre style="margin: 0; padding: 28px 32px; border-radius: 12px; background: var(--soft); overflow: hidden; font: 400 ${size}px/1.45 var(--font-mono); white-space: pre-wrap;">${escText(some.join("\n"))}</pre>`,
    h: some.reduce((n, l) => n + lines(l, fits(w - 64, size, 0.605)), 0) * size * 1.45 + 56, note: some === all ? null : all.join("\n"), moved: some !== all,
  };
}

const FIT = "flex: 1 1 auto; min-height: 0; width: 100%; object-fit: contain; object-position: left top;";
function picturePiece(b, asset) {
  const src = asset(b.src) || b.src;
  const html = b.video
    ? `<video controls src="${escAttr(src)}" style="${FIT} background: none;"></video>`
    : `<img src="${escAttr(src)}" alt="${escAttr(b.alt || "")}" style="${FIT} border-radius: 12px;">`;
  return { html, h: 520, picture: true, alt: b.alt || "" };
}

function drawingPiece(b, w, room) {
  // As large as there is room for; a small one until its words are as large as a slide's are.
  const k = Math.min(w / b.w, room / b.h, b.words ? Math.max(1, Math.min(6, 44 / b.words.max)) : 2.4);
  const W = Math.round(b.w * k), H = Math.round(b.h * k);
  if (b.type === "drawing") return { html: `<img src="${escAttr(b.src)}" alt="${escAttr(b.alt || "")}" style="display: block; width: ${W}px; height: ${H}px; margin: 0 auto;">`, h: H, note: b.note || null, drawn: true };
  return { html: svgHtml(b, W, H, "auto"), h: H, note: b.note || null, drawn: true };
}
const svgHtml = (b, W, H, margin) => b.svg.replace(/^<svg\b[^>]*>/, (m) => m.replace(/\s(width|height|style|role|aria-label)="[^"]*"/g, "").replace(/^<svg/, `<svg width="${W}" height="${H}" role="img" aria-label="${escAttr(b.alt || "Drawing")}" style="display: block; flex: none; margin: ${margin}; overflow: visible;"`));

function calloutPiece(b, w) {
  const s = shown(b, 260);
  const name = b.type === "callout" ? { note: "Note", tip: "Tip", important: "Important", warning: "Warning", caution: "Caution" }[b.kind] || "Note" : null;
  const t = readText(s.inl);
  if (b.type === "quote") {
    return { html: `<blockquote class="t-lead" style="padding-left: 32px; border-left: 6px solid var(--accent);">${inlHtml(s.inl)}</blockquote>`, h: lines(t, fits(w - 38, 40)) * 54, note: s.whole ? null : plain(b), moved: !s.whole, quote: true };
  }
  return {
    html: `<p class="t-body" style="padding: 24px 32px; border-radius: 12px; background: var(--soft);"><b style="color: var(--accent)">${name}.</b> ${inlHtml(s.inl)}</p>`,
    h: lines(`${name}. ${t}`, fits(w - 64, 32)) * 46.4 + 48, words: `${name}. ${t}`, pad: 64, extra: 48, note: s.whole ? null : plain(b), moved: !s.whole,
  };
}

// room: what the figures have to themselves, when nothing but a line or two goes with them: they fill it.
function figuresPiece(b, w, room = 0, less = 0) {
  const n = b.items.length, wide = room > 420 && n <= 8;
  const cols = wide ? [1, 2, 3, 2, 3, 3, 4, 4][n - 1] : n <= 4 ? n : Math.ceil(n / 2) > 4 ? 4 : Math.ceil(n / 2);
  const count = Math.ceil(n / cols), pad = wide ? 44 - less * 6 : 32, small = wide ? 30 - less * 2 : 24, line = small * 1.4;
  const cw = (w - (cols - 1) * 28) / cols, at = fits(cw - pad * 2, small);
  const long = Math.max(...b.items.map((x) => String(x.value).length));
  const size = Math.round(Math.max(36, Math.min(wide ? (count > 1 ? 112 : 128) - less * 16 : 76, (cw - pad * 2) / (long * 0.65))));
  const subs = (x) => String(x.sub || "").split("\n").filter((t) => t.trim());
  const each = b.items.map((x) => pad * 2 - 8 + lines(x.label || "", at) * line + size * 1.2 + 8 + subs(x).reduce((h, t) => h + lines(t, at) * line + 4, 0));
  const rows = [];
  for (let i = 0; i < n; i += cols) rows.push(Math.max(...each.slice(i, i + cols)));
  if (wide && less < 2 && rows.reduce((a, x) => a + x, (count - 1) * 28) > room) return figuresPiece(b, w, room, less + 1);
  const own = wide ? Math.max(...rows, Math.min(360, (room - (count - 1) * 28) / count)) : 0, fs = wide ? ` style="font-size: ${small}px;"` : "";
  return {
    html: `<div style="display: grid; grid-template-columns: repeat(${cols}, minmax(0, 1fr));${wide ? ` grid-auto-rows: minmax(${Math.floor(own)}px, auto);` : ""} gap: 28px;">\n${b.items.map((x) => `  <div style="padding: ${pad - 4}px ${pad}px; border-radius: 16px; background: var(--soft); display: flex; flex-direction: column;${wide ? " justify-content: center;" : ""} gap: 4px;">
    <p class="t-caption"${fs}>${escText(x.label || "")}</p>
    <p style="font-size: ${size}px; font-weight: 700; line-height: 1.2; letter-spacing: -0.02em; font-variant-numeric: tabular-nums;">${escText(x.value)}</p>${subs(x).map((t) => `\n    <p class="t-caption"${fs}>${escText(t)}</p>`).join("")}
  </div>`).join("\n")}\n</div>`,
    h: wide ? own * count + (count - 1) * 28 : rows.reduce((a, x) => a + x, 0) + (rows.length - 1) * 28,
  };
}

// The figures over as few slides as hold them, in full rows of four; a few of them fill the slide they have to themselves.
function figurePieces(b, w, room) {
  const piece = (items) => ({ ...figuresPiece({ items }, w), grow: (space) => figuresPiece({ items }, w, space) }), n = b.items.length;
  let some = [piece(b.items)];
  for (let per = Math.ceil(n / 4) * 4 - 4; per >= 4 && some.some((p) => p.h > room); per -= 4) some = Array.from({ length: Math.ceil(n / per) }, (_, i) => piece(b.items.slice(i * per, i * per + per)));
  return some;
}

// ---------- a set of equal cards

const grid = (cols, cells) => `<div style="display: grid; grid-template-columns: repeat(${cols}, minmax(0, 1fr)); gap: 28px;">\n${cells.join("\n")}\n</div>`;
const legendHtml = (items, size) => `<p class="t-caption" style="font-size: ${size}px;">${items.map((x) => `<span style="display: inline-block; white-space: nowrap; margin-right: 28px;"><span style="display: inline-block; width: ${Math.round(size * 0.75)}px; height: ${Math.round(size * 0.75)}px; border-radius: 4px; margin-right: 10px; background: ${escAttr(x.color)};"></span>${escText(x.text)}</span>`).join("")}</p>`;
const legendH = (items, w, size) => lines(items.map((x) => x.text).join("       "), fits(w, size)) * size * 1.4;

// Cards of words, each as tall as the tallest: the name, the number, the lines, and the names with values at the foot.
function textSet(cards, w, room) {
  let best = null;
  const n = cards.length;
  for (const cols of [...new Set([n <= 4 ? n : 0, Math.ceil(n / 2), Math.ceil(n / 3)])].filter((c) => c && c <= 4)) {
    const cw = (w - (cols - 1) * 28) / cols - 64, count = Math.ceil(n / cols);
    if (cw < 300) continue;
    for (const size of [32, 30, 28, 26, 24, 22, 20]) {
      const value = Math.round(Math.max(size * 1.5, Math.min(size * 2.5, cw / (0.65 * Math.max(1, ...cards.flatMap((c) => c.blocks.filter((b) => b.type === "value").map((b) => wordsOf(b.inl).length)))))));
      const per = fits(cw, size, 0.49);
      const tall = cards.map((c) => 56 + (c.title ? lines(wordsOf(c.title), fits(cw, size + 2, 0.54)) * (size + 2) * 1.3 + 10 : 0) + c.blocks.reduce((h, b) => h + 10 + (b.type === "value" ? value * 1.2
        : b.type === "pairs" ? b.rows.reduce((a, r) => a + lines(`${r[0]}   ${r[1]}`, per) * size * 1.4 + 17, 0) : lines(readText(b.inl), b.type === "p" ? per : per - 2) * size * 1.4), 0) - 10);
      const rowH = Array.from({ length: count }, (_, r) => Math.max(...tall.slice(r * cols, r * cols + cols))), h = rowH.reduce((a, x) => a + x, 0) + (count - 1) * 28;
      if (h > room) continue;
      if (!best || size > best.size) best = { cols, size, value, h };
      break;
    }
  }
  if (!best) return null;
  const { cols, size, value, h } = best;
  const block = (b, first) => (b.type === "value" ? `    <p style="font-size: ${value}px; font-weight: 700; line-height: 1.2; letter-spacing: -0.02em; font-variant-numeric: tabular-nums;">${escText(wordsOf(b.inl))}</p>`
    : b.type === "pairs" ? b.rows.map((r, i) => `    <p style="display: flex; justify-content: space-between; gap: 20px; font-size: ${size}px; line-height: 1.4; padding-top: 6px; border-top: 1px solid var(--line);${first && !i ? " margin-top: auto;" : ""}"><span>${escText(r[0])}</span><span style="font-variant-numeric: tabular-nums; font-weight: 600;">${escText(r[1])}</span></p>`).join("\n")
      : `    <p${b.type === "p" ? "" : " class=\"oa-bullet\""} style="font-size: ${size}px; line-height: 1.4;">${inlHtml(b.inl)}</p>`);
  return {
    html: grid(cols, cards.map((c) => `  <div style="padding: 28px 32px; border-radius: 16px; background: var(--soft); display: flex; flex-direction: column; gap: 10px;">\n${[c.title ? `    <p style="font-size: ${size + 2}px; font-weight: 600; line-height: 1.3;">${inlHtml(c.title)}</p>` : "", ...c.blocks.map((b, i) => block(b, c.blocks.length - 1 === i))].filter(Boolean).join("\n")}\n  </div>`)), h,
  };
}

// Small charts beside each other, each in a frame under its name, as large as the row lets them be.
function drawingSet(cards, w, room, asset, keys) {
  const n = cards.length, over = keys ? legendH(keys, w, 24) + 16 : 0;
  let best = null;
  for (const cols of [...new Set([n <= 4 ? n : 0, Math.ceil(n / 2), Math.ceil(n / 3)])].filter((c) => c && c <= 4)) {
    const cw = (w - (cols - 1) * 28) / cols - 60, count = Math.ceil(n / cols);
    const parts = cards.map((c) => {
      const art = c.blocks.find((b) => b.type === "svg" || b.type === "image"), rest = c.blocks.filter((b) => b !== art);
      const top = (c.title ? lines(wordsOf(c.title), fits(cw, 30, 0.53)) * 39 + 14 : 0), under = rest.reduce((h, b) => h + 14 + (b.type === "legend" ? legendH(b.items, cw, 22) : lines(wordsOf(b.inl || []), fits(cw, 24)) * 34), 0);
      return { c, art, rest, top, under };
    });
    if (parts.some((p) => !p.art)) return null;
    const each = (room - over - (count - 1) * 28) / count - 56;
    const k = Math.min(...parts.map((p) => Math.min(cw / p.art.w, (each - p.top - p.under) / p.art.h, p.art.words ? 40 / p.art.words.max : 3)));
    const small = Math.min(...parts.map((p) => (p.art.words ? p.art.words.min * k : p.art.w * k > 380 ? 99 : 0)));
    if (k <= 0 || small < 15) continue;
    // (A row with a hole in it only when the charts are a good deal larger for it.)
    const worth = k * (n % cols ? 0.7 : 1);
    // (One row stands taller than its charts need, so the slide isn't empty under it.)
    const high = Math.round(Math.max(...parts.map((p) => p.top + p.under + p.art.h * k), count === 1 ? Math.min(each, 420) : 0) + 56);
    if (!best || worth > best.worth) best = { cols, k, worth, high, parts, h: over + count * high + (count - 1) * 28 };
  }
  if (!best) return null;
  const cell = ({ c, art, rest }) => {
    const W = Math.round(art.w * best.k), H = Math.round(art.h * best.k);
    return `  <div style="box-sizing: border-box; min-height: ${best.high}px; padding: 26px 28px; border: 2px solid var(--line); border-radius: 16px; display: flex; flex-direction: column; gap: 14px; min-width: 0;">\n${[c.title ? `    <p style="font-size: 30px; font-weight: 600; line-height: 1.3;">${inlHtml(c.title)}</p>` : "",
      ...rest.filter((b) => b.type === "legend").map((b) => `    ${legendHtml(b.items, 22)}`),
      `    ${art.type === "svg" ? svgHtml(art, W, H, "auto") : `<img src="${escAttr(asset(art.src) || art.src)}" alt="${escAttr(art.alt || "")}" style="display: block; width: ${W}px; height: ${H}px; margin: auto;">`}`,
      ...rest.filter((b) => b.inl).map((b) => `    <p class="t-caption">${inlHtml(b.inl)}</p>`)].filter(Boolean).join("\n")}\n  </div>`;
  };
  const html = grid(best.cols, best.parts.map(cell));
  return { html: keys ? `${legendHtml(keys, 24)}\n${html}` : html, h: best.h, drawn: true };
}

// How wide a cell's words are on one line, near enough: figures are wider than letters.
const wide = (t, size, bold) => [...t].reduce((w, c) => w + (/[\d€$£¥%+−–]/.test(c) ? 0.63 : /[\s.,:;'’il|]/.test(c) ? 0.28 : /[mwMW]/.test(c) ? 0.86 : 0.55), 0) * size * (bold ? 1.05 : 1);
// Small tables beside each other, when their words are no smaller than a slide's small print and every row stays one
// line; each as wide as it needs.
function tableSet(cards, w, room) {
  const n = cards.length, gap = 40;
  if (n > 4) return null;
  const tables = cards.map((c) => c.blocks.find((b) => b.type === "table"));
  if (tables.some((t) => !t || t.cut)) return null;
  for (const size of [28, 26, 24, 22, 20]) {
    const px = size > 24 ? 12 : 9;
    const need = tables.map((t) => { let sum = 0; for (let c = 0; c < t.rows[0].length; c++) sum += Math.max(...t.rows.map((r, i) => (i ? wide(wordsOf(r[c] || []), size) : Math.max(0, ...wordsOf(r[c] || []).split(/\s+/).map((x) => wide(x, size, true)))))) + px * 2; return sum; });
    if (need.reduce((a, x) => a + x, 0) + (n - 1) * gap > w) continue;
    const top = cards.map((c, i) => (c.title ? lines(wordsOf(c.title), fits(need[i], 30, 0.53)) * 39 + 14 : 0) + c.blocks.reduce((h, b) => h + (b.inl ? lines(wordsOf(b.inl), fits(need[i], 24)) * 34 + 14 : 0), 0));
    const tall = (py) => Math.max(...tables.map((t, i) => top[i] + size * 1.35 * 2 + py * 2 + 2 + (t.rows.length - 1) * (size * 1.35 + py * 2 + 2)));
    const py = [18, 16, 14, 12, 10, 8].find((x) => tall(x) <= room);
    if (!py) continue;
    return {
      html: `<div style="display: grid; grid-template-columns: ${need.map((x) => `${Math.round(x)}fr`).join(" ")}; gap: ${gap}px;">\n${cards.map((c, i) => `  <div style="display: flex; flex-direction: column; gap: 14px; min-width: 0;">\n${[c.title ? `    <p style="font-size: 30px; font-weight: 600; line-height: 1.3;">${inlHtml(c.title)}</p>` : "", tableHtml(tables[i], tables[i].rows[0], tables[i].rows.slice(1), { size, py, px, line: true }),
        ...c.blocks.filter((b) => b.inl).map((b) => `    <p class="t-caption">${inlHtml(b.inl)}</p>`)].filter(Boolean).join("\n")}\n  </div>`).join("\n")}\n</div>`, h: tall(py), table: true,
    };
  }
  return null;
}

// A set on as few slides as hold it, its cards shared out evenly and each of them whole; null when one card alone is too
// much (its blocks then follow each other). beside: what the lines around it need on the same slide.
function setPieces(b, w, room, beside, asset) {
  const n = b.cards.length;
  const make = (cards, r) => (b.kind === "text" ? textSet(cards, w, r) : b.kind === "drawing" ? drawingSet(cards, w, r, asset, b.keys) : tableSet(cards, w, r));
  const one = (beside < room * 0.5 && make(b.cards, room - beside)) || make(b.cards, room);
  if (one) return [one];
  for (let s = 2; s <= n; s++) {
    const per = Math.ceil(n / s);
    if (b.kind !== "text" && per < 2) break;
    if (Math.ceil(n / per) !== s) continue;
    const got = Array.from({ length: s }, (_, i) => make(b.cards.slice(i * per, i * per + per), room));
    if (got.every(Boolean)) return got.map((p) => ({ ...p, tall: true }));
  }
  return null;
}

// Stickies as cards, up to eight on a slide.
function cardPieces(b, w, room) {
  const out = [];
  const per = b.items.length <= 10 && b.items.length > 8 ? 5 * 2 : 8;
  for (let i = 0; i < b.items.length; i += per) {
    const some = b.items.slice(i, i + per);
    const cols = some.length <= 3 ? some.length : some.length === 4 || (per === 8 && some.length > 6) ? 4 : per === 10 && some.length > 8 ? 5 : 3;
    const cw = (w - (cols - 1) * 28) / cols, rows = Math.ceil(some.length / cols);
    const most = (room - (rows - 1) * 28) / rows - 56;
    let size = 32;
    for (const s of [36, 32, 28, 24, 20]) { size = s; if (Math.max(...some.map((x) => lines(readText(x.inl), fits(cw - 56, s)) * s * 1.35)) <= Math.min(most, 320)) break; }
    const ch = Math.min(most + 56, Math.max(150, ...some.map((x) => lines(readText(x.inl), fits(cw - 56, size)) * size * 1.35 + 60)));
    out.push({
      html: `<div style="display: grid; grid-template-columns: repeat(${cols}, minmax(0, 1fr)); grid-auto-rows: ${Math.round(ch)}px; gap: 28px;">\n${some.map((x) => `  <p style="padding: 28px; border-radius: 12px; background: ${x.fill || "#fdeea0"}; color: #1f2433; font-size: ${size}px; line-height: 1.35;">${inlHtml(x.inl)}</p>`).join("\n")}\n</div>`,
      h: rows * ch + (rows - 1) * 28, tall: b.items.length > per,
    });
  }
  return out;
}

// ---------- the text's outline

// Headings above the level that makes slides are parts of the deck; the ones under it stay with their slide.
export function outline(blocks) {
  const levels = blocks.filter((b) => HEAD.test(b.type) && !b.again && wordsOf(b.inl)).map((b) => Number(b.type[1]));
  const count = (l) => levels.filter((x) => x === l).length;
  const used = [...new Set(levels)].sort();
  const out = { title: null, lead: [], part: null, at: null, sections: [] };
  if (!used.length) { out.lead = blocks.filter((b) => !b.again); return out; }
  const firstAt = blocks.findIndex((b) => HEAD.test(b.type) && !b.again && wordsOf(b.inl));
  let top = used[0], from = 0;
  // A lone heading at the top is the title; everything under it is a level down.
  if (count(top) === 1 && levels[0] === top && used.length > 1 && blocks.slice(0, firstAt).every((b) => !wordsOf(b.inl || []) && !["table", "image", "code", "svg", "drawing", "html"].includes(b.type))) {
    out.title = blocks[firstAt];
    from = firstAt + 1;
    top = used[1];
  } else if (used.length === 1 && count(top) === 1 && firstAt === 0 && !blocks.some((b) => b.again)) {
    out.title = blocks[0];
    out.lead = blocks.slice(1);
    return out;
  }
  // Parts with slides in them: two or more big headings, each holding smaller ones of its own.
  const next = used.find((l) => l > top);
  const kids = blocks.slice(from).reduce((a, b) => { const l = b.again ? 0 : HEAD.exec(b.type)?.[1]; if (Number(l) === top) a.push(0); else if (Number(l) === next && a.length) a[a.length - 1]++; return a; }, []);
  const parts = next != null && count(top) >= 2 && kids.filter((k) => k >= 2).length >= 2 && kids.reduce((a, x) => a + x, 0) >= kids.length * 2;
  out.at = parts ? next : top;
  out.part = parts ? top : null;
  let cur = null;
  for (const b of blocks.slice(from)) {
    const l = HEAD.test(b.type) && wordsOf(b.inl) ? Number(b.type[1]) : 0;
    if (l && l <= out.at) { cur = { head: b, part: parts && l <= top && !b.again, blocks: [] }; out.sections.push(cur); continue; }
    (cur ? cur.blocks : out.lead).push(b);
  }
  return out;
}

// ---------- a doc's deck, designed where its words ask for it

// Figures in a line: digits with what goes with them (€1,240, 18%, 3×, 74 km), not a date's day (3 May, May 3) nor a
// year. [{text, at, end}]
const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const FIG = /(?<![\p{L}\p{N}.,])(?:[€$£¥]\s?)?\d+(?:[.,:]\d+)*(?:\s?(?:%|×|x|k|K|M|bn|km|kg|min|h|pp))?(?![\p{L}\p{N}])/gu;
export function figuresIn(t) {
  const out = [];
  for (const m of String(t).matchAll(FIG)) {
    const s = m[0], before = t.slice(0, m.index), after = t.slice(m.index + s.length);
    if (/^\d{4}$/.test(s) && +s >= 1900 && +s <= 2100) continue;
    if (/^\d{1,2}$/.test(s) && (new RegExp(`^\\s*(${MONTH})\\b`, "i").test(after) || new RegExp(`\\b(${MONTH})\\.?\\s*$`, "i").test(before))) continue;
    out.push({ text: s.replace(/\s+/g, " "), at: m.index, end: m.index + s.length });
  }
  return out;
}
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const UNITS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
// A number in words at the start of a sentence (Sixty riders, Forty-two days): {text: "60", end}, or null.
function leadingNumber(t) {
  const m = /^(a hundred|[a-z]+)(?:[- ]([a-z]+))?\b/i.exec(t);
  if (!m) return null;
  const a = m[1].toLowerCase(), b = (m[2] || "").toLowerCase();
  if (a === "a hundred") return { text: "100", end: m[1].length };
  if (TENS[a] && UNITS[b] && UNITS[b] < 10) return { text: String(TENS[a] + UNITS[b]), end: m[0].length };
  const n = TENS[a] || UNITS[a];
  return n && n > 1 ? { text: String(n), end: m[1].length } : null;
}
const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1);
// One figure and what it counts: the figure big, the line under it (the rest of the words when it starts them, else
// all of them).
function statOf(text, fig) {
  const t = text.replace(/\s+/g, " ").trim().replace(/[.!]$/, "");
  const lead = t.slice(0, fig.at).trim() === "";
  const label = lead ? capital(t.slice(fig.end).replace(/^[\s:,–—-]+/, "")) : t;
  return label ? { figure: fig.text, label } : null;
}
// A heading that names an aim or an outcome: one number may stand for its words.
const AIM = /\b(goals?|aims?|targets?|objectives?|kpis?|results?|outcomes?|in numbers|by the numbers|numbers|north star|success|metrics?)\b/i;

// A section that is figures: [{figure, label, said}] (1 to 4), or null. One sentence or two under a heading that names an
// aim, with one figure (in digits, or a number in words that starts it); or a short list, each item with one figure.
export function statsIn(head, blocks) {
  const kept = blocks.filter((b) => !(b.type === "p" && !wordsOf(b.inl || [])));
  if (!kept.length) return null;
  const items = kept.every((b) => b.type === "bullet" || b.type === "number") ? kept : null;
  if (items) {
    if (items.length > 4 || items.some((b) => b.indent)) return null;
    const out = [];
    for (const b of items) {
      const t = wordsOf(b.inl).trim(), f = figuresIn(t);
      if (t.length > 90 || f.length !== 1) return null;
      const st = statOf(t, f[0]);
      if (!st) return null;
      out.push({ ...st, said: t });
    }
    return items.length >= 2 || AIM.test(wordsOf(head)) ? out : null;
  }
  if (kept.length !== 1 || kept[0].type !== "p" || !AIM.test(wordsOf(head))) return null;
  const t = wordsOf(kept[0].inl).trim();
  if (t.length > 220 || (t.match(/[.!?](\s|$)/g) || []).length > 2) return null;
  // (The sentence with the figure stands under it; the other one is in the notes.)
  const lines = t.split(/(?<=[.!?])\s+/).filter(Boolean);
  const all = figuresIn(t);
  if (all.length > 1) return null;
  const one = lines.find((x) => figuresIn(x).length === 1) || (all.length ? null : lines.find((x) => leadingNumber(x)));
  if (!one) return null;
  const f = figuresIn(one), w = f.length ? null : leadingNumber(one);
  const fig = f.length === 1 ? f[0] : w ? { text: w.text, at: 0, end: w.end } : null;
  const st = fig && statOf(one, fig);
  return st ? [{ ...st, said: t }] : null;
}

// The doc's own colour, for the deck's accent: the colour most of its coloured words are in, when it reads well on
// white (not grey, not pale). A hex colour, or null.
export function docAccent(parts) {
  const count = new Map();
  const runs = (b) => [...(b.inl || []), ...(b.rows || []).flat(2)];
  for (const p of parts) for (const b of p.blocks || []) for (const r of runs(b)) {
    if (!r || !r.color || !r.text) continue;
    const c = cssColor(r.color);
    if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(c)) count.set(c.toLowerCase(), (count.get(c.toLowerCase()) || 0) + r.text.length);
  }
  const ok = [...count].filter(([c]) => readable(c)).sort((a, b) => b[1] - a[1]);
  return ok[0]?.[0] ?? null;
}
function readable(hex) {
  let h = hex.slice(1);
  if (h.length === 3) h = [...h].map((x) => x + x).join("");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
  const lin = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return sat >= 0.25 && 1.05 / (lum + 0.05) >= 3;
}

// ---------- slides

// A numbered list that goes on from the slide before (a long one cut in two) starts there at its own number.
function numberedFrom(body) {
  let first = true;
  const lines = body.map((l) => l && l.replace(/ data-oa-n="(\d+)" style="([^"]*)"/g, (m, n, st) => {
    const was = first; first = false;
    return ` style="${was && !/counter-set/.test(st) ? `${st} counter-set: list-item ${n};` : st}"`;
  }));
  return lines;
}

export function deckOf({ title, parts, asset = (s) => s, kept = "the original", points = false }) {
  const ops = [], left = [];
  let pointed = false;                        // some words were cut to points
  const sizes = new Map();                    // a slide of points: the size its words could be
  const pend = [];                            // a doc's deck: the pieces of the slide being made
  const slide = (layout, body, { notes = [], section, skip, size } = {}) => {
    if (ops.length >= MAX_SLIDES) return;
    body = numberedFrom(body);
    const html = slideDoc(body.map((l) => l.replace(/^(?=.)/gm, "  ")).join("\n"), { layout });
    let text = notes.filter(Boolean).join("\n\n").slice(0, 19900), from = null;
    if (points) {
      // A doc's deck: the notes say each line of the slide as a sentence, with the whole text the doc has for it, and
      // the slide keeps what they were made from (viewer/slide-said.js), so the notes panel sees when its words change.
      // (A chart, a diagram or a table: its notes, numbers or code, stay as they are written, after the words.)
      const said = new Map(), drawn = [];
      for (const p of pend.splice(0)) {
        if (p.drawn || p.table || /<(svg|img|table)\b/i.test(p.html || "")) { if (p.note) drawn.push(p.note); for (const x of slideLines(p.html)) if (!said.has(x.w)) said.set(x.w, { n: "" }); continue; }
        slideLines(p.html).forEach((x, k) => { if (!said.has(x.w)) said.set(x.w, k ? { n: "", g: true } : p.note ? { n: sayText(p.note) } : p.point ? { n: "", g: true } : { n: spoken(x.w) }); });
      }
      const lines = slideLines(html).map((x) => ({ w: x.w, ...(said.get(x.w) || { n: "" }), ...(x.l ? { l: true } : {}) }));
      const more = [...drawn, text].filter(Boolean).join("\n\n").slice(0, 9000);
      text = tell(lines, more).slice(0, 19900);
      from = { lines, made: text, ...(more ? { more } : {}) };
    }
    ops.push({ op: "slide.add", html, ...(text ? { notes: text } : {}), ...(from ? { notesFrom: from } : {}), ...(skip ? { skip: true } : {}), ...(section ? { section } : {}) });
    if (size) sizes.set(ops[ops.length - 1], size);
  };
  const eyebrow = (t) => (t ? `<p class="t-eyebrow">${escText(t.length > 90 ? t.slice(0, 88).trimEnd() + "…" : t)}</p>` : "");
  const titleOf = (inl) => {
    const t = wordsOf(inl);
    const cls = t.length <= 96 ? "t-h2" : "t-h3";
    return { words: t, html: `<h2 class="${cls}">${inlHtml(inl.map((r) => (r.text ? { ...r, b: undefined, text: r.text.replace(/\n/g, " ") } : r)))}</h2>`, h: lines(t, fits(ROOM.w, cls === "t-h2" ? 64 : 44, 0.51)) * (cls === "t-h2" ? 74 : 53) };
  };

  // (A tab with nothing but its name on it makes no slides.)
  const full = (p) => p.blocks.some((b, i) => (b.inl ? wordsOf(b.inl) && !(i === 0 && HEAD.test(b.type)) : !["divider", "toc"].includes(b.type)));
  const doc = (parts.some(full) ? parts.filter(full) : parts.slice(0, 1)).map((p) => ({ ...p, out: outline(p.blocks) }));
  const many = doc.length > 1;
  // Pictures in the middle of a line or in a table's cell: a slide has no place for them, so that is said.
  const inLines = doc.reduce((n, p) => n + p.blocks.reduce((m, b) => m + [b.inl || [], ...(b.rows || []).flat()].flat().filter((r) => r?.atom === "img").length, 0), 0);
  if (inLines) left.push(inLines === 1 ? "a picture inside a line of text" : `${inLines} pictures inside lines of text`);
  const footnotes = new Map();
  for (const p of doc) for (const b of p.blocks) if (b.type === "footnote") footnotes.set(b.fid, wordsOf(b.inl));
  const footLine = (t) => (t.length > 160 ? `${t.slice(0, Math.abs(firstSentence(t, 159)))}…` : t);
  const noteIds = (bs) => bs.flatMap((b) => (b.type === "table" ? b.rows.flat() : [b.inl || []])).flatMap((r) => r || []).filter((r) => r.atom === "fn").map((r) => r.id);

  // Pictures, tables and the rest as pieces, in a width.
  function piecesOf(blocks, w, room) {
    const out = [];
    // The lines that go with a drawing, a set or a table's first rows, when there's nothing else on the slide.
    const around = (b) => { const others = blocks.filter((x) => x !== b); return others.every((x) => x.type === "p" || x.type === "legend") ? others.reduce((h, x) => h + (x.type === "p" ? textPiece(x, w, "t-body", 32, 1.45).h : legendH(x.items, w, 24)) + GAP, 0) : 0; };
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const under = (j) => { const kids = []; while (j < blocks.length && (blocks[j].indent || 0) > (b.indent || 0)) kids.push(blocks[j++]); return kids; };
      if (HEAD.test(b.type)) {
        const t = wordsOf(b.inl);
        if (t) out.push({ html: `<h3 class="t-h3">${inlHtml(b.inl)}</h3>`, h: lines(t, fits(w, 44, 0.53)) * 53, sub: b.inl, keep: true, level: Number(b.type[1]) });
      } else if (LIST.has(b.type)) {
        const items = [];
        while (i < blocks.length && (LIST.has(blocks[i].type) || (items.length && blocks[i].type === "p" && (blocks[i].indent || 0) > 0))) items.push(blocks[i++]);
        i--;
        const some = listPieces(items.filter((x) => wordsOf(x.inl)).map((x) => (x.type === "p" ? { ...x, type: "bullet" } : x)), w, points);
        if (some.some((p) => p.cut)) pointed = true;
        out.push(...some);
      } else if (b.type === "p") {
        const ps = points && !b.names && wordsOf(b.inl) ? pointsOf(b.inl) : null;
        if (ps) { pointed = true; out.push(...listPieces(ps, w).map((p, k) => ({ ...p, note: k ? null : plain(b), moved: false }))); }
        else if (wordsOf(b.inl)) out.push({ ...textPiece(b, w, "t-body", 32, 1.45), ...(b.names ? { keep: true } : {}), ...(points ? { note: plain(b), moved: false } : {}) });
      }
      else if (b.type === "quote" || b.type === "callout") { if (wordsOf(b.inl)) out.push({ ...calloutPiece(b, w), ...(points ? { note: plain(b), moved: false } : {}) }); }
      else if (b.type === "toggle") {
        const kids = under(i + 1);
        i += kids.length;
        const inside = kids.map((k) => (k.art ? "" : k.inl ? plain(k) : k.type === "table" ? k.rows.map((r) => r.map(wordsOf).join(" | ")).join("\n") : k.text || k.alt || "")).filter(Boolean).join("\n");
        const p = wordsOf(b.inl) ? listPieces([{ type: "bullet", inl: b.inl, indent: 0 }], w)[0] : null;
        if (p) out.push({ ...p, note: [p.note, inside ? `${wordsOf(b.inl)}:\n${inside}` : null].filter(Boolean).join("\n") || null, moved: p.moved || !!inside });
        else if (inside) out.push({ html: "", h: 0, note: inside, moved: true });
        for (const k of kids) if (k.type === "image") out.push(picturePiece(k, asset)); else if (k.art) out.push(drawingPiece(k, w, room));
      } else if (b.type === "table") {
        // The short lines right above and below a table stay with it, on its first and last slide.
        const near = [out[out.length - 1], blocks[i + 1]?.type === "p" && !/:\s*$/.test(wordsOf(blocks[i + 1].inl)) ? textPiece(blocks[i + 1], w, "t-body", 32, 1.45) : null].map((p) => (p?.h && !p.point && !p.sub && p.h < 150 ? p.h + GAP : 0));
        if (!b.rows.some((r) => r.some((c) => wordsOf(c)))) continue;
        // The first rows of a long one: ten, or down to eight when that keeps them on one slide with the lines around.
        if (b.cut) {
          const beside = Math.min(around(b), room * 0.4) + 62, foot = b.cut.foot || 0, has = b.rows.length - 1 - foot, under = foot ? b.rows.slice(-foot) : [];
          let n = has, some = null;
          for (; n >= Math.min(8, has); n--) { some = tablePieces({ ...b, rows: [...b.rows.slice(0, n + 1), ...under] }, w, room - beside, () => {}); if (some.length === 1) break; }
          if (some.length > 1) { n = has; some = tablePieces(b, w, room - 62, () => {}); }
          const { all, drawn, of, name } = b.cut, num = (x) => x.toLocaleString("en-US");
          left.push(`${num(all - n)} more ${of}${name ? ` of “${cutWords(name, 80)}”` : ""}: the slide has the first ${n} of ${num(all)}${drawn < all ? `, ${kept} itself shows ${num(drawn)}` : ""}`);
          out.push(...some, { html: `<p class="t-caption">The first ${n} of ${num(all)} ${escText(of)}.</p>`, h: 34, short: true, text: true, foot: true });
          continue;
        }
        let some = tablePieces(b, w, room - near[0] - near[1], () => {}, points);
        if (some.length > 1) some = tablePieces(b, w, room - Math.max(...near), (s) => left.push(s), points);
        out.push(...some);
      }
      else if (b.type === "image") out.push(picturePiece(b, asset));
      else if (b.type === "svg" || b.type === "drawing") {
        // A drawing leaves room for the few words that go with it.
        const others = blocks.filter((x) => x !== b && !["svg", "drawing"].includes(x.type));
        const beside = others.every((x) => x.type === "p") ? others.reduce((h, x) => h + textPiece(x, w, "t-body", 32, 1.45).h + GAP, 0) : 0;
        const name = blocks[i - 1]?.names ? out[out.length - 1] : null;
        out.push(drawingPiece(b, w, blocks.length === others.length + 1 && beside < room * 0.45 ? room - beside - 2 : room - (name ? name.h + GAP + 2 : 0)));
      }
      else if (b.type === "html") out.push({ html: b.html, h: b.h, note: b.note || null, tall: !!b.tall, drawn: true });
      else if (b.type === "figures") out.push(...figurePieces(b, w, room));
      else if (b.type === "legend") { if (b.items.length) out.push({ html: legendHtml(b.items, 24), h: legendH(b.items, w, 24), keep: true }); }
      else if (b.type === "pairs") out.push(...tablePieces({ header: false, aligns: [null, "right"], rows: b.rows.map((r) => r.map((t) => [{ text: t }])) }, w, room, (s) => left.push(s)));
      else if (b.type === "set") {
        const some = setPieces(b, w, room, around(b), asset);
        if (some) out.push(...some.map((p) => ({ ...p, set: true })));
        else out.push(...piecesOf([...(b.keys ? [{ type: "legend", items: b.keys }] : []), ...b.cards.flatMap((c) => [...(c.title ? [{ type: "h3", inl: c.title }] : []), ...c.blocks.map((x) => (x.type === "value" ? { ...x, type: "p" } : x))])], w, room));
      }
      else if (b.type === "cards") out.push(...cardPieces(b, w, room));
      else if (b.type === "code") { if (String(b.text || "").trim()) out.push(codePiece(b, w, room)); }
    }
    return out;
  }

  const cutWords = (t, n) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
  // Which slides have the rest of their words in the speaker notes.
  const short = [];
  // (A doc's deck: the pieces go to the slide made next, which says each of its lines in the notes.)
  const notesOf = (pieces, name) => {
    if (pieces.some((p) => p.moved) && !short.includes(name)) short.push(name);
    if (points) { pend.push(...pieces); return []; }
    return pieces.map((p) => p.note);
  };

  const gapOf = (a, b) => (a.point && b.point ? 18 : GAP);
  // A slide of one or two lines of text shows them larger.
  const sparse = (ps) => ps.length <= 2 && ps.every((p) => p.text) && heightOf(ps) < 220;
  const heightOf = (ps) => ps.reduce((h, p, i) => h + p.h + (i && p.h ? gapOf(ps[i - 1], p) : 0), 0);

  // Pieces over slides, the way that costs least: few slides, none with one leftover line, none so full that it has to
  // shrink, and a break where the text has one (before a small heading or a line that starts a list, never right after).
  function share(pieces, room) {
    const n = pieces.length;
    const starts = (i) => pieces[i].sub || (pieces[i].keep && !pieces[i].point) || (!pieces[i].point && pieces[i - 1]?.point);
    const breakCost = (i) => {           // a slide ends before piece i
      if (pieces[i - 1].keep || (pieces[i - 1].short && pieces[i].point && !pieces[i - 1].point)) return 20;
      if (pieces[i].lvl) return 0.8;
      if (starts(i)) return 0;
      const first = !pieces[i - 1].point || pieces[i - 2] == null || !pieces[i - 2].point, last = !pieces[i + 1]?.point;
      return pieces[i].point ? 0.45 + (first || last ? 0.6 : 0) : 0.1;
    };
    const under = [];                    // the level of the small heading each piece is under
    pieces.forEach((p, i) => { under[i] = p.sub ? p.level : under[i - 1] || 0; });
    const best = Array(n + 1).fill(Infinity), from = Array(n + 1).fill(0);
    best[0] = 0;
    for (let j = 1; j <= n; j++) for (let i = j - 1; i >= 0; i--) {
      const h = heightOf(pieces.slice(i, j));
      if (h > room && j - i > 1) break;
      const bare = Math.max(0, 1 - h / room);
      // The end of one small heading's text and then the next heading: the first would stand under no name.
      let loose = 0;
      if (i && under[i] && !pieces[i].sub) for (let k = i + 1; k < j; k++) if (pieces[k].sub && pieces[k].level <= under[i]) { loose = 1.6; break; }
      const cost = best[i] + 0.5 + loose + bare * bare * (n > 1 ? 0.9 : 0) + (j < n ? breakCost(j) : 0);
      if (cost < best[j]) { best[j] = cost; from[j] = i; }
    }
    const out = [];
    for (let j = n; j > 0; j = from[j]) out.unshift(pieces.slice(from[j], j));
    return out;
  }

  // One heading and what's under it.
  function section(head, blocks, over, sectionName) {
    const t0 = titleOf(head);
    const small = over ? 60 : 0;
    const room = ROOM.h - t0.h - small - GAP - 26;
    const fns = [...new Set(noteIds([{ inl: head }, ...blocks]))].filter((x) => footnotes.has(x));
    const foot = fns.length ? `<p class="t-caption" style="margin-top: auto;">${fns.map((x) => `<sup>${escText(x)}</sup> ${escText(footLine(footnotes.get(x)))}`).join("<br>")}</p>` : "";
    // What the foot of the slide cuts short, or a slide without room for one, is in the notes.
    const footNotes = (all) => fns.filter((x) => all || footnotes.get(x).length > 160).map((x) => `Footnote ${x}: ${footnotes.get(x)}`).join("\n");
    const put = (pieces, more, title = t0, eb = over) => {
      let open = pieces.filter((p) => p.html);
      // Figures with nothing but a line or two beside them fill the slide.
      const lone = open.filter((p) => !p.text), space = ROOM.h - title.h - (eb ? 60 : 0) - GAP - 26;
      if (lone.length === 1 && lone[0].grow) { const big = lone[0].grow(space - (heightOf(open) - lone[0].h)); if (heightOf(open) - lone[0].h + big.h <= space) open = open.map((p) => (p === lone[0] ? { ...p, ...big } : p)); }
      // A doc's slide of a few points shows them as large as they fit (numbers stay in their margin at 40px).
      const at = (z) => heightOf(open.map((p) => ({ ...p, h: lines(p.words, fits(ROOM.w - p.pad, z)) * z * 1.35 + (p.label ? 12 : 0) + (p.extra || 0) })));
      const large = points && open.length <= 6 && open.every((p) => p.words != null) ? [56, 48, 40].find((z) => (z === 40 || !open.some((p) => p.num)) && at(z) <= space * (z > 40 ? 0.8 : 1)) : null;
      const bump = (html, z) => html.replace(/^<p class="t-body( oa-bullet)?"(?: style="([^"]*)")?/, (_, b = "", st = "") => `<p class="t-lead${b}"${z !== 40 || st ? ` style="${z !== 40 ? `font-size: ${z}px; ` : ""}${st}"` : ""}`);
      const body = [eyebrow(eb), title.html, ...(large ? open.map((p) => bump(p.html, large)) : sparse(open) ? open.map((p) => p.html.replace('class="t-body"', 'class="t-lead"')) : open.map((p) => p.html))];
      if (more) body.push(`<p class="t-caption" style="position: absolute; right: 128px; top: 52px;">${more}</p>`);
      const marks = [title.html, ...pieces.map((p) => p.html)].some((h) => /<sup>/.test(h));
      if (marks && foot) body.push(foot);
      slide(open.some((p) => p.table) ? "table" : "bullets", body.filter(Boolean), { notes: [...notesOf(pieces, title.words), marks && footNotes()], section: sectionName, size: large });
    };
    const all = piecesOf(blocks, ROOM.w, room);
    if (!all.some((p) => p.html)) { put(all, ""); return; }

    // A doc's figures, when its words are figures: a goal in one number, a few results each with its own. Big numbers.
    const stats = points && !fns.length ? statsIn(head, blocks) : null;
    if (stats) {
      const one = stats.length === 1;
      const cells = stats.map((x) => ({
        html: `  <div class="oa-stat" style="display: flex; flex-direction: column; gap: ${one ? 20 : 12}px;${one ? "" : " padding-top: 32px; border-top: 3px solid var(--ink);"}">\n    <p class="${one ? "t-display" : "t-h1"}" style="color: var(--accent);${one ? " font-size: 200px; line-height: 1;" : ""}">${escText(x.figure)}</p>\n    <p class="${stats.length <= 3 ? "t-lead" : "t-body"}">${escText(x.label)}</p>\n  </div>`,
        note: x.said, text: true,
      }));
      const grid = `flex: 1 1 auto; display: grid; grid-template-columns: ${one ? "1fr" : stats.length === 3 ? "1fr 1fr 1fr" : "1fr 1fr"}; align-content: center; gap: 88px ${stats.length === 3 ? 72 : 112}px`;
      slide("numbers", [eyebrow(over), t0.html, `<div class="oa-stats" style="${grid}">\n${cells.map((c) => c.html).join("\n")}\n</div>`].filter(Boolean), { notes: notesOf(cells, t0.words), section: sectionName });
      return;
    }
    // A short text and one picture: side by side.
    const pics = all.filter((p) => p.picture), rest = all.filter((p) => !p.picture);
    // A doc's picture with a line or two about it: the picture large, its heading and words beside it.
    const said = blocks.filter((b) => b.type !== "image");
    if (points && !over && !fns.length && pics.length === 1 && said.length && said.length <= 2 && said.every((b) => b.type === "p") && said.reduce((n, b) => n + wordsOf(b.inl).length, 0) <= 320) {
      const words = said.map((b) => textPiece(b, 640, "t-lead", 40, 1.35, { max: 400 }));
      const img = pics[0].html.replace(/style="[^"]*"/, 'class="oa-image" style="object-fit: contain; object-position: left center; background: none;"');
      slide("image-caption", [img, t0.html, ...words.map((p) => p.html)], { notes: notesOf(words, t0.words), section: sectionName });
      return;
    }
    if (pics.length === 1 && rest.some((p) => p.html) && !rest.some((p) => p.table || p.drawn || p.sub)) {
      const half = piecesOf(blocks.filter((b) => b.type !== "image"), 760, room);
      if (heightOf(half) <= room) {
        slide("two-columns", [eyebrow(over), t0.html, `<div class="oa-cols" style="flex: 1 1 auto; min-height: 0;">`, `  <div class="oa-col">\n${half.map((p) => p.html).join("\n")}\n  </div>`, `  <div class="oa-col">\n${pics[0].html}\n  </div>`, "</div>"].filter(Boolean), { notes: [...notesOf(half, t0.words), footNotes(true)], section: sectionName });
        return;
      }
    }
    // A chart or a diagram with more text than stands over and under it: beside it, when it's no wide one.
    const arts = blocks.filter((b) => b.art);
    if (arts.length === 1 && arts[0].w < arts[0].h * 2.4 && heightOf(all) > room && !all.some((p) => p.table || p.picture || p.sub)) {
      const half = piecesOf(blocks.filter((b) => !b.art), 700, room), art = drawingPiece(arts[0], 868, room);
      if (half.some((p) => p.html) && heightOf(half) <= room) {
        slide("two-columns", [eyebrow(over), t0.html, `<div class="oa-cols" style="flex: 1 1 auto; min-height: 0;">`, `  <div class="oa-col" style="flex: 0 0 700px;">\n${half.map((p) => p.html).join("\n")}\n  </div>`, `  <div class="oa-col">\n${art.html}\n  </div>`, "</div>"].filter(Boolean), { notes: [...notesOf(half, t0.words), art.note, footNotes(true)], section: sectionName });
        return;
      }
    }
    // Two or three lists, each under its own line: columns.
    const cols = columnsOf(all, blocks, room);
    if (cols) { slide("two-columns", [eyebrow(over), t0.html, cols.html].filter(Boolean), { notes: [...notesOf(cols.pieces, t0.words), footNotes(true)], section: sectionName }); return; }

    // Runs that share a slide; a picture, or a table over several slides, takes its own, with the line above it ("Here's
    // the list:") and the one below.
    const runs = [];
    const line = (p) => p && p.html && !p.point && !p.tall && !p.picture && !p.table && p.h < 150;
    for (let i = 0; i < all.length; i++) {
      const p = all[i], cur = runs[runs.length - 1];
      if (!p.tall && !p.picture) { if (cur && !cur.alone) cur.push(p); else runs.push([p]); continue; }
      const r = Object.assign([p], { alone: true });
      for (let last; cur && !cur.alone && (last = cur[cur.length - 1]) && line(last) && (last.keep || last.sub || cur.length === 1 || (r.length === 1 && !last.point)) && heightOf([last, ...r]) <= room + 4; ) r.unshift(cur.pop());
      if (cur && !cur.length) runs.pop();
      if (line(all[i + 1]) && !all[i + 1].keep && !all[i + 1].sub && heightOf([...r, all[i + 1]]) <= room + 4 && !all[i + 2]?.point) r.push(all[++i]);
      runs.push(r);
    }
    const slides = runs.flatMap((r) => (r.alone ? [r] : share(r, room)));
    // A smaller heading that starts a slide is its title, and the one above it goes over it; with another of its own
    // size further down, both stay under the one above.
    let sub = null;
    const named = slides.map((ps) => {
      const subs = ps.filter((p) => p.sub), over = (p) => subs.some((x) => x !== p && x.level <= p.level);
      const at = ps[0].sub ? ps[0] : sub, own = at && !over(at) ? at : null;
      if (subs.length) sub = subs[subs.length - 1];
      return { ps: own && own === ps[0] ? ps.slice(1) : ps, own: own?.sub || null };
    });
    const keyOf = (r) => (r.own ? wordsOf(r.own) : "");
    for (let i = 0; i < named.length; i++) {
      const same = named.filter((r) => keyOf(r) === keyOf(named[i]));
      const k = same.indexOf(named[i]) + 1;
      const more = same.length > 1 ? `${k}/${same.length}` : "";
      const r = named[i];
      put(r.ps, more, titleOf(r.own || head), r.own ? wordsOf(head) : over);
    }
  }

  // Groups that each start with a small heading or a line ending in a colon, short enough to stand beside each other.
  function columnsOf(all, blocks, room) {
    if (all.some((p) => p.table || p.picture || p.drawn || p.tall)) return null;
    const starts = [];
    blocks.forEach((b, i) => { if (HEAD.test(b.type) || (b.type === "p" && LIST.has(blocks[i + 1]?.type) && wordsOf(b.inl).length <= 70)) starts.push(i); });
    if (starts.length < 2 || starts.length > 3 || starts[0] !== 0) return null;
    const groups = starts.map((s, i) => blocks.slice(s, starts[i + 1]));
    if (groups.some((g) => g.length < 2 || g.length > 8)) return null;
    const w = (ROOM.w - 96 * (groups.length - 1)) / groups.length;
    const cols = groups.map((g) => piecesOf([{ ...g[0], type: "h3" }, ...g.slice(1)], w, room));
    const hs = cols.map(heightOf);
    if (Math.max(...hs) > room || Math.max(...hs) > 3 * Math.min(...hs)) return null;
    // One slide holds it all either way: side by side only when it reads better than a long column.
    if (heightOf(all) < room * 0.5) return null;
    return {
      html: `<div class="oa-cols">\n${cols.map((c) => `  <div class="oa-col">\n${c.map((p) => p.html).join("\n")}\n  </div>`).join("\n")}\n</div>`,
      pieces: cols.flat(),
    };
  }

  // ---------- the deck

  const first = doc[0]?.out;
  let lead = first?.lead || [];
  const name = first?.title ? first.title.inl : [{ text: title }];
  // The title slide: the title, and the text's first line when it's short enough to be a subtitle.
  let sub = null;
  const at = lead.findIndex((b) => b.type !== "divider" && b.type !== "toc" && (wordsOf(b.inl || []) || !b.inl));
  const firstLine = at >= 0 && ["p", "quote"].includes(lead[at].type) ? wordsOf(lead[at].inl) : "";
  if (firstLine && !/:$/.test(firstLine) && (first.title || first.sections.length || lead.length > 1)) {
    if (firstLine.length <= SUB) {
      sub = [lead[at]];
      // More short lines right after it go along, while the title slide stays light.
      for (let n = firstLine.length; lead[at + sub.length]?.type === "p" && sub.length < 3; ) { const t = wordsOf(lead[at + sub.length].inl); if (!t || /:$/.test(t) || (n += t.length) > 200) break; sub.push(lead[at + sub.length]); }
    // One longer paragraph before a picture or the first heading: its first sentence, not a slide with one line on it.
    } else if (firstSentence(firstLine, SUB) > 0 && !(lead[at + 1]?.inl && lead[at + 1].type !== "footnote")) sub = [lead[at]];
    const all = new Set(sub);
    lead = lead.filter((b) => !all.has(b));
  }
  const big = wordsOf(name).length <= 60 ? "t-display" : "t-h1";
  // (A doc's deck: a subtitle of one sentence, the rest in the notes.)
  const subs = (sub || []).map((b) => textPiece(b, ROOM.w, "t-lead", 36, 1.4, { max: points ? POINT : SUB })).map((p) => (points ? { ...p, moved: false } : p));
  slide("title", [`<h1 class="${big}">${inlHtml(name)}</h1>`, ...subs.map((p) => p.html)], { notes: [...notesOf(subs, wordsOf(name)), ...noteIds([{ inl: name }, ...(sub || [])]).filter((x) => footnotes.has(x)).map((x) => `Footnote ${x}: ${footnotes.get(x)}`)] });

  const tocOf = (p) => p.out.sections.map((s) => s.head).filter((h) => p.out.part == null || Number(h.type[1]) === p.out.part);
  doc.forEach((p, pi) => {
    const o = p.out;
    let names = null;
    let body = pi ? o.lead : lead, title = o.title?.inl;
    if (many) {
      // "Tab 2" is no name for a part: its own heading is.
      const own = wordsOf(o.title?.inl || []);
      names = (/^tab \d+$/i.test(p.title || "") ? own : p.title) || own || `Part ${pi + 1}`;
      // A tab that opens with its own name says it once, with the line or two under it.
      const twice = title && nameKey(names) === nameKey(own), lines = [];
      if (twice && pi) {
        const text = body.filter((b) => b.type !== "toc" && b.type !== "divider");
        for (let n = 0; text[lines.length]?.type === "p" && lines.length < 3 && (n += wordsOf(text[lines.length].inl).length) <= 220; ) lines.push(text[lines.length]);
        body = body.filter((b) => !lines.includes(b));
      }
      if (pi || nameKey(names) !== nameKey(wordsOf(name))) slide("section", [`<h2 class="t-h1">${twice ? inlHtml(title) : escText(names)}</h2>`, ...lines.map((b) => `<p class="t-lead">${inlHtml(b.inl)}</p>`)], { section: names });
    }
    const here = body.filter((b) => b.type !== "toc" && b.type !== "divider" && b.type !== "footnote");
    if (p.blocks.some((b) => b.type === "toc") && o.sections.length > 1) {
      const heads = tocOf(p).map((h) => ({ type: "bullet", indent: 0, inl: h.inl }));
      section([{ text: "Contents" }], heads.slice(0, 18), null, names);
    }
    if (here.some((b) => !b.inl || wordsOf(b.inl))) section(title || [{ text: pi ? names : wordsOf(name) }], here, null, names);
    let part = null;
    for (const s of o.sections) {
      const bs = s.blocks.filter((b) => b.type !== "toc" && b.type !== "divider" && b.type !== "footnote");
      if (s.part) {
        part = wordsOf(s.head.inl);
        names = many ? names : part;
        const one = bs.filter((b) => !b.inl || wordsOf(b.inl));
        const short = one.length === 1 && one[0].type === "p" && wordsOf(one[0].inl).length <= 200;
        // (With figures of its own it needs no slide that only says its name.)
        if (!one.some((b) => b.type === "figures")) slide("section", [`<h2 class="t-h1">${inlHtml(s.head.inl)}</h2>`, short ? `<p class="t-lead">${inlHtml(one[0].inl)}</p>` : ""].filter(Boolean), { section: names });
        if (one.length && !short) section(s.head.inl, bs, null, names);
        continue;
      }
      section(s.head.inl, bs, part === wordsOf(s.head.inl) ? null : part, names);
    }
  });

  if (ops.length >= MAX_SLIDES) left.push(`what comes after slide ${MAX_SLIDES}`);
  const noted = short.length ? [`part of the words ${short.length > 4 ? `on ${short.length} slides, “${cutWords(short[0], 60)}” the first` : `on ${short.map((t) => `“${cutWords(t, 60)}”`).join(", ").replace(/, (?=[^,]*$)/, short.length > 1 ? " and " : ", ")}`}: all of it is in the speaker notes`] : [];
  // Points are as large on every slide as on the fullest one.
  const least = Math.min(...sizes.values());
  for (const [o, z] of sizes) if (z > least) o.html = o.html.replaceAll(`font-size: ${z}px; `, least === 40 ? "" : `font-size: ${least}px; `).replaceAll(' style=""', "");
  if (pointed) noted.push("the words are cut to points: each slide's speaker notes have the whole text");
  return { ops, left, noted, kept, ...(points ? { accent: docAccent(parts) } : {}) };
}

// The last slide, skipped when presenting: what isn't in the deck.
export function leftSlide(left, kept) {
  const body = [`<h2 class="t-h2">Not on these slides</h2>`, `<p class="t-body">Still in ${escText(kept)}. This slide is skipped when you present.</p>`, ...left.slice(0, 12).map((t) => `<p class="t-body oa-bullet" style="margin-left: 38px;">${escText(t[0].toUpperCase() + t.slice(1))}</p>`)];
  return { op: "slide.add", skip: true, html: slideDoc(body.map((l) => "  " + l).join("\n"), { layout: "bullets" }), ...(left.length > 12 ? { notes: left.join("\n") } : {}) };
}
