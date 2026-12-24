// A comment on an artboard from before words were kept with it takes them the first time the artboard is live, from the
// element still at its point, and follows them from then on. Never a guess: a point on nothing stays; on a board written
// since the comment, only the element it named, with the same words, still there counts.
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
const page = (body) => `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0"><x-dc>${body}</x-dc></body></html>`;
const h1 = (top, words) => `<h1 style="position: absolute; left: 30px; top: ${top}px; margin: 0; font-size: 40px">${words}</h1>`;

// a row of two parts, the point between them: words that can't be found again where they are
// a picture with what it shows said, at a height, so wide
const pic = (top, w = 300) => `<img alt="Garden at dawn" src="data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='150'%3E%3Crect width='300' height='150' fill='%23cde'/%3E%3C/svg%3E" style="position: absolute; left: 30px; top: ${top}px; width: ${w}px; height: ${w / 2}px">`;
const ROW = `<div style="position: absolute; left: 30px; top: 500px; width: 330px; display: flex; justify-content: space-between"><span>Sat</span><span>Harvest radishes</span></div>`;

test("an old comment takes the words at its point when that is sure, follows them, and otherwise stays", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-comment-adopt-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const api = async (method, p, body) => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) })).json();
    const d = await api("POST", "/api/artifacts", { type: "design", title: "Old comments" });
    const put = (f, html, agent) => fetch(`${s.url}/api/artifacts/${d.id}/files/project/${f}`, { method: "PUT", body: html, headers: agent ? { "x-openrender-session": "adopt-agent", "x-openrender-agent": "Claude" } : {} });
    await api("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [
      { op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Same" }, html: page(h1(100, "Welcome") + ROW) },
      { op: "board.add", file: "c.dc.html", entry: { x: 470, y: 0, w: 390, h: 844, title: "Changed" }, html: page(h1(100, "Plans")) },
      { op: "board.add", file: "e.dc.html", entry: { x: 940, y: 0, w: 390, h: 844, title: "Kept" }, html: page(h1(100, "Pricing")) },
      { op: "board.add", file: "p.dc.html", entry: { x: 1410, y: 0, w: 390, h: 844, title: "Picture" }, html: page(pic(200)) },
    ] });
    await wait(50);
    // comments as a copy of OpenRender from before words made them: x, y and the element in words
    const say = (board, x, y, element, text) => api("POST", `/api/artifacts/${d.id}/comments`, { anchor: { board, x, y, ...(element ? { element } : {}) }, text });
    const on = await say("a.dc.html", 60, 120, 'Heading "Welcome"', "bigger");
    const nothing = await say("a.dc.html", 300, 600, null, "empty here");
    const row = await say("a.dc.html", 100, 512, 'Text "SatHarvest radishes"', "harvest days apart");
    const other = await say("c.dc.html", 60, 120, 'Heading "Plans"', "rename");
    const kept = await say("e.dc.html", 60, 120, 'Heading "Pricing"', "bolder");
    const onPic = await say("p.dc.html", 60, 260, 'Image "Garden at dawn"', "real people here");
    await wait(50);
    // written since: on c another heading sits at the point now; on e the same one, with something added below it
    await put("c.dc.html", page(h1(100, "Prices for teams")));
    await put("e.dc.html", page(h1(100, "Pricing") + `<p style="position: absolute; left: 30px; top: 400px; margin: 0">New line</p>`));

    const { sessionId: S } = await b.page(1440, 900);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    await b.load(S, `${s.url}/a/${d.id}`, { settle: 1500 });
    await run("window.openRender.setView(0.7, 60, 60)");
    const anchors = async () => Object.fromEntries((await api("GET", `/api/artifacts/${d.id}/comments`)).threads.map((t) => [t.id, t.anchor]));
    const until = async (fn, what, ms = 15000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`waited too long: ${what}`); await wait(100); } };
    await until(async () => (await anchors())[on.id].words === "Welcome", "the words under the comment on an unchanged board");
    await until(async () => (await anchors())[kept.id].words === "Pricing", "the words of the element it named, still there");
    await until(async () => (await anchors())[onPic.id].words === "Garden at dawn", "a picture: its words are what it shows, said (alt)");
    await wait(1500);
    const a = await anchors();
    assert.equal(a[nothing.id].words, undefined, "a point on nothing stays as it is");
    assert.equal(a[row.id].words, undefined, "a row of two parts: its words found again would be another part's, so it stays");
    assert.equal(a[other.id].words, undefined, "another element at the point of a board written since: it stays");
    assert.deepEqual([a[on.id].x, a[on.id].y], [60, 120], "its spot is kept");

    // and from now on it follows them: an agent moves the heading down 200 px
    const pinTop = (tid) => run(`(() => { const p = document.querySelector('.pin[data-thread="${tid}"]'); return p ? p.getBoundingClientRect().top : null; })()`);
    const y0 = await pinTop(on.id);
    assert.ok(y0 != null, "its pin is drawn");
    await put("a.dc.html", page(h1(300, "Welcome")), true);
    await until(async () => Math.abs((await pinTop(on.id)) - (y0 + 200 * 0.7)) < 3, "the pin down with its words");
    // a picture made smaller and moved down: its pin goes with it
    const p0 = await pinTop(onPic.id);
    await put("p.dc.html", page(pic(400, 120)), true);
    await until(async () => Math.abs((await pinTop(onPic.id)) - (p0 + 200 * 0.7)) < 3, "the pin down with its picture");
  } finally {
    b.close();
    await s.stop();
    await wait(500);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
