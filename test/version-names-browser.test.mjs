// Version history, by hand: the current version named, an agent's edit after it is a version of its own, the named one opened
// and renamed from its bar. A deck (the panel designs, boards, code and animations share), a sheet, a dashboard and a design
// system, each with its own panel. A real Chrome (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
const EDIT = {
  slides: (t) => ["deck/ops", { ops: [{ op: "slide.add", layout: "title", text: { title: t } }] }],
  sheet: (t) => ["sheet/ops", { ops: [{ op: "cells.set", at: t === "First" ? "A1" : "B2", values: [[t]] }] }],
  data: (t) => ["dash/write", { writes: [{ op: "set", path: "dash/params", data: { region: t } }] }],
  "design-system": (t) => ["ds/files", { files: { "README.md": `# ${t}\n` } }],
};
const BAR = `(document.querySelector(".vh-what, .sx-vwhat") || document.querySelector(".dx-version:not([hidden]) > span, .ds-version:not([hidden]) > span"))?.textContent || ""`;

for (const type of Object.keys(EDIT)) test(`${type}: a version named, and renamed from its bar`, { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const id = (await J.call("/api/artifacts", { type, title: "Plan" })).id, edit = (t) => { const [p, b] = EDIT[type](t); return J.call(`/api/artifacts/${id}/${p}`, b); };
    const named = async () => (await J.call(`/api/artifacts/${id}/versions`)).map((v) => v.name || "");
    await edit("First");
    await J.open(`/a/${id}`, 1500);
    await J.click(`document.querySelector("#more-btn")`, "the ··· menu");
    await J.click(row("Version history"), "Version history");
    await J.click(`document.querySelector(".ver-name-btn")`, "Name the current version");
    await J.until(`document.querySelector("dialog[open] input")`, "it asks for the name");
    assert.match(await J.run(`document.querySelector("dialog[open]").textContent`), /A version with a name is always kept/);
    await J.key("Enter");        // nothing typed: it stays, and asks for words
    assert.equal(await J.run(`!!document.querySelector("dialog[open] input:invalid")`), true);
    await J.type("Sent to Anna"); await J.key("Enter");
    await J.until(`document.querySelector(".dp-item.ver .ver-name")?.textContent === "Sent to Anna"`, "the list has the name");
    assert.equal((await named())[0], "Sent to Anna");
    await edit("Second");
    await J.until(`document.querySelectorAll(".dp-item.ver").length > 1 && document.querySelector(".dp-item.ver .cur") && !document.querySelector(".dp-item.ver").querySelector(".ver-name")`, "the edit after it is a version of its own", 20000);
    await J.click(`document.querySelector(".ver-name").closest(".dp-item")`, "the named version");
    await J.until(`(${BAR}).includes("“Sent to Anna”")`, "the bar says its name", 15000);
    await J.click(`document.querySelector(".ver-name-it")`, "Rename");
    await J.until(`document.querySelector("dialog[open] input")?.value === "Sent to Anna"`, "its name to change");
    assert.equal(await J.run(`document.querySelector("dialog[open] input").placeholder`), "No name", "emptied, it doesn't look named");
    await J.key("meta+a"); await J.type("Sent to Bob"); await J.key("Enter");
    await J.until(`(${BAR}).includes("“Sent to Bob”") && [...document.querySelectorAll(".ver-name")].some((x) => x.textContent === "Sent to Bob")`, "renamed in the bar and the list");
    assert.deepEqual(await named(), ["", "Sent to Bob"].concat((await named()).slice(2)));
    // emptied, the name goes
    await J.click(`document.querySelector(".ver-name-it")`, "Rename");
    await J.until(`document.querySelector("dialog[open] input")?.value === "Sent to Bob"`, "its name to take off");
    await J.key("meta+a"); await J.key("Backspace"); await J.key("Enter");
    await J.until(`!document.querySelector(".ver-name")`, "the name is off");
    assert.ok((await named()).every((n) => !n));
  });
});

test("the first version opens compared with now: there is nothing before it, and what changed since is what one asks", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    for (const type of ["slides", "sheet"]) {
      const id = (await J.call("/api/artifacts", { type, title: "Plan" })).id, edit = (t) => { const [p, b] = EDIT[type](t); return J.call(`/api/artifacts/${id}/${p}`, b); };
      const list = () => J.call(`/api/artifacts/${id}/versions`);
      await edit("First");
      for (const v of await list()) await J.call(`/api/artifacts/${id}/versions/${v.id}`, { name: "Sent to Anna" }, "PATCH");
      await edit("Second");
      await J.open(`/a/${id}`, 1500);
      await J.click(`document.querySelector("#more-btn")`, "the ··· menu");
      await J.click(row("Version history"), "Version history");
      await J.until(`document.querySelectorAll(".dp-item.ver").length > 1`, "the list");
      await J.click(`[...document.querySelectorAll(".dp-item.ver")].at(-1)`, "the first version");
      await J.until(`document.querySelector(".vb-cmp select")?.selectedOptions[0]?.textContent === "Now"`, `${type}: compared with now`, 15000);
      await J.until(`!document.querySelector(".vb-chg-btn")?.hidden`, "what changed", 15000);
      assert.doesNotMatch(await J.run(`document.querySelector(".vb-chg-pop").textContent`), /The first version/);
    }
  });
});
