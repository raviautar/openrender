// Without a connection a comment and a reply are kept: the pin and the card say they wait for the connection, and they go
// by themselves once it is back, also when the page was closed and opened again; on the server once, never twice.
// In a real Chrome. Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("a comment and a reply made without a connection wait, then go once by themselves", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-offline-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  const board = { op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 800, h: 500, title: "Home" }, html: "<!doctype html><html><body><h1>Spokes</h1></body></html>" };
  try {
    const d = await post("/api/artifacts", { type: "design", title: "Bike shop poster" });
    await post(`/api/artifacts/${d.id}/canvas/ops`, { ops: [board] });
    const onServer = async () => (await (await fetch(`${s.url}/api/artifacts/${d.id}/comments`)).json()).threads;
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 100; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
    const type = async (words) => {
      for (const ch of words) await b.send("Input.dispatchKeyEvent", { type: "char", text: ch }, sessionId);
      for (const t of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type: t, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }, sessionId);
    };
    const net = (offline) => b.send("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, sessionId);
    await b.send("Network.enable", {}, sessionId);
    await b.load(sessionId, `${s.url}/a/${d.id}`, { settle: 1200 });
    // Asked already: the card about the agent doesn't open here.
    await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);

    await net(true);
    await run(`[...document.querySelectorAll("button")].find((e) => /^\\s*Comment\\s*$/.test(e.getAttribute("aria-label") || "") && e.offsetParent).click()`);
    await wait(300);
    for (const t of ["mouseMoved", "mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type: t, x: 640, y: 420, button: "left", clickCount: 1 }, sessionId);
    await until(`!!document.querySelector(".c-composer textarea")`, "the comment box opens");
    await type("Bigger logo, please.");
    await until(`!!document.querySelector(".pin.waiting")`, "the pin shows, waiting");
    assert.equal(await run(`!!document.querySelector(".c-composer")`), false, "the box is gone: the words are on the pin");
    assert.match(await run(`[...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" ")`), /No connection\. Your comment waits here and goes by itself/);
    await run(`document.querySelector(".pin.waiting").click()`);
    await until(`!!document.querySelector(".c-thread .c-wait")`, "its card says it waits");
    assert.match(await run(`document.querySelector(".c-thread .time").textContent`), /Waiting for the connection/);
    await run(`document.querySelector(".c-thread textarea").focus()`);
    await type("And a darker red.");
    await until(`document.querySelectorAll(".c-thread .c-msg").length === 2`, "the reply shows under it");
    assert.equal((await onServer()).length, 0, "nothing reached the server");

    // The page is closed and opened again: what waits is there, and goes once the connection is back.
    await b.load(sessionId, "about:blank");
    await net(false);
    await b.load(sessionId, `${s.url}/a/${d.id}`, { settle: 1200 });
    await until(`!!document.querySelector(".pin") && !document.querySelector(".pin.waiting") && (localStorage.getItem("oa-outbox:${d.id}") ?? "[]") === "[]"`, "the pin is out, and nothing waits");
    let ts = await onServer();
    assert.equal(ts.length, 1);
    assert.deepEqual(ts[0].messages.map((m) => m.text), ["Bigger logo, please.", "And a darker red."]);
    await b.load(sessionId, `${s.url}/a/${d.id}`, { settle: 1500 });
    assert.equal((await onServer())[0].messages.length, 2, "opened again: never twice");

    // Back without reopening the page: it goes by itself, and the open card follows it.
    await net(true);
    await run(`document.querySelector(".pin").click()`);
    await until(`!!document.querySelector(".c-thread textarea")`, "the card opens");
    await run(`document.querySelector(".c-thread textarea").focus()`);
    await type("Also the font.");
    await until(`!!document.querySelector(".c-thread .c-wait")`, "the reply waits");
    await net(false);
    await run(`dispatchEvent(new Event("online"))`);
    await until(`!document.querySelector(".c-wait") && document.querySelectorAll(".c-thread .c-msg").length === 3`, "it went, the card still open");
    ts = await onServer();
    assert.equal(ts.length, 1);
    assert.equal(ts[0].messages.length, 3);
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
