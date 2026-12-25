// A 3D part (kind "part"): made from code with replicad and Open CASCADE in its own thread (run here as in the page,
// test/part-node.mjs). Its parameters are read and written back into the code, its sizes come out right, its files are
// whole, and what can't be made or doesn't close is said in words with its line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { partThread, openEdges } from "./part-node.mjs";
import { startServer, ROOT } from "./helpers.mjs";
import { setParam } from "../viewer/part-params.js";
import { STARTER, guessKind, editorLanguage, fileOf, kindOf } from "../viewer/code-kinds.js";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { HOW } from "../mcp/how.mjs";

const near = (a, b, d = 0.01) => assert.ok(Math.abs(a - b) <= d, `${a}, not ${b}`);
const PLATE = `import { drawRoundedRectangle, drawCircle } from "replicad";
export const params = { width: { value: 60, min: 30, max: 120, step: 5, about: "Outside" }, thick: 4, holes: true, finish: { value: "plain", options: ["plain", "round"] } };
export default function plate({ width, thick, holes, finish }) {
  let p = drawRoundedRectangle(width, 40, 5).sketchOnPlane("XY").extrude(thick);
  if (holes) for (const x of [-20, 20]) p = p.cut(drawCircle(2.5).translate(x, 0).sketchOnPlane("XY", -1).extrude(thick + 2));
  return finish === "round" ? p.fillet(1, (e) => e.inPlane("XY", thick)) : p;
}
`;
// A binary STL's triangles as numbers of its corners, and its volume
function stl(b) {
  const n = b.readUInt32LE(80), at = new Map(), t = [];
  let v = 0;
  assert.equal(b.length, 84 + 50 * n);
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((k) => [0, 1, 2].map((j) => b.readFloatLE(96 + 50 * i + 12 * k + 4 * j)));
    v += (p[0][0] * (p[1][1] * p[2][2] - p[1][2] * p[2][1]) - p[0][1] * (p[1][0] * p[2][2] - p[1][2] * p[2][0]) + p[0][2] * (p[1][0] * p[2][1] - p[1][1] * p[2][0])) / 6;
    for (const q of p) { const k = q.map((x) => x.toFixed(3)).join(); if (!at.has(k)) at.set(k, at.size); t.push(at.get(k)); }
  }
  return { n, volume: v, open: openEdges(t).length };
}
// A zip's files by name, as 3MF is one
function unzip(b) {
  const out = {}, end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])), n = b.readUInt16LE(end + 10);
  for (let i = 0, at = b.readUInt32LE(end + 16); i < n; i++) {
    const how = b.readUInt16LE(at + 10), size = b.readUInt32LE(at + 20), l = b.readUInt16LE(at + 28), from = b.readUInt32LE(at + 42), start = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28);
    const raw = b.subarray(start, start + size), data = how ? zlib.inflateRawSync(raw) : raw;
    assert.equal(zlib.crc32 ? zlib.crc32(data) : b.readUInt32LE(at + 16), b.readUInt32LE(at + 16));
    out[b.subarray(at + 46, at + 46 + l).toString()] = data.toString(); at += 46 + l + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return out;
}

test("the library's files are the ones in their manifest, each with its licence", () => {
  const dir = path.join(ROOT, "viewer/vendor/cad"), { files } = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")), page = fs.readFileSync(path.join(dir, "LICENCES.md"), "utf8");
  assert.deepEqual(fs.readdirSync(dir).filter((f) => !/^(manifest\.json|LICENCES\.md)$/.test(f)).sort(), Object.keys(files).sort());
  for (const [f, { bytes, sha256, licence }] of Object.entries(files)) {
    const d = fs.readFileSync(path.join(dir, f));
    assert.equal(d.length, bytes, f); assert.equal(createHash("sha256").update(d).digest("hex"), sha256, f);
    assert.ok(page.includes(`## ${licence}: `) && page.split("\n").some((l) => l.startsWith("| ") && l.includes(` ${licence} |`) && l.includes(f)), f);
  }
});

test("a parameter changed beside the part goes into its code, and nothing else of the code moves", () => {
  const set = (t, n, v) => setParam(t, n, v)?.text;
  assert.equal(set(PLATE, "width", 75), PLATE.replace("value: 60", "value: 75"));
  assert.equal(set(PLATE, "thick", 6.5), PLATE.replace("thick: 4", "thick: 6.5"));
  assert.equal(set(PLATE, "holes", false), PLATE.replace("holes: true", "holes: false"));
  assert.equal(set(PLATE, "finish", "round"), PLATE.replace('value: "plain"', 'value: "round"'));
  assert.equal(setParam(PLATE, "width", 75).was, 60);
  const odd = `/* params = { a: 9 } */ const defaultParams = {\n  // a: 3, the old one\n  "a": -1.5e1, b: { min: 0, default: .5 }, c: 2 * 3, d: \`x\`, ...more };`;
  assert.equal(set(odd, "a", 4), odd.replace("-1.5e1", "4")); assert.equal(set(odd, "b", 1), odd.replace("default: .5", "default: 1")); assert.equal(set(odd, "d", 'a "b"'), odd.replace("`x`", '"a \\"b\\""'));
  for (const [n, v] of [["c", 7], ["none", 1], ["a", "text"], ["b", NaN]]) assert.equal(setParam(odd, n, v), null, n);      // worked out, not there, of another type
});

