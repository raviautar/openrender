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

test("what an agent changes while the card is open stays, a line both changed is said, and the × asks before typed words go", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "motion", title: "Bakery" }), at = `/api/artifacts/${a.id}/motion`, SAY = `document.querySelector(".mo-says .mc-say").textContent`, TEXT = `document.querySelector(".mo-says textarea").value`;
    const start = ["Forty loavs a day", "Baked at five", "Sold by noon"].map((text, i) => ({ id: `c${i + 1}`, from: i * 3, to: i * 3 + 3, text }));
    await J.call(at, { motion: { size: [1280, 720], fps: 30, scenes: [{ id: "a", name: "All", length: 15, elements: [] }], captions: start } }, "PUT");
    const captions = async () => (await J.call(at)).motion.captions, agent = async (...ops) => { const r = await J.call(`${at}/ops`, { ops, as: "agent", name: "Claude", base: (await J.call(at)).hash }); assert.equal(r.error, undefined); }, shown = (re, what) => J.until(`${re}.test(document.querySelector(".mo-time").textContent)`, what);
    const gone = () => J.until(`!document.querySelector(".mo-says")`, "the card closes"), save = () => J.click(`document.querySelector('.mo-says [data-c="save"]:not(:disabled)')`, "Save"), all = (v) => J.run(`(() => { const t = document.querySelector(".mo-says textarea"); t.value = ${JSON.stringify(v)}; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await J.open(a.url); await J.until(`document.querySelectorAll(".mo-time .mt-row").length > 0`, "the timeline is shown");
    const card = async () => { await J.click(`document.querySelector(".mo-add")`, "Add"); await J.click(`[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => /^All captions/.test(b.textContent))`, "All captions"); await J.until(`!!document.querySelector(".mo-says textarea")`, "the card is there"); };

    // he mends a word in the first; meanwhile an agent corrects the second and adds a fourth
    await card(); await all("Forty loaves a day\nBaked at five\nSold by noon");
    await agent({ op: "caption.set", caption: "c2", set: { text: "Baked at six" } }, { op: "caption.add", caption: { id: "c4", from: 10, to: 12, text: "Closed on Monday" } });
    await shown(/Closed on Monday/, "the agent's is on the page"); await save(); await gone();
    const now = await J.server(captions, (c) => /loaves/.test(c[0].text), "his word is in");
    assert.deepEqual(now, [{ ...start[0], text: "Forty loaves a day" }, { ...start[1], text: "Baked at six" }, start[2], { id: "c4", from: 10, to: 12, text: "Closed on Monday" }]);
    await J.key("meta+z"); assert.deepEqual((await J.server(captions, (c) => /loavs/.test(c[0].text), "one ⌘Z")).slice(1), now.slice(1), "takes back his word only");

    // the same line changed by both: said, not written over; a second Save puts his in
    await card(); await all("Forty loavs a day\nBaked at seven\nSold by noon\nClosed on Monday");
    await agent({ op: "caption.set", caption: "c2", set: { text: "Baked at half past six" } });
    await shown(/half past six/, "the agent's is on the page"); await save();
    await J.until(`/became “Baked at half past six” meanwhile\\. Save once more to put “Baked at seven” in its place/.test(${SAY})`, "it says so");
    assert.equal((await captions())[1].text, "Baked at half past six"); assert.match(await J.run(TEXT), /Baked at seven/);
    await save(); await gone(); assert.equal((await J.server(captions, (c) => c[1].text === "Baked at seven", "now his")).length, 4);

    // the × and a file in their place ask once, as Escape does; the menu again leaves the card as it is
    await card(); await J.type(" Really.");
    await J.click(`document.querySelector('.mo-says [data-c="file"]')`, "From a file"); assert.match(await J.run(SAY), /Press From a file… again/); assert.match(await J.run(TEXT), /Really/);
    await card(); assert.match(await J.run(TEXT), /Really/);
    await J.click(`document.querySelector('.mo-says [data-c="close"]')`, "the ×"); assert.match(await J.run(SAY), /Press × again/); assert.match(await J.run(TEXT), /Really/);
    await J.click(`document.querySelector('.mo-says [data-c="close"]')`, "the × again"); await gone();
    await card(); await J.click(`document.querySelector('.mo-says [data-c="close"]')`, "the × of an untouched card"); await gone();
    assert.doesNotMatch(JSON.stringify(await captions()), /Really/);

    // there were none, and an agent's come in while the first are written: said before all of them get new times
    await agent(...(await captions()).map((c) => ({ op: "caption.remove", caption: c.id }))); await J.until(`!/Sold by noon/.test(document.querySelector(".mo-time").textContent)`, "none are left");
    await card(); await all("Good morning"); await agent({ op: "caption.add", caption: { id: "z", from: 10, to: 12, text: "Closed on Monday" } }); await shown(/Closed on Monday/, "the agent's is on the page");
    await save(); await J.until(`/^A caption came in meanwhile/.test(${SAY})`, "it says so"); assert.deepEqual((await captions()).map((c) => [c.from, c.text]), [[10, "Closed on Monday"]]);
    await save(); await gone(); assert.deepEqual((await J.server(captions, (c) => c.length === 2, "both are in")).map((c) => c.text), ["Good morning", "Closed on Monday"]);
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
