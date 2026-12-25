// What a second look at animations found, each with the way it went wrong. (The format: motion-format.test.mjs.)
import test from "node:test";
import assert from "node:assert/strict";
import { checkMotion, normalize, writeMotion, applyOps, nameOf, warnings } from "../viewer/motion-ops.js";
import { layoutOf, momentAt, wordsOf, lettersOf } from "../viewer/motion-time.js";
import { drawFrame } from "../viewer/motion-draw.js";
import { codeFault, compileCode, createStage } from "../viewer/motion-stage.js";
import { createMp4 } from "../viewer/motion-mp4.js";
import { holdDown, createSound } from "../viewer/motion-sound.js";
import { gifWidths } from "../viewer/motion-edit.js";
import { frameAt } from "../viewer/motion-player.js";
import { PIECE, fakeCtx, fakeRes } from "./fixtures/motion.mjs";

const one = (elements, more = {}) => checkMotion({ size: [1920, 1080], fps: 30, scenes: [{ id: "s", length: 4, elements }], ...more });
const again = (m) => normalize(JSON.parse(writeMotion(m)));
const drawn = (m, t) => { const log = []; const boxes = drawFrame(fakeCtx(1920, 1080, log), m, t, { res: fakeRes({ ink: "#fff" }, log) }); return { log, boxes, words: log.filter((l) => l[0] === "fillText").map((l) => ({ t: l[1], x: l[2] })) }; };

test("words in brackets are saved as they were written", () => {
  const m = one([{ id: "t", type: "text", text: "[ Live ] { now }, a [ b", marks: [{ text: "[ Live ]" }] }], { captions: [{ id: "c", from: 0, to: 1, text: "[ music ]" }] });
  assert.equal(again(m).scenes[0].elements[0].text, "[ Live ] { now }, a [ b");
  assert.equal(again(m).scenes[0].elements[0].marks[0].text, "[ Live ]");
  assert.equal(again(m).captions[0].text, "[ music ]");
});

test("what was in a group that is cut off goes with it", () => {
  const m = one([{ id: "g", type: "group", x: 500, y: 500, to: 1 }, { id: "in", type: "group", parent: "g" }, { id: "kid", type: "shape", parent: "in", x: 10, y: 10 }, { id: "stays", type: "shape" }]);
  assert.deepEqual(applyOps(m, [{ op: "scene.trim", scene: "s", edge: "start", by: 2 }]).motion.scenes[0].elements.map((e) => e.id), ["stays"]);
});

test("the scene before goes on evenly under the next one, whatever its length", () => {
  for (const length of [1.016, 1.017, 1.02, 2.349]) for (const fps of [24, 30, 60]) {
    const m = checkMotion({ fps, scenes: [{ id: "a", length, elements: [] }, { id: "b", length: 2, transition: { type: "fade", length: 0.5 }, elements: [] }] }), L = layoutOf(m), n = Math.round(L.scenes[1].start * fps);
    const times = [-2, -1, 0, 1, 2].map((k) => { const x = momentAt(m, (n + k) / fps, L); return (x.before || x.at).lt; });
    for (let i = 1; i < times.length; i++) assert.ok(Math.abs(times[i] - times[i - 1] - 1 / fps) < 1e-6, `${length} s at ${fps}: ${times}`);
    const last = momentAt(m, L.scenes[1].start + 0.5 - 1 / fps, L);
    assert.ok(last.before.lt < last.before.tail, "what stays until the tail is still there in its last frame");
  }
});

test("a GIF of a small animation has a size to choose", () => {
  assert.deepEqual(gifWidths(160), [160]);
  assert.deepEqual(gifWidths(1080), [320, 480, 640, 800]);
});

test("a still is a frame of the video, also where its time was rounded", () => {
  for (const fps of [12, 24, 30, 60]) {
    const L = layoutOf(checkMotion({ fps, scenes: [{ id: "a", length: 3, elements: [] }] }));
    for (let n = 0; n < L.frames; n++) assert.equal(frameAt(Math.round((n / fps) * 1000) / 1000, L), n / fps, `frame ${n} at ${fps}`);
    assert.equal(frameAt(99, L), (L.frames - 1) / fps);
    assert.equal(frameAt(0.4 / fps, L), 0);
  }
});

