// The files an animation is saved as, read back: viewer/motion-mp4.js by its boxes, viewer/motion-gif.js by its pixels.
import test from "node:test";
import assert from "node:assert/strict";
import { createMp4 } from "../viewer/motion-mp4.js";
import { createGif } from "../viewer/motion-gif.js";

// ---- MP4

const AVCC = Uint8Array.of(1, 0x64, 0, 0x1f, 0xff, 0xe1, 0, 2, 0x67, 0x64, 1, 0, 2, 0x68, 0xee);
const ASC = Uint8Array.of(0x11, 0x90);
const HOLDS = new Set(["moov", "trak", "edts", "mdia", "minf", "dinf", "stbl"]);

// Boxes as {type, body, kids}. What is inside a box has to fill it exactly.
function boxes(b) {
  const out = [];
  let at = 0;
  while (at < b.length) {
    assert.ok(at + 8 <= b.length, "room for a box's head");
    const d = new DataView(b.buffer, b.byteOffset + at), type = String.fromCharCode(...b.subarray(at + 4, at + 8)), size = d.getUint32(0);
    assert.ok(size >= 8 && at + size <= b.length, `${type} stays inside what holds it`);
    const body = b.subarray(at + 8, at + size), head = { stsd: 8, dref: 8, avc1: 78, mp4a: 28, Opus: 28 }[type];
    out.push({ type, body, kids: HOLDS.has(type) ? boxes(body) : head ? boxes(body.subarray(head)) : [] });
    at += size;
  }
  assert.equal(at, b.length);
  return out;
}
const get = (list, path) => path.split("/").reduce((kids, type) => { const hit = kids?.find((k) => k.type === type); return hit && Object.assign([...hit.kids], { body: hit.body }); }, list)?.body;
const u32 = (b, i) => new DataView(b.buffer, b.byteOffset).getUint32(i);
const i32 = (b, i) => new DataView(b.buffer, b.byteOffset).getInt32(i);
// The numbers of a box that has a version, a count and rows.
const rows = (b, each) => { const n = u32(b, 4); assert.equal(b.length, 8 + n * each * 4); return Array.from({ length: n }, (_, i) => Array.from({ length: each }, (_, k) => i32(b, 8 + (i * each + k) * 4))); };
const spread = (r) => r.flatMap(([n, v]) => Array(n).fill(v));

// A finished file: its tracks, each sample with where it is in the file.
function readMp4(parts) {
  const file = new Uint8Array(Buffer.concat(parts)), top = boxes(file);
  assert.deepEqual(top.map((b) => b.type), ["ftyp", "moov", "mdat"]);
  const moov = top[1].kids, tracks = moov.filter((k) => k.type === "trak").map((t) => {
    const at = (p) => get(t.kids, p), stbl = "mdia/minf/stbl/", sizes = at(stbl + "stsz"), n = u32(sizes, 8), size = Array.from({ length: n }, (_, i) => u32(sizes, 12 + i * 4));
    const offsets = rows(at(stbl + "stco"), 1).flat(), sets = rows(at(stbl + "stsc"), 3), samples = [], chunks = [];
    let set = 0, i = 0;
    offsets.forEach((from, c) => { while (sets[set + 1] && sets[set + 1][0] <= c + 1) set++; chunks.push({ from, first: i }); for (let k = 0; k < sets[set][1]; k++, i++) { samples.push(file.subarray(from, from + size[i])); from += size[i]; } });
    assert.equal(i, n);
    const deltas = spread(rows(at(stbl + "stts"), 2));
    assert.equal(deltas.length, n);
    const hdlr = at("mdia/hdlr"), mdhd = at("mdia/mdhd"), entry = t.kids.find((k) => k.type === "mdia").kids.find((k) => k.type === "minf").kids.find((k) => k.type === "stbl").kids.find((k) => k.type === "stsd").kids[0];
    return { kind: String.fromCharCode(...hdlr.subarray(8, 12)), scale: u32(mdhd, 12), length: u32(mdhd, 16), shown: u32(at("tkhd"), 20), w: u32(at("tkhd"), 76) / 65536, h: u32(at("tkhd"), 80) / 65536, edits: at("edts/elst") && rows(at("edts/elst"), 3), keys: at(stbl + "stss") && rows(at(stbl + "stss"), 1).flat(), offsets: at(stbl + "ctts") && spread(rows(at(stbl + "ctts"), 2)), version: at(stbl + "ctts")?.[0], deltas, samples, chunks, entry };
  });
  return { file, tracks, mdat: top[2].body.length, scale: u32(get(moov, "mvhd"), 12), length: u32(get(moov, "mvhd"), 16) };
}

