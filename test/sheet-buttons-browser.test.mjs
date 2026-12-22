// A sheet in a real Chrome: every main button of its bars is clicked once with the mouse, each on a fresh page, and each
// must do something on the page (open a menu, a panel, a dialog, change the cell) without an error. A button that throws
// or does nothing fails here. Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.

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

// The buttons, by what a person sees on them. Each is clicked on a page of its own, so one can't hide another's fault.
const BUTTONS = [
  ["#more-btn", "the title menu"], ["#sx-new-btn", "New"], ["#chat-btn", "Chat"], ["#jump-btn", "Search"], ["#title-btn", "Rename"],
  [".sx-name-more", "Named ranges and tables"], ["#sx-comments", "Comments"], ["#share-btn", "Share"],
  [".sx-tabs .sx-add", "Add tab"], [".sx-tabs .sx-list", "All tabs"], [".sx-tab.on .caret", "Sheet menu"],
  ['.sx-dock button[aria-label^="Bold"]', "Bold"], ['.sx-dock button[aria-label="Align"]', "Align"], ['.sx-dock button[aria-label="Fill"]', "Fill"],
  ['.sx-dock button[aria-label="Borders"]', "Borders"], ['.sx-dock button[aria-label="Table"]', "Table"], ['.sx-dock button[aria-label="Chart"]', "Chart"],
  ['.sx-dock button[aria-label="Number format"]', "Number format"],
  ['.sx-dock button[aria-label="More"]', "More"], [".sx-dock .sx-ask", "Ask agent"],
];

// In the page before its own scripts: errors are kept, and every change to the page after `window.__arm()` is counted.
const WATCH = `window.__errs = []; window.__muts = 0;
addEventListener("error", (e) => window.__errs.push(String(e.message || e.error)));
addEventListener("unhandledrejection", (e) => window.__errs.push(String(e.reason && e.reason.message || e.reason)));
window.__arm = () => { window.__muts = 0; new MutationObserver((l) => { window.__muts += l.length; }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); };`;

test("every main button of a sheet does something when clicked, and nothing throws", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-sheet-buttons-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const post = async (p, body, method = "POST") => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const a = await post("/api/artifacts", { type: "sheet", title: "Buttons" });
    await fetch(`${s.url}/api/artifacts/${a.id}/sheet/import?format=csv&name=in.csv`, { method: "POST", body: "Shop,Sales\nNorth,120\nSouth,80\n" });
    const failed = [];
    for (const [sel, name] of BUTTONS) {
      // A tab of its own each time (a page left with edits in it would ask before going).
      const { sessionId, targetId } = await b.page(1280, 860);
      await b.send("Page.addScriptToEvaluateOnNewDocument", { source: WATCH }, sessionId);
      const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
      await b.load(sessionId, `${s.url}/a/${a.id}`, { settle: 0 });
      // Ready: the grid and the sheet's tab are drawn, so the bars have stopped moving.
      const where = `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!document.querySelector('.sx-grid canvas') || !document.querySelector('.sx-tab.on') || !e || !e.offsetParent) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`;
      let box = null;
      for (let i = 0; i < 100 && !box; i++) { box = await run(where); if (!box) await new Promise((r) => setTimeout(r, 50)); }
      if (!box) { failed.push(`${name}: not on the page`); await b.send("Target.closeTarget", { targetId }).catch(() => {}); continue; }
      await new Promise((r) => setTimeout(r, 300));          // the page's own first paints settle
      box = await run(where);                                  // where it is now
      await run("window.__arm()");
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: type === "mouseMoved" ? 0 : 1 }, sessionId);
      for (let i = 0; i < 20 && !(await run("window.__muts")); i++) await new Promise((r) => setTimeout(r, 50));
      // a busy machine fills the title menu a moment after it opens
      for (let i = 0; i < 40 && sel === "#more-btn" && (await run("document.querySelectorAll('.menu button, .menu [role=menuitem]').length")) < 5; i++) await new Promise((r) => setTimeout(r, 50));
      const after = await run("({ muts: window.__muts, errs: window.__errs, items: document.querySelectorAll('.menu button, .menu [role=menuitem]').length, url: location.pathname })");
      if (after.errs.length) failed.push(`${name}: ${after.errs.join("; ")}`);
      else if (!after.muts) failed.push(`${name}: nothing happened`);
      else if (sel === "#more-btn" && after.items < 5) failed.push(`${name}: the menu has ${after.items} items`);
      await b.send("Target.closeTarget", { targetId }).catch(() => {});
    }
    assert.deepEqual(failed, []);
  } finally {
    b.close();
    await s.stop();
    setTimeout(() => fs.rm(dir, { recursive: true, force: true }, () => {}), 800).unref();
  }
});
