// The later parts of a render's page (viewer/later.js) as the hosted page names them: the first ones are asked for by soon(),
// the rest two parts at a time, and what somebody presses goes ahead of all that is still to come, with every file it brings.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const src = fs.readFileSync(new URL("../viewer/later.js", import.meta.url), "utf8");
let n = 0;
// later.js in a folder with small parts of its own, each held until let go; a page that notes what it is asked for
async function open(t, content, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-later-")); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const go = `later${++n}`, gates = (globalThis[go] = {});
  fs.writeFileSync(path.join(dir, "later.js"), src); fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  for (const f of files) { let open; gates[f] = { wait: new Promise((ok) => { open = ok; }) }; gates[f].go = open; fs.writeFileSync(path.join(dir, f), `await globalThis.${go}["${f}"].wait; export const name = "${f}";`); }
  const asked = [], was = globalThis.document;
  globalThis.document = { querySelector: (q) => (/oa-later/.test(q) ? { content } : null), querySelectorAll: () => [], createElement: () => ({}), head: { append: (l) => asked.push(l.href.split("/").pop()) } };
  t.after(() => { globalThis.document = was; });
  return { ...(await import(pathToFileURL(path.join(dir, "later.js")).href)), asked, let: (f) => gates[f].go(), write: (f, text) => fs.writeFileSync(path.join(dir, f), text) };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("the first ones by soon(), the rest two parts at a time, the last ones last; a pressed part goes ahead with all it brings", async (t) => {
  const P = await open(t, "menu.js words.js || chat.js box.js | find.js | panel.js box.js deep.js | shown.js", ["menu.js", "chat.js", "find.js", "panel.js", "shown.js"]);
  const shown = P.later("./shown.js", { last: true }), menu = P.later("./menu.js", { first: true, plain: true }), chat = P.later("./chat.js"), find = P.later("./find.js"), panel = P.later("./panel.js");
  P.soon();
  assert.deepEqual(P.asked.splice(0), ["menu.js", "words.js"]);
  P.quiet();
  await wait(300);
  assert.deepEqual(P.asked.splice(0), ["chat.js", "box.js"], "the next part's files are on their way behind the menu's");
  // pressed: the panel, which would be last but one
  let did = "";
  P.press(panel, (m) => { did = m.name; });
  assert.deepEqual(P.asked.splice(0), ["panel.js", "deep.js"], "its own and what it brings, at once");
  P.let("menu.js");
  await wait(150);
  assert.ok(menu.now() && !chat.now());
  assert.deepEqual(P.asked, [], "nothing else is asked for while somebody waits");
  P.let("panel.js");
  await wait(150);
  assert.equal(did, "panel.js");
  assert.deepEqual(P.asked.splice(0), ["find.js"], "then the others go on");
  P.let("chat.js"); P.let("find.js"); await wait(150);
  assert.deepEqual(P.asked.splice(0), ["shown.js"]);
  P.let("shown.js"); await wait(100);
  assert.ok(find.now() && shown.now());
});

test("whenIn: a part whose file doesn't come is asked for again when the line is back, by all who wait for it", async (t) => {
  const P = await open(t, "", []), was = globalThis.addEventListener, on = [];
  globalThis.addEventListener = (k, fn) => { if (k === "online") on.push(fn); };
  t.after(() => { globalThis.addEventListener = was; });
  const part = P.later("./math.js", { rare: true }), all = Promise.all([P.whenIn(part), P.whenIn(part)]);
  for (let i = 0; i < 100 && on.length < 2; i++) await wait(50);
  assert.equal(on.length, 2, "it waits for the line");
  P.write("math.js", 'export const name = "math";');
  for (const fn of on.splice(0)) fn();
  assert.deepEqual((await all).map((m) => m.name), ["math", "math"]);
});
