// A doc only an agent wrote opens in Viewing, in a real Chrome: a link opens with one click, the table has no Add a row,
// keys change nothing (a toast says how to edit), words can still be commented on, by the bubble or ⌘⌥M; Edit on the bottom bar switches to
// Editing, and the doc opens in Editing after that. A doc the person wrote opens in Editing. Needs Chrome (skipped
// without it); OPENRENDER_TEST_BROWSER=0 skips it too.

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

test("a doc an agent wrote opens for reading: one click opens a link, nothing changes until Edit, then it opens for editing", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-doc-viewing-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const call = async (p, body, method = "POST") => (await fetch(s.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })).json();
    const md = "# Bike sheds\n\nSee [the plan](https://example.org/sheds) first.\n\n| Street | Bikes |\n| --- | --- |\n| Elm Road | 14 |\n\nNext: ask for two sheds.\n";
    const agents = await call("/api/artifacts", { type: "doc", title: "Bike sheds" });
    await call(`/api/artifacts/${agents.id}/doc/tabs/t1`, { markdown: md, as: "agent", name: "Agent" }, "PUT");
    const mine = await call("/api/artifacts", { type: "doc", title: "Mine" });
    await call(`/api/artifacts/${mine.id}/doc/tabs/t1`, { markdown: md }, "PUT");
    assert.equal((await call(`/api/artifacts/${agents.id}/doc`, null, "GET")).touched, false);
    assert.equal((await call(`/api/artifacts/${mine.id}/doc`, null, "GET")).touched, true);

    const { sessionId: sid } = await b.page(1280, 860);
    const send = (m, p = {}) => b.send(m, p, sid);
    const run = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
    const until = async (expr) => { for (let i = 0; i < 100; i++) { if (await run(expr)) return true; await wait(50); } return false; };
    const click = async (x, y) => { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
    const at = (sel) => run(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + Math.min(10, r.width / 2), y: r.top + r.height / 2, bottom: r.bottom, left: r.left }; })()`);
    const mode = () => run(`document.querySelector("#doc-mode-btn")?.getAttribute("aria-label")`);
    const text = async () => (await call(`/api/artifacts/${agents.id}/doc/tabs/t1`, null, "GET")).markdown;

    await b.load(sid, `${s.url}/a/${agents.id}`, { settle: 0 });
    assert.ok(await until(`!!document.querySelector(".doc-editor .blk a")`), "the doc is drawn");
    await wait(300);
    assert.equal(await mode(), "Viewing mode");
    assert.equal(await run(`document.querySelectorAll(".tbl-add").length`), 0, "no Add a row or column while reading");
    assert.equal(await run(`document.querySelector(".doc-title").isContentEditable`), false);
    await run(`window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }`);
    const link = await at(".doc-editor .blk a");
    await click(link.x, link.y);
    await wait(300);
    assert.deepEqual(await run("window.__opened"), ["https://example.org/sheds"], "one click opens the link");
    // A click just under the table, then keys: nothing changes, and the toast says how.
    const table = await at(".doc-editor table");
    await click(table.left + 40, table.bottom + 4);
    const next = await at(".doc-editor .blk:last-child");
    await click(next.x, next.y);
    for (const ch of "xy") { await send("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: ch }); }
    for (const t of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type: t, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
    await wait(1200);
    assert.equal((await text()).trim(), md.trim(), "reading changed nothing");
    assert.match(await run(`[...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" / ")`), /Viewing\. Choose Edit/);
    assert.equal(await run(`document.querySelectorAll(".toast").length`), 1, "one toast for the keys, not one each");
    // ⌘⌥M on words picked while reading opens a comment box, as the bubble does, and what is typed next goes in it.
    const last = await at(".doc-editor .blk:last-child");
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: last.x + 4, y: last.y, button: "left", clickCount: 2 });
    assert.ok(await until(`getSelection().toString().trim().length > 0`), "a word is picked");
    for (const t of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type: t, key: "µ", code: "KeyM", windowsVirtualKeyCode: 77, modifiers: 5 });
    assert.ok(await until(`document.activeElement?.matches("textarea") && !document.activeElement.closest(".doc-editor")`), "⌘⌥M opens a comment box while reading");
    for (const ch of "Why two?") { await send("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: ch }); }
    assert.equal(await run(`document.activeElement.value`), "Why two?", "the words typed after it are in the box");
    for (const t of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type: t, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 4 });
    for (let i = 0; i < 60 && !(await call(`/api/artifacts/${agents.id}/comments`, null, "GET")).threads?.length; i++) await wait(100);
    assert.equal((await call(`/api/artifacts/${agents.id}/comments`, null, "GET")).threads[0]?.messages[0].text, "Why two?", "the comment is kept");
    assert.equal((await text()).trim(), md.trim(), "commenting changed no words");
    // Edit, on the bottom bar.
    const edit = await at('.doc-dock [data-d="edit"]');
    assert.ok(edit && (await run(`!!document.querySelector('.doc-dock [data-d="edit"]').offsetParent`)), "Edit shows on the bar");
    assert.equal(await run(`!!document.querySelector('.doc-dock [data-d="table"]').offsetParent`), false, "the bar puts nothing in while reading");
    await click(edit.x, edit.y);
    assert.ok(await until(`document.querySelectorAll(".tbl-add").length > 0`), "Editing: the table can grow again");
    assert.equal(await mode(), "Editing mode");
    await b.load(sid, `${s.url}/a/${agents.id}`, { settle: 0 });
    assert.ok(await until(`!!document.querySelector(".doc-editor .blk a")`));
    await wait(300);
    assert.equal(await mode(), "Editing mode", "chosen once, it opens for editing");
    // The person's own doc opens for editing.
    await b.load(sid, `${s.url}/a/${mine.id}`, { settle: 0 });
    assert.ok(await until(`!!document.querySelector(".doc-editor .blk a")`));
    await wait(300);
    assert.equal(await mode(), "Editing mode");
  } finally {
    b.close();
    await s.stop();
    setTimeout(() => fs.rm(dir, { recursive: true, force: true }, () => {}), 800).unref();
  }
});
