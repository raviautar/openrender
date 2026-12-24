// An animation's shape copied with ⌘C and pasted with ⌘V, a step for Undo; words copied elsewhere since aren't
// pasted as the shape. A real Chrome, real mouse, keys and clipboard (test/journey-kit.mjs).
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { journey, skip } from "./journey-kit.mjs";

const MOTION = { size: [1920, 1080], fps: 30, scenes: [{ id: "a", length: 4, elements: [
  { id: "title", type: "text", text: "Fresh bread", x: 960, y: 540, size: 140 },
  { id: "dot", type: "shape", shape: "ellipse", x: 300, y: 300, w: 200, h: 200, fill: "#ff8a3d" }] }] };

test("an animation's shape is copied and pasted with ⌘C and ⌘V", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "motion", title: "Copy motion" });
    await J.call(`/api/artifacts/${a.id}/motion`, { motion: MOTION }, "PUT");
    const els = async () => (await J.call(`/api/artifacts/${a.id}/motion`)).motion.scenes[0].elements;
    const onPicture = async (x, y) => J.run(`(() => { const r = document.querySelector(".mo-paper").getBoundingClientRect(); return [r.left + ${x} / 1920 * r.width, r.top + ${y} / 1080 * r.height]; })()`);
    await J.open(a.url);
    await J.until(`!!document.querySelector(".mo-paper") && document.querySelectorAll(".mo-time .mt-row").length > 0`, "the animation is shown");

    await J.clickAt(await onPicture(300, 300));
    await J.until(`document.querySelector(".mo-props")?.textContent.startsWith("Dot")`, "a click on the shape picks it");
    await J.key("meta+c");
    await J.wait(200);
    await J.key("meta+v");
    const l = await J.server(els, (l) => l.length === 3, "⌘V pastes the copied shape");
    const copy = l.find((e) => e.id !== "dot" && e.id !== "title");
    if (copy.shape !== "ellipse" || copy.x <= 300) throw new Error(`the copy is the shape, a little moved: ${JSON.stringify(copy)}`);
    await J.key("meta+v");
    await J.server(els, (l) => l.length === 4, "and again");
    await J.key("meta+z");
    await J.key("meta+z");
    await J.server(els, (l) => l.length === 2, "each paste is one Undo");

    // words copied elsewhere since: not the shape
    await J.clipboard({ text: "Something else" });
    await J.paste();
    await J.wait(600);
    const after = await els();
    if (after.length !== 2) throw new Error(`words copied elsewhere pasted a shape: ${after.length}`);
  });
});

test("an animation's scene is copied with ⌘C and pasted with ⌘V right after the scene shown, one Undo", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "motion", title: "Copy scenes" });
    await J.call(`/api/artifacts/${a.id}/motion`, { motion: { ...MOTION, scenes: [MOTION.scenes[0], { id: "b", name: "Closing", length: 3, elements: [] }] } }, "PUT");
    const scenes = async () => (await J.call(`/api/artifacts/${a.id}/motion`)).motion.scenes;
    await J.open(a.url);
    await J.until(`!!document.querySelector(".mo-paper") && document.querySelectorAll(".mo-time .mt-row").length > 0`, "the animation is shown");
    // the first scene's bar on the timeline, clicked: the scene is picked
    await J.click(`document.querySelector('.mo-time [data-scene="a"]')`, "the first scene on the timeline");
    await J.until(`/^Scene/.test(document.querySelector(".mo-props")?.textContent || "")`, "the scene is picked");
    await J.key("meta+c");
    await J.wait(200);
    await J.key("meta+v");
    const l = await J.server(scenes, (l) => l.length === 3, "⌘V pastes a copy of the scene");
    if (l[1].id === "a" || l[1].id === "b" || l[1].elements.length !== 2 || l[2].id !== "b") throw new Error(`the copy is right after the scene, with its things: ${JSON.stringify(l.map((s) => [s.id, s.elements.length]))}`);
    await J.key("meta+z");
    await J.server(scenes, (l) => l.length === 2, "one Undo takes it back");
  });
});

