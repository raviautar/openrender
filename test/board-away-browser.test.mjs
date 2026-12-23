// A board that sends its own frame to another address (a meta refresh, a script) is put back on its own file, and when
// it goes again it isn't shown, with a line that says so; the boards beside it are as they were. In a real Chrome.
// Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;

test("a board's frame can't be taken to another address by a meta refresh or a script", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-board-away-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const a = await post("/api/artifacts", { type: "design", title: "Away" });
    // (The other address is the server's own, so no test reaches outside.)
    const page = (body, head = "") => `<!doctype html><html><head><script src="./support.js"></script>${head}</head><body>${body}</body></html>`;
    await post(`/api/artifacts/${a.id}/canvas/ops`, { ops: [
      { op: "board.add", file: "Stay.dc.html", entry: { x: 0, y: 0, w: 400, h: 300, title: "Stay" }, html: page("<h1>Stay</h1>") },
      { op: "board.add", file: "Meta.dc.html", entry: { x: 440, y: 0, w: 400, h: 300, title: "Meta" }, html: page("<h1>Meta</h1>", '<meta http-equiv="refresh" content="0; url=/api/info">') },
      { op: "board.add", file: "Script.dc.html", entry: { x: 880, y: 0, w: 400, h: 300, title: "Script" }, html: page("<h1>Script</h1><script>setTimeout(() => { location.href = '/api/info'; }, 50)</script>") },
    ] });
    const { sessionId } = await b.page(1440, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    await b.load(sessionId, `${s.url}${a.url}`, { settle: 500 });
    for (let i = 0; i < 100 && !(await run("!!window.openRender?.setView")); i++) await wait(100);
    await run("window.openRender.setView(1, 20, 60)");
    const state = `(() => Object.fromEntries([...document.querySelectorAll(".board")].map((e) => [e.querySelector("iframe")?.title || e.dataset.file || e.getAttribute("data-file") || e.textContent.slice(0, 20), { frame: !!e.querySelector("iframe"), away: e.querySelector(".board-away")?.textContent || "" }])))()`;
    let r = null;
    for (let i = 0; i < 100; i++) {
      r = await run(`[...document.querySelectorAll(".board")].map((e) => ({ frame: e.querySelector("iframe")?.getAttribute("src") || "", away: e.querySelector(".board-away")?.textContent || "" }))`);
      if (r.filter((x) => x.away).length === 2) break;
      await wait(100);
    }
    assert.equal(r.filter((x) => x.away).length, 2, "both boards that went away say so: " + JSON.stringify(await run(state)));
    assert.ok(r.every((x) => !x.away || !x.frame), "with no frame");
    assert.match(r.find((x) => x.away).away, /sends itself to another address, so it isn't shown here/);
    const stay = r.find((x) => /Stay\.dc\.html/.test(x.frame));
    assert.ok(stay && !stay.away, "the board beside them is shown as it was");
    // Nothing reached the other address but the frames that were put back: the page itself is where it was.
    assert.match(await run("location.pathname"), new RegExp(`/a/${a.id}`));
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
