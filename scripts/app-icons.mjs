// The icons of a render installed as an app (lib/app-manifest.mjs), one set per type, drawn from the marks the tab icons use
// (lib/page-head.mjs): viewer/icons/<type>-192.png and -512.png, and -mask.png that fills its square, for systems that cut
// their own shape out of it. Needs macOS (sips). Run it again when a mark or its colours change: node scripts/app-icons.mjs

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { markSvg, MARKS } from "../lib/page-head.mjs";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "viewer", "icons");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-icons-"));
fs.mkdirSync(OUT, { recursive: true });
for (const type of MARKS) for (const [name, px, whole] of [["192", 192, false], ["512", 512, false], ["mask", 512, true]]) {
  const svg = path.join(tmp, `${type}-${name}.svg`), png = path.join(OUT, `${type}-${name}.png`);
  fs.writeFileSync(svg, markSvg(type, { whole }).replace("<svg ", `<svg width="${px}" height="${px}" `));
  execFileSync("sips", ["-s", "format", "png", svg, "--out", png], { stdio: "ignore" });
}
console.log(`${MARKS.length * 3} icons in ${OUT}`);
