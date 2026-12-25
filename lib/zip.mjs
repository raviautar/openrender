// OpenRender: a small zip writer and reader, for the Word (.docx) and PowerPoint (.pptx) files and the zip of
// slide pictures. No dependencies beyond Node's own zlib.
//
// zip(files, {deflate}) writes each entry stored, or deflated when that makes it smaller and deflate is on (text
// parts shrink a lot; pictures are already compressed). unzip() reads both back, checking every CRC-32.

import zlib from "node:zlib";

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

// (Node's own when it has one, 22.2 and later: ten times as fast on a big part)
export function crc32(buf) {
  if (zlib.crc32) return zlib.crc32(typeof buf === "string" ? Buffer.from(buf) : buf) >>> 0;
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

// files: [{name, data: Buffer | string}] -> a zip as a Buffer.
export function zip(files, when = new Date(), { deflate = false } = {}) {
  if (when && !(when instanceof Date)) { ({ deflate = false } = when); when = new Date(); }
  const { time, date } = dosTime(when || new Date());
  const locals = [], centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), "utf8");
    const crc = crc32(data);
    let body = data, method = 0;
    if (deflate && data.length > 64) {
      const z = zlib.deflateRawSync(data, { level: 6 });
      if (z.length < data.length) { body = z; method = 8; }
    }
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);            // version needed
    local.writeUInt16LE(0x0800, 6);        // names in UTF-8
    local.writeUInt16LE(method, 8);        // 0 stored, 8 deflated
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, body);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);          // made by
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);          // extra
    central.writeUInt16LE(0, 32);          // comment
    central.writeUInt16LE(0, 34);          // disk
    central.writeUInt16LE(0, 36);          // internal attributes
    central.writeUInt32LE(0, 38);          // external attributes
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + body.length;
  }
  const cdSize = centrals.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, ...centrals, end]);
}

// Read a zip we wrote back: {name: Buffer}. Stored and deflated entries; each CRC is checked.
export function unzip(buf) {
  const out = {};
  let p = 0;
  while (p + 30 <= buf.length && buf.readUInt32LE(p) === 0x04034b50) {
    const method = buf.readUInt16LE(p + 8);
    const crc = buf.readUInt32LE(p + 14);
    const size = buf.readUInt32LE(p + 18);
    const nlen = buf.readUInt16LE(p + 26), elen = buf.readUInt16LE(p + 28);
    const name = buf.slice(p + 30, p + 30 + nlen).toString("utf8");
    const raw = buf.slice(p + 30 + nlen + elen, p + 30 + nlen + elen + size);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = zlib.inflateRawSync(raw);
    else throw new Error(`${name} uses compression method ${method}`);
    if (crc32(data) !== crc) throw new Error(`${name} has a wrong CRC`);
    out[name] = data;
    p += 30 + nlen + elen + size;
  }
  return out;
}

// The stored-only reader the Word tests use: a compressed entry is an error there.
export function unzipStored(buf) {
  let p = 0;
  while (p + 30 <= buf.length && buf.readUInt32LE(p) === 0x04034b50) {
    if (buf.readUInt16LE(p + 8) !== 0) throw new Error(`${buf.slice(p + 30, p + 30 + buf.readUInt16LE(p + 26)).toString("utf8")} is compressed`);
    p += 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28) + buf.readUInt32LE(p + 18);
  }
  return unzip(buf);
}

// What a zip from anywhere may unpack to: a few hundred KB can hold gigabytes of nothing. max: all of it; one: a file in it;
// files: how many; times: how many times its own size, once that is more than EASY (text and empty cells pack well, and
// a small file can't hurt).
export const ZIP_LIMITS = { max: 300 << 20, one: 50 << 20, files: 5000, times: 100 };
const EASY = 10 << 20;
// A zip refused for what it would unpack to, not for being damaged.
export class ZipTooBig extends Error {}
const mb = (n) => `${n < 10485760 ? Math.ceil(n / 104857.6) / 10 : Math.ceil(n / 1048576)} MB`;

