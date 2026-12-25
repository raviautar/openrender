// A design on a phone, in a real Chrome with touch at 390 x 844: a comment tapped on a button outlines and names the
// button while it is written and after, and keeps it (viewer/comments.js). An artboard moves by holding its name, then
// dragging (viewer/edit.js labelDown); a hold that doesn't move opens the menu; a swipe still pans.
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

// Written by hand, as a script or an import can: no board shim (./support.js), which the server adds in the frame.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><main style="padding:40px"><button style="width:120px;height:40px;border:0;background:#333;color:#fff">Go</button></main></body></html>`;

async function phone(t, fn) {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-phone-canvas-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const { sessionId: S } = await b.page(390, 844, 2);
    await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, S);
    await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, S);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what, n = 80) => { for (let i = 0; i < n; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
    const touch = (type, pts) => b.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y]) => ({ x, y })) }, S);
    const tap = async ([x, y]) => { await touch("touchStart", [[x, y]]); await wait(40); await touch("touchEnd", []); };
    // A finger down at a, held ms, then moved to b in steps, and lifted.
    const drag = async (a, to, { hold = 0, steps = 8 } = {}) => {
      await touch("touchStart", [a]);
      await wait(hold || 20);
      for (let i = 1; i <= steps; i++) { await touch("touchMove", [[a[0] + ((to[0] - a[0]) * i) / steps, a[1] + ((to[1] - a[1]) * i) / steps]]); await wait(16); }
      await touch("touchEnd", []);
    };
    const rect = (sel) => run(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r && r.width ? { l: r.left, t: r.top, w: r.width, h: r.height } : null; })()`);
    const design = await call("/api/artifacts", { type: "design", title: "Phone canvas" });
    await call(`/api/artifacts/${design.id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 300, h: 400, title: "Home" }, html: PAGE }] });
    await b.load(S, `${s.url}${design.url}`, { settle: 1200 });
    await run(`localStorage.setItem("oa-asked-agent:${design.id}", "1"); localStorage.setItem("oa-name-moves", "1")`);
    await fn({ s, b, S, run, until, touch, tap, drag, rect, wait, call, design });
  } finally { b.close(); await s.stop(); await new Promise((r) => setTimeout(r, 300)); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
}

