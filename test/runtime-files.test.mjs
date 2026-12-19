// Files kept with a render (lib/runtime-files.mjs) on the server: what is stored and sent back, the limits at their
// edges, what a kill at any moment leaves, who may do what, and what an agent cleared.

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { ROOT, startServer, collectEvents } from "./helpers.mjs";

const KB = 1024, MB = 1 << 20, HOUR = 3600_000, DAY = 24 * HOUR;
const PNG = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.from([0, 0, 0, 13, 1, 2, 3, 4])]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 7), Buffer.from([0xff, 0xd9])]);
const bytes = (n, fill = 1) => { const b = Buffer.alloc(n, fill); b[0] = 0; return b; };
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error("waited too long"); await wait(15); } }
const roomy = () => ({ bsize: 4096, blocks: 100 * 2 ** 18, bavail: 50 * 2 ** 18 });       // 100 GB, half of it free
const PUB = { OPENRENDER_PUBLIC_URL: "https://render.example" };
const V1 = "aaaaaaaaaaaa", V2 = "bbbbbbbbbbbb";

async function setup(t, { env = {}, limits, statfs = roomy, now, ...more } = {}) {
  const s = await startServer({ browser: null, watch: false, runtimeOptions: { env: { ...process.env, ...env }, files: { statfs, limits }, ...(now ? { now } : {}) }, ...more });
  t.after(() => s.stop());
  const req = async (method, p, body, headers = {}) => {
    const raw = Buffer.isBuffer(body) || typeof body === "string";
    const r = await fetch(s.url + p, { method, headers: { origin: s.url, ...(body == null || raw ? {} : { "content-type": "application/json" }), ...headers }, ...(body == null ? {} : { body: raw ? body : JSON.stringify(body) }) });
    const buf = Buffer.from(await r.arrayBuffer());
    let j = {};
    try { j = JSON.parse(buf.toString()); } catch {}
    return { ...(j && typeof j === "object" && !Array.isArray(j) ? j : { list: j }), status: r.status, headers: r.headers, buf };
  };
  const hash = async (id) => (await req("GET", `/api/artifacts/${id}/code`)).hash;
  const write = async (id, text, who = { as: "agent", name: "Claude" }) => { const r = await req("PUT", `/api/artifacts/${id}/code`, { text, base: await hash(id), ...who }); assert.equal(r.status, 200, r.error); return r.hash; };
  const make = async () => { const { id } = await req("POST", "/api/artifacts", { type: "code", kind: "html", title: "App" }); await write(id, "<p>one</p>"); return id; };
  const allow = async (id, what = "files") => {
    const q = await req("POST", `/api/artifacts/${id}/runtime/ask`, { what, hash: await hash(id) });
    if (!q.allowed) assert.equal((await req("POST", `/api/artifacts/${id}/runtime/allow`, { ask: q.ask })).status, 200, q.error);
  };
  const via = (v) => (v ? { "x-forwarded-for": "9.9.9.9", "x-openrender-visitor": v } : {});
  // p: "", "/<fid>" or "/<fid>/preview"; q: the query. A hash makes it the render's own request.
  const f = (id, method, p = "", q = {}, body, headers) => req(method, `/api/artifacts/${id}/runtime/files${p}?${new URLSearchParams(q)}`, body, headers);
  const add = (id, name, body, q = {}, headers) => f(id, "POST", "", { name, ...q }, body, headers);
  const dir = (id, ...p) => path.join(s.dataDir, "artifacts", id, ".runtime", "files", ...p);
  const ls = (id, ...p) => { try { return fs.readdirSync(dir(id, ...p)).sort(); } catch { return []; } };
  const all = async (id) => (await f(id, "GET", "", { scope: "all" }));
  return { ...s, req, make, hash, write, allow, via, f, add, dir, ls, all };
}
// A request sent in pieces: step(socket-like request) writes what it likes. No Content-Length unless given.
function slow(s, p, { headers = {} } = {}) {
  const u = new URL(s.url + p);
  let req;
  const answer = new Promise((resolve, reject) => {
    req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: "POST", headers: { origin: s.url, ...headers } }, (res) => {
      const parts = [];
      res.on("data", (c) => parts.push(c));
      res.on("end", () => { const t = Buffer.concat(parts).toString(); let j = {}; try { j = JSON.parse(t); } catch {} resolve({ ...j, status: res.statusCode }); });
    });
    req.on("error", reject);
  });
  answer.catch(() => {});
  return { req, answer };
}

// ---------- 1

test("add, list, get, preview, delete: personal and shared, and a render's own requests", async (t) => {
  const s = await setup(t), id = await s.make();
  await s.allow(id);
  const h = await s.hash(id);
  const a = await s.add(id, "Lunch.png", PNG, { hash: h });
  assert.equal(a.status, 201, a.error);
  assert.match(a.id, /^f[a-z0-9]{15}$/);
  assert.deepEqual(Object.keys(JSON.parse(a.buf)).sort(), ["at", "by", "canDelete", "id", "name", "picture", "shared", "size", "type"]);
  assert.deepEqual([a.name, a.type, a.size, a.shared, a.by, a.canDelete, a.picture], ["Lunch.png", "image/png", PNG.length, false, "you", true, true]);
  await wait(3);
  const b = await s.add(id, "prices.csv", "a,b\n", { hash: h, scope: "shared" });
  assert.deepEqual([b.type, b.shared, b.picture], ["text/csv", true, false]);
  const l = await s.f(id, "GET", "", { scope: "personal", hash: h });
  assert.deepEqual([l.files.map((x) => x.id), l.shared, l.access, l.kept, l.used, l.room], [[a.id], false, "yes", 1, PNG.length + 4, 1024 * MB - PNG.length - 4]);
  assert.deepEqual((await s.f(id, "GET", "", { scope: "shared", hash: h })).files, [JSON.parse(b.buf)]);
  const got = await s.f(id, "GET", `/${a.id}`, { hash: h });
  assert.deepEqual(got.buf, PNG);
  assert.equal(got.headers.get("x-openrender-type"), "image/png");
  // a preview: none, then one, which stays
  assert.deepEqual([(await s.f(id, "GET", `/${a.id}/preview`, { hash: h })).code, (await s.f(id, "PUT", `/${a.id}/preview`, { hash: h }, JPEG)).status], ["no_preview", 204]);
  const p = await s.f(id, "GET", `/${a.id}/preview`, { hash: h });
  assert.deepEqual([p.status, p.headers.get("content-type"), p.buf.equals(JPEG), p.headers.get("content-disposition")], [200, "image/jpeg", true, null]);
  await s.f(id, "PUT", `/${a.id}/preview`, { hash: h }, Buffer.concat([JPEG, JPEG]));
  assert.deepEqual((await s.f(id, "GET", `/${a.id}/preview`, { hash: h })).buf, JPEG);
  assert.equal((await s.f(id, "PUT", `/${a.id}/preview`, { hash: h }, PNG)).status, 400, "a preview is a JPEG");
  assert.equal((await s.f(id, "PUT", `/${a.id}/preview`, { hash: h }, Buffer.concat([JPEG, bytes(100 * KB)]))).status, 413);
  assert.equal((await s.f(id, "PUT", `/${b.id}/preview`, { hash: h }, JPEG)).status, 400, "only a picture has one");
  // gone, and gone twice
  const d = await s.f(id, "DELETE", `/${a.id}`, { hash: h });
  assert.deepEqual([d.status, d.id, d.deleted], [200, a.id, true]);
  assert.deepEqual([(await s.f(id, "DELETE", `/${a.id}`, { hash: h })).deleted, (await s.f(id, "GET", `/${a.id}`, { hash: h })).code], [false, "no_file"]);
  assert.deepEqual(s.ls(id, "blobs"), [sha("a,b\n")]);
  for (const x of ["f", "constructor", `${b.id}.json`, "%2e%2e%2fshared"]) assert.ok([404].includes((await s.f(id, "GET", `/${x}`, { hash: h })).status), x);
  assert.equal((await s.add(id, "x", "y", { scope: "../x", hash: h })).code, "bad_scope");
  // nothing of it by any other address
  for (const p of [`shared/${b.id}.json`, `blobs/${sha("a,b\n")}`]) for (const u of [`/a/${id}/files/.runtime/files/${p}`, `/api/artifacts/${id}/files/.runtime/files/${p}`]) assert.notEqual((await s.req("GET", u)).status, 200);
  assert.notEqual((await s.req("GET", `/_blob/${sha("a,b\n")}`)).status, 200);
});

