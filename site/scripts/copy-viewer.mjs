#!/usr/bin/env node
// Before a build: OpenRender's viewer files (../viewer) into public/viewer, so the CDN serves them, the same files
// for everyone, instead of a function call per file. public/viewer is made here and never committed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const from = path.join(site, "..", "viewer");
const to = path.join(site, "public", "viewer");
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true });
console.log(`viewer: ${fs.readdirSync(to).length} files into public/viewer`);
