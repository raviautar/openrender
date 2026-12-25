// A voice, a camera or a screen recorded into an animation (viewer/motion-record.js): where each lands as edits the
// animation takes (viewer/motion-edit.js recordedOps), what is said when a browser refuses, and the file it asks for.
import test from "node:test";
import assert from "node:assert/strict";
import { besideVoice, onlyOps, recordedOps, screenPlaces, typeFor, whyNot } from "../viewer/motion-edit.js";
import { applyOps, normalize } from "../viewer/motion-ops.js";
import { layoutOf, soundsOf } from "../viewer/motion-time.js";

const base = (more = {}) => normalize({ v: 1, size: [1920, 1080], fps: 30, scenes: [{ id: "a", length: 4, elements: [{ id: "t", type: "text", text: "Beans", x: 960, y: 540 }] }, { id: "b", length: 6, elements: [] }], ...more });
const put = (m, r) => { const x = recordedOps(m, r); return { ...x, m: applyOps(m, x.ops).motion }; };

test("a voice starts where the recording started, and the next one has a name of its own", () => {
  const one = put(base(), { kind: "voice", src: "assets/v1.wav", at: 1.5, seconds: 3.21 });
  assert.deepEqual(one.m.sounds, [{ id: one.sel.id, name: "Your voice", src: "assets/v1.wav", at: 1.5 }]);
  assert.equal(one.over, 0);
  const two = put(one.m, { kind: "voice", src: "assets/v2.wav", at: 5, seconds: 2 });
  assert.equal(two.m.sounds[1].name, "Your voice 2");
  assert.notEqual(two.m.sounds[1].id, two.m.sounds[0].id);
  assert.deepEqual(two.under, []);           // his own first take is no music to be put softer
});
test("a voice longer than the animation says by how much; music under it is named, once it isn't soft already", () => {
  const m = base({ sounds: [{ id: "tune", src: "assets/t.mp3", at: 0 }, { id: "ding", src: "assets/d.mp3", at: 0, length: 1 }] });
  const x = put(m, { kind: "voice", src: "assets/v.wav", at: 8, seconds: 5 });
  assert.equal(Math.round(x.over * 10) / 10, 3);
  assert.deepEqual(x.under, ["tune"]);
  const soft = applyOps(x.m, [{ op: "sound.set", sound: "tune", set: { duck: { under: x.sel.id, to: 0.25 } } }]).motion;
  assert.deepEqual(put(soft, { kind: "voice", src: "assets/w.wav", at: 1, seconds: 1 }).under, []);
});
test("a camera stands round in the corner over every scene, from where it started until it ends", () => {
  const { m, sel } = put(base(), { kind: "camera", src: "assets/c.mp4", w: 1280, h: 720, at: 2, seconds: 5 }), el = m.over[0];
  assert.equal(el.id, sel.id);
  assert.deepEqual([el.w, el.h, el.fit, el.from, el.to], [324, 324, "cover", 2, 7]);
  assert.ok(el.radius >= 1080 / 2, `round also when it is made as high as the frame: ${el.radius}`);
  // held in its corner by its anchor: sized by hand it stays there
  assert.deepEqual([el.anchor, el.x, el.y], ["bottom right", 1866, 1026]);
  const left = put(base(), { kind: "camera", src: "assets/c.mp4", at: 0, seconds: 5, corner: "top left" }).m.over[0];
  assert.deepEqual([left.anchor, left.x, left.y], ["top left", 54, 54]);
  assert.equal(layoutOf(m).total, layoutOf(base()).total);
  assert.equal(soundsOf(m).find((s) => s.id === el.id)?.at, 2);     // and is heard there
});
test("a screen is a scene of its own after the one shown, all of it in the frame, as long as it was recorded", () => {
  const { m, sel } = put(base(), { kind: "screen", src: "assets/s.mp4", w: 1440, h: 900, at: 0, seconds: 12.04, scene: "a" });
  assert.deepEqual(m.scenes.map((s) => s.id), ["a", sel.id, "b"]);
  assert.ok(Math.abs(m.scenes[1].length - 12.04) < 0.05);
  assert.deepEqual([m.scenes[1].elements[0].w, m.scenes[1].elements[0].h], [1728, 1080]);
});
test("a screen between two scenes takes along what starts after it; talked over both, it goes to the end first", () => {
  const two = { scenes: [{ id: "a", name: "Welcome", length: 4, elements: [{ id: "t", type: "text", text: "Beans" }] }, { id: "b", name: "When", length: 6, elements: [{ id: "u", type: "text", text: "Friday" }] }] };
  const r = { kind: "screen", src: "assets/s.mp4", w: 1920, h: 1080, at: 0, seconds: 5, scene: "a", lasts: (src) => (src === "assets/v.wav" ? 3 : null) };
  const m = base({ ...two, sounds: [{ id: "voice", name: "Your voice", src: "assets/v.wav", at: 0.5 }, { id: "ding", src: "assets/d.mp3", at: 4 }, { id: "tune", src: "assets/t.mp3", at: 0 }], captions: [{ id: "c1", from: 1, to: 2, text: "one" }, { id: "c2", from: 5, to: 6, text: "two" }], over: [{ id: "logo", type: "shape", shape: "rect", from: 6 }, { id: "frame", type: "shape", shape: "rect" }] });
  assert.deepEqual(screenPlaces(m, "a", r.lasts).map((p) => p.label), ["after “Welcome”", "at the end"]);
  const mid = put(m, r);
  assert.deepEqual([mid.m.scenes.map((s) => s.id), mid.where], [["a", mid.sel.id, "b"], "after “Welcome”"]);
  assert.deepEqual(mid.m.sounds.map((s) => [s.id, s.at || 0]), [["voice", 0.5], ["ding", 9], ["tune", 0]]);
  assert.deepEqual(mid.m.captions.map((c) => [c.from, c.to]), [[1, 2], [10, 11]]);
  assert.deepEqual(mid.m.over.map((e) => e.from), [11, undefined]);
  // a voice that talks on past the first scene: put in there, "When" would go from under its words
  const on = { ...r, lasts: () => 7 };
  assert.deepEqual(screenPlaces(m, "a", on.lasts).map((p) => p.value), ["end", "after:a"]);
  assert.match(screenPlaces(m, "a", on.lasts)[1].label, /though your voice plays on there$/);
  // only the camera runs on: that is what is said
  const seen = normalize({ ...m, over: [{ id: "you", type: "video", src: "assets/c.mp4", x: 90, y: 90, w: 90, h: 90, from: 1, to: 5.3 }] });
  assert.match(screenPlaces(seen, "a", r.lasts)[1].label, /though your camera plays on there$/);
  assert.match(screenPlaces(seen, "a", on.lasts)[1].label, /though your voice and camera play on there$/);
  const end = put(m, on);
  assert.deepEqual([end.m.scenes.map((s) => s.id), end.where], [["a", "b", end.sel.id], "at the end"]);
  assert.deepEqual(end.m.sounds.map((s) => s.at || 0), [0.5, 4, 0]);
  assert.deepEqual(put(m, { ...on, place: "after:a" }).m.scenes.map((s) => s.id)[2], "b");       // asked for, it goes there
  assert.deepEqual(put(m, { ...r, place: "after:gone" }).m.scenes.length, 3);                     // the scene went meanwhile
});
test("a voice over one recorded before names it, so it can go; one after it has ended doesn't", () => {
  const m = base({ sounds: [{ id: "voice", name: "Your voice", src: "assets/v.wav", at: 0 }] }), r = { kind: "voice", src: "assets/w.wav", seconds: 2, lasts: () => 3 };
  assert.deepEqual(put(m, { ...r, at: 1 }).first, ["voice"]);
  assert.deepEqual(put(m, { ...r, at: 3 }).first, []);
  // later too, from the voice's own menu: only that one stays, and is called by the first name nobody has
  const two = put(m, { ...r, at: 1 }), id = two.sel.id;
  assert.deepEqual(besideVoice(two.m, id, r.lasts).map((s) => s.id), ["voice"]);
  assert.deepEqual(besideVoice(put(m, { ...r, at: 3 }).m, "voice", r.lasts), []);
  const one = applyOps(two.m, onlyOps(two.m, id, ["voice"])).motion;
  assert.deepEqual(one.sounds.map((s) => [s.id, s.name]), [[id, "Your voice"]]);
});
test("the first voice deleted, the next one doesn't take the name the second still has", () => {
  const m = base({ sounds: [{ id: "voice2", name: "Your voice 2", src: "assets/v.wav", at: 0 }] });
  const next = put(m, { kind: "voice", src: "assets/w.wav", at: 5, seconds: 1 }).m;
  assert.deepEqual(next.sounds.map((s) => s.name), ["Your voice 2", "Your voice"]);
  assert.equal(put(next, { kind: "voice", src: "assets/x.wav", at: 7, seconds: 1 }).m.sounds[2].name, "Your voice 3");
});
test("a screen goes into the scene shown while that is empty, and never past five minutes", () => {
  const into = put(base(), { kind: "screen", src: "assets/s.mp4", w: 1920, h: 1080, at: 0, seconds: 9, scene: "b" });
  assert.deepEqual(into.m.scenes.map((s) => [s.id, s.length]), [["a", 4], ["b", 9]]);
  const long = base({ scenes: [{ id: "a", length: 290, elements: [{ id: "t", type: "text", text: "x" }] }] }), x = put(long, { kind: "screen", src: "assets/s.mp4", w: 1920, h: 1080, at: 0, seconds: 60, scene: "a" });
  assert.equal(x.m.scenes[1].length, 10);
  assert.equal(x.over, 50);
  const full = base({ scenes: [{ id: "a", length: 300, elements: [{ id: "t", type: "text", text: "x" }] }] });
  assert.deepEqual(recordedOps(full, { kind: "screen", src: "assets/s.mp4", w: 10, h: 10, at: 0, seconds: 60, scene: "a" }).ops, []);
});

test("what a browser says no with is a sentence with what to do; closing its share window says nothing", () => {
  assert.match(whyNot({ name: "NotAllowedError" }, "voice"), /may not use the microphone\. Allow it/);
  assert.match(whyNot({ name: "NotFoundError" }, "camera"), /^No camera was found/);
  assert.match(whyNot({ name: "NotReadableError" }, "camera"), /Another app is using the camera/);
  assert.equal(whyNot({ name: "NotAllowedError" }, "screen"), "");
  assert.equal(typeFor("camera", (t) => t.startsWith("video/webm")), "video/webm;codecs=vp9,opus");
  assert.equal(typeFor("screen", () => true).slice(0, 9), "video/mp4");
  assert.equal(typeFor("voice", () => false), "");
});
