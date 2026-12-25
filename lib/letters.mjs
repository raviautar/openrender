// OpenRender: words in a picture file (a logo's SVG) as outlines of a real typeface. A picture loads no web font, so a
// name written as <text> shows in some other letter, and an agent that knows it draws an alphabet by hand. No dependencies.
//
//   hasWords(svg) -> whether there is a <text> in it
//   drawWords(svg, {who, own, until, job}) -> {svg, drawn: [{words, family, weight, asked?, box}], left: [{words, why}]}
//                                until: the time (ms) after which nothing more is drawn or fetched for it
//                                job: one {} for the files of one call: they share the fonts read and the work allowed
//                                box: [left, top, right, bottom] of its ink, in the text's own units
//
// own(family, weight, italic): a font file of the person's kit, as {buf, weight}, or null; else the family comes from
// Google Fonts, where the pages load it from too: only the family and the weight are asked for, and the same Latin alphabet
// every time (a Japanese family is megabytes), never the words. From two fixed hosts, no redirect, 5 s and 2 MB at most,
// one at a time for one person (who), kept ten minutes. Without a font, or
// with anything here that isn't understood, the words stay as they were written and `left` says why; it never throws.
//
// The outlines stand in a <g> with the words as its <title>, and data-words, data-font, data-weight, data-size and
// data-at (its x y) say how they were set, so a changed word can be drawn again.

import crypto from "node:crypto";
import zlib from "node:zlib";

// (everything here goes through a file once, so a file made to hold a server up costs what its size costs; a font is read
// in steps that are counted, whatever it says of itself, and the server takes other work between two texts)
const STEPS = { file: 3e6, job: 2e7 }, FONT = 2 << 20, SUBTABLES = 1000;
const MOST = { svg: 1 << 20, texts: 60, one: 20000, chars: 400, tags: 5000, families: 6, css: 32000, rules: 200, points: 200000, out: 2 << 20 };
export const hasWords = (svg) => typeof svg === "string" && /<text[\s>]/i.test(svg);
const no = (why) => Object.assign(new Error(why), { said: true });
const spend = (budget, n = 1) => { if ((budget.steps -= n) < 0 || (budget.job.steps -= n) < 0) throw no("the font file takes too much work to read"); };

// ---------- the font file (TrueType outlines: .ttf, or .woff around one)

// budget: what it unpacks to is paid for before it is unpacked, and that is what is kept of it.
function unpacked(buf, budget) {
  if (buf.length > FONT) throw no("the font file is larger than 2 MB");
  if (buf.length < 12) throw no("the font file is damaged");
  const kind = buf.toString("latin1", 0, 4);
  if (kind === "wOF2") throw no("a .woff2 can't be drawn from: put the family's .ttf in fonts/");
  if (kind === "OTTO") throw no("an .otf with PostScript outlines can't be drawn from: put the family's .ttf in fonts/");
  if (kind === "ttcf") throw no("a collection of fonts can't be drawn from: put one .ttf in fonts/");
  const tables = new Map();
  if (kind === "wOFF") {
    const n = Math.min(buf.readUInt16BE(12), 64);
    let all = 0;
    for (let i = 0; i < n; i++) all += buf.readUInt32BE(44 + i * 20 + 12);
    if (all > 8 << 20) throw no("the font file is damaged or too large");
    if (budget) spend(budget, all >> 2);
    for (let i = 0; i < n; i++) {
      const p = 44 + i * 20, at = buf.readUInt32BE(p + 4), packed = buf.readUInt32BE(p + 8), size = buf.readUInt32BE(p + 12);
      if (at + packed > buf.length) throw no("the font file is damaged or too large");
      const part = buf.subarray(at, at + packed);
      tables.set(buf.toString("latin1", p, p + 4), packed < size ? zlib.inflateSync(part, { maxOutputLength: size + 1 }) : part);
    }
  } else if (kind === "\0\x01\0\0" || kind === "true") {
    const n = buf.readUInt16BE(4);
    for (let i = 0; i < Math.min(n, 64); i++) {
      const p = 12 + i * 16, at = buf.readUInt32BE(p + 8), size = buf.readUInt32BE(p + 12);
      if (at + size > buf.length) throw no("the font file is damaged");
      tables.set(buf.toString("latin1", p, p + 4), buf.subarray(at, at + size));
    }
  } else throw no("that isn't a font file");
  return tables;
}

