// An MP4 or a MOV read back by its boxes: its tracks, each sample with where it is in the file.
import assert from "node:assert/strict";

const HOLDS = new Set(["moov", "trak", "edts", "mdia", "minf", "dinf", "stbl"]);

// Boxes as {type, body, kids}. What is inside a box has to fill it exactly.
export function boxes(b) {
  const out = [];
  let at = 0;
  while (at < b.length) {
    assert.ok(at + 8 <= b.length, "room for a box's head");
    const d = new DataView(b.buffer, b.byteOffset + at), type = String.fromCharCode(...b.subarray(at + 4, at + 8)), size = d.getUint32(0);
    assert.ok(size >= 8 && at + size <= b.length, `${type} stays inside what holds it`);
    const body = b.subarray(at + 8, at + size), head = { stsd: 8, dref: 8, avc1: 78, mp4a: 28, Opus: 28, sowt: 28 }[type];
    out.push({ type, body, kids: HOLDS.has(type) ? boxes(body) : head ? boxes(body.subarray(head)) : [] });
    at += size;
  }
  assert.equal(at, b.length);
  return out;
}
export const get = (list, path) => path.split("/").reduce((kids, type) => { const hit = kids?.find((k) => k.type === type); return hit && Object.assign([...hit.kids], { body: hit.body }); }, list)?.body;
export const u32 = (b, i) => new DataView(b.buffer, b.byteOffset).getUint32(i);
const i32 = (b, i) => new DataView(b.buffer, b.byteOffset).getInt32(i);
// The numbers of a box that has a version, a count and rows.
const rows = (b, each) => { const n = u32(b, 4); assert.equal(b.length, 8 + n * each * 4); return Array.from({ length: n }, (_, i) => Array.from({ length: each }, (_, k) => i32(b, 8 + (i * each + k) * 4))); };
const spread = (r) => r.flatMap(([n, v]) => Array(n).fill(v));

// A finished file: its tracks, each sample with where it is in the file.
export function readMp4(parts) {
  const file = new Uint8Array(Buffer.concat(parts)), top = boxes(file);
  assert.deepEqual(top.map((b) => b.type), ["ftyp", "moov", "mdat"]);
  const moov = top[1].kids, tracks = moov.filter((k) => k.type === "trak").map((t) => {
    const at = (p) => get(t.kids, p), stbl = "mdia/minf/stbl/", sizes = at(stbl + "stsz"), n = u32(sizes, 8), size = Array.from({ length: n }, (_, i) => u32(sizes, 4) || u32(sizes, 12 + i * 4));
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
