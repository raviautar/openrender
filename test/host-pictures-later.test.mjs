// A big design's first open on the hosted site (site/lib/supabase/host.mjs): in a new instance its first reads come
// without its pictures (a big one has hundreds, 73 MB, which made the first answer wait seconds); a picture comes down
// when it is asked for, the rest for a request that needs them all, and a save keeps every one in the row and the bucket.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { hosted } from "./fake-supabase.mjs";
import { writePng } from "../lib/png.mjs";

const picture = (n) => {
  const px = Buffer.alloc(8 * 8 * 4, n * 40);
  for (let i = 3; i < px.length; i += 4) px[i] = 255;
  const png = writePng(px, 8, 8);
  return { rel: `assets/${crypto.createHash("sha256").update(png).digest("hex").slice(0, 32)}.png`, png };
};

test("a design's first reads don't wait for its pictures; each comes when asked for, all for what needs them", async (t) => {
  const H = hosted(t), a = H.person("00000000-0000-4000-8000-0000000000a1");
  const id = await a.make("design", "Many pictures");
  const pics = [1, 2, 3].map(picture);
  for (const p of pics) assert.equal((await a.call("PUT", `/api/artifacts/${id}/files/${p.rel}`, p.png)).status, 200);
  const ops = [1, 2].map((n) => ({ op: "board.add", file: `b${n}.dc.html`, entry: { x: n * 500, y: 0, w: 390, h: 844, title: `Screen ${n}` }, html: `<!doctype html><img src="../${pics[n - 1].rel}">` }));
  assert.equal((await a.call("POST", `/api/artifacts/${id}/canvas/ops`, { ops })).status, 200);

  // A new instance, as a cold function is.
  const cold = H.newHost(), asked = [];
  H.db.H.wait = async (i) => { if (i.op === "download") asked.push(i.p); };
  const pictures = () => asked.filter((p) => /\.png$|\.blobs\//.test(p) && !/\.dc\.html$/.test(p));

  for (const p of [`/api/artifacts/${id}`, `/api/artifacts/${id}/canvas`, `/api/artifacts/${id}/canvas/backgrounds`, `/a/${id}/files/project/b1.dc.html`])
    assert.equal((await a.call("GET", p, null, cold)).status, 200, p);
  assert.deepEqual(pictures(), [], "no picture came down for the first reads");

  const one = await cold.handle({ method: "GET", url: `/a/${id}/files/${pics[0].rel}`, headers: {}, body: null }, a.ctx);
  assert.equal(one.status, 200);
  assert.ok(Buffer.from(one.body).equals(pics[0].png), "the picture asked for, as it is");
  assert.equal(pictures().length, 1, "only that one came down");
  const storage = (await a.call("GET", `/api/artifacts/${id}/storage`, null, cold)).body;
  assert.ok(storage.parts.find((x) => x.label === "Pictures and media")?.bytes >= pics.reduce((n, p) => n + p.png.length, 0), "the storage counts the ones still in the bucket");

  // A save keeps the ones it never fetched.
  assert.equal((await a.call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: "b3.dc.html", entry: { x: 1500, y: 0, w: 390, h: 844, title: "Screen 3" }, html: "<!doctype html><p>3</p>" }] }, cold)).status, 200);
  const blobs = H.row(id).content.blobs;
  for (const p of pics) assert.ok(blobs[p.rel], `${p.rel} is still the design's`);
  for (const p of pics) assert.equal((await a.call("GET", `/a/${id}/files/${p.rel}`, null, cold)).status, 200);

  // A request that needs every picture gets them all before it runs.
  const other = H.newHost();
  asked.length = 0;
  const list = await a.call("GET", `/api/artifacts/${id}/files?pictures=1`, null, other);
  assert.equal(list.status, 200);
  assert.equal(pictures().length, 3, "all three came down for the list of files with their sizes");
});
