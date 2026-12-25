// What a formula can't do by itself goes to the agent from its cell (viewer/sheet-fix.js), with a real mouse and keys: a
// cell with an error has a button beside it, its card says what is wrong and Ask agent writes the request into the chat;
// "=total of the north column" offers the agent first and Return hands it over, the cell stays as it was; a formula typed
// as a formula offers nothing. On a phone the same.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const chat = `document.querySelector("#chat-panel textarea")?.value || ""`;
const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
const inCard = (label) => `[...document.querySelectorAll(".sx-ncard button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)})`;
async function sheet(J) {
  const id = (await J.call("/api/artifacts", { type: "sheet", title: "Costs" })).id;
  const r = await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Item", "North", "Share"], ["Seeds", 40, "=B2/B9"], ["Pots", 25, "=B3/B2"], ["Soil", 15, null]] }] });
  assert.ok(!r.error, JSON.stringify(r).slice(0, 200));
  return id;
}
const go = async (J, ref) => { await J.click(`document.querySelector(".sx-name")`, "the name box"); await J.key("meta+a"); await J.type(ref); await J.key("Enter"); await J.until(`document.querySelector(".sx-name").value === ${JSON.stringify(ref)} && !document.activeElement.classList.contains("sx-name")`, `at ${ref}`); };
const box = (J) => J.run(`(() => { const r = document.querySelector(".sx-fix").getBoundingClientRect(); return [r.left, r.top + r.height / 2, r.width]; })()`);

test("an error's button and menu, and a formula in plain words, reach the agent's chat", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const id = await sheet(J);
    await J.open(`/a/${id}`, 1500);
    await go(J, "C2");
    await J.until(`document.querySelector(".sx-fix")?.hidden === false`, "the button beside a picked #DIV/0!");
    const at = await box(J);
    await J.clickAt([at[0] - 30, at[1]]);
    assert.equal(await J.run(`document.querySelector(".sx-name").value`), "C2", "left of the button is its own cell");
    await J.click(`document.querySelector(".sx-fix")`, "the button");
    await J.until(`/#DIV\\/0! .*B9.*empty/.test(document.querySelector(".sx-ncard")?.textContent || "")`, "the card says what is wrong");
    assert.ok(await J.run(`document.activeElement.closest(".sx-ncard") && [...document.querySelectorAll(".sx-ncard button")].some((b) => b.textContent === "Edit the formula")`), "its first button has the focus");
    await J.click(inCard("Ask agent"), "Ask agent");
    await J.until(`/^In the sheet “Sheet1”, C2 shows #DIV\\/0!: .*B9.* Please fix it\\. $/.test(${chat})`, "the chat's box has the cell, the error and what is wrong");
    await J.run(`document.querySelector("#chat-panel textarea").value = ""`);
    await J.key("Escape");

    // a cell that is fine has no button; the right-click menu of the error has the row too
    await go(J, "C3");
    await J.until(`document.querySelector(".sx-fix").hidden`, "no button beside a cell that is fine");
    await J.clickAt([at[0] - 30, at[1]], { button: "right" });
    await J.click(row("What's wrong here"), "the cell's own menu has it");
    await J.until(`/#DIV\\/0!/.test(document.querySelector(".sx-ncard")?.textContent || "")`, "the same card");
    await J.key("Escape");

    // plain words after =
    await go(J, "B5");
    await J.type("=total of north column");
    await J.until(`/Ask agent for “total of north column”/.test(document.querySelector(".sx-suggest [data-ask].key")?.textContent || "")`, "the agent is offered first, before COLUMN");
    assert.ok(await J.run(`!!document.querySelector('.sx-suggest [data-fn="COLUMN"]')`), "the functions stay in the list");
    await J.key("Enter");
    await J.until(`(${chat}) === "In the sheet “Sheet1”, cell B5: write the formula for “total of north column”"`, "Return hands the words over");
    assert.equal((await J.call(`/api/artifacts/${id}/sheet`)).sheets?.[0]?.cells?.B5, undefined, "the cell is as it was");
    await J.run(`document.querySelector("#chat-panel textarea").value = ""`);
    await J.key("Escape");

    // a formula is a formula
    await go(J, "B6");
    await J.type("=SUM(B2:B4) + B2 * 2");
    assert.equal(await J.run(`!!document.querySelector(".sx-suggest [data-ask]")`), false);
    await J.key("Enter");
    await J.server(async () => JSON.stringify(await J.call(`/api/artifacts/${id}/sheet`)), (t) => t.includes("SUM(B2:B4)"), "it is saved as typed");
  });
});

test("on a phone the button is there after a tap, big enough for a thumb", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const id = await sheet(J);
    await J.b.send("Emulation.setTouchEmulationEnabled", { enabled: true }, J.S);
    await J.open(`/a/${id}`, 1500);
    // a tap along the second row until it lands on the cell with the error
    const top = await J.run(`document.querySelector("#sheet-stage canvas").getBoundingClientRect().top`);
    for (let x = 120; x < 380 && (await J.run(`document.querySelector(".sx-fix")?.hidden !== false`)); x += 40) for (const y of [top + 50]) {
      await J.b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }, J.S);
      await J.b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, J.S);
      await J.wait(250);
    }
    const r = await J.until(`(() => { const b = document.querySelector(".sx-fix"); if (!b || b.hidden) return null; const r = b.getBoundingClientRect(); return [r.left, r.right, r.width]; })()`, "the button");
    assert.ok(r[0] >= 0 && r[1] <= 390 && r[2] >= 32, `on the screen: ${r}`);
  }, { width: 390, height: 844 });
});

test("on a phone a tap on a cell shows its note, a tap on another puts it away, and a second tap opens the cell", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const id = await sheet(J);
    await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.format", range: "A3", note: "Clay, not plastic" }] });
    await J.b.send("Emulation.setTouchEmulationEnabled", { enabled: true }, J.S);
    await J.open(`/a/${id}`, 1500);
    const [left, top] = await J.run(`(() => { const r = document.querySelector("#sheet-stage canvas").getBoundingClientRect(); return [r.left, r.top]; })()`);
    const name = () => J.run(`document.querySelector(".sx-name").value`), card = () => J.run(`document.querySelector(".sx-ncard")?.textContent.trim() || ""`);
    const tap = async (y) => {
      await J.b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: left + 90, y }] }, J.S);
      await J.b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, J.S);
      await J.wait(300);
    };
    // down the first column until the cell is the one with the note
    let y = top + 30;
    for (; y < top + 200 && (await name()) !== "A3"; y += 12) await tap(y);
    assert.equal(await name(), "A3");
    assert.equal(await card(), "Clay, not plastic");
    await tap(y + 60);
    assert.equal(await card(), "", "gone with the next tap");
    await tap(y - 12);
    assert.equal(await card(), "Clay, not plastic");
    await tap(y - 12);
    assert.deepEqual([await card(), await J.run(`!!document.querySelector(".sx-editor textarea")?.offsetParent`)], ["", true], "the second tap opens the cell");
  }, { width: 390, height: 844 });
});
