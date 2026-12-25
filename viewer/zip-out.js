// A .zip made in the browser from pieces as they come, each stored as it is (pictures don't get smaller by packing).
//   createZip({at}) -> {add(name, bytes), size(), finish() -> [parts for a Blob]}
//   wavOf(buffer) -> a decoded sound's bytes as a .wav, 16 bits
// The plain format, without its 64-bit extension: up to 65,535 files and 4 GB, and add says so past that.

const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function createZip({ at = new Date() } = {}) {
  const parts = [], list = [], enc = new TextEncoder();
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1), date = ((Math.max(1980, at.getFullYear()) - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  let size = 0;
  const put = (b) => { parts.push(b); size += b.byteLength ?? b.size; };
  const head = (sig, fields) => { const n = fields.reduce((a, [, k]) => a + k, 4), v = new DataView(new ArrayBuffer(n)); let p = 4; v.setUint32(0, sig, true); for (const [x, k] of fields) { if (k === 2) v.setUint16(p, x, true); else v.setUint32(p, x, true); p += k; } return new Uint8Array(v.buffer); };
  const common = (f) => [[20, 2], [0x0800, 2], [0, 2], [time, 2], [date, 2], [f.crc, 4], [f.n, 4], [f.n, 4], [f.name.length, 2], [0, 2]];
  return {
    add(name, bytes) {
      if (list.length >= 65535 || size + bytes.length > 3.9e9) throw new Error("that is more than one .zip can hold");
      const f = { name: enc.encode(name), n: bytes.length, crc: crc32(bytes), at: size };
      list.push(f);
      put(head(0x04034b50, common(f)));
      put(f.name);
      put(new Blob([bytes]));                 // out of the page's memory
    },
    size: () => size,
    finish() {
      const from = size;
      for (const f of list) { put(head(0x02014b50, [[20, 2], ...common(f), [0, 2], [0, 2], [0, 2], [0, 4], [f.at, 4]])); put(f.name); }
      put(head(0x06054b50, [[0, 2], [0, 2], [list.length, 2], [list.length, 2], [size - from, 4], [from, 4], [0, 2]]));
      return parts;
    },
  };
}

export function wavOf(b) {
  const ch = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)), n = b.length, k = ch.length, v = new DataView(new ArrayBuffer(44 + n * k * 2)), say = (p, s) => { for (let i = 0; i < s.length; i++) v.setUint8(p + i, s.charCodeAt(i)); };
  say(0, "RIFF"); v.setUint32(4, 36 + n * k * 2, true); say(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, k, true);
  v.setUint32(24, b.sampleRate, true); v.setUint32(28, b.sampleRate * k * 2, true); v.setUint16(32, k * 2, true); v.setUint16(34, 16, true); say(36, "data"); v.setUint32(40, n * k * 2, true);
  for (let i = 0, p = 44; i < n; i++) for (const c of ch) { v.setInt16(p, Math.max(-1, Math.min(1, c[i])) * 32767, true); p += 2; }
  return new Uint8Array(v.buffer);
}
