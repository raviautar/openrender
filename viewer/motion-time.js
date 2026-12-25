// OpenRender motion: what an animation looks like at a time, worked out from the file and the time alone. No clock, no
// randomness, nothing kept from the frame before. Plain JavaScript, no imports, runs in Node and browsers.
//
//   layoutOf(m)           {scenes: [{scene, i, start, length, tail, into}], total, frames}  into: its transition, in seconds
//   momentAt(m, t, L)     {t, at: {scene, lt, ...}, before: the same for the scene under it | null, p}
//   stateOf(el, lt, c)    an element's numbers and colours at a scene's own time, or null when it isn't there
//   pieceOf(el, lt, c, i, n)   what its arrival and leaving do to piece i of n (a word, a letter, a line; 0 of 1: all of it)
//   soundsOf(m, L)        every sound with its place in the whole: {id, src, at, start, length, volume, ...}
//   loudness(s, t, all)   how loud one is at a time, 0 to 1

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const isNum = (v) => typeof v === "number" && Number.isFinite(v);

// ---------- easing

// The y of a CSS cubic-bezier at x, by halving: the same answer everywhere.
function bezier(x1, y1, x2, y2, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const at = (a, b, s) => 3 * a * s * (1 - s) * (1 - s) + 3 * b * s * s * (1 - s) + s * s * s;
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) { const s = (lo + hi) / 2; if (at(x1, x2, s) < x) lo = s; else hi = s; }
  return at(y1, y2, (lo + hi) / 2);
}
export const EASES = { linear: null, in: [0.7, 0, 0.84, 0], out: [0.16, 1, 0.3, 1], inOut: [0.65, 0, 0.35, 1], back: null, spring: null, hold: null };
export const EASE = { key: "inOut", in: "out", out: "in", transition: "inOut" };
export function ease(e, p) {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const type = typeof e === "string" ? e : Array.isArray(e) ? "curve" : e?.type;
  if (type === "curve") return bezier(e[0], e[1], e[2], e[3], p);
  if (type === "linear") return p;
  if (type === "hold") return 0;
  if (type === "back") { const a = e?.amount ?? 1.2, q = p - 1; return 1 + (a + 1) * q * q * q + a * q * q; }
  if (type === "spring") {
    const b = clamp(e?.bounce ?? 0.2), damp = 7 - 3 * b;
    return 1 - Math.exp(-damp * p) * (1 - p) * Math.cos(p * Math.PI * (1 + 5 * b));
  }
  return bezier(...(Object.hasOwn(EASES, type) && EASES[type] ? EASES[type] : EASES.inOut), p);
}

// ---------- times inside a scene

// A time: seconds from the scene's start, or "end" (the scene's length) or "tail" (until the next scene has come in), with
// an offset: "end-0.4".
const WHEN = /^(end|tail)\s*(?:([+-])\s*(\d+(?:\.\d+)?))?$/;
// Times are kept in thousandths: a moment this close to a frame is on it.
export const NEAR = 6e-4;
export const isTime = (v) => isNum(v) || (typeof v === "string" && WHEN.test(v));
export function timeOf(v, s) {
  if (isNum(v)) return v;
  const m = WHEN.exec(String(v ?? ""));
  return m ? (m[1] === "end" ? s.length : s.tail) + (m[2] ? Number(m[2] + m[3]) : 0) : NaN;
}

// Scenes start on a frame: a scene's length in thousandths of a second would put the ones after it a hair off.
export function layoutOf(m) {
  const scenes = [];
  let start = 0, sum = 0;
  const list = m.scenes || [];
  const into = (i) => { const tr = i > 0 ? list[i]?.transition : null; return tr && tr.type !== "cut" ? Math.min(tr.length ?? 0.6, list[i].length, list[i - 1].length) : 0; };
  list.forEach((scene, i) => {
    scenes.push({ scene, i, start, length: scene.length, tail: scene.length + into(i + 1), into: into(i) });
    sum += scene.length;
    start = Math.round(sum * m.fps) / m.fps;
  });
  return { scenes, total: start, frames: Math.max(1, Math.round(start * m.fps)), fps: m.fps };
}
export const frameOf = (t, fps) => Math.floor(t * fps + 1e-4);
export const timeOfFrame = (n, fps) => n / fps;

