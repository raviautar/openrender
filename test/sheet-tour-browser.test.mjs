// A guided tour of a sheet on the page: it starts by itself when the agent gives it, step by step with the cells lit up,
// from the chat and the ··· menu again, with the keys, while the sheet is typed in, and on a phone with the cells above
// the card. A real Chrome, a real mouse (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const T = `document.querySelector(".sx-tour")`, b = (k) => `document.querySelector('.sx-tour [data-t="${k}"]')`;
const says = `${T}?.innerText.replace(/\\s+/g, " ").trim()`, tab = `document.querySelector(".sx-tab.on, .sx-tab[aria-selected=true]")?.textContent.trim()`;
// the outlines of a kind on the page, as [x, y, right, bottom] from the window's top left
const lit = (k) => `[...document.querySelectorAll(".sx-tour-lit .${k}")].map((r) => { const b = r.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); })`;
const item = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
const STEPS = [
  { title: "What the trip costs", text: "The total is at the bottom.", cells: "Costs!A1:B4", change: "Costs!B2", from: "Rates!A1:B2" },
  { title: "A chart", text: "Both items.", cells: "c7" },
  { title: "The rates", text: "One night, by room.", cells: "Rates!A1:B2", change: "Rates!B2" },
  { title: "Far down", text: "The list goes on here.", cells: "Rates!A300:B310" },
];
async function made(J) {
  const { id } = await J.call("/api/artifacts", { type: "sheet", title: "Trip" });
  await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [
    { op: "sheet.rename", sheet: "s1", name: "Costs" }, { op: "sheet.add", id: "s2", name: "Rates" },
    { op: "cells.set", sheet: "s1", at: "A1", values: [["Item", "Euro"], ["Train", 80], ["Hotel", "=Rates!B2*3"], ["Total", "=SUM(B2:B3)"]] },
    { op: "cells.set", sheet: "s2", at: "A1", values: [["Room", "A night"], ["Twin", 90]] }, { op: "cells.set", sheet: "s2", at: "A300", values: Array.from({ length: 11 }, (_, i) => [`Room ${i}`, i]) },
    { op: "chart.add", sheet: "s1", id: "c7", type: "bar", range: "A1:B3", at: "E2", title: "Euro" },
  ] });
  return id;
}
const give = (J, id) => J.call(`/api/artifacts/${id}/comments`, { kind: "chat", text: "Here is a tour.", tour: STEPS, as: "agent", name: "Claude" });