function png(w = 40, h = 30) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = 200; raw[o + 1] = 120 + y; raw[o + 2] = 60; }
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let x = 0xffffffff; for (const v of b) x = table[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

test("a picture dropped on an animation's frame lands where it was let go, not on the title in the middle", { skip, timeout: 90000 }, async () => {
  const dir = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), "or-motion-drop-")));      // (Chrome reads the dropped file by this path)
  try {
    const file = path.join(dir, "crust.png"); fs.writeFileSync(file, png());
    await journey(async (J) => {
      const a = await J.call("/api/artifacts", { type: "motion", title: "Drop motion" });
      await J.call(`/api/artifacts/${a.id}/motion`, { motion: MOTION }, "PUT");
      const els = async () => (await J.call(`/api/artifacts/${a.id}/motion`)).motion.scenes[0].elements;
      const onPicture = async (x, y) => J.run(`(() => { const r = document.querySelector(".mo-paper").getBoundingClientRect(); return [r.left + ${x} / 1920 * r.width, r.top + ${y} / 1080 * r.height]; })()`);
      const drop = async ([x, y]) => { const data = { items: [], files: [file], dragOperationsMask: 1 }; for (const type of ["dragEnter", "dragOver", "drop"]) await J.b.send("Input.dispatchDragEvent", { type, x, y, data }, J.S); };
      await J.open(a.url);
      await J.until(`!!document.querySelector(".mo-paper") && document.querySelectorAll(".mo-time .mt-row").length > 0`, "the animation is shown");

      await drop(await onPicture(1500, 800));
      const l = await J.server(els, (l) => l.length === 3, "the dropped picture is added");
      const pic = l.find((e) => e.type === "image");
      if (Math.abs(pic.x - 1500) > 20 || Math.abs(pic.y - 800) > 20) throw new Error(`it lands where it was dropped, at 1500, 800: ${pic.x}, ${pic.y}`);

      // by the edge: all of it stays on the frame
      await drop(await onPicture(4, 4));
      const l2 = await J.server(els, (l) => l.length === 4, "a second one is added");
      const corner = l2.filter((e) => e.type === "image").find((e) => e.id !== pic.id);
      if (corner.x !== corner.w / 2 || corner.y !== corner.h / 2) throw new Error(`by the corner it stays whole on the frame: ${JSON.stringify(corner)}`);

      // on the bar above the animation: added all the same (in the middle), not opened by the browser in place of the page
      const bar = await J.run(`(() => { const r = document.querySelector("#more-btn").getBoundingClientRect(); return [r.right + 200, r.top + r.height / 2]; })()`);
      await drop(bar);
      await J.server(els, (l) => l.length === 5, "a picture dropped on the bar above is added");
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ⌘P on an animation: Chrome printed the frame at the start, often still empty (a black box); now a page with a
// picture of each scene once its things have come in, its name and when it plays.
test("⌘P on an animation prints each scene once its things have come in, with its name and time", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "motion", title: "Print motion" });
    const words = { id: "title", type: "text", text: "Fresh bread", x: 960, y: 540, size: 160, color: "#ffffff", in: { type: "slide", by: "word" } };
    await J.call(`/api/artifacts/${a.id}/motion`, { motion: { ...MOTION, background: "#000000", scenes: [{ id: "a", name: "Opening", length: 4, elements: [words] }, { id: "b", name: "Closing", length: 3, elements: [] }] } }, "PUT");
    await J.open(a.url);
    await J.until(`!!document.querySelector(".mo-paper") && document.querySelectorAll(".mo-time .mt-row").length > 0`, "the animation is shown");
    await J.run(`(window.print = () => { window.__printed = [...document.querySelectorAll(".mo-print figure")].map((f) => f.querySelector("figcaption").textContent); }, 1)`);
    await J.key("meta+p");
    await J.until(`!!window.__printed`, "⌘P prints");
    const said = await J.run("window.__printed");
    if (said.join(" / ") !== "Opening · 0:00 to 0:04 / Closing · 0:04 to 0:07") throw new Error(`a picture per scene, named, with its time: ${said}`);
    // the first scene's picture shows its words: light pixels on the dark frame
    const light = await J.run(`(async () => { const i = document.querySelector(".mo-print img"); const c = document.createElement("canvas"); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext("2d"); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let p = 0; p < d.length; p += 4) if (d[p] > 200 && d[p + 1] > 200 && d[p + 2] > 200) n++; return n; })()`);
    if (light < 500) throw new Error(`the scene's words are in its picture, not the empty start: ${light} light pixels`);
    await J.run(`dispatchEvent(new Event("afterprint")), 1`);
    await J.until(`!document.querySelector(".mo-print")`, "the print page goes after printing");
  });
});

