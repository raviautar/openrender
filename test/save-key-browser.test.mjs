// ⌘S on a dashboard (inside its page too), an animation, a code render's preview and a design system: one line says it
// is saved as it is made, and Chrome's "Save page as" (a copy of the app's page, not of the render) isn't opened. The
// Code editor keeps its own Save. A real Chrome, real keys and mouse (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("⌘S says the work is saved as it is made, on a dashboard, an animation, a code render and a design system", { skip, timeout: 150000 }, async () => {
  await journey(async (J) => {
    // after the page's own listeners: whether ⌘S was taken (Chrome's Save page as, when it isn't)
    const watch = () => J.run(`(window.__taken = null, addEventListener("keydown", (e) => { if (e.key === "s") window.__taken = e.defaultPrevented; }), 1)`);
    const saveSays = async (what) => {
      await J.run(`document.querySelectorAll(".toast").forEach((t) => t.remove()), 1`);
      await J.key("meta+s");
      await J.toast(/^Saved\. Changes are saved as you make them/, `${what}: ⌘S says it is saved`);
    };

    // a dashboard, with the focus inside its page
    const made = await J.reimport("buns.csv", Buffer.from("Bun,Count\nCurrant,4\nCinnamon,6\n"), "Sweet buns");
    const d = await J.call(`/api/artifacts/${made.body.id}/turn-into`, { to: "data" });
    await J.open(`/a/${d.id}`);
    await J.until(`!!document.querySelector(".dx-frame")`, "the dashboard is drawn");
    await J.server(async () => (await J.frameTexts()).map((f) => f.text).join(" "), (t) => t.includes("Sweet buns"), "its heading shows");
    const f = await J.run(`(() => { const r = document.querySelector(".dx-frame").getBoundingClientRect(); return [r.left, r.top]; })()`), x = await J.frameSpot(`document.querySelector("h1")`);
    await J.clickAt([f[0] + x[0], f[1] + x[1]]);
    await J.wait(300);
    assert.equal(await J.run(`document.activeElement?.className`), "dx-frame", "the focus is in the dashboard's page");
    await saveSays("a dashboard");

    // an animation
    const m = await J.call("/api/artifacts", { type: "motion", title: "Save motion" });
    await J.open(m.url);
    await J.until(`!!document.querySelector(".mo-paper")`, "the animation is shown");
    await watch();
    await saveSays("an animation");
    assert.equal(await J.run("window.__taken"), true, "Chrome's Save page as isn't opened");

    // a code render: the preview says it; the editor saves on its own
    const c = await J.call("/api/artifacts", { type: "code", kind: "html", title: "Save code" });
    const now = await J.call(`/api/artifacts/${c.id}/code`);
    await J.call(`/api/artifacts/${c.id}/code`, { text: "<!doctype html><h1>Rolls</h1>\n", base: now.hash }, "PUT");
    await J.open(c.url);
    await J.until(`!!document.querySelector("iframe")`, "the render is shown");
    await watch();
    await saveSays("a code render");
    assert.equal(await J.run("window.__taken"), true, "Chrome's Save page as isn't opened");

    // a design system
    const s = await J.call("/api/artifacts", { type: "ds", title: "Save look" });
    await J.open(s.url);
    await J.until(`!!document.querySelector('[data-sec="colors"]')`, "the design system");
    await watch();
    await saveSays("a design system");
    assert.equal(await J.run("window.__taken"), true, "Chrome's Save page as isn't opened");
  });
});
