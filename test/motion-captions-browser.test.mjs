// All captions of an animation in one card, in a real Chrome with real mouse and keys: a pasted text becomes captions
// over the voice that is there, one ⌘Z takes them out; another word in one of them leaves the others' times alone; words
// typed are not lost to one Escape; and captions written first are put to a voice recorded after them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";
import { hum, LINES, GAPS } from "./hum.mjs";

test("captions are pasted as a text, timed to the voice, and changed all in one card", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const v = hum(LINES, GAPS), total = Math.ceil(v.seconds) + 3, a = await J.call("/api/artifacts", { type: "motion", title: "Ledger" });
    const put = await fetch(new URL(`/api/artifacts/${a.id}/files/assets/take.wav`, J.s.url), { method: "PUT", body: v.wav, headers: { "content-type": "application/octet-stream" } }); assert.equal(put.ok, true);
    await J.call(`/api/artifacts/${a.id}/motion`, { motion: { size: [1280, 720], fps: 30, scenes: [{ id: "a", name: "All", length: total, elements: [] }], captions: [], sounds: [{ id: "take", name: "Take 1", src: "assets/take.wav", at: 1 }] } }, "PUT");
    const captions = async () => (await J.call(`/api/artifacts/${a.id}/motion`)).motion.captions, SAY = `document.querySelector(".mo-says .mr-say").textContent`;
    await J.open(a.url);
    await J.until(`document.querySelectorAll(".mo-time .mt-row").length > 0`, "the timeline is shown");
    const card = async () => { await J.click(`document.querySelector(".mo-add")`, "Add"); await J.click(`[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => /^All captions/.test(b.textContent))`, "All captions"); await J.until(`!!document.querySelector(".mo-says textarea")`, "the card is there"); };
    const gone = () => J.until(`!document.querySelector(".mo-says")`, "the card closes");

    await card();
    // the first four in one paragraph, as somebody pastes it: cut at its sentences
    await J.type(`${LINES.slice(0, 4).join(" ")}\n${LINES[4]}\n${LINES[5]}`);
    await J.until(`/^6 captions, 0:01\\.5 to 0:/.test(${SAY})`, "it says what it comes to", 15000);
    await J.click(`document.querySelector('.mo-says [data-c="save"]')`, "Add"); await gone();
    const first = await J.server(captions, (c) => c.length === 6, "they are in"); assert.deepEqual(first.map((c) => c.text), LINES);
    first.forEach((c, i) => assert.ok(Math.abs(c.from + 0.08 - 1 - v.starts[i]) < 0.15, `${c.text} at ${c.from}, said at ${(1 + v.starts[i]).toFixed(2)}`));

    // a word in the last one, and one more: the others are as they were
    await card(); assert.equal(await J.run(`document.querySelector(".mo-says textarea").value`), LINES.join("\n"));
    await J.type(" Really.\nBye."); await J.until(`/^7 captions/.test(${SAY})`, "seven"); await J.key("meta+Enter"); await gone();
    const more = await J.server(captions, (c) => c.length === 7, "⌘Return saves"); assert.deepEqual(more.slice(0, 5), first.slice(0, 5)); assert.deepEqual(more[5], { ...first[5], text: `${LINES[5]} Really.` }); assert.ok(more[6].from >= more[5].to);
    await J.key("meta+z"); assert.deepEqual(await J.server(captions, (c) => c.length === 6, "one ⌘Z"), first);

    // Escape asks once before it leaves words behind
    await card(); await J.type("x"); await J.key("Escape"); assert.match(await J.run(SAY), /Press Escape again/); await J.key("Escape"); await gone(); assert.deepEqual(await captions(), first);
    // all of it taken out: Save removes them, ⌘Z brings them back
    await card(); await J.key("meta+a"); await J.key("Backspace"); await J.until(`/Save removes them all/.test(${SAY})`, "it says so"); await J.click(`document.querySelector('.mo-says [data-c="save"]')`, "Save"); await J.server(captions, (c) => !c.length, "none are left"); await J.key("meta+z"); await J.server(captions, (c) => c.length === 6, "they are back");
  });
});