// {glyphOf(char code, budget), advance(glyph), kern(a, b, budget), join([{g}], budget), outline(glyph, budget) -> contours of
// {x, y, on}, em, up, down, xHeight}. budget: {steps, points, job: {steps}}, what may still be read; past it, a sentence.
// Every read is inside its table: a Buffer throws past its end, and that ends in a sentence (drawWords).
export function readFont(buf, budget) {
  const t = unpacked(buf, budget), need = (n) => { const b = t.get(n); if (!b) throw no("the font file has no outlines to draw from"); return b; };
  const head = need("head"), hhea = need("hhea"), hmtx = need("hmtx"), loca = need("loca"), glyf = need("glyf"), maxp = need("maxp");
  const em = head.readUInt16BE(18), wide = head.readInt16BE(50) === 1, count = maxp.readUInt16BE(4), metrics = hhea.readUInt16BE(34);
  if (em < 16 || em > 16384 || !metrics) throw no("the font file is damaged");
  const os2 = t.get("OS/2");
  const xHeight = os2?.length >= 88 && os2.readUInt16BE(0) >= 2 && os2.readInt16BE(86) > 0 ? os2.readInt16BE(86) : em * 0.5;

  const cmap = need("cmap"), maps = [];
  for (let i = 0, n = Math.min(cmap.readUInt16BE(2), 40); i < n; i++) {
    const at = cmap.readUInt32BE(4 + i * 8 + 4), form = cmap.readUInt16BE(at), of = cmap.readUInt16BE(4 + i * 8);
    if ((form === 12 || form === 4) && (of === 0 || of === 3) && !maps.some((m) => m.at === at)) maps.push({ form, at });
  }
  maps.sort((a, b) => b.form - a.form);
  function glyphOf(code, budget) {
    for (const { form, at } of maps) {
      spend(budget, 40);       // (each looks its table through by halves)
      if (form === 12) {
        let lo = 0, hi = Math.min(cmap.readUInt32BE(at + 12), Math.floor((cmap.length - at - 16) / 12)) - 1;
        while (lo <= hi) {
          const m = (lo + hi) >> 1, p = at + 16 + m * 12, from = cmap.readUInt32BE(p);
          if (code < from) hi = m - 1; else if (code > cmap.readUInt32BE(p + 4)) lo = m + 1; else return cmap.readUInt32BE(p + 8) + code - from;
        }
      } else if (code < 0x10000) {
        const seg = cmap.readUInt16BE(at + 6) / 2, ends = at + 14, starts = ends + seg * 2 + 2, deltas = starts + seg * 2, offs = deltas + seg * 2;
        const i = first(seg, (k) => cmap.readUInt16BE(ends + k * 2) >= code);
        if (i < seg) {
          const from = cmap.readUInt16BE(starts + i * 2), off = cmap.readUInt16BE(offs + i * 2), delta = cmap.readUInt16BE(deltas + i * 2);
          if (code < from) continue;
          const g = off ? cmap.readUInt16BE(offs + i * 2 + off + (code - from) * 2) : code;
          return g ? (g + delta) & 0xffff : 0;
        }
      }
    }
    return 0;
  }

  const advance = (g) => hmtx.readUInt16BE(Math.min(g, metrics - 1) * 4);
  const place = (g) => (wide ? loca.readUInt32BE(g * 4) : loca.readUInt16BE(g * 2) * 2);
  function outline(g, budget, depth = 0) {
    spend(budget, 10);         // (a part of a letter with nothing in it too: 65 of 65 of them would never end)
    if (g >= count) return [];
    const at = place(g), end = place(g + 1);
    if (end <= at) return [];
    const b = glyf.subarray(at, end), n = b.readInt16BE(0);
    let p = 10;
    if (n < 0) {
      if (depth > 5) throw no("the font file is damaged");
      const out = [];
      for (let k = 0, more = true; more; k++) {
        if (k > 64) throw no("the font file is damaged");
        const flags = b.readUInt16BE(p), part = b.readUInt16BE(p + 2), long = flags & 1, two = (q) => b.readInt16BE(q) / 16384;
        p += 4;
        if (!(flags & 2)) throw no("the font puts a letter together in a way that isn't read here");
        const dx = long ? b.readInt16BE(p) : b.readInt8(p), dy = long ? b.readInt16BE(p + 2) : b.readInt8(p + 1);
        p += long ? 4 : 2;
        let m = [1, 0, 0, 1];
        if (flags & 8) { m = [two(p), 0, 0, two(p)]; p += 2; } else if (flags & 0x40) { m = [two(p), 0, 0, two(p + 2)]; p += 4; } else if (flags & 0x80) { m = [two(p), two(p + 2), two(p + 4), two(p + 6)]; p += 8; }
        for (const c of outline(part, budget, depth + 1)) out.push(c.map((q) => ({ x: q.x * m[0] + q.y * m[2] + dx, y: q.x * m[1] + q.y * m[3] + dy, on: q.on })));
        more = !!(flags & 0x20);
      }
      return out;
    }
    const ends = [];
    spend(budget, n);
    for (let i = 0; i < n; i++, p += 2) ends.push(b.readUInt16BE(p));
    const total = n ? ends[n - 1] + 1 : 0;
    if (ends.some((e, i) => i && e <= ends[i - 1])) throw no("the font file is damaged");
    if ((budget.points -= total) < 0) throw no("its outlines are too large");
    spend(budget, total * 10);
    p += 2 + b.readUInt16BE(p);
    const flags = [];
    while (flags.length < total) { const f = b.readUInt8(p++); flags.push(f); if (f & 8) for (let r = b.readUInt8(p++); r > 0 && flags.length < total; r--) flags.push(f); }
    const along = (short, same) => { let v = 0; return flags.map((f) => { if (f & short) { const d = b.readUInt8(p++); v += f & same ? d : -d; } else if (!(f & same)) { v += b.readInt16BE(p); p += 2; } return v; }); };
    const xs = along(2, 16), ys = along(4, 32);
    let from = 0;
    return ends.map((e) => { const c = []; for (let i = from; i <= e; i++) c.push({ x: xs[i], y: ys[i], on: !!(flags[i] & 1) }); from = e + 1; return c; });
  }
  let kern = null, join = null;
  return { em, up: hhea.readInt16BE(4), down: hhea.readInt16BE(6), xHeight, glyphOf, advance, outline, kern: (a, b, budget) => (kern ||= kerning(t, budget))(a, b, budget), join: (list, budget) => (join ||= joining(t, budget))(list, budget) };
}