const bytesFor = (seed, n) => Uint8Array.from({ length: n }, (_, i) => (seed * 31 + i * 7) & 255);
const pictures = (n, fps, every = 30) => Array.from({ length: n }, (_, i) => ({ data: bytesFor(i, 50 + ((i * 37) % 90)), key: i % every === 0, ts: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) }));
const sounds = (n, rate, each, from = 0) => Array.from({ length: n }, (_, i) => ({ data: bytesFor(i + 1000, 20 + (i % 9)), ts: Math.round(from + (i * each * 1e6) / rate), duration: Math.round((each * 1e6) / rate) }));
const VIDEO = { codec: "avc", w: 1280, h: 720, fps: 30, description: AVCC, colour: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false } };
const sameBytes = (track, chunks) => { assert.equal(track.samples.length, chunks.length); chunks.forEach((c, i) => assert.deepEqual(track.samples[i], c.data, `sample ${i}`)); };
const sum = (v) => v.reduce((a, b) => a + b, 0);

test("an MP4 without sound: every sample where the tables say, and the right length", () => {
  const mp4 = createMp4({ video: VIDEO, audio: { codec: "aac", rate: 48000, channels: 2, description: ASC } }), chunks = pictures(75, 30);
  chunks.forEach((c) => mp4.video(c));
  const { tracks, mdat, scale, length } = readMp4(mp4.finish());
  assert.equal(tracks.length, 1);
  const [v] = tracks;
  sameBytes(v, chunks);
  assert.equal(mdat, sum(chunks.map((c) => c.data.length)));
  assert.deepEqual([v.kind, v.w, v.h, v.scale, v.length, v.edits, v.offsets], ["vide", 1280, 720, 30000, 75000, undefined, undefined]);
  assert.ok(v.deltas.every((d) => d === 1000));
  assert.deepEqual(v.keys, [1, 31, 61]);
  assert.equal(length / scale, 2.5);
  assert.equal(v.entry.type, "avc1");
  assert.deepEqual(v.entry.kids.map((k) => k.type), ["avcC", "colr", "pasp"]);
  assert.deepEqual(v.entry.kids[0].body, AVCC);
  assert.deepEqual([...v.entry.kids[1].body], [..."nclx"].map((c) => c.charCodeAt(0)).concat(0, 1, 0, 1, 0, 1, 0));
});

test("an MP4's usual frame rates are whole ticks, and no sync table when every frame is a key", () => {
  for (const [fps, scale, frame] of [[23.976, 24000, 1001], [24000 / 1001, 24000, 1001], [24, 24000, 1000], [25, 25000, 1000], [30000 / 1001, 30000, 1001], [29.97, 30000, 1001], [50, 50000, 1000], [60, 60000, 1000], [60000 / 1001, 60000, 1001], [12.5, 12500, 1000]]) {
    const mp4 = createMp4({ video: { ...VIDEO, fps } });
    pictures(40, frame === 1001 ? scale / 1001 : fps, 1).forEach((c) => mp4.video(c));
    const [v] = readMp4(mp4.finish()).tracks;
    assert.deepEqual([fps, v.scale, v.length, v.keys], [fps, scale, 40 * frame, undefined]);
    assert.ok(v.deltas.every((d) => d === frame), `${fps}`);
  }
});

