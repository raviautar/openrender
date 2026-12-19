// A design from a .zip and pictures in a design on the hosted site, over two server instances and the real database.
//
// Needs the local Supabase (supabase/README.md): node --test supabase/tests/hosted-files.test.mjs

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const { createClient } = createRequire(path.join(REPO, "site", "package.json"))("@supabase/supabase-js");
const { createHost, filesUnder, BUCKET } = await import(path.join(REPO, "site", "lib", "supabase", "host.mjs"));
const { findBrowser } = await import(path.join(REPO, "lib", "thumbs.mjs"));
const { zip, readZip } = await import(path.join(REPO, "lib", "zip.mjs"));
const CHROME = findBrowser();

const S = (() => { const out = execFileSync("supabase", ["status", "-o", "json"], { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); return JSON.parse(out.slice(out.indexOf("{"))); })();
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(S.API_URL, S.SERVICE_ROLE_KEY, opts);
const people = [];
let tmp, one, two, ann, bob;

async function person() {
  const client = createClient(S.API_URL, S.ANON_KEY, opts);
  const email = `hf-${crypto.randomBytes(4).toString("hex")}@test.openrender.local`, password = crypto.randomBytes(12).toString("hex");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  assert.ifError((await client.auth.signInWithPassword({ email, password })).error);
  people.push(data.user.id);
  return { supabase: client, user: { id: data.user.id, email, name: "Mo" } };
}
before(async () => {
  [ann, bob] = [await person(), await person()];
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "or-files-"));
  const browser = CHROME ? { path: CHROME, ready: async () => CHROME } : null;
  one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "one"), browser });
  two = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "two"), browser });
});
after(async () => {
  await one?.close(); await two?.close();
  for (const id of people) { const left = await filesUnder(admin.storage.from(BUCKET), id); if (left.length) await admin.storage.from(BUCKET).remove(left); await admin.auth.admin.deleteUser(id); }
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const ask = async (host, who, method, url, body) => {
  const bytes = Buffer.isBuffer(body);
  const r = await host.handle({ method, url: `http://localhost:3000${url}`, headers: body ? { "content-type": bytes ? "application/zip" : "application/json" } : {}, body: body ? (bytes ? body : Buffer.from(JSON.stringify(body))) : null }, who);
  let data = null;
  try { data = JSON.parse(r.body.toString()); } catch {}
  return { status: r.status, headers: r.headers, data, body: r.body };
};
const ok = (r, what) => { assert.ok(r.status < 300, `${what}: ${r.status} ${r.body.toString().slice(0, 300)}`); return r.data; };
const bring = (host, who, files, title = "Zip") => ask(host, who, "POST", `/api/artifacts/import?title=${title}`, Buffer.isBuffer(files) ? files : zip(files, { deflate: true }));
const rows = async (who) => (await who.supabase.from("renders").select("id").is("deleted_at", null)).data.map((r) => r.id);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const hash = crypto.createHash("sha256").update(PNG).digest("hex").slice(0, 32);
const board = (html) => `<!doctype html><html><body style="width:390px;height:300px">${html}</body></html>`;

test("a design out as its source and in again, its pictures and design system with it, while another instance has the list open", async () => {
  const sys = ok(await ask(one, ann, "POST", "/api/artifacts", { type: "design-system", title: "Harbor" }), "system");
  const d = ok(await ask(one, ann, "POST", "/api/artifacts", { type: "design", title: "Shop" }), "design"), at = `/api/artifacts/${d.id}`;
  ok(await ask(one, ann, "PUT", `${at}/files/assets/${hash}.png`, PNG), "picture");
  ok(await ask(one, ann, "POST", `${at}/canvas/ops`, { ops: [
    { op: "board.add", file: "A.dc.html", entry: { x: 0, y: 0, w: 390, h: 300, title: "A" }, html: board(`<h1>Linen</h1><img src="../assets/${hash}.png" style="width:100px;height:100px">`) },
    { op: "note.add", id: "pic", note: { kind: "image", src: `assets/${hash}.png`, alt: "A dot", x: 500, y: 0, w: 200, h: 200 } },
  ] }), "board and picture");
  ok(await ask(one, ann, "PATCH", at, { designSystem: sys.id }), "linked");
  const out = await ask(two, ann, "GET", `${at}/export?format=source`);
  ok(out, "source, from the instance that never opened it");
  assert.ok(readZip(out.body).some((f) => f.name.endsWith(`${hash}.png`) && f.data.equals(PNG)), readZip(out.body).map((f) => f.name).join());

  // Bob, who has none of it, has his list open in the other instance.
  assert.deepEqual(ok(await ask(two, bob, "GET", "/api/artifacts"), "list"), []);
  const listing = (async () => { for (let i = 0; i < 12; i++) ok(await ask(two, bob, "GET", "/api/artifacts"), "list meanwhile"); })();
  const made = ok(await bring(one, bob, out.body), "import");
  await listing;
  assert.deepEqual(made.skipped, []);
  const listed = ok(await ask(two, bob, "GET", "/api/artifacts"), "list after");
  assert.deepEqual(listed.map((r) => r.type).sort(), ["design", "design-system"]);
  assert.ok(listed.find((r) => r.id === made.id).card?.preview, "with its picture on the card");
  const canvas = ok(await ask(two, bob, "GET", `/api/artifacts/${made.id}/canvas`), "opened on the other instance").canvas;
  assert.equal(canvas.boards["A.dc.html"].title, "A");
  const note = Object.values(canvas.notes).find((n) => n.kind === "image");
  for (const host of [one, two]) {
    const pic = await ask(host, bob, "GET", `/a/${made.id}/files/${note.src}`);
    assert.equal(pic.status, 200); assert.ok(pic.body.equals(PNG));
  }
  assert.equal(ok(await ask(two, bob, "GET", `/api/artifacts/${made.id}`), "meta").designSystem, made.designSystem);
  assert.equal((await ask(two, bob, "GET", at)).status, 404, "Ann's stays Ann's");
  assert.equal((await ask(two, ann, "GET", `/api/artifacts/${made.id}`)).status, 404);

  // The picture in every kind of export, from the instance that didn't make it.
  const html = ok(await ask(two, bob, "GET", `/api/artifacts/${made.id}/export?format=html`), "html") ?? null;
  assert.equal(html, null);
  const file = (await ask(two, bob, "GET", `/api/artifacts/${made.id}/export?format=html`));
  assert.ok(file.body.toString().includes(PNG.toString("base64").slice(0, 60)), "inside the one file");
  assert.equal(decodeURIComponent(file.headers["x-openrender-left-out"]), "[]");
  if (CHROME) {
    const pptx = await ask(two, bob, "GET", `/api/artifacts/${made.id}/export?format=pptx`);
    ok(pptx, "PowerPoint");
    assert.ok(readZip(pptx.body).some((f) => /media\//.test(f.name)), "its picture in it");
    assert.equal(ok(await ask(two, bob, "GET", `/api/artifacts/${made.id}/export?format=pdf`), "PDF") ?? "pdf", "pdf");
    const png = await ask(two, bob, "POST", `/api/artifacts/${made.id}/export`, { page: canvas.pages[0].id });
    ok(png, "a page's picture"); assert.equal(png.body.subarray(1, 4).toString(), "PNG");
  }
});

test("a broken .zip, a password, names that lead out and one that unpacks to too much: said in words, and nothing is left behind", async () => {
  const before = await rows(bob);
  const good = zip([{ name: "A.dc.html", data: board("A") }], { deflate: true });
  const cut = good.subarray(0, good.length - 30), hurt = Buffer.from(good);
  hurt[45] ^= 0xff;
  for (const [what, buf] of [["not a zip", Buffer.from("hello")], ["empty", zip([])], ["cut short", cut], ["a byte changed", hurt], ["no design in it", zip([{ name: "notes.txt", data: "x" }])], ["a damaged canvas.json", zip([{ name: "project/canvas.json", data: "{oops" }, { name: "project/A.dc.html", data: board("A") }])]]) {
    const r = await bring(one, bob, buf);
    assert.equal(r.status, 400, `${what}: ${r.status} ${r.body}`);
    assert.ok(r.data.error.length > 10 && !/undefined|null|Error:/.test(r.data.error), r.data.error);
  }
  // Says 10 bytes, is 60 MB; and one that says so.
  const big = zip([{ name: "A.dc.html", data: board("A") }, { name: "assets/z.png", data: Buffer.alloc(60 << 20) }], { deflate: true });
  assert.equal((await bring(one, bob, big)).status, 400);
  const lying = Buffer.from(big), central = lying.lastIndexOf(Buffer.from("assets/z.png")) - 46;
  lying.writeUInt32LE(10, central + 24);
  assert.equal((await bring(one, bob, lying)).status, 400);
  const many = zip([{ name: "A.dc.html", data: board("A") }, ...Array.from({ length: 8 }, (_, i) => ({ name: `assets/z${i}.bin`, data: Buffer.alloc(45 << 20) }))], { deflate: true });
  assert.ok(many.length < 4 << 20, "it fits in a request");
  assert.equal((await bring(one, bob, many)).status, 400);
  assert.deepEqual((await rows(bob)).sort(), before.sort(), "no render of it");

  const root = path.join(tmp, "one");
  const r = await bring(one, bob, zip([
    { name: "project/A.dc.html", data: board("A") }, { name: "../../../escaped.html", data: "out" }, { name: "/etc/escaped.html", data: "out" }, { name: "project/../../escaped.html", data: "out" },
    { name: "project/..\\..\\escaped.html", data: "out" }, { name: "C:\\escaped.html", data: "out" }, { name: "project/.versions/index.json", data: "[]" }, { name: "artifact.json", data: '{"id":"x","owner":"y"}' }, { name: "comments.json", data: "{}" },
  ]));
  const made = ok(r, "names");
  assert.ok(made.skipped.length >= 5, made.skipped.join("\n"));
  assert.deepEqual(fs.readdirSync(tmp, { recursive: true }).filter((f) => /escaped/.test(f)), []);
  assert.ok(!fs.existsSync("/etc/escaped.html") && fs.existsSync(root));
  const held = (await bob.supabase.from("renders").select("content").eq("id", made.id).single()).data.content;
  assert.ok(![...Object.keys(held.files), ...Object.keys(held.blobs)].some((f) => /escaped|^\.\.|^comments/.test(f)), Object.keys(held.files).join());
});

test("HTML and SVG with scripts from a .zip run in a box of their own, with nobody's session", async () => {
  const evil = `<svg xmlns="http://www.w3.org/2000/svg"><script>fetch("/api/artifacts")</script></svg>`;
  const made = ok(await bring(one, bob, [{ name: "project/A.dc.html", data: board(`<script>fetch("/api/artifacts").then(r=>r.text()).then(t=>document.title=t)</script><img src="x" onerror="alert(1)">`) }, { name: "project/page.html", data: "<script>top.location='https://example.invalid'</script>" }, { name: "assets/evil.svg", data: evil }, { name: "project/canvas.json", data: JSON.stringify({ title: "<img src=x onerror=alert(1)>", pages: [{ id: "p1", name: "</script><script>alert(1)</script>" }], boards: { "A.dc.html": { x: 0, y: 0, w: 390, h: 300, title: "\"><script>alert(1)</script>" } } }) }]), "import");
  for (const f of ["project/A.dc.html", "project/page.html", "assets/evil.svg"]) {
    const r = await ask(two, bob, "GET", `/a/${made.id}/files/${f}`);
    ok(r, f);
    const csp = String(r.headers["content-security-policy"]);
    assert.match(csp, /(^|;)\s*sandbox\b/, `${f}: ${csp}`);
    assert.doesNotMatch(csp, /allow-same-origin/);
  }
  const page = await ask(two, bob, "GET", `/a/${made.id}`);
  assert.ok(!page.body.toString().includes("<script>alert(1)</script>"));
});

test("a board copied into another design keeps the picture it names, on an instance that never opened the first", { todo: "the host loads the render that holds a picture only for /_blob/, not for /a/<id>/files/assets/<hash>" }, async () => {
  const [from, to] = [ok(await ask(one, ann, "POST", "/api/artifacts", { type: "design", title: "From" }), "from"), ok(await ask(one, ann, "POST", "/api/artifacts", { type: "design", title: "To" }), "to")];
  const bytes = Buffer.concat([PNG, crypto.randomBytes(8)]), name = crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 32);
  ok(await ask(one, ann, "PUT", `/api/artifacts/${from.id}/files/assets/${name}.png`, bytes), "picture");
  ok(await ask(one, ann, "POST", `/api/artifacts/${to.id}/canvas/ops`, { ops: [{ op: "board.add", file: "A.dc.html", entry: { x: 0, y: 0, w: 390, h: 300, title: "A" }, html: board(`<img src="../assets/${name}.png">`) }] }), "pasted board");
  assert.equal((await ask(one, ann, "GET", `/a/${to.id}/files/assets/${name}.png`)).status, 200, "where both are open");
  const fresh = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "three") });
  try {
    assert.equal((await ask(fresh, ann, "GET", `/a/${to.id}/files/assets/${name}.png`)).status, 200, "on a fresh instance");
    const out = await ask(fresh, ann, "GET", `/api/artifacts/${to.id}/export?format=html`);
    assert.equal(decodeURIComponent(out.headers["x-openrender-left-out"]), "[]", "in its export");
  } finally { await fresh.close(); }
});
