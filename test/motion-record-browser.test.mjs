// Add, Record: a voice talked over the animation, a camera and a screen, by hand. The microphone, the camera and the screen
// are drawn and played by the page itself: asking Chrome for a real one, even its made-up ones, makes macOS ask the person
// at the computer. A real Chrome (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const DEVICES = `(() => {
  const tone = () => { const c = new AudioContext(), o = c.createOscillator(), g = c.createGain(), out = c.createMediaStreamDestination(); g.gain.value = 0.4; o.connect(g); g.connect(out); o.start(); return out.stream.getAudioTracks()[0]; };
  const film = (w, h, a, b) => { const c = Object.assign(document.createElement("canvas"), { width: w, height: h }), g = c.getContext("2d"); let n = 0; const t = setInterval(() => { g.fillStyle = n++ % 2 ? a : b; g.fillRect(0, 0, w, h); g.fillStyle = "#fff"; g.fillRect(100, 100, 100 + (n * 3) % 300, 80); }, 40), v = c.captureStream(30).getVideoTracks()[0], stop = v.stop.bind(v); v.stop = () => { clearInterval(t); stop(); }; return v; };
  navigator.mediaDevices.getUserMedia = async (o) => new MediaStream([...(o.video ? [film(1280, 720, "#0a3d2c", "#2e6be4")] : []), ...(o.audio ? [tone()] : [])]);
  navigator.mediaDevices.getDisplayMedia = async () => new MediaStream([film(800, 500, "#7b61ff", "#e4572e")]);
})()`;
const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
const start = async (J, name, size) => {
  const id = (await J.call("/api/artifacts", { type: "motion", title: name })).id, now = await J.call(`/api/artifacts/${id}/motion`);
  const motion = { size: [640, 360], fps: 24, background: "#fdf3d8", scenes: [{ id: "one", name: "One", length: 6, elements: [{ id: "bar", type: "shape", shape: "rect", x: 320, y: 180, w: 300, h: 60, fill: "#e4572e" }] }] };
  const put = await J.call(`/api/artifacts/${id}/motion`, { motion, base: now.hash }, "PUT");
  assert.ok(!put.error, JSON.stringify(put).slice(0, 300));
  await J.open(`/a/${id}`, 1500);
  await J.run(DEVICES);
  return id;
};
const pick = async (J, label) => { await J.click(`document.querySelector(".mo-add")`, "Add"); await J.click(row("Record"), "Record"); await J.click(row(label), label); await J.until(`document.querySelector(".mo-rec")`, "the strip"); };
const roll = async (J, ms) => {
  await J.until(`document.querySelector(".mo-rec [data-do=go]:not(:disabled)")`, "Record can be pressed");
  await J.click(`document.querySelector(".mo-rec [data-do=go]")`, "Record");
  await J.until(`document.querySelector(".mo-rec[data-state=recording]")`, "it records", 15000);
  await new Promise((r) => setTimeout(r, ms));
  await J.click(`document.querySelector(".mo-rec [data-do=stop]")`, "Stop");
  await J.until(`!document.querySelector(".mo-rec")`, "the strip goes", 20000);
};
const file = async (J, id) => { const r = await J.call(`/api/artifacts/${id}/motion`); return r.motion; };
// what a stored video shows at a time: its length as the browser reads it, and how many colours a small picture has
const film = (J, id, src, t) => J.run(`(async () => { const b = await (await fetch("/api/artifacts/${id}/files/${src}")).blob(), v = document.createElement("video"); v.muted = true; v.src = URL.createObjectURL(b); await new Promise((r, no) => { v.onloadeddata = r; v.onerror = () => no(new Error("unreadable")); }); await new Promise((r) => { v.onseeked = r; v.currentTime = ${t}; }); const c = Object.assign(document.createElement("canvas"), { width: 32, height: 18 }), g = c.getContext("2d"); g.drawImage(v, 0, 0, 32, 18); const d = g.getImageData(0, 0, 32, 18).data, s = new Set(); for (let i = 0; i < d.length; i += 4) s.add((d[i] >> 5) + " " + (d[i + 1] >> 5) + " " + (d[i + 2] >> 5)); return { at: v.currentTime, colours: s.size, w: v.videoWidth }; })()`);

test("a voice talked over the animation: it plays along, and the sound starts where it was", { skip, timeout: 150000 }, async () => {
  await journey(async (J) => {
    const id = await start(J, "Beans");
    await J.run(`(() => { const s = document.querySelector(".mo-seek"); s.value = 1; s.dispatchEvent(new Event("input", { bubbles: true })); s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await pick(J, "Your voice…");
    assert.match(await J.run(`document.querySelector(".mo-rec").innerText`), /plays from 0:01/);
    await J.until(`parseFloat(document.querySelector(".mo-rec-level i")?.style.width) > 5`, "it shows that it hears something", 10000);
    await roll(J, 1800);
    await J.until(`document.querySelector(".toast")?.textContent.startsWith("Your voice is in")`, "it says so");
    let m = await file(J, id);
    assert.deepEqual([m.sounds.length, m.sounds[0].name, m.sounds[0].at], [1, "Your voice", 1]);
    assert.match(m.sounds[0].src, /^assets\/[\w-]+\.wav$/);
    const s = await J.run(`(async () => { const b = await (await fetch("/api/artifacts/${id}/files/${m.sounds[0].src}")).arrayBuffer(), a = await new OfflineAudioContext(1, 2, 48000).decodeAudioData(b); return { seconds: a.duration, loud: Math.max(...a.getChannelData(0).subarray(0, 90000)) }; })()`);
    assert.ok(s.seconds > 1 && s.seconds < 12 && s.loud > 0.01, JSON.stringify(s));
    await J.click(`document.querySelector(".toast button")`, "Undo");
    for (let i = 0; i < 40 && (m = await file(J, id)).sounds?.length; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(m.sounds?.length || 0, 0, "one Undo takes it out");
    // Escape before it starts: nothing, and the microphone is let go
    await pick(J, "Your voice…");
    await J.until(`document.querySelector(".mo-rec [data-do=go]:not(:disabled)")`, "ready");
    await J.key("Escape");
    await J.until(`!document.querySelector(".mo-rec")`, "Escape closes it");
  });
});

test("a camera in the corner over every scene, and a screen as a scene of its own", { skip, timeout: 170000 }, async () => {
  await journey(async (J) => {
    const id = await start(J, "Tour");
    await pick(J, "Your camera…");
    await J.until(`document.querySelector(".mo-rec-you")?.videoWidth > 0`, "you see yourself", 10000);
    await roll(J, 2000);
    let m = await file(J, id);
    assert.deepEqual([m.over.length, m.over[0].type, m.over[0].fit, m.over[0].from], [1, "video", "cover", undefined]);
    const seen = await film(J, id, m.over[0].src, 1);
    assert.ok(Math.abs(seen.at - 1) < 0.1 && seen.colours > 1 && seen.w > 0, JSON.stringify(seen));
    await pick(J, "Your screen…");
    await roll(J, 2500);
    m = await file(J, id);
    assert.equal(m.scenes.length, 2);
    assert.deepEqual([m.scenes[1].name, m.scenes[1].elements[0].w, m.scenes[1].elements[0].h], ["Your screen", 576, 360]);
    assert.ok(m.scenes[1].length > 1.5 && m.scenes[1].length < 15, String(m.scenes[1].length));
    const board = await film(J, id, m.scenes[1].elements[0].src, 1);
    assert.ok(Math.abs(board.at - 1) < 0.1 && board.colours > 1 && board.w === 800, JSON.stringify(board));
  });
});