test("an MP4 with sound: priming skipped, halves of a second in turn, whatever order the chunks came in", () => {
  const pics = pictures(90, 30), snd = sounds(142, 48000, 1024), audio = { codec: "aac", rate: 48000, channels: 2, description: ASC, priming: 2112 };
  const one = createMp4({ video: VIDEO, audio }), two = createMp4({ video: VIDEO, audio });
  pics.forEach((c) => one.video(c)); snd.forEach((c) => one.audio(c));
  for (let i = 0; i < 142; i++) { two.audio(snd[i]); if (pics[i]) two.video(pics[i]); }
  const parts = one.finish();
  assert.deepEqual(Buffer.concat(parts), Buffer.concat(two.finish()));
  const { tracks: [v, a], scale, length } = readMp4(parts);
  sameBytes(v, pics); sameBytes(a, snd);
  assert.deepEqual([a.kind, a.scale, a.length], ["soun", 48000, 142 * 1024]);
  assert.ok(a.deltas.every((d) => d === 1024));
  assert.deepEqual(a.edits, [[Math.round(((142 * 1024 - 2112) / 48000) * scale), 2112, 65536]]);
  assert.equal(length, Math.max(v.shown, a.shown));
  assert.equal(a.entry.type, "mp4a");
  const esds = [...a.entry.kids[0].body];
  assert.equal(a.entry.kids[0].type, "esds");
  assert.deepEqual([esds[4], esds[5], esds[9], esds[11]], [3, esds.length - 6, 4, 0x40]);
  assert.deepEqual(esds.slice(24), [5, 2, 0x11, 0x90, 6, 1, 2]);
  // In the file's order the two tracks take turns by the half second, the one that is needed first before the other.
  const order = [...v.chunks.map((c) => ({ ...c, t: c.first / 30 })), ...a.chunks.map((c) => ({ ...c, t: (c.first * 1024 - 2112) / 48000 }))].sort((x, y) => x.from - y.from);
  assert.deepEqual([v.chunks.length, a.chunks.length], [6, 6]);
  order.forEach((c, i) => { if (i) assert.ok(c.t >= order[i - 1].t, "in time order"); });
});

test("sound that starts late waits, and sound from before the picture is skipped", () => {
  const made = (from) => { const mp4 = createMp4({ video: VIDEO, audio: { codec: "aac", rate: 44100, channels: 1, description: ASC, priming: 1024 } }); pictures(30, 30).forEach((c) => mp4.video(c)); sounds(44, 44100, 1024, from).forEach((c) => mp4.audio(c)); return readMp4(mp4.finish()).tracks[1]; };
  const late = made(250000), early = made(-100000), heard = (44 * 1024 - 1024) / 44100;
  assert.deepEqual(late.edits, [[7500, -1, 65536], [Math.round(heard * 30000), 1024, 65536]]);
  assert.ok(late.deltas.every((d) => d === 1024));
  assert.deepEqual(early.edits, [[Math.round((heard - 0.1) * 30000), 1024 + 4410, 65536]]);
});

test("a hole in the sound keeps what comes after it in time", () => {
  const mp4 = createMp4({ video: VIDEO, audio: { codec: "aac", rate: 48000, channels: 2, description: ASC } }), snd = sounds(20, 48000, 1024).filter((_, i) => i !== 7 && i !== 8);
  pictures(10, 30).forEach((c) => mp4.video(c)); snd.forEach((c) => mp4.audio(c));
  const a = readMp4(mp4.finish()).tracks[1];
  assert.deepEqual(a.deltas, snd.map((_, i) => (i === 6 ? 3072 : 1024)));
  assert.equal(a.edits, undefined);
});

