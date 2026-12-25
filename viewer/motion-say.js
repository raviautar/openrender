// OpenRender motion: captions from what is said: a text cut into captions, and their times taken from the pauses in the
// voice. Arithmetic on loudness and letters: nothing listens to the words, so the text has to be what is said, in its
// order. Used by the page (motion-captions.js) and by an agent's edit_motion.
//
//   captionLines(text, {keep}) -> [string]      a line each; a long one is cut at its sentences, commas, then words, if
//                                               it isn't one of keep, the captions that are there
//   talk(samples, rate) -> [[from, to]]         where somebody speaks, in seconds of the file
//   voicesOf(m, L, names) -> [{src, name, parts}]   the sounds that can be a voice, the likeliest first
//   heardIn(voice, spans) -> [[from, to]]       the same on the timeline: only what is heard of the file, where it is
//   fitTo(lines, spans, {total}) -> [{from, to, text}]    each line over its stretch of the speech
//   byReading(lines, {from, total}) -> the same without a voice, by how long each takes to read
//   keepTimes(lines, captions, {total}) -> the same from captions that are there: a line that is still there keeps its times,
//                                               its id and its line breaks; id: which caption a changed line was
//   overChanges(lines, was, now) -> {lines, clash}  the text of the card over captions that changed under it meanwhile
//   pace(list) -> letters a second, of the fastest third

import { soundsOf } from "./motion-time.js";

