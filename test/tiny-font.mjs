// A font made by hand, for test/letters.test.mjs and the tools that draw a logo's words.

import zlib from "node:zlib";

// A font of five letters, made here: A (a triangle), V, o (a round one, no point of it on the line but by halves),
// é (o and an accent put together) and f; A and V stand 200 closer, and f with a second f is one glyph of its own.
// swap: tables to put in place of its own, by name.
export function tinyFont({ em = 1000, kern = true, swap = {} } = {}) {
  const u16 = (...v) => Buffer.concat(v.map((x) => { const b = Buffer.alloc(2); b.writeUInt16BE(x & 0xffff); return b; }));
  const u32 = (...v) => Buffer.concat(v.map((x) => { const b = Buffer.alloc(4); b.writeUInt32BE(x >>> 0); return b; }));
  const simple = (contours) => {
    const all = contours.flat(), ends = []; let n = -1; for (const c of contours) ends.push(n += c.length);
    let px = 0, py = 0; const xs = [], ys = [];
    for (const [x, y] of all) { xs.push(x - px); ys.push(y - py); px = x; py = y; }
    return Buffer.concat([u16(contours.length, 0, 0, 1000, 1000), u16(...ends), u16(0), Buffer.from(all.map(([, , on]) => (on === 0 ? 0 : 1))), u16(...xs), u16(...ys)]);
  };
  const o = simple([[[0, 0, 0], [500, 0, 0], [500, 500, 0], [0, 500, 0]]]);
  const glyphs = [
    Buffer.alloc(0),                                                             // 0: what isn't there
    simple([[[0, 0], [300, 700], [600, 0]]]),                                    // 1: A
    simple([[[0, 700], [600, 700], [300, 0]]]),                                  // 2: V
    o,                                                                           // 3: o
    Buffer.concat([u16(-1, 0, 0, 1000, 1000), u16(0x23, 3, 0, 0), u16(0x03, 5, 100, 600)]),   // 4: é, o and the accent
    simple([[[0, 0], [100, 0], [100, 100]]]),                                    // 5: the accent
    simple([[[0, 0], [0, 700], [200, 700]]]),                                    // 6: f
    simple([[[0, 0], [0, 700], [450, 700]]]),                                    // 7: ff
    Buffer.alloc(0),                                                             // 8: a space
  ];
  const wide = [500, 600, 600, 500, 500, 100, 250, 480, 300];
  const even = glyphs.map((g) => (g.length % 2 ? Buffer.concat([g, Buffer.alloc(1)]) : g));
  let at = 0; const loca = [0]; for (const g of even) loca.push(at += g.length);
  const codes = [[0x20, 8], [0x41, 1], [0x56, 2], [0x66, 6], [0x6f, 3], [0xe9, 4]];
  const segs = [...codes, [0xffff, 0]], n = segs.length;
  const form4 = Buffer.concat([u16(4, 16 + n * 8, 0, n * 2, 0, 0, 0), u16(...segs.map(([c]) => c)), u16(0), u16(...segs.map(([c]) => c)), u16(...segs.map(([c, g]) => (c === 0xffff ? 1 : g - c))), u16(...segs.map(() => 0))]);
  // GSUB: one script, the feature liga, one lookup: f f -> ff
  const gsub = Buffer.concat([
    u16(1, 0, 10, 30, 44),
    u16(1), Buffer.from("latn"), u16(8), u16(4, 0), u16(0, 0xffff, 1, 0),        // 10: scripts, up to 30
    u16(1), Buffer.from("liga"), u16(8), u16(0, 1, 0),                           // 30: features
    u16(1, 4), u16(4, 0, 1, 8), u16(1, 8, 1, 14), u16(1, 1, 6), u16(1, 4), u16(7, 2, 6),
  ]);
  const tables = {
    GSUB: gsub, cmap: Buffer.concat([u16(0, 1, 3, 1), u32(12), form4]), glyf: Buffer.concat(even),
    head: Buffer.concat([u32(0x10000, 0x10000, 0, 0x5f0f3cf5), u16(0, em), Buffer.alloc(16), u16(0, 0, 1000, 1000, 0, 8, 2, 1, 0)]),
    hhea: Buffer.concat([u32(0x10000), u16(800, -200, 0), Buffer.alloc(24), u16(glyphs.length)]),
    hmtx: u16(...wide.flatMap((w) => [w, 0])),
    ...(kern ? { kern: Buffer.concat([u16(0, 1, 0, 20, 1, 1, 6, 0, 0), u16(1, 2, -200)]) } : {}),
    loca: u32(...loca), maxp: Buffer.concat([u32(0x10000), u16(glyphs.length)]), ...swap,
  };
  const names = Object.keys(tables).sort(), dir = [], parts = [];
  let p = 12 + names.length * 16;
  for (const k of names) { const b = tables[k]; dir.push(Buffer.from(k), u32(0, p, b.length)); parts.push(b, Buffer.alloc((4 - b.length % 4) % 4)); p += b.length + (4 - b.length % 4) % 4; }
  return Buffer.concat([Buffer.from([0, 1, 0, 0]), u16(names.length, 0, 0, 0), ...dir, ...parts]);
}
export const woffOf = (ttf) => {
  const n = ttf.readUInt16BE(4), dir = [], parts = []; let at = 44 + n * 20;
  for (let i = 0; i < n; i++) {
    const p = 12 + i * 16, b = ttf.subarray(ttf.readUInt32BE(p + 8), ttf.readUInt32BE(p + 8) + ttf.readUInt32BE(p + 12)), z = zlib.deflateSync(b), use = z.length < b.length ? z : b;
    const e = Buffer.alloc(20); ttf.copy(e, 0, p, p + 4); e.writeUInt32BE(at, 4); e.writeUInt32BE(use.length, 8); e.writeUInt32BE(b.length, 12); dir.push(e); parts.push(use); at += use.length;
  }
  const head = Buffer.alloc(44); head.write("wOFF"); head.writeUInt16BE(n, 12);
  return Buffer.concat([head, ...dir, ...parts]);
};
