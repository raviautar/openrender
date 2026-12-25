// OpenRender motion: music and effects made by code, for an animation that has none of its own. Notes in, a WAV out,
// the same one each time. Plain JavaScript, no imports, nothing recorded and nothing borrowed; runs in Node and browsers.
//
//   makeSound(recipe) -> {wav, seconds, recipe, name}      recipe: one of
//     {effect: "whoosh", length?, pitch?}            pitch: half tones up or down
//     {mood: "calm", length, seed?}                  a piece as long as asked, with an end; seed: another one
//     {bpm, tracks: [{play: "keys", notes: "C4 E4+G4:2 -", volume?, pan?, loop?}], length?, round?}     note by note.
//       A track shorter than the longest goes round, unless loop is false. round: it fits onto its own start without a
//       seam, for a sound that is played again and again
//   recipeOf(wav) -> the recipe it was made from, or null: it travels in the file, so a sound can be changed later
//   EFFECTS, MOODS, INSTRUMENTS: what there is, {name: label}
//
// Notes: a name with its octave (C4, F#3, Bb2), notes at once joined with +, how many beats after a colon (1 when left
// out), - for a rest. Drums take x. A | between bars is only for the eye. A mistake throws a plain sentence.

export const RATE = 32000;
const TAU = Math.PI * 2, LONGEST = 300, MOST = 120;       // seconds: of a sound, and of one that is rendered whole
export const EFFECTS = { whoosh: "Whoosh", swish: "Swish", pop: "Pop", click: "Click", tick: "Tick", chime: "Chime", done: "Done", rise: "Rise", hit: "Hit", drop: "Drop", sparkle: "Sparkle", typing: "Typing" };
export const MOODS = { calm: "Calm", warm: "Warm", bright: "Bright", steady: "Steady", playful: "Playful", tense: "Tense" };
export const INSTRUMENTS = { keys: "Electric piano", piano: "Soft piano", pad: "Pad", pluck: "Plucked string", bell: "Bell", bass: "Bass", flute: "Flute", kick: "Kick", snare: "Snare", clap: "Clap", hat: "Hi-hat", shaker: "Shaker" };
const DRUMS = ["kick", "snare", "clap", "hat", "shaker"];
const no = (t) => { throw new Error(t); };
const list = (o) => Object.keys(o).join(", ");

