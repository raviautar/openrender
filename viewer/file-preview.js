// OpenRender: a small picture of a file a render keeps, made in the page: previewOf(blob) -> a JPEG of at most 320 px on
// its longer side, or null when there is none to make. The file may come from anybody, so one that would take too much
// memory to draw is left alone, by the size it says it has before anything draws it.

const SIDE = 320, PIXELS = 60e6, HEAD = 256 * 1024;

// The width and height a PNG, GIF, WebP or JPEG gives in its first bytes, or null.
export function sizeIn(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), at = (i, s) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (b.length >= 30) {
    if (at(1, "PNG")) return [v.getUint32(16), v.getUint32(20)];
    if (at(0, "GIF8")) return [v.getUint16(6, true), v.getUint16(8, true)];
    if (at(8, "WEBPVP8X")) return [1 + (v.getUint32(24, true) & 0xffffff), 1 + (v.getUint32(26, true) >>> 8)];
    if (at(8, "WEBPVP8L")) { const n = v.getUint32(21, true); return [1 + (n & 0x3fff), 1 + ((n >> 14) & 0x3fff)]; }
    if (at(8, "WEBPVP8 ")) return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
  }
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 <= b.length && b[i] === 0xff;) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [v.getUint16(i + 7), v.getUint16(i + 5)];
    i += m === 0xff ? 1 : 2 + v.getUint16(i + 2);
  }
  return null;
}

export async function previewOf(blob) {
  if (/svg/i.test(blob.type)) return null;
  let pic = null;
  try {
    const said = sizeIn(new Uint8Array(await blob.slice(0, HEAD).arrayBuffer()));
    if (said && said[0] * said[1] > PIXELS) return null;
    pic = await createImageBitmap(blob, { imageOrientation: "from-image" });
    if (pic.width * pic.height > PIXELS) return null;
    const k = Math.min(1, SIDE / Math.max(pic.width, pic.height)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(pic.width * k));
    c.height = Math.max(1, Math.round(pic.height * k));
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(pic, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, "image/jpeg", 0.8));
  } catch { return null; } finally { pic?.close?.(); }
}