export function momentAt(m, t, L = layoutOf(m)) {
  if (!L.scenes.length) return { t, at: null, before: null, p: 1 };
  const last = L.scenes.at(-1);
  const s = L.scenes.find((x, i) => t < (L.scenes[i + 1]?.start ?? Infinity) - NEAR) || last;
  const lt = Math.max(0, t - s.start);
  const under = s.into > 0 && lt < s.into - NEAR ? L.scenes[s.i - 1] : null;
  return {
    // The scene before goes by its own start: scenes start on a frame, so its length is a hair more or less than that.
    t, at: { ...s, lt }, before: under ? { ...under, lt: Math.min(Math.max(0, t - under.start), under.tail - 2 * NEAR) } : null,
    p: under ? ease(s.scene.transition.ease ?? EASE.transition, lt / s.into) : 1,
  };
}

// ---------- colours, mixed in OKLab so the middle of a fade isn't grey

const NAMED = { white: [255, 255, 255, 1], black: [0, 0, 0, 1], transparent: [0, 0, 0, 0], none: [0, 0, 0, 0], red: [255, 0, 0, 1], green: [0, 128, 0, 1], blue: [0, 0, 255, 1], yellow: [255, 255, 0, 1], orange: [255, 165, 0, 1], purple: [128, 0, 128, 1], pink: [255, 192, 203, 1], gray: [128, 128, 128, 1], grey: [128, 128, 128, 1] };
// [r, g, b, a] of a colour as CSS writes it, or null for one that isn't known here (oklch(), lab()...).
export function rgba(c) {
  const s = String(c ?? "").trim().toLowerCase();
  if (Object.hasOwn(NAMED, s)) return [...NAMED[s]];
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m && [3, 4, 6, 8].includes(m[1].length)) {
    const h = m[1].length < 5 ? [...m[1]].map((x) => x + x).join("") : m[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(h.length === 8 ? Math.round((parseInt(h.slice(6), 16) / 255) * 1000) / 1000 : 1);
  }
  m = /^(rgb|hsl)a?\(([^)]+)\)$/.exec(s);
  if (!m) return null;
  const v = m[2].split(/[\s,/]+/).filter(Boolean).map((x) => ({ n: parseFloat(x), pc: x.endsWith("%") }));
  if (v.length < 3 || v.some((x) => !isNum(x.n))) return null;
  const a = v[3] ? clamp(v[3].pc ? v[3].n / 100 : v[3].n) : 1;
  if (m[1] === "rgb") return [...v.slice(0, 3).map((x) => clamp(x.pc ? x.n * 2.55 : x.n, 0, 255)), a];
  const [h, S, l] = [((v[0].n % 360) + 360) % 360, clamp(v[1].n / 100), clamp(v[2].n / 100)];
  const f = (n) => { const k = (n + h / 30) % 12; return (l - S * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255; };
  return [f(0), f(8), f(4), a];
}
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const gam = (v) => Math.round(clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255);
function lab([r, g, b]) {
  [r, g, b] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function unlab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}
export function mixColour(a, b, p) {
  const A = rgba(a), B = rgba(b);
  if (p <= 0 || p >= 1 || !A || !B) return p >= 1 ? b : a;
  // From or to nothing: the other one's colour, coming or going.
  if (!A[3]) A.splice(0, 3, ...B.slice(0, 3));
  if (!B[3]) B.splice(0, 3, ...A.slice(0, 3));
  const x = lab(A), y = lab(B), c = unlab(x.map((v, i) => v + (y[i] - v) * p));
  return `rgba(${c.join(", ")}, ${Math.round((A[3] + (B[3] - A[3]) * p) * 1000) / 1000})`;
}

// ---------- keys

