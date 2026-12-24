// Side by side, then another tab of this doc shown: the other doc's tab of that name is beside it now, and Take this
// puts the paragraph into the tab shown, where it stands; a take compared with words no longer here puts nothing in.
// Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openPage, until } from "./doc-page.mjs";
import { document, fire, tick } from "./doc-dom.mjs";

const takeButtons = () => [...document.querySelectorAll(".db-take")];
const md = { t1: "Tab one first.\n\nTab one last.\n", t2: "Second tab top.\n\nSecond tab end.\n" };
const others = { o1: { title: "Notes, edited", md: { t1: "Tab one first.\n\nA line only there.\n\nTab one last.\n", t2: "Second tab top.\n\nOnly in their second tab.\n\nSecond tab end.\n" }, names: { t1: "Tab 1", t2: "Second" } } };

test("another tab shown: compared with that one, and Take this puts the paragraph there", async () => {
  const page = await openPage({ md, names: { t2: "Second" }, others, hash: "#beside=o1" });
  await until(() => takeButtons().length, "the other doc beside");
  assert.match(document.querySelector(".db-blocks").textContent, /A line only there/);
  // the second tab, from the outline
  if (!document.querySelector('[data-tab="t2"] .ol-name')) { document.querySelector("#doc-outline-btn").click(); await tick(20); }
  fire(document.querySelector('[data-tab="t2"] .ol-name'), "click");
  await until(() => page.currentTab() === "t2" && /Only in their second tab/.test(document.querySelector(".db-blocks")?.textContent || ""), "their second tab beside");
  await tick(50);
  takeButtons()[0].click();
  await tick(50);
  const words = page.E.blocks.map((b) => (b.inl || []).map((r) => r.text || "").join(""));
  assert.deepEqual(words, ["Second tab top.", "Only in their second tab.", "Second tab end."]);
  await page.flush?.();
  assert.equal(page.S.md.t1, md.t1, "tab one as it was");
});
