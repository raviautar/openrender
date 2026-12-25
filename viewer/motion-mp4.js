// OpenRender motion: an MP4 file around video and audio that are already encoded (ISO/IEC 14496-12, -14 and -15, and
// Opus in ISOBMFF), or a MOV around the same video (QuickTime File Format). Plain JavaScript, no imports, runs in Node
// and browsers.
//
//   createMp4({video, audio, mov})   {video(chunk), audio(chunk), finish()}; finish gives the file as parts for a Blob
//     video  {codec: "avc", w, h, fps, description, colour}; description is the avcC
//     audio  {codec: "aac" | "opus", rate, channels, description, priming, length}; description is the AudioSpecificConfig or
//            the OpusHead, which Opus can do without; priming is how many samples to skip, at the track's rate; length is
//            how many there are to hear: an encoder fills its last packet with silence, and nobody waits for that
//            {codec: "pcm", rate, channels} is sound that isn't squeezed, for a MOV: 16 bits, the low byte first, the
//            channels in turn; its chunks are any length, one after the other from the start
//     mov    true: a QuickTime file
//     chunk  {data, ts, duration} and key for video; microseconds, in decode order within a track
//
// Both settings are read at finish(), so a description that comes with the first chunk can be filled in late. A chunk's
// data is kept, not copied. The file starts at the first picture. An audio chunk's ts says when it is heard, and for
// the first one that is its first sample after the priming.

const CHUNK = 0.5; // seconds of one track before the other has its turn
const MAX32 = 0xffffffff;
const te = new TextEncoder();

// Numbers as big-endian bytes.
const u8 = (...v) => Uint8Array.from(v);
const u16 = (...v) => Uint8Array.from(v.flatMap((n) => [(n >> 8) & 255, n & 255]));
const u32 = (...v) => u32s(v);
function u32s(v) { const out = new Uint8Array(v.length * 4), d = new DataView(out.buffer); for (let i = 0; i < v.length; i++) d.setUint32(i * 4, v[i]); return out; }
function u64s(v) { const out = new Uint8Array(v.length * 8), d = new DataView(out.buffer); for (let i = 0; i < v.length; i++) { d.setUint32(i * 8, Math.floor(v[i] / 4294967296)); d.setUint32(i * 8 + 4, v[i] % 4294967296); } return out; }
const bytes = (b) => (b instanceof Uint8Array ? b : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b));
function join(parts) { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; }
const box = (type, ...parts) => join([u32(8 + parts.reduce((n, p) => n + p.length, 0)), te.encode(type), ...parts]);
const full = (type, version, flags, ...parts) => box(type, u32(version * 16777216 + flags), ...parts);
const MATRIX = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000);

// Colour is said as numbers (ISO/IEC 23091-2) or as WebCodecs' names for them. 2 is "not said".
const PRIMARIES = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 };
const TRANSFER = { bt709: 1, smpte170m: 6, linear: 8, "iec61966-2-1": 13, pq: 16, hlg: 18 };
const COEFFICIENTS = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, "bt2020-ncl": 9 };
const code = (names, v) => (typeof v === "number" ? v : names[v] ?? 2);

// The same value in a row, as [how many, value].
function runs(v) { const out = []; for (const n of v) { if (out.length && out[out.length - 1] === n) out[out.length - 2]++; else out.push(1, n); } return out; }

// Ticks a second and ticks a frame, so every frame of a usual rate is a whole number of ticks: 30 is 30000 and 1000,
// 29.97 is 30000 and 1001.
export function clock(fps) {
  if (!(fps > 0)) return { scale: 90000, frame: 3000 };
  const whole = Math.round(fps * 1.001);
  if (Math.abs(fps - Math.round(fps)) > 1e-6 && Math.abs(fps * 1.001 - whole) < 0.002) return { scale: whole * 1000, frame: 1001 };
  return { scale: Math.round(fps * 1000), frame: 1000 };
}

