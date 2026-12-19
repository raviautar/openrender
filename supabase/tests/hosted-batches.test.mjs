// The pages' save queue over two server instances and the real database: the second instance saves between the first
// one's read and its save, a batch is sent again (there or here), and a page that closed with edits left comes back
// somewhere else. Designs, sheets, whiteboards and decks.
//
// Needs the local Supabase (supabase/README.md): node --test supabase/tests/hosted-batches.test.mjs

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
const { createHost } = await import(path.join(REPO, "site", "lib", "supabase", "host.mjs"));

const S = (() => { const out = execFileSync("supabase", ["status", "-o", "json"], { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); return JSON.parse(out.slice(out.indexOf("{"))); })();
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(S.API_URL, S.SERVICE_ROLE_KEY, opts), client = createClient(S.API_URL, S.ANON_KEY, opts);
let user, tmp, one, two;

before(async () => {
  const email = `hb-${crypto.randomBytes(4).toString("hex")}@test.openrender.local`, password = crypto.randomBytes(12).toString("hex");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  assert.ifError((await client.auth.signInWithPassword({ email, password })).error);
  user = { id: data.user.id, email, name: "Mo" };
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "or-batches-"));
  one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "one") });
  two = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "two") });
});
after(async () => {
  await one?.close(); await two?.close();
  if (user) await admin.auth.admin.deleteUser(user.id);
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const ask = async (host, method, url, body, supabase = client) => {
  const r = await host.handle({ method, url: `http://localhost:3000${url}`, headers: body ? { "content-type": "application/json" } : {}, body: body ? Buffer.from(JSON.stringify(body)) : null }, { supabase, user });
  let data = null;
  try { data = JSON.parse(r.body.toString()); } catch {}
  return { status: r.status, data, body: r.body };
};
const ok = (r, what) => { assert.ok(r.status < 300, `${what}: ${r.status} ${r.body.toString().slice(0, 300)}`); return r.data; };
const files = async (id) => (await client.from("renders").select("content").eq("id", id).single()).data.content.files;

// The same client, but the first save of a render's content waits for `first` to happen: the other instance gets in
// between the read and the save.
function cutIn(first) {
  let due = true;
  return new Proxy(client, { get(t, k) {
    if (k !== "from") return typeof t[k] === "function" ? t[k].bind(t) : t[k];
    return (table) => {
      const q = t.from(table), update = q.update.bind(q);
      q.update = (v) => {
        const b = update(v);
        if (!v.content || !due) return b;
        due = false;
        const then = b.then.bind(b);
        b.then = (yes, no) => first().then(() => then((x) => x)).then(yes, no);
        return b;
      };
      return q;
    };
  } });
}

const KINDS = {
  design: { path: "canvas/ops", op: (n, x) => [{ op: "note.add", id: `n${n}`, note: { text: x, x: 10 * n, y: 0 } }], found: (f, x) => Object.values(JSON.parse(f["project/canvas.json"]).notes || {}).filter((y) => y.text === x).length },
  whiteboard: { path: "board/ops", op: (n, x) => [{ op: "item.add", item: { kind: "sticky", text: x, x: 10 * n, y: 0, w: 100, h: 100 } }], found: (f, x) => Object.values(JSON.parse(f["whiteboard.json"]).items).filter((y) => y.text === x).length },
  slides: { path: "deck/ops", op: (n, x) => [{ op: "slide.add", html: `<h1>${x}</h1>` }], found: (f, x) => Object.entries(f).filter(([k, v]) => k.startsWith("project/") && k.endsWith(".html") && v.includes(x)).length },
  // Rows put in: applied twice, there would be two.
  sheet: { path: "sheet/ops", op: (n, x) => [{ op: "rows.insert", at: 1, count: 1 }, { op: "cells.set", at: "A1", values: [[x]] }], found: (f, x) => Object.entries(f).filter(([k]) => /^project\/sheets\//.test(k)).reduce((m, [, v]) => m + v.split(JSON.stringify(x)).length - 1, 0) },
};
const batchId = () => "b" + crypto.randomBytes(8).toString("hex");

for (const [type, k] of Object.entries(KINDS)) test(`${type}: both instances' edits are in, a batch sent again or left by a closed page counts once`, async () => {
  const made = ok(await ask(one, "POST", "/api/artifacts", { type, title: "Two" }), "made"), url = `/api/artifacts/${made.id}/${k.path}`;
  ok(await ask(two, "GET", `/api/artifacts/${made.id}`), "open on both");
  const there = async (x, n = 1) => assert.equal(k.found(await files(made.id), x), n, `${x} is in the row ${n} times`);

  const mine = { ops: k.op(1, "FIRST-EDIT"), batch: batchId(), client: "c1" }, theirs = { ops: k.op(2, "SECOND-EDIT"), batch: batchId(), client: "c2" };
  let between = 0;
  ok(await ask(one, "POST", url, mine, cutIn(async () => { ok(await ask(two, "POST", url, theirs), "the second saves in between"); between++; })), "the first");
  assert.equal(between, 1);
  await there("FIRST-EDIT"); await there("SECOND-EDIT");

  for (const host of [one, two, one]) ok(await ask(host, "POST", url, mine), "sent again");
  ok(await ask(one, "POST", url, theirs), "the other's too");
  await there("FIRST-EDIT"); await there("SECOND-EDIT");

  // Sent again to both at the same moment.
  const same = { ops: k.op(3, "BOTH-AT-ONCE"), batch: batchId(), client: "c1" };
  for (const r of await Promise.all([ask(one, "POST", url, same), ask(two, "POST", url, same)])) if (r.status === 409) ok(await ask(two, "POST", url, same), "later"); else ok(r, "both");
  await there("BOTH-AT-ONCE");

  // A page that closes: its answer is lost, the copy it kept goes out on the next visit, to the other instance.
  const left = { batches: [{ id: batchId(), ops: k.op(4, "LEFT-ONE") }, { id: batchId(), ops: k.op(5, "LEFT-TWO") }], client: "c3" };
  ok(await ask(one, "POST", url, left), "on the way out");
  ok(await ask(two, "POST", url, { ops: k.op(6, "MEANWHILE"), batch: batchId(), client: "c2" }), "someone else meanwhile");
  ok(await ask(two, "POST", url, left), "the next visit");
  for (const b of left.batches) ok(await ask(two, "POST", url, { ops: b.ops, batch: b.id, client: "c3" }), "or one by one");
  for (const x of ["LEFT-ONE", "LEFT-TWO", "MEANWHILE"]) await there(x);
  // One that never arrived is applied on the other instance.
  ok(await ask(two, "POST", url, { batches: [...left.batches, { id: batchId(), ops: k.op(7, "NEVER-ARRIVED") }], client: "c3" }), "some known, one new");
  await there("NEVER-ARRIVED"); await there("LEFT-ONE");

  const list = JSON.parse((await files(made.id))[".batches.json"]);
  assert.ok(list.sent.includes(mine.batch) && list.left.includes(left.batches[0].id));
  const copy = ok(await ask(two, "POST", `/api/artifacts/${made.id}/duplicate`, {}), "duplicate");
  assert.ok(!(".batches.json" in (await files(copy.id))), "a copy starts its own");
  for (const id of [made.id, copy.id]) await one.purge(client, user, id);
});

test("an instance that stops before or after its save leaves nothing half done; asked whether it can save, the row is written", async () => {
  const gone = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "gone") });
  for (const [type, k] of Object.entries(KINDS)) {
    const made = ok(await ask(one, "POST", "/api/artifacts", { type, title: "Stops" }), "made"), url = `/api/artifacts/${made.id}/${k.path}`;
    // never: the save doesn't get to the database. Else it does, and nobody hears of it.
    const stops = (never) => {
      let there;
      const at = new Promise((r) => { there = r; });
      const c = new Proxy(client, { get(t, key) {
        if (key !== "from") return typeof t[key] === "function" ? t[key].bind(t) : t[key];
        return (table) => {
          const q = t.from(table), update = q.update.bind(q);
          q.update = (v) => {
            const b = update(v), then = b.then.bind(b);
            if (v.content) b.then = () => { if (never) there(); else then(() => there()); return new Promise(() => {}); };
            return b;
          };
          return q;
        };
      } });
      return { c, at };
    };
    for (const [never, word] of [[true, "NOT-SAVED-THERE"], [false, "SAVED-NOT-SAID"]]) {
      const host = never ? gone : createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, `gone-${type}`) }), s = stops(never), edit = { ops: k.op(never ? 1 : 2, word), batch: batchId(), client: "c1" };
      ask(host, "POST", url, edit, s.c);
      await s.at;
      assert.equal(!!ok(await ask(two, "POST", url, edit), `${type}: sent again`).repeated, !never, `${type}: ${word}`);
      const f = await files(made.id);
      assert.equal(k.found(f, word), 1, `${type}: ${word}`);
      assert.ok(!JSON.parse(f[".batches.json"]).doing);
      if (!never) await host.close();
    }
    const rev = async () => (await client.from("renders").select("rev").eq("id", made.id).single()).data.rev, was = await rev();
    ok(await ask(one, "POST", url, { batches: [], client: "c1" }), "can save");
    assert.equal(await rev(), was + 1);
    await one.purge(client, user, made.id);
  }
  await gone.close();
});