test("Opus in an MP4, with its OpusHead and without", () => {
  const head = Uint8Array.of(...[..."OpusHead"].map((c) => c.charCodeAt(0)), 1, 2, 0x38, 1, 0x80, 0xbb, 0, 0, 0, 0, 0);
  for (const description of [head, undefined]) {
    const mp4 = createMp4({ video: VIDEO, audio: { codec: "opus", rate: 48000, channels: 2, description } });
    pictures(30, 30).forEach((c) => mp4.video(c)); sounds(50, 48000, 960).forEach((c) => mp4.audio(c));
    const a = readMp4(mp4.finish()).tracks[1];
    assert.equal(a.entry.type, "Opus");
    assert.deepEqual([a.entry.kids[0].type, ...a.entry.kids[0].body], ["dOps", 0, 2, 1, 0x38, 0, 0, 0xbb, 0x80, 0, 0, 0]);
    assert.deepEqual(a.edits, [[Math.round((1 - 312 / 48000) * 30000), 312, 65536]]);
  }
});

test("an MP4 whose frames come out of order shows each at its own time", () => {
  // Decoded I P B B, shown I B B P.
  const at = [0, 3, 1, 2, 6, 4, 5, 9, 7, 8], chunks = at.map((n, i) => ({ data: bytesFor(i, 40 + i), key: i === 0, ts: Math.round((n * 1e6) / 25), duration: 40000 }));
  const mp4 = createMp4({ video: { ...VIDEO, fps: 25 } });
  chunks.forEach((c) => mp4.video(c));
  const { tracks: [v], length } = readMp4(mp4.finish());
  sameBytes(v, chunks);
  assert.deepEqual(v.edits, [[10000, 1000, 65536]]);
  assert.equal(v.version, 0);
  let dts = 0;
  const shown = v.deltas.map((d, i) => { const t = dts + v.offsets[i] - v.edits[0][1]; dts += d; return t / 1000; });
  assert.deepEqual(shown, at);
  assert.ok(v.offsets.every((o) => o >= 0));
  assert.deepEqual([v.length, length], [10000, 10000]);
});

test("an MP4 over 4 GB counts in 64 bits", () => {
  // The same empty 64 MB over and over, and the parts are never put together.
  const data = new Uint8Array(64 * 1024 * 1024), mp4 = createMp4({ video: VIDEO });
  for (let i = 0; i < 70; i++) mp4.video({ data, key: true, ts: Math.round((i * 1e6) / 30), duration: 33333 });
  const [ftyp, moov, mdat, ...rest] = mp4.finish(), read = (b, i) => Number(new DataView(b.buffer, b.byteOffset).getBigUint64(i));
  const stbl = get(boxes(moov), "moov/trak/mdia/minf/stbl"), co64 = boxes(stbl).find((b) => b.type === "co64").body, start = ftyp.length + moov.length + mdat.length;
  assert.ok(rest.every((p) => p === data));
  assert.deepEqual([u32(mdat, 0), read(mdat, 8)], [1, 70 * data.length + 16]);
  assert.deepEqual(Array.from({ length: u32(co64, 4) }, (_, i) => read(co64, 8 + i * 8)), [0, 15, 30, 45, 60].map((n) => start + n * data.length));
});

test("an MP4 of nothing says so", () => {
  assert.throws(() => createMp4({ video: VIDEO }).finish(), /no video/);
});

// ---- GIF

