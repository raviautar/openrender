// Small words in an animation keep the space between them: a font that runs wider when it is small (the Mac's own) is
// drawn as wide as it was measured. A real Chrome (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a caption and a small label keep the space between their words, at the size they are drawn", { skip, timeout: 60000 }, async () => {
  await journey(async (J) => {
    const id = (await J.call("/api/artifacts", { type: "motion", title: "Market" })).id;
    await J.open(`/a/${id}`, 1200);
    // The widest stretch without a light pixel between the first and the last one of a row of the picture, in frame pixels.
    const gaps = await J.run(`(async () => {
      const { createStage } = await import("/viewer/motion-stage.js"), out = {};
      for (const [name, size, more] of [["caption", 16, { captions: [{ id: "c", from: 0, to: 2, text: "Fresh beans" }], captionStyle: { size: 16, plate: "none" } }], ["label", 11, { el: 11 }], ["title", 60, { el: 60 }]]) {
        const canvas = document.createElement("canvas"), { el, ...rest } = more, k = 4;
        const motion = { v: 1, size: [640, 360], fps: 24, background: "#000000", scenes: [{ id: "one", length: 2, elements: el ? [{ id: "t", type: "text", text: "Fresh beans", x: 320, y: 180, size: el, color: "#ffffff" }] : [] }], captions: [], sounds: [], ...rest };
        const stage = createStage({ canvas, data: { motion, vars: {}, fonts: [], k }, onLoaded() {}, ask() {} });
        stage.size(k);
        await stage.exact(1, { t: 1, n: 1 });
        const g = canvas.getContext("2d"), d = g.getImageData(0, 0, canvas.width, canvas.height).data, lit = new Uint8Array(canvas.width);
        for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) if (d[(y * canvas.width + x) * 4] > 90) lit[x] = 1;
        let a = lit.indexOf(1), z = lit.lastIndexOf(1), most = 0, run = 0;
        for (let x = a; x <= z; x++) { run = lit[x] ? 0 : run + 1; most = Math.max(most, run); }
        out[name] = [Math.round((most / k / size) * 100) / 100, a];
      }
      return out;
    })()`);
    for (const [name, [gap, at]] of Object.entries(gaps)) assert.ok(at > 0 && gap > 0.15, `${name}: ${gap} of a letter's size between the words, ${JSON.stringify(gaps)}`);
  });
});
