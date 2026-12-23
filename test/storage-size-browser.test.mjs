// Details, Storage says how much a render saved as it is now: after the page saved more while it was open, the menu
// shows the new size, the same as the Clear question. In a real Chrome.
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

test("Details, Storage shows what is saved now, not what was saved when the page opened", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-storage-size-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = (method, p, body) => fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
  try {
    const a = await call("POST", "/api/artifacts", { type: "code", kind: "html", title: "Notes" });
    await call("PUT", `/api/artifacts/${a.id}/runtime/storage`, { scope: "personal", key: "note", value: "a short note" });
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    await b.load(sessionId, `${s.url}/a/${a.id}`, { settle: 1500 });
    // The page saves a lot more while it is open.
    await call("PUT", `/api/artifacts/${a.id}/runtime/storage`, { scope: "shared", key: "board", value: "x".repeat(5000) });
    await wait(1500);
    const menu = async () => {
      await run(`document.querySelector("#more-btn").click()`);
      await wait(400);
      await run(`[...document.querySelectorAll("[role=menuitem]")].find((e) => e.textContent.trim() === "Details")?.click()`);
      await wait(400);
      await run(`[...document.querySelectorAll("[role=menuitem]")].find((e) => e.textContent.trim().startsWith("Storage"))?.click()`);
      await wait(400);
      return run(`[...document.querySelectorAll("[role=menuitem]")].find((e) => e.offsetParent && /^Saved data/.test(e.textContent.trim()))?.textContent.replace(/\\s+/g, " ").trim() || ""`);
    };
    const said = await menu();
    const sum = await call("GET", `/api/artifacts/${a.id}/runtime`);
    const kb = ((sum.storage.personal.bytes + sum.storage.shared.bytes) / 1024).toFixed(1);
    assert.match(said, /^Saved data ?5\.\d KB$/, `the menu says the size now (${kb} KB), not the one note from before: ${said}`);
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
