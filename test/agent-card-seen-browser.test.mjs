// The card that says what an agent changed: it waits in the top bar where it would cover the place the page was opened
// at (a search's hit), folds into the bar by itself or when the person goes on, and doesn't come back on the next open.
// What changed says a board by its title and a colour in words. In a real Chrome, a phone with touch and a laptop.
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
const page = (bg, fg) => `<!doctype html><html><body><header style="background:${bg};color:${fg}"><h1>End ride</h1></header></body></html>`;

test("the agent's card: in the top bar over a place the page was opened at, folded into it by itself or at a touch elsewhere, not again on the next open", { skip, timeout: 150000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-card-seen-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  try {
    for (const phone of [true, false]) {
      const [w, h] = phone ? [390, 844] : [1440, 900];
      const d = await post("/api/artifacts", { type: "design", title: "Bike share" });
      await post(`/api/artifacts/${d.id}/opened`, {});      // (read before: a first read gets no card, see below)
      await post(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "s13-end-ride.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "13 End ride" }, html: page("#cf222e", "#fff") }] });
      await wait(1100);
      await post(`/api/artifacts/${d.id}/canvas/ops`, { as: "agent", name: "Walker", ops: [{ op: "board.html", file: "s13-end-ride.dc.html", html: page("#eaeef2", "#24292f") }] });
      await wait(6500);       // the card shows once the agent has stopped writing
      const { sessionId: S } = await b.page(w, h);
      await b.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: phone ? 2 : 1, mobile: phone }, S);
      if (phone) await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, S);
      const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
      const until = async (expr, what, n = 60) => { for (let i = 0; i < n; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
      const tap = async (x, y) => {
        if (phone) { await b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }, S); await wait(30); await b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, S); }
        else for (const t of ["mouseMoved", "mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type: t, x, y, button: "left", clickCount: 1 }, S);
      };
      const card = () => run(`!document.querySelector(".al-card").hidden`);
      const chip = () => run(`(() => { const c = document.querySelector(".al-chip"); if (!c || c.hidden) return null; const r = c.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);

      await b.load(S, `${s.url}/a/${d.id}?find=End%20ride#artboard-s13-end-ride.dc.html`, { settle: 1000 });
      await until(`!!document.querySelector(".al-chip:not([hidden])")`, "opened at the board: the top bar says it");
      assert.equal(await card(), false, "no card over the board");
      await wait(3500);
      await b.load(S, `${s.url}/a/${d.id}#artboard-s13-end-ride.dc.html`, { settle: 1000 });
      await until(`!!document.querySelector(".al-chip:not([hidden])")`, "the line in the bar is no card seen: still there");
      await tap(...(await chip()));
      assert.equal(await card(), true, "a tap on it shows the card");

      await b.load(S, `${s.url}/a/${d.id}`, { settle: 1000 });
      await until(`!document.querySelector(".al-card").hidden`, "opened plainly: the card");
      const high = await run(`document.querySelector(".al-card").getBoundingClientRect().height`);
      if (phone) assert.ok(high <= 60, `one line on a phone (${high} px)`);
      await tap(w / 2, h / 2);
      assert.equal(await card(), false, "a tap elsewhere folds it");
      assert.ok(await chip(), "into the top bar");
      await tap(...(await chip()));
      assert.equal(await card(), true, "a tap on its mark: the card again");
      assert.ok(await run(`!!document.querySelector('.al-card [data-al="undo"]')`), "with Undo");
      await run(`document.activeElement?.blur()`);
      if (!phone) await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: w / 2, y: h / 2 }, S);
      await until(`document.querySelector(".al-card").hidden && !document.querySelector(".al-chip").hidden`, "left alone it folds by itself", 100);
      await b.load(S, `${s.url}/a/${d.id}`, { settle: 1500 });
      assert.equal(await card(), false, "and the next open doesn't bring it back");
      assert.equal(await chip(), null, "nor its mark");

      const look = await (await fetch(`${s.url}/api/artifacts/${d.id}/agent`)).json();
      const full = await (await fetch(`${s.url}/api/artifacts/${d.id}/agent/changes/${look.changes[0].id}`)).json();
      assert.equal(full.parts[0].label, "13 End ride", "a board by its title, not its file");
      await run(`document.querySelector("#more-btn").click()`);
      await until(`!![...document.querySelectorAll(".menu button")].find((e) => e.textContent.trim().startsWith("What agents changed"))`, "the menu");
      await run(`[...document.querySelectorAll(".menu button")].find((e) => e.textContent.trim().startsWith("What agents changed")).click()`);
      await until(`!!document.querySelector("dialog.al-look .al-looks")`, "what changed");
      assert.match(await run(`document.querySelector("dialog.al-look .al-looks").innerText`), /The header's background: red\s+light grey\s+The header's text colour: white\s+dark grey/);
    }
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});