// Chance that is the same each time.
export function dice(seed) { let a = (Number(seed) || 0) * 2654435761 + 1013904223 | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
export function noteOf(t) {
  const m = /^([A-Ga-g])([#b♯♭]?)(-?\d)$/.exec(t);
  if (!m) return null;
  return { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()] + (m[2] === "#" || m[2] === "♯" ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 1);
}
const samples = (s) => Math.max(1, Math.round(s * RATE));

// ---------- the instruments: (frequency, seconds held, how hard 0 to 1, chance) -> one channel, or two

const SINE = Float32Array.from({ length: 4097 }, (_, i) => Math.sin((i / 4096) * TAU));
const sin = (p) => { p -= Math.floor(p); const x = p * 4096, i = x | 0; return SINE[i] + (SINE[i + 1] - SINE[i]) * (x - i); };
// Comes in over a seconds, is let go after held seconds and gone r seconds later.
const swell = (t, held, a, r) => (t < a ? t / a : 1) * (t > held ? Math.max(0, 1 - (t - held) / r) ** 2 : 1);

function keys(f, held, v) {
  const n = samples(held + 0.35), o = new Float32Array(n), hit = 0.7 + v * 0.9;
  for (let i = 0; i < n; i++) { const t = i / RATE, m = sin(f * t) * hit * Math.exp(-t * 2.4) * 0.17, tine = sin(f * 7 * t) * Math.exp(-t * 14) * 0.03 * hit; o[i] = sin(f * t + m + tine) * Math.exp(-t * (0.9 + f / 900)) * swell(t, held, 0.003, 0.35) * v; }
  return o;
}
function piano(f, held, v) {
  const n = samples(Math.min(held + 0.5, 6)), o = new Float32Array(n), many = Math.min(9, Math.floor((RATE * 0.45) / f));
  for (let k = 1; k <= many; k++) {
    const fk = f * k * Math.sqrt(1 + 0.0004 * k * k), a = (v / k ** (1.9 - v * 0.5)) * (k === 1 ? 1 : 0.8), d = 0.8 + k * 0.55 + f / 700;
    const less = Math.exp(-d / RATE);
    for (let i = 0, g = a; i < n && g > 1e-5; i++, g *= less) o[i] += sin(fk * (i / RATE)) * g;
  }
  for (let i = 0; i < n; i++) { const t = i / RATE; o[i] *= swell(t, held, 0.004, 0.5) * 0.75; }
  return o;
}
// One round of a soft saw with so many overtones, ready to be read at any speed.
const rounds = new Map();
function soft(many) {
  if (!rounds.has(many)) rounds.set(many, Float32Array.from({ length: 2049 }, (_, i) => { let s = 0; for (let k = 1; k <= many; k++) s += (Math.sin(TAU * k * (i / 2048) + k * 2.3) * 0.32) / k ** 1.7; return s; }));
  return rounds.get(many);
}
function pad(f, held, v) {
  const n = samples(held + 1.3), out = [new Float32Array(n), new Float32Array(n)], wave = soft(Math.max(1, Math.min(10, Math.floor(5200 / f))));
  out.forEach((o, side) => {
    for (const cents of side ? [-7, 5] : [-4, 8]) {
      const by = (f * 2 ** (cents / 1200) * 2048) / RATE;
      for (let i = 0, p = 300 * side + 40 * cents + 400; i < n; i++, p += by) { if (p >= 2048) p -= 2048; const j = p | 0; o[i] += wave[j] + (wave[j + 1] - wave[j]) * (p - j); }
    }
    for (let i = 0; i < n; i++) { const t = i / RATE; o[i] *= swell(t, held, Math.min(0.5, held * 0.4), 1.3) * v * (0.92 + 0.08 * sin(0.21 * t + side * 0.5)); }
  });
  return out;
}
function pluck(f, held, v, r) {
  const n = samples(Math.min(held + 0.6, 3)), o = new Float32Array(n), long = RATE / f, size = Math.floor(long), line = new Float32Array(size + 1), part = long - size;
  let low = 0;
  for (let i = 0; i <= size; i++) { low += ((r() * 2 - 1) - low) * (0.35 + v * 0.4); line[i] = low; }
  const keep = Math.exp(-3.2 / (f * 0.9)) * 0.998;
  for (let i = 0, p = 0; i < n; i++) { const q = p + 1 > size ? 0 : p + 1, s = line[p] * (1 - part) + line[q] * part; o[i] = s; line[p] = (line[p] * 0.5 + line[q] * 0.5) * keep; p = q; }
  for (let i = 0; i < n; i++) { const t = i / RATE; o[i] *= swell(t, held, 0.001, 0.6) * v * 1.5; }
  return o;
}
function bell(f, held, v) {
  const n = samples(Math.min(3.2, Math.max(1.2, held + 1.6))), o = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / RATE; o[i] = (sin(f * t + sin(f * 3.51 * t) * 0.22 * Math.exp(-t * 3.5)) * Math.exp(-t * 1.9) + 0.25 * sin(f * 2.76 * t) * Math.exp(-t * 4)) * swell(t, n / RATE - 0.3, 0.002, 0.3) * v * 0.8; }
  return o;
}
function bass(f, held, v) {
  const n = samples(held + 0.09), o = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / RATE, s = sin(f * t) + 0.38 * sin(2 * f * t) * Math.exp(-t * 3) + 0.14 * sin(3 * f * t) * Math.exp(-t * 6); o[i] = Math.tanh(s * 1.25) * (0.62 + 0.38 * Math.exp(-t * 4)) * swell(t, held, 0.006, 0.09) * v; }
  return o;
}
function flute(f, held, v, r) {
  const n = samples(held + 0.22), o = new Float32Array(n);
  let p = 0, air = 0;
  for (let i = 0; i < n; i++) { const t = i / RATE; p += (f * (1 + 0.0045 * sin(5.1 * t) * Math.min(1, t / 0.4))) / RATE; air += ((r() * 2 - 1) - air) * 0.25; o[i] = (sin(p) + 0.22 * sin(2 * p) + 0.09 * sin(3 * p) + air * 0.05) * swell(t, held, 0.07, 0.22) * v * 0.8; }
  return o;
}
// A band out of noise: two poles, its middle wherever at(t) says.
function noise(n, r, at, width) { const o = new Float32Array(n); let a = 0, b = 0; for (let i = 0; i < n; i++) { const g = 2 * Math.sin(Math.PI * Math.min(0.24, at(i / RATE) / RATE)), h = (r() * 2 - 1) - a - width * b; b += g * h; a += g * b; o[i] = b; } return o; }
const drum = {
  kick(v) { const n = samples(0.42), o = new Float32Array(n); let p = 0; for (let i = 0; i < n; i++) { const t = i / RATE; p += (46 + 110 * Math.exp(-t * 34)) / RATE; o[i] = (sin(p) * Math.exp(-t * 8.5) + 0.25 * sin(1900 * t) * Math.exp(-t * 420)) * v; } return o; },
  snare(v, r) { const n = samples(0.24), o = noise(n, r, () => 2300, 0.9); for (let i = 0; i < n; i++) { const t = i / RATE; o[i] = (o[i] * 0.75 * Math.exp(-t * 19) + sin(186 * t) * 0.5 * Math.exp(-t * 26)) * v; } return o; },
  clap(v, r) { const n = samples(0.26), o = noise(n, r, () => 1250, 0.6); for (let i = 0; i < n; i++) { const t = i / RATE; let e = 0; for (const s of [0, 0.011, 0.023]) if (t >= s) e = Math.max(e, Math.exp(-(t - s) * (s === 0.023 ? 21 : 190))); o[i] *= e * 0.85 * v; } return o; },
  hat(v, r) { const n = samples(0.09), o = new Float32Array(n); let a = 0, b = 0; for (let i = 0; i < n; i++) { const w = r() * 2 - 1, h = w - a; a = w; const g = h - b; b = h; o[i] = g * 0.2 * Math.exp((-i / RATE) * 62) * v; } return o; },
  shaker(v, r) { const n = samples(0.13), o = noise(n, r, () => 5600, 0.8); for (let i = 0; i < n; i++) { const t = i / RATE; o[i] *= (t < 0.028 ? t / 0.028 : Math.exp(-(t - 0.028) * 40)) * 0.45 * v; } return o; },
};
const PLAY = { keys, piano, pad, pluck, bell, bass, flute };
// How loud each stands beside the others, and how much of it the room gives back.
const MIX = { keys: [0.34, 0.2], piano: [0.4, 0.24], pad: [0.17, 0.35], pluck: [0.34, 0.26], bell: [0.22, 0.4], bass: [0.42, 0.02], flute: [0.26, 0.32], kick: [0.72, 0.02], snare: [0.4, 0.16], clap: [0.36, 0.2], hat: [0.3, 0.05], shaker: [0.3, 0.08] };

// ---------- the room and the way out

// Schroeder's room: combs that ring at lengths that don't fit each other, then two that smear it.
function room(send, size = 1) {
  const out = [new Float32Array(send[0].length), new Float32Array(send[0].length)];
  out.forEach((o, side) => {
    const from = send[side];
    for (const d of [1116, 1188, 1277, 1356, 1422, 1491]) {
      const n = Math.round((d + side * 23) * (RATE / 44100) * size), line = new Float32Array(n), back = 0.8;
      let low = 0;
      for (let i = 0, p = 0; i < o.length; i++) { const y = line[p]; low = y * 0.72 + low * 0.28; line[p] = from[i] + low * back; o[i] += y * 0.16; if (++p === n) p = 0; }
    }
    for (const d of [556, 341]) { const n = Math.round((d + side * 23) * (RATE / 44100)), line = new Float32Array(n); for (let i = 0, p = 0; i < o.length; i++) { const y = line[p], x = o[i]; line[p] = x + y * 0.5; o[i] = y - x * 0.5; if (++p === n) p = 0; } }
  });
  return out;
}
// Everything laid down: {at, sound, volume, pan, wet} -> two channels, seconds long. ring: what rings on after the end is
// laid over the start, so it can go round without a seam.
function laid(events, seconds, { ring = false, peak = 0.82, size = 1, fade = 0 } = {}) {
  const n = samples(seconds), tail = ring ? samples(2.5) : 0, dry = [new Float32Array(n + tail), new Float32Array(n + tail)], wet = [new Float32Array(n + tail), new Float32Array(n + tail)];
  for (const { at, sound, volume = 1, pan = 0, wet: w = 0 } of events) {
    const from = Math.round(at * RATE), two = Array.isArray(sound), a = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4, gain = two ? [volume, volume] : [Math.cos(a) * Math.SQRT2 * volume, Math.sin(a) * Math.SQRT2 * volume];
    for (let c = 0; c < 2; c++) { const s = two ? sound[c] : sound, d = dry[c], e = wet[c], g = gain[c], end = Math.min(s.length, n + tail - from); for (let i = Math.max(0, -from); i < end; i++) { const v = s[i] * g; d[from + i] += v; if (w) e[from + i] += v * w; } }
  }
  const back = room(wet, size), out = [new Float32Array(n), new Float32Array(n)];
  let top = 0;
  for (let c = 0; c < 2; c++) {
    let low = 0;
    for (let i = 0; i < n; i++) { let v = dry[c][i] + back[c][i]; if (i < tail) v += dry[c][n + i] + back[c][n + i]; low += (v - low) * 0.004; v -= low * 0.9; out[c][i] = v; }
    for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(out[c][i]));
  }
  // Loud moments are rounded off, not cut; the end never clicks.
  const g = top > 0 ? (peak * 1.35) / top : 0, f = samples(Math.max(0.012, fade));
  for (const o of out) for (let i = 0; i < n; i++) { let v = Math.tanh(o[i] * g) * (peak / Math.tanh(peak * 1.35)); if (!ring && i > n - f) v *= (n - i) / f; o[i] = v; }
  return out;
}

