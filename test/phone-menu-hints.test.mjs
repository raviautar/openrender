// A phone has no keys to press: its menus show no key hints (R, O, ⌘0, [, F2), only what a row does; a computer's
// show them as before. Words in the hint's place stay (Notes, next slide).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, until, sleep } from "./deck-page.mjs";
import { openMenu } from "../viewer/ui.js";

let S = null;
after(async () => { await sleep(200); await S?.stop(); });

const ITEMS = [{ label: "Fit the slide", hint: "⌘0" }, { label: "Rename", hint: "R" }, { label: "Bring forward", hint: "]" }, { label: "Edit text", hint: "F2" }, { label: "Presenter view", hint: "Notes, next slide" }, { label: "Delete", hint: "⌫" }];

async function hints(media) {
  S ||= await startServer({ watch: false, browser: null });
  const { id } = await (await fetch(`${S.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify({ type: "slides", title: "Pond" }) })).json();
  const p = await openDeck(S.url, id, { media });
  p.in(() => openMenu(null, ITEMS, { x: 10, y: 10 }));
  const menu = await until(() => p.$(".menu"), "the menu");
  const out = [...menu.querySelectorAll("button")].map((b) => b.querySelector(".hint")?.textContent || "");
  p.closed = true;
  return out;
}

test("on a phone a menu has no key hints, only words", async () => {
  assert.deepEqual(await hints((q) => /hover: none|pointer: coarse/.test(q)), ["", "", "", "", "Notes, next slide", ""]);
});

test("on a computer it shows them", async () => {
  assert.deepEqual(await hints(() => false), ["⌘0", "R", "]", "F2", "Notes, next slide", "⌫"]);
});