test("the silence an encoder adds at the end makes no video longer", () => {
  const video = { codec: "avc", w: 64, h: 64, fps: 30, description: Uint8Array.of(1, 100, 0, 31, 255, 225, 0, 0, 0) }, m = createMp4({ video, audio: { codec: "aac", rate: 48000, channels: 2, description: Uint8Array.of(17, 144), priming: 2112, length: 48000 } });
  for (let i = 0; i < 30; i++) m.video({ data: Uint8Array.of(i), key: !i, ts: Math.round((i * 1e6) / 30), duration: 33333 });
  for (let i = 0; i < 52; i++) m.audio({ data: Uint8Array.of(i), ts: Math.round((i * 1024e6) / 48000), duration: 21333 });
  const file = Buffer.concat(m.finish()), at = file.indexOf("mvhd") + 4;
  assert.equal(file.readUInt32BE(at + 16) / file.readUInt32BE(at + 12), 1, "a second of both is a second");
});

test("sounds too loud together are held down, and nothing else changes", async () => {
  const rate = 48000, n = rate, tone = (v) => Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.05) * v);
  const quiet = tone(0.7), was = quiet.slice();
  assert.equal(holdDown([quiet], rate), false);
  assert.deepEqual(quiet, was);
  const d = tone(0.4);
  for (let i = 20000; i < 24000; i++) d[i] = Math.sin(i * 0.05) * 1.8;
  const before = d.slice();
  assert.equal(holdDown([d, d.slice()], rate), true);
  assert.ok(d.every((v) => Math.abs(v) <= 0.981), "no sample is past what a file holds");
  assert.deepEqual(d.slice(0, 19000), before.slice(0, 19000), "before it, nothing");
  assert.deepEqual(d.slice(40000), before.slice(40000), "and after it, nothing");
});

test("an export is as loud as the page, and exactly as long as its pictures", async () => {
  const made = [];
  class Offline {
    constructor(ch, length, sampleRate) { Object.assign(this, { length, sampleRate, destination: "out" }); made.push(this); }
    async decodeAudioData() { return { duration: 9, numberOfChannels: 2 }; }
    createBufferSource() { return { connect() {}, start() {}, stop() {} }; }
    createGain() { return { gain: { setValueCurveAtTime: (c) => { this.curve = c; } }, connect: (to) => { this.to = to; } }; }
    createDynamicsCompressor() { throw new Error("a compressor makes all of it louder"); }
    async startRendering() { return { numberOfChannels: 1, getChannelData: () => new Float32Array(this.length) }; }
  }
  const m = checkMotion({ fps: 30, scenes: [{ id: "a", length: 1.1, elements: [] }], sounds: [{ id: "x", src: "assets/x.mp3", volume: 0.5 }] });
  const b = await createSound({ bytes: async () => new ArrayBuffer(8), Offline }).mix(m);
  assert.equal(made.at(-1).to, "out");
  assert.ok(made.at(-1).curve.every((v) => Math.abs(v - 0.5) < 1e-6));
  assert.equal(b.getChannelData(0).length, 52800);
});

test("one scene alone has the sounds heard in it: none that starts after it or is over before it", async () => {
  const played = [];
  class Offline {
    constructor(ch, length, sampleRate) { Object.assign(this, { length, sampleRate, destination: "out" }); }
    async decodeAudioData() { return { duration: 9, numberOfChannels: 2 }; }
    createBufferSource() { return { connect() {}, start: (at, into) => played.push([at, into]), stop() {} }; }
    createGain() { return { gain: { setValueCurveAtTime: (c, at, dur) => { if (!(dur > 0)) throw new RangeError(`Duration must be positive: ${dur}`); } }, connect() {} }; }
    async startRendering() { return { numberOfChannels: 1, getChannelData: () => new Float32Array(this.length) }; }
  }
  const scene = (id) => ({ id, length: 4, elements: [] });
  const m = checkMotion({ fps: 30, scenes: [scene("a"), scene("b"), scene("c")], sounds: [{ id: "first", src: "assets/a.mp3", length: 2 }, { id: "mid", src: "assets/b.mp3", at: 5, length: 1 }, { id: "late", src: "assets/c.mp3", at: 8 }] });
  const mix = (from, to) => { played.length = 0; return createSound({ bytes: async () => new ArrayBuffer(8), Offline }).mix(m, { from, to }).then(() => played.slice()); };
  assert.deepEqual(await mix(0, 4), [[0, 0]], "the first scene");
  assert.deepEqual(await mix(4, 8), [[1, 0]], "the second");
  assert.deepEqual(await mix(8, 12), [[0, 0]], "the last");
});