// ---------- effects

function effect({ effect: name, length, pitch = 0 }) {
  const r = dice(name.length * 7 + 3), k = 2 ** (pitch / 12), long = (d) => Math.min(10, Math.max(0.05, length ?? d));
  const shaped = (n, o, e) => { for (let i = 0; i < n; i++) o[i] *= e(i / n, i / RATE); return o; };
  const sweep = (L, f, width, e, turn = 0.8) => { const n = samples(L), o = shaped(n, noise(n, r, (t) => f(t / L) * k, width), e), out = [new Float32Array(n), new Float32Array(n)]; for (let i = 0; i < n; i++) { const p = (1 - Math.cos((i / n) * Math.PI)) / 2, a = ((p * 2 - 1) * turn + 1) * (Math.PI / 4); out[0][i] = o[i] * Math.cos(a); out[1][i] = o[i] * Math.sin(a); } return out; };
  const E = {
    whoosh() { const L = long(0.9); return [[{ at: 0, sound: sweep(L, (x) => 260 + 2700 * Math.sin(Math.PI * Math.min(1, x * 1.05)) ** 2, 0.75, (x) => Math.sin(Math.PI * x ** 0.8) ** 2), wet: 0.12 }], L + 0.35]; },
    swish() { const L = long(0.35); return [[{ at: 0, sound: sweep(L, (x) => 1500 + 4300 * x, 0.6, (x) => Math.sin(Math.PI * x ** 0.6) ** 2), wet: 0.06 }], L + 0.15]; },
    pop() { const L = long(0.16), n = samples(L), o = new Float32Array(n); let p = 0; for (let i = 0; i < n; i++) { const t = i / RATE; p += ((380 + 760 * Math.min(1, t / 0.045)) * k) / RATE; o[i] = sin(p) * Math.exp(-t * 34 * (0.16 / L)) * Math.min(1, t / 0.002); } return [[{ at: 0, sound: o, wet: 0.05 }], L + 0.08]; },
    drop() { const L = long(0.32), n = samples(L), o = new Float32Array(n); let p = 0; for (let i = 0; i < n; i++) { const t = i / RATE; p += ((720 * Math.exp(-t * 7 * (0.32 / L)) + 90) * k) / RATE; o[i] = sin(p) * Math.exp(-t * 11 * (0.32 / L)) * Math.min(1, t / 0.003); } return [[{ at: 0, sound: o, wet: 0.08 }], L + 0.12]; },
    click() { const n = samples(0.05), o = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / RATE; o[i] = (sin(1750 * k * t) * 0.7 + (r() * 2 - 1) * 0.5) * Math.exp(-t * 210); } return [[{ at: 0, sound: o }], 0.08]; },
    tick() { const n = samples(0.04), o = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / RATE; o[i] = sin(2600 * k * t) * Math.exp(-t * 330); } return [[{ at: 0, sound: o }], 0.07]; },
    chime() { return [[[0, 76, 1], [0.09, 83, 0.8]].map(([at, m, v]) => ({ at, sound: bell(hz(m) * k, 1, v), wet: 0.3, pan: at ? 0.25 : -0.2 })), long(1.8)]; },
    done() { return [[[0, 72], [0.09, 76], [0.18, 79], [0.3, 84]].map(([at, m], i) => ({ at, sound: keys(hz(m) * k, i === 3 ? 1.1 : 0.25, 0.9), wet: 0.28, pan: (i - 1.5) * 0.18 })), long(1.8)]; },
    rise() { const L = long(2); const n = samples(L), tone = new Float32Array(n); let p = 0; for (let i = 0; i < n; i++) { const x = i / n; p += (110 * 2 ** (x * 2.5) * k) / RATE; for (let h = 1; h < 6; h++) tone[i] += sin(p * h) / h ** 1.4; tone[i] *= x ** 2.2 * 0.22; } return [[{ at: 0, sound: sweep(L, (x) => 300 + 6500 * x ** 2, 0.7, (x) => x ** 2.4, 0.2), wet: 0.12 }, { at: 0, sound: tone, wet: 0.15 }], L]; },
    hit() { const n = samples(1.1), o = new Float32Array(n), b = noise(n, r, () => 900, 0.9); let p = 0; for (let i = 0; i < n; i++) { const t = i / RATE; p += ((38 + 60 * Math.exp(-t * 16)) * k) / RATE; o[i] = sin(p) * Math.exp(-t * 3.6) + b[i] * 0.35 * Math.exp(-t * 26); } return [[{ at: 0, sound: o, wet: 0.35 }], long(2)]; },
    sparkle() { const L = long(1.6), many = Math.round(L * 9); return [Array.from({ length: many }, (_, i) => ({ at: (i / many) * (L - 0.2) * (0.92 + r() * 0.08), sound: bell(hz(84 + [0, 2, 4, 7, 9, 12][Math.floor(r() * 6)]) * k, 0.2, 0.25 + r() * 0.35), pan: r() * 1.6 - 0.8, wet: 0.4 })), L + 1]; },
    typing() { const L = long(1.5), out = []; for (let t = 0; t < L - 0.05; t += 0.07 + r() * 0.09) { const n = samples(0.045), o = new Float32Array(n), f = (1500 + r() * 900) * k, v = 0.5 + r() * 0.5; for (let i = 0; i < n; i++) { const s = i / RATE; o[i] = (sin(f * s) * 0.35 + (r() * 2 - 1) * 0.65) * Math.exp(-s * 190) * v; } out.push({ at: t, sound: o, pan: r() * 0.4 - 0.2, wet: 0.03 }); } return [out, L]; },
  };
  const [events, seconds] = E[name](), quiet = { tick: 0.4, click: 0.5, typing: 0.4, hat: 0.4, swish: 0.55, whoosh: 0.7 };
  return { events, seconds, o: { peak: quiet[name] || 0.75, fade: name === "rise" ? 0.012 : 0.05, size: name === "hit" ? 1.35 : 1 } };
}

