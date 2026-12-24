// A dashboard, the way through it as a person goes: made from a sheet with Turn into, a number changed in the sheet
// and seen on the dashboard, its words edited with the pencil, undo, comment on a figure, reply and resolve with its
// Undo, rename, every export, every row of the title menu once, duplicate, Delete and back from the Trash. Real mouse,
// keys, clipboard and downloads (test/journey-kit.mjs); each step checked on the page and on the server. Made-up numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a dashboard, the whole way through as a person goes", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const made = await J.reimport("loaves.csv", Buffer.from("Loaf,Count,Price\nRye,12,3.5\nSpelt,7,4\nWhite,20,2\n"), "Journey loaves");
    const sheet = { id: made.body.id, url: `/a/${made.body.id}` };
    const sid = Object.keys((await J.call(`/api/artifacts/${sheet.id}/sheet`)).sheets)[0];

    // the sheet's title menu: Turn into > Dashboard
    J.mark("turn the sheet into a dashboard");
    await J.open(sheet.url);
    const before = new Set((await J.call("/api/artifacts")).map((x) => x.id));
    await J.menu("Turn into", "Dashboard");
    const all = await J.server(() => J.call("/api/artifacts"), (l) => l.some((x) => !before.has(x.id) && x.type === "data"), "Turn into > Dashboard makes a dashboard");
    const a = all.find((x) => !before.has(x.id) && x.type === "data");
    a.url = `/a/${a.id}`;
    const page = async () => (await J.call(`/api/artifacts/${a.id}/dash`)).files?.["index.html"] || "";
    await J.open(a.url);
    // what the dashboard shows, read from its frame
    const shown = async () => (await J.frameTexts()).map((f) => f.text).join(" ");
    await J.until(`!!document.querySelector(".dx-frame")`, "the dashboard is drawn");
    await J.server(shown, (t) => /Count comes to 39/.test(t), "the dashboard says the sheet's total");

    // a number changed in the sheet shows on the dashboard
    J.mark("a number changed in the sheet");
    await J.open(sheet.url);
    await J.click(`document.querySelector(".sx-name")`, "the name box"); await J.key("meta+a"); await J.type("B4"); await J.key("Enter");
    await J.type("30\n");
    await J.server(async () => (await J.call(`/api/artifacts/${sheet.id}/sheet/values?sheet=${sid}&range=B4:B4`)).rows[0][0], (v) => String(v) === "30", "the sheet keeps the new number");
    await J.open(a.url);
    await J.server(shown, (t) => /Count comes to 49/.test(t), "the dashboard shows the sheet's new total");

    // the pencil: the heading's words edited, and Undo
    J.mark("edit words, undo");
    const pencil = `document.querySelector('button[aria-label="Edit words"]')`;
    await J.click(pencil, "the pencil");
    await J.wait(400);
    const head = await J.run(`(() => { const r = document.querySelector(".dx-frame").getBoundingClientRect(); return [r.left + 20 + 4, r.top + 36]; })()`);
    // the heading "Journey loaves" sits at the frame's top left: a click at its end, then words typed
    await J.clickAt([head[0] + 160, head[1]]);
    await J.wait(300);
    await J.key("End");
    await J.type(" this week", { delay: 40 });
    await J.wait(1200);
    await J.key("Escape");
    await J.server(page, (h) => h.includes("this week"), "words typed with the pencil are kept");
    await J.key("meta+z");
    await J.server(page, (h) => !h.includes("this week"), "Undo takes them back");
    // a dashboard has no Redo (viewer/dash.js history.canRedo is false, on main too): the words typed again, the
    // pencil taken up again if Escape put it down
    if (await J.run(`${pencil}.getAttribute("aria-pressed") !== "true"`)) await J.click(pencil, "the pencil again");
    await J.wait(400);
    await J.clickAt([head[0] + 160, head[1]]);
    await J.wait(300);
    await J.key("End");
    await J.type(" this week", { delay: 40 });
    await J.wait(1200);
    await J.key("Escape");
    await J.server(page, (h) => h.includes("this week"), "typed again, they are kept");
    await J.click(`document.querySelector('button[aria-label="Select"]')`, "the select tool");

    // comment on a figure: picked, then the comment button in the small bar
    J.mark("comment");
    const t = await J.commentFlow(a.id, async () => {
      const r = await J.run(`(() => { const r = document.querySelector(".dx-frame").getBoundingClientRect(); return [r.left + 60, r.top + 270]; })()`);
      await J.clickAt(r);
      await J.wait(400);
      // the small bar is drawn in the dashboard's frame: its Comment button, where it is on the screen
      const inFrame = await J.frameSpot(`document.querySelector('button[data-a="comment"]')`);
      assert.ok(inFrame, "picking a figure shows the small bar with Comment");
      const f = await J.run(`(() => { const r = document.querySelector(".dx-frame").getBoundingClientRect(); return [r.left, r.top]; })()`);
      await J.clickAt([f[0] + inFrame[0], f[1] + inFrame[1]]);
    }, { text: "Is thirty right for White?", reply: "Yes." });
    assert.ok(t.anchor, `the comment has a place (${JSON.stringify(t.anchor)})`);
    await J.key("Escape"); await J.key("Escape");

    J.mark("rename");
    await J.rename(a.id, "Journey dashboard renamed");

    J.mark("exports");
    const rows = await J.menuRows();
    const got = await J.exportsAll(rows, async (f) => { if (/\.html?$/i.test(f.name)) assert.match(f.bytes.toString("utf8"), /this week/, `${f.name} has the words`); });
    assert.ok(got.length >= 1, `the dashboard exports (${got.join(", ")})`);

    J.mark("menu rows");
    await J.menuPass(rows, a.url);
    assert.ok((await page()).includes("this week"), "after every menu row the dashboard still holds its words");

    J.mark("duplicate, trash");
    const copy = await J.duplicate(a.id);
    assert.ok(((await J.call(`/api/artifacts/${copy.id}/dash`)).files?.["index.html"] || "").includes("this week"), "the copy holds the words");
    await J.open(a.url);
    await J.trashAndBack(a.id, a.url);
    assert.ok((await page()).includes("this week"), "back from the Trash with its words");
  });
});