// GPOS and GSUB say what happens where letters meet, in the same form: a script's features, their lookups, the subtables.
const u = (b, p) => b.readUInt16BE(p);
// The first of n for which it holds, in a list where it holds from some place on; n when for none.
function first(n, holds) { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (holds(m)) hi = m; else lo = m + 1; } return lo; }
// What isn't understood in these tables is left out (what), but work that has run out is said.
const orElse = (fn, what) => { try { return fn(); } catch (e) { if (e.said) throw e; return what; } };
function covers(G, at, g, budget) {
  spend(budget, 20);
  const n = u(G, at + 2);
  if (u(G, at) === 1) { const i = first(n, (k) => u(G, at + 4 + k * 2) >= g); return i < n && u(G, at + 4 + i * 2) === g ? i : -1; }
  const i = first(n, (k) => u(G, at + 6 + k * 6) >= g), p = at + 4 + i * 6;
  return i < n && g >= u(G, p) ? u(G, p + 4) + g - u(G, p) : -1;
}
// The lookups of one kind in a feature of the Latin script (or the default one), each as its subtables' places. ext: the
// kind that only points to another. A font with more subtables than fonts have gives none.
function lookupsOf(G, feature, kind, ext, budget) {
  spend(budget, 1000);
  let many = 0;
  const scripts = u(G, 4), features = u(G, 6), lookups = u(G, 8), found = new Map(), use = new Set();
  for (let i = 0; i < Math.min(u(G, scripts), 100); i++) found.set(G.toString("latin1", scripts + 2 + i * 6, scripts + 6 + i * 6), scripts + u(G, scripts + 6 + i * 6));
  const script = found.get("latn") ?? found.get("DFLT") ?? [...found.values()][0], lang = script + u(G, script);
  for (let i = 0; i < Math.min(u(G, lang + 4), 200); i++) {
    const f = features + 2 + u(G, lang + 6 + i * 2) * 6;
    if (G.toString("latin1", f, f + 4) !== feature) continue;
    const at = features + u(G, f + 4);
    for (let k = 0; k < Math.min(u(G, at + 2), 60); k++) use.add(u(G, at + 4 + k * 2));
  }
  const all = [...use].sort((a, b) => a - b).map((n) => {
    const at = lookups + u(G, lookups + 2 + n * 2), is = u(G, at), subs = [];
    for (let i = 0; i < Math.min(u(G, at + 4), 400) && many <= SUBTABLES; i++, many++) {
      let s = at + u(G, at + 6 + i * 2), k = is;
      if (k === ext) { k = u(G, s + 2); s += G.readUInt32BE(s + 4); }
      if (k === kind) subs.push(s);
    }
    return subs;
  });
  return many > SUBTABLES ? [] : all;
}
// Letters the font draws as one (fi, fj): the glyphs with those joined. What isn't understood stays as it is.
function joining(t, budget) {
  const G = t.get("GSUB"), all = G ? orElse(() => lookupsOf(G, "liga", 4, 7, budget).flat(), []) : [];
  const at = (list, i, budget) => {
    for (const s of all) {
      const c = covers(G, s + u(G, s + 2), list[i].g, budget);
      if (c < 0 || c >= u(G, s + 4)) continue;
      const set = s + u(G, s + 6 + c * 2);
      for (let k = 0, n = Math.min(u(G, set), 200); k < n; k++) {
        spend(budget, 5);
        const l = set + u(G, set + 2 + k * 2), more = u(G, l + 2) - 1;
        if (more < 1 || more > 7) continue;
        let j = 0;
        for (; j < more && list[i + 1 + j]?.g === u(G, l + 4 + j * 2); j++) spend(budget, 5);
        if (j === more) return { g: u(G, l), n: more + 1 };
      }
    }
    return null;
  };
  return (list, budget) => orElse(() => { const out = []; for (let i = 0; i < list.length;) { const j = all.length ? at(list, i, budget) : null; out.push(j ? { g: j.g } : list[i]); i += j ? j.n : 1; } return out; }, list);
}

// How much closer two letters stand, from GPOS (the pairs of its kern feature, by letter or by class) or the older kern
// table. A table that isn't understood gives 0: the letters stand as wide as they are.
function kerning(t, budget) {
  const G = t.get("GPOS"), K = t.get("kern"), quiet = (fn) => (a, b, budget) => orElse(() => fn(a, b, budget) || 0, 0);
  const classOf = (at, g) => {
    if (u(G, at) === 1) { const from = u(G, at + 2); return g >= from && g < from + u(G, at + 4) ? u(G, at + 6 + (g - from) * 2) : 0; }
    const n = u(G, at + 2), i = first(n, (k) => u(G, at + 6 + k * 6) >= g), p = at + 4 + i * 6;
    return i < n && g >= u(G, p) ? u(G, p + 4) : 0;
  };
  const bits = (v) => { let n = 0; for (let x = v & 0xff; x; x >>= 1) n += x & 1; return n * 2; };
  const wider = (at, form) => (form & 4 ? G.readInt16BE(at + bits(form & 3)) : 0);
  // a pair in one subtable: its value, or null when the pair isn't in it
  const pair = (at, a, b, budget) => {
    const c = covers(G, at + u(G, at + 2), a, budget), f1 = u(G, at + 4), f2 = u(G, at + 6), size = bits(f1) + bits(f2);
    if (c < 0) return null;
    if (u(G, at) === 1) {
      if (c >= u(G, at + 8)) return null;
      const set = at + u(G, at + 10 + c * 2), n = u(G, set);
      const i = first(n, (k) => u(G, set + 2 + k * (2 + size)) >= b), p = set + 2 + i * (2 + size);
      return i < n && u(G, p) === b ? wider(p + 2, f1) : null;
    }
    const k1 = classOf(at + u(G, at + 8), a), k2 = classOf(at + u(G, at + 10), b);
    return k1 < u(G, at + 12) && k2 < u(G, at + 14) ? wider(at + 16 + (k1 * u(G, at + 14) + k2) * size, f1) : null;
  };
  const all = G ? orElse(() => lookupsOf(G, "kern", 2, 9, budget), []) : [];
  if (all.some((s) => s.length)) return quiet((a, b, budget) => all.reduce((sum, subs) => { for (const s of subs) { const v = pair(s, a, b, budget); if (v != null) return sum + v; } return sum; }, 0));
  return orElse(() => {
    if (!K || u(K, 0) !== 0 || !u(K, 2) || u(K, 8) >> 8 !== 0) return () => 0;
    const n = Math.min(u(K, 10), Math.floor((K.length - 18) / 6)), map = new Map();
    spend(budget, n * 5);
    for (let i = 0; i < n; i++) map.set(K.readUInt32BE(18 + i * 6), K.readInt16BE(22 + i * 6));
    return quiet((a, b) => map.get(a * 65536 + b));
  }, () => 0);
}