// ---------- notes

export function readNotes(text, { drums = false, what = "notes" } = {}) {
  if (typeof text !== "string") no(`${what} is text, like "C4 E4+G4:2 -"`);
  const out = [];
  let beat = 0;
  for (const word of text.split(/[\s|,]+/).filter(Boolean)) {
    const [head, count = "1", more] = word.split(":"), beats = /^\d+\/\d+$/.test(count) ? count.split("/").reduce((a, b) => a / b) : Number(count);
    if (more != null || !(beats > 0 && beats <= 64)) no(`${what}: "${word.slice(0, 30)}" has no length in beats after its colon, like C4:0.5`);
    if (head !== "-" && !/^r(est)?$/i.test(head)) {
      const strong = head.endsWith("!"), names = (strong ? head.slice(0, -1) : head).split("+");
      const notes = names.map((n) => (drums ? (/^x$/i.test(n) ? 0 : null) : noteOf(n)));
      if (notes.includes(null)) no(`${what}: "${word.slice(0, 30)}" isn't ${drums ? "a beat: use x for a stroke and - for a rest" : "a note: use a name and an octave, like C4, F#3 or C4+E4+G4, and - for a rest"}`);
      for (const n of notes) { if (!drums && (n < 21 || n > 108)) no(`${what}: ${head} is outside a piano's keys, A0 to C8`); out.push({ beat, beats, note: n, strong }); }
    }
    beat += beats;
  }
  return { notes: out, beats: beat };
}
const cached = new Map();
function voice(play, note, held, v, turn) {
  const d = DRUMS.includes(play), key = `${play} ${note} ${held.toFixed(3)} ${v.toFixed(2)} ${turn}`;
  let s = cached.get(key);
  if (!s) { const r = dice(note * 31 + turn * 7 + play.length); s = d ? drum[play](v, r) : PLAY[play](hz(note), held, v, r); if (cached.size > 300) cached.clear(); cached.set(key, s); }
  return s;
}
function events(tracks, bpm, beats) {
  const out = [], beat = 60 / bpm;
  tracks.forEach((t, i) => {
    const [own, wet] = MIX[t.play], long = t.of.beats, times = t.loop === false ? 1 : Math.ceil(beats / long - 1e-6);
    let n = 0;
    for (let k = 0; k < times; k++) for (const x of t.of.notes) {
      const at = k * long + x.beat;
      if (at >= beats - 1e-6) continue;
      const held = Math.min(x.beats, beats - at) * beat * (t.play === "pad" || t.play === "piano" ? 1 : 0.92), v = x.strong ? 1 : t.soft ?? 0.75;
      out.push({ at: at * beat + (t.late || 0) * beat * (Math.round(at * 2) % 2), sound: voice(t.play, x.note, DRUMS.includes(t.play) ? 0 : held, v, n++ % 3), volume: own * (t.volume ?? 1), pan: t.pan ?? 0, wet: t.wet ?? wet });
    }
  });
  return out;
}

