// A cell of a dashboard's table, clicked once: Sources opens beside the page, which makes the page narrower and draws its
// table again; the cell stays picked in the new drawing, with Comment and Ask agent by it (they went with the old one). And
// the number over the tallest column has room inside its drawing. A real Chrome, a real mouse (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("one click on a table's cell: Sources opens and the cell keeps its bar; the tallest column's number shows whole", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const made = await J.reimport("harvest.csv", Buffer.from("Month,Kilos\n2026-01-01,12\n2026-02-01,7\n2026-03-01,20\n2026-04-01,9\n"), "Harvest");
    const a = await J.call(`/api/artifacts/${made.body.id}/turn-into`, { to: "data" });
    await J.open(`/a/${a.id}`, 1500);
    const onPage = async (js) => { const f = await J.run(`(() => { const r = document.querySelector(".dx-frame").getBoundingClientRect(); return [r.left, r.top]; })()`), x = await J.frameSpot(js); assert.ok(x, js); return [f[0] + x[0], f[1] + x[1]]; };
    const cell = `[...document.querySelectorAll("tbody td")].find((td) => td.textContent.trim() === "7")`;
    await J.server(() => J.frameSpot(cell), (x) => !!x, "the table has February's 7");
    await J.clickAt(await onPage(cell));
    await J.until(`document.body.classList.contains("dx-panel-open")`, "Sources opens beside it");
    await J.wait(900);                                       // the page is drawn again at its new width
    assert.ok(await J.frameSpot(`document.querySelector('.oa-bar:not([hidden]) [data-a="ask"]')`), "Ask agent is still by the cell");
    assert.ok(await J.frameSpot(`(() => { const s = document.querySelector(".oa-sel:not([hidden])").getBoundingClientRect(), c = (${cell}).getBoundingClientRect(); return Math.abs(s.top + 2 - c.top) < 3 && Math.abs(s.left + 2 - c.left) < 3 ? document.querySelector(".oa-sel") : null; })()`), "the frame is on the cell as it is drawn now");
    // named after its own block, not the chart beside it that shows the same numbers; the code is folded
    assert.deepEqual(await J.run(`[document.querySelector(".dx-title").textContent, document.querySelector(".dx-field").textContent]`), ["Every row", "Kilos, 2026-02-01"]);
    // what it is worked out from is the sheet, by its name and its cells, not the calculation's own title once more
    await J.until(`/^Sheet “[^”]+”, A1:/.test(document.querySelector(".dx-inputs .dx-chip")?.textContent.trim())`, "the sheet, by its name");
    assert.deepEqual(await J.run(`[!!document.querySelector(".dx-how"), !!document.querySelector(".dx-how[open]")]`).then(([has, open]) => (has ? open : false)), false);
    const nums = `[...document.querySelectorAll("[data-draw] svg text")].filter((t) => t.textContent.trim() === "20")`;
    await J.server(() => J.frameSpot(`${nums}[0]`), (x) => !!x, "the chart's 20");
    assert.ok(await J.frameSpot(`${nums}.every((t) => t.getBoundingClientRect().top >= t.ownerSVGElement.getBoundingClientRect().top) ? ${nums}[0] : null`), "the number over the tallest column is inside the drawing, not cut off");
  }, { width: 1440, height: 900 });
});