test("two readers apart: a visitor sees the shared files and their own, and deletes only their own", async (t) => {
  const s = await setup(t, { env: PUB }), id = await s.make();
  await s.allow(id);
  const h = await s.hash(id);
  const mine = await s.add(id, "mine.txt", "mine", { hash: h }), ours = await s.add(id, "ours.png", PNG, { hash: h, scope: "shared" });
  const as = (v, m, p, q = {}, body) => s.f(id, m, p, { hash: h, ...q }, body, s.via(v));
  const a = await as(V1, "POST", "", { name: "a.txt" }, "a's"), shared = await as(V1, "POST", "", { name: "v.png", scope: "shared" }, Buffer.concat([PNG, PNG]));
  assert.deepEqual([a.status, a.by, shared.by, shared.canDelete], [201, "you", "you", true]);
  assert.deepEqual((await as(V1, "GET", "")).files.map((f) => f.name), ["a.txt"]);
  assert.deepEqual((await as(V2, "GET", "")).files, []);
  const seen = async (v) => Object.fromEntries((await as(v, "GET", "", { scope: "shared" })).files.map((f) => [f.name, [f.by, f.canDelete]]));
  assert.deepEqual(await seen(V1), { "ours.png": ["owner", false], "v.png": ["you", true] });
  assert.deepEqual(await seen(V2), { "ours.png": ["owner", false], "v.png": ["visitor", false] });
  assert.deepEqual(await seen(null), { "ours.png": ["you", true], "v.png": ["visitor", true] });
  for (const [v, f] of [[V1, mine], [V2, mine], [V2, a], [null, a]]) {
    assert.equal((await as(v, "GET", `/${f.id}`)).code, "no_file");
    assert.equal((await as(v, "DELETE", `/${f.id}`)).deleted, false);
    assert.notEqual((await as(v, "PUT", `/${f.id}/preview`, {}, JPEG)).status, 204);
  }
  assert.equal((await as(V2, "DELETE", `/${ours.id}`)).code, "not_allowed");
  assert.match((await as(V2, "DELETE", `/${shared.id}`)).error, /Only the person who added it/);
  assert.equal((await as(V1, "PUT", `/${ours.id}/preview`, {}, JPEG)).code, "not_allowed");
  assert.equal((await as(V1, "PUT", `/${shared.id}/preview`, {}, JPEG)).status, 204);
  assert.equal((await as(V1, "DELETE", `/${shared.id}`)).deleted, true);
  assert.equal((await as(null, "GET", `/${mine.id}`)).buf.toString(), "mine");
  // a visitor who adds the owner's picture again can't say how the owner's looks, nor leave a preview for a later owner
  await as(V1, "POST", "", { name: "copy.png" }, PNG);
  const copy = (await as(V1, "GET", "")).files.find((f) => f.name === "copy.png");
  await as(V1, "PUT", `/${copy.id}/preview`, {}, JPEG);
  assert.equal((await as(null, "GET", `/${ours.id}/preview`)).code, "no_preview");
  const three = Buffer.concat([PNG, PNG, PNG]), v3 = await as(V1, "POST", "", { name: "3.png" }, three);
  await as(V1, "PUT", `/${v3.id}/preview`, {}, JPEG);
  const own3 = await s.add(id, "3.png", three, { hash: h });
  assert.equal((await as(null, "GET", `/${own3.id}/preview`)).code, "no_preview");
  // the person's list has everybody's
  const l = await s.all(id);
  assert.deepEqual(l.files.map((f) => [f.name, f.scope, f.by]).sort(), [["3.png", "personal", "visitor"], ["3.png", "personal", "you"], ["a.txt", "personal", "visitor"], ["copy.png", "personal", "visitor"], ["mine.txt", "personal", "you"], ["ours.png", "shared", "you"]]);
  assert.deepEqual([l.visitors.files, l.total.files, l.limits, l.cleared], [3, 6, { file: 20 * MB, svg: 2 * MB, files: 5000, bytes: 1024 * MB }, []]);
  assert.equal(l.free, 50 * 2 ** 30);
  assert.ok(!JSON.stringify(JSON.parse(l.buf)).includes(V1), "whose they are stays here");
  assert.equal((await s.f(id, "GET", `/${a.id}`)).buf.toString(), "a's", "and Details opens them");
});

test("events name the scope and who sent it; the bytes of a preview and a refusal send none", async (t) => {
  const s = await setup(t), id = await s.make();
  await s.allow(id);
  const ev = await collectEvents(s.url, (l) => l.filter((e) => e.change === "files").length === 3);
  await wait(50);
  const a = await s.add(id, "a.png", PNG, { scope: "shared", client: "c1", hash: await s.hash(id) });
  await s.f(id, "PUT", `/${a.id}/preview`, {}, JPEG);
  await s.add(id, "none", "");
  await s.add(id, "b", "b");
  await s.f(id, "DELETE", "", { scope: "personal" });
  assert.deepEqual((await ev.events).filter((e) => e.change === "files"), [{ type: "runtime", id, change: "files", scope: "shared", client: "c1" }, { type: "runtime", id, change: "files", scope: "personal" }, { type: "runtime", id, change: "files", scope: "personal" }]);
});

