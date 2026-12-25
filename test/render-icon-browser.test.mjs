// A render's own icon, picked on its page: the mark beside the title opens a box of emoji, a word finds one, Return takes
// it; the browser's tab, the title bar, a reload, the home page's card and list and the palette show it, Undo and the
// kind's own bring the mark back; an agent's change shows on the open page. On a phone from the ··· menu. Real mouse and
// keys in a real Chrome (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const mark = `document.querySelector("#type-mark")`;
const tab = `decodeURIComponent(document.querySelector('link[rel="icon"]').href)`;

test("the mark beside the title picks an icon: tab, bar, home, palette, Undo, and an agent's change", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const id = (await J.call("/api/artifacts", { type: "doc", title: "Trip" })).id, icon = async () => (await J.call(`/api/artifacts/${id}`)).icon || null;
    await J.open(`/a/${id}`, 1200);
    assert.match(await J.run(tab), /<path|<rect/, "its kind's mark to begin with");
    await J.click(mark, "the mark beside the title");
    await J.until(`document.activeElement?.closest(".icon-pick") && (n => n >= 40 && n < 80)(document.querySelectorAll(".ip-grid button").length)`, "the box opens with the caret in it and the emoji that fit work");
    await J.type("rocket");
    await J.until(`document.querySelector(".ip-grid button").dataset.ch === "🚀"`, "a word finds it");
    await J.key("Enter");
    await J.until(`${mark}.textContent === "🚀" && ${tab}.includes(">🚀<")`, "the bar and the browser's tab show it");
    assert.equal(await icon(), "🚀");
    assert.equal(await J.run(`document.querySelector("dialog[open]")`), null);
    await J.toastAction(/has the icon/, "Undo in the line that says it");
    await J.until(`!!${mark}.querySelector("svg") && !${tab}.includes("🚀")`, "Undo brings the mark back");
    assert.equal(await icon(), null);

    // by the arrows, and a word nothing has; Escape changes nothing
    await J.menu("Icon…");
    await J.type("qqqq");
    await J.until(`/No emoji for “qqqq”/.test(document.querySelector(".ip-none").textContent)`, "it says when nothing is found");
    await J.key("Enter");
    assert.equal(await J.run(`!!document.querySelector(".icon-pick[open]")`), true, "Return with nothing found leaves the box open");
    await J.key("Escape");
    await J.until(`!document.querySelector(".icon-pick")`, "Escape closes it");
    assert.equal(await icon(), null);
    await J.click(mark, "the mark again");
    await J.type("map");
    const second = await J.until(`document.querySelectorAll(".ip-grid button")[1]?.dataset.ch`, "more than one for map");
    await J.key("ArrowDown"); await J.key("ArrowRight"); await J.key("Enter");
    await J.until(`${mark}.textContent === ${JSON.stringify(second)}`, "the arrows pick the second one");

    // an agent sets another: the open page follows
    await J.call(`/api/artifacts/${id}`, { icon: "🧳" }, "PATCH");
    await J.until(`${mark}.textContent === "🧳" && ${tab}.includes(">🧳<")`, "the open page shows an agent's icon");
    await J.open(`/a/${id}`, 900);
    assert.ok((await J.run(tab)).includes(">🧳<"), "a reload has it at once");
    assert.equal(await J.run(`${mark}.textContent`), "🧳");

    // home: on the card, in the sidebar, in the list; and the palette
    await J.open("/", 900);
    await J.until(`document.querySelector('.card[data-id="${id}"] .card-title .own-icon')?.textContent === "🧳"`, "the card");
    assert.equal(await J.run(`document.querySelector('.card[data-id="${id}"] .card-title').textContent`), "🧳 Trip");
    assert.equal(await J.run(`[...document.querySelectorAll("#recent-list a")].find((a) => a.title === "Trip")?.querySelector(".own-icon")?.textContent`), "🧳", "the sidebar");
    await J.key("meta+k");
    await J.until(`document.querySelector(".pal-row .own-icon")?.textContent === "🧳"`, "the palette");
    await J.key("Escape");

    // back to its kind's
    await J.open(`/a/${id}`, 900);
    await J.click(mark, "the mark");
    await J.click(`document.querySelector(".icon-pick [data-off]")`, "Use the doc icon");
    await J.until(`!!${mark}.querySelector("svg")`, "its kind's mark is back");
    assert.equal(await icon(), null);
  });
});

test("on a phone the ··· menu has it, the box fits and an emoji is a thumb wide", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const id = (await J.call("/api/artifacts", { type: "sheet", title: "Costs" })).id;
    await J.b.send("Emulation.setTouchEmulationEnabled", { enabled: true }, J.S);
    await J.b.send("Emulation.setEmitTouchEventsForMouse", { enabled: false }, J.S).catch(() => {});
    await J.open(`/a/${id}`, 1200);
    await J.menu("Icon…");
    const box = await J.until(`(() => { const r = document.querySelector(".icon-pick")?.getBoundingClientRect(), b = document.querySelector(".ip-grid button")?.getBoundingClientRect(); return r && b && [r.left, r.right, r.bottom, b.width, b.height, document.documentElement.scrollWidth]; })()`, "the box");
    assert.ok(box[0] >= 0 && box[1] <= 390 && box[2] <= 844 && box[5] <= 390, `inside the screen: ${box}`);
    assert.ok(box[3] >= 36 && box[4] >= 36, `an emoji is ${box[3]} by ${box[4]}`);
    await J.click(`document.querySelector('.ip-grid button[data-ch="💶"]') || document.querySelectorAll(".ip-grid button")[3]`, "an emoji");
    await J.server(async () => (await J.call(`/api/artifacts/${id}`)).icon, (v) => !!v, "it is saved");
    await J.until(`/<text/.test(${tab})`, "the tab has it");
  }, { width: 390, height: 844 });
});