test("a tour starts by itself, goes on and back by button and key, shows where the figures come from, and leaves the sheet alone", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const id = await made(J), was = JSON.stringify((await J.call(`/api/artifacts/${id}/sheet`)).sheets);
    await J.open(`/a/${id}`, 1500);
    await J.click(`document.querySelector("#more-btn")`, "···");
    await J.click(item("Ask for a tour"), "Ask for a tour");
    await J.until(`document.querySelector("#chat-panel textarea").value === "Walk me through this sheet."`, "the words are in the chat box, sent by nobody");
    assert.equal((await J.call(`/api/artifacts/${id}/comments`)).threads.length, 0);
    await J.click(`document.querySelector(".chat-close")`, "the chat closes");
    await give(J, id);
    await J.until(`/^Tour · 1 of 4/.test(${says} || "")`, "it starts by itself");
    assert.match(await J.run(says), /Costs · A1:B4 What the trip costs The total is at the bottom\. Yours to change B2 Comes from Rates · A1:B2 Back Next$/);
    const [[x, y, r, bot]] = await J.run(lit("at")), [[cx, cy, cr]] = await J.run(lit("change"));
    assert.ok(cx > x && cy > y && cr <= r + 1 && bot - y > 60, "the cell to type in is in the block");
    // the figures' place on the other tab, and back to the step
    await J.click(`document.querySelector('.sx-tour [data-t="to"][data-k="1"]')`, "Rates · A1:B2");
    await J.until(`${tab} === "Rates" && ${lit("from")}.length === 1 && !${lit("at")}.length`, "it shows them");
    await J.call(`/api/artifacts/${id}/comments`, { kind: "chat", text: "Thanks" });
    await J.until(`document.querySelector("#chat-btn").getClientRects().length && ${lit("from")}.length === 1`, "in their colour, also once the chat was read again");
    await J.click(b("at"), "the step's own place");
    await J.until(`${tab} === "Costs" && ${lit("at")}.length === 1`, "back");
    await J.click(b("next"), "Next");
    await J.until(`/2 of 4 Costs · chart “Euro” A chart/.test(${says})`, "the chart");
    const chart = await J.run(`(() => { const b = document.querySelector(".sx-chart").getBoundingClientRect(); return [b.left, b.top]; })()`), [[ax, ay]] = await J.run(lit("at"));
    assert.ok(Math.abs(chart[0] - ax) < 4 && Math.abs(chart[1] - ay) < 4, `${chart} and ${ax},${ay}`);
    await J.key("ArrowRight");
    await J.until(`/3 of 4/.test(${says}) && ${tab} === "Rates"`, "an arrow goes on");
    await J.key("ArrowRight");
    await J.until(`/4 of 4/.test(${says}) && /The tour stays in the chat\\. Back Done$/.test(${says})`, "the last one");
    const [far] = await J.run(lit("at")), h = await J.run("innerHeight");
    assert.ok(far[1] > 60 && far[3] < h, `row 300 to 310 in sight: ${far}`);
    await J.key("ArrowRight");
    assert.match(await J.run(says), /4 of 4/, "an arrow never closes it");
    await J.key("ArrowLeft");
    await J.until(`/3 of 4/.test(${says})`, "and back");
    // the sheet under it is typed in as ever, and Escape from there closes the tour
    const [[bx, by, br, bb]] = await J.run(lit("change"));
    await J.clickAt([(bx + br) / 2, (by + bb) / 2]);
    await J.type("95"); await J.key("Enter");
    await J.until(`/3 of 4/.test(${says})`, "it is still there");
    let held; for (let i = 0; i < 40 && held !== 95; i++) { held = (await J.call(`/api/artifacts/${id}/sheet`)).sheets.s2.cells.B2.v; await new Promise((go) => setTimeout(go, 100)); }
    assert.equal(held, 95);
    await J.key("Escape");
    await J.until(`!${T} && !document.querySelector(".sx-tour-lit") && !document.body.classList.contains("sx-touring")`, "Escape closes it");
    await J.key("meta+z");
    for (let i = 0; i < 40 && held !== 90; i++) { held = (await J.call(`/api/artifacts/${id}/sheet`)).sheets.s2.cells.B2.v; await new Promise((go) => setTimeout(go, 100)); }
    assert.equal(JSON.stringify((await J.call(`/api/artifacts/${id}/sheet`)).sheets), was, "nothing but what was typed went in, and that is undone");
    // again, from the menu and from the chat
    await J.click(`document.querySelector("#more-btn")`, "···");
    await J.click(item("Tour of this sheet"), "Tour of this sheet");
    await J.until(`/1 of 4/.test(${says} || "")`, "it starts again");
    await J.click(b("close"), "×");
    await J.click(`document.querySelector("#chat-btn")`, "Chat");
    await J.click(`document.querySelector(".chat-tour")`, "Start the tour");
    await J.until(`/1 of 4/.test(${says} || "")`, "from the chat");
  });
});