test("What changed: Undo on one row takes back that part only, and the list stays open with the rest", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-card-part-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  try {
    const d = await post("/api/artifacts", { type: "design", title: "Bike share" });
    await post(`/api/artifacts/${d.id}/opened`, {});      // (read before: a first read gets no card)
    await post(`/api/artifacts/${d.id}/canvas/ops`, { ops: [
      { op: "board.add", file: "s13-end-ride.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "13 End ride" }, html: page("#cf222e", "#fff") },
      { op: "note.add", id: "n1", note: { x: 0, y: 900, text: "Ends the ride", fill: "yellow" } },
    ] });
    await wait(1100);
    // One change of the agent's: the board's colours and the note's words.
    await post(`/api/artifacts/${d.id}/canvas/ops`, { as: "agent", name: "Walker", ops: [
      { op: "board.html", file: "s13-end-ride.dc.html", html: page("#eaeef2", "#24292f") },
      { op: "note.update", id: "n1", set: { text: "Ends the ride, with the price" } },
    ] });
    const { sessionId: S } = await b.page(1440, 900);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 80; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
    await wait(6500);       // the card shows once the agent has stopped writing
    await b.load(S, `${s.url}/a/${d.id}`, { settle: 1000 });
    for (let i = 0; i < 80 && !(await run(`!document.querySelector(".al-card")?.hidden && !!document.querySelector('.al-card [data-al="look"]')`)); i++) await wait(100);
    assert.ok(await run(`!!document.querySelector('.al-card [data-al="look"]')`), `the card: ${await run(`document.querySelector(".al-card")?.outerHTML?.slice(0, 400)`)} ${JSON.stringify(await (await fetch(`${s.url}/api/artifacts/${d.id}/agent`)).json()).slice(0, 400)}`);
    await run(`document.querySelector('.al-card [data-al="look"]').click()`);
    await until(`document.querySelectorAll("dialog.al-look .al-one").length === 2`, "an Undo on each row");
    await run(`[...document.querySelectorAll("dialog.al-look .al-list li")].find((li) => li.querySelector("strong").textContent === "13 End ride").querySelector(".al-one").click()`);
    await until(`!!document.querySelector("dialog.al-look") && document.querySelectorAll("dialog.al-look .al-list li").length === 1`, "the list again, without that row");
    assert.match(await run(`document.querySelector("dialog.al-look .al-list li").textContent`), /with the price/, "the note's row stays");
    assert.match(await run(`[...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" ")`), /Undone: 13 End ride/);
    const html = await (await fetch(`${s.url}/api/artifacts/${d.id}/files/project/s13-end-ride.dc.html`)).text();
    assert.match(html, /#cf222e/, "the board is as it was");
    const canvas = (await (await fetch(`${s.url}/api/artifacts/${d.id}/canvas`)).json()).canvas;
    assert.equal(canvas.notes.n1.text, "Ends the ride, with the price", "the note keeps the agent's words");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});

test("a render nobody had opened yet: what the agent wrote before is how it came, no card now or on the next open; What changed lists it; what it writes while open has its card", { skip, timeout: 150000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-card-first-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  try {
    const d = await post("/api/artifacts", { type: "design", title: "Made while away" });
    await post(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "s13-end-ride.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "13 End ride" }, html: page("#cf222e", "#fff") }] });
    await wait(1100);
    await post(`/api/artifacts/${d.id}/canvas/ops`, { as: "agent", name: "Walker", ops: [{ op: "board.html", file: "s13-end-ride.dc.html", html: page("#eaeef2", "#24292f") }] });
    await wait(6500);
    const { sessionId: S } = await b.page(1440, 900);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    await b.load(S, `${s.url}/a/${d.id}`, { settle: 2500 });
    assert.equal(await run(`!document.querySelector(".al-card").hidden || !!document.querySelector(".al-chip:not([hidden])")`), false, "the first read: no card, no line in the bar");
    await b.load(S, `${s.url}/a/${d.id}`, { settle: 2500 });
    assert.equal(await run(`!document.querySelector(".al-card").hidden`), false, "nor on the next open");
    const list = await (await fetch(`${s.url}/api/artifacts/${d.id}/agent`)).json();
    assert.equal(list.changes.filter((c) => c.agent?.kind === "agent").length, 1, "What changed still has it");
    // while the page is open the agent writes again: that one has its card
    await post(`/api/artifacts/${d.id}/canvas/ops`, { as: "agent", name: "Walker", ops: [{ op: "board.html", file: "s13-end-ride.dc.html", html: page("#2da44e", "#fff") }] });
    let shown = false;
    for (let i = 0; i < 120 && !shown; i++) { await wait(100); shown = await run(`!document.querySelector(".al-card").hidden`); }
    assert.ok(shown, "a change made with the page open has its card");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