// A GIF as {w, h, loop, frames: [{x, y, w, h, ms, see, disposal, codes}], pictures: [what is on screen after each frame]}.
function readGif(parts) {
  const b = new Uint8Array(Buffer.concat(parts)), two = (i) => b[i] | (b[i + 1] << 8);
  assert.equal(String.fromCharCode(...b.subarray(0, 6)), "GIF89a");
  const w = two(6), h = two(8), screen = new Uint32Array(w * h), frames = [], shots = [];
  assert.equal(b[10] & 0x80, 0);
  let at = 13, loop = null, gce = null;
  const blocks = () => { const out = []; while (b[at]) { out.push(b.subarray(at + 1, at + 1 + b[at])); at += b[at] + 1; } at++; return new Uint8Array(Buffer.concat(out)); };
  for (;;) {
    const kind = b[at++];
    if (kind === 0x3b) break;
    if (kind === 0x21) {
      const label = b[at++], data = blocks();
      if (label === 0xf9) gce = { disposal: (data[0] >> 2) & 7, see: data[0] & 1 ? data[3] : -1, ms: (data[1] | (data[2] << 8)) * 10 };
      else { assert.equal(String.fromCharCode(...data.subarray(0, 11)), "NETSCAPE2.0"); loop = data[12] | (data[13] << 8); }
      continue;
    }
    assert.equal(kind, 0x2c);
    const f = { x: two(at), y: two(at + 2), w: two(at + 4), h: two(at + 6), ...gce }, count = 2 << (b[at + 8] & 7), pal = b.subarray(at + 9, at + 9 + count * 3);
    assert.ok(b[at + 8] & 0x80 && f.x + f.w <= w && f.y + f.h <= h);
    at += 9 + count * 3;
    const bits = b[at++], { out, codes, clears } = unLzw(blocks(), bits);
    assert.equal(out.length, f.w * f.h);
    out.forEach((v, i) => { if (v === f.see) return; assert.ok(v < count); screen[(f.y + Math.floor(i / f.w)) * w + f.x + (i % f.w)] = 0xff000000 + (pal[v * 3 + 2] << 16) + (pal[v * 3 + 1] << 8) + pal[v * 3]; });
    frames.push({ ...f, codes, clears, count }); shots.push(screen.slice());
  }
  assert.equal(at, b.length);
  return { w, h, loop, frames, shots, ms: frames.reduce((n, f) => n + f.ms, 0) };
}

function unLzw(data, bits) {
  const clear = 1 << bits, out = [];
  let words = [], size = bits + 1, at = 0, prev = null, codes = 0, clears = 0;
  for (;;) {
    let c = 0;
    for (let i = 0; i < size; i++, at++) { assert.ok(at >> 3 < data.length, "an end code comes before the data ends"); c |= ((data[at >> 3] >> (at & 7)) & 1) << i; }
    codes++;
    if (c === clear) { words = Array.from({ length: clear + 2 }, (_, i) => [i]); size = bits + 1; prev = null; clears++; continue; }
    if (c === clear + 1) break;
    assert.ok(c < words.length || (prev && c === words.length), "a code the reader has");
    const word = c < words.length ? words[c] : [...prev, prev[0]];
    for (const v of word) out.push(v);
    if (prev && words.length < 4096) { words.push([...prev, word[0]]); if (words.length === 1 << size && size < 12) size++; }
    prev = word;
  }
  assert.equal(Math.ceil(at / 8), data.length);
  return { out, codes, clears };
}

const draw = (w, h, at) => { const px = new Uint8ClampedArray(w * h * 4); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const [r, g, b] = at(x, y); px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255; } return px; };
const words = (px) => new Uint32Array(px.buffer);
const inside = (x, y, x0, y0, w, h) => x >= x0 && x < x0 + w && y >= y0 && y < y0 + h;
const error = (shot, px) => { const b = new Uint8Array(shot.buffer); let n = 0; for (let i = 0; i < px.length; i++) n += Math.abs(b[i] - px[i]); return n / (px.length * 0.75); };
// The same numbers every run.
const dice = (seed) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed >>> 24; };

