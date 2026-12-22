// On a phone a slide's words are a few pixels high when the whole slide shows: typing in them brings the box up close,
// and the whole slide comes back once the typing ends. With a mouse nothing moves.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, until, sleep } from "./deck-page.mjs";

let S = null;
after(async () => { await sleep(200); await S?.stop(); });
async function deck(media) {
  S ||= await startServer({ watch: false, browser: null });
  const call = async (p, body) => (await fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) })).json();
  const { id } = await call("/api/artifacts", { type: "slides", title: "Pond" });
  await call(`/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.add", id: "s1", layout: "title", text: { title: "Frogs in spring" } }] });
  const p = await openDeck(S.url, id, { media });
  await until(() => p.slides.length === 1, "the slide");
  return p;
}

test("typing in a slide's words on a phone brings them up close, and the whole slide back after", async () => {
  const p = await deck((q) => /hover: none|pointer: coarse/.test(q));
  const D = p.deck.editorApi, z0 = D.toWorld(1, 0).x - D.toWorld(0, 0).x;      // world px per screen px
  const f = await p.type([0], "Toads");
  const z1 = D.toWorld(1, 0).x - D.toWorld(0, 0).x;
  assert.ok(z1 < z0 / 2, `zoomed in: ${z0} -> ${z1} world px a screen px`);
  p.in(() => D.inside.exit());
  await until(() => !f.editing, "typing ends");
  await until(() => Math.abs((D.toWorld(1, 0).x - D.toWorld(0, 0).x) - z0) < 1e-6, "the whole slide again");
});

test("with a mouse, typing in a slide's words leaves the view as it is", async () => {
  const p = await deck(() => false);
  const D = p.deck.editorApi, z0 = D.toWorld(1, 0).x - D.toWorld(0, 0).x;
  await p.type([0], "Toads");
  assert.equal(D.toWorld(1, 0).x - D.toWorld(0, 0).x, z0);
});
