// What a slide says, line by line, and speaker notes written as sentences to read aloud. lib/turn-deck.mjs writes a
// doc's deck with them and keeps, on each slide, what its notes were made from:
//
//   notesFrom: {lines: [{w, n, l?, g?}], made?, more?}
//     w     a line of the slide (slideLines), as it was when the notes were made
//     n     what the notes say for it ("" for nothing of its own); l: an item of a list (said in one paragraph with
//           the items next to it); g: said by the line before it (a paragraph cut to points says it once)
//     made  the notes as they were made: while the notes are still that, nobody has typed in them
//     more  what the notes say besides the lines (footnotes, a diagram's code), at their end
//
// The notes panel (viewer/slides.js) sees when the slide's lines are not those any more (a person or an agent changed
// the words) and says so, with one click to take the new words in: notes nobody typed in are told again from the
// lines as they are now (what is still there keeps what the doc said about it); notes somebody typed in only get the
// new lines added at their end. Plain JavaScript, runs in Node and in browsers.

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const unent = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== "#") return ENT[e.toLowerCase()] ?? m;
  const c = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : m;
});
const plainText = (h) => unent(h.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

// The lines of a slide's file in the order they read: each paragraph, list item, heading under the title, quote and
// table cell, {w: its words, l: true for a list's item}. The slide's title (its first big heading) isn't one.
export function slideLines(html) {
  let b = String(html || "");
  const at = b.search(/<body[\s>]/i);
  if (at >= 0) b = b.slice(at);
  b = b.replace(/<(style|script|aside|svg|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, "");
  const out = [];
  let title = false;
  for (const m of b.matchAll(/<(h[1-6]|p|li|blockquote|figcaption|td|th)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi)) {
    const tag = m[1].toLowerCase(), w = plainText(m[3]);
    if (!w || /\bdata-oa-placeholder\b/i.test(m[2])) continue;
    if (!title && (tag === "h1" || tag === "h2")) { title = true; continue; }
    out.push({ w: w.slice(0, 1000), ...(tag === "li" || /\boa-bullet\b/.test(m[2]) ? { l: true } : {}) });
  }
  return out.slice(0, 80);
}

const ORDINAL = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth"];
// A line as a sentence to say: no list marks before it, and an end.
export function spoken(line) {
  let t = String(line || "").replace(/\s+/g, " ").trim();
  let lead = "";
  const num = /^(\d{1,3})[.)]\s+(?=\S)/.exec(t);
  if (num) { const n = Number(num[1]); lead = n >= 1 && n <= ORDINAL.length ? `${ORDINAL[n - 1]}: ` : "Then: "; t = t.slice(num[0].length); }
  else t = t.replace(/^(?:[-*+•–—▪◦]\s*|\[[ xX]\]\s+)/, "");
  t = t.replace(/^\*\*(.*)\*\*$/, "$1").trim();
  if (!t) return "";
  if (!/[.!?:;…]["”’')\]]*$/.test(t)) t += ".";
  return lead + t;
}

// Notes as a doc's deck writes them: each line of a text (lines are put one after another: a paragraph's lines, a
// list's items) said as a sentence, in one paragraph.
export function sayText(text) {
  return String(text || "").split(/\n+/).map(spoken).filter(Boolean).join(" ");
}

// The notes of some lines: a list's items in one paragraph, every other line one of its own.
export function tell(lines, more = "") {
  const paras = [];
  let list = false;
  for (const x of lines) {
    if (!x.n) continue;
    if (x.l && list && paras.length) paras[paras.length - 1] += " " + x.n;
    else paras.push(x.n);
    list = !!x.l;
  }
  if (more) paras.push(more);
  return paras.join("\n\n");
}

const sameLines = (a, b) => a.length === b.length && a.every((x, i) => x.w === b[i].w);

// Whether the slide (its file's text) says something else than when its notes were made: null when it doesn't (or
// the slide keeps no notesFrom), else {typed: somebody typed in the notes, added: lines that weren't there, gone: lines
// that aren't there any more}.
export function notesChanged(slide, html) {
  const from = slide?.notesFrom;
  if (!from || !Array.isArray(from.lines) || html == null) return null;
  const now = slideLines(html);
  if (sameLines(now, from.lines)) return null;
  const was = new Set(from.lines.map((x) => x.w)), is = new Set(now.map((x) => x.w));
  return {
    typed: typeof from.made !== "string" || from.made !== (slide.notes || ""),
    added: now.filter((x) => !was.has(x.w)).map((x) => x.w),
    gone: from.lines.filter((x) => !is.has(x.w)).map((x) => x.w),
  };
}

// The lines as they are now, each with what the notes said about it when it was there already, else the line itself
// said. Lines said together (a paragraph cut to points: the first says it all, g on the rest) keep that only while
// every one of them is still there: one changed, and each is said as it stands now.
function linesNow(from, now) {
  const old = new Map();
  from.lines.forEach((x, i) => { if (!old.has(x.w)) old.set(x.w, i); });
  const there = new Set(now.map((x) => x.w));
  const head = (i) => { while (i > 0 && from.lines[i].g) i--; return i; };
  const whole = (h) => { for (let i = h; i < from.lines.length && (i === h || from.lines[i].g); i++) if (!there.has(from.lines[i].w)) return false; return true; };
  return now.map((x) => {
    const i = old.get(x.w);
    const o = i == null ? null : from.lines[i];
    const kept = o && whole(head(i));
    return kept ? { w: x.w, n: o.n || "", ...(x.l ? { l: true } : {}), ...(o.g ? { g: true } : {}) } : { w: x.w, n: spoken(x.w), ...(x.l ? { l: true } : {}) };
  });
}

// One click on the notes panel's line: {notes, notesFrom} to write. Notes nobody typed in are told again from the
// slide as it is; typed ones keep every word and get the new lines at their end.
export function takeNewWords(slide, html) {
  const from = slide.notesFrom, now = slideLines(html), lines = linesNow(from, now);
  const typed = typeof from.made !== "string" || from.made !== (slide.notes || "");
  if (!typed) {
    const notes = tell(lines, from.more || "");
    return { notes, notesFrom: { lines, made: notes, ...(from.more ? { more: from.more } : {}) } };
  }
  const was = new Set(from.lines.map((x) => x.w));
  const add = tell(now.filter((x) => !was.has(x.w)).map((x) => ({ ...x, n: spoken(x.w) })));
  const mine = String(slide.notes || "").trimEnd();
  return { notes: add ? (mine ? `${mine}\n\n${add}` : add) : slide.notes || "", notesFrom: { ...from, lines } };
}

// The panel's Keep: the notes stay as they are and the slide as it is now is what they were made from.
export function keepNotes(slide, html) {
  const from = slide.notesFrom;
  return { notesFrom: { ...from, lines: linesNow(from, slideLines(html)) } };
}

// notesFrom as an op may set it: the right shape and size, or an error.
export function checkNotesFrom(v, max) {
  if (v == null) return null;
  const isObj = (o) => o && typeof o === "object" && !Array.isArray(o);
  if (!isObj(v) || !Array.isArray(v.lines) || v.lines.length > 80) throw new Error("notesFrom is {lines: [{w, n}], made?, more?}");
  const lines = v.lines.map((x) => {
    if (!isObj(x) || typeof x.w !== "string" || (x.n != null && typeof x.n !== "string")) throw new Error("each of notesFrom's lines is {w, n}");
    return { w: x.w.slice(0, 1000), n: String(x.n || "").slice(0, max), ...(x.l ? { l: true } : {}), ...(x.g ? { g: true } : {}) };
  });
  const out = { lines };
  if (typeof v.made === "string") out.made = v.made.slice(0, max);
  if (typeof v.more === "string" && v.more) out.more = v.more.slice(0, max);
  if (JSON.stringify(out).length > max * 3) throw new Error("notesFrom is too long");
  return out;
}