test("a phone: a comment tapped on a button outlines and names the button, and keeps it", { skip, timeout: 180000 }, async () => {
  await phone(test, async ({ s, run, until, tap, rect, wait, call, design, S, b }) => {
    await run(`window.openRender.centerOn(150, 200, 1)`);
    await wait(500);
    await until(`!!document.querySelector('.board[data-file="home.dc.html"] iframe')`, "the board is live");
    await wait(500);
    const board = await rect('.board[data-file="home.dc.html"]');
    await tap(await run(`(() => { const r = document.querySelector(".c-thumb").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
    await wait(300);
    await tap([board.l + 100, board.t + 60]);
    await until(`!!document.querySelector(".c-composer textarea")`, "a new comment's box opens");
    await until(`document.querySelector(".c-composer .c-where")?.textContent === 'Home · Button "Go"'`, `its box says what it is on (${await run(`document.querySelector(".c-composer .c-where")?.textContent`)})`);
    await until(`document.querySelector(".c-area.on-el .c-el-name")?.textContent === 'Home · Button "Go"'`, "the button is outlined and named while it is written");
    const on = await rect(".c-area.on-el");
    assert.ok(Math.abs(on.w - 120) < 2 && Math.abs(on.h - 40) < 2, `the outline is the button's (${JSON.stringify(on)})`);
    await run(`document.querySelector(".c-composer textarea").focus()`);
    await b.send("Input.insertText", { text: "Bigger" }, S);
    await tap(await run(`(() => { const r = document.querySelector(".c-composer .c-send").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
    await until(`!document.querySelector(".c-composer")`, "it posts");
    const t = (await call(`/api/artifacts/${design.id}/comments`)).threads[0];
    assert.ok(!(await (await fetch(`${s.url}/a/${design.id}/files/project/home.dc.html`)).text()).includes("support.js"), "the file itself is as it was");
    assert.equal(t.anchor.element, 'Button "Go"', `the comment keeps the element (${JSON.stringify(t.anchor)})`);
    const acts = `[...document.querySelectorAll(".c-thread .c-resolve, .c-thread .c-more:not(.small), .c-thread .c-close")].map((x) => x.getBoundingClientRect()).map((r) => [Math.round(r.width), Math.round(r.height), r.right <= innerWidth].join(" "))`;
    if (!(await run(acts)).length) await tap(await run(`(() => { const r = document.querySelector(".pin:not(.draft)").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
    await until(`${acts}.length === 3`, "its card, with Resolve, More and Close");
    assert.deepEqual(await run(acts), ["40 40 true", "40 40 true", "40 40 true"], "as big as a thumb");
  });
});

test("a phone: an artboard moves by holding its name, then dragging; a swipe pans; a still hold opens the menu", { skip, timeout: 180000 }, async () => {
  await phone(test, async ({ run, until, touch, drag, rect, wait, call, design, b, S }) => {
    // iOS: Safari sends no contextmenu on a long press; the page makes one (touch-press.js longPress).
    await b.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", platform: "iPhone" }, S);
    await b.load(S, `${(await run("location.href"))}`, { settle: 1200 });
    await run(`window.openRender.centerOn(150, 200, 0.5)`);
    await wait(500);
    const boardAt = async () => (await call(`/api/artifacts/${design.id}/canvas`)).canvas.boards["home.dc.html"];
    const name = async () => { const r = await rect('.board-label[data-file="home.dc.html"] .name') || await rect('.board-label .name'); return [r.l + 10, r.t + r.h / 2]; };
    const boardBox = () => rect('.board[data-file="home.dc.html"]');

    // A quick drag on the name pans: the board stays where it is in the design.
    const before = await boardBox();
    let n = await name();
    await drag(n, [n[0] + 80, n[1] + 60]);
    await wait(300);
    const after = await boardBox();
    assert.ok(Math.abs(after.l - before.l - 80) < 12 && Math.abs(after.t - before.t - 60) < 12, `a swipe from the name pans the view (${JSON.stringify([before, after])})`);
    assert.deepEqual([(await boardAt()).x, (await boardAt()).y], [0, 0], "and moves nothing");
    assert.equal(await run(`!!document.querySelector(".menu")`), false, "no menu");

    // Held a moment, it lifts; then a drag moves it (half the screen pixels at zoom 0.5 is twice that in the design).
    n = await name();
    await touch("touchStart", [n]);
    await wait(420);
    assert.equal(await run(`document.querySelector('.board[data-file="home.dc.html"]').classList.contains("lifting")`), true, "held, the board lifts");
    // A first small step (more than the drag needs, less than the phone's long press allows), past half a second.
    await touch("touchMove", [[n[0] + 9, n[1]]]);
    await wait(400);
    assert.equal(await run(`!!document.querySelector(".menu")`), false, "dragging, the phone's long-press menu doesn't open");
    for (let i = 1; i <= 8; i++) { await touch("touchMove", [[n[0] + i * 10, n[1] + i * 5]]); await wait(16); }
    await wait(700);
    assert.equal(await run(`!!document.querySelector(".menu")`), false, "dragging, no menu opens");
    await touch("touchEnd", []);
    let at = null;
    for (let i = 0; i < 40; i++) { at = await boardAt(); if (at.x !== 0) break; await wait(100); }
    assert.ok(Math.abs(at.x - 160) <= 4 && Math.abs(at.y - 80) <= 4, `the board moved by the drag (${at.x}, ${at.y})`);
    assert.equal(await run(`!!document.querySelector(".board.lifting")`), false, "and is put down");

    // Held still: the menu opens, nothing moves.
    n = await name();
    await touch("touchStart", [n]);
    await until(`!!document.querySelector(".menu")`, "a hold without a drag opens the menu", 30);
    await touch("touchEnd", []);
    await wait(300);
    assert.equal(await run(`!!document.querySelector(".menu")`), true, "the menu stays after the finger lifts");
    assert.equal(await run(`!!document.querySelector(".board.lifting")`), false, "nothing stays lifted");
    const still = await boardAt();
    assert.deepEqual([still.x, still.y], [at.x, at.y], "and it didn't move");
  });
});

test("a phone: a whiteboard's section moves by holding its title, then dragging; a quick drag pans", { skip, timeout: 180000 }, async () => {
  await phone(test, async ({ s, b, S, run, touch, tap, drag, rect, wait, call }) => {
    const wb = await call("/api/artifacts", { type: "whiteboard", title: "Phone sections" });
    await call(`/api/artifacts/${wb.id}/board/ops`, { ops: [
      { op: "item.add", id: "s", item: { kind: "section", x: 0, y: 0, w: 300, h: 300, title: "Now" } },
      { op: "item.add", id: "n", item: { kind: "sticky", x: 60, y: 80, w: 160, h: 160, text: "Hot showers", fill: "yellow", parent: "s" } },
    ] });
    const at = async (id) => { const it = (await call(`/api/artifacts/${wb.id}/board`)).board.items[id]; return [it.x, it.y]; };
    await b.load(S, `${s.url}${wb.url}`, { settle: 1200 });
    await run(`window.openRender.centerOn(150, 150, 1)`);
    await wait(400);
    const title = async () => { const t = await rect(".wb-section .wb-sec-title"); return [t.l + 20, t.t + t.h / 2]; };
    let t = await title();
    await drag(t, [t[0] + 60, t[1] + 40]);
    await wait(400);
    assert.deepEqual(await at("s"), [0, 0], "a quick drag on the title pans, it moves nothing");
    t = await title();
    await touch("touchStart", [t]);
    await wait(420);
    assert.equal(await run(`document.querySelector(".wb-section").classList.contains("lifting")`), true, "held, the section lifts");
    for (let i = 1; i <= 8; i++) { await touch("touchMove", [[t[0] + i * 10, t[1] + i * 5]]); await wait(16); }
    await touch("touchEnd", []);
    let s1 = null, n1 = null;
    for (let i = 0; i < 40; i++) { s1 = await at("s"); if (s1[0] !== 0) break; await wait(100); }
    n1 = await at("n");
    assert.ok(Math.abs(s1[0] - 80) <= 4 && Math.abs(s1[1] - 40) <= 4, `the section moved by the drag (${s1})`);
    assert.ok(Math.abs(n1[0] - 140) <= 4 && Math.abs(n1[1] - 120) <= 4, `with the sticky in it (${n1})`);
    assert.equal(await run(`!!document.querySelector(".lifting")`), false, "and is put down");
    // A finger's move says so, with Undo near the thumb.
    assert.match(await run(`[...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | ")`), /Moved the section\s*Undo/, "the move says so, with Undo");
    await tap(await run(`(() => { const r = document.querySelector(".toast .toast-action").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
    let back = null;
    for (let i = 0; i < 40; i++) { back = await at("s"); if (back[0] === 0) break; await wait(100); }
    assert.deepEqual(back, [0, 0], "Undo puts it back");

    // Moved again, then the sticky's words typed: the move's Undo takes back only the move, never the words since
    await run(`[...document.querySelectorAll(".toast")].forEach((t) => t.remove()), 1`);
    t = await title();
    await touch("touchStart", [t]);
    await wait(420);
    for (let i = 1; i <= 8; i++) { await touch("touchMove", [[t[0] + i * 10, t[1] + i * 5]]); await wait(16); }
    await touch("touchEnd", []);
    for (let i = 0; i < 40 && (await at("s"))[0] === 0; i++) await wait(100);
    const n = await run(`(() => { const r = document.querySelector('.wb-sticky').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    await tap(n); await wait(80); await tap(n); await wait(500);
    await b.send("Input.insertText", { text: " and tea" }, S);
    await run(`document.activeElement?.blur(), 1`);
    const words = async () => (await call(`/api/artifacts/${wb.id}/board`)).board.items.n.text;
    for (let i = 0; i < 40 && (await words()) !== "Hot showers and tea"; i++) await wait(100);
    assert.equal(await words(), "Hot showers and tea", "the words are typed");
    await tap(await run(`(() => { const r = [...document.querySelectorAll(".toast")].find((t) => /Moved/.test(t.textContent)).querySelector(".toast-action").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
    await wait(800);
    assert.equal(await words(), "Hot showers and tea", "the move's Undo leaves the words typed since");
    assert.match(await run(`[...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | ")`), /Couldn't undo that/, "and says so");
  });
});

// A phone keyboard: Chrome here has none, so the visual viewport is made shorter by one (300 px of keys and iPhone
// Safari's 60 px bar over the page) once the box has opened, as a phone does.
const KEYS = `(() => { const real = window.visualViewport; if (!real) return; const t = new EventTarget(); let h = null;
  const vv = new Proxy(t, { get(o, k) { if (k === "height") return h ?? real.height; if (k === "width") return real.width; if (k === "offsetTop" || k === "offsetLeft") return 0; if (k === "scale") return 1; const v = o[k]; return typeof v === "function" ? v.bind(o) : v; } });
  Object.defineProperty(window, "visualViewport", { get: () => vv, configurable: true });
  window.__keys = (px) => { h = px == null ? null : innerHeight - px; t.dispatchEvent(new Event("resize")); }; })();`;

test("a phone with the keyboard up: an artboard's name and a section's title, low on the screen, are typed above it", { skip, timeout: 180000 }, async () => {
  await phone(test, async ({ s, b, S, run, touch, tap, rect, wait, call, design }) => {
    await b.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", platform: "iPhone" }, S);
    await b.send("Page.addScriptToEvaluateOnNewDocument", { source: KEYS }, S);
    const typedAbove = async (what) => {
      await wait(150);
      await run(`window.__keys(300)`);
      await wait(900);
      const r = await run(`(() => { const f = document.activeElement, r = f.getBoundingClientRect(); return { el: f.className, top: r.top, bottom: r.bottom }; })()`);
      assert.ok(r.top >= 0 && r.bottom <= 844 - 360, `${what}: in sight above the keys (${JSON.stringify(r)})`);
      await run(`document.activeElement.blur(); window.__keys(null)`);
      await wait(300);
    };
    // The artboard's name near the bottom, renamed from its menu (a hold on the name).
    await b.load(S, `${s.url}${design.url}`, { settle: 1200 });
    await run(`window.openRender.centerOn(150, -300, 1)`);
    await wait(600);
    const n = await rect(".board-label .name");
    assert.ok(n.t > 600, `the name is low on the screen (${n.t})`);
    await touch("touchStart", [[n.l + 10, n.t + n.h / 2]]);
    await wait(1100);
    await touch("touchEnd", []);
    await wait(300);
    await run(`[...document.querySelectorAll(".menu [role=menuitem]")].find((x) => /^Rename/.test(x.textContent.trim())).click()`);
    await wait(300);
    assert.equal(await run(`document.activeElement.className`), "label-input", "Rename opens its name for typing");
    await typedAbove("the artboard's name");

    // A whiteboard's section title near the bottom: a tap selects it, the next opens it for typing.
    const wb = await call("/api/artifacts", { type: "whiteboard", title: "Phone keys" });
    await call(`/api/artifacts/${wb.id}/board/ops`, { ops: [{ op: "item.add", id: "s", item: { kind: "section", x: 0, y: 0, w: 300, h: 300, title: "Now" } }] });
    await b.load(S, `${s.url}${wb.url}`, { settle: 1200 });
    await run(`window.openRender.centerOn(150, -250, 1)`);
    await wait(600);
    const t = await rect(".wb-section .wb-sec-title");
    assert.ok(t.t > 600, `the title is low on the screen (${t.t})`);
    await tap([t.l + 20, t.t + t.h / 2]);
    await wait(400);
    await tap([t.l + 20, t.t + t.h / 2]);
    await wait(500);
    assert.match(await run(`document.activeElement.className`), /wb-sec-title/, "a second tap opens the title for typing");
    await typedAbove("the section's title");
  });
});

test("a phone: a note at the bottom never lies over a menu's rows, and an empty design's first artboards fit the screen", { skip, timeout: 180000 }, async () => {
  await phone(test, async ({ s, run, until, tap, wait, call, S, b }) => {
    const empty = await call("/api/artifacts", { type: "design", title: "Seed list" });
    await b.load(S, `${s.url}${empty.url}`, { settle: 1200 });
    await until(`document.querySelectorAll(".first-boards button").length > 0`, "the first artboards are offered");
    const out = await run(`[...document.querySelectorAll(".stage-empty .card, .first-boards button")].map((e) => e.getBoundingClientRect()).filter((r) => r.left < 0 || r.right > innerWidth).length`);
    assert.equal(out, 0, "nothing of the card is past the screen's edge");
    const row = (name) => `[...document.querySelectorAll(".menu [role=menuitem]")].find((e) => e.offsetParent && e.innerText.trim() === "${name}")`;
    const at = (e) => run(`(() => { const e = ${e}; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await tap(await at(`document.querySelector("#more-btn")`));
    await until(`!!${row("Rename")}`, "the menu opens");
    await tap(await at(row("Rename")));
    await until(`!document.querySelector("#title-input").hidden`, "the name can be typed");
    await run(`document.querySelector("#title-input").select()`);
    await b.send("Input.insertText", { text: "Seeds" }, S);
    for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }, S);
    await until(`/Renamed/.test(document.querySelector(".toasts")?.innerText || "")`, "the note with Undo");
    await tap(await at(`document.querySelector("#more-btn")`));
    await until(`!!${row("Delete")}`, "the menu opens again");
    const last = await at(row("Delete"));
    assert.ok(await run(`!!document.querySelector(".toast")`), "the note is still there");
    await tap(last);
    await until(`!!document.querySelector("dialog[open]")`, "it asks before it deletes");
    await wait(300);
    assert.equal((await call(`/api/artifacts/${empty.id}`)).title, "Seeds");
  });
});