// ---------- pieces

// Four chords a mood, the voices that play them, and how full it gets. Each chord: its bass, then what lies over it.
const PIECES = {
  calm: { bpm: 70, chords: [["C2", "E3 G3 B3 D4"], ["A1", "C3 E3 G3 B3"], ["F1", "A2 C3 E3 G3"], ["G1", "B2 D3 G3 A3"]], scale: [60, 62, 64, 67, 69, 72, 74, 76], parts: ["pad", "piano"] },
  warm: { bpm: 82, chords: [["F1", "A2 C3 E3 G3"], ["E1", "G2 B2 D3 G3"], ["D1", "F2 A2 C3 E3"], ["C1", "E2 G2 B2 D3"]], up: 12, scale: [60, 62, 64, 65, 67, 69, 72], parts: ["keys", "bass", "shaker", "kick", "rim"] },
  bright: { bpm: 112, chords: [["C2", "E3 G3 C4"], ["G1", "D3 G3 B3"], ["A1", "E3 A3 C4"], ["F1", "C3 F3 A3"]], scale: [67, 69, 72, 74, 76, 79], parts: ["pluck", "bass", "pad", "kick", "clap", "hat"] },
  steady: { bpm: 100, chords: [["A1", "C3 E3 A3"], ["F1", "C3 F3 A3"], ["C2", "E3 G3 C4"], ["G1", "D3 G3 B3"]], scale: [69, 72, 74, 76, 79], parts: ["bass8", "pluck16", "pad", "kick", "hat"] },
  playful: { bpm: 120, chords: [["C2", "E3 G3 C4"], ["F1", "F3 A3 C4"], ["D2", "F3 A3 D4"], ["G1", "D3 G3 B3"]], scale: [72, 74, 76, 79, 81, 84], parts: ["pizz", "bell", "bass", "clap", "shaker"], late: 0.12 },
  tense: { bpm: 90, chords: [["D1", "D3 F3 A3"], ["A#0", "D3 F3 A#3"], ["G1", "D3 G3 A#3"], ["A1", "C#3 E3 A3"]], up: 0, scale: [62, 65, 69, 70, 74], parts: ["pad", "bass8", "tick", "low"] },
};
function piece({ mood, length, seed = 1 }) {
  const P = PIECES[mood], r = dice(seed * 101 + mood.length), whole = Math.max(1, Math.round((length * P.bpm) / 240)), bpm = Math.min(P.bpm * 1.3, Math.max(P.bpm * 0.72, (whole * 240) / length)), beats = Math.max(2, Math.ceil((length * bpm) / 60 - 0.01)), last = Math.max(0, whole - 1), up = P.up || 0;
  const chord = (bar) => P.chords[bar === last && whole > 2 ? 0 : bar % 4], tones = (bar) => chord(bar)[1].split(" ").map((n) => noteOf(n) + up), low = (bar) => noteOf(chord(bar)[0]) + (noteOf(chord(bar)[0]) < 28 ? 12 : 0);
  const T = {}, add = (play, beat, held, note, strong = false) => (T[play] ||= []).push({ beat, beats: held, note, strong });
  const end = (bar) => bar === last && whole > 1, start = (bar) => bar < (whole > 5 ? 2 : whole > 2 ? 1 : 0), has = (p) => P.parts.includes(p);
  // A tune of its own for each seed: a walk up and down the scale, two bars long. On the first and third beat it takes
  // the note of the chord that is nearest.
  const tune = Array.from({ length: 2 }, () => { const out = [], most = P.scale.length - 1; let at = 0, i = Math.floor(r() * (most + 1)); while (at < 4) { const d = [1, 1, 0.5, 1.5, 2][Math.floor(r() * 5)]; if (r() > 0.25) out.push([at, Math.min(d, 4 - at), i]); i += [-2, -1, 1, 2][Math.floor(r() * 4)]; if (i < 0) i = -i; if (i > most) i = 2 * most - i; at += d; } return out; });
  const fits = (at, n, c) => { if (at % 2) return n; let best = n, far = 99; for (const x of c) for (let o = -24; o <= 48; o += 12) if (Math.abs(x + o - n) < far) { far = Math.abs(x + o - n); best = x + o; } return best; };
  for (let bar = 0; bar < whole; bar++) {
    const b = bar * 4, c = tones(bar);
    if (has("pad")) c.forEach((n) => add("pad", b, 4, n));
    if (has("piano")) { const order = [0, 2, 1, 3, 2, 1]; if (end(bar)) c.forEach((n, i) => add("piano", b + i * 0.25, 4 - i * 0.25, n + 12)); else for (let k = 0; k < (start(bar) ? 4 : 6); k++) add("piano", b + k * (start(bar) ? 1 : 0.5) + (k > 3 && !start(bar) ? 0.5 : 0), 1.5, c[order[k] % c.length] + 12, k === 0); if (!start(bar) && !end(bar)) for (const [at, d, i] of tune[bar % 2]) if (at % 1 === 0) add("piano", b + at, d + 0.5, fits(at, P.scale[i] + 12, c)); }
    if (has("keys")) { c.forEach((n) => add("keys", b, end(bar) ? 4 : 1.75, n)); if (!end(bar)) c.forEach((n) => add("keys", b + 2.5, 1.25, n)); if (!start(bar) && !end(bar)) for (const [at, d, i] of tune[bar % 2]) add("bell", b + at, d, fits(at, P.scale[i] + 12, c)); }
    if (has("pluck")) for (let k = 0; k < (end(bar) ? 1 : 8); k++) add("pluck", b + k * 0.5, end(bar) ? 4 : 0.5, c[[0, 1, 2, 1, 0, 2, 1, 2][k] % c.length] + 12, k % 4 === 0);
    if (has("pluck") && !start(bar) && !end(bar)) for (const [at, d, i] of tune[bar % 2]) add("bell", b + at, d, fits(at, P.scale[i], c));
    if (has("pluck16")) for (let k = 0; k < (end(bar) ? 1 : 16); k++) if (!start(bar) || k % 2 === 0) add("pluck", b + k * 0.25, end(bar) ? 4 : 0.25, c[[0, 2, 1, 2, 0, 1, 2, 1][k % 8] % c.length] + 12, k % 4 === 0);
    if (has("pizz")) for (const [k, i] of [[0, 0], [0.5, 1], [1.5, 2], [2, 0], [2.5, 1], [3.5, 2]]) if (!end(bar) || k === 0) add("pluck", b + k, 0.4, c[i % c.length] + 12, k === 0);
    if (has("bell") && !start(bar)) for (const [at, d, i] of end(bar) ? [[0, 2, 0]] : tune[bar % 2]) add("bell", b + at, d, fits(at, P.scale[i], c));
    if (has("bass")) for (const [k, d] of end(bar) ? [[0, 4]] : [[0, 1.4], [1.5, 0.45], [2, 1.4], [3.5, 0.45]]) if (!start(bar) || k === 0) add("bass", b + k, start(bar) ? 3.8 : d, low(bar) + (k === 3.5 ? 7 : 0), k === 0);
    if (has("bass8")) for (let k = 0; k < (end(bar) ? 1 : 8); k++) add("bass", b + k * 0.5, end(bar) ? 4 : 0.42, low(bar), k % 4 === 0);
    if (start(bar) || end(bar)) { if (end(bar) && has("kick")) add("kick", b, 1, 0, true); continue; }
    if (has("kick")) for (const k of mood === "warm" ? [0, 2.5] : mood === "bright" ? [0, 1, 2, 3] : [0, 2]) add("kick", b + k, 1, 0, k === 0);
    if (has("clap")) for (const k of [1, 3]) add("clap", b + k, 1, 0);
    if (has("rim")) for (const k of [1, 3]) add("snare", b + k, 1, 0);
    if (has("hat")) for (let k = 0; k < 8; k++) add("hat", b + k * 0.5, 0.5, 0, k % 2 === 1);
    if (has("shaker")) for (let k = 0; k < 8; k++) add("shaker", b + k * 0.5, 0.5, 0, k % 2 === 1);
    if (has("tick")) for (let k = 0; k < 4; k++) add("hat", b + k, 0.5, 0);
    if (has("low")) add("kick", b, 2, 0, true);
  }
  const loud = { calm: { pad: 0.9, piano: 0.9 }, warm: { keys: 0.9, bell: 0.4, bass: 0.8, kick: 0.6, snare: 0.35, shaker: 0.6 }, bright: { pluck: 0.9, bell: 0.55, pad: 0.55, bass: 0.7, kick: 0.6, clap: 0.6, hat: 0.6 }, steady: { pluck: 0.75, pad: 0.8, bass: 0.7, kick: 0.6, hat: 0.55 }, playful: { pluck: 1, bell: 0.6, bass: 0.7, clap: 0.45, shaker: 0.6 }, tense: { pad: 1, bass: 0.6, hat: 0.5, kick: 0.7 } }[mood];
  const pan = { pluck: -0.28, bell: 0.3, hat: 0.22, shaker: -0.25, piano: 0.08 };
  return { bpm, beats, tracks: Object.entries(T).map(([play, notes]) => ({ play, of: { notes, beats: whole * 4 }, loop: false, volume: loud[play] ?? 0.7, pan: pan[play] ?? 0, late: P.late || 0, soft: 0.68 })) };
}

