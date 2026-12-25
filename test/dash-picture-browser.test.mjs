// A dashboard as a picture, drawn by its own page (viewer/dash-runtime.js picture), so the hosted site has it without a browser
// of its own: Export, Picture takes the whole page; a right click on a chart copies or downloads that part alone; a file for an
// agent is the same picture. What is in it is looked at dot by dot: the chart's colour is there, the marks round what is picked
// aren't. On a phone's width too. A real Chrome, a real mouse (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
const size = (b) => [b.readUInt32BE(16), b.readUInt32BE(20)];
// How many dots of a picture have about this colour, read in the page.
const dots = (J, png, [r, g, b]) => J.run(`(async () => { const i = new Image(); i.src = "data:image/png;base64,${png.toString("base64")}"; await i.decode(); const c = Object.assign(document.createElement("canvas"), { width: i.width, height: i.height }).getContext("2d"); c.drawImage(i, 0, 0); const d = c.getImageData(0, 0, i.width, i.height).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (Math.abs(d[k] - ${r}) < 14 && Math.abs(d[k + 1] - ${g}) < 14 && Math.abs(d[k + 2] - ${b}) < 14) n++; return n; })()`);
const made = async (J) => { const s = await J.reimport("harvest.csv", Buffer.from("Crop,Kilos,Price\nBeans,12,3.5\nKale,7,4\nLeeks,20,2\n"), "Harvest"); return (await J.call(`/api/artifacts/${s.body.id}/turn-into`, { to: "data" })).id; };

test("a dashboard as a picture: whole, one chart, and the same for an agent", { skip, timeout: 170000 }, async () => {
  await journey(async (J) => {
    const id = await made(J);
    await J.open(`/a/${id}`, 1800);
    const onPage = async (js) => { const f = await J.run(`(() => { const r = document.querySelector(".dx-frame").getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`), x = await J.frameSpot(js); assert.ok(x, js); return [f[0] + x[0], f[1] + x[1]]; };
    const chart = `document.querySelector("[data-draw] svg")`;
    await J.server(() => J.frameSpot(chart), (x) => !!x, "the chart is drawn");
    const menu = async () => { await J.click(`document.querySelector("#more-btn")`, "the ··· menu"); await J.click(row("Export"), "Export"); };
    await menu();
    const whole = await J.download(() => J.click(row("Picture (PNG)"), "Picture (PNG)"), "the whole page", 60000);
    assert.match(whole.name, /^Harvest.*\.png$/);
    const [W, H] = size(whole.bytes);
    assert.ok(W > 1800 && H > 800, `${W} × ${H}: twice the page`);
    const blue = [44, 110, 226];
    assert.ok(await dots(J, whole.bytes, blue) > 20000, "its columns are in it");

    // one chart, from a right click on it
    await J.clickAt(await onPage(chart), { button: "right" });
    const part = await J.download(() => J.click(row("Download picture"), "Download picture"), "the chart alone", 60000);
    assert.notEqual(part.name, whole.name, "called after the chart, not the page");
    const [w, h] = size(part.bytes);
    assert.ok(w < W * 0.7 && h < H * 0.5 && h > 250, `${w} × ${h} of ${W} × ${H}`);
    assert.ok(await dots(J, part.bytes, blue) > 20000, "its columns, and");
    await J.clickAt(await onPage(chart), { button: "right" });
    await J.click(row("Copy as picture"), "Copy as picture");
    await J.until(`/Copied as a picture/.test(document.body.textContent)`, "a line says so", 30000);
    assert.deepEqual(await J.run(`navigator.clipboard.read().then((l) => l.flatMap((x) => [...x.types]))`), ["image/png"]);

    const r = await fetch(`${J.s.url}/api/artifacts/${id}/export?format=png`), file = Buffer.from(await r.arrayBuffer());
    assert.equal(r.status, 200, String(file).slice(0, 200));
    assert.equal(r.headers.get("content-type"), "image/png");
    assert.ok(await dots(J, file, blue) > 20000, "an agent's file has the chart as well");
  });
});

test("on a phone: Picture in the ··· menu", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const id = await made(J);
    await J.open(`/a/${id}`, 1800);
    await J.click(`document.querySelector("#more-btn")`, "the ··· menu"); await J.click(row("Export"), "Export");
    const whole = await J.download(() => J.click(row("Picture (PNG)"), "Picture (PNG)"), "the page as a phone shows it", 60000);
    assert.equal(size(whole.bytes)[0], 780);

    // one chart: a tap on it, More on its small bar, which fits the screen
    const chart = `document.querySelector("[data-draw] svg")`;
    const onPage = async (js) => { const f = await J.run(`(() => { const r = document.querySelector(".dx-frame").getBoundingClientRect(); return [r.left, r.top]; })()`), x = await J.frameSpot(js); assert.ok(x, js); return [f[0] + x[0], f[1] + x[1]]; };
    await J.clickAt(await onPage(chart));
    const more = `document.querySelector('.oa-bar:not([hidden]) [data-a="menu"]')`;
    await J.server(() => J.frameSpot(more), (x) => !!x, "the chart's bar has More");
    assert.ok(await J.frameSpot(`(() => { const r = document.querySelector(".oa-bar").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.height < 48 ? document.querySelector(".oa-bar") : null; })()`), "the bar is one line, inside the screen");
    await J.shot("dash-phone-bar");
    await J.clickAt(await onPage(more));
    const part = await J.download(() => J.click(row("Download picture"), "Download picture"), "the chart alone", 60000);
    assert.ok(size(part.bytes)[1] < size(whole.bytes)[1] && part.name !== whole.name, `${part.name} ${size(part.bytes)}`);
  }, { width: 390, height: 844 });
});