// ---------- the font, from Google Fonts

const HOSTS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);
const FAMILY = /^[A-Za-z0-9][A-Za-z0-9 ]{0,59}$/, WAIT = 5000, KEEP = 10 * 60000, KEPT = 8, IN_LINE = 6;
async function load(url, signal, max) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !HOSTS.has(u.hostname) || u.port || u.username) throw no("Google Fonts names a file somewhere else");
  const r = await fetch(u, { redirect: "error", signal, headers: { accept: "*/*", "user-agent": "OpenRender" } });
  if (!r.ok) { r.body?.cancel().catch(() => {}); throw Object.assign(new Error(`it answered ${r.status}`), { status: r.status }); }
  const parts = [];
  let size = 0;
  for await (const d of r.body) { if ((size += d.length) > max) throw no("its font file is larger than 2 MB"); parts.push(d); }
  return Buffer.concat(parts);
}
// The family in this weight, or in the nearest it has: {buf, weight}. fetched: another way to load, for a test.
const LATIN = [[0x20, 0x7e], [0xa1, 0xff], [0x100, 0x17f], [0x2013, 0x2014], [0x2018, 0x201e], [0x2022, 0x2022], [0x2026, 0x2026], [0x20ac, 0x20ac], [0x2122, 0x2122]];
const ALPHABET = encodeURIComponent(LATIN.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i))).join(""));
const inLatin = (words) => [...words].every((c) => LATIN.some(([a, b]) => c.codePointAt(0) >= a && c.codePointAt(0) <= b));
async function fromGoogle(family, weight, italic, latin, fetched) {
  const signal = AbortSignal.timeout(WAIT), name = family.replace(/ +/g, "+"), near = [100, 200, 300, 400, 500, 600, 700, 800, 900].sort((a, b) => Math.abs(a - weight) - Math.abs(b - weight) || (weight > 500 ? b - a : a - b));
  // (it refuses a weight the family hasn't; without one it gives the plain cut, which every family but a few has)
  for (const w of [...near.slice(0, 4), null]) {
    let css;
    try { css = (await fetched(`https://fonts.googleapis.com/css2?family=${name}${w ? `:${italic ? "ital," : ""}wght@${italic ? "1," : ""}${w}` : ""}${latin ? `&text=${ALPHABET}` : ""}`, signal, 1 << 18)).toString("utf8"); } catch (e) { if (e.status === 400 || e.status === 404) continue; throw e; }
    const face = /@font-face\s*\{[^}]{0,9000}\}/.exec(css)?.[0], url = /url\((https:[^)\s"']{1,8000})\)\s*format\(['"]truetype['"]\)/.exec(face || "")?.[1];
    if (!url) throw no("Google Fonts gave no file to draw from");
    return { buf: await fetched(url, signal, FONT), weight: Number(/font-weight:\s*(\d+)/.exec(face)?.[1]) || w || 400 };
  }
  return null;
}
const kept = new Map(), missed = new Map(), onTheWay = new Map(), turns = new Map(), MISSED = 50;       // the fonts read lately, those there aren't, those being fetched; whose turn it is
async function inTurn(who, fn) {
  const line = turns.get(who) || { n: 0, last: Promise.resolve() };
  if (line.n >= IN_LINE) throw no("too many fonts are being fetched just now");
  line.n++; turns.set(who, line);
  const mine = line.last.then(fn);
  line.last = mine.catch(() => {});
  try { return await mine; } finally { if (!--line.n) turns.delete(who); }
}
const keep = (map, most, key, v) => { map.delete(key); map.set(key, v); while (map.size > most) map.delete(map.keys().next().value); return v; };
async function webFont(who, family, weight, italic, latin, fetched) {
  if (!FAMILY.test(family)) throw no(`“${family.slice(0, 60)}” can't be a family on Google Fonts`);
  const key = `${family.toLowerCase()}/${weight}/${italic}/${latin}`, has = () => [kept, missed].map((m) => m.get(key)).find((k) => k && k.until > Date.now() && k.by === fetched);
  const fetchIt = async () => {
    try {
      const f = await fromGoogle(family, weight, italic, latin, fetched);
      if (f) return keep(kept, KEPT, key, { until: Date.now() + KEEP, by: fetched, font: { ...readFont(f.buf), weight: f.weight } });
    } catch (e) {
      // a font that can't be drawn from isn't fetched again for a while; one that didn't come is
      if (!e.said && !(e instanceof RangeError)) throw e;
      return keep(missed, MISSED, key, { until: Date.now() + KEEP / 5, by: fetched, why: e.said ? e.message : "its font file is damaged" });
    }
    return keep(missed, MISSED, key, { until: Date.now() + KEEP / 5, by: fetched, why: `${family} isn't on Google Fonts${italic ? " in italics" : ""}, and the kit has no font file of it` });
  };
  const got = has() || await inTurn(who, async () => {
    if (has()) return has();
    // wanted by several people at once: fetched once, and that answer is everybody's
    let coming = onTheWay.get(key);
    if (coming?.by !== fetched) {
      coming = { by: fetched, answer: fetchIt().finally(() => { if (onTheWay.get(key) === coming) onTheWay.delete(key); }) };
      onTheWay.set(key, coming);
    }
    return coming.answer;
  });
  if (!got.font) throw no(got.why);
  return got.font;
}

// ---------- the SVG: its tags with where they stand, and what holds for the words in them

const plain = (s) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => {
  if (e[0] !== "#") return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" }[e.toLowerCase()];
  const n = /x/i.test(e[1]) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : "";
});
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function* tagsOf(s) {
  for (let p = 0; (p = s.indexOf("<", p)) >= 0;) {
    const skip = s.startsWith("<!--", p) ? "-->" : s.startsWith("<![CDATA[", p) ? "]]>" : s[p + 1] === "?" || s[p + 1] === "!" ? ">" : null;
    if (skip) { const e = s.indexOf(skip, p + 2); if (e < 0) return; p = e + skip.length; continue; }
    let e = p + 1, q = "";
    for (; e < s.length && (q || s[e] !== ">"); e++) { if (q) { if (s[e] === q) q = ""; } else if (s[e] === '"' || s[e] === "'") q = s[e]; }
    if (e >= s.length) return;
    const body = s.slice(p + 1, e), close = body[0] === "/", name = /^\/?\s*([\w:.-]+)/.exec(body)?.[1].toLowerCase() || "";
    yield { at: p, end: e + 1, name, close, alone: body.endsWith("/"), body };
    p = e + 1;
  }
}
function attrsOf(body) {
  const out = new Map(), take = (re) => { re.lastIndex = p; const m = re.exec(body); if (m) p = re.lastIndex; return m?.[0]; };
  let p = body.search(/\s|$/);
  while (p < body.length) {
    take(/[\s/]+/y);
    const name = take(/[^\s=/"'<>]+/y);
    if (!name) { p++; continue; }
    take(/\s+/y);
    if (body[p] !== "=") continue;
    p++; take(/\s+/y);
    const q = body[p], e = q === '"' || q === "'" ? body.indexOf(q, p + 1) : -1;
    if (e < 0) return out;
    if (/^[\w:.-]+$/.test(name)) out.set(name, plain(body.slice(p + 1, e)));
    p = e + 1;
  }
  return out;
}
const declsOf = (css) => css.split(";").map((d) => { const i = d.indexOf(":"); return i > 0 ? [d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).replace(/\s*!important\s*$/i, "").trim()] : null; }).filter((d) => d && d[1]);
// The rules of its <style>, those a selector of tags, classes, ids and spaces says; the others aren't about words here.
function rulesOf(s) {
  const out = [], low = s.toLowerCase();
  for (let p = 0, e = 0; (p = low.indexOf("<style", p)) >= 0 && (e = low.indexOf("</style", p)) >= 0; p = e) {
    const all = s.slice(s.indexOf(">", p) + 1, e).replace(/<!\[CDATA\[|\]\]>/g, "").slice(0, MOST.css);
    let css = "", at = 0;
    for (let a; (a = all.indexOf("/*", at)) >= 0;) { css += all.slice(at, a); const z = all.indexOf("*/", a + 2); at = z < 0 ? all.length : z + 2; }
    css = (css + all.slice(at)).replace(/@import[^;]{0,2000};/g, "");
    for (const r of css.matchAll(/([^{}]{1,400})\{([^{}]{0,4000})\}/g)) for (const sel of r[1].split(",")) {
      const parts = sel.trim().split(/\s+/).map((x) => /^(\*|[\w-]+)?((?:[.#][\w-]+)*)$/.exec(x));
      if (!parts.length || parts.some((x) => !x)) continue;
      const steps = parts.map((x) => ({ tag: x[1] && x[1] !== "*" ? x[1].toLowerCase() : "", marks: x[2].match(/[.#][\w-]+/g) || [] }));
      out.push({ steps, weight: steps.reduce((w, x) => w + (x.tag ? 1 : 0) + x.marks.reduce((k, y) => k + (y[0] === "#" ? 10000 : 100), 0), 0), decls: declsOf(r[2]), n: out.length });
      if (out.length > MOST.rules) return [];
    }
  }
  return out.sort((a, b) => a.weight - b.weight || a.n - b.n);
}
const fits = (step, el) => (!step.tag || step.tag === el.name) && step.marks.every((m) => (m[0] === "#" ? el.id === m.slice(1) : el.classes.includes(m.slice(1))));
const applies = (rule, chain) => {
  let i = rule.steps.length - 1;
  if (!fits(rule.steps[i], chain[chain.length - 1])) return false;
  for (let k = chain.length - 2; --i >= 0; k--) { while (k >= 0 && !fits(rule.steps[i], chain[k])) k--; if (k < 0) return false; }
  return true;
};
const OF_WORDS = new Set(["font", "font-family", "font-size", "font-weight", "font-style", "letter-spacing", "text-anchor", "text-transform", "dominant-baseline", "alignment-baseline"]);
// (not attributes of SVG: they hold only in CSS)
const AS_CSS = new Set(["style", "font", "text-transform"]);
const OF_PLACE = new Set(["x", "y", "dx", "dy"]);
// What isn't set here: the words stay as they are rather than come out wrong.
const NOT_HERE = new Set(["rotate", "textlength", "lengthadjust", "writing-mode", "word-spacing", "font-variant", "font-stretch", "font-feature-settings", "font-variation-settings", "baseline-shift", "textpath"]);
const INHERIT = { "font-family": "", "font-size": "16", "font-weight": "400", "font-style": "normal", "letter-spacing": "0", "text-anchor": "start", "text-transform": "none", "dominant-baseline": "auto" };
const px = (v, size, what) => {
  const m = /^(-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?)(px|em|pt)?$/i.exec(String(v).trim());
  if (!m) throw no(`${what} ${String(v).slice(0, 30)} isn't read here: give a plain number`);
  return Number(m[1]) * (m[2]?.toLowerCase() === "em" ? size : m[2]?.toLowerCase() === "pt" ? 4 / 3 : 1);
};
// What holds for an element: its parents' values, then its attributes, the rules, its style. look: what else the rules
// say of it (its colour), which goes with the outlines: a rule for text doesn't reach a path.
function styleOf(el, chain, rules, parent) {
  const st = { ...parent }, look = new Map(), odd = [];
  const put = (k, v) => {
    if (v === "inherit") return;
    if (k === "font") {
      const m = /^(.*?)((?:\d+\.?\d*|\.\d+)(?:px|em|pt))(?:\s*\/\s*[\w.%]+)?\s+(.+)$/i.exec(v);
      if (!m) { odd.push("font"); return; }
      st["font-style"] = /italic|oblique/i.test(m[1]) ? "italic" : "normal"; st["font-weight"] = /\b(\d{3}|bold)\b/i.exec(m[1])?.[1] || "400"; st["font-family"] = m[3]; k = "font-size"; v = m[2];
    }
    if (k === "alignment-baseline") k = "dominant-baseline";
    if (k === "font-size") st[k] = String(px(v, Number(parent["font-size"]), "font-size")); else if (k in INHERIT) st[k] = v; else if (NOT_HERE.has(k)) { if (!/^(normal|none|auto|0|horizontal-tb|baseline)$/i.test(v)) odd.push(k); } else return false;
    return true;
  };
  for (const [k, v] of el.attrs) if (!AS_CSS.has(k)) put(k.toLowerCase(), v);
  for (const r of rules) if (applies(r, chain)) for (const [k, v] of r.decls) if (put(k, v) === false) look.set(k, v);
  const own = declsOf(el.attrs.get("style") || "");
  for (const [k, v] of own) if (put(k, v) === false) look.set(k, v);
  return { st, look, odd };
}

// ---------- the words as outlines

const weightOf = (v) => (/^bold(er)?$/i.test(v) ? 700 : /^(normal|lighter)$/i.test(v) ? 400 : Math.min(900, Math.max(100, Math.round(Number(v) / 100) * 100 || 400)));
const familyOf = (v) => v.split(",")[0].trim().replace(/^["']|["']$/g, "").trim();
const GENERIC = /^(|serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[\w-]+|inherit|var\(.*)$/i;
function pathOf(contours, k, x, y, d) {
  const n = (v) => { const s = v.toFixed(d); return s.includes(".") ? s.replace(/\.?0+$/, "").replace(/^-0$/, "0") : s; }, at = (p) => `${n(x + p.x * k)} ${n(y - p.y * k)}`, mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  let out = "";
  for (const c of contours) {
    if (c.length < 2) continue;
    const s = c.findIndex((p) => p.on), start = s >= 0 ? c[s] : mid(c[c.length - 1], c[0]), list = s >= 0 ? [...c.slice(s + 1), ...c.slice(0, s)] : c;
    out += `M${at(start)}`;
    let bend = null;
    for (const p of list) {
      if (p.on) { out += bend ? `Q${at(bend)} ${at(p)}` : `L${at(p)}`; bend = null; } else { if (bend) out += `Q${at(bend)} ${at(mid(bend, p))}`; bend = p; }
    }
    out += `${bend ? `Q${at(bend)} ${at(start)}` : ""}Z`;
  }
  return out;
}

async function drawOne(el, inner, base, { rules, chain, font, budget }) {
  // its runs: the words of the <text> and of each <tspan>, with what holds for them
  const runs = [], add = (words, own) => { if (words) runs.push({ ...own, words }); };
  const stack = [{ ...base, el, moves: el.attrs }], chainNow = [...chain];
  let last = 0;
  const say = (to) => { const top = stack[stack.length - 1]; const w = plain(inner.slice(last, to).replace(/<!--[\s\S]*?-->/g, "")).replace(/\s+/g, (x) => (x.includes("\n") ? " " : x)).replace(/\t/g, " "); if (w) { add(w, { st: top.st, look: top.look, el: top.el, moves: top.moves }); top.moves = null; } };
  for (const t of tagsOf(inner)) {
    if (["title", "desc"].includes(t.name)) throw no("it has a title inside the text");
    if (t.name !== "tspan") throw no(`it has a <${t.name}> in it`);
    say(t.at); last = t.end;
    if (t.close) { if (stack.length > 1) { const was = stack.pop(); chainNow.pop(); if (was.moves && [...was.moves.keys()].some((k) => OF_PLACE.has(k))) stack[stack.length - 1].moves = was.moves; } continue; }
    const attrs = attrsOf(t.body), child = { name: "tspan", attrs, id: attrs.get("id") || "", classes: (attrs.get("class") || "").split(/\s+/) }, top = stack[stack.length - 1];
    const s = styleOf(child, [...chainNow, child], rules, top.st);
    if (s.odd.length) throw no(`${s.odd[0]} isn't read here`);
    // (a place given on the <text> itself, before any word, still holds for the first <tspan>)
    const moves = new Map([...(top.moves || []), ...attrs].filter(([k]) => OF_PLACE.has(k)));
    top.moves = null;
    if (t.alone) continue;
    stack.push({ st: s.st, look: s.look, el: child, moves }); chainNow.push(child);
    if (stack.length > 8) throw no("its tspans lie too deep");
  }
  say(inner.length);
  // white space as a page shows it: one between words, none at the two ends
  let gap = true;
  for (const r of runs) { r.words = r.words.replace(/ +/g, " "); if (gap && !r.moves?.size) r.words = r.words.replace(/^ /, ""); else if (gap) r.words = r.words.trimStart(); gap = r.words.endsWith(" ") || (gap && !r.words); }
  for (let i = runs.length - 1; i >= 0; i--) { runs[i].words = runs[i].words.trimEnd(); if (runs[i].words) break; }
  const list = runs.filter((r) => r.words), whole = list.map((r) => r.words).join("");
  if (!whole) return null;
  if ((budget.chars -= whole.length) < 0) throw no(`more than ${MOST.chars} letters in one file: a picture with this much text belongs on a board`);
  // each run in its font; a new x starts a new line, which text-anchor sets around it
  let x = 0, y = 0, used = null;
  const lines = [];
  for (const r of list) {
    const size = Number(r.st["font-size"]), up = r.st["text-transform"], words = (up === "uppercase" ? r.words.toUpperCase() : up === "lowercase" ? r.words.toLowerCase() : up === "capitalize" ? r.words.replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : r.words).normalize("NFC");
    if (!(size > 0 && size < 10000)) throw no("its size isn't read here");
    const f = await font(familyOf(r.st["font-family"]), weightOf(r.st["font-weight"]), /italic|oblique/i.test(r.st["font-style"]), inLatin(words));
    used ||= { family: f.family, weight: f.weight, asked: weightOf(r.st["font-weight"]), size };
    const m = r.moves || new Map(), one = (k) => { const v = String(m.get(k)).trim(); if (/[\s,]/.test(v)) throw no("it sets each letter's place itself"); return px(v, size, k); };
    if (m.has("x") || !lines.length) { x = m.has("x") ? one("x") : 0; lines.push({ from: x, anchor: r.st["text-anchor"], parts: [] }); }
    if (m.has("y")) y = one("y");
    if (m.has("dx")) x += one("dx");
    if (m.has("dy")) y += one("dy");
    const k = size / f.em, spacing = r.st["letter-spacing"] === "normal" ? 0 : px(r.st["letter-spacing"], size, "letter-spacing"), line = r.st["dominant-baseline"];
    const drop = line === "middle" ? f.xHeight / 2 * k : line === "central" ? (f.up + f.down) / 2 * k : /^(auto|alphabetic|baseline)$/.test(line) ? 0 : null;
    if (drop === null) throw no(`dominant-baseline ${line} isn't read here: give y for the baseline`);
    const part = { r, k, y: y + drop, glyphs: [], f, digits: size < 10 ? 4 : size < 40 ? 3 : 2 };
    const letters = [...words].map((c) => ({ c, g: f.glyphOf(c.codePointAt(0), budget) })), lost = letters.find((l) => !l.g && !/\s/.test(l.c));
    if (lost) throw no(`${f.family} has no “${lost.c}”`);
    let before = null;
    // (letters set apart on purpose aren't joined, as on a page)
    for (const { g } of spacing ? letters : f.join(letters, budget)) {
      if (before != null) x += f.kern(before, g, budget) * k;
      part.glyphs.push({ g, x });
      x += f.advance(g) * k + spacing;
      before = g;
    }
    part.end = x - spacing;
    lines[lines.length - 1].parts.push(part);
  }
  const paths = [], box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const l of lines) {
    const wide = l.parts[l.parts.length - 1].end - l.from, by = l.anchor === "middle" ? -wide / 2 : l.anchor === "end" ? -wide : 0;
    for (const p of l.parts) {
      const d = p.glyphs.map(({ g, x }) => {
        const c = p.f.outline(g, budget);
        for (const q of c.flat()) { const X = x + by + q.x * p.k, Y = p.y - q.y * p.k; box[0] = Math.min(box[0], X); box[1] = Math.min(box[1], Y); box[2] = Math.max(box[2], X); box[3] = Math.max(box[3], Y); }
        return pathOf(c, p.k, x + by, p.y, p.digits);
      }).join("");
      if ((budget.out -= d.length) < 0) throw no("its outlines are too large");
      const own = p.r.el === el ? "" : keptOf(p.r.el, p.r.look);
      if (d) paths.push(`<path${own} d="${d}"/>`);
    }
  }
  const said = plain(esc(whole)), first = list[0];
  const at = lines[0] ? `${lines[0].from} ${lines[0].parts[0].y}` : "0 0";
  return { words: said, used, box: box.map((v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : 0)), svg: `<g${keptOf(el, base.look)} data-words="${esc(said)}" data-font="${esc(used.family)}" data-weight="${used.weight}" data-size="${used.size}" data-at="${at}"${first.st["text-anchor"] !== "start" ? ` data-anchor="${esc(first.st["text-anchor"])}"` : ""}><title>${esc(said)}</title>${paths.join("")}</g>` };
}
// The attributes that go with the outlines, and what the rules said of the words' look.
function keptOf(el, look) {
  const style = [...look].map(([k, v]) => `${k}:${v}`).join(";");
  return [...el.attrs].filter(([k]) => !OF_WORDS.has(k.toLowerCase()) && !OF_PLACE.has(k) && !NOT_HERE.has(k.toLowerCase()) && !["style", "xml:space"].includes(k) && !k.startsWith("data-")).map(([k, v]) => ` ${k}="${esc(v)}"`).join("") + (style ? ` style="${esc(style)}"` : "");
}

const late = () => { throw no("the files before it took too long: write this one again by itself"); };
export async function drawWords(svg, { who = "me", own = async () => null, until = Infinity, job = {}, load: fetched = load } = {}) {
  const drawn = [], left = [], out = [];
  if (!hasWords(svg)) return { svg, drawn, left };
  if (svg.length > MOST.svg) return { svg, drawn, left: [{ words: "", why: "the file is larger than 1 MB" }] };
  job.steps ??= STEPS.job; job.fonts ??= new Map(); job.files ??= new Map();
  const mineNow = new Set(), budget = { chars: MOST.chars, points: MOST.points, out: MOST.out, steps: STEPS.file, job };
  // (one file is read once for the call, whatever families and weights it is named under)
  const kitFont = (buf) => {
    if (buf.length > FONT) throw no("the font file is larger than 2 MB");
    spend(budget, buf.length >> 4);
    const is = crypto.createHash("sha256").update(buf).digest("base64");
    if (!job.files.has(is)) { spend(budget, buf.length >> 2); job.files.set(is, readFont(buf, budget)); }      // (kept whole for the call)
    return job.files.get(is);
  };
  const font = async (family, weight, italic, latin) => {
    if (GENERIC.test(family)) throw no(family ? `${family} is no typeface by name` : "it names no typeface");
    const key = `${family}/${weight}/${italic}/${latin}`;
    if (!mineNow.has(key) && mineNow.size >= MOST.families) throw no(`the file has more than ${MOST.families} typefaces and weights`);
    mineNow.add(key);
    if (!job.fonts.has(key)) {
      if (Date.now() > until) late();
      job.fonts.set(key, (async () => {
        const mine = await own(family, weight, italic).catch(() => null), web = async () => (Date.now() > until ? late() : webFont(who, family, weight, italic, latin, fetched));
        if (!mine?.buf) return { ...await web(), family };
        // a file that isn't read here (.woff2, .otf): the family from Google Fonts when it is there too, else what is wrong with the file
        try { return { ...kitFont(mine.buf), weight: mine.weight || weight, family }; } catch (e) { return { ...await web().catch(() => { throw e; }), family }; }
      })());
    }
    return job.fonts.get(key);
  };
  const rules = rulesOf(svg), stack = [{ st: INHERIT, el: null }];
  let from = 0, texts = 0, tags = 0, hidden = 0;
  for (const t of tagsOf(svg)) {
    if (t.at < from) continue;
    if (t.name === "style" || t.name === "script" || t.name === "foreignobject") { hidden += t.close ? -1 : t.alone ? 0 : 1; continue; }
    if (hidden > 0) continue;
    if (t.close) { if (stack.length > 1 && stack[stack.length - 1].el.name === t.name) stack.pop(); continue; }
    // (only what can hold a text says anything about its words)
    if (t.alone || !["text", "svg", "g", "a", "defs", "symbol", "switch", "clippath", "mask", "pattern", "marker"].includes(t.name)) continue;
    if (++tags > MOST.tags || (t.name === "text" && ++texts > MOST.texts)) { left.push({ words: "", why: `the file has more than ${tags > MOST.tags ? `${MOST.tags} groups` : `${MOST.texts} texts`}` }); break; }
    const attrs = attrsOf(t.body), el = { name: t.name, attrs, id: attrs.get("id") || "", classes: (attrs.get("class") || "").split(/\s+/) };
    const parent = stack[stack.length - 1], chain = [...stack.slice(1).map((x) => x.el), el];
    let s;
    try { s = styleOf(el, chain, rules, parent.st); } catch (e) { s = { st: parent.st, look: new Map(), odd: [e.message], bad: e.message }; }
    if (t.name !== "text") { if (stack.length < 60) stack.push({ st: s.st, el }); continue; }
    const near = svg.slice(t.end, t.end + MOST.one), close = near.search(/<\/text\s*>/i);
    if (close < 0) continue;
    const inner = near.slice(0, close), end = svg.indexOf(">", t.end + close) + 1, words = plain(inner.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim().slice(0, 80);
    try {
      if (Date.now() > until) late();
      await new Promise(setImmediate);
      if (s.odd.length) throw no(s.bad || `${s.odd[0]} isn't read here`);
      const r = await drawOne(el, inner, { st: s.st, look: s.look }, { rules, chain, font, budget });
      if (!r) continue;
      out.push(svg.slice(from, t.at), r.svg); from = end;
      drawn.push({ words: r.words.slice(0, 80), family: r.used.family, weight: r.used.weight, ...(r.used.asked !== r.used.weight ? { asked: r.used.asked } : {}), box: r.box });
    } catch (e) {
      left.push({ words, why: e.said ? e.message : e.name === "TimeoutError" || e.name === "AbortError" ? "Google Fonts didn't answer in 5 seconds" : e instanceof RangeError ? "the font file is damaged" : e.status || e.name === "TypeError" ? "Google Fonts can't be reached from here" : "the font file can't be read" });
      from = Math.max(from, 0);
    }
  }
  return drawn.length ? { svg: out.join("") + svg.slice(from), drawn, left } : { svg, drawn, left };
}