// ---------- from a recipe to a file

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
// Checked, with nothing in it that isn't used.
export function checkRecipe(r, { length = null } = {}) {
  if (!r || typeof r !== "object" || Array.isArray(r)) no(`a sound is made from {effect: "whoosh"}, {mood: "calm"} or {bpm: 100, tracks: [{play: "keys", notes: "C4 E4 G4"}]}`);
  const L = r.length ?? null;
  if (L != null && !(isNum(L) && L > 0 && L <= LONGEST)) no(`length is seconds, up to ${LONGEST}`);
  for (const k of ["pitch", "seed"]) if (r[k] != null && !isNum(r[k])) no(`${k} is a number`);
  if (r.effect != null) { if (!EFFECTS[r.effect]) no(`there is no effect ${JSON.stringify(String(r.effect).slice(0, 30))}: ${list(EFFECTS)}`); return { effect: r.effect, ...(L ? { length: L } : {}), ...(r.pitch ? { pitch: Math.max(-24, Math.min(24, r.pitch)) } : {}) }; }
  if (r.mood != null) { if (!MOODS[r.mood]) no(`there is no mood ${JSON.stringify(String(r.mood).slice(0, 30))}: ${list(MOODS)}`); return { mood: r.mood, length: Math.round(Math.max(1, L ?? length ?? 20) * 1000) / 1000, ...(r.seed != null ? { seed: Math.floor(r.seed) } : {}) }; }
  if (!Array.isArray(r.tracks) || !r.tracks.length) no("tracks is a list: [{play: \"keys\", notes: \"C4 E4 G4\"}]; or give an effect or a mood");
  if (r.tracks.length > 16) no("tracks holds at most 16");
  const bpm = r.bpm ?? 100;
  if (!(isNum(bpm) && bpm >= 30 && bpm <= 300)) no("bpm is a number from 30 to 300");
  const tracks = r.tracks.map((t, i) => {
    const what = `track ${i + 1}`;
    if (!t || !INSTRUMENTS[t.play]) no(`${what}: play is one of ${list(INSTRUMENTS)}`);
    if (!readNotes(t.notes, { drums: DRUMS.includes(t.play), what: `${what}, notes` }).notes.length) no(`${what} has no notes`);
    for (const [k, a, b] of [["volume", 0, 3], ["pan", -1, 1]]) if (t[k] != null && !(isNum(t[k]) && t[k] >= a && t[k] <= b)) no(`${what}: ${k} is a number from ${a} to ${b}`);
    return { play: t.play, notes: t.notes.trim().replace(/\s+/g, " "), ...(t.volume != null ? { volume: t.volume } : {}), ...(t.pan ? { pan: t.pan } : {}), ...(t.loop === false ? { loop: false } : {}) };
  });
  return { bpm, tracks, ...(L ? { length: L } : {}), ...(r.round ? { round: true } : {}) };
}
export function makeSound(recipe, o = {}) {
  const r = checkRecipe(recipe, o);
  let channels, name;
  if (r.effect) { const e = effect(r); channels = laid(e.events, e.seconds, e.o); name = EFFECTS[r.effect]; }
  else if (r.mood) { const p = piece({ ...r, length: Math.min(MOST, r.length) }); channels = laid(events(p.tracks, p.bpm, p.beats), Math.min(MOST, r.length), { fade: Math.min(1.2, r.length * 0.15) }); name = `Music, ${MOODS[r.mood].toLowerCase()}`; }
  else {
    const tracks = r.tracks.map((t) => ({ ...t, of: readNotes(t.notes, { drums: DRUMS.includes(t.play) }) })), beats = r.length ? (r.length * r.bpm) / 60 : Math.max(...tracks.map((t) => t.of.beats)), seconds = (beats * 60) / r.bpm;
    if (seconds > MOST) no(`it is ${Math.round(seconds)} s long; at most ${MOST} s are made: write fewer beats and let the sound loop`);
    channels = laid(events(tracks, r.bpm, beats), seconds + (r.length || r.round ? 0 : 1), r.round ? { ring: true } : { fade: r.length ? 0.4 : 0.6 }); name = "Music";
  }
  return { wav: wavOf(channels, r), seconds: channels[0].length / RATE, recipe: r, name };
}

