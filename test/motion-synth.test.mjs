// Music and effects made by code: each comes out the same every time, as long as asked, in tune, no louder than a file
// holds, without a click at its end; what it was made from is in the file; a mistake is a plain sentence. Then an agent
// asks for them (make), and a sound or a caption is duplicated, pasted and cut in two on the timeline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSound, recipeOf, readNotes, checkRecipe, EFFECTS, MOODS, INSTRUMENTS, RATE } from "../viewer/motion-synth.js";
import { againSpan, splitSpan } from "../viewer/motion-edit.js";
import { applyOps, checkMotion } from "../viewer/motion-ops.js";
import { layoutOf, loudness, soundsOf } from "../viewer/motion-time.js";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const channel = (s, c = 0) => { const n = Math.round(s.seconds * RATE), d = new DataView(s.wav.buffer), from = s.wav.length - n * 4, o = new Float64Array(n); for (let i = 0; i < n; i++) o[i] = d.getInt16(from + i * 4 + c * 2, true) / 32768; return o; };
const top = (x, a = 0, b = x.length) => { let m = 0; for (let i = a; i < b; i++) m = Math.max(m, Math.abs(x[i])); return m; };
const power = (x, f, a, b) => { let re = 0, im = 0; for (let i = a; i < b; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - a)) / (b - a)), p = (2 * Math.PI * f * i) / RATE; re += x[i] * w * Math.cos(p); im += x[i] * w * Math.sin(p); } return re * re + im * im; };

test("every effect and every mood is there to hear, whole, and the same each time", () => {
  for (const r of [...Object.keys(EFFECTS).map((effect) => ({ effect })), ...Object.keys(MOODS).map((mood) => ({ mood, length: 7.5 }))]) {
    const s = makeSound(r), x = channel(s), what = JSON.stringify(r);
    assert.equal(Buffer.from(s.wav.subarray(0, 4)).toString(), "RIFF"); assert.equal(new DataView(s.wav.buffer).getUint32(4, true), s.wav.length - 8);
    assert.ok(top(x) > 0.15 && top(x) < 0.95, `${what}: its loudest is ${top(x)}`);
    assert.ok(top(x, x.length - 20) < 0.03, `${what}: it ends in ${top(x, x.length - 20)}`);
    if (r.mood) { assert.equal(s.seconds, 7.5); assert.ok(top(x, RATE * 3, RATE * 4) > 0.05, `${what}: silent in the middle`); }
    assert.deepEqual(recipeOf(s.wav), s.recipe);
    if (r.effect === "whoosh" || r.mood === "calm") assert.ok(Buffer.from(makeSound(r).wav).equals(Buffer.from(s.wav)), `${what} is another one the second time`);
  }
  assert.ok(!Buffer.from(makeSound({ mood: "bright", length: 6, seed: 1 }).wav).equals(Buffer.from(makeSound({ mood: "bright", length: 6, seed: 2 }).wav)), "another seed is another tune");
});

test("the instruments are in tune", () => {
  for (const play of Object.keys(INSTRUMENTS).slice(0, 7)) for (const [note, f] of [["A3", 220], ["E5", 659.26]]) {
    const x = channel(makeSound({ bpm: 60, tracks: [{ play, notes: `${note}:2` }] }));
    let best = 0, off = 0;
    for (let c = -60; c <= 60; c += 5) { const p = power(x, f * 2 ** (c / 1200), 3200, 24000); if (p > best) { best = p; off = c; } }
    assert.ok(Math.abs(off) <= 12, `${play} ${note} is ${off} hundredths off`);
  }
});

