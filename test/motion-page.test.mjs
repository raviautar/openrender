// The animation's page without a page: what a person does as ops (viewer/motion-edit.js), and how edits are kept, sent,
// taken back and put on top of somebody else's (viewer/motion-sync.js). What it looks like at a time: motion-format.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOps, checkMotion, patchOf, findEl, warnings } from "../viewer/motion-ops.js";
import { layoutOf, stateOf, keyed } from "../viewer/motion-time.js";
import * as E from "../viewer/motion-edit.js";
import { createMotionSync } from "../viewer/motion-sync.js";
import { PIECE } from "./fixtures/motion.mjs";

const run = (m, ops) => applyOps(m, ops).motion, el = (m, id) => findEl(m, id)?.el;
const small = () => checkMotion({ size: [1000, 500], fps: 50, scenes: [
  { id: "a", length: 4, elements: [{ id: "t", type: "text", text: "Hi", x: 100, y: 200, keys: { x: [[0, 100], [2, 300, "linear"]] }, out: { type: "fade" } }, { id: "late", type: "shape", from: 3 }, { id: "g", type: "group", x: 10, y: 10 }, { id: "kid", type: "shape", parent: "g", x: 5, y: 5, to: "end-0.5" }] },
  { id: "b", length: 3, transition: { type: "fade", length: 0.5 }, elements: [{ id: "t2", type: "text", text: "There" }] },
], captions: [{ id: "c1", scene: "a", from: 0, to: 1, text: "one" }, { id: "c2", scene: "a", from: 3, to: 3.5, text: "two" }], sounds: [{ id: "s", src: "assets/x.mp3", at: 1 }] });

