// The one check in front of the disk (lib/files.mjs): what runs kept in reads and writes its own folders, wherever the path
// came from and whatever links it goes over. And every module of the server goes through it.

import test from "node:test";
import assert from "node:assert/strict";
import real from "node:fs";
import os from "node:os";
import path from "node:path";
import fs, { keepTo } from "../lib/files.mjs";
import { launchEnv } from "../lib/cdp.mjs";
import { ROOT } from "./helpers.mjs";

function folders(t) {
  const root = real.mkdtempSync(path.join(os.tmpdir(), "or-files-")), at = (...p) => path.join(root, ...p);
  t.after(() => real.rmSync(root, { recursive: true, force: true }));
  for (const d of ["mine/in", "hers", "code"]) real.mkdirSync(at(d), { recursive: true });
  for (const f of ["mine/a.txt", "mine/in/b.txt", "hers/a.txt", "code/a.txt", "key"]) real.writeFileSync(at(f), f);
  real.mkdirSync(at("mine-too")); real.writeFileSync(at("mine-too/a.txt"), "another's");
  const keep = { own: [at("mine")], read: [at("code")] };
  return { at, keep, in: (fn) => keepTo(keep, fn) };
}
const no = { code: "EACCES" };
const all = (at) => real.readdirSync(at(), { recursive: true }).sort().map((f) => { const p = at(f); return real.lstatSync(p).isFile() ? `${f}:${real.readFileSync(p)}` : f; });

test("kept in: its own files are read and written, the code is read, and nothing else is there", (t) => {
  const { at, in: kept } = folders(t);
  kept(() => {
    assert.equal(fs.readFileSync(at("mine/a.txt"), "utf8"), "mine/a.txt");
    assert.equal(fs.readFileSync(at("code/a.txt"), "utf8"), "code/a.txt");
    fs.mkdirSync(at("mine/new/deep"), { recursive: true });
    fs.writeFileSync(at("mine/new/deep/c.txt"), "c");
    fs.renameSync(at("mine/new/deep/c.txt"), at("mine/new/c.txt"));
    fs.copyFileSync(at("code/a.txt"), at("mine/copy.txt"));
    fs.rmSync(at("mine/new"), { recursive: true });
    assert.equal(fs.existsSync(at("mine/nothing/here.txt")), false);
    assert.throws(() => fs.readFileSync(at("mine/nothing/here.txt")), { code: "ENOENT" }, "what isn't there is not there, as ever");
  });
  const was = all(at);
  kept(() => {
    for (const p of [at("hers/a.txt"), at("key"), at("mine/../hers/a.txt"), at("mine/in/../../hers/a.txt"), at("mine-too/a.txt"), at("nobody"), "/etc/passwd", "/proc/self/environ", path.relative(process.cwd(), at("key")), new URL(`file://${at("key")}`), Buffer.from(at("key")), `${at("mine/a.txt")}\0`]) {
      assert.equal(fs.existsSync(p), false, String(p));
      for (const name of ["readFileSync", "statSync", "lstatSync", "readdirSync", "openSync", "accessSync", "realpathSync", "unlinkSync", "rmdirSync"]) assert.throws(() => fs[name](p), no, `${name} ${p}`);
      assert.throws(() => fs.realpathSync.native(p), no);
      assert.throws(() => fs.writeFileSync(p, "x"), no);
      assert.throws(() => fs.mkdirSync(p, { recursive: true }), no);
      assert.throws(() => fs.rmSync(p, { recursive: true, force: true }), no);
      assert.throws(() => fs.createReadStream(p), no);
      for (const two of ["renameSync", "linkSync", "copyFileSync", "cpSync"]) {
        assert.throws(() => fs[two](p, at("mine/taken")), no, `${two} from ${p}`);
        assert.throws(() => fs[two](at("mine/a.txt"), p), no, `${two} to ${p}`);
      }
    }
    for (const write of [() => fs.writeFileSync(at("code/a.txt"), "x"), () => fs.openSync(at("code/a.txt"), "a"), () => fs.openSync(at("code/a.txt"), "r+"), () => fs.openSync(at("code/n"), fs.constants.O_RDONLY | real.constants.O_CREAT), () => fs.unlinkSync(at("code/a.txt")), () => fs.linkSync(at("code/a.txt"), at("mine/l")), () => fs.rmSync(at(), { recursive: true })]) assert.throws(write, no);
  });
  assert.deepEqual(all(at), was);
});

