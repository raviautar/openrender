#!/usr/bin/env node
// Before a build: OpenRender's viewer files (../viewer) into public/viewer, so the CDN serves them, the same files
// for everyone, instead of a function call per file. public/viewer is made here and never committed.
// With --small (the build, not next dev) the scripts go without their comments and spaces, a quarter less to load on a
// first visit: with the minifier Next brings for its own scripts, no names changed. A file it can't take goes as written.
// The style files go without their comments and indentation.
//
// The version before this one stays for the pages that are open while this one goes up: they load some of their scripts
// later (a menu, a panel), under their own version's name, and a new file doesn't fit the ones they have. So the files of
// that version that are others now go into public/at/<its name>/viewer; the rest are the same and come from public/viewer
// (next.config.ts). Which one that is: OPENRENDER_BEFORE=<commit that is live>, else origin/main. The names of both go
// into .viewer-versions.json. Without git or that commit nothing is kept, and that is said.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { viewerVersion } from "../../lib/viewer-version.mjs";

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const from = path.join(site, "..", "viewer");
const to = path.join(site, "public", "viewer");

// Read as text, by its lines (viewer/dash-page.js frameScript takes the exports off them).
const BY_LINES = new Set(["chart-say.js"]);
// Somebody's licence stays with what it is on.
const LICENCE = /(\/\/|\/\*)[^\n]*\b(copyright|licen[cs]ed?)\b/i;
export async function small(src, minify) {
  if (LICENCE.test(src)) return src;
  try {
    const { code } = await minify(src, { compress: false, mangle: false, module: /^\s*(import|export)\b/m.test(src), format: { comments: false } });
    return code && code.length < src.length ? code : src;
  } catch { return src; }
}

// A style file without its comments, empty lines and indentation; its rules, strings and addresses as they are.
export function smallCss(src) {
  if (LICENCE.test(src)) return src;
  return src.replace(/"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|url\([^)"']*\)|\/\*[^]*?\*\//g, (x) => (x.startsWith("/*") ? " " : x)).split("\n").map((l) => l.trim()).filter(Boolean).join("\n") + "\n";
}

// The viewer of an earlier commit under its own name in v, but the files that are the same in now.
// -> {commit, version, files} | {why}
export function keepBefore({ repo, commit, now, v }) {
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 30 });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-before-"));
  try {
    const at = String(git("rev-parse", "--verify", `${commit}^{commit}`)).trim();
    fs.writeFileSync(path.join(tmp, "viewer.tar"), git("archive", "--format=tar", at, "viewer"));
    execFileSync("tar", ["-xf", path.join(tmp, "viewer.tar"), "-C", tmp]);
    const old = path.join(tmp, "viewer"), version = viewerVersion(old), short = at.slice(0, 8);
    if (version === viewerVersion(now, { look: 0 })) return { why: `${short} has the same viewer` };
    let files = 0;
    for (const e of fs.readdirSync(old, { recursive: true, withFileTypes: true })) {
      if (!e.isFile()) continue;
      const f = path.join(e.parentPath, e.name), rel = path.relative(old, f), here = path.join(now, rel);
      if (fs.existsSync(here) && fs.readFileSync(here).equals(fs.readFileSync(f))) continue;
      const put = path.join(v, version, "viewer", rel);
      fs.mkdirSync(path.dirname(put), { recursive: true });
      fs.copyFileSync(f, put);
      files++;
    }
    return { commit: short, version, files };
  } catch (e) { return { why: String(e.stderr || e.message).trim().split("\n")[0] }; } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

async function main() {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
  const names = fs.readdirSync(to);
  let said = "";
  if (process.argv.includes("--small")) {
    let was = 0, is = 0, minify = null;
    try { minify = (await createRequire(import.meta.url)("next/dist/build/swc").loadBindings()).minify; } catch (e) { said = `, as written (no minifier: ${e.message})`; }
    if (minify) {
      for (const f of names.filter((x) => x.endsWith(".js") && !BY_LINES.has(x))) {
        const src = fs.readFileSync(path.join(to, f), "utf8"), out = await small(src, minify);
        was += src.length; is += out.length;
        if (out !== src) fs.writeFileSync(path.join(to, f), out);
      }
      said = `, scripts ${was >> 10} to ${is >> 10} KB`;
    }
    for (const f of names.filter((x) => x.endsWith(".css"))) fs.writeFileSync(path.join(to, f), smallCss(fs.readFileSync(path.join(to, f), "utf8")));
  }
  console.log(`viewer: ${names.length} files into public/viewer${said}`);
  const v = path.join(site, "public", "at"), commit = process.env.OPENRENDER_BEFORE || "origin/main";
  fs.rmSync(v, { recursive: true, force: true });
  const before = process.argv.includes("--small") ? keepBefore({ repo: path.join(site, ".."), commit, now: from, v }) : {};
  fs.writeFileSync(path.join(site, ".viewer-versions.json"), JSON.stringify({ now: viewerVersion(from), ...(before.version ? { before: before.version } : {}) }) + "\n");
  if (before.version) console.log(`viewer: ${before.files} files of the version before, ${before.commit}, stay under /at/${before.version}/ for the pages open now`);
  else if (before.why) console.log(`viewer: no version before is kept (${commit}: ${before.why}); say which one is live with OPENRENDER_BEFORE=<commit>`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) await main();
