#!/usr/bin/env node
// Before a build: OpenRender's viewer files (../viewer) into public/viewer, so the CDN serves them, the same files
// for everyone, instead of a function call per file. public/viewer is made here and never committed.
// With --small (the build, not next dev) the scripts go without their comments and spaces, a quarter less to load on a
// first visit: with the minifier Next brings for its own scripts, no names changed. A file it can't take goes as written.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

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
  }
  console.log(`viewer: ${names.length} files into public/viewer${said}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) await main();
