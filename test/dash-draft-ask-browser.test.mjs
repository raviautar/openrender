// Another format for a dashboard, asked for by hand: the page says that an agent writes it, once told; the request reads as
// plain words in the chat and goes with the draft when that is discarded; a draft is there in another browser too. A press
// beside a chart's menu only closes the menu.
// A real Chrome, real mouse and keys (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a Letter is asked for in plain words, waits for the agent, and Discard takes the request back", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const made = await J.reimport("buns.csv", Buffer.from("Bun,Count\nCurrant,4\nCinnamon,6\nPlain,3\n"), "Sweet buns");
    const a = await J.call(`/api/artifacts/${made.body.id}/turn-into`, { to: "data" });
    await J.open(`/a/${a.id}`);
    await J.until(`!!document.querySelector(".dx-frame")`, "the dashboard is drawn");
    await J.server(async () => (await J.frameTexts()).map((f) => f.text).join(" "), (t) => t.includes("Sweet buns"), "its heading shows");
    const letter = async () => { if (!await J.run(`!!document.querySelector(".dx-formats")`)) await J.click(`document.querySelector("#dx-props")`, "Properties"); await J.click(`document.querySelector('[data-format="letter"]')`, "Letter"); };
    await J.click(`document.querySelector("#dx-props")`, "Properties");
    await J.until(`/your agent writes a draft/.test(document.querySelector(".dx-formats").previousElementSibling.textContent)`, "it says who writes it, before");
    // ... and under Turn into, where most people look first
    const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
    await J.click(`document.querySelector("#more-btn")`, "the ··· menu"); await J.click(row("Turn into"), "Turn into");
    await J.until(`!!${row("Letter")}`, "Letter is there");
    await J.shot("dash-turn-into");
    await J.click(row("Letter"), "Letter");
    await J.until(`/Draft: Letter.*waiting for your agent/.test(document.querySelector(".dx-draftbar:not([hidden])")?.textContent)`, "the bar says what it waits for");
    const said = await J.until(`document.querySelector("#chat-panel .chat-msg .bubble")?.textContent`, "the request is in the chat");
    assert.equal(said, "Remix this dashboard as a Letter. Nothing changes until I press Save.");
    const chats = async () => (await J.call(`/api/artifacts/${a.id}/comments`)).threads.filter((t) => t.kind === "chat"), asked = (await chats())[0].messages[0].text;
    assert.match(asked, /\(request: remix, format: letter, draft: drafts\/[\w-]+\)/, "the agent gets which draft it is");
    await J.shot("dash-letter-asked");

    // the same person in another browser: the draft is there too
    await J.run(`localStorage.clear()`);
    await J.open(`/a/${a.id}`);
    await J.until(`/Draft: Letter/.test(document.querySelector(".dx-draftbar:not([hidden])")?.textContent)`, "the draft is there in another browser");

    // asked again: one request, for the new draft
    await letter();
    await J.server(chats, (c) => c.length === 1 && c[0].messages[0].text !== asked, "the first request went with its draft");
    await J.click(`document.querySelector(".dx-discard")`, "Discard");
    await J.server(chats, (c) => c.length === 0, "Discard takes the request back");
    assert.equal(await J.run(`document.querySelector(".dx-draftbar").hidden`), true);

    // answered by the agent, it stays: that is a conversation
    await letter();
    const t = (await J.server(chats, (c) => c.length === 1, "asked a third time"))?.[0] || (await chats())[0];
    await J.call(`/api/artifacts/${a.id}/comments/${t.id}/messages`, { text: "On it", as: "agent", name: "Claude" });
    await J.click(`document.querySelector(".dx-discard")`, "Discard");
    await J.until(`document.querySelector(".dx-draftbar").hidden`, "the bar goes");
    await J.wait(500);
    assert.equal((await chats()).length, 1);
  });
});

test("a press beside a chart's menu closes the menu and opens nothing", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const made = await J.reimport("buns.csv", Buffer.from("Bun,Count\nCurrant,4\nCinnamon,6\nPlain,3\n"), "Sweet buns");
    const a = await J.call(`/api/artifacts/${made.body.id}/turn-into`, { to: "data" });
    await J.open(`/a/${a.id}`);
    await J.until(`!!document.querySelector(".dx-frame")`, "the dashboard is drawn");
    await J.server(async () => (await J.frameTexts()).map((f) => f.text).join(" "), (t) => t.includes("Sweet buns"), "its heading shows");
    const onPage = async (js) => { const f = await J.run(`(() => { const r = document.querySelector(".dx-frame").getBoundingClientRect(); return [r.left, r.top]; })()`), x = await J.frameSpot(js); assert.ok(x, js); return [f[0] + x[0], f[1] + x[1]]; };
    const lede = `document.querySelector("#lede b")`;
    await J.clickAt(await onPage(`document.querySelector('[data-draw="chart1"]')`), { button: "right" });
    await J.until(`!!document.querySelector(".menu")`, "its menu");
    await J.clickAt(await onPage(lede));
    await J.until(`!document.querySelector(".menu")`, "the menu closes");
    await J.wait(600);
    assert.equal(await J.run(`!!document.querySelector(".dx-panel:not([hidden]) .dx-title, .dx-view")`), false, "nothing opened beside the page");
    // the next press is for the sentence, and opens where it comes from
    await J.wait(300);
    await J.clickAt(await onPage(lede));
    await J.until(`!!document.querySelector(".dx-view")`, "a press of its own opens the source");
  });
});
