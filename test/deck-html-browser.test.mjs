// The deck as one web page, from the ··· menu to a double click on the file, in a real Chrome with the network off: it
// fits the window, goes on by keys, clicks, a link and a finger, and #2 opens the second slide (viewer/standalone-deck.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { journey, skip } from "./journey-kit.mjs";

const slide = (body) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8">\n<link rel="stylesheet" href="./theme.css">\n<script src="./support.js"></script>\n</head>\n<body class="slide">${body}</body></html>`;

test("Export, Web page: the file plays by itself", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const id = (await J.call("/api/artifacts", { type: "slides", title: "Harvest" })).id, at = `/api/artifacts/${id}`;
    const had = (await J.call(`${at}/deck`)).deck.slides.map((s) => ({ op: "slide.remove", slide: s.id }));
    const r = await J.call(`${at}/deck/ops`, { ops: [
      { op: "slide.add", id: "one", html: slide('<h1 class="t-display" style="position:absolute;left:0;top:0;margin:0">Beans</h1>'), notes: "quietly" },
      { op: "slide.add", id: "two", html: slide('<h1 class="t-display">Prices</h1><a href="#slide-one" style="position:absolute;left:700px;top:500px;width:520px;height:120px;font-size:90px">Back to beans</a>'), transition: "push" },
      { op: "slide.add", id: "three", html: slide('<h1 class="t-display">Thanks</h1><p data-oa-placeholder="Add a line"></p>'), transition: "fade" }, ...had] });
    assert.ok(!r.error, JSON.stringify(r).slice(0, 200));
    await J.open(`/a/${id}`, 1200);
    const file = await J.download(() => J.menu("Export", "Web page (.html)"));
    const f = typeof file === "string" ? file : file.path || path.join(J.downloads, file.name);
    assert.match(path.basename(f), /^Harvest.*\.html$/);
    assert.ok(fs.statSync(f).size > 20000);

    await J.b.send("Network.enable", {}, J.S);
    await J.b.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }, J.S);
    const go = async (hash = "") => { await J.b.load(J.S, `file://${encodeURI(f)}${hash}`, { settle: 300 }); };
    const count = (n) => J.until(`document.querySelector(".count")?.textContent === ${JSON.stringify(n)} && document.querySelectorAll(".slide.on").length === 1 && document.querySelector(".slide.on").title`, `at ${n}`);
    await go();
    assert.equal(await count("1 / 3"), "Beans");
    assert.deepEqual(await J.run(`(() => { const b = document.querySelector(".box").getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height) <= innerHeight, Math.round(b.left)]; })()`), [1440, true, 0], "as wide as the window");
    assert.ok((await J.frameTexts()).some((t) => t.text.includes("Beans")), "the words are drawn");
    await J.key("ArrowRight"); assert.equal(await count("2 / 3"), "Prices");
    await J.key("ArrowRight"); assert.equal(await count("3 / 3"), "Thanks");
    await J.wait(700);
    assert.ok(!(await J.frameTexts()).some((t) => t.text.includes("Add a line")), "an empty place of a layout isn't shown");
    await J.clickAt([100, 450]); assert.equal(await count("2 / 3"), "Prices");
    await J.wait(900);
    // the link on the slide: 1920 wide in 1440, so its middle is at 960 * 0.75
    const top = await J.run(`document.querySelector(".box").getBoundingClientRect().top`);
    await J.clickAt([960 * 0.75, top + 555 * 0.75]);
    assert.equal(await count("1 / 3"), "Beans");
    await go("#2"); assert.equal(await count("2 / 3"), "Prices");
    // a phone: it fits its width, and a swipe goes on
    await J.b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, J.S);
    await J.b.send("Emulation.setTouchEmulationEnabled", { enabled: true }, J.S);
    await go(); await count("1 / 3");
    assert.equal(await J.run(`Math.round(document.querySelector(".box").getBoundingClientRect().width)`), 390);
    const touch = (type, x) => J.b.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: 420 }] }, J.S);
    await touch("touchStart", 300); await touch("touchMove", 200); await touch("touchMove", 90); await touch("touchEnd");
    assert.equal(await count("2 / 3"), "Prices");
    await J.b.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, J.S);
  });
});
