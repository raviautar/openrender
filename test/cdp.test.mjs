// The line to a headless browser (lib/cdp.mjs), against a stand-in browser.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { openCdp, capture, protocolArgs } from "../lib/cdp.mjs";
import { findBrowser, launchArgs, sweep } from "../lib/thumbs.mjs";
import { pixels } from "../lib/png.mjs";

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

test("a picture over the protocol: the flags and the address Chrome would do a job of its own with stay out", () => {
  const args = ["--headless", "--user-data-dir=/x", "--window-size=2,2", "--screenshot=/x.png", "--default-background-color=00000000", "--virtual-time-budget=5000", "--dump-dom", "--disable-features=A", "http://127.0.0.1/a"];
  assert.deepEqual(protocolArgs(args), ["--headless", "--user-data-dir=/x", "--disable-features=A"]);
});

const browser = findBrowser();
test("a picture with nothing behind the page: the browser is still there when the page has drawn, and asked for it once", { skip: !browser && "no Chrome on this computer", timeout: 60000 }, async (t) => {
  let asked = 0;
  const server = http.createServer((req, res) => { if (req.url === "/page") asked++; res.writeHead(200, { "content-type": "text/html" }).end('<body style="margin:0"><div style="width:100px;height:100px;background:#f00"></div></body>'); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-cdp-")), url = `http://127.0.0.1:${server.address().port}/page`;
  t.after(() => { server.close(); server.closeAllConnections(); return sweep([profile]).then(() => fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 })); });
  // As lib/slides-export.mjs asks for what PowerPoint can't draw.
  const args = launchArgs(["--headless", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--use-mock-keychain", `--user-data-dir=${profile}`, "--default-background-color=00000000", url]);
  const { px, w } = pixels(await capture(browser, args, { url, width: 300, height: 200, clear: true, settle: 2500, timeout: 20000 }));
  assert.deepEqual([...px.subarray(0, 4)], [255, 0, 0, 255]);
  assert.equal(px[(150 * w + 250) * 4 + 3], 0, "nothing behind it");
  assert.equal(asked, 1);
});
