// What an agent gets that only a page can make, in this computer's own Chrome: an animation as MP4, MOV, GIF and PNG
// frames, and captions given as plain lines, timed to the pauses in a voice.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { skip } from "./journey-kit.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { downloaded } from "../mcp/file-tools.mjs";
import { readMp4 } from "./mp4-read.mjs";
import { readZip } from "../lib/zip.mjs";
import { pixels } from "../lib/png.mjs";
import { hum, LINES, GAPS } from "./hum.mjs";

let S, T, dir;
const client = {
  async call(method, p, body, { raw = false, type, file = false } = {}) {
    const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
    if (file) return { body: Buffer.from(await res.arrayBuffer()), ...downloaded(res.headers) };
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  },
};
const ok = async (name, args) => { const s = await T.call(name, args); try { return JSON.parse(s); } catch { return s; } };
before(async () => { if (skip) return; S = await startServer({ watch: false }); T = makeTools({ client, link: (p) => p, agent: () => "Tester" }); dir = fs.mkdtempSync(path.join(os.tmpdir(), "films-")); });
after(async () => { await S?.stop(); if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

test("an agent saves an animation as MP4, MOV, GIF and PNG frames with a clear background", { skip, timeout: 240000 }, async () => {
  const v = hum(LINES.slice(0, 1), [0.2]);
  const { id } = await ok("create_artifact", { type: "motion", title: "Ledger", motion: { size: [320, 180], fps: 30, background: "#ffcc00", scenes: [{ id: "a", length: 2, elements: [{ id: "box", type: "shape", shape: "rect", x: 160, y: 90, w: 100, h: 60, fill: "#2233aa" }] }], sounds: [{ id: "voice", src: "assets/voice.wav", at: 0 }] } });
  fs.writeFileSync(path.join(dir, "voice.wav"), v.wav); await ok("write_file", { id, path: "assets/voice.wav", from: path.join(dir, "voice.wav") });
  const save = async (format, name = `Ledger.${format}`) => { const said = await ok("export_artifact", { id, format, path: `${dir}/` }); assert.match(said, new RegExp(`Saved "Ledger" as .*${name.replaceAll(".", "\\.")}`)); return { said, b: fs.readFileSync(path.join(dir, name)) }; };
  const mp4 = await save("mp4"); assert.equal(mp4.b.subarray(4, 8).toString("latin1"), "ftyp"); assert.ok(mp4.b.includes("avc1") && /mp4a|Opus/.test(mp4.b.toString("latin1")), "its picture and its sound"); assert.doesNotMatch(mp4.said, /did not come along/);
  const mov = readMp4([(await save("mov")).b]), [pic, sound] = mov.tracks;
  assert.deepEqual([pic.entry.type, pic.w, pic.h, pic.samples.length, mov.length / mov.scale], ["avc1", 320, 180, 60, 2]);
  assert.equal(sound.entry.type, "sowt"); assert.ok(sound.samples.some((s) => Math.abs(Buffer.from(s).readInt16LE(0)) > 1000), "its sound is in it");
  // the background is left out, what stands on it isn't; how many frames to a second is in the name
  const frames = await save("zip", "Ledger 30 fps.zip"), files = readZip(frames.b); assert.doesNotMatch(frames.said, /did not come along/);
  assert.deepEqual([files.length, files[0].name, files[59].name, files[60].name], [61, "Ledger_0001.png", "Ledger_0060.png", "sound.wav"]);
  const { w, px } = pixels(files[30].data), at = (x, y) => [...px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)]; assert.deepEqual([at(4, 4)[3], at(160, 90)], [0, [34, 51, 170, 255]]);
  const gif = await save("gif"); assert.equal(gif.b.subarray(0, 6).toString("latin1"), "GIF89a"); assert.match(gif.said, /A GIF has no sound/);
});

test("plain lines become captions over the voice; without one they are timed by reading", { skip, timeout: 120000 }, async () => {
  const v = hum(LINES, GAPS), total = Math.ceil(v.seconds) + 2;
  const { id } = await ok("create_artifact", { type: "motion", title: "Ledger", motion: { size: [320, 180], scenes: [{ id: "a", length: total, elements: [] }] } });
  assert.match((await ok("edit_motion", { id, captions: LINES.join("\n") })).captions, /^6, timed by how long they take to read: no voice is in it$/);
  fs.writeFileSync(path.join(dir, "take.wav"), v.wav); await ok("write_file", { id, path: "assets/take.wav", from: path.join(dir, "take.wav") });
  const r = await ok("edit_motion", { id, ops: [{ op: "sound.add", sound: { id: "voice", src: "assets/take.wav", at: 1 } }, { op: "sound.add", sound: { id: "music", make: { mood: "calm" }, duck: { under: "voice" } } }], captions: LINES.join("\n") });
  assert.match(r.captions, /^6, timed to the pauses in assets\/take\.wav, from 1\.5\d? to/);
  const { captions } = await ok("get_motion", { id }); assert.deepEqual(captions.map((c) => c.text), LINES);
  captions.forEach((c, i) => assert.ok(Math.abs(c.from + 0.08 - 1 - v.starts[i]) < 0.15, `${c.text} at ${c.from}, said at ${(1 + v.starts[i]).toFixed(2)}`));
  // an animation shorter than the voice: said, with what to do
  await ok("edit_motion", { id, ops: [{ op: "scene.set", scene: "a", set: { length: 8 } }] });
  assert.match((await ok("edit_motion", { id, captions: LINES.join("\n") })).captions, /The voice goes on until [\d.]+ s and the animation ends at 8: make the scenes longer/);
  await assert.rejects(T.call("edit_motion", { id, captions: " \n" }), /there are no captions in that text/);
});
