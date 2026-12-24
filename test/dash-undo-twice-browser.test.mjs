// A dashboard's words edited twice with the pencil, then ⌘Z twice and ⇧⌘Z twice, the focus left where the clicks put
// it: each key takes back or puts back one edit. After the first Undo the page is drawn again with the focus in its
// words, where the frame kept ⌘Z for typing nobody did. A real Chrome, real keys and mouse (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a dashboard: two edits with the pencil, two Undos and two Redos by keys, each one step; the pencil on words drawn from the numbers says so", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const made = await J.reimport("buns.csv", Buffer.from("Bun,Count\nCurrant,4\nCinnamon,6\n"), "Sweet buns");
    const a = await J.call(`/api/artifacts/${made.body.id}/turn-into`, { to: "data" });
    const page = async () => (await J.call(`/api/artifacts/${a.id}/dash`)).files?.["index.html"] || "";
    const heading = async () => (/<h1[^>]*>([^<]*)/.exec(await page()) || [])[1] || "";
    await J.open(`/a/${a.id}`);
    await J.until(`!!document.querySelector(".dx-frame")`, "the dashboard is drawn");
    await J.server(async () => (await J.frameTexts()).map((f) => f.text).join(" "), (t) => t.includes("Sweet buns"), "its heading shows");
    const onPage = async (js) => { const f = await J.run(`(() => { const r = document.querySelector(".dx-frame").getBoundingClientRect(); return [r.left, r.top]; })()`), x = await J.frameSpot(js); assert.ok(x, js); return [f[0] + x[0], f[1] + x[1]]; };
    const edit = async (words) => {
      await J.click(`document.querySelector('button[aria-label="Edit words"]')`, "the pencil");
      await J.wait(400);
      await J.clickAt(await onPage(`document.querySelector("h1")`));
      await J.wait(300);
      await J.key("End");
      await J.type(words, { delay: 30 });
      await J.key("Enter");
    };
    await edit(" today");
    await J.server(heading, (h) => h === "Sweet buns today", "the first edit is kept");
    await edit(" and tomorrow");
    await J.server(heading, (h) => h === "Sweet buns today and tomorrow", "the second edit is kept");
    await J.key("meta+z");
    await J.server(heading, (h) => h === "Sweet buns today", "⌘Z takes back the second edit");
    await J.wait(800);
    await J.key("meta+z");
    await J.server(heading, (h) => h === "Sweet buns", "⌘Z again takes back the first");
    await J.wait(800);
    await J.key("meta+shift+z");
    await J.server(heading, (h) => h === "Sweet buns today", "⇧⌘Z puts back the first");
    await J.wait(800);
    await J.key("meta+shift+z");
    await J.server(heading, (h) => h === "Sweet buns today and tomorrow", "⇧⌘Z again puts back the second");

    // the pencil on the sentence the page writes from the numbers: the bar says typing won't change it, and offers the agent
    if ((await J.run(`document.querySelector('button[aria-label="Edit words"]').getAttribute("aria-pressed")`)) !== "true") await J.click(`document.querySelector('button[aria-label="Edit words"]')`, "the pencil");
    await J.wait(1500);
    await J.clickAt(await onPage(`document.querySelector("#lede[data-draw], #lede [data-draw]")`));
    await J.wait(500);
    await J.server(async () => !!(await J.frameSpot(`[...document.querySelectorAll(".oa-bar:not([hidden]) .oa-said")].find((x) => x.textContent === "These words follow the numbers")`)), (v) => v, "the bar says these words follow the numbers");
    assert.ok(await J.frameSpot(`document.querySelector(".oa-bar:not([hidden]) button[data-a=ask]")`), "and offers Ask agent");
  });
});
