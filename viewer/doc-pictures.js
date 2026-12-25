// Pictures going into a doc, a deck or a whiteboard: only ones every browser shows. A HEIC (an iPhone's photos) or a TIFF opens in Safari alone,
// so where the browser can open it, it goes in as a JPEG or a PNG; where it can't, it isn't added and the person is told,
// instead of a broken picture saved in it. A photo that is more than the server takes goes in as a JPEG that fits.
//
// wordsBeside(clipboardData): a paste of words or cells that has a picture of them too.
// isMedia(file): a picture or a video, also one the computer gives no type for (a HEIC on Windows).
// webPicture(file) -> the file to upload: itself, or the same picture in a format every browser shows. Throws an Error
//   that says what to do when the browser can't open it. most: the bytes this server takes (import-kinds.js mostFor).

const WEB = /^image\/(png|jpe?g|gif|webp|svg\+xml|avif|bmp|x-icon|vnd\.microsoft\.icon)$/i;
const OTHER = { heic: "HEIC", heif: "HEIF", tif: "TIFF", tiff: "TIFF" };
const ending = (f) => (/\.([a-z0-9]+)$/i.exec(f.name || "")?.[1] || "").toLowerCase();
const MOST = 16e6;       // pixels: what a canvas takes on every phone

export const isMedia = (f) => /^(image|video)\//.test(f.type) || (!f.type && ending(f) in OTHER);

// Whether what is pasted has words or cells beside its picture: Excel, PowerPoint and Word put a picture of what was copied
// next to it, and the words win. A picture copied on a web page comes with its <img> alone. data: the paste's clipboardData.
export function wordsBeside(data) {
  const html = data?.getData?.("text/html") || "";
  const body = html.replace(/<!--[\s\S]*?-->/g, "").replace(/^[\s\S]*<body[^>]*>|<\/body>[\s\S]*$/gi, "").replace(/<(style|script|title)\b[\s\S]*?<\/\1>/gi, "");
  return /<(td|th|p|li|span|div|h[1-6])\b/i.test(body) && /[^\s]/.test(body.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, ""));
}

function openPicture(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("not a picture")); };
    img.src = url;
  });
}

function redraw(img, type, side = Infinity) {
  const w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, Math.sqrt(MOST / (w * h)), side / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext("2d");
  if (type === "image/jpeg") { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); }      // a JPEG has no see-through
  g.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((resolve) => c.toBlob(resolve, type, 0.92));
}

// Files on their way up: said when it takes longer than a moment, at once for several or a big one. -> what ends it
export function adding(files, toast) {
  const what = files.length > 1 ? `Adding ${files.length} files…` : files[0].type.startsWith("video/") ? "Adding the video…" : "Adding the picture…";
  let note = null;
  const t = setTimeout(() => { note = toast(what, { ms: 2 ** 31 - 1 }); }, files.length > 1 || files[0].size > 3e6 ? 0 : 700);
  return () => { clearTimeout(t); note?.remove(); };
}

export async function webPicture(file, { open = openPicture, draw = redraw, most = Infinity } = {}) {
  if (!isMedia(file) || /^video\//.test(file.type)) return file;
  const web = WEB.test(file.type), ext = ending(file);
  const cant = () => new Error(web ? "this file doesn't open as a picture" : `this browser can't open ${OTHER[ext] || "this kind of"} pictures. Save it as a JPEG or PNG and add that.`);
  let img;
  try { img = await open(file); } catch { throw cant(); }
  try {
    if (web && !(file.size > most)) return file;
    const big = () => new Error(`this picture is ${Math.ceil(file.size / (1 << 20))} MB, and one can be at most ${Math.floor(most / (1 << 20))} MB here. Save it smaller first`);
    if (/^image\/(gif|svg)/i.test(file.type)) throw big();      // (drawn over, one would stand still and the other lose its lines)
    // A photo stays small as a JPEG; anything else keeps every pixel, and what is see-through, as a PNG.
    const jpeg = web || /^hei[cf]$/.test(ext) || /hei[cf]/i.test(file.type);
    let type = jpeg ? "image/jpeg" : "image/png", blob = web ? null : await draw(img, type);
    if (!web && !blob) throw cant();
    for (const side of [3000, 2000, 1200]) if (!blob || blob.size > most) { type = "image/jpeg"; blob = await draw(img, type, side); }
    if (!blob || blob.size > most) throw big();
    return new File([blob], (file.name || "picture").replace(/\.[^.]+$/, "") + (type === "image/jpeg" ? ".jpg" : ".png"), { type });
  } finally { if (img?.src) URL.revokeObjectURL(img.src); }
}
