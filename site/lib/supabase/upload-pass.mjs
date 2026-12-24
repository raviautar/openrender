// A file an agent on the site is handed (a colleague's Word, Excel or PowerPoint file, a picture, a font): too big to
// type into a call, so import_file gives it an address to send the file to with curl (app/api/files/[pass]/route.ts).
//
// The address is the pass: "<person>.<nonce>.<until>.<name>.<signature>", the signature an HMAC with a key derived from
// the server's secret, so nobody can make one or change what it says. It takes one file, of at most UPLOAD_MAX, until
// UPLOAD_MINUTES have gone; the file waits in that person's own folder of the bucket (<person>/.incoming/<until>-<nonce>)
// for the agent's next import_file, which brings it in as if he had dropped it and leaves an empty file there: the
// address was used. What waits is cleared when the next address is given out, an hour after its time ran out.
import crypto from "node:crypto";

export const UPLOAD_MAX = 4 << 20;        // a Vercel function takes 4.5 MB a request
export const UPLOAD_MINUTES = 10;
export const UPLOAD_KEEP_MS = 60 * 60000;  // after its time: what was sent may still be brought in for this long
const b64 = (s) => Buffer.from(s).toString("base64url");
const sign = (secret, s) => crypto.createHmac("sha256", crypto.createHmac("sha256", secret).update("openrender upload pass v1").digest()).update(s).digest("base64url");

export function makeUploadPass(secret, userId, name, now = Date.now()) {
  const nonce = crypto.randomBytes(9).toString("base64url"), until = Math.floor((now + UPLOAD_MINUTES * 60000) / 1000);
  const s = `${userId}.${nonce}.${until}.${b64(String(name).slice(0, 120))}`;
  return { pass: `${s}.${sign(secret, s)}`, until: until * 1000 };
}

// -> {userId, nonce, until (ms), name, key (its place in the bucket)} or null when it isn't one the site gave out.
export function readUploadPass(secret, pass) {
  const m = /^([A-Za-z0-9-]{1,64})\.([A-Za-z0-9_-]{12})\.(\d{10})\.([A-Za-z0-9_-]{1,200})\.([A-Za-z0-9_-]{43})$/.exec(String(pass || "").trim().split(/[/?#]/).filter(Boolean).pop() || "");
  if (!secret || !m) return null;
  const s = m.slice(1, 5).join("."), want = Buffer.from(sign(secret, s)), got = Buffer.from(m[5]);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  const until = Number(m[3]) * 1000;
  return { userId: m[1], nonce: m[2], until, name: Buffer.from(m[4], "base64url").toString(), key: uploadKey(m[1], until, m[2]) };
}

export const uploadKey = (userId, until, nonce) => `${userId}/.incoming/${Math.floor(until / 1000)}-${nonce}`;
// Of a name in that folder: when its address ran out.
export const uploadUntil = (name) => Number(/^(\d{10})-/.exec(name)?.[1] || 0) * 1000;

// What the address does with a file sent to it (app/api/files/[pass]/route.ts): -> {status, text}, the text for the agent.
// put(key, buf): into the bucket, never over what is there -> {error}. chunks: the body, as it comes.
export async function receiveUpload({ secret, pass, length = 0, chunks, put, now = Date.now() }) {
  const u = readUploadPass(secret, pass), mb = (n) => (n / (1 << 20)).toFixed(1);
  const big = `The user brings a bigger one in on the page (drop it on the render, or New, Import).`;
  if (!u) return { status: 404, text: "This isn't an address OpenRender gave out. Ask import_file for one and send the file there." };
  if (now > u.until) return { status: 410, text: `This address was for ${UPLOAD_MINUTES} minutes and has run out. Ask import_file for a new one and send the file again.` };
  if (Number(length) > UPLOAD_MAX) return { status: 413, text: `The file is ${mb(Number(length))} MB; this address takes at most ${UPLOAD_MAX >> 20} MB. ${big}` };
  const parts = [];
  let size = 0;
  for await (const c of chunks || []) {
    size += c.length;
    if (size > UPLOAD_MAX) return { status: 413, text: `The file is over ${UPLOAD_MAX >> 20} MB, the most this address takes. ${big}` };
    parts.push(c);
  }
  if (!size) return { status: 400, text: `Nothing came: send the file itself, e.g. curl -T "${u.name}" with this address.` };
  const { error } = await put(u.key, Buffer.concat(parts));
  if (error) return /exists|duplicate/i.test(error.message || "") ? { status: 409, text: "A file was sent to this address already; each one takes one. For another file, ask import_file for a new address." } : { status: 503, text: "It couldn't be kept just now. Send it again in a moment." };
  return { status: 200, text: `Got "${u.name}" (${Math.max(1, Math.round(size / 1024))} KB). Now call ${/\.(png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|ttc|mp3|wav|ogg|m4a|mp4|webm|mov|pdf)$/i.test(u.name) ? "write_file with id, path and" : "import_file with"} upload: this same address.` };
}
