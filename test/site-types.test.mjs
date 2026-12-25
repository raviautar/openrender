// The site's types hold: next build checks them and stops at the first fault, and nothing else here does, so one word
// missing in a .d.mts (host.d.mts beside host.mjs) would be found on the evening of a release. Seven seconds; only where
// the site's packages are installed.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";

const SITE = path.resolve(import.meta.dirname, "../site"), TSC = path.join(SITE, "node_modules/typescript/bin/tsc");

test("the hosted site's types hold, as its build checks them", { skip: !fs.existsSync(TSC) && "the site's packages aren't installed here", timeout: 120000 }, async () => {
  const said = await new Promise((ok) => execFile(process.execPath, [TSC, "--noEmit", "--incremental", "false", "-p", SITE], { cwd: SITE, maxBuffer: 1 << 24 }, (e, out, err) => ok(e && !out ? `${e.message}\n${err}` : out)));
  // (PageProps and its like are written by the build itself, .next/types)
  assert.deepEqual(said.split("\n").filter((l) => /error/i.test(l) && !/Cannot find name '(PageProps|LayoutProps|RouteContext)'/.test(l)), []);
});