test("a patch is a step and its way back, whatever changed", () => {
  const m = checkMotion(PIECE()), first = m.scenes[0].id;
  const steps = [
    [{ op: "scene.trim", scene: first, edge: "end", by: 0.5 }], [{ op: "el.remove", el: m.scenes[0].elements[0].id }], [{ op: "scene.remove", scene: m.scenes[1].id }],
    [{ op: "scene.move", scene: first, to: 1 }], [{ op: "doc.set", set: { theme: { accent: "#00ff00" }, fps: 24 } }], [{ op: "el.add", scene: "over", el: { id: "logo", type: "text", text: "Logo" } }],
    [{ op: "caption.add", caption: { id: "cap-new", from: 0, to: 1, text: "Hello" } }],
  ];
  for (const ops of steps) {
    const b = run(m, ops);
    assert.deepEqual(run(m, [patchOf(m, b)]), b, JSON.stringify(ops));
    assert.deepEqual(run(b, [patchOf(b, m)]), m, `back: ${JSON.stringify(ops)}`);
  }
});
test("a patch leaves out what somebody took away meanwhile, and keeps what they put in", () => {
  const m = small(), b = run(m, [{ op: "el.set", el: "t", set: { text: "Changed" } }, { op: "el.move", el: "t", to: 3 }]), p = patchOf(b, m);
  const gone = run(b, [{ op: "el.remove", el: "t" }]);
  assert.equal(el(run(gone, [p]), "t"), undefined);
  const more = run(b, [{ op: "el.add", scene: "a", el: { id: "new", type: "shape" } }]), back = run(more, [p]);
  assert.equal(el(back, "t").text, "Hi");
  assert.ok(el(back, "new"));
  assert.throws(() => run(m, [{ op: "patch", set: { "el/__proto__/x": 1 } }]), /isn't in an animation/);
  assert.throws(() => run(m, [{ op: "patch", set: { "el/t/size": "big" } }]), /number/);
});

test("set by hand: a key where it has keys, its plain value where it doesn't", () => {
  const m = small();
  assert.deepEqual(E.setProps(m, "t", { x: 50, y: 60 }, 1), [{ op: "el.set", el: "t", set: { y: 60 } }, { op: "key.set", el: "t", prop: "x", t: 1, value: 50 }]);
  const n = run(m, E.setProps(m, "t", { x: 50 }, 1));
  assert.deepEqual(el(n, "t").keys.x.map((k) => k[0]), [0, 1, 2]);
});
test("moved by hand: a key at that time alone, else the whole movement", () => {
  const m = small();
  assert.deepEqual(el(run(m, E.moveOps(m, "t", 10, 5, 2)), "t").keys.x.map((k) => k[1]), [100, 310]);
  const all = run(m, E.moveOps(m, "t", 10, 5, 1));
  assert.deepEqual(el(all, "t").keys.x.map((k) => k[1]), [110, 310]);
  assert.equal(el(all, "t").y, 205);
});
test("a key put in keeps what shows; the last one taken out leaves its value", () => {
  const m = small(), a = run(m, E.toggleKey(m, "t", "x", 1));
  assert.deepEqual(el(a, "t").keys.x[1].slice(0, 2), [1, 200]);
  const o = run(m, E.toggleKey(m, "t", "opacity", 1));
  assert.deepEqual(el(o, "t").keys.opacity, [[1, 1]]);
  const back = run(o, E.toggleKey(o, "t", "opacity", 1));
  assert.equal(el(back, "t").keys.opacity, undefined);
  assert.equal(el(back, "t").opacity, 1);
  assert.equal(E.valueAt(m, "late", "fill", 0), "var(--accent)");
});

test("a scene cut in two looks the same on both sides of the cut", () => {
  const m = checkMotion(PIECE()), L = layoutOf(m);
  for (const s of [m.scenes[0], m.scenes[1]]) {
    const t = Math.round(s.length * 0.5 * m.fps) / m.fps, { id, ops } = E.splitScene(m, s.id, t), n = run(m, ops), N = layoutOf(n), i = n.scenes.findIndex((x) => x.id === s.id);
    assert.equal(N.total, L.total);
    assert.equal(n.scenes[i + 1].id, id);
    const was = L.scenes.find((x) => x.scene.id === s.id), [a, b] = [N.scenes[i], N.scenes[i + 1]], C = { W: m.size[0], H: m.size[1] };
    for (const e of s.elements) for (const p of Object.keys(e.keys || {})) for (const lt of [t * 0.5, t + (s.length - t) * 0.5]) {
      const w = stateOf(e, lt, { scene: was, ...C })?.[p], half = lt < t ? a : b, copy = lt < t ? half.scene.elements.find((x) => x.id === e.id) : half.scene.elements.find((x) => x.type === e.type && x.text === e.text && x.id.startsWith(e.id.replace(/-\d+$/, "")));
      const g = copy && stateOf(copy, lt < t ? lt : lt - t, { scene: half, ...C })?.[p];
      if (typeof w === "number" && copy) assert.ok(Math.abs(w - g) < 0.01 * Math.max(1, Math.abs(w)) || lt > t, `${e.id}.${p} at ${lt}: ${w} and ${g}`);
    }
  }
  const s = small(), cut = run(s, E.splitScene(s, "a", 2).ops);
  assert.deepEqual(cut.scenes.map((x) => x.length), [2, 2, 3]);
  assert.equal(el(cut, "late")?.id, undefined, "what comes later is only in the second half");
  assert.equal(cut.captions.find((c) => c.id === "c2").scene, cut.scenes[1].id);
  assert.equal(cut.captions.find((c) => c.id === "c2").from, 1);
  assert.equal(E.splitScene(s, "a", 0.05), null);
});
test("copies have ids of their own, and their groups come along", () => {
  const m = small(), d = E.duplicateElement(m, "g"), n = run(m, d.ops), kid = n.scenes[0].elements.find((e) => e.parent === d.id);
  assert.ok(kid && kid.id !== "kid");
  const s = E.duplicateScene(m, "a"), x = run(m, s.ops);
  assert.equal(x.scenes.length, 3);
  assert.equal(x.scenes[1].elements.length, 4);
  assert.equal(x.captions.filter((c) => c.scene === s.id).length, 2);
});
test("what the page adds passes the checks and has nothing to warn about", () => {
  const m = checkMotion({ scenes: [{ id: "s1", length: 4, elements: [] }] });
  for (const k of ["text", "rect", "ellipse", "line"]) { const n = run(m, [{ op: "el.add", scene: "s1", el: E.newElement(m, k) }]); assert.deepEqual(warnings(n), [], k); }
  const pic = E.newElement(m, "image", { media: { src: "assets/a.png", w: 4000, h: 2000, name: "My Cat.png" } });
  assert.equal(pic.id, "my-cat-png");
  assert.ok(pic.w <= 1536 && Math.abs(pic.w / pic.h - 2) < 0.01);
});

test("drags on the timeline", () => {
  const m = small(), go = (d, by, o) => run(m, E.dragOps(m, d, by, o));
  assert.equal(go({ what: "scene", id: "a", edge: "end" }, 1).scenes[0].length, 5);
  assert.equal(go({ what: "scene", id: "a", edge: "end" }, -10).scenes[0].length, 0.2);
  const cut = go({ what: "scene", id: "a", edge: "start" }, 1);
  assert.equal(cut.scenes[0].length, 3);
  assert.equal(el(cut, "late").from, 2);
  assert.deepEqual(el(go({ what: "scene", id: "a", edge: "end" }, 4, { alt: true }), "t").keys.x.map((k) => k[0]), [0, 4]);
  assert.equal(el(go({ what: "el", id: "late" }, 0.5), "late").from, 3.5);
  assert.equal(el(go({ what: "el", id: "late" }, -9), "late").from, undefined);
  assert.equal(el(go({ what: "el", id: "late", edge: "end" }, 2), "late").to, undefined);
  assert.equal(el(go({ what: "el", id: "t", edge: "end" }, -1), "t").to, 3);
  assert.equal(el(go({ what: "key", id: "t", props: ["x"], t: 2 }, 0.5), "t").keys.x[1][0], 2.5);
  assert.deepEqual(E.dragOps(m, { what: "key", id: "t", props: ["x"], t: 2 }, 0), []);
  const c = go({ what: "caption", id: "c2" }, -5).captions.find((x) => x.id === "c2");
  assert.deepEqual([c.from, c.to], [0, 0.5]);
  assert.equal(go({ what: "sound", id: "s" }, 2).sounds[0].at, 3);
  const front = go({ what: "sound", id: "s", edge: "start", length: 5 }, 1).sounds[0];
  assert.deepEqual([front.at, front.start], [2, 1]);
  assert.equal(E.snapTo(1.04, [1, 2], 0.1), 1);
  assert.equal(E.snapTo(1.4, [1, 2], 0.1), 1.4);
});
test("a clock reads as it is written", () => {
  for (const t of [0, 3.4, 59.99, 64.5, 299]) assert.ok(Math.abs(E.readClock(E.clock(t, { part: true })) - t) < 0.006, String(t));
  assert.equal(E.readClock("later"), null);
});
test("a file is what its first bytes say", () => {
  const b = (t, at = 0) => { const x = new Uint8Array(16); [...t].forEach((c, i) => { x[at + i] = c.charCodeAt(0); }); return x; };
  assert.equal(E.mediaType(b("ftypisom", 4)), "mp4");
  assert.equal(E.mediaType(b("ftypM4A ", 4)), "m4a");
  assert.equal(E.mediaType(b("ftypqt  ", 4)), "mov");
  assert.equal(E.mediaType(b("ID3")), "mp3");
  assert.equal(E.mediaType(b("<html>")), null);
});

// ---------- saving: a server that keeps one text, and somebody else who writes to it too

function server(m) {
  const S = { m, n: 0, fail: 0 };
  S.fetch = async (url, o) => {
    if (S.fail) { S.fail--; throw new Error("no connection"); }
    const b = JSON.parse(o.body), list = b.batches || [{ ops: b.ops }];
    try { for (const x of list) S.m = applyOps(S.m, x.ops).motion; } catch (e) { return { ok: false, status: 400, json: async () => ({ error: e.message }) }; }
    S.n++;
    return { ok: true, status: 200, json: async () => ({ hash: `h${S.n}`, version: `v${S.n}`, ...(S.merged ? { merged: true } : {}) }) };
  };
  S.read = async () => ({ motion: S.m, hash: `h${S.n}`, vars: {}, fonts: [] });
  return S;
}
const waitFor = async (ok) => { for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(ok()); };
const syncOn = async (S, said = []) => { const s = createMotionSync({ id: "a", client: "c", read: S.read, toast: (t) => said.push(t), queue: { fetch: S.fetch, storage: { length: 0, key: () => null, getItem: () => null, setItem() {}, removeItem() {} }, wait: () => 20, openNow: async () => new Set() } }); await s.load(); return s; };

test("an edit shows at once, is saved, and comes back with undo and redo", async () => {
  const S = server(small()), s = await syncOn(S);
  assert.ok(s.edit([{ op: "el.set", el: "t", set: { text: "One" } }]));
  assert.equal(el(s.m, "t").text, "One");
  await waitFor(() => el(S.m, "t").text === "One");
  s.edit([{ op: "scene.remove", scene: "b" }]);
  s.undo(); s.undo();
  assert.deepEqual(s.m, small());
  assert.equal(s.canUndo, false);
  s.redo();
  assert.equal(el(s.m, "t").text, "One");
  await waitFor(() => !s.queue.size);
  assert.deepEqual(S.m, s.m);
});
test("undo takes back only what was done here", async () => {
  const S = server(small()), s = await syncOn(S);
  s.edit([{ op: "el.set", el: "t", set: { text: "Mine" } }]);
  await waitFor(() => !s.queue.size);
  S.m = applyOps(S.m, [{ op: "el.set", el: "t2", set: { text: "An agent's" } }]).motion;
  await s.pull();
  assert.equal(el(s.m, "t2").text, "An agent's");
  s.undo();
  assert.equal(el(s.m, "t").text, "Hi");
  assert.equal(el(s.m, "t2").text, "An agent's");
  await waitFor(() => !s.queue.size);
  assert.deepEqual(S.m, s.m);
});
test("steps with one name are one to undo; what is dragged isn't kept until it is let go", async () => {
  const S = server(small()), s = await syncOn(S);
  for (const v of [10, 20, 30]) s.edit([{ op: "el.set", el: "t", set: { y: v } }], { join: "y" });
  s.undo();
  assert.equal(el(s.m, "t").y, 200);
  s.preview([{ op: "el.set", el: "t", set: { y: 5 } }]);
  s.preview([{ op: "el.set", el: "t", set: { y: 6 } }]);
  assert.equal(el(s.m, "t").y, 6);
  s.preview(null);
  assert.equal(el(s.m, "t").y, 200);
  assert.equal(s.canUndo, false);
});
test("a refused edit is taken off again and said; a lost connection loses nothing", async () => {
  const S = server(small()), said = [], s = await syncOn(S, said);
  assert.equal(s.edit([{ op: "el.set", el: "t", set: { size: -5 } }]), false);
  assert.match(said[0], /from 1/);
  S.m = applyOps(S.m, [{ op: "el.remove", el: "t2" }]).motion;
  s.edit([{ op: "el.set", el: "t2", set: { text: "Too late" } }]);
  await waitFor(() => said.length > 1);
  await waitFor(() => !el(s.m, "t2"));
  S.fail = 2;
  s.edit([{ op: "el.set", el: "t", set: { text: "Kept" } }]);
  await waitFor(() => el(S.m, "t").text === "Kept");
});
