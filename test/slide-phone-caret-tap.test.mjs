// Typing in a slide's words by a phone's keyboard: a tap in those words moves the caret there and the typing goes on.
// (The keyboard is the page's own box, pinch.js: a tap that went into the slide's frame took it away and ended the
// typing, so a slip in the middle could only be fixed by deleting back to it.)
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, until, sleep, ev } from "./deck-page.mjs";
import { touchKeyboard } from "../viewer/pinch.js";

let S = null;
after(async () => { await sleep(200); await S?.stop(); });

test("a finger's tap in the words being typed moves the caret and keeps the typing", async () => {
  S ||= await startServer({ watch: false, browser: null });
  const call = async (p, body) => (await fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) })).json();
  const { id } = await call("/api/artifacts", { type: "slides", title: "Pond" });
  await call(`/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.add", id: "s1", layout: "title", text: { title: "Frogs in spring" } }] });
  const p = await openDeck(S.url, id, { media: (q) => /hover: none|pointer: coarse/.test(q) });
  await until(() => p.slides.length === 1, "the slide");
  const D = p.deck.editorApi;
  // the phone's keyboard comes up in the tap that starts the typing
  p.in(() => touchKeyboard.raise(20, 20));
  const f = await p.type([0], "");
  assert.ok(D.inside.state.editing && touchKeyboard.holding(), "typing, by the page's keyboard");
  const r = D.inside.screenRect(), b = p.$("#stage").getBoundingClientRect?.() || { left: 0, top: 0 };
  const at = { pointerType: "touch", pointerId: 3, button: 0, clientX: b.left + r.x + r.w / 2, clientY: b.top + r.y + r.h / 2 };
  const stage = p.$("#stage");
  p.in(() => { stage.dispatchEvent(ev("pointerdown", at)); stage.dispatchEvent(ev("pointerup", at)); });
  await until(() => f.caret, "the caret moved");
  const w = D.toWorld(at.clientX, at.clientY);
  assert.ok(Math.abs(f.caret.x - w.x) < 1 && Math.abs(f.caret.y - w.y) < 1, JSON.stringify({ caret: f.caret, w }));
  await sleep(50);
  assert.ok(f.editing && D.inside.state.editing, "still typing");
});
