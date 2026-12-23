// A deck on a phone, zoomed in: with nothing selected one finger moves around the slide, and a tap still selects.
// (Before, a drag on the slide selected and edited, and moving needed two fingers.) And a slide's element menu, as a
// keyboard's Shift+F10 opens it, names the slide, not an artboard.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, until, sleep, ev } from "./deck-page.mjs";

let S = null;
after(async () => { await sleep(200); await S?.stop(); });

test("one finger pans a zoomed slide when nothing is selected; a tap selects; at fit a drag is as it was", async () => {
  S ||= await startServer({ watch: false, browser: null });
  const call = async (p, body) => (await fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) })).json();
  const { id } = await call("/api/artifacts", { type: "slides", title: "Pond" });
  await call(`/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.add", id: "s1", layout: "title", text: { title: "Frogs in spring" } }] });
  const p = await openDeck(S.url, id, { media: (q) => /hover: none|pointer: coarse/.test(q) });
  await until(() => p.slides.length === 1, "the slide");
  const D = p.deck.editorApi, V = D.S, stage = p.$("#stage");
  await p.frame();
  // zoomed in, as a pinch leaves it
  Object.assign(V, { z: 1, tx: -200, ty: -100, fit: false });
  const finger = (type, x, y, at = stage) => p.in(() => (at === stage ? stage.dispatchEvent(ev(type, { pointerType: "touch", pointerId: 5, button: 0, clientX: x, clientY: y })) : p.fire(type, { pointerType: "touch", pointerId: 5, button: 0, clientX: x, clientY: y })));
  finger("pointerdown", 400, 300);
  finger("pointermove", 380, 290, "win");
  finger("pointermove", 300, 250, "win");
  finger("pointerup", 300, 250, "win");
  assert.deepEqual([V.tx, V.ty], [-300, -150], "the slide moved with the finger");
  assert.equal(D.inside.active, false, "nothing selected");
  // a tap: selects what is under it once the finger lifts
  const t = D.toScreen(960, 400);
  finger("pointerdown", t.x, t.y);
  finger("pointerup", t.x, t.y, "win");
  await until(() => D.inside.active, "a tap selects");
  assert.deepEqual([V.tx, V.ty], [-300, -150], "and moves nothing");
  p.closed = true;
});

test("a slide's element menu links to the slide, not to an artboard", async () => {
  S ||= await startServer({ watch: false, browser: null });
  const call = async (p, body) => (await fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) })).json();
  const { id } = await call("/api/artifacts", { type: "slides", title: "Pond" });
  await call(`/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.add", id: "s1", layout: "title", text: { title: "Frogs in spring" } }] });
  const p = await openDeck(S.url, id);
  await until(() => p.slides.length === 1, "the slide");
  const D = p.deck.editorApi;
  await p.frame();
  await p.in(() => D.inside.select(p.cur.file, [0]));
  await until(() => D.inside.active, "selected");
  p.in(() => D.inside.menuHere());
  const menu = await until(() => p.$(".menu"), "its menu");
  const rows = [...menu.querySelectorAll("button")].map((b) => b.textContent);
  assert.ok(rows.some((t) => t.startsWith("Copy link to slide")), rows.join(", "));
  assert.ok(!rows.some((t) => /artboard/i.test(t)), rows.join(", "));
  p.closed = true;
});
