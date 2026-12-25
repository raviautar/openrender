// An animation's frames for a video editor: the .zip the page writes (viewer/zip-out.js) read by the zip reader we have and
// by the computer's own, its sound as a .wav, and the drawing without its ground (viewer/motion-edit.js). No browser.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createZip, crc32, wavOf } from "../viewer/zip-out.js";
import { clearOf } from "../viewer/motion-edit.js";
import { readZip } from "../lib/zip.mjs";

test("a .zip written piece by piece reads back, names with accents too", async (t) => {
  const zip = createZip({ at: new Date(2026, 11, 25, 9, 30, 12) }), a = new TextEncoder().encode("beans"), b = Uint8Array.from({ length: 70000 }, (_, i) => (i * 7) & 255);
  zip.add("Größe_0001.png", a); zip.add("sound.wav", b); zip.add("empty", new Uint8Array(0));
  const buf = Buffer.from(await new Blob(zip.finish()).arrayBuffer());
  assert.equal(buf.length, zip.size());
  assert.deepEqual(readZip(buf).map((f) => [f.name, f.data.length]), [["Größe_0001.png", 5], ["sound.wav", 70000], ["empty", 0]]);
  assert.ok(readZip(buf)[1].data.equals(Buffer.from(b)));
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  if (fs.existsSync("/usr/bin/unzip")) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-frames-")); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(dir, "a.zip"), buf);
    assert.match(String(execFileSync("/usr/bin/unzip", ["-t", path.join(dir, "a.zip")])), /No errors detected/);
  }
});

test("too many files or bytes for one .zip is said, not written broken", () => {
  const zip = createZip(), none = new Uint8Array(0);
  for (let i = 0; i < 65535; i++) zip.add("a", none);
  assert.throws(() => zip.add("a", none), /more than one \.zip can hold/);
});

test("its sound as a .wav: 16 bits, both channels, nothing past the ends", () => {
  const L = Float32Array.of(0, 1, -1, 2), R = Float32Array.of(0.5, 0, 0, -3), w = wavOf({ numberOfChannels: 2, length: 4, sampleRate: 48000, getChannelData: (i) => [L, R][i] }), v = new DataView(w.buffer);
  assert.equal(String.fromCharCode(...w.subarray(0, 4), ...w.subarray(8, 16)), "RIFFWAVEfmt ");
  assert.deepEqual([v.getUint32(4, true), v.getUint16(22, true), v.getUint32(24, true), v.getUint32(28, true), v.getUint32(40, true)], [36 + 16, 2, 48000, 192000, 16]);
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => v.getInt16(44 + i * 2, true)), [0, 16383, 32767, 0, -32767, 0, 32767, -32767]);
});

test("without its ground: its own and its scenes' backgrounds go, what stands on them stays", () => {
  const m = { background: "#fff", scenes: [{ id: "a", background: "#111", elements: [{ id: "x", type: "shape", fill: "#222" }] }, { id: "b", elements: [] }] }, c = clearOf(m);
  assert.equal(c.background, "transparent"); assert.equal(c.clear, true, "nor does one scene paint it over the other");
  assert.deepEqual(c.scenes.map((s) => s.background), ["transparent", undefined]);
  assert.equal(c.scenes[0].elements, m.scenes[0].elements);
  assert.equal(m.background, "#fff", "the animation itself isn't changed");
});
