// OpenRender motion: a QuickTime file (.mov) around pictures that are each whole by themselves (motion-prores.js) and
// sound that isn't squeezed: 16 bits, as it was mixed. Plain JavaScript, runs in Node and browsers.
//
//   createMov({w, h, fps, sound}) -> {frame(bytes), finish()}; finish gives the file as parts for a Blob
//     sound  {rate, channels, data}: an Int16Array, the channels in turn; null: none
//     hold   how pieces that are done are kept: a function from a list of parts to one part (a Blob keeps them off the
//            page's own memory)
// Its colours are said to be sRGB, as a screen has them: a brand's colour comes out as that colour, not a paler one.
// Its transparency is said to be apart from the colour (straight), which is how the pictures have it.

import { box, full, u8, u16, u32, u32s, u64s, join, clock, MATRIX } from "./motion-mp4.js";

const PIECE = 0.5;      // seconds of pictures before their sound
const te = new TextEncoder();
const said = (s) => join([u8(s.length), te.encode(s)]);

export function createMov({ w, h, fps, sound = null, hold = join }) {
  const { scale, frame: ticks } = clock(fps), many = Math.max(1, Math.round(fps * PIECE)), sizes = [], pieces = [], video = [], audio = [];
  let open = [], size = 0, heard = 0;
  const each = sound ? sound.channels * 2 : 0, all = sound ? Math.floor(sound.data.length / sound.channels) : 0;
  const lay = (part, length) => { pieces.push(part); const at = size; size += length; return at; };
  function shut() {
    if (!open.length) return;
    const n = open.length;
    video.push([lay(hold(open), open.reduce((s, b) => s + b.length, 0)), n]);
    open = [];
    if (!sound) return;
    const until = Math.min(all, Math.round((sizes.length * ticks * sound.rate) / scale));
    if (until > heard) { audio.push([lay(pcm(heard, until), (until - heard) * each), until - heard]); heard = until; }
  }
  function pcm(from, to) {
    const part = sound.data.subarray(from * sound.channels, to * sound.channels), out = new Uint8Array(part.length * 2), d = new DataView(out.buffer);
    for (let i = 0; i < part.length; i++) d.setInt16(i * 2, part[i], true);
    return out;
  }
  return {
    frame(bytes) { open.push(bytes); sizes.push(bytes.length); if (open.length >= many) shut(); },
    finish() {
      if (!sizes.length) throw new Error("There is no video to save: not one frame was made.");
      shut();
      const ftyp = box("ftyp", te.encode("qt  "), u32(0x20050300), te.encode("qt  ")), length = sizes.length * ticks;
      const track = (id, kind, name, media, seconds, entry, stts, stsz, chunks, base, wide) => {
        const sets = [];
        chunks.forEach(([, n], i) => { if (!i || n !== chunks[i - 1][1]) sets.push(i + 1, n, 1); });
        const offsets = chunks.map(([at]) => at + base), pic = kind === "vide";
        return box("trak",
          full("tkhd", 0, 3, u32(0, 0, id, 0, Math.round(seconds * scale), 0, 0), u16(0, 0, pic ? 0 : 256, 0), MATRIX, u32(pic ? w * 65536 : 0, pic ? h * 65536 : 0)),
          box("mdia",
            full("mdhd", 0, 0, u32(0, 0, media, Math.round(seconds * media)), u16(0x55c4, 0)),
            full("hdlr", 0, 0, te.encode(`mhlr${kind}`), u32(0, 0, 0), said(name)),
            box("minf",
              pic ? full("vmhd", 0, 1, u16(0x100, 0, 0, 0)) : full("smhd", 0, 0, u16(0, 0)),
              full("hdlr", 0, 0, te.encode("dhlrurl "), u32(0, 0, 0), said("Data")),
              box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1))),
              box("stbl", full("stsd", 0, 0, u32(1), entry), full("stts", 0, 0, u32(1), u32(...stts)), full("stsc", 0, 0, u32(sets.length / 3), u32s(sets)), full("stsz", 0, 0, stsz),
                wide ? full("co64", 0, 0, u32(offsets.length), u64s(offsets)) : full("stco", 0, 0, u32(offsets.length), u32s(offsets))))));
      };
      const movie = (base, wide) => {
        const tracks = [track(1, "vide", "Video", scale, length / scale,
          box("ap4h", u32(0), u16(0, 1, 0, 0), te.encode("OpRn"), u32(0, 1023), u16(w, h), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(32, 0xffff), box("colr", te.encode("nclc"), u16(1, 13, 1)), box("pasp", u32(1, 1))),
          [sizes.length, ticks], join([u32(0, sizes.length), u32s(sizes)]), video, base, wide)];
        if (audio.length) tracks.push(track(2, "soun", "Sound", sound.rate, heard / sound.rate,
          box("sowt", u32(0), u16(0, 1, 0, 0), u32(0), u16(sound.channels, 16, 0, 0), u32(sound.rate * 65536)), [heard, 1], u32(each, heard), audio, base, wide));
        return box("moov", full("mvhd", 0, 0, u32(0, 0, scale, length, 65536), u16(256, 0), u32(0, 0), MATRIX, new Uint8Array(24), u32(tracks.length + 1)), ...tracks);
      };
      let wide = false, moov = movie(0, wide);
      if (ftyp.length + moov.length + 16 + size > 0xffffffff) { wide = true; moov = movie(0, wide); }
      const mdat = wide ? join([u32(1), te.encode("mdat"), u64s([size + 16])]) : join([u32(size + 8), te.encode("mdat")]);
      return [ftyp, movie(ftyp.length + moov.length + mdat.length, wide), mdat, ...pieces];
    },
  };
}
