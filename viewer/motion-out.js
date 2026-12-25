// OpenRender motion: an animation out of the page: MP4 (H.264, with its sound), MOV with a clear background and GIF, made
// in this browser frame by frame, its frames as PNGs in a .zip, with a clear background too, and a frame as PNG. Nothing is
// sent anywhere. Every frame is drawn at its own time, so a slow computer makes the same file, later.
//
//   openExport({kind: "mp4" | "mov" | "gif" | "frames", m, name, scene, picture, sound, show}) -> its window
//     show(m): what the pictures are drawn from now on
//     scene: the one shown, {id, name, start, length}; picture(t, {w, h}) -> a promise of an ImageBitmap
//   makeMp4({m, from, to, w, h, picture, sound, onProgress, signal}) -> {blob, notes}
//   makeMov({the same}) -> {blob, notes}: the pictures come from an animation shown with clear: true (motion-draw.js)
//   makeGif({m, from, to, w, h, fps, picture, onProgress, signal}) -> {blob, notes}
//   makeFrames({m, from, to, w, h, name, picture, sound, onProgress, signal}) -> {blob, notes}    name_0001.png and on, sound.wav

import { esc, icon, toast } from "./ui.js";
import { createMp4 } from "./motion-mp4.js";
import { createGif } from "./motion-gif.js";
import { createMov } from "./motion-mov.js";
import { createZip, wavOf } from "./zip-out.js";
import { soundsOf, layoutOf } from "./motion-time.js";
import { clock, gifWidths, clearOf } from "./motion-edit.js";
import { sizeText } from "./details.js";

const stopped = (signal) => { if (signal?.aborted) throw Object.assign(new Error("stopped"), { name: "AbortError" }); };
const pause = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const even = (v) => Math.max(2, Math.round(v / 2) * 2);

// The H.264 this browser can make at that size, or null.
async function videoConfig(w, h, fps) {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return null;
  const bitrate = Math.round(Math.min(40e6, Math.max(2.5e6, w * h * fps * 0.14)));
  for (const level of ["2a", "33", "34", "28"]) for (const profile of ["6400", "4d00", "42e0"]) {
    const c = { codec: `avc1.${profile}${level}`, width: w, height: h, bitrate, framerate: fps, latencyMode: "quality", avc: { format: "avc" } };
    try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch {}
  }
  return null;
}
async function audioConfig(rate, channels) {
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") return null;
  for (const [kind, codec, bitrate] of [["aac", "mp4a.40.2", 192000], ["opus", "opus", 160000]]) {
    const config = { codec, sampleRate: rate, numberOfChannels: channels, bitrate };
    try { if ((await AudioEncoder.isConfigSupported(config)).supported) return { kind, config }; } catch {}
  }
  return null;
}
// How many samples of nothing this browser's AAC encoder puts in front: a click goes in, and where it comes out tells.
async function primingOf(config) {
  if (typeof AudioDecoder === "undefined") return 0;
  try {
    const AT = 9600, n = 24000, data = new Float32Array(n * 2), chunks = [], out = [];
    for (let i = 0; i < 8; i++) data[AT + i] = data[n + AT + i] = 0.9;
    let about = null;
    const ae = new AudioEncoder({ output(c, meta) { chunks.push(c); about ||= meta?.decoderConfig; }, error() {} });
    ae.configure(config);
    ae.encode(new AudioData({ format: "f32-planar", sampleRate: config.sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: 0, data }));
    await ae.flush(); ae.close();
    const ad = new AudioDecoder({ output(d) { const a = new Float32Array(d.numberOfFrames); d.copyTo(a, { planeIndex: 0, format: "f32-planar" }); out.push(a); d.close(); }, error() {} });
    ad.configure(about);
    for (const c of chunks) ad.decode(c);
    await ad.flush(); ad.close();
    let best = 0, where = AT, i = 0;
    for (const a of out) for (const v of a) { if (Math.abs(v) > best) { best = Math.abs(v); where = i; } i++; }
    const p = where - AT - 4;
    return best > 0.1 && p > 64 && p < 5000 ? p : 0;
  } catch { return 0; }
}
// null when it can, else why not, in words.
export async function whyNotMp4(w, h, fps) {
  return (await videoConfig(w, h, fps)) ? null : "This browser can't make an MP4. Use Chrome, Edge or Safari on a computer, or take a GIF or the web page.";
}