export function createMp4({ video, audio, mov = false } = {}) {
  const pictures = [], sounds = [];
  return {
    video(chunk) { pictures.push(chunk); },
    audio(chunk) { if (!audio) throw new Error("This video was set up without sound, so sound can't be added to it."); sounds.push(chunk); },
    finish() {
      if (!pictures.length) throw new Error("There is no video to save: not one frame was made.");
      if (!video || !video.description) throw new Error("The video's decoder settings are missing, so no player could open it.");
      const v = videoTrack(video, pictures, mov), a = !sounds.length ? null : audio.codec === "pcm" ? plainTrack(audio, sounds) : audioTrack(audio, sounds, v.origin);
      return assemble(a ? [v, a] : [v], v.scale, mov);
    },
  };
}

// A track: {scale, samples, deltas, offsets, keys, length, edits, entry, at}. length and deltas are in the track's ticks,
// edits are [seconds, media time], at(i) is when sample i is needed, in seconds.
function videoTrack(o, samples, mov) {
  const { scale, frame } = clock(o.fps), origin = samples.reduce((m, c) => Math.min(m, c.ts), Infinity);
  const pts = samples.map((c) => Math.round(((c.ts - origin) * scale) / 1e6));
  // Frames are decoded at the times frames are shown, in order. With reordering some are shown before that, so all are
  // shown later by the longest wait and an edit list takes the wait off again.
  const dts = Float64Array.from(pts).sort(), wait = pts.reduce((m, p, i) => Math.max(m, dts[i] - p), 0);
  const end = samples[pts.lastIndexOf(dts[dts.length - 1])], last = Math.round(((end.duration || 0) * scale) / 1e6) || frame;
  const deltas = samples.map((_, i) => (i + 1 < dts.length ? dts[i + 1] - dts[i] : last)), length = dts[dts.length - 1] + last;
  const parts = [box("avcC", bytes(o.description))], c = o.colour;
  if (c && mov) parts.push(box("colr", te.encode("nclc"), u16(code(PRIMARIES, c.primaries), code(TRANSFER, c.transfer), code(COEFFICIENTS, c.matrix))));
  else if (c) parts.push(box("colr", te.encode("nclx"), u16(code(PRIMARIES, c.primaries), code(TRANSFER, c.transfer), code(COEFFICIENTS, c.matrix)), u8(c.fullRange ? 128 : 0)));
  parts.push(box("pasp", u32(1, 1)));
  const entry = box("avc1", u32(0), u16(0, 1), u32(0, 0, 0, 0), u16(o.w, o.h), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), ...parts);
  return {
    kind: "vide", w: o.w, h: o.h, scale, origin, samples, deltas, length, entry,
    keys: samples.flatMap((s, i) => (s.key ? [i + 1] : [])),
    offsets: wait ? pts.map((p, i) => p - dts[i] + wait) : null,
    edits: wait ? [[length / scale, wait]] : null,
    at: (i) => (dts[i] - wait) / scale,
  };
}

