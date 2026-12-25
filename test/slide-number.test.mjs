// A slide-number field from PowerPoint (a span marked data-oa-field="slidenum") says the number the slide has in the deck
// when it is shown: after a move, on a copy, skipped ones counted as PowerPoint counts them. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

test("a slide's number field says where the slide stands now", async () => {
  const s = await startServer({ watch: false, browser: null });
  try {
    const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const a = await post("/api/artifacts", { type: "slides", title: "Numbers" });
    const html = (t) => `<h2 class="t-h2">${t}</h2><p class="t-caption"><span data-oa-field="slidenum">7</span></p>`;
    await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "a", html: html("One") }, { op: "slide.add", id: "b", html: html("Two") }, { op: "slide.add", id: "c", html: html("Three") }] });
    const num = async (id) => /data-oa-field="slidenum">([^<]*)</.exec(await (await fetch(`${s.url}/a/${a.id}/files/project/slide-${id}.html`)).text())?.[1];
    assert.deepEqual([await num("a"), await num("b"), await num("c")], ["1", "2", "3"]);
    await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.move", slide: "c", index: 0 }, { op: "slide.update", slide: "a", skip: true }] });
    assert.deepEqual([await num("c"), await num("a"), await num("b")], ["1", "2", "3"]);
    // the file itself keeps what it had: only what is shown says the number
    assert.match(await (await fetch(`${s.url}/api/artifacts/${a.id}/files/project/slide-c.html`)).text(), /data-oa-field="slidenum">7</);
  } finally { await s.stop(); }
});
