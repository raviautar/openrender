// An agent's change on the real deck page (viewer/slides.js): the slide gets its outline in the strip, and on the stage
// when it is the one shown.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, until } from "./deck-page.mjs";

const { outliner } = await import("../viewer/agent-live.js");

test("a slide an agent changed is outlined in the strip, and on the stage when it is the one shown", async (t) => {
  const S = await startServer({ watch: false, browser: null });
  t.after(() => S.stop());
  const post = (p, body) => fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) }).then((r) => r.json());
  const a = await post("/api/artifacts", { type: "slides", title: "Deck" });
  await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title" }, { op: "slide.add", id: "two", layout: "title" }] });
  const p = await openDeck(S.url, a.id);
  await until(() => p.slides.length >= 2, "the slides");
  const O = p.in(() => outliner("slides", p.deck));
  const shown = p.cur, other = p.slides.find((s) => s.id !== shown.id);
  const marks = () => p.all(".al-mark").length, boxes = () => p.all(".al-box").filter((b) => !b.hidden).length;

  await p.agent([{ op: "slide.update", slide: other.id, notes: "by the agent" }]);
  const { changes } = await fetch(`${S.url}/api/artifacts/${a.id}/agent`, { headers: { connection: "close" } }).then((r) => r.json());
  assert.ok(changes[0].places.some((x) => x.file === other.file), JSON.stringify(changes[0].places));
  assert.equal(p.in(() => O.mark(changes[0].places)), true);
  assert.equal(marks(), 1, "its picture in the strip");
  assert.equal(boxes(), 0, "another slide is on the stage");

  assert.equal(p.in(() => O.mark([{ file: shown.file, what: "changed" }])), true);
  assert.equal(marks(), 2);
  assert.equal(boxes(), 1);
  assert.equal(p.in(() => O.can({ file: shown.file, what: "removed" })), false);
  p.leave();
});

test("an agent writing one slide's page is on slide 3, not in its file, in its change and in the top bar", async (t) => {
  const S = await startServer({ watch: false, browser: null });
  t.after(() => S.stop());
  const post = (p, body) => fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) }).then((r) => r.json());
  const a = await post("/api/artifacts", { type: "slides", title: "Deck" });
  await post(`/api/artifacts/${a.id}/deck/ops`, { ops: ["one", "two", "three"].map((id) => ({ op: "slide.add", id, layout: "title" })) });
  // only the slide's own file: deck.json stays as it was
  await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.html", slide: "three", html: "<h1>Written by the agent</h1>" }], as: "agent", name: "Claude" });
  const { changes } = await fetch(`${S.url}/api/artifacts/${a.id}/agent`, { headers: { connection: "close" } }).then((r) => r.json());
  assert.deepEqual(changes[0].places.map((x) => [x.label, x.slide]), [["Slide 3", "three"]]);
  const { writingIn, whereOf } = await import("../viewer/agent-live.js");
  assert.equal(`Claude is writing${writingIn(whereOf(changes[0].places))}`, "Claude is writing on slide 3");
  assert.equal(writingIn("Plan"), " in Plan");
});
