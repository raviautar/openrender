// The comments of a Word file that came back, beside the ones on the doc (lib/docx-in.mjs back): which are here already,
// under which one an answer goes, and which were deleted here since. By the words alone it can't be told: "Why?" on one
// line and "Why?" on another are two comments, and "Yes" under one isn't "Yes" under the other. So a comment is the one
// here when it stands on the same words, or was written in the same second (its words here may have changed since), each
// with one of the doc's; an answer when it is in that comment's own thread.
//
//   wordSays(x)                      how a comment of the file ({author, text}) reads here: "Mila (in Word): Why?"
//   pairComments(all, threads, {here, file})  -> Map(comment of the file -> thread). here, file: the plain words of the
//                                    doc as it is and of the file (functions, read only when they are needed)
//   answersNotIn(c, thread)          -> c's replies that aren't in the thread
//   goneMark(m, quote)               what is kept of a message deleted here (its marks, not its words)
//   goneOf(list, marks) -> Set       which of the file's comments and answers those are

import crypto from "node:crypto";
import { plainOf } from "../viewer/doc-md.js";

const text = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
const clock = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? Math.floor(t / 1000) : null; };
const mark = (v) => crypto.createHash("sha256").update(text(v)).digest("hex").slice(0, 16);
export const wordSays = (x) => (x.author ? `${x.author} (in Word): ${x.text}` : x.text).slice(0, 4000);
// Who said it and what, also of one brought in from Word before, by whoever brought it.
// x: a comment of the file ({author, text, at}) or a message here (its author {name, kind}).
const read = new WeakMap(), quotes = new WeakMap();
function heard(x) {
  let r = read.get(x);
  if (!r) {
    const w = /^([^\n]{1,60}?) \(in Word\): ([\s\S]+)$/.exec(String(x.text ?? "")), name = typeof x.author === "string" ? x.author : x.author?.name || "";
    read.set(x, r = { by: w ? w[1] : name, says: text(w ? w[2] : x.text), all: text(x.text), at: clock(x.at) });
  }
  return r;
}

const sameTime = (x, m) => heard(x).at != null && heard(x).at === heard(m).at;
// A file without dates has no names either (Word takes both out together): then who isn't known, not another.
const sameHand = (x, m) => heard(x).at == null || !x.author || heard(x).by === heard(m).by;
// (the first 4,000 letters: a longer one was cut there when it came; one reworded here since, by its time)
const sameWords = (x, m) => heard(x).says === heard(m).says || (x.text.length > 3900 && text(wordSays(x)) === heard(m).all) || (!!m.editedAt && sameTime(x, m) && sameHand(x, m));
// Word writes the time on the wall as if it were UTC: one just written lies ahead, and is kept here as now.
const nearTime = (x, at) => heard(x).at == null || (at != null && Math.abs(heard(x).at - at) <= 14 * 3600);

// 2: the same words with the same words round them; 1: round one side (the other was changed since); 0: elsewhere.
export const quoteOf = (a) => a?.head ?? a?.quote ?? "";
const on = (a) => { if (!a) return ""; let q = quotes.get(a); if (q == null) quotes.set(a, q = text(quoteOf(a))); return q; };
function samePlace(c, a) {
  if (!on(c) || on(c) !== on(a)) return 0;
  const side = (x, y, end) => { x = String(x || ""); y = String(y || ""); const n = Math.min(x.length, y.length, 32); return !x && !y ? 1 : n && (end ? x.slice(-n) === y.slice(-n) : x.slice(0, n) === y.slice(0, n)) ? 2 : 0; };
  const l = side(c.before, a.before, true), r = side(c.after, a.head != null ? "" : a.after, false);
  return l && r ? 2 : l === 2 || r === 2 ? 1 : 0;
}
const plain = (blocks) => blocks.map((b) => (b.rows ? b.rows.flat().map((cell) => (cell || []).map((r) => r.text || "").join("")).join("\n") : plainOf(b) || "")).map((t) => t.split("\n").map(text).join("\n")).join("\n");
const stands = (c, quote, words) => !!text(quote) && words.includes(text(`${String(c.before || "").slice(-32)}${quote}${c.head != null ? "" : String(c.after || "").slice(0, 32)}`));

export function pairComments(all, threads, { here = () => [], file = () => [] } = {}) {
  let hereWords = null, fileWords = null;
  const out = new Map(), found = [], took = new Set();
  const offHere = new Map(), offFile = new Map(), once = (m, k, fn) => { if (!m.has(k)) m.set(k, fn()); return m.get(k); };
  const like = new Map(), put = (k, t) => { const l = like.get(k); if (!l) like.set(k, [t]); else l.push(t); };
  for (const t of threads) {
    const m = t.kind !== "chat" && t.messages?.[0];
    if (!m) continue;
    put(heard(m).says, t);
    if (m.editedAt || heard(m).all.length > 3900) put("", t);
  }
  for (const c of all) for (const t of new Set([...(like.get(heard(c).says) || []), ...(like.get("") || [])])) {
    const m = t.messages[0];
    if (!sameWords(c, m)) continue;
    const at = samePlace(c, t.anchor), hand = sameHand(c, m), then = sameTime(c, m);
    // The words under it changed here since: where it stood in the file isn't in the doc, nor where it stands here in the file.
    const moved = !at && (then || (hand && nearTime(c, heard(m).at)))
      && once(offHere, c, () => !stands(c, c.quote, hereWords ??= plain(here()))) && once(offFile, t, () => !stands(t.anchor || {}, quoteOf(t.anchor), fileWords ??= plain(file())));
    const sure = at && (hand || then) ? 10 + at * 2 + (then ? 4 : 0) + (hand ? 1 : 0) : then ? 4 + (hand ? 1 : 0) + (moved ? 2 : 0) : moved ? 1 : 0;
    if (sure) found.push({ sure, c, t });
  }
  for (const { c, t } of found.sort((a, b) => b.sure - a.sure)) if (!out.has(c) && !took.has(t)) { out.set(c, t); took.add(t); }
  return out;
}

export function answersNotIn(c, t) {
  const left = t.messages.slice(1), out = [];
  const take = (r, fits) => { const i = left.findIndex((m) => sameWords(r, m) && fits(m)); if (i >= 0) left.splice(i, 1); return i >= 0; };
  const rest = c.replies.filter((r) => !take(r, (m) => sameTime(r, m)));
  for (const r of rest) if (!take(r, (m) => sameHand(r, m))) out.push(r);
  return out;
}

export const goneMark = (m, quote) => ({ gone: mark(heard(m).says), by: mark(heard(m).by), on: mark(quote), when: heard(m).at });
// list: [comment or answer of the file, the words it is on]. Each mark stands for one of them, first the one of its second.
export function goneOf(list, marks) {
  const out = new Set(), left = [...new Map(marks.map((g) => [JSON.stringify([g.gone, g.by, g.on, g.when]), g])).values()];
  if (!left.length) return out;
  const L = list.map(([x, quote]) => ({ x, w: mark(heard(x).says), b: mark(heard(x).by), q: mark(quote), at: heard(x).at }));
  for (const fits of [(g, y) => y.at != null && g.when === y.at, (g, y) => g.on === y.q && (y.at == null || g.by === y.b) && nearTime(y.x, g.when)]) for (const y of L) {
    const i = out.has(y.x) ? -1 : left.findIndex((g) => g.gone === y.w && fits(g, y));
    if (i >= 0) { left.splice(i, 1); out.add(y.x); }
  }
  return out;
}
