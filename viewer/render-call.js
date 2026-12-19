// OpenRender: how the page calls a render's runtime on the server (lib/runtime.mjs), and what it says when that doesn't
// work. Used by render-host.js, render-files.js, files-panel.js, and where a menu or a toast counts files.

import { store } from "./ui.js";

// This page, so a change it made itself isn't told to its own render again.
export const CLIENT = Math.random().toString(36).slice(2, 12);

// An error in words a render may show: code and message are the server's or ours.
export class Refusal extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

// Words that aren't ours. A name (a title, an agent, a server, a tool, a file) loses quote marks, line breaks and every
// character that hides or reorders text.
export const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\u2028\u2029\u115f\u1160\u3164\uffa0\u2800\u034f\ufe00-\ufe0f]/u;
export const clean = (v, n = 80) => {
  const t = String(v ?? "").replace(new RegExp(HIDDEN, "gu"), " ").replace(/["“”„‟«»‹›‘’'`]/g, "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

export const visitorHeader = () => { const v = store("oa-visitor"); return v ? { "x-openrender-visitor": v } : {}; };
export const runtimeUrl = (id, path) => `/api/artifacts/${encodeURIComponent(id)}/runtime${path}`;
export const SILENT = "OpenRender can't be reached. Check that it's running, then try again.";
export function refusalOf(status, body) {
  if (status === 404 && body?.gone) return new Refusal("gone", "This render was deleted.");
  if (status === 404 && !body?.code) return new Refusal("not_here", "This works only in OpenRender on your own computer.");
  return new Refusal(body?.code || "failed", (body?.code && body.error) || "That didn't work. Try again.");
}

// body: an object goes as JSON, a Blob as its bytes.
export async function call(id, method, path, body, signal) {
  const headers = visitorHeader(), raw = body instanceof Blob;
  if (body !== undefined) headers["content-type"] = raw ? "application/octet-stream" : "application/json";
  let res;
  try { res = await fetch(runtimeUrl(id, path), { method, headers, signal, ...(body !== undefined ? { body: raw ? body : JSON.stringify(body) } : {}) }); } catch (e) {
    throw e?.name === "AbortError" ? new Refusal("cancelled", "It was cancelled.") : new Refusal("failed", SILENT);
  }
  if (res.ok) return res;
  let j = null;
  try { j = await res.json(); } catch {}
  throw refusalOf(res.status, j);
}
export const callJson = async (...a) => (await call(...a)).json();

// What the server says a render saved, keeps and may do, or {error} in words.
export const runtimeInfo = (id) => callJson(id, "GET", "").catch((e) => ({ error: e.code === "not_here" ? e.message : "This didn't load. Close it and try again." }));
// Its files, counted over everybody: the person's own, the shared ones and what visitors keep for themselves.
export const keptCount = (f) => ["personal", "shared", "visitors"].reduce((n, k) => n + (f?.[k]?.files || 0), 0);
export const many = (n, one, more = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;
// 1572864 -> "1.5 MB", counted as the server counts its limits. up: a size over a limit never reads as the limit itself.
export function sizeWords(n, { up = false } = {}) {
  const [unit, name] = n >= 2 ** 30 ? [2 ** 30, "GB"] : n >= 2 ** 20 ? [2 ** 20, "MB"] : n >= 1024 ? [1024, "KB"] : [1, n === 1 ? "byte" : "bytes"];
  const step = n / unit >= 100 ? 1 : 10;
  return `${(up ? Math.ceil((n / unit) * step) : Math.floor((n / unit) * step + 0.01)) / step} ${name}`;
}
// What a duplicate says of the files, from its answer {copied, left, error?}; nothing when there were none.
export function copiedWords(f) {
  if (!f || !(f.copied || f.left)) return "";
  if (f.error) return f.error;
  if (!f.copied) return f.left === 1 ? "The file it keeps stays with the original." : `The ${many(f.left, "file")} it keeps stay with the original.`;
  return `${many(f.copied, "shared file")} came along.${f.left ? ` Your own ${f.left} ${f.left === 1 ? "stays" : "stay"} with the original.` : ""}`;
}
