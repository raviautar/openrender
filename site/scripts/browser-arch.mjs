// After `vercel build` on an Apple Silicon Mac every function is stamped arm64
// (the builder uses the build machine's arch). The serverless Chromium bundled
// into the browser functions is x86_64 only, so those functions must run x86_64.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] || ".vercel/output/functions");
const seen = new Set();
let changed = 0;

function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (name.endsWith(".func")) {
      const real = fs.realpathSync(p);
      if (seen.has(real)) continue;
      seen.add(real);
      const file = path.join(real, ".vc-config.json");
      const config = JSON.parse(fs.readFileSync(file, "utf8"));
      const files = Object.keys(config.filePathMap || {});
      if (!files.some((f) => f.includes("@sparticuz/chromium/bin/"))) continue;
      if (config.architecture !== "x86_64") {
        config.architecture = "x86_64";
        fs.writeFileSync(file, JSON.stringify(config));
        changed++;
      }
      console.log(`x86_64: ${path.relative(root, p)}`);
    } else if (fs.statSync(p).isDirectory()) {
      walk(p);
    }
  }
}

walk(root);
if (!seen.size) throw new Error(`no functions under ${root}`);
console.log(`browser functions set to x86_64: ${changed} changed`);
