// What his agent is making, in tabs (viewer/tabs.js), in a real Chrome: the home page says when an agent starts renders,
// Open puts them in a row of tabs and goes to the newest; a tab is a link, a reload keeps them, closing the one in front
// goes to the next; an empty render the agent is making says so until it is drawn; a phone has no row but "1 more from
// this job"; a render he made himself, opened alone, has no row. Needs Chrome; OPENRENDER_TEST_BROWSER=0 skips it.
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

test("an agent's renders: said on the open page, opened in tabs, kept on reload, closed; being made; a phone", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-tabs-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const agent = { "x-openrender-session": "sstreetparty1", "x-openrender-agent": "Claude%20Code" };
  const make = async (body, headers = agent) => (await fetch(`${s.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })).json();
  try {
    const { sessionId } = await b.page(1440, 900);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expression, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const v = await run(expression); if (v) return v; } return run(expression); };
    const tabs = () => run(`[...document.querySelectorAll(".tabs-row .tab")].map((e) => (e.classList.contains("cur") ? "*" : "") + e.textContent.trim()).join(" | ")`);
    const go = (url) => b.load(sessionId, url, { settle: 300 });
    await go(`${s.url}/`);
    await until(`document.readyState === "complete"`);
    await wait(600);       // its first look at what agents made
    const plan = await make({ type: "doc", title: "Street party plan" });
    const poster = await make({ type: "design", title: "Street party poster", about: "When, where and what to bring, to read from across the road." });
    assert.equal(await until(`document.querySelector(".made-line")?.textContent.replace(/\\s+/g, " ").trim()`), "Claude Code is making “Street party poster” and 1 more Open");
    await run(`document.querySelector(".made-open").click()`);
    await until(`location.pathname === "/a/${poster.id}" && document.querySelectorAll(".tabs-row .tab").length === 2`);
    assert.equal(await tabs(), "Street party plan | *Street party poster");
    // being made: an empty design says so instead of "This design is empty"
    assert.equal(await until(`document.querySelector(".making-note")?.textContent.replace(/\\s+/g, " ").trim()`), "Street party posterWhen, where and what to bring, to read from across the road.Claude Code is making this designIt shows here as it comes.");
    assert.equal(await run(`getComputedStyle(document.querySelector("#empty")).visibility`), "hidden");
    // the bars move down by the row, nothing is under it
    const bars = await run(`[document.querySelector(".topbar").getBoundingClientRect().height, document.querySelector(".tabs-row").getBoundingClientRect().height, document.querySelector(".subbar").getBoundingClientRect().top, document.querySelector("#stage").getBoundingClientRect().top]`);
    assert.deepEqual(bars, [74, 30, 74, 74 + 37]);
    // with the row the bar doesn't name it again; a double click on its tab renames it in the bar
    assert.deepEqual(await run(`[getComputedStyle(document.querySelector("#title-btn")).display, getComputedStyle(document.querySelector("#type-mark")).display]`), ["none", "none"]);
    const cur = await run(`(() => { const r = document.querySelector(".tabs-row .tab.cur .tab-t").getBoundingClientRect(); return [r.left + 10, r.top + r.height / 2]; })()`);
    for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x: cur[0], y: cur[1], button: "left", clickCount }, sessionId);
    assert.equal(await until(`!document.querySelector("#title-input").hidden && getComputedStyle(document.querySelector("#title-input")).display !== "none" && document.querySelector("#title-input").value`), "Street party poster");
    await run(`(() => { const i = document.querySelector("#title-input"); i.setSelectionRange(i.value.length, i.value.length); })()`);
    await b.send("Input.insertText", { text: " A3" }, sessionId);
    await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }, sessionId);
    assert.equal(await until(`document.querySelector(".tabs-row .tab.cur")?.textContent.trim() === "Street party poster A3" && location.pathname`), `/a/${poster.id}`);
    // a tab is a link; a reload keeps the row
    await run(`document.querySelector('.tabs-row .tab[data-id="${plan.id}"]').click()`);
    await until(`location.pathname === "/a/${plan.id}"`);
    await until(`document.querySelectorAll(".tabs-row .tab").length === 2`);
    assert.equal(await tabs(), "*Street party plan | Street party poster A3");
    await b.send("Page.reload", {}, sessionId);
    await wait(500);
    assert.equal(await until(`document.querySelectorAll(".tabs-row .tab").length === 2 && document.querySelector(".tabs-row .tab.cur")?.textContent.trim()`), "Street party plan");
    // the one in front closed: the next comes; one left, no row
    await run(`document.querySelector('.tabs-row .tab.cur .tab-x').click()`);
    await until(`location.pathname === "/a/${poster.id}"`);
    await wait(500);
    assert.equal(await run(`!!document.querySelector(".tabs-row") || document.body.classList.contains("has-tabs")`), false);
    // a render he made himself, in a fresh browser tab: no row, no line about it, no "being made"
    const own = await make({ type: "doc", title: "My notes" }, {});
    const p2 = await b.page(1440, 900);
    const run2 = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, p2.sessionId)).result?.value;
    await b.load(p2.sessionId, `${s.url}/a/${own.id}`, { settle: 800 });
    assert.deepEqual(await run2(`[!!document.querySelector(".tabs-row"), !!document.querySelector(".making-note"), document.querySelectorAll(".made-line").length]`), [false, false, 0]);
    // a phone, a fresh browser tab on the plan: no row, a small "+1" right of the title (the whole read out), never a line
    // of its own, with the poster in its list
    const p3 = await b.page(390, 844);
    await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, p3.sessionId);
    const run3 = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, p3.sessionId)).result?.value;
    await b.load(p3.sessionId, `${s.url}/a/${plan.id}`, { settle: 300 });
    let more = null;
    for (const end = Date.now() + 8000; !more && Date.now() < end; await wait(100)) more = await run3(`document.querySelector(".topbar .tabs-job")?.textContent`);
    assert.equal(more, "+1");
    assert.equal(await run3(`document.querySelector(".topbar .tabs-job").getAttribute("aria-label")`), "1 more from this job");
    // two lines at most: the count sits beside the title, inside the bar, not under it
    const box = JSON.parse(await run3(`JSON.stringify((() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), t = r("#title-btn"), c = r(".topbar .tabs-job"), w = r(".title-wrap"), bar = r(".topbar"); return { t: t.top, tb: t.bottom, c: c.top, cb: c.bottom, cl: c.left, tr: w.right, bar: bar.bottom }; })())`));
    assert.ok(box.cl >= box.tr - 1 && box.cb <= box.bar && box.c < box.tb + 8, `the count beside the title, in the bar: ${JSON.stringify(box)}`);
    assert.equal(await run3(`!!document.querySelector(".tabs-row")`), false);
    await run3(`document.querySelector(".tabs-job").click()`);
    await wait(300);
    assert.match(await run3(`[...document.querySelectorAll("[role=menu]")].map((m) => m.textContent).join(" ")`), /Street party poster/);
  } finally {
    b.close();
    await wait(800);
    fs.rmSync(dir, { recursive: true, force: true });
    await s.stop();
  }
});
