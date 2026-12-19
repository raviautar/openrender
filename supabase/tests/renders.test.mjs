// Renders on Supabase: the access rules (one person never reads or changes another's render or files) and the
// hosted OpenRender (site/lib/supabase/host.mjs) loading, answering and saving renders through them.
//
// Runs against the local Supabase: `supabase start`, then `node --test supabase/tests/`. The URL and keys come
// from `supabase status` (or SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY); nothing is printed.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const require = createRequire(path.join(REPO, "site", "package.json"));
const { createClient } = require("@supabase/supabase-js");
const { createHost, purgeExpired, BUCKET } = await import(path.join(REPO, "site", "lib", "supabase", "host.mjs"));
const { allow } = await import(path.join(REPO, "site", "lib", "supabase", "limits.mjs"));
const { findBrowser } = await import(path.join(REPO, "lib", "thumbs.mjs"));
// This machine's Chrome stands in for the serverless Chromium the site runs on Vercel.
const CHROME = findBrowser();
const browser = CHROME ? { path: CHROME, ready: async () => CHROME } : null;

function localEnv() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { url: process.env.SUPABASE_URL, anon: process.env.SUPABASE_ANON_KEY, service: process.env.SUPABASE_SERVICE_ROLE_KEY };
  }
  const out = execFileSync("supabase", ["status", "-o", "json"], { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const j = JSON.parse(out.slice(out.indexOf("{")));
  return { url: j.API_URL, anon: j.ANON_KEY, service: j.SERVICE_ROLE_KEY };
}

const env = localEnv();
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(env.url, env.service, opts);
const anon = createClient(env.url, env.anon, opts);
const run = crypto.randomBytes(4).toString("hex");
const made = [];
let A, B, tmp;

async function person(tag) {
  const email = `${tag}-${run}@test.openrender.local`;
  const password = crypto.randomBytes(12).toString("hex");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  made.push(data.user.id);
  const client = createClient(env.url, env.anon, opts);
  const s = await client.auth.signInWithPassword({ email, password });
  if (s.error) throw s.error;
  return { client, user: { id: data.user.id, email } };
}

const req = (method, url, body) => ({
  method, url: `http://localhost:3000${url}`,
  headers: body ? { "content-type": "application/json" } : {},
  body: body ? Buffer.from(JSON.stringify(body)) : null,
});
const asJson = (r) => JSON.parse(r.body.toString("utf8"));

before(async () => {
  A = await person("a");
  B = await person("b");
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "or-host-test-"));
});

