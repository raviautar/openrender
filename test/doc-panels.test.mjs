// The panels of a doc. The Comments panel's Open count: the open comments and the suggestions waiting, both listed under Open. A teacher's
// comment and a teacher's suggestion are two open items, so it says 2, not 1. The page with a pretend server (doc-page.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openPage, $, focused } from "./doc-page.mjs";
import { tick } from "./doc-dom.mjs";

const TEACHER = { name: "A teacher", kind: "person" };
const SG = { id: "s1", tab: "t1", kind: "text", before: "with ", quote: "old words", after: " here", text: "new words", author: TEACHER, replies: [] };

test("the Open count says the open comments and the suggestions waiting", async () => {
  await openPage({ md: { t1: "Intro with old words here\n\nMore\n\nEnd\n" }, comments: [{ id: "c1", quote: "More", text: "More what?", by: "A teacher" }], suggestions: [SG] });
  $("#comments-btn").click();
  await tick(60);
  const count = (f) => $(`.dp-tabs [data-f="${f}"] .dp-count`)?.textContent || "";
  assert.equal($(".dp-list").querySelectorAll(".dp-item").length, 2, "two items listed");
  assert.equal(count("open"), "2");
  assert.equal(count("all"), "2");
  assert.equal(count("resolved"), "");
});

test("Version history opened from the keyboard puts the focus in the panel, not back on the top bar", async () => {
  const page = await openPage({ md: { t1: "# Plan\n\nWords.\n" } });
  const b = $("#comments-btn");
  b.focus();
  await page.openHistory();
  await tick(60);
  assert.ok($(".doc-panel.history"), "the panel is open");
  assert.ok($(".doc-panel.history").contains(document.activeElement), `focus on: ${focused()}`);
  assert.equal(focused(), "History");
});
