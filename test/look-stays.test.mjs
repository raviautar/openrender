// What was on a design system before looks were counted (LOOK_NOW, viewer/dash-looks.js) keeps the look it had: byte for
// byte what aa7017a1 gave it (looks-before.json, read off that version), until the system itself changes or a person asks for
// the new look. An Undo of either brings the old one back.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";

const WAS = JSON.parse(fs.readFileSync(new URL("looks-before.json", import.meta.url), "utf8"));
let S;
before(async () => { S = await startServer({ watch: false }); });
after(() => S.stop());
async function api(p, body, method = body ? "POST" : "GET") {
  const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }), t = await r.text();
  assert.ok(r.ok, `${method} ${p}: ${t.slice(0, 200)}`);
  try { return JSON.parse(t); } catch { return t; }
}
const at = (id, rel) => path.join(S.dataDir, "artifacts", id, rel);
const edit = (id, rel, fn) => { const v = JSON.parse(fs.readFileSync(at(id, rel), "utf8")); fn(v); fs.writeFileSync(at(id, rel), JSON.stringify(v, null, 2)); };
const write = (s, files) => api(`/api/artifacts/${s}/ds/files`, { files });
// A system and what is on it, as an older version left them on the disk: no number of a look anywhere.
async function older(name) {
  const s = (await api("/api/artifacts", { type: "design-system", title: name })).id, on = {};
  await write(s, Object.fromEntries(Object.entries(WAS[name].files).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)])));
  fs.rmSync(at(s, ".ds-look.json"));
  for (const type of ["slides", "design", "doc", "whiteboard", "dashboard"]) {
    on[type] = (await api("/api/artifacts", { type, title: type, designSystem: s })).id;
    if (type === "dashboard") edit(on[type], "project/dash/look.json", (v) => { delete v.system.look; delete v.system.classes; delete v.classes; delete v.names; });
    else edit(on[type], "artifact.json", (v) => { delete v.systemLook; });
  }
  return { s, on };
}
// The one line more there is now: where a layer of new boards stands (lib/ds.mjs useCss). No older one has that layer.
const unlayered = (css) => String(css).replace("@layer draft, components;\n", "");
const said = (s, v) => JSON.parse(JSON.stringify(v).replaceAll(s, "SYSTEM"));
const system = (id) => api(`/api/artifacts/${id}/system`);
const uses = async (id) => !!(await api(`/api/artifacts/${id}`)).uses.before;

for (const name of Object.keys(WAS)) test(`${name}: what was on it before looks as it did, in every colour, face and class`, async () => {
  const { s, on } = await older(name), was = WAS[name];
  for (const type of ["slides", "doc", "whiteboard"]) {
    const sy = said(s, await system(on[type])), set = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v != null));
    assert.deepEqual(set(sy.vars), set(was[type].vars), type);
    assert.equal(sy.fontFaces, was[type].fontFaces, type);
  }
  const { href } = await system(on.design);
  assert.equal(said(s, unlayered(await api(href))), was.css, "what its slides and artboards load");
  assert.deepEqual(said(s, await api(`/api/artifacts/${s}/ds/look?before=1`)), was.look, "a dashboard's look");
  const shim = await api(`/a/${on.design}/files/support.js`).catch(() => "");
  assert.match(shim, /tokens\.css\?before=1/);
  for (const id of Object.values(on)) assert.equal(await uses(id), true);
  // a new render on the same system, today's look
  const fresh = (await api("/api/artifacts", { type: "slides", designSystem: s })).id, sy = await system(fresh);
  assert.equal(sy.before, undefined);
  if (name !== "Ledgerline") assert.match(await api(sy.href), /^@import url\("https:\/\/fonts\.googleapis\.com/m);
  assert.equal(await uses(fresh), false);
});

