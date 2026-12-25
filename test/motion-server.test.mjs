// Motion on the server: making one, edits with a base, versions, taking back an agent's change, comments, search, the
// frame and the files that go out, and the hosted site's no.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { PIECE } from "./fixtures/motion.mjs";
import { bundle, motionPageCsp } from "../lib/motion-doc.mjs";

const AG = { as: "agent", name: "Claude" };
async function open(opts = {}) {
  const s = await startServer({ browser: null, watch: false, ...opts });
  const j = async (method, p, body, headers = {}) => {
    const r = await fetch(s.url + p, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { status: r.status, data, text, headers: r.headers };
  };
  const put = (id, rel, bytes) => fetch(`${s.url}/api/artifacts/${id}/files/${rel}`, { method: "PUT", body: bytes });
  const make = async (motion = PIECE()) => { const a = (await j("POST", "/api/artifacts", { type: "motion", title: "Launch" })).data; const r = motion && (await j("PUT", `/api/artifacts/${a.id}/motion`, { motion })).data; return { id: a.id, at: `/api/artifacts/${a.id}`, hash: r?.hash, a }; };
  const file = (id) => JSON.parse(fs.readFileSync(path.join(s.dataDir, "artifacts", id, "project", "motion.json"), "utf8"));
  return { ...s, j, put, make, file };
}

test("made, read, edited, copied, trashed and found", async () => {
  const s = await open();
  try {
    const { id, at, a } = await s.make(null);
    assert.equal(a.type, "motion");
    const fresh = (await s.j("GET", `${at}/motion`)).data;
    assert.equal(fresh.motion.scenes.length, 1);
    const w = (await s.j("PUT", `${at}/motion`, { motion: PIECE() })).data;
    assert.deepEqual([w.length, w.scenes[1].start, w.scenes[1].end], [8, 4, 8]);
    assert.match(JSON.stringify(w.warnings), /voice\.m4a isn't there yet/);
    const r = (await s.j("POST", `${at}/motion/ops`, { ops: [{ op: "el.set", el: "headline", set: { text: "Zebra crossing" } }] })).data;
    assert.deepEqual(r.changed, [{ el: "headline", what: "changed", fields: ["text"] }]);
    assert.equal((await s.j("POST", `${at}/motion/ops`, { ops: [{ op: "el.set", el: "x", set: {} }] })).status, 400);
    const patch = await s.j("POST", `${at}/motion/ops`, { ops: [{ op: "patch", set: { "place/headline": "nowhere" } }], base: r.hash, as: "agent", name: "Claude" });
    assert.equal(patch.status, 400);
    assert.match(patch.data.error, /page's own undo/);
    const hit = (await s.j("GET", "/api/search?q=zebra")).data.results[0];
    assert.deepEqual([hit.id, hit.hits[0].where, hit.hits[0].url.endsWith("#scene-hook")], [id, "Hook", true]);
    assert.equal((await s.j("GET", "/api/search?q=zebra&type=motion")).data.results.length, 1);
    const c = (await s.j("POST", `${at}/duplicate`)).data;
    assert.equal(s.file(c.id).scenes[0].elements[0].text, "Zebra crossing");
    const t = (await s.j("DELETE", `/api/artifacts/${c.id}`)).data;
    assert.equal((await s.j("POST", `/api/trash/${t.trashId}/restore`)).data.type, "motion");
    const card = (await s.j("GET", "/api/artifacts")).data.find((x) => x.id === id);
    assert.deepEqual([card.preview.motion.scenes, card.preview.motion.seconds, card.preview.motion.words[0]], [2, 8, "Zebra crossing"]);
    assert.equal((await s.j("PATCH", at, { pinned: true, archived: true })).status, 200);
  } finally { await s.stop(); }
});

test("an agent says what it read; it is refused only where somebody changed the same thing", async () => {
  const s = await open();
  try {
    const { at, hash, id } = await s.make(), ops = (o, more = {}) => s.j("POST", `${at}/motion/ops`, { ops: [].concat(o), ...AG, ...more });
    const none = await ops({ op: "el.set", el: "rule", set: { w: 1 } });
    assert.equal(none.status, 409); assert.equal(none.data.hash, hash);
    // The person changes a headline and a key meanwhile.
    await s.j("POST", `${at}/motion/ops`, { ops: [{ op: "el.set", el: "headline", set: { text: "Mine" } }, { op: "key.set", el: "bar", prop: "w", t: 2.6, value: 500 }] });
    const other = await ops([{ op: "el.set", el: "headline", set: { size: 90 } }, { op: "key.set", el: "bar", prop: "w", t: 0.6, value: 20 }], { base: hash });
    assert.equal(other.status, 200); assert.equal(other.data.merged, true);
    assert.deepEqual([s.file(id).scenes[0].elements[0].text, s.file(id).scenes[0].elements[0].size, s.file(id).scenes[1].elements[1].keys.w], ["Mine", 90, [[0.6, 20], [2.6, 500, "out"]]]);
    const same = await ops([{ op: "el.set", el: "headline", set: { text: "Agent's" } }, { op: "el.set", el: "rule", set: { w: 99 } }], { base: hash });
    assert.equal(same.status, 409);
    assert.deepEqual(same.data.clashes.map((c) => [c.id, c.field, c.was, c.now, c.yours]), [["headline", "text", "Ship the idea, not the meeting", "Mine", "Agent's"]]);
    assert.equal(s.file(id).scenes[0].elements[1].w, 240, "all or none");
    const key = await ops({ op: "key.set", el: "bar", prop: "w", t: 2.6, value: 900 }, { base: hash });
    assert.equal(key.status, 409); assert.match(key.data.error, /bar, w's key at 2\.6/);
    // A whole scene again, over the person's words: no.
    const scene = { ...PIECE().scenes[0], length: 6, elements: PIECE().scenes[0].elements.map((e) => ({ ...e, text: e.text && "All new" })).map((e) => JSON.parse(JSON.stringify(e))) };
    for (const e of scene.elements) if (e.type !== "text") delete e.text;
    assert.equal((await ops({ op: "scene.put", scene }, { base: hash })).status, 409);
    // Something taken out since can't be written in.
    await s.j("POST", `${at}/motion/ops`, { ops: [{ op: "el.remove", el: "rule" }] });
    const gone = await ops({ op: "el.set", el: "rule", set: { h: 3 } }, { base: hash });
    assert.equal(gone.status, 409); assert.equal(gone.data.clashes[0].id, "rule");
    assert.equal((await ops({ op: "el.set", el: "count", set: { y: 3 } }, { base: "0123456789abcdef" })).status, 409);
    assert.equal((await s.j("PUT", `${at}/motion`, { motion: PIECE(), ...AG })).status, 409);
    assert.equal((await fetch(`${s.url}${at}/files/project/motion.json?as=agent`, { method: "PUT", body: "{}" })).status, 409);
    const now = (await s.j("GET", `${at}/motion`)).data.hash;
    assert.equal((await ops({ op: "el.set", el: "headline", set: { text: "Read first" } }, { base: now })).status, 200);
  } finally { await s.stop(); }
});

test("versions: what changed in words, an old one shown and brought back", async () => {
  let t = Date.parse("2026-12-19T08:00:00Z");
  const s = await open({ versionClock: () => t });
  try {
    const { at, id } = await s.make();
    t += 120000;
    await s.j("POST", `${at}/motion/ops`, { ops: [{ op: "el.set", el: "headline", set: { text: "B" } }, { op: "scene.set", scene: "hook", set: { length: 5 } }] });
    t += 120000;
    await s.j("POST", `${at}/motion/ops`, { ops: [{ op: "el.remove", el: "row" }] });
    const list = (await s.j("GET", `${at}/versions`)).data;
    assert.deepEqual(list.slice(0, 2).map((v) => v.changes), ["3 elements removed", "1 scene retimed · 1 element reworded"]);
    const old = list[2].id;
    assert.equal((await s.j("GET", `${at}/motion?version=${old}`)).data.motion.scenes[0].length, 4);
    assert.equal((await s.j("GET", `${at}/versions/${old}/motion`)).data.motion.scenes[0].length, 4);
    t += 120000;
    assert.equal((await s.j("POST", `${at}/versions/${old}/restore`)).status, 200);
    assert.equal(s.file(id).scenes[0].elements[0].text, "Ship the idea, not the meeting");
  } finally { await s.stop(); }
});

test("what an agent did is taken back, and the person's later edit stays", async () => {
  const s = await open();
  try {
    const { at, hash, id } = await s.make();
    const w = (await s.j("POST", `${at}/motion/ops`, { base: hash, ...AG, ops: [{ op: "el.set", el: "headline", set: { text: "Agent", size: 70 } }, { op: "el.remove", el: "row" }, { op: "scene.set", scene: "proof", set: { length: 6 } }] })).data;
    assert.ok(w.version);
    const list = (await s.j("GET", `${at}/agent`)).data.changes;
    assert.match(list[0].summary, /^3 elements removed, /);
    assert.deepEqual(list[0].places.find((p) => p.item === "headline").scene, "hook");
    await s.j("POST", `${at}/motion/ops`, { ops: [{ op: "el.set", el: "headline", set: { y: 300 } }] });
    assert.equal((await s.j("POST", `${at}/agent/changes/latest/undo`, { only: ["proof"] })).status, 200);
    assert.deepEqual([s.file(id).scenes[1].length, s.file(id).scenes[0].elements[0].text], [4, "Agent"]);
    await s.j("POST", `${at}/motion/ops`, { ops: [{ op: "el.set", el: "headline", set: { text: "Person" } }] });
    const no = await s.j("POST", `${at}/agent/changes/${list[0].id}/undo`, {});
    assert.equal(no.status, 409);
    assert.deepEqual(no.data.overlaps.map((o) => o.label), ["“Person”: text"]);
    assert.equal((await s.j("POST", `${at}/agent/changes/${list[0].id}/undo`, { overlaps: "keep" })).status, 200);
    const m = s.file(id), h = m.scenes[0].elements[0];
    assert.deepEqual([h.text, h.size, h.y, m.scenes[1].elements.map((e) => e.id).join()], ["Person", 140, 300, "count,bar,row,dot1,dot2"]);
  } finally { await s.stop(); }
});

test("the frame holds nothing but our own code, has no origin and no network; its page frames nothing else", async () => {
  const s = await open();
  try {
    const { id, at } = await s.make();
    const f = await s.j("GET", `/a/${id}/run/`, null, { "sec-fetch-dest": "iframe" }), csp = f.headers.get("content-security-policy");
    assert.equal(f.status, 200);
    for (const want of ["sandbox allow-scripts", "connect-src 'none'", "frame-src 'none'", "default-src 'none'", "img-src data: blob:"]) assert.ok(csp.includes(want), want);
    assert.ok(!csp.includes("allow-same-origin"));
    assert.ok(!f.text.includes("Ship the idea"), "the file comes by message");
    assert.equal((await s.j("GET", `/a/${id}/run/`, null, { "sec-fetch-dest": "document" })).status, 403);
    assert.equal((await s.j("GET", `/a/${id}`)).headers.get("content-security-policy"), motionPageCsp(new URL(s.url).host, id));
    await s.j("POST", `${at}/motion/ops`, { ops: [{ op: "el.set", el: "headline", set: { text: "</script><img src=x onerror=alert(1)><!--" } }] });
    const still = await s.j("GET", `/a/${id}/run/?still=hook@2,5&w=300&cols=2`);
    assert.match(still.headers.get("content-security-policy"), /sandbox allow-scripts/);
    assert.ok(!still.text.includes("</script><img"));
    assert.equal(still.text.match(/<\/script>/g).length, 1);
    // Another origin's frame gets the pictures, never the animation's own text.
    assert.equal((await s.j("GET", `/a/${id}/files/project/motion.json`, null, { origin: "null" })).status, 403);
    assert.doesNotThrow(() => new Function(bundle(path.join(ROOT, "viewer"))));
  } finally { await s.stop(); }
});

test("one file that plays by itself has everything in it, and says what didn't come along", async () => {
  const s = await open();
  try {
    const { id, at } = await s.make();
    await s.put(id, "assets/voice.m4a", Buffer.from("voice"));
    const r = await s.j("GET", `${at}/motion/export?format=html`);
    assert.equal(r.status, 200); assert.match(r.headers.get("content-disposition"), /Launch\.html/);
    assert.ok(r.text.includes(`"assets/voice.m4a":"data:audio/mp4;base64,${Buffer.from("voice").toString("base64")}"`));
    assert.match(r.text, /http-equiv="Content-Security-Policy" content="default-src 'none'/);
    assert.deepEqual(JSON.parse(decodeURIComponent(r.headers.get("x-openrender-left-out"))), ["assets/bed.mp3 isn't there"]);
    assert.ok(!/(?:src|href)="https?:/.test(r.text));
    assert.match((await s.j("GET", `${at}/motion/export?format=srt`)).text, /00:00:00,500 --> 00:00:03,400/);
    assert.equal((await s.j("GET", `${at}/motion/export?format=mp4`)).status, 501);
    // A version keeps the files it names.
    const v = (await s.j("GET", `${at}/versions`)).data[0].id;
    assert.ok((await s.j("GET", `${at}/versions/${v}`)).data.files.includes("project/motion.json"));
  } finally { await s.stop(); }
});

test("a design system gives its colours and type", async () => {
  const s = await open();
  try {
    const sys = (await s.j("POST", "/api/artifacts", { type: "design-system", title: "Brand" })).data;
    await s.j("POST", `/api/artifacts/${sys.id}/ds/files`, { files: { "tokens.json": JSON.stringify({ name: "Brand", color: { themes: [{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }], tokens: [
      { name: "harbor", value: { light: "#1F5FA8", dark: "#6AA5EA" }, usage: "Primary" }, { name: "surface", value: { light: "#ffffff", dark: "#10151c" } }, { name: "ink", value: { light: "#14202e", dark: "#eef2f7" } }] } }) } });
    const a = (await s.j("POST", "/api/artifacts", { type: "motion", designSystem: sys.id })).data, r = (await s.j("GET", `/api/artifacts/${a.id}/motion`)).data;
    assert.equal(r.system.title, "Brand"); assert.equal(r.motion.theme, undefined);
    assert.equal((await s.j("GET", `/api/artifacts/${a.id}`)).data.uses.title, "Brand");
    assert.deepEqual([r.vars.ground, r.vars.ink, r.vars.accent, r.vars.harbor].map((c) => String(c).toLowerCase()), ["#ffffff", "#14202e", "#1f5fa8", "#1f5fa8"]);
  } finally { await s.stop(); }
});

test("a comment at a time and a place", async () => {
  const s = await open();
  try {
    const { id, at } = await s.make();
    const c = await s.j("POST", `${at}/comments`, { text: "Too fast", page: "hook", anchor: { board: "hook", x: 900, y: 500, t: 1.23456, element: "“Ship the idea” at 0:01.2" } });
    assert.equal(c.status, 201, c.text);
    const got = (await s.j("GET", `/api/comments?id=${id}`)).data;
    const t = (got.threads || got)[0];
    assert.deepEqual([t.page.name, t.anchor.scene, t.anchor.at, t.anchor.x], ["Hook", "hook", "1.235 s into the scene", 900]);
  } finally { await s.stop(); }
});

test("the hosted site says no in plain words", async () => {
  const s = await open({ codeRenders: false });
  try {
    for (const type of ["motion", "animation"]) { const r = await s.j("POST", "/api/artifacts", { type }); assert.equal(r.status, 400); assert.match(r.data.error, /Animations work in OpenRender on your own computer\. The hosted site doesn't keep them yet\./); }
    assert.equal((await s.j("GET", "/api/artifacts")).data.filter((a) => a.type === "motion").length, 0);
    // and its pages are told beforehand, so New and the palette offer neither there (viewer/ui.js leaveOut)
    assert.deepEqual((await s.j("GET", "/api/info")).data.not, ["code", "motion"]);
  } finally { await s.stop(); }
});
