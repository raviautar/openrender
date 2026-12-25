// Finding a board among many, in the real page (made-up boards): at fit each board still shows the start of its name; the
// minimap shows on a page of many boards and a press in it moves the view there; with nothing selected the arrows move
// the view; the pages menu lists the open page's boards and a click centres one; find puts a board of that name before
// the words on others; and the page tells the server which boards are in view, the one in the middle first.
// Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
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
const NAMES = ["Welcome", "Sign in", "Results", "Nearby", "Tool", "Book", "Pickup", "Confirm", "Done", "Loans", "Return", "Help", "Profile", "Settings", "Desk"];

test("forty boards: names at fit, the minimap, arrows, the boards in the pages menu, names first in find, what is in view", { skip, timeout: 240000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-forty-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const { sessionId: S } = await b.page(1440, 900);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const press = async (key, code, vk, modifiers = 0) => { for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers }, S); };
    const click = async (x, y) => { await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" }, S); for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 }, S); };
    const until = async (what, want, label) => { let got; for (let i = 0; i < 80; i++) { got = await what(); if (want(got)) return got; await wait(150); } assert.fail(`${label}: ${JSON.stringify(got)?.slice(0, 300)}`); };
    const d = await call("/api/artifacts", { type: "design", title: "Forty" });
    // three rows of five phones, and a second page with one board whose words say "Desk"
    const ops = NAMES.map((n, i) => ({ op: "board.add", file: `b${i}.dc.html`, entry: { x: (i % 5) * 470, y: Math.floor(i / 5) * 1200, w: 390, h: 844, title: `1.${i + 1} ${n}` }, html: `<p>${n}</p>` }));
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [...ops, { op: "page.add", page: { id: "pg2", name: "Two" } }, { op: "board.add", file: "help.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "2.1 Help", page: "pg2" }, html: "<p>Ask at the library desk</p>" }] });
    const p1 = (await call(`/api/artifacts/${d.id}/canvas`)).canvas.pages[0].id;
    await b.load(S, `${s.url}${d.url}`, { settle: 1200 });
    const [SW, SH] = await run(`[document.getElementById("stage").clientWidth, document.getElementById("stage").clientHeight]`);
    const middle = (v) => [(SW / 2 - v.tx) / v.z, (SH / 2 - v.ty) / v.z];
    await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);

    // at fit, every board still names itself, cut short
    await run(`window.openRender.fit()`);
    await wait(800);
    const names = await run(`[...document.querySelectorAll(".board-label")].filter((l) => l.style.display !== "none").length`);
    assert.equal(names, 15, "a name on every board at fit");
    assert.ok(await run(`window.openRender.view.z`) < 0.25);

    // the minimap: there on a page of fifteen boards; a press on its bottom right corner takes the view to the last row
    const mini = await until(() => run(`(() => { const m = document.getElementById("minimap"); if (!m || m.hidden) return null; const r = m.querySelector("canvas").getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`), Boolean, "the minimap shows");
    await run(`window.openRender.centerOn(195, 422, 1)`);
    await wait(300);
    await click(mini[0] + mini[2] - 30, mini[1] + mini[3] - 16);
    const after = await run(`window.openRender.view`);
    const [midX, midY] = middle(after);
    assert.ok(midX > 1300 && midY > 2000, `the view went to the last row: ${Math.round(midX)}, ${Math.round(midY)}`);
    // off in the zoom menu, and it stays off
    await run(`document.getElementById("zoom-button").click()`);
    await run(`document.querySelector('#zoom-menu [data-zoom="map"]').click()`);
    assert.equal(await run(`document.getElementById("minimap").hidden`), true);
    assert.equal(await run(`localStorage.getItem("oa-minimap")`), "0");

    // nothing selected: an arrow moves the view a tenth of the window
    await run(`window.openRender.centerOn(195, 422, 1)`);
    await click(955, 450);    // the gap between the first two boards: nothing selected
    const v0 = await run(`window.openRender.view`);
    await press("ArrowRight", "ArrowRight", 39);
    await press("ArrowDown", "ArrowDown", 40);
    const v1 = await run(`window.openRender.view`);
    assert.ok(Math.abs(v0.tx - v1.tx - SW / 10) < 2 && Math.abs(v0.ty - v1.ty - SH / 10) < 2, `moved by a tenth: ${v0.tx - v1.tx}, ${v0.ty - v1.ty}`);

    // the page told the server what is in view, the board in the middle first
    await run(`window.openRender.centerOn(470 * 2 + 195, 1200 + 422, 1)`);
    const seen = await until(() => call(`/api/artifacts/${d.id}/viewing`), (v) => v.boards?.[0]?.file === "b7.dc.html", "the middle board told");
    assert.equal(seen.page, p1);

    // the pages menu lists the open page's boards; a click centres one
    await run(`document.getElementById("page-button").click()`);
    const rows = await until(() => run(`[...document.querySelectorAll("#page-list li.board-row")].map((r) => r.textContent.trim())`), (r) => r.length === 15, "the boards in the pages menu");
    assert.equal(rows[14], "1.15 Desk");
    await run(`[...document.querySelectorAll("#page-list li.board-row")][14].click()`);
    const v2 = await run(`window.openRender.view`);
    const [cx, cy] = middle(v2);
    assert.ok(Math.abs(cx - (4 * 470 + 195)) < 60 && Math.abs(cy - (2400 + 422)) < 200, `centred on Desk: ${Math.round(cx)}, ${Math.round(cy)}`);

    // find: the board named Desk first, then words, its own and those on page two
    await run(`window.openRender.centerOn(195, 422, 1)`);
    await press("f", "KeyF", 70, 4);
    await until(() => run(`!!document.querySelector("#find-bar input")`), Boolean, "the find bar");
    await run(`(() => { const i = document.querySelector("#find-bar input"); i.value = "desk"; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await until(() => run(`document.querySelector("#find-bar .count")?.textContent || ""`), (t) => /1 of 3/.test(t), "three found (its name, its words, the words on page two), its name first");
    assert.match(await run(`document.querySelector("#find-bar .count").title`), /1\.15 Desk/);
  } finally {
    b.close();
    await s.stop();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
