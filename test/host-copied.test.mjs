// The hosted site: a picture a design names but another one holds, on an instance that never opened that one, and what an
// import may unpack to. Each instance is a host of its own over one small stand-in for the database;
// supabase/tests/hosted-files.test.mjs runs the real one.

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHost, UPLOADS } from "../site/lib/supabase/host.mjs";
import { zip } from "../lib/zip.mjs";
import { ROOT } from "./helpers.mjs";

// The rows and the bucket. client(owner) sees that person's, as row level security has it; client(null), the service key, all.
function stand() {
  const rows = [], bucket = new Map(), seen = [], T = { rows, bucket, seen, refuse: null, down: null };
  const col = (r, c) => { const [name, ...rest] = c.trim().replace(/^\w+:/, "").split(/->>?/); let v = r[name]; for (const k of rest) v = v?.[k.replace(/"/g, "")]; return v != null && c.includes("->>") && typeof v !== "string" ? JSON.stringify(v) : v ?? null; };
  const names = (c) => c.split(",").map((x) => x.trim()).map((x) => [/^(\w+)(:|$|->)/.exec(x)[1], x]);
  const like = (p) => new RegExp(`^${p.replace(/[.*+?^${}()|[\]]/g, "\\$&").replace(/%/g, "[\\s\\S]*").replace(/\\\\_/g, "_")}$`, "i");
  let clock = Date.parse("2026-12-01T10:00:00Z");
  const now = () => new Date((clock += 1000)).toISOString();
  function from(owner) {
    let op = "select", cols = "id", v = null, one = false, max = Infinity, down = null;
    const tests = [], q = {}, where = (f) => { tests.push(f); return q; };
    const run = () => {
      if (down) return { data: null, error: { message: down } };
      let hit = rows.filter((r) => (owner == null || r.owner_id === owner) && tests.every((f) => f(r)));
      if (op === "insert") {
        const no = T.refuse?.(v);
        if (no) return { data: null, error: { code: "23514", message: no } };
        rows.push({ owner_id: owner, rev: 1, pinned: false, card: null, opened_at: null, deleted_at: null, ...structuredClone(v), created_at: now(), updated_at: now() });
        hit = [rows.at(-1)];
      } else if (op === "update") for (const r of hit) Object.assign(r, structuredClone(v), { updated_at: now() });
      else if (op === "delete") for (const r of hit) rows.splice(rows.indexOf(r), 1);
      else hit = [...hit].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      const data = hit.slice(0, max).map((r) => structuredClone(Object.fromEntries(names(cols).map(([n, c]) => [n, col(r, c)]))));
      return { data: one ? data[0] ?? null : data, error: null };
    };
    return Object.assign(q, {
      select(c) { cols = c; return q; }, insert(x) { op = "insert"; v = x; return q; }, update(x) { op = "update"; v = x; return q; }, delete() { op = "delete"; return q; },
      eq: (c, x) => where((r) => col(r, c) === x), is: (c, x) => where((r) => col(r, c) === x), in: (c, x) => where((r) => x.includes(col(r, c))),
      lt: (c, x) => where((r) => col(r, c) != null && col(r, c) < x), gt: (c, x) => where((r) => col(r, c) > x), not: (c, _, x) => where((r) => col(r, c) !== x),
      filter: (c, how, p) => { assert.equal(how, "match"); seen.push(p); down = T.down; return where((r) => new RegExp(p).test(col(r, c) ?? "")); },
      ilike: (c, p) => { seen.push(p); return where((r) => like(p).test(col(r, c) ?? "")); },
      order: () => q, limit(n) { max = n; return q; }, single() { one = true; return q; }, maybeSingle() { one = true; return q; },
      then: (ok, no) => Promise.resolve().then(run).then(ok, no),
    });
  }
  const storage = { from: () => ({
    upload: async (p, buf) => { bucket.set(p, Buffer.from(buf)); return { error: null }; },
    download: async (p) => (bucket.has(p) ? { data: new Blob([bucket.get(p)]), error: null } : { data: null, error: { message: "not found" } }),
    remove: async (list) => { for (const p of list) bucket.delete(p); return { error: null }; },
    list: async (pre, { offset }) => {
      const here = new Map();
      for (const p of bucket.keys()) if (p.startsWith(`${pre}/`)) { const [first, ...more] = p.slice(pre.length + 1).split("/"); here.set(first, { name: first, id: more.length ? null : p }); }
      return { data: [...here.values()].slice(offset, offset + 1000), error: null };
    },
  }) };
  return Object.assign(T, { client: (owner) => ({ from: () => from(owner), storage, rpc: async () => ({ data: null, error: null }) }) });
}

function setup(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "or-host-copied-")), db = stand(), hosts = [];
  const host = () => { const h = createHost({ repoRoot: ROOT, tmpRoot: path.join(tmp, String(hosts.length)) }); hosts.push(h); return h; };
  t.after(async () => { for (const h of hosts) await h.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
  const person = (id, key = id) => {
    const ctx = { supabase: db.client(key), user: { id, email: `${id}@example.invalid`, name: id } };
    const ask = async (h, method, url, body) => {
      const r = await h.handle({ method, url, headers: {}, body: body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)) }, ctx);
      return { status: r.status, headers: r.headers, buf: r.body, json: (() => { try { return JSON.parse(r.body.toString()); } catch { return null; } })() };
    };
    return { ask, async ok(...a) { const r = await ask(...a); assert.ok(r.status < 300, `${a[1]} ${a[2]}: ${r.status} ${r.buf}`); return r.json; } };
  };
  return { db, host, person, tmp };
}

const picture = () => { const bytes = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255]), crypto.randomBytes(40)]); return { bytes, name: crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 32) }; };
const board = (html) => `<!doctype html><html><body>${html}</body></html>`;
const add = (file, html, x = 0) => ({ op: "board.add", file, entry: { x, y: 0, w: 390, h: 300, title: file }, html: board(html) });
const left = (r) => JSON.parse(decodeURIComponent(r.headers["x-openrender-left-out"]));

