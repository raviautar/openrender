// A message at the bottom of a page ("Deleted 3 things. Undo") lies on nothing that is pressed or typed: not on a kind's
// own bars, and not on the line with the caret or the field being written in; there it goes to the top, and stays there
// till it is gone. The line about a PowerPoint that came back lies on no selected text's tool bar. In a real Chrome.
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LINES = Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of the plan for the shed, in plain words.`).join("\n\n");

test("a message lies on no bar, and not on what is typed", { skip, timeout: 170000 }, async (t) => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-messages-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const call = async (method, p, body) => { const r = await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); assert.ok(r.ok, `${method} ${p}: ${r.status}`); return r.json(); };
  // one page of a render, w by h; phone: with touch
  const open = async (id, w, h, phone = false) => {
    const { sessionId: S } = await b.page(w, h);
    await b.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: phone }, S);
    if (phone) await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, S);
    const run = async (expression) => { const r = await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true }, S); assert.ok(!r.exceptionDetails, r.exceptionDetails?.exception?.description); return r.result?.value; };
    const until = async (expression, what) => { for (let i = 0; i < 100; i++) { const v = await run(expression); if (v) return v; await wait(100); } assert.fail(`never: ${what}`); };
    const click = async (x, y, n = 1) => { for (let c = 1; c <= n; c++) for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: c }, S); };
    await b.load(S, `${s.url}/a/${id}`, { settle: 800 });
    return { run, until, click,
      say: () => run(`import("/viewer/ui.js").then((u) => { document.querySelectorAll(".toast").forEach((x) => x.remove()); u.toast("Deleted 3 things from the plan", { action: { label: "Undo", onClick() {} } }); return new Promise((r) => setTimeout(r, 450)); }).then(() => { const r = document.querySelector(".toasts").getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; })`),
      // what of these, in sight, the message lies on
      under: (sel) => run(`(() => { const m = document.querySelector(".toasts").getBoundingClientRect(); return [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 3 && getComputedStyle(e).visibility !== "hidden" && Math.min(r.right, m.right) - Math.max(r.left, m.left) > 1 && Math.min(r.bottom, m.bottom) - Math.max(r.top, m.top) > 1; }).map((e) => e.getAttribute("aria-label") || e.className || e.tagName); })()`) };
  };
  try {
    await t.test("a sheet's tool bar, an animation's on a phone, a deck's notes and tools", async () => {
      const sheet = await (await fetch(`${s.url}/api/artifacts/import?title=Bank&file=bank.csv`, { method: "POST", body: "Date,Amount\n2026-01-02,512.40\n2026-01-05,-612.40\n" })).json();
      const film = await call("POST", "/api/artifacts", { type: "motion", title: "Open day" }), deck = await call("POST", "/api/artifacts", { type: "slides", title: "Shed plan" });
      await call("POST", `/api/artifacts/${deck.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", html: `<h2 class="t-h2">A shed for six bikes</h2>` }] });
      for (const [id, w, h, bar] of [[sheet.id, 1440, 900, ".sx-dock"], [sheet.id, 1100, 720, ".sx-dock"], [film.id, 390, 844, ".mo-bar"], [film.id, 1100, 720, ".mo-bar"], [deck.id, 1100, 720, "#slide-notes"], [deck.id, 390, 844, "#slide-notes"]]) {
        const P = await open(id, w, h, w < 500);
        await P.until(`!!document.querySelector(${JSON.stringify(bar)})?.getClientRects().length`, bar);
        const at = await P.say();
        assert.ok(at.right - at.left > 100 && at.top > h / 3, `${bar} ${w}: the message shows at the bottom (${JSON.stringify(at)})`);
        assert.deepEqual(await P.under(`${bar}, ${bar} button, .toolbar, .mo-time`), [], `${bar} at ${w} wide`);
      }
    });

    await t.test("the line being typed in a doc: up while he types there, and it stays till it is gone", async () => {
      const doc = await call("POST", "/api/artifacts", { type: "doc", title: "Shed plan" });
      const tab = (await call("GET", `/api/artifacts/${doc.id}/doc`)).tabs[0].id;
      await call("PUT", `/api/artifacts/${doc.id}/doc/tabs/${tab}`, { markdown: LINES });
      const P = await open(doc.id, 1100, 720);
      await P.until(`document.querySelectorAll(".doc-editor p, .doc-editor .tx").length > 20`, "the lines");
      const low = await P.say();
      assert.ok(low.top > 500, "at the bottom while nobody types");
      await P.click((low.left + low.right) / 2 - 60, (low.top + low.bottom) / 2);      // (a press goes through it, to the line under it)
      const up = await P.until(`(() => { const r = document.querySelector(".toasts.up")?.getBoundingClientRect(); return r && { top: r.top, bottom: r.bottom }; })()`, "it went up");
      assert.ok(up.top < 200, JSON.stringify(up));
      assert.deepEqual(await P.under(".topbar, .subbar"), [], "under the page's bars, not on them");
      const second = await P.say();
      assert.ok(second.top < 200, "one said while he types there goes up at once");
      await P.run(`document.activeElement.blur(); document.querySelectorAll(".toast").forEach((x) => x.remove())`);
      await P.until(`!document.querySelector(".toasts.up")`, "the place is the bottom's again");
    });

    await t.test("a deck's speaker notes being written, and the line about a file that came back", async () => {
      const deck = await call("POST", "/api/artifacts", { type: "slides", title: "Shed plan" });
      await call("POST", `/api/artifacts/${deck.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", html: `<h2 class="t-h2">A shed for six bikes</h2><p class="t-body">Paying from month 7</p>` }] });
      const P = await open(deck.id, 1100, 720);
      await P.run(`document.querySelector("#slide-notes textarea").focus()`);
      await P.say();
      assert.deepEqual(await P.under("#slide-notes textarea"), []);
      // two lines over the slide at once: one under the other, and the slide begins under them
      const lines = await P.run(`(() => { const st = document.querySelector("#stage"); const mk = (cls, text) => { const d = document.createElement("div"); d.className = cls; d.textContent = text; st.append(d); }; mk("deck-from-doc deck-back", "Mira's copy changes this slide: “Paying from month 7” → “First repayment in month 7”"); mk("deck-from-doc", "The doc changed since."); window.dispatchEvent(new Event("resize")); st.style.right = "1px"; return new Promise((r) => setTimeout(r, 600)).then(() => { const L = [...st.querySelectorAll(".deck-from-doc")].filter((e) => !e.hidden).map((e) => { const r = e.getBoundingClientRect(); return [r.top, r.bottom]; }); const f = st.querySelector("iframe.on, iframe").getBoundingClientRect(); return { L, slide: f.top }; }); })()`);
      assert.equal(lines.L.length, 2);
      assert.ok(lines.L[1][0] >= lines.L[0][1], `one under the other: ${JSON.stringify(lines)}`);
      assert.ok(lines.slide >= lines.L[1][1] - 1, `the slide begins under them: ${JSON.stringify(lines)}`);
    });
  } finally { b.close?.(); await s.stop(); await wait(200); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
