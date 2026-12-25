// Where a number comes from, by hand: a right click on a total, its parts by name with their values, a step into one of
// them and back, what uses a typed number, and the same on a phone. A real Chrome, a real mouse (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
const csv = "Crop,Kilos,Price,Money\nBeans,12,3.5,\nKale,7,4,\nLeeks,20,2,\nTotal,,,\n";
const lines = `[...document.querySelectorAll(".sx-trace .tr-row")].map((b) => [b.querySelector("b").textContent, b.querySelector(".tr-val").textContent])`;
const line = (name) => `[...document.querySelectorAll(".sx-trace .tr-row")].find((b) => b.querySelector("b").textContent === ${JSON.stringify(name)})`;
const title = `document.querySelector(".sx-trace .title")?.textContent`, here = `document.querySelector(".sx-trace .tr-here")?.textContent.replace(/\\s+/g, " ").trim()`;
const made = async (J) => { const id = (await J.reimport("harvest.csv", Buffer.from(csv), "Harvest")).body.id; await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "D2", values: [["=B2*C2"], ["=B3*C3"], ["=B4*C4"], ["=SUM(D2:D4)"]] }, { op: "cells.set", at: "B5", values: [["=SUM(B2:B4)"]] }] }); return id; };
// Goes to a cell by its name; the middle of it on the screen, from the editor F2 puts right on it.
const go = async (J, a) => { await J.click(`document.querySelector(".sx-name")`, "the name box"); await J.key("meta+a"); await J.type(a); await J.key("Enter"); await J.until(`document.querySelector(".sx-name").value === ${JSON.stringify(a)} && !document.activeElement.classList.contains("sx-name")`, `at ${a}`); };
const cell = async (J, a) => { await go(J, a); await J.key("F2"); const at = await J.until(`(() => { const r = document.querySelector(".sx-editor").getBoundingClientRect(); return r.width ? [r.left + 12, r.top + r.height / 2] : null; })()`, "the editor on it"); await J.key("Escape"); return at; };

test("a total, step by step to what was typed, and back; what uses a typed number", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const id = await made(J);
    await J.open(`/a/${id}`, 1500);
    const at = await cell(J, "D5");
    await J.clickAt(at, { button: "right" });
    if (await J.until(`${row("Follow the numbers")} ? 1 : ${row("Where it comes from")} ? 2 : 0`, "the cell's menu") === 1) await J.click(row("Follow the numbers"), "Follow the numbers");
    await J.click(row("Where it comes from"), "Where it comes from");
    assert.equal(await J.run(here), "D5 Total, Money110");
    assert.deepEqual(await J.run(lines), [["Money", "110 in all"]]);
    // the range itself: shown on the sheet, and its cells here to go on from
    await J.click(line("Money"), "Money");
    assert.deepEqual(await J.run(lines), [["Money", "110 in all"], ["Beans", "42"], ["Leeks", "40"], ["Kale", "28"]]);
    await J.click(line("Beans"), "Beans");
    assert.equal(await J.run(here), "D2 Beans, Money42");
    assert.deepEqual(await J.run(lines), [["Beans, Kilos", "12"], ["Beans, Price", "3.5"], ["Total, Money", "110"]]);
    await J.click(line("Beans, Kilos"), "Beans, Kilos");
    assert.equal(await J.run(title), "What uses it");
    assert.match(await J.run(`document.querySelector(".sx-trace").textContent`), /no formula makes it/);
    await J.click(`document.querySelector(".sx-trace [data-do=back]")`, "back"); await J.click(`document.querySelector(".sx-trace [data-do=back]")`, "back again");
    assert.equal(await J.run(here), "D5 Total, Money110");
    // it follows a change, and the cell picked by hand
    await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "B2", values: [[22]] }] });
    await J.until(`/145/.test(${here})`, "the new total shows");
    await go(J, "B3");
    await J.until(`${here} === "B3 Kale, Kilos7"`, "the cell picked now");
    assert.deepEqual(await J.run(`[...document.querySelectorAll(".sx-trace section")].map((x) => [x.querySelector("h3").textContent, ...[...x.querySelectorAll(".tr-row b")].map((b) => b.textContent)])`), [["Used in", "Kale, Money", "Total, Kilos"], ["And through those", "Total, Money"]]);
    // the sheet has the keys: Escape closes the panel all the same
    await J.key("Escape");
    assert.equal(await J.run(`!!document.querySelector(".sx-trace")`), false);
  });
});

test("on a phone it is a sheet at the bottom, and the cell stays in sight above it", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const id = await made(J);
    await J.open(`/a/${id}`, 1500);
    const at = await cell(J, "D5");
    await J.clickAt(at, { button: "right" });
    if (await J.until(`${row("Follow the numbers")} ? 1 : ${row("Where it comes from")} ? 2 : 0`, "the cell's menu") === 1) await J.click(row("Follow the numbers"), "Follow the numbers");
    await J.click(row("Where it comes from"), "Where it comes from");
    const box = await J.run(`(() => { const r = document.querySelector(".sx-trace").getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom]; })()`);
    assert.ok(box[0] >= 0 && box[1] <= 390 && box[3] <= 844 && box[2] > 300, JSON.stringify(box));
    await J.click(`document.querySelector(".sx-trace [data-fold]")`, "its numbers");
    await J.click(line("Kale"), "Kale");
    assert.equal(await J.run(here), "D3 Kale, Money28");
    await J.key("Escape");
    const spot = await cell(J, "D3");
    assert.ok(spot[1] < box[2], `the cell is in sight over the panel: ${spot}`);
  }, { width: 390, height: 844 });
});
