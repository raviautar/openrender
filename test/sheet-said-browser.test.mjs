// What reads words into a formula, a filter or a rule comes with the first use of it (viewer/sheet-saidbox.js): the first =
// typed after the page opened, and the first field opened, both answer without a second try. A real Chrome, mouse and keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
const loaded = `performance.getEntriesByType("resource").some((r) => /sheet-said\\.js/.test(r.name))`;
const ROWS = [["Item", "Status", "Cost"], ["Seeds", "Paid", 40], ["Pots", "Open", 25], ["Soil", "Paid", 15], ["Twine", "Open", 5]];
async function sheet(J) {
  const id = (await J.call("/api/artifacts", { type: "sheet", title: "Garden" })).id;
  const r = await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: ROWS }] });
  assert.ok(!r.error, JSON.stringify(r).slice(0, 200));
  await J.open(`/a/${id}`, 1500);
  return async (ref) => (await J.call(`/api/artifacts/${id}/sheet`)).sheets[(await J.call(`/api/artifacts/${id}/sheet`)).book.sheets[0].id].cells[ref];
}
const go = async (J, ref) => { await J.click(`document.querySelector(".sx-name")`, "the name box"); await J.key("meta+a"); await J.type(ref); await J.key("Enter"); await J.until(`document.querySelector(".sx-name").value === ${JSON.stringify(ref)}`, ref); };

test("the first = with words after it is offered as the formula it is, and Return, twice, writes it", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const cell = await sheet(J);
    assert.equal(await J.run(loaded), false, "not asked for by a page nobody typed a formula in");
    await go(J, "E1");
    await J.type("=total of cost where status is paid");
    await J.until(`/SUMIF/.test(document.querySelector("[data-said]")?.dataset.said || "")`, "offered as a formula");
    await J.key("Enter");      // in the place of the words, to look at
    await J.key("Enter");
    const c = await J.server(() => cell("E1"), (x) => /SUMIFS?\(/.test(x?.f || ""), "written in the cell");
    assert.match(c.f, /SUMIF/);
  });
});

test("the first field for words, on a fresh page: which rows to show", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    await sheet(J);
    await go(J, "B3");
    await J.key("shift+F10");
    await J.click(row("Filter"), "Filter in the cell's menu");
    await J.click(row("Say which rows…"), "Say which rows");
    await J.type("paid");
    await J.until(`/Enter shows them/.test(document.querySelector(".sx-said")?.textContent || "")`, "understood");
    await J.key("Enter");
    await J.until(`!document.querySelector(".sx-saidpop")`, "done");
  });
});

// A part that can't be loaded (offline, or the site updated since the page opened) says so, and the page goes on.
test("the icon box can't be loaded: a line says to reload, nothing else changes", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    await sheet(J);
    await J.b.send("Network.enable", {}, J.S); await J.b.send("Network.setBlockedURLs", { urls: ["*icon-pick.js*"] }, J.S);
    await J.click(`document.querySelector("#type-mark")`, "the mark beside the title");
    await J.toast(/couldn't be loaded\. Try again in a moment/, "a line says so");
    await go(J, "B2");
    await J.type("7"); await J.key("Enter");
    await J.until(`document.querySelector(".sx-name").value === "B3"`, "the sheet goes on");
  });
});
