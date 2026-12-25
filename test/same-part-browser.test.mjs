// Same on the other artboards, in the real page (viewer/inspect-more.js sameOnOthers, same-part.js): a header picked on
// one artboard (changed there by hand) shows which artboards have it, which go without and which are left alone (locked, or it would lose a picture of its own); one press makes them like
// it, each keeping its own title; one Undo takes all of it back.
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
const page = (title, header = true) => `<!doctype html><html><head><script src="./support.js"></script></head><body style="margin:0;font:16px sans-serif"><div class="screen">
${header ? `<header class="bar" style="display:flex;gap:12px;align-items:center;height:64px;padding:0 0 0 120px;background:#eee"><span class="logo">Tidepool</span><h1 class="title" style="margin:0;font-size:20px">${title}</h1></header>` : ""}
<main style="padding:20px"><p>${title}</p></main>
</div></body></html>`;

test("a header picked on one artboard: the others that have it, changed in one go, one Undo", { skip, timeout: 180000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-same-part-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "--disable-features=IsolateSandboxedIframes", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body) => (await fetch(s.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const { sessionId: S } = await b.page(1400, 900);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const press = async (key, code, vk, modifiers = 0) => { for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers }, S); };
    const click = async (x, y, times = 1, button = "left") => { await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" }, S); for (let c = 1; c <= times; c++) for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x, y, button, buttons: type === "mousePressed" ? (button === "right" ? 2 : 1) : 0, clickCount: c }, S); };
    const d = await call("/api/artifacts", { type: "design", title: "Same" });
    const add = (f, x, html, locked) => ({ op: "board.add", file: f, entry: { x, y: 0, w: 400, h: 300, title: f.replace(".dc.html", ""), ...(locked ? { locked: true } : {}) }, html });
    await call(`/api/artifacts/${d.id}/canvas/ops`, { ops: [add("home.dc.html", 0, page("Home").replace('<span class="logo">Tidepool</span>', '<span class="logo">Tide</span><button class="help">?</button>')), add("swim.dc.html", 460, page("Swim times")), add("lanes.dc.html", 920, page("Lanes")), add("map.dc.html", 1380, page("Map", false)), add("kept.dc.html", 1840, page("Kept"), true), add("pics.dc.html", 2300, page("Pics").replace('<h1 class="title"', '<img src="./pool.png" alt="" width="24" height="24"><h1 class="title"'))] });
    const file = async (f) => (await fetch(`${s.url}/a/${d.id}/files/project/${f}`)).text();
    const before = {}; for (const f of ["home", "swim", "lanes", "map", "kept", "pics"]) before[f] = await file(`${f}.dc.html`);
    const until = async (what, want, label) => { let got; for (let i = 0; i < 80; i++) { got = await what(); if (want(got)) return got; await wait(150); } assert.fail(`${label}: ${JSON.stringify(got)?.slice(0, 400)}`); };
    await b.load(S, `${s.url}${d.url}`, { settle: 1000 });
    await run(`localStorage.setItem("oa-asked-agent:${d.id}", "1")`);
    await run(`window.openRender.centerOn(200, 150, 1)`);
    await wait(1500);
    const at = await run(`(() => { const r = document.querySelector('.board[data-file="home.dc.html"]').getBoundingClientRect(); return [r.left, r.top]; })()`);
    // into the artboard (its title), then the header's own left part: the header itself
    await click(at[0] + 200, at[1] + 120, 2);
    await wait(600);
    await click(at[0] + 40, at[1] + 30, 1, "right");
    const item = await until(() => run(`[...document.querySelectorAll(".menu [role=menuitem], .menu button")].map((x) => x.textContent.trim()).find((t) => /^Same on the other artboards/.test(t)) || null`), Boolean, "the menu item");
    assert.ok(item);
    await run(`[...document.querySelectorAll(".menu [role=menuitem], .menu button")].find((x) => /^Same on the other artboards/.test(x.textContent.trim())).click()`);
    const pop = await until(() => run(`(() => { const p = document.querySelector(".same-pop"); return p && { note: p.querySelector(".pop-note").textContent, rows: [...p.querySelectorAll(".same-row:not(.same-keep)")].map((r) => [r.querySelector(".same-name").textContent, r.querySelector("input").checked, r.querySelector("input").disabled, r.querySelector(".same-why")?.textContent || ""]), go: p.querySelector("[data-go]").textContent }; })()`), Boolean, "the list");
    assert.match(pop.note, /^\w+ "Tide \? Home": on 3 of 5 other artboards\.$/);
    assert.deepEqual(pop.rows, [["swim", true, false, ""], ["lanes", true, false, ""], ["map", false, false, ""], ["kept", false, true, "locked"], ["pics", false, true, "its own picture (pool.png) would go"]]);
    assert.equal(pop.go, "Make 2 artboards like this one");
    // Home's header was changed by hand: the logo's word every other artboard shares takes the new one, the titles stay
    await run(`document.querySelector(".same-pop [data-go]").click()`);
    await until(() => file("swim.dc.html"), (t) => t.includes('<span class="logo">Tide</span><button class="help">?</button><h1 class="title" style="margin:0;font-size:20px">Swim times</h1>'), "Swim like Home, its own title kept");
    await until(() => file("lanes.dc.html"), (t) => t.includes("<button class=\"help\">?</button><h1 class=\"title\" style=\"margin:0;font-size:20px\">Lanes</h1>"), "Lanes too");
    assert.equal(await file("map.dc.html"), before.map);
    assert.equal(await file("kept.dc.html"), before.kept);
    // its own picture in its header: left alone, said why
    assert.equal(await file("pics.dc.html"), before.pics);
    // one Undo: both back
    await run(`document.activeElement?.blur?.()`);
    await press("z", "KeyZ", 90, 4);
    await until(async () => [await file("swim.dc.html"), await file("lanes.dc.html")], ([a, c]) => a === before.swim && c === before.lanes, "one Undo takes both back");
  } finally {
    b.close();
    await s.stop();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