test("a pasted artboard, picture and version keep their picture where the design they came from was never opened", async (t) => {
  const { db, host, person } = setup(t), ann = person("ann"), one = host();
  const [a, b] = [await ann.ok(one, "POST", "/api/artifacts", { type: "design", title: "From" }), await ann.ok(one, "POST", "/api/artifacts", { type: "design", title: "To" })];
  const [p, q] = [picture(), picture()], svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), s = crypto.createHash("sha256").update(svg).digest("hex").slice(0, 32);
  await ann.ok(one, "PUT", `/api/artifacts/${a.id}/files/assets/${p.name}.png`, p.bytes);
  await ann.ok(one, "PUT", `/api/artifacts/${a.id}/files/assets/${s}.svg`, svg);      // text: in the row, not the bucket
  await ann.ok(one, "PUT", `/api/artifacts/${b.id}/files/assets/${q.name}.png`, q.bytes);
  await ann.ok(one, "POST", `/api/artifacts/${b.id}/canvas/ops`, { ops: [add("A.dc.html", `<img src="../assets/${p.name}.png"><img src="../assets/${s}.svg"><img src="/_blob/${p.name}">`), { op: "note.add", id: "n", note: { kind: "image", src: `assets/${p.name}.png`, x: 500, y: 0, w: 9, h: 9 } }] });
  // Newer designs that only show the pictures don't stand in for the one that holds them.
  for (let i = 0; i < 4; i++) { const d = await ann.ok(one, "POST", "/api/artifacts", { type: "design", title: `Shows ${i}` }); await ann.ok(one, "POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [add("A.dc.html", `<img src="../assets/${p.name}.png"><img src="../assets/${s}.svg">`)] }); }

  const listed = await ann.ok(one, "GET", `/api/artifacts/${b.id}/versions`), [version] = listed.versions || listed;
  for (const url of [`files/assets/${p.name}.png`, `files/assets/${s}.svg`, `v/${version.id}/files/assets/${p.name}.png`]) {
    const r = await ann.ask(host(), "GET", `/a/${b.id}/${url}`);
    assert.equal(r.status, 200, url);
    assert.ok(r.buf.equals(url.endsWith("svg") ? svg : p.bytes), url);
  }
  const html = await ann.ask(host(), "GET", `/api/artifacts/${b.id}/export?format=html`);
  assert.deepEqual(left(html), []);
  assert.ok(html.buf.includes(p.bytes.toString("base64")));
  assert.deepEqual(left(await ann.ask(host(), "GET", `/api/artifacts/${b.id}/export?format=source`)), []);

  // Two designs that hold each other's pictures, asked for at once, don't wait for each other.
  await ann.ok(one, "POST", `/api/artifacts/${a.id}/canvas/ops`, { ops: [add("B.dc.html", `<img src="../assets/${q.name}.png">`)] });
  const fresh = host();
  const both = await Promise.race([Promise.all([ann.ask(fresh, "GET", `/api/artifacts/${a.id}/export?format=html`), ann.ask(fresh, "GET", `/api/artifacts/${b.id}/export?format=html`), ann.ask(fresh, "GET", `/a/${a.id}/files/assets/${q.name}.png`)]), new Promise((r) => setTimeout(r, 20000, null))]);
  assert.ok(both, "answered");
  assert.deepEqual(both.map((r) => r.status), [200, 200, 200]);

  // A picture nobody has: looked for once, not for every time the page asks.
  const gone = picture().name, h = host();
  for (let i = 0; i < 5; i++) assert.equal((await ann.ask(h, "GET", `/a/${b.id}/files/assets/${gone}.png`)).status, 404);
  assert.equal(db.seen.filter((x) => x.includes(gone.slice(0, 16))).length, 2);
  // Nor one whose design is in the trash.
  await ann.ok(one, "DELETE", `/api/artifacts/${a.id}`);
  assert.equal((await ann.ask(host(), "GET", `/a/${b.id}/files/assets/${p.name}.png`)).status, 404);
});

test("a page or an export with many pictures of other designs, some broken, asks for them all together", async (t) => {
  const { db, host, person } = setup(t), ann = person("ann"), one = host(), pics = Array.from({ length: 30 }, picture), broken = Array.from({ length: 24 }, () => picture().name);
  const make = (title) => ann.ok(one, "POST", "/api/artifacts", { type: "design", title });
  const to = await make("To"), svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), s = crypto.createHash("sha256").update(svg).digest("hex").slice(0, 32);
  const from = [await make("From 1"), await make("From 2"), await make("From 3")];
  for (const [i, p] of pics.entries()) await ann.ok(one, "PUT", `/api/artifacts/${from[i % 3].id}/files/assets/${p.name}.png`, p.bytes);
  await ann.ok(one, "PUT", `/api/artifacts/${from[0].id}/files/assets/${s}.svg`, svg);
  await ann.ok(one, "POST", `/api/artifacts/${to.id}/canvas/ops`, { ops: [add("A.dc.html", [...pics.map((p) => p.name), ...broken].map((n) => `<img src="../assets/${n}.png">`).join("") + `<img src="../assets/${s}.svg"><img src="/_blob/${pics[0].name}">`)] });
  db.seen.length = 0;
  const html = await ann.ask(host(), "GET", `/api/artifacts/${to.id}/export?format=html`);
  for (const n of broken) assert.ok(html.buf.includes(n), "a broken one keeps its name");
  for (const p of pics) assert.ok(html.buf.includes(p.bytes.toString("base64")));
  assert.equal(db.seen.length, 2);
  // The page asks for each on its own, all at once.
  db.seen.length = 0;
  const h = host(), got = await Promise.all([...broken, ...pics.map((p) => p.name)].map((n) => ann.ask(h, "GET", `/a/${to.id}/files/assets/${n}.png`)));
  assert.deepEqual(got.map((r) => r.status), [...broken.map(() => 404), ...pics.map(() => 200)]);
  assert.ok(db.seen.length <= 4, `${db.seen.length} searches`);
  // A search that fails is no answer: it is said, and asked again.
  const f = host();
  db.down = "no connection";
  assert.equal((await ann.ask(f, "GET", `/a/${to.id}/files/assets/${pics[0].name}.png`)).status, 502);
  db.down = null;
  assert.equal((await ann.ask(f, "GET", `/a/${to.id}/files/assets/${pics[0].name}.png`)).status, 200);
});