test("Chinese, Japanese and Thai wrap where a line may end, and no line starts with a full stop", () => {
  const text = "这是一个没有空格的很长的标题，所以它需要换行。", m = one([{ id: "t", type: "text", text, w: 900, size: 100 }]), { boxes, words } = drawn(m, 1);
  assert.ok(boxes[0].lines > 1, `${boxes[0].lines} line`);
  assert.ok(!boxes[0].over);
  assert.equal(words.map((w) => w.t).join(""), text);
  assert.ok(words.every((w) => !/^[，。]/.test(w.t)));
});

test("Arabic and Hebrew stand from the right, with a name in Latin letters kept in order", () => {
  const at = (text) => drawn(one([{ id: "t", type: "text", text, size: 100 }]), 1).words.sort((a, b) => a.x - b.x).map((w) => w.t).join("|");
  assert.equal(at("שלום עולם גדול"), "גדול|עולם|שלום");
  assert.equal(at("קנו Open Render היום"), "היום|Open|Render|קנו");
  assert.equal(at("Say שלום עולם now"), "Say|עולם|שלום|now");
  assert.equal(at("just plain words"), "just|plain|words");
});

test("letters that join are never taken apart, and an emoji of several parts is one letter", () => {
  const by = (text) => drawn(one([{ id: "t", type: "text", text, size: 100, in: { type: "fade", by: "letter" } }]), 3).words.map((w) => w.t);
  assert.deepEqual(by("مرحبا"), ["مرحبا"]);
  assert.deepEqual(by("👩‍👩‍👧e\u0301"), ["👩‍👩‍👧", "e\u0301"]);
});

test("a word that comes in letter by letter stands as it does in one piece", () => {
  const log = [], m = one([{ id: "t", type: "text", text: "AVA", size: 100, in: { type: "fade", by: "letter" } }]), ctx = fakeCtx(1920, 1080, log);
  // Every pair sits 10 px closer than its letters are wide.
  ctx.measureText = (t) => ({ width: [...t].length * 50 - 10 * ([...t].length - 1) });
  drawFrame(ctx, m, 2, { res: fakeRes({ ink: "#fff" }, log) });
  const x = log.filter((l) => l[0] === "fillText").map((l) => l[2]);
  assert.deepEqual([x[1] - x[0], x[2] - x[1]], [40, 40]);
});

test("a counter is called by the number it ends on", () => {
  assert.equal(nameOf({ id: "n", type: "text", text: "{value}+", keys: { value: [[0, 0], [2, 48000]] } }), "48,000+");
  assert.equal(nameOf({ id: "n", type: "text", text: "{value} %", value: 12 }), "12 %");
});