after(async () => {
  for (const id of made) await admin.auth.admin.deleteUser(id);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------- the table's rules

test("a person reads, changes and deletes only their own renders", async () => {
  const { data: mine, error } = await A.client.from("renders").insert({ kind: "doc", title: "A's secret plan", content: { files: { "doc/t1.md": "# secret" }, blobs: {} } }).select().single();
  assert.ifError(error);
  assert.equal(mine.owner_id, A.user.id, "owner is the person who made it");
  assert.match(mine.id, /^[1-9A-HJ-NP-Za-km-z]{12}$/, "id like OpenRender's own");

  const seen = await B.client.from("renders").select("id").eq("id", mine.id);
  assert.deepEqual(seen.data, [], "B can't see A's render by id");
  const all = await B.client.from("renders").select("id");
  assert.ok(!all.data.some((r) => r.id === mine.id), "nor in B's list");

  const upd = await B.client.from("renders").update({ title: "pwned" }).eq("id", mine.id).select();
  assert.deepEqual(upd.data, [], "B's update touches nothing");
  const del = await B.client.from("renders").delete().eq("id", mine.id).select();
  assert.deepEqual(del.data, [], "B's delete touches nothing");

  const still = await A.client.from("renders").select("title").eq("id", mine.id).single();
  assert.equal(still.data.title, "A's secret plan");

  const signedOut = await anon.from("renders").select("id");
  assert.ok(signedOut.error || signedOut.data.length === 0, "signed out sees nothing");

  const gone = await A.client.from("renders").delete().eq("id", mine.id).select("id");
  assert.equal(gone.data.length, 1, "A deletes their own");
});

test("nobody makes a render in someone else's name or hands one over", async () => {
  const forged = await B.client.from("renders").insert({ kind: "doc", title: "x", owner_id: A.user.id }).select();
  assert.ok(forged.error, "owner_id can't be set by the caller");

  const { data: mine } = await A.client.from("renders").insert({ kind: "design", title: "mine" }).select().single();
  const moved = await A.client.from("renders").update({ owner_id: B.user.id }).eq("id", mine.id).select();
  assert.ok(moved.error, "owner_id can't be changed");
  const bad = await A.client.from("renders").insert({ kind: "nonsense" }).select();
  assert.ok(bad.error, "only OpenRender's kinds");
  await A.client.from("renders").delete().eq("id", mine.id);
});

test("assets: only the owner's folder in the bucket", async () => {
  const file = `${A.user.id}/r1/assets/pic.png`;
  const up = await A.client.storage.from(BUCKET).upload(file, Buffer.from([137, 80, 78, 71]), { contentType: "image/png" });
  assert.ifError(up.error);
  const got = await A.client.storage.from(BUCKET).download(file);
  assert.ifError(got.error);

  const peek = await B.client.storage.from(BUCKET).download(file);
  assert.ok(peek.error, "B can't read A's file");
  const listed = await B.client.storage.from(BUCKET).list(`${A.user.id}/r1/assets`);
  assert.deepEqual(listed.data || [], [], "nor list A's folder");
  const plant = await B.client.storage.from(BUCKET).upload(`${A.user.id}/r1/assets/evil.png`, Buffer.from("x"));
  assert.ok(plant.error, "nor write into it");
  const signedOut = await anon.storage.from(BUCKET).download(file);
  assert.ok(signedOut.error, "signed out can't read it");

  await A.client.storage.from(BUCKET).remove([file]);
});

// ---------- the hosted OpenRender

test("hosted: a design is made, opened and edited through OpenRender's own API, and saved to the row", async () => {
  const host = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h1") });
  const ctxA = { supabase: A.client, user: A.user };
  const made = await host.create(A.client, A.user, { kind: "design", title: "Landing" });
  assert.ok(made.id);

  const row = (await A.client.from("renders").select("kind, title, content, rev").eq("id", made.id).single()).data;
  assert.equal(row.kind, "design");
  assert.equal(row.title, "Landing");
  assert.ok(row.content.files["project/canvas.json"], "the design's canvas.json is in the row");

  const page = await host.handle(req("GET", `/a/${made.id}`), ctxA);
  assert.equal(page.status, 200);
  assert.match(page.headers["content-type"], /html/);

  const ops = [{ op: "board.add", file: "Home.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 844, title: "Home" }, html: "<!doctype html><p>Hello hosted</p>\n" }];
  const w = await host.handle(req("POST", `/api/artifacts/${made.id}/canvas/ops`, { ops, as: "agent", name: "test" }), ctxA);
  assert.equal(w.status, 200, w.body.toString());

  const after = (await A.client.from("renders").select("content, rev").eq("id", made.id).single()).data;
  assert.equal(after.rev, row.rev + 1, "one write, one rev");
  assert.equal(after.content.files["project/Home.dc.html"], "<!doctype html><p>Hello hosted</p>\n");
  assert.ok(JSON.parse(after.content.files["project/canvas.json"]).boards["Home.dc.html"]);

  const file = await host.handle(req("GET", `/a/${made.id}/files/project/Home.dc.html`), ctxA);
  assert.equal(file.status, 200);
  assert.match(file.body.toString(), /Hello hosted/);

  const list = asJson(await host.handle(req("GET", "/api/artifacts"), ctxA));
  assert.ok(list.some((a) => a.id === made.id && a.type === "design"));
  await host.close();
});

test("hosted: someone else's render is not there for them, not even through the viewer", async () => {
  const host = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h2") });
  const made = await host.create(A.client, A.user, { kind: "doc", title: "A's doc" });
  const ctxB = { supabase: B.client, user: B.user };
  for (const [m, u, b] of [
    ["GET", `/a/${made.id}`], ["GET", `/api/artifacts/${made.id}`], ["GET", `/api/artifacts/${made.id}/doc/tabs/t1`],
    ["PUT", `/api/artifacts/${made.id}/doc/tabs/t1`, { markdown: "hijacked" }], ["DELETE", `/api/artifacts/${made.id}`],
  ]) {
    const r = await host.handle(req(m, u, b), ctxB);
    assert.equal(r.status, 404, `${m} ${u} as B`);
  }
  const listB = asJson(await host.handle(req("GET", "/api/artifacts"), ctxB));
  assert.ok(!listB.some((a) => a.id === made.id));
  const signedOut = await host.handle(req("GET", `/api/artifacts/${made.id}`), { supabase: anon, user: null });
  assert.equal(signedOut.status, 401);
  await host.close();
});

test("hosted: a doc's text saves to the row, and a second instance sees it and writes on top", async () => {
  const one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h3a") });
  const two = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h3b") });
  const ctx = { supabase: A.client, user: A.user };
  const made = await one.create(A.client, A.user, { kind: "doc", title: "Notes" });

  const t1 = asJson(await one.handle(req("GET", `/api/artifacts/${made.id}/doc/tabs/t1`), ctx));
  const put = await one.handle(req("PUT", `/api/artifacts/${made.id}/doc/tabs/t1`, { markdown: "# Plan\n\nFirst line.\n", base: t1.hash }), ctx);
  assert.equal(put.status, 200, put.body.toString());

  // The other instance loads the latest from the row.
  const seen = asJson(await two.handle(req("GET", `/api/artifacts/${made.id}/doc/tabs/t1`), ctx));
  assert.equal(seen.markdown, "# Plan\n\nFirst line.\n");
  const put2 = await two.handle(req("PUT", `/api/artifacts/${made.id}/doc/tabs/t1`, { markdown: "# Plan\n\nFirst line.\n\nSecond line.\n", base: seen.hash }), ctx);
  assert.equal(put2.status, 200);

  // The first instance is now behind: its next write reads the row again before it applies.
  const rename = await one.handle(req("PATCH", `/api/artifacts/${made.id}`, { title: "Notes, renamed" }), ctx);
  assert.equal(rename.status, 200, rename.body.toString());
  const row = (await A.client.from("renders").select("title, content").eq("id", made.id).single()).data;
  assert.equal(row.title, "Notes, renamed");
  assert.equal(row.content.files["doc/t1.md"], "# Plan\n\nFirst line.\n\nSecond line.\n", "the other instance's text survived");

  // Delete moves it to the trash: out of the list and not found at once, back with restore.
  const del = await one.handle(req("DELETE", `/api/artifacts/${made.id}`), ctx);
  assert.equal(del.status, 200);
  const trashed = (await A.client.from("renders").select("deleted_at").eq("id", made.id).single()).data;
  assert.ok(trashed.deleted_at, "in the trash");
  assert.ok(!(await one.list(A.client, A.user)).some((r) => r.id === made.id), "not in the list");
  assert.equal((await two.handle(req("GET", `/api/artifacts/${made.id}/doc/tabs/t1`), ctx)).status, 404, "not found from another instance");
  const inTrash = (await one.trashed(A.client, A.user)).find((r) => r.id === made.id);
  assert.equal(inTrash?.title, "Notes, renamed", "the Trash page lists it");
  assert.equal(new Date(inTrash.goesAt).getTime() - new Date(inTrash.deletedAt).getTime(), 30 * 86400000, "with the day it goes for good");
  assert.ok(!(await one.trashed(B.client, B.user)).some((r) => r.id === made.id), "never in someone else's Trash");
  await one.restore(A.client, A.user, made.id);
  assert.ok(!(await one.trashed(A.client, A.user)).some((r) => r.id === made.id), "out of the Trash once it's back");
  const back = asJson(await two.handle(req("GET", `/api/artifacts/${made.id}/doc/tabs/t1`), ctx));
  assert.equal(back.markdown, "# Plan\n\nFirst line.\n\nSecond line.\n", "Undo brings it back whole");
  const listed = (await one.list(A.client, A.user)).find((r) => r.id === made.id);
  assert.equal(listed.summary, "Plan", "the list shows a doc's first line");

  // Older than the trash keeps: gone for good the next time the list is read.
  await one.remove(A.client, A.user, made.id);
  await admin.from("renders").update({ deleted_at: new Date(Date.now() - 31 * 86400000).toISOString() }).eq("id", made.id);
  await one.list(A.client, A.user);
  const gone = await admin.from("renders").select("id").eq("id", made.id);
  assert.deepEqual(gone.data, [], "purged after 30 days");
  await one.close();
  await two.close();
});

test("hosted: binary files go to the owner's folder in the bucket and come back", async () => {
  const host = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h4"), hashedFiles: true });
  const ctx = { supabase: A.client, user: A.user };
  const made = await host.create(A.client, A.user, { kind: "doc", title: "With a picture" });
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 255, 1, 2, 3]);
  const put = await host.handle({ method: "PUT", url: `http://localhost:3000/api/artifacts/${made.id}/files/assets/pic.png`, headers: { "content-type": "image/png" }, body: png }, ctx);
  assert.ok(put.status < 300, put.body.toString());
  const row = (await A.client.from("renders").select("content").eq("id", made.id).single()).data;
  assert.ok(row.content.blobs["assets/pic.png"], "listed as a blob");
  assert.ok(!row.content.files["assets/pic.png"]);
  const { data } = await A.client.storage.from(BUCKET).download(`${A.user.id}/${made.id}/${row.content.blobs["assets/pic.png"].key}`);
  assert.ok(Buffer.from(await data.arrayBuffer()).equals(png));

  const fresh = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h4b") });
  const back = await fresh.handle(req("GET", `/a/${made.id}/files/assets/pic.png`), ctx);
  assert.equal(back.status, 200);
  assert.ok(back.body.equals(png), "a fresh instance serves it from the bucket");

  await host.handle(req("DELETE", `/api/artifacts/${made.id}`), ctx);
  const kept = await A.client.storage.from(BUCKET).list(`${A.user.id}/${made.id}/.blobs`);
  assert.equal(kept.data.length, 1, "in the trash, its files stay for Undo");
  await host.purge(A.client, A.user, made.id);
  const left = await A.client.storage.from(BUCKET).list(`${A.user.id}/${made.id}`);
  assert.deepEqual(left.data, [], "deleting it for good empties its folder");
  await host.close();
  await fresh.close();
});

test("hosted: the comment inbox lists every render's threads, not just the renders this instance has open", async () => {
  const one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h5a") });
  const two = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h5b") });
  const ctx = { supabase: A.client, user: A.user };
  const doc = await one.create(A.client, A.user, { kind: "doc", title: "Has a comment" });
  const said = await one.handle(req("POST", `/api/artifacts/${doc.id}/comments`, { text: "Tighten the intro" }), ctx);
  assert.ok(said.status < 300, said.body.toString());

  // A fresh instance has never opened the doc, and still lists its thread.
  const open = asJson(await two.handle(req("GET", "/api/comments"), ctx));
  assert.ok(open.some((t) => t.artifact?.id === doc.id && t.messages?.[0]?.text === "Tighten the intro"), JSON.stringify(open));
  const one4 = asJson(await two.handle(req("GET", `/api/comments?id=${doc.id}`), ctx));
  assert.equal(one4.length, 1);

  // In the trash: out of the inbox, on the instance that had it loaded too.
  await one.handle(req("DELETE", `/api/artifacts/${doc.id}`), ctx);
  const after = asJson(await two.handle(req("GET", "/api/comments"), ctx));
  assert.ok(!after.some((t) => t.artifact?.id === doc.id), "a trashed render's threads leave the inbox");

  // Someone else's inbox never shows it.
  const theirs = asJson(await two.handle(req("GET", "/api/comments?status=all"), { supabase: B.client, user: B.user }));
  assert.ok(!theirs.some((t) => t.artifact?.id === doc.id));
  await one.purge(A.client, A.user, doc.id);
  await one.close();
  await two.close();
});

test("hosted: a deck links to a design system and uses its look, from an instance that never opened the system", async () => {
  const one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h6a") });
  const two = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h6b") });
  const ctx = { supabase: A.client, user: A.user };
  const sys = await one.create(A.client, A.user, { kind: "design-system", title: "Brand" });
  const deck = await two.create(A.client, A.user, { kind: "slides", title: "Pitch" });

  const link = await two.handle(req("PATCH", `/api/artifacts/${deck.id}`, { designSystem: sys.id }), ctx);
  assert.equal(link.status, 200, link.body.toString());
  const fresh = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h6c") });
  const used = await fresh.handle(req("GET", `/api/artifacts/${deck.id}/system`), ctx);
  assert.equal(used.status, 200, used.body.toString());
  const j = asJson(used);
  assert.equal(j.designSystem, sys.id);
  assert.ok(j.href.includes(sys.id));

  // Linking to someone else's system fails like a missing one.
  const theirs = await one.create(B.client, B.user, { kind: "design-system", title: "Not yours" });
  const bad = await two.handle(req("PATCH", `/api/artifacts/${deck.id}`, { designSystem: theirs.id }), ctx);
  assert.equal(bad.status, 400, bad.body.toString());
  for (const [who, id] of [[A, sys.id], [A, deck.id], [B, theirs.id]]) await one.purge(who.client, who.user, id);
  await one.close();
  await two.close();
  await fresh.close();
});

test("hosted: opening reads no version files, a write keeps them, and anything about versions fetches them", async () => {
  const one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h7a") });
  const ctx = { supabase: A.client, user: A.user };
  const made = await one.create(A.client, A.user, { kind: "doc", title: "Versioned" });
  // A binary version file and a picture, as an imported design has them.
  const pic = Buffer.from([137, 80, 78, 71, 0, 1, 2, 3]);
  const old = Buffer.from([0, 9, 8, 7, 6, 5]);
  for (const [rel, buf] of [["assets/pic.png", pic], [".versions/blobs/old1", old]]) {
    const { error } = await A.client.storage.from(BUCKET).upload(`${A.user.id}/${made.id}/${rel}`, buf, { upsert: true });
    assert.ifError(error);
  }
  const row0 = (await A.client.from("renders").select("content, rev").eq("id", made.id).single()).data;
  row0.content.blobs = { "assets/pic.png": { size: pic.length }, ".versions/blobs/old1": { size: old.length } };
  await A.client.from("renders").update({ content: row0.content, rev: row0.rev + 1 }).eq("id", made.id);

  const two = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h7b") });
  const page = await two.handle(req("GET", `/a/${made.id}`), ctx);
  assert.equal(page.status, 200);
  const dir = path.join(two.people.get(A.user.id).dataDir, "artifacts", made.id);
  assert.ok(!fs.existsSync(dir), "the page itself loads nothing");
  const got = await two.handle(req("GET", `/a/${made.id}/files/assets/pic.png`), ctx);
  assert.ok(got.body.equals(pic));
  assert.ok(!fs.existsSync(path.join(dir, ".versions/blobs/old1")), "a read leaves version files in the bucket");
  const st = asJson(await two.handle(req("GET", `/api/artifacts/${made.id}/storage`), ctx));
  assert.ok(st.total >= pic.length + old.length, "storage still counts them");

  // A write from this partial copy keeps the version file in the row and the bucket.
  const t1 = asJson(await two.handle(req("GET", `/api/artifacts/${made.id}/doc/tabs/t1`), ctx));
  const put = await two.handle(req("PUT", `/api/artifacts/${made.id}/doc/tabs/t1`, { markdown: "# New\n", base: t1.hash }), ctx);
  assert.equal(put.status, 200, put.body.toString());
  const row = (await A.client.from("renders").select("content").eq("id", made.id).single()).data;
  assert.ok(row.content.blobs[".versions/blobs/old1"], "still listed");
  const { data } = await A.client.storage.from(BUCKET).download(`${A.user.id}/${made.id}/.versions/blobs/old1`);
  assert.ok(Buffer.from(await data.arrayBuffer()).equals(old), "still in the bucket");
  assert.ok(fs.existsSync(path.join(dir, ".versions/blobs/old1")), "a write fetched them first");

  // A gone render's page is a 404, not an empty viewer.
  assert.equal((await two.handle(req("GET", "/a/NoSuchRender1"), ctx)).status, 404);
  await one.purge(A.client, A.user, made.id);
  await one.close();
  await two.close();
});

test("hosted: each open is a view, kept in the row and counted for the render's Details, never for someone else", async () => {
  const one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h8a") });
  const two = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h8b") });
  const ctx = { supabase: A.client, user: { ...A.user, name: "Ada" } };
  const made = await one.create(A.client, A.user, { kind: "doc", title: "Watched" });
  const rev0 = (await A.client.from("renders").select("rev").eq("id", made.id).single()).data.rev;
  for (const h of [one, two, one]) {
    const r = await h.handle(req("POST", `/api/artifacts/${made.id}/opened`, {}), ctx);
    assert.equal(r.status, 200, r.body.toString());
  }
  const row = (await A.client.from("renders").select("rev, opened_at, activity").eq("id", made.id).single()).data;
  assert.equal(row.rev, rev0, "an open never rewrites the render");
  assert.ok(row.opened_at);
  assert.equal(row.activity.views, 3);
  const sum = asJson(await two.handle(req("GET", `/api/artifacts/${made.id}/activity`), ctx));
  assert.equal(sum.views, 3);
  assert.equal(sum.viewers, 1);
  assert.equal(sum.people[0].name, "Ada");
  assert.equal(sum.days.at(-1).views, 3);

  const theirs = await one.handle(req("POST", `/api/artifacts/${made.id}/opened`, {}), { supabase: B.client, user: B.user });
  assert.equal(theirs.status, 404, "someone else can't count a view");
  const { error } = await B.client.rpc("record_view", { render_id: made.id, viewer: "x" });
  const after = (await A.client.from("renders").select("activity").eq("id", made.id).single()).data;
  assert.equal(after.activity.views, 3, error ? "refused" : "changed nothing");
  await one.purge(A.client, A.user, made.id);
  await one.close();
  await two.close();
});

test("hosted: Your renders shows each render's card, worked out when it changes and for older ones on the way", async () => {
  const one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h9a") });
  const ctx = { supabase: A.client, user: A.user };
  const design = await one.create(A.client, A.user, { kind: "design", title: "Boxes" });
  const ops = await one.handle(req("POST", `/api/artifacts/${design.id}/canvas/ops`, { ops: [{ op: "note.add", note: { text: "Hello", x: 0, y: 0, w: 200, h: 200 } }] }), ctx);
  assert.ok(ops.status < 300, ops.body.toString());
  const row = (await A.client.from("renders").select("card").eq("id", design.id).single()).data;
  assert.ok(row.card?.preview?.boxes?.length, `a write leaves a card: ${JSON.stringify(row.card)}`);

  const doc = await one.create(A.client, A.user, { kind: "doc", title: "Plan" });
  const t1 = asJson(await one.handle(req("GET", `/api/artifacts/${doc.id}/doc/tabs/t1`), ctx));
  await one.handle(req("PUT", `/api/artifacts/${doc.id}/doc/tabs/t1`, { markdown: "# Plan\n\nShip it.\n", base: t1.hash }), ctx);
  // An older render without a card (made before cards, or imported): a fresh instance works it out for the list.
  await admin.from("renders").update({ card: null }).eq("id", doc.id);
  const fresh = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h9b") });
  const listed = await fresh.list(A.client, A.user);
  const d = listed.find((r) => r.id === doc.id);
  assert.ok(d.card?.preview?.doc, JSON.stringify(d.card));
  assert.ok(d.card.preview.lines.some((l) => l.t === "Ship it."), JSON.stringify(d.card.preview));
  const saved = (await A.client.from("renders").select("card, rev").eq("id", doc.id).single()).data;
  assert.ok(saved.card?.preview?.doc, "and keeps it");
  // Search looks inside: the doc's text finds it, for its owner only, and a word it doesn't hold finds nothing.
  const ids = async (who, q) => (await fresh.search(who.client, q, { user: who.user })).results.map((r) => r.id);
  assert.deepEqual(await ids(A, "ship it"), [doc.id], "every word, in any of its files");
  assert.deepEqual(await ids(B, "ship"), [], "never someone else's");
  assert.deepEqual(await ids(A, "nowhere_100%"), [], "% and _ are just characters");
  assert.deepEqual(await ids(A, "artifact"), [], "a file's name isn't a word in it");
  assert.deepEqual(await ids(A, "createdAt"), [], "nor a key in its JSON");
  assert.deepEqual(await ids(A, "sh*t"), [], "* is just a character");
  // A design's card from before pen strokes were drawn on cards (no v) is worked out again, once.
  await admin.from("renders").update({ card: { preview: { boxes: [] }, thumbnail: null } }).eq("id", design.id);
  const again = (await fresh.list(A.client, A.user)).find((r) => r.id === design.id);
  assert.equal(again.card?.v, 2, JSON.stringify(again.card));
  assert.ok(again.card.preview.boxes.length, "its boxes are back");
  for (const id of [design.id, doc.id]) await one.purge(A.client, A.user, id);
  await one.close();
  await fresh.close();
});

test("hosted: a design's or a whiteboard's missing card comes from its boards' file alone, the same card; one that can't be read waits an hour and holds up no other", async () => {
  const one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h25a") });
  const ctx = { supabase: A.client, user: A.user };
  const design = await one.create(A.client, A.user, { kind: "design", title: "Picked" });
  const ops = [
    { op: "board.add", file: "Home.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 300, title: "Home" }, html: "<h1>Home</h1>\n" },
    { op: "board.add", file: "Two.dc.html", entry: { page: "p1", x: 500, y: 0, w: 640.4, h: 480.6, title: "Two" }, html: "<h1>Two</h1>\n" },
    { op: "note.add", note: { text: "Hello", x: 0, y: 400, w: 200, h: 200 } },
  ];
  const drew = await one.handle(req("POST", `/api/artifacts/${design.id}/canvas/ops`, { ops }), ctx);
  assert.equal(drew.status, 200, drew.body.toString());
  const picked = await one.handle(req("PATCH", `/api/artifacts/${design.id}`, { thumbnail: "Two.dc.html" }), ctx);
  assert.ok(picked.status < 300, picked.body.toString());
  const board = await one.create(A.client, A.user, { kind: "whiteboard", title: "Wall" });
  const items = [{ op: "item.add", id: "s1", item: { kind: "sticky", text: "One", x: 10, y: 10, w: 120, h: 120 } }, { op: "item.add", id: "s2", item: { kind: "sticky", text: "Two", x: 300, y: 40, w: 120, h: 120 } }];
  const stuck = await one.handle(req("POST", `/api/artifacts/${board.id}/board/ops`, { ops: items }), ctx);
  assert.equal(stuck.status, 200, stuck.body.toString());
  const doc = await one.create(A.client, A.user, { kind: "doc", title: "Words" });
  // The cards the person's app made on the writes are the ones to match.
  const cardsNow = async () => Object.fromEntries((await A.client.from("renders").select("id, card").in("id", [design.id, board.id, doc.id])).data.map((r) => [r.id, r.card]));
  const made = await cardsNow();
  assert.equal(made[design.id]?.thumbnail?.board, "Two.dc.html", JSON.stringify(made[design.id]));
  assert.ok(made[board.id]?.preview, JSON.stringify(made[board.id]));
  await admin.from("renders").update({ card: null }).in("id", [design.id, board.id, doc.id]);
  // A fresh instance: the design's and the whiteboard's rows are never read whole, and nothing is loaded for them.
  const reads = [];
  const watched = Object.create(A.client, { from: { value: (t) => new Proxy(A.client.from(t), { get: (q, k) => (k === "select" ? (c, ...a) => { reads.push(c); return q.select(c, ...a); } : typeof q[k] === "function" ? q[k].bind(q) : q[k]) }) } });
  const fresh = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h25b") });
  await fresh.list(watched, A.user);
  const again = await cardsNow();
  assert.deepEqual(again[design.id], made[design.id], "the design's card, its chosen board included");
  assert.deepEqual(again[board.id], made[board.id], "the whiteboard's card");
  assert.ok(again[doc.id]?.preview?.doc, "a doc's from its app, as before");
  assert.equal(reads.filter((c) => /\bcontent\b(?!->)/.test(c)).length, 1, `only the doc's row is read whole: ${reads.join(" | ")}`);
  // A card whose read fails: the others are made all the same, the list answers, and the next visit doesn't try it again.
  await admin.from("renders").update({ card: null }).in("id", [design.id, board.id]);
  let tries = 0;
  const flaky = Object.create(A.client, { from: { value: (t) => new Proxy(A.client.from(t), { get: (q, k) => (k === "select" ? (c, ...a) => {
    if (/content->files/.test(c)) { const b = q.select(c, ...a); return new Proxy(b, { get: (x, kk) => (kk === "eq" ? (col, v) => (v === design.id ? (tries++, { eq: () => ({ is: () => ({ maybeSingle: async () => ({ data: null, error: { message: "canceling statement due to statement timeout" } }) }) }) }) : x.eq(col, v)) : typeof x[kk] === "function" ? x[kk].bind(x) : x[kk]) }); }
    return q.select(c, ...a);
  } : typeof q[k] === "function" ? q[k].bind(q) : q[k]) }) } });
  const third = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h25c") }), quiet = console.error, said = [];
  console.error = (...a) => said.push(a.join(" "));
  try {
    const listed = await third.list(flaky, A.user);
    assert.ok(listed.some((r) => r.id === design.id), "the list answers");
    assert.deepEqual((await cardsNow())[board.id], made[board.id], "the other card is made");
    await third.list(flaky, A.user);
    assert.equal(tries, 1, "not tried again on the next visit");
    assert.equal(said.filter((x) => /card/.test(x)).length, 1, said.join("\n"));
  } finally { console.error = quiet; }
  for (const id of [design.id, board.id, doc.id]) await one.purge(A.client, A.user, id);
  for (const h of [one, fresh, third]) await h.close();
});

test("hosted, with a browser: a board exports as a PNG and a doc as a PDF", { skip: !browser && "no Chrome or Chromium here" }, async () => {
  const host = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h10"), browser });
  const ctx = { supabase: A.client, user: A.user };
  const info = asJson(await host.handle(req("GET", "/api/info"), ctx));
  assert.equal(info.export, true, "the viewer offers exports");
  const d = await host.create(A.client, A.user, { kind: "design", title: "Shots" });
  const ops = [{ op: "board.add", file: "Home.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 300, title: "Home" }, html: "<!doctype html><body style='background:#3d6df2'><h1>Hello</h1></body>\n" }];
  assert.equal((await host.handle(req("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops, as: "agent", name: "test" }), ctx)).status, 200);
  const png = await host.handle(req("POST", `/api/artifacts/${d.id}/export`, { board: "Home.dc.html" }), ctx);
  assert.equal(png.status, 200, png.body.toString().slice(0, 300));
  assert.equal(png.headers["content-type"], "image/png");
  assert.ok(png.body.subarray(1, 4).toString() === "PNG" && png.body.length > 1000);

  const doc = await host.create(A.client, A.user, { kind: "doc", title: "Printed" });
  const pdf = await host.handle(req("GET", `/api/artifacts/${doc.id}/doc/export?format=pdf`), ctx);
  assert.equal(pdf.status, 200, pdf.body.toString().slice(0, 300));
  assert.equal(pdf.body.subarray(0, 4).toString(), "%PDF");
  for (const id of [d.id, doc.id]) await host.purge(A.client, A.user, id);
  await host.close();
});

test("hosted: two instances saving one picture at once leave the row and the bucket agreeing, and nothing orphaned", async () => {
  const one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h12a"), hashedFiles: true }), two = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h12b"), hashedFiles: true });
  const ctx = { supabase: A.client, user: A.user };
  const made = await one.create(A.client, A.user, { kind: "doc", title: "Two tabs" });
  const put = (host, bytes) => host.handle({ method: "PUT", url: `http://localhost:3000/api/artifacts/${made.id}/files/assets/pic.png`, headers: { "content-type": "image/png" }, body: Buffer.from([137, 80, 78, 71, 0, 255, ...bytes]) }, ctx);
  for (let round = 0; round < 4; round++) {
    const got = await Promise.all([put(one, [1, round]), put(two, [2, round, 9])]);
    assert.ok(got.some((r) => r.status < 300), got.map((r) => r.status).join());
    const { blobs } = (await A.client.from("renders").select("content").eq("id", made.id).single()).data.content;
    const info = blobs["assets/pic.png"];
    const { data } = await A.client.storage.from(BUCKET).download(`${A.user.id}/${made.id}/${info.key}`);
    const bytes = Buffer.from(await data.arrayBuffer());
    assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"), info.hash, `round ${round}: the bytes are the ones the row names`);
  }
  await one.purge(A.client, A.user, made.id);
  assert.deepEqual((await A.client.storage.from(BUCKET).list(`${A.user.id}/${made.id}`)).data, [], "the loser's uploads go with the render");
  await one.close();
  await two.close();
});

test("hosted: a picture that doesn't come down is asked for again, and a save in between keeps it", async () => {
  const one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h15a") });
  const ctx = { supabase: A.client, user: A.user };
  const made = await one.create(A.client, A.user, { kind: "doc", title: "Flaky" });
  const pic = Buffer.from([137, 80, 78, 71, 0, 5, 6, 7]);
  const url = `/api/artifacts/${made.id}/files/assets/pic.png`;
  assert.ok((await one.handle({ method: "PUT", url: `http://localhost:3000${url}`, headers: { "content-type": "image/png" }, body: pic }, ctx)).status < 300);
  const infoOf = async () => (await A.client.from("renders").select("content").eq("id", made.id).single()).data.content.blobs["assets/pic.png"];
  assert.equal((await infoOf()).key, undefined, "without hashedFiles the file keeps its path's name, which older code reads");

  // A second instance whose downloads fail for a while.
  let down = true;
  const flaky = Object.create(A.client, { storage: { value: { from: (b) => {
    const real = A.client.storage.from(b);
    return new Proxy(real, { get: (t, k) => (k === "download" && down ? async () => ({ data: null, error: new Error("no answer") }) : typeof t[k] === "function" ? t[k].bind(t) : t[k]) });
  } } } });
  const bad = { supabase: flaky, user: A.user };
  const two = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h15b") });
  assert.equal((await two.handle(req("GET", `/a/${made.id}/files/assets/pic.png`), bad)).status, 404);
  const t1 = asJson(await two.handle(req("GET", `/api/artifacts/${made.id}/doc/tabs/t1`), bad));
  const put = await two.handle(req("PUT", `/api/artifacts/${made.id}/doc/tabs/t1`, { markdown: "# New\n", base: t1.hash }), bad);
  assert.equal(put.status, 200, put.body.toString());
  assert.ok(await infoOf(), "still in the row");
  const { data } = await A.client.storage.from(BUCKET).download(`${A.user.id}/${made.id}/assets/pic.png`);
  assert.ok(data && Buffer.from(await data.arrayBuffer()).equals(pic), "still in the bucket");

  down = false;
  const t2 = asJson(await two.handle(req("GET", `/api/artifacts/${made.id}/doc/tabs/t1`), bad));
  await two.handle(req("PUT", `/api/artifacts/${made.id}/doc/tabs/t1`, { markdown: "# Newer\n", base: t2.hash }), bad);
  assert.ok((await two.handle(req("GET", `/a/${made.id}/files/assets/pic.png`), bad)).body.equals(pic), "and there again once it comes down");
  await one.purge(A.client, A.user, made.id);
  await one.close();
  await two.close();
});

test("hosted: with the service client a file pass brings, only the owner's own renders load", async () => {
  const host = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h13") });
  const sys = await host.create(B.client, B.user, { kind: "design-system", title: "B's system" });
  const deck = await host.create(A.client, A.user, { kind: "design", title: "A's design" });
  const { data: row } = await admin.from("renders").select("content").eq("id", deck.id).single();
  const meta = JSON.parse(row.content.files["artifact.json"]);
  row.content.files["artifact.json"] = JSON.stringify({ ...meta, designSystem: sys.id });
  await admin.from("renders").update({ content: row.content, rev: 50 }).eq("id", deck.id);
  const fresh = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h13b") });
  const asPass = { supabase: admin, user: { id: A.user.id, email: null, name: null } };
  await fresh.handle(req("GET", `/a/${deck.id}/files/project/canvas.json`), asPass);
  assert.ok(!fresh.people.get(A.user.id).loaded.has(sys.id), "B's design system isn't copied in");
  assert.equal((await fresh.handle(req("GET", `/a/${sys.id}/files/project/index.json`), asPass)).status, 404);
  await host.purge(A.client, A.user, deck.id);
  await host.purge(B.client, B.user, sys.id);
  await host.close();
  await fresh.close();
});

test("the daily Trash job empties everyone's old Trash, whoever visits", async () => {
  const host = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h14") });
  const a = await host.create(A.client, A.user, { kind: "doc", title: "old A" }), b = await host.create(B.client, B.user, { kind: "doc", title: "old B" });
  const fresh = await host.create(B.client, B.user, { kind: "doc", title: "new B" });
  await admin.from("renders").update({ deleted_at: new Date(Date.now() - 31 * 86400000).toISOString() }).in("id", [a.id, b.id]);
  await host.remove(B.client, B.user, fresh.id);
  const gone = await purgeExpired(admin);
  assert.ok(gone.includes(a.id) && gone.includes(b.id) && !gone.includes(fresh.id));
  assert.deepEqual((await admin.from("renders").select("id").in("id", [a.id, b.id, fresh.id])).data.map((r) => r.id), [fresh.id]);
  await host.purge(B.client, B.user, fresh.id, { trashedOnly: true });
  await host.close();
});

test("the sign-in limits count in the bucket, where nobody but the service key can look", async () => {
  const opts = { what: "link-ip", who: `10.0.0.${run}`, secret: "s", max: 2, windowMs: 60000 };
  const again = await import(`${path.join(REPO, "site", "lib", "supabase", "limits.mjs")}?again`);
  assert.equal(await allow(admin.storage, opts), true);
  assert.equal(await allow(admin.storage, opts), true);
  assert.equal(await again.allow(admin.storage, opts), false, "another instance counts them too");
  const { data: dirs } = await admin.storage.from(BUCKET).list(".limits/link-ip");
  assert.ok(dirs.length >= 1);
  for (const c of [anon, A.client]) assert.deepEqual((await c.storage.from(BUCKET).list(".limits/link-ip")).data, []);
  for (const d of dirs) { const { data } = await admin.storage.from(BUCKET).list(`.limits/link-ip/${d.name}`); await admin.storage.from(BUCKET).remove(data.map((f) => `.limits/link-ip/${d.name}/${f.name}`)); }
});

test("hosted, with a browser: board pictures are taken after the response, kept in the bucket, and never taken twice", { skip: !browser && "no Chrome or Chromium here" }, async () => {
  const one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h11a"), browser });
  const ctx = { supabase: A.client, user: A.user };
  const d = await one.create(A.client, A.user, { kind: "design", title: "Pictures" });
  const ops = [{ op: "board.add", file: "Home.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 300, title: "Home" }, html: "<!doctype html><h1>Hi</h1>\n" }];
  await one.handle(req("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops, as: "agent", name: "test" }), ctx);
  const first = asJson(await one.handle(req("GET", `/api/artifacts/${d.id}/thumbs?page=p1`), ctx));
  assert.equal(first.available, true);
  assert.equal(Object.keys(first.thumbs).length, 0, "none yet: queued");
  await one.settle(A.client, A.user, 60000);
  const { data: kept } = await A.client.storage.from(BUCKET).list(`${A.user.id}/.thumbs`);
  assert.equal(kept.length, 1, "kept in the person's bucket folder");

  // Another instance hands it out at once and serves it from the bucket.
  const two = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h11b"), browser });
  const seen = asJson(await two.handle(req("GET", `/api/artifacts/${d.id}/thumbs?page=p1`), ctx));
  const url = seen.thumbs["Home.dc.html"];
  assert.ok(url, JSON.stringify(seen));
  assert.equal(two.people.get(A.user.id).app.thumbs.pending, 0, "not taken again");
  const pic = await two.handle(req("GET", url), ctx);
  assert.equal(pic.status, 200);
  assert.ok(pic.body.length > 500 && pic.body[0] === 0xff && pic.body[1] === 0xd8, "a JPEG");
  assert.equal((await two.handle(req("GET", url), { supabase: B.client, user: B.user })).status, 404, "never someone else's");
  await A.client.storage.from(BUCKET).remove(kept.map((k) => `${A.user.id}/.thumbs/${k.name}`));
  await one.purge(A.client, A.user, d.id);
  await one.close();
  await two.close();
});

test("hosted: a render being loaded is nobody else's: another request ending meanwhile neither stores nor clears its folder", async () => {
  const one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h20a") }), two = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h20b") });
  const ctx = { supabase: A.client, user: A.user };
  const d = await one.create(A.client, A.user, { kind: "design", title: "Pictures" }), doc = await one.create(A.client, A.user, { kind: "doc", title: "Other tab" });
  const ops = [{ op: "board.add", file: "Home.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 300, title: "Home" }, html: "<h1>Hi</h1>\n" }];
  assert.equal((await one.handle(req("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops }), ctx)).status, 200);
  const pic = (i) => ({ method: "PUT", url: `http://localhost:3000/api/artifacts/${d.id}/files/project/assets/p${i}.png`, headers: {}, body: Buffer.from([137, 80, 78, 71, 0, 255, i]) });
  for (let i = 0; i < 3; i++) assert.ok((await one.handle(pic(i), ctx)).status < 300);
  // The second instance opens the design; its pictures come down slowly, and another tab asks about the doc meanwhile.
  const slow = Object.create(A.client, { storage: { value: { from: (b) => {
    const real = A.client.storage.from(b);
    return new Proxy(real, { get: (t, k) => (k === "download" ? async (...a) => { await new Promise((r) => setTimeout(r, 600)); return t.download(...a); } : typeof t[k] === "function" ? t[k].bind(t) : t[k]) });
  } } } });
  await two.handle(req("GET", `/api/artifacts/${doc.id}`), ctx);
  const opening = two.handle(req("GET", `/api/artifacts/${d.id}/canvas`), { supabase: slow, user: A.user });
  await new Promise((r) => setTimeout(r, 200));
  for (let i = 0; i < 3; i++) assert.equal((await two.handle(req("GET", `/api/artifacts/${doc.id}/comments`), ctx)).status, 200, "the other tab's own request");
  const saved = await two.handle(req("POST", `/api/artifacts/${doc.id}/comments`, { text: "hi" }), ctx);
  assert.equal(saved.status, 201);
  const canvas = await opening;
  assert.equal(canvas.status, 200, canvas.body.toString());
  assert.equal((await two.handle(req("POST", `/api/artifacts/${d.id}/comments`, { text: "keep it" }), ctx)).status, 201);
  const { files } = (await A.client.from("renders").select("content").eq("id", d.id).single()).data.content;
  assert.ok(files["project/Home.dc.html"] && files["project/canvas.json"], Object.keys(files).join());
  // And one being made while the other tab asks.
  const [made, ...rest] = await Promise.all([two.create(A.client, A.user, { kind: "doc", title: "New" }), ...Array.from({ length: 6 }, () => two.handle(req("GET", `/api/artifacts/${doc.id}/comments`), ctx))]);
  assert.deepEqual(rest.map((r) => r.status), rest.map(() => 200));
  for (const id of [d.id, doc.id, made.id]) await one.purge(A.client, A.user, id);
  await one.close();
  await two.close();
});

test("hosted: a save that failed isn't saved later by another request, and sending it again works", async () => {
  const host = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h21") });
  const ctx = { supabase: A.client, user: A.user };
  const doc = await host.create(A.client, A.user, { kind: "doc", title: "Slow day" });
  let down = false;
  const no = { eq: () => no, select: async () => ({ data: null, error: { message: "timeout" } }) };
  const flaky = Object.create(A.client, { from: { value: (t) => new Proxy(A.client.from(t), { get: (q, k) => (k === "update" && down ? () => no : typeof q[k] === "function" ? q[k].bind(q) : q[k]) }) } });
  const bad = { supabase: flaky, user: A.user }, tab = `/api/artifacts/${doc.id}/doc/tabs/t1`;
  const t = asJson(await host.handle(req("GET", tab), bad));
  down = true;
  assert.equal((await host.handle(req("PUT", tab, { markdown: "# Mine\n", base: t.hash }), bad)).status, 502);
  assert.equal((await host.handle(req("POST", `/api/artifacts/${doc.id}/comments`, { text: "once" }), bad)).status, 502);
  down = false;
  assert.equal(asJson(await host.handle(req("GET", `/api/artifacts/${doc.id}/comments`), ctx)).threads.length, 0, "what was said to have failed isn't there");
  assert.equal((await host.handle(req("PUT", tab, { markdown: "# Mine\n", base: t.hash }), bad)).status, 200, "the same save again");
  assert.equal((await host.handle(req("POST", `/api/artifacts/${doc.id}/comments`, { text: "once" }), bad)).status, 201);
  assert.equal(asJson(await host.handle(req("GET", `/api/artifacts/${doc.id}/comments`), ctx)).threads.length, 1);
  await host.purge(A.client, A.user, doc.id);
  await host.close();
});

test("hosted: an upload named by its id alone is found in a render this instance hasn't opened, the owner's only", async () => {
  const one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h22a") }), two = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h22b") });
  const d = await one.create(A.client, A.user, { kind: "design", title: "Uploads" }), id = `${run}${"0".repeat(24)}`;
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 255]);
  const put = await one.handle({ method: "PUT", url: `http://localhost:3000/api/artifacts/${d.id}/files/project/blobs/${id}`, headers: {}, body: png }, { supabase: A.client, user: A.user });
  assert.ok(put.status < 300, put.body.toString());
  const got = await two.handle(req("GET", `/_blob/${id}`), { supabase: A.client, user: A.user });
  assert.equal(got.status, 200);
  assert.ok(got.body.equals(png));
  // As a file pass asks: with a client nothing holds back.
  assert.equal((await two.handle(req("GET", `/_blob/${id}`), { supabase: admin, user: { id: B.user.id, email: null, name: null } })).status, 404);
  await one.purge(A.client, A.user, d.id);
  await one.close();
  await two.close();
});

test("hosted: home's live cards, all asked for at once from a fresh instance, leave every render whole", async () => {
  const one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "h23") }), ctx = { supabase: A.client, user: A.user }, ids = [];
  for (const title of ["One", "Two", "Three"]) {
    const d = await one.create(A.client, A.user, { kind: "design", title });
    ids.push(d.id);
    const ops = [{ op: "board.add", file: "Home.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 300, title }, html: `<h1>${title}</h1>\n` }];
    assert.equal((await one.handle(req("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops }), ctx)).status, 200);
    for (let i = 0; i < 8; i++) await one.handle({ method: "PUT", url: `http://localhost:3000/api/artifacts/${d.id}/files/project/assets/p${i}.png`, headers: {}, body: Buffer.concat([Buffer.from([137, 80, 78, 71, 0, 255, i]), crypto.randomBytes(200000)]) }, ctx);
  }
  for (let round = 0; round < 3; round++) {
    const fresh = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, `h24-${round}`) });
    const cards = await Promise.all(ids.map((id) => fresh.handle(req("GET", `/a/${id}/files/project/Home.dc.html`), ctx)));
    assert.deepEqual(cards.map((r) => r.status), [200, 200, 200]);
    for (const id of ids) assert.equal((await fresh.handle(req("GET", `/api/artifacts/${id}/canvas`), ctx)).status, 200, "it opens with its boards");
    assert.equal((await fresh.handle(req("POST", `/api/artifacts/${ids[round]}/comments`, { text: "hi" }), ctx)).status, 201);
    const { files } = (await A.client.from("renders").select("content").eq("id", ids[round]).single()).data.content;
    assert.ok(files["project/Home.dc.html"] && files["project/canvas.json"], Object.keys(files).join());
    await fresh.close();
  }
  for (const id of ids) await one.purge(A.client, A.user, id);
  await one.close();
});
