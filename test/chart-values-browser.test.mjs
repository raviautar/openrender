// "Values on the chart", ticked by hand where a chart is edited: the panel under a doc's chart, a slide's chart editor and
// a sheet chart's settings. Each writes the values on the drawn chart and keeps it; one Undo takes it back. Needs Chrome
// (skipped without it). Made-up numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { drawTag, chartTags } from "../viewer/chart-from.js";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("ticked in a doc, on a slide and in a sheet: the values stand on the chart, and are kept", { skip, timeout: 180000 }, async () => {
  const s = await startServer({ watch: false, browser: null }), dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-chart-values-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const { targetId } = await b.send("Target.createTarget", { url: "about:blank" }), { sessionId } = await b.send("Target.attachToTarget", { targetId, flatten: true });
    await b.send("Emulation.setDeviceMetricsOverride", { width: 1360, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
    const run = async (expression) => { const r = await b.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    const until = async (f, what) => { let last = null; for (const end = Date.now() + 25000; Date.now() < end; await wait(120)) { try { const v = await f(); if (v) return v; } catch (e) { last = e; } } throw new Error(`never: ${what}${last ? ` (${last.message})` : ""}`); };
    const open = async (id) => { await b.send("Page.navigate", { url: `${s.url}/a/${id}` }, sessionId); await wait(800); };
    const click = async (sel, n = 1) => {
      const place = () => run(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return r.width ? [r.x + r.width / 2, r.y + r.height / 2] : null; })()`);
      // where it stays: a panel is placed a moment after it opens
      const at = await until(async () => { const a = await place(); await wait(80); const b = await place(); return a && b && a[0] === b[0] && a[1] === b[1] ? b : null; }, sel);
      for (let i = 1; i <= n; i++) for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: i }, sessionId);
    };

    // a doc: double-click the chart, tick, and its text has the setting
    const doc = await post("/api/artifacts", { type: "doc", title: "Orders" }), url = `${s.url}/api/artifacts/${doc.id}/doc`;
    const text = async () => (await (await fetch(`${url}/tabs/t1`)).json()).markdown;
    await fetch(`${url}/tabs/t1`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ markdown: "Orders so far.\n\n```chart\ntype: bar\nid: abc234\n\nMonth,2026\nJan,121\nFeb,93\n```\n" }) });
    const page = () => run(`[...document.querySelectorAll(".doc-blocks svg text")].map((t) => t.textContent).join("|")`);
    await open(doc.id);
    await until(async () => /Jan/.test(await page()), "the chart in the doc");
    assert.doesNotMatch(await page(), /121/);
    await click(".doc-blocks .blk svg", 2);
    await click('.art-panel [data-check="values"]');
    await until(async () => /121\|93/.test(await page()), "the values on the doc's chart");
    await until(async () => /values: yes/.test(await text()), "kept in the doc");
    // a click on a number picks it whole: what is typed takes its place (8 on 93 made 893, or 938)
    await click('.art-panel input[data-r="2"][data-c="1"]');
    await b.send("Input.insertText", { text: "88" }, sessionId);
    await until(async () => /Feb,88\n/.test(await text()), "93 is 88 now");

    // a slide: Edit chart, tick, Done
    const deck = await post("/api/artifacts", { type: "slides", title: "Path" });
    await post(`/api/artifacts/${deck.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", html: `<h2 class="t-h2">More</h2>${drawTag('width="1600" height="700" style="position: absolute; left: 160px; top: 260px"', { type: "bar", title: "", labels: ["2016", "2026"], series: [{ name: "Walkers", values: [41, 640] }] }, {})}` }] });
    const slide = async () => chartTags(await (await fetch(`${s.url}/api/artifacts/${deck.id}/files/project/slide-one.html`, { cache: "no-store" })).text())[0].spec;
    await open(deck.id);
    const frame = await until(() => run(`(() => { const f = [...document.querySelectorAll("iframe")].find((x) => /slide-one/.test(x.src) && x.getBoundingClientRect().width > 500); if (!f) return null; const r = f.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height * 0.6]; })()`), "the slide");
    await wait(1200);
    for (const n of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x: frame[0], y: frame[1], button: "left", clickCount: n }, sessionId);
    await until(async () => { if (await run(`!!document.querySelector("dialog.chart-edit")`)) return true; for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x: frame[0], y: frame[1], button: "left", clickCount: 2 }, sessionId); await wait(500); return false; }, "the chart editor");
    await click('dialog.chart-edit input[name="values"]');
    await until(() => run(`[...document.querySelectorAll("dialog.chart-edit .ce-look text")].some((t) => t.textContent === "640")`), "seen in the editor");
    assert.equal(await run(`document.querySelectorAll("dialog.chart-edit").length`), 1, "one editor, however often it was pressed for");
    await click('dialog.chart-edit input[data-r="1"][data-c="1"]');
    await b.send("Input.insertText", { text: "655" }, sessionId);
    await until(() => run(`document.querySelector('dialog.chart-edit input[data-r="1"][data-c="1"]').value === "655"`), "655 takes the number's place");
    await click('dialog.chart-edit [data-a="done"]');
    await until(async () => (await slide()).values === true, "kept on the slide");

    // a sheet: the chart's settings
    const sheet = await post("/api/artifacts", { type: "sheet", title: "Counts" });
    await post(`/api/artifacts/${sheet.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Year", "Walkers"], ["2016", 41], ["2026", 640]] }, { op: "chart.add", type: "bar", range: "A1:B3", at: "D2", w: 420, h: 260, id: "c1" }] });
    await open(sheet.id);
    const inChart = () => run(`[...document.querySelectorAll(".sx-chart-svg text")].map((t) => t.textContent).join("|")`);
    await until(async () => /2026/.test(await inChart()), "the chart in the sheet");
    await run(`document.querySelector('[data-c="settings"]').click()`);
    await click('.sx-chartset [name="values"]');
    await until(async () => /41\|640/.test(await inChart()), "the values on the sheet's chart");
    assert.equal((await (await fetch(`${s.url}/api/artifacts/${sheet.id}/sheet`)).json()).sheets?.s1?.charts?.[0]?.values ?? true, true);
    if (process.env.SHOT) for (const [id, f] of [[doc.id, "doc"], [deck.id, "deck"], [sheet.id, "sheet"]]) { await open(id); await wait(2500); if (id === sheet.id) { await run(`document.querySelector('[data-c="settings"]').click()`); await wait(300); } if (id === doc.id) { await click(".doc-blocks .blk svg", 2); await wait(600); } const r = await b.send("Page.captureScreenshot", { format: "jpeg", quality: 80 }, sessionId); fs.writeFileSync(`${process.env.SHOT}/values-${f}.jpg`, Buffer.from(r.data, "base64")); }
  } catch (e) {
    if (process.env.SHOT) { const { targetInfos } = await b.send("Target.getTargets"), t = targetInfos.find((x) => x.url.startsWith(s.url)), { sessionId } = await b.send("Target.attachToTarget", { targetId: t.targetId, flatten: true }); fs.writeFileSync(`${process.env.SHOT}/values-failed.jpg`, Buffer.from((await b.send("Page.captureScreenshot", { format: "jpeg" }, sessionId)).data, "base64")); }
    throw e;
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
});