export async function makeMp4({ m, from, to, w, h, picture, sound, onProgress = () => {}, signal }) {
  const fps = m.fps, config = await videoConfig(w, h, fps), notes = [];
  if (!config) throw new Error(await whyNotMp4(w, h, fps));
  const pics = [], heard = [];
  let described = null, broken = null;
  const enc = new VideoEncoder({
    output(chunk, meta) { const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); pics.push({ data, key: chunk.type === "key", ts: chunk.timestamp, duration: chunk.duration ?? 1e6 / fps }); if (meta?.decoderConfig?.description) described ||= meta.decoderConfig; },
    error(e) { broken = e; },
  });
  enc.configure(config);
  const first = Math.round(from * fps), n = Math.max(1, Math.round((to - from) * fps));
  try {
    for (let i = 0; i < n; i++) {
      stopped(signal);
      if (broken) throw broken;
      const bmp = await picture((first + i) / fps, { w, h }), f = new VideoFrame(bmp, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      enc.encode(f, { keyFrame: i % Math.round(fps * 2) === 0 });
      f.close();
      bmp.close();
      onProgress((i + 1) / n * 0.94, `Frame ${i + 1} of ${n}`);
      while (enc.encodeQueueSize > 6 && !broken) { stopped(signal); await pause(4); }
    }
    await enc.flush();
    if (broken) throw broken;
  } finally { if (enc.state !== "closed") enc.close(); }
  if (!described) throw new Error("This browser's video encoder gave nothing usable");

  let audio = null;
  if (sound && soundsOf(m).length) {
    onProgress(0.95, "Its sound");
    const mix = await sound.mix(m, { from, to, rate: 48000 }), a = mix && await audioConfig(48000, 2);
    if (!mix) notes.push("None of its sounds could be read, so it is silent");
    else if (!a) notes.push("This browser can't encode sound, so it is silent");
    else { let ae = null; try {
      let about = null, bad = null;
      ae = new AudioEncoder({ output(c, meta) { const data = new Uint8Array(c.byteLength); c.copyTo(data); heard.push({ data, ts: c.timestamp, duration: c.duration ?? 0 }); if (meta?.decoderConfig?.description) about ||= bytes(meta.decoderConfig.description); }, error(e) { bad = e; } });
      ae.configure(a.config);
      const L = mix.getChannelData(0), R = mix.numberOfChannels > 1 ? mix.getChannelData(1) : L, step = 4800;
      for (let i = 0; i < L.length; i += step) {
        stopped(signal);
        const k = Math.min(step, L.length - i), both = new Float32Array(k * 2);
        both.set(L.subarray(i, i + k)); both.set(R.subarray(i, i + k), k);
        const d = new AudioData({ format: "f32-planar", sampleRate: 48000, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round((i * 1e6) / 48000), data: both });
        ae.encode(d);
        d.close();
        while (ae.encodeQueueSize > 40 && !bad) await pause(2);
        if (bad) throw bad;
      }
      await ae.flush();
      ae.close();
      if (bad || (a.kind === "aac" && !about)) notes.push("Its sound couldn't be encoded, so it is silent"); else { audio = { codec: a.kind, rate: 48000, channels: 2, length: L.length, description: about, ...(a.kind === "aac" ? { priming: await primingOf(a.config) } : {}) }; if (a.kind === "opus") notes.push("Its sound is Opus: some players, QuickTime among them, play it without sound"); }
    } catch (e) { stopped(signal); console.error(e); notes.push("Its sound couldn't be encoded, so it is silent"); } finally { if (ae && ae.state !== "closed") ae.close(); } }
  }
  stopped(signal);
  const cs = described.colorSpace, out = createMp4({ video: { codec: "avc", w, h, fps, description: bytes(described.description), ...(cs?.primaries ? { colour: cs } : {}) }, ...(audio ? { audio } : {}) });
  for (const p of pics) out.video(p);
  if (audio) for (const p of heard) out.audio(p);
  onProgress(1, "Done");
  return { blob: new Blob(out.finish(), { type: "video/mp4" }), notes };
}
const bytes = (d) => (ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d).slice());

