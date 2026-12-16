#!/usr/bin/env node
// Pull a fresh, read-only copy of a Claude Design canvas into canvases/<name>/.
//
// A private canvas on claude.ai can only be read by a Claude session with the Artifact tool, so a pull
// has two halves: the session fetches the files into a staging folder, and this script checks them and
// puts them in place. The script never writes to the canvas; nothing here can.
//
//   node scripts/pull.mjs paths <staging>/project/canvas.json
//       Prints the JSON list of paths to fetch next: project/canvas.json and every board it names.
//
//   node scripts/pull.mjs put <staging> --name <name> [--url <artifact url>] [--version <version>]
//       Checks the staging folder (every board canvas.json names is there, every image a board names
//       is in assets/), then swaps it in as canvases/<name>/ with its files read-only, and writes
//       canvases/<name>/source.json (url, version, when, counts).
//
// The staging folder, as the Artifact tool writes it with out_dir = <staging>:
//   <staging>/project/canvas.json         read with path "project/canvas.json"
//   <staging>/project/<board>.dc.html     read with paths [...] from the "paths" step
//   <staging>/assets/<id>.<ext>           each asset of the canvas (list with scope "assets", read each id, out_dir <staging>/assets)
//   <staging>/version.txt                 optional: the version the reads reported
//   <staging>/assets.json                 optional: the asset listing

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CANVASES = path.join(ROOT, "canvases");
const BLOB = /\/_blob\/([0-9a-f]{32})/g;

function die(msg) {
  console.error(msg);
  process.exit(1);
}

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) out[argv[i].slice(2)] = argv[i + 1]?.startsWith("--") || argv[i + 1] == null ? true : argv[++i];
    else out._.push(argv[i]);
  }
  return out;
}

function readIndex(file) {
  let c;
  try { c = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { die(`cannot read ${file}: ${e.message}`); }
  if (!c || typeof c.boards !== "object" || !Array.isArray(c.pages)) die(`${file} is not a canvas index (no boards or pages)`);
  return c;
}

function cmdPaths(indexFile) {
  const c = readIndex(indexFile);
  const files = [...new Set([...(c.order || []), ...Object.keys(c.boards)])];
  const paths = ["project/canvas.json", ...files.map((f) => "project/" + f)];
  console.log(JSON.stringify(paths));
  console.error(`${paths.length} paths (the Artifact tool takes up to 256 per read)`);
}

function copyTree(src, dst, filter = () => true) {
  let n = 0;
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (!filter(e.name)) continue;
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) n += copyTree(s, d, filter);
    else if (e.isFile()) { fs.copyFileSync(s, d); n++; }
  }
  return n;
}

// The time on this machine's clock, with its offset: 2026-12-02T14:23:08+01:00
function localIso(d) {
  const off = -d.getTimezoneOffset(), pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  const local = new Date(d.getTime() + off * 60000).toISOString().slice(0, 19);
  return `${local}${off >= 0 ? "+" : "-"}${pad(off / 60)}:${pad(off % 60)}`;
}

function readOnly(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) readOnly(p);
    else fs.chmodSync(p, 0o444);
  }
}

function cmdPut(staging, opt) {
  const name = opt.name;
  if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) die("--name <lowercase-name> is needed, e.g. --name my-design");
  const proj = path.join(staging, "project");
  const c = readIndex(path.join(proj, "canvas.json"));

  // Every board the index names must be here, and every image a board names.
  const boards = Object.keys(c.boards);
  const missing = boards.filter((f) => !fs.existsSync(path.join(proj, f)));
  if (missing.length) die(`${missing.length} boards named in canvas.json are not in ${proj}:\n  ${missing.slice(0, 20).join("\n  ")}`);
  const assetsDir = path.join(staging, "assets");
  const have = new Set(fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir).map((f) => f.replace(/\.[^.]+$/, "")) : []);
  const wanted = new Map();
  for (const f of boards) {
    for (const m of fs.readFileSync(path.join(proj, f), "utf8").matchAll(BLOB)) {
      if (!wanted.has(m[1])) wanted.set(m[1], f);
    }
  }
  const noImage = [...wanted].filter(([id]) => !have.has(id));
  if (noImage.length) die(`${noImage.length} images named by boards are not in ${assetsDir}:\n  ` +
    noImage.slice(0, 20).map(([id, f]) => `${id} (first in ${f})`).join("\n  "));
  const extra = fs.readdirSync(proj).filter((f) => f.endsWith(".dc.html") && !c.boards[f]);

  // Build the new copy next to the old one, then swap, so a failed pull leaves the old copy as it was.
  fs.mkdirSync(CANVASES, { recursive: true });
  const dest = path.join(CANVASES, name), next = dest + ".pulling", old = dest + ".old";
  fs.rmSync(next, { recursive: true, force: true });
  const keep = (f) => f === "canvas.json" || (f.endsWith(".dc.html") && c.boards[f]);
  const nBoards = copyTree(proj, path.join(next, "project"), keep) - 1;
  const nAssets = fs.existsSync(assetsDir) ? copyTree(assetsDir, path.join(next, "assets")) : 0;
  for (const f of ["assets.json", "version.txt"]) {
    if (fs.existsSync(path.join(staging, f))) fs.copyFileSync(path.join(staging, f), path.join(next, f));
  }
  let version = opt.version;
  if (!version && fs.existsSync(path.join(staging, "version.txt"))) version = fs.readFileSync(path.join(staging, "version.txt"), "utf8").trim();
  const source = {
    url: opt.url || null, version: version || null, pulledAt: localIso(new Date()),
    title: c.title || null, pages: c.pages.length, boards: nBoards, notes: Object.keys(c.notes || {}).length,
    assets: nAssets, readOnly: true,
  };
  fs.writeFileSync(path.join(next, "source.json"), JSON.stringify(source, null, 1) + "\n");
  readOnly(next);
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(dest)) fs.renameSync(dest, old);
  fs.renameSync(next, dest);
  fs.rmSync(old, { recursive: true, force: true });

  console.log(`canvases/${name}: ${c.pages.length} pages, ${nBoards} boards, ${source.notes} notes, ${nAssets} images` +
    (version ? `, version ${version}` : "") + " (files read-only)");
  if (extra.length) console.log(`left out ${extra.length} board files that canvas.json does not name`);
  const unused = [...have].filter((id) => !wanted.has(id)).length;
  if (unused) console.log(`${unused} images are in the canvas's store but on no board (kept)`);
}

const a = args(process.argv.slice(2));
const [cmd, target] = a._;
if (cmd === "paths" && target) cmdPaths(target);
else if (cmd === "put" && target) cmdPut(target, a);
else {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
  process.exit(cmd ? 1 : 0);
}
