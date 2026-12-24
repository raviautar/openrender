// The line to a headless browser (lib/cdp.mjs), against a stand-in browser.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { openCdp, capture, captureIn, protocolArgs } from "../lib/cdp.mjs";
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

test("closed, the browser lets go of whoever started it, also while its helpers still hold its pipes", { timeout: 30000 }, async () => {
  const { spawn } = await import("node:child_process");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-cdp-")), browserFile = path.join(dir, "browser.mjs"), starter = path.join(dir, "starter.mjs"), helperPid = path.join(dir, "helper.pid");
  // a stand-in browser whose helper keeps its pipes (fds 3 and 4) for 20 s after it has ended on Browser.close
  fs.writeFileSync(browserFile, `import fs from "node:fs"; import { spawn } from "node:child_process";
const h = spawn(process.execPath, ["-e", "setTimeout(() => {}, 20000)"], { stdio: ["ignore", "ignore", "ignore", 3, 4], detached: true }); h.unref();
fs.writeFileSync(${JSON.stringify(helperPid)}, String(h.pid));
fs.createReadStream(null, { fd: 3 }).on("data", (d) => { if (String(d).includes("Browser.close")) process.exit(0); });`);
  fs.writeFileSync(starter, `import { openCdp } from ${JSON.stringify(new URL("../lib/cdp.mjs", import.meta.url).href)};
const b = openCdp(process.execPath, [${JSON.stringify(browserFile)}]); setTimeout(() => b.close(), 300);`);
  const t0 = Date.now();
  try {
    const code = await new Promise((done) => spawn(process.execPath, [starter], { stdio: "ignore" }).on("exit", done));
    assert.equal(code, 0);
    assert.ok(Date.now() - t0 < 8000, `whoever started it ended ${Date.now() - t0} ms on, not when the helper let go (20 s)`);
  } finally {
    try { process.kill(Number(fs.readFileSync(helperPid, "utf8"))); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  }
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

test("parts of pages in one browser: only those parts, at the page's scale, and each page goes when its parts are taken", { skip: !browser && "no Chrome on this computer", timeout: 60000 }, async (t) => {
  const server = http.createServer((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(`<body style="margin:0"><div style="position:absolute;left:40px;top:20px;width:60px;height:30px;background:${req.url === "/a" ? "#f00" : "#00f"}"></div></body>`));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-cdp-")), at = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.close(); server.closeAllConnections(); return sweep([profile]).then(() => fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 })); });
  // As lib/slides-export.mjs takes the parts of a deck's layers that PowerPoint can't draw.
  const b = openCdp(browser, protocolArgs(launchArgs(["--headless", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--use-mock-keychain", `--user-data-dir=${profile}`])));
  try {
    for (const [p, colour] of [["/a", [255, 0, 0]], ["/b", [0, 0, 255]]]) {
      const parts = await captureIn(b, { url: at + p, width: 300, height: 200, scale: 2, clear: true, budget: 1000, timeout: 20000, close: true, clips: [{ x: 40, y: 20, w: 60, h: 30 }, { x: 200, y: 100, w: 20, h: 20 }] });
      assert.equal(parts.length, 2);
      const one = pixels(parts[0]), two = pixels(parts[1]);
      assert.deepEqual([one.w, one.h], [120, 60], "the part at twice the size");
      assert.deepEqual([...one.px.subarray(0, 3)], colour);
      assert.equal(two.px[3], 0, "a part with nothing in it is see-through");
    }
    const { targetInfos } = await b.send("Target.getTargets");
    assert.equal(targetInfos.filter((x) => x.type === "page" && x.url.startsWith(at)).length, 0, "no page left open");
  } finally { b.close(); }
});
