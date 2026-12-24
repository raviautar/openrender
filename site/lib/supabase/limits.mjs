// Limits that hold across the site's server instances without a table of their own: one small object per try in the
// private bucket, under .limits/<what>/<who>/<time>, counted by name. Only the service key reaches that folder (every
// access rule on the bucket starts with a person's id), and <who> is a keyed hash, so no address is ever stored.

import crypto from "node:crypto";

const BUCKET = "render-assets";
const local = new Map();   // path -> times, this instance's own count: cheap, and all there is without storage

// One more try at `what` by `who`: true while there are at most max of them within windowMs. The try is written down
// before it's counted, so tries at the same moment all see each other. When storage doesn't answer, this instance's
// own count decides, so a hiccup there never keeps people out.
export async function allow(storage, { what, who, secret, max, windowMs, now = Date.now() }) {
  const id = crypto.createHmac("sha256", `openrender limits v1 ${secret || ""}`).update(`${what}\n${who}`).digest("hex").slice(0, 32);
  const dir = `.limits/${what}/${id}`;
  const since = now - windowMs;
  const mine = (local.get(dir) || []).filter((t) => t > since);
  if (mine.length >= max) return false;
  mine.push(now);
  local.delete(dir);
  local.set(dir, mine);
  if (local.size > 5000) local.delete(local.keys().next().value);
  if (!storage) return true;
  try {
    const bucket = storage.from(BUCKET);
    const before = await times(bucket, dir, max);
    if (before.error) throw before.error;
    if (before.list.filter((e) => e.at > since).length >= max) return false;
    const put = await bucket.upload(`${dir}/${String(now).padStart(13, "0")}-${crypto.randomBytes(4).toString("hex")}`, Buffer.from("1"), { contentType: "application/octet-stream" });
    if (put.error) throw put.error;
    const after = await times(bucket, dir, max);
    if (after.error) throw after.error;
    const old = after.list.filter((e) => e.at <= since).map((e) => `${dir}/${e.name}`);
    if (old.length) await bucket.remove(old);
    return after.list.filter((e) => e.at > since).length <= max;
  } catch (e) {
    console.error("limits:", e?.message || e);
    return true;
  }
}

// Tries older than a day, of people who never came back, leave the bucket (the daily job). Answers how many.
export async function sweepLimits(storage, { now = Date.now(), until = Infinity } = {}) {
  const bucket = storage.from(BUCKET);
  let gone = 0;
  for (const what of ["link-ip", "link-email", "code-ip", "code-email"]) {
    const dirs = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await bucket.list(`.limits/${what}`, { limit: 1000, offset });
      if (error) throw error;
      dirs.push(...data.map((d) => `.limits/${what}/${d.name}`));
      if (data.length < 1000) break;
    }
    for (const dir of dirs) {
      if (Date.now() > until) return gone;
      const { list } = await times(bucket, dir, 250);
      const old = list.filter((e) => e.at < now - 86400000).map((e) => `${dir}/${e.name}`);
      if (old.length && !(await bucket.remove(old)).error) gone += old.length;
    }
  }
  return gone;
}

async function times(bucket, dir, max) {
  const { data, error } = await bucket.list(dir, { limit: Math.max(100, max * 4), sortBy: { column: "name", order: "desc" } });
  return { error, list: (data || []).map((e) => ({ name: e.name, at: Number(/^(\d{13})-/.exec(e.name)?.[1]) || 0 })) };
}

// The address a request came from, as Vercel's proxy says (it overwrites both headers, so they can't be made up).
// An IPv6 address counts by its /64, the block one connection is given, so a person can't take a new address per try.
export function ipOf(headers) {
  const ip = (headers.get("x-real-ip") || headers.get("x-forwarded-for") || "").split(",")[0].trim().toLowerCase();
  if (!ip) return "unknown";
  if (!ip.includes(":")) return ip;
  const v4 = /::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (v4) return v4[1];
  const [h, t] = ip.replace(/^\[|\]$/g, "").replace(/%.*$/, "").split("::");
  const head = h ? h.split(":") : [], tail = t ? t.split(":") : [];
  const all = t === undefined ? head : [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail];
  return all.slice(0, 4).map((x) => (parseInt(x, 16) || 0).toString(16)).join(":") + "::/64";
}

// Whether a form was posted from one of this site's own pages: the browser's Origin names the host the request came to.
// A browser always sends Origin with a POST; a request with neither Origin nor Sec-Fetch-Site isn't from a page.
export function fromOwnPage(headers) {
  const host = (headers.get("x-forwarded-host") || headers.get("host") || "").split(",")[0].trim().toLowerCase();
  const origin = headers.get("origin");
  if (origin) {
    try { return !!host && new URL(origin).host === host; } catch { return false; }
  }
  return headers.get("sec-fetch-site") === "same-origin";
}

// A list of jobs, a few at a time, in order.
export async function inTurns(list, atOnce, job) {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(atOnce, list.length) }, async () => {
    while (next < list.length) { const i = next++; out[i] = await job(list[i], i); }
  }));
  return out;
}