// The pictures are made several at a time, each in a thread of its own, and put in the file in their order.
export async function makeMov({ m, from, to, w, h, picture, sound, onProgress = () => {}, signal }) {
  const fps = m.fps, first = Math.round(from * fps), n = Math.max(1, Math.round((to - from) * fps)), notes = [];
  let pcm = null;
  if (sound && soundsOf(m).length) {
    onProgress(0, "Its sound");
    const mix = await sound.mix(m, { from, to, rate: 48000 });
    if (!mix) notes.push("None of its sounds could be read, so it is silent");
    else {
      const L = mix.getChannelData(0), R = mix.numberOfChannels > 1 ? mix.getChannelData(1) : L, data = new Int16Array(L.length * 2), whole = (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767);
      for (let i = 0; i < L.length; i++) { data[i * 2] = whole(L[i]); data[i * 2 + 1] = whole(R[i]); }
      pcm = { rate: 48000, channels: 2, data };
    }
  }
  const file = createMov({ w, h, fps, sound: pcm, hold: (parts) => Object.assign(new Blob(parts), { length: parts.reduce((s, p) => s + p.length, 0) }) });
  const threads = typeof OffscreenCanvas === "undefined" ? [] : Array.from({ length: Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 2)) }, () => new Worker(new URL("./motion-prores.js", import.meta.url), { type: "module" }));
  const waits = new Map(), done = new Map();
  let next = 0, broken = null, wake = () => {};
  const took = (i, data) => { waits.delete(i); done.set(i, data); while (done.has(next)) { file.frame(done.get(next)); done.delete(next++); } onProgress(0.02 + (next / n) * 0.97, `Frame ${next} of ${n}`); wake(); };
  for (const t of threads) {
    t.onmessage = (e) => { if (e.data.error) broken = new Error(e.data.error); else took(e.data.n, e.data.data); wake(); };
    t.onerror = (e) => { e.preventDefault?.(); broken = new Error(e.message || "a thread of this browser stopped"); wake(); };
  }
  try {
    const own = threads.length ? null : (await import("./motion-prores.js")).encodeFrame, c = own && document.createElement("canvas");
    for (let i = 0; i < n; i++) {
      stopped(signal);
      if (broken) throw broken;
      const bitmap = await picture((first + i) / fps, { w, h });
      if (own) {
        c.width = w; c.height = h;
        const g = c.getContext("2d", { willReadFrequently: true });
        g.drawImage(bitmap, 0, 0, w, h); bitmap.close();
        took(i, own(g.getImageData(0, 0, w, h).data, w, h));
        await pause();
        continue;
      }
      waits.set(i, true);
      threads[i % threads.length].postMessage({ n: i, w, h, bitmap }, [bitmap]);
      while (waits.size >= threads.length * 2 && !broken) { stopped(signal); await Promise.race([new Promise((r) => { wake = r; }), pause(200)]); }
    }
    while (waits.size && !broken) { stopped(signal); await Promise.race([new Promise((r) => { wake = r; }), pause(200)]); }
    if (broken) throw broken;
  } finally { for (const t of threads) t.terminate(); }
  onProgress(1, "Done");
  return { blob: new Blob(file.finish(), { type: "video/quicktime" }), notes };
}

