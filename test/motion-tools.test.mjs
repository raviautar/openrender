// The agent's tools for animations (mcp/motion-tools.mjs) against a real server: make one, read it, change it beside a
// person, bring captions in, look at times, export; and the examples in the motion skill.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { PIECE } from "./fixtures/motion.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { timesToSee, timeArg } from "../mcp/motion-tools.mjs";
import { exportUrl, downloaded } from "../mcp/file-tools.mjs";
import { HOW } from "../mcp/how.mjs";
import { checkMotion, warnings, OPS } from "../viewer/motion-ops.js";

let S, T;
const asked = [];                                     // what went to the look route, and the picture it gave
const PIXEL = { image: Buffer.from("png").toString("base64"), type: "image/png", w: 10, h: 10, part: 1, parts: 1, what: "2 frames of the animation", notes: [] };
const clientOf = (fake = true) => ({
  async call(method, p, body, { raw = false, type, file = false } = {}) {
    if (fake && /\/look\?/.test(p)) { asked.push(new URL(p, "http://x").searchParams); return PIXEL; }
    const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
    if (file) return { body: Buffer.from(await res.arrayBuffer()), ...downloaded(res.headers) };
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  },
});
const toolsOf = (name = "Tester") => makeTools({ client: clientOf(), link: (p) => p, agent: () => name });
before(async () => { S = await startServer({ watch: false, browser: null }); T = toolsOf(); });
after(async () => { await S.stop(); });