// What a property's keys say at lt. colour: how a colour's name (var(--accent)) is read before it is mixed.
export function keyed(keys, lt, s, colour = (c) => c) {
  const ks = keys.map((k, i) => ({ t: timeOf(k[0], s), v: k[1], e: k[2], i })).filter((k) => !Number.isNaN(k.t)).sort((a, b) => a.t - b.t || a.i - b.i);
  if (!ks.length) return undefined;
  if (lt <= ks[0].t) return ks[0].v;
  for (let i = 1; i < ks.length; i++) {
    const a = ks[i - 1], b = ks[i];
    if (lt >= b.t - NEAR) continue;
    const p = ease(b.e ?? EASE.key, (lt - a.t) / (b.t - a.t));
    if (isNum(a.v) && isNum(b.v)) return a.v + (b.v - a.v) * p;
    if (typeof a.v === "string" && typeof b.v === "string") return mixColour(colour(a.v), colour(b.v), p);
    return a.v;
  }
  return ks.at(-1).v;
}

// ---------- an element at a time

const BASE = { rotate: 0, scale: 1, scaleX: 1, scaleY: 1, opacity: 1, blur: 0, draw: 1, drawFrom: 0, value: 0, depth: 1, volume: 1 };
// The properties that can have keys: numbers and colours.
export const KEYABLE = ["x", "y", "w", "h", "rotate", "scale", "scaleX", "scaleY", "opacity", "blur", "size", "tracking", "radius", "strokeWidth", "draw", "drawFrom", "value", "volume", "depth", "color", "fill", "stroke"];
export const CAMERA = { x: null, y: null, zoom: 1, rotate: 0 };

// c: {scene: a place from layoutOf, W, H, colour?, order?: {i, n, each}: its turn in a group's stagger}
export function spanOf(el, c) {
  const s = c.scene, wait = (c.order?.each || 0) * (c.order?.i || 0);
  const from = timeOf(el.from ?? 0, s), to = el.to == null ? s.tail : Math.min(s.tail, timeOf(el.to, s));
  return { from, to, wait, leave: el.to == null ? Math.min(s.length, s.tail) : to };
}
export function stateOf(el, lt, c) {
  const { from, to } = spanOf(el, c);
  if (lt < from - NEAR || lt >= to - NEAR) return null;
  const at = (k, d) => { const ks = el.keys?.[k]; const v = ks?.length ? keyed(ks, lt, c.scene, c.colour) : undefined; return v === undefined ? el[k] ?? d : v; };
  const group = el.type === "group";
  const out = { x: at("x", group ? 0 : c.W / 2), y: at("y", group ? 0 : c.H / 2) };
  for (const k in BASE) out[k] = at(k, BASE[k]);
  for (const k of ["w", "h", "size", "tracking", "radius", "strokeWidth", "color", "fill", "stroke"]) { const v = at(k); if (v !== undefined) out[k] = v; }
  for (const k in el.params || {}) (out.params ||= {})[k] = at(`params.${k}`, el.params[k]);
  for (const k in out.params) if (!el.keys?.[`params.${k}`]) out.params[k] = el.params[k];
  const l = el.loop && looped(el, lt, c);
  if (l) { out.x += l.x; out.y += l.y; out.scale *= l.s; out.rotate += l.r; }
  return out;
}

// A loop comes in after the arrival and has gone by the time the leaving starts.
function looped(el, lt, c) {
  const { type, period = 4, amount } = el.loop, sp = spanOf(el, c), W = windows(el, sp, 1);
  const soft = Math.min(1, period / 2);
  const k = clamp((lt - W.in.end) / soft) * clamp((W.out.start - lt) / soft), a = (Math.max(0, lt - W.in.end) / period) * 2 * Math.PI;
  if (type === "spin") return { x: 0, y: 0, s: 1, r: (Math.max(0, lt - sp.from) / period) * 360 * (amount ?? 1) };
  if (type === "pulse") return { x: 0, y: 0, s: 1 + Math.sin(a) * (amount ?? 0.03) * k, r: 0 };
  return { x: 0, y: Math.sin(a) * (amount ?? c.H * 0.008) * k, s: 1, r: 0 };
}

// ---------- arriving and leaving

