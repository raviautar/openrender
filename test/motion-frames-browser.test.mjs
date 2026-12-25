// Export, Clear background (PNG frames), by hand: a .zip with a PNG for each frame, see-through where only the ground was, and
// the animation on the page as it was afterwards. With the ground when asked. A real Chrome (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";
import { readZip } from "../lib/zip.mjs";

const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
// a PNG's size, the dot in its corner and the one in its middle, read in the page
const dots = (J, png) => J.run(`(async () => { const i = new Image(); i.src = "data:image/png;base64,${png.toString("base64")}"; await i.decode(); const c = Object.assign(document.createElement("canvas"), { width: i.width, height: i.height }).getContext("2d"); c.drawImage(i, 0, 0); const d = (x, y) => [...c.getImageData(x, y, 1, 1).data]; return [i.width, i.height, d(3, 3), d(i.width >> 1, i.height >> 1)]; })()`);

test("frames for a video editor: a PNG each, clear where only the ground was; or with it", { skip, timeout: 150000 }, async () => {
  await journey(async (J) => {
    const id = (await J.call("/api/artifacts", { type: "motion", title: "Lower third" })).id;
    const motion = { size: [640, 360], fps: 12, background: "#fdf3d8", scenes: [{ id: "one", name: "Name", length: 1, background: "#0a3d2c", elements: [{ id: "bar", type: "shape", shape: "rect", x: 320, y: 180, w: 300, h: 80, fill: "#e4572e" }] }, { id: "two", name: "End", length: 0.5, elements: [] }] };
    const now = await J.call(`/api/artifacts/${id}/motion`);
    const put = await J.call(`/api/artifacts/${id}/motion`, { motion, base: now.hash }, "PUT");
    assert.ok(!put.error, JSON.stringify(put).slice(0, 300));
    await J.open(`/a/${id}`, 1500);
    const out = async (ground) => {
      await J.click(`document.querySelector("#more-btn")`, "the ··· menu"); await J.click(row("Export"), "Export"); await J.click(row("Clear background (PNG frames)"), "Clear background (PNG frames)");
      await J.until(`document.querySelector("dialog.mo-export[open]")`, "its window");
      if (ground) await J.run(`(() => { const s = document.querySelector("dialog.mo-export select[name=ground]"); s.value = "${ground}"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
      return J.download(() => J.click(`document.querySelector("dialog.mo-export [data-go]")`, "Make it"), "the frames", 60000);
    };
    // Meanwhile the picture on the page stays as it stood: what covers the frame, read at the corner while it is made.
    await J.run(`(() => { globalThis.stood = []; const n = new MutationObserver(() => { const c = document.querySelector(".mo-still"); if (c) stood.push([...c.getContext("2d").getImageData(4, 4, 1, 1).data].join()); }); n.observe(document.querySelector(".mo-paper"), { childList: true }); })()`);
    const clear = await out();
    assert.equal(clear.name, "Lower third 12 fps.zip", "how many to a second is in its name");
    const files = readZip(clear.bytes);
    assert.deepEqual([files.length, files[0].name, files.at(-1).name], [18, "Lower third_0001.png", "Lower third_0018.png"]);
    assert.deepEqual(await dots(J, files[4].data), [640, 360, [0, 0, 0, 0], [228, 87, 46, 255]], "clear in the corner, the bar in the middle");
    await J.until(`!document.querySelector("dialog.mo-export")`, "the window closes");
    assert.deepEqual(await J.run(`stood`), ["10,61,44,255"], "the ground stayed on the page");
    await J.until(`!document.querySelector(".mo-still")`, "and what stood over it goes");
    const own = readZip((await out("own")).bytes);
    assert.deepEqual((await dots(J, own[4].data)).slice(2), [[10, 61, 44, 255], [228, 87, 46, 255]], "with its ground when asked");
    assert.equal((await J.call(`/api/artifacts/${id}/motion`)).motion?.background ?? "#fdf3d8", "#fdf3d8", "the animation has its ground");
  });
});
