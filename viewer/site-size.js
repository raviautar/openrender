// The hosted site takes 4.5 MB in one request (Vercel; more is answered 413, in no words of ours), a computer of one's
// own far more. Here is what the pages do about it, before they send:
//   zipLong(body)      -> {body, headers}: text over that (a long CSV, a big paste) goes zipped, a tenth of its size;
//                         the site unzips it (site/lib/supabase/host.mjs)
//   fitMedia(file)     -> the file to upload: itself, or a photo made to fit. Throws an Error in words for one that can't
//   refusal(res, data) -> why a request was refused, in words
import { MOST_HOSTED } from "./import-kinds.js";

const MB = (n) => `${Math.ceil(n / (1 << 20))} MB`;
const MOST_MEDIA = 4 << 20;

// hosted (here and below): () => whether this page is the hosted site's.
const onSite = async () => { const { serverInfo } = await import("./share.js"); return !!(await serverInfo())?.hosted; };
export async function zipLong(body, { hosted = onSite } = {}) {
  const same = { body, headers: {} };
  const size = typeof body === "string" ? body.length : body?.size ?? body?.byteLength ?? 0;
  if (size * (typeof body === "string" ? 3 : 1) <= MOST_HOSTED || typeof CompressionStream !== "function") return same;
  const all = body instanceof Blob ? body : new Blob([body]);
  if (all.size <= MOST_HOSTED || !(await hosted())) return same;
  try {
    const zip = await new Response(all.stream().pipeThrough(new CompressionStream("gzip"))).blob();
    return zip.size < all.size ? { body: zip, headers: { "x-oa-zip": "gzip" } } : same;
  } catch { return same; }
}

export const refusal = (res, data, or = "something went wrong") => data?.error || (res?.status === 413 ? "it's more than the hosted site takes at once (4 MB)" : or);

const open = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => resolve({ img, w: img.naturalWidth || 300, h: img.naturalHeight || 300, done: () => URL.revokeObjectURL(url) });
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("this file doesn't open as a picture")); };
  img.src = url;
});
function drawn(p, side, white) {
  const k = Math.min(1, side / Math.max(p.w, p.h)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(p.w * k)); c.height = Math.max(1, Math.round(p.h * k));
  const g = c.getContext("2d", { willReadFrequently: side < 200 });
  if (white) { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); }
  g.drawImage(p.img, 0, 0, c.width, c.height);
  return c;
}
const out = (c, type, q) => new Promise((resolve) => c.toBlob(resolve, type, q));
function seeThrough(p) {
  const c = drawn(p, 100), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

// p: {img, w, h}, a picture that is open -> a JPEG of at most `max` bytes, or null
export async function asJpeg(p, max) {
  for (const side of [3000, 2000, 1200]) { const b = await out(drawn(p, side, true), "image/jpeg", 0.88); if (b && b.size <= max) return b; }
  return null;
}
// The same, what is see-through kept: a WebP, or a PNG where the browser makes none (Safari).
async function asClear(p, max) {
  for (const side of [3000, 2000, 1200, 800]) { const b = await out(drawn(p, side, false), "image/webp", 0.9); if (b && b.size <= max) return b; }
  return null;
}

// told(words): what was done to it, for a line on the page.
export async function fitMedia(file, { hosted = onSite, told = () => {} } = {}) {
  if (!(file.size > MOST_MEDIA) || !(await hosted())) return file;
  const name = file.name ? `“${file.name.length > 40 ? file.name.slice(0, 38) + "…" : file.name}”` : "It", video = /^video\//.test(file.type) || /\.(mp4|m4v|mov|webm|ogv)$/i.test(file.name || "");
  if (video || /^image\/(gif|svg)/.test(file.type) || !/^image\//.test(file.type)) throw new Error(`${name} is ${MB(file.size)}, and the hosted site takes files of up to 4 MB. ${video ? "A shorter or smaller one goes in" : "A smaller one goes in"}`);
  const p = await open(file);
  try {
    const blob = /^image\/jpe?g/.test(file.type) || !seeThrough(p) ? await asJpeg(p, MOST_MEDIA) : await asClear(p, MOST_MEDIA);
    if (!blob) throw new Error(`${name} is ${MB(file.size)}, and the hosted site takes files of up to 4 MB. A smaller one goes in`);
    told(`${name} was ${MB(file.size)} and went in at ${(blob.size / (1 << 20)).toFixed(1)} MB: the hosted site takes files of up to 4 MB.`);
    const end = { "image/jpeg": ".jpg", "image/webp": ".webp", "image/png": ".png" }[blob.type];
    return new File([blob], (file.name || "picture").replace(/\.[^.]+$/, "") + end, { type: blob.type });
  } finally { p.done(); }
}
