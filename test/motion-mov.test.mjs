// The MOV with a clear background: a picture put in and read back by a reader of the tests' own (test/prores-read.mjs)
// has its colours and its transparency, at sizes that fill no whole square too; the file around them says where each
// picture and its sound are.
import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeFrame } from "../viewer/motion-prores.js";
import { createMov } from "../viewer/motion-mov.js";
import { readFrame, readMov } from "./prores-read.mjs";

// A round thing with a soft edge over nothing, a slope of colours in it, and a square of one colour.
function picture(w, h) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, d = Math.hypot(x - w / 2, y - h / 2) / Math.min(w, h), a = d < 0.3 ? 255 : d < 0.45 ? Math.round((255 * (0.45 - d)) / 0.15) : 0;
    if (x < 40 && y < 40) px.set([217, 88, 43, 255], i); else if (a) px.set([(255 * x) / w, (255 * y) / h, 128, a], i);
  }
  return px;
}
function off(a, b) { let worst = 0, alpha = 0; for (let i = 0; i < a.length; i += 4) { alpha = Math.max(alpha, Math.abs(a[i + 3] - b[i + 3])); if (a[i + 3]) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(a[i + c] - b[i + c])); } return { worst, alpha }; }

test("a picture comes back with its colours and its transparency", () => {
  for (const [w, h] of [[160, 160], [202, 118], [16, 48], [330, 90]]) {
    const px = picture(w, h), r = readFrame(encodeFrame(px, w, h));
    assert.deepEqual([r.w, r.h], [w, h]);
    const o = off(px, r.rgba);
    assert.equal(o.alpha, 0, `${w} × ${h}: the alpha is exact`);
    assert.ok(o.worst <= 4, `${w} × ${h}: a colour is off by ${o.worst}`);
    if (w > 40 && h > 40) assert.ok([217, 88, 43].every((v, i) => Math.abs(r.rgba[i] - v) <= 1), "a flat colour is that colour");
  }
  // hard cases: noise in everything, all of it seen, none of it
  const w = 64, h = 32, noise = new Uint8ClampedArray(w * h * 4).map((_, i) => (Math.imul(i + 7, 2654435761) >>> 13) & 255);
  assert.equal(off(noise, readFrame(encodeFrame(noise, w, h)).rgba).alpha, 0);
  const none = readFrame(encodeFrame(new Uint8ClampedArray(w * h * 4), w, h)); assert.ok(none.rgba.every((v, i) => i % 4 !== 3 || v === 0));
  const all = readFrame(encodeFrame(new Uint8ClampedArray(w * h * 4).fill(255), w, h)); assert.ok(all.rgba.every((v) => v >= 254));
});

test("nothing dark comes in at an edge over nothing", () => {
  // White letters on nothing: what is under the nothing is white too, or it would show grey around them.
  const w = 48, h = 32, px = new Uint8ClampedArray(w * h * 4);
  for (let y = 6; y < 26; y++) for (let x = 10; x < 30; x++) px.set([255, 255, 255, x < 11 ? 90 : 255], (y * w + x) * 4);
  const { rgba } = readFrame(encodeFrame(px, w, h));
  for (let y = 6; y < 26; y++) for (let x = 9; x < 31; x++) assert.ok(rgba[(y * w + x) * 4] >= 253, `${x}, ${y}: ${rgba[(y * w + x) * 4]}`);
});

test("the file holds every picture and its sound, each where it says", () => {
  const w = 96, h = 64, frames = Array.from({ length: 38 }, (_, i) => encodeFrame(new Uint8ClampedArray(w * h * 4).map((_, k) => (k % 4 === 3 ? 255 : i * 6)), w, h)), long = (38 / 25) * 48000, data = new Int16Array(long * 2).map((_, i) => (i * 37) % 20000);
  const M = createMov({ w, h, fps: 25, sound: { rate: 48000, channels: 2, data } });
  for (const f of frames) M.frame(f);
  const r = readMov(new Uint8Array(Buffer.concat(M.finish())));
  assert.deepEqual([r.w, r.h, r.frames.length, r.rate], [w, h, 38, 48000]); assert.ok(Math.abs(r.seconds - 1.52) < 1e-6);
  r.frames.forEach((f, i) => assert.deepEqual(Buffer.from(f), Buffer.from(frames[i]), `picture ${i + 1}`));
  assert.deepEqual(r.sound, data);
  const silent = createMov({ w, h, fps: 30 }); silent.frame(frames[0]); assert.equal(readMov(new Uint8Array(Buffer.concat(silent.finish()))).sound, null);
  assert.throws(() => createMov({ w, h, fps: 30 }).finish(), /not one frame/);
});
