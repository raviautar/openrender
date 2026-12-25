// Files sent with a file pass (upload-pass.mjs) that were never brought in, and the empty marks of passes used: swept for
// everybody, past their time, a few people's folders at a time, whenever anyone asks for a pass or an instance starts,
// never while somebody waits for it. There is no schedule to do it on; with the service key, through Storage's REST.
//
//   openSweep({url, key, bucket, fetch?, every?, batch?, mark?}) -> {run(now?) -> Promise<{folders, removed}>, soon(), all(until)}
//   all: batch after batch, until a whole round or the time given (the daily Trash job)
//   mark: where in the bucket the next folder to sweep is kept (a small file at its top, not a person's folder), so the
//         daily job and every instance go on where the last sweep stopped, rather than from the first folder each time;
//         null keeps it in this instance only.
import { uploadUntil, UPLOAD_KEEP_MS } from "./upload-pass.mjs";

export function openSweep({ url, key, bucket = "render-assets", fetch: get = globalThis.fetch, every = 5 * 60000, batch = 20, mark = ".sweep-at" } = {}) {
  let at = 0, last = 0, running = null;
  const h = { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" };
  const list = async (prefix, limit, offset = 0) => {
    const r = await get(`${url}/storage/v1/object/list/${bucket}`, { method: "POST", headers: h, body: JSON.stringify({ prefix, limit, offset, sortBy: { column: "name", order: "asc" } }), signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`list ${r.status}`);
    return r.json();
  };
  const markAt = `${url}/storage/v1/object/${bucket}/${mark}`;
  async function readMark() {
    if (!mark) return;
    try {
      const r = await get(markAt, { headers: { apikey: key, authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000) });
      const n = r.ok ? Number((await r.text()).trim()) : NaN;
      if (Number.isInteger(n) && n >= 0) at = n;
    } catch {}
  }
  async function keepMark() {
    if (!mark) return;
    await get(markAt, { method: "POST", headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "text/plain", "x-upsert": "true" }, body: String(at), signal: AbortSignal.timeout(5000) }).catch(() => {});
  }
  async function run(now = Date.now()) {
    if (!url || !key) return { folders: 0, removed: 0 };
    await readMark();
    // a few people's folders (those without an id are folders), from where the last sweep stopped
    // (on by what was listed, not by what is a person's folder: a stray file at the top would otherwise end the round)
    const listed = await list("", batch, at);
    const folders = listed.filter((f) => !f.id && /^[0-9a-f-]{8,64}$/i.test(f.name));
    at = listed.length < batch ? 0 : at + batch;
    let removed = 0;
    for (const f of folders) {
      const dir = `${f.name}/.incoming`, old = (await list(dir, 1000).catch(() => [])).filter((x) => x.id && uploadUntil(x.name) + UPLOAD_KEEP_MS < now).map((x) => `${dir}/${x.name}`);
      if (!old.length) continue;
      const r = await get(`${url}/storage/v1/object/${bucket}`, { method: "DELETE", headers: h, body: JSON.stringify({ prefixes: old }), signal: AbortSignal.timeout(5000) });
      if (r.ok) removed += old.length;
    }
    await keepMark();
    return { folders: folders.length, removed };
  }
  async function all(until, now = Date.now()) {
    let folders = 0, removed = 0, round = false;
    do {
      const r = await run(now);
      folders += r.folders; removed += r.removed;
      round = at === 0;
    } while (!round && Date.now() < until);
    return { folders, removed };
  }
  return {
    run,
    all,
    // at most once in `every` an instance, in the background; what fails waits for the next time
    soon() {
      if (running || Date.now() - last < every) return;
      last = Date.now();
      running = run().catch((e) => console.error("renders: sweeping sent files", e.message)).finally(() => { running = null; });
    },
  };
}
