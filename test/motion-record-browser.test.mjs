// A recording made on an animation's page, in a real Chrome with real mouse and keys: a voice goes on the timeline where
// the time stood, the animation plays along without its sound, Escape keeps what was recorded, one ⌘Z takes it back; a
// camera goes into the scene, which gets as long as it; a browser that gives no microphone says why. The microphone,
// camera and screen are stand-ins made in the page (a tone, a moving canvas): a headless Chrome is given none.
// Then out again: Export, Video with a clear background (MOV) has what stands on the background and nothing of it, also
// while one scene covers the other.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";
import { readFrame, readMov } from "./prores-read.mjs";

const MOTION = { size: [1280, 720], fps: 30, scenes: [
  { id: "a", name: "Dawn", length: 3, elements: [{ id: "title", type: "text", text: "Fresh bread", x: 640, y: 300, size: 90 }] },
  { id: "b", name: "Open", length: 2, elements: [{ id: "end", type: "text", text: "Open at dawn", size: 80 }] }],
  captions: [{ id: "c1", scene: "a", from: 0.5, to: 2.5, text: "Forty loaves" }] };
const STAND_INS = `(() => {
  const md = navigator.mediaDevices, tone = () => { const c = window.__c ||= new AudioContext(), d = c.createMediaStreamDestination(), o = c.createOscillator(), g = c.createGain(); g.gain.value = 0.3; o.connect(g); g.connect(d); o.start(); c.resume(); return d.stream.getAudioTracks(); };
  const moving = () => { const c = document.createElement("canvas"), g = c.getContext("2d"); let n = 0; c.width = 640; c.height = 360; setInterval(() => { g.fillStyle = "hsl(" + (n++ * 7) % 360 + " 80% 50%)"; g.fillRect(0, 0, 640, 360); }, 33); return c.captureStream(30).getVideoTracks(); };
  md.getUserMedia = async (o) => { if (window.__no) throw new DOMException("Permission denied", "NotAllowedError"); return new MediaStream([...(o.audio ? tone() : []), ...(o.video ? moving() : [])]); };
  md.getDisplayMedia = async () => new MediaStream(moving());
})();`;

