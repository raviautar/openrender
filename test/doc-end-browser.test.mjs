// Minutes taken live, in a real Chrome: a doc reopened that ends with a table. A click on the page under it, a key
// typed with nothing focused and Down from the table's last row each give a line after the table, so nothing typed is
// lost; Return in the last cell makes a row that is written from its first cell. Needs Chrome (skipped without it);
// OPENRENDER_TEST_BROWSER=0 skips it too.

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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const MD = "# Minutes\n\n## Who does what\n\n| Who | What | By when |\n| --- | --- | --- |\n| Ada | Bench parts | 12 January |\n";

test("a reopened doc that ends with a table: a click under it, a stray key, Down from its last row all write after it", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-doc-end-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const call = async (p, body, method = "POST") => (await fetch(s.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })).json();
    const { sessionId: sid } = await b.page(1280, 860);
    const send = (m, p = {}) => b.send(m, p, sid);
    const run = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
    const until = async (expr) => { for (let i = 0; i < 100; i++) { if (await run(expr)) return true; await wait(50); } return false; };
    const click = async (x, y) => { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
    const key = async (k, code, vk) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk }); };
    const type = async (w) => { for (const ch of w) { await send("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: ch }); } };
    const saved = async (id, want) => { for (let i = 0; i < 60; i++) { const m = (await call(`/api/artifacts/${id}/doc/tabs/t1`, null, "GET")).markdown; if (m.includes(want)) return m; await wait(100); } return (await call(`/api/artifacts/${id}/doc/tabs/t1`, null, "GET")).markdown; };
    const fresh = async () => { const a = await call("/api/artifacts", { type: "doc", title: "Minutes" }); await call(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: MD }, "PUT"); await b.load(sid, `${s.url}/a/${a.id}`, { settle: 0 }); assert.ok(await until(`!!document.querySelector(".doc-editor table")`)); await wait(300); return a.id; };
    const under = () => run(`(() => { const q = document.querySelector(".doc-editor table").closest(".blk").getBoundingClientRect(); return { x: q.left + 60, y: q.bottom }; })()`);
    const cell = (words) => run(`(() => { const c = [...document.querySelectorAll(".doc-editor td .cell")].find((x) => x.textContent === ${JSON.stringify(words)}); const r = c.getBoundingClientRect(); return { x: r.right - 4, y: r.top + r.height / 2 }; })()`);

    for (const [how, act] of [["a click 40 px under", async () => { const u = await under(); await click(u.x, u.y + 40); }], ["a click 200 px under", async () => { const u = await under(); await click(u.x, u.y + 200); }], ["a key with nothing focused", async () => {}], ["Down from the last row", async () => { const c = await cell("12 January"); await click(c.x, c.y); await wait(100); await key("ArrowDown", "ArrowDown", 40); }]]) {
      const id = await fresh();
      await act();
      await wait(150);
      await type("Next meeting 15 January");
      const m = await saved(id, "Next meeting");
      assert.equal(m, MD.replace(/\n$/, "\n\nNext meeting 15 January\n"), how);
    }
    // Return in the last cell: a new row, written from its first cell (Tab did that already).
    const id = await fresh();
    const c = await cell("12 January");
    await click(c.x, c.y); await wait(100);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await type("Tom");
    const m = await saved(id, "Tom");
    assert.match(m, /\| Tom \|  \|  \|\n$|\| Tom \| \| \|\n$/, "the new row starts with its first cell");
  } finally {
    b.close();
    await s.stop();
    setTimeout(() => fs.rm(dir, { recursive: true, force: true }, () => {}), 800).unref();
  }
});
