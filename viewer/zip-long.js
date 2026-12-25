// The hosted site takes 4.5 MB in one request (Vercel; more is answered 413, in no words of ours). Text shrinks to a tenth:
// a long CSV or a big paste goes zipped, and the site unzips it (site/lib/supabase/host.mjs).
//   zipLong(body, {hosted}) -> {body, headers}: as it is when it fits, or on a computer of one's own
//   hosted: () => whether this page is the hosted site's (asked only for what is over the limit)
import { MOST_HOSTED } from "./import-kinds.js";

const onSite = async () => { const { serverInfo } = await import("./share.js"); return !!(await serverInfo())?.hosted; };

export async function zipLong(body, { hosted = onSite } = {}) {
  const same = { body, headers: {} }, text = typeof body === "string", size = text ? body.length * 3 : body?.size ?? body?.byteLength ?? 0;
  if (size <= MOST_HOSTED || typeof CompressionStream !== "function") return same;
  const all = body instanceof Blob ? body : new Blob([body]);
  if (all.size <= MOST_HOSTED || !(await hosted())) return same;
  try {
    const zip = await new Response(all.stream().pipeThrough(new CompressionStream("gzip"))).blob();
    return zip.size < all.size ? { body: zip, headers: { "x-oa-zip": "gzip" } } : same;
  } catch { return same; }
}
