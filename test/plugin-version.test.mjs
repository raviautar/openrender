// The Claude Code plugin's version: Claude Code keeps its own copy of a plugin installed from GitHub, under the version
// number, and `claude plugin update` fetches the new code only when that number is higher. So a release raises it, in
// all three places at once, or people with the plugin keep the code they installed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ROOT } from "./helpers.mjs";

const read = (f) => JSON.parse(fs.readFileSync(`${ROOT}/${f}`, "utf8"));

test("the plugin, its marketplace entry and package.json name one version", () => {
  const pkg = read("package.json").version, plugin = read(".claude-plugin/plugin.json").version;
  const entry = read(".claude-plugin/marketplace.json").plugins.find((p) => p.name === "openrender")?.version;
  assert.match(pkg, /^\d+\.\d+\.\d+$/);
  assert.equal(plugin, pkg, ".claude-plugin/plugin.json");
  assert.equal(entry, pkg, ".claude-plugin/marketplace.json");
});