test("a part is made with its parameters, says its size, and comes out as STL, 3MF and STEP that are whole", { timeout: 120000 }, async () => {
  const P = await partThread(PLATE);
  try {
    assert.deepEqual(P.params.map(({ name, label, type, value, min, max, step, options, about }) => ({ name, label, type, value, min, max, step, options, about })), [
      { name: "width", label: "Width", type: "number", value: 60, min: 30, max: 120, step: 5, options: undefined, about: "Outside" }, { name: "thick", label: "Thick", type: "number", value: 4, min: undefined, max: undefined, step: undefined, options: undefined, about: undefined },
      { name: "holes", label: "Holes", type: "boolean", value: true, min: undefined, max: undefined, step: undefined, options: undefined, about: undefined }, { name: "finish", label: "Finish", type: "string", value: "plain", min: undefined, max: undefined, step: undefined, options: ["plain", "round"], about: undefined }]);
    const m = await P.make();
    m.size.forEach((x, i) => near(x, [60, 40, 4][i])); assert.equal(m.solids, 1); assert.equal(m.gap, undefined);
    const exact = (60 * 40 - (4 - Math.PI) * 25 - 2 * Math.PI * 2.5 ** 2) * 4;
    near(m.volume, exact, 0.5);
    const s = stl((await P.out("stl")).blob);
    assert.equal(s.open, 0, "every edge of the STL has a triangle on either side"); near(s.volume, exact, exact * 0.005);
    const z = unzip((await P.out("3mf")).blob), model = z["3D/3dmodel.model"];
    assert.deepEqual(Object.keys(z), ["[Content_Types].xml", "_rels/.rels", "3D/3dmodel.model"]);
    assert.match(model, /<model unit="millimeter"/); assert.equal(model.match(/<triangle /g).length, s.n);
    const step = (await P.out("step")).blob.toString();
    assert.match(step, /^ISO-10303-21;/); assert.match(step, /SI_UNIT\(\.MILLI\.,\.METRE\.\)/); assert.equal(step.match(/ADVANCED_FACE/g).length, 12);
    // what a hole and a face measure
    const seen = []; for (let f = 0; f < m.parts[0].faces.length; f++) seen.push((await P.look({ part: 0, face: f })).a);
    const hole = seen.filter((x) => x.hole); assert.equal(hole.length, 2); near(hole[0].radius, 2.5); near(hole[0].length, 4);
    const at = (h) => seen.indexOf(h), d = await P.look({ part: 0, face: at(hole[0]) }, { part: 0, face: at(hole[1]) }); near(d.distance, 35);
    near((await P.make({ width: 100, holes: false, finish: "round" })).size[0], 100);
  } finally { await P.close(); }
});

test("the starter, the example agents read, and a part with words on it are made and close", { timeout: 120000 }, async () => {
  const example = /(import \{[\s\S]*?\n\})\n/.exec(HOW.part)[1], skill = fs.readFileSync(path.join(ROOT, "skills/code/SKILL.md"), "utf8");
  assert.ok(skill.includes(example), "the skill has the same example");
  const tag = `import { drawText, drawRectangle } from "replicad";
export default () => [{ shape: drawRectangle(60, 20).sketchOnPlane("XY").extrude(3).fuse(drawText("Käte", { fontSize: 12 }).translate(-15, -4).sketchOnPlane("XY", 2.5).extrude(1.5)), name: "Tag", color: "#2f7d6b" }, { shape: drawRectangle(5, 5).sketchOnPlane("XY").extrude(5).translate(50, 0, 0), name: "Foot" }];`;
  await Promise.all([STARTER.part, example, tag].map(async (code, i) => {
    const P = await partThread(code);
    try {
      const m = await P.make(); assert.equal(m.type, "made", m.message); assert.equal(m.gap, undefined, m.gap?.message);
      assert.equal(stl((await P.out("stl")).blob).open, 0);
      if (i === 2) { assert.deepEqual(m.parts.map((p) => p.name), ["Tag", "Foot"]); near(m.size[2], 5); const x = unzip((await P.out("3mf")).blob)["3D/3dmodel.model"]; assert.match(x, /<object id="2" type="model" name="Tag"/); assert.match(x, /displaycolor="#2F7D6BFF"/); }
    } finally { await P.close(); }
  }));
});