test("an element's code may call its own things top, w or self; code that can't run is said when it is written", () => {
  assert.equal(codeFault("const top = h * 0.2, self = 1, w = 4, Image = 2; ctx.fillRect(0, top, w, self);"), null);
  assert.equal(codeFault("return;"), null);
  assert.match(codeFault("const a = ;"), /SyntaxError/);
  assert.throws(() => compileCode("Date.now()")({}, {}, Math), /undefined/, "still no clock");
  const m = one([{ id: "c", type: "code", code: "const a = ;" }]);
  assert.match(warnings(m, { fault: codeFault }).map((w) => w.say).join(), /can't run/);
});

test("in a push each scene stays inside its own frame", () => {
  const m = checkMotion({ size: [1000, 500], fps: 30, scenes: [{ id: "a", length: 2, elements: [{ id: "wide", type: "shape", w: 3000, h: 500 }] }, { id: "b", length: 2, transition: { type: "push", length: 1, ease: "linear" }, elements: [] }] });
  const ctx = fakeCtx(1000, 500, []), cuts = [];
  let M = [1, 0, 0, 1, 0, 0];
  const set = ctx.setTransform; ctx.setTransform = (...a) => { M = a; set(...a); };
  ctx.rect = (x, y, w) => { cuts.push([x + M[4], w]); };
  drawFrame(ctx, m, 2.5, { res: fakeRes({}, []) });
  assert.ok(cuts.some(([x, w]) => Math.abs(x + 500) < 1 && w === 1000), `the one that leaves ends in the middle: ${JSON.stringify(cuts)}`);
  assert.ok(cuts.some(([x]) => Math.abs(x - 500) < 1));
});

test("without a background of its own the ground is the theme's", () => {
  const log = [], m = one([], { theme: { ground: "#fafafa", ink: "#111111" } });
  drawFrame(fakeCtx(1920, 1080, log), m, 0, { res: fakeRes({ ground: "#fafafa" }, log) });
  assert.equal(log.find((l) => l[0] === "fillRect").at(-1).fill, "#fafafa");
});

test("a frame fills its canvas to the last row, also where half a size isn't whole", () => {
  const ctx = fakeCtx(540, 676, []), seen = [];
  const set = ctx.setTransform; let M;
  ctx.setTransform = (...a) => { M = a; set(...a); };
  ctx.fillRect = (x, y, w, h) => seen.push((y + h) * M[3]);
  const canvas = Object.assign(ctx.canvas, { getContext: () => ctx });
  const stage = createStage({ canvas, data: { motion: checkMotion({ size: [1080, 1350], fps: 30, scenes: [{ id: "a", length: 1, elements: [] }] }) }, make: () => canvas });
  stage.size(0.5);
  ctx.canvas.height = 676;
  stage.draw(0);
  assert.equal(Math.round(seen[0] * 1000) / 1000, 676);
});

test("two frames asked for at once don't turn each other's video", async () => {
  const asked = [], video = () => { const v = { videoWidth: 16, videoHeight: 9, duration: 10, paused: true, t: 0, pause() {}, removeAttribute() {}, set src(x) { setTimeout(() => v.onloadeddata(), 1); }, get currentTime() { return v.t; }, set currentTime(x) { v.t = x; setTimeout(() => v.onseeked?.(), 5); } }; asked.push(v); return v; };
  const was = globalThis.document, shown = [];
  globalThis.document = { createElement: video };
  try {
    const make = () => { const c = fakeCtx(100, 100, []); c.drawImage = (img) => { if (img.videoWidth) c.last = img.currentTime; }; return Object.assign(c.canvas, { getContext: () => c, c }); };
    const stage = createStage({ canvas: make(), make, data: { files: { "assets/v.mp4": "data:," }, motion: checkMotion({ size: [200, 200], fps: 25, scenes: [{ id: "a", length: 9, elements: [{ id: "v", type: "video", src: "assets/v.mp4", w: 10, h: 10 }] }] }) } });
    stage.size(0.5);
    await Promise.all([1, 6].map((t) => stage.picture(t, { w: 100 }).then((c) => shown.push(c.c.last))));
    assert.deepEqual(shown.map(Math.floor), [1, 6]);
  } finally { globalThis.document = was; }
});

test("words past the edge are said in a scene with a camera too, and a camera that goes to them on purpose isn't blamed", () => {
  const say = (el, camera) => warnings(checkMotion({ v: 1, size: [1920, 1080], fps: 30, scenes: [{ id: "a", length: 6, camera, elements: [{ id: "t", type: "text", text: "The Long Beam", anchor: "left", size: 150, ...el }] }] })).map((w) => w.say).join("\n");
  const slow = { keys: { zoom: [[0, 1], ["tail", 1.06, "linear"]] } };
  assert.match(say({ x: 1000, y: 500 }, slow), /past the right edge/);
  assert.match(say({ x: 790, y: 500 }, slow), /past the right edge at 5\.\d+ s, where the camera/, "inside at first, cut off once the slow camera is done");
  assert.equal(say({ x: 200, y: 500 }, slow), "");
  // The camera goes from one thing to another: each is in the frame whole for a while.
  assert.equal(say({ x: 2200, y: 500 }, { keys: { x: [[0, 960], [2, 2960], [6, 2960]] } }), "");
  assert.match(say({ x: 2200, y: 500 }, { zoom: 1 }), /past the right edge/);
});

test("words in any script are cut up once, not at every frame", () => {
  const Was = Intl.Segmenter; let n = 0;
  Intl.Segmenter = class extends Was { constructor(...a) { super(...a); n++; } };
  try { for (let i = 0; i < 50; i++) { wordsOf("我们把想法做出来，而不是开会。"); lettersOf("It’s here"); } } finally { Intl.Segmenter = Was; }
  assert.ok(n <= 2, `${n} made`);
});

test("a sign stays with the number it belongs to", () => {
  const words = (t) => wordsOf(t).map((w) => w.t).join("|");
  for (const [t, with_] of [["限时特价 ¥199元起", "|¥199|"], ["$5元起", "$5|"], ["+20分", "+20|"], ["-3度", "-3|"], ["我说\"你好\"吗", "|\"你好\"|"], ["全部100%", "|100%"], ["ราคา ฿99", "|฿99"], ["他说：好。", "："]]) assert.ok(words(t).includes(with_) && !/(^|\|)[:：%。](\||$)/.test(words(t)), `${t}: ${words(t)}`);
});

test("a push goes by whole pixels, so nothing shows between the two scenes", () => {
  const m = checkMotion({ v: 1, size: [1000, 600], fps: 30, background: "#000", scenes: [{ id: "a", length: 1, background: "#fff", elements: [] }, { id: "b", length: 2, background: "#fff", transition: { type: "push", length: 1 }, elements: [] }] });
  for (const k of [1, 0.64, 1.5]) for (const t of [1.1, 1.3, 1.7]) {
    const xs = [], ctx = new Proxy(fakeCtx(1000 * k, 600 * k, []), { get: (o, p) => (p === "setTransform" ? (...a) => { xs.push(a[4]); return o.setTransform(...a); } : typeof o[p] === "function" ? o[p].bind(o) : o[p]), set: (o, p, v) => { o[p] = v; return true; } });
    drawFrame(ctx, m, t, { k, res: fakeRes({}, []) });
    assert.ok(xs.some((x) => Math.abs(x) > 1));
    assert.ok(xs.every((x) => Math.abs(x - Math.round(x)) < 1e-6), `${k} ${t}: ${[...new Set(xs)].join(", ")}`);
  }
});

test("a colour's warning reads the theme as the picture does: the animation's own over the design system's", () => {
  const say = (color) => warnings(checkMotion({ v: 1, size: [1920, 1080], fps: 30, theme: { ground: "#101010" }, scenes: [{ id: "a", length: 4, elements: [{ id: "t", type: "text", text: "Hello there", color }] }] }), { colours: { ground: "#ffffff" } }).map((w) => w.say).join("\n");
  assert.equal(say("#ffffff"), "");
  assert.match(say("#1a1a1a"), /hard to tell from the background/);
});

test("code may declare w, t or random with var as well", () => {
  for (const n of ["w", "t", "p", "random", "top"]) assert.equal(codeFault(`var ${n} = 3; ctx.fillRect(0, 0, ${n}, 1)`), null, n);
  let got = null;
  compileCode("const w2 = w * 2; { const t = 9; } ctx.fillRect(t, p, w2, h)")({ fillRect: (...a) => { got = a; } }, { t: 1, p: 0.5, w: 10, h: 4 }, Math);
  assert.deepEqual(got, [1, 0.5, 20, 4]);
});