test("another person's picture is never found, by its address, in an export or with the service key", async (t) => {
  const { db, host, person } = setup(t), ann = person("ann"), bob = person("bob"), one = host(), p = picture();
  const a = await ann.ok(one, "POST", "/api/artifacts", { type: "design", title: "Ann's" });
  await ann.ok(one, "PUT", `/api/artifacts/${a.id}/files/assets/${p.name}.png`, p.bytes);
  // An SVG is text in the row, so nothing but the owner's id keeps it from the key that reads every row.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><title>${p.name}</title></svg>`, s = "ab".repeat(16);
  await ann.ok(one, "PUT", `/api/artifacts/${a.id}/files/assets/${s}.svg`, Buffer.from(svg));
  const b = await bob.ok(one, "POST", "/api/artifacts", { type: "design", title: "Bob's" });
  await bob.ok(one, "POST", `/api/artifacts/${b.id}/canvas/ops`, { ops: [add("A.dc.html", `<img src="../assets/${p.name}.png"><img src="/_blob/${p.name}"><img src="../assets/${s}.svg"><img src="/_blob/${s}">`)] });
  // The instance where Ann has hers open, a new one, and board frames' requests, made with a key that can read every row.
  for (const who of [bob, person("bob", null)]) for (const h of [one, host()]) {
    for (const url of [`/a/${b.id}/files/assets/${p.name}.png`, `/a/${b.id}/v/v1/files/assets/${p.name}.png`, `/a/${a.id}/files/assets/${p.name}.png`, `/_blob/${p.name}`, `/a/${b.id}/files/assets/${s}.svg`, `/a/${a.id}/files/assets/${s}.svg`, `/_blob/${s}`]) {
      const r = await who.ask(h, "GET", url);
      assert.equal(r.status, 404, url);
      assert.ok(!r.buf.includes(p.bytes) && !r.buf.includes(svg), url);
    }
    const out = await who.ask(h, "GET", `/api/artifacts/${b.id}/export?format=html`);
    assert.ok(!out.buf.includes(p.bytes.toString("base64")) && !out.buf.includes(Buffer.from(svg).toString("base64")) && left(out).length >= 2, "said as missing");
    assert.ok(!(await who.ask(h, "GET", `/api/artifacts/${b.id}/export?format=source`)).buf.includes(p.name + "</title>"));
  }
  assert.ok(db.seen.length > 0);
  assert.equal((await ann.ask(one, "GET", `/a/${a.id}/files/assets/${p.name}.png`)).status, 200);
});