test("a GIF of flat colours is exact, and a frame is only what changed", () => {
  const w = 97, h = 61, all = Array.from({ length: 12 }, (_, n) => draw(w, h, (x, y) => (inside(x, y, 5 + n * 4, 20, 14, 9) ? [230, 40 + n, 20] : inside(x, y, 40, 10, 30, 40) ? [12, 120, 250] : [250, 251, 252])));
  const gif = createGif({ w, h });
  all.forEach((px) => gif.frame(px, 100));
  const r = readGif(gif.finish());
  assert.deepEqual([r.w, r.h, r.loop, r.frames.length, r.ms], [w, h, 0, 12, 1200]);
  r.shots.forEach((s, i) => assert.deepEqual(s, words(all[i]), `frame ${i}`));
  r.frames.forEach((f, i) => { assert.equal(f.disposal, 1); if (i) assert.deepEqual([f.x, f.y, f.w, f.h], [1 + i * 4, 20, 18, 9]); });
});

test("a GIF leaves what didn't change inside a frame see-through", () => {
  const w = 40, h = 30, a = draw(w, h, (x, y) => [x * 5, (y >> 3) * 6, 90]), b = draw(w, h, (x, y) => (inside(x, y, 3, 4, 2, 2) || inside(x, y, 30, 20, 3, 3) ? [1, 2, 3] : [x * 5, (y >> 3) * 6, 90]));
  const gif = createGif({ w, h });
  gif.frame(a, 50); gif.frame(b, 50); gif.frame(a, 50);
  const r = readGif(gif.finish());
  assert.deepEqual([r.frames[1].x, r.frames[1].y, r.frames[1].w, r.frames[1].h, r.frames[1].count], [3, 4, 30, 19, 2]);
  assert.deepEqual(r.shots[1], words(b));
  assert.equal(r.frames[2].see, 5);
  assert.deepEqual(r.shots[2], words(a));
});

test("a GIF's frame is exact at 255 colours, and so is a first one at 256", () => {
  for (const [n, see] of [[255, true], [256, false]]) {
    const w = 32, h = 16, a = draw(w, h, () => [9, 9, 9]), b = draw(w, h, (x, y) => (see && y === 8 && x === 8 ? [9, 9, 9] : [(y * w + x) % n, 200, 255 - ((y * w + x) % n)])), gif = createGif({ w, h });
    if (see) gif.frame(a, 30);
    gif.frame(b, 30);
    assert.deepEqual(readGif(gif.finish()).shots.at(-1), words(b));
  }
});

test("a GIF's frames that are the same become one, and the total time stays right", () => {
  const w = 8, h = 8, flat = (n) => draw(w, h, () => [n, n, n]);
  const still = createGif({ w, h });
  for (let i = 0; i < 30; i++) still.frame(flat(i < 20 ? 1 : 2), 1000 / 30);
  assert.deepEqual(readGif(still.finish()).frames.map((f) => f.ms), [670, 330]);
  for (const [fps, n] of [[30, 90], [24, 100], [60, 180], [50, 33], [23.976, 77], [100, 100], [144, 432]]) {
    const gif = createGif({ w, h });
    for (let i = 0; i < n; i++) gif.frame(flat(i % 251), 1000 / fps);
    const r = readGif(gif.finish());
    assert.equal(r.ms, Math.round(((n / fps) * 1000) / 10) * 10, `${fps} a second`);
    assert.ok(r.frames.every((f) => f.ms >= 20), `${fps} a second`);
    if (fps <= 50) assert.equal(r.frames.length, n);
    assert.deepEqual(r.shots.at(-1), words(flat((n - 1) % 251)), "the last frame is the one it ends on");
  }
});

test("a GIF's last frame that is too short takes its time from one before", () => {
  const gif = createGif({ w: 4, h: 4 }), flat = (n) => draw(4, 4, () => [n, 0, 0]);
  gif.frame(flat(1), 100); gif.frame(flat(2), 20); gif.frame(flat(3), 10);
  assert.deepEqual(readGif(gif.finish()).frames.map((f) => f.ms), [90, 20, 20]);
});