// Where a zip's list of what it holds ends, or -1. isCut(buf): it starts as a zip and has no such end, as a download or a
// copy that stopped halfway hasn't.
function endOf(buf) {
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 22 - 65536; i--) if (buf.readUInt32LE(i) === 0x06054b50) return i;
  return -1;
}
export const isCut = (buf) => buf.length > 3 && buf.readUInt32LE(0) === 0x04034b50 && endOf(buf) < 0;

// A zip from anywhere (Finder, Windows, Excel, another tool), by its own list of what it holds: [{name, size, read()}],
// folders left out; read() gives a file's bytes, stored or deflated, its CRC checked. What the list says is checked
// against the limits before anything is unpacked, and as a list can lie, a file that unpacks to more than it says there
// is stopped at that point. Throws Error with a plain message, ZipTooBig for a limit.
export function openZip(buf, limits = {}) {
  const { max, one, files, times } = { ...ZIP_LIMITS, ...limits };
  const broken = (why = "the .zip is damaged") => new Error(why);
  const big = (why) => new ZipTooBig(why);
  const end = endOf(buf);
  if (end < 0) throw broken(isCut(buf) ? "the file stops halfway, its end is missing. Download or copy it again, then bring it in" : "this isn't a .zip file");
  const n = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16), total = 0;
  if (n === 0xffff || p === 0xffffffff) throw big("this .zip is too big to read");
  const out = [];
  for (let k = 0; k < n; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw broken();
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30);
    const from = p + 46 + nlen, next = from + elen + buf.readUInt16LE(p + 32);
    if (next > buf.length) throw broken();
    const name = buf.toString("utf8", p + 46, from).replace(/\\/g, "/");
    // Sizes that are in an extra field, as some programs always write them (zip64).
    const wide = [buf.readUInt32LE(p + 24), buf.readUInt32LE(p + 20), buf.readUInt32LE(p + 42)];
    if (wide.includes(0xffffffff)) {
      let x = from;
      while (x + 4 <= from + elen && buf.readUInt16LE(x) !== 1) x += 4 + buf.readUInt16LE(x + 2);
      const stop = Math.min(from + elen, x + 4 + (x + 4 <= from + elen ? buf.readUInt16LE(x + 2) : 0));
      x += 4;
      for (let i = 0; i < 3; i++) if (wide[i] === 0xffffffff) { if (x + 8 > stop) throw broken(); wide[i] = Number(buf.readBigUInt64LE(x)); x += 8; }
    }
    const [size, packed, at] = wide;
    p = next;
    if (name.endsWith("/")) continue;
    if (out.length >= files) throw big(`it holds more than ${files.toLocaleString("en-US")} files`);
    if (flags & 1) throw broken("this .zip has a password");
    if (method !== 0 && method !== 8) throw broken(`${name} is packed in a way OpenRender can't read`);
    if (size > one) throw big(`${name.slice(0, 200)} is ${mb(size)} unpacked, and a file in it can be at most ${mb(one)}`);
    total += size;
    out.push({ name, size, read: () => {
      if (at + 30 > buf.length || buf.readUInt32LE(at) !== 0x04034b50) throw broken();
      const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
      if (start + packed > buf.length) throw broken();
      const raw = buf.subarray(start, start + packed);
      let data;
      if (method === 0) data = Buffer.from(raw);
      else try { data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, size) }); } catch { throw broken(); }
      if (data.length !== size || crc32(data) !== crc) throw broken();
      return data;
    } });
  }
  if (total > max) throw big(`it unpacks to ${mb(total)}, and can be at most ${mb(max)}`);
  if (total > EASY && total > buf.length * times) throw big(`it unpacks to ${mb(total)}, ${Math.round(total / buf.length).toLocaleString("en-US")} times its own size, and more than ${times} times isn't opened`);
  return out;
}

// All of it at once: [{name, data}].
export const readZip = (buf, limits) => openZip(buf, limits).map((f) => ({ name: f.name, data: f.read() }));
