// The file pass: how a signed-in person's boards get their own pictures, fonts and scripts on the hosted site.
//
// A design's boards run in sandboxed frames (no allow-same-origin), so what a board loads goes out from an opaque
// origin and the browser leaves the SameSite=Lax session cookie off. The site then sets this second cookie while the
// person is signed in: "<user id>.<expiry>.<signature>", HttpOnly, Secure, SameSite=None, Path=/, for 12 hours.
// It only ever opens GET and HEAD of what a board loads (PASS_PATH), for renders that person owns (hosted.ts checks the
// owner), and the signature is an HMAC with a key derived from the server's own secret, so nobody can make one.
//
// A browser sends no cookie at all with a sandboxed frame's fonts. So in the HTML and CSS a frame is sent, each address
// of a font file of the site gets a key of its own (?k=), signed the same way: it opens that one file, for 12 hours.
// Web Crypto only, so it runs in the proxy and in route handlers alike.

export const FILE_PASS = "or_files";
export const PASS_HOURS = 12;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const enc = new TextEncoder();

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

let keyFor = null;   // [secret, CryptoKey]
async function key(secret) {
  if (keyFor && keyFor[0] === secret) return keyFor[1];
  // A key of its own, derived from the secret: the secret itself never signs anything here.
  const base = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const derived = await crypto.subtle.sign("HMAC", base, enc.encode("openrender file pass v1"));
  const k = await crypto.subtle.importKey("raw", derived, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  keyFor = [secret, k];
  return k;
}

const sign = async (secret, text) => b64url(await crypto.subtle.sign("HMAC", await key(secret), enc.encode(text)));

// A pass for this person, good for PASS_HOURS from now.
export async function makePass(secret, userId, now = Date.now()) {
  if (!secret || !UUID.test(userId || "")) return null;
  const exp = Math.floor(now / 1000) + PASS_HOURS * 3600;
  return `${userId}.${exp}.${await sign(secret, `${userId}.${exp}`)}`;
}

// Whose pass this is and until when, or null when it's malformed, forged or out of date.
export const readPass = (secret, value, now = Date.now()) => readSigned(secret, value, now, (body) => body);

async function readSigned(secret, value, now, textOf) {
  if (!secret || typeof value !== "string" || value.length > 200) return null;
  const m = /^([0-9a-f-]{36})\.(\d{9,11})\.([A-Za-z0-9_-]{43})$/.exec(value);
  if (!m || !UUID.test(m[1])) return null;
  const exp = Number(m[2]);
  if (exp * 1000 <= now) return null;
  const want = await sign(secret, textOf(`${m[1]}.${m[2]}`));
  // Compared in full, whatever differs first.
  let diff = want.length ^ m[3].length;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ (m[3].charCodeAt(i) || 0);
  return diff === 0 ? { userId: m[1], exp } : null;
}

// The paths a pass opens, with the render's id: a render's files, a version's files, a dashboard's blobs, and the
// tokens.css of a design system that a board uses. Never the page or the rest of the API.
export const PASS_PATH = /^\/(?:a\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})\/(?:files\/|v\/[A-Za-z0-9_-]{1,40}\/files\/|_blob\/)|api\/artifacts\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})\/ds\/tokens\.css$)/;
// An upload named by its own id alone: it's looked for in that person's renders only (host.mjs).
export const PASS_BLOB = /^\/_blob\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

// ---------- fonts

const FONT_PATH = /^\/a\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/(?:files|v\/[A-Za-z0-9_-]{1,40}\/files)\/.+\.(?:woff2?|ttf|otf)$/i;

export async function makeFontKey(secret, userId, pathname, now = Date.now()) {
  if (!secret || !UUID.test(userId || "") || !FONT_PATH.test(pathname)) return null;
  const exp = Math.floor(now / 1000) + PASS_HOURS * 3600;
  return `${userId}.${exp}.${await sign(secret, `font ${userId}.${exp}.${pathname}`)}`;
}

// Whose font file this is, when the key was made for this very path.
export async function readFontKey(secret, value, pathname, now = Date.now()) {
  if (!FONT_PATH.test(pathname)) return null;
  return readSigned(secret, value, now, (body) => `font ${body}.${pathname}`);
}

// HTML or CSS with a key on each font address in it that is a render's file here. base: the document's own address.
const FONT_URL = /url\(\s*(["']?)([^"'()\r\n]+?\.(?:woff2?|ttf|otf))(\?[^"'()#\s]*)?(#[^"'()\s]*)?\1\s*\)/gi;
export async function withFontKeys(secret, userId, text, base, now = Date.now()) {
  const keys = new Map();
  const pathOf = (u) => { try { const at = new URL(u, base); return at.origin === new URL(base).origin ? at.pathname : null; } catch { return null; } };
  for (const m of text.matchAll(FONT_URL)) {
    const p = pathOf(m[2]);
    if (p && !keys.has(p)) keys.set(p, await makeFontKey(secret, userId, p, now));
  }
  if (![...keys.values()].some(Boolean)) return text;
  return text.replace(FONT_URL, (all, q, u, query, hash) => {
    const k = keys.get(pathOf(u));
    if (!k) return all;
    const rest = (query || "").slice(1).split("&").filter((x) => x && !x.startsWith("k="));
    return `url(${q}${u}?${[...rest, `k=${k}`].join("&")}${hash || ""}${q})`;
  });
}
