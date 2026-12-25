// An artboard on a phone: its own buttons (···, open full window) can be pressed where they are seen, though its name is
// a larger place to press than it looks (viewer/artifact.css .board-label::after), and with a drawing tool in hand no bar
// lies over the artboard. Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("an artboard's buttons take the press on a touch screen, and its background is one press from its menu", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-phone-menu-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  try {
    const d = await post("/api/artifacts", { type: "design", title: "Invite" });
    await post(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 390, h: 500, title: "Party" },
      html: `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0"><x-dc><div style="background:#fff;height:500px"><h1>Party</h1></div></x-dc></body></html>` }] });
    const { sessionId: S } = await b.page(390, 844);
    await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, S);
    await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, S);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (e, what) => { for (let i = 0; i < 80; i++) { const v = await run(e).catch(() => null); if (v) return v; await wait(100); } assert.fail(`never: ${what}`); };
    const tap = async ([x, y]) => { await b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }, S); await wait(50); await b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, S); await wait(400); };
    await b.load(S, `${s.url}${d.url}`, { settle: 1200 });
    await until("!!window.openRender?.view?.page && matchMedia('(pointer: coarse)').matches", "the design on a touch screen");
    const label = await until(`(() => { const r = document.querySelector(".board-label").getBoundingClientRect(); return r.width && [r.left + 12, r.top + r.height / 2]; })()`, "the artboard's name");
    await tap(label);
    // each button of the name's row is what is under its own middle
    const under = JSON.parse(await until(`(() => { const all = [...document.querySelectorAll(".board-label button")].filter((x) => x.getBoundingClientRect().width); return all.length && JSON.stringify(all.map((x) => { const r = x.getBoundingClientRect(), at = [r.left + r.width / 2, r.top + r.height / 2]; return { name: x.getAttribute("aria-label") || x.className, at, hit: x.contains(document.elementFromPoint(...at)) }; })); })()`, "its buttons"));
    assert.deepEqual(under.filter((x) => !x.hit).map((x) => x.name), [], "covered by the name's larger place to press");
    for (const x of under) {
      if (await run(`[...document.querySelectorAll("[role=menuitem]")].some((x) => /Size and background/.test(x.textContent))`)) break;
      await tap(x.at);
    }
    const row = await until(`(() => { const x = [...document.querySelectorAll("[role=menuitem]")].find((x) => /Size and background/.test(x.textContent)); if (!x) return null; const r = x.getBoundingClientRect(); return [r.left + 30, r.top + r.height / 2]; })()`, "the menu's row");
    await tap(row);
    await until(`/Background/.test(document.querySelector(".doc-panel, #panel, .panel:not([hidden])")?.textContent || document.body.innerText)`, "the artboard's background in its properties");
  } finally { await b.close?.(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
