// A dashboard's words edited with the pencil: Undo, then Redo by ⇧⌘Z and by the title menu, each kept on the server.
// Its comments: Return sends a comment and a reply, Shift+Return is a new line in them, as in every other kind.
// A real Chrome, real keys and mouse (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a dashboard's edited words come back with Redo; Return sends a comment, Shift+Return is a new line", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const made = await J.reimport("rolls.csv", Buffer.from("Roll,Count\nPoppy,4\nSesame,6\n"), "Bread rolls");
    const a = await J.call(`/api/artifacts/${made.body.id}/turn-into`, { to: "data" });
    const url = `/a/${a.id}`;
    const page = async () => (await J.call(`/api/artifacts/${a.id}/dash`)).files?.["index.html"] || "";
    // what the dashboard shows: a person sees the change before pressing the next key (the frame is drawn again)
    const shows = async (yes, what) => J.server(async () => (await J.frameTexts()).map((f) => f.text).join(" ").includes("Bread rolls today"), (v) => v === yes, what);
    await J.open(url);
    await J.until(`!!document.querySelector(".dx-frame")`, "the dashboard is drawn");
    await J.server(async () => (await J.frameTexts()).map((f) => f.text).join(" "), (t) => t.includes("Bread rolls"), "its heading shows");

    // the heading's words, edited with the pencil
    await J.click(`document.querySelector('button[aria-label="Edit words"]')`, "the pencil");
    await J.wait(400);
    // a spot in the dashboard's frame, on the page
    const onPage = async (js) => { const f = await J.run(`(() => { const r = document.querySelector(".dx-frame").getBoundingClientRect(); return [r.left, r.top]; })()`), x = await J.frameSpot(js); assert.ok(x, js); return [f[0] + x[0], f[1] + x[1]]; };
    const at = await onPage(`[...document.querySelectorAll("h1, h2")].find((h) => h.textContent.includes("Bread rolls"))`);
    await J.clickAt(at);
    await J.wait(300);
    await J.key("End");
    await J.type(" today", { delay: 40 });
    await J.key("Enter");      // Return saves the words
    await J.server(page, (h) => h.includes("Bread rolls today"), "the pencil's words are kept");
    await J.key("Escape");
    await J.key("meta+z");
    await J.server(page, (h) => !h.includes("Bread rolls today"), "Undo takes them back");
    await shows(false, "the page shows it");
    await J.key("meta+shift+z");
    await J.server(page, (h) => h.includes("Bread rolls today"), "⇧⌘Z puts them back");
    await shows(true, "the page shows it");
    await J.key("meta+z");
    await J.server(page, (h) => !h.includes("Bread rolls today"), "Undo again");
    await shows(false, "the page shows it");
    // A key pressed in the frame that is just giving way to the new one is heard: that frame sends keys (F13, which do
    // nothing) until it is told to go, the second "save" it gets, and the page is busy for a moment as the new one is ready.
    await J.run(`(() => { window.HEARD = 0; window.LOST = 0;
      addEventListener("message", (e) => { const m = e.data; if (m?.t === "key" && m.key === "F13") { if (e.source) HEARD++; else LOST++; } if (m?.t === "ready") for (const end = performance.now() + 200; performance.now() < end;); }, true); return true; })()`);
    await J.frameSpot(`(() => { if (document.visibilityState !== "visible") return null; let saves = 0; const t = setInterval(() => parent.postMessage({ oa: "dash", t: "key", key: "F13" }, "*"), 2); addEventListener("message", (e) => { if (e.data?.t === "save" && ++saves === 2) clearInterval(t); }); return document.body; })()`);
    await J.key("meta+shift+z");
    await J.server(page, (h) => h.includes("Bread rolls today"), "⇧⌘Z once more");
    await J.until(`document.querySelectorAll(".dx-frame").length === 1 && HEARD > 0`, "keys came from the frame");
    await J.wait(500);
    assert.equal(await J.run("LOST"), 0, "keys pressed in the frame that was going and not heard");
    await J.key("meta+z");
    await J.server(page, (h) => !h.includes("Bread rolls today"), "and Undo from the new one");
    await shows(false, "the page shows it");
    await J.menu("Edit", "Redo");
    await J.server(page, (h) => h.includes("Bread rolls today"), "the menu's Redo puts them back");
    await shows(true, "the page shows it");

    // a comment with two lines, sent with Return; a reply sent with Return
    await J.click(`document.querySelector('button[aria-label="Select"]')`, "the select tool");
    await J.clickAt(at);
    await J.wait(400);
    await J.clickAt(await onPage(`document.querySelector('button[data-a="comment"]')`));
    await J.until(`document.activeElement?.matches(".mc-card textarea, textarea")`, "the comment box opens");
    await J.type("Two lines");
    await J.key("shift+Enter");
    await J.type("here");
    const threads = async () => (await J.call(`/api/artifacts/${a.id}/comments`)).threads;
    assert.equal((await threads()).length, 0, "Shift+Return sends nothing");
    await J.key("Enter");
    await J.server(threads, (l) => l.length === 1 && l[0].messages[0].text === "Two lines\nhere", "Return sends the comment, its new line kept");
    await J.wait(1000);
    await J.click(`[...document.querySelectorAll('textarea[placeholder="Reply"]')].find((x) => x.offsetParent)`, "the reply box");
    await J.type("Yes");
    await J.key("Enter");
    await J.server(threads, (l) => l[0].messages.length === 2 && l[0].messages[1].text === "Yes", "Return sends the reply");
  });
});