test("what can't be made is said in words, with its line; a shape that doesn't close says which step broke it", { timeout: 120000 }, async () => {
  const said = async (code, values) => { const P = await partThread(code); try { return P.first.type === "error" ? P.first : await P.make(values); } finally { await P.close(); } };
  const [round, flat, none, twice, gap, never] = await Promise.all([
    said(`import { makeBox } from "replicad";\nexport default () => {\n  return makeBox([0, 0, 0], [10, 10, 10]).fillet(20);\n};`),
    said(`import { drawCircle } from "replicad";\nexport default () => drawCircle(5);`),
    said(`export default () => null;`),
    said(`import { makeBox } from "replicad";\nexport default () => {\n  const b = makeBox([0, 0, 0], [10, 10, 10]);\n  const c = b.translate(20, 0, 0);\n  return [b, c];\n};`),
    said(`import { drawRoundedRectangle } from "replicad";
export default () => {
  const base = drawRoundedRectangle(40, 50, 4).translate(0, 25).sketchOnPlane("XY").extrude(4);
  const back = drawRoundedRectangle(40, 60, 4).translate(0, 30).sketchOnPlane("XZ").extrude(-4);
  const both = base.fuse(back);
  return both.fillet(3, (e) => e.inDirection("X").inPlane("XY", 4).inPlane("XZ", -4));
};`),
    said(`import { nothing } from "replicad";\nexport const part = 1;`),
  ]);
  assert.match(round.message, /This fillet can't be made: its radius/); assert.equal(round.line, 3);
  assert.match(flat.message, /flat drawing\. Give it a height/); assert.match(none.message, /returns nothing/);
  assert.match(twice.message, /used up: translate, rotate, mirror and scale/);
  assert.equal(gap.type, "made"); assert.match(gap.gap.message, /gap in its surface.*fillet on line 6/); assert.equal(gap.gap.line, 6);
  assert.match(never.message, /The part isn't exported/);
});

test("the server: the kind, its frame's rules, what it refuses, the geometry file packed and unpacked, what an agent is told", async () => {
  const s = await startServer({ watch: false, browser: null });
  const client = { async call(method, p, body) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }), j = await r.json(); if (!r.ok) throw new ToolError(j.error || r.status); return j; } };
  const T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
  try {
    assert.equal(guessKind(PLATE).kind, "part"); assert.equal(kindOf("3D model"), "part"); assert.equal(fileOf("part"), "part.js"); assert.equal(editorLanguage("part"), "javascript");
    const a = JSON.parse(await T.call("create_code", { kind: "part", title: "Plate", code: PLATE }));
    assert.equal(a.kind, "part"); assert.equal(a.how, HOW.part); assert.equal(a.problem, undefined);
    assert.equal(JSON.parse(await T.call("create_code", { kind: "part", title: "Plate 2", code: PLATE })).how, undefined, "said once");
    const r = await fetch(`${s.url}/a/${a.id}/run/`), csp = r.headers.get("content-security-policy"), doc = await r.text(), host = new URL(s.url).host;
    assert.match(csp, /sandbox allow-scripts allow-forms/); assert.match(csp, new RegExp(`connect-src http://${host}/viewer/vendor/cad/opencascade\\.wasm;`)); assert.ok(!csp.includes("https:"), "nothing of the web");
    assert.ok(doc.includes("/viewer/part-frame.js") && doc.includes("/viewer/vendor/code/three.js"));
    const code = async (text) => { const c = await client.call("GET", `/api/artifacts/${a.id}/code`); return (await client.call("PUT", `/api/artifacts/${a.id}/code`, { text, base: c.hash })).problem; };
    assert.match((await code(`import * as THREE from "three";\nexport default () => 1;`)).message, /can import from replicad only/);
    assert.match((await code(`import { makeBox } from "replicad";\nmakeBox();`)).message, /export default/);
    const url = `${s.url}/viewer/vendor/cad/opencascade.wasm`, plain = await fetch(url, { headers: { "accept-encoding": "identity" } });
    assert.equal(plain.headers.get("content-type"), "application/wasm"); assert.equal(plain.headers.get("access-control-allow-origin"), "*");
    const wasm = Buffer.from(await plain.arrayBuffer()); assert.equal(wasm.subarray(0, 4).toString("latin1"), "\0asm");
    const br = await fetch(url, { headers: { "accept-encoding": "br" } }); assert.equal(br.headers.get("content-encoding"), "br"); assert.ok(Number(br.headers.get("content-length")) < wasm.length / 4);
    // a check's words: its size, and a gap as the render's own words
    await client.call("PUT", `/api/artifacts/${a.id}/code`, { text: PLATE, base: (await client.call("GET", `/api/artifacts/${a.id}/code`)).hash });
    const { hash } = await client.call("GET", `/api/artifacts/${a.id}/code`);
    await client.call("POST", `/api/artifacts/${a.id}/code/report`, { hash, errors: [], watched: 5, made: { size: [60, 40, 4], volume: 9358.4, solids: 1, parts: 1, gap: { message: "There's a gap", line: 6 } } });
    const c = JSON.parse(await T.call("get_code", { id: a.id, run: true, wait: 0 }));
    assert.equal(c.made, "60 × 40 × 4 mm (x × y × z), 9.358 cm³, one solid"); assert.match(c.gap, /line 6, surface: "There's a gap"/); assert.match(c.note, /Fix the gap/);
  } finally { await s.stop(); }
});
