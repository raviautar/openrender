// Motion: the file, its edits, what it looks like at a time, and one change put on top of another.
import test from "node:test";
import assert from "node:assert/strict";
import { applyOps, checkMotion, normalize, writeMotion, warnings, mergeMotion, undoMotion, changesIn, same, readCaptions, captionsText, emptyMotion, nameOf, OPS } from "../viewer/motion-ops.js";
import { layoutOf, momentAt, stateOf, pieceOf, ease, EASES, keyed, mixColour, soundsOf, loudness, windows, spanOf, shownText, rgba } from "../viewer/motion-time.js";
import { drawFrame, layoutText, measurer } from "../viewer/motion-draw.js";
import { flatten, outline, cut, lengthOf } from "../viewer/motion-path.js";
import { PIECE, fakeCtx, fakeRes } from "./fixtures/motion.mjs";

const piece = () => checkMotion(PIECE());
const plain = (v) => JSON.parse(JSON.stringify(v));
const near = (a, b, d = 1e-6) => assert.ok(Math.abs(a - b) <= d, `${a} is not ${b}`);

test("a file reads, is written and reads again as the same thing", () => {
  const m = piece(), text = writeMotion(m);
  assert.deepEqual(plain(checkMotion(JSON.parse(text))), plain(m));
  assert.equal(writeMotion(checkMotion(JSON.parse(text))), text);
  assert.match(text, /"value": \[\[0\.6, 0\], \[2\.6, 48000, "out"\]\]/, "a property's keys are on one line");
  assert.deepEqual(warnings(m).filter((w) => !/isn't there yet/.test(w.say)), []);
  assert.deepEqual(plain(normalize(JSON.parse(writeMotion(emptyMotion())))), plain(emptyMotion()));
});

test("what is wrong is said in words, with the field that was meant", () => {
  const no = (change, re) => { const m = PIECE(); change(m); assert.throws(() => checkMotion(m), re); };
  no((m) => { m.scenes[0].elements[0].fontSize = 3; }, /headline has no field "fontSize"; did you mean size\?/);
  no((m) => { m.scenes[0].elements[1].colour = "red"; }, /did you mean fill\?/);
  no((m) => { m.scenes[0].elements[1].id = "headline"; }, /the id "headline" is there twice/);
  no((m) => { m.scenes[0].length = 400; }, /from 0.1 to 300/);
  no((m) => { m.scenes[0].length = 298; }, /at most 300/);
  no((m) => { m.size = [1919, 1080]; }, /even numbers/);
  no((m) => { m.scenes[1].elements[3].parent = "bar"; }, /parent is a group/);
  no((m) => { m.scenes[1].elements[2].parent = "row"; }, /inside itself/);
  no((m) => { m.scenes[0].elements[1].src = "x"; }, /no field "src"/);
  no((m) => { m.sounds[0].src = "https://example.com/a.mp3"; }, /a file of this render/);
  no((m) => { m.sounds[0].src = "assets/../../x"; }, /a file of this render/);
  no((m) => { m.scenes[0].elements[1].fill = "url(http://x/y)"; }, /is a colour/);
  no((m) => { m.captions[0].scene = "nope"; }, /there is no scene nope/);
  no((m) => { m.theme = JSON.parse('{"__proto__": "#fff"}'); }, /isn't a name/);
});

test("a file somebody broke by hand still shows what it can", () => {
  const m = PIECE();
  m.scenes[0].elements[0].size = "big";
  m.scenes[0].elements.push({ id: "x", type: "nothing" }, 4, null);
  m.scenes[1].transition = { type: "explode" };
  m.scenes[1].elements[3].parent = "gone";
  m.captions.push({ id: "c2", from: 3, to: 1, text: "no" });
  const n = normalize(m);
  assert.equal(n.scenes[0].elements.length, 2);
  assert.equal(n.scenes[0].elements[0].size, undefined);
  assert.equal(n.scenes[0].elements[0].text, "Ship the idea, not the meeting");
  assert.equal(n.scenes[1].transition, undefined);
  assert.equal(n.captions.length, 1);
  checkMotion(plain(n));
  for (const junk of [null, 3, "x", [], {}, { scenes: "no" }, { scenes: [{}] }, { scenes: [null, { id: "a", length: 1e9, elements: [{ id: "a", type: "text", text: "t" }] }] }]) checkMotion(plain(normalize(junk)));
});

test("easing starts at 0, ends at 1, and a time gives the same number every time", () => {
  for (const e of [...Object.keys(EASES), [0.2, 0.9, 0.3, 1], { type: "spring", bounce: 0.9 }]) {
    assert.equal(ease(e, 0), 0); assert.equal(ease(e, 1), 1); assert.equal(ease(e, 0.37), ease(e, 0.37));
  }
  near(ease("inOut", 0.5), 0.5, 1e-9);
  assert.ok(ease("back", 0.7) > 1 && ease("out", 0.3) > 0.8 && ease("in", 0.3) < 0.1);
  assert.equal(ease("hold", 0.99), 0);
});

test("keys hold before the first and after the last, follow \"end\" and \"tail\", and colours mix", () => {
  const s = { length: 4, tail: 4.6 };
  const ks = [["end-1", 10, "linear"], [1, 0], ["tail", 20, "linear"]];
  assert.equal(keyed(ks, 0, s), 0); near(keyed(ks, 3, s), 10); near(keyed(ks, 4, s), 10 + 10 / 1.6); assert.equal(keyed(ks, 9, s), 20);
  assert.equal(mixColour("#000", "#fff", 0), "#000");
  assert.deepEqual(rgba(mixColour("transparent", "#336699", 0.5)), [51, 102, 153, 0.5]);
  assert.deepEqual(rgba("hsl(0 100% 50%)").map(Math.round), [255, 0, 0, 1]);
});

test("scenes play one after another, and the one before runs on under a transition", () => {
  const m = piece(), L = layoutOf(m);
  assert.equal(L.total, 8); assert.equal(L.frames, 240); assert.equal(L.scenes[0].tail, 4.6); assert.equal(L.scenes[1].into, 0.6);
  const a = momentAt(m, 3.99, L), b = momentAt(m, 4.3, L), c = momentAt(m, 4.6, L);
  assert.equal(a.at.scene.id, "hook"); assert.equal(a.before, null);
  assert.equal(b.at.scene.id, "proof"); assert.equal(b.before.scene.id, "hook"); near(b.before.lt, 4.3); near(b.at.lt, 0.3); near(b.p, 0.5, 1e-9);
  assert.equal(c.before, null);
  m.scenes[1].transition.length = 9;
  assert.equal(layoutOf(m).scenes[1].into, 4, "no longer than either scene");
  m.scenes[0].transition = { type: "fade" };
  assert.equal(layoutOf(m).scenes[0].into, 0, "the first scene has nothing before it");
});

test("an arrival and a leaving sit on top of the keys, piece by piece, and share a short life", () => {
  const c = { scene: { length: 4, tail: 4 }, W: 1920, H: 1080 }, el = { id: "a", type: "text", text: "one two three", in: { type: "slide", by: "word", each: 0.1, length: 0.5 }, out: { type: "fade", length: 0.5 } };
  assert.equal(pieceOf(el, 0, c, 0, 3).o, 0);
  assert.ok(pieceOf(el, 0.2, c, 0, 3).y < pieceOf(el, 0.2, c, 2, 3).y, "the first word is ahead of the last");
  assert.deepEqual([pieceOf(el, 2, c, 2, 3).y, pieceOf(el, 2, c, 2, 3).o], [0, 1]);
  assert.ok(pieceOf(el, 3.9, c, 0, 3).o < 0.5);
  const w = windows({ in: { type: "fade", length: 3 }, out: { type: "fade", length: 3 } }, { from: 0, leave: 2, wait: 0 }, 1);
  near(w.in.end, 1); near(w.out.start, 1);
  const s = stateOf({ type: "shape", shape: "rect", from: 1, to: 2 }, 0.5, c);
  assert.equal(s, null);
  assert.ok(stateOf({ type: "shape", shape: "rect", from: 1, to: 2 }, 1, c));
  assert.deepEqual([stateOf({ type: "text", text: "x" }, 1, c).x, stateOf({ type: "group" }, 1, c).x], [960, 0]);
  assert.equal(spanOf({ to: "end" }, { scene: { length: 4, tail: 5 } }).to, 4);
});

test("a counter shows its number as written", () => {
  const e = { text: "{value}", format: { decimals: 1, prefix: "$", suffix: "M" } };
  assert.equal(shownText(e, 1234.56), "$1,234.6M"); assert.equal(shownText(e, -0.04), "$0.0M"); assert.equal(shownText({ text: "{value}%" }, -3), "−3%");
});

test("sounds: in their scene, held down under a voice, faded at the end", () => {
  const m = piece(), all = soundsOf(m), music = all.find((s) => s.id === "music"), voice = all.find((s) => s.id === "voice");
  near(loudness(music, 1, all), 0.125); near(loudness(music, 6, all), 0.5); near(loudness(music, 7.5, all), 0.25); assert.equal(loudness(voice, 3.1, all), 0);
  m.sounds[0].scene = "proof";
  assert.equal(soundsOf(m)[0].at, 4);
  m.scenes[1].elements.push({ id: "clip", type: "video", src: "assets/a.mp4", from: 1, start: 5 });
  const v = soundsOf(m).find((s) => s.id === "clip");
  assert.deepEqual([v.at, v.start, v.length, v.video], [5, 5, 3, true]);
});

test("every op does its thing, all or none", () => {
  const m = piece(), before = plain(m);
  const r = applyOps(m, [
    { op: "doc.set", set: { fps: 25, theme: { accent: "#00ff88", muted: null } } },
    { op: "scene.add", scene: { id: "end", length: 2 }, at: 1 },
    { op: "scene.set", scene: "end", set: { name: "End", background: "#fff" } },
    { op: "scene.move", scene: "end", to: 2 },
    { op: "el.add", scene: "end", el: { id: "bye", type: "text", text: "Bye" } },
    { op: "el.set", el: "bye", set: { text: "Goodbye", size: 90 } },
    { op: "el.shift", el: "bye", by: 0.5, x: 10 },
    { op: "el.move", el: "rule", to: 0 },
    { op: "key.set", el: "bye", prop: "opacity", t: 1, value: 0.5 },
    { op: "key.set", el: "bye", prop: "opacity", t: 0.5, value: 0 },
    { op: "key.move", el: "bye", prop: "opacity", t: 1, to: 1.5 },
    { op: "key.remove", el: "count", prop: "value", t: 0.6 },
    { op: "key.set", scene: "hook", prop: "x", t: 0, value: 900 },
    { op: "caption.add", caption: { id: "c2", scene: "end", from: 0, to: 1, text: "Bye" } },
    { op: "caption.set", caption: "c1", set: { to: 3 } },
    { op: "sound.set", sound: "music", set: { volume: 0.2, duck: null } },
    { op: "sound.remove", sound: "voice" },
  ]).motion;
  assert.deepEqual(plain(m), before, "the one given isn't touched");
  assert.deepEqual([r.fps, r.theme.accent, r.theme.muted, r.scenes.map((s) => s.id).join()], [25, "#00ff88", undefined, "hook,proof,end"]);
  const bye = r.scenes[2].elements[0];
  assert.deepEqual([bye.text, bye.from, bye.x, bye.keys.opacity], ["Goodbye", 0.5, 970, [[0.5, 0], [1.5, 0.5]]]);
  assert.equal(r.scenes[0].elements[0].id, "rule");
  assert.deepEqual(r.scenes[0].camera.keys.x, [[0, 900]]);
  assert.deepEqual([r.captions.length, r.captions.find((c) => c.id === "c1").to, r.sounds.length, r.sounds[0].duck], [2, 3, 1, undefined]);
  assert.throws(() => applyOps(m, [{ op: "el.set", el: "rule", set: { x: 3 } }, { op: "el.set", el: "nope", set: {} }]), /Op 2 \(el\.set\): there is no element "nope"/);
  assert.throws(() => applyOps(m, [{ op: "el.set", el: "count", set: { value: 3 } }]), /has keys, and they win/);
  assert.throws(() => applyOps(m, [{ op: "constructor" }]), /op is one of/);
  assert.equal(OPS.length, 22);
});

test("removing a group takes what is in it; removing a scene, its captions", () => {
  const r = applyOps(piece(), [{ op: "el.remove", el: "row" }]);
  assert.deepEqual(r.results[0].removed.sort(), ["dot1", "dot2", "row"]);
  assert.equal(applyOps(piece(), [{ op: "scene.remove", scene: "hook" }]).motion.captions.length, 0);
  assert.throws(() => applyOps(applyOps(piece(), [{ op: "scene.remove", scene: "hook" }]).motion, [{ op: "scene.remove", scene: "proof" }]), /only scene/);
});

test("cutting a scene from the front keeps what is on screen where it is", () => {
  const m = piece(), L = layoutOf(m), c = (x) => ({ scene: layoutOf(x).scenes[1], W: 1920, H: 1080 });
  const r = applyOps(m, [{ op: "scene.trim", scene: "proof", edge: "start", by: 1 }]).motion;
  assert.equal(r.scenes[1].length, 3);
  const count = (x, t) => stateOf(x.scenes[1].elements[0], t, c(x)).value;
  near(count(r, 0), count(m, 1), 0.01); near(count(r, 1.6), 48000);
  const s = applyOps(m, [{ op: "scene.stretch", scene: "proof", length: 8 }]).motion;
  near(count(s, 3), count(m, 1.5), 1); assert.equal(s.scenes[1].elements[3].from, 1.6);
  assert.equal(applyOps(m, [{ op: "scene.trim", scene: "hook", edge: "end", by: 1 }]).motion.scenes[0].elements.length, 2);
  assert.ok(L);
});

test("two changes to different things both stand; to the same thing, one is asked about", () => {
  const base = piece();
  const mine = applyOps(base, [{ op: "el.set", el: "headline", set: { text: "Mine" } }, { op: "key.set", el: "bar", prop: "w", t: 2.6, value: 700 }, { op: "scene.move", scene: "proof", to: 0 }]).motion;
  const theirs = applyOps(base, [{ op: "el.set", el: "headline", set: { size: 100 } }, { op: "key.set", el: "bar", prop: "w", t: 1.5, value: 300 }, { op: "el.add", scene: "hook", el: { id: "new", type: "text", text: "New" } }]).motion;
  const asked = [], out = mergeMotion(mine, base, theirs, (p) => { asked.push(p); return "to"; });
  assert.deepEqual(asked, []);
  const h = out.scenes.find((s) => s.id === "hook"), bar = out.scenes[0].elements.find((e) => e.id === "bar");
  assert.equal(out.scenes[0].id, "proof"); assert.deepEqual([h.elements[0].text, h.elements[0].size, h.elements.at(-1).id], ["Mine", 100, "new"]);
  assert.deepEqual(bar.keys.w, [[0.6, 0], [1.5, 300], [2.6, 700, "out"]]);
  const same1 = applyOps(base, [{ op: "el.set", el: "headline", set: { text: "Theirs" } }]).motion;
  mergeMotion(mine, base, same1, (p, v) => { asked.push([p, v.cur, v.to]); return "cur"; });
  assert.deepEqual(asked, [["el/headline/text", "Mine", "Theirs"]]);
  checkMotion(plain(out));
});

test("a step taken back leaves what others did since", () => {
  const a = piece(), b = applyOps(a, [{ op: "el.remove", el: "row" }, { op: "el.set", el: "headline", set: { text: "B", y: 400 } }]).motion;
  const cur = applyOps(b, [{ op: "el.set", el: "headline", set: { text: "Later" } }, { op: "scene.set", scene: "hook", set: { length: 5 } }]).motion;
  const u = undoMotion(cur, a, b);
  assert.deepEqual([u.scenes[0].elements[0].text, u.scenes[0].elements[0].y, u.scenes[0].length, u.scenes[1].elements.map((e) => e.id).join()], ["Later", 500, 5, "count,bar,row,dot1,dot2"]);
  assert.ok(same(plain(undoMotion(b, a, b)), plain(a)), "right after it, all of it goes back");
  assert.deepEqual(changesIn(a, b).map((c) => `${c.kind} ${c.id} ${c.what}`).sort(), ["el dot1 removed", "el dot2 removed", "el headline changed", "el row removed"]);
});

test("a scene and its things taken back: what somebody changed or put in since stays, in its place", () => {
  const was = applyOps(emptyMotion(), [{ op: "caption.add", caption: { id: "c0", from: 0, to: 1, text: "Hi" } }]).motion;
  const mine = applyOps(was, [{ op: "scene.add", scene: { id: "new", length: 2, elements: [{ id: "a", type: "text", text: "Mine" }, { id: "b", type: "text", text: "Also mine" }] } }]).motion;
  const theirs = applyOps(mine, [{ op: "el.set", el: "a", set: { text: "Theirs" } }, { op: "el.add", scene: "new", el: { id: "p", type: "text", text: "New" } }]).motion;
  const back = undoMotion(theirs, was, mine), s = back.scenes.find((x) => x.id === "new");
  assert.deepEqual(s.elements.map((e) => [e.id, e.text]), [["a", "Theirs"], ["p", "New"]]);
  assert.deepEqual(undoMotion(mine, was, mine), was, "nothing since: it goes whole");
  const said = applyOps(mine, [{ op: "caption.add", caption: { id: "c1", from: 0, to: 1, text: "Theirs", scene: "new" } }]).motion;
  assert.deepEqual(undoMotion(said, was, mine).captions.map((c) => c.id), ["c0", "c1"]);
});

test("many random steps: merged with nothing in between they are the step itself, and undo is exact", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), pick = (l) => l[Math.floor(rnd() * l.length)];
  let m = piece(), done = 0;
  for (let i = 0; i < 300; i++) {
    const els = m.scenes.flatMap((s) => s.elements), s = pick(m.scenes), e = pick(els.length ? els : [{ id: "x" }]);
    const op = pick([
      { op: "el.add", scene: s.id, el: { id: `n${i}`, type: pick(["text", "shape", "group"]), ...(rnd() < 2 ? {} : {}) } }, { op: "el.set", el: e.id, set: { y: Math.round(rnd() * 900), opacity: 0.5 } }, { op: "el.remove", el: e.id }, { op: "el.move", el: e.id, to: Math.floor(rnd() * 4), scene: pick(m.scenes).id },
      { op: "key.set", el: e.id, prop: pick(["x", "opacity"]), t: pick([0, 0.5, 1, "end", 2.25]), value: 1 }, { op: "scene.move", scene: s.id, to: Math.floor(rnd() * 3) }, { op: "scene.add", scene: { id: `s${i}`, length: 1 } }, { op: "scene.trim", scene: s.id, edge: pick(["start", "end"]), by: 0.25 }, { op: "el.shift", el: e.id, by: 0.25 },
      { op: "scene.remove", scene: s.id }, { op: "caption.add", caption: { id: `c${i}`, from: 1, to: 2, text: "x" } },
    ]);
    if (op.el?.type === "text") op.el.text = "t";
    let n;
    try { n = applyOps(m, [op]).motion; } catch { continue; }
    done++;
    checkMotion(plain(n));
    assert.ok(same(plain(mergeMotion(m, m, n)), plain(mergeMotion(n, n, n))), JSON.stringify(op));
    assert.ok(same(JSON.parse(writeMotion(undoMotion(n, m, n))), JSON.parse(writeMotion(m))), `undo of ${JSON.stringify(op)}`);
    m = n;
  }
  assert.ok(done > 150, `${done} steps`);
});

test("warnings say what a person would see", () => {
  const says = (change) => { const m = PIECE(); change(m); return warnings(checkMotion(m), { has: () => true }).map((w) => `${w.el || w.scene || w.caption || w.sound}: ${w.say}`).join("\n"); };
  assert.equal(says(() => {}), "");
  assert.match(says((m) => { delete m.scenes[0].camera; delete m.scenes[0].elements[0].w; }), /headline: its text runs about \d+ px past the (left|right) edge at .*give it a w/);
  assert.match(says((m) => { m.scenes[0].elements[1].from = 7; }), /rule: never seen/);
  assert.match(says((m) => { m.scenes[0].elements[1].fill = "var(--brand)"; }), /rule: there is no var\(--brand\)/);
  assert.match(says((m) => { m.scenes[0].elements[0].from = 3.2; }), /headline: 6 words are still for/);
  assert.match(says((m) => { m.scenes[0].elements.push({ id: "sub", type: "text", text: "Over it all", y: 500, size: 90 }); }), /sub: it is on top of the text headline/);
  assert.match(says((m) => { m.scenes[1].elements[1].keys.w[1][0] = 9; }), /bar: its w key at 9 is past the end/);
  assert.match(says((m) => { m.captions[0] = { id: "c1", from: 20, to: 21, text: "late" }; }), /c1: it starts at 20 s, after the end/);
  // a scene where nothing moves for seconds on end: a slide, which single frames don't show
  const still = says((m) => { delete m.scenes[0].camera; m.scenes[0].length = 10; });
  assert.match(still, /^hook: nothing moves from [\d.]+ s to 10 s \([\d.]+ s\), so it looks like a slide: give it one slow thing, such as a camera that goes in, or make the scene shorter$/m);
  assert.doesNotMatch(says((m) => { m.scenes[0].length = 10; }), /nothing moves/, "a camera that goes in all the while keeps it alive");
});

test("captions from an SRT or VTT file and back", () => {
  const srt = "1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i>\r\nthere\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nBye\r\n";
  const got = readCaptions(srt);
  assert.deepEqual(got, [{ from: 1, to: 2.5, text: "Hello\nthere" }, { from: 3, to: 4, text: "Bye" }]);
  assert.deepEqual(readCaptions("WEBVTT\n\nx\n00:01.000 --> 00:02.500 align:start\nHello\nthere\n\n00:03.000 --> 00:04.000\nBye"), got);
  const m = piece();
  m.captions = [{ id: "a", scene: "proof", from: 1, to: 2, text: "In it" }];
  assert.match(captionsText(m), /00:00:05,000 --> 00:00:06,000\nIn it/);
  assert.match(captionsText(m, "vtt"), /^WEBVTT\n\n00:00:05\.000 --> /);
});

test("outlines: lengths, and a line drawn part of the way", () => {
  near(lengthOf(outline("rect", 100, 50)), 300); near(lengthOf(flatten("M0 0h10v10H0z")), 40); near(lengthOf(flatten("M0 0a50 50 0 0 1 100 0")), Math.PI * 50, 0.2);
  near(lengthOf(cut(outline("ellipse", 100, 100), 0.25, 0.75)), lengthOf(outline("ellipse", 100, 100)) / 2);
  assert.deepEqual(flatten("M0 0a1 1 0 011 1").length, 1);
  assert.deepEqual(flatten("nonsense"), []);
});

test("a frame: the same one from its time alone, whatever was drawn before", () => {
  const m = piece(), vars = m.theme, frame = (t, log = []) => { const ctx = fakeCtx(1920, 1080, log), boxes = drawFrame(ctx, m, t, { res: fakeRes(vars, log) }); assert.equal(ctx.depth, 0); return { log, boxes }; };
  const want = frame(4.25);
  for (const t of [7.9, 0, 3]) frame(t);
  assert.deepEqual(frame(4.25), want);
  const rest = frame(2), words = rest.log.filter((l) => l[0] === "fillText").map((l) => l[1]);
  assert.deepEqual(words, ["Ship", "the", "idea", ",", "not", "the", "meeting", "Relay", "Ship", "the", "idea,", "not", "the", "meeting."]);
  assert.equal(rest.log.find((l) => l[1] === "idea").at(-1).fill, "#ff6b35");
  assert.deepEqual(rest.boxes.map((b) => b.id), ["headline", "rule", "bug"]);
  const mid = frame(4.3);
  assert.deepEqual([...new Set(mid.boxes.map((b) => b.place))], ["proof", "over"], "the scene going out isn't there to take hold of");
  const on = frame(5.2).boxes, d1 = on.find((b) => b.id === "dot1"), d2 = on.find((b) => b.id === "dot2");
  assert.ok(d1.m[4] < d2.m[4] && d1.parent === "row");
  assert.deepEqual(frame(6.8).log.filter((l) => l[0] === "fillText").slice(0, 7).map((l) => l[1]).join(""), "48,000+");
});

test("text: wrapped, shrunk to fit, its digits in equal places", () => {
  const ctx = fakeCtx(), w = (el) => measurer(ctx, { font: () => "x" }, el);
  const a = { type: "text", text: "aaaa bbbb cccc", w: 500, size: 100 };
  assert.equal(layoutText(a, { size: 100, w: 500 }, w(a)).lines.length, 2);
  const b = { ...a, fit: "shrink", maxLines: 1 }, L = layoutText(b, { size: 100, w: 500 }, w(b));
  assert.equal(L.lines.length, 1); assert.ok(L.size < 72 && L.size > 68, String(L.size));
  assert.equal(layoutText({ ...a, text: "one\n\ntwo" }, { size: 10 }, w(a)).lines.length, 3);
  assert.equal(layoutText({ ...a, text: "" }, { size: 10 }, w(a)).lines.length, 1);
});

test("a counter's digits are drawn as big as the words beside them", () => {
  const log = [], ctx = fakeCtx(1920, 1080, log), m = checkMotion({ scenes: [{ id: "a", length: 2, elements: [{ id: "n", type: "text", text: "{value} min", size: 320, value: 126 }] }] });
  drawFrame(ctx, m, 1, { k: 1, res: fakeRes({}, log) });
  const fonts = log.filter((l) => l[0] === "fillText").map((l) => l.at(-1).font);
  assert.ok(fonts.length > 1);
  for (const f of fonts) assert.match(f, /\b320px/);
});

test("a thing that starts on a frame is in that frame, whatever lengths came before", () => {
  const scenes = [1.667, 2.333, 0.7, 1.01, 3.3].map((length, i) => ({ id: `s${i}`, length, elements: [] })), m = checkMotion({ fps: 30, scenes }), L = layoutOf(m);
  for (const s of L.scenes) {
    assert.ok(Math.abs(s.start * 30 - Math.round(s.start * 30)) < 1e-6);
    assert.equal(momentAt(m, Math.round(s.start * 30) / 30, L).at.scene.id, s.scene.id);
  }
  const p = { start: 0, length: 4, tail: 4, into: 0 }, c = { scene: p, W: 100, H: 100 };
  for (let n = 1; n < 110; n++) { const from = Math.round((n / 30) * 1000) / 1000; assert.ok(stateOf({ id: "a", type: "text", text: "x", from }, n / 30, c), `frame ${n}`); assert.equal(keyed([[0, 1], [from, 2, "hold"]], n / 30, p), 2); }
});
test("a jump is one key, not two at one time; a video's volume follows its keys; a sound starts at once", () => {
  const el = { id: "a", type: "text", text: "x" }, of = (x) => ({ scenes: [{ id: "s", length: 4, elements: [{ ...el, ...x }] }] });
  assert.throws(() => checkMotion(of({ keys: { x: [[1, 0], [1, 500]] } })), /two keys at 1/);
  assert.throws(() => checkMotion(of({ type: "svg", text: undefined, svg: "<svg><foreignObject/></svg>" })), /foreignObject/);
  const m = checkMotion(of({ type: "video", text: undefined, src: "assets/a.mp4", keys: { volume: [[0, 1], [4, 0, "linear"]] } })), all = soundsOf(m);
  assert.ok(Math.abs(loudness(all[0], 2, all) - 0.5) < 0.01);
  assert.equal(loudness({ at: 1, length: 2, volume: 1, fadeIn: 0, fadeOut: 0 }, 1), 1);
});
test("words that come in blurred one by one are blurred too where the canvas has no filter", () => {
  const log = [], ctx = fakeCtx(1920, 1080, log), m = checkMotion({ scenes: [{ id: "a", length: 2, elements: [{ id: "n", type: "text", text: "two words", in: { type: "blur", by: "word" } }] }] });
  delete ctx.filter;
  const res = fakeRes({}, log), layer = res.layer;
  res.layer = () => { const c = layer(); delete c.filter; return c; };
  drawFrame(ctx, m, 0.2, { k: 1, res });
  assert.ok(log.some((l) => l[0] === "drawImage"));
});

test("a shape's row on the timeline is called by the id an agent gave it, the page's own ids by their kind", () => {
  const names = [
    { id: "wheel", type: "shape", shape: "ellipse" }, { id: "hub", type: "shape", shape: "ellipse" }, { id: "speed-bar", type: "shape" }, { id: "speedBar", type: "shape" },
    { id: "circle-2", type: "shape", shape: "ellipse" }, { id: "box", type: "shape" }, { id: "p1", type: "group" }, { id: "logo", type: "image" },
    { id: "wheel", type: "shape", name: "Front wheel" }, { id: "headline", type: "text", text: "Out today" },
  ].map(nameOf);
  assert.deepEqual(names, ["Wheel", "Hub", "Speed bar", "Speed bar", "Ellipse", "Rectangle", "Group", "Logo", "Front wheel", "Out today"]);
});

test("words that run into a shape or a picture are a warning; words on a panel or inside a ring are not", () => {
  const scene = (elements) => ({ size: [1920, 1080], fps: 30, theme: { ground: "#10231c", ink: "#f4f1e8", accent: "#ff8a3d" }, scenes: [{ id: "a", length: 3, camera: { keys: { zoom: [[0, 1], ["tail", 1.04, "linear"]] } }, elements }] });
  const ring = { id: "wheel", type: "shape", shape: "ellipse", x: 1420, y: 540, w: 520, h: 520, fill: "none", stroke: "var(--accent)", strokeWidth: 28 };
  const says = (elements) => warnings(checkMotion(scene(elements)), { has: () => true }).map((w) => `${w.el || w.scene}: ${w.say}`).join("\n");
  const words = (text, more = {}) => ({ id: "line", type: "text", text, x: 140, y: 540, anchor: "left", size: 120, weight: 800, ...more });
  assert.match(says([ring, words("Third time this month.")]), /^line: its words run into the shape wheel, from 0 s$/m);
  assert.equal(says([ring, words("Again.")]), "");
  assert.equal(says([ring, words("Third time this month.", { w: 900 })]), "", "wrapped short of the wheel");
  assert.equal(says([{ id: "panel", type: "shape", x: 960, y: 540, w: 1600, h: 400, radius: 24, fill: "var(--accent)" }, words("Third time this month.", { x: 260 })]), "", "on its own panel");
  assert.equal(says([ring, { id: "hub", type: "text", text: "€25", x: 1420, y: 540, size: 90 }]), "", "inside the ring");
  assert.match(says([{ id: "logo", type: "image", src: "assets/logo.png", x: 900, y: 540, w: 300, h: 300 }, words("Third time this month.")]), /line: its words run into the picture logo/);
});