test("a GIF's picture can stay longer than one frame can say", () => {
  const gif = createGif({ w: 4, h: 4, loop: -1 }), a = draw(4, 4, () => [5, 6, 7]);
  gif.frame(a, 700000); gif.frame(draw(4, 4, () => [0, 0, 0]), 100);
  const r = readGif(gif.finish());
  assert.deepEqual([r.ms, r.loop, r.frames.length], [700100, null, 3]);
  assert.deepEqual(r.shots[1], words(a));
});

test("noise in a GIF fills the code table over and over and still reads back", () => {
  const roll = dice(7), w = 200, h = 150, px = draw(w, h, () => { const v = roll() % 250; return [v, 255 - v, v >> 1]; }), gif = createGif({ w, h });
  gif.frame(px, 100);
  const r = readGif(gif.finish());
  assert.ok(r.frames[0].codes > 4096 && r.frames[0].clears > 2);
  assert.deepEqual(r.shots[0], words(px));
  // A long run of two colours fills it too, with long words.
  const two = draw(400, 300, () => (roll() > 200 ? [0, 0, 0] : [255, 255, 255])), slow = createGif({ w: 400, h: 300 });
  slow.frame(two, 100);
  assert.deepEqual(readGif(slow.finish()).shots[0], words(two));
});

test("gradients in a GIF are close, flat colours beside them stay exact, and the dots keep still", () => {
  const w = 240, h = 160, at = (n) => (x, y) => (inside(x, y, 0, 0, w, 40) ? [255, 255, 255] : inside(x, y, 10 + n * 20, 60, 12, 12) ? [200, 30, 30] : [x, y, 255 - x]), all = [0, 1, 2].map((n) => draw(w, h, at(n)));
  const run = (o) => { const gif = createGif({ w, h, ...o }); all.forEach((px) => gif.frame(px, 100)); return gif.finish(); };
  const r = readGif(run()), plain = readGif(run({ dither: false })), few = readGif(run({ colours: 16 }));
  r.shots.forEach((s, i) => { assert.ok(error(s, all[i]) < 6, `mean error ${error(s, all[i])}`); assert.ok(s.subarray(0, w * 40).every((c) => c === 0xffffffff)); });
  assert.ok(error(plain.shots[0], all[0]) < 5);
  assert.ok(few.frames.every((f) => f.count <= 16) && error(few.shots[0], all[0]) < 24);
  // Away from the square nothing moves.
  for (let i = 80 * w; i < w * h; i++) assert.equal(r.shots[2][i], r.shots[0][i]);
  // Seen from a little way off, dithering is closer than none.
  const blur = (s, px) => { const b = new Uint8Array(s.buffer); let off = 0, n = 0; for (let y = 80; y < h; y += 8) for (let x = 0; x < w; x += 8) for (let k = 0; k < 3; k++) { let d = 0; for (let j = 0; j < 64; j++) { const i = ((y + (j >> 3)) * w + x + (j & 7)) * 4 + k; d += b[i] - px[i]; } off += Math.abs(d / 64); n++; } return off / n; };
  assert.ok(blur(r.shots[0], all[0]) < blur(plain.shots[0], all[0]), `${blur(r.shots[0], all[0])} against ${blur(plain.shots[0], all[0])}`);
  assert.deepEqual(Buffer.concat(run()), Buffer.concat(run()), "the same frames give the same file");
});

test("a photo's worth of colours in a GIF is close", () => {
  const roll = dice(3), w = 300, h = 200, px = draw(w, h, (x, y) => [x * 0.8 + (roll() & 15), y + (roll() & 15), ((x + y) >> 1) + (roll() & 15)]), gif = createGif({ w, h });
  gif.frame(px, 100);
  const e = error(readGif(gif.finish()).shots[0], px);
  assert.ok(e < 11, `mean error ${e}`);
});

test("a GIF says when it has nothing, or a frame of another size", () => {
  assert.throws(() => createGif({ w: 2, h: 2 }).finish(), /no GIF/);
  assert.throws(() => createGif({ w: 2, h: 2 }).frame(new Uint8ClampedArray(12), 10), /2 by 2/);
});
