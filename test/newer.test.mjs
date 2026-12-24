// A higher OpenRender already on this computer, said in one line (lib/newer.mjs): the plugin's marketplace copy that
// Claude Code refreshed, or a clone's last fetch. Nothing is asked of any server.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { newerOnDisk, newerLine, compareVersions } from "../lib/newer.mjs";

const write = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ name: "openrender", version: v })); };

test("compareVersions: by number, not by letters", () => {
  assert.equal(compareVersions("0.18.0", "0.17.0"), 1);
  assert.equal(compareVersions("0.17.0", "0.17.0"), 0);
  assert.equal(compareVersions("0.9.0", "0.10.0"), -1);
  assert.equal(compareVersions("1.0.0", "bad"), null);
});

test("the plugin: a higher number in the marketplace's copy says how to update, an equal or lower one says nothing", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "or-newer-"));
  try {
    const plugins = path.join(home, ".claude", "plugins"), root = path.join(plugins, "cache", "openrender", "openrender", "0.17.0");
    write(path.join(root, "package.json"), "0.17.0");
    assert.equal(newerOnDisk(root), null, "no marketplace copy: nothing");
    write(path.join(plugins, "marketplaces", "openrender", ".claude-plugin", "plugin.json"), "0.17.0");
    assert.equal(newerOnDisk(root), null);
    write(path.join(plugins, "marketplaces", "openrender", ".claude-plugin", "plugin.json"), "0.18.0");
    const n = newerOnDisk(root);
    assert.deepEqual([n.now, n.newer, n.how], ["0.17.0", "0.18.0", "plugin"]);
    assert.equal(newerLine(n), "OpenRender 0.18.0 is out, this is 0.17.0: claude plugin update openrender@openrender, then a new session.");
    write(path.join(plugins, "marketplaces", "openrender", ".claude-plugin", "plugin.json"), "0.16.0");
    assert.equal(newerOnDisk(root), null, "an older copy: nothing");
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test("a clone: a higher number in what it last fetched says git pull; none fetched, or no clone, says nothing", (t) => {
  try { execFileSync("git", ["--version"], { stdio: "ignore" }); } catch { return t.skip("no git here"); }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "or-newer-clone-"));
  const git = (...a) => execFileSync("git", ["-C", root, ...a], { stdio: "pipe", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" } });
  try {
    write(path.join(root, "package.json"), "0.17.0");
    assert.equal(newerOnDisk(root), null, "not a clone");
    git("init", "-q", "-b", "main");
    git("add", "package.json");
    git("commit", "-qm", "one");
    assert.equal(newerOnDisk(root), null, "nothing fetched to compare with");
    git("branch", "up");
    git("checkout", "-q", "up");
    write(path.join(root, "package.json"), "0.18.0");
    git("commit", "-qam", "two");
    git("checkout", "-q", "main");
    git("branch", "--set-upstream-to=up");
    const n = newerOnDisk(root);
    assert.deepEqual([n.now, n.newer, n.how], ["0.17.0", "0.18.0", "clone"]);
    assert.equal(newerLine(n, { server: true }), "OpenRender 0.18.0 is in your clone's last fetch, this runs 0.17.0: git pull, then start node server.mjs again.");
    assert.match(newerLine(n), /git pull, then a new session\.$/);
    git("merge", "-q", "up");
    assert.equal(newerOnDisk(root), null, "pulled: nothing");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
