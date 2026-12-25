// Many comments on a big design, zoomed out: the pins that would lie on each other are one mark with their number, in the
// real page; a press on it zooms in on them until they part, a drag begun on it is the canvas's, and from half size up
// every pin is itself. The open comment is never in one. And Hide comments puts them all away.
// Needs Chrome for the page (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("zoomed out, pins on each other are one mark with their number; and all of them can be hidden", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-bunch-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("/api/artifacts", { type: "design", title: "Ferry" }), at = `/api/artifacts/${d.id}`;
    await call(`${at}/canvas/ops`, { ops: [0, 1, 2, 3].map((i) => ({ op: "board.add", file: `b${i}.dc.html`, entry: { x: i * 2000, y: 0, w: 390, h: 844, title: `b${i}` }, html: "<!doctype html><html><body><p>Boats</p></body></html>" })) });
    const page = (await call(`${at}/canvas`)).canvas.pages[0].id, ids = [];
    for (const [board, x, y] of [["b0", 60, 100], ["b0", 200, 160], ["b0", 120, 300], ["b2", 100, 100]]) ids.push((await call(`${at}/comments`, { text: "Too tight", anchor: { board: `${board}.dc.html`, x, y }, page })).id);
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const mouse = (type, x, y) => b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }, S);
    const shown = () => run(`[...document.querySelectorAll("#pins .pin")].filter((e) => e.getClientRects().length).map((e) => e.dataset.thread || e.textContent).sort()`);
    const until = async (what, want, label) => { let got; for (let i = 0; i < 60; i++) { got = await what(); if (want(got)) return got; await wait(100); } assert.fail(`${label}: ${JSON.stringify(got)}`); };
    const same = (list) => (got) => JSON.stringify(got) === JSON.stringify([...list].sort());
    await b.load(S, `${s.url}${d.url}`, { settle: 1000 });
    await until(shown, (l) => l.length > 0, "the pins");
    await run("window.openRender.centerOn(3000, 400, 0.1)");
    await until(shown, same(["3", ids[3]]), "three on one artboard are one mark, the far one is itself");
    const middle = () => run(`(() => { const r = document.querySelector(".pin.bunch").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);

    // a drag begun on it is no press on it
    const [x, y] = await middle(), v0 = await run("window.openRender.view.z");
    await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" }, S);
    await mouse("mousePressed", x, y);
    for (let i = 1; i <= 6; i++) { await mouse("mouseMoved", x + i * 10, y + i * 10); await wait(16); }
    await mouse("mouseReleased", x + 60, y + 60);
    await wait(300);
    assert.equal(await run("window.openRender.view.z"), v0, "a drag from it zooms nothing");
    assert.deepEqual((await call(`${at}/comments`)).threads.filter((t) => t.anchor.board === "b0.dc.html").length, 3, "and moves no comment");

    // a press on it: near enough that each is itself
    const [px, py] = await middle();
    await mouse("mousePressed", px, py); await mouse("mouseReleased", px, py);
    await until(shown, (l) => ids.slice(0, 3).every((id) => l.includes(id)), "a press on it parts them");
    const inSight = await run(`${JSON.stringify(ids.slice(0, 3))}.every((id) => { const r = document.querySelector('.pin[data-thread="' + id + '"]').getBoundingClientRect(); return r.left > 0 && r.top > 60 && r.right < innerWidth && r.bottom < innerHeight; })`);
    assert.ok(inSight, "all of them in sight");

    // an open one stays itself while the view goes out
    await run(`document.querySelector('.pin[data-thread="${ids[1]}"]').click()`);
    await wait(200);
    await run("window.openRender.centerOn(3000, 400, 0.1)");
    await until(shown, same(["2", ids[1], ids[3]]), "the open comment's pin stays");
    // and its card lies over the others, also over those that come while it is open
    for (const [x, y] of [[100, 800], [120, 830]]) await call(`${at}/comments`, { text: "Which boat", anchor: { board: "b1.dc.html", x, y }, page });
    await until(shown, same(["2", "2", ids[1], ids[3]]), "two new ones, one mark");
    const over = await run(`(() => { const c = document.querySelector(".c-card").getBoundingClientRect(); return [...document.querySelectorAll(".pin.bunch")].map((e) => e.getBoundingClientRect()).filter((r) => r.left > c.left && r.right < c.right && r.top > c.top && r.bottom < c.bottom).map((r) => !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).closest(".c-card")); })()`);
    assert.deepEqual(over, [true], "the card over the mark that lies behind it");

    // Hide or show comments: every pin but the open one's; the comment tool shows them again, so a new one stays in sight
    const key = async (k, code, vk, modifiers) => { for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers }, S); };
    await key("Escape", "Escape", 27, 0);
    await run("window.openRender.centerOn(200, 200, 1)");
    await until(shown, (l) => ids.slice(0, 3).every((id) => l.includes(id)), "the pins again");
    const all = await shown(), mac = await run("/Mac/.test(navigator.platform)") ? 4 : 2;
    await key("M", "KeyM", 77, 1 | 8 | mac);
    await until(shown, same([]), "hidden by the key");
    await key("c", "KeyC", 67, 0);
    await until(shown, same(all), "there with the comment tool");
    await key("Escape", "Escape", 27, 0);
    await wait(300);
    assert.ok(same(all)(await shown()), "and still there without it");
    await run(`document.querySelector("#comments-more").click()`);
    await until(() => run(`!!document.querySelector(".menu [role^=menuitem]")`), Boolean, "the menu beside Comment");
    const hide = `[...document.querySelectorAll(".menu [role^=menuitem]")].find((e) => /^Hide comments/.test(e.textContent.trim())).click()`;
    await run(hide);
    await until(shown, same([]), "hidden from the menu beside Comment");
    await run(`document.querySelector("#comments-more").click()`);
    await until(() => run(`!!document.querySelector(".menu [role^=menuitem]")`), Boolean, "the menu again");
    await run(hide);
    await until(shown, same(all), "and shown again from it");
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