test("while a cell is being typed in it waits for a press; its cells go along when rows are put in; a step whose rows went says so", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const id = await made(J);
    await J.open(`/a/${id}`, 1500);
    await J.key("ArrowDown"); await J.key("F2");
    await J.until(`(() => { const e = document.querySelector(".sx-editor"); return e && e.getClientRects().length > 0; })()`, "a cell is open");
    const t = await give(J, id);
    await J.until(`/Your agent made a tour of this sheet/.test(document.querySelector(".toast")?.textContent || "")`, "it says so");
    assert.equal(await J.run(`!!${T}`), false);
    await J.key("Escape");
    await J.click(`document.querySelector(".toast-action")`, "Start");
    await J.until(`/Costs · A1:B4/.test(${says} || "")`, "it starts");
    await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "rows.insert", sheet: "s1", at: 2, count: 3 }] });
    await J.until(`/Costs · A1:B7 .* Yours to change B5/.test(${says})`, "its cells went along");
    await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "rows.delete", sheet: "s1", at: 1, count: 7 }] });
    await J.until(`/The cells of this step were deleted\\./.test(${says})`, "it says that they went");
    assert.equal(await J.run(`document.querySelectorAll(".sx-tour-lit > *").length`), 0);
    // opened while the comments can't be read: the old tour is no news once they can
    await J.b.send("Network.enable", {}, J.S); await J.b.send("Network.setBlockedURLs", { urls: [`*/api/artifacts/${id}/comments*`] }, J.S);
    await J.open(`/a/${id}`, 1500);
    await J.b.send("Network.setBlockedURLs", { urls: [] }, J.S);
    await J.call(`/api/artifacts/${id}/comments`, { kind: "chat", text: "Thanks" });
    await new Promise((go) => setTimeout(go, 1500));      // (a new one starts within half a second)
    assert.equal(await J.run(`!!${T}`), false, "an old tour doesn't start by itself");
    await J.click(`document.querySelector("#chat-btn")`, "Chat");
    await J.until(`document.querySelectorAll(".chat-msg").length === 2`, "the chat came in");
    await J.click(`document.querySelector(".chat-tour")`, "Start the tour");
    await J.until(`/^Tour · 1 of 4/.test(${says} || "")`, "it starts on a press");
    // its link, followed where the sheet is open, twice
    for (let i = 0; i < 2; i++) {
      await J.click(b("close"), "×");
      assert.deepEqual(await J.run(`[!!${T}, location.hash]`), [false, ""]);
      await J.run(`location.hash = "tour=${t.id}"`);
      await J.until(`/^Tour · 1 of 4/.test(${says} || "")`, "the link starts it");
    }
  });
});

test("a hidden tab is shown for its step, takes typing there, and is hidden again after it", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const id = await made(J), bar = `[...document.querySelectorAll(".sx-tab .nm")].map((x) => x.textContent)`, held = async () => (await J.call(`/api/artifacts/${id}/sheet`)).sheets.s2.cells.B2.v;
    await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "sheet.add", id: "s3", name: "Notes" }, { op: "sheet.hide", sheet: "s2" }] });
    const t = await give(J, id);
    await J.open(`/a/${id}#tour=${t.id}`, 1500);
    await J.until(`/Comes from Rates \\(hidden\\) · A1:B2/.test(${says} || "")`, "it says that the tab is hidden");
    assert.deepEqual(await J.run(bar), ["Costs", "Notes"]);
    await J.click(b("next"), "Next"); await J.click(b("next"), "Next");
    await J.until(`/3 of 4 Rates \\(hidden\\) · A1:B2/.test(${says}) && ${tab} === "Rates"`, "the hidden tab is shown");
    const [[x, y, r, bot]] = await J.run(lit("change"));
    await J.clickAt([(x + r) / 2, (y + bot) / 2]);
    await J.type("100"); await J.key("Enter");
    for (let i = 0; i < 40 && await held() !== 100; i++) await new Promise((go) => setTimeout(go, 100));
    assert.equal(await held(), 100);
    assert.equal(await J.run(tab), "Rates", "typing there leaves it where it is");
    await J.click(b("close"), "×");
    await J.until(`${tab} === "Costs"`, "back to where it began");
    assert.deepEqual(await J.run(bar), ["Costs", "Notes"]);
  });
});

test("on a phone the card is along the bottom and the step's cells are above it", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const id = await made(J), t = await give(J, id);
    await J.open(`/a/${id}#tour=${t.id}`, 1500);
    for (let i = 1; i <= 4; i++) {
      await J.until(`new RegExp("^Tour · ${i} of 4").test(${says} || "")`, `step ${i}`);
      const [card, [box], w] = await J.run(`(() => { const c = ${T}.getBoundingClientRect(); return [[c.left, c.top, c.right, c.bottom], ${lit("at")}, innerWidth]; })()`);
      assert.ok(card[0] >= 0 && card[2] <= w && card[2] - card[0] > w - 24, `the card is as wide as the phone: ${card}`);
      assert.ok(box[1] < card[1] && box[3] <= card[1] + 1 && box[0] >= 0 && box[2] <= w, `step ${i}: ${box} above ${card}`);
      if (i < 4) await J.click(b("next"), "Next");
    }
    // turned on its side and back: the card goes along
    const size = (width, height) => J.b.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, J.S);
    await size(1100, 700);
    await J.until(`${T}.dataset.spot !== "phone" && ${T}.offsetWidth < 400`, "a small card beside the cells");
    await size(390, 780);
    await J.until(`${T}.dataset.spot === "phone" && ${T}.offsetWidth > 366`, "along the bottom again");
  }, { width: 390, height: 780 });
});