test("a word in its README changes no look; a colour does, everywhere at once; undone, the old look is back", async () => {
  const { s, on } = await older("Quayside"), css = async () => said(s, await api((await system(on.slides)).href));
  await write(s, { "README.md": "Other words." });
  assert.equal(unlayered(await css()), WAS.Quayside.css);
  const tokens = structuredClone(WAS.Quayside.files["tokens.json"]), was = JSON.stringify(tokens, null, 4);
  tokens.color.tokens.find((c) => c.name === "tide").value.light = "#0a5a9c";
  await write(s, { "tokens.json": JSON.stringify(tokens) });
  assert.match(await css(), /@import url\("https:\/\/fonts\.googleapis\.com[\s\S]*--tide: #0a5a9c/);
  assert.equal((await system(on.doc)).vars.line, "#d8cfbd", "a doc has its lines too now");
  for (const id of Object.values(on)) assert.equal(await uses(id), false);
  await write(s, { "tokens.json": was });       // the same, written another way
  assert.equal(unlayered(await css()), WAS.Quayside.css);
  assert.equal(await uses(on.dashboard), true);
});

test("a system changed straight on the disk counts as changed, and an export of it doesn't", async () => {
  const { s, on } = await older("Quayside");
  await fetch(`${S.url}/api/artifacts/${s}/ds/export?format=zip`).then((r) => r.arrayBuffer());
  assert.equal(await uses(on.slides), true);
  fs.writeFileSync(at(s, "project/tokens.json"), fs.readFileSync(at(s, "project/tokens.json"), "utf8").replaceAll("#0f7173", "#0a5a9c"));
  await fetch(`${S.url}/api/artifacts/${s}/ds/export?format=zip`).then((r) => r.arrayBuffer());
  assert.equal(await uses(on.slides), false);
});

test("one press gives one render the new look, and Undo the one it had; a copy looks as what it was made from", async () => {
  const { s, on } = await older("Quayside");
  for (const type of ["slides", "doc", "whiteboard", "design", "dashboard"]) {
    await api(`/api/artifacts/${on[type]}`, { systemLook: "now" }, "PATCH");
    assert.equal(await uses(on[type]), false, type);
    if (type === "slides") assert.equal((await system((await api(`/api/artifacts/${on[type]}/duplicate`, {})).id)).before, undefined);
    await api(`/api/artifacts/${on[type]}`, { systemLook: null }, "PATCH");
    assert.equal(await uses(on[type]), true, type);
  }
  assert.equal((await system((await api(`/api/artifacts/${on.slides}/duplicate`, {})).id)).before, true);
  // off it and back by Undo
  await api(`/api/artifacts/${on.slides}`, { designSystem: null }, "PATCH");
  await api(`/api/artifacts/${on.slides}`, { designSystem: s, systemLook: null }, "PATCH");
  assert.equal(await uses(on.slides), true);
  assert.equal((await fetch(`${S.url}/api/artifacts/${on.slides}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: '{"systemLook":"nice"}' })).status, 400);
});

test("a dashboard's own style changes neither its look's age nor the system's classes it was made with", async () => {
  const { s, on } = await older("Quayside"), look = async (id) => (await api(`/api/artifacts/${id}/dash`)).look;
  const tweak = (id, system) => api(`/api/artifacts/${id}/dash/write`, { writes: [{ op: "set", path: "dash/look", data: { system, tweaks: { corners: 3 } } }] });
  await tweak(on.dashboard, { name: "Quayside", designSystem: s });
  assert.deepEqual([(await look(on.dashboard)).system.look, (await look(on.dashboard)).names, await uses(on.dashboard)], [undefined, undefined, true]);
  assert.deepEqual((await look(on.dashboard)).light, WAS.Quayside.look.light);
  const made = (await api("/api/artifacts", { type: "dashboard", designSystem: s })).id;
  assert.deepEqual((await look(made)).system, { name: "Quayside", designSystem: s, look: 2, classes: true });
  await tweak(made, { name: "Quayside", designSystem: s, classes: true });
  assert.equal((await look(made)).system.look, 2);
});

test("a doc's files keep their plain look until then: Word and a web page name no face of the system's", async () => {
  const { on } = await older("Quayside"), html = () => api(`/api/artifacts/${on.doc}/doc/export?format=html`);
  assert.doesNotMatch(await html(), /Karla|#0f7173/i);
  await api(`/api/artifacts/${on.doc}`, { systemLook: "now" }, "PATCH");
  assert.match(await html(), /Karla[\s\S]*#0f7173|#0f7173[\s\S]*Karla/i);
});

test("on the hosted site the same, on any of its servers: kept, new when the system changes on another one, and kept again after Undo", async (t) => {
  const w = hosted(t), a = w.person("ann"), was = WAS.Quayside, tokens = JSON.stringify(was.files["tokens.json"]);
  const good = (r) => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`); return r.body; };
  const s = await a.make("design-system", "Quayside"), put = async (files, host) => good(await a.call("POST", `/api/artifacts/${s}/ds/files`, { files }, host));
  await put({ "tokens.json": tokens, "components/bundle.css": was.files["components/bundle.css"] });
  const deck = good(await a.call("POST", "/api/artifacts", { type: "slides", title: "Deck", designSystem: s })).id, dash = good(await a.call("POST", "/api/artifacts", { type: "dashboard", title: "Dash", designSystem: s })).id;
  // the rows as the version before left them
  delete w.row(s).content.files[".ds-look.json"];
  const cut = (id, rel, fn) => { const f = w.row(id).content.files, v = JSON.parse(f[rel]); fn(v); f[rel] = JSON.stringify(v, null, 2) + "\n"; };
  cut(deck, "artifact.json", (v) => { assert.equal(v.systemLook, 2); delete v.systemLook; });
  cut(dash, "project/dash/look.json", (v) => { delete v.system.look; delete v.system.classes; });
  const two = w.newHost(), three = w.newHost();
  const css = async (host) => { const sy = good(await a.call("GET", `/api/artifacts/${deck}/system`, null, host)), r = await a.call("GET", sy.href, null, host); return String(Buffer.isBuffer(r.body) ? r.body : r.body).replaceAll(s, "SYSTEM"); };
  const before = async (id, host) => !!good(await a.call("GET", `/api/artifacts/${id}`, null, host)).uses?.before;
  assert.equal(unlayered(await css(two)), was.css);
  assert.deepEqual([await before(deck, two), await before(dash, two)], [true, true]);
  await put({ "tokens.json": tokens.replaceAll("#0f7173", "#0a5a9c") }, three);
  assert.match(await css(two), /googleapis[\s\S]*#0a5a9c/);
  assert.deepEqual([await before(deck, two), await before(dash, two)], [false, false]);
  await put({ "tokens.json": tokens }, two);
  assert.equal(unlayered(await css(three)), was.css);
  good(await a.call("PATCH", `/api/artifacts/${deck}`, { systemLook: "now" }, three));
  assert.equal(await before(deck, two), false);
  assert.equal(JSON.parse(w.row(deck).content.files["artifact.json"]).systemLook, 2);
});
