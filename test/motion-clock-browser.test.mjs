// The time beside Play on an animation shows all of itself, its hundredths too, on a computer and on a phone: the box is
// as wide as the longest time an animation can have. In a real Chrome.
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

test("an animation's time beside Play isn't cut off, wide or narrow", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-motion-clock-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const a = await (await fetch(s.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "motion", title: "Clock" }) })).json();
    for (const [w, h] of [[1280, 800], [390, 844]]) {
      const { sessionId } = await b.page(w, h);
      const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
      await b.load(sessionId, `${s.url}/a/${a.id}`, { settle: 800 });
      for (let i = 0; i < 50 && !(await run(`!!document.querySelector(".mo-clock input")`)); i++) await wait(100);
      // The longest an animation runs is 5 minutes: every digit of 4:58.88 shows.
      const fit = await run(`(() => { const i = document.querySelector(".mo-clock input"); i.value = "4:58.88"; return { inner: i.clientWidth, text: i.scrollWidth }; })()`);
      assert.ok(fit.text <= fit.inner, `at ${w} wide the time needs ${fit.text} px and has ${fit.inner}`);
    }
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