function audioTrack(o, samples, origin) {
  const { rate, channels } = o, opus = o.codec === "opus", head = o.description ? bytes(o.description) : null, starts = new Float64Array(samples.length);
  // Opus always counts its own priming at 48 kHz. 312 is what its usual encoder has.
  const told = opus && head ? head[10] | (head[11] << 8) : 312, priming = Math.round(o.priming ?? (opus ? (told * rate) / 48000 : 0));
  // A packet lasts as long as it says. Only a real gap in the times (over a millisecond) makes one last longer.
  const ticks = (us) => Math.round((us * rate) / 1e6), deltas = [];
  let at = 0;
  for (let i = 0; i < samples.length; i++) {
    starts[i] = at;
    const own = ticks(samples[i].duration || 0), next = i + 1 < samples.length ? ticks(samples[i + 1].ts - samples[0].ts) : at + (own || deltas[i - 1] || (opus ? Math.round(rate / 50) : 1024));
    const n = own && Math.abs(at + own - next) <= rate / 1000 ? own : Math.max(0, next - at);
    deltas.push(n); at += n;
  }
  // Sound that starts after the picture waits for it with an empty edit, sound from before the picture is skipped.
  const lead = (samples[0].ts - origin) / 1e6, skip = priming + (lead < 0 ? Math.round(-lead * rate) : 0), heard = Math.min(at - skip, o.length ?? Infinity) / rate;
  if (heard <= 0) return null;
  const edits = [...(lead > 0 ? [[lead, -1]] : []), [heard, skip]];
  const sound = (type, hz, extra) => box(type, u32(0), u16(0, 1), u32(0, 0), u16(channels, 16, 0, 0), u32(hz > 65535 ? 0 : hz * 65536), extra);
  return {
    kind: "soun", scale: rate, samples, deltas, length: at, keys: null, offsets: null,
    edits: skip || lead > 0 || heard < at / rate ? edits : null,
    entry: opus ? sound("Opus", 48000, dOps(head, channels, Math.round((priming * 48000) / rate), rate)) : sound("mp4a", rate, esds(o, samples, at / rate)),
    at: (i) => Math.max(0, lead) + (starts[i] - skip) / rate,
  };
}

// Sound as it is: a sample is one moment of all its channels, each of the same size.
function plainTrack(o, samples) {
  const each = o.channels * 2, total = samples.reduce((n, s) => n + s.data.length / each, 0), starts = [];
  samples.reduce((n, s) => { starts.push(n); return n + s.data.length / each; }, 0);
  return {
    kind: "soun", scale: o.rate, samples, each, total, length: total, keys: null, offsets: null, edits: null,
    entry: box("sowt", u32(0), u16(0, 1), u32(0, 0), u16(o.channels, 16, 0, 0), u32(o.rate * 65536)),
    at: (i) => starts[i] / o.rate,
  };
}

function esds(o, samples, seconds) {
  if (!o.description) throw new Error("The sound's decoder settings are missing, so no player could play it.");
  const part = (tag, ...b) => { const body = join(b), n = body.length; return join([n < 128 ? u8(tag, n) : u8(tag, 128 | (n >> 21), 128 | ((n >> 14) & 127), 128 | ((n >> 7) & 127), n & 127), body]); };
  const most = samples.reduce((m, s) => Math.max(m, s.data.length), 0), rate = Math.round((samples.reduce((n, s) => n + s.data.length, 0) * 8) / seconds);
  return full("esds", 0, 0, part(3, u16(0), u8(0), part(4, u8(0x40, 0x15, most >> 16, (most >> 8) & 255, most & 255), u32(rate, rate), part(5, bytes(o.description))), part(6, u8(2))));
}

// The OpusHead with its numbers turned big-endian and its name left off.
function dOps(head, channels, skip, rate) {
  if (!head) return box("dOps", u8(0, channels), u16(skip), u32(rate), u16(0), u8(0));
  const d = new DataView(head.buffer, head.byteOffset, head.byteLength);
  return box("dOps", u8(0, head[9]), u16(skip), u32(d.getUint32(12, true)), u16(d.getUint16(16, true)), head.subarray(18, head[18] ? 21 + head[9] : 19));
}

