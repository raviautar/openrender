// OpenRender motion: the sound of an animation: the person's own files and the sound of its videos, each at its time and
// as loud as the file says. Web Audio alone. The page and the file that plays by itself use it; an export mixes the same
// thing down at once.
//
//   const sound = createSound({bytes})        bytes(src) -> a promise of an ArrayBuffer, or null
//   await sound.load(m) -> {src: what is wrong}   sound.play(m, t)   sound.stop()   sound.now() -> where it is, or null
//   await sound.mix(m, {from, to, rate}) -> an AudioBuffer, or null when nothing sounds
//   sound.peaks(src, n)                        how loud a file is, in n steps from 0 to 1
//   sound.samples(src) -> {data, rate} or null  the file itself, its channels in one

import { layoutOf, soundsOf, loudness } from "./motion-time.js";

// Several sounds together can be louder than a file can hold. Those moments are made quieter, softly and a little ahead,
// instead of cut off; everything else stays as loud as the page plays it.
export function holdDown(channels, rate, most = 0.98) {
  const n = channels[0]?.length || 0, step = 64, count = Math.ceil(n / step), gain = new Float32Array(count + 1).fill(1);
  let over = false;
  for (let i = 0; i < count; i++) { let top = 0; for (const d of channels) for (let j = i * step, z = Math.min(n, j + step); j < z; j++) top = Math.max(top, Math.abs(d[j])); if (top > most) { over = true; const g = most / top; gain[i] = Math.min(gain[i], g); gain[i + 1] = g; } }
  if (!over) return false;
  const down = step / (rate * 0.005), up = step / (rate * 0.15);      // 5 ms ahead of it, back over 150 ms
  for (let i = count - 1; i >= 0; i--) gain[i] = Math.min(gain[i], gain[i + 1] + down);
  for (let i = 1; i <= count; i++) gain[i] = Math.min(gain[i], gain[i - 1] + up);
  for (const d of channels) for (let j = 0; j < n; j++) { const i = (j / step) | 0, f = j / step - i; d[j] *= gain[i] + (gain[i + 1] - gain[i]) * f; }
  return true;
}

export function createSound({ bytes, Context = globalThis.AudioContext || globalThis.webkitAudioContext, Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext } = {}) {
  let ctx = null, playing = null;
  const files = new Map(), bad = {};
  async function open(src) {
    if (!files.has(src)) files.set(src, (async () => {
      const b = await bytes(src);
      if (!b) { bad[src] = "the file isn't there"; return null; }
      // Decoding needs no permission to sound, so it has a context of its own.
      try { const d = new Offline(2, 2, 48000), a = await d.decodeAudioData(b.slice(0)); delete bad[src]; return a; } catch { bad[src] = "this browser can't read its sound"; return null; }
    })());
    return files.get(src);
  }
  const ready = new Map();
  async function load(m) {
    const all = soundsOf(m);
    await Promise.all([...new Set(all.map((s) => s.src))].map(async (src) => ready.set(src, await open(src))));
    // A video without sound is no fault.
    for (const s of all) if (s.video && !all.some((x) => x.src === s.src && !x.video)) delete bad[s.src];
    return { ...bad };
  }
  const lasts = () => Object.fromEntries([...ready].filter(([, b]) => b).map(([s, b]) => [s, b.duration]));
  // Every sound from t on, into a context: at: when t is there.
  function schedule(c, out, m, t, at, until) {
    const L = layoutOf(m), all = soundsOf(m, L), len = lasts(), nodes = [];
    for (const s of all) {
      const buf = ready.get(s.src), end = Math.min(s.at + s.length, until);
      // (one that starts after the stretch, as when a single scene is exported, isn't in it)
      if (!buf || end <= Math.max(t, s.at)) continue;
      const from = Math.max(t, s.at), into = from - s.at + s.start, dur = end - from;
      if (!s.loop && into >= buf.duration) continue;
      const n = c.createBufferSource(), g = c.createGain(), steps = Math.max(2, Math.ceil(dur * 40)), curve = new Float32Array(steps);
      for (let i = 0; i < steps; i++) curve[i] = loudness(s, Math.max(from, from + (dur * i) / (steps - 1) - 1e-4), all, len);
      n.buffer = buf;
      n.loop = s.loop;
      g.gain.setValueCurveAtTime(curve, at + from - t, dur);
      n.connect(g); g.connect(out);
      n.start(at + from - t, s.loop ? into % buf.duration : into);
      n.stop(at + from - t + dur);
      nodes.push(n);
    }
    return nodes;
  }
  // A browser lets sound start only from a press: called first thing in it, before anything is waited for.
  function unlock() { try { ctx ||= new Context(); if (ctx.state !== "running") ctx.resume().catch(() => {}); } catch {} }
  let turn = 0;
  function stop() { turn++; for (const n of playing?.nodes || []) { try { n.stop(); } catch {} try { n.disconnect(); } catch {} } playing = null; }
  async function play(m, t) {
    stop();
    if (!soundsOf(m).length) return false;
    const me = turn;
    unlock();
    for (let i = 0; i < 10 && ctx.state !== "running"; i++) await new Promise((r) => setTimeout(r, 50));
    // Stopped while it waited, or no sound is allowed: the picture goes on by itself.
    if (me !== turn || ctx.state !== "running") return false;
    const at = ctx.currentTime + 0.06;
    playing = { at, t, nodes: schedule(ctx, ctx.destination, m, t, at, layoutOf(m).total) };
    return true;
  }
  // null when nothing sounds, also when the phone took the sound away (a call).
  const now = () => { if (playing && ctx.state !== "running") stop(); return place(); };
  const place = () => (playing ? playing.t + Math.max(0, ctx.currentTime - playing.at) : null);
  async function mix(m, { from = 0, to = layoutOf(m).total, rate = 48000 } = {}) {
    await load(m);
    if (!soundsOf(m).some((s) => ready.get(s.src))) return null;
    const c = new Offline(2, Math.max(1, Math.round((to - from) * rate)), rate);
    schedule(c, c.destination, m, from, 0, to);
    const b = await c.startRendering();
    holdDown(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)), rate);
    return b;
  }
  const peaks = (src, n) => { const b = ready.get(src); if (!b) return null; const d = b.getChannelData(0), step = Math.max(1, Math.floor(d.length / n)), out = []; for (let i = 0; i < n; i++) { let top = 0; for (let j = i * step; j < Math.min(d.length, (i + 1) * step); j += Math.max(1, Math.floor(step / 50))) top = Math.max(top, Math.abs(d[j])); out.push(top); } return out; };
  function samples(src) {
    const b = ready.get(src);
    if (!b) return null;
    const data = Float32Array.from(b.getChannelData(0));
    for (let c = 1; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < data.length; i++) data[i] += d[i]; }
    return { data, rate: b.sampleRate };
  }
  return { unlock, load, play, stop, now, mix, peaks, samples, forget: (src) => { files.delete(src); ready.delete(src); }, lasts: (src) => ready.get(src)?.duration ?? null, close: () => { stop(); ctx?.close?.(); ctx = null; } };
}
