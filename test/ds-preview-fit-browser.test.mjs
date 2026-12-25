// A component's preview on a design system's page (viewer/ds.js) is shown whole: as wide as the card on a phone, under
// its name (it was a strip of 100 px beside it), and smaller where it is wider than its place. One that fits is as it was.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const mark = (h) => `<!-- @dsCard group="Pieces" height=${h} -->\n`;
const frames = `Object.fromEntries([...document.querySelectorAll(".ds-comps [data-row]")].map((r) => { const f = r.querySelector("iframe").getBoundingClientRect(), b = r.querySelector(".ds-fit").getBoundingClientRect(), n = r.querySelector(".ds-cname").getBoundingClientRect(); return [r.dataset.row, { wide: r.querySelector("iframe").offsetWidth, shown: Math.round(f.width), tall: Math.round(f.height), box: Math.round(b.height), right: Math.round(f.right), under: b.top >= n.bottom, place: Math.round(b.width) }]; }))`;

test("a component's preview is whole on a phone and on a computer, whatever its width", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "ds", title: "Shop signs" });
    await J.call(`/api/artifacts/${a.id}/ds/files`, { files: {
      "components/Sign/preview.html": `${mark(200)}<div style="width:900px;height:200px;background:#246">Open</div>`,
      "components/Tag/preview.html": `${mark(80)}<button style="height:48px">Buy a book</button>`,
    } });
    await J.open(a.url);
    await J.until(`(() => { const x = ${frames}; return x.Sign?.wide > 900 && x.Tag?.tall >= 80; })()`, "both previews measured");
    let x = await J.run(frames);
    assert.ok(x.Sign.shown <= x.Sign.place && x.Sign.shown > x.Sign.place - 3, `the sign is as wide as its place: ${JSON.stringify(x.Sign)}`);
    assert.ok(Math.abs(x.Sign.box - x.Sign.tall) <= 1 && x.Sign.tall < 232, "and its place as tall as it is shown");
    assert.equal(x.Tag.wide, x.Tag.place, "one that fits is not made smaller"); assert.equal(x.Tag.shown, x.Tag.place);
    await J.b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, J.S);
    await J.until(`(() => { const x = ${frames}; return x.Sign?.shown < 390 && x.Sign.wide > 900 && x.Tag?.shown < 390; })()`, "the same on a phone");
    x = await J.run(frames);
    for (const n of ["Sign", "Tag"]) { assert.ok(x[n].shown > 300 && x[n].right <= 390, `${n} is as wide as the card: ${JSON.stringify(x[n])}`); assert.ok(x[n].under, `${n} stands under its name`); }
    assert.equal(x.Tag.wide, x.Tag.place);
  });
});
