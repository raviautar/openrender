// What a server that was killed left behind goes, and nothing that is in use or that anybody made (lib/tidy.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { tidy } from "../lib/tidy.mjs";
import { openThumbs } from "../lib/thumbs.mjs";
import { openStore } from "../lib/store.mjs";
import { tempDirs } from "./helpers.mjs";

const DAY = 86400000;
function setup(t) {
  const dirs = tempDirs();
  t.after(dirs.cleanup);
  const put = (rel, text = "x", age = 0) => { const f = path.join(dirs.base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); if (age) { const d = new Date(Date.now() - age); fs.utimesSync(f, d, d); } return rel; };
  const there = (rel) => fs.existsSync(path.join(dirs.base, rel));
  return { ...dirs, put, there, tmp: path.join(dirs.base, "tmp"), run: (o = {}) => tidy({ dataDir: dirs.dataDir, tmp: path.join(dirs.base, "tmp"), ...o }) };
}

test("files and renders made halfway by a process that is gone are cleared, our own and everybody's work stay", async (t) => {
  const w = setup(t), dead = process.pid + 1, us = process.pid;
  const gone = [`artifacts/a/project/.oa-tmp-${dead}-00ff00ff`, `artifacts/a/.versions/blobs/abc.tmp-${dead}`, `artifacts/a/.runtime/storage/personal/me/.tmp-${dead}-aa`, `activity/a.json.${dead}.tmp`,
    `artifacts/.new-${dead}-xyz/project/canvas.json`, `trash/a-1700000000000/.oa-tmp-${dead}-1`, `.server.json.${dead}.tmp`].map((f) => w.put(`data/${f}`));
  const stay = [`artifacts/a/project/.oa-tmp-${us}-00ff00ff`, `artifacts/.new-${us}-xyz/project/canvas.json`, "artifacts/a/project/canvas.json", "artifacts/a/assets/tmp-12.png", "artifacts/a/.artifact.json.unreadable-1700000000000",
    "artifacts/a/.kept/1700000000000-deleted-abcdef/x.tmp", "trash/a-1700000000000/artifact.json", "folders.json"].map((f) => w.put(`data/${f}`));
  await w.run();
  assert.deepEqual(gone.filter(w.there), []);
  assert.deepEqual(stay.filter((f) => !w.there(f)), []);
  assert.ok(!w.there(`data/artifacts/.new-${dead}-xyz`));
});

test("card pictures nobody asked for in a month go, and the longest unasked over the limit; one that is shown is asked for", async (t) => {
  const w = setup(t), name = (n) => `data/cache/thumbs/${n.repeat(16)}-10x10.jpg`;
  w.put(name("a"), "x", 31 * DAY); w.put(name("b"), "x".repeat(700000), 3 * DAY); w.put(name("c"), "x".repeat(700000), 2 * DAY);
  await w.run({ cardsMB: 5 });
  assert.deepEqual(["a", "b", "c"].map((n) => w.there(name(n))), [false, true, true]);
  await w.run({ cardsMB: 1 });
  assert.deepEqual(["b", "c"].map((n) => w.there(name(n))), [false, true]);
  // a board's own picture, 40 days old and looked at today
  const store = openStore({ dataDir: w.dataDir, canvasesDir: w.canvasesDir }), a = store.create({ type: "design" });
  store.canvasOps(a.id, [{ op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 100, h: 100 }, html: "A" }]);
  const bin = path.join(w.base, "browser.sh");
  fs.writeFileSync(bin, "#!/bin/sh\nfor a in \"$@\"; do case \"$a\" in --screenshot=*) f=\"${a#--screenshot=}\";; esac; done\nprintf abc > \"$f\"\necho \"3 bytes written to file $f\" >&2\n", { mode: 0o755 });
  const thumbs = openThumbs({ store, dataDir: w.dataDir, origin: () => "http://127.0.0.1:1", browser: bin });
  t.after(() => thumbs.close());
  let url;
  for (let i = 0; i < 200 && !(url = thumbs.forPage(a.id).thumbs["a.dc.html"]); i++) await new Promise((r) => setTimeout(r, 50));
  const file = path.join(w.dataDir, "cache", "thumbs", path.basename(url)), old = new Date(Date.now() - 40 * DAY);
  fs.utimesSync(file, old, old);
  thumbs.forPage(a.id);
  await w.run();
  assert.ok(fs.existsSync(file));
});

test("a browser and its folder a killed server left: both go; export folders only once they are old", async (t) => {
  const w = setup(t);
  const profile = path.join(w.dataDir, "cache", "thumbs", ".profiles", "w0-abcdef");
  w.put("data/cache/thumbs/.profiles/w0-abcdef/Lock");
  w.put("data/cache/thumbs/.tmp-0-aaaaaaaaaaaaaaaa-10x10.jpg");
  for (const d of ["openrender-export/x-1", "openrender-ask-1", "openrender-look-1", "somebody-elses"]) w.put(`tmp/${d}/f`);
  const left = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "--", `--user-data-dir=${profile}`], { stdio: "ignore" });
  const over = new Promise((r) => left.once("exit", (c, sig) => r(sig)));
  t.after(() => left.kill("SIGKILL"));
  await new Promise((r) => left.once("spawn", r));
  await w.run({ since: Date.now() + 1000 });
  assert.equal(await over, "SIGKILL");
  assert.ok(!w.there("data/cache/thumbs/.profiles/w0-abcdef") && !w.there("data/cache/thumbs/.tmp-0-aaaaaaaaaaaaaaaa-10x10.jpg"));
  const there = () => ["openrender-export/x-1", "openrender-ask-1", "openrender-look-1", "somebody-elses"].map((d) => w.there(`tmp/${d}`));
  assert.deepEqual(there(), [true, true, true, true], "another server may be at an export");
  await w.run({ now: Date.now() + 2 * 3600000 });
  assert.deepEqual(there(), [false, true, true, true]);
  await w.run({ now: Date.now() + 2 * DAY });
  assert.deepEqual(there(), [false, false, true, true]);
});