test("a link is followed first: to a file, to a folder, to nowhere, and a link to a link", (t) => {
  const { at, in: kept } = folders(t);
  real.symlinkSync(at("key"), at("mine/file")); real.symlinkSync(at("hers"), at("mine/folder")); real.symlinkSync(at("later"), at("mine/nowhere")); real.symlinkSync(at("mine/file"), at("mine/twice")); real.symlinkSync("../hers", at("mine/near"));
  real.symlinkSync(at("mine/in"), at("mine/own"));
  const was = all(at);
  kept(() => {
    for (const p of ["mine/file", "mine/folder/a.txt", "mine/folder/new.txt", "mine/nowhere", "mine/twice", "mine/near/a.txt"]) {
      assert.throws(() => fs.readFileSync(at(p)), no, p);
      assert.throws(() => fs.writeFileSync(at(p), "x"), no, p);
      assert.equal(fs.existsSync(at(p)), false, p);
    }
    assert.throws(() => fs.mkdirSync(at("mine/folder/a/b"), { recursive: true }), no);
    assert.equal(fs.readFileSync(at("mine/own/b.txt"), "utf8"), "mine/in/b.txt", "one that stays inside is fine");
  });
  assert.deepEqual(all(at), was);
});

test("it holds for what starts inside and goes on later, and two at once each have their own", async (t) => {
  const { at, in: kept } = folders(t), hers = { own: [at("hers")] };
  const open = (p) => new Promise((ok) => fs.open(p, "r", (e, fd) => { if (fd) real.closeSync(fd); ok(e?.code || "open"); }));
  const look = async (p) => { const out = []; for (let i = 0; i < 5; i++) { await new Promise((ok) => setTimeout(ok, 2)); out.push(fs.existsSync(p)); } out.push(await open(p)); return out; };
  const [a, b, c, d] = await Promise.all([kept(() => look(at("mine/a.txt"))), keepTo(hers, () => look(at("mine/a.txt"))), keepTo(hers, () => look(at("hers/a.txt"))), kept(() => look(at("hers/a.txt")))]);
  const yes = [true, true, true, true, true, "open"], none = [false, false, false, false, false, "EACCES"];
  assert.deepEqual([a, b, c, d], [yes, none, yes, none]);
  assert.equal(fs.readFileSync(at("key"), "utf8"), "key", "and a laptop isn't kept in");
  // The words of a refusal name no place.
  kept(() => assert.throws(() => fs.readFileSync(at("key")), (e) => !e.message.includes(at())));
});

test("no module of the server has the disk any other way", () => {
  const list = [...real.readdirSync(path.join(ROOT, "lib")).filter((f) => f.endsWith(".mjs")).map((f) => `lib/${f}`), ...["site/lib", "site/app"].flatMap((d) => real.readdirSync(path.join(ROOT, d), { recursive: true }).filter((f) => /\.(mjs|js|tsx?)$/.test(f)).map((f) => `${d}/${f}`))];
  assert.ok(list.includes("site/lib/supabase/host.mjs"));
  for (const f of list) {
    if (f === "lib/files.mjs") continue;
    const src = real.readFileSync(path.join(ROOT, f), "utf8");
    assert.doesNotMatch(src, /["'](node:)?fs(\/promises)?["']|process\.binding/, `${f} goes to lib/files.mjs for files`);
  }
});

test("a browser starts without the server's secrets", () => {
  assert.deepEqual(launchEnv({ PATH: "/bin", HOME: "/tmp", SUPABASE_SERVICE_ROLE_KEY: "x", CRON_SECRET: "x", VERCEL_OIDC_TOKEN: "x", AWS_SECRET_ACCESS_KEY: "x", PGPASSWORD: "x", LD_LIBRARY_PATH: "/lib" }), { PATH: "/bin", HOME: "/tmp", LD_LIBRARY_PATH: "/lib" });
  // its own temporary files go into its profile, so they go with it
  const dir = real.mkdtempSync(path.join(os.tmpdir(), "or-launch-env-"));
  try {
    const env = launchEnv({ PATH: "/bin" }, ["--headless", `--user-data-dir=${dir}/profile`]);
    assert.deepEqual(env, { PATH: "/bin", TMPDIR: `${dir}/profile/.tmp`, MAC_CHROMIUM_TMPDIR: `${dir}/profile/.tmp` });
    assert.ok(real.statSync(`${dir}/profile/.tmp`).isDirectory());
  } finally { real.rmSync(dir, { recursive: true, force: true }); }
});
