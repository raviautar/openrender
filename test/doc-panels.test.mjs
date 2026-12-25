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

test("an export from Share says what came down once it is there, as the one from the ··· menu does", async () => {
  const page = await openPage({ md: { t1: "# Lentil soup\n\nFor six.\n" } }), was = globalThis.fetch, urls = [];
  const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
  URL.createObjectURL = () => "blob:x"; URL.revokeObjectURL = () => {};
  globalThis.fetch = async (url, o) => {
    if (!/\/export\?/.test(String(url))) return was(url, o);
    urls.push(String(url));
    return { ok: true, status: 200, blob: async () => ({}), json: async () => ({}), headers: { get: (h) => (h === "content-disposition" ? "attachment; filename*=UTF-8''Lentil%20soup.md" : "") } };
  };
  try {
    page.exportItems({ export: true }).find((x) => x.label === "Markdown").onSelect();
    for (let i = 0; i < 200 && !/Exported/.test($(".toasts").textContent); i++) await tick(10);
    assert.match($(".toasts").textContent, /Exported Lentil soup\.md/);
    assert.match(urls[0], /format=md&tab=t1/);
  } finally { globalThis.fetch = was; URL.createObjectURL = create; URL.revokeObjectURL = revoke; }
});
