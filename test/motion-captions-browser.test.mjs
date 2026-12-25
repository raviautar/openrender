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
    const captions = async () => (await J.call(`/api/artifacts/${a.id}/motion`)).motion.captions, SAY = `document.querySelector(".mo-says .mc-say").textContent`;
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

test("captions written first are put to the voice recorded after them, one press away", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "motion", title: "Script" }), text = ["Forty loaves.", "All gone by nine."];
    await J.call(`/api/artifacts/${a.id}/motion`, { motion: { size: [1280, 720], fps: 30, scenes: [{ id: "a", name: "All", length: 20, elements: [] }], captions: text.map((t, i) => ({ id: `c${i + 1}`, from: 10 + i * 3, to: 12 + i * 3, text: t })) } }, "PUT");
    const motion = async () => (await J.call(`/api/artifacts/${a.id}/motion`)).motion;
    await J.open(a.url); await J.until(`document.querySelectorAll(".mo-time .mt-row").length > 0`, "the timeline is shown");
    // (a microphone made in the page: a hum of 1.2 s, a pause of 0.7, a hum again; a real one is never asked for)
    await J.run(`(() => { navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(), o = c.createOscillator(), g = c.createGain(), out = c.createMediaStreamDestination(); g.gain.value = 0; for (let k = 0; k < 40; k++) { g.gain.setValueAtTime(0.4, c.currentTime + k * 1.9); g.gain.setValueAtTime(0, c.currentTime + k * 1.9 + 1.2); } o.connect(g); g.connect(out); o.start(); return out.stream; }; })()`);
    const row = (re) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => ${re}.test(b.textContent.trim()))`;
    await J.click(`document.querySelector(".mo-add")`, "Add"); await J.click(row("/^Record/"), "Record"); await J.click(row("/^Your voice/"), "Your voice");
    await J.until(`document.querySelector(".mo-rec [data-do=go]:not(:disabled)")`, "Record can be pressed"); await J.click(`document.querySelector(".mo-rec [data-do=go]")`, "Record");
    await J.until(`document.querySelector(".mo-rec[data-state=recording]")`, "it records", 15000); await new Promise((r) => setTimeout(r, 5000)); await J.click(`document.querySelector(".mo-rec [data-do=stop]")`, "Stop");
    await J.until(`/Fit the captions to it/.test(document.querySelector(".toast button")?.textContent)`, "it offers to fit them", 20000);
    const before = await motion(); assert.equal(before.captions[0].from, 10);
    await J.click(`document.querySelector(".toast button")`, "Fit the captions to it");
    const m = await J.server(motion, (x) => x.captions[0].from < 5, "they stand over the voice"); assert.deepEqual(m.captions.map((c) => [c.id, c.text]), [["c1", text[0]], ["c2", text[1]]]); assert.ok(m.captions[1].to < 12 && m.captions[1].from >= m.captions[0].to);
    await J.key("meta+z"); assert.deepEqual((await J.server(motion, (x) => x.captions[0].from === 10, "one ⌘Z")).captions, before.captions);
  });
});
