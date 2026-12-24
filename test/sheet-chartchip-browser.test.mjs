// The "N charts" chip of a tab whose charts are out of sight sits low on the right of the grid, clear of the rows a
// tab's words start in (at the top it lay over the header row, on a phone over the data), and still takes you to the
// chart. A real Chrome, real mouse (test/journey-kit.mjs), 390 and 1440 wide.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

for (const [w, h] of [[390, 844], [1440, 900]]) {
  test(`the charts chip leaves the top rows in sight, ${w} wide`, { skip, timeout: 90000 }, async () => {
    await journey(async (J) => {
      const a = await J.call("/api/artifacts", { type: "sheet", title: "Chip sheet" });
      await J.call(`/api/artifacts/${a.id}/sheet/ops`, { ops: [
        { op: "cells.set", sheet: "s1", at: "A1", values: [["Loaf", "Mon", "Tue", "Avg"], ["Rye", 12, 9, 10], ["Spelt", 7, 11, 9], ["Oat", 5, 6, 5]] },
        { op: "chart.add", type: "column", range: "A1:B4", at: "Z60", id: "c1" }] });
      await J.open(a.url);
      await J.until(`!!document.querySelector(".sx-chartchip:not([hidden])")`, "the chip says the tab has a chart out of sight");
      const box = JSON.parse(await J.run(`JSON.stringify((() => { const c = document.querySelector(".sx-chartchip").getBoundingClientRect(), g = document.querySelector(".sx-chartchip").parentElement.getBoundingClientRect(); return { top: c.top, bottom: c.bottom, right: c.right, gTop: g.top, gBottom: g.bottom, gRight: g.right, w: c.width }; })())`));
      assert.ok(box.w > 0 && box.bottom <= box.gBottom && box.right <= box.gRight + 1, `inside the grid: ${JSON.stringify(box)}`);
      assert.ok(box.top > box.gTop + (box.gBottom - box.gTop) / 2, `in the lower half, clear of the first rows: ${JSON.stringify(box)}`);
      await J.click(`document.querySelector(".sx-chartchip")`, "the chip");
      await J.until(`document.querySelector(".sx-chartchip")?.hidden`, "a click brings the chart into sight (the chip goes)");
    }, { width: w, height: h });
  });
}
