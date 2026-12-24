// A dashboard's chart shown another way by hand: picked, Show as on its bar, Line; ⌘Z takes it back; right-click on it
// opens the page's own menu (Show as, Full width, Source, Comment, Ask agent), not the browser's. It was Ask agent or
// nothing.
// A real Chrome, real mouse and keys (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a dashboard's chart: Show as Line by hand, one Undo; right-click opens the page's menu for it", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const made = await J.reimport("buns.csv", Buffer.from("Bun,Count\nCurrant,4\nCinnamon,6\nPlain,3\n"), "Sweet buns");
    const a = await J.call(`/api/artifacts/${made.body.id}/turn-into`, { to: "data" });
    const page = async () => (await J.call(`/api/artifacts/${a.id}/dash`)).files?.["index.html"] || "";
    const kindOf = async () => (/dash\.draw\("chart1"[^\n]*"type":"(\w+)"/.exec(await page()) || [])[1];
    await J.open(`/a/${a.id}`);
    await J.until(`!!document.querySelector(".dx-frame")`, "the dashboard is drawn");
    await J.server(async () => (await J.frameTexts()).map((f) => f.text).join(" "), (t) => t.includes("Sweet buns"), "its heading shows");
    assert.equal(await kindOf(), "bars", "the chart starts as bars");
    const onPage = async (js) => { const f = await J.run(`(() => { const r = document.querySelector(".dx-frame").getBoundingClientRect(); return [r.left, r.top]; })()`), x = await J.frameSpot(js); assert.ok(x, js); return [f[0] + x[0], f[1] + x[1]]; };
    const menuRow = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;

    // picked: its bar has Show as
    await J.clickAt(await onPage(`document.querySelector('[data-draw="chart1"]')`));
    await J.server(() => J.frameSpot(`document.querySelector('.oa-bar:not([hidden]) [data-a="kind"]')`), (x) => !!x, "the chart's bar has Show as");
    await J.clickAt(await onPage(`document.querySelector('.oa-bar:not([hidden]) [data-a="kind"]')`));
    await J.click(menuRow("Line"), "Line in Show as");
    await J.server(kindOf, (k) => k === "line", "the chart is a line now, on the server");
    await J.toast(/Shown as line/, "a line says so");
    await J.server(async () => (await J.frameTexts()).map((f) => f.text).join(" "), (t) => t.includes("Cinnamon"), "the dashboard is drawn again");

    await J.shot("dash-kind-line");
    // one Undo takes it back
    await J.key("meta+z");
    await J.server(kindOf, (k) => k === "bars", "⌘Z takes it back to bars");

    // right-click on the chart: the page's own menu for it
    await J.wait(800);
    await J.clickAt(await onPage(`document.querySelector('[data-draw="chart1"]')`), { button: "right" });
    await J.until(`!!(${menuRow("Show as")}) && !!(${menuRow("Comment")}) && !!(${menuRow("Ask agent")})`, "right-click opens Show as, Comment and Ask agent");

    // Full width, from the same menu: the chart's card across the whole row, one Undo
    const wide = async () => /<section\b[^>]*\bid="chart1"[^>]*grid-column:1\/-1/.test(await page());
    await J.click(menuRow("Full width"), "Full width");
    await J.server(wide, (w) => w, "the card is across the whole width, on the server");
    await J.toast(/Across the whole width/, "a line says so");
    await J.wait(800);
    await J.key("meta+z");
    await J.server(wide, (w) => !w, "⌘Z puts it back beside the others");
  });
});