// Its name on the timeline clicked, then Return: the words open to type in, as Return does on the stage (it picked it
// again, and the words never opened). Typed and Return with ⌘: saved.
test("an animation's words picked on the timeline open with Return", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "motion", title: "Words motion" });
    const words = { id: "title", type: "text", text: "Fresh bread", x: 960, y: 540, size: 140, in: { type: "slide", by: "word" } };
    await J.call(`/api/artifacts/${a.id}/motion`, { motion: { ...MOTION, scenes: [{ id: "a", length: 4, elements: [words, MOTION.scenes[0].elements[1]] }] } }, "PUT");
    await J.open(a.url);
    await J.until(`!!document.querySelector(".mo-paper") && !!document.querySelector('.mt-el[data-el="title"]')`, "the animation is shown");
    await J.click(`document.querySelector('.mt-el[data-el="title"]')`, "the words' name on the timeline");
    await J.until(`document.querySelector(".mo-props")?.textContent.startsWith("Fresh bread")`, "the words are picked");
    await J.key("Enter");
    await J.until(`document.activeElement?.matches("textarea.mo-text")`, "Return opens the words to type in");
    await J.key("meta+a");
    await J.type("Warm rolls");
    await J.key("meta+Enter");
    await J.server(async () => (await J.call(`/api/artifacts/${a.id}/motion`)).motion.scenes[0].elements[0].text, (t) => t === "Warm rolls", "the words are saved");
  });
});

// A very narrow window (320 wide): every button of the bar under the animation is in sight; full screen was cut off.
test("an animation's bar at 320 wide has every button in sight", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "motion", title: "Narrow motion" });
    await J.call(`/api/artifacts/${a.id}/motion`, { motion: MOTION }, "PUT");
    await J.b.send("Emulation.setDeviceMetricsOverride", { width: 320, height: 640, deviceScaleFactor: 1, mobile: false }, J.S);
    try {
      await J.open(a.url);
      await J.until(`!!document.querySelector(".mo-paper") && !!document.querySelector(".mo-bar")`, "the animation is shown");
      const out = await J.run(`[...document.querySelectorAll(".mo-bar button, .mo-bar input")].filter((b) => b.getClientRects().length).filter((b) => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 0.5; }).map((b) => b.getAttribute("aria-label") || b.dataset.b || b.className)`);
      if (out.length) throw new Error(`cut off at the edge: ${out.join(", ")}`);
    } finally { await J.b.send("Emulation.clearDeviceMetricsOverride", {}, J.S); }
  });
});

// A sound the browser can't read, dropped on the animation: the line says to save it as a sound (MP3, M4A or WAV), not
// "as MP4 with H.264", a video's advice.
test("a dropped sound the browser can't read is told a sound's advice", { skip, timeout: 90000 }, async () => {
  const dir = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), "or-motion-sound-")));      // (Chrome reads the dropped file by this path)
  try {
    const file = path.join(dir, "broken-hum.wav");
    fs.writeFileSync(file, Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4, 255), Buffer.from("WAVE"), Buffer.alloc(2000, 7)]));
    await journey(async (J) => {
      const a = await J.call("/api/artifacts", { type: "motion", title: "Sound motion" });
      await J.call(`/api/artifacts/${a.id}/motion`, { motion: MOTION }, "PUT");
      await J.open(a.url);
      await J.until(`!!document.querySelector(".mo-paper")`, "the animation is shown");
      const at = await J.run(`(() => { const r = document.querySelector(".mo-paper").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
      const data = { items: [], files: [file], dragOperationsMask: 1 };
      for (const type of ["dragEnter", "dragOver", "drop"]) await J.b.send("Input.dispatchDragEvent", { type, x: at[0], y: at[1], data }, J.S);
      await J.toast(/can't read “broken-hum\.wav”\. Save it as MP3, M4A or WAV/, "a sound's advice", 30000);
      await J.run(`document.querySelectorAll(".toast").forEach((t) => t.remove()), 1`);
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
