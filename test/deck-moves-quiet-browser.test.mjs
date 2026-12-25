// A deck of many slides, changed: the page doesn't read every slide again to see whether its numbers are behind a sheet
// (viewer/chart-line.js). On the site that was a call per slide after every move, and the next save waited behind them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("slides moved in a long deck: only what shows is read again, and a number behind its sheet is still said", { skip, timeout: 60000 }, async () => {
  await journey(async (J) => {
    const sheet = await J.call("/api/artifacts", { type: "sheet", title: "Shed numbers" });
    await J.call(`/api/artifacts/${sheet.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Racks", 41]] }] });
    const deck = await J.call("/api/artifacts", { type: "slides", title: "Shed talk" }), at = `/api/artifacts/${deck.id}/deck`, ops = (l) => J.call(`${at}/ops`, { ops: l });
    await ops(Array.from({ length: 24 }, (_, i) => ({ op: "slide.add", html: i === 14 ? `<p class="t-display"><span data-oa-from='{"sheet": "${sheet.id}", "cell": "B1"}'>41</span></p>` : `<p class="t-body">Slide ${i}</p>` })));
    const read = async () => (await fetch(new URL(at, J.s.url))).json(), d = await read(), S = d.deck.slides, held = S.find((x) => d.fromSheets.includes(x.file));
    assert.equal(d.fromSheets.length, 1, "the server names the one slide with something from a sheet");
    let asked = [];
    const off = J.b.on((m) => { const f = m.sessionId === J.S && m.method === "Network.requestWillBeSent" && /^\/api\/.*\/files\/project\/(slide-[^?]+)/.exec(new URL(m.params.request.url).pathname); if (f) asked.push(f[1]); });
    try {
      await J.b.send("Network.enable", {}, J.S);
      J.b.send("Page.navigate", { url: new URL(deck.url, J.s.url).href }, J.S).catch(() => {});
      await J.until(`!document.body.classList.contains("opening") && document.querySelectorAll(".strip-item").length === ${S.length}`, "the deck is open", 20000);
      await J.wait(1200);
      const first = `document.querySelector(".strip-item")?.dataset.file`;
      for (const [n, from] of [[1, 8], [2, 3]]) {
        asked = [];
        const ids = (await read()).deck.slides.slice(from, from + 5).map((x) => x.id);
        await ops(ids.map((id, i) => ({ op: "slide.move", slide: id, index: i })));
        await J.until(`${first} === ${JSON.stringify((await read()).deck.slides[0].file)}`, `move ${n} shows`, 10000);
        await J.wait(1500);
        assert.ok(new Set(asked).size <= 6 && asked.length <= 8, `move ${n}: ${asked.length} reads of ${new Set(asked).size} slides`);
      }
      // its sheet moves on: said, though its slide wasn't read again for it
      await J.call(`/api/artifacts/${sheet.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "B1", values: [[50]] }] });
      await J.until(`/41 .*is 50 in the sheet now/.test(document.querySelector(".chart-behind:not([hidden])")?.innerText || "")`, "the number is said to be behind", 10000);
      // a slide that gets a number later is read then
      const other = S.find((x) => x.file !== held.file && x.id !== S[0].id);
      await ops([{ op: "slide.html", slide: other.id, html: `<p class="t-display"><span data-oa-from='{"sheet": "${sheet.id}", "cell": "B1"}'>7</span></p>` }]);
      await J.until(`/2 numbers on slides/.test(document.querySelector(".chart-behind:not([hidden])")?.innerText || "")`, "and the new one too", 10000);
    } finally { off(); }
  });
});
