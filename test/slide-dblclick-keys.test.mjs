// A double-click on a slide's words and typing at once: the keys go into those words, never to the deck's own keys
// meanwhile (End to the last slide, Return into another slide's title, a letter in place of its words).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, until, sleep, ev } from "./deck-page.mjs";

let S = null;
after(async () => { await sleep(200); await S?.stop(); });
async function deck() {
  S ||= await startServer({ watch: false, browser: null });
  const call = async (p, body) => (await fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) })).json();
  const { id } = await call("/api/artifacts", { type: "slides", title: "Field report" });
  await call(`/api/artifacts/${id}/deck/ops`, { ops: ["Highlights", "Agenda", "Questions"].map((title, i) => ({ op: "slide.add", id: `s${i + 1}`, layout: "title", text: { title } })) });
  const p = await openDeck(S.url, id);
  p.id = id;
  return p;
}
// A double-click on the slide shown, as a mouse gives it: two presses, then the dblclick.
function doubleClick(p) {
  const D = p.deck.editorApi, o = D.toWorld(0, 0), z = 1 / (D.toWorld(1, 0).x - o.x);
  const at = { button: 0, pointerId: 1, pointerType: "mouse", clientX: (400 - o.x) * z, clientY: (300 - o.y) * z };
  const stage = p.$("#stage");
  p.in(() => { stage.dispatchEvent(ev("pointerdown", at)); stage.dispatchEvent(ev("pointerup", at)); stage.dispatchEvent(ev("pointerdown", at)); stage.dispatchEvent(ev("pointerup", at)); stage.dispatchEvent(ev("dblclick", at)); });
}

test("End and letters typed right after a double-click go into the words clicked, not to the last slide", async () => {
  const p = await deck();
  const f = await p.frame();
  doubleClick(p);
  for (const k of ["End", " ", "i", "n", " ", "M", "a", "y"]) p.press(k);
  await until(() => f.editing, "typing in the words", 3000).catch(() => {});
  await until(() => f.keys.length === 8, "the keys in the words", 3000).catch(() => {});
  assert.equal(p.cur.id, "s1", "still on the slide that was double-clicked");
  assert.deepEqual(f.keys, ["End", " ", "i", "n", " ", "M", "a", "y"], "every key went into the words, in order");
  p.closed = true;
});

test("Return and a letter right after a double-click go into the words clicked, and no other slide's title is opened", async () => {
  const p = await deck();
  const f = await p.frame();
  doubleClick(p);
  p.press("End"); p.press("Enter"); p.press("A");
  await until(() => f.editing, "typing in the words", 3000).catch(() => {});
  await until(() => f.keys.length === 3, "the keys in the words", 3000).catch(() => {});
  await sleep(50);
  assert.equal(p.cur.id, "s1");
  assert.deepEqual(f.keys, ["End", "Enter", "A"]);
  assert.match(await p.file("slide-s3.html"), /Questions/, "the last slide keeps its title");
  p.closed = true;
});
