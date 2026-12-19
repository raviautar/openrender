// Pictures going into a doc: only ones every browser shows. A HEIC (an iPhone's photos) or a TIFF opens in Safari alone,
// so where the browser can open it, it goes in as a JPEG or a PNG; where it can't, it isn't added and the person is told,
// instead of a broken picture saved in the doc.
//
// isMedia(file): a picture or a video, also one the computer gives no type for (a HEIC on Windows).
// webPicture(file) -> the file to upload: itself, or the same picture in a format every browser shows. Throws an Error
//   that says what to do when the browser can't open it.

const WEB = /^image\/(png|jpe?g|gif|webp|svg\+xml|avif|bmp|x-icon|vnd\.microsoft\.icon)$/i;
const OTHER = { heic: "HEIC", heif: "HEIF", tif: "TIFF", tiff: "TIFF" };
const ending = (f) => (/\.([a-z0-9]+)$/i.exec(f.name || "")?.[1] || "").toLowerCase();
const MOST = 16e6;       // pixels: what a canvas takes on every phone

export const isMedia = (f) => /^(image|video)\//.test(f.type) || (!f.type && ending(f) in OTHER);

function openPicture(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("not a picture")); };
    img.src = url;
  });
}

function redraw(img, type) {
  const w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, Math.sqrt(MOST / (w * h)));
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return new Promise((resolve) => c.toBlob(resolve, type, 0.92));
}

export async function webPicture(file, { open = openPicture, draw = redraw } = {}) {
  if (!isMedia(file) || /^video\//.test(file.type)) return file;
  const web = WEB.test(file.type), ext = ending(file);
  const cant = () => new Error(web ? "this file doesn't open as a picture" : `this browser can't open ${OTHER[ext] || "this kind of"} pictures. Save it as a JPEG or PNG and add that.`);
  let img;
  try { img = await open(file); } catch { throw cant(); }
  try {
    if (web) return file;
    // A photo stays small as a JPEG; anything else keeps every pixel, and what is see-through, as a PNG.
    const jpeg = /^hei[cf]$/.test(ext) || /hei[cf]/i.test(file.type), type = jpeg ? "image/jpeg" : "image/png";
    const blob = await draw(img, type);
    if (!blob) throw cant();
    return new File([blob], (file.name || "picture").replace(/\.[^.]+$/, "") + (jpeg ? ".jpg" : ".png"), { type });
  } finally { if (img?.src) URL.revokeObjectURL(img.src); }
}