const LONG = 84;                   // letters: two lines on a landscape frame
const r2 = (v) => Math.round(v * 100) / 100;
// Dr. Smith, 3. March, e.g. this: a stop that ends no sentence.
const SHORTENED = /(^|[\s(])(\p{Lu}\p{L}{0,2}|\d{1,2}|e\.g|i\.e|z\.\s?B|vs|ca|bzw|approx)\.$/u;
const PAUSE = 0.18;                // a gap shorter than this is inside a word

// ---------- the words

// Cut near the middle, at the best place there is: after a sentence, after a comma, between words.
function cutUp(t, most) {
  if (t.length <= most) return [t];
  let best = null;
  for (const m of t.matchAll(/\s+/g)) {
    const i = m.index, before = t[i - 1], off = Math.abs(i / t.length - 0.5);
    const end = /[.!?…。！？]["”’)]?$/.test(t.slice(0, i)) && !SHORTENED.test(t.slice(0, i)), stop = /[,;:–—]/.test(before);
    const score = off + (end ? 0 : stop ? 0.22 : 0.45) + (i < 12 || t.length - i < 12 ? 0.6 : 0);
    if (!best || score < best.score) best = { i, score, skip: m[0].length };
  }
  // A script without spaces (Chinese, Japanese) is cut after its own stops, or in the middle.
  if (!best) { const mid = Math.ceil(t.length / 2), at = [...t.matchAll(/[。！？、，]/g)].map((m) => m.index + 1).filter((i) => i < t.length).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0] ?? mid; best = { i: at, skip: 0 }; }
  return [...cutUp(t.slice(0, best.i).trim(), most), ...cutUp(t.slice(best.i + best.skip).trim(), most)];
}
export function captionLines(text, { most = LONG, keep = null } = {}) {
  const lines = String(text ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  return lines.flatMap((l) => {
    if (l.length <= most || keep?.has(l)) return [l];
    // A paragraph: its sentences first, short ones together.
    const parts = l.split(/(?<=[.!?…]["”’)]?)\s+(?=["“‘(¿¡]?[\p{Lu}\d])/u), out = [];
    for (const p of parts) { const last = out.at(-1); if (last && (SHORTENED.test(last) || (last.length < 24 && last.length + p.length < most * 0.7))) out[out.length - 1] = `${last} ${p}`; else out.push(p); }
    return out.flatMap((p) => cutUp(p, most));
  });
}
// How long a line takes to say, in letters: a number is read out, a stop takes a breath.
const weight = (t) => Math.max(2, [...t.replace(/[\s\p{P}]/gu, "")].length + (t.match(/\d/g)?.length || 0) * 2.5 + (t.match(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/g)?.length || 0) * 1.5);

// ---------- the voice

export function talk(samples, rate) {
  const step = Math.max(1, Math.round(rate * 0.02)), n = Math.floor(samples.length / step), loud = new Float32Array(n);
  for (let i = 0; i < n; i++) { let q = 0; for (let j = i * step, z = j + step; j < z; j++) q += samples[j] * samples[j]; loud[i] = Math.sqrt(q / step); }
  if (!n) return [];
  const sorted = Float32Array.from(loud).sort(), floor = sorted[Math.floor(n * 0.1)], top = sorted[Math.floor(n * 0.95)];
  if (top < 0.0015) return [];
  // Between the quiet of the room and the voice: a tenth of the voice, but well over the room.
  const line = Math.min(top * 0.5, Math.max(top * 0.09, floor * 2.2)), out = [];
  for (let i = 0; i < n; i++) {
    if (loud[i] < line) continue;
    const a = i * step / rate, b = (i + 1) * step / rate, last = out.at(-1);
    if (last && a - last[1] < PAUSE) last[1] = b; else out.push([a, b]);
  }
  // A click or a breath alone isn't a word.
  return out.filter(([a, b]) => b - a >= 0.07).map(([a, b]) => [r2(a), r2(b)]);
}

export function voicesOf(m, L, isMade = () => false) {
  const ducked = new Set((m.sounds || []).map((s) => s.duck?.under).filter(Boolean)), by = new Map();
  for (const h of soundsOf(m, L)) {
    const s = m.sounds.find((x) => x.id === h.id), el = s ? null : L.scenes.flatMap((p) => p.scene.elements || []).find((e) => e.id === h.id), name = s?.name || el?.name || h.id;
    if (h.loop || isMade(h.src, name)) continue;
    const v = by.get(h.src) || { src: h.src, name, parts: [], score: 0 };
    v.parts.push({ at: h.at, start: h.start, length: h.length });
    v.score = Math.max(v.score, (ducked.has(h.id) ? 4 : 0) + (/voice|speech|narrat|spoken|voix|stimme|stem/i.test(`${h.id} ${name}`) ? 3 : 0) + (s && !s.duck ? 1 : 0) - (/music|musik|muziek|song|beat|loop/i.test(`${h.id} ${name}`) ? 3 : 0));
    by.set(h.src, v);
  }
  return [...by.values()].sort((a, b) => b.score - a.score);
}
export function heardIn(voice, spans) {
  const out = [];
  for (const p of voice.parts) for (const [a, b] of spans) {
    const from = Math.max(a, p.start), to = Math.min(b, p.start + p.length);
    if (to - from >= 0.05) out.push([r2(p.at + from - p.start), r2(p.at + to - p.start)]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

// ---------- the one over the other

// Where each line ends in the speech. A line takes about as long as its letters; a pause is the likelier end, a longer
// one more so. The whole is weighed at once, so one slow line doesn't push all that follow out of place.
export function fitTo(lines, spans, { total = Infinity } = {}) {
  if (!lines.length || !spans.length) return [];
  // People breathe at commas too, as long as at the end of a line: what is laid over the speech are its phrases.
  const parts = lines.flatMap((l, line) => { const q = l.split(/(?<=[,;:.!?…–—])\s+|(?<=[。！？、，])/).filter((x) => /[\p{L}\p{N}]/u.test(x)), all = q.length ? q : [l]; return all.map((t, i) => ({ line, w: weight(t), last: i === all.length - 1, stop: /[.!?…。！？]["”’)]?$/.test(t) })); });
  // Speech on a clock of its own, without the pauses: every end there can be, with the pause that is there.
  const ends = [{ v: 0, gap: 1, span: 0 }];
  let v = 0;
  spans.forEach(([a, b], i) => {
    const long = b - a, grid = Math.max(1, Math.round(long / 0.16));
    for (let k = 1; k < grid; k++) ends.push({ v: v + (long * k) / grid, gap: 0, t: a + (long * k) / grid });
    v += long;
    ends.push({ v, gap: i < spans.length - 1 ? spans[i + 1][0] - b : 1, span: i + 1 });
  });
  const sum = parts.reduce((a, p) => a + p.w, 0), n = parts.length, E = ends.length;
  const cost = (long, w) => { const d = (long - w) / (0.2 * w + 0.2); return d * d; };
  // A pause that ends nothing is paid for by the phrase it lies in; an end without one costs more where a sentence stops.
  const toll = (e, p) => (e.gap ? -Math.min(1.6, 0.4 + e.gap * (p.last || p.stop ? 2.4 : 1.2)) : p.last || p.stop ? 0.8 : 0.25);
  let row = new Float64Array(E).fill(Infinity), expect = 0;
  row[0] = 0;
  const from = [];
  parts.forEach((p, i) => {
    const want = (p.w / sum) * v, next = new Float64Array(E).fill(Infinity), back = new Int32Array(E).fill(-1), most = Math.max(want * 3, want + 1.2), wide = Math.max(6, v * 0.25);
    expect += want;
    for (let e = 1; e < E; e++) {
      if (i === n - 1 ? e !== E - 1 : Math.abs(ends[e].v - expect) > wide) continue;
      const pay = i === n - 1 ? 0 : toll(ends[e], p);
      for (let s = e - 1; s >= 0; s--) {
        const long = ends[e].v - ends[s].v;
        if (long > most && back[e] >= 0) break;
        const c = row[s] + cost(long, want) + pay;
        if (c < next[e]) { next[e] = c; back[e] = s; }
      }
    }
    from.push(back); row = next;
  });
  let e = E - 1;
  // More phrases than there are places to end one: shared out by letters alone.
  if (!Number.isFinite(row[e])) return shared(lines, lines.map(weight), spans[0][0], Math.min(total, spans.at(-1)[1]));
  const at = [e];
  for (let i = n - 1; i >= 0; i--) { e = from[i][e]; at.unshift(e); }
  const starts = (q) => (q.span != null ? spans[Math.min(q.span, spans.length - 1)][0] : q.t), stops = (q) => (q.span != null ? spans[Math.max(0, q.span - 1)][1] : q.t);
  return settle(lines.map((text, line) => ({ from: starts(ends[at[parts.findIndex((p) => p.line === line)]]), to: stops(ends[at[parts.findLastIndex((p) => p.line === line) + 1]]), text })), total);
}
// A caption is there a moment before its first word and stays until the next one is near, so nothing flickers.
function settle(list, total) {
  return list.map((c, i) => {
    const next = list[i + 1], before = list[i - 1], from = Math.max(0, before ? Math.max(before.to, c.from - 0.08) : c.from - 0.08), room = next ? next.from - 0.08 : total;
    let to = Math.max(c.to + 0.3, from + 1);
    if (next && room - to < 0.45) to = room;
    return { from: r2(from), to: r2(Math.max(from + 0.1, Math.min(to, room, total))), text: c.text };
  });
}
function shared(lines, need, a, b) {
  const sum = need.reduce((x, y) => x + y, 0);
  let t = a;
  return lines.map((text, i) => { const from = t; t += ((b - a) * need[i]) / sum; return { from: r2(from), to: r2(t), text }; });
}
export function byReading(lines, { from = 0, total }) {
  const need = lines.map((l) => Math.max(1.2, weight(l) / 13 + 0.35)), sum = need.reduce((a, b) => a + b, 0);
  return shared(lines, need, from, Math.min(total, from + sum));
}

export function pace(list) {
  const all = list.map((c) => weight(c.text) / Math.max(0.1, c.to - c.from)).sort((a, b) => b - a), n = Math.ceil(all.length / 3);
  return n ? all.slice(0, n).reduce((a, b) => a + b, 0) / n : 0;
}

// The captions that are there with other words: a line that is still there keeps its times, one changed in its place
// takes over the times of the one before it, and new ones share the room at their place.
export function keepTimes(lines, captions, { total = Infinity } = {}) {
  const old = [...captions].sort((a, b) => a.from - b.from), A = old.map((c) => c.text.replace(/\s+/g, " ").trim()), n = A.length, k = lines.length;
  if (!n) return byReading(lines, { from: 0, total });
  const T = Array.from({ length: n + 1 }, () => new Uint16Array(k + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--) T[i][j] = A[i] === lines[j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
  const pairs = [], out = new Array(k), same = (c, text = c.text) => ({ id: c.id, from: c.from, to: c.to, text });
  for (let i = 0, j = 0; i < n && j < k;) { if (A[i] === lines[j]) { out[j] = same(old[i]); pairs.push([i++, j++]); } else if (T[i + 1][j] >= T[i][j + 1]) i++; else j++; }
  // Between two that are still there: a line that has most of its words in common with one that was, or all of them and more, is that one, reworded.
  const words = (t) => new Set(t.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [t]), like = (a, b) => { const x = words(a), y = words(b); let both = 0; for (const w of x) if (y.has(w)) both++; return both * 2 > Math.max(x.size, y.size) || both === Math.min(x.size, y.size); };
  let pi = -1, pj = -1;
  const all = [];
  for (const [i, j] of [...pairs, [n, k]]) {
    for (let q = pj + 1, g = pi + 1; q < j && i - pi !== j - pj; q++) { let h = g; while (h < i && !like(A[h], lines[q])) h++; if (h < i) { out[q] = same(old[h], lines[q]); all.push([h, q]); g = h + 1; } }
    if (i < n) all.push([i, j]);
    pi = i; pj = j;
  }
  pi = -1; pj = -1;
  for (const [i, j] of [...all, [n, k]]) {
    const gone = old.slice(pi + 1, i), fresh = lines.slice(pj + 1, j), first = pj + 1;
    if (gone.length === fresh.length) fresh.forEach((text, q) => { out[first + q] = same(gone[q], text); });
    else if (fresh.length) {
      const need = byReading(fresh, { from: 0, total: Infinity }).at(-1).to, before = out[pj], after = out[j];
      let list = fresh.map((text, q) => ({ ...(gone[q] ? { id: gone[q].id } : {}), text })), a = gone[0]?.from ?? before?.to ?? 0, b = Math.max(gone.at(-1)?.to ?? 0, Math.min(after?.from ?? total, a + need)), at = first;
      // No room between the two around it: the one before it makes some, or the one after it.
      if (!gone.length && b - a < Math.min(need, fresh.length * 0.8)) {
        if (before) { a = before.from; list = [before, ...list]; at = pj; b = Math.max(b, before.to); } else { b = after.to; list = [...list, after]; }
      }
      shared(list.map((c) => c.text), list.map((c) => weight(c.text)), a, b).forEach((c, q) => { out[at + q] = { ...c, ...(list[q].id ? { id: list[q].id } : {}) }; });
    }
    pi = i; pj = j;
  }
  return out;
}

// The card's text over captions that changed under it (an agent, another window, a file dropped on the page): lines are the
// card's, was the captions it opened with, now the ones that are there (both {id, from, to, text}, in order). What only one
// side changed is as that side has it; a line both changed is the card's own, and told, so it goes in with a second Save only.
//   -> {lines, clash: [{mine, theirs}]}        mine or theirs null: taken out on that side
export function overChanges(lines, was, now) {
  const flat = (t) => String(t).replace(/\s+/g, " ").trim(), old = new Map(was.map((c) => [c.id, flat(c.text)])), there = new Map(now.map((c) => [c.id, flat(c.text)]));
  const mine = new Map(), fresh = new Map(), clash = [], out = [];
  let last = null;
  keepTimes(lines, was, { total: Infinity }).forEach((c, i) => { if (c.id != null && old.has(c.id) && !mine.has(c.id)) mine.set(last = c.id, lines[i]); else fresh.set(last, [...(fresh.get(last) || []), lines[i]]); });
  const put = (id, line) => { if (line != null) out.push(line); out.push(...(fresh.get(id) || [])); fresh.delete(id); };
  put(null, null);
  // the lines the card had, each before the next one that is still there: one taken out here meanwhile has its place too
  const order = [...now.map((c) => c.id)];
  was.forEach((c, i) => { if (!there.has(c.id)) order.splice(i ? order.indexOf(was[i - 1].id) + 1 : 0, 0, c.id); });
  for (const id of order) {
    const a = old.get(id), b = there.get(id), m = mine.get(id);
    if (a == null) put(id, b);
    else if (m === a) put(id, b ?? null);
    else if (b === a || b === m) put(id, m ?? null);
    else { if (m != null || b != null) clash.push({ mine: m ?? null, theirs: b ?? null }); put(id, m ?? b); }
  }
  return { lines: out, clash };
}