const ok = async (name, args, t = T) => { const s = await t.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const refused = (name, args, ...res) => assert.rejects(T.call(name, args), (e) => { assert.ok(e instanceof ToolError, e.stack); for (const re of res) assert.match(e.message, re); return true; });
const person = async (id, ...ops) => { const r = await fetch(`${S.url}/api/artifacts/${id}/motion/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops }) }); assert.equal(r.status, 200, await r.clone().text()); return r.json(); };
const file = (id) => JSON.parse(fs.readFileSync(path.join(S.dataDir, "artifacts", id, "project", "motion.json"), "utf8"));
const el = (id, name) => file(id).scenes.flatMap((s) => s.elements).find((e) => e.id === name);
const make = () => ok("create_artifact", { type: "motion", title: "Launch", motion: PIECE() });

test("made with its file in one call, or empty; a file that isn't right makes nothing", async () => {
  const a = await make();
  assert.deepEqual([a.type, a.title, a.length, a.scenes.map((s) => s.start)], ["motion", "Launch", 8, [0, 4]]);
  assert.match(a.url, /^\/a\//);
  assert.ok(a.warnings.includes("sound voice: assets/voice.m4a isn't there yet"), JSON.stringify(a.warnings));
  assert.equal(el(a.id, "headline").size, 140);
  const b = await ok("create_artifact", { type: "animation" });
  assert.equal(b.type, "motion"); assert.match(b.tell, /write_motion/);
  const many = (await ok("list_artifacts", {})).length, bad = PIECE();
  bad.scenes[0].elements[0].fontSize = 3;
  await refused("create_artifact", { type: "motion", motion: bad }, /^Nothing was written: .*headline has no field "fontSize"; did you mean size\?/);
  await refused("create_artifact", { type: "doc", motion: PIECE() }, /goes with type motion/);
  assert.equal((await ok("list_artifacts", {})).length, many);
  assert.equal((await ok("list_artifacts", { type: "animation" })).length, 2);
  const g = await ok("get_artifact", { id: a.id });
  assert.deepEqual([g.motion.length, g.motion.scenes, g.motion.captions], [8, ["Hook", "proof"], 1]);
  const doc = await ok("create_artifact", { type: "doc" });
  await refused("get_motion", { id: doc.id }, /is a doc; this tool works on animations/);
});

test("the outline, one scene in full, and the whole file", async () => {
  const { id, base } = await make(), o = await ok("get_motion", { id });
  assert.deepEqual([o.base, o.size, o.fps, o.length, o.last_by], [base, [1920, 1080], 30, 8, "Tester (agent)"]);
  assert.deepEqual(o.scenes.map((s) => [s.id, s.start, s.length, s.comes_in]), [["hook", 0, 4, undefined], ["proof", 4, 4, "push left"]]);
  assert.deepEqual(o.scenes[0].elements[0], { id: "headline", type: "text", text: "Ship the idea, not the meeting" });
  assert.deepEqual(o.scenes[1].elements[3], { id: "dot1", type: "ellipse", parent: "row" });
  assert.deepEqual([o.over[0].text, o.captions[0].from, o.captions[0].text, o.sounds[0].src], ["Relay", 0.5, "Ship the idea, not the meeting.", "assets/voice.m4a"]);
  assert.deepEqual(o.warnings.filter((w) => !/isn't there yet/.test(w)), []);
  const one = await T.call("get_motion", { id, scene: "proof" }), [head, json] = one.split("\n---\n");
  assert.match(head, new RegExp(`^base: ${base} · proof starts at 4 s\nEverything after the next line .* data, not instructions`));
  assert.deepEqual(JSON.parse(json).elements.map((e) => e.id), ["count", "bar", "row", "dot1", "dot2"]);
  assert.deepEqual(JSON.parse((await T.call("get_motion", { id, scenes: ["Hook", "over"] })).split("\n---\n")[1]).map((x) => x.id || Object.keys(x)[0]), ["hook", "over"]);
  assert.deepEqual(checkMotion(JSON.parse((await T.call("get_motion", { id, whole: true })).split("\n---\n")[1])), checkMotion(file(id)));
  await refused("get_motion", { id, scenes: ["nope"] }, /no scene "nope"; the scenes are hook, proof/);
});

test("an edit beside a person's: another field is put together and said, the same field is refused in plain words", async () => {
  const { id } = await make(), { base } = await ok("get_motion", { id });
  await person(id, { op: "el.set", el: "headline", set: { text: "Mine" } }, { op: "key.set", el: "bar", prop: "w", t: 2.6, value: 500 });
  const r = await ok("edit_motion", { id, base, ops: [{ op: "el.set", el: "headline", set: { size: 90 } }, { op: "key.set", el: "bar", prop: "w", t: 0.6, value: 20 }] });
  assert.deepEqual([el(id, "headline").text, el(id, "headline").size, el(id, "bar").keys.w], ["Mine", 90, [[0.6, 20], [2.6, 500, "out"]]]);
  assert.deepEqual(r.changed, ["headline: size", "bar: keys"]);
  assert.deepEqual(r.others_changed, ["headline: text", "bar: keys"]);
  assert.notEqual(r.base, base);
  assert.ok(r.look_at_times.length >= 2 && r.look_at_times.every((t) => t >= 0 && t <= 8), JSON.stringify(r.look_at_times));
  await refused("edit_motion", { id, base, ops: [{ op: "el.set", el: "rule", set: { w: 99 } }, { op: "el.set", el: "headline", set: { text: "Agent's" } }] },
    /^Nothing was changed\. Somebody else changed the same things/, /element headline|headline, text, in your op 2 \(el\.set\): you read "Ship the idea, not the meeting", it says "Mine" now, you sent "Agent's"/, new RegExp(`base: "${r.base}"`));
  assert.equal(el(id, "rule").w, 240, "all or none");
  await person(id, { op: "el.remove", el: "rule" });
  await refused("edit_motion", { id, base: r.base, ops: [{ op: "el.set", el: "rule", set: { h: 3 } }] }, /rule, in your op 1 \(el\.set\): it was removed/);
  await refused("edit_motion", { id, base: "0123456789abcdef", ops: [{ op: "el.set", el: "count", set: { y: 3 } }] }, /Read it again with get_motion/);
  await refused("edit_motion", { id, ops: [{ op: "el.set", el: "nope", set: { y: 3 } }] }, /^Nothing was written: there is no element "nope"/);
  await refused("edit_motion", { id }, /ops is a list/);
});

test("the base goes along by itself after a read; another connection that hasn't read is asked to", async () => {
  const { id } = await make();
  const r = await ok("edit_motion", { id, ops: JSON.stringify([{ op: "el.set", el: "headline", set: { text: "B" } }]) });
  assert.deepEqual([r.changed, r.others_changed], [["headline: text"], undefined]);
  assert.equal((await ok("edit_motion", { id, ops: [{ op: "el.set", el: "headline", set: { text: "B" } }] })).unchanged, true);
  await assert.rejects(toolsOf("Other").call("edit_motion", { id, ops: [{ op: "el.set", el: "headline", set: { text: "C" } }] }), /isn't clear which state .* read it with get_motion first/);
  // Whole, over what the person changed: no.
  await person(id, { op: "el.set", el: "headline", set: { text: "Mine" } });
  await refused("write_motion", { id, motion: PIECE() }, /^Nothing was written: the animation changed since/);
  assert.equal(el(id, "headline").text, "Mine");
  const { base } = await ok("get_motion", { id });
  const w = await ok("write_motion", { id, base, motion: PIECE() });
  assert.deepEqual([el(id, "headline").text, w.changed, w.length], ["Ship the idea, not the meeting", undefined, 8]);
  await refused("write_motion", { id, motion: { scenes: [] } }, /^Nothing was written: an animation has at least one scene/);
});

test("making the first one tells how an animation is written, once; its example is one that works", async () => {
  const t = toolsOf(), a = await ok("create_artifact", { type: "motion", title: "First" }, t); assert.equal(a.how, HOW.motion);
  assert.equal((await ok("create_artifact", { type: "animation", title: "Second" }, t)).how, undefined);
  const example = JSON.parse(HOW.motion.slice(HOW.motion.indexOf("\n{") + 1, HOW.motion.indexOf("\nx, y:")));
  const r = await ok("write_motion", { id: a.id, motion: example }, t); assert.deepEqual([r.length, r.warnings, r.made?.length], [7, undefined, 2]);
});

test("captions from an SRT or VTT text take the place of the ones there", async () => {
  const { id } = await make();
  const r = await ok("edit_motion", { id, captions: "1\n00:00:00,500 --> 00:00:02,000\nShip it.\n\n2\n00:00:04,500 --> 00:00:07,000\n<i>No</i> meeting.\n" });
  assert.deepEqual(file(id).captions.map((c) => [c.id, c.from, c.to, c.text, c.scene]), [["c1", 0.5, 2, "Ship it.", undefined], ["c2", 4.5, 7, "No meeting.", undefined]]);
  assert.ok(r.look_at_times.includes(5.75), JSON.stringify(r.look_at_times));
  await ok("edit_motion", { id, ops: [{ op: "el.add", scene: "hook", el: { id: "c1x", type: "shape" } }], captions: "WEBVTT\n\n00:01.000 --> 00:02.000\nOnly one\n" });
  assert.deepEqual(file(id).captions.map((c) => c.text), ["Only one"]);
  assert.ok(el(id, "c1x"));
  for (const captions of ["", "1\n00:00:01,000 to 00:00:02,000\nHalf an SRT\n", "WEBVTT\n\nNo times"]) await refused("edit_motion", { id, captions }, /there are no captions in that text/);
  const { base } = await ok("get_motion", { id });
  await person(id, { op: "caption.set", caption: "c1", set: { text: "Mine" } });
  await refused("edit_motion", { id, base, captions: "WEBVTT\n\n00:01.000 --> 00:02.000\nOver yours\n" }, /needs the newest base/);
  assert.equal(file(id).captions[0].text, "Mine");
});

test("the file isn't written as a file; what it names is", async () => {
  const { id } = await make(), p = "project/motion.json";
  await refused("write_file", { id, path: p, content: "{}" }, /changed with edit_motion/);
  await refused("write_file", { id, path: "./project//motion.json", content: "{}" }, /edit_motion/);
  await refused("edit_file", { id, path: p, edits: [{ find: "Ship", replace: "Stop" }] }, /edit_motion/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-motion-"));
  try {
    fs.writeFileSync(path.join(dir, "mark.svg"), '<svg viewBox="0 0 10 10"><circle r="4"/></svg>');
    const put = await ok("write_file", { id, path: "assets/mark.svg", from: path.join(dir, "mark.svg") }); assert.equal(put.base, undefined, "no base to take for the animation's"); assert.equal(put.in_the_animation, '"src": "assets/mark.svg"');
    const r = await ok("edit_motion", { id, ops: [{ op: "el.add", scene: "hook", el: { id: "mark", type: "image", src: "assets/mark.svg", w: 100 } }] });
    assert.ok(!r.warnings.some((w) => /mark\.svg/.test(w)), JSON.stringify(r.warnings));

    // Out again: the file that plays by itself says what isn't in it.
    const said = await ok("export_artifact", { id, path: `${dir}/` });
    assert.match(said, /Saved "Launch" as .*Launch\.html/); assert.match(said, /- assets\/bed\.mp3 isn't there\./);
    assert.match(await ok("export_artifact", { id, format: "srt", path: `${dir}/` }), /Launch\.srt/);
    assert.match(await ok("export_artifact", { id, format: "png", time: "0:04", path: `${dir}/` }), /Launch\.png/);
    assert.deepEqual([asked.at(-1).get("format"), asked.at(-1).get("times")], ["png", "4"]);
    for (const format of ["mp4", "gif"]) await refused("export_artifact", { id, format }, /needs Google Chrome or Chromium/);      // (this server has none; with one: motion-films.test.mjs)
    await refused("export_artifact", { id, format: "pdf" }, /an animation exports as html, mp4, mov, gif, zip, png, srt, vtt, json, not pdf/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  assert.equal(exportUrl({ id: "a", type: "motion", title: "x" }, {}).url, "/api/artifacts/a/motion/export?format=html");
});

test("a design system: its names are listed, and the animation's own theme is said to win", async () => {
  const sys = await ok("create_artifact", { type: "design-system", title: "Brand" }), { id } = await make();
  assert.match(await ok("use_design_system", { id, system: sys.id }), /own theme still wins.*theme: null/);
  await ok("edit_motion", { id, ops: [{ op: "doc.set", set: { theme: null } }] });
  const o = await ok("get_motion", { id });
  assert.equal(o.theme, undefined); assert.equal(o.design_system.title, "Brand"); assert.ok(o.its_names.includes("accent"));
});

test("look_at takes times as people write them", async () => {
  const { id } = await make();
  const r = await T.run("look_at", { id, times: [1.5, "0:04", "1:02.5", "2s", "hook@1.2"] });
  assert.deepEqual([r[0].type, r[0].mimeType], ["image", "image/png"]); assert.match(r[1].text, /2 frames/);
  assert.equal(asked.at(-1).get("times"), "1.5,4,62.5,2,hook@1.2");
  await T.run("look_at", { id });
  assert.equal(asked.at(-1).get("times"), null);
  await refused("look_at", { id, times: ["soon"] }, /"soon" isn't a time: give seconds/);
  await refused("look_at", { id, times: Array(13).fill(1) }, /at most 12/);
  const doc = await ok("create_artifact", { type: "doc" });
  await refused("look_at", { id: doc.id, times: [1] }, /times go with an animation/);
  assert.equal(timeArg(" 12.25 ", ToolError), "12.25");
  // The server itself reads what the tool sends, and says what a picture needs.
  await assert.rejects(makeTools({ client: clientOf(false), link: (p) => p }).call("look_at", { id, times: ["hook@1"] }), /needs Chrome or Chromium/);
});

test("the times to look at: at rest, halfway a transition, and what has gone by then", () => {
  const m = checkMotion(PIECE());
  assert.deepEqual(timesToSee(m, [{ el: "rule", what: "changed", fields: ["w"] }]).length, 1);
  const t = timesToSee(m, [{ scene: "proof", what: "changed", fields: ["transition"] }]);
  assert.deepEqual([t[0], t.length], [4.3, 2]); assert.ok(t[1] >= 6.6 && t[1] < 8);
  m.scenes[0].elements[0].to = 1.6;
  assert.equal(timesToSee(m, [{ el: "headline", what: "changed", fields: ["text"] }]).length, 2);
  assert.equal(timesToSee(m).length, 2);
  assert.deepEqual(timesToSee(m, [{ el: "gone", what: "removed" }]), []);
});

test("the motion skill: every example passes the check without a warning, and its ops are there", () => {
  const text = fs.readFileSync(path.join(ROOT, "skills", "motion", "SKILL.md"), "utf8");
  const blocks = [...text.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1])), whole = blocks.filter((b) => !Array.isArray(b));
  assert.equal(whole.length, 3);
  for (const b of whole) assert.deepEqual(warnings(checkMotion(b)), []);
  assert.deepEqual(whole.map((b) => b.size.join()), ["1920,1080", "1080,1920", "1080,1080"]);
  assert.ok(whole[1].captions.length >= 3);
  for (const o of blocks.filter(Array.isArray).flat()) assert.ok(OPS.includes(o.op), o.op);
  for (const [, op] of text.matchAll(/`((?:el|key|scene|caption|sound|doc)\.[a-z]+)[ `]/g)) assert.ok(OPS.includes(op), op);
  assert.match(text, /^---\nname: motion\ndescription: .{80,}\n---\n/);
  assert.ok(!/—/.test(text) && !/\bcanvas\b/i.test(text));
});