export const FX = ["fade", "slide", "pop", "blur", "wipe", "reveal", "draw", "type"];
const IN_LENGTH = 0.6, OUT_LENGTH = 0.35;
// When each of n pieces arrives and leaves. Both shrink together where there is no room for them.
export function windows(el, sp, n) {
  const one = (fx, d) => {
    if (!fx) return { len: 0, each: 0, all: 0 };
    const len = fx.length ?? d, each = fx.type === "type" ? (fx.each ?? (fx.length != null ? len / Math.max(1, n) : 0.04)) : fx.each ?? (fx.by ? 0.06 : 0);
    return fx.type === "type" ? { len: 0, each, all: each * n } : { len, each, all: len + each * Math.max(0, n - 1) };
  };
  const i = one(el.in, IN_LENGTH), o = one(el.out, OUT_LENGTH), room = Math.max(0, sp.leave - sp.from), k = i.all + o.all > room && i.all + o.all > 0 ? room / (i.all + o.all) : 1;
  const start = sp.from + (sp.wait || 0);
  return { in: { start, len: i.len * k, each: i.each * k, end: start + i.all * k }, out: { start: sp.leave - o.all * k, len: o.len * k, each: o.each * k, end: sp.leave } };
}

// A fade has no place to land, and what pops goes a little past its size.
const SOFT = { fade: [0.4, 0, 0.6, 1], pop: { type: "spring", bounce: 0.15 } };
const WAY = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] };
// What an arrival (p from 0 to 1) does: it starts away from where the thing is and ends in its place. raw: the time alone.
function effect(fx, p, raw, c) {
  const out = {}, o = clamp(raw * 1.6), [ux, uy] = WAY[fx.direction] || WAY.up, d = fx.distance ?? c.H * 0.04;
  if (fx.type === "fade") out.o = clamp(p);
  else if (fx.type === "slide") { out.x = ux * d * (1 - p); out.y = uy * d * (1 - p); out.o = o; }
  else if (fx.type === "pop") { const s = fx.scale ?? 0.82; out.s = s + (1 - s) * p; out.o = clamp(raw * 3); }
  else if (fx.type === "blur") { out.b = (fx.amount ?? c.H * 0.018) * Math.max(0, 1 - p); out.o = o; }
  else if (fx.type === "wipe") out.wipe = { p: clamp(p), dir: WAY[fx.direction] ? fx.direction : "right" };
  else if (fx.type === "reveal") out.reveal = { p, dir: WAY[fx.direction] ? fx.direction : "up" };
  else if (fx.type === "draw") out.draw = clamp(p);
  else if (fx.type === "type") out.o = raw > 0 ? 1 : 0;
  return out;
}
// The turn of piece i of n: first to last, last to first, or from the middle out.
export function turnOf(i, n, order) { return order === "last" ? n - 1 - i : order === "center" ? Math.abs(i - (n - 1) / 2) - ((n - 1) / 2) % 1 : i; }

export function pieceOf(el, lt, c, i = 0, n = 1) {
  const out = { x: 0, y: 0, s: 1, o: 1, b: 0, wipe: null, reveal: null, draw: 1 };
  if (!el.in && !el.out) return out;
  const W = windows(el, spanOf(el, c), n);
  const add = (e) => { out.x += e.x || 0; out.y += e.y || 0; out.s *= e.s ?? 1; out.o *= e.o ?? 1; out.b += e.b || 0; out.draw *= e.draw ?? 1; if (e.wipe) out.wipe = e.wipe; if (e.reveal) out.reveal = e.reveal; };
  if (el.in) {
    const k = turnOf(i, n, el.in.order), raw = W.in.len ? clamp((lt - W.in.start - k * W.in.each) / W.in.len) : lt >= W.in.start + k * W.in.each - NEAR ? 1 : 0;
    if (raw < 1) add(effect(el.in, ease(el.in.ease ?? SOFT[el.in.type] ?? EASE.in, raw), raw, c));
  }
  if (el.out) {
    const k = turnOf(i, n, el.out.order), raw = W.out.len ? clamp((lt - W.out.start - k * W.out.each) / W.out.len) : lt >= W.out.start + k * W.out.each - NEAR ? 1 : 0;
    // It goes on the way it came: up and away, unless it says where to.
    if (raw > 0) { const q = 1 - ease(el.out.ease ?? (el.out.type === "fade" ? SOFT.fade : EASE.out), raw), e = effect(el.out, q, 1 - raw, c); if (e.x) e.x = -e.x; if (e.y) e.y = -e.y; if (e.reveal) e.reveal.leaving = true; add(e); }
  }
  return out;
}

