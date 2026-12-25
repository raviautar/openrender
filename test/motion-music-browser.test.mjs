// Music and effects made by code on an animation's page, in a real Chrome with real mouse and keys: picked by ear, changed
// beside the sound, copied, pasted, doubled and cut on the timeline. And out again: Export, Clear background (PNG
// frames) has what stands on the background and nothing of it, also while one scene covers the other.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";
import { readZip } from "../lib/zip.mjs";
import { pixels } from "../lib/png.mjs";

const MOTION = { size: [1280, 720], fps: 30, scenes: [
  { id: "a", name: "Dawn", length: 3, elements: [{ id: "title", type: "text", text: "Fresh bread", x: 640, y: 300, size: 90 }] },
  { id: "b", name: "Open", length: 2, elements: [{ id: "end", type: "text", text: "Open at dawn", size: 80 }] }],
  captions: [{ id: "c1", scene: "a", from: 0.5, to: 2.5, text: "Forty loaves" }] };
test("an animation goes out as frames with a clear background, through a wipe and a dip too", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const box = (id, x, fill) => ({ id, type: "shape", shape: "rect", x, y: 90, w: 60, h: 60, fill });
    const a = await J.call("/api/artifacts", { type: "motion", title: "Lower third" });
    await J.call(`/api/artifacts/${a.id}/motion`, { motion: { size: [320, 180], fps: 24, background: "#204060", scenes: [
      { id: "a", name: "One", length: 1, background: "#ffffff", elements: [box("left", 80, "#d9582b")] },
      { id: "b", name: "Two", length: 1, background: "#000000", transition: { type: "wipe", length: 0.5, direction: "left" }, elements: [box("right", 240, "#1f7a4d")] },
      { id: "c", name: "Three", length: 1, transition: { type: "dip", length: 0.5 }, elements: [box("mid", 160, "#1f7a4d")] }] } }, "PUT");
    await J.open(a.url);
    await J.until(`document.querySelectorAll(".mo-time .mt-row").length > 0`, "the timeline is shown");
    const f = await J.download(async () => {
      await J.menu("Export", "Clear background (PNG frames)");
      await J.until(`/DaVinci Resolve, Premiere and After Effects/.test(document.querySelector(".mo-export .mx-say")?.textContent)`, "it says what opens them");
      await J.click(`document.querySelector(".mo-export [data-go]")`, "Make it");
    }, "the frames");
    assert.equal(f.name, "Lower third 24 fps.zip");
    const files = readZip(f.bytes); assert.equal(files.length, 72);
    const at = (i) => { const { px, w, h } = pixels(files[i].data); assert.deepEqual([w, h], [320, 180]); return (x, y) => [...px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)]; }, near = (c, want) => c[3] === 255 && want.every((v, i) => Math.abs(v - c[i]) <= 3);
    const one = at(12); assert.equal(one(5, 5)[3], 0, "no background"); assert.equal(one(240, 90)[3], 0); assert.ok(near(one(80, 90), [217, 88, 43]), `the shape as it is: ${one(80, 90)}`);
    // a wipe from the right, half way: the second scene's half has nothing of the first
    const wipe = at(30); assert.ok(near(wipe(80, 90), [217, 88, 43])); assert.ok(near(wipe(240, 90), [31, 122, 77])); assert.equal(wipe(200, 20)[3], 0);
    const later = at(34); assert.equal(later(80, 90)[3], 0, "covered, the first scene is gone, not under it");
    // a dip goes through nothing, not through black
    const dip = at(54); assert.ok([0, 80, 160, 240].every((x) => dip(x, 20)[3] === 0 && dip(x, 90)[3] < 40), "nothing black in between");
  });
});

test("music and effects are picked by ear, changed beside the sound, and copied, pasted and cut on the timeline", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "motion", title: "Bakery" });
    await J.call(`/api/artifacts/${a.id}/motion`, { motion: MOTION }, "PUT");
    const motion = async () => (await J.call(`/api/artifacts/${a.id}/motion`)).motion, sounds = async () => (await motion()).sounds;
    await J.open(a.url);
    await J.until(`document.querySelectorAll(".mo-time .mt-row").length > 0`, "the timeline is shown");
    const at = async (t) => { await J.click(`document.querySelector(".mo-clock input")`, "the clock"); await J.key("meta+a"); await J.type(t); await J.key("Enter"); };
    const card = async () => { await J.click(`document.querySelector(".mo-add")`, "Add"); await J.click(`[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => /^Music and effects/.test(b.textContent))`, "Music and effects"); };
    const ready = () => J.until(`document.querySelector('.mo-music [data-m="add"]').disabled === false`, "it is made", 15000);
    const add = async () => { await J.click(`document.querySelector('.mo-music [data-m="add"]')`, "Add"); await J.until(`!document.querySelector(".mo-music")`, "it is on the timeline", 15000); };

    await card(); await J.click(`document.querySelector('[data-mood="bright"]')`, "Bright"); await ready();
    assert.match(await J.run(`document.querySelector(".mo-music .mc-say").textContent`), /^5 s, as long as the animation/); await add();
    let list = await J.server(sounds, (s) => s.length === 1, "the music is in"); assert.deepEqual([list[0].name, list[0].at], ["Music, bright", 0]);
    // its mood changed beside it: another file, one step back
    await J.until(`!!document.querySelector("#mp-mk-mood")`, "what it is made from is beside it");
    await J.run(`(() => { const s = document.querySelector("#mp-mk-mood"); s.value = "calm"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    const other = (await J.server(sounds, (s) => s[0].name === "Music, calm", "another mood is another piece", 15000))[0]; assert.notEqual(other.src, list[0].src);
    await J.key("meta+z"); await J.server(sounds, (s) => s[0].name === "Music, bright" && s[0].src === list[0].src, "and one ⌘Z brings the first back");

    // an effect goes in where the time stands; ⌘D, ⌘C and ⌘V; they share a row
    // (its file is read slowly here: ⌘D pressed before its length is known waits for it)
    await J.run(`(() => { const P = (globalThis.OfflineAudioContext || webkitOfflineAudioContext).prototype, was = BaseAudioContext.prototype.decodeAudioData; P.decodeAudioData = async function (b) { await new Promise((r) => setTimeout(r, 1500)); return was.call(this, b); }; })()`);
    await at("1"); await card(); await J.click(`document.querySelector('[data-effect="pop"]')`, "Pop"); await ready(); await add();
    await J.server(sounds, (s) => s[1]?.at === 1, "at 1 s"); await J.key("meta+d"); const three = await J.server(sounds, (s) => s.length === 3, "⌘D"); assert.ok(three[2].at > 1.05, `the copy comes after it, not on top of it (at ${three[2].at})`); await J.key("meta+c"); await at("4"); await J.run("document.activeElement.blur()"); await J.key("meta+v");
    await J.server(sounds, (s) => s.length === 4 && s[3].at === 4, "pasted where the time stands");
    await J.until(`document.querySelectorAll(".mt-sound").length === 2`, "the three pops are in one row, the music in its own");
    // S cuts a caption with its words
    await J.click(`document.querySelector('.mt-b[data-caption="c1"]')`, "the caption"); await at("1.5"); await J.run("document.activeElement.blur()"); await J.key("s");
    const caps = await J.server(async () => (await motion()).captions, (c) => c.length === 2, "S cuts it"); assert.deepEqual(caps.map((c) => c.text), ["Forty", "loaves"]); assert.equal((await motion()).scenes.length, 2, "the scene is whole");
  });
});
