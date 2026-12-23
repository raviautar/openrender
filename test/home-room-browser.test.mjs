// Home in a real Chrome: making something new is one low row, so the renders start near the top (it took the top half
// of a laptop's screen: 3 whole cards at 1440 x 779); a phone keeps its own small row. And the picking box is there
// only on hover until one is picked. Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.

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

const LOOK = `(() => {
  const cards = [...document.querySelectorAll("#results .card")].map((c) => c.getBoundingClientRect());
  if (cards.length < 12) return null;
  const t = document.querySelector("#tiles"), last = t.lastElementChild.getBoundingClientRect(), row = t.getBoundingClientRect();
  const box = document.querySelector("#results .pick");
  return { top: Math.round(cards[0].top), whole: cards.filter((r) => r.bottom <= innerHeight).length, make: Math.round(document.querySelector(".make").getBoundingClientRect().height),
    moreShows: last.right <= row.right + 1, tiles: t.children.length, boxShows: getComputedStyle(box).opacity !== "0", bar: !!document.querySelector("#pick-bar:not([hidden])") };
})()`;

test("the tiles for something new leave the screen to the renders; the picking box waits for a hover", { skip, timeout: 60000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-home-room-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    for (let i = 0; i < 14; i++) await fetch(s.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "doc", title: `Note ${i}` }) });
    const open = async (w, h) => {
      const { sessionId, targetId } = await b.page(w, h);
      const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
      await b.load(sessionId, `${s.url}/`, { settle: 0 });
      let v = null;
      for (let i = 0; i < 100 && !v; i++) { v = await run(LOOK); if (!v) await new Promise((r) => setTimeout(r, 50)); }
      return { v, run, sessionId, targetId };
    };
    const wide = await open(1440, 779);
    assert.ok(wide.v, "home drew its cards");
    assert.ok(wide.v.make <= 60, `the tiles are one low row (${wide.v.make} px high)`);
    assert.ok(wide.v.top <= 200, `the first card starts near the top (at ${wide.v.top} px)`);
    assert.ok(wide.v.whole >= 6, `two rows of cards show whole (${wide.v.whole})`);
    assert.ok(wide.v.moreShows, "every tile, More too, fits the row at 1440");
    assert.ok(!wide.v.boxShows && !wide.v.bar, "no box and no bar before a hover or a pick");
    // A hover shows the card's box; a click on it brings the bar.
    const at = await wide.run(`(() => { const r = document.querySelector("#results .card").getBoundingClientRect(); return { x: r.x + 20, y: r.y + 20 }; })()`);
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: type === "mouseMoved" ? 0 : 1 }, wide.sessionId);
    await new Promise((r) => setTimeout(r, 200));
    const picked = await wide.run(LOOK);
    assert.ok(picked.boxShows && picked.bar, "the box shows and the bar came up");
    assert.equal(await wide.run("location.pathname"), "/", "the click picked it, it didn't open it");
    // A name typed for a new folder and Enter: the folder is made and nothing asks again (Enter used to reach the New
    // folder button the focus went back to, and press it).
    await wide.run(`document.querySelector("#pick-bar [data-act=clear]")?.click(); document.querySelector("#new-folder").focus(); document.querySelector("#new-folder").click()`);
    await new Promise((r) => setTimeout(r, 150));
    await b.send("Input.insertText", { text: "Typed folder" }, wide.sessionId);
    for (const type of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) }, wide.sessionId);
    await new Promise((r) => setTimeout(r, 500));
    const after = await wide.run(`({ open: document.querySelectorAll("dialog[open]").length, folders: [...document.querySelectorAll("#folder-list a")].map((a) => a.textContent) })`);
    assert.deepEqual(after, { open: 0, folders: ["Typed folder"] }, "made once, and no second question");
    await b.send("Target.closeTarget", { targetId: wide.targetId }).catch(() => {});
    const phone = await open(390, 760);
    assert.ok(phone.v.make <= 90, `a phone keeps its small row (${phone.v.make} px)`);
    await b.send("Target.closeTarget", { targetId: phone.targetId }).catch(() => {});
  } finally {
    b.close();
    await s.stop();
    setTimeout(() => fs.rm(dir, { recursive: true, force: true }, () => {}), 800).unref();
  }
});