// ---------- the camera

export function cameraAt(scene, lt, c) {
  const k = scene.camera;
  if (!k) return null;
  const at = (p, d) => { const v = k.keys?.[p]?.length ? keyed(k.keys[p], lt, c.scene) : undefined; return v === undefined ? k[p] ?? d : v; };
  return { x: at("x", c.W / 2), y: at("y", c.H / 2), zoom: at("zoom", 1), rotate: at("rotate", 0) };
}

// ---------- captions and sounds: from the start of the whole, or of the scene they name

export function placed(x, L, key = "from") {
  if (x.scene == null) return x[key] ?? 0;
  const s = L.scenes.find((y) => y.scene.id === x.scene);
  return s ? s.start + (x[key] ?? 0) : null;
}
export function captionsAt(m, t, L = layoutOf(m)) {
  return (m.captions || []).filter((c) => { const a = placed(c, L), b = placed(c, L, "to"); return a != null && t >= a - NEAR && t < b - NEAR; });
}
export function soundsOf(m, L = layoutOf(m)) {
  const out = [];
  for (const s of m.sounds || []) {
    const at = placed(s, L, "at");
    if (at == null || at >= L.total) continue;
    const end = s.length != null ? Math.min(L.total, at + s.length) : L.total;
    out.push({ id: s.id, src: s.src, at, start: s.start ?? 0, length: end - at, open: s.length == null, volume: s.volume ?? 1, fadeIn: s.fadeIn ?? 0, fadeOut: s.fadeOut ?? 0, loop: !!s.loop, duck: s.duck || null });
  }
  // A video's own sound, where it is in the picture: in a scene, or under or over all of them.
  const whole = ["under", "over"].filter((k) => m[k]?.length).map((k) => ({ start: 0, length: L.total, tail: L.total, into: 0, i: 0, scene: { elements: m[k] } }));
  for (const p of [...L.scenes, ...whole]) for (const el of p.scene.elements || []) {
    if (el.type !== "video" || el.hidden || !((el.volume ?? 1) > 0 || el.keys?.volume)) continue;
    const sp = spanOf(el, { scene: p }), to = Math.min(sp.to, p.length);
    if (to > sp.from) out.push({ id: el.id, src: el.src, at: p.start + sp.from, start: el.start ?? 0, length: to - sp.from, open: false, volume: el.volume ?? 1, fadeIn: 0.05, fadeOut: 0.05, loop: !!el.repeat, duck: null, ...(el.keys?.volume?.length ? { keys: el.keys.volume, place: p } : {}), video: true });
  }
  return out;
}
// lasts: how long a file is, by its src, where that is known: what is over keeps nothing quiet.
export function loudness(s, t, all = [], lasts = {}) {
  const span = (x) => (x.open && !x.loop && isNum(lasts[x.src]) ? Math.min(x.length, lasts[x.src] - x.start) : x.length);
  const into = t - s.at, len = span(s);
  if (into < 0 || into >= len) return 0;
  let v = s.keys ? Math.max(0, keyed(s.keys, t - s.place.start, s.place)) : s.volume;
  if (s.fadeIn > 0) v *= clamp(into / s.fadeIn);
  if (s.fadeOut > 0) v *= clamp((len - into) / s.fadeOut);
  if (s.duck) {
    // (a voice cut in pieces is one voice: every piece of its file counts)
    const ramp = 0.3, voice = all.find((x) => x.id === s.duck.under), under = voice ? all.filter((x) => x === voice || (x.src === voice.src && x.id !== s.id)) : [];
    let k = 0;
    for (const u of under) k = Math.max(k, Math.min(clamp((t - u.at + ramp) / ramp), clamp((u.at + span(u) - t + ramp) / ramp)));
    v *= 1 + ((s.duck.to ?? 0.25) - 1) * k;
  }
  return Math.max(0, v);
}

// ---------- a text's words and letters

