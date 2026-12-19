// The line to a headless browser (lib/cdp.mjs), against a stand-in browser.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openCdp } from "../lib/cdp.mjs";

test("a character cut over two pieces of an answer arrives whole", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-cdp-")), file = path.join(dir, "browser.mjs");
  fs.writeFileSync(file, `import fs from "node:fs";
const answer = Buffer.from(JSON.stringify({ id: 1, result: { value: "€" } }) + "\\0"), at = answer.indexOf(0xe2) + 1;
fs.createReadStream(null, { fd: 3 }).once("data", () => { fs.writeSync(4, answer.subarray(0, at)); setTimeout(() => fs.writeSync(4, answer.subarray(at)), 60); });
setTimeout(() => process.exit(), 5000);`);
  const b = openCdp(process.execPath, [file]);
  try { assert.deepEqual(await b.send("Runtime.evaluate", {}), { value: "€" }); }
  finally { b.close?.(); b.kill?.(); fs.rmSync(dir, { recursive: true, force: true }); }
});
