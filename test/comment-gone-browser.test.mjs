// A comment on an artboard or a note that isn't there any more (deleted, or an earlier version restored without it):
// its pin stays where it was, faded, and its card says so (viewer/comments.js lostFrom). In a real Chrome. Needs
// Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("a pin on a note or an artboard that's gone is faded where it was, and its card says so", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-gone-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Bakery signs" });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [
      { op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 390, h: 600, title: "Home" }, html: "<!doctype html><html><body><h1>Home</h1></body></html>" },
      { op: "board.add", file: "order.dc.html", entry: { x: 500, y: 0, w: 390, h: 600, title: "Order" }, html: "<!doctype html><html><body><h1>Order</h1></body></html>" },
      { op: "note.add", id: "pay", note: { x: 0, y: 700, w: 240, text: "Pay at the counter" } },
    ] });
    const on = await call(`/api/artifacts/${d.id}/comments`, { text: "Bigger", anchor: { board: "home.dc.html", x: 20, y: 20, cx: 20, cy: 20 } });
    const onNote = await call(`/api/artifacts/${d.id}/comments`, { text: "Card too?", anchor: { note: "pay", x: 10, y: 10, cx: 10, cy: 710 } });
    const onBoard = await call(`/api/artifacts/${d.id}/comments`, { text: "Order first", anchor: { board: "order.dc.html", x: 30, y: 30, cx: 530, cy: 30 } });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "note.remove", id: "pay" }, { op: "board.remove", file: "order.dc.html" }] });
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 80; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
    await b.load(S, `${s.url}/a/${d.id}`, { settle: 1200 });
    await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);
    await until(`document.querySelectorAll(".pin").length === 3`, "three pins");
    const gone = (id) => run(`document.querySelector('.pin[data-thread="${id}"]').classList.contains("gone")`);
    assert.deepEqual([await gone(on.id), await gone(onNote.id), await gone(onBoard.id)], [false, true, true]);
    await run(`document.querySelector('.pin[data-thread="${onNote.id}"]').click()`);
    await until(`/The note this comment was on is no longer there/.test(document.querySelector(".c-thread")?.textContent || "")`, "its card says the note is gone");

    // An area over two screens that merge into one: its pin goes along with what is left, then says what it was on.
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [
      { op: "board.add", file: "n5.dc.html", entry: { x: 0, y: 1000, w: 300, h: 500, title: "n.5" }, html: "<!doctype html><html><body><h1>Booked</h1></body></html>" },
      { op: "board.add", file: "n6.dc.html", entry: { x: 400, y: 1000, w: 300, h: 500, title: "n.6" }, html: "<!doctype html><html><body><h1>Fixed</h1></body></html>" },
    ] });
    const area = await call(`/api/artifacts/${d.id}/comments`, { text: "One screen", anchor: { x: 100, y: 1100, w: 500, h: 200 }, page: "p1" });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.remove", file: "n5.dc.html" }, { op: "board.update", file: "n6.dc.html", set: { x: 1200 } }] });
    await b.load(S, `${s.url}/a/${d.id}`, { settle: 1200 });
    await until(`!!document.querySelector('.pin[data-thread="${area.id}"]')`, "the area's pin");
    const rel = await run(`(() => { const p = document.querySelector('.pin[data-thread="${area.id}"]').getBoundingClientRect(), b = [...document.querySelectorAll("#world .board")].find((e) => /n6/.test(e.dataset.file || e.dataset.board || "")) || null; return b ? Math.round((p.left - b.getBoundingClientRect().left) / (b.getBoundingClientRect().width / 300)) : null; })()`);
    assert.ok(rel != null && Math.abs(rel - -300) < 40, `the pin sits where the area's corner was from n.6 (-300 from it): ${rel}`);
    assert.equal(await gone(area.id), false);
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.remove", file: "n6.dc.html" }] });
    await b.load(S, `${s.url}/a/${d.id}`, { settle: 1200 });
    await until(`document.querySelector('.pin[data-thread="${area.id}"]')?.classList.contains("gone")`, "faded once neither is there");
    await run(`document.querySelector('.pin[data-thread="${area.id}"]').click()`);
    await until(`/This comment was on n\\.5 and n\\.6, no longer there/.test(document.querySelector(".c-thread")?.textContent || "")`, "its card says what it was on");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
