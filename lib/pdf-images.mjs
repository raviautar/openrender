// A PDF made of pictures, one per page at the picture's own size (96 px to the inch). PNGs only: their pixels go in
// as they are when they have no alpha (the PNG's own compressed rows, with PDF's PNG predictor), and are taken apart
// into colour and a soft mask when they have one. No dependencies. Used for a design exported as one PDF
// (lib/export.mjs), a page per design page.

import zlib from "node:zlib";

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// {w, h, colorType, depth, idat} of a PNG; throws on anything else.
export function readPng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIG)) throw new Error("not a PNG");
  let p = 8, w = 0, h = 0, depth = 0, colorType = 0, interlace = 0;
  const idat = [];
  while (p + 8 <= buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("latin1", p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; colorType = data[9]; interlace = data[12]; }
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  if (!w || !h || !idat.length) throw new Error("a PNG without pixels");
  if (depth !== 8 || interlace) throw new Error("only 8-bit, non-interlaced PNGs");
  if (![0, 2, 4, 6].includes(colorType)) throw new Error("only grey or RGB PNGs, with or without alpha");
  return { w, h, colorType, depth, idat: Buffer.concat(idat) };
}

// The PNG's rows, unfiltered: w * channels bytes each.
export function unfilter(raw, w, h, ch) {
  const stride = w * ch, out = Buffer.alloc(stride * h);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[p++], row = y * stride, prev = row - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? out[row + x - ch] : 0, b = y ? out[prev + x] : 0, c = x >= ch && y ? out[prev + x - ch] : 0;
      let v = raw[p++];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[row + x] = v & 255;
    }
  }
  return out;
}

// One image XObject (and its soft mask): {dict, data, mask?: {dict, data}}.
function imageOf(png) {
  const { w, h, colorType, idat } = png;
  const grey = colorType === 0 || colorType === 4, alpha = colorType === 4 || colorType === 6;
  const colors = grey ? 1 : 3, space = grey ? "/DeviceGray" : "/DeviceRGB";
  if (!alpha) {
    return { dict: `/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace ${space} /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors ${colors} /BitsPerComponent 8 /Columns ${w} >>`, data: idat };
  }
  const ch = colors + 1, px = unfilter(zlib.inflateSync(idat), w, h, ch);
  const col = Buffer.alloc(w * h * colors), a = Buffer.alloc(w * h);
  for (let i = 0, j = 0, k = 0; i < px.length; i += ch) {
    for (let c = 0; c < colors; c++) col[j++] = px[i + c];
    a[k++] = px[i + colors];
  }
  return {
    dict: `/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace ${space} /BitsPerComponent 8 /Filter /FlateDecode`,
    data: zlib.deflateSync(col),
    mask: { dict: `/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, data: zlib.deflateSync(a) },
  };
}

// pages: [{png: Buffer, scale?}] -> the PDF, as a Buffer. scale: the picture's pixels to one of the page's (a sharper
// picture, the page as big as before). title: the document's title.
export function pdfOfPngs(pages, { title = "" } = {}) {
  if (!pages.length) throw new Error("no pages");
  const objs = [];                       // [index] -> Buffer of the object's body
  const add = (body) => { objs.push(body); return objs.length; };
  const stream = (dict, data) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`, "latin1"), data, Buffer.from("\nendstream", "latin1")]);
  const pagesRef = 2;
  objs.push(null, null);                // 1: catalog, 2: pages, filled in below
  const kids = [];
  for (const { png, scale = 1 } of pages) {
    const p = readPng(png), img = imageOf(p);
    const maskRef = img.mask ? add(stream(img.mask.dict, img.mask.data)) : 0;
    const imgRef = add(stream(img.dict + (maskRef ? ` /SMask ${maskRef} 0 R` : ""), img.data));
    // 96 px to the inch: a pixel is 0.75 pt.
    const W = +((p.w * 0.75) / scale).toFixed(2), H = +((p.h * 0.75) / scale).toFixed(2);
    const content = Buffer.from(`q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`, "latin1");
    const contentRef = add(stream("", content));
    kids.push(add(Buffer.from(`<< /Type /Page /Parent ${pagesRef} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${imgRef} 0 R >> >> /Contents ${contentRef} 0 R >>`, "latin1")));
  }
  return pdfFile(objs, kids, title);
}

// The file: objs[0] and objs[1] are the catalog and the list of pages, made here; kids: the pages' numbers, in order.
export function pdfFile(objs, kids, title = "") {
  const add = (body) => { objs.push(body); return objs.length; }, pagesRef = 2;
  objs[0] = Buffer.from(`<< /Type /Catalog /Pages ${pagesRef} 0 R >>`, "latin1");
  objs[1] = Buffer.from(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`, "latin1");
  // Plain letters as they are, anything else as UTF-16: "Plan für Köln" isn't "Plan f?r K?ln".
  const text = (s) => (/^[\x20-\x7e]*$/.test(s) ? `(${s.replace(/[\\()]/g, (c) => "\\" + c)})` : `<feff${[...Buffer.from(s, "utf16le").swap16()].map((b) => b.toString(16).padStart(2, "0")).join("")}>`);
  const infoRef = add(Buffer.from(`<< /Producer (OpenRender) /Title ${text(String(title))} >>`, "latin1"));
  const parts = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  let at = parts[0].length;
  const offsets = [];
  objs.forEach((body, i) => {
    offsets.push(at);
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, "latin1"), body, Buffer.from("\nendobj\n", "latin1")]);
    parts.push(b);
    at += b.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${infoRef} 0 R >>\nstartxref\n${at}\n%%EOF\n`, "latin1"));
  return Buffer.concat(parts);
}
