// A whiteboard out of the page by hand: only the picked things as PNG and as SVG, the page as SVG, every page as one PDF, from
// the ··· menu; Copy as SVG and PNG from a right click. The files are what was picked and no more, the .svg opens as a
// picture by itself, and on a phone the menu has the same. A real Chrome, a real mouse (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { journey, skip } from "./journey-kit.mjs";

const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
const sticky = (words) => `[...document.querySelectorAll("#stage .wb-item")].find((x) => x.textContent.includes(${JSON.stringify(words)}))`;
const pngSize = (b) => [b.readUInt32BE(16), b.readUInt32BE(20)];

test("a whiteboard out as SVG and PDF, and only what is picked", { skip, timeout: 170000 }, async () => {
  await journey(async (J) => {
    const id = (await J.call("/api/artifacts", { type: "whiteboard", title: "Garden" })).id;
    const page2 = await J.call(`/api/artifacts/${id}/board/ops`, { ops: [
      { op: "item.add", id: "a", item: { kind: "sticky", x: 0, y: 0, w: 160, h: 160, text: "Order seeds" } },
      { op: "item.add", id: "b", item: { kind: "shape", shape: "rect", x: 300, y: 20, w: 200, h: 120, text: "Dig beds" } },
      { op: "item.add", id: "c", item: { kind: "connector", from: { item: "a" }, to: { item: "b" } } },
      { op: "item.add", id: "far", item: { kind: "text", x: 1400, y: 900, text: "Later" } },
      { op: "page.add", page: { id: "p2", name: "Next year" } }, { op: "item.add", id: "z", item: { kind: "sticky", page: "p2", x: 0, y: 0, w: 160, h: 160, text: "Greenhouse" } },
    ] });
    assert.ok(page2);
    await J.open(`/a/${id}`, 1500);
    const menu = async () => { await J.click(`document.querySelector("#more-btn")`, "the ··· menu"); await J.click(row("Export"), "Export"); await J.until(`!!(${row("This page as SVG")})`, "This page as SVG is there"); };

    await menu();
    assert.equal(await J.run(`!!(${row("Selected item as PNG")})`), false, "nothing is picked: nothing about picked things");
    const whole = await J.download(() => J.click(row("This page as SVG"), "This page as SVG"), "the page's .svg");
    assert.match(whole.name, /^Garden - .*\.svg$/);
    const svg = String(whole.bytes);
    assert.match(svg, /Order seeds/); assert.match(svg, /Later/); assert.doesNotMatch(svg, /Greenhouse/);
    const drawn = await J.run(`new Promise((ok) => { const i = new Image(); i.onload = () => ok([i.naturalWidth, i.naturalHeight]); i.onerror = () => ok(null); i.src = "data:image/svg+xml;base64,${whole.bytes.toString("base64")}"; })`);
    assert.ok(drawn && drawn[0] > 1400, `it opens as a picture by itself (${drawn})`);

    // two picked: only they, with the arrow between them
    await J.click(sticky("Order seeds"), "the sticky");
    await J.clickAt(await J.spot(sticky("Dig beds")), { modifiers: 8 });
    await J.until(`window.openRender.selection.length === 2`, "two picked");
    await menu();
    const part = await J.download(() => J.click(row("2 selected items as PNG"), "2 selected items as PNG"), "the picked things as PNG", 60000);
    const [w, h] = pngSize(part.bytes);
    assert.ok(w > 1000 && w < 1300 && h > 380 && h < 560, `${w} × ${h}: twice the 500 × 160 they take, with a margin`);
    const edge = await J.run(`(async () => { const i = new Image(); i.src = "data:image/png;base64,${part.bytes.toString("base64")}"; await i.decode(); const c = new OffscreenCanvas(i.width, 24), g = c.getContext("2d"); g.drawImage(i, 0, 0); return new Set(new Uint32Array(g.getImageData(0, 0, i.width, 24).data.buffer)).size; })()`);
    assert.equal(edge, 1, "nothing round them: the board's lines or dots are not in the picture, as they aren't in the .svg");
    await J.until(`window.openRender.selection.length === 2`, "still picked");
    await menu();
    const psvg = String((await J.download(() => J.click(row("2 selected items as SVG"), "2 selected items as SVG"), "the picked things as SVG")).bytes);
    assert.match(psvg, /Dig beds/); assert.doesNotMatch(psvg, /Later/);

    // a right click: Copy as SVG, then PNG
    await J.clickAt(await J.spot(sticky("Order seeds")), { button: "right" });
    await J.click(row("Copy as"), "Copy as"); await J.click(row("SVG"), "SVG");
    await J.toast(/Copied as SVG/, "a line says so");
    assert.match(await J.run(`navigator.clipboard.readText()`), /^<svg [^]*Order seeds/);
    await J.clickAt(await J.spot(sticky("Order seeds")), { button: "right" });
    await J.click(row("Copy as"), "Copy as"); await J.click(row("PNG"), "PNG");
    await J.until(`/Copied as PNG/.test(document.body.textContent)`, "a line says so", 60000);
    assert.deepEqual(await J.run(`navigator.clipboard.read().then((l) => l.flatMap((x) => [...x.types]))`), ["image/png"]);
    // and the same two as files, from the same menu; the line says which file
    for (const kind of ["SVG", "PNG"]) {
      await J.clickAt(await J.spot(sticky("Order seeds")), { button: "right" });
      await J.click(row("Save as"), "Save as");
      const f = await J.download(() => J.click(row(kind), kind), `the picked things as a file, ${kind}`, 60000);
      assert.ok(f.name.startsWith("Garden") && f.name.endsWith(kind.toLowerCase()), f.name);
      if (kind === "SVG") { assert.match(String(f.bytes), /Dig beds/); assert.doesNotMatch(String(f.bytes), /Later/); } else assert.deepEqual(pngSize(f.bytes), [w, h]);
      await J.until(`document.body.textContent.includes(${JSON.stringify(`Exported ${f.name}`)})`, "the line names the file");
    }

    await menu();
    const pdf = await J.download(() => J.click(row("Whole board as PDF"), "Whole board as PDF"), "the board's PDF", 90000);
    assert.equal(pdf.name, "Garden.pdf");
    assert.equal((pdf.bytes.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g) || []).length, 2, "a page for each of its two pages");
    // words as words, to select and to search: its fonts say which letters they draw
    const letters = new Set();
    for (const m of pdf.bytes.toString("latin1").matchAll(/stream\r?\n/g)) {
      let t = "";
      try { t = zlib.inflateSync(pdf.bytes.subarray(m.index + m[0].length), { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString("latin1"); } catch {}
      if (!t.includes("begincmap")) continue;
      for (const [, code] of t.matchAll(/^<[\dA-F]+> <([\dA-F]{4})>$/gm)) letters.add(String.fromCharCode(parseInt(code, 16)));
      for (const [, a, b, code] of t.matchAll(/^<([\dA-F]+)> <([\dA-F]+)> <([\dA-F]{4})>$/gm)) for (let k = 0; k <= parseInt(b, 16) - parseInt(a, 16); k++) letters.add(String.fromCharCode(parseInt(code, 16) + k));
    }
    assert.deepEqual([..."OrderseedsDigbdsLaterGrnhou"].filter((x) => !letters.has(x)), [], `the letters its words are made of: ${[...letters].join("")}`);
    if (process.env.JOURNEY_SHOTS) fs.writeFileSync(`${process.env.JOURNEY_SHOTS}/board.pdf`, pdf.bytes);
  });
});

test("on a phone the ··· menu has the same, and it fits", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const id = (await J.call("/api/artifacts", { type: "whiteboard", title: "Garden" })).id;
    await J.call(`/api/artifacts/${id}/board/ops`, { ops: [{ op: "item.add", id: "a", item: { kind: "sticky", x: 0, y: 0, w: 160, h: 160, text: "Order seeds" } }] });
    await J.open(`/a/${id}`, 1500);
    await J.click(`document.querySelector("#more-btn")`, "the ··· menu"); await J.click(row("Export"), "Export");
    await J.until(`!!(${row("This page as PNG")}) && !!(${row("This page as SVG")}) && !!(${row("Whole board as PDF")})`, "PNG, SVG and PDF are there");
    const file = await J.download(() => J.click(row("This page as SVG"), "This page as SVG"), "the .svg");
    assert.match(String(file.bytes), /Order seeds/);
  }, { width: 390, height: 844 });
});