// ---------- 2

test("each limit at its edge and one over, and nothing left of what was refused", async (t) => {
  const s = await setup(t, { env: PUB, limits: { file: 64 * KB, svg: 1 * KB, files: 5, bytes: 200 * KB, visitorsFiles: 2, visitorsBytes: 100 * KB } }), id = await s.make();
  await s.allow(id);
  const h = await s.hash(id);
  const clean = (n) => { assert.deepEqual(s.ls(id, "in"), []); assert.equal(s.ls(id, "blobs").length, n); };
  assert.equal((await s.add(id, "edge", bytes(64 * KB))).status, 201);
  let r = await s.add(id, "over.bin", bytes(64 * KB + 1));
  assert.deepEqual([r.status, r.code, r.error], [413, "too_big", "over.bin is 64.1 KB. A file can be at most 64 KB."]);
  clean(1);
  // no Content-Length: refused as soon as it runs over, and the rest is read and dropped
  const u = slow(s, `/api/artifacts/${id}/runtime/files?name=long.bin`);
  u.req.write(bytes(40 * KB)); u.req.write(bytes(40 * KB));
  r = await u.answer;
  assert.deepEqual([r.status, r.code, r.error], [413, "too_big", "long.bin is over 64 KB. A file can be at most 64 KB."]);
  u.req.end(bytes(40 * KB));
  clean(1);
  const svg = (n) => `<svg>${" ".repeat(n - 11)}</svg>`;
  assert.equal((await s.add(id, "a.svg", svg(KB))).status, 201);
  r = await s.add(id, "b.svg", svg(KB + 1));
  assert.deepEqual([r.status, r.code, r.error], [413, "too_big", "b.svg is 1.1 KB. An SVG can be at most 1 KB."]);
  r = await s.add(id, "notes.txt", "");
  assert.deepEqual([r.status, r.code, r.error], [400, "empty", "notes.txt is empty."]);
  clean(2);
  // a visitor's share: together, not each
  const visit = (v, name, body) => s.add(id, name, body, { hash: h }, s.via(v));
  assert.equal((await visit(V1, "1", bytes(60 * KB, 2))).status, 201);
  r = await visit(V2, "2", bytes(41 * KB, 3));
  assert.deepEqual([r.status, r.code, r.error], [413, "full", "Visitors have filled the room this render has for them."]);
  assert.equal((await visit(V2, "2", bytes(40 * KB, 3))).status, 201);
  assert.equal((await visit(V1, "3", "x")).code, "full", "two files");
  assert.equal((await s.f(id, "GET", "", { hash: h }, null, s.via(V1))).room, 0);
  clean(4);
  // the render's: 165 KB of 200 held
  r = await s.add(id, "c", bytes(35 * KB + 1, 4));
  assert.deepEqual([r.status, r.code, r.error], [413, "full", "This render keeps 200 KB of files, as much as it can. Delete some first."]);
  assert.equal((await s.f(id, "GET", "", { hash: h })).room, 35 * KB);
  assert.equal((await s.add(id, "c", bytes(35 * KB, 4))).status, 201);
  r = await s.add(id, "d", bytes(60 * KB, 2));
  assert.deepEqual([r.code, r.error], ["full", "This render keeps 5 files, as many as it can. Delete some first."]);
  clean(5);
  r = await s.add(id, "edge", bytes(64 * KB));
  assert.deepEqual([r.status, r.already], [200, true], "what is there already takes no room");
  clean(5);
});

test("four uploads at once for a reader; one that went away or was cancelled leaves nothing", async (t) => {
  const s = await setup(t), id = await s.make();
  const ups = [1, 2, 3, 4].map((n) => { const u = slow(s, `/api/artifacts/${id}/runtime/files?name=${n}`); u.req.write(bytes(KB, n)); return u; });
  await until(() => s.ls(id, "in").length === 4);
  const r = await s.add(id, "five", "5");
  assert.deepEqual([r.status, r.code], [429, "busy"]);
  ups[0].req.destroy(); ups[1].req.destroy();
  await until(() => s.ls(id, "in").length === 2);
  assert.equal((await s.add(id, "five", "5")).status, 201);
  for (const u of ups.slice(2)) u.req.end();
  assert.deepEqual((await Promise.all(ups.slice(2).map((u) => u.answer))).map((x) => x.status), [201, 201]);
  assert.deepEqual([s.ls(id, "in"), s.ls(id, "blobs").length, (await s.all(id)).files.length], [[], 3, 3]);
  assert.equal(s.app.server.requestTimeout, 20 * 60_000);
});

// ---------- 3

test("bytes are sent as a download nobody runs, and names stay data", async (t) => {
  const s = await setup(t), id = await s.make(), page = "<!doctype html><script>alert(1)</script>";
  for (const name of ["photo.png", "page.html", "x.js"]) {
    const a = await s.add(id, name, page, {}, { "content-type": "text/html" });
    assert.deepEqual([a.type, a.picture], ["text/plain", false], name);
    const r = await s.f(id, "GET", `/${a.id}`);
    assert.equal(r.buf.toString(), page);
    for (const [k, v] of Object.entries({ "content-type": "application/octet-stream", "x-openrender-type": "text/plain", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "cross-origin-resource-policy": "same-origin", "cache-control": "private, no-store" })) assert.equal(r.headers.get(k), v, k);
    assert.match(r.headers.get("content-disposition"), /^attachment; /);
    assert.equal(r.headers.get("access-control-allow-origin"), null);
  }
  const svg = await s.add(id, "x.svg", "<svg onload='alert(1)'/>");
  assert.equal(svg.type, "image/svg+xml");
  assert.equal((await s.f(id, "GET", `/${svg.id}`)).headers.get("content-type"), "application/octet-stream");
  const names = [];
  for (const n of ["../../../evil.txt", "a/b\\c:d", "..", "\u202Egnp.exe", "<img src=x onerror=alert(1)>.txt", "é 😀 \"q\".txt", `${"x".repeat(300)}.csv`, "a\r\nset-cookie: x"]) {
    const a = await s.add(id, n, `n${n}`);
    assert.equal(a.status, 201, n);
    names.push(a.name);
    assert.equal((await s.f(id, "GET", `/${a.id}`)).status, 200, n);
  }
  assert.deepEqual(names.slice(0, 6), ["_.._.._evil.txt", "a_b_c_d", "file", "gnp.exe", "<img src=x onerror=alert(1)>.txt", "é 😀 \"q\".txt"]);
  assert.equal(names[6].length, 120);
  assert.ok([...s.ls(id, "personal", "me"), ...s.ls(id, "blobs")].every((f) => /^(f[a-z0-9]{15}\.json|[0-9a-f]{64})$/.test(f)));
  assert.deepEqual(s.ls(id), ["blobs", "in", "personal"]);
});