// The same words are asked for at every frame, so they are cut up once: that is slow.
const cutters = {}, cutUp = { grapheme: new Map(), word: new Map() };
function segments(t, granularity) {
  if (!globalThis.Intl?.Segmenter) return [...t];
  const had = cutUp[granularity].get(t);
  if (had) return had;
  const out = Object.freeze([...(cutters[granularity] ||= new Intl.Segmenter("und", { granularity })).segment(t)].map((s) => s.segment));
  if (cutUp[granularity].size > 2000) cutUp[granularity].clear();
  cutUp[granularity].set(t, out);
  return out;
}
// Letters as people see them: an emoji of several parts or a letter with its marks is one.
export const lettersOf = (t) => (/^[\x20-\x7e]*$/.test(t) ? [...t] : segments(t, "grapheme"));
// Scripts written without spaces: Chinese, Japanese, Thai, Lao, Burmese, Khmer. A line may end between two words there too.
const CLOSE = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
// A sign in front of a number or a word goes with it: a price, a plus, the first quote of two.
const SIGN = /^[\p{Sc}+＋\-－#＃@~"']$/u, QUOTE = /^["']$/;
const OPENS = /[([{\u201c\u2018\u3008\u300a\u300c\u300e\u3010\uff08\uff3b]$/;
// A line of text as [{t, gap}]: each word, and the spaces in front of it. What can't start a line stays with the word before.
export function wordsOf(line) {
  const out = [];
  let gap = "";
  for (const p of String(line).match(/\S+|\s+/g) || []) {
    if (/^\s/.test(p)) { gap = p; continue; }
    const parts = [];
    const cut = CLOSE.test(p) ? segments(p, "word") : [p];
    let joins = false, open = false;             // joins: the part before waits for this one; open: inside quotes
    cut.forEach((s, i) => {
      const front = OPENS.test(s) || (SIGN.test(s) && !(QUOTE.test(s) && open) && /^[\p{L}\p{N}\p{Sc}]/u.test(cut[i + 1] ?? ""));
      if (QUOTE.test(s)) open = !open;
      if (parts.length && (joins || (!front && !/[\p{L}\p{N}]/u.test(s)) || /^[\u30fc\u3041\u3043\u3045\u3047\u3049\u3063\u3083\u3085\u3087]/.test(s))) parts[parts.length - 1] += s; else parts.push(s);
      joins = front;
    });
    parts.forEach((t, i) => out.push({ t, gap: i ? "" : gap }));
    gap = "";
  }
  return out;
}
// How many pieces a text has for what comes in one by one.
export const piecesOf = (text, by) => { const lines = String(text).split("\n"); return Math.max(1, by === "line" ? lines.length : lines.flatMap(wordsOf).reduce((n, w) => n + (by === "letter" ? lettersOf(w.t).length : 1), 0)); };
// Which way a word is read: 1 from the left, -1 from the right, 0 neither (a number, a sign).
const RIGHT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
export const wayOf = (t) => { const m = /\p{L}/u.exec(t); return m ? (RIGHT.test(m[0]) ? -1 : 1) : 0; };

// ---------- a thing's box, a text with its number, a colour's name

// Where in its box a thing's x, y are: 0 to 1 across and down.
export const anchorOf = (a = "center") => [/left/.test(a) ? 0 : /right/.test(a) ? 1 : 0.5, /top/.test(a) ? 0 : /bottom/.test(a) ? 1 : 0.5];
export const DEFAULT_SIZE = 64;
// A text with its number in it.
export function shownText(e, value = e.value ?? 0) {
  if (!String(e.text).includes("{value}")) return String(e.text);
  const f = e.format || {}, d = f.decimals ?? 0, [n, dec] = Math.abs(value).toFixed(d).split(".");
  const s = `${value < 0 && Number(Math.abs(value).toFixed(d)) ? "−" : ""}${f.prefix || ""}${f.group === false ? n : n.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${dec ? `.${dec}` : ""}${f.suffix || ""}`;
  return String(e.text).replaceAll("{value}", () => s);
}
export const THEME_DEFAULT = { ground: "#101418", ink: "#f4f1ea", muted: "#98a1ab", accent: "#ff6b35", heading: "system-ui", body: "system-ui" };
// var(--name) filled in.
export const resolve = (c, vars) => String(c ?? "").replace(/var\(\s*--([\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, (_, n, d) => (Object.hasOwn(vars, n) ? vars[n] : d ?? "#888888"));
