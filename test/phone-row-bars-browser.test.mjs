// On a phone (390 wide, touch) in a real Chrome: a design element's format bar is narrower than the screen, with its
// Comment and Properties in sight (a second row, not a cut end), and a design system's colour has its whole name and its
// buttons (usage note, Comment, Delete) in one line, its values under them, nothing past the card. Needs Chrome
// (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function phone(fn) {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-phone-rows-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const { sessionId } = await b.page(390, 844);
    const send = (m, p) => b.send(m, p, sessionId);
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    const run = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
    const until = async (expression, what) => { for (let i = 0; i < 200; i++) { const v = await run(expression); if (v) return v; await sleep(50); } assert.fail(`still waiting for ${what}`); };
    const click = async (x, y, count = 1) => { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: count }); };
    const tap = async (x, y) => { await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); };
    const key = async (k, vk) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: vk }); };
    await fn({ post, open: (id) => b.load(sessionId, `${s.url}/a/${id}`, { settle: 0 }), run, until, click, tap, key });
  } finally {
    b.close();
    await s.stop();
    setTimeout(() => fs.rm(dir, { recursive: true, force: true }, () => {}), 800).unref();
  }
}

test("on a phone, an element's format bar fits the screen and its Comment and Properties are in sight", { skip, timeout: 90000 }, () => phone(async ({ post, open, run, until, click, tap, key }) => {
  const a = await post("/api/artifacts", { type: "design", title: "Phone bar" });
  await post(`/api/artifacts/${a.id}/canvas/ops`, { ops: [
    { op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 390, h: 600, title: "Home" }, html: '<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0"><p style="margin:0;padding:40px 20px;font:16px sans-serif">Welcome to the made-up shop</p></body>' },
  ] });
  await open(a.id);
  const board = await until(`(() => { const b = document.querySelector('.board'); const f = b?.querySelector('iframe'); if (!f) return null; const r = b.getBoundingClientRect(); return r.width > 50 && { x: r.x, y: r.y, k: r.width / 390 }; })()`, "the board");
  await sleep(1500);                                    // its frame drawn
  const at = [board.x + 80 * board.k, board.y + 50 * board.k];
  await tap(at[0], board.y + 300 * board.k);           // the board
  await sleep(500);
  await click(...at); await click(...at, 2);            // into it: the words, open for typing (the bar waits meanwhile)
  await until(`!!document.querySelector('.board.inspect-editing')`, "the words open for typing");
  await sleep(300);
  await key("Escape", 27);                              // done typing: the element stays picked, with its bar
  const bar = JSON.parse(await until(`(() => { const b = document.querySelector('#el-bar'); if (!b || !b.querySelector('[data-b=bold]')) return null; const r = b.getBoundingClientRect();
    const box = (s) => { const q = b.querySelector(s).getBoundingClientRect(); return { left: q.left, right: q.right, h: q.height }; };
    return JSON.stringify({ left: r.left, right: r.right, comment: box('[data-b=comment]'), panel: box('[data-b=panel]'), list: box('[data-b=list]') }); })()`, "the format bar"));
  assert.ok(bar.left >= 0 && bar.right <= 390, `the bar runs ${Math.round(bar.left)} to ${Math.round(bar.right)} on a 390 screen`);
  for (const k of ["comment", "panel"]) assert.ok(bar[k].left >= 0 && bar[k].right <= 390, `${k} at ${Math.round(bar[k].left)} to ${Math.round(bar[k].right)}`);
  assert.ok(bar.list.h <= 30, `the list button's icon and arrow sit side by side (${bar.list.h} high)`);
}));

test("on a phone, a design system row's own buttons stay in sight beside a wide table", { skip, timeout: 90000 }, () => phone(async ({ post, open, run, until }) => {
  const a = await post("/api/artifacts", { type: "design-system", title: "Phone rows" });
  const tokens = { name: "Made-up", color: { themes: [{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }], tokens: [
    { name: "ink-strong", value: { light: "#111827", dark: "#F9FAFB" } }, { name: "brand-sea-hover", value: { light: "#0B6E99", dark: "#5BC0EB" } },
  ] } };
  await post(`/api/artifacts/${a.id}/ds/files`, { files: { "tokens.json": JSON.stringify(tokens) } });
  await open(a.id);
  await until(`document.querySelectorAll('.ds-colors tr[data-row] [data-act=comment]').length === 2`, "the palette rows");
  const where = `JSON.stringify([...document.querySelectorAll('.ds-colors tr[data-row]')].map((tr) => { const c = tr.querySelector('[data-act=comment]').getBoundingClientRect(), d = tr.querySelector('[data-act=delete]').getBoundingClientRect(); return [c.left, c.right, d.right, document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2)?.closest('[data-act]')?.dataset.act]; }))`;
  // name and buttons in one line, the values of the themes under them: nothing past the card, the name not cut
  const [wide, names, under] = JSON.parse(await run(`(() => { const w = document.querySelector('.ds-colors').closest('.ds-tw'), rows = [...document.querySelectorAll('.ds-colors tr[data-row]')]; return JSON.stringify([w.scrollWidth - w.clientWidth, rows.map((tr) => { const i = tr.querySelector('.ds-nm'); return i.scrollWidth - i.clientWidth; }), rows.map((tr) => { const n = tr.querySelector('.ds-name').getBoundingClientRect(); return [...tr.querySelectorAll('.ds-val')].every((v) => v.getBoundingClientRect().top >= n.bottom - 1 && v.getBoundingClientRect().right <= 390); })]); })()`));
  assert.ok(wide <= 0, `the table is as wide as its card on a phone (${wide} more)`);
  assert.deepEqual([names, under], [[0, 0], [true, true]]);
  for (const [left, right, del, hit] of JSON.parse(await run(where))) {
    assert.ok(left >= 0 && right <= 390 && del <= 390, `Comment at ${Math.round(left)} to ${Math.round(right)}, Delete ends at ${Math.round(del)}`);
    assert.equal(hit, "comment", "a tap on Comment reaches it");
  }
}));
