// A menu row with a line under its name (Export, One HTML file: "Opens on its own, pictures and fonts inside") is as
// tall as its two lines, so the line never runs into the next row. In a real Chrome with the app's own theme.css.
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

test("a menu row with a second line is as tall as both lines, on a computer and on a phone", { skip, timeout: 60000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-menu-rows-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    for (const [w, h] of [[1280, 800], [390, 844]]) {
      const { sessionId } = await b.page(w, h);
      const row = (name, desc) => `<button type="button" role="menuitem"><span class="label two">${name}<span class="desc">${desc}</span></span></button>`;
      const html = `<div class="menu sub" role="menu" style="left:20px;top:20px">${row("Selected artboard", "Opens on its own, pictures and fonts inside")}${row("This page", "Links between its artboards work")}<button type="button" role="menuitem"><span class="label">Plain</span></button></div>`;
      await b.load(sessionId, `${s.url}/`, { settle: 300 });
      await b.send("Runtime.evaluate", { expression: `document.body.insertAdjacentHTML("beforeend", ${JSON.stringify(html)})` }, sessionId);
      const rows = (await b.send("Runtime.evaluate", { returnByValue: true, expression: `[...document.querySelectorAll(".menu button")].map((e) => { const r = e.getBoundingClientRect(), l = e.querySelector(".label").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, labelTop: l.top, labelBottom: l.bottom }; })` }, sessionId)).result.value;
      assert.equal(rows.length, 3);
      for (const [i, r] of rows.entries()) {
        assert.ok(r.labelTop >= r.top - 0.5 && r.labelBottom <= r.bottom + 0.5, `at ${w} px, row ${i + 1}'s words (${r.labelTop}-${r.labelBottom}) stay inside it (${r.top}-${r.bottom})`);
        if (i) assert.ok(r.top >= rows[i - 1].bottom - 0.5, `at ${w} px, row ${i + 1} starts below row ${i}`);
      }
      assert.ok(rows[2].bottom - rows[2].top <= (w > 600 ? 31 : 45), "a row of one line keeps its height");
    }
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