export async function makeGif({ m, from, to, w, h, fps, picture, onProgress = () => {}, signal }) {
  const gif = createGif({ w, h }), n = Math.max(1, Math.round((to - from) * fps)), c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  for (let i = 0; i < n; i++) {
    stopped(signal);
    const bmp = await picture(from + i / fps, { w, h });
    g.clearRect(0, 0, w, h);
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    gif.frame(g.getImageData(0, 0, w, h).data, 1000 / fps);
    onProgress((i + 1) / n, `Frame ${i + 1} of ${n}`);
    await pause();
  }
  return { blob: new Blob(gif.finish(), { type: "image/gif" }), notes: soundsOf(m).length ? ["A GIF has no sound"] : [] };
}
export async function makeFrames({ m, from, to, w, h, name = "frame", picture, sound, onProgress = () => {}, signal }) {
  const fps = m.fps, first = Math.round(from * fps), n = Math.max(1, Math.round((to - from) * fps)), zip = createZip(), notes = [], c = document.createElement("canvas"), digits = Math.max(4, String(n).length);
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  for (let i = 0; i < n; i++) {
    stopped(signal);
    const bmp = await picture((first + i) / fps, { w, h });
    g.clearRect(0, 0, w, h);
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const png = await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("a frame came out empty"))), "image/png"));
    zip.add(`${name}_${String(i + 1).padStart(digits, "0")}.png`, new Uint8Array(await png.arrayBuffer()));
    onProgress(((i + 1) / n) * 0.97, `Frame ${i + 1} of ${n}`);
  }
  if (sound && soundsOf(m).length) {
    onProgress(0.98, "Its sound");
    const mix = await sound.mix(m, { from, to, rate: 48000 });
    if (mix) zip.add("sound.wav", wavOf(mix)); else notes.push("None of its sounds could be read, so there is no sound.wav");
  }
  stopped(signal);
  return { blob: new Blob(zip.finish(), { type: "application/zip" }), notes: [`${n} frames at ${fps} a second`, ...notes] };
}
export async function makePng({ m, t, picture, w = m.size[0] }) {
  const h = Math.round((w * m.size[1]) / m.size[0]), bmp = await picture(t, { w, h }), c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d").drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("no picture came out"))), "image/png"));
}

