// A board written again while it is on screen (viewer/design.js reloadFrame): its frame goes to the new page in place,
// and the browser keeps the old page on screen until the new one paints, so the board never stands blank meanwhile,
// however long the new page takes (a stylesheet 2.5 s late here; 6 s too, tried once). Nothing may hide the frame or
// put the picture over it while it reloads. Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import http from "node:http";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;
// a page of one colour; slow: a stylesheet that comes that late holds its first paint (a script would hold the page too)
const page = (bg, slow = "") => `<!doctype html><html><head>${slow ? `<link rel="stylesheet" href="${slow}">` : ""}</head><body style="margin:0;background:${bg}"><div style="height:300px"></div></body></html>`;
const AGENT = { "x-openrender-session": "board-rewrite-1", "x-openrender-agent": "Claude" };

// The colour of a one-pixel PNG from Page.captureScreenshot.
function pixel(b64) {
  const buf = Buffer.from(b64, "base64"), idat = [];
  let i = 8, type = 6;
  while (i < buf.length) {
    const len = buf.readUInt32BE(i), kind = buf.toString("ascii", i + 4, i + 8), data = buf.subarray(i + 8, i + 8 + len);
    if (kind === "IHDR") type = data[9];
    if (kind === "IDAT") idat.push(data);
    i += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  return type === 6 || type === 2 ? [raw[1], raw[2], raw[3]] : [raw[1], raw[1], raw[1]];
}

test("a board written again shows its old page until the new one paints, never blank", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const late = http.createServer((q, r) => setTimeout(() => { r.writeHead(200, { "content-type": "text/css", "access-control-allow-origin": "*" }); r.end("div{}"); }, 2500));
  await new Promise((r) => late.listen(0, "127.0.0.1", r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-board-rewrite-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "--disable-features=IsolateSandboxedIframes", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  try {
    const { sessionId: S } = await b.page(1200, 800);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const d = await call("/api/artifacts", { type: "design", title: "Rewrite" });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 400, h: 300, title: "A" }, html: page("#e00000") }] });
    await b.load(S, `${s.url}${d.url}`, { settle: 1000 });
    await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);
    await run(`window.openRender.centerOn(200, 150, 1)`);
    const until = async (what, want, label) => { let got; for (let i = 0; i < 100; i++) { got = await what(); if (want(got)) return got; await wait(100); } assert.fail(`${label}: ${JSON.stringify(got)}`); };
    const state = `(() => { const el = document.querySelector('.board[data-file="a.dc.html"]'), r = el.getBoundingClientRect(); return { frames: el.querySelectorAll("iframe").length, loading: el.classList.contains("loading"), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`;
    const at = await until(() => run(state), (x) => x.frames === 1 && !x.loading, "the board's frame");
    const colour = async () => pixel((await b.send("Page.captureScreenshot", { format: "png", clip: { x: at.x, y: at.y, width: 1, height: 1, scale: 1 } }, S)).data);
    await until(colour, (c) => c[0] > 200 && c[1] < 40, "red first");

    // written again, a page that takes 2.5 s to paint: red, then blue, never anything else
    await fetch(`${s.url}/api/artifacts/${d.id}/files/project/a.dc.html`, { method: "PUT", body: page("#0000e0", `http://127.0.0.1:${late.address().port}/late.css`), headers: AGENT });
    const seen = [];
    for (let i = 0; i < 120; i++) {
      const c = await colour(), st = await run(state);
      const k = c[2] > 200 && c[0] < 40 ? "blue" : c[0] > 200 && c[2] < 40 ? "red" : `other ${c}`;
      if (seen.at(-1) !== k) seen.push(k);
      if (k === "blue" && st.frames === 1) break;
      await wait(50);
    }
    assert.deepEqual(seen, ["red", "blue"]);
    assert.equal((await run(state)).frames, 1);
  } finally {
    b.close();
    await s.stop();
    late.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
