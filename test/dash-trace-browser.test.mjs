// A number on a dashboard made from a sheet, pressed: the panel beside it names the cells it comes from and shows their
// rows; "Show in the sheet" opens the sheet with those cells lit up. A number in no data says so. A real Chrome, a real
// mouse (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a press on a dashboard's number names its cells, and shows them in the sheet", { skip, timeout: 120000 }, () => journey(async (J) => {
  const made = await J.reimport("orders.csv", Buffer.from("Order,Date,Product,Status,Amount\nO-1,2026-01-04,Mug,Shipped,120\nO-2,2026-01-19,Bowl,Open,45\nO-3,2026-02-03,Mug,Shipped,310\nO-4,2026-02-14,Vase,Open,80\nO-5,2026-03-02,Bowl,Shipped,95\nO-6,2026-03-20,Mug,Shipped,50\n"), "Shop orders");
  const a = await J.call(`/api/artifacts/${made.body.id}/turn-into`, { to: "data" });
  // (the part that names them comes after the page's first look: here only once the first number is pressed)
  const held = [], off = J.b.on((e) => { if (e.method === "Fetch.requestPaused" && e.sessionId === J.S) held.push(e.params.requestId); });
  await J.b.send("Network.setCacheDisabled", { cacheDisabled: true }, J.S);
  await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/viewer/dash-cells.js*" }] }, J.S);
  await J.open(`/a/${a.id}`, 1500);
  const press = async (js) => {
    await J.server(() => J.frameSpot(js), (x) => !!x, js);
    const f = await J.run(`(() => { const r = document.querySelector(".dx-frame").getBoundingClientRect(); return [r.left, r.top]; })()`), x = await J.frameSpot(js);
    await J.clickAt([f[0] + x[0], f[1] + x[1]]);
    if (held.length) {
      await J.until(`/Comes from\\s+Looking up its cells…/.test(document.querySelector(".dx-cells")?.innerText || "")`, "it says that it is looking them up");
      off(); held.length = 0; await J.b.send("Fetch.disable", {}, J.S);
    }
    await J.until(`document.querySelector(".dx-cells") && !/Looking up/.test(document.querySelector(".dx-cells").innerText)`, "the cells it comes from");
    return J.run(`document.querySelector(".dx-cells").innerText.replace(/\\s+/g, " ")`);
  };
  // 45 + 80, the two open ones: what the sentence at the top says of them
  const open = await press(`[...document.querySelectorAll("#todo span")].find((e) => e.textContent === "125")`);
  assert.match(open, /E3, E5/); assert.match(open, /O-2/); assert.match(open, /O-4/); assert.doesNotMatch(open, /O-1\\b/);
  // a part of a bar: what Bowl came to in March
  await J.run(`document.querySelector(".dx-panel .dp-close").click()`); await J.wait(500);
  const bar = await press(`[...document.querySelectorAll("[data-draw^=chart] rect")].find((r) => /Mar 2026, Bowl/.test(r.textContent))`);
  assert.match(bar, /\bE6\b/); assert.match(bar, /O-5/); assert.doesNotMatch(bar, /O-2\b/);
  // it opens in a tab of its own; followed here in this one
  const to = await J.run(`[...document.querySelectorAll(".dx-cells a")].find((x) => /Show in the sheet/.test(x.textContent)).getAttribute("href")`);
  await J.open(to, 1200);
  await J.until(`document.querySelectorAll(".sx-tour-lit > *").length > 0`, "its cells are lit up");
  assert.match(await J.run(`document.querySelector(".sx-tour").innerText.replace(/\\s+/g, " ")`), /95/);
}, { width: 1440, height: 900 }));