// ---------- 4

test("the same bytes twice are one blob, counted once, kept as long as anything names it", async (t) => {
  const s = await setup(t), id = await s.make(), big = bytes(100 * KB);
  const a = await s.add(id, "a", big), b = await s.add(id, "b", big, { scope: "shared" });
  const again = await s.add(id, "a", big);
  assert.deepEqual([again.status, again.already, again.id], [200, true, a.id]);
  assert.notEqual(a.id, b.id);
  let l = await s.all(id);
  assert.deepEqual([s.ls(id, "blobs"), l.total, l.files.length], [[sha(big)], { files: 2, bytes: 100 * KB }, 2]);
  await s.f(id, "DELETE", `/${a.id}`);
  assert.deepEqual((await s.f(id, "GET", `/${b.id}`)).buf, big);
  await s.f(id, "DELETE", `/${b.id}`, { keep: 1, as: "agent", agent: "Claude" });
  l = await s.all(id);
  assert.deepEqual([s.ls(id, "blobs"), l.total], [[sha(big)], { files: 0, bytes: 0 }], "a cleared entry holds it");
  assert.equal((await s.f(id, "DELETE", "", { cleared: l.cleared[0].set })).cleared, 1);
  assert.deepEqual([s.ls(id, "blobs"), s.ls(id, "cleared")], [[], []]);
});

// ---------- 5

test("a server killed at any moment: every entry reads whole, and what it left goes at a later sweep", async (t) => {
  let time = Date.now();
  const s = await setup(t, { now: () => time }), id = await s.make();
  const src = `import { createApp } from ${JSON.stringify(path.join(ROOT, "lib", "http.mjs"))};
    const app = createApp({ root: ${JSON.stringify(ROOT)}, dataDir: ${JSON.stringify(s.dataDir)}, canvasesDir: "", browser: null, watch: false, runtimeOptions: { files: { statfs: () => ({ bsize: 4096, blocks: 1e8, bavail: 5e7 }) } } });
    app.server.listen(0, "127.0.0.1", () => console.log(app.server.address().port));`;
  const said = new Map();
  for (let round = 0; round < 6; round++) {
    const p = spawn(process.execPath, ["--input-type=module", "-e", src], { stdio: ["ignore", "pipe", "inherit"] });
    const gone = new Promise((r) => p.on("close", r));
    const port = await new Promise((r) => p.stdout.once("data", (d) => r(String(d).trim())));
    const t0 = performance.now();
    const ups = Array.from({ length: 10 }, async (_, n) => {
      await wait(n * 8);
      const body = crypto.randomBytes(200 * KB + n * 150 * KB);
      const r = await fetch(`http://127.0.0.1:${port}/api/artifacts/${id}/runtime/files?name=${round}-${n}`, { method: "POST", body }).then((x) => (x.status === 201 ? x.json() : null)).catch(() => null);
      if (r) said.set(r.id, sha(body));
    });
    setTimeout(() => p.kill("SIGKILL"), round === 5 ? 5000 : 10 + Math.random() * 120 + round * 15);
    if (round === 5) { await Promise.all(ups); p.kill("SIGKILL"); }
    await Promise.all(ups); await gone;
    assert.ok(performance.now() - t0 < 30_000);
    const l = await s.all(id);
    for (const f of l.files) {
      const r = await s.f(id, "GET", `/${f.id}`);
      assert.equal(r.buf.length, f.size);
      const e = JSON.parse(fs.readFileSync(s.dir(id, "personal", "me", `${f.id}.json`)));
      assert.equal(sha(r.buf), e.hash);
      assert.equal(said.get(f.id) ?? e.hash, e.hash);
    }
    const there = new Set(l.files.map((f) => f.id));
    for (const k of said.keys()) assert.ok(there.has(k), "what was answered is there");
  }
  assert.ok(said.size > 0);
  fs.writeFileSync(s.dir(id, "blobs", "a".repeat(64)), "left over");
  fs.writeFileSync(s.dir(id, "in", "1-abc.part"), "left over");
  await s.all(id);
  assert.ok(s.ls(id, "in").includes("1-abc.part"), "not while it may still be under way");
  time += 2 * HOUR;
  const l = await s.all(id);
  assert.deepEqual(s.ls(id, "in"), []);
  assert.equal(s.ls(id, "blobs").length, l.files.length);
  // an entry that can't be read is no reason to throw away what it names
  const [one] = l.files, file = s.dir(id, "personal", "me", `${one.id}.json`), text = fs.readFileSync(file);
  const look = async () => (await s.req("GET", `/api/artifacts/${id}/runtime`)).files.personal.files;
  fs.rmSync(file);
  assert.equal(await look(), l.files.length - 1);
  fs.writeFileSync(file, "{");
  assert.equal((await s.all(id)).files.length, l.files.length - 1);
  fs.rmSync(file);
  await look();
  fs.writeFileSync(file, text);
  assert.equal((await s.f(id, "GET", `/${one.id}`)).buf.length, one.size);
  // nor is an entry shown whose bytes are gone
  fs.rmSync(s.dir(id, "blobs", JSON.parse(text).hash));
  assert.ok(!(await s.all(id)).files.some((f) => f.id === one.id));
});

// ---------- 6

