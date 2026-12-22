// On a phone a deck's notes take one line while no slide has any; once one has, every slide keeps the same room under
// it, so going from a slide with notes to one without doesn't make the slide jump (viewer/slides.css, .no-notes).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, until, sleep } from "./deck-page.mjs";

let S = null;
after(async () => { await sleep(200); await S?.stop(); });
async function deck(notes) {
  S ||= await startServer({ watch: false, browser: null });
  const call = async (p, body) => (await fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) })).json();
  const { id } = await call("/api/artifacts", { type: "slides", title: "Allotment" });
  await call(`/api/artifacts/${id}/deck/ops`, { ops: ["Beds", "Water", "Tools"].map((title, i) => ({ op: "slide.add", id: `s${i + 1}`, layout: "title", text: { title }, notes: notes[i] || "" })) });
  return openDeck(S.url, id);
}

test("a deck without notes gives them one line; a deck with some keeps the room on every slide", async () => {
  const none = await deck([]);
  await until(() => none.slides.length === 3, "the slides");
  assert.ok(none.$("body").classList.contains("no-notes"), "no slide has notes");
  const some = await deck(["", "Ask who has the hose", ""]);
  await until(() => some.slides.length === 3, "the slides");
  assert.ok(!some.$("body").classList.contains("no-notes"), "one slide has notes: all keep the room");
  // and once notes are written, the room stays
  const p = await deck([]);
  await until(() => p.slides.length === 3, "the slides");
  p.write(p.$("#slide-notes textarea"), "Start with the beds");
  await until(() => !p.$("body").classList.contains("no-notes"), "the room once notes are saved", 5000);
});