test("an import that would unpack to too much, or can't be stored, says why and leaves nothing", async (t) => {
  const { db, host, person, tmp } = setup(t), ann = person("ann"), h = host();
  const bring = (files) => ann.ask(h, "POST", "/api/artifacts/import?title=Z", Buffer.isBuffer(files) ? files : zip(files, { deflate: true }));
  const A = { name: "project/A.dc.html", data: board("A") }, zeros = (n, mb) => Array.from({ length: n }, (_, i) => ({ name: `assets/z${i}.bin`, data: Buffer.alloc(mb << 20) }));
  const system = (data) => [A, { name: "openrender.json", data: JSON.stringify({ type: "design", title: "T", designSystem: { id: "nothere1", title: "Brand" } }) }, { name: "design-system.zip", data }];
  const noise = crypto.randomBytes(15 << 20), packed = zip([A, ...[0, 1, 2].map((i) => ({ name: `assets/n${i}.bin`, data: noise }))]);
  for (const [files, why] of [
    [[A, ...zeros(6, 15)], /unpacks to 91 MB, and can be at most 40 MB/],
    [[A, ...zeros(1, 15)], /\d times its own size, and more than 40 times isn't opened/],
    [[A, ...zeros(1, 25)], /assets\/z0\.bin is 25 MB unpacked, and a file in it can be at most 20 MB/],
    [packed, /unpacks to 46 MB, and can be at most 40 MB/],
    [[A, ...Array.from({ length: 700 }, (_, i) => ({ name: `assets/${i}.png`, data: "x" }))], /more than 600 files/],
    [system(zip(zeros(3, 15), { deflate: true })), /with its design system it is too big/],
    [system(zip(Array.from({ length: 599 }, (_, i) => ({ name: `assets/${i}.svg`, data: "x" })))), /with its design system it is too big/],
  ]) {
    const r = await bring(files);
    assert.equal(r.status, 400, String(r.buf).slice(0, 200));
    assert.match(r.json.error, why);
  }
  // The database refuses the design once its design system and its pictures are stored.
  db.refuse = (v) => (v.kind === "design" ? "new row violates check constraint" : null);
  const r = await bring([...system(zip([{ name: "README.md", data: "# Brand" }, { name: "assets/a/l.bin", data: Buffer.from([0, 255, 254]) }])), { name: "assets/p.png", data: picture().bytes }]);
  assert.equal(r.status, 502);
  assert.deepEqual([db.rows.length, db.bucket.size], [0, 0]);
  assert.deepEqual(fs.readdirSync(tmp, { recursive: true }).filter((f) => /artifact\.json$/.test(f)), [], "nor on the instance, its trash too");
  db.refuse = null;
  const fine = await ann.ok(h, "POST", "/api/artifacts/import?title=Z", zip([A, { name: "assets/p.png", data: picture().bytes }]));
  assert.equal(db.rows.length, 1);
  assert.equal(db.rows[0].id, fine.id);
});

test("an Excel file here is held to less than on a laptop, and says so", async (t) => {
  const { host, person } = setup(t), ann = person("ann"), h = host(), x = (name, data) => ({ name, data });
  const book = (cells) => zip([x("xl/workbook.xml", '<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>'), x("xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="r1" Type="http://x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'), x("xl/worksheets/sheet1.xml", `<worksheet><sheetData><row r="1">${cells}</row></sheetData></worksheet>`)], { deflate: true });
  const s = await ann.ok(h, "POST", "/api/artifacts", { type: "sheet", title: "S" });
  const send = (cells) => ann.ask(h, "POST", `/api/artifacts/${s.id}/sheet/import?format=xlsx`, book(cells));
  const many = await send(Array.from({ length: UPLOADS.xlsx.cells + 1 }, (_, i) => `<c r="B${i + 1}"><v>${(i * 7919) % 99991}</v></c>`).join(""));
  assert.equal(many.status, 400);
  assert.match(many.json.error, /Can't open this Excel file: .*200,000 cells/);
  // (While one is read nobody else on the instance is answered: 200,000 cells and 200 slides keep that to a second or two.)
  assert.ok(UPLOADS.xlsx.cells <= 200000 && UPLOADS.pptx.slides <= 200 && UPLOADS.pptx.html <= 6 << 20);
  const big = await send(" ".repeat(70 << 20));
  assert.match(big.json.error, /Can't open this Excel file: .*71 MB unpacked/);
  assert.equal((await send('<c r="A1"><v>5</v></c>')).status, 200);
});

test("a design of 500 small pictures, with its artboard and its own file, comes in whole on the hosted site", async (t) => {
  const { db, host, person } = setup(t), ann = person("ann"), h = host();
  const A = { name: "project/A.dc.html", data: board("A") };
  const files = [A, { name: "openrender.json", data: JSON.stringify({ type: "design", title: "Swatches" }) }, ...Array.from({ length: 500 }, (_, i) => ({ name: `assets/s${i}.png`, data: picture().bytes }))];
  const r = await ann.ask(h, "POST", "/api/artifacts/import?title=Swatches", zip(files, { deflate: true }));
  assert.equal(r.status, 201, String(r.buf).slice(0, 200));
  assert.equal(db.rows.length, 1);
  assert.ok(db.bucket.size >= 500, `every picture stored: ${db.bucket.size}`);
});
