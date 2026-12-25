// A render's page on the hosted site asks for the viewer's scripts and styles under the viewer's version, which the site
// sends to be kept for good: an open after the first asks the server for none of them (lib/viewer-version.mjs,
// site/lib/supabase/host.mjs withHeadStart, site/next.config.ts). The database is the in-memory stand-in.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hosted } from "./fake-supabase.mjs";
import { viewerVersion } from "../lib/viewer-version.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const VIEWER = path.join(ROOT, "viewer");

// First: a host keeps the whole process to its own folders from when it starts (lib/files.mjs keepAll).
test("the version is the files' contents: the same files are the same version, any change is another", (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "or-viewer-version-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const one = path.join(tmp, "one"), two = path.join(tmp, "two");
  for (const d of [one, two]) { fs.mkdirSync(path.join(d, "vendor"), { recursive: true }); fs.writeFileSync(path.join(d, "a.js"), "export const a = 1;\n"); fs.writeFileSync(path.join(d, "vendor", "b.js"), "b\n"); }
  const v = viewerVersion(one), now = { look: 0 };
  assert.equal(viewerVersion(two), v, "a copy elsewhere, made at another time, is the same version");
  fs.writeFileSync(path.join(two, "vendor", "b.js"), "c\n");
  assert.equal(viewerVersion(two), v, "within a second it isn't looked at again");
  assert.notEqual(viewerVersion(two, now), v, "a file changed, even one of the same size");
  fs.writeFileSync(path.join(one, "new.css"), "");
  assert.notEqual(viewerVersion(one, now), v, "a file added");
});

test("hosted: every script, style and preload of a render's page comes from /of/<the viewer's version>/viewer/", async (t) => {
  const w = hosted(t), ann = w.person("ann");
  const v = viewerVersion(VIEWER);
  assert.match(v, /^[\w-]{12}$/);
  for (const type of ["design", "doc", "sheet"]) {
    const id = await ann.make(type, "Plan");
    const r = await ann.call("GET", `/a/${id}`);
    assert.equal(r.status, 200);
    const html = String(r.body);
    const refs = [...html.matchAll(/<script\b[^>]*?\ssrc="([^"]+)"|<link rel="(?:stylesheet|modulepreload)" href="([^"]+)"/g)].map((m) => m[1] || m[2]).filter((u) => u.startsWith("/"));
    assert.deepEqual(refs.filter((u) => u.startsWith("/viewer/")), [], `${type}: no script or style from /viewer/ itself`);
    const kept = refs.filter((u) => u.startsWith(`/of/${v}/viewer/`));
    assert.ok(kept.some((u) => u.endsWith("/artifact.js")) && kept.some((u) => u.endsWith("/theme.css")), type);
    const preloads = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(preloads.length > 20 && preloads.every((u) => u.startsWith(`/of/${v}/viewer/`)), `${type}: the preloads are the same addresses the imports ask for`);
    for (const u of kept) assert.ok(fs.existsSync(path.join(VIEWER, u.slice(`/of/${v}/viewer/`.length))), u);
  }
  // An older version of it, an export and a card's small picture (embed) too, without the preloads: their page kept from
  // before is not good for later (no etag), its files' address is of this version.
  const id = await ann.make("design", "Plan");
  for (const q of ["embed=1", "export=1", "version=v1"]) {
    const r = await ann.call("GET", `/a/${id}?${q}`), html = String(r.body);
    assert.equal(r.status, 200, q);
    assert.ok(html.includes(`src="/of/${v}/viewer/artifact.js"`), q);
    assert.doesNotMatch(html, /(?:src|href)="\/viewer\/[\w-]+\.(?:js|css)"|rel="modulepreload"/, q);
    assert.equal(r.headers.etag, undefined, q);
  }
});

test("the site sends /of/<version>/viewer/ from that version's files or not at all, kept for good, and no module imports another by /viewer/", () => {
  const conf = fs.readFileSync(path.join(ROOT, "site", "next.config.ts"), "utf8");
  assert.match(conf, /\{ source: "\/at\/:version\/viewer\/:path\*", destination: "\/viewer\/:path\*" \}/);
  assert.match(conf, /\{ source: `\/:at\(v\|at\|of\)\/\$\{v\}\/viewer\/:path\*`, headers: \[[^\]]*"public, max-age=31536000, immutable"/);
  // Only the versions this build has: one it doesn't know is a 404, never its own files under the other's name.
  assert.match(conf, /\.\.\.versions\.map\(\(v\) => \(\{ source: `\/of\/\$\{v\}\/viewer\/:path\*`, destination: `\/at\/\$\{v\}\/viewer\/:path\*` \}\)\)/);
  assert.doesNotMatch(conf, /source: "\/of\/:version[^"]*", destination/);
  // A module from /viewer/ next to the same one from /at/<version>/viewer/ would be two of it, each with its own state.
  for (const f of fs.readdirSync(VIEWER).filter((f) => f.endsWith(".js"))) {
    const src = fs.readFileSync(path.join(VIEWER, f), "utf8").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(src, /\bimport\s*\(\s*["'`]\/viewer\/|\bfrom\s*["']\/viewer\//, f);
  }
});
