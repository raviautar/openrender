// An older version's bar stands above the page, not over it, on a sheet, a deck and a doc: the first row, the first
// slide and the title start under it; at 1440 and 1280 it is one line; at 1024 and on a 390 phone with touch nothing in
// it is cut off and every button is on the screen. What changed is behind "Changes". In a real Chrome; needs Chrome
// (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too. Made-up content.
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

test("a version's bar above the first row, the first slide and the title, one line on a desktop, whole on a phone", { skip, timeout: 240000 }, async () => {
  const real = Date.now;
  let ahead = 0;
  Date.now = () => real() + ahead;
  const later = () => { ahead += 3 * 60 * 1000; };
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-versions-bar-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const call = async (m, p, body) => { const r = await fetch(s.url + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json(); assert.ok(r.ok, JSON.stringify(j)); return j; };
    const sh = (await call("POST", "/api/artifacts", { type: "sheet", title: "Stock" })).id;
    const sid = (await call("GET", `/api/artifacts/${sh}/sheet`)).book.sheets[0].id;
    const sops = (...ops) => call("POST", `/api/artifacts/${sh}/sheet/ops`, { ops, client: "page" });
    const dk = (await call("POST", "/api/artifacts", { type: "slides", title: "Review" })).id;
    const dops = (...ops) => call("POST", `/api/artifacts/${dk}/deck/ops`, { ops, client: "page" });
    const doc = (await call("POST", "/api/artifacts", { type: "doc", title: "Plan" })).id;
    const tab = (await call("GET", `/api/artifacts/${doc}/doc`)).tabs[0].id;
    const html = (t) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="./theme.css"><script src="./support.js"></script></head><body class="slide"><h2 class="t-h1">${t}</h2></body></html>`;
    await sops({ op: "cells.set", sheet: sid, at: "A1", values: [["Item", "Qty"], ["Pens", 1], ["Pads", 2]] });
    await dops({ op: "slide.add", id: "a", html: html("One") }, { op: "slide.add", id: "b", html: html("Two") });
    await call("PUT", `/api/artifacts/${doc}/doc/tabs/${tab}`, { markdown: "# Plan\n\nFirst words.\n" });
    later();
    await sops({ op: "cells.set", sheet: sid, at: "A1", values: [["Item name"]] }, { op: "cells.set", sheet: sid, at: "B2", values: [[10]] });
    await dops({ op: "slide.html", slide: "a", html: html("One, changed") });
    await call("PUT", `/api/artifacts/${doc}/doc/tabs/${tab}`, { markdown: "# Plan\n\nFirst words, changed.\n" });
    later();
    await sops({ op: "cells.set", sheet: sid, at: "B3", values: [[20]] });
    await dops({ op: "slide.update", slide: "b", notes: "Slowly" });
    await call("PUT", `/api/artifacts/${doc}/doc/tabs/${tab}`, { markdown: "# Plan\n\nFirst words, changed.\n\nMore.\n" });

    const { sessionId } = await b.page(1440, 900);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expr, ms = 10000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const v = await run(expr); if (v) return v; } return run(expr); };
    const menu = async (label) => { await run(`document.querySelector("#more-btn").click()`); await until(`!![...document.querySelectorAll(".menu button")].find((e) => e.textContent.trim().startsWith(${JSON.stringify(label)}))`); await run(`[...document.querySelectorAll(".menu button")].find((e) => e.textContent.trim().startsWith(${JSON.stringify(label)})).click()`); };
    // the bar: where it is, and each of its buttons and its select whole on the screen
    const measure = (bar, under) => `(() => { const bar = document.querySelector(${JSON.stringify(bar)}), r = bar.getBoundingClientRect(), u = (${under}).getBoundingClientRect(), W = innerWidth, H = innerHeight;
      const parts = [...bar.querySelectorAll("button:not([hidden]), select")].filter((x) => x.offsetParent);
      const out = parts.filter((x) => { const q = x.getBoundingClientRect(); return q.left < -0.5 || q.right > W + 0.5 || q.top < -0.5 || q.bottom > H + 0.5 || q.width < 8; }).map((x) => x.textContent.trim() || x.className);
      const hit = parts.filter((x) => { const q = x.getBoundingClientRect(); const e = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !(e && (x === e || x.contains(e) || e.contains(x))); }).map((x) => x.textContent.trim() || x.className);
      return { kids: [...bar.children].map((x) => x.className.split(' ')[0] + ':' + Math.round(x.getBoundingClientRect().width)).join(' '), top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), under: Math.round(u.top), right: Math.round(r.right), W, out, hit, n: parts.length }; })()`;
    for (const [w, h, phone] of [[1440, 900, false], [1280, 800, false], [1024, 768, false], [390, 844, true]]) {
      await b.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: phone ? 3 : 1, mobile: phone }, sessionId);
      await b.send("Emulation.setTouchEmulationEnabled", { enabled: phone, maxTouchPoints: phone ? 5 : 1 }, sessionId);
      const oneLine = w >= 1280;
      // (SHOTS=<folder>: a picture of each, to look at)
      const shot = async (what) => { if (!process.env.SHOTS) return; const r = await b.send("Page.captureScreenshot", { format: "png" }, sessionId); fs.writeFileSync(path.join(process.env.SHOTS, `${what}-${w}.png`), Buffer.from(r.data, "base64")); };
      const check = (what, m) => {
        assert.ok(m.bottom <= m.under + 0.5, `${what} at ${w}: the bar (to ${m.bottom}) is over what starts at ${m.under}`);
        assert.equal(m.out.length, 0, `${what} at ${w}: cut off ${m.out}`);
        assert.equal(m.hit.length, 0, `${what} at ${w}: covered ${m.hit}`);
        assert.ok(m.right <= m.W + 0.5, `${what} at ${w}: wider than the screen`);
        if (oneLine) assert.ok(m.h <= 48, `${what} at ${w}: ${m.h} px, not one line (${m.kids}, bar ${m.right})`);
      };

      // the sheet: the grid starts under the bar (its first row with it)
      await b.load(sessionId, `${s.url}/a/${sh}`, { settle: 600 });
      await until(`!!document.querySelector(".sx-tab")`);
      await menu("Version history");
      await until(`document.querySelectorAll(".dp-item.ver").length >= 3`);
      await run(`document.querySelectorAll(".dp-item.ver")[1].click()`);
      await until(`!!document.querySelector(".sx-version .vb-said")`);
      await wait(200);
      check("sheet", await run(measure(".sx-version", `document.querySelector(".sg-canvas")`)));
      await shot("sheet");
      // what changed, behind its word
      await run(`document.querySelector(".sx-version .vb-chg-btn").click()`);
      assert.match(await run(`document.querySelector(".sx-version .vb-chg-pop:not([hidden])")?.innerText || ""`), /changed\s+put in\s+taken out[\s\S]*2 cells changed on “Sheet1”/);
      // ... in sight, and never over the button that closes it
      const p = await run(`(() => { const r = document.querySelector(".sx-version .vb-chg-pop").getBoundingClientRect(), b = document.querySelector(".sx-version .vb-chg-btn").getBoundingClientRect(); return [r.left, r.right, r.top - b.bottom, innerWidth]; })()`);
      assert.ok(p[0] >= 11 && p[1] <= p[3] && p[2] >= 0, `Changes at ${w}: ${p}`);

      // the deck: its frame (the strip's first slide, the slide) starts under the bar
      await b.load(sessionId, `${s.url}/a/${dk}#slide-a`, { settle: 800 });
      await until(`!!document.querySelector(".strip-item, .slide-grid, #stage")`);
      await menu("Version history");
      await until(`document.querySelectorAll(".vh-panel .dp-item").length >= 3`);
      await run(`document.querySelectorAll(".vh-panel .dp-item")[1].click()`);
      await until(`!!document.querySelector(".vh-bar .vb-said")`, 15000);
      await wait(200);
      check("deck", await run(measure(".vh-bar", `document.querySelector(".vh-frame")`)));
      await wait(600); await shot("deck");
      // nothing in the frame over the slide: its first slide in the strip is where it can be clicked
      if (!phone) assert.ok(await until(`(() => { const d = document.querySelector(".vh-frame").contentDocument, t = d?.querySelector(".strip-item .thumb"); if (!t) return false; const q = t.getBoundingClientRect(), e = d.elementFromPoint(q.left + q.width / 2, q.top + 10); return !!e && t.contains(e) || e === t; })()`), `deck at ${w}: the first slide in the strip is covered`);
      assert.match(await until(`document.querySelector(".vh-bar .vb-slide")?.textContent`), /Heading “One” is now “One, changed”/);

      // the doc: its first line starts under the bar
      await b.load(sessionId, `${s.url}/a/${doc}`, { settle: 600 });
      await until(`!!document.querySelector(".doc-editor .blk")`);
      await menu("Version history");
      await until(`document.querySelectorAll(".dp-item.ver").length >= 3`);
      await run(`document.querySelectorAll(".dp-item.ver")[1].click()`);
      await until(`!!document.querySelector(".doc-version-bar:not([hidden]) .v-said")`);
      await wait(200);
      check("doc", await run(measure(".doc-version-bar", `document.querySelector(".doc-version .doc-blocks > *")`)));
      await shot("doc");
    }
  } finally { Date.now = real; b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