function assemble(tracks, scale, mov) {
  const ftyp = mov ? box("ftyp", te.encode("qt  "), u32(0x20050300), te.encode("qt  ")) : box("ftyp", te.encode("isom"), u32(512), te.encode("isomiso2avc1mp41")), parts = [];
  let size = 0;
  for (const t of tracks) { t.chunks = []; t.next = 0; }
  // The track that is needed first goes first, and goes on to the next half second, so the file plays while it loads.
  for (;;) {
    const open = tracks.filter((t) => t.next < t.samples.length);
    if (!open.length) break;
    const t = open.reduce((a, b) => (b.at(b.next) < a.at(a.next) ? b : a)), until = (Math.floor((Math.max(0, t.at(t.next)) + 1e-6) / CHUNK) + 1) * CHUNK - 1e-6, chunk = { count: 0, offset: size };
    do { const data = bytes(t.samples[t.next++].data); parts.push(data); size += data.length; chunk.count += t.each ? data.length / t.each : 1; } while (t.next < t.samples.length && t.at(t.next) < until);
    t.chunks.push(chunk);
  }
  let wide = false, moov = movie(tracks, scale, 0, wide, mov);
  if (ftyp.length + moov.length + 8 + size > MAX32) { wide = true; moov = movie(tracks, scale, 0, wide, mov); }
  const mdat = wide ? join([u32(1), te.encode("mdat"), u64s([size + 16])]) : join([u32(size + 8), te.encode("mdat")]);
  return [ftyp, movie(tracks, scale, ftyp.length + moov.length + mdat.length, wide, mov), mdat, ...parts];
}

// What a track or its data is handled by: QuickTime says which of the two it is, and writes the name's length before it.
const handler = (mov, kind, name, of = "mhlr") => full("hdlr", 0, 0, mov ? te.encode(of) : u32(0), te.encode(kind), u32(0, 0, 0), ...(mov ? [u8(name.length), te.encode(name)] : [te.encode(`${name}\0`)]));

function movie(tracks, scale, base, wide, mov) {
  const ticks = (s) => Math.round(s * scale), lasts = tracks.map((t) => (t.edits ? t.edits.reduce((n, [s]) => n + ticks(s), 0) : ticks(t.length / t.scale)));
  return box("moov",
    full("mvhd", 0, 0, u32(0, 0, scale, Math.max(...lasts), 65536), u16(256, 0), u32(0, 0), MATRIX, new Uint8Array(24), u32(tracks.length + 1)),
    ...tracks.map((t, i) => {
      const pic = t.kind === "vide", edits = t.edits ? [box("edts", full("elst", 0, 0, u32(t.edits.length), ...t.edits.map(([s, from]) => u32(ticks(s), from, 65536))))] : [];
      return box("trak",
        full("tkhd", 0, 3, u32(0, 0, i + 1, 0, lasts[i], 0, 0), u16(0, pic ? 0 : 1, pic ? 0 : 256, 0), MATRIX, u32((t.w || 0) * 65536, (t.h || 0) * 65536)),
        ...edits,
        box("mdia",
          full("mdhd", 0, 0, u32(0, 0, t.scale, t.length), u16(0x55c4, 0)),
          handler(mov, t.kind, pic ? "Video" : "Sound"),
          box("minf",
            pic ? full("vmhd", 0, 1, u16(0, 0, 0, 0)) : full("smhd", 0, 0, u16(0, 0)),
            ...(mov ? [handler(mov, "url ", "Data", "dhlr")] : []),
            box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1))),
            table(t, base, wide))));
    }));
}

function table(t, base, wide) {
  const list = (type, v, each = 1) => full(type, 0, 0, u32(v.length / each), u32s(v)), sets = [], at = t.chunks.map((c) => c.offset + base);
  t.chunks.forEach((c, i) => { if (!i || c.count !== t.chunks[i - 1].count) sets.push(i + 1, c.count, 1); });
  return box("stbl",
    full("stsd", 0, 0, u32(1), t.entry),
    list("stts", t.each ? [t.total, 1] : runs(t.deltas), 2),
    ...(t.keys && t.keys.length < t.samples.length ? [list("stss", t.keys)] : []),
    ...(t.offsets ? [list("ctts", runs(t.offsets), 2)] : []),
    list("stsc", sets, 3),
    t.each ? full("stsz", 0, 0, u32(t.each, t.total)) : full("stsz", 0, 0, u32(0, t.samples.length), u32s(t.samples.map((s) => bytes(s.data).length))),
    wide ? full("co64", 0, 0, u32(at.length), u64s(at)) : list("stco", at));
}