test("the permission: asked with what is there, taken back, ended by another's write, kept on the same agent's", async (t) => {
  const s = await setup(t, { env: PUB }), id = await s.make();
  let h = await s.hash(id);
  const list = (q = {}, v) => s.f(id, "GET", "", { hash: h, ...q }, null, s.via(v));
  const state = async (v) => { const l = await list({}, v); return [l.status, l.access, l.files.length, l.kept]; };
  assert.deepEqual(await state(), [200, "ask", 0, 0]);
  await s.add(id, "by agent.txt", "x", { as: "agent", agent: "Claude" });       // an agent needs no permission, and can't give it
  assert.deepEqual(await state(), [200, "ask", 0, 1]);
  const fid = (await s.all(id)).files[0].id;
  assert.deepEqual([(await s.all(id)).files[0].by, (await s.all(id)).files[0].name], ["agent", "by agent.txt"]);
  assert.equal((await s.all(id)).files[0].byName, "Claude");
  for (const [m, p, body] of [["POST", "", "x"], ["GET", `/${fid}`], ["GET", `/${fid}/preview`], ["PUT", `/${fid}/preview`, JPEG], ["DELETE", `/${fid}`]]) {
    let r = await s.f(id, m, p, { hash: h, name: "n" }, body);
    assert.deepEqual([r.status, r.code], [403, "ask_files"], `${m} ${p}`);
    assert.match(r.error, /^The person hasn't let this render keep files\. Ask with files\.list\(\{ask: true\}\) from a click\.$/);
    r = await s.f(id, m, p, { hash: h, name: "n" }, body, s.via(V1));
    assert.deepEqual([r.code, r.error], ["not_here", "The owner hasn't let this render keep files yet."], `${m} ${p} by a visitor`);
    assert.equal((await s.f(id, m, p, { hash: "older", name: "n" }, body)).code, "changed");
    assert.equal((await s.f(id, m, p, { name: "n" }, body, s.via(V1))).code, "not_allowed", "a visitor with no hash");
    for (const origin of ["null", "http://evil.example"]) assert.equal((await s.f(id, m, p, { hash: h, name: "n" }, body, { origin })).status, 403);
  }
  assert.deepEqual(await state(V1), [200, "no", 0, 0]);
  assert.deepEqual([(await list({ hash: "older" })).status, (await list({ hash: "older" })).access], [200, "no"], "an older version's frame");
  for (const [m, q, body] of [["GET", { scope: "all" }], ["DELETE", { scope: "all" }], ["DELETE", { cleared: "aaaaaaaaaa" }], ["PUT", {}, { restore: true }]]) {
    assert.equal((await s.f(id, m, "", q, body, s.via(V1))).code, "not_allowed", `${m} by a visitor`);
    assert.equal((await s.f(id, m, "", { ...q, hash: h }, body)).code, "not_allowed", `${m} by the render`);
  }
  // asking
  const ask = (more = {}) => s.req("POST", `/api/artifacts/${id}/runtime/ask`, { what: "files", hash: h }, more);
  const q = await ask();
  assert.deepEqual([q.allowed, q.what, q.kept, q.author.name], [false, "files", { files: 1, bytes: 1 }, "Claude"]);
  assert.equal((await ask({ "user-agent": "HeadlessChrome/143" })).status, 403);
  assert.equal((await ask(s.via(V1))).status, 403);
  await s.allow(id);
  assert.equal((await ask()).allowed, true);
  assert.deepEqual(await state(), [200, "yes", 1, 1]);
  assert.deepEqual(await state(V1), [200, "yes", 0, 0]);
  const over = async (v) => (await s.req("GET", `/api/artifacts/${id}/runtime`, null, s.via(v))).files;
  assert.deepEqual(await over(), { allowed: true, personal: { files: 1, bytes: 1 }, shared: { files: 0, bytes: 0 }, visitors: { files: 0, bytes: 0 }, limit: { files: 5000, bytes: 1024 * MB } });
  assert.deepEqual(Object.keys(await over(V1)).sort(), ["allowed", "limit", "shared"]);
  // the same agent writes on: it holds, also for an upload under way; another's write ends it, and the upload
  const up = (name) => { const u = slow(s, `/api/artifacts/${id}/runtime/files?name=${name}&hash=${h}`); u.req.write("first "); return u; };
  let u = up("kept");
  await until(() => s.ls(id, "in").length === 1);
  h = await s.write(id, "<p>two</p>");
  u.req.end("second");
  assert.equal((await u.answer).status, 201);
  u = up("lost");
  await until(() => s.ls(id, "in").length === 1);
  h = await s.write(id, "<p>three</p>", { as: "agent", name: "Stranger" });
  assert.deepEqual([(await u.answer).code, s.ls(id, "in")], ["ask_files", []], "answered before its end");
  u.req.end();
  assert.deepEqual(await state(), [200, "ask", 0, 2]);
  // taken back: the files stay, an upload stops; taking Claude back leaves files alone
  await s.allow(id); await s.allow(id, "claude");
  u = up("lost too");
  await until(() => s.ls(id, "in").length === 1);
  const back = (what) => s.req("DELETE", `/api/artifacts/${id}/runtime/allow`, { what });
  const o = await back("claude");
  assert.deepEqual([o.claude, o.files.allowed, s.ls(id, "in").length], [false, true, 1]);
  assert.equal((await back("files")).files.allowed, false);
  assert.equal((await u.answer).code, "ask_files");
  u.req.end();
  assert.equal((await s.all(id)).files.length, 2);
  assert.deepEqual(fs.readdirSync(path.join(s.dataDir, "runtime", "allowed")), [], "nothing left to allow");
});

test("a visitor can't say yes for the owner, even where Claude is open to visitors", async (t) => {
  const s = await setup(t, { env: { ...PUB, OPENRENDER_RUNTIME_PUBLIC: "1" } }), id = await s.make(), h = await s.hash(id);
  const at = (m, p, b, v) => s.req(m, `/api/artifacts/${id}/runtime${p}`, b, { ...s.via(v) });
  assert.equal((await at("POST", "/ask", { what: "claude", hash: h }, V1)).allowed, false);
  assert.equal((await at("POST", "/ask", { what: "files", hash: h }, V1)).code, "not_here");
  const { ask } = await at("POST", "/ask", { what: "files", hash: h });
  assert.equal((await at("POST", "/allow", { ask }, V1)).code, "not_here");
  await s.allow(id);
  assert.equal((await at("DELETE", "/allow", { what: "files" }, V1)).status, 403);
  assert.equal((await at("GET", "")).files.allowed, true);
});

test("a dashboard and other renders keep none, in words; a rate for adds and deletes", async (t) => {
  const s = await setup(t), d = (await s.req("POST", "/api/artifacts", { type: "data" })).id, wb = (await s.req("POST", "/api/artifacts", { type: "whiteboard" })).id;
  const code = (await s.req("GET", `/api/artifacts/${d}/dash`)).code;
  for (const r of [await s.f(d, "GET", "", { hash: code }), await s.add(d, "a", "a", { hash: code }), await s.add(d, "a", "a"), await s.req("POST", `/api/artifacts/${d}/runtime/ask`, { what: "files", hash: code })]) assert.deepEqual([r.status, r.code, r.error], [403, "not_here", "A dashboard can't keep files. Its rows are saved with claude.use(\"db\")."]);
  assert.equal((await s.add(wb, "a", "a")).code, "not_here");
  assert.deepEqual((await s.all(wb)).files, []);
  assert.equal(fs.existsSync(s.dir(d)), false);
  const few = await startServer({ browser: null, watch: false, runtimeOptions: { limits: { writesPerMinute: 2 }, files: { statfs: roomy } } });
  t.after(() => few.stop());
  const id = (await (await fetch(`${few.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "code", kind: "html" }) })).json()).id;
  const st = [];
  for (const n of [1, 2, 3]) st.push((await fetch(`${few.url}/api/artifacts/${id}/runtime/files?name=${n}`, { method: "POST", body: `${n}` })).status);
  assert.deepEqual(st, [201, 201, 429]);
});

// ---------- 7

test("the disk keeps its room: refused before the upload and after it, in words; the same bytes again are let through", async (t) => {
  let free = 50 * 2 ** 30;
  const s = await setup(t, { env: PUB, statfs: () => ({ bsize: 4096, blocks: 100 * 2 ** 18, bavail: free / 4096 }) }), id = await s.make();
  await s.allow(id);
  const body = bytes(300 * KB);
  await s.add(id, "here.bin", body);
  free = Math.round(1.4 * 2 ** 30 / 4096) * 4096;
  let r = await s.add(id, "report.pdf", "%PDF-");
  assert.deepEqual([r.status, r.code, r.error], [507, "disk", "This computer has 1.4 GB free and OpenRender leaves 2 GB of it alone, so report.pdf wasn't kept. Make some room, then try again."]);
  r = await s.add(id, "report.pdf", "%PDF-", { hash: await s.hash(id) }, s.via(V1));
  assert.deepEqual([r.code, r.error], ["disk", "The computer this runs on is out of room, so report.pdf wasn't kept."]);
  assert.equal((await s.f(id, "GET", "", { hash: await s.hash(id) })).room, 0);
  assert.equal((await s.add(id, "another name.bin", body)).status, 201, "no new bytes");
  assert.equal((await s.add(id, "same size.bin", bytes(300 * KB, 9))).code, "disk", "and only when they really are");
  // full while it came in
  free = 50 * 2 ** 30;
  const u = slow(s, `/api/artifacts/${id}/runtime/files?name=late`);
  u.req.write("a");
  await until(() => s.ls(id, "in").length === 1);
  free = 2 ** 30;
  u.req.end("b");
  assert.equal((await u.answer).code, "disk");
  assert.deepEqual([s.ls(id, "in"), s.ls(id, "blobs").length], [[], 1]);
  // a small disk gives up 5%, and the setting wins over both
  const small = await setup(t, { statfs: () => ({ bsize: 4096, blocks: 10 * 2 ** 18, bavail: 2 ** 17 + 100 }) }), sid = await small.make();
  assert.equal((await small.add(sid, "a", "a")).status, 201);
  const set = await setup(t, { env: { OPENRENDER_DISK_FREE_MB: "600" }, statfs: () => ({ bsize: 4096, blocks: 10 * 2 ** 18, bavail: 2 ** 17 + 100 }) }), tid = await set.make();
  assert.match((await set.add(tid, "a", "a")).error, /has 512 MB free and OpenRender leaves 600 MB/);
  const odd = await setup(t, { statfs: () => { throw new Error("no such call"); } }), oid = await odd.make();
  assert.equal((await odd.add(oid, "a", "a")).status, 201, "a disk that doesn't say isn't full");
});

test("an upload goes to the disk as it comes; one that runs out of disk on the way, or at its entry, leaves nothing", async (t) => {
  const s = await setup(t), id = await s.make(), full = () => Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
  const u = slow(s, `/api/artifacts/${id}/runtime/files?name=long`);
  for (let n = 0; n < 12; n++) u.req.write(bytes(MB, n));
  await until(() => { const [p] = s.ls(id, "in"); return p && fs.statSync(s.dir(id, "in", p)).size === 12 * MB; });
  u.req.end();
  assert.equal((await u.answer).size, 12 * MB);
  const open = fs.promises.open;
  fs.promises.open = async (...a) => { const fh = await open(...a); let n = 0; const write = fh.writeFile.bind(fh); fh.writeFile = async (c) => { if (n++) throw full(); return write(c); }; return fh; };
  let r;
  try { r = await s.add(id, "movie.mp4", bytes(3 * MB)); } finally { fs.promises.open = open; }
  assert.deepEqual([r.status, r.code], [507, "disk"]);
  assert.match(r.error, /^This computer is out of room, so movie\.mp4 wasn't kept\./);
  const sync = fs.openSync;
  fs.openSync = (f, ...a) => { if (/personal.*oa-tmp/.test(f)) throw full(); return sync(f, ...a); };
  try { r = await s.add(id, "movie.mp4", bytes(3 * MB)); } finally { fs.openSync = sync; }
  assert.equal(r.code, "disk");
  assert.deepEqual([s.ls(id, "in"), s.ls(id, "blobs").length, (await s.all(id)).files.length], [[], 1, 1]);
});

// ---------- 8

test("what an agent clears can be put back for 30 days, each call a set of its own; what the person deletes is gone", async (t) => {
  let time = Date.now();
  const s = await setup(t, { now: () => time, limits: { bytes: 100 * KB, files: 6 } }), id = await s.make(), agent = { as: "agent", agent: "Claude" };
  const one = await s.add(id, "1", bytes(30 * KB, 1)), two = await s.add(id, "2", bytes(30 * KB, 2), { scope: "shared" }), three = await s.add(id, "3", bytes(10 * KB, 3));
  for (const f of [one, two]) { const r = await s.f(id, "DELETE", `/${f.id}`, { ...agent, set: "onecall001" }); assert.deepEqual([r.deleted, r.set], [true, "onecall001"]); }
  time += 1000;
  const c = await s.f(id, "DELETE", "", { scope: "all", keep: 1, ...agent });
  assert.deepEqual([c.cleared, c.bytes], [1, 10 * KB]);
  let l = await s.all(id);
  assert.deepEqual(l.cleared.map((x) => [x.set, x.files, x.bytes, x.by, Date.parse(x.until) - Date.parse(x.at)]), [[c.set, 1, 10 * KB, "Claude", 30 * DAY], ["onecall001", 2, 60 * KB, "Claude", 30 * DAY]]);
  assert.deepEqual([l.files, l.total], [[], { files: 0, bytes: 0 }]);
  // it counts, openly, and nothing is pushed out for room
  const r = await s.add(id, "4", bytes(31 * KB, 4));
  assert.deepEqual([r.code, r.error], ["full", "This render keeps 100 KB of files, 70 KB of it cleared and still to be put back. Delete some for good in Details, Storage."]);
  assert.equal((await s.all(id)).cleared.length, 2);
  // back: the newest without a name, the named one, then nothing
  assert.deepEqual((await s.f(id, "PUT", "", {}, { restore: true })).back, 1);
  assert.equal((await s.f(id, "PUT", "", {}, { restore: true, set: "nosuchset1" })).code, "no_file");
  assert.equal((await s.f(id, "PUT", "", {}, { restore: true, set: "onecall001" })).back, 2);
  l = await s.all(id);
  assert.deepEqual([l.files.map((f) => [f.id, f.scope]).sort(), l.cleared], [[[one.id, "personal"], [two.id, "shared"], [three.id, "personal"]].sort(), []]);
  assert.equal((await s.f(id, "PUT", "", {}, { restore: true })).code, "no_file");
  assert.deepEqual((await s.f(id, "GET", `/${two.id}`)).buf, bytes(30 * KB, 2));
  // an id that is live again stays as it is
  await s.f(id, "DELETE", `/${one.id}`, { ...agent, set: "another001" });
  const set = s.ls(id, "cleared")[0];
  fs.copyFileSync(s.dir(id, "cleared", set, "personal", "me", `${one.id}.json`), s.dir(id, "shared", `${one.id}.json`));
  const b = await s.f(id, "PUT", "", {}, { restore: true });
  assert.deepEqual([b.back, b.kept, (await s.all(id)).files.filter((f) => f.id === one.id).map((f) => f.scope), s.ls(id, "cleared")], [0, 1, ["shared"], []]);
  // 30 days over
  await s.f(id, "DELETE", `/${three.id}`, { ...agent });
  time += 30 * DAY + 1000;
  assert.equal((await s.f(id, "PUT", "", {}, { restore: true })).code, "no_file");
  l = await s.all(id);
  assert.deepEqual([l.cleared, s.ls(id, "cleared"), s.ls(id, "blobs").includes(sha(bytes(10 * KB, 3)))], [[], [], false]);
  // the person's delete, and one of the render's own code, is gone
  await s.allow(id);
  await s.f(id, "DELETE", `/${one.id}`, { hash: await s.hash(id), keep: 1 });
  await s.f(id, "DELETE", "", { scope: "all" });
  l = await s.all(id);
  assert.deepEqual([l.files, l.cleared, s.ls(id, "blobs")], [[], [], []]);
  // an agent can't delete a set for good
  const last = await s.add(id, "5", "5");
  const gone = await s.f(id, "DELETE", `/${last.id}`, agent);
  assert.equal((await s.f(id, "DELETE", "", { cleared: gone.set, ...agent })).code, "not_allowed");
  const more = await s.add(id, "6", "6");
  for (const x of ["../x", "short", "A".repeat(10)]) assert.equal((await s.f(id, "DELETE", `/${more.id}`, { ...agent, set: x })).status, 400, x);
});

test("clearing by scope: the person's own, shared, the visitors' own", async (t) => {
  const s = await setup(t, { env: PUB }), id = await s.make();
  await s.allow(id);
  const h = await s.hash(id);
  await s.add(id, "me", "1"); await s.add(id, "us", "2", { scope: "shared" });
  await s.add(id, "them", "3", { hash: h }, s.via(V1)); await s.add(id, "them shared", "4", { hash: h, scope: "shared" }, s.via(V1));
  const names = async () => (await s.all(id)).files.map((f) => f.name).sort();
  assert.equal((await s.f(id, "DELETE", "", { scope: "visitors" })).cleared, 1);
  assert.deepEqual(await names(), ["me", "them shared", "us"]);
  assert.equal((await s.f(id, "DELETE", "", { scope: "personal" })).cleared, 1);
  assert.deepEqual(await names(), ["them shared", "us"]);
  assert.equal((await s.f(id, "DELETE", "", { scope: "shared" })).bytes, 2);
  for (const scope of ["", "constructor", "../x"]) assert.equal((await s.f(id, "DELETE", "", { scope })).code, "bad_scope", scope);
  assert.equal((await s.f(id, "DELETE")).code, "bad_scope", "clearing says what");
});

// ---------- 9

test("a copy takes the shared files with the same ids and nobody's own; the trash and versions leave files whole", async (t) => {
  let free = 50 * 2 ** 30;
  const s = await setup(t, { statfs: () => ({ bsize: 4096, blocks: 100 * 2 ** 18, bavail: free / 4096 }) }), id = await s.make();
  const dup = async (x = id, mid) => s.req("POST", `/api/artifacts/${x}/duplicate`, mid ? { mid } : {});
  assert.equal((await dup()).files, undefined, "nothing kept, nothing said");
  const a = await s.add(id, "a.png", PNG, { scope: "shared" }), b = await s.add(id, "b", PNG, { scope: "shared" }), mine = await s.add(id, "mine", "mine"), gone = await s.add(id, "gone", "gone", { scope: "shared" });
  await s.f(id, "PUT", `/${a.id}/preview`, {}, JPEG);
  await s.f(id, "DELETE", `/${gone.id}`, { as: "agent", agent: "Claude" });
  const [c, same] = await Promise.all([dup(id, "page-mid-0001"), dup(id, "page-mid-0001")]);
  assert.equal(c.id, same.id, "asked twice at once is one copy");
  assert.deepEqual(c.files, { copied: 2, left: 1 });
  const l = await s.all(c.id);
  assert.deepEqual([l.files.map((f) => f.id).sort(), s.ls(c.id), s.ls(c.id, "blobs"), l.cleared], [[a.id, b.id].sort(), ["blobs", "shared"], [sha(PNG), `${sha(PNG)}.preview`], []]);
  assert.equal((await s.f(c.id, "GET", "", { hash: await s.hash(c.id) })).access, "ask", "no permission comes along");
  // each has its own from then on
  await s.f(id, "DELETE", "", { scope: "shared" });
  assert.deepEqual((await s.f(c.id, "GET", `/${a.id}`)).buf, PNG);
  // a disk with no hard links and no room: the copy is made without files, and says so
  const link = fs.promises.link;
  fs.promises.link = async () => { throw Object.assign(new Error("no links"), { code: "EPERM" }); };
  try {
    assert.deepEqual((await dup(c.id)).files, { copied: 2, left: 0 });
    free = 2 ** 30;
    const no = await dup(c.id);
    assert.deepEqual([no.status, no.files.copied, no.files.left, s.ls(no.id)], [201, 0, 2, []]);
    assert.match(no.files.error, /^This computer has 1 GB free and OpenRender leaves 2 GB of it alone, so the files didn't come along\./);
  } finally { fs.promises.link = link; free = 50 * 2 ** 30; }
  // versions
  const first = (await s.req("GET", `/api/artifacts/${id}/versions`)).list.at(-1).id;
  await s.allow(id);
  await s.write(id, "<p>two</p>");
  assert.equal((await s.req("POST", `/api/artifacts/${id}/versions/${first}/restore`, { base: await s.hash(id) })).status, 200);
  assert.deepEqual((await s.all(id)).files.map((f) => f.id), [mine.id]);
  // the trash
  const { trashId } = await s.req("DELETE", `/api/artifacts/${id}`);
  assert.equal((await s.f(id, "GET", "", { scope: "all" })).status, 404);
  assert.deepEqual((await s.req("GET", "/api/trash")).list.map((x) => [x.id, x.files]), [[id, 1]]);
  await s.req("POST", `/api/trash/${trashId}/restore`);
  assert.equal((await s.f(id, "GET", `/${mine.id}`)).buf.toString(), "mine");
  const again = (await s.req("DELETE", `/api/artifacts/${id}`)).trashId;
  await s.req("DELETE", `/api/trash/${again}`);
  assert.equal(fs.existsSync(path.join(s.dataDir, "trash", again)), false);
});

test("a render deleted while a file goes up: nothing is made in its place", async (t) => {
  const s = await setup(t);
  for (let n = 0; n < 8; n++) {
    const id = await s.make(), u = slow(s, `/api/artifacts/${id}/runtime/files?name=a`);
    u.req.write("a");
    await until(() => s.ls(id, "in").length === 1);
    const gone = s.req("DELETE", `/api/artifacts/${id}`);
    if (n % 2) await gone;
    u.req.end("b");
    const r = await u.answer;
    assert.ok(r.status === 404 || (r.status === 201 && !(n % 2)), `${r.status} ${r.error}`);
    await gone;
    assert.equal(fs.existsSync(path.join(s.dataDir, "artifacts", id)), false);
  }
});

// ---------- 10

test("a shared server says no in words; Details' storage shows Files", async (t) => {
  const secret = "s".repeat(40), s = await setup(t, { secret }), head = { "x-openrender-secret": secret };
  const id = (await s.req("POST", "/api/artifacts", { type: "whiteboard" }, head)).id;
  for (const [m, p, b] of [["GET", ""], ["POST", "", "x"], ["GET", "/f123456789012345"], ["PUT", "", { restore: true }], ["DELETE", ""]]) {
    const r = await s.f(id, m, p, {}, b, head);
    assert.deepEqual([r.status, r.code, r.error], [403, "not_here", "Files are kept only in OpenRender on your own computer."], m);
  }
  assert.equal((await s.req("POST", `/api/artifacts/${id}/duplicate`, {}, head)).files, undefined);
  const o = await setup(t), oid = await o.make();
  await o.add(oid, "a", bytes(5000));
  await o.req("PUT", `/api/artifacts/${oid}/runtime/storage`, { key: "k", value: "v" });
  const { parts } = await o.req("GET", `/api/artifacts/${oid}/storage`);
  assert.ok(parts.find((p) => p.label === "Files").bytes > 5000);
  assert.deepEqual(parts.map((p) => p.label).filter((l) => /Files|Saved/.test(l)), ["Saved data", "Files"]);
});

// ---------- after a fresh read

test("a copy opened while it is being made keeps every file", async (t) => {
  const s = await setup(t, {}), id = await s.make();
  for (let i = 0; i < 40; i++) await s.add(id, `a${i}`, bytes(50 + i, i + 1), { scope: "shared" });
  const old = new Date(Date.now() - 2 * HOUR);
  for (const n of s.ls(id, "blobs")) fs.utimesSync(s.dir(id, "blobs", n), old, old);
  const link = fs.promises.link;
  let looked = 0;
  // Somebody opens the copy as soon as its folder is there.
  fs.promises.link = async (a, b) => { const r = await link(a, b); if (b.includes(`${path.sep}blobs${path.sep}`) && looked++ === 20) { const to = b.split(path.sep).at(-5); await s.all(to); } return r; };
  t.after(() => { fs.promises.link = link; });
  const c = await s.req("POST", `/api/artifacts/${id}/duplicate`);
  assert.ok(looked > 20);
  assert.equal(c.files.copied, 40);
  assert.equal((await s.all(c.id)).files.length, 40);
});

test("what an agent or the person adds doesn't hang on what the render may do", async (t) => {
  const s = await setup(t), id = await s.make();
  await s.allow(id); await s.allow(id, "claude");
  const p = `/api/artifacts/${id}/runtime/files?`, one = slow(s, `${p}name=a.txt&as=agent&agent=Claude`), two = slow(s, `${p}name=b.txt&hash=${await s.hash(id)}`);
  one.req.write("aa"); two.req.write("bb");
  await until(() => s.ls(id, "in").length === 2);
  assert.equal((await s.req("DELETE", `/api/artifacts/${id}/runtime/allow`, {})).status, 200);
  await wait(30);
  one.req.end("a");
  assert.equal((await one.answer).status, 201);
  const r = await two.answer.catch(() => ({ status: 0 }));
  assert.notEqual(r.status, 201);
});

test("deleting all goes by the list the person saw", async (t) => {
  const s = await setup(t), id = await s.make(), seen = (l) => `${l.files.length}.${l.files[0]?.id || ""}`;
  await s.add(id, "a", bytes(5)); await s.add(id, "b", bytes(6));
  const l = await s.all(id);
  await wait(5);
  await s.add(id, "late", bytes(7));
  const no = await s.f(id, "DELETE", "", { scope: "all", seen: seen(l) });
  assert.deepEqual([no.status, no.code], [409, "changed"]);
  assert.match(no.error, /The files changed while you were looking\. Nothing was deleted\./);
  assert.equal((await s.all(id)).files.length, 3);
  assert.equal((await s.f(id, "DELETE", "", { scope: "all", seen: seen(await s.all(id)) })).cleared, 3);
});

test("a disk that tells time in whole seconds: what was just added or deleted is seen", async (t) => {
  const s = await setup(t), id = await s.make(), stat = fs.statSync;
  fs.statSync = (f, o) => { const r = stat(f, o); if (r && String(f).includes(".runtime") && r.isDirectory()) r.mtimeMs = 1000; return r; };
  t.after(() => { fs.statSync = stat; });
  const a = await s.add(id, "a", bytes(5));
  assert.equal((await s.all(id)).files.length, 1);
  const b = await s.add(id, "b", bytes(6));
  assert.deepEqual((await s.all(id)).files.map((x) => x.name).sort(), ["a", "b"]);
  assert.equal((await s.f(id, "DELETE", `/${b.id}`)).deleted, true);
  assert.equal((await s.f(id, "DELETE", `/${a.id}`, { keep: 1, set: "abcdefgh" })).deleted, true);
  assert.equal((await s.all(id)).files.length, 0);
  assert.equal((await s.f(id, "PUT", "", {}, { restore: true })).back, 1);
  assert.equal((await s.all(id)).files.length, 1);
});