const KEEP = "orSc";      // its recipe, as JSON: a program that doesn't know a part of a WAV skips it
export function wavOf([L, R], recipe = null) {
  const note = recipe ? new TextEncoder().encode(JSON.stringify(recipe)) : new Uint8Array(0), extra = note.length ? 8 + note.length + (note.length & 1) : 0, size = L.length * 4, out = new Uint8Array(44 + extra + size), d = new DataView(out.buffer), word = (at, s) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
  word(0, "RIFF"); d.setUint32(4, out.length - 8, true); word(8, "WAVE");
  word(12, "fmt "); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 2, true); d.setUint32(24, RATE, true); d.setUint32(28, RATE * 4, true); d.setUint16(32, 4, true); d.setUint16(34, 16, true);
  let at = 36;
  if (extra) { word(at, KEEP); d.setUint32(at + 4, note.length, true); out.set(note, at + 8); at += extra; }
  word(at, "data"); d.setUint32(at + 4, size, true); at += 8;
  for (let i = 0; i < L.length; i++) { d.setInt16(at, Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), true); d.setInt16(at + 2, Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), true); at += 4; }
  return out;
}
export function recipeOf(wav) {
  const b = wav instanceof Uint8Array ? wav : new Uint8Array(wav), d = new DataView(b.buffer, b.byteOffset, b.byteLength), word = (at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
  if (b.length < 44 || word(0) !== "RIFF" || word(8) !== "WAVE") return null;
  for (let at = 12; at + 8 <= b.length;) { const n = d.getUint32(at + 4, true), t = word(at); if (t === KEEP) { try { return checkRecipe(JSON.parse(new TextDecoder().decode(b.subarray(at + 8, at + 8 + n)))); } catch { return null; } } if (t === "data") return null; at += 8 + n + (n & 1); }
  return null;
}

// As a worker: {n, recipe} -> {n, made}.
if (typeof WorkerGlobalScope !== "undefined" && globalThis instanceof WorkerGlobalScope) {
  addEventListener("message", (e) => { const { n, recipe } = e.data; try { const made = makeSound(recipe); postMessage({ n, made }, [made.wav.buffer]); } catch (err) { postMessage({ n, error: String(err?.message || err) }); } });
}