test("a voice, a camera and a screen are recorded into an animation, where the time stands", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "motion", title: "Bakery" });
    await J.call(`/api/artifacts/${a.id}/motion`, { motion: MOTION }, "PUT");
    const motion = async () => (await J.call(`/api/artifacts/${a.id}/motion`)).motion;
    const video = (m) => m.scenes.flatMap((s) => s.elements).find((e) => e.type === "video");
    await J.open(a.url);
    await J.until(`document.querySelectorAll(".mo-time .mt-row").length > 0`, "the timeline is shown");
    await J.run(STAND_INS);
    const at = async (t) => { await J.click(`document.querySelector(".mo-clock input")`, "the clock"); await J.key("meta+a"); await J.type(t); await J.key("Enter"); };
    const item = (sub, re) => `[...document.querySelectorAll('${sub ? ".menu.sub" : ".menu:not(.sub)"} [role^=menuitem]')].find((b) => ${re}.test(b.textContent.trim()))`;
    const record = async (re) => { await J.click(`document.querySelector(".mo-add")`, "Add"); await J.click(item(false, "/^Record/"), "Add > Record"); await J.click(item(true, re), `Record > ${re}`); await J.until(`!!document.querySelector(".mo-rec")`, "the recorder is there"); };
    const SAY = `document.querySelector(".mr-say")?.textContent || ""`, saved = () => J.until(`!document.querySelector(".mo-rec")`, "it is saved and the recorder closes", 15000);

    // a voice: Space starts it after a count, the animation plays along, Escape ends it and keeps it
    await at("1");
    await record("/voice/");
    await J.until(`!document.querySelector('[data-r="go"]').disabled`, "the microphone is there");
    await J.until(`Number(/scaleX\\(([\\d.]+)/.exec(document.querySelector(".mr-level i").style.transform)?.[1]) > 0.2`, "what it hears is seen");
    await J.key(" ");
    await J.until(`/^[321]$/.test(document.querySelector(".mo-count")?.textContent)`, "it counts down");
    await J.until(`/^Recording 0:0[12]/.test(${SAY})`, "it records", 8000);
    assert.equal(await J.run(`document.querySelector(".mo-play").getAttribute("aria-label")`), "Pause", "the animation plays along");
    const clock = await J.run(`document.querySelector(".mo-clock input").value`); assert.match(clock, /^0:0(1\.[3-9]|[2-4])/, `from where the time stood: ${clock}`);
    await J.key("Backspace"); await J.key("Escape"); await saved();
    let m = await J.server(motion, (x) => x.sounds.length === 1, "the voice is on the timeline");
    assert.equal(m.sounds[0].name, "Voice"); assert.equal(m.sounds[0].at, 1); assert.ok((m.sounds[0].start || 0) < 0.4); assert.equal(m.scenes[0].elements.length, 1, "Backspace reached nothing");
    await J.until(`Number(document.querySelector(".mt-b.snd:not(.bad)")?.dataset.length) > 0.8`, "it can be heard, as long as it was spoken");
    await J.key("meta+z"); await J.server(motion, (x) => !x.sounds.length, "one ⌘Z takes it back");

    // past the end of the animation: it goes on, and the last scene can get longer
    await at("4.2");
    await record("/voice/"); await J.until(`!document.querySelector('[data-r="go"]').disabled`, "ready"); await J.key(" ");
    await J.until(`/past the end/.test(${SAY})`, "it says it is past the end", 9000); await J.wait(500); await J.key(" "); await saved();
    await J.toastAction(/past the end/, "Make it longer");
    m = await J.server(motion, (x) => x.scenes[1].length > 2, "the last scene is as long as the voice needs");
    assert.ok(m.scenes[1].length < 4);

    // a camera, beside what is there: in the corner, and the scene as long as it
    await at("2");
    await record("/camera/"); await J.until(`!document.querySelector('[data-r="go"]').disabled`, "the camera is there");
    await J.click(`document.querySelector('[data-r="go"]')`, "Record"); await J.until(`/^Recording 0:02/.test(${SAY})`, "it records", 9000); await J.click(`document.querySelector('[data-r="go"]')`, "Stop"); await saved();
    m = await J.server(motion, video, "the camera is in the scene");
    const v = video(m); assert.equal(v.from, 2); assert.ok(v.x > 640 && v.y > 360 && v.w < 400, JSON.stringify(v)); assert.ok(m.scenes[0].length > 3.8, `the scene is ${m.scenes[0].length} s`);
    await J.key("meta+z"); m = await J.server(motion, (x) => !video(x), "one ⌘Z takes back both"); assert.equal(m.scenes[0].length, 3);

    // a screen fills the frame; the count is left out, the browser has asked already
    await at("0");
    await record("/screen/"); await J.key(" "); await J.until(`/^Recording 0:01/.test(${SAY})`, "it records"); await J.key(" "); await saved();
    m = await J.server(motion, video, "the screen is in the scene"); assert.deepEqual([video(m).w, video(m).h], [1280, 720]);

    // no microphone: why, and what to do
    await J.run("window.__no = true"); await record("/voice/");
    await J.until(`/doesn't allow the microphone here. Allow it beside the address/.test(${SAY})`, "it says why");
    await J.run("window.__no = false"); await J.click(`document.querySelector('[data-r="go"]')`, "Try again");
    await J.until(`/plays while you speak/.test(${SAY})`, "and once it is allowed it is ready"); await J.key("Escape");
    assert.equal(await J.run(`!document.querySelector(".mo-rec")`), true);
  });
});

test("an animation goes out as a MOV with a clear background", { skip, timeout: 120000 }, async () => {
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
      await J.menu("Export", "Video with a clear background (MOV)");
      await J.until(`/background is left out/.test(document.querySelector(".mo-export .mx-say")?.textContent)`, "it says what it leaves out");
      await J.click(`document.querySelector(".mo-export [data-go]")`, "Make it");
    }, "the MOV");
    assert.equal(f.name, "Lower third.mov");
    const mov = readMov(new Uint8Array(f.bytes)); assert.deepEqual([mov.w, mov.h, mov.frames.length], [320, 180, 72]);
    const at = (i) => { const p = readFrame(mov.frames[i]).rgba; return (x, y) => [...p.subarray((y * 320 + x) * 4, (y * 320 + x) * 4 + 4)]; }, near = (c, want) => c[3] === 255 && want.every((v, i) => Math.abs(v - c[i]) <= 3);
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
    assert.match(await J.run(`document.querySelector(".mo-music .mr-say").textContent`), /^5 s, as long as the animation/); await add();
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
