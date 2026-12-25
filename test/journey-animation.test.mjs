// An animation, the way through it as a person goes: its words typed over on the picture, a shape deleted, undone and
// redone, a shape duplicated, copied and pasted, a picture pasted from outside, comment on the picture, reply and
// resolve with its Undo, rename, every export, every row of the title menu once, duplicate, Delete and back from the
// Trash. Real mouse, keys, clipboard and downloads (test/journey-kit.mjs); each step checked on the page and on the
// server. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip, looksLike } from "./journey-kit.mjs";
import { writePng } from "../lib/png.mjs";

const MOTION = { size: [1920, 1080], fps: 30, scenes: [
  { id: "a", length: 4, elements: [
    { id: "title", type: "text", text: "Fresh bread", x: 960, y: 540, size: 140 },
    { id: "dot", type: "shape", shape: "ellipse", x: 300, y: 300, w: 200, h: 200, fill: "#ff8a3d" }] },
  { id: "b", length: 3, elements: [{ id: "end", type: "text", text: "Open at dawn", size: 120 }] }] };
const PNG = writePng(Buffer.alloc(60 * 40 * 4, 200), 60, 40);

test("an animation, the whole way through as a person goes", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "motion", title: "Journey animation" });
    await J.call(`/api/artifacts/${a.id}/motion`, { motion: MOTION }, "PUT");
    const motion = async () => (await J.call(`/api/artifacts/${a.id}/motion`)).motion;
    const els = (m) => m.scenes.flatMap((s) => s.elements);
    const text = (m, id) => els(m).find((e) => e.id === id)?.text;
    // a spot on the picture, in the animation's own units (1920 x 1080)
    const onPicture = async (x, y) => J.run(`(() => { const r = document.querySelector(".mo-paper").getBoundingClientRect(); return [r.left + ${x} / 1920 * r.width, r.top + ${y} / 1080 * r.height]; })()`);
    await J.open(a.url);
    await J.until(`!!document.querySelector(".mo-paper") && document.querySelectorAll(".mo-time .mt-row").length > 0`, "the picture and the timeline are shown");

    // type over the words on the picture
    J.mark("type");
    await J.clickAt(await onPicture(960, 540), { count: 2 });
    await J.until(`document.activeElement?.matches("textarea.mo-text")`, "a double-click on the words opens them for typing");
    await J.key("End");
    await J.type(" today");
    await J.key("Escape");
    await J.server(motion, (m) => text(m, "title") === "Fresh bread today", "words typed on the picture are kept");
    await J.until(`document.querySelector(".mo-time")?.textContent.includes("Fresh bread today")`, "the timeline says the new words");

    // delete a shape, undo, redo
    J.mark("delete, undo, redo");
    await J.clickAt(await onPicture(300, 300));
    await J.until(`document.querySelector(".mo-props")?.textContent.startsWith("Dot")`, "a click on the shape picks it");
    await J.key("Backspace");
    await J.server(motion, (m) => !els(m).some((e) => e.id === "dot"), "Backspace deletes the picked shape");
    await J.key("meta+z");
    await J.server(motion, (m) => els(m).some((e) => e.id === "dot"), "Undo brings it back");
    await J.key("meta+shift+z");
    await J.server(motion, (m) => !els(m).some((e) => e.id === "dot"), "Redo deletes it again");
    await J.key("meta+z");
    await J.server(motion, (m) => els(m).some((e) => e.id === "dot"), "and Undo once more");
    await J.key("meta+z");
    await J.server(motion, (m) => text(m, "title") === "Fresh bread", "Undo takes the typing back too");
    await J.key("meta+shift+z");
    await J.server(motion, (m) => text(m, "title") === "Fresh bread today", "and Redo puts it back");

    // duplicate a shape with ⌘D, then copy and paste it with ⌘C and ⌘V
    J.mark("duplicate a shape");
    const count = async () => els(await motion()).length;
    const n0 = await count();
    await J.clickAt(await onPicture(300, 300));
    await J.until(`document.querySelector(".mo-props")?.textContent.startsWith("Dot")`, "a click on the shape picks it");
    await J.key("meta+d");
    await J.server(count, (n) => n === n0 + 1, "⌘D makes one more");
    await J.key("meta+z");
    await J.server(count, (n) => n === n0, "Undo takes the copy off");
    await J.clickAt(await onPicture(300, 300));
    await J.until(`document.querySelector(".mo-props")?.textContent.startsWith("Dot")`, "a click on the shape picks it");
    await J.key("meta+c");
    await J.wait(200);
    await J.key("meta+v");
    await J.server(count, (n) => n === n0 + 1, "⌘C and ⌘V make one more");
    await J.key("meta+z");
    await J.server(count, (n) => n === n0, "Undo takes the pasted one off");

    // a picture from outside
    J.mark("paste from outside");
    await J.clickAt(await onPicture(1700, 900));
    await J.clipboard({ png: PNG });
    await J.paste();
    const pic = await J.server(motion, (m) => els(m).length === n0 + 1, "a pasted picture comes in");
    assert.ok(els(pic).some((e) => e.type === "image"), `as a picture (${JSON.stringify(els(pic).map((e) => e.type))})`);
    await J.key("meta+z");
    await J.server(count, (n) => n === n0, "Undo takes it off");

    J.mark("comment");
    const t = await J.commentFlow(a.id, async () => {
      await J.click(`document.querySelector('button[aria-label="Comment"]')`, "the comment button");
      await J.wait(300);
      await J.clickAt(await onPicture(1300, 800));
    }, { text: "Bigger words here?", reply: "Yes." });
    assert.ok(t.anchor, `the comment has a place (${JSON.stringify(t.anchor)})`);
    await J.key("Escape"); await J.key("Escape");

    J.mark("rename");
    await J.rename(a.id, "Journey animation renamed");

    J.mark("exports");
    const rows = await J.menuRows();
    const isVideo = ([p]) => p[0] === "Export" && /^(Video|GIF|Clear background)/.test(p.at(-1));
    const got = await J.exportsAll(rows.filter((r) => !isVideo(r)), async (f) => {
      if (/\.(json|html?)$/i.test(f.name)) assert.match(f.bytes.toString("utf8"), /Fresh bread today/, `${f.name} has the words`);
    });
    // a video and a GIF are made in a box of their own: Make it, at its smallest size
    for (const [p] of rows.filter(isVideo)) {
      J.mark(`  ${p.at(-1)}`);
      const f = await J.download(async () => {
        await J.menu(...p);
        await J.until(`document.querySelector("dialog.mo-export[open]")`, `${p.at(-1)} opens its box`);
        await J.run(`(() => { const s = document.querySelector("dialog.mo-export select[name=size]"); s.value = s.options[s.options.length - 1].value; s.dispatchEvent(new Event("change", { bubbles: true })); return 1; })()`);
        await J.click(`document.querySelector("dialog.mo-export [data-go]")`, "Make it");
      }, p.join(" > "), 90000);
      assert.ok(looksLike(f.name, f.bytes), `${p.at(-1)}: ${f.name} is a real file of its kind`);
      got.push(f.name);
      await J.key("Escape");
    }
    assert.ok(got.length >= 4, `the animation exports (${got.join(", ")})`);

    J.mark("menu rows");
    await J.menuPass(rows, a.url);
    assert.equal(text(await motion(), "title"), "Fresh bread today", "after every menu row the animation still holds its words");

    J.mark("duplicate, trash");
    const copy = await J.duplicate(a.id);
    assert.equal(text((await J.call(`/api/artifacts/${copy.id}/motion`)).motion, "title"), "Fresh bread today", "the copy holds the words");
    await J.open(a.url);
    await J.trashAndBack(a.id, a.url);
    assert.equal(text(await motion(), "title"), "Fresh bread today", "back from the Trash with its words");
  });
});
