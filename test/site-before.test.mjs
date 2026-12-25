// The site's build keeps the viewer of the version before it, for the pages open while it goes up (site/scripts/copy-viewer.mjs
// keepBefore, site/next.config.ts): they load some scripts later, and a new one doesn't fit the ones they have.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { keepBefore } from "../site/scripts/copy-viewer.mjs";
import { viewerVersion } from "../lib/viewer-version.mjs";
import { ROOT } from "./helpers.mjs";

test("the files of the version before that are others now stay under its name; without that commit nothing is kept, and why is said", (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "or-before-")), now = path.join(repo, "viewer"), v = path.join(repo, "v");
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const put = (rel, s) => { fs.mkdirSync(path.dirname(path.join(now, rel)), { recursive: true }); fs.writeFileSync(path.join(now, rel), s); };
  const git = (...a) => String(execFileSync("git", ["-C", repo, "-c", "user.name=A", "-c", "user.email=a@example.invalid", "-c", "commit.gpgsign=false", ...a], { stdio: ["ignore", "pipe", "ignore"] })).trim();
  put("ui.js", "export const a = 1;\n"); put("late.js", 'import { a } from "./ui.js";\n'); put("gone.js", "1;\n"); put("vendor/big.js", "big;\n");
  git("init", "-q"); git("add", "viewer"); git("commit", "-qm", "one");
  const live = git("rev-parse", "HEAD"), was = viewerVersion(now, { look: 0 });
  assert.match(keepBefore({ repo, commit: live, now, v }).why, /has the same viewer/);
  put("ui.js", "export const a = 1, b = 2;\n"); put("late.js", 'import { a, b } from "./ui.js";\n'); put("new.js", "2;\n"); fs.rmSync(path.join(now, "gone.js"));
  const r = keepBefore({ repo, commit: live, now, v });
  assert.deepEqual(r, { commit: live.slice(0, 8), version: was, files: 3 });
  const kept = path.join(v, was, "viewer");
  assert.deepEqual(fs.readdirSync(kept).sort(), ["gone.js", "late.js", "ui.js"], "the unchanged library and the new file aren't there");
  assert.equal(fs.readFileSync(path.join(kept, "ui.js"), "utf8"), "export const a = 1;\n");
  const no = keepBefore({ repo, commit: "no-such-commit", now, v });
  assert.ok(no.why && !no.version, JSON.stringify(no));
});

test("a page's files are kept for good only under a version the build has the files of, and the kept ones come first", () => {
  const s = fs.readFileSync(path.join(ROOT, "site/next.config.ts"), "utf8");
  assert.match(s, /afterFiles: \[\s*\{ source: "\/at\/:version\/viewer\/:path\*"/, "the version's name is rewritten after the files are looked up");
  // an open page of the live version asks under /v/, which is the same place
  assert.match(s, /beforeFiles: \[[^\]]*\{ source: "\/v\/:version\/viewer\/:path\*", destination: "\/at\/:version\/viewer\/:path\*" \}/);
  const any = s.indexOf('{ source: "/:at(v|at|of)/:version/viewer/:path*", headers:'), ours = s.indexOf("...versions.map((v) => ({ source: `/:at(v|at|of)/${v}/viewer/");
  assert.ok(any > 0 && ours > any, "the rule for known versions comes after the one for any, and wins");
  assert.match(s.slice(any, ours), /"no-store"/);
});

// The pages drawn by name answer 200 before they know there is no such name: an unknown one is sent where no route is.
test("an address that is no page goes where there is no route, so it is a 404; every page by name stays", () => {
  const s = fs.readFileSync(path.join(ROOT, "site/next.config.ts"), "utf8"), names = (f, re) => [...fs.readFileSync(path.join(ROOT, f), "utf8").matchAll(re)].map((m) => m[1]);
  const unknown = new Function("names", `return ${/const unknown = \(names: string\[\]\) => (`[^`]+`);/.exec(s)[1]}`);
  const pages = names("site/lib/pages.ts", /^  "?([a-z][\w-]*)"?: \{$/gm), posts = names("site/lib/posts.ts", /^    slug: "([^"]+)"/gm);
  assert.ok(pages.includes("docs") && pages.includes("privacy") && posts.length > 1, `${pages} | ${posts}`);
  const goes = (list, x) => new RegExp(`^${unknown(list)}$`).test(x);
  for (const x of pages) assert.equal(goes(pages, x), false, x);
  for (const x of ["zz", "docs2", "doc", "wp-login.php"]) assert.equal(goes(pages, x), true, x);
  assert.deepEqual([goes(posts, posts[0]), goes(posts, "no-such-post")], [false, true]);
  assert.match(s, /unknown\(pageSlugs\)[^\n]*destination: "\/no\/such\/page"/);
  assert.match(s, /unknown\(posts\.map[^\n]*destination: "\/no\/such\/page"/);
  for (const d of ["", "(app)", "(site)"]) assert.equal(fs.existsSync(path.join(ROOT, "site/app", d, "no")), false);
});
