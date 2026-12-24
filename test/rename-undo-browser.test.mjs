// A rename says so with an Undo, as a resolve does (viewer/names.js renamed): a render's title in every kind (the top
// bar's Rename, which the menus and a tab's double click use), and a render renamed on the home page. The Undo names it
// back. Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it.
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

test("a rename has an Undo on its toast, in every kind and on the home page", { skip, timeout: 180000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-rename-undo-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 100; i++) { if (await run(expr)) return; await wait(50); } assert.fail(what); };
    const type = async (text) => { await b.send("Input.insertText", { text }, S); };
    const enter = async () => { for (const t of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type: t, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }, S); };
    const titleOf = async (id) => (await call(`/api/artifacts/${id}`)).title;
    const serverSays = async (id, want) => { let t; for (let i = 0; i < 60 && (t = await titleOf(id)) !== want; i++) await wait(100); return t; };
    const toastUndo = `[...document.querySelectorAll(".toast")].find((t) => /Renamed to “New name”/.test(t.textContent))?.querySelector(".toast-action")`;

    for (const kind of ["doc", "design", "whiteboard", "sheet", "slides"]) {
      const a = await call("/api/artifacts", { type: kind, title: `Old ${kind}` });
      await b.load(S, `${s.url}${a.url}`, { settle: 900 });
      await run(`document.querySelector("#title-btn").click()`);
      await until(`document.activeElement?.id === "title-input"`, `${kind}: the title is a field`);
      await run(`document.querySelector("#title-input").select()`);
      await type("New name");
      await enter();
      assert.equal(await serverSays(a.id, "New name"), "New name", `${kind}: renamed`);
      await until(`!!${toastUndo}`, `${kind}: the toast says so, with Undo`);
      await run(`${toastUndo}.click()`);
      assert.equal(await serverSays(a.id, `Old ${kind}`), `Old ${kind}`, `${kind}: Undo names it back`);
      await until(`document.querySelector("#title-btn").textContent.includes("Old ${kind}")`, `${kind}: the bar says the old name again`);
    }

    // the home page: Rename from a card's menu
    const h = await call("/api/artifacts", { type: "doc", title: "Old on home" });
    await b.load(S, `${s.url}/`, { settle: 900 });
    await until(`!!document.querySelector('[data-id="${h.id}"] .more')`, "the card is on the home page");
    await run(`document.querySelector('[data-id="${h.id}"] .more').click()`);
    await until(`[...document.querySelectorAll('[role="menuitem"]')].some((m) => m.textContent.trim().startsWith("Rename"))`, "its menu has Rename");
    await run(`[...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent.trim().startsWith("Rename")).click()`);
    await until(`document.activeElement?.classList.contains("rename-input")`, "the title is a field");
    await run(`document.activeElement.select()`);
    await type("New name");
    await enter();
    assert.equal(await serverSays(h.id, "New name"), "New name", "renamed on home");
    await until(`!!${toastUndo}`, "home: the toast says so, with Undo");
    await run(`${toastUndo}.click()`);
    assert.equal(await serverSays(h.id, "Old on home"), "Old on home", "home: Undo names it back");
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
