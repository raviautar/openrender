// The hosted site's pictures of a page (site/lib/supabase/host.mjs): the first answer comes at once with the pictures
// there are and how many are missing; it never waits for the browser to start (a serverless Chromium unpacks for
// seconds on a fresh instance) nor for the design's pictures to be copied in. Taking the missing ones happens after the
// answer (settle), and the next ask has them.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHost } from "../site/lib/supabase/host.mjs";
import { ROOT } from "./helpers.mjs";

// A stand-in for Chrome that writes a picture of whatever it is asked for.
function standIn(dir) {
  const f = path.join(dir, "browser.mjs"), log = path.join(dir, "browser.log");
  fs.writeFileSync(f, `#!${process.execPath}
import fs from "node:fs";
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, a.at(-1) + "\\n");
const shot = a.find((x) => x.startsWith("--screenshot=")).slice(13);
fs.writeFileSync(shot, "PICTURE"); process.stderr.write("7 bytes written to file " + shot + "\\n");
`);
  fs.chmodSync(f, 0o755);
  return { path: f, runs: () => { try { return fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean); } catch { return []; } } };
}

// As much of Supabase as the host asks of it here: one person's rows, in memory; an empty bucket.
function fakeSupabase(owner) {
  const rows = [];
  const from = () => {
    let op = "select", patch = null, filters = [], one = false;
    const q = {
      select() { return q; }, insert(r) { op = "insert"; patch = r; return q; }, update(r) { op = "update"; patch = r; return q; }, delete() { op = "delete"; return q; },
      eq(k, v) { filters.push((r) => r[k] === v); return q; }, is(k) { filters.push((r) => r[k] == null); return q; }, not(k) { filters.push((r) => r[k] != null); return q; },
      lt(k, v) { filters.push((r) => r[k] != null && r[k] < v); return q; }, gt(k, v) { filters.push((r) => r[k] != null && r[k] > v); return q; }, order() { return q; }, limit() { return q; }, ilike() { return q; }, single() { one = true; return q; }, maybeSingle() { one = true; return q; },
      then(ok, bad) {
        let hit;
        if (op === "insert") { hit = [{ owner_id: owner, rev: 1, deleted_at: null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", opened_at: null, card: null, ...structuredClone(patch) }]; rows.push(...hit); }
        else { hit = rows.filter((r) => filters.every((f) => f(r))); if (op === "update") for (const r of hit) Object.assign(r, structuredClone(patch)); }
        return Promise.resolve({ data: structuredClone(one ? hit[0] ?? null : hit), error: null }).then(ok, bad);
      },
    };
    return q;
  };
  return { from, rpc: async () => ({ data: { views: 1 }, error: null }), storage: { from: () => ({ list: async () => ({ data: [], error: null }), upload: async () => ({ error: null }), download: async () => ({ data: null, error: { message: "none" } }), remove: async () => ({}) }) } };
}

test("a page's pictures are answered at once, without starting the browser; the missing ones are taken after", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-pictures-first-"));
  const B = standIn(dir);
  let started = false, release;
  const unpacked = new Promise((r) => { release = r; });
  const host = createHost({ repoRoot: ROOT, tmpRoot: path.join(dir, "people"), browser: { path: B.path, ready: async () => { started = true; await unpacked; return B.path; } } });
  const id = "00000000-0000-4000-8000-00000000000c";
  const ctx = { supabase: fakeSupabase(id), user: { id, name: "Cleo", email: null } };
  const site = (method, p, body) => host.handle({ method, url: `https://site.example${p}`, headers: body ? { "content-type": "application/json" } : {}, body: body ? Buffer.from(JSON.stringify(body)) : null }, ctx);
  try {
    const a = await host.create(ctx.supabase, ctx.user, { kind: "design", title: "Pictures" });
    const board = (n) => ({ op: "board.add", file: `b${n}.dc.html`, entry: { x: n * 500, y: 0, w: 390, h: 844, title: `Screen ${n}` }, html: `<!doctype html><p>Screen ${n}</p>` });
    assert.equal((await site("POST", `/api/artifacts/${a.id}/canvas/ops`, { ops: [board(1), board(2)] })).status, 200);

    const t0 = Date.now();
    const r = await Promise.race([site("GET", `/api/artifacts/${a.id}/thumbs`), new Promise((done) => setTimeout(done, 3000, null))]);
    assert.ok(r, "answered while the browser is still unpacking");
    assert.equal(r.status, 200);
    const j = JSON.parse(r.body.toString());
    assert.deepEqual([j.available, Object.keys(j.thumbs).length, j.pending], [true, 0, 2], "none yet, two to take");
    assert.ok(Date.now() - t0 < 3000);
    assert.equal(started, false, "the answer didn't start the browser");
    assert.deepEqual(B.runs(), []);

    // After the answer: the browser starts and the two are taken.
    release();
    await host.settle(ctx.supabase, ctx.user, 20000);
    assert.equal(started, true);
    assert.equal(B.runs().length, 2, "both boards' pictures were taken");
    const again = JSON.parse((await site("GET", `/api/artifacts/${a.id}/thumbs`)).body.toString());
    assert.deepEqual([Object.keys(again.thumbs).length, again.pending], [2, 0], "the next ask has them");
  } finally { release(); await host.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
