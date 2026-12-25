// A picture tapped in a doc on a phone: its menu opens (describe it, its size, replace, delete), as a right click gives
// on a computer; with no right click and no keys nothing else offered them (viewer/doc-art-panel.js). And a line made a
// heading from the bar at the bottom, a table put under it. A real Chrome (test/journey-kit.mjs) as a phone with touch, made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";
import { writePng } from "../lib/png.mjs";

test("a picture tapped on a phone opens its menu: describe, size, replace, delete", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "doc", title: "Garden" });
    await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: "Words above the picture.\n\n![A map of the beds](assets/map.png)\n\nWords under it.\n" }, "PUT");
    await fetch(`${J.s.url}/api/artifacts/${a.id}/files/assets/map.png`, { method: "PUT", body: writePng(Buffer.alloc(300 * 200 * 4, 140), 300, 200) });
    await J.b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 0, mobile: true }, J.S);
    await J.b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, J.S);
    await J.open(a.url);
    await J.until(`!!document.querySelector(".doc-editor img")?.complete`, "the picture");
    const [x, y] = await J.run(`(() => { const i = document.querySelector(".doc-editor img"); i.scrollIntoView({ block: "center" }); const b = i.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
    await J.wait(300);
    await J.b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }, J.S);
    await J.wait(60);
    await J.b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, J.S);
    await J.until(`!!document.querySelector('.menu[role="menu"]')`, "its menu");
    const rows = await J.run(`[...document.querySelectorAll('.menu[role="menu"] [role^="menuitem"]')].map((r) => r.textContent.trim())`);
    for (const want of ["Describe the picture", "Size", "Delete"]) assert.ok(rows.some((r) => r.startsWith(want)), `${want} in ${rows.join(", ")}`);
    assert.equal(await J.run(`document.activeElement?.closest?.(".doc-editor") ? "editor" : "not"`), "not", "no keyboard brought up");
    // deleted from there: it says so, with an Undo in reach (a phone has no ⌘Z)
    await J.run(`[...document.querySelectorAll('.menu[role="menu"] [role^="menuitem"]')].find((r) => r.textContent.trim().startsWith("Delete")).click()`);
    await J.until(`!document.querySelector(".doc-editor img") && [...document.querySelectorAll(".toast")].some((t) => /Deleted/.test(t.textContent))`, "deleted, and said");
    await J.run(`[...document.querySelectorAll(".toast")].find((t) => /Deleted/.test(t.textContent)).querySelector("button").click()`);
    await J.until(`!!document.querySelector(".doc-editor img")`, "the picture back");
  }, { width: 390, height: 844 });
});

test("a line made a heading on a phone, from the bar at the bottom, and typing goes on in it", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "doc", title: "Camping" });
    await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: "Tent and stove.\n\nWho drives\n\nNoor takes five.\n" }, "PUT");
    await J.b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 520, deviceScaleFactor: 0, mobile: true }, J.S);
    await J.b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, J.S);
    await J.open(a.url);
    const tap = async (find, what) => {
      const [x, y] = await J.until(`(() => { const r = ${find}?.getBoundingClientRect(); return r?.width && [r.left + Math.min(40, r.width / 2), r.top + r.height / 2]; })()`, what);
      await J.b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }, J.S);
      await J.wait(60);
      await J.b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, J.S);
      await J.wait(300);
    };
    const row = (t) => `[...document.querySelectorAll('.menu [role^="menuitem"]')].find((r) => r.textContent.trim() === ${JSON.stringify(t)})`;
    await tap(`[...document.querySelectorAll(".doc-editor .blk")].find((x) => /Who drives/.test(x.textContent))`, "the line");
    await tap(`document.querySelector('.doc-dock button[aria-label="Lists"]')`, "the bar's lists and headings");
    assert.equal(await J.run(`${row("Body")}?.getAttribute("aria-checked")`), "true", "what the line is now is ticked");
    await tap(row("Heading 2"), "Heading 2");
    await J.key("End"); await J.type("?");
    await J.server(async () => (await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`)).markdown, (t) => /^## Who drives\?$/m.test(t), "the heading, with what was typed on");
    // a tap puts the caret in the middle of a line: a table goes under that line and doesn't cut it in two
    await tap(`[...document.querySelectorAll(".doc-editor .blk")].find((x) => /Noor takes/.test(x.textContent))`, "the last line");
    assert.ok(await J.run(`(() => { const s = getSelection(); return s.focusOffset > 0 && s.focusOffset < s.focusNode.data?.length; })()`), "the caret inside its words");
    await tap(`document.querySelector('.doc-dock button[aria-label="Table"]')`, "the bar's table");
    await J.type("Who");
    await J.server(async () => (await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`)).markdown, (t) => /^Noor takes five\.$/m.test(t) && t.indexOf("| Who") > t.indexOf("Noor takes five."), "the line whole, the table under it");
  }, { width: 390, height: 520 });
});