export const safeName = (v) => String(v || "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/^[.\s]+/, "").trim().slice(0, 80) || "animation";
export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// The window: what goes out and how big, then how far it is, with a way to stop.
export function openExport({ kind, m, name, scene, picture, sound, show = () => {} }) {
  document.querySelector(".mo-export")?.close();
  const L = layoutOf(m), [W, H] = m.size, gif = kind === "gif", mov = kind === "mov", frames = kind === "frames", head = frames ? "Export the frames" : `Export as ${kind.toUpperCase()}`, d = document.createElement("dialog");
  const sizes = gif ? gifWidths(W).map((x) => [x, `${x} × ${even((x * H) / W)}`]) : [[W, `${W} × ${H}`], ...(Math.max(W, H) > 1000 ? [[even(W / 2), `${even(W / 2)} × ${even(H / 2)}`]] : [])];
  d.className = "oa-dialog mo-export";
  d.setAttribute("aria-label", head);
  d.innerHTML = `<form method="dialog"><h2>${head}</h2>
    <div class="mx-set"><label>What<select name="what"><option value="all">All of it, ${clock(L.total)}</option>${scene && L.scenes.length > 1 ? `<option value="scene">${esc(scene.name)}, ${clock(scene.length)}</option>` : ""}</select></label>
    <label>Size<select name="size">${sizes.map(([v, l]) => `<option value="${v}"${gif && v === 480 ? " selected" : ""}>${l}</option>`).join("")}</select></label>
    ${gif ? '<label>Frames a second<select name="fps"><option value="10">10</option><option value="12.5" selected>12.5</option><option value="20">20</option><option value="25">25</option></select></label>' : ""}${frames ? '<label>Background<select name="ground"><option value="clear">Clear</option><option value="own">As it is</option></select></label>' : ""}</div>
    <p class="mx-say" role="status"></p><progress max="1" value="0" hidden></progress>
    <div class="actions"><button type="button" class="btn" data-x>Cancel</button><button type="submit" class="btn primary" data-go>${icon("download", 14)}Make it</button></div></form>`;
  document.body.append(d);
  const say = d.querySelector(".mx-say"), bar = d.querySelector("progress"), go = d.querySelector("[data-go]"), form = d.querySelector("form");
  let ctl = null;
  const hint = () => { const long = form.what.value === "scene" ? scene.length : L.total; say.textContent = mov ? "The background is left out, the rest stays as it is: to lay over a film in Final Cut, Premiere, DaVinci Resolve or Keynote. The file is big." : gif ? (long > 20 ? "A GIF this long gets big. One scene, or an MP4, is smaller." : "A GIF has no sound and at most 256 colours a frame.") : frames ? "A PNG for each frame in a .zip, with its sound as a file beside them, for DaVinci Resolve, Premiere or After Effects. Clear leaves the background see-through." : "Made here in your browser. Keep this page open while it works."; };
  hint();
  form.what.addEventListener("change", hint);
  d.addEventListener("close", () => { ctl?.abort(); d.remove(); });
  d.querySelector("[data-x]").addEventListener("click", () => d.close());
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (ctl) return;
    ctl = new AbortController();
    const one = form.what.value === "scene", from = one ? scene.start : 0, to = one ? scene.start + scene.length : L.total, w = Number(form.size.value), h = even((w * H) / W);
    for (const s of form.querySelectorAll("select")) s.disabled = true;
    go.disabled = true;
    bar.hidden = false;
    // One scene by itself starts with its own first frame, not with the end of the one before.
    const seen = mov || (frames && form.ground.value === "clear") ? clearOf(m) : m;
    await show(one ? { ...seen, scenes: seen.scenes.map((s) => (s.id === scene.id ? { ...s, transition: undefined } : s)) } : seen);
    const t0 = performance.now(), onProgress = (p, words) => { bar.value = p; const left = p > 0.04 && p < 1 ? ((performance.now() - t0) / p) * (1 - p) / 1000 : 0; say.textContent = left > 3 ? `${words}, about ${left > 90 ? `${Math.round(left / 60)} minutes` : `${Math.ceil(left / 5) * 5} seconds`} left` : words; };
    try {
      const o = { m, from, to, w, h, picture, sound, onProgress, signal: ctl.signal }, title = safeName(one ? `${name} - ${scene.name}` : name), r = gif ? await makeGif({ ...o, fps: Number(form.fps.value) }) : frames ? await makeFrames({ ...o, name: title }) : mov ? await makeMov(o) : await makeMp4(o);
      const file = `${title}.${frames ? "zip" : kind}`;
      saveBlob(r.blob, file);
      d.close();
      toast([`${file}, ${sizeText(r.blob.size)}`, ...r.notes].join(". "), { ms: r.notes.length ? 7000 : 3500 });
    } catch (err) {
      if (err?.name === "AbortError" && ctl.signal.aborted) return;
      console.error(err);
      say.textContent = `That didn't work: ${String(err?.message || err).slice(0, 200)}`;
      say.classList.add("bad");
      bar.hidden = true;
      for (const s of form.querySelectorAll("select")) s.disabled = false;
      go.disabled = false;
      ctl = null;
    }
  });
  d.showModal();
  // Said before anything is tried, where it can't work, or not with its sound.
  if (!gif && !mov && !frames) whyNotMp4(W, H, m.fps).then(async (why) => {
    if (why && d.open) { say.textContent = why; say.classList.add("bad"); go.disabled = true; return; }
    if (soundsOf(m).length && !(await audioConfig(48000, 2)) && d.open && !ctl) say.textContent = "This browser can't put sound in an MP4, so it will be silent. Chrome, Edge and newer Safari can.";
  });
  return d;
}