test("notes are read as they are written, and a mistake says which word it is", () => {
  assert.deepEqual(readNotes("C4 E4+G4:2 | - Bb2:0.5").notes.map((n) => [n.beat, n.beats, n.note]), [[0, 1, 60], [1, 2, 64], [1, 2, 67], [4, 0.5, 46]]);
  assert.equal(readNotes("x - x! -:1/2", { drums: true }).beats, 3.5);
  const no = (r, re) => assert.throws(() => makeSound(r), (e) => { assert.match(e.message, re); return true; });
  no({ effect: "boom" }, /no effect "boom": whoosh, swish/); no({ mood: "sad" }, /no mood "sad": calm/); no({}, /tracks is a list/);
  no({ tracks: [{ play: "violin", notes: "C4" }] }, /track 1: play is one of keys/); no({ tracks: [{ play: "keys", notes: "C4 H4" }] }, /"H4" isn't a note/);
  no({ tracks: [{ play: "kick", notes: "C4" }] }, /use x for a stroke/); no({ tracks: [{ play: "keys", notes: "C4:0" }] }, /no length in beats/); no({ bpm: 5, tracks: [{ play: "keys", notes: "C4" }] }, /from 30 to 300/);
  no({ bpm: 60, tracks: [{ play: "keys", notes: "C4:64 C4:64 C4:64" }] }, /let the sound loop/);
  assert.equal(recipeOf(new Uint8Array(60)), null); assert.deepEqual(checkRecipe({ mood: "calm", junk: 1 }, { length: 12 }), { mood: "calm", length: 12 });
});

test("a loop fits onto its own start", () => {
  const s = makeSound({ bpm: 120, round: true, tracks: [{ play: "pad", notes: "C4+E4+G4:4 F4+A4+C5:4" }] }), x = channel(s);
  assert.equal(s.seconds, 4);
  let step = 0; for (let i = 1; i < x.length; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1]));
  assert.ok(Math.abs(x[0] - x[x.length - 1]) <= step, "no jump where it goes round");
});

const M = checkMotion({ scenes: [{ id: "a", length: 4, elements: [] }, { id: "b", length: 4, elements: [] }],
  captions: [{ id: "c1", scene: "a", from: 0, to: 2, text: "Forty loaves leave the oven" }, { id: "c2", scene: "a", from: 3, to: 4, text: "at dawn" }],
  sounds: [{ id: "voice", src: "assets/v.m4a", at: 1, start: 0.5, fadeIn: 0.2, fadeOut: 0.3 }, { id: "music", src: "assets/m.mp3", at: 0, duck: { under: "voice", to: 0.2 } }] });

test("a sound and a caption: once more after itself or where the time stands, and cut in two", () => {
  const L = layoutOf(M), voice = M.sounds[0], c1 = M.captions[0], go = (d) => { const m = applyOps(M, d.ops).motion; return { m, sound: m.sounds.find((s) => s.id === d.id), caption: m.captions.find((c) => c.id === d.id) }; };
  assert.equal(go(againSpan(M, "sound", voice, 5, L, 2)).sound.at, 5);
  assert.equal(go(againSpan(M, "sound", voice, 7.5, L, 2)).sound.at, 6, "kept whole before the end");
  const again = go(againSpan(M, "caption", c1, 2, L)).caption; assert.deepEqual([again.scene, again.from, again.to], ["a", 2, 3], "up to the next caption");
  const later = go(againSpan(M, "caption", c1, 5, L)).caption; assert.deepEqual([later.scene, later.from, later.to], ["b", 1, 3], "in the scene it lands in");
  const cut = go(splitSpan(M, "sound", voice, 2, L, 5)), first = cut.m.sounds[0];
  assert.deepEqual([first.at, first.start, first.length, first.fadeIn, first.fadeOut], [1, 0.5, 1, 0.2, undefined]);
  assert.deepEqual([cut.sound.at, cut.sound.start, cut.sound.length, cut.sound.fadeIn, cut.sound.fadeOut], [2, 1.5, undefined, undefined, 0.3]);
  // music that is quieter under the voice is so under both halves
  const all = soundsOf(cut.m), music = all.find((s) => s.id === "music"), lasts = { "assets/v.m4a": 5 };
  assert.ok(Math.abs(loudness(music, 1.5, all, lasts) - 0.2) < 1e-6 && Math.abs(loudness(music, 3.5, all, lasts) - 0.2) < 1e-6); assert.equal(loudness(music, 7, all, lasts), 1);
  const words = go(splitSpan(M, "caption", c1, 1, L)); assert.deepEqual(words.m.captions.filter((c) => c.id !== "c2").map((c) => [c.from, c.to, c.text]), [[0, 1, "Forty loaves"], [1, 2, "leave the oven"]]);
  assert.equal(splitSpan(M, "sound", voice, 0.5, L, 5), null); assert.equal(splitSpan(M, "caption", c1, 3, L), null);
});

