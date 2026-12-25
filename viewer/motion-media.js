// OpenRender motion: the person's own pictures, videos and sounds, put with the animation as assets/<hash>.<type>. What a
// file is comes from its first bytes, never from its name.

import { pictureType, altFrom } from "./pictures.js";
import { webPicture } from "./doc-pictures.js";
import { mostFor, fitsHere } from "./import-kinds.js";
import { mediaType } from "./motion-edit.js";

export const ACCEPT_PICTURES = "image/png,image/jpeg,image/gif,image/webp,image/svg+xml,image/avif,video/mp4,video/quicktime,video/webm,.png,.jpg,.jpeg,.gif,.webp,.svg,.avif,.mp4,.mov,.m4v,.webm";
export const ACCEPT_SOUNDS = "audio/*,video/mp4,video/quicktime,video/webm,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.mp4,.mov,.webm";
const MAX = 50 << 20;

const MIME = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", m4a: "audio/mp4", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", flac: "audio/flac", aac: "audio/aac" };
export const mimeOf = (src) => MIME[/\.(\w+)$/.exec(src)?.[1]?.toLowerCase()] || "application/octet-stream";

const seen = (tag, blob, ready) => new Promise((resolve, reject) => {
  const el = document.createElement(tag), url = URL.createObjectURL(blob), done = (fn) => () => { clearTimeout(slow); const r = fn(); el.removeAttribute("src"); URL.revokeObjectURL(url); return r; };
  const slow = setTimeout(done(() => reject(new Error("unreadable"))), 20000);
  el[ready] = done(() => resolve(tag === "img" ? { w: el.naturalWidth || 300, h: el.naturalHeight || 300 } : { w: el.videoWidth || 0, h: el.videoHeight || 0, seconds: Number.isFinite(el.duration) ? el.duration : null }));
  el.onerror = done(() => reject(new Error("unreadable")));
  if (tag !== "img") { el.preload = "metadata"; el.muted = true; }
  el.src = url;
});

// seconds: how long it is, for a file that doesn't say (a browser's own recording).
// Stored with the animation -> {kind: "image" | "video" | "sound", src, name, w, h, seconds, alt}. Throws a plain message.
export async function storeMedia(id, file, { sound = false, seconds = null } = {}) {
  const name = file.name ? `“${file.name.length > 40 ? `${file.name.slice(0, 38)}…` : file.name}”` : "That file";
  if (file.size > MAX) throw new Error(`${name} is ${Math.ceil(file.size / (1 << 20))} MB; a file can be at most ${MAX >> 20} MB`);
  // (the hosted site takes 4 MB: a photo is made to fit, anything else says so)
  const most = await mostFor(file);
  try { if (file.size > most && /^image\//.test(file.type)) file = await webPicture(file, { most }); await fitsHere(file); } catch (e) { throw new Error(`Couldn't add ${name}: ${e.message}`); }
  const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer()), pic = sound ? null : pictureType(head), type = pic || mediaType(head);
  if (!type) throw new Error(`${name} isn't a ${sound ? "sound" : "picture, video or sound"} OpenRender can use`);
  const buf = await file.arrayBuffer(), blob = new Blob([buf], { type: MIME[type] });
  let info;
  // (a sound dropped on the animation, not picked with Add > Sound, is a sound all the same: its advice is a sound's)
  const heard = sound || /^(m4a|mp3|wav|ogg|flac|aac)$/.test(type);
  try { info = pic ? await seen("img", blob, "onload") : await seen("video", blob, "onloadedmetadata"); } catch { throw new Error(`This browser can't read ${name}. ${pic ? "Save it again as PNG or JPEG" : heard ? "Save it as MP3, M4A or WAV" : "Save it as MP4 with H.264"}`); }
  const hash = crypto.subtle ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("") : `file-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const src = `assets/${hash}.${type}`, res = await fetch(`/api/artifacts/${encodeURIComponent(id)}/files/${src}`, { method: "PUT", body: buf, headers: { "content-type": "application/octet-stream" } });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `couldn't save it (${res.status})`);
  return { kind: pic ? "image" : !sound && info.w > 0 ? "video" : "sound", src, name: String(file.name || "").replace(/\.[^.]+$/, "").slice(0, 120), alt: altFrom(file.name), ...info, seconds: info.seconds ?? seconds };
}
