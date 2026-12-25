// Words typed after an = with Return at once, before what reads them is loaded (viewer/sheet-said.js comes with the first
// =): Return waits for it. The words went to the agent, though the sheet knows them.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, $, key, until } from "./sheet-page.mjs";

let p;
after(async () => { await p?.stop(); setTimeout(() => process.exit(), 50); });
const box = () => $(".sx-editor textarea");
const typed = (cell, text) => { $(".sx-name").value = cell; key($(".sx-name"), "Enter"); key($(".sx-sink"), text[0]); box().value = text; box().selectionStart = box().selectionEnd = text.length; box()._listeners.get("input").forEach((fn) => fn({ target: box() })); };

test("Return on words the sheet knows puts the formula there, also right after they are typed", async () => {
  const asked = [];
  const chat = new Proxy({}, { get: (t, k) => (k === "then" ? undefined : (...a) => { asked.push([k, ...a]); }) });
  p = await openSheet([{ op: "cells.set", at: "A1", values: [["Product", "Amount"], ["Mug", 12], ["Bowl", 45], ["Mug", 24]] }], { ctx: { chat: () => chat } });
  typed("D2", "=total of amount where product is mug");
  assert.match($(".sx-suggest")?.textContent || document.body.textContent, /Ask agent/);
  key(box(), "Enter");
  await until(() => /^=SUM/.test(box().value), 4000);
  assert.deepEqual(asked, [], "nothing went to the agent");
  key(box(), "Enter");
  await until(async () => (await p.cells()).D2, 8000);
  assert.match((await p.cells()).D2, /^=SUM/);
  // words it doesn't know are the agent's, as before
  typed("D3", "=whatever my sister said about vases");
  key(box(), "Enter");
  assert.ok($(".sx-editor").hidden, "the cell closes");
  assert.ok(asked.length, "the agent is asked");
});