test("an agent asks for music and effects in the file, changes them, and is told when it can't", async () => {
  const S = await startServer({ watch: false });
  try {
    const client = { async call(method, p, body, { raw = false, type } = {}) { const r = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new ToolError(j.error || r.status), { status: r.status, data: j }); } return raw ? Buffer.from(await r.arrayBuffer()) : r.json(); } };
    const T = makeTools({ client, link: (p) => p, agent: () => "Tester" }), call = async (n, a) => JSON.parse(await T.call(n, a));
    const scenes = [{ id: "a", length: 3, elements: [] }, { id: "b", length: 3, elements: [] }];
    const made = await call("create_artifact", { type: "motion", title: "Ferry", motion: { scenes, sounds: [{ id: "music", make: { mood: "warm" }, volume: 0.5 }, { id: "go", make: "whoosh", at: 2.6 }] } });
    const now = async () => (await client.call("GET", `/api/artifacts/${made.id}/motion`)).motion, file = async (s) => recipeOf(await client.call("GET", `/api/artifacts/${made.id}/files/${s.src}`, null, { raw: true }));
    let m = await now(); assert.deepEqual(m.sounds.map((s) => [s.id, s.name]), [["music", "Music, warm"], ["go", "Whoosh"]]); assert.deepEqual(await file(m.sounds[0]), { mood: "warm", length: 6 });
    assert.ok(!JSON.stringify(m).includes("make"), "the file says nothing an older OpenRender wouldn't know");
    // longer now, and the same music fits again
    await call("edit_motion", { id: made.id, ops: [{ op: "scene.set", scene: "b", set: { length: 5 } }] });
    const r = await call("edit_motion", { id: made.id, ops: [{ op: "sound.set", sound: "music", set: { make: {} } }, { op: "sound.add", sound: { id: "end", make: { effect: "done" }, at: 7 } }] });
    assert.deepEqual(r.made, ["music: Music, warm, 8 s", "end: Done, 1.8 s, 0.8 s past the end"]);
    m = await now(); assert.deepEqual(await file(m.sounds[0]), { mood: "warm", length: 8 });
    await call("edit_motion", { id: made.id, ops: [{ op: "sound.set", sound: "go", set: { make: { pitch: 5 } } }] }); m = await now(); assert.deepEqual(await file(m.sounds.find((s) => s.id === "go")), { effect: "whoosh", pitch: 5 });
    const no = (n, a, re) => assert.rejects(T.call(n, a), (e) => { assert.match(e.message, re); return true; });
    await no("edit_motion", { id: made.id, ops: [{ op: "sound.add", sound: { id: "x", make: { effect: "boom" } } }] }, /^Nothing was changed: op 1, make: there is no effect "boom"/);
    const count = (await client.call("GET", "/api/artifacts")).length; await no("create_artifact", { type: "motion", motion: { scenes, sounds: [{ id: "music", make: "sad" }] } }, /^Nothing was written: sound music, make: there is no mood "sad"/); assert.equal((await client.call("GET", "/api/artifacts")).length, count, "and nothing is made");
    await client.call("PUT", `/api/artifacts/${made.id}/files/assets/own.wav`, Buffer.alloc(60)); await call("edit_motion", { id: made.id, ops: [{ op: "sound.add", sound: { id: "own", src: "assets/own.wav" } }] });
    await no("edit_motion", { id: made.id, ops: [{ op: "sound.set", sound: "own", set: { make: {} } }] }, /own wasn't made by code, so say what it is/);
  } finally { await S.stop(); }
});
