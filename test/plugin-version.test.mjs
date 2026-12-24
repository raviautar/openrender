// The Claude Code plugin's version: Claude Code keeps its own copy of a plugin installed from GitHub, under the version
// number, and `claude plugin update` fetches the new code only when that number is higher. So a release raises it, in
// every place at once, or people with the plugin keep the code they installed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ROOT } from "./helpers.mjs";

const read = (f) => JSON.parse(fs.readFileSync(`${ROOT}/${f}`, "utf8"));
const dots = (v) => v.replace(/\./g, "\\.");

test("the plugin, its marketplace entry, package.json, the lock file and both MCP servers name one version", () => {
  const pkg = read("package.json").version;
  assert.match(pkg, /^\d+\.\d+\.\d+$/);
  assert.equal(read(".claude-plugin/plugin.json").version, pkg, ".claude-plugin/plugin.json");
  assert.equal(read(".claude-plugin/marketplace.json").plugins.find((p) => p.name === "openrender")?.version, pkg, ".claude-plugin/marketplace.json");
  const lock = read("package-lock.json");
  assert.equal(lock.version, pkg, "package-lock.json");
  assert.equal(lock.packages?.[""]?.version, pkg, "package-lock.json, the package itself");
  assert.match(fs.readFileSync(`${ROOT}/mcp/server.mjs`, "utf8"), new RegExp(`const VERSION = "${dots(pkg)}";`), "mcp/server.mjs");
  assert.match(fs.readFileSync(`${ROOT}/site/lib/supabase/agent.mjs`, "utf8"), new RegExp(`title: "OpenRender \\(hosted\\)", version: "${dots(pkg)}"`), "the hosted MCP server");
});

// What the plugin ships. Changed here against main under main's number, a release would put the new code out under the
// old number, and nobody with the plugin would get it.
export const SHIPS = ["server.mjs", "lib", "mcp", "viewer", "skills", ".claude-plugin"];
const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

export function versionAgainstMain(root = ROOT) {
  const git = (args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  let main = null;
  for (const ref of ["origin/main", "main"]) { try { git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]); main = ref; break; } catch {} }
  if (!main) return { skip: "no git history with a main branch here, so the plugin's version isn't checked against the last release" };
  let theirs;
  try { theirs = JSON.parse(git(["show", `${main}:package.json`])).version; } catch { return { skip: `${main} has no package.json, so the plugin's version isn't checked against it` }; }
  const ours = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
  let changed = false;
  try { git(["diff", "--quiet", main, "--", ...SHIPS]); } catch { changed = true; }
  return { main, ours, theirs, changed, ok: !changed || newer(ours, theirs) };
}

test("what the plugin ships doesn't change against main under main's version number", (t) => {
  const r = versionAgainstMain();
  if (r.skip) { t.skip(r.skip); return; }
  assert.ok(r.ok, `${SHIPS.join(", ")} differ from ${r.main}, which is ${r.theirs}, and this is ${r.ours}: raise the version in package.json, package-lock.json, .claude-plugin/plugin.json, .claude-plugin/marketplace.json, mcp/server.mjs and site/lib/supabase/agent.mjs, and write it in CHANGELOG.md`);
});

test("the check against main: a change under main's number fails, a raised number or no change passes, no history is a skip", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-version-"));
  try {
    const g = (...a) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { stdio: "ignore" });
    const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };
    put("package.json", '{"version":"1.2.0"}'); put("viewer/a.js", "1"); put("README.md", "x");
    assert.ok(versionAgainstMain(dir).skip, "no history");
    g("init", "-q", "-b", "main"); g("add", "-A"); g("commit", "-qm", "release");
    g("checkout", "-q", "-b", "loop");
    assert.equal(versionAgainstMain(dir).ok, true, "nothing changed");
    put("README.md", "y"); g("commit", "-qam", "words");
    assert.equal(versionAgainstMain(dir).ok, true, "a change outside what the plugin ships");
    put("viewer/a.js", "2"); g("commit", "-qam", "code");
    assert.equal(versionAgainstMain(dir).ok, false, "shipped code changed under 1.2.0");
    put("package.json", '{"version":"1.3.0"}'); g("commit", "-qam", "1.3.0");
    assert.equal(versionAgainstMain(dir).ok, true, "raised");
    put("package.json", '{"version":"1.1.9"}');
    assert.equal(versionAgainstMain(dir).ok, false, "lower than main's");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
