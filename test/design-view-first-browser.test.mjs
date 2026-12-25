// A design opened before its artboards have pictures (an agent has just drawn it): each shows live, a few at a time. Those in
// view come first, before any just around it, and over HTTP/2 (the hosted site) eight load together; over a local server's six
// connections four do (viewer/design.js updateLive, LOAD_AT_ONCE). In a real Chrome.
import test from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a new design's artboards in view load before the ones around it, eight at once over HTTP/2 and four without", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const html = (t) => `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0"><h1>${t}</h1></body></html>`;
    for (const h2 of [true, false]) {
      // (three rows, too big for one view: it opens on the first; other words each time, as the same ones have a picture already)
      const ops = []; for (let r = 0; r < 3; r++) for (let i = 0; i < 10; i++) ops.push({ op: "board.add", file: `s${r}-${i}.dc.html`, entry: { x: i * 720, y: r * 2300, w: 390, h: 844, title: `${r + 1}.${i + 1}` }, html: html(`Screen ${r}.${i}, ${h2 ? "site" : "here"}`) });
      const a = await J.call("/api/artifacts", { type: "design", title: "Club app" });
      await J.call(`/api/artifacts/${a.id}/canvas/ops`, { ops });
      // the order the artboards' frames come in, whether each was in view, and how many load at the same time
      const watch = (await J.b.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (top === self) { ${h2 ? `const was = performance.getEntriesByType.bind(performance); performance.getEntriesByType = (t) => t === "navigation" ? [{ nextHopProtocol: "h2" }] : was(t);` : ""}
        window.came = []; window.most = 0; window.last = 0; let out = 0;
        const inView = (e) => { const s = document.querySelector("#stage, .stage")?.getBoundingClientRect() || { left: 0, top: 0, right: innerWidth, bottom: innerHeight }, r = e.getBoundingClientRect(); return r.right > s.left && r.left < s.right && r.bottom > s.top && r.top < s.bottom; };
        new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.tagName === "IFRAME" && n.closest(".board")) { came.push(inView(n.closest(".board"))); last = performance.now(); most = Math.max(most, ++out); n.addEventListener("load", () => out--); } }).observe(document, { childList: true, subtree: true }); }` }, J.S)).identifier;
      await J.b.send("Page.navigate", { url: new URL(a.url, J.s.url).href }, J.S);
      await J.until("window.came?.includes(false) && performance.now() - last > 1500", "those around it have come too", 20000);
      const came = await J.run("came"), most = await J.run("most"), shown = came.filter(Boolean).length;
      assert.ok(shown > 4 && shown < came.length, `some in view, some around it: ${came}`);
      assert.deepEqual(came.slice(0, shown), Array(shown).fill(true), "the ones in view first");
      assert.equal(most, h2 ? Math.min(8, came.length) : 4, "that many at once");
      await J.b.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: watch }, J.S);
    }
  });
});
